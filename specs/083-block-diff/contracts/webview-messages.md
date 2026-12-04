# WebView 訊息契約

所有新訊息只在實驗設定開啟時由 WebView 送出；Host 收到時仍再檢查設定，關閉時忽略並記錄 `log('…', 'warn')`。舊版 WebView 不認得新訊息時直接忽略。

## 主編輯器 → Host

| command | 內容 | 說明 |
| --- | --- | --- |
| `openBlockDiff` | `{ left: VersionRef, right: VersionRef, currentState?, board? }` | 開啟或聚焦比較分頁；`currentState` 是主編輯器當下狀態 |
| `getBackupStates` | `{ requestId, names: string[] }`（最多 20） | 讀備份的工作區狀態供差異數計算 |
| `renameBackup` | `{ name, newName }` | 改名，不覆蓋同名 |
| `updateAutoBackupSettings` | `{ interval, enabled? }` | 既有訊息加上可選的 `enabled` |
| `blockDiffRestoreResult` | `{ requestId, ok, restoredKeys, notes[], error? }` | 回報套用結果，Host 轉給比較分頁 |

## Host → 主編輯器

| command | 內容 | 說明 |
| --- | --- | --- |
| `backupListResponse` | 既有欄位＋`blockDiffEnabled`、`autoBackupEnabled` | 清單開啟時決定用舊或新備份管理 |
| `backupStatesResponse` | `{ requestId, states: { [name]: { state, board } \| { error } } }` | |
| `backupRenamed` | `{ name, newName, success, error?, exists? }` | |
| `blockDiffApplyRestore` | `{ requestId, baseState, keys: string[] }` | 主編輯器以 `baseState`（左側）對即時工作區計算並套用 |
| `blockDiffUndo` | `{ requestId }` | 撤回最近一次由比較分頁發起的還原（只在它仍是復原堆疊最上層時） |

## 比較分頁 → Host

| command | 內容 | 說明 |
| --- | --- | --- |
| `blockDiffReady` | `{}` | 頁面載入完成，Host 送 `blockDiffLoad` |
| `blockDiffSelectVersions` | `{ left, right }` | 換版本 |
| `blockDiffRestore` | `{ requestId, keys }` | 只在右側是 `current` 時接受 |
| `blockDiffUndo` | `{ requestId }` | |
| `blockDiffFullRestore` | `{ name }` | 已在頁內確認；Host 走既有 `restoreBackup`（confirmed: true，含還原前自動備份） |
| `log`、`themeChanged` | 同預覽面板 | |

## Host → 比較分頁

| command | 內容 |
| --- | --- |
| `blockDiffLoad` | `{ versions: ProgramVersion[]（不含 state 的清單）, left: ProgramVersion, right: ProgramVersion, canRestore, theme, enabled }` |
| `blockDiffCurrentChanged` | `{ state, board }`（主編輯器存檔後） |
| `blockDiffRestoreResult` | 轉送主編輯器的結果 |
| `blockDiffDisabled` | 設定被關閉，頁面停用還原並提示 |
| `loadError` | `{ error }` |

`VersionRef` = `{ kind: 'current' } | { kind: 'backup', name: string }`；`name` 一律經 `isSafeBackupName` 檢查。
