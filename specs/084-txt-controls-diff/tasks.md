# 任務：比較頁的 TXT 虛擬按鈕比較與套用

**輸入**：`specs/084-txt-controls-diff/` 的 spec.md、plan.md、research.md、data-model.md、contracts/webview-messages.md、quickstart.md

**測試**：規格的成功標準要求可驗證的正確率與撤回結果，所以核心與路由都先寫測試。

## 階段 1：準備

- [ ] T001 在 `media/html/blocklyCompare.html` 與 `media/html/blocklyEdit.html` 載入 `{txtControlsDiffUri}`，並在 `src/webview/webviewManager.ts` 的編輯器與預覽／比較 HTML 產生流程替換成 `media/js/txtControlsDiff.js` 的 webview URI

## 階段 2：基礎（所有使用者故事都需要）

- [ ] T002 [P] 在 `src/test/webview/txtControlsDiff.test.ts` 先寫核心測試：依 data-model.md `ControlDiffItem.kind`、`ControlDiffItem.parts`、`ControlDiffItem.key` 的定義測配對、分類、排序；`plan()` 的 `ControlApplyPlan.document`、`ControlApplyPlan.applied`、`ControlApplyPlan.adjusted`、`ControlApplyPlan.orphaned`；找空位與改名（research.md 第 3、4 節）
- [ ] T003 建立 `media/js/txtControlsDiff.js`（UMD）：`diff(leftDoc, rightDoc, styleOf)`、`related(leftState, rightState, leftDoc, rightDoc, blockKeys)`、`plan(baseDoc, currentDoc, ids, opts)`、`findFreeSpot`、`uniqueName`、`countReferences(state, id)`；符合 data-model.md `Control.position`、`Control.size`、`Control.identifier` 的限制
- [ ] T004 `media/js/txtControlsView.js` 的 `diffControls` 改用 `txtControlsDiff.diff`，保留既有回傳形狀，`src/test/suite/blockDiffContract.test.ts` 加對應的契約

## 階段 3：使用者故事 1－看出按鈕差在哪裡（P1）

**獨立測試**：只看不套用，quickstart.md 視覺步驟 1。

- [ ] T005 [US1] `media/js/txtControlsView.js` 新增 `renderDiffOverlay(canvas, items, side, opts)`：每顆不同的按鈕旁畫標記（圖示＋顏色），只在另一邊的按鈕畫淡化幽靈，修改的按鈕標記提示寫出改了什麼與舊值
- [ ] T006 [US1] `media/js/blocklyCompare.js`：虛擬按鈕畫面打開時，`renderChrome` 的摘要數字、位置文字、上一個／下一個與 F7 改用按鈕的變更（`S.txtItems`）；跳轉時捲動並聚焦該按鈕，`#bdCur` 讀出「第 N / 共 M 項：動作 名稱（改了什麼）」；`select()` 不再強制切回積木，改為只在積木畫面跳積木
- [ ] T007 [US1] `media/css/blockDiff.css`：按鈕標記、幽靈、聚焦與「改了什麼」提示的樣式；亮色與深色對比 ≥ 3:1；關掉差異標記時隱藏
- [ ] T008 [P] [US1] 15 語系 `media/locales/*/messages.js` 新增按鈕差異的說明字串（名稱、識別名稱、位置、大小、顏色、幽靈說明）

## 階段 4：使用者故事 2－套用按鈕差異（P1）

**獨立測試**：quickstart.md 視覺步驟 2、3、5。

- [ ] T009 [P] [US2] `src/test/blockDiffController.test.ts` 先寫測試：`blockDiffRestore` 帶 `txtIds` 時，Host 依 contracts/webview-messages.md 轉送 `txtIds` 與 `baseTxt`；只有 `txtIds` 也會先自動備份；非字串的 id 被丟掉；左邊不是 TXT 時 `baseTxt` 為 null
- [ ] T010 [US2] `src/webview/blockDiffController.ts`：解析 `txtIds`（最多 500 個），讀左邊的按鈕文件，轉送給主編輯器；`keys` 與 `txtIds` 都空時不做事
- [ ] T011 [US2] `media/js/blocklyEdit.js`：提供 `window.txtVirtualControlsBridge`（`getDocument()`、`replaceDocument(doc)`、`isRunning()`、`buildIdentifier(name, id, doc)`、`referenceCount(id)`），`replaceDocument` 會更新面板與積木下拉選單
- [ ] T012 [US2] `media/js/blockDiffRestore.js`：套用時，執行模式就回 `txtRunning`；先套用積木，再用 `txtControlsDiff.plan` 取代按鈕文件、存檔一次；回傳 `restoredTxt`、`adjustedTxt`；`groups` 記下套用前與套用後的按鈕文件，撤回時（含只有按鈕的套用）一起還原，按鈕已被改過就回 `nothingToUndo`
- [ ] T013 [US2] `media/js/blocklyCompare.js`：按鈕標記可點，標成待套用或取消（`S.checked` 用 `txt:` 前綴）；「全部標成待套用」包含按鈕；右邊畫布預覽 `plan()` 的結果；`restore()` 把 `txt:` 項目拆成 `txtIds`；`handleRestoreResult` 清掉已套用的按鈕並處理 `txtRunning`
- [ ] T014 [US2] 確認框：列出待套用的按鈕數；刪除按鈕時寫出會失去對應的積木數（`countReferences` 用右邊的積木）
- [ ] T015 [P] [US2] 15 語系：套用、確認框、`txtRunning` 錯誤、套用結果的字串

## 階段 5：使用者故事 3－連帶建回按鈕（P1）

**獨立測試**：quickstart.md 視覺步驟 4。

- [ ] T016 [US3] `media/js/blocklyCompare.js` 的 `updateRelated()`：用 `txtControlsDiff.related` 把待套用積木用到、目前沒有的按鈕列為連帶，`S.rel.why` 寫「積木用到這顆按鈕」；按鈕畫面的標記也顯示連帶狀態
- [ ] T017 [US3] 套用結果有 `adjustedTxt` 時，提示寫出哪些按鈕換了位置或改了名
- [ ] T018 [P] [US3] 15 語系：連帶原因與調整提示

## 階段 6：收尾

- [ ] T019 `src/test/suite/blockDiffContract.test.ts`：按鈕標記可聚焦、有名稱；比較頁不直接送按鈕內容（只送 id）；主編輯器套用前檢查執行模式
- [ ] T020 `npm run validate:i18n`、`npm run lint`、`npx tsc --noEmit -p .`、`xvfb-run -a npm test`
- [ ] T021 雲端視覺與互動驗證（quickstart.md 1～6），並重跑 PR #354 的比較頁回歸與重疊檢查
- [ ] T022 PR 描述寫清楚業界參考、差距、下一步與 SDD 判斷；同步 Mac 請 Ray 用 TXT 實機測（SC-006）

## 相依與順序

- T001 → T003 → 其他；T002 先於 T003（測試先寫）。
- US1（T005–T008）→ US2（T009–T015）→ US3（T016–T018）：US2 的預覽與套用用到 US1 的標記；US3 用到 US2 的套用。
- 標 [P] 的語系與測試任務可以和同階段其他任務並行。

## 實作策略

先完成 US1（只看），確認標記與跳轉的外觀；再做 US2 的套用與撤回；最後 US3 的連帶建回。三個故事同一個 PR 交付，因為 Ray 要一起在 TXT 實機上測。
