# 任務：090 外部修改衝突

## 基礎

- [ ] T001 `specs/tla/external-edit-conflict/`：模型與性質
- [ ] T002 `src/services/workspaceParts.ts` 與測試 `src/test/services/workspaceParts.test.ts`
- [ ] T003 `src/services/workspaceConflictStore.ts`、`src/types/workspaceValidation.ts` 的訊息型別

## 故事 1（P1）

- [ ] T004 `src/services/workspaceCandidateService.ts`：存檔前檢查、held、衝突、選擇、恢復；測試 `src/test/services/workspaceConflict.test.ts`
- [ ] T005 `src/webview/messageHandler.ts`、`webviewManager.ts`：訊息轉送與存檔回覆
- [ ] T006 `media/js/workspaceConflict.js`、`blocklyEdit.js`、`blocklyEdit.html`、`blocklyEdit.css`：對話框、未存檔檢查、拖曳
- [ ] T007 `blockDiffController.ts`、`blocklyCompare.js`、`blocklyCompare.html`：比較頁選擇

## 故事 2（P1）

- [ ] T008 `workspaceCandidateService.ts`：舊版本判斷與載入前備份

## 故事 3（P2）

- [ ] T009 狀態檔新增兩種狀態；`resources/project-skills/` 說明並重新產生 manifest

## 收尾

- [ ] T010 備份管理名稱、15 語系、README、CHANGELOG
- [ ] T011 更新 `specs/tla/workspace-save-queue` 並重跑全部模型
- [ ] T012 真實 VS Code 驗證與截圖
- [ ] T013 converge：對照規格逐項確認，還原 `AGENTS.md` 計畫指標
