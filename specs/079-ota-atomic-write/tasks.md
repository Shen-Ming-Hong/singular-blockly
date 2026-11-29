# 任務：CyberBrick Wi-Fi 上傳不再留下半截程式，也不再誤報成功

**輸入**：[spec.md](./spec.md)、[plan.md](./plan.md)

## Phase 1：模型

- [x] T001 `CyberBrickOtaUpload.tla` 加上 `AtomicWrite`、`VerifyOnRecover`；`expected.txt` 改為 `holds`，TLC 驗證（FR-005、SC-001）

## Phase 2：裝置端（US1）

- [x] T002 [US1] 先寫 `cyberbrickOtaAgentWrites.test.ts` 與 CPython harness，確認 1.5.9 代理程式會留下半截檔
- [x] T003 [US1] 代理程式暫存檔與改名、`G()`、health `appSha256`、目標版本 1.6.0（FR-001、FR-002、FR-004）

## Phase 3：擴充功能端（US2）

- [x] T004 [US2] 先寫兩次逾時的三種 health 測試，確認舊程式會誤報成功
- [x] T005 [US2] `tryRecoverFromUploadTimeout` 比對 `appSha256`（FR-003）

## Phase 3b：開機 Wi-Fi 與離線訊息（US3）

- [x] T009 [US3] 先改 `cyberbrick-rc-ota-generation.test.ts` 與新增離線測試，確認舊程式失敗
- [x] T010 [US3] 啟動段移除 `disconnect()`／`reconnects=0`；上傳錯誤分類 `offline`（FR-006、FR-007）

## Phase 4：收尾

- [x] T006 更新 `docs/specifications/03-hardware-support/cyberbrick-micropython.md` 與 `specs/tla/cyberbrick-ota-upload/README.md`
- [x] T007 型別檢查、ESLint、完整單元測試、`npm run compile`
- [x] T008 Ray 實機測試（SC-003，2026-11-29 通過）
