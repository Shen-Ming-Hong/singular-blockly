# 奇點學院 AI 灰字提示（Python inline completion）

> 狀態：預設關閉（`singularBlockly.academyAi.enabled`）。規格：`specs/080-academy-ai-inline/`。

## 用途

讓奇點學院學生在 VS Code 編輯 `.py` 檔時取得 AI 灰字提示。模型（Mistral Codestral FIM）的 key 只放在奇點學院平台（Cloudflare），擴充只持有每位學生 30 天的通行證。

## 行為

- 設定關閉：不建立狀態列、不註冊 InlineCompletionItemProvider、不發任何請求。
- 設定開啟、未登入：狀態列「奇點 AI：未登入」，點擊開瀏覽器登入。
- 已登入：對 `python` 語言的 `file`、`untitled` 文件註冊 provider。停止打字 300 ms 才送；同時只一個請求，新的取消舊的；游標後同一行只剩空白或 `)]}` 才送；建議選單開著時不送；8 秒逾時。
- 狀態列點擊開選單：登出、關閉 Python 建議、隱私說明。

## 平台介面（v0.1，2026-11-29 平台確認）

| 步驟 | 請求 | 回應 |
| --- | --- | --- |
| 授權頁 | `GET /vscode/connect?state&code_challenge&redirect_uri`（瀏覽器） | 轉回 `redirect_uri?code&state`（code 60 秒、一次性） |
| 交換 | `POST /api/vscode/token` `{code, code_verifier, redirect_uri}` | `{token, expires_at, display_name}`；400 `VSCODE_AUTH_INVALID` |
| 補全 | `POST /api/vscode/python-suggest` Bearer，`{prefix, suffix}` | `{text}` |
| 撤銷 | `DELETE /api/vscode/token` Bearer | 一律 204 |

- `redirect_uri` = `<vscode.env.uriScheme>://Singular-Ray.singular-blockly/academy-auth`，scheme 白名單 `vscode`、`vscode-insiders`、`vscodium`。
- 每個請求帶 `X-Singular-Client: singular-blockly/<版本>`。
- prefix ≤ 6000、suffix ≤ 2000（UTF-16 code unit），擴充先截，平台也會截。

| 錯誤 | 擴充行為 |
| --- | --- |
| 401 `VSCODE_TOKEN_INVALID`／`EXPIRED` | 清 token，狀態未登入，提示一次 |
| 403 `PYTHON_SUGGEST_NOT_ALLOWED` | 本次工作階段停止，狀態「未開放」，不跳通知 |
| 426 `VSCODE_CLIENT_UNSUPPORTED` | 停止，狀態「請更新」，提示一次 |
| 429 `PYTHON_SUGGEST_RATE_LIMIT` | 暫停 `Retry-After` 秒（預設 60） |
| 429 `PYTHON_SUGGEST_BUDGET`／`DAILY_LIMIT` | 到 `reset_at`（預設台灣隔天 00:00），狀態「額度用完」 |
| 503、413、網路、逾時 | 略過 |

## 安全與隱私

- 平台網址固定 `https://academy.singular-ai.org`，沒有使用者設定；只有非 Production 的 extensionMode 可用 `SINGULAR_ACADEMY_ORIGIN` 指向 loopback mock。
- PKCE S256；`state` 與 `code_verifier` 只在記憶體、10 分鐘、一次性，以 `timingSafeEqual` 比對。
- token 只存 SecretStorage（`singular-blockly.academyAi.session`），不寫設定、不進 log、不進 WebView。
- 只送游標前後片段；不送檔名、路徑、專案或遙測。見 `PRIVACY.md`。

## 程式位置

`src/services/academyAi/`（protocol、client、auth、inline provider、controller），`src/extension.ts` 只負責接線。測試：`src/test/services/academyAi.test.ts`（含本機 HTTP mock 平台）。
