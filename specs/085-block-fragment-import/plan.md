# 實作計畫：從網站、檔案或剪貼簿把積木片段加進專案

**分支**：`claude/project-thread-rzjfq2` | **日期**：2026-12-16 | **規格**：[spec.md](./spec.md)

**輸入**：`specs/085-block-fragment-import/spec.md`、[介面約定 v1](contracts/fragment-format-v1.md)、確認框畫面示意（專案檔案 `block-fragment-import/`，2026-12-16 交給 Ray）。

## 摘要

1. **URI 共用分派**：新增 `UriRouter`，`extension.ts` 只註冊一次 URI handler；`/academy-auth` 交給 `AcademyAiController.handleUri`（保留 AI 開關檢查），`/import` 交給積木匯入。學院登入不再自己註冊 handler。
2. **Extension Host 端（不信任輸入的第一道關）**：`fragmentProtocol.ts`（解析、欄位白名單、上限、版本、禁用積木）、`fragmentFetcher.ts`（網址規則、同網域轉址、大小與逾時、Content-Type）、`BlockImportController`（設定、專案與信任檢查、併發鎖、開編輯器並等它就緒、建立匯入前備份、紀錄）。
3. **WebView 端（第二道關與套用）**：UMD 純函式模組 `media/js/blockFragmentMerge.js` 產生合併計畫與合併後的工作區 JSON；`blocklyEdit.js` 用積木合約檢查類型、把合併結果送進既有的工作區候選驗證、顯示共用確認框（清單＋勾選框＋「預覽」）、在同一個 Blockly 事件群組套用、顯示附「復原／查看備份」的完成提示。
4. **預覽**：`BlockDiffController` 新增一種只在記憶體裡的版本「加入後」（`candidate`），比較分頁在匯入預覽模式下顯示「加入」與「取消」。
5. **周邊**：指令 `singular-blockly.importFragment`、工具列「更多」選單項目、設定 `singular-blockly.blockImport.enabled`、15 語系字串、產品 Skill 的 `fragment-format.md` 與 `fragment.schema.json`。

## 技術背景

**語言／版本**：TypeScript 6.0.3（Extension Host）、WebView 端純 JavaScript
**主要相依**：Blockly 13.2.1、VS Code API `^1.126.0`、既有 `createManagedRuntimeFetch`（沿用 VS Code proxy 設定）；不新增套件
**儲存**：既有 `blockly/main.json`（由主編輯器的一般存檔流程寫入）與 `blockly/backup/*.json`（匯入前備份）；檔案格式不變。函式積木多一個 Blockly 原生的 `data` 字串（`sbf1:<source.key>#<key>`），已在現行工作區格式內
**測試**：Mocha＋Sinon（`@vscode/test-electron`）；`blockFragmentMerge.js` 以 Node `require` 直接測；URI 分派、協定、抓取、控制器用假 fetch／假 API 單元測試；WebView 行為用契約測試；畫面用 cloud-local-verification 截圖與互動
**目標平台**：VS Code／VS Code Insiders／VSCodium 桌面版
**專案類型**：VS Code 擴充套件
**效能目標**：已開編輯器、50 KiB 片段時，從收到連結到出現確認框 ≤ 3 秒（SC-001）；下載逾時 10 秒
**限制**：Extension Host 與 WebView 只用 `postMessage`；檔案 I/O 經 `FileService`；用 `log()`；保留空狀態存檔守衛；確認放編輯器內共用確認框（#331）；記錄不含片段內容與網址路徑
**規模**：片段 ≤ 256 KiB、≤ 5,000 積木、≤ 50 個定義

## 憲章檢查

| 原則 | 檢查 | 結果 |
| --- | --- | --- |
| I 簡單可維護 | 協定、抓取、控制器、合併計畫各一個檔案；套用沿用 Blockly 序列化與事件群組 | 通過 |
| II 模組化 | URI 分派獨立；學院登入只少了自己註冊 handler，邏輯不動 | 通過 |
| III 避免過度開發 | 不收積木包、不做信任來源、不做匯出；拖曳檔案留下一版 | 通過 |
| IV 安全 | 兩道驗證（Host 格式＋WebView 合約與 round-trip）；HTTPS、同網域轉址、大小與逾時上限；受限模式拒絕；一律要確認；先備份再改 | 通過 |
| V 研究驅動 | research.md 列官方來源 | 通過 |
| VI 結構化日誌 | 只記代碼、網域、積木數 | 通過 |
| VII 測試覆蓋 | 每個錯誤代碼、合併計畫每種情況、URI 分派、AI 關閉時仍可匯入都有測試 | 通過 |
| VIII 純函式 | 合併計畫與協定檢查是純函式 | 通過 |
| IX 繁體中文文件 | 本資料夾繁體中文；產品 Skill 文件英文 | 通過 |
| X 發布管理 | 新介面：Ray 在 Mac 確認外觀後才合併；PR 只開不合併、不發布 | 通過 |

## 專案結構

### 文件（本功能）

```text
specs/085-block-fragment-import/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── fragment-format-v1.md      # 兩邊共用約定的抄本（不可單方面改）
│   └── webview-messages.md        # Host ↔ WebView 新訊息
├── checklists/requirements.md
└── tasks.md
```

### 原始碼

```text
src/
├── extension.ts                              # 建立 UriRouter、BlockImportController，註冊指令
├── services/
│   ├── uriRouter.ts                          # 新：唯一的 URI handler，依 path 分派
│   ├── academyAi/academyAiController.ts      # 移除自己註冊的 URI handler
│   └── blockImport/
│       ├── fragmentProtocol.ts               # 新：型別、解析、格式檢查、錯誤代碼
│       ├── fragmentFetcher.ts                # 新：網址規則與抓取
│       └── blockImportController.ts          # 新：流程、鎖、備份、紀錄、錯誤通知
├── webview/
│   ├── messageHandler.ts                     # 轉送 blockImport* 訊息
│   ├── webviewManager.ts                     # 編輯器就緒等待、送訊息、預覽接 083
│   └── blockDiffController.ts                # 新版本種類 candidate 與匯入預覽決定
└── test/
    ├── uriRouter.test.ts
    ├── blockImport/fragmentProtocol.test.ts
    ├── blockImport/fragmentFetcher.test.ts
    ├── blockImport/blockImportController.test.ts
    ├── blockImport/blockFragmentMerge.test.ts
    └── webview/blockImport.contract.test.ts

media/
├── js/blockFragmentMerge.js                  # 新：UMD 合併計畫
├── js/blocklyEdit.js                         # 處理 blockImportStart、確認、套用、完成提示、選單項目
├── js/blocklyCompare.js                      # 匯入預覽模式的「加入／取消」
├── html/blocklyEdit.html, css/blocklyEdit.css
├── html/blocklyCompare.html                  # 預覽按鈕列
└── locales/*/messages.js                     # 15 語系

resources/project-skills/singular-blockly/canonical/
├── SKILL.md                                  # 一行指引
└── references/fragment-format.md, fragment.schema.json

package.json, package.nls*.json               # 指令、設定、選單
```

**結構決定**：沿用既有 VS Code 擴充的 `src/` 與 `media/` 分界；Host 端新程式集中在 `src/services/blockImport/`。

## 流程

```text
vscode://…/import?src=…  ─┐
指令「匯入積木片段…」 ─────┼─> BlockImportController
                          │     1 設定開？專案？信任？鎖
                          │     2 取得文字（fetch／檔案／剪貼簿）
                          │     3 fragmentProtocol 解析與格式檢查
                          │     4 開編輯器並等就緒
                          └──>  5 postMessage blockImportStart
                                   │
WebView：合約類型檢查 → 板子檢查（空專案時切換）→ 合併計畫 → 合併後 JSON 跑候選驗證
        → 共用確認框（加入／預覽／取消，勾選「也在主程式最後執行」）
        → 預覽？→ blockImportPreview → 比較分頁（加入／取消）→ blockImportPreviewDecision
        → 加入 → blockImportBackup → Host 建備份 → blockImportBackupResult
        → 同一事件群組套用 → 一般存檔 → 完成提示 → blockImportDone
Host：記錄結果、釋放鎖；被拒絕時顯示錯誤通知
```

## 風險

- **函式改名連動**：`arduino_function` 的 `onchange` 會在名稱變更時更新呼叫；更新時改名要在同一事件群組內觸發，並以測試確認 Ctrl+Z 一次還原。
- **空專案換板子**：沿用板子選單的切換流程（重構成可 await 的函式），只在專案沒有內容時發生，不會清掉任何東西；換板子本身不納入那一步 Ctrl+Z。
- **預覽依賴 083**：`experimental.blockDiff` 關閉時不顯示「預覽」。

## Complexity Tracking

無違反憲章的項目。
