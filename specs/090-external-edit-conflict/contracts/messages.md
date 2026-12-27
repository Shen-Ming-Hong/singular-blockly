# 訊息約定：090

Extension Host 與主編輯器：

| 方向 | 訊息 | 欄位 |
| --- | --- | --- |
| 編輯器 → Host | `saveWorkspace` | 新增 `saveId`（遞增整數） |
| Host → 編輯器 | `workspaceSaveResult` | `saveId`、`saved`；`saved: false` 代表還沒進磁碟 |
| Host → 編輯器 | `loadWorkspace`（`source: 'validatedCandidate'`） | 新增 `force`；沒有時編輯器先檢查未存檔的修改 |
| 編輯器 → Host | `workspaceLiveLoadResult` | `success: false` 時可帶 `editorDocument`（有未存檔的修改）或 `editorBusy: true`（正在拖曳） |
| 編輯器 → Host | `workspaceEditorIdle` | 拖曳結束，重新處理延後的外部內容 |
| Host → 編輯器 | `workspaceConflict` | `conflictId`、`editorChanges`、`externalChanges`、`canCompare` |
| 編輯器 → Host | `workspaceConflictChoice` | `conflictId`、`choice`：`editor`、`external`、`compare` |
| Host → 編輯器 | `workspaceConflictResolved` | `conflictId`、`choice`、`backupName` |

Host 與比較頁：`blockDiffLoad` 新增 `workspaceConflict: { conflictId }`；比較頁回 `workspaceConflictChoice`（`editor` 或 `external`）。

狀態檔 `workspace-validation-status.json`：`status` 新增 `conflict`、`user-kept-editor`，兩者都附英文 `message`。
