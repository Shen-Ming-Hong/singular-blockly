# 模型：使用者和 AI 同時改積木

`ExternalEditConflict.tla` 描述使用者在編輯器改積木、AI 同時改 `blockly/main.json` 時的所有先後順序（spec 090）。每份程式用「包含哪些修改」表示。4 條性質都成立。

## 對應的程式

| 模型動作 | 程式位置（沒註明的都在 `src/services/workspaceCandidateService.ts`） |
| --- | --- |
| `UserEdit`、`AutoSave` | WebView 自動存檔 → `recordValidDocument()` → `commitValidDocument()`，擋下時是 `holdEditorSave()` |
| `AgentRead`、`AgentWrite` | AI 讀檔、根據讀到的版本寫檔；讀的可能是舊版本 |
| `Validate` | `processObservedCandidate()`、`checkCandidate()`；`media/js/workspaceConflict.js` 的 `reportEditor()` |
| `Decide` | `processValidatedCandidate()` 的 `decide()`、`startConflict()`、`updateConflict()`、`backUpEditsBeforeLoad()` |
| `LoadIntoEditor`、`Commit` | `media/js/blocklyEdit.js` 的 `handleWorkspaceLoadMessage()`；提交失敗時 `restoreLiveWorkspace()` |
| `Choose` | `resolveConflict()`、`applyChoice()` |
| `Reload` | 關閉再打開編輯器：`markChannelsLoading()`、`seedInitialValidDocument()`、`resumeConflict()` |

簡化：3 次使用者修改、3 次 AI 寫檔、1 次重新開啟；「根據舊版本」的時間限制用「可能認得出、也可能認不出」表示。使用者回答對話框之前，300 ms 的自動存檔已經跑完。沒有建模：壞掉的外部內容（隔離與復原）、拖曳、寫入失敗（在 [workspace-save-queue](../workspace-save-queue/README.md)），以及編輯器關著、或外部剛寫完還沒被發現就重新開啟的情況（那時檔案的內容就是程式）。

## 性質

| 性質 | 白話 |
| --- | --- |
| `NothingLost` | 任何時刻，每一筆修改都在畫面、`main.json` 或備份裡 |
| `ScreenMatchesDisk` | 都處理完、沒有在問的時候，畫面和檔案一樣 |
| `AsksOnlyForBoth` | 只有兩邊都改過才會問 |
| `HeldIsSettled`（活性） | 擋下的存檔最後一定會處理 |

## 每個做法都需要

把 `.cfg` 的常數改成 `FALSE` 再跑：

| 常數 | 不成立的性質 |
| --- | --- |
| `Hold`（不認得的內容不覆寫） | `NothingLost` |
| `Recheck`（載入前確認畫面沒有再改） | `NothingLost` |
| `SilentCopy`（沒問就換掉之前先留一份） | `NothingLost` |
| `Record`（擋下的存檔與還沒選的衝突寫進磁碟） | `NothingLost` |
| `KeepAfterLoad`（載入後又改了就不還原畫面） | `NothingLost` |
| `Stale`（認出根據舊版本寫的內容） | 都成立：有備份保底，差別是不會停下來問 |

寫程式時模型找到、已經修好的兩個漏洞：驗證回報之後才擋下的存檔比回報新，卻被舊的回報取代；重新開啟後忘了使用者剛存過的修改，AI 用舊版本寫檔就沒有留備份。
