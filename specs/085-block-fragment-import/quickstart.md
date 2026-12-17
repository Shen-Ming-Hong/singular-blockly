# 快速驗證：積木片段匯入

1. `npm run compile`，用 cloud-local-verification 腳本開 CyberBrick 專案。
2. 在 WebView frame 內觸發（或用 Host 測試）`blockImportStart`，fixture 用 `src/test/fixtures/block-fragments/robot-motion.sbf.json`。
3. 預期：確認框標題「把積木加入這個專案？」，列出新增函式；按「加入」後 `blockly/backup/` 多一份「匯入前-…」，工作區多出函式，主程式空時最後多一塊呼叫。
4. 在編輯器按 Ctrl+Z 一次：加入的積木全部消失。
5. 再匯入同一份片段：摘要只有「更新」，函式數量不變。
6. 用 `uno` 專案匯入同一份片段：顯示板子不符，`main.json` 不變。
7. 單元測試：`xvfb-run -a npx vscode-test --label unit --skip-extension-dependencies --run out/test/blockImport/*.test.js`。
