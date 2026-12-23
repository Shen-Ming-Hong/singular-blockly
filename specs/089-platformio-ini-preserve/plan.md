# 實作計畫：089 保留 platformio.ini 的使用者設定

**規格**：[spec.md](spec.md)

## 技術脈絡

- WebView 訊息格式不變，只補齊漏帶的欄位。不新增依賴、設定、指令或翻譯。
- Constitution：純函式（VIII）、最少需要的功能（III）、測試（VII）、繁中文件（IX）皆符合。

## 做法

- 新增純函式模組 `src/services/platformioIni.ts`，輸入檔案文字與需要的設定，輸出新文字：
  - `applyBoardConfig(content, boardConfig)`：重開與換板。
  - `syncManagedSettings(content, { libDeps, buildFlags, libLdfMode })`：上傳與改積木。
- 逐行編輯，不重新輸出整份檔案，註解與排版才留得住。
- 記錄格式：`; Managed by Singular Blockly (your own settings are kept): {JSON}`，放在環境標題下一行。JSON 的鍵是 `platform`、`board`、`framework`、`lib_deps`、`build_flags`、`lib_ldf_mode`，值是擴充功能上次寫入的內容。
- 換晶片時停用的設定：`; Singular Blockly kept for espressif32: board_build.partitions = huge_app.csv`。
- `SettingsManager.syncPlatformIOSettings` 與 `MessageHandler.handleUpdateBoard` 改呼叫上面兩個函式；後者的讀寫排進既有的 `codeWriteTail`。移除沒有呼叫者的 `syncLibraryDeps`（有同樣的錯）。
- `media/js/blocklyEdit.js` 換板時先用新板子產生一次程式再送 `updateBoard`，否則送出的是舊板子的函式庫；所有 `updateCode` 訊息改用同一個 `getGeneratedBuildSettings()` 帶函式庫清單。

## 替代方案

| 做法 | 不採用的原因 |
| --- | --- |
| 記錄存在 VS Code 的 workspaceState | 專案複製到別台電腦或 git 還原後就對不上 |
| 只在載入時不送 `updateBoard` | 沒有 `platformio.ini` 的專案不會建立；換板與改積木仍會清掉設定 |
| 改用 INI 套件讀寫 | 會丟掉註解與排版 |

## 驗證

單元測試（純函式＋訊息處理）、PlatformIO 6.1.19 解析結果、真實 VS Code 重開／改積木／換板。Ray 實機：ESP32 上傳一次。

## 回退

單一 PR，revert 即回到原行為；舊版會忽略多出的註解。
