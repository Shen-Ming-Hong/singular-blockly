# 驗證指南：TXT 虛擬按鈕比較與套用

## 準備

- `npm run compile`
- 測試用工作區（雲端放在 `/tmp/txtfx/blockly`）：`main.json` 是 TXT 程式，有「前進」「後退」「停止」三顆按鈕；`backup/01_兩顆按鈕.json` 有「前進」與改名移位的「往後」，以及讀取「往後」的積木；`backup/02_舊版沒有面板.json` 沒有按鈕資料。

## 自動測試

- `npm run lint`、`npx tsc --noEmit -p .`、`npm run validate:i18n`
- `xvfb-run -a npm test`：包含 `txtControlsDiff.test.ts`、`blockDiffController.test.ts`、`blockDiffContract.test.ts`

## 視覺與互動（cloud-local-verification）

1. 開比較頁，按「比較虛擬按鈕」：看到標記、幽靈、摘要數字；F7 依序跳到每顆不同的按鈕。
2. 點「往後」的標記：右邊預覽成「往後」，「套用 1 項變更」。
3. 套用並確認：主編輯器的虛擬控制面板變成「往後」，`main.json` 同步；按「復原」回到「後退」。
4. 刪掉目前的「往後」與讀取它的積木後，從備份只還原積木：按鈕一起建回；位置被佔時放到空位；同名時改名。
5. 主編輯器切到執行模式時套用：提示先停止，什麼都沒寫。
6. 淺色、深色、900×700 窄視窗截圖。

## Ray 的 TXT 實機測試（發布門檻）

套用與連帶建回後，上傳到 TXT，按下建回或改過的按鈕，確認程式讀得到。
