# 任務清單：積木視覺比較、部分還原與備份管理重新設計

**輸入**：`specs/083-block-diff/` 的 spec.md、plan.md、research.md、data-model.md、contracts/webview-messages.md、quickstart.md
**測試**：憲章 VII 要求測試；核心邏輯與訊息路由寫單元測試，WebView 行為寫契約測試，畫面以 cloud-local-verification 驗證。

## 第 1 階段：設定

- [X] T001 在 `package.json` 新增 `singular-blockly.experimental.blockDiff`（boolean，預設 false），並在 15 個 `package.nls*.json` 加上 `markdownDescription`（data-model.md「設定」）
- [X] T002 [P] 新增 `src/services/blockDiffSettings.ts`：`BLOCK_DIFF_SETTING_KEY` 與 `isBlockDiffEnabled(config)`，比照 `src/services/blockPackService.ts`

## 第 2 階段：基礎（所有故事共用）

- [X] T003 新增 UMD 純函式模組 `media/js/blockDiffCore.js`：`flatten(state)`、`diff(left, right)`、`summarize(items)`、`classifyBackupName(name)`、`mergeGhosts(left, right, items)`、`planRestore(left, current, keys)`（data-model.md FlatBlock、DiffItem.key/kind/field、DiffSummary、RestoreStep.anchor、ProgramVersion.kind）
- [X] T004 [P] 新增 `src/test/webview/blockDiffCore.test.ts`：四類變更、拖動與整理不誤報、影子欄位修改、同時修改與移動、複製貼上（新 id）、摘要、名稱分類、還原計畫的三層放回順序與移除時接回下方積木
- [X] T005 新增 `src/webview/blockDiffController.ts`：持有比較面板、讀取備份（經 `FileService`，名稱經 `isSafeBackupName`）、組 `blockDiffLoad`、轉送 `saveWorkspace` 狀態與還原請求／結果（contracts/webview-messages.md）；比較中的備份被刪除或改名時送 `loadError` 並停用還原；壞檔回傳可讀錯誤
- [X] T006 [P] 新增 `src/test/blockDiffController.test.ts`：設定關閉時忽略、右側非 current 時拒絕還原、名稱不安全時拒絕、存檔狀態轉送、還原結果轉送

## 第 3 階段：US1 看出差異（P1）

**目標**：從主編輯器開啟比較分頁，四類標示與清單正確。**獨立測試**：spec US1 驗收 1-5。

- [X] T007 [US1] `src/webview/webviewManager.ts`：`getPreviewContent` 加頁面參數，產生 `media/html/blocklyCompare.html`；建立 `openBlockDiff(left, right, currentState)`（ViewColumn.Two、retainContextWhenHidden），攔截主編輯器的 `openBlockDiff` 與 `saveWorkspace` 轉給 controller
- [X] T008 [US1] 預覽面板的「與目前比較」改由 `src/webview/webviewManager.ts` 直接處理 `compareWithCurrent` 訊息並呼叫 `openBlockDiff`，不另註冊公開指令（少一個指令面）
- [X] T009 [P] [US1] 新增 `media/html/blocklyCompare.html`：沿用預覽頁的積木腳本清單，加入 `blockDiffCore.js`、`blockDiff.css`、`blocklyCompare.js`；頂部列、畫布、分隔線、清單、提示、確認對話框
- [X] T010 [P] [US1] 新增 `media/css/blockDiff.css`：外框與標記（research.md R3）、比較頁版面、窄寬度容器查詢、亮暗主題變數
- [X] T011 [US1] 新增 `media/js/blocklyCompare.js`：唯讀注入、合成幽靈、標示、標記定位與縮放、清單排序、摘要、F7／Shift+F7、淡化開關、分隔線（鍵盤、雙擊、localStorage）、主程式置中（與 `centerPreviewMainBlock` 同規則）、主題同步
- [X] T012 [US1] `media/js/blocklyEdit.js`：設定開啟時提供 `window.blockDiff.open(left, right)`，送 `openBlockDiff` 附當下狀態

## 第 4 階段：US2 部分還原（P1）

**目標**：逐項與多選還原、復原、整份回復。**獨立測試**：spec US2 驗收 1-8。

- [X] T013 [US2] 新增 `media/js/blockDiffRestore.js`：收到 `blockDiffApplyRestore` 後以 `planRestore` 計畫在一個事件群組內套用（RestoreStep），補回缺少的變數，回報 `blockDiffRestoreResult`；處理 `blockDiffUndo`（只撤回自己的群組）
- [X] T014 [US2] `media/html/blocklyEdit.html`、`media/js/blocklyEdit.js`：載入 `blockDiffCore.js`、`blockDiffRestore.js`，接上訊息
- [X] T015 [US2] `media/js/blocklyCompare.js`：還原按鈕、勾選與「還原選取的 N 項」、提示列與「復原」、Ctrl+Z、已還原樣式、整份回復確認、唯讀時隱藏還原並提供「把右邊換成目前的程式」；左側積木類型在目前開發板不存在時，該項還原停用並說明原因（spec 邊界情況）
- [X] T016 [US2] `src/webview/blockDiffController.ts`：`blockDiffFullRestore` 走既有 `restoreBackup`（confirmed: true）

## 第 5 階段：US3 任選兩份（P2）

- [X] T017 [US3] `media/js/blocklyCompare.js`、`src/webview/blockDiffController.ts`：左右版本選單（ProgramVersion.label）、⇄ 對調、`blockDiffSelectVersions`

## 第 6 階段：US6 實驗開關（P1）

- [X] T018 [US6] `src/webview/messageHandler.ts`：`backupListResponse` 帶 `blockDiffEnabled`、`autoBackupEnabled`；`src/webview/blockDiffController.ts` 在設定關閉時送 `blockDiffDisabled`
- [X] T019 [P] [US6] 新增 `src/test/suite/blockDiffContract.test.ts`：設定關閉時舊備份管理與預覽的 DOM 與流程不變；新腳本只在開啟時啟用

## 第 7 階段：US4 備份管理 V2（P2）

- [X] T020 [US4] `src/webview/messageHandler.ts`：`renameBackup`（不覆蓋、保留修改時間）、`getBackupStates`（最多 20）、`updateAutoBackupSettings` 的 `enabled`；`src/services/settingsManager.ts` 新增 `autoBackupEnabled`（data-model.md 設定）
- [X] T021 [P] [US4] 擴充 `src/test/messageHandler.test.ts`（或對應檔）：改名成功、同名、名稱不安全；states 上限與壞檔；自動備份開關
- [X] T022 [US4] `media/html/blocklyEdit.html`：`#backupManagerV2` 對話框容器（標題、建立、自動備份選單、工具列、清單、提示、提示列、右鍵選單 popover、確認框）
- [X] T023 [US4] 新增 `media/js/backupManagerV2.js`：分組、收合、篩選與數量、友善名稱（BackupListItem.kind/label/group）、差異數（IntersectionObserver＋快取，BackupListItem.summary）、Gmail 式列尾、右鍵與 Shift+F10 選單、勾選操作列、比較這兩份、和另一份比較、建立（預填名稱）、改名與保留並命名、還原確認含「先比較」、刪除確認、自動備份選單（保留選單外的舊值）、鍵盤操作
- [X] T024 [US4] `media/js/blocklyEdit.js`：`openModal` 依 `blockDiffEnabled` 選擇舊或 V2；自動備份計時器尊重 `autoBackupEnabled`

## 第 8 階段：US5 其他入口（P3）

- [X] T025 [US5] `media/html/blocklyPreview.html`、`media/js/blocklyPreview.js`、`src/webview/webviewManager.ts`：設定開啟時預覽頂部顯示「與目前比較」，送訊息後 Host 執行 `singular-blockly.openBlockDiff`

## 最終階段：收尾

- [X] T026 [P] 15 個 `media/locales/*/messages.js` 新增所有字串；`npm run validate:i18n`、`npm run test:i18n`；依 i18n-maintenance 技能審計
- [X] T027 `npm run lint`、`npx tsc --noEmit`、`npm test`、`npm run compile`、`npm run check:project-skills`
- [X] T028 cloud-local-verification：quickstart.md 的互動情境截圖（亮、暗、窄），並量測 100 塊程式開啟比較的時間（SC-001）與 200 份備份開啟清單的時間（SC-007）
- [X] T029 安全檢查（security-checker）：備份名稱、訊息來源、HTML 插入只用 textContent
- [ ] T030 Ray 本機確認：Remote Control 同步、編譯、開發模式視窗

## 相依與順序

T001-T006 → US1（T007-T012）→ US2（T013-T016）→ US3（T017）→ US6（T018-T019）→ US4（T020-T024）→ US5（T025）→ 收尾。US4 只依賴 T003 與 T012（開比較），可在 US2 之後平行。

## 平行機會

- T002、T004、T006 與各自實作並行。
- T009、T010 可同時寫。
- T021 與 T023 可同時寫。

## 實作策略

MVP 是 US1＋US2＋US6（看得到差異、能部分還原、預設關閉）。之後依序加 US3、US4、US5，全部完成後才開 PR 進整合佇列。

## 驗證紀錄（2026-12-04）

- 單元測試 1594 項通過（含新增 `blockDiffController.test.ts` 10 項、`messageHandler.test.ts` 備份管理 6 項、`blockDiffContract.test.ts` 5 項、`blockDiffCore.test.ts` 16 項）。
- 效能（計算部分）：100 塊程式比較與合成 1.43 ms；200 份備份分組與收合 0.43 ms。畫面繪製時間另在真人測試確認。
- 雲端互動與截圖：亮色、暗色、窄寬度、設定關閉、繁體中文介面。
