# 訊息約定：090

Extension Host 與主編輯器：

| 方向 | 訊息 | 欄位 |
| --- | --- | --- |
| 編輯器 → Host | `workspaceCandidateValidationResult` | `valid: true` 時新增 `editorDocument`：畫面此刻的程式；空白時不帶 |
| Host → 編輯器 | `loadWorkspace`（`source: 'validatedCandidate'`） | 新增 `force`；沒有時，畫面和上次回報（或上次載入）不同就不載入 |
| 編輯器 → Host | `workspaceLiveLoadResult` | `success: false` 時可帶 `editorDocument`（回報之後又改了）或 `editorBusy: true`（正在拖曳） |
| 編輯器 → Host | `workspaceEditorIdle` | 拖曳結束，重新處理延後的外部內容 |
| Host → 編輯器 | `workspaceConflict` | `conflictId`、`canCompare`、`editorChanges?`、`externalChanges?`（重新開啟後不知道共同基準時不帶） |
| 編輯器 → Host | `workspaceConflictChoice` | `conflictId`、`choice`：`editor`、`external`、`compare` |
| Host → 編輯器 | `workspaceConflictResolved` | `conflictId`、`choice`、`backupName` |

Host 與比較頁：`blockDiffLoad` 新增 `workspaceConflict: { conflictId }`；比較頁回 `workspaceConflictChoice`（`editor` 或 `external`）。

狀態檔 `workspace-validation-status.json`：`status` 新增 `conflict`、`user-kept-editor`，兩者都附英文 `message`。
