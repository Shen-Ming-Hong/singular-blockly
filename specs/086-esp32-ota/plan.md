# 實作計畫：ESP32 開發板的 Wi-Fi（OTA）上傳

**分支**：`claude/project-thread-qsiezi` | **日期**：2026-12-19 | **規格**：[spec.md](spec.md)

## 摘要

ESP32（`esp32`、`supermini`）比照 CyberBrick 加上 USB 先設定、之後用 Wi-Fi 上傳的流程。Arduino 每次上傳都換掉整個韌體，所以 OTA 接收服務（下稱「OTA 執行碼」）由上傳器在已配對的專案編譯前寫進 `src/singular_blockly_ota.cpp`，每次都跟著學生程式一起編進去。設定與清除用另一支「設定韌體」：擴充在 globalStorage 的暫存專案編譯它、用 USB 燒進板子，再透過序列埠把 Wi-Fi 與 token 交給板子寫進 NVS，最後用 USB 把學生目前的程式（含 OTA 執行碼）燒回去。Wi-Fi 上傳由電腦用 HTTP 把 `firmware.bin` 推給板子，板子寫入閒置的 OTA 分割區、比對 SHA-256 後才切換並重新開機；開機後 OTA 服務起來才把新韌體標記為有效，否則 bootloader 退回上一版。

## Technical Context

**Language/Version**：TypeScript 6.0.3（Extension Host）、WebView JavaScript、Arduino C++（arduino-esp32 2.0.17，`platformio/espressif32@7.0.1`）
**Primary Dependencies**：PlatformIO Core（編譯、esptool 燒錄、內附 Python 與 pyserial 供序列交接）；板上 `WiFi`、`WebServer`、`Update`、`ESPmDNS`、`Preferences`、`mbedtls/sha256`
**Storage**：擴充端配對存 workspace 設定（同 CyberBrick 的作法）、機密存 SecretStorage；板上機密存 NVS namespace `sb_ota`
**Testing**：Mocha＋Sinon 單元測試（假 fetch、假 spawn、假序列交接）；產生器與 OTA 執行碼的契約測試；容器內實際 `pio run` 編譯兩種板子
**Target Platform**：VS Code `^1.126.0`，macOS／Windows／Linux；ESP32 DevKit（雙核）、ESP32-C3 Super Mini（單核、USB CDC）
**Performance Goals**：SC-001（Wi-Fi 傳送時間 ≤ USB 1.5 倍）
**Constraints**：機密不進專案資料夾、編譯輸出、WebView 與日誌（FR-003）；非 ESP32 板型行為不變（FR-015）；電腦不需要開放連入埠（FR-008）
**Scale/Scope**：教室 30 塊板子同一個網段

## Constitution Check

| 原則 | 判斷 |
| --- | --- |
| I 簡潔可維護 | 沿用 CyberBrick OTA v1 的 token、雜湊、錯誤分類與區網重新尋找，不另設計第二套協定 |
| II 模組化 | 新服務各自一個檔案：注入器（純函式）、設定韌體與序列交接、OTA 上傳器、設定儲存；`ArduinoUploader` 只多一個分支 |
| III 避免過度開發 | 不做 Wi-Fi 序列監看、不做 espota、不改分割區表 |
| V 研究導向 | 見下方 Phase 0；rollback 與韌體大小已在容器內實際查證 |
| VI 結構化日誌 | 一律用 `log()`；機密在送進日誌前遮蔽，加測試 |
| VII 測試 | 每個服務有單元測試；產生器改動有契約測試；容器內實際編譯 |
| VIII 純函式 | 注入決策、health 驗證、序列回應解析都是純函式 |
| IX 繁中文件 | spec／plan／tasks 與 `docs/specifications` 用繁中；產品 Skill 英文 |
| X 發布 | 硬體門檻：Ray 實機測試後才合併 |

無違反，不需要 Complexity Tracking。

## Phase 0：研究結論

1. **傳送方式**：HTTP 推送（Ray 2026-12-19 決策卡）。espota 需要電腦接受板子連回，Mac Sequoia／Windows 防火牆常擋（[PlatformIO 社群](https://community.platformio.org/t/ota-upload-blocked-by-mac-sequoia-firewall/44949/6)）。
2. **開機時機**：arduino-esp32 2.0.17 `initArduino()` 在 `nvs_flash_init()` 之後、建立 `loopTask` 之前呼叫 weak 的 `initVariant()`；`esp32dev` 與 `lolin_c3_mini` 的 variant 都沒有覆寫它（容器內查證）。OTA 執行碼覆寫 `initVariant()`，在學生 `setup()` 之前建立背景工作。學生或函式庫若也定義 `initVariant()` 會在連結時報重複定義，錯誤分類要指出是 OTA 執行碼衝突。
3. **回滾**：預建 sdkconfig 已開 `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`；覆寫 `verifyRollbackLater()` 回傳 true，讓 core 不在開機就標記有效。OTA 執行碼在 HTTP 服務起來後，或開機後持續執行 30 秒（沒連上 Wi-Fi 時，例如帶回家）才呼叫 `esp_ota_mark_app_valid_cancel_rollback()`。開機就當掉、30 秒內重開的新韌體會被 bootloader 退回。
4. **大小**：雛型（Wi-Fi＋WebServer＋Update＋mDNS＋Preferences）780 KB；空程式 230 KB；app 分割區各 1.25 MB（`default.csv`）。編譯後檢查 `firmware.bin` 不超過分割區，否則報 `firmware-too-large`。
5. **機密交接**：不編進韌體（`.pio/build` 在專案資料夾內）。設定韌體在序列埠收 JSON 指令後寫 NVS。主機端用 PlatformIO 內附的 Python 執行包在擴充裡的交接腳本，機密從 stdin 傳入（不放命令列參數），腳本輸出只含非機密欄位。
6. **Super Mini（ESP32-C3）**：`lolin_c3_mini` 開 `ARDUINO_USB_CDC_ON_BOOT`，序列是 USB CDC；開埠可能讓板子重新列舉，交接腳本開埠後最多重試 10 秒等 `hello` 回應。單核心上背景工作優先權 1、每 5 ms 讓出，學生忙碌迴圈仍有 `yieldIfNecessary()`。
7. **RC（ESP-NOW）共存**：`_sbRcBegin()` 現在一律 `WiFi.disconnect()` 並改 channel。比照 spec 062：產生碼呼叫 weak 函式 `_sbOtaKeepWifiForRc(channel)`；沒有 OTA 執行碼時預設回傳 false，產生的行為與今天相同。OTA 執行碼的實作：STA 已連上且 AP channel 等於積木 channel 時回傳 true（保留連線、不改 channel）；channel 不同時回傳 false，RC 優先，序列印出 `[Singular Blockly] Wi-Fi upload paused: RC channel N, Wi-Fi channel M`。上傳器連不到時的錯誤下一步加上「程式用了遙控積木」的說明。
8. **學生的 Wi-Fi 積木**：OTA 執行碼不呼叫 `disconnect()`、不改 mode；學生連到別的網路時 OTA 自然失效。設定畫面在工作區含 Wi-Fi 連線積木時顯示提示。
9. **快速重燒（spec 077）**：Wi-Fi 上傳沿用同一個建置指紋；程式沒變時跳過編譯，直接推上次的 `firmware.bin`。

## Phase 1：設計

### 資料模型

- `PairedEsp32Device`：`deviceId`（晶片 MAC 12 碼小寫）、`board`（`esp32`／`supermini`）、`friendlyName`、`lastKnownIp`、`otaPort`（8266）、`runtimeVersion`、`pairedAt`、`lastSeenAt`。
- 機密（SecretStorage，key 含 deviceId）：`otaToken`（32 bytes 隨機 hex）、`wifiNetworks`（最多 5 組 SSID／密碼，最新在前）。
- 專案設定：`schemaVersion`、`primaryDeviceId`、`devices[]`（不保存上傳模式；有 USB 走 USB，沒 USB 且已配對走 Wi-Fi，見 spec FR-001）。存在 workspace state，與 CyberBrick 的設定分開（不同 key）。

### 協定

見 [contracts/esp32-ota-protocol.md](contracts/esp32-ota-protocol.md)：HTTP v1（health、upload、reset）與設定韌體的序列指令（hello、scan、provision、clear）。

### 原始碼結構

```text
resources/esp32-ota/
├── runtime/singular_blockly_ota.cpp   # OTA 執行碼範本（版本號、無機密）
├── service/main.cpp                   # 設定韌體
└── serial_session.py                  # 序列交接（PlatformIO 內附 Python 執行）
src/services/
├── esp32OtaRuntimeInjector.ts         # 決定寫入或移除 src/singular_blockly_ota.cpp（純函式＋FileService）
├── esp32OtaSettingsService.ts         # 配對、機密
├── esp32OtaServiceFirmware.ts         # 編譯／燒錄設定韌體、序列交接
├── esp32OtaProvisioningService.ts     # 設定與清除的步驟編排與進度
└── esp32OtaUploader.ts                # health、推送、重新尋找、結果驗證
src/services/arduinoUploader.ts        # 編譯前注入；沒 USB 且已配對時改走 esp32OtaUploader
src/webview/messageHandler.ts          # esp32Ota* 訊息
media/blockly/generators/arduino/esp32-rc.js  # _sbOtaKeepWifiForRc
media/js/blocklyEdit.js、media/html/blocklyEdit.html、media/css  # 沿用 CyberBrick 的狀態晶片與設定對話框，依板型切換文字與後端
media/locales/*/messages.js            # 新字串（15 語系）
docs/specifications/03-hardware-support/esp32-ota.md
```

### WebView 介面

沿用 CyberBrick 已有的狀態晶片與上傳設定對話框（裝置清單、Wi-Fi 掃描、六格進度、清除），依目前板型切換標題、說明文字與送出的訊息前綴；不另做第二套對話框。新介面先給 Ray 看亮暗色截圖，確認後才把 15 語系文字補完。

### 驗證

- 單元：注入器（寫入、移除、板型切換、非 ESP32 不寫）、序列回應解析與機密遮蔽、上傳器（成功、身分不符、雜湊不符、兩次逾時依 appSha256 判定、重新尋找）、設定服務。
- 契約：OTA 執行碼含 `initVariant`、`verifyRollbackLater`、token 檢查、不含 `disconnect(`；RC 產生碼含 weak `_sbOtaKeepWifiForRc` 且預設 false。
- 建置：容器內用 PlatformIO 編譯「範例學生程式＋OTA 執行碼」與設定韌體，兩種板子都要成功且不超過分割區。
- 畫面：ESP32 的設定對話框亮暗色、窄視窗。
- 硬體：Ray 在 Mac 用 ESP32 DevKit 與 Super Mini 實測（SC-006）。
