# ESP32 Wi-Fi 上傳

> 來源：specs/086-esp32-ota（規格、計畫、協定契約與任務都在那裡）

## 概述

`esp32`（ESP32 DevKit）與 `supermini`（ESP32-C3 Super Mini）比照 CyberBrick，可以先用 USB 設定一次，之後不接線、用 Wi-Fi 上傳 Arduino 程式。傳送方式比照 CyberBrick 的 HTTP 推送（Ray 2026-12-19 決定），不用 espota／ArduinoOTA。

**狀態**：✅ 0.106.0 發布。已實機測試 USB 設定與 Wi-Fi 上傳（ESP32 DevKit、Super Mini）及改連已記住的 Wi-Fi（Super Mini）；ESP32 DevKit 改連、存滿 5 個時的取代、USB 接錯板子的阻擋尚未實機測試

## 使用者看到的流程

1. 選 ESP32 或 Super Mini，點右上角的 USB 狀態膠囊，直接開啟 Wi-Fi 上傳設定（偵測到的連接埠也在裡面）。
2. 選 USB 埠，輸入 Wi-Fi 名稱與密碼（會列出這塊板子記住過的網路），按「用 USB 設定」。
3. 六個步驟：檢查 USB 板子、燒設定程式、讀板子編號、把 Wi-Fi 寫進板子、用 USB 把學生程式燒回去、確認板子能用 Wi-Fi 回應。
4. 之後拔掉 USB，膠囊顯示「Wi-Fi · ESP32 xxxx」，按上傳就走 Wi-Fi。

和 CyberBrick 對齊的行為（Ray 2026-12-19～21）：

- 設定對話框沿用 CyberBrick 上傳設定的元件：按重新整理鈕讓板子掃描附近 Wi-Fi（下拉選單，訊號寫強／普通／弱，最後一項「其他網路…」）、裝置卡、收起的「更換 Wi-Fi」、「進階設定」裡的移除、設定完成畫面。同一專案設定過的板子都列出，可設成 Wi-Fi 目標或移除（只在這台電腦忘記板子與密碼）。
- 膠囊即時確認：在線每 4 秒問一次 health；問不到先顯示確認中，0.5、1.5 秒後再問，都失敗才顯示找不到；找不到時前 1 分鐘每 2 秒、之後每 10 秒再問，超過 20 秒在區網找一次（mDNS `sb-esp32-xxxxxx`，再掃本機 /24）。health 逾時但上傳連接埠開著視為在線（學生程式在忙）；電腦已不在板子上次的網段時不問舊 IP。
- 上傳：編譯前先找板子（板子沒開幾秒內就說找不到），進度依序為連接裝置、上傳程式、板子檢查、重啟裝置；板子回覆 200（已收齊、SHA-256 相符並寫入）就算完成，開機確認在背景進行，回到舊程式或沒回來才提醒。找不到時寫出板子上次連的 Wi-Fi。
- USB 上傳到已配對的板子後，在背景記下它現在的 IP，拔線後馬上找得到。板子開機先連上次成功的 Wi-Fi，連不上才掃描。
- 差異：ESP32 要先編譯；掃描 Wi-Fi 要先燒設定程式，所以只在按鈕時掃描，不像 CyberBrick 開對話框就掃。

上傳路徑規則和 CyberBrick 相同：偵測到 USB 板子就走 USB；沒有 USB 板子且專案已配對就走 Wi-Fi；Wi-Fi 失敗不自動改走 USB。不另設模式開關。

## 架構

| 部分 | 位置 | 說明 |
| --- | --- | --- |
| OTA 執行碼 | `resources/esp32-ota/runtime/singular_blockly_ota.cpp` | 已配對的專案每次編譯前寫進 `src/singular_blockly_ota.cpp`（有受管理標記，沒有標記的檔案不碰）。用 `initVariant()` 在 `setup()` 前開背景工作，所以學生程式卡住也能上傳。 |
| 設定韌體 | `resources/esp32-ota/service/main.cpp` | 在 globalStorage 的暫存專案編譯、USB 燒錄；序列埠指令 `hello`／`scan`／`provision`／`clear`。 |
| 序列交接 | `resources/esp32-ota/serial_session.py` | 用 PlatformIO 的 Python（pyserial）執行，指令從 stdin 讀，不放命令列。 |
| 擴充端 | `src/services/esp32Ota*.ts`、`src/webview/esp32OtaMessageController.ts` | 設定、配對、機密、上傳與設定流程。 |
| 上傳器整合 | `src/services/arduinoUploader.ts` | `Esp32OtaBuildHooks`：編譯前注入、決定走不走 Wi-Fi、推送 `firmware.bin`；快速重燒（spec 077）一樣有效。 |

`resources/` 不進 VSIX；webpack 把 `resources/esp32-ota/` 複製到 `dist/esp32-ota/`，擴充套件從那裡讀取。

### 板上協定 v1

- 埠 8266，mDNS 主機名 `sb-esp32-<MAC 後 6 碼>`，服務 `_singular-ota._tcp`。
- `GET /api/v1/health`、`POST /api/v1/upload`（原始 body，`X-Singular-Content-Sha256`）、`POST /api/v1/reset`。
- 每個請求帶 `Authorization: Bearer <token>`、`X-Singular-Device-Id`、`X-Singular-Protocol-Version: 1`；token 以固定時間比對。
- 板子寫入閒置的 OTA 分割區，SHA-256 相符才切換；新程式開機後 OTA 服務起來（或 30 秒後）才標記有效，否則 bootloader 退回舊版（`verifyRollbackLater()` 回傳 true）。
- 上傳後電腦等 health 回報的 `appSha256` 等於剛送的雜湊（25 秒內），否則回報「新程式沒有啟動」。

## 安全

- Wi-Fi 密碼與 OTA token 只存在 VS Code SecretStorage 與板子的 NVS（namespace `sb_ota`）。
- 不寫進專案檔、建置輸出或日誌，不送到 WebView；交給序列腳本時走 stdin。
- 清除時若 USB 上的板子不是配對的那塊，拒絕清除。

## 與其他功能共存

- **RC（ESP-NOW）**：RC 積木產生的程式在改 Wi-Fi 前會問 weak `_sbOtaKeepWifiForRc(channel)`。只有已連上的 Wi-Fi 剛好在 RC 頻道時保留 Wi-Fi；否則 RC 優先，這次開機暫停 Wi-Fi 上傳，錯誤訊息會說明。
- **學生自己的 Wi-Fi 積木**：OTA 執行碼不呼叫 `WiFi.disconnect()`。學生程式連到別的網路時，OTA 服務跟著在那個網路上回應；連線失敗時 OTA 會每 5 秒再試記住的網路。

## 大小

ESP32 預設分割區每個 app 槽 1.25 MB。容器內實測：OTA 執行碼加一般學生程式約 790–815 KB（ESP32 約 62%、C3 約 60%）；空程式約 230 KB，OTA 執行碼本身約多 550 KB（WebServer、Update、mDNS、Wi-Fi）。超過槽大小時回報「程式太大，不能用 Wi-Fi 上傳」。

## 驗證

- `src/test/services/esp32Ota.test.ts`：注入器、設定、上傳器、設定韌體、設定流程、執行碼與 RC 契約。
- 容器內 PlatformIO 實際編譯兩種板子的執行碼與設定韌體。
- 雲端截圖：USB 狀態膠囊與設定對話框的淺色、深色、窄視窗。
- Ray 在 Mac 用實體 ESP32 DevKit 與 Super Mini 測試（發布門檻）。
