# 維護經驗

只讀與本次變更相關的條目。每條規則須有可指向的根因或驗證證據；新證據改變既有規則時，修正原條目。

- 已有規則卻再犯時，先修補技能的入口、必讀條件或驗收步驟，讓下次一定會讀到，不要再加一條意思相同的規則。
- 同一根因只留一條。已寫進程式、測試、腳本或技能正文的條目刪掉，不重複保存。
- 本檔保持在 20 KB 以內；超過時先合併相近條目，再刪除已失效或已固化的條目。

## [工作區] 候選資料先通過真實 Blockly 驗證

- **問題：** 外部程式可直接寫入 `blockly/main.json`，JSON 語法正確仍可能含未知積木、錯誤連線或不適用板型。
- **規則：** 保留 `WorkspaceCandidateService` 與 WebView disposable workspace 的 load/save 驗證及復原流程；不要只靠 JSON schema 就提交到正式工作區，也不要以空白狀態覆蓋有效備份。驗證通道還沒就緒（`CHANNEL_UNAVAILABLE`）是「現在不能驗」，延後到編輯器載入後再驗，不能當成檔案壞掉而隔離（#342：開專案時把正常的 `main.json` 另存成 `main.invalid.json`）。
- **證據：** `src/services/workspaceCandidateService.ts`、`src/test/services/workspaceCandidateService.test.ts`、`src/test/suite/workspaceValidation.contract.test.ts`。

## [邊界] 一般資料夾須先取得編輯器開啟授權

- **問題：** Extension 啟動或管理 Runtime 預熱時，工作區不一定已是 Singular Blockly 專案。
- **規則：** 保留專案辨識與 editor-open 的 `opened` 邊界；一般資料夾在取消或沒有 workspace 時，不應由 Skill 安裝或設定讀取建立專案檔案。
- **證據：** `docs/specifications/06-features/agent-skills.md`、`src/services/projectSkillService.ts`、`src/test/services/projectSkillService.test.ts`。

## [發布] 測試通過不等於 Ray 認可外觀與硬體

- **問題：** ESP32 積木包（PR #232）通過 CI、雲端本地驗證與截圖後自主合併，協調者再依「使用者可見功能累積後發 minor」發布 0.92.0；但 Ray 尚未確認新介面的外觀，也未在實體 ESP32 上測試，只好以 0.92.1 改成預設關閉的實驗性設定。
- **規則：** 依 `pr-review-release` 的「發布門檻」，新介面先取得 Ray 的外觀確認、硬體行為先取得 Ray 的實體測試結果，取得前不合併。發布 PR 逐項列出門檻狀態，不能只看「進 VSIX、使用者感受得到」。積木包的預設關閉設定是這次事故的一次性補救；2026-12-04 起 Ray 改以 Mac 真人測試把關，新功能不再先放在預設關閉的設定後合併。
- **證據：** PR #232、0.92.0 發布 PR #233，以及 Ray 2026-10-22 指出「我們沒有討論外觀佈局」與「牽涉到硬體測試，暫時沒測完不能發佈」。

## [PR / CodeQL] 合併前必須確認目前 head 已產生 CodeQL 結果

- **問題：** PR #183 先以 draft 建立，之後轉為 ready；原本的 CI Gate 已成功，但 branch rules 仍因目前 head 沒有 CodeQL 結果而拒絕 squash merge。單純 `ready_for_review` 沒有讓該 head 產生 required CodeQL result。
- **規則：** 已核准且準備立即驗證的 human-owned PR 預設直接建立 ready PR。合併前必須檢查目前 PR head 的 CodeQL 結果，不能只看 `CI Gate`。若 PR 曾是 draft 且轉 ready 後仍沒有 CodeQL，在確認 branch rules、CodeQL default setup 與 tree 內容後，可在已核准的 human-owned branch 建立不改檔案內容的 empty commit 觸發新的 PR commit event；不得繞過 ruleset，也不得把此復原手段當成一般流程。
- **Dependabot：** Dependabot 推送的 head 一律沒有 `Analyze` 結果，處理方式見 `manage-dependabot-prs`「Phase 6」（Update branch 或同 tree 的 replacement PR），不要在 bot branch 推 empty commit。
- **證據：** PR #183、repository ruleset `master protection` 的 `code_scanning: CodeQL` 規則，以及 PR #183 後續空 commit 觸發的 Actions／Python／JavaScript-TypeScript CodeQL 全綠結果；2026-11-16 Dependabot PR #264 原 head 只有 neutral `CodeQL`，「Update branch」後才有 `Analyze`；#269、#267／#268 改以 replacement PR #270、#271 取得 CodeQL 後合併。

## [依賴] Vitest major 必須跟隨 Cloudflare plugin 的 peer contract

- **問題：** Dependabot PR #175 與 #185 都嘗試把 Vitest 4 升到 Vitest 5，但 `@cloudflare/vitest-plugin` 目前最新版 1.3.0 的 `peerDependencies.vitest` 仍為 `^4.1.0`；直接升級會讓 `npm ci` 因 peer dependency 衝突失敗。
- **規則：** 自 2026-09-28 起，例行 `vitest` semver-major version update 暫時由 Dependabot ignore；Vitest 4.x 的 minor／patch 更新仍照常評估，security update 不得以此規則延後。當 Cloudflare plugin 官方 peer contract 支援 Vitest 5 時，移除此 major hold 並重新做 Lightweight plan／相容性驗證。
- **證據：** PR #175、PR #185，以及 `cloudflare/workers-sdk` 的 `packages/vitest-plugin/package.json`（1.3.0：`vitest ^4.1.0`）。2026-12-26 複查：1.13.2 已接受 `^4.1.0 || ^5.0.0`，解除條件成立，待以獨立依賴 PR 移除 hold。

## [Blockly] 不同來源的警告使用獨立 ID

- **問題：** Blockly 的 `setWarningText(null)` 未帶 ID 時會清除全部警告；板型刷新可能連帶清掉孤立積木警告。
- **規則：** 板型、孤立及其他獨立警告的設定與清除都帶各自的 ID；新積木仍保留產生器與 onchange 的三層孤立 guard。
- **證據：** `media/js/blocklyEdit.js`、`media/blockly/blocks/esp32-rc.js`、`src/test/suite/esp32Rc.contract.test.ts`。

## [發布] 雲端工作階段不推 tag，改由 Actions 建立

- **問題：** 2026-10-20 發布 0.90.0 時，發布 PR 已合併，但雲端工作階段推 annotated tag 被安全檢查擋下，發布卡在最後一步，只能請 Ray 回本機推。
- **規則：** 雲端發布在發布 PR 合併、`master` CI 綠燈後，由工作階段自行排程檢查並立即從 `master` 觸發 `create-release-tag.yml`（不等 Ray 提醒），由它以 deploy key 推 tag，tag push 觸發 `publish.yml` 發布；不要在雲端嘗試 `git push origin v*`，tag 已建立後不要再觸發它，`publish.yml` 失敗時只重跑失敗 jobs。個人 repo 的 ruleset 不能讓 GitHub Actions bypass（API 回 422），`GITHUB_TOKEN` 推 tag 一定被「release tag creation」拒絕；0.90.0 首次 run（39443756197）因此失敗，改由 release environment secret `RELEASE_TAG_DEPLOY_KEY` 的 deploy key 推送，ruleset bypass 加「Deploy keys」。
- **證據：** `.github/workflows/create-release-tag.yml`、`publish.yml` 的 tag push 觸發、`scripts/release/prepare-release.test.js` 的契約測試。

## [WebView / CSS] 自訂捲軸要在 macOS 浮動捲軸下仍生效

- **問題：** Chromium 121+ 只要元素的 `scrollbar-color`／`scrollbar-width` 不是 `auto` 就忽略 `::-webkit-scrollbar`；macOS 預設的浮動捲軸又不套用 `scrollbar-color`，亮色主題的右鍵選單因此出現系統的黑色粗滑桿。VS Code 也會在 webview 的 `html` 設定會繼承的 `scrollbar-color`。
- **規則：** 需要在 Mac 上維持自訂外觀的捲軸，沿用共用捲軸規則（支援 `::-webkit-scrollbar` 時把標準屬性重設為 `auto`，以 `@supports not selector(::-webkit-scrollbar)` 保留標準屬性的後備），不要在個別元件另寫 `scrollbar-color`；新增或改到捲動區域時依 `cloud-local-verification`「Mac 捲軸」用 `--overlay-scrollbars` 檢查。
- **證據：** `media/css/blocklyEdit.css` 的共用捲軸規則、`src/test/suite/editorThemeBlocklyToolboxScrollbarContract.test.ts`；#255 只修了右鍵選單，#266 的語言選單與備份清單在 Ray 的 Mac 上再犯，才改成共用規則並把檢查寫進驗證步驟。

## [上傳 / Windows] 備援切換要留紀錄，診斷時確認實際用了哪一套工具

- **問題：** #293 在 Ray 的 Windows 上測 Singular Core，診斷面板顯示 managed，編譯卻一直報 `pins_arduino.h` 找不到。實際上 Singular Core 準備套件時被 2 分鐘逾時砍斷、留下半套套件，之後每次失敗都默默退回 PlatformIO IDE 的 Core，而那邊的框架也被砍在解壓縮中途。沒有紀錄，花了多輪才查到。
- **規則：** Core 或上傳路徑的備援切換一定寫 log 並記下失敗輸出；套件準備的逾時以 Windows 實測的首次安裝時間（13–18 分鐘）設定。診斷實機問題時，用行程命令列或 log 確認那次實際啟動的是哪個執行檔，不要只信診斷面板的路由。
- **證據：** PR #293（30 分鐘準備逾時、清除半套套件、備援 log）、`references/windows-testing.md`。

## [監看] 互動式命令列工具要在真正的終端機裡驗

- **問題：** 2026-08 的 43948d4 把 Arduino 監看從終端機改成管線加 Pseudoterminal，單元測試用假的 spawn 全部通過，實際上 `pio device monitor` 沒有 TTY 就結束：Mac、Linux 的所有版本，以及 PlatformIO 6.2.0 起的 Windows。直到 Ray 2026-12-23 實機測試才發現。
- **規則：** 改變外部命令的啟動方式（終端機、管線、shell）時，用真的執行檔跑一次；沒有板子時用 Python `pty` 做模擬序列埠，並在 `platformio.ini` 設 `monitor_port`。需要 TTY 的命令用 VS Code Task 的 `ProcessExecution`，失敗時終端機會留著錯誤原文；`createTerminal` 失敗會直接關掉，看不到原因。
- **證據：** `src/services/arduinoMonitorService.ts` 與其測試；PlatformIO 6.1.18、6.1.19、6.2.0 對照實測。

## [Windows] 路徑與命令列有兩個上限，各要用對的環境驗

- **問題：** #293 原本只防單一路徑 260 字元，Ray 的 Windows（工作資料夾 52 字元）也全部通過；Windows CI 用 45 字元的帳號名稱才抓到 ESP32 編譯命令列（約 19,200 + 198 × 工作資料夾長度）超過約 32,767 字元，出現 `CreateProcess: No such file or directory`。
- **規則：** 改到 Windows 的工具路徑時，同時檢查單一路徑與整條命令列的長度，並用 Windows CI 的 runtime e2e 跑極端帳號名稱；實機只證明一般情況可用。
- **證據：** PR #293 的 `managedRuntimeWorkRoot.ts`（工作資料夾上限 56 字元）與 Windows runtime e2e 結果。

## [自動化] 改了排程 workflow 要手動跑一次

- **問題：** #290 把 Notify Claude 改回每日掃描安全警示，合併後手動觸發一次，才發現 `GITHUB_TOKEN` 讀不到 Dependabot alerts 時，錯誤 JSON 被當成一筆新警示。
- **規則：** 新增或修改排程、只在特定事件觸發的 workflow，合併後用 `workflow_dispatch` 實跑一次並看輸出，確認沒有誤觸發也沒有漏接，再當成完成。必要的 secret 讀不到時讓 job 失敗，不能只留 notice 就顯示成功；Dependabot 觸發的 job 只讀得到 Dependabot secrets，和 Actions secrets 是兩份，要用真的 Dependabot 事件驗一次。
- **證據：** PR #290、修正 PR #291、`.github/workflows/notify-claude.yml`；#364 改觸發事件後權杖是空的卻一直綠燈，2026-12-07 到 12-18 都沒有送出通知，由 #394 改成失敗。

## [WebView] 訊息加欄位要一起改接收端的白名單

- **問題：** #319 在 `panelState` 加了 `wifiStatus`，但 webview 的 `sanitizePanelState` 只放行既有欄位，整包被丟掉；0.95.0 的 CyberBrick 設定畫面因此卡在第 6 步，單元測試用的是手寫假資料所以沒抓到。
- **規則：** Extension Host 送出的訊息新增或改名欄位時，同一個 PR 更新 webview 端的 sanitizer／白名單，並加一個用真實產生端輸出餵給接收端的契約測試。和其他專案共用的格式也一樣：拿對方實際產生的檔案驗一次，不能只用照約定手寫的固件（#387 照約定寫的測試全過，學院網站用 Blockly 序列化器輸出的變數帶 `id`、欄位只有 `{id}`，到發布前才發現匯入被擋）。
- **證據：** 修正 PR #325、`media/js/cyberbrickOtaProvisioningState.js`；跨專案格式的修正在 PR #390。

## [WebView] 輪詢重繪不能重設使用者正在操作的畫面

- **問題：** #319 每 4 秒輪詢後整個重繪，把使用者打開的新增表單關掉；#325 又有舊的「設定成功」狀態讓完成畫面一直重開。
- **規則：** 自動展開、跳頁只在狀態真的改變時判斷一次，不在每次重繪時重算；互動測試至少等過一個輪詢週期再檢查畫面。
- **證據：** PR #323、#325。

## [平台] Mac 才有的輸入問題要先問清楚、由 Ray 驗

- **問題：** #311 的複製貼上問題只在 Mac 出現：VS Code 在 webview 裡攔截 Cmd+C／V／X，Linux 雲端重現不了。
- **規則：** 修輸入問題前先問作業系統與確切操作（快捷鍵或右鍵）；Mac 限定的修正由 Ray 在 Mac 實測，雲端截圖不算驗證。
- **證據：** PR #312（在 webview 欄位自行處理複製、剪下、貼上）。

## [網路] 雲端連得到不代表對外公開

- **問題：** #310 從容器連得到 academy.singular-ai.org，是因為代理自動注入了 Cloudflare Access 憑證；一般使用者其實會被擋。
- **規則：** 判斷外部服務對使用者是否可用時，不以雲端容器的結果為準；透過 Remote Control 在 Ray 的 Mac 用 `curl` 確認。
- **證據：** PR #310 討論串。

## [UX] 改 Ray 定過的規則前，先讀當時的討論串

- **問題：** Ray 問 Shift+C 為何隨縮放改變排列，#345 就改成與縮放無關；但 12/3 的討論串裡，「依目前縮放算畫面大小、縮小再整理可排更多欄」是 Ray 選規則時就說明過的用法。合併後縮小檢視只排兩欄、右邊大片空白，當天就改回。
- **規則：** 「為什麼會這樣」的問題先查原本的 PR 與討論串，找出當時的決定與它解決的情境；提出改法時寫明會破壞哪個既有決定，放進決策卡的後果。改回時在程式註解與測試裡記下這個決定。排版類改動用和 Ray 截圖同樣規模的專案驗證（主程式加十幾個函式），在 Ray 實際用的縮放下截圖；#345 只用 14 個小積木驗，看不出寬畫面只排兩欄。
- **證據：** PR #327、#345、#348；最後 Ray 選 MakeCode 式固定比例（#352：每種欄數都試，挑整體長寬比最接近 1.62 的，與縮放和視窗都無關），一天內改了三次方向。

## [CyberBrick / Wi-Fi] 連線狀態要分清「沒問到」與「問不到」

- **問題：** #351 Ray 回報板子重連、程式也在跑，工具列卻一直顯示未連線，直到打開 Wi-Fi 設定才變。Mac 日誌顯示三個原因：macOS 一次問不到某個 IP 後 20 秒內直接擋掉連線，背景慢速確認約 30 秒才真的問到一次；板子跑程式時 health 回應常超過 1.5 秒；板子回完請求就關連線卻沒說，下一次上傳重用了已關的連線而失敗。
- **規則：** 作業系統當場擋下的失敗不算探測過，短間隔重試；health 逾時時再看 agent 連接埠有沒有接聽，有就當在線；每次連板子都開新連線。改 Wi-Fi 狀態或上傳連線時，在 Ray 的 Mac 測「跑程式中」與「斷電再上電」兩種情況，並用日誌核對。
- **證據：** PR #351（`src/services/cyberbrickOtaUploader.ts`、`media/js/blocklyEdit.js` 與其測試），Ray 實測重連約 9 秒、跑程式時連續上傳 4 次成功。

## [打包] 執行時讀的檔案要確認在 VSIX 裡

- **問題：** #405 讓擴充套件從 `resources/esp32-ota/` 讀設定韌體、執行碼與序列腳本，但 `.vscodeignore` 排除整個 `resources/`。單元測試與 Ray 的開發模式視窗都直接讀 repo，全部通過；裝正式版的人會無法設定 Wi-Fi 上傳。準備 0.106.0 時對照 `vsce ls` 才發現。
- **規則：** 程式新增用 `extensionUri`／`extensionPath` 讀的檔案時，同一個 PR 確認它在 `npx vsce ls` 的清單裡（`resources/` 底下的由 `webpack.config.js` 複製到 `dist/`），並加進 `scripts/managed-runtime/smoke-vsix.js` 的必要檔案，讓 CI 擋下缺檔。開發模式實測通過不代表安裝版可用。
- **證據：** 0.106.0 發布 PR（`webpack.config.js`、`src/webview/messageHandler.ts`、`smoke-vsix.js`、`esp32Ota.test.ts` 的 packaging contract）；同類前例 #203（VSIX 缺 `safer-buffer`／`tweetnacl`，TXT SSH 失效）。

## [WebView] 沒帶欄位不等於「不需要」

- **問題：** 兩處 `updateCode` 訊息沒帶（或寫錯欄位名稱）函式庫清單，擴充功能用 `|| []` 補成空清單，重開編輯器就把積木要用的函式庫從 `platformio.ini` 移除。單元測試都手動帶齊欄位，全部通過；用真實 VS Code 重開、比對檔案才看到。
- **規則：** 會刪東西的同步，收到缺欄位的訊息時跳過，不當成空清單；送同一種訊息的地方共用一個組裝函式。改到使用者專案檔案的流程，用冒煙腳本放入自訂過的檔案，重開後逐位元組比對。
- **證據：** spec 089（`getGeneratedBuildSettings()`、`platformioIniMessages.contract.test.ts`、`--platformio-ini`）。

## [板子] 覆寫設定或程式要整份寫好才替換

- **問題：** CyberBrick 設定 Wi-Fi 時直接覆寫板子上的設定檔與 `rc_main.py`，中途拔線或出錯會弄丟已記住的 Wi-Fi 與學生的程式；功能測試都走成功路徑，合併前專門檢查失敗路徑才發現。
- **規則：** 改寫板子或使用者電腦上既有的資料時，先寫暫存檔、確認完整再替換；讀不回舊資料就中止，不當成空的。測試要涵蓋中途失敗後舊資料還在，並在 PR 寫明剩下的風險。
- **證據：** PR #409（板端設定腳本用 CPython 實跑）。

## [產品 Skill] 用最弱的模型驗證，不用自己讀得懂來判斷

- **問題：** 產品 Skill 的積木契約分片又大又含所有板子。用 VS Code 的免費版 Copilot 實測，讀檔工具遇到超過 20,480 bytes 的檔案不直接回傳內容，模型只好另寫程式擷取；契約也沒寫數值範圍，模型把馬達速度設成 50（範圍是正負 2048），車子幾乎不會動。契約測試與能力強的模型都看不出這些問題。
- **規則：** 給 AI 讀的單一檔案壓在 18,000 bytes 內，數值範圍、單位與可以複製的寫法放在同一處，步驟寫死先讀哪個檔。大改產品 Skill 後，在 Ray 同意的測試資料夾用免費版 Copilot 跑幾題，結果用正式的載入驗證與產生器檢查，再讀產生的程式看邏輯；新舊兩版用同一組題目比較。工具紀錄在 `~/.copilot/session-state/<id>/events.jsonl`，看得到它實際讀了哪些檔、哪次讀取失敗。
- **證據：** 2026-12-26 用同樣 4 題比較：原版 5.13 點、2 題邏輯有問題；正式改寫後 2.77 點、4 題都正確，參考檔一次讀完；`scripts/generate-skill-board-sheets.js` 與 `projectSkillContract.test.ts`。

## [WebView / 效能] 積木 `onchange` 不要逐事件掃整個工作區

- **問題：** 每個積木都會收到每個事件；`onchange` 裡掃一次 `getAllBlocks()`，刪 100 個積木就把 3000 個積木的專案卡住 27 秒。小專案與單元測試看不出來。
- **規則：** 只取決於最終狀態的檢查用 `queueMicrotask` 併成整批事件一次（畫面更新前就會跑完），只找特定類型用 `getBlocksByType()`。效能驗證用約 3000 個積木、500 份備份的專案，在真的 VS Code 裡量，前後都附數字。
- **證據：** 2026-12-26 效能搜尋：最長卡頓 27.4 秒降到 0.34 秒，隨機操作比對過警告（PR #430）。

## [服務 / 效能] 背景輪詢失敗要拉長間隔

- **規則：** 每秒偵測若會順便安裝或啟動程式，失敗後要拉長間隔，手動操作才立刻重試；另測離線時放著一分鐘的 CPU 與寫入量。
- **證據：** 離線的 CyberBrick 專案每 26 秒重裝一次工具（2026-12-26 效能搜尋）。
