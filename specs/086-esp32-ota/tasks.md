# Tasks：ESP32 開發板的 Wi-Fi（OTA）上傳

**輸入**：[spec.md](spec.md)、[plan.md](plan.md)、[contracts/esp32-ota-protocol.md](contracts/esp32-ota-protocol.md)

`[P]` 表示可與同階段其他 `[P]` 任務並行（不同檔案）。

## Phase 1：板上程式（最高風險，先做）

- [x] T001 `resources/esp32-ota/runtime/singular_blockly_ota.cpp`：OTA 執行碼（`initVariant` 建背景工作、NVS 讀多組 Wi-Fi 與 token、mDNS、HTTP v1 health／upload／reset、SHA-256 串流驗證、`verifyRollbackLater` 與 30 秒標記有效、`_sbOtaKeepWifiForRc`）
- [x] T002 `resources/esp32-ota/service/main.cpp`：設定韌體（序列指令 hello／scan／provision／clear）
- [x] T003 `resources/esp32-ota/serial_session.py`：序列交接腳本（stdin 讀指令、只輸出 `SBOTA-R` 行、C3 重新列舉重試）
- [x] T004 容器內以 PlatformIO 編譯 T001＋範例學生程式、T002，兩種板子；記錄大小（US1、US2）

## Phase 2：Extension Host 服務

- [x] T005 [P] `src/services/esp32OtaRuntimeInjector.ts`＋測試：已配對的 ESP32 專案寫入、其他情況移除受管理檔（FR-004、FR-015）
- [x] T006 [P] `src/services/esp32OtaSettingsService.ts`＋測試：配對、機密（FR-001、FR-003）
- [x] T007 [P] `src/services/esp32OtaServiceFirmware.ts`＋測試：在 globalStorage 建置設定韌體、USB 燒錄、執行交接腳本、解析回應、日誌遮蔽（FR-002、FR-003、FR-012）
- [x] T008 `src/services/esp32OtaUploader.ts`＋測試：health 驗證、推送、雜湊、兩次逾時判定、沿用 `cyberbrickOtaLanDiscovery` 重新尋找（FR-006～FR-011）
- [x] T009 `src/services/esp32OtaProvisioningService.ts`＋測試：設定六步驟與清除流程、進度（US1、US4）
- [x] T010 `src/services/arduinoUploader.ts`：編譯前呼叫注入器；沒 USB 且已配對時只編譯再交給 T008；快速重燒沿用（US1 情境 3）；`firmware-too-large` 與 `initVariant` 重複定義的錯誤分類

## Phase 3：產生器與 WebView

- [x] T011 [P] `media/blockly/generators/arduino/esp32-rc.js`＋契約測試：weak `_sbOtaKeepWifiForRc`（FR-013）
- [x] T012 `src/webview/messageHandler.ts`＋`src/types`：`esp32Ota*` 訊息；機密不送 WebView 的測試
- [x] T013 `media/js/blocklyEdit.js`、`media/html/blocklyEdit.html`、CSS：ESP32 板型顯示狀態晶片與設定對話框，依板型切換文字與訊息（FR-001、FR-014）
- [x] T014 雲端截圖 ESP32 設定對話框亮暗色與窄視窗，給 Ray 確認外觀
- [x] T015 `media/locales/*/messages.js` 15 語系、`npm run validate:i18n`（Ray 確認外觀後）

## Phase 4：收尾

- [x] T016 `docs/specifications/03-hardware-support/esp32-ota.md`；產品 Skill 若描述上傳方式則同步（FR-016）
- [x] T017 型別檢查、lint、單元測試、建置、受影響畫面驗證
- [x] T018 Ray 在 Mac 實機測試 ESP32 DevKit（SC-006；2026-12-22 回覆「測試OK」，測試版本含 PR head 97d3968）
- [ ] T018b Super Mini 實機測試（Ray 2026-12-21 決定：ESP32 測過就合併，Super Mini 之後再測）
- [x] T019 AGENTS.md 計畫指標改回、PR、合併、技能回顧
