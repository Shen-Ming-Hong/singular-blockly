# Host ↔ WebView 訊息（spec 085）

所有 `requestId` 必須符合 `^[A-Za-z0-9._:-]{1,128}$`，且等於 Host 目前進行中的那一次匯入；不符就忽略並記錄。

## Host → 主編輯器
| command | 欄位 | 說明 |
| --- | --- | --- |
| `blockImportStart` | `requestId`, `fragment`, `origin{kind,label}`, `projectName`, `previewAvailable` | 開始一次匯入 |
| `blockImportBackupResult` | `requestId`, `ok`, `name?`, `error?` | 匯入前備份結果 |
| `blockImportPreviewDecision` | `requestId`, `decision: 'add'\|'cancel'` | 預覽分頁的決定 |

## 主編輯器 → Host
| command | 欄位 | 說明 |
| --- | --- | --- |
| `blockImportBackup` | `requestId`, `state`, `board` | 使用者按了加入，請 Host 先建備份 |
| `blockImportPreview` | `requestId`, `state`, `board` | 開預覽（`state` 是合併後的工作區） |
| `blockImportDone` | `requestId`, `outcome`, `code?`, `detail?`, `summary?{added,updated,reused,renamed,blockCount}` | 結束（套用、取消或拒絕） |

## Host → 比較分頁
既有 `blockDiffLoad` 多帶 `importPreview: true`；畫面顯示「加入」「取消」。

## 比較分頁 → Host
| command | 欄位 | 說明 |
| --- | --- | --- |
| `blockImportPreviewDecision` | `decision` | 按了加入或取消；關閉分頁時 Host 視為 `cancel` |
