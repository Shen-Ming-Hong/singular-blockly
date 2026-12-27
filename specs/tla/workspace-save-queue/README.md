# 模型：編輯器自動存檔的排隊與合併

`WorkspaceSaveQueue.tla` 描述編輯器存 `blockly/main.json` 時怎麼排隊、等待中的存檔怎麼合併成最新一筆，以及檔案監看會不會漏掉外部修改。10 條性質成立，1 條不成立是合併之前就有的行為（見最後一段）。

## 對應的程式

| 模型動作 | 程式位置（沒註明的都在 `src/services/workspaceCandidateService.ts`） |
| --- | --- |
| `Save` | `src/webview/messageHandler.ts` 的 `handleSaveWorkspace` → `recordValidDocument()`；`mergeAt` 是 `queuedSave` |
| `QueueTxn`、`RunTxn` | 其他呼叫 `runExclusiveWorkspaceTransaction()` 的地方：外部候選的提交、隔離與復原、初次載入的備份 |
| `StartSave`、`RenameMain`、`FinishSave` | `commitValidDocument()`：先寫 `main.json`，再寫 `.bak` |
| `FailSave`、`FailUnwritable` | `commitValidDocument()` 的 `catch`：還原兩個檔案；合併過的存檔由 `queueSave()` 由新到舊改寫被取代的內容，寫成功後最新一筆再試一次 |
| `HoldAtRename`、`StartSave` 的擋下分支 | `commitValidDocument()` 遇到編輯器不認得的內容：`holdEditorSave()` 另存備份、不覆寫（spec 090） |
| `ExternalWrite` | AI 代理或 git 改寫 `main.json`，包括改回編輯器以前存過的內容 |
| `Observe` | `scheduleCandidate()` 防抖 500 ms 後的 `processObservedCandidate()` |

簡化：最多 3 筆存檔、2 次外部改寫、1 筆其他交易、2 次暫時寫入失敗，另外任何一筆都可能永遠寫不進去（例如磁碟快滿）；擋下之後怎麼處理在 [external-edit-conflict](../external-edit-conflict/README.md)；關閉編輯器與 `dispose()`、直接複製檔案的備份還原都沒有建模。

## 性質

| 性質 | 白話 |
| --- | --- |
| `SavedMeansOnDisk` | 說「存好了」，那筆或更新的內容就真的完整寫進磁碟 |
| `LastSaveWins` | 都寫完之後，磁碟上是最後一筆存檔 |
| `OrderKept` | 存檔和其他交易的先後順序不變 |
| `ExternalEditKept` | 存檔或存檔失敗後的還原，都不會蓋掉編輯器不認得的外部修改 |
| `HeldOnlyForExternal` | 只有外部真的改過檔案，存檔才會被擋下 |
| `ExternalEditNoticed` | 留在磁碟上的外部修改一定會被發現，改回舊內容也算 |
| `BacklogBounded` | 磁碟再慢，等待中的存檔也不會越積越多 |
| `MergedSurvivesOneFailure` | 幾筆合併後只遇到一次寫入失敗，最多少掉最後一筆，不會整批都沒存到 |
| `NewestWritableOnDisk` | 最新內容永遠寫不進去時，磁碟留下寫得進去的最新一筆，和每一筆都寫一樣（沒有外部修改時） |
| `EverySaveAnswered`（活性） | 每一筆存檔最後都有結果 |

## 每個做法都需要

把 `.cfg` 的常數改成 `FALSE` 再跑，都會出現反例：

| 常數 | 不成立的性質 |
| --- | --- |
| `Coalesce`（合併等待中的存檔） | `BacklogBounded` |
| `Hold`（不蓋掉不認得的內容） | `ExternalEditKept` |
| `Barrier`（中間有其他交易就不合併） | `OrderKept` |
| `Fallback`（最新一筆失敗時改寫被取代的存檔） | `MergedSurvivesOneFailure`、`NewestWritableOnDisk` |

## 合併之前就有、沒有改的行為

- `NoSelfValidation` 不成立：上一筆剛寫好、下一筆正要寫時，監看讀到上一筆，會把自己的存檔多驗證一次。內容不會錯，驗證完發現檔案已經換掉就放棄。模擬慢磁碟的八種速度與編輯節奏都沒有發生，所以不為它加判斷。
