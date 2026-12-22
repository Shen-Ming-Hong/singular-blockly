# 使用者回饋服務

> 來源：specs/070-user-feedback（2026-08，[PR #142](https://github.com/Shen-Ming-Hong/singular-blockly/pull/142)）、specs/075-feedback-redaction（2026-11，[PR #295](https://github.com/Shen-Ming-Hong/singular-blockly/pull/295)）。正式環境的值、部署與回復以[部署手冊](../../feedback-deployment.md)為準；修改流程見 `maintain-feedback-service` 技能。

## 用途與邊界

讓沒有 GitHub 帳號的使用者在 VS Code 內送出回饋、查看進度、補充與刪除。這是使用者主動送出的支援資料，不是遙測：開啟或填寫表單不會連網，送出前一定顯示完整內容並要求確認。第一版沒有通知、電子郵件、離線同步或管理後台；補充訊息只接受文字。

| 部分 | 位置 | 責任 |
| --- | --- | --- |
| WebView | `media/js/feedback.js`、`src/webview/feedbackPanel.ts` | 表單與「我的回饋」；`connect-src 'none'`，不持有秘密 |
| Extension Host | `src/services/feedback*.ts` | 收集診斷、遮蔽、保存秘密、呼叫 API |
| Worker | `workers/feedback/` | API、備援入口網站、GitHub webhook、每分鐘的 outbox 排程；不進 VSIX |
| D1／R2 | `workers/feedback/migrations/`、`workers/feedback/src/storage/` | 結構化資料與 outbox；私有截圖 |
| 私密 repo | `singular-blockly-feedback` | 維護者工作副本 |

入口是 Blockly 工具列的回饋按鈕、命令 `singular-blockly.provideFeedback`／`showMyFeedback`，以及 VS Code 的 `issue/reporter` 選單。診斷等工具的回報流程也導向同一份表單。

## 契約

以下檔案由 `npm run feedback:contracts` 和程式比對，修改時要一起更新：

- [openapi.yaml](user-feedback-contracts/openapi.yaml)：公開 API
- [webview-messages.md](user-feedback-contracts/webview-messages.md)：WebView 訊息、預覽確認綁定與顯示規則
- [github-commands.md](user-feedback-contracts/github-commands.md)：私密 repo 的 `/feedback` 命令與標籤

長度上限在 `src/types/feedback.ts` 的 `FEEDBACK_LIMITS`，四層（WebView、Host、Worker、D1）都以 Unicode code point 計算。

## 收集與遮蔽

- 環境資訊預設開啟、可關閉；近期事件預設關閉。兩者都是固定欄位（`FeedbackDiagnostics`），Host 與 Worker 各自以允許清單驗證，不接受多餘欄位。不自動附上程式碼、工作區、原始 log 或錯誤原文。
- 使用者自己寫的文字分兩級處理（075，`src/services/feedbackContentSafety.ts`）：

| 內容 | 處理 |
| --- | --- |
| 密碼、權杖、API key、Bearer、私密金鑰、帶帳密的網址 | 整段拒收，錯誤碼 `sensitive_content` |
| 本機路徑、序列埠、IP、UUID | 換成固定英文 `[path]`、`[serial port]`、`[IP]`、`[ID]` |
| 程式碼、Traceback、終端機輸出、一般網址 | 保留 |

- 遮蔽在預覽前完成，預覽與送出用同一份結果。Worker 與入口網站用同一套規則再做一次，並在遮蔽後重新檢查長度；公開摘要建立 Issue 前也再遮蔽一次。規則必須可重複套用而結果不變。
- 姓名、電子郵件不自動偵測，只靠表單提醒。
- 截圖最多一張：解碼前先檢查檔案大小與像素，在本機以 Canvas 重新編碼移除中繼資料，最長邊 1920 px、最大 3 MiB，Worker 再完整驗證一次。

## 匿名身分

- 首次送出時產生 256-bit 秘密，只存在 VS Code SecretStorage；服務端只存以 pepper 計算的 HMAC。
- 備援連結把秘密放在 URL fragment，交換成最長 24 小時的 HttpOnly 工作階段後，從網址移除。
- 限速以回報者的 HMAC 為主要鍵，不保存原始 IP。
- 秘密被撤銷（`invalid_reporter`）時保留表單，不在同一次操作自動建立新身分重送。

## 一致性與刪除

- 每個會改資料的請求都帶冪等鍵：相同內容回傳原結果，不同內容回 `409`。補充訊息的草稿只留在記憶體，持久保存的只有摘要與冪等鍵。
- 建立與補充時，資料與 outbox 在同一個 D1 batch 寫入；GitHub 失敗由排程重試，不影響使用者看到成功。
- R2 上傳前先寫待清除標記，建立成功時一起移除；失敗的附件由排程刪除。
- 刪除先標為 delete-pending 並停止讀取，GitHub 留言與 R2 都清空後，才留下不含內容的墓碑。刪除工作不會進入 dead 狀態；清不完或無法確認時保留工作繼續重試（fail closed）。「刪除全部」在同一交易撤銷身分並排定所有刪除。
- GitHub Issue 的標題與內文會留下編輯歷史，所以只放不含內容的外殼，回饋原文放在可刪除的留言。刪除後又有人留言時，墓碑保留的 Issue 編號會讓它再次清除。

## 維護者流程

- 回饋有兩個獨立維度：處置決定（未審、採取行動、不採取行動）與公開狀態。不採取行動必須附原因代碼與公開說明；`needs-info` 必須附公開訊息。
- 私密 repo 的留言預設不公開，只有第一行是 `/feedback` 命令、且發送者在允許清單內才生效。
- 公開到產品 repo 只能由 owner 以 `approve-public` 核准去識別化摘要，並檢查沒有逐字複製私密內容。公開 Issue 建立後，即使原回饋刪除也會保留，但移除關聯。
- 自動分流（`triage-user-feedback`）只能提出建議。回饋內容一律視為不可信資料，不執行其中的指示。

## 發布相關

公開政策頁與擴充套件文字都支援 15 語系。改變收集內容時，同步更新 `PRIVACY.md`、Worker 的 `policyContent*.ts`，並依[合規文件](../../feedback-marketplace-compliance.md)與[發布清單](../../feedback-release-checklist.md)檢查。
