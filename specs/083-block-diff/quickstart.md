# 驗證指南

## 前置

- Node.js 24.20.0；`npm install`；`npm run compile`。
- 測試專案：`extension_test/` 下任一 Arduino 專案，`blockly/backup/` 內至少 3 份備份（含一份 `auto_`、一份 `auto_restore_`）。
- 設定 `"singular-blockly.experimental.blockDiff": true`。

## 自動化

1. `npm run lint`、`npx tsc --noEmit`
2. `npx mocha` 對 `src/test/webview/blockDiffCore.test.ts`（比對、摘要、還原計畫）
3. `npm test`（含 `blockDiffController`、messageHandler 的 rename／states／自動備份開關、契約測試）
4. `npm run validate:i18n`、`npm run test:i18n`
5. `npm run generate:project-skills` 後 `npm run check:project-skills`（本功能不新增積木，應無變化）

## 互動情境（cloud-local-verification，Playwright 驅動真實 VS Code）

| 情境 | 預期 |
| --- | --- |
| 設定關閉，開備份管理、預覽、還原 | 與 master 相同 |
| 設定開啟，開備份管理 | V2：分組、收合、差異數、移過列換成圖示 |
| 點「上課前備份」列 | 旁邊開比較分頁，四類標示與清單正確，主程式置中 |
| F7／Shift+F7 | 依序跳到變更 |
| 還原一塊刪除的積木 | 主編輯器放回；比較分頁標成已還原；Ctrl+Z 撤回 |
| 勾 3 項還原 | 一次還原，一次復原 |
| 兩份備份比較 | 無還原控制，有「把右邊換成目前的程式」 |
| 深色主題、窄寬度 | 顏色可辨；清單移到下方 |
| 改名、保留並命名、同名 | 成功、移到「我建立的」、同名顯示錯誤 |
| 自動備份選「關閉」 | 不再產生自動備份；重開仍為關閉 |

## Ray 本機確認

依維護技能的真人測試章節：Remote Control 同步分支、`npm run compile`，以 `code-insiders --extensionDevelopmentPath=… --inspect-extensions=9229 …/extension_test/<project>` 開一個開發視窗。
