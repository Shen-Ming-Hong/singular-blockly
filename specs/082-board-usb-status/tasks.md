# Tasks：ESP32 與 Arduino 工具列顯示即時 USB 連線狀態

**輸入**：[spec.md](./spec.md)、[plan.md](./plan.md)、[contracts/webview-messages.md](./contracts/webview-messages.md)

## Phase 1：擴充端連接埠清單（US1、FR-003、FR-004、FR-006）

- [x] T001 [US1] 新增 `src/test/services/boardUsbPortService.test.ts`：排除無 VID 的連接埠、自然排序、VID:PID 晶片名稱、/dev 名稱沒變時沿用、Windows 2 秒節流、同時只有一個偵測。
- [x] T002 [US1] 同檔：偵測工具失敗時回傳 `available: false`、`ports` 為空，且下一次快速偵測會重試（FR-006）。
- [x] T003 [US1] `src/services/boardUsbPortService.ts` 讓 T001、T002 通過；`micropythonUploader.listSerialPorts` 新增 `{ strict: true }` 選項，失敗時拋出；`cyberbrickOtaProvisioningService` 匯出 `listPosixSerialDeviceNames`。
- [x] T004 [US1] `src/test/suite/messageHandler.test.ts`：`boardUsbPortsRequest` 回傳 `boardUsbPortsResult`（帶 requestId、payload），`quick` 正確傳給服務；沒有工作區時回 `available: false`。
- [x] T005 [US1] `src/webview/messageHandler.ts` 讓 T004 通過。

## Phase 2：WebView 膠囊與小框（US1、US2、US3、FR-001、FR-002、FR-005、FR-007、FR-008）

- [x] T006 [US1] 新增 `src/test/webview/boardUsbStatus.contract.test.ts`：HTML 有膠囊、`popovertarget`、`aria-live` 區域；JS 只對 5 種板子顯示、上傳與監看時暫停、收到 `boardUsbPortsResult` 才更新、連接埠名稱以 `textContent` 寫入；狀態順序 uploading > checking > unavailable > usb > none。
- [x] T007 [US1] `media/html/blocklyEdit.html`、`media/css/blocklyEdit.css`、`media/js/blocklyEdit.js` 讓 T006 通過（含 `unavailable` 狀態、切換板子時關閉小框、語言更新）。
- [x] T008 [US2] 小框：有裝置時列連接埠與晶片、沒有時列三個排除方法、`unavailable` 時說明建置工具準備好後就會顯示；Esc 與點外面關閉（Popover 原生行為）。
- [x] T009 [US3] 多裝置：膠囊顯示數量、小框顯示多裝置提醒。

## Phase 3：語系（FR-009）

- [x] T010 15 個 `media/locales/*/messages.js` 新增 `BOARD_USB_*` key，依 `i18n-maintenance` 檢查；`npm run validate:i18n`、`npm run test:i18n` 通過。

## Phase 4：收尾

- [x] T011 更新 `docs/specifications/03-hardware-support/cyberbrick-micropython.md` 工具列狀態膠囊段落，補上其他 USB 板子。
- [x] T012 `npm run ci:static`、`npm audit --audit-level=high`、型別檢查、完整單元測試、`npm run compile` 通過；記錄於 PR。
- [x] T013 cloud-local-verification：ESP32 亮色／深色、Uno 900 寬，注入五種狀態並開小框；uiAudit 除已知基準外皆為 0（SC-004）。
- [x] T014 Ray 在 F5 確認外觀並實際插拔 ESP32 或 Arduino（SC-005）：2026-12-02 14:42（台北）Ray 在本機 `local/integration`（含 #322）按 F5 試過，回覆「ok」「f5試過了」。
