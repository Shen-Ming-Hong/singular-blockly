# 實作計畫：087 已記住的 Wi-Fi 清單與新增 Wi-Fi（第一階段）

**規格**：[spec.md](spec.md)　**基底**：PR 405（spec 086）

## 技術脈絡

- Extension Host（TypeScript 6、Mocha／Sinon）、WebView（`media/js/blocklyEdit.js`、`media/css/blocklyEdit.css`）、ESP32 Arduino 韌體（設定韌體與 OTA 執行碼）、CyberBrick MicroPython agent。
- 不新增依賴、設定或指令。

## 做法

### 板子回報清單（只有名稱）

| 來源 | ESP32 | CyberBrick |
| --- | --- | --- |
| Wi-Fi 在線 | 執行碼 `GET /health` 加 `nets`（runtime 1.1.0） | agent `/api/v1/health` 加 `nets`（agent 1.8.2，Wi-Fi 上傳時自動升級） |
| USB | 設定韌體 `hello` 回覆加 `nets` | `CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT` 印出 `nets`（每次 USB 上傳、USB 讀取都會跑） |
| 設定完成 | `provision` 回覆加 `nets` | 設定後讀回 |

### 電腦保存（不含密碼）

- ESP32：`PairedEsp32Device.knownNetworks = { ssids, checkedAt, source }`，存在 workspaceState。新設定不再把 Wi-Fi 密碼存進 SecretStorage（舊資料仍在移除板子時刪除）。
- CyberBrick：`CyberBrickDeviceWifiStatus` 加 `knownNetworks`、`knownNetworksSeenAt`；新的觀察沒有清單（舊 agent）時保留上一次的清單與時間。

### 新增 Wi-Fi（只走 USB）

- ESP32 設定韌體 `provision` 改成合併：讀出板子上的網路，新網路放第一、同名覆蓋、`replace` 指定的移除；合併後超過 5 個回 `{"ok":false,"error":"full","nets":[…]}`，不寫入。`hello` 先讀到清單，擴充端在送出前就能擋下。
- 綁定板子：請求帶 `deviceId`，USB 讀到的身分不符時回 `usb-device-mismatch`，不寫入。
- CyberBrick：`buildCyberBrickRememberedNetworksScript` 加 `replace` 與滿額檢查；佈署 agent 前先用設定檢查腳本讀清單與身分，滿了又沒選取代就停止。

### WebView

- 兩種裝置卡共用 `createKnownWifiDisclosure()`：橫跨整張卡、`button[aria-expanded]`、展開狀態存在記憶體（以 deviceId 為鍵），即時重畫保留。
- ESP32：「＋ 新增 Wi-Fi」切到既有表單的綁定模式（專注畫面、標題含板子名稱、保留說明、存滿時的單選清單）；「＋ 新增板子」開未綁定的表單；移除「更換 Wi-Fi 或重新用 USB 設定」。
- CyberBrick：「＋ 新增 Wi-Fi」打開既有新增表單的綁定模式（`targetDeviceId` + `expectedDeviceId`），名稱欄隱藏。
- 窄視窗：卡片按鈕移到資訊下方。

## 驗證

- 單元：合併／取代／滿額（TS 與板上腳本字串）、`hello`/health 解析、清單保存與舊資料相容、WebView 訊息不含密碼。
- PlatformIO 編譯設定韌體與執行碼（esp32dev、ESP32-C3）。
- 雲端 VS Code 截圖：卡片收合／展開／離線、新增畫面、存滿（亮／暗／窄）。
- Ray 實機：ESP32 與 CyberBrick 各新增一次、存滿取代一次、別台電腦加的網路保留。

## 回退

單一 PR，revert 即回到 086 的行為；板上 NVS 格式不變（`s0..s4`／`p0..p4`、`NETS`），新舊擴充互通。
