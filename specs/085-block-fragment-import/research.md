# 研究紀錄：積木片段匯入

查核日期 2026-12-16。

## R1 把 JSON 加進既有工作區
- **決定**：用 `Blockly.serialization.blocks.append(state, workspace)` 逐棵加入；變數欄位用 `{name, type}`，由 Blockly 的 `FieldVariable.loadState` 取得或建立同名同型變數。
- **理由**：Blockly 官方序列化文件（https://developers.google.com/blockly/guides/configure/web/serialization）說明 `append` 不清空工作區；`workspaces.load` 會先清空，不適用。
- **替代方案**：組好整份 JSON 用 `workspaces.load` 取代 → 違反「不取代」，也無法一次 Ctrl+Z。

## R2 一次 Ctrl+Z 復原
- **決定**：所有變更包在同一個事件群組（`Blockly.Events.setGroup(true)` … `setGroup(false)`），撤銷堆疊會把同群組視為一步。
- **來源**：Blockly Events 文件（https://developers.google.com/blockly/guides/configure/web/events）群組說明；本專案 083 部分還原已用同一做法。

## R3 自訂 scheme 進來的資料不可信
- **決定**：深連結只帶 `src`；內容由 Extension Host 以 HTTPS 下載、全部驗證後才交給 WebView；一律顯示確認框，第一版沒有免確認的信任來源。
- **來源**：RFC 8252 §8.6（自訂 scheme 可被其他程式註冊與呼叫）；VS Code `window.registerUriHandler` 文件（一個擴充只能註冊一個 handler，所以需要共用分派）。

## R4 抓取限制
- **決定**：`redirect: 'manual'` 自己追轉址（最多 3 次、只允許同主機）；以 `AbortController` 10 秒逾時；讀 body 串流時累計位元組，超過 256 KiB 立即取消；檢查 `Content-Type` 主類型；不帶 cookie（Node fetch 本來就沒有 cookie jar，`credentials` 對 Node 無效但仍設 `omit`）。
- **理由**：Node／undici fetch 支援 `redirect: 'manual'` 並回傳 3xx 與 `location`；沿用 `createManagedRuntimeFetch` 才會套用使用者的 `http.proxy`。

## R5 確認放在編輯器內
- **決定**：依 #331 盤點規則，用共用確認框；為放下清單、勾選框與「預覽」，在共用確認框加三個可選元素（不影響既有呼叫者）。
- **來源**：VS Code UX Guidelines Notifications（https://code.visualstudio.com/api/ux-guidelines/notifications）、WAI-ARIA APG Alert Dialog、Chrome Modern Web Guidance `dialog`、`checkbox`（`accent-color`）。

## R6 完成提示與復原
- **決定**：編輯器內左下角的提示（`role="status"`），附「復原」與「查看備份」，滑鼠停留或焦點在上面時不消失。
- **來源**：Material Snackbar（https://material.io/components/snackbars）；WCAG 2.2 SC 4.1.3、2.2.1。

## R7 主程式是否為空
- **決定**：主程式積木（`micropython_main` 的 `MAIN`、`arduino_setup_loop` 的 `LOOP`、`txt_setup` 的 `DO`）的敘述輸入沒有接任何積木即為空；呼叫接在該輸入最後一塊之後。Arduino 系列接在 `LOOP`（每次迴圈執行，符合「執行動作」語意；接在 `SETUP` 只跑一次）。
- **依據**：`media/blockly/blocks/cyberbrick.js`、`arduino.js`、`txt.js` 的輸入名稱。

## R8 同名內容是否相同
- **決定**：把片段定義先在拋棄式工作區載入再存回（正規化），與現有函式存回的 JSON 都去掉 `id`、`x`、`y`、`data` 後以排序鍵的 JSON 比較。
- **理由**：片段可能省略預設值或欄位順序不同，直接比字串會誤判。
