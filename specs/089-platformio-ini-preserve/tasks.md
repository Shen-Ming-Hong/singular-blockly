# Tasks：089 保留 platformio.ini 的使用者設定

- [x] T001 [US1][US2][US3] `src/test/services/platformioIni.test.ts` 先寫會失敗的測試
- [x] T002 [US1][US3] `src/services/platformioIni.ts`：`applyBoardConfig`（FR-001、FR-003、FR-004、FR-005）
- [x] T003 [US2] `src/services/platformioIni.ts`：`syncManagedSettings`（FR-002、FR-004、FR-005）
- [x] T004 `src/services/settingsManager.ts` 改用 T003，移除 `syncLibraryDeps`
- [x] T005 `src/webview/messageHandler.ts` 改用 T002，讀寫排隊（FR-006）
- [x] T006 `media/js/blocklyEdit.js` 換板時送新板子的函式庫，所有 `updateCode` 都帶函式庫清單（FR-007）
- [x] T007 更新 `docs/specifications/`、README 說明與冒煙腳本
- [x] T008 真實 VS Code 與 PlatformIO 驗證（SC-001～SC-003）
- [x] T009 Ray 實機測試（2026-12-23，macOS＋ESP32：重開編輯器、上傳、監看、監看中再上傳皆正確）
