# 研究紀錄：積木視覺比較、部分還原與備份管理重新設計

## R1 比對依據：積木 id 與結構，不看座標

- **決定**：把每份程式攤平成「積木 id → 類型、上層積木 id、輸入格名、前一塊 id、欄位值（含影子積木欄位，鍵為 `INPUT.FIELD`）」，再比對兩邊。上層或輸入格不同算「移動」；欄位值不同算「修改」；只在一邊出現算「新增／刪除」。
- **理由**：Blockly 序列化保留穩定 id；拖動和「整理積木」只改頂層 x、y，不該算變更（spec 驗收 1-2）。MakeCode 的積木 diff 也是以 id 對應積木（參考：https://unpkg.com/pxt-core@13.1.2/common-docs/github/diff.md）。
- **其他做法**：以產生的程式碼做文字 diff（看不出積木位置、學生看不懂）；以座標或順序配對（拖動就誤報）。

## R2 單一畫面疊加與幽靈積木

- **決定**：在唯讀畫布載入右側程式，再把左側獨有的積木以序列化狀態插回原位（前一塊之後 → 原輸入格 → 頂層獨立），加上 `sb-diff-del` 外觀；修改、移動、新增直接標在右側積木上。
- **理由**：Ray 選定 A 方案；原型已驗證插回順序與標示可讀性。
- **其他做法**：左右並排（B，已擱置）、切換（C，已擱置）。

## R3 標示樣式

- **決定**：沿用實驗積木的「描線＋光暈」，不加動畫。亮色：新增 #1a7f37 實線、修改 #0969da 長虛線 10 4、刪除 #cf222e 點線 2 4 並半透明、移動 #8250df 10 3 2 3、已還原 #24292f。深色改用 #7ee787、#79c0ff、#ffa198、#e2b8ff、#f0f6fc，3px 加深色細邊。標記只用圖示（Lucide plus、pencil、minus、move、undo-2），以積木第一列欄位垂直置中並隨縮放。
- **理由**：Ray 在原型中逐項確認（顏色、置中、縮放、深色）；WCAG 2.2 1.4.1、1.4.11。
- **實作備註**：標記畫在比較頁畫布上方的覆蓋層，跟著 `VIEWPORT_CHANGE` 重新定位；不改 Blockly 本身的 SVG 結構，避免影響積木渲染。

## R4 部分還原的執行位置

- **決定**：比較分頁不直接改檔案，而是把「左側狀態＋要還原的變更 id」交給主編輯器；主編輯器以 `blockDiffCore.planRestore()` 算出步驟，在 `Blockly.Events.setGroup()` 包起來的一組事件中套用，之後走既有存檔流程。
- **理由**：主編輯器持有即時工作區、復原堆疊、空狀態守衛與孤兒積木防護；這樣 Ctrl+Z 能撤回，選取與捲動也不會被整份重載打亂。
- **其他做法**：Host 改 `main.json` 再送 `loadWorkspace`（失去復原紀錄）；比較頁自己寫檔（違反單一寫入者）。

## R5 「目前的程式」的來源與即時更新

- **決定**：從主編輯器開啟比較時，請求附上當下的工作區狀態；從預覽面板開啟時，Host 讀 `main.json`。主編輯器每次送出 `saveWorkspace`，Host 把同一份狀態轉給開著的比較分頁。
- **理由**：存檔訊息已經在每次積木變更後送出，不必新增輪詢。

## R6 實驗設定何時生效

- **決定**：設定 `singular-blockly.experimental.blockDiff`（布林，預設 false）。Host 在 `backupListResponse`、預覽面板的 `loadWorkspaceState` 與比較面板開啟時即時讀取設定並帶上旗標；不寫進 HTML。
- **理由**：spec 的 clarify 決定不需重新啟動、下次開啟就生效；`blockPacks` 寫進 HTML 的做法需要重開編輯器。

## R7 備份管理 V2 的業界依據

- Google 文件「版本記錄」（https://support.google.com/docs/answer/190843）：依日期分組、收合連續自動版本、命名版本。
- VS Code 時間軸（https://code.visualstudio.com/api/extension-guides/timeline）與 Views 指南（https://code.visualstudio.com/api/ux-guidelines/views）：點一筆開比較、列尾 inline actions、右鍵選單同一組動作。
- Gmail 收件匣：列尾平常顯示資訊，滑鼠移過時換成動作圖示（Ray 2026-12-04 採用）。
- macOS Time Machine 與 VS Code `files.autoSave`：頻率用下拉選單，「關閉」是選項之一。
- WAI-ARIA APG Menu（https://www.w3.org/WAI/ARIA/apg/patterns/menubar/）：右鍵選單鍵盤操作。

## R8 差異數計算

- **決定**：備份管理 V2 用 `IntersectionObserver` 找出看得到的列，向 Host 要那些備份的工作區狀態（`getBackupStates`，一次最多 20 份），在主編輯器用 `blockDiffCore.summarize()` 和即時工作區比對；結果依「備份名稱＋修改時間」快取，主編輯器變更後清掉快取重算。
- **理由**：只讀看得到的檔案，200 份也不會一次全讀；比對在 WebView 做，Host 不需要第二份比對程式。

## R9 自動備份關閉

- **決定**：新增工作區設定 `autoBackupEnabled`（預設 true）；間隔值保持原本的鍵與「至少 1 分鐘」規則。選單選「關閉」時只改 `autoBackupEnabled`，間隔值不動；再開啟時回到原本的間隔。
- **理由**：不改變既有間隔設定的意義，舊版擴充讀到的設定仍然有效。

## R10 重新命名

- **決定**：新增 `renameBackup`：新舊名稱都經 `isSafeBackupName` 檢查；目標已存在時不覆蓋並回傳 `exists`；用 `FileService` 讀出再寫入新檔、刪除舊檔（不改內容）。改名後列表依修改時間排序，所以保留原檔的修改時間。
- **理由**：備份名稱就是檔名，現有建立與刪除都用同一套名稱規則。
