# 實作計畫：ESP32 與 Arduino 工具列顯示即時 USB 連線狀態

**分支**：`claude/project-thread-dz208s` | **日期**：2026-12-02 | **規格**：[spec.md](./spec.md)

**輸入**：`specs/082-board-usb-status/spec.md`

## 摘要

把 CyberBrick 工具列的狀態膠囊推廣到 USB 上傳的板子（Uno、Nano、Mega、ESP32、Super Mini）。擴充新增 `BoardUsbPortService`，用 PlatformIO Python 的 pyserial 列出 USB 序列埠（不開啟），以 /dev 名稱快取或 2 秒節流控制成本；WebView 新增一顆共用 CyberBrick 樣式的膠囊與 Popover 小框，每秒透過新訊息 `boardUsbPortsRequest`／`boardUsbPortsResult` 更新。上傳流程不變。

## 技術背景

**語言／版本**：TypeScript 6.0.3（Extension Host）、WebView 原生 JavaScript、Node.js 24.20.0（最低 22.16.0）

**主要依賴**：VS Code API `^1.126.0`、PlatformIO Core 內含的 Python 與 pyserial；不新增 npm 依賴

**儲存**：無；連接埠清單只在記憶體

**測試**：Mocha＋Sinon（`@vscode/test-electron`）；服務單元測試、訊息處理器套件測試、WebView 契約測試；cloud-local-verification 截圖

**目標平台**：VS Code 桌面版（Windows、macOS、Linux）

**專案類型**：VS Code 擴充（Extension Host＋WebView）

**效能目標**：插拔後 3 秒內更新；macOS／Linux 連接埠不變時不啟動 Python；Windows 最多每 2 秒啟動一次

**限制**：不開啟序列埠、不重設板子；WebView CSP 不允許外部資源；文字經 `languageManager`

**規模**：5 種板子、1 顆膠囊、1 個小框、12 個 i18n key × 15 語系

## Constitution Check

| 原則 | 檢查 | 結果 |
| --- | --- | --- |
| I 簡單可維護 | 沿用 CyberBrick 膠囊樣式與 `listSerialPorts`，新服務約 100 行 | 通過 |
| II 模組化 | 偵測與快取獨立在 `boardUsbPortService.ts`，可注入 lister 與時間 | 通過 |
| III 避免過度開發 | 第一版不做指定連接埠、不做裝置識別碼記憶 | 通過 |
| V 研究導向 | 參考 Arduino IDE 2、MakeCode、VS Code Status Bar、WCAG 2.2、Modern Web Guidance（見 research.md） | 通過 |
| VI 結構化日誌 | 偵測失敗用 `log()` warn，不加 `console.log` | 通過 |
| VII 測試覆蓋 | 服務單元測試、訊息處理器測試、WebView 契約測試 | 通過 |
| VIII 純函式 | `describeUsbChip`、`toBoardUsbPorts` 為純函式 | 通過 |
| IX 繁中文件 | 規格與註解以繁體中文撰寫 | 通過 |
| 架構規則 | Extension Host 與 WebView 只透過 `postMessage`；WebView 用 `textContent` 顯示連接埠名稱 | 通過 |

設計完成後重新檢查：無違反，Complexity Tracking 留空。

## 專案結構

### 文件（本功能）

```text
specs/082-board-usb-status/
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
src/services/boardUsbPortService.ts          # 新增：列清單、過濾、晶片名稱、快取與節流
src/services/micropythonUploader.ts          # listSerialPorts 加 strict 選項，失敗時拋出而不是回空清單
src/services/cyberbrickOtaProvisioningService.ts  # 匯出 listPosixSerialDeviceNames 共用
src/webview/messageHandler.ts                # boardUsbPortsRequest → boardUsbPortsResult
media/html/blocklyEdit.html                  # 膠囊與 Popover 小框
media/css/blocklyEdit.css                    # 共用膠囊樣式、Popover 與 anchor positioning
media/js/blocklyEdit.js                      # 狀態判斷、每秒偵測、上傳百分比、語言更新
media/locales/*/messages.js                  # 15 語系新 key
src/test/services/boardUsbPortService.test.ts
src/test/suite/messageHandler.test.ts
src/test/webview/boardUsbStatus.contract.test.ts
```

**結構決策**：沿用單一擴充專案結構；WebView 程式碼放在 `blocklyEdit.js` 中 CyberBrick 膠囊旁邊，因為兩者共用圖示常數與 `uploadState`／`monitorState`。

## Complexity Tracking

無。
