# 統一上傳 UI

> 整合自 specs/026-unified-upload-ui、specs/067-managed-platformio-environment 、specs/042-upload-error-clarity 與 specs/076-upload-download-progress；沒改程式時的快速上傳見[快速重新上傳](upload-build-cache.md)

## 概述

**目標**：統一 Arduino C++ 與 MicroPython 上傳 UI，提供一致的使用體驗

**狀態**：✅ 完成

---

## 設計原則

1. **統一入口**：所有板子使用相同的上傳按鈕
2. **智慧判斷**：根據板子類型自動選擇上傳流程
3. **即時回饋**：Toast 訊息顯示當前階段

---

## 上傳流程

Extension 會在 `onStartupFinished` 後背景初始化 Singular managed Core，開啟 Blockly 編輯器時再次檢查；上傳端仍呼叫冪等 `ensureReady()` 作最後防線，因此第一次上傳通常不必才開始下載工具。背景失敗不阻止編輯器開啟。

`src/webview/messageHandler.ts` 的 `handleRequestUpload()` 收到 `requestUpload` 後，先關閉執行中的 Monitor，再依 `getBoardLanguage()`（`src/types/arduino.ts`）選擇上傳器。TXT Controller 走自己的 `txtUpload` 訊息，見 [TXT Controller](../03-hardware-support/txt-controller.md)。

| 開發板 | 上傳器 | 階段（`stage`） |
| --- | --- | --- |
| Uno、Nano、Mega、ESP32、Super Mini | `ArduinoUploader` | `syncing`、`saving`、`checking_pio`、`compiling`、`uploading`、`completed` |
| CyberBrick（USB） | `MicropythonUploader` | `preparing`、`checking_tool`、`installing_tool`、`connecting`、`resetting`、`uploading`、`restarting`、`completed` |
| CyberBrick（Wi-Fi） | `CyberBrickOtaUploader` | 見 [CyberBrick MicroPython](../03-hardware-support/cyberbrick-micropython.md) |

### Arduino

- 編譯與上傳是同一次 `pio run -t upload`，由 PlatformIO 偵測連接埠。上傳前不先偵測開發板，也沒有「只編譯」模式：沒接板子時會先編譯完，再回報找不到裝置，讓學生至少知道程式能不能編譯。
- 先使用 PlatformIO／PIOArduino provider Core；只有程序啟動前的本機 runtime 錯誤可以換到 managed Core 一次。上傳程序啟動後的任何錯誤都不換 Core 重傳。
- `pio pkg install`、編譯與上傳前都要求 Workspace Trust。

### CyberBrick（USB）

- 以 managed Core 內固定版本的 `mpremote` 為主，不要求系統 Python；provider penv 只作備援。
- 程式寫到裝置的 `/app/rc_main.py` 後重新啟動。裝置、序列埠、取消與程序啟動後的錯誤都不換 Core 重傳。

---

## 上傳錯誤分類（042）

> 來源：specs/042-upload-error-clarity（2026-02）

Arduino 失敗時先分成編譯失敗與上傳失敗。上傳失敗再由 `ArduinoUploader.classifyUploadError()` 依 PlatformIO 輸出分類，WebView 對應到以下翻譯鍵：

| 情況 | 翻譯鍵 |
| --- | --- |
| 編譯失敗 | `ERROR_ARDUINO_COMPILE_FAILED` |
| 沒有偵測到開發板 | `ERROR_ARDUINO_NO_DEVICE` |
| 連接埠被占用 | `ERROR_ARDUINO_PORT_BUSY` |
| 上傳時斷線 | `ERROR_ARDUINO_DEVICE_DISCONNECT` |
| 上傳逾時 | `ERROR_ARDUINO_UPLOAD_TIMEOUT` |
| 連線失敗 | `ERROR_ARDUINO_UPLOAD_CONNECTION` |
| 其他上傳錯誤 | `ERROR_ARDUINO_UPLOAD_FAILED` |
| 找不到 PlatformIO | `ERROR_ARDUINO_PIO_NOT_FOUND` |

Windows 路徑過長另以錯誤碼 `path-too-long` 回報，並顯示選擇較短資料夾的通知（見 [PlatformIO 診斷](platformio-diagnostics.md)）。

---

## 套件下載與安裝進度（076）

> 來源：specs/076-upload-download-progress（2026-11）；交付紀錄：[PR #302](https://github.com/Shen-Ming-Hong/singular-blockly/pull/302)

首次上傳會先執行 `pio pkg install`，ESP32 在 Windows 實測約 15 分鐘。進度提示只顯示一句短標籤、百分比、進度條與經過時間；PlatformIO 的原始訊息經隱私化後寫到輸出面板。

- **量測方式**（`src/services/packageInstallProgress.ts`）：每秒加總這次新出現的下載檔、`pkg-installing-*` 暫存資料夾的最大大小，以及新的 packages／platforms 資料夾，再除以該開發板的預估量 `PACKAGE_INSTALL_ESTIMATED_BYTES`。只算下載會在 2 分鐘時就停住，因為大部分時間花在解壓與複製。
- **階段**：`download`、`install`、`finishing`。新階段持續 3 秒才切換標籤，避免小套件造成閃爍。百分比不倒退；達到 95% 時改成 `finishing` 與不定進度條，不會卡在一個數字。
- **沒有預估量**的開發板顯示不定進度條，不顯示數字。更換 PlatformIO 平台版本時要重新量測預估量；套件準備完成的 log 會記錄 `measuredBytes`。
- **訊息**：`uploadProgress` 的可選欄位 `packages: { phase, percent }`，`percent` 為 `null` 表示不定。
- **無障礙**：進度條用 `role="progressbar"`，以標籤為名稱；不定進度省略 `aria-valuenow`。
- Windows 上開啟中的檔案用路徑查大小會落後，所以下載檔改由檔案 handle 讀取大小。

---

## 相關文件

- [CyberBrick MicroPython](../03-hardware-support/cyberbrick-micropython.md) - MicroPython 上傳細節
- [快速備份](quick-backup.md) - Toast 通知元件
- [Serial Monitor](serial-monitor.md) - Monitor 與上傳的埠衝突管理
