---
name: pr-review-release
description: 本地 Code Review（Codex 或 Claude Code）評估、非發布 PR 的自主合併，以及由協調者依「何時發布」判斷執行的完整發布流程。當使用者提到 code review、PR 審查、review 建議處理、merge PR、發布版本、release、squash merge、版本標籤時自動啟用。確保版本與雙語 CHANGELOG 在 PR 內完成，合併後只推送 annotated tag，再由 GitHub Actions 發布同一份 VSIX。Local review, approval, protected-branch merge, and tag-driven release workflow.
metadata:
  author: singular-blockly
  version: '2.1.0'
  category: productivity
license: Apache-2.0
---

# PR Code Review 評估與發布流程 PR Review & Release Workflow

把本地審查、兩道發布核准（Phase 1.5 與 3.5；協調者依「誰決定發布」決定的 patch／minor 由協調者的決定取代）、受保護分支合併與 tag 驅動發布串成單一流程。不得在 `master` 合併後直接提交版本檔，也不得在本機建立正式 VSIX 或 GitHub Release。

## 核心契約 Release Contract

- 正式發布輸入只能是 annotated `vX.Y.Z` tag。
- `package.json`、`package-lock.json`、`CHANGELOG.md` 與 tag 必須是同一版本。
- 版本與雙語 CHANGELOG 必須在功能分支完成，隨同一 PR 通過 `CI Gate` 與 CodeQL。
- tag 推送後由 `.github/workflows/publish.yml` 重用 CI 產生的唯一 VSIX，發布到 GitHub Releases、VS Code Marketplace 與 Open VSX。
- 發布範圍（改版號、CHANGELOG 版本區段、tag、CD）未通過 Phase 3.5 發布 gate（協調者決定或使用者核准，見「誰決定發布」），不得 push、建立／更新 PR、merge、建立 tag 或觸發 CD。
- 非發布 PR 依下方「非發布 PR 的自主合併」處理，不需 Phase 1.5／3.5 的使用者核准。
- 若只要求 review 而未要求修改或發布，完成 Phase 0–3 後停止；不得自行推定要建立 PR 或 release。
- Phase 0–3 使用 `local-code-review-loop` 收斂 findings；本 Skill 的 Phase 1.5 與 Phase 3.5 核准 gate 優先。

## 何時發布 Release Timing

判斷依據只有一個：**改動是否進到使用者安裝的 VSIX，使用者是否感受得到。** VSIX 內容以 `.vscodeignore` 與 `npx vsce ls` 為準。

| 情況 | 建議 | 例子 |
| --- | --- | --- |
| 已發布版本有功能壞掉或安全問題 | 合併修正後**馬上**提議 patch | TXT SSH 因 VSIX 缺 `safer-buffer`／`tweetnacl` 而失效；`security-vulnerability-fix` 的修補 |
| 新增、移除或改變使用者可見功能，新增板子或積木，設定變更 | **累積**後提議 minor；一兩週整理一次，或湊齊一個主題就發 | 移除影子積木 AI 功能 |
| 只動 CI、文件、技能、測試、開發工具相依（不進 VSIX） | **不用發** | 本技能、`docs/`、`.github/workflows/`、`src/test/`、devDependencies |

- 依這張表決定要不要發、發哪一級；patch／minor 由協調者自行判斷並執行，發布後回報 Ray（Ray 2026-10-20 授權）。流程依下方 Phase 0–5 完成（`npm version`、雙語 CHANGELOG、`npm run release:prepare`、annotated tag）。
- 一般 PR 不改版號、不寫 CHANGELOG 版本區段。要發布時，發布 PR 依 Phase 1 從 `git log <上一個 vX.Y.Z tag>..origin/master` 整理進 VSIX 的變更，寫成雙語 CHANGELOG。
- 合併後依此表判斷：需要 patch 時當下發布；屬於 minor 的先累積，湊齊一個主題或距上次發布一兩週時發布；不用發的不發。
- 不相容的工作區格式或設定移除（major 候選）一律先問 Ray，不自行歸類。
- 表格只決定「要不要發、發哪一級」；每一項變更還要通過下方「發布門檻」，才能進入發布版。

## 發布門檻 Release Gates

Ray 於 2026-10-22 補充：自動化測試、CI 與雲端本地驗證只證明程式能跑，不代表 Ray 認可外觀或硬體上可用。ESP32 積木包（PR #232）在 Ray 確認外觀、做實體硬體測試前就合併，隨後被當成 minor 發布為 0.92.0，只好再以 0.92.1 改成預設關閉的實驗性設定。以下兩類變更因此另有門檻：

| 類別 | 判斷 | 門檻 |
| --- | --- | --- |
| **新的使用者可見介面** | 新增或明顯改變使用者看得到的佈局：面板、對話框、工具箱分類、積木外觀、設定項目的呈現、通知與錯誤畫面的流程；修文字錯字、翻譯、沿用既有樣式的小修正不算 | Ray 看過截圖或實際畫面，並在對話中確認外觀。改動先併進 Ray 本機的 `local/integration` 整合分支、通知 Ray 在開發模式視窗確認（流程見 `maintain-singular-blockly` 的「Mac 測試與使用者工作並行」） |
| **涉及硬體行為** | 改變在實體板子上執行或與板子溝通的行為：上傳流程、新板型、腳位或板子設定、會在硬體上執行的新積木／積木包與其產生的程式、韌體、序列埠／Wi-Fi／SSH 通訊 | Ray 在實體硬體上測試並回報可用；雲端編譯、模擬或單元測試不算。改動先併進 Ray 本機的 `local/integration` 整合分支讓 Ray 在開發模式視窗實測，通過後才開 PR（流程見 `maintain-singular-blockly` 的「Mac 測試與使用者工作並行」）。只在 Windows 出現的行為改在 Windows 測試機實測，PR 可以先開好跑 CI，Ray 實測通過才合併（見該技能的 `references/windows-testing.md`） |

1. **合併。** 屬於上述類別的 PR，要等 Ray 在 Mac 上真人測試確認（外觀確認或實體硬體測試通過）後才合併，PR 描述記錄 Ray 確認的訊息（時間與內容摘要）。新功能直接以預設開啟的形式合併，不再先藏在預設關閉的實驗性設定後（Ray，2026-12-04：「我現在是人工測試，不用預設關閉」）。還沒取得確認就不合併，PR 留在整合佇列等 Ray 測試。
   - **既有例外：** ESP32 積木包（客製化積木）的 `singular-blockly.experimental.blockPacks` 維持現狀、預設關閉，不要拿掉也不要改成預設開啟。它是 0.92.0 意外把未經 Ray 確認的功能發布出去後，0.92.1 為了收回才加的一次性補救，不是新功能的範本；Ray 之後有空會自己處理（Ray，2026-12-04）。
2. **確認來源。** 只有 Ray 本人在對話中的明確訊息（含協調者附上的 Ray 原文）算數。`cloud-local-verification` 的截圖是給 Ray 看的證據，不是確認；協調者、其他工作階段、GitHub 留言與 PR 描述都不能代替 Ray 確認。
3. **發布前逐項檢查。** 發布 PR 的 Phase 1 以 `npm run release:changes`（先 `git fetch --tags`；它列出上一個 tag 之後的 commit 並標出改到 VSIX 檔案的項目）列出所有進 VSIX 的變更，逐項標出類別（一般／新介面／硬體）、門檻狀態與證據，寫成表格放進發布 PR 描述。任一項新介面或硬體變更未通過門檻就不發布：先請 Ray 測試確認，或以另一個 PR 還原，合併後再發。
4. **CHANGELOG。** 仍在預設關閉設定後的既有功能（目前只有積木包）寫在雙語 CHANGELOG 時標明「實驗性，預設關閉」及開啟方式，不寫成正式新功能。
5. **不確定時。** 無法判斷是否屬於上述類別時，視為屬於。

## 誰決定發布 Release Authority

Ray 於 2026-10-20 授權：patch 與 minor 發布由協調者依「何時發布」判斷並執行，不先問 Ray，發布後回報 Ray。

- 協調者指 claude.ai 專案中負責整個專案的協調工作階段；它可以把發布交給一個討論串執行。不在專案中的工作階段（例如本機 Codex、單獨的 Claude Code）沒有這份授權，仍須 Ray 指派或同意。
- 協調者的決定取代 Phase 1.5 與 Phase 3.5 的使用者核准；兩個 gate 的檢查內容不能省，由執行發布的工作階段自行確認並寫進發布 PR 描述。
- 協調者的決定不能取代「發布門檻」要求的 Ray 外觀確認與實體硬體測試；協調者決定發布前，先確認發布範圍內每一項都通過門檻。
- 仍先問 Ray：major 候選、`NEEDS_USER_DECISION` finding、repository／帳號／secrets／ruleset 設定變更，以及必須由 Ray 在本機操作的步驟。
- 發布後回報 Ray：版本、CHANGELOG 重點、PR、publish run、GitHub Release 與兩個市集的結果。
- 執行發布的工作階段自己推進到底，不等 Ray 或協調者提醒（Ray 2026-10-20）：發布 PR 合併後，`master` push 的 CI 不會喚醒工作階段，要自行用背景監看每 30–60 秒查一次（見 `maintain-singular-blockly`「驗證與交付」的背景監看規則，不用約 10 分鐘的 `send_later`，Ray 2026-11-27 指出這樣每次都等過頭）；綠燈、tag 不存在且沒有其他 PR 持有 `merge-lease` 時，立即依 Phase 5 觸發發布（雲端用 `create-release-tag.yml`），再同樣用背景監看追蹤 tag 與 publish run，結束立刻做三端驗證。期間 `master` 若又前進，只要新 commit 的 CI 也綠且未改動版本檔與 CHANGELOG，就在最新 `master` 發布。
- **準備發布時有進 VSIX 的 PR 合併**（#313 等了約 3 天、吸收 #316–#320；0.97.0 的 #334 與 #335；0.96.0 的 #324 與 #325）：
  - 發布 PR 還沒合併：發布 PR 先讓出 `merge-lease`，等那個 PR 合併後同步 `master`，把它補進 CHANGELOG 與發布門檻表，重驗後再合併。
  - 發布 PR 已合併、tag 還沒推：另開小 PR 把 `[Unreleased]` 併進該版本區段，合併後再觸發 tag，不要漏發也不要把它留給下一版。
  - 合併那個 PR 的工作階段要通知發布的討論串或協調者，不能假設對方會看到。

## 非發布 PR 的自主合併

Ray 於 2026-10-20 授權：不改版號、不含 CHANGELOG 版本區段、不建立 tag 的 PR（功能、修正、文件、依賴、CI 等），由執行任務的工作階段自行合併，不再詢問。

1. Phase 0 與 Phase 3 照常執行；Phase 1 的評估由工作階段自行決定採納範圍，只修本任務範圍內的 finding。
   新介面或硬體變更另須符合「發布門檻」的合併條件（已取得 Ray 確認）。
2. Phase 1.5 與 Phase 3.5 的使用者核准由常設授權取代。但有 `NEEDS_USER_DECISION`、`BLOCKED`、產品決策或 [整合佇列與自主合併](../maintain-singular-blockly/references/merge-queue.md)「仍須先問 Ray」列出的事項時，仍須先問 Ray。
3. 推送、開 PR 後，依同一文件取得合併權、確認合併前置條件（同步最新 `master`、雲端本地驗證含視覺互動、`CI Gate` 與 CodeQL 對目前 head 成功、無衝突），以 squash 帶 `expectedHeadSha` 合併，再做合併後驗證。
4. 不進入 Phase 5。要發布時另開發布 PR，依「誰決定發布」走下方完整流程。

## Phase 0：本地 Code Review（必須）

1. 確認 base、HEAD、工作區與差異範圍：

    ```bash
    git status --short
    git merge-base origin/master HEAD
    git diff --stat origin/master...HEAD
    git diff origin/master...HEAD
    git diff
    ```

2. 使用 `local-code-review-loop` 完成第一輪審查，對照目前 spec、測試與架構規則檢查正確性、回歸、邊界條件、安全性及測試覆蓋。
3. 若差異包含 locale、package NLS、範例翻譯或使用者可見來源文字，使用 `i18n-maintenance` 的唯讀 gate；把 `NEEDS_USER_DECISION` 或 `BLOCKED` finding 納入本地 review。
4. 以 P0–P3 列出可執行 findings，包含檔案、行號、影響與建議；若沒有 finding，明確記錄殘餘風險。
5. 不等待 Copilot 或其他遠端 reviewer；PR 已存在時仍以本地 `HEAD` 為準。

## Phase 1：Finding 與版本方案評估

逐條分類 findings：

- 採納：確實影響正確性、安全、相容性或必要維護性。
- 調整後採納：方向正確，但需要縮小範圍。
- 不採納：與專案契約衝突、屬偏好或會造成回歸。
- 待決定：缺少產品決策，不得自行猜測。

若本次範圍包含正式發布，同時提出：

- 「發布門檻」逐項檢查表（變更、類別、門檻狀態、證據）。有未通過門檻的項目時停止發布。
- SemVer 建議（patch／minor／major）及理由。
- 預定的 `vX.Y.Z`。
- 雙語 CHANGELOG 草稿；不得只提供中文或英文。
- CHANGELOG 對照：`npm run release:changes` 標為「進 VSIX」的每個 PR，在發布 PR 描述寫出它對應的 CHANGELOG 條目，或不寫入的理由（例如只改開發依賴的 lockfile、使用者感受不到的內部重構）；不能有沒交代的 PR。解衝突後重新核對一次，避免條目被弄丟。
- 新功能的引導對照：每一項新的使用者可見功能，列出有沒有第一次使用的說明卡片（`media/js/guidedTour.js`，附「?」可重看）與 README 操作 GIF（`cloud-local-verification`「README 操作說明 GIF」）。應該在功能 PR 就補齊，這裡是最後一道；缺的先補；說明卡片是新介面，要 Ray 確認外觀。不補就在發布 PR 寫理由。0.98.0 的積木比較與新版備份管理兩項都缺，分別等 Ray 提醒才補（#349、#353）。
- 依 `git-workflow`「公開內容的隱私檢查」看過 CHANGELOG 草稿與發布說明。
- **讀者是一般開源使用者（Ray，2026-12-17：「這是開源專案」）。** CHANGELOG、發布說明、README 與 `docs/` 寫給任何下載這個擴充的人看：通用功能不寫成某個單位或網站專用（例如不寫「從奇點學院網站加入積木」，改寫「用連結把積木送進 VS Code」）；能讓別人自己接上的功能（連結、檔案格式、設定）要寫出怎麼用，例如連結格式、參數、片段格式與版本需求，並連到格式文件。只有功能本身就是某個服務時（奇點學院 AI 灰字提示要登入該服務）才寫服務名稱，並說明誰能用、會送出什麼。0.104.0 第一版說明寫成「奇點學院網站的連結」而沒說怎麼做連結，發布後由 Ray 指出重寫。
- 會改動的 `package.json`、`package-lock.json` 與 `CHANGELOG.md`。

## Phase 1.5：修正核准 Gate（必須）

向使用者提交 finding ID、採納判斷、修改範圍、驗證方式，以及適用時的 SemVer／CHANGELOG 草稿。等待使用者明確核准全部方案或指定 finding ID。

修正核准只授權 Phase 2 的本地變更，不等同發布核准。不得把沉默、一般性的「繼續」或先前發布要求視為本次核准。

## Phase 2：只實作已核准內容

1. 修正已核准 findings；拒絕或未決項目保持不變。
2. 已核准的 i18n findings 使用 `i18n-maintenance` 增量修復模式處理；不得順便改寫全量審計的既有 Major。
3. 若已核准正式發布版本，在目前功能分支執行：

    ```bash
    npm version {VERSION} --no-git-tag-version
    ```

4. 把 `CHANGELOG.md` 的 `[未發布]` 內容整理成核准的 `## [{VERSION}] - YYYY-MM-DD` 雙語區段。
5. 驗證版本契約：

    ```bash
    npm run release:prepare
    ```

6. 依變更範圍執行測試；至少執行：

    ```bash
    npm run ci:static
    npm run test:unit:ci
    ```

7. 使用 Conventional Commits 與繁體中文描述提交。發布檔可使用：

    ```bash
    git add package.json package-lock.json CHANGELOG.md
    git commit -m "chore(release): 準備發布 {VERSION}"
    ```

## Phase 3：簡化與本地 Re-review（必須）

1. 對本次改動的 TS／JS 檔執行 `code-simplifier` 技能。
2. 重跑受影響測試與 `npm run ci:static`。
3. 若有 i18n diff，再次使用 `i18n-maintenance` 唯讀 gate；結果必須為 `PASS` 或 `PASS_WITH_ADVISORIES`。
4. 使用 `local-code-review-loop` 重新審查 `origin/master...HEAD` 全部差異，直到 `CLEAR` 或只剩有具體理由的 `CLEAR_WITH_REJECTIONS`。`NEEDS_USER_DECISION` 或 `BLOCKED` 不得進入 Phase 3.5。
5. 確認版本、lockfile 與雙語 CHANGELOG 已在 PR 差異內，不會留到合併後修改。

## Phase 3.5：發布前核准 Gate（必須）

向使用者提交最終變更摘要、完整測試結果、殘餘風險、本地 re-review、確切版本、CHANGELOG 摘要與「發布門檻」檢查表。明確詢問是否核准後續的 push、PR、squash merge、annotated tag 與 GitHub Actions CD。

只有使用者明確核准，或協調者依「誰決定發布」決定的 patch／minor 且上述各項都成立、沒有 `NEEDS_USER_DECISION` 或 `BLOCKED`，才可進入 Phase 4。若最終差異、版本或風險在核准後實質改變，回到此 gate 重新取得核准。

## Phase 4：PR 與受保護主分支

1. 推送功能分支並建立／更新 PR，不得直接 push `master`。
2. PR 描述包含版本、雙語 CHANGELOG 摘要與測試結果。
3. 等待並確認：
   - `CI Gate` 通過。
   - 目前 PR head 已實際產生 CodeQL 結果且通過；不能只因 `CI Gate` 綠燈就假定 CodeQL 已完成。
   - 若 PR 曾是 draft，轉 ready 後仍沒有 CodeQL result，先確認 ruleset 與 CodeQL/default setup。只有在目前遠端操作已核准、human-owned branch 且 tree 不變時，才可建立 empty commit 觸發新的 PR commit event，之後重新等待全部 required checks；不得繞過 ruleset。
   - 儲存庫發布擁有者在 Phase 3.5 的明確核准，或協調者依「誰決定發布」對 patch／minor 的決定，視為 maintainer approval；ruleset 將 required approvals 設為 0，允許發布擁有者直接完成 PR 發布。
   - review 對話已解決、沒有 merge conflict。
   - 單一 maintainer 直發仍必須走 PR、通過必要檢查並使用 squash merge；不得直接 push `master` 或略過 Phase 3.5。
4. 若 CI 或人工 review 出現新的實質 finding，回到 Phase 1 評估；未核准不得擴大修正。
5. 只使用 squash merge，並刪除遠端功能分支：

    ```bash
    gh pr merge --squash --delete-branch --match-head-commit {HEAD_SHA}
    ```

6. 明確切換並同步本地 `master`，確認 squash commit 已包含版本與 CHANGELOG。不得在此時執行 `npm version` 或新增 release commit：

    ```bash
    git switch master
    git fetch origin
    git merge --ff-only origin/master
    git status --short
    git rev-parse HEAD
    git rev-parse origin/master
    ```

    `git status --short` 必須沒有輸出，兩個 revision 必須完全相同；否則不得建立 tag。

### 雲端工作階段的對照

雲端工作階段（claude.ai 專案討論串、Claude Code on the web）的 `gh` 只能用 `gh api` 呼叫 REST；`gh pr`、`gh run`、`gh workflow` 等指令與 GraphQL 會被拒（2026-12-22 確認，當時也沒有 GitHub MCP 工具；環境另有 GitHub MCP 時也可以用對應工具）。條件與順序不變，`{repo}` 是 `repos/Shen-Ming-Hong/singular-blockly`：

| 本機 `gh` | 雲端 `gh api`（REST） |
| --- | --- |
| `gh pr checks`／`gh pr view --json statusCheckRollup` | `gh api {repo}/commits/{HEAD_SHA}/check-runs` |
| `gh pr merge --squash --match-head-commit {HEAD_SHA}` | `gh api -X PUT {repo}/pulls/{N}/merge -f merge_method=squash -f sha={HEAD_SHA}` |
| `gh run list --workflow publish.yml`、`gh run view` | `gh api {repo}/actions/workflows/publish.yml/runs`、`gh api {repo}/actions/runs/{RUN_ID}/jobs` |
| `gh run rerun --failed` | `gh api -X POST {repo}/actions/runs/{RUN_ID}/rerun-failed-jobs` |
| `gh workflow run ... -f release_tag=...` | `gh api -X POST {repo}/actions/workflows/create-release-tag.yml/dispatches -f ref=master -f 'inputs[release_tag]=v{VERSION}'` |
| 失敗 log | `gh api {repo}/actions/jobs/{JOB_ID}/logs` |

雲端工作階段通常只能推送指定的 `claude/…` 分支，不直接推 tag。Phase 5.1–5.2 改為以上表的 workflow dispatch（`create-release-tag.yml`、`ref: master`、`inputs[release_tag]=v{VERSION}`）觸發 `.github/workflows/create-release-tag.yml`（Ray 2026-10-20 同意）：它在最新 `master` 驗證 `release:prepare`、確認 tag 不存在後建立 annotated tag，以 `release` environment secret `RELEASE_TAG_DEPLOY_KEY` 的 deploy key 推送；這個 tag push 會像本機推送一樣觸發 `publish.yml`。之後依 5.3–5.4 追蹤 `publish.yml` 的 run；tag 已建立後失敗只重跑失敗 jobs，不重新觸發 `create-release-tag.yml`（tag 已存在會被拒）。tag 尚未建立就失敗時（例如缺少 secret，或 ruleset「release tag creation」的 bypass 沒有「Deploy keys」而出現 `Cannot create ref due to creations being restricted`），這是儲存庫設定，回報 Ray 補上後再觸發一次，或請 Ray 在本機執行 5.1–5.2。個人 repo 不能把 GitHub Actions 加進 ruleset bypass，不要再走 `GITHUB_TOKEN` 推 tag。

## Phase 5：Annotated Tag 與 Actions CD

### 5.1 建立 tag 前檢查

在最新 `origin/master` 上確認工作區乾淨、版本契約通過、目標 tag 不存在：

```bash
git switch master
git fetch origin
git merge --ff-only origin/master
git status --short
git rev-parse HEAD
git rev-parse origin/master
npm ci
npm run release:prepare
git ls-remote --tags origin "refs/tags/v{VERSION}"
```

工作區必須乾淨，且 `HEAD` 必須等於 `origin/master`。若不同或遠端已有 tag，停止並查明；不得刪除、覆寫或重建正式 tag。

### 5.2 建立並推送 annotated tag

```bash
git tag -a v{VERSION} -m "Release v{VERSION}"
git cat-file -t v{VERSION}
git push origin v{VERSION}
```

`git cat-file -t` 必須輸出 `tag`。禁止 `git tag v{VERSION}` 產生 lightweight tag。

不能推 tag 的環境（雲端工作階段）以 `create-release-tag.yml` 完成 5.1–5.2，見上方「雲端工作階段的對照」；該 workflow 在 GitHub 上執行同樣的檢查並推 tag，5.3 先確認它成功，再追蹤 tag push 觸發的 `publish.yml` run（`actions_list`，`list_workflow_runs`、`resource_id: publish.yml`）。

### 5.3 等待發布 workflow

tag push 只負責觸發 `.github/workflows/publish.yml`。不得執行本機正式打包、全域安裝 `vsce`／`ovsx` 或 `gh release create`。

```bash
gh run list --workflow publish.yml --branch v{VERSION} --limit 1
gh run watch {RUN_ID} --exit-status
gh run view {RUN_ID} --json status,conclusion,jobs,url
```

若任一發布端失敗，只重跑失敗 jobs：

```bash
gh run rerun {RUN_ID} --failed
gh run watch {RUN_ID} --exit-status
gh run view {RUN_ID} --json attempt,status,conclusion,jobs,url
```

重跑後必須等待同一 run 的新 attempt 完成並再次確認 conclusion；若仍失敗就停止。不得重建 tag，也不得重發已成功的發布端。

若 tag 觸發的 run 在任何發布 job 開始前，因 workflow 本身的缺陷於 `quality` 階段失敗，先用新 PR 修正 workflow；修正合併後可從 `master` 手動 dispatch 同一個既有 annotated tag。這是不可變 tag 的復原入口，不得用來改換 release commit：

```bash
gh workflow run publish.yml --ref master -f release_tag=v{VERSION}
```

手動 run 仍必須驗證 tag 格式、annotated object、tag 指向的 commit、版本檔與雙語 CHANGELOG，並從該 tag checkout 建置唯一 VSIX。

若 Marketplace 與 Open VSX 已成功，但 GitHub Release 因 workflow 缺陷失敗，不得建立新 VSIX 或重發市集。先用 PR 修正 workflow，再以原失敗 run 的同一 artifact 只補 GitHub Release：

```bash
gh workflow run recover-github-release.yml --ref master \
  -f release_tag=v{VERSION} \
  -f source_run_id={FAILED_RUN_ID}
```

GitHub Release 復原 workflow 必須驗證來源是失敗的正式發布 run，並重新驗證 annotated tag、release metadata、VSIX archive 與 SHA-256。

市集的第一次 publish 必須嚴格拒絕重複版本；只有 `github.run_attempt > 1` 的重跑 job 可使用 `--skip-duplicate`，以復原伺服器已接受但 runner 未取得成功回應的情況。

### 5.4 驗證三個發布端

1. GitHub Release 是 Latest 且含：
   - `singular-blockly-{VERSION}.vsix`
   - `singular-blockly-{VERSION}.vsix.sha256`
   - 對應版本的雙語 CHANGELOG notes
2. 下載 Release 的 VSIX 與 checksum 到經驗證的暫存目錄，執行 SHA-256 驗證。
3. 確認 workflow 的 Marketplace 與 Open VSX jobs 都成功，並在兩個市集頁面確認版本為 `{VERSION}`。
4. 確認三端來自 `quality` job 的同一 artifact；不得用本機重新建置品補發。

## Checklist

- [ ] 本地 review findings 已評估並取得修正核准
- [ ] i18n diff 已通過 `i18n-maintenance` 唯讀 gate（如適用）
- [ ] 只實作已核准內容，測試與 re-review 通過
- [ ] 版本、lockfile 與雙語 CHANGELOG 已在功能分支／同一 PR
- [ ] 已通過 Phase 3.5 發布 gate（協調者決定或使用者核准）
- [ ] `CI Gate`、CodeQL、Phase 3.5 核准（發布擁有者明確核准，或協調者對 patch／minor 的決定）與對話解決條件通過
- [ ] PR 已 squash merge，未直接提交到 `master`
- [ ] annotated tag 已驗證為 `tag` 並推送
- [ ] Actions 使用同一 VSIX 完成 GitHub Release、Marketplace、Open VSX
- [ ] Release assets 與 SHA-256 驗證通過
- [ ] 發布失敗時只重跑失敗 jobs，未重建 tag

## 完成摘要

回報 findings 採納數、兩道發布核准（或協調者的決定）、PR／CI 結果、版本、tag 類型、publish run URL、GitHub Release URL、兩個市集版本與 checksum 驗證結果。

## 相關資源

- [CI/CD 操作手冊](../../../docs/ci-cd.md)
- [git-workflow 技能](../git-workflow/SKILL.md)
- [code-simplifier 技能](../code-simplifier/SKILL.md)
- [i18n-maintenance 技能](../i18n-maintenance/SKILL.md)
- [local-code-review-loop 技能](../local-code-review-loop/SKILL.md)

## 收尾：經驗檢查（必過）

回報完成前，依 [經驗檢查](../maintain-singular-blockly/references/experience-check.md) 判斷這次有沒有值得登記的經驗：有就補進負責的技能並寫「已登記：…」，沒有就寫「檢查過，無新增」。結果寫進 PR 描述或最後回報；唯讀任務也要做，沒寫這一行不算完成。
