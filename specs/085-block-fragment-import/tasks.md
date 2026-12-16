# Tasks：從網站、檔案或剪貼簿把積木片段加進專案

**輸入**：`specs/085-block-fragment-import/` 的 spec、plan、research、data-model、contracts
**測試**：本功能碰到安全邊界與工作區寫入，每個使用者故事都先寫測試。

## Phase 1：準備

- [X] T001 新增片段 fixture `src/test/fixtures/block-fragments/robot-motion.sbf.json`（CyberBrick，兩個定義＋main，依約定第 1 節範例）

## Phase 2：基礎（所有故事都依賴）

- [X] T002 [P] 測試 `src/test/uriRouter.test.ts`：兩個 path 都分派到、未知 path 忽略、handler 丟錯不外洩
- [X] T003 實作 `src/services/uriRouter.ts`；`extension.ts` 只註冊一次；`academyAiController.ts` 移除自己的 `registerUriHandler`，既有學院測試照舊通過
- [X] T004 [P] 測試 `src/test/blockImport/fragmentProtocol.test.ts`：每個錯誤代碼（INVALID_FORMAT、UNSUPPORTED_VERSION、EXTENSION_TOO_OLD、TOO_LARGE、LIMIT_EXCEEDED、禁用積木、未列頂層欄位、key 規則、main.key 重複）
- [X] T005 實作 `src/services/blockImport/fragmentProtocol.ts`
- [X] T006 [P] 測試 `src/test/blockImport/fragmentFetcher.test.ts`：網址規則（http、帳密、非標準埠、#、過長）、同網域轉址 3 次內可、跨網域拒絕、第 4 次轉址拒絕、Content-Type、超過 256 KiB 中斷、逾時
- [X] T007 實作 `src/services/blockImport/fragmentFetcher.ts`
- [X] T008 [P] 測試 `src/test/blockImport/blockFragmentMerge.test.ts`：新增、更新（同來源同 key）、沿用（同名同內容）、改名（同名不同內容，片段內呼叫同步改）、main 撞名、變數對應、主程式空／不空、重送兩次只更新、丟掉 id/x/y/data
- [X] T009 實作 `media/js/blockFragmentMerge.js`（UMD，純函式）

## Phase 3：使用者故事 1＋5（P1）從網站加入、不合法就拒絕

- [X] T010 [US1] 測試 `src/test/blockImport/blockImportController.test.ts`：設定關閉、沒有專案、受限模式、併發鎖、開編輯器等就緒、備份成功與失敗、requestId 不符忽略、紀錄不含網址路徑
- [X] T011 [US1] 實作 `src/services/blockImport/blockImportController.ts`，`extension.ts` 掛上 `/import` 路由
- [X] T012 [US1] `webviewManager.ts`：等編輯器初次載入完成、送訊息給主編輯器；`messageHandler.ts` 轉送 `blockImportBackup`／`blockImportPreview`／`blockImportDone`
- [X] T013 [US1] `blocklyEdit.js`：處理 `blockImportStart`（合約類型檢查、板子檢查與空專案換板、合併計畫、候選驗證、確認框、備份、事件群組套用、捲到並選取、完成提示含復原與查看備份）
- [X] T014 [US1] 板子選單切換流程重構為可 await 的函式，供空專案匯入使用
- [X] T015 [US1] 完成提示元件（`toast` 加動作按鈕版本，左下角，hover／focus 不消失）與 CSS
- [X] T016 [US1] 契約測試 `src/test/webview/blockImport.contract.test.ts`：確認框用共用元件、按鈕文字、焦點、事件群組、備份成功後才套用、不上傳
- [X] T017 [US1] 更新 `src/test/webview/confirmDialog.contract.test.ts`：允許非破壞性的匯入確認、檢查新增的清單／勾選框／次要按鈕元素

## Phase 4：使用者故事 2（P1）重送只更新

- [X] T018 [US2] 更新時保留位置與呼叫積木、改名連動呼叫，同一事件群組；以 T008 與 WebView 互動驗證涵蓋

## Phase 5：使用者故事 3（P2）檔案與剪貼簿

- [X] T019 [US3] 指令 `singular-blockly.importFragment`（QuickPick：從檔案／從剪貼簿），`package.json` 指令、設定 `singular-blockly.blockImport.enabled`
- [X] T020 [US3] 工具列「更多」選單加「匯入積木片段」，送 `requestBlockImport` 給 Host 執行指令

## Phase 6：使用者故事 4（P2）預覽

- [X] T021 [US4] `blockDiffController.ts` 新增 `candidate` 版本與匯入預覽模式；關閉分頁視為取消
- [X] T022 [US4] `blocklyCompare.js`／`blocklyCompare.html`：匯入預覽的「加入」「取消」按鈕列
- [X] T023 [US4] 測試：controller 的預覽決定路由、關閉即取消

## Phase 7：收尾

- [X] T024 [P] 15 語系字串（`media/locales/*/messages.js`、`package.nls*.json`），`npm run validate:i18n`
- [X] T025 [P] 產品 Skill：`fragment-format.md`、`fragment.schema.json`、SKILL.md 一行；`npm run generate:project-skills`、`check:project-skills`
- [X] T026 雲端本地驗證：型別、lint、單元、建置；確認框亮／暗／窄視窗、套用後畫面、Ctrl+Z、板子不符錯誤
- [X] T027 PR 前把 `AGENTS.md` 的 SPECKIT 區塊改回「No feature plan is active」

## 依賴

Phase 2 → Phase 3 → Phase 4；Phase 5、6 依賴 Phase 3；Phase 7 最後。T002/T004/T006/T008 可並行。
