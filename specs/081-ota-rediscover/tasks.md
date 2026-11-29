# Tasks：CyberBrick 換網路後，Wi-Fi 上傳自動找回板子

**輸入**：[spec.md](./spec.md)、[plan.md](./plan.md)

## Phase 1：區網探測器（US1）

- [x] T001 [US1] 新增 `src/test/services/cyberbrickOtaLanDiscovery.test.ts`：網段計算（/24、比 /24 小的網段、多介面去重、排除自己與 internal／公網）、`isOnLocalSubnet`。
- [x] T002 [US1] 同檔：兩階段探測（第一階段沒有 `Authorization`、只有 401 `{"error":"auth"}` 成為候選、最多 3 個帶 token 確認、裝置 ID 不符不採用、整體逾時回傳 not-found）。
- [x] T003 [US1] 新增 `src/services/cyberbrickOtaLanDiscovery.ts` 讓 T001、T002 通過；日誌只記網段數、候選數與結果，不記 token（FR-010）。

## Phase 2：上傳器整合（US1、US3）

- [x] T004 [US1] `src/test/services/cyberbrickOtaUploader.test.ts`：舊 IP EHOSTDOWN → 探測找到新 IP → 上傳到新 IP，設定的 `lastKnownIp` 更新。
- [x] T005 [US1] 同檔：舊 IP 回 401（被別台佔走）→ 找到自己的板子；舊 IP 不在本機網段 → 不做短暫等待直接探測。
- [x] T006 [US3] 同檔：找不到 → 錯誤碼不變，下一步包含 USB 提示；`checkReadiness()` 不呼叫探測器。
- [x] T007 [US1] 修改 `src/services/cyberbrickOtaUploader.ts` 與 `cyberbrickUploadErrors.ts`（如需）讓 T004–T006 通過，既有測試不變。

## Phase 3：USB 上傳順便記住 IP（US2）

- [x] T008 [US2] `src/test/services/micropythonUploaderCyberBrickHelpers.test.ts`：檢查腳本 JSON 解析、舊格式退回、回呼只在 ota＋兩值非空時觸發、腳本不含 `connect(`／`active(`。
- [x] T009 [US2] 修改 `src/services/micropythonUploader.ts` 讓 T008 通過。
- [x] T010 [US2] `messageHandler` 測試：只在裝置 ID 相符時更新 `lastKnownIp`，結果訊息不含觀察值。
- [x] T011 [US2] 修改 `src/webview/messageHandler.ts`：注入區網探測器給 OTA 上傳器、設定 USB 回呼。

## Phase 4：收尾

- [x] T012 更新 `docs/specifications/03-hardware-support/cyberbrick-micropython.md` 的 OTA 位址說明。
- [x] T013 `npm run compile`、`npm run lint`、型別檢查、相關測試全過；記錄於 PR。
- [ ] T014 #308 合併後同步 master，依 `tla-models.md` 確認 TLA+ 模型是否需要更新。
- [ ] T015 Ray 實機測試（SC-004），通過後開 PR。
