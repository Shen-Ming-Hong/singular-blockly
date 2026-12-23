# 資料模型

> 說明會長期保存或跨元件傳遞的資料，以及各自的正式定義在哪裡。欄位以程式的型別為準，這裡不複製完整 interface。
> 最後更新：2026-12-22

## 工作區檔案 `blockly/main.json`

型別為 `WorkspaceDocument`（`src/types/workspaceValidation.ts`），給 AI 與外部工具用的 schema 在 `resources/project-skills/singular-blockly/canonical/references/`。

| 欄位 | 內容 |
| --- | --- |
| `workspace` | `Blockly.serialization.workspaces.save()` 的結果。匯入的積木包也存在這裡的 `customBlocks` |
| `board` | `none`、`uno`、`nano`、`mega`、`esp32`、`supermini`、`cyberbrick`、`txt` |
| `txtVirtualControls` | 只有 `board` 為 `txt` 時存在（`src/types/txtVirtualControls.ts`） |

- 舊專案的 `arduino_uno`、`arduino_nano`、`arduino_mega`、`esp32_super_mini` 由 `normalizeWorkspaceBoardId()` 轉成現行名稱，不要在新檔案使用。
- 主題與語言是設定，不寫進 `main.json`。
- 所有寫入都經過 `WorkspaceCandidateService`，與 `blockly/main.json.bak` 一起提交，見[Workspace 安全防護](../04-quality-testing/workspace-safety.md)。

## 同一資料夾的其他檔案

| 路徑 | 用途 |
| --- | --- |
| `blockly/backup/<名稱>.json` | 備份。手動為 `backup_YYYYMMDD_HHMMSS`，還原前自動建立的為 `auto_restore_*`；名稱以 `isSafeBackupName()` 檢查 |
| `blockly/main.invalid.json`、`main.invalid.<時間>-<世代>.json` | 沒通過驗證而隔離的外部修改，歷史最多 5 份 |
| `blockly/.singular-blockly/workspace-validation-status.json` | 最近一次外部修改的驗證結果，供 AI 代理讀取 |

## 產生的專案檔案

| 開發板 | 程式 | 其他 |
| --- | --- | --- |
| Arduino 類 | `src/main.cpp` | `platformio.ini`（函式庫、編譯旗標由產生器的 `lib_deps_`、`build_flags_`、`lib_ldf_mode_` 提供） |
| CyberBrick | `src/rc_main.py` | 不使用 `platformio.ini` |
| TXT | `src/main.py` | 不使用 `platformio.ini` |

`platformio.ini` 由使用者和擴充功能共用（spec 089，`src/services/platformioIni.ts`）：

- 擴充功能寫入的板子設定、函式庫、編譯旗標記在環境區段裡的 `; Managed by Singular Blockly` 註解，之後只更新或移除這些；其他內容一律保留。
- 重開編輯器不改檔案。換板只換環境名稱、`platform`、`board`、`framework`；換到不同晶片時，`board_build.*`、`upload_speed` 等只適用原晶片的設定改成 `; Singular Blockly kept for <平台>:` 註解，換回來時恢復。
- 使用者自己指定的函式庫版本或來源優先，不另加一份。
- 換到 CyberBrick、TXT 或 None 時會刪除整個檔案，包含使用者的內容。
- WebView 送出的每個 `updateCode` 都要用 `getGeneratedBuildSettings()` 帶函式庫清單。

產生器狀態定義在 `media/blockly/generators/{arduino,micropython,txt}/index.js`；開發板腳位在 `media/blockly/blocks/board_configs.js`。

## Extension 與 WebView 的訊息

兩邊只透過 `postMessage` 溝通，以 `command` 區分。WebView 送出的指令以 `src/webview/messageHandler.ts` 的 `switch` 為準，送往 WebView 的處理在 `media/js/blocklyEdit.js`。有型別與驗證函式的訊息在 `src/types/`：

| 檔案 | 訊息 |
| --- | --- |
| `workspaceValidation.ts` | 候選驗證、正式載入與初次載入結果，以及 `WorkspaceValidationIssueCode`（期限 10 秒） |
| `arduino.ts` | Arduino 上傳與 Monitor |
| `cyberbrickUpload.ts` | CyberBrick 上傳設定 |
| `previewMessages.ts` | 備份預覽 |
| `feedback.ts` | 回饋資料；訊息見[使用者回饋服務](../06-features/user-feedback.md) |

## 設定與本機狀態

- 有公開設定介面的項目以 `package.json` 的 `contributes.configuration` 為準。
- `.vscode/settings.json` 另保存 `singular-blockly.theme`、`singular-blockly.language`、`singular-blockly.autoBackupEnabled`、`singular-blockly.autoBackupInterval`（`src/services/settingsManager.ts`）。
- 密碼、OTA token、回饋秘密與學院通行證只存 SecretStorage，不寫進設定或工作區檔案。

## 專案 Skill

安裝在使用者專案的 manifest 與狀態檔型別在 `src/types/projectSkill.ts`，行為見[Agent Skills](../06-features/agent-skills.md)。
