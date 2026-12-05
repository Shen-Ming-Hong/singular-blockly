# 實作計畫：比較頁的 TXT 虛擬按鈕比較與套用

**分支**：`claude/txt-controls-diff-179647071714349` | **日期**：2026-12-05 | **規格**：[spec.md](./spec.md)

**輸入**：`specs/084-txt-controls-diff/spec.md`；延伸 `specs/083-block-diff`，接在 PR #354（唯讀 TXT 虛擬畫布與工具列切換鈕）之後。

## 摘要

1. **按鈕差異核心**：新的 UMD 純函式模組 `media/js/txtControlsDiff.js`，負責配對、分類（新增／修改／刪除）、排序、找出積木連帶需要的按鈕，以及算出「套用後的按鈕文件」（含找空位與避開重複名稱）。比較頁、主編輯器和 Node 測試共用同一份程式。
2. **比較頁**：虛擬按鈕畫面加上和積木相同的標記、幽靈、待套用、預覽、F7 跳轉與摘要數字；待套用的按鈕和積木共用「套用 N 項變更」、確認框、「復原」。
3. **套用**：比較頁送出的 `blockDiffRestore` 多帶 `txtIds`；Host 讀左邊那份的按鈕文件，連同積木的還原請求轉給主編輯器。主編輯器先套用積木，再用核心算出的新按鈕文件取代目前的文件，存檔一次；撤回時把積木和按鈕一起還原。

## 技術背景

**語言／版本**：TypeScript 6.0.3（Extension Host）、WebView 端純 JavaScript
**主要相依**：Blockly 13.2.1、VS Code API `^1.126.0`；不新增套件
**儲存**：`blockly/main.json` 的 `txtVirtualControls`（格式不變）；備份檔不修改
**測試**：Mocha＋Sinon；`txtControlsDiff.js` 用 Node `require` 直接測；Host 路由用 `blockDiffController.test.ts`；WebView 行為用契約測試；畫面用 Playwright 驅動真實 VS Code
**目標平台**：VS Code 桌面版 WebView
**效能目標**：30 顆按鈕以內，切換、標記、預覽都在 100 ms 內完成
**限制**：Host 與 WebView 只用 `postMessage`；主編輯器在執行模式時不改按鈕；保留空狀態存檔守衛
**規模**：一份 TXT 程式通常 < 20 顆按鈕

## 憲章檢查

| 原則 | 檢查 | 結果 |
| --- | --- | --- |
| I 簡單可維護 | 按鈕的比對與套用計畫集中在一個純函式模組；比較頁與主編輯器只做畫面與套用 | 通過 |
| II 模組化 | `txtControlsDiff`（純邏輯）、`txtControlsView`（畫法，PR #354）、`blockDiffRestore`（主編輯器套用）、`BlockDiffController`（Host 路由）分開 | 通過 |
| III 避免過度開發 | 不在比較頁拖動或編輯按鈕；只做按鈕一種元件 | 通過 |
| V 研究驅動 | research.md 記錄配對、找空位、撤回的取捨 | 通過 |
| VI 結構化日誌 | Host 用 `log()`；WebView 用既有 `log.*` | 通過 |
| VII 測試覆蓋 | 核心比對、連帶、找空位、改名、Host 路由、主編輯器套用與撤回的契約都有測試 | 通過 |
| VIII 純函式 | 比對、連帶與套用計畫是純函式；只有主編輯器的取代文件碰狀態 | 通過 |
| IX 繁體中文文件 | 本資料夾全部繁體中文 | 通過 |
| X 發布管理 | 影響實際跑在 TXT 上的按鈕：合併前需要 Ray 的 TXT 實機測試（發布門檻） | 通過（待實測） |

## 專案結構

### 文件（本功能）

```text
specs/084-txt-controls-diff/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/webview-messages.md
├── checklists/requirements.md
└── tasks.md
```

### 原始碼

```text
media/js/txtControlsDiff.js            # 新：UMD 純函式（diff、related、plan、findFreeSpot、uniqueName）
media/js/txtControlsView.js            # 改：diffControls 改用 txtControlsDiff；畫標記與幽靈的輔助
media/js/blocklyCompare.js             # 改：按鈕差異的標記、待套用、預覽、F7、摘要、確認框、送出 txtIds
media/js/blockDiffRestore.js           # 改：套用 txtIds、執行模式擋下、撤回時一起還原按鈕
media/js/blocklyEdit.js                # 改：提供 window.txtVirtualControlsBridge（讀、取代、是否執行中）
media/html/blocklyCompare.html         # 改：載入 txtControlsDiff.js
media/html/blocklyEdit.html            # 改：載入 txtControlsDiff.js
media/css/blockDiff.css                # 改：按鈕標記、幽靈、待套用樣式
media/locales/*/messages.js            # 改：15 語系新字串
src/webview/blockDiffController.ts     # 改：轉送 txtIds 與左邊的按鈕文件
src/webview/webviewManager.ts          # 改：主編輯器與比較頁載入 txtControlsDiff.js
src/test/webview/txtControlsDiff.test.ts   # 新
src/test/blockDiffController.test.ts       # 改
src/test/suite/blockDiffContract.test.ts   # 改
```

**結構決策**：比照 083 的 `blockDiffCore.js`，把可以純函式化的部分放在 UMD 模組，WebView 與 Node 測試共用。

## 實作順序（同一個 PR，分段提交）

1. 核心：`txtControlsDiff.js` 與單元測試；`txtControlsView.diffControls` 改用它。
2. 比較（US1）：標記、幽靈、改了什麼、F7、摘要、螢幕閱讀器文字。
3. 套用（US2）：待套用、預覽、Host 轉送、主編輯器套用與撤回、確認框、執行模式擋下。
4. 連帶建回（US3）：related、找空位、改名、確認框列出。
5. 語系、契約測試、雲端視覺與互動驗證；同步 Mac 請 Ray 用 TXT 實機測。

## 複雜度追蹤

| 項目 | 為何需要 | 拒絕的較簡單做法 |
| --- | --- | --- |
| 按鈕套用經 Host 轉給主編輯器 | 主編輯器持有即時的按鈕文件，直接改 `main.json` 會被下一次存檔蓋掉 | Host 直接寫 `main.json` |
| 撤回時保存套用前的按鈕文件 | 虛擬按鈕沒有 Blockly 的復原堆疊 | 只撤回積木，按鈕留著（違反 FR-012） |
