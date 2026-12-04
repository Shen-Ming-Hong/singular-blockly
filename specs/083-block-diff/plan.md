# 實作計畫：積木視覺比較、部分還原與備份管理重新設計

**分支**：`claude/project-thread-0tzok8` | **日期**：2026-12-04 | **規格**：[spec.md](./spec.md)

**輸入**：`specs/083-block-diff/spec.md`；設計依據為可互動原型第 6.2 版（專案檔案 `block-diff-proposal/app/`）。

## 摘要

在預設關閉的實驗設定 `singular-blockly.experimental.blockDiff` 後面，新增三塊：

1. **比較分頁**：新的 WebView 面板 `blocklyCompare`，在主編輯器旁開啟，用唯讀 Blockly 畫布顯示右側程式加上左側獨有積木的幽靈，以四種外框與圖示標示差異，右側是變更清單。
2. **部分還原**：比較分頁送出還原請求，經 Extension Host 轉給主編輯器；主編輯器在自己的即時工作區以一個 Blockly 事件群組套用，存檔流程照舊，再把新狀態轉回比較分頁。
3. **備份管理 V2**：主編輯器另一個對話框 `#backupManagerV2`，設定開啟時取代舊的備份管理；舊對話框與流程保持不動。

比對邏輯放在一個 UMD 純函式模組 `media/js/blockDiffCore.js`，WebView（主編輯器與比較分頁）和 Node 測試共用同一份程式。

## 技術背景

**語言／版本**：TypeScript 6.0.3（Extension Host）、WebView 端純 JavaScript（不經 ESLint）
**主要相依**：Blockly 13.2.1、`@blockly/theme-modern` 13.2.0、VS Code API `^1.126.0`；不新增任何套件
**儲存**：既有 `blockly/backup/*.json` 與 `blockly/main.json`；檔案格式不變。新增工作區設定 `autoBackupEnabled`（布林，預設 true）
**測試**：Mocha＋Sinon（`@vscode/test-electron`）；`blockDiffCore.js` 以 Node `require` 直接測；WebView 行為用契約測試；畫面用 cloud-local-verification 的 Playwright 驅動真實 VS Code 截圖與互動
**目標平台**：VS Code 桌面版（macOS、Windows、Linux）的 WebView（Chromium）
**專案類型**：VS Code 擴充套件
**效能目標**：100 塊以內的程式從點擊到看到比較結果 ≤ 2 秒（SC-001）；200 份備份清單 1 秒內顯示（SC-007）
**限制**：Extension Host 與 WebView 只能用 `postMessage` 溝通；檔案 I/O 經 `FileService`；不加 `console.log`；WebView 資源用 `asWebviewUri`；保留空狀態存檔守衛
**規模**：一份程式通常 < 300 塊；備份數十到數百份

## 憲章檢查

| 原則 | 檢查 | 結果 |
| --- | --- | --- |
| I 簡單可維護 | 比對核心是單一純函式模組；新 UI 各自一個檔案，不改舊備份管理的程式 | 通過 |
| II 模組化 | `blockDiffCore`（純邏輯）、`blockDiffRestore`（主編輯器套用）、`blocklyCompare`（比較分頁）、`backupManagerV2`（清單）、`BlockDiffController`（Host 路由）分開 | 通過 |
| III 避免過度開發 | 只做兩份比較；不做三份時間軸、不做自動清理 | 通過 |
| V 研究驅動 | 原型與業界參考見 research.md | 通過 |
| VI 結構化日誌 | Host 用 `log()`；WebView 用既有 `log.*` 轉送 | 通過 |
| VII 測試覆蓋 | 核心比對、還原計畫、訊息路由、名稱驗證、設定開關都有單元或契約測試 | 通過 |
| VIII 純函式 | 比對與還原計畫（決定放回位置）是純函式；只有套用步驟碰 Blockly | 通過 |
| IX 繁體中文文件 | 本資料夾全部繁體中文 | 通過 |
| X 發布管理 | 新 UI 預設關閉；Ray 確認外觀後才改預設 | 通過 |

## 專案結構

### 文件（本功能）

```text
specs/083-block-diff/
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
media/js/blockDiffCore.js          # 新：UMD 純函式（flatten、diff、summary、restore plan）
media/js/blockDiffRestore.js       # 新：主編輯器端，把還原計畫套用到即時工作區
media/js/blocklyCompare.js         # 新：比較分頁 WebView
media/js/backupManagerV2.js        # 新：備份管理 V2
media/html/blocklyCompare.html     # 新：比較分頁（沿用預覽頁的積木載入順序）
media/css/blockDiff.css            # 新：外框、標記、比較分頁與備份管理 V2 的樣式
media/html/blocklyEdit.html        # 改：載入新腳本與 V2 對話框容器
media/js/blocklyEdit.js            # 改：依設定選擇舊或新備份管理；處理 blockDiff 訊息
media/js/blocklyPreview.js / blocklyPreview.html  # 改：設定開啟時顯示「與目前比較」
media/locales/*/messages.js        # 改：15 語系新字串
src/webview/blockDiffController.ts # 新：比較面板、訊息路由、讀取備份
src/webview/webviewManager.ts      # 改：建立比較面板、攔截 blockDiff 訊息、轉送存檔狀態
src/webview/messageHandler.ts      # 改：renameBackup、getBackupStates、自動備份開關、清單帶設定旗標
src/services/settingsManager.ts    # 改：autoBackupEnabled
src/extension.ts                   # 改：註冊內部指令 singular-blockly.openBlockDiff
package.json / package.nls*.json   # 改：實驗設定
src/test/webview/blockDiffCore.test.ts       # 新
src/test/blockDiffController.test.ts         # 新
src/test/suite/blockDiffContract.test.ts     # 新（HTML／CSS／i18n 契約）
src/test/messageHandler*.test.ts             # 改：rename、states、自動備份開關
```

**結構決策**：沿用單一擴充套件專案結構。比較分頁沿用預覽面板的 HTML 產生流程（`getPreviewContent` 加上頁面參數），避免複製一份積木腳本清單。

## 實作順序（同一個 PR，分段提交）

1. 設定與核心：實驗設定、`blockDiffCore.js` 與單元測試。
2. 比較分頁（US1）：Host 面板與路由、HTML、渲染、清單、跳轉、分隔線、置中。
3. 部分還原（US2）：主編輯器套用、事件群組與復原、整份回復、兩邊都是備份時唯讀。
4. 任選兩份（US3）：版本選單、對調。
5. 備份管理 V2（US4）：清單、分組、收合、篩選、差異數、圖示動作、右鍵選單、勾選操作列、建立、改名、自動備份選單。
6. 其他入口（US5）：預覽頂部、還原確認的「先比較」。
7. i18n 15 語系、Project Skill 檢查、全部驗證、Ray 本機確認。

## 複雜度追蹤

| 項目 | 為何需要 | 拒絕的較簡單做法 |
| --- | --- | --- |
| 還原經 Host 轉給主編輯器套用 | 主編輯器才持有即時工作區與 Blockly 復原堆疊，Ctrl+Z 才能撤回 | 由 Host 直接改 `main.json` 再整份重載：會清掉主編輯器的復原紀錄、選取與捲動位置 |
| 新增一個比較面板 | 唯讀畫布、清單與跳轉需要獨立空間，且要能和主編輯器並排 | 放在主編輯器的對話框裡：無法同時看到主編輯器的變化 |
