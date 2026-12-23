# Serial Monitor 規格

> 來源：spec/037-cyberbrick-output-monitor（2026-01）、spec/038-arduino-serial-monitor（2026-01）、spec/067-managed-platformio-environment（2026-08）、spec/069-cyberbrick-editing-stability（2026-08）；2026-12 起 Arduino 監看改用真正的終端機

## 概述

**目標**：在 Blockly 編輯器中提供即時 Serial Monitor，讓使用者無需離開 VS Code 即可查看開發板的輸出，支援 CyberBrick (MicroPython) 與 Arduino (C++) 兩種板型。

**狀態**：✅ 完成

---

## 架構設計

### 板型對應

| 板型                     | 實作方式                 | 工具           |
| ------------------------ | ------------------------ | -------------- |
| CyberBrick               | `mpremote run` REPL 輸出 | managed Core 優先、provider fallback |
| Arduino (ESP32/UNO/Mega) | `pio device monitor`     | provider Core 優先、managed fallback |

### Monitor 按鈕

Monitor 按鈕僅在對應板型下顯示：

- **CyberBrick 板**：顯示 Monitor 按鈕
- **Arduino 板**：顯示 Monitor 按鈕
- 切換板型時按鈕會自動顯示/隱藏

---

## CyberBrick Output Monitor（037）

### 功能

- 開啟 VS Code Terminal，使用 `mpremote` 連接 CyberBrick 並顯示 stdout 輸出
- **自動偵測**：掃描 USB 裝置，識別 VID: 303A / PID: 1001（CyberBrick）
- **埠衝突處理**：上傳前自動關閉 Monitor 釋放 COM 埠，上傳完成後提示使用者重新開啟

### 自動裝置偵測

以 `mpremote connect list` 列出序列埠，再比對 VID／PID（`src/services/micropythonUploader.ts`）。

### 埠衝突管理

```
Monitor 開啟時點擊上傳 → 自動關閉 Monitor → 執行上傳 → 提示可重新開啟 Monitor
Monitor 未開啟時點擊上傳 → 直接執行上傳
```

---

## Arduino Serial Monitor（038）

### 功能

- 開啟 VS Code Terminal，使用 `pio device monitor` 連接 Arduino 開發板
- **自動決定 Baud Rate**：`platformio.ini` 有 `monitor_speed` 時由 PlatformIO 套用；沒有時用 `src/main.cpp` 的 `Serial.begin()` 數值，再沒有才用 9600。監看只讀這兩個檔案，不寫入
- **自動管理 Monitor 狀態**：上傳時自動關閉，上傳成功後自動重新開啟（上傳前已開啟）
- **安全程序邊界**：先要求 Workspace Trust，再以 VS Code Task 的 `ProcessExecution` 用參數陣列直接啟動選定 Core，不經過 shell、不拼接命令
- **真正的終端機**：`pio device monitor` 需要 TTY。用管線啟動時，macOS 與 Linux 的 PlatformIO 6.1.18、6.1.19 會因 `termios.error` 結束，6.2.0（2026-09-05）起在所有平台都直接拒絕。不可改回 `spawn` 加 Pseudoterminal
- **執行失敗**：程序以非零結束碼結束時，終端機留著顯示 PlatformIO 的錯誤原文，WebView 收到 `monitorError`（`CONNECTION_FAILED`）。裝置拔除時 PlatformIO 會自己重連，不會結束
- **關閉編輯器分頁**：監看會繼續執行；重開編輯器後再按監看，會先結束舊的再啟動

Arduino 與 CyberBrick monitor 都沿用雙 Core workload selection。只有程序真正啟動前的 missing executable、spawn、Python import、permission 或本機 Core store 損壞可 fallback 一次；裝置、serial、取消與程序啟動後錯誤不得改用另一 Core 重試。

### 上傳與 Monitor 狀態管理

| Monitor 狀態 | 上傳結果 | 上傳後 Monitor 狀態        |
| ------------ | -------- | -------------------------- |
| 開啟中       | 成功     | 自動重新開啟               |
| 開啟中       | 失敗     | 保持關閉（不遮蓋錯誤訊息） |
| 關閉         | 成功     | 保持關閉                   |

---

## 中文輸出與停止原因（069）

> 來源：specs/069-cyberbrick-editing-stability（2026-08）；交付紀錄：[PR #135](https://github.com/Shen-Ming-Hong/singular-blockly/pull/135)

- **UTF-8**：CyberBrick 的 Monitor 子程序帶 `PYTHONUTF8=1` 與 `PYTHONIOENCODING=utf-8`。它的 stdout 與 stderr 各用一個 `StringDecoder`，跨片段的中文字不會變成亂碼。不自動偵測 Big5／CP950。
- **停止原因只回報一次**：`manual_stop`、上傳前停止與 `user_closed` 是預期的停止，視為成功結束，不觸發 VS Code 的異常終止通知；只有 `device_disconnected`（CyberBrick）保留錯誤狀態與斷線警告；Arduino 的異常結束見上方「執行失敗」。停止訊息只由 Monitor service 發出，`messageHandler` 不另外補送。

---

## 共用 UI 行為

### 按鈕 Toggle

Monitor 按鈕為切換式（Toggle）：

- 點擊開啟 → 開啟 Terminal，按鈕顯示「關閉 Monitor」提示
- 點擊關閉 → 關閉 Terminal，釋放 COM 埠
- 手動關閉 Terminal → WebView 按鈕狀態自動同步為「已停止」

### i18n 訊息鍵

按鈕使用 `MONITOR_BUTTON_TITLE`、`MONITOR_BUTTON_STOP_TITLE`；找不到裝置與斷線使用 `MONITOR_DEVICE_NOT_FOUND`、`MONITOR_DEVICE_DISCONNECTED`。

---

## 相關文件

- [統一上傳 UI](../06-features/unified-upload-ui.md) - 上傳流程與 Monitor 狀態整合
- [CyberBrick MicroPython](../03-hardware-support/cyberbrick-micropython.md) - mpremote 工具
