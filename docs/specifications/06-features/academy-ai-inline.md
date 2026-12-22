# 奇點學院 AI 灰字提示（Python inline completion）

> 狀態：預設關閉（`singularBlockly.academyAi.enabled`）。來源：specs/080-academy-ai-inline（2026-11，[PR #310](https://github.com/Shen-Ming-Hong/singular-blockly/pull/310)），已歸檔，現行行為以本文為準。

## 用途

讓奇點學院學生在 VS Code 編輯 `.py` 檔時取得 AI 灰字提示。模型（Mistral Codestral FIM）的 key 只放在奇點學院平台（Cloudflare），擴充只持有每位學生 30 天的通行證。

## 行為

- 設定關閉：不建立狀態列、不註冊 InlineCompletionItemProvider、不發任何請求。
- 設定開啟、未登入：狀態列「✨ 登入奇點 AI」，點擊開瀏覽器登入，等待回呼時顯示轉圈的「登入中…」（10 分鐘後失效）。
- 已登入：對 `python` 語言的 `file`、`untitled` 文件註冊 provider。停止打字 100 ms 才送（0.103 前為 300 ms），主動要提示（Alt+\ 或命令，`InlineCompletionTriggerKind.Invoke`）不等；同時只一個請求，新請求送出時才取消舊的，等待期間舊請求晚到的回應仍可沿用；照著灰字打字時直接回傳剩下的建議，不等也不送請求（記憶體只留最近一筆：文件 URI、版本、請求時游標位置與游標前文字的 SHA-256、建議文字；刪字、移到別處、換檔或建議已打完就清掉）；游標後同一行只剩空白或 `)]}` 才送；8 秒逾時。
- 建議選單（IntelliSense）開著時：打字會打開建議選單，0.104.0 以前此時一律不送，學生要打空白再刪除把選單關掉才看得到灰字（2026-12-20 學生回饋）。現在照 VS Code `InlineCompletionContext.selectedCompletionInfo` 的要求與 GitHub Copilot 的做法，把選中的項目當成已接受（prefix 是「項目範圍前的文字 + 項目文字」，suffix 從項目範圍後算），回傳的灰字以項目文字開頭、取代同一個範圍；照著灰字打字時選單跳出來，只要選中的項目仍是灰字的開頭，就直接沿用剩下的部分。這種灰字不預取（項目還沒進文件）。
- 記住最近的答案：每個真正送出的 `{prefix, suffix}`（含預取）答案以 SHA-256 為 key 記在記憶體，最多 32 筆、最舊的先丟。游標前後文字和之前完全一樣時（刪回去、重新選到同一個建議項目、接受建議項目後）直接顯示同一個灰字，不等也不送，所以同一段程式不會每次跳不同提示；停用提示或登出時清掉。
- 預取下一段：網路回來的建議 S 顯示後，立刻在背景送一個 `X-Singular-Prefetch: 1` 請求，prefix 是「游標前文字 + S」（同樣截成 12000），suffix 不變。結果只放記憶體、只留一筆，key 是文件 URI、那段 prefix 的長度與 SHA-256。游標前文字剛好等於那段 prefix（按 Tab 或自己打完 S）時立刻回傳，不等也不送；預取還在路上就等它，不另送。回傳後它成為照著打可沿用的那一筆，並照同樣規則再預取下一段。同時最多一個預取；打了和 S 不同的字、刪字、換檔時取消並清掉。預取失敗、空白或 429 一律安靜略過（不跳通知、不改狀態列、不顯示讀取中）；429 後 60 秒內不預取。
- 保持連線（2026-12-20，平台量測：學生從打字到看到灰字中位數約 1.1 秒，其中約 0.45 秒在網路）：Node 與 VS Code 1.126 的 `fetch`（undici）在伺服器沒給 `Keep-Alive` 提示時，連線閒置 4 秒就關掉，Cloudflare 不給提示，所以停手想一下再打字，下一個提示要重新做 TCP 與 TLS 握手。已登入、提示可用、視窗在前景、目前是 Python 編輯器時：切到 Python 檔（含登入、視窗回到前景）或在目前的 Python 檔打字時，若連線已閒置 3 秒就送一個 `GET /api/vscode/python-suggest`（平台立即回 405，不帶通行證、不帶程式碼）把連線打開；最後一次打字或切檔後 60 秒內，每當閒置滿 3 秒再送一次，之後停止。不用 `HEAD`，因為 undici 送完 HEAD 會關掉連線。不用自訂 dispatcher 延長閒置時間，以免繞過 VS Code 的 proxy 支援。實測（雲端容器的 VS Code 1.126、本機 HTTPS）：閒置 8 秒後的提示，沒保持連線時重新握手，保持連線時沿用同一條。
- 耗時量測：起點是 `provideInlineCompletionItems` 被呼叫，終點是回傳灰字；來源 `net`／`cache`（照著打）／`prefetch`（預取命中）／`late`（晚到回應）／`recent`（同一段文字之前的答案）。`net` 另記等待、網路往返與回應 `Server-Timing` 的 `total`。下一個非預取請求帶 `X-Singular-Timing: v1 src=net total=<ms> wait=<ms> net=<ms> [srv=<ms>] hits=<n> prefetchHits=<n>`（上一筆 `net` 加上之後沿用舊答案 cache／recent 與預取 prefetch 的命中次數），數字一律是 0–60000 的整數，送出後歸零；只放記憶體，不寫磁碟。平台還沒處理這兩個標頭時照常回應。
- 狀態列點擊開選單：暫停建議 15 分鐘（或恢復建議）、登出、關閉 Python 建議、隱私說明。

## 狀態列（2026-11-29 Ray 選定方案 A）

依 VS Code UX Guidelines〈Status Bar〉（短文字、一個圖示、右側跟著目前檔案、警告底色只當最後手段）與 GitHub Copilot 的單一圖示狀態，項目只在目前編輯器是 Python 時顯示，文字固定「奇點 AI」，狀態用圖示表達，細節放提示（WCAG 2.2 1.4.1：不只靠顏色）。

| 狀態 | 顯示 | 備註 |
| --- | --- | --- |
| 未登入 | `$(sparkle) 登入奇點 AI` | 點擊登入 |
| 登入中 | `$(loading~spin) 登入中…` | 點擊重新開啟登入頁 |
| 已連線 | `$(sparkle) 奇點 AI` | 提示顯示帳號 |
| 讀取中 | `$(loading~spin) 奇點 AI` | 請求超過 300 ms 才顯示，避免閃爍 |
| 限流暫停 | `$(clock) 奇點 AI` | 提示顯示恢復時間 |
| 自行暫停 | `$(debug-pause) 奇點 AI` | 選單「暫停建議 15 分鐘」，不跨重新載入 |
| 連不上 | `$(warning) 奇點 AI` | 網路錯誤、逾時或 5xx；平台任何回應即恢復 |
| 額度用完 | `$(clock) 奇點 AI 00:00` | 文字帶恢復時間，第一次跳一次通知，無底色 |
| 未開放 | `$(circle-slash) 奇點 AI` | 不跳通知 |
| 請更新 | `$(warning) 奇點 AI：請更新` | 唯一用警告底色；點擊開擴充頁 |

## 平台介面（v0.1，2026-11-29 平台確認）

| 步驟 | 請求 | 回應 |
| --- | --- | --- |
| 授權頁 | `GET /vscode/connect?state&code_challenge&redirect_uri`（瀏覽器） | 轉回 `redirect_uri?code&state`（code 60 秒、一次性） |
| 交換 | `POST /api/vscode/token` `{code, code_verifier, redirect_uri}` | `{token, expires_at, display_name}`；400 `VSCODE_AUTH_INVALID` |
| 補全 | `POST /api/vscode/python-suggest` Bearer，`{prefix, suffix}` | `{text}` |
| 撤銷 | `DELETE /api/vscode/token` Bearer | 一律 204 |

- `redirect_uri` = `<vscode.env.uriScheme>://Singular-Ray.singular-blockly/academy-auth`，scheme 白名單 `vscode`、`vscode-insiders`、`vscodium`。
- 每個請求帶 `X-Singular-Client: singular-blockly/<版本>`；建議請求另可帶 `X-Singular-Prefetch: 1`、`X-Singular-Timing`（只有數字，格式見上），body 仍只有 `prefix`、`suffix`。平台回應可帶 `Server-Timing: total;dur=<ms>`。
- prefix ≤ 12000（放不下時保留檔案開頭約 3000，其餘給游標前，切在行首行尾）、suffix ≤ 2000（UTF-16 code unit），擴充先截，平台也會截。

| 錯誤 | 擴充行為 |
| --- | --- |
| 401 `VSCODE_TOKEN_INVALID`／`EXPIRED` | 清 token，狀態未登入，提示一次 |
| 403 `PYTHON_SUGGEST_NOT_ALLOWED` | 本次工作階段停止，狀態「未開放」，不跳通知 |
| 426 `VSCODE_CLIENT_UNSUPPORTED` | 停止，狀態「請更新」，提示一次 |
| 429 `PYTHON_SUGGEST_RATE_LIMIT` | 暫停 `Retry-After` 秒（預設 60），狀態時鐘圖示 |
| 429 `PYTHON_SUGGEST_BUDGET`／`DAILY_LIMIT` | 到 `reset_at`（預設台灣隔天 00:00），狀態時鐘圖示加恢復時間 |
| 503、網路、逾時 | 繼續嘗試，狀態警告圖示（無底色） |
| 413 等其他錯誤 | 略過 |

## 安全與隱私

- 平台網址固定 `https://academy.singular-ai.org`，沒有使用者設定；只有非 Production 的 extensionMode 可用 `SINGULAR_ACADEMY_ORIGIN` 指向 loopback mock。
- PKCE S256；`state` 與 `code_verifier` 只在記憶體、10 分鐘、一次性，以 `timingSafeEqual` 比對。
- token 只存 SecretStorage（`singular-blockly.academyAi.session`），不寫設定、不進 log、不進 WebView。
- 只送目前檔案的開頭與游標前後片段；不送檔名、路徑、專案或遙測。見 `PRIVACY.md`。

## 程式位置

`src/services/academyAi/`（protocol、client、auth、inline provider、controller），`src/extension.ts` 只負責接線。測試：`src/test/services/academyAi.test.ts`（含本機 HTTP mock 平台）。
