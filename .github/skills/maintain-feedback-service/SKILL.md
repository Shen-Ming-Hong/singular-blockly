---
name: maintain-feedback-service
description: 修改、驗證或準備部署 Singular Blockly 的回饋服務（workers/feedback 的 Cloudflare Worker、D1、R2、GitHub App 同步、公開政策頁）與擴充套件端回饋流程時使用。涵蓋本地驗證、migration 順序、哪些正式環境操作必須先問 Ray、雲端工作階段的限制與回復。Use when changing or preparing to deploy the hosted feedback Worker and its extension-side client.
metadata:
  author: singular-blockly
  version: '1.0.0'
  category: maintenance
  inspired-by: Shen-Ming-Hong/singhong-tools singhong-tools-maintenance
---

# 維護回饋服務

回饋服務處理使用者的私密資料。程式修改照一般 PR 流程；Worker 程式合併後自動部署（見「合併後自動部署」），其他會改到正式資料或設定的動作仍先問 Ray。寫入任務先依 `maintain-singular-blockly` 建立分支與檢查重疊；涉及資料流、驗證或權限時同時使用 `security-checker`。

## 服務在哪裡

| 項目 | 位置 |
| --- | --- |
| Worker 程式 | `workers/feedback/src/`（`routes/`、`domain/`、`services/`、`storage/`），設定 `workers/feedback/wrangler.jsonc` |
| D1 schema | `workers/feedback/migrations/`，依序編號，只新增不改舊檔 |
| 測試 | `workers/feedback/test/`（unit、integration、e2e，vitest） |
| 擴充套件端 | `src/services/feedback*.ts`、`src/webview/feedbackPanel.ts` 與其 `src/test/` |
| 契約與腳本 | `scripts/feedback/`（contracts、portal locales、VSIX 隱私檢查、triage 技能測試） |
| 正式值、secret 清單、部署順序與回復 | [docs/feedback-deployment.md](../../../docs/feedback-deployment.md) |
| 發布前人工 gate | [docs/feedback-release-checklist.md](../../../docs/feedback-release-checklist.md) |
| 規格 | [user-feedback.md](../../../docs/specifications/06-features/user-feedback.md)，API／訊息／命令契約在同層的 `user-feedback-contracts/` |

正式 Worker、網域、D1、R2、私密 repo 與 Access 設定以部署手冊為準；不要從記憶或本文件推定，也不要把手冊的值抄進其他地方。

## 不可違反的限制

- **隱私**：測試、fixture、PR、issue、log 與回報只用虛構內容。不得把真實回饋、reporter 識別、附件、診斷值或私密 repo 的 issue 內容貼到公開 repo、PR 描述或對話。分流回饋用 `triage-user-feedback`，它是唯讀的。
- **秘密**：pepper、GitHub App private key、webhook secret、actor／repository id 只放 Cloudflare secret store。不寫進 Git、`.dev.vars` 以外的檔案、命令參數或 shell history；`.dev.vars` 用完即刪。
- **資料保護不變式**：R2 維持私有；公開核准只限 `OWNER_ACTOR_IDS`；GitHub 內容操作先以 numeric repository id 驗證 slug 與 visibility；webhook 驗 HMAC；刪除與 scrub 失敗時 fail closed，交給 durable outbox 重試。修改相關程式時保留並補強測試，不放寬。
- **回饋要帶完整的技術細節**（Ray，2026-12-12：「不然回饋機制就如同虛設」）：從診斷或錯誤畫面開回饋表單時，預填內容要附上判斷原因需要的資料，例如失敗的階段與代碼、設定是否有效、用了哪一套 Core、最後一次失敗的時間、階段與穩定錯誤代碼。不自動附上錯誤原文、log 或路徑，因為 `PRIVACY.md` 承諾不會這樣做；使用者可以自己貼上。路徑只給長度或經 `createPrivacyRedactor` 去識別化，而且使用者送出前看得到全部內容。#11、#12 只帶整體狀態，看不出原因（#371）。
- **VSIX 邊界**：`workers/`、部署檔、測試、fixture 與 secret 不得進 VSIX；改到 `.vscodeignore` 或打包設定時跑 `npm run feedback:verify-vsix:test`。

## 修改流程

1. 讀 `docs/feedback-deployment.md` 中與本次相關的段落，以及 `maintain-singular-blockly` 的 lessons 相關條目。
2. 改程式，沿用既有寫法。權限（401／403、Access、owner 限定）、資料規則與連動行為寫成 `workers/feedback/test/` 的 API 測試（Vitest 跑在 workerd、本機 D1），不開瀏覽器；新增規則時先故意改壞、只跑該測試檔確認會失敗再還原。新的 D1 欄位或表一律新增下一個編號的 migration，並在部署手冊記下「必須在哪個 Worker 版本切換流量前完成」；改欄位或移除欄位依 expand／contract 分成新增、搬資料、移除三步（見 `maintain-singular-blockly` 的 [驗證分層](../maintain-singular-blockly/references/verification-tiers.md) 第 8 條）。
3. 本地驗證（雲端容器同樣可跑）：

   ```bash
   npm run feedback:contracts
   npm run feedback:typecheck
   npm run feedback:test
   npm run feedback:portal-locales:check   # 改到 portal 或政策文字時先跑 feedback:portal-locales 重建
   npm run feedback:verify-vsix:test
   npm run ci:static
   ```

   改到擴充套件端回饋面板時另跑 `xvfb-run -a npm run test:unit:ci`，並依 `cloud-local-verification` 做視覺與互動驗證。改到政策頁或 portal 文字時依 `i18n-maintenance` 檢查 15 語系。
4. 依 `pr-review-release` 與整合佇列開 PR、合併。合併後由開 PR 的工作階段依下節自動部署，不另外問 Ray。

## 合併後自動部署

Ray 2026-11-23 決定：改到 `workers/feedback/` 的 PR 合併後，Worker 自動部署，不必先問；部署後回報 Ray。合併本身不會觸發部署，由開 PR 的工作階段在 `master` CI 綠燈後接著做，不等人提醒（`master` CI 不會喚醒工作階段，依 `maintain-singular-blockly`「驗證與交付」用背景監看每 30–60 秒查一次，綠燈就部署）。

1. 在乾淨的最新 `origin/master` worktree 執行 `npx wrangler d1 migrations list singular-blockly-feedback --config workers/feedback/wrangler.jsonc --remote`。有待套用的 migration 時停下，依下節先問 Ray；Worker 等 migration 套用後才部署（expand／contract 的順序）。
2. `npx wrangler deploy --config workers/feedback/wrangler.jsonc`，記下新的 version id 與上一版的 version id。
3. 部署後核對用命令一次跑完，不人工逐頁點：`/health`、`/privacy`、`/support`、`/terms` 為 HTTP 200，未認證的 attachment route 為 Access 302，`npx wrangler deployments list --config workers/feedback/wrangler.jsonc` 的最新一筆是新版本且承接 100% 流量。
4. 任何一項不通過，立刻用 `npx wrangler rollback <上一版 version id> --config workers/feedback/wrangler.jsonc` 回到上一個已驗證版本，再跑一次第 3 步，然後回報 Ray。兩版之間有 secret 變更時（回復會連 secret 一起還原），不自行回復，先問 Ray。
5. 開一個小 PR 把新的 version id 與核對結果寫進 `docs/feedback-deployment.md`（不寫秘密或使用者內容），依整合佇列自行合併；在討論串回報版本、核對結果，回復過的話也一併說明。

## 必須先問 Ray 的事

下列都會改到正式環境或使用者資料，即使 CI 全綠也要先取得 Ray 在對話中的明確同意，並附上要執行的步驟、驗證方式與回復計畫：

- 合併後自動部署以外的流量切換：部署未合併的程式、手動指定流量比例，或回復到「上一個已驗證版本」以外的版本。
- 對正式 D1 套用 migration，或任何正式 D1／R2 的寫入與刪除。執行前先用 `npx wrangler d1 time-travel info singular-blockly-feedback --config workers/feedback/wrangler.jsonc` 取得 bookmark 記進部署紀錄作為回復點。
- 新增、輪替或刪除 secret（輪替 reporter pepper 會讓現有匿名憑證失效，需要使用者通知計畫）。
- 改 DNS route、Cloudflare Access policy、GitHub App 權限、安裝範圍或 webhook。
- 在正式環境建立 synthetic 回饋做 smoke test。

部署順序、smoke test 項目與回復步驟一律照部署手冊；完成後把新的 Worker version id 與驗證結果寫回手冊，不寫入任何秘密或使用者內容。

## 雲端工作階段

- 可以：修改程式、跑上面所有本地驗證、讀部署手冊、用 `gh api`（REST）開 PR。
- 雲端工作階段可以執行正式部署（Ray 2026-10-21 決定；2026-11-23 起合併後的 Worker 部署不必先問，見「合併後自動部署」）。「必須先問 Ray 的事」仍須先在討論串取得 Ray 對該次操作的明確同意。環境的 `api.cloudflare.com` 由 proxy 注入 `CLOUDFLARE_API_TOKEN`，網路允許清單含 `blockly-support.singular-ai.org` 供部署後檢查。
- wrangler 的環境變數：`CLOUDFLARE_API_TOKEN=proxy-injected`（實際值由 proxy 注入）與 `CLOUDFLARE_ACCOUNT_ID`（由 `GET /client/v4/accounts` 取得）。部署步驟見「合併後自動部署」。
- `wrangler secret` 與正式 D1 migration 一樣各自需要 Ray 同意；secret 值不得出現在雲端命令參數、log 或對話。
- 需要讀正式狀態（例如目前流量版本）時，只做唯讀查詢，結果只回報摘要。

## 回報

列出改了哪些路由、資料表或流程、跑過的驗證與結果、部署的 version id 與核對結果（有回復也要寫），以及需要 Ray 決定的事項（例如待套用的 migration）。

## 收尾：經驗檢查（必過）

回報完成前，依 [經驗檢查](../maintain-singular-blockly/references/experience-check.md) 判斷這次有沒有值得登記的經驗：有就補進負責的技能並寫「已登記：…」，沒有就寫「檢查過，無新增」。結果寫進 PR 描述或最後回報；唯讀任務也要做，沒寫這一行不算完成。
