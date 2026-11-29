# Feature Specification: 奇點學院 AI 灰字提示（Python inline completion）

**Feature Branch**: `claude/project-thread-f88fjq`（雲端工作階段指定分支）
**Spec Folder**: `specs/080-academy-ai-inline`
**Created**: 2026-11-29
**Status**: Implemented
**Input**: Ray 2026-11-29 需求：讓奇點學院學生在 VS Code 編輯 Python 時取得平台代理的 AI 灰字提示；key 只在平台，擴充只持有每位學生的通行證。平台端介面以 v0.1（2026-11-29 平台確認）為準。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 學生登入並在 .py 檔看到灰字提示 (Priority: P1)

學院學生在設定開啟 `singularBlockly.academyAi.enabled`，點狀態列「登入奇點 AI」，瀏覽器開啟學院授權頁並同意，回到 VS Code 後狀態列變成「✨ 奇點 AI」。在 `.py` 檔停止打字 300 ms 後，游標後出現灰字，按 Tab 接受。

**Why this priority**: 這是整個功能的價值。

**Independent Test**: 用 mock 平台完成授權碼交換，打字後確認只送一次 `python-suggest`，回傳文字成為 InlineCompletionItem。

**Acceptance Scenarios**:

1. **Given** 設定開啟、未登入，**When** 執行登入並收到正確 state 的回呼，**Then** 以 `{code, code_verifier, redirect_uri}` 交換 token，token 存在 SecretStorage，狀態列顯示已連線。
2. **Given** 已登入，**When** 在 Python 檔游標後只有空白或右括號時停止打字 300 ms，**Then** 送出一次只含 `prefix`、`suffix` 的請求，顯示回傳的 `text`。
3. **Given** 已登入，**When** 300 ms 內又打字，**Then** 前一次不送出或被取消，只有最後一次送出。
4. **Given** 建議選單開著或游標後還有其他程式碼，**Then** 不送出請求。

### User Story 2 - 錯誤與額度狀態 (Priority: P2)

平台回錯誤時，擴充照約定停用、暫停或請學生重新登入，並在狀態列說明，不連續打擾學生。

**Independent Test**: mock 平台回各種錯誤碼，檢查狀態與之後是否再送出。

**Acceptance Scenarios**:

1. 401（`VSCODE_TOKEN_INVALID`／`VSCODE_TOKEN_EXPIRED`）→ 刪除 token、狀態列「未登入」、提示一次重新登入。
2. 403 `PYTHON_SUGGEST_NOT_ALLOWED` → 本次工作階段不再送出，狀態列禁止圖示，不跳通知。
3. 429 `PYTHON_SUGGEST_RATE_LIMIT` → 依 `Retry-After`（無則 60 秒）暫停。
4. 429 `PYTHON_SUGGEST_BUDGET`／`PYTHON_SUGGEST_DAILY_LIMIT` → 到 `reset_at`（無則台灣時間隔天 00:00）前不送出，狀態列時鐘圖示加恢復時間，第一次提示一次。
5. 426 `VSCODE_CLIENT_UNSUPPORTED` → 停止送出，提示一次「請更新 Singular Blockly」，狀態列「奇點 AI：請更新」（唯一用警告底色）。
6. 503、413、網路錯誤、逾時 → 這次略過，狀態不變。

### User Story 3 - 登出與只用 Blockly 的使用者不受影響 (Priority: P3)

點狀態列開選單，選「登出」後本機 token 刪除並呼叫撤銷端點。設定關閉時不出現狀態列、不註冊 provider、不發任何網路請求。

**Acceptance Scenarios**:

1. **Given** 已登入，**When** 選登出，**Then** 先刪本機 token，再 `DELETE /api/vscode/token`；撤銷失敗不影響本機登出。
2. **Given** 設定為預設 false，**Then** 沒有狀態列項目、沒有 InlineCompletionItemProvider、沒有任何對學院平台的請求。

### Edge Cases

- 回呼的 state 不符、過期（10 分鐘）或重複使用 → 丟棄，提示登入連結已失效。
- 在不支援的編輯器（`uriScheme` 不是 vscode／vscode-insiders／vscodium）→ 不開瀏覽器，提示不支援。
- token 的 `expires_at` 已過 → 視同未登入並刪除。
- prefix／suffix 截斷不可切開 UTF-16 代理對。
- 回傳 `text` 為空或不是字串 → 不顯示；超過 2000 字元截斷。
- 設定在執行中切換 → 立即註冊或解除。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 新增 application 範圍設定 `singularBlockly.academyAi.enabled`（boolean，預設 false）。
- **FR-002**: 設定關閉時，擴充不得建立狀態列項目、不得註冊 InlineCompletionItemProvider、不得對學院平台發出請求。
- **FR-003**: 登入使用 PKCE S256：32 bytes 隨機 `code_verifier`、16 bytes 隨機 `state`，只存在記憶體，10 分鐘有效，一次性。
- **FR-004**: `redirect_uri` 為 `<vscode.env.uriScheme>://Singular-Ray.singular-blockly/academy-auth`，scheme 只允許 vscode、vscode-insiders、vscodium。
- **FR-005**: token 交換送 `{code, code_verifier, redirect_uri}`，`redirect_uri` 與開 `/vscode/connect` 時完全相同。
- **FR-006**: token、到期時間與顯示名稱只存 `context.secrets`，不寫設定、不進 log、不送進 WebView。
- **FR-007**: 只對 `python` 語言、`file` 與 `untitled` scheme 註冊 provider；設定開啟且已登入才註冊。
- **FR-008**: 補全請求 body 只有 `prefix`（≤ 6000 UTF-16 code units，保留靠近游標的部分）與 `suffix`（≤ 2000），帶 `Authorization: Bearer` 與 `X-Singular-Client: singular-blockly/<版本>`。
- **FR-009**: 停止打字 300 ms 才送；同時最多一個請求，新的取消舊的；游標後同一行只剩空白或 `)]}` 才送；建議選單開著不送；8 秒逾時。
- **FR-010**: 錯誤依 User Story 2 處理。
- **FR-011**: 狀態列項目只在目前編輯器是 Python 時顯示，文字固定「奇點 AI」，以圖示區分已連線、讀取中、限流暫停、自行暫停、連不上、額度用完、未開放、請更新；未登入顯示「登入奇點 AI」、等待回呼顯示「登入中…」。未登入時點擊開始登入，其他狀態點擊開選單（暫停 15 分鐘或恢復、登出、關閉功能、隱私說明）。只有「請更新」使用警告底色（2026-11-29 Ray 選定方案 A）。
- **FR-012**: 登出先刪本機 token，再以 Bearer 呼叫 `DELETE /api/vscode/token`（逾時 5 秒、失敗不提示）。
- **FR-013**: 平台網址固定為 `https://academy.singular-ai.org`，不提供使用者設定；只有在非 Production 的 extensionMode 下可用環境變數 `SINGULAR_ACADEMY_ORIGIN` 指向 mock。
- **FR-014**: 介面字串支援 15 語系；PRIVACY.md 說明送出內容。

### Key Entities

- **AcademySession**：`token`、`expiresAt`、`displayName`，存在 SecretStorage 的單一 JSON。
- **PendingSignIn**：`state`、`codeVerifier`、`redirectUri`、`createdAt`，只在記憶體。
- **Suggestion gate**：`pausedUntil`（限流）、`quotaUntil`（額度）、`blocked`（not-allowed／unsupported，限本次工作階段）。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 設定關閉時，測試確認 0 個 provider、0 個狀態列項目、0 次網路請求。
- **SC-002**: 連續打字 5 次（間隔 < 300 ms）只送出 1 次請求。
- **SC-003**: 每個約定錯誤碼都有對應的單元測試，且錯誤後的送出行為符合約定。
- **SC-004**: log 與設定檔中不出現 token、prefix 或 suffix 內容（測試以 log stub 檢查）。

## Assumptions

- 平台端點尚未上線，以 mock 測試；介面以 2026-11-29 平台確認的 v0.1 為準。
- v1 不支援 Notebook、vscode.dev／Codespaces 等遠端與網頁環境。
- 狀態列點擊開選單是 Ray 收到提案後未反對、可逆的 UI 做法；狀態列外觀於 2026-11-29 實測後由 Ray 要求重新提案並選定方案 A，Ray 確認外觀前功能維持預設關閉。
- 「額度用完」的恢復時間以平台 `reset_at` 為準，台灣時間隔天 00:00 只是備援。
