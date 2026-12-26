# 模型：編輯器自動存檔的排隊與合併

`WorkspaceSaveQueue.tla` 描述編輯器存 `blockly/main.json` 時怎麼排隊、等待中的存檔怎麼合併成最新一筆，以及檔案監看會不會漏掉外部修改。7 條性質成立，1 條不成立是合併之前就有的行為（見最後一段）。

## 對應的程式

| 模型動作 | 程式位置（沒註明的都在 `src/services/workspaceCandidateService.ts`） |
| --- | --- |
| `Save` | `src/webview/messageHandler.ts` 的 `handleSaveWorkspace` → `recordValidDocument()`；`mergeAt` 是 `queuedSave` |
| `QueueTxn`、`RunTxn` | 其他呼叫 `runExclusiveWorkspaceTransaction()` 的地方：外部候選的提交、隔離與復原、初次載入的備份 |
| `StartSave`、`RenameMain`、`FinishSave` | `commitValidDocument()`：先寫 `main.json`，再寫 `.bak` |
| `FailSave` | `commitValidDocument()` 的 `catch`：還原兩個檔案；合併過的存檔由 `recordValidDocument()` 補寫一次，再失敗才回報 |
| `ExternalWrite` | AI 代理或 git 改寫 `main.json`，包括改回編輯器以前存過的內容 |
| `Observe` | `scheduleCandidate()` 防抖 500 ms 後的 `processObservedCandidate()` |

簡化：最多 3 筆存檔、2 次外部改寫、1 筆其他交易、2 次寫入失敗；交給驗證之後的流程、關閉編輯器與 `dispose()`、直接複製檔案的備份還原都沒有建模。

## 性質

| 性質 | 白話 |
| --- | --- |
| `SavedMeansOnDisk` | 說「存好了」，那筆或更新的內容就真的完整寫進磁碟 |
| `LastSaveWins` | 都寫完之後，磁碟上是最後一筆存檔 |
| `OrderKept` | 存檔和其他交易的先後順序不變 |
| `ExternalEditNoticed` | 留在磁碟上的外部修改一定會被發現，改回舊內容也算 |
| `BacklogBounded` | 磁碟再慢，等待中的存檔也不會越積越多 |
| `MergedSurvivesOneFailure` | 幾筆合併後只遇到一次寫入失敗，最多少掉最後一筆，不會整批都沒存到 |
| `EverySaveAnswered`（活性） | 每一筆存檔最後都有結果 |

## 每個做法都需要

把 `.cfg` 的常數改成 `FALSE` 再跑，都會出現反例：

| 常數 | 不成立的性質 |
| --- | --- |
| `Coalesce`（合併等待中的存檔） | `BacklogBounded` |
| `Barrier`（中間有其他交易就不合併） | `OrderKept` |
| `RetryMerged`（合併過的存檔失敗時補寫一次） | `MergedSurvivesOneFailure` |

## 合併之前就有、沒有改的行為

- `NoSelfValidation` 不成立：上一筆剛寫好、下一筆正要寫時，監看讀到上一筆，會把自己的存檔多驗證一次。內容不會錯，驗證完發現檔案已經換掉就放棄。模擬慢磁碟的八種速度與編輯節奏都沒有發生，所以不為它加判斷。
- 外部修改後 500 ms 內剛好有一筆存檔寫入失敗，還原時會把外部內容記成自己寫的，之後不再驗證。
