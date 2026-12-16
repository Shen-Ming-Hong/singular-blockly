# Host ↔ WebView 訊息（spec 085）

所有 `requestId` 必須符合 `^[A-Za-z0-9._:-]{1,128}$`，且等於 Host 目前進行中的那一次匯入；不符就忽略並記錄。

## Host → 主編輯器
| command | 欄位 | 說明 |
| --- | --- | --- |
| `blockImportStart` | `requestId`, `fragment`, `origin{kind,label}`, `projectName`, `previewAvailable` | 開始一次匯入 |
| `blockImportBackupResult` | `requestId`, `ok`, `name?`, `error?` | 匯入前備份結果 |
| `blockImportPreviewDecision` | `requestId`, `decision: 'add'\|'cancel'\|'unavailable'` | 預覽分頁的決定；`unavailable` 表示比較分頁打不開（設定關閉），確認框重新出現且不再顯示「預覽」 |

## 主編輯器 → Host
| command | 欄位 | 說明 |
| --- | --- | --- |
| `blockImportBackup` | `requestId`, `state`, `board` | 使用者按了加入，請 Host 先建備份 |
| `blockImportPreview` | `requestId`, `state`, `board` | 開預覽（`state` 是合併後的工作區） |
| `blockImportDone` | `requestId`, `outcome`, `code?`, `detail?`, `projectBoard?`, `summary?{added,updated,reused,renamed,blockCount}` | 結束（套用、取消或拒絕）；板子不符時 `detail` 是片段的板子名稱、`projectBoard` 是專案的 |
| `blockImportRequest` | （無） | 工具列「匯入積木片段…」按鈕，Host 執行同一個指令（不需要 `requestId`） |

## Host → 比較分頁
既有 `blockDiffLoad` 多帶 `importPreview: { requestId }`，右邊版本是 `{ kind: 'candidate' }`（只在 Host 記憶體裡，比較頁送來的版本選擇不接受 `candidate`），`canRestore` 一律 `false`；畫面隱藏版本選單與還原按鈕，只顯示「加入」「取消」。

## 比較分頁 → Host
| command | 欄位 | 說明 |
| --- | --- | --- |
| `blockImportPreviewDecision` | `requestId`, `decision` | 按了加入或取消；`requestId` 不符就忽略。Host 收到後關閉比較分頁；直接關閉分頁時 Host 視為 `cancel` |
