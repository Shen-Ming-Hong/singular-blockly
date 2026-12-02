# 快速驗證

1. `npm run compile && npm run compile-tests`
2. 單元與訊息測試：`xvfb-run -a npx vscode-test --label unit --skip-extension-dependencies --run out/test/services/boardUsbPortService.test.js`，以及 `out/test/suite/messageHandler.test.js`、`out/test/webview/boardUsbStatus.contract.test.js`。
3. 畫面：依 `cloud-local-verification`，`--board esp32 --theme light|dark` 與 `--board uno --size 900x700`，用 `--frame-steps` 注入 `boardUsbState.ports` 的五種狀態並開啟小框；uiAudit 除已知基準外皆為 0。
4. 實機（Ray）：選 ESP32 或 Uno，插上板子 3 秒內看到「USB · 連接埠」，拔掉變回「沒接上板子」；點膠囊看小框；上傳時顯示「上傳中 n%」，上傳照常成功。
