# 研究：090

## 業界做法

- [JetBrains「File Cache Conflict」](https://www.jetbrains.com/help/idea/file-cache-conflict.html)：檔案有未存檔的修改、又被外部程式改掉時跳出對話框，三個選項是 Load FS Changes、Keep Memory Changes、Show Difference。
- VS Code 文字編輯器：存檔時發現磁碟較新就拒絕存檔，提供 Compare 與 Overwrite（`files.saveConflictResolution`）。自訂 webview 不會自動得到這個保護。
- [Dropbox「conflicted copy」](https://help.dropbox.com/organize/conflicted-copy)：同時修改時另存一份衝突副本，檔名寫明來源與日期。
- WAI-ARIA APG Alert Dialog、WCAG 2.2（2.4.11 焦點、2.5.8 目標尺寸）：沿用本專案共用確認框的樣式與行為。

## 決定

| 決定 | 理由 | 不採用 |
| --- | --- | --- |
| 選項照 JetBrains 三選一，再加 Dropbox 的「另一份一定留著」 | 選錯能救回，學生不怕按 | 只有兩個按鈕、不能比較 |
| 「先比較」是主要按鈕 | 看過再選，是最不會後悔的一步 | 主要按鈕放任一版本，會誤導成建議 |
| 放在編輯器內的對話框 | 專案規則：和編輯器內容有關的確認放網頁內 | VS Code 右下角通知容易漏看 |
| 不自動合併 | Ray 的決定；積木自動合併可能產生沒人寫過的程式 | 三方合併 |
| 用積木 id 比較各部分內容 | 外部 AI 不會告訴我們它讀的是哪一版 | 要求 AI 附版本號：能力弱的模型做不到 |
| 兩份存進 `blockly/backup` | 備份管理與比較頁現成可用 | 另外的暫存格式 |

## 門檻值

- 5 分鐘：AI 讀檔到寫檔的常見上限。條件是外部內容真的帶著舊積木，誤判的代價是多問一次。
- 30 秒：同一塊兩邊都改時，沒有證據能分辨 AI 有沒有看過新內容，只在幾乎同時才問。
- 這兩個值是估計，沒有量測資料；不問的情況都有備份保底。
