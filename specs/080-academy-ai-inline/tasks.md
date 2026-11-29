# Tasks: 奇點學院 AI 灰字提示

## Phase 1: Setup

- [x] T001 Spec Kit 版本門檻（CLI 1.4.5，integration status OK）並建立 `specs/080-academy-ai-inline/`
- [x] T002 `package.json`：設定、命令、`onUri` activation；15 個 `package.nls*.json`

## Phase 2: Foundational

- [x] T003 [P] `src/services/academyAi/academyAiProtocol.ts`
- [x] T004 [P] `src/services/academyAi/academyAiClient.ts`
- [x] T005 `src/services/academyAi/academyAiAuth.ts`

## Phase 3: User Story 1（登入與補全）🎯 MVP

- [x] T006 [US1] 測試：PKCE（RFC 7636 附錄 B 向量）、redirect_uri、connect URL、截斷、觸發條件
- [x] T007 [US1] 測試：token 交換 body 含 redirect_uri、state 一次性與過期
- [x] T008 [US1] `src/services/academyAi/academyAiInlineProvider.ts` 與防抖、取消測試
- [x] T009 [US1] `src/services/academyAi/academyAiController.ts`、`src/extension.ts` 接線

## Phase 4: User Story 2（錯誤與額度）

- [x] T010 [US2] client 錯誤解析（`Retry-After`、`reset_at`）測試
- [x] T011 [US2] controller gate：401／403／426／429／503 測試

## Phase 5: User Story 3（登出、預設關閉）

- [x] T012 [US3] 登出順序與撤銷失敗測試
- [x] T013 [US3] 設定關閉時零 provider、零狀態列、零請求測試

## Phase 6: Polish

- [x] T014 15 語系執行期字串（`media/locales/*/messages.js`），`validate:i18n`
- [x] T015 `PRIVACY.md`、雙語 CHANGELOG Unreleased、`docs/specifications/` 新文件、README 段落
- [x] T016 雲端本地驗證：lint、單元、i18n、compile、真實 VS Code 截圖
