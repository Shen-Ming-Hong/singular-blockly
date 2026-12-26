---
name: maintain-singular-blockly
description: 在 Singular Blockly 儲存庫做任何寫入任務時使用：修 bug、新功能、UI/UX、文件、技能或 CI 開工前，以及開 PR、合併與任務收尾時。先隔離任務 worktree 與分支、檢查與其他開啟中 PR 的重疊，把階段檢查點放進任務 checklist，再依變更範圍定位正式來源並選擇驗證；多個 PR 並行時依整合佇列一次合併一個，符合前置條件的非發布 PR 可自主 squash 合併；收尾必做經驗檢查，把經驗寫回技能。翻譯、資安、Git、發布與完整 SDD 另依其專用技能處理。
---

# 維護 Singular Blockly

先讀 `AGENTS.md`。以名稱載不到本技能或其他技能時（工具清單沒有、`.claude/skills`／`.agents/skills` 的連結沒被建立或跟隨），直接讀 `.github/skills/<名稱>/SKILL.md`，不可因此跳過。寫入前依 [並行開發工作目錄](references/parallel-worktrees.md) 確認任務目錄、分支命名、既有變更與其他開啟中 PR 的檔案重疊；PR 依 [整合佇列與自主合併](references/merge-queue.md) 取得合併權、一次合併一個；唯讀檢查不需建立 worktree。沿實際呼叫路徑追查問題；只讀 [專案地圖](references/project-map.md) 中與本次變更相關的區段，以及 [維護經驗](references/lessons.md) 中相關的規則。遇到規格化功能，檢查對應的 `specs/` 與現行 `docs/specifications/`；不要把一般修正自動擴張成完整 SDD，但也不要把該走 SDD 的變更當成一般修正（見「動手前」第 1 步）。

## 階段檢查點（開工就放進任務 checklist）

下面的規則都寫在本技能或其他技能裡，但它們生效的時間點在開工之後，只在開工讀一次時最常被漏（SDD 判斷 #257、#295 兩次先實作才補；README GIF 2026-11-16 寫成規則，0.98.0 仍要 Ray 提醒才補）。開工時把四段裡適用的項目抄進進度 checklist，到該階段逐項打勾；細節看連過去的段落，不在這裡重寫。

- **開工：** SDD 判斷與發布門檻類別（「動手前」第 1 步）；與開啟中 PR 的檔案重疊（[並行開發工作目錄](references/parallel-worktrees.md)）；「為什麼會這樣」先查原本的 PR 與討論串（[維護經驗](references/lessons.md)）；提案或 UI/UX 先查業界標準、新介面先給 Ray 看（「動手前」第 5 步）；做既有功能的同類版本時先列對照表（「動手前」第 2 步）；要寫新 spec 時先占編號（[SDD 分級](references/sdd-gate.md)「占用規格編號」）；改 WebView 先用 `modern-web-guidance`。
- **開 PR 前：** 依 [驗證分層](references/verification-tiers.md) 驗證並逐項寫成通過／失敗／沒驗到；PR 描述照 `.github/pull_request_template.md` 寫齊 SDD 判斷、發布門檻類別、業界參考（UI/UX 時）、`Closes #N` 或 `Part of #N`（`git-workflow`）與技能回顧；需要 Ray 實測或看外觀的，照「Mac 測試與使用者工作並行」。**新的使用者可見功能在同一個 PR 補齊引導**：第一次使用的說明卡片（已看過導覽的人另給一次性卡片）、README 文字與操作 GIF；做不了的寫明原因與由誰補（#387、#389 都漏，到發布 #390 才發現，Ray：「這是新功能可以補卡片」）。送往外部服務的欄位或數量有變時，同一個 PR 更新 `PRIVACY.md` 與 README（`security-checker`）。Extension Host 送往 WebView 的訊息多了欄位或錯誤碼時，確認接收端的白名單也改了（[維護經驗](references/lessons.md)「訊息加欄位要一起改接收端的白名單」；spec 087 新增 `knownNetworks` 與兩個錯誤碼時又差點漏掉，CyberBrick 設定結果會整包被丟掉）。
- **合併後：** 背景監看 `master` CI（「驗證與交付」）；改到既有畫面時檢查 README GIF 與說明卡片是否還符合；issue 已關閉；有發布正在準備時通知發布的討論串（`pr-review-release`）。
- **收尾（必過）：** 做「收尾：經驗檢查」，把「已登記…」或「檢查過，無新增」寫進 PR 描述或最後的回報；沒寫不能合併、回報完成或結案。

## 動手前

1. **SDD 判斷（必做，寫程式前）。** 對照 `AGENTS.md`「Spec-Driven Development」的觸發清單，逐項判斷本次變更是否碰到：Extension Host 與 WebView 的訊息約定、Blockly 積木與產生器的約定、持久化的工作區格式、開發板上傳流程、managed runtime、安全邊界、重大相容性變動（重大依賴升級依實際影響判斷）。符合任何一項，先依 `AGENTS.md` 的順序跑完 Spec Kit 流程（`speckit-specify` 起）再寫程式；修 bug 也一樣，只要改到上述流程的行為。都不符合才走一般維護。這一步放在任務 checklist 的第一項，做完才開始改檔（2026-11-26 回饋遮蔽 #295 先實作、開了草稿 PR 才發現碰到安全邊界而補 SDD）。判斷結果（符合哪一項、或逐項說明為何不符合）寫進 PR 描述的「SDD 判斷」段落；無法確定時視為符合，或先問 Ray。依 [SDD 分級與版本門檻](references/sdd-gate.md) 再依規模分成 No SDD、Lightweight plan、Full SDD 三級；走 Full SDD 或接續既有 SDD 前，先通過該文件的 Spec Kit 版本門檻。
   - 同一步依 `pr-review-release`「發布門檻」判斷類別（一般／新介面／硬體），寫進 PR 描述；改到上傳流程的任何一段（快取、檔案寫入或存檔時機）都算硬體。#307 改上傳快取被當成純軟體合併，到 0.95.0 準備發布才發現沒有實測，臨時請 Ray 用 ESP32 補測。
2. 從入口追到寫入、產生程式碼或硬體操作的終點，查找所有共用函式的呼叫者；在共同根因處修正。
   - **做既有功能的同類版本時（新板子的上傳、另一種匯入），先逐項對照既有做法再設計。** 開工列一張差異表：清單與掃描、版面與元件、狀態偵測與更新時機、完成條件與進度文字、斷線或換位址後的復原、錯誤訊息；能共用的元件直接共用，刻意不同的寫出理由。#405 做 ESP32 Wi-Fi 上傳時沒有先對照 CyberBrick，Ray 分四次指出掃描清單、介面、連線狀態、上傳流程不一致，最後又要求整體重對一次；#409 又補了「點一下就進設定」。
3. 分清楚貢獻者技能與產品技能：前者以 `.github/skills/` 為來源、由 `.agents/skills/` 連結；後者由 `resources/project-skills/singular-blockly/` 封裝並安裝到使用者專案。不要直接改生成或已安裝副本。
4. 沿用 `AGENTS.md` 的架構與安全規則。處理程式碼安全時使用 `security-checker`；有翻譯變更時使用 `i18n-maintenance`；範例、依賴、回饋或硬體問題使用相應專用技能。
5. **任何提案與任何 UI/UX 修改都要先查業界現代主流標準（強制）。** 提案（新功能、新畫面、互動流程、開發流程或工具鏈的方向）與修改元件的 UI/UX（WebView 面板、對話框、選單、工具箱、捲軸、按鈕、主題配色、通知與錯誤畫面等）之前，先查現代主流標準與同類產品怎麼做，再回來評估本站最合適的做法。依 [業界標準參考與回報](references/industry-standards.md) 選參考並套用回報模板：交給 Ray 的每則提案或 UI/UX 回報、PR 描述都要有 (1) 業界參考（名稱與連結）、(2) 現況與標準的差距、(3) 建議的下一步與理由取捨，少一段就是還沒完成。
   - 改到 WebView 的 HTML、CSS、JavaScript 或 CSP 時，先用 `modern-web-guidance` 查現代網頁平台做法（原生 `<dialog>`、Popover、捲軸、焦點、Trusted Types 等），並照它的平台條件套用：webview 只跑 VS Code 內建的 Chromium、沙箱擋掉 `alert()`／`confirm()`、配色用 `--vscode-*` 變數。
   - 至少比對兩個參考，其中一個是同類工具：VS Code UX Guidelines 與 Webview 規範、Blockly／Scratch／MakeCode 等積木編輯器，再加上 WCAG 2.2、Material、Fluent、Apple HIG、GitHub Primer 等標準或設計系統；查實際畫面或官方文件，不憑印象。
   - 對照它們在亮色／深色主題、狀態（hover、focus、disabled、選取）、間距、對比與互動上的共同做法，再依本站情境取捨：VS Code 主題變數與 Blockly 既有樣式優先，兒童與教學使用者需要的可讀性與點擊範圍，以及不破壞既有使用者的習慣。
   - 判斷 UX 好不好，用「第一次用的學生或老師會不會卡住」，純視覺偏好不算問題。逐項看：找不到下一步、看不懂標示、主要按鈕要捲很遠才找得到、不能復原的動作沒有確認、浮動元件蓋住內容、停用的按鈕沒說原因、空白區沒有引導。
   - 浮動元件（工具列、回饋按鈕、通知）要讓出空間給內容和可操作區，例如積木清單會往下讓開工具列。位置由共用樣式或共用元件統一處理，不在個別畫面各自調偏移。
   - 回報模板的三段寫進 PR 描述，之後的視覺驗證截圖要拿來對照這個結論。純文字、翻譯或不改外觀與行為的修正不需要這一步。
   - **新的使用者可見介面先給 Ray 看提案，Ray 確認才實作。** 用 `cloud-local-verification` 的腳本截目前畫面（改前），再做改後示意：示意要用本專案真實的 webview 與 CSS 呈現（例如在任務分支做出最小可看的版本後截圖），不用另畫的圖或外部設計稿；亮色與深色各一張，窄視窗受影響時也附上。把改前、改後與回報模板的三段一起給 Ray，Ray 確認後再寫完整實作；Ray 的回覆記進 PR 描述。有多種做法時，做成一頁可以互動的 HTML 預覽：以最新 `origin/master` 的外觀為底、套用本專案實際的樣式表（不是只套顏色，避免做成一般 SaaS 風），可以切換亮暗色與寬度，各做法並排並標出推薦的那個，頁面上也放回報模板的三段，每個做法旁有「同意這個方向」的勾選，Ray 勾選的結果就是確認。既有元件的小幅調整（配色、間距、捲軸）不需要先提案，照上面的參考流程做完再給 Ray 在開發模式視窗確認。

## Mac 測試與使用者工作並行

- 本專案在 Mac 上測試時，預設使用背景日誌、CLI 與不搶焦點的受控驗證。即使測試需要有畫面，也保持在背景；不得呼叫 activate／focus／bring-to-front，或反覆開啟 Extension Development Host 打斷使用者操作其他程式。例外只有下方「真人測試的開法」：compile 好之後替 Ray 開**一個**開發模式視窗給 Ray 測。
- 先確認目前工具有文件支援且已實測能保持背景；`open -g` 等啟動參數不能保證子視窗不搶焦點。無法保證背景時，不啟動該測試；說明尚待驗證的項目，若必須前景操作，先告知並等使用者同意適當時段後再進行。
- **需要 Ray 親自確認的修改併進本機整合分支，替 Ray 開一個開發模式的 VS Code 視窗確認（開法見下方「真人測試的開法」）。** 範圍依 `pr-review-release`「發布門檻」：涉及硬體行為的改動，Ray 實測通過後才開 PR；新的使用者可見介面可以先開 PR 跑 CI，但 Ray 在開發模式視窗確認外觀後才合併。不碰上傳或硬體的介面改動，開發與視覺互動驗證都在雲端做完，最後只同步一次給 Ray 看外觀（Ray，2026-12-05）。Ray 的 Mac 主資料夾 `/Users/user/Documents/singular-blockly` 固定停在本機整合分支 `local/integration`，開發模式視窗永遠載入這個資料夾的程式，多個任務的改動都在這裡一起測：
  - 每個任務仍在自己的分支開發與開 PR。需要 Ray 實測時，先看主資料夾的 `git status`；有 Ray 未提交的改動就不動，先告訴 Ray 並等 Ray 決定。乾淨時推送任務分支，在主資料夾 `git fetch` 後切到 `local/integration`（不存在就從最新 `origin/master` 建立），以 `git merge --no-ff origin/<任務分支>` 併入；不要 rebase、不要 force，也不要改寫整合分支上其他任務的 merge。
  - 衝突由該任務自行解決，並確認沒有吃掉其他任務已併入的改動；解決不了就停止、還原這次 merge（`git merge --abort`），回報 Ray。
  - 併入後依需要跑 `npm install`（依賴有變時）與 `npm run compile`，確認開發模式視窗會載入新版本。雲端工作階段透過 Remote Control 在該資料夾執行這些命令；桌面工作階段可直接在該資料夾操作。
  - **Remote Control 的起始目錄不一定是要求的資料夾**（2026-11-15、11-16 幾次都開在 Ray 另一個已核准的資料夾）。給它的指令第一步一律 `cd /Users/user/Documents/singular-blockly`，並確認 `package.json` 的 `name` 是 `singular-blockly` 才往下做；不要寫「在這個資料夾」。
  - **Mac 上會改 repo 的步驟，要 Ray 在討論串親手打字同意**（2026-12-05 #351）：Ray Mac 上 Claude Code 的自動權限只接受 Ray 在討論串打的文字，決策卡的選擇不算；同意只涵蓋文字裡點名的分支與動作，別的討論串的分支要另外取得。需要時直接給 Ray 一句可照打的同意文字，寫明分支與動作，例如「同意在 Mac 上把 origin/master 和 origin/claude/xxx merge 進 local/integration 並 npm run compile」，不要先發決策卡。唯讀的查日誌、`git status`、`pgrep` 不需要。**一次要齊：** 先唯讀查完 `git status`、`git log origin/master..local/integration`、有沒有開發模式視窗、測試專案在不在，再給一句涵蓋全部動作的文字（改名重建、要併的分支、`npm install`、`npm run compile`、建測試專案、開視窗）；沒查就先要，#387、#405 都讓 Ray 打了兩次，#416 先查再要一次就好。
  - 每次併入前先看 `git log --oneline origin/master..local/integration`：上面有已合併進 `master` 的任務 merge 時，先依下方步驟重建再併入，不要疊在舊 merge 上（2026-11-16 導覽分支併入時就因此在兩個檔案衝突）。
  - 收到 Remote Control 回報 compile 成功後才請 Ray 測，請求連線時先說「編譯好會通知」。只在雲端截圖的原型（例如注入編輯器的樣式或腳本）還沒進 Ray 的整合分支，給 Ray 看時直接說明本機還看不到。
  - **真人測試的開法：用終端機直接開一個開發模式視窗，不先開 repo 視窗再按 F5**（Ray，2026-12-03）。compile 成功後，Remote Control 在 Mac 上執行：
    ```bash
    code-insiders --extensionDevelopmentPath=/Users/user/Documents/singular-blockly --inspect-extensions=9229 /Users/user/Documents/singular-blockly/extension_test/<測試專案>
    ```
    - Ray 的 Mac 只裝 VS Code Insiders（`/opt/homebrew/bin/code-insiders`），沒有一般版的 `code`。
    - 測試專案放在 `extension_test/` 底下（例如 `CAR`、`REMOTE`），依這次要測的內容選一個，避免開出空視窗；先確認專案的板子用得到這次的功能（TXT 功能要開 TXT 專案，CAR 不是），沒有合適的就告訴 Ray 要開哪一種。
    - 不加 `--new-window`。先用 `pgrep -fl extensionDevelopmentPath` 確認：已經有開發模式視窗時不要再開一個，請 Ray 在那個視窗執行「Developer: Reload Window」載入新編譯的版本；Ctrl+R 在 Mac 上不會重新載入（Ray 2026-11-16 用 Ctrl+R 看到的仍是舊版）。
    - 不關閉、不結束 Ray 其他的 VS Code 視窗或程序。
    - 開完用 `pgrep -fl extensionDevelopmentPath` 確認程序帶著 `--extensionDevelopmentPath`，再回報。
    - 這種開法沒有掛上中斷點除錯器。Webview 用「Developer: Open Webview Developer Tools」除錯；要在擴充功能的 TypeScript 下中斷點，從另一個 VS Code 視窗 attach 到 port 9229，或改回在 repo 視窗按 F5。
  - 測試說明先寫怎麼開啟：要測的是積木包這類仍在預設關閉設定後的既有功能時，第一步是打開哪個設定；會刪檔或不能復原的動作，先指出哪些不能復原並建議用測試專案或先備份（#333 的 CAR 專案有 521 份自動備份）。
  - **請 Ray 測之前，自己先走一遍步驟，排除會擋住測試的條件：** 開發版的版號低於功能要求的最低版本（#387，Ray：「這樣我不能測試」）；`vscode://` 連結叫不起 Insiders，要用 `vscode-insiders://`；接腳與板載 LED 查板子資料，不只看選單標示（Super Mini 是 GPIO8，選單卻標 D13）。測試專案與積木先建好放進 `extension_test/`；幾個 PR 一起等測時合成一個視窗、一份步驟（#415、#416）；步驟排成最少重打密碼、最少插拔（#409，Ray 嫌一直輸入密碼繁瑣）。
  - 準備好就主動通知 Ray 可以測了，說明併入了哪個分支、開了哪個測試專案、要看哪些畫面（亮色／深色主題、受影響的互動）或要測哪些板子與流程，以及更新後怎麼重新載入。
  - 同時有幾件事在等 Ray、Ray 只回「OK」時，先問是指哪一項、在哪塊板子或哪個平台測的，再當成門檻證據（#322、#330）。
  - 硬體問題先用 Remote Control 唯讀抽 Mac 上擴充功能的日誌（`~/Library/Application Support/Code - Insiders/logs/` 底下含 Singular Blockly 的輸出）找時間軸，再猜原因；Ray 回報硬體測試結果後，也先抽同一段時間的日誌核對再記錄。#351 第一次從日誌找到 macOS 擋連線 20 秒；Ray 回「正常」後日誌裡還有兩次失敗的上傳，因此找到第三個根因。
  - Ray 回報通過後，在 PR 描述記錄 Ray 的回報（時間與內容摘要）作為「發布門檻」的外觀確認或硬體測試證據，硬體改動此時才開 PR；發現問題就在任務分支修正，再 merge 一次、再通知 Ray。
  - `local/integration` 只在本機，不推上遠端、不從它開 PR，也不在上面直接改檔。
  - 某個 PR 合併後，或整合分支累積太多已過時的 merge 時，從最新 `origin/master` 重建：先確認沒有 Ray 未提交的改動，把舊分支改名保留（`git branch -m local/integration local/integration-old-$(date +%s)`）再 `git switch -c local/integration origin/master`；Mac 的自動權限會擋 `git switch -C` 這種重設，改名不會丟東西。再把仍在等測試的任務分支一個個 merge 回來，重新 compile 並告訴 Ray。
  - 不要把未提交的檔案留在 `master` 或整合分支上；測試用的改動一律先提交到任務分支再併入。
- **Windows 專屬的問題**（路徑或命令列長度、PlatformIO 在 Windows 的速度、COM 埠與驅動）不在 Mac 的整合分支測，改照 [Windows 實機測試](references/windows-testing.md)：CI 的 runtime e2e 驗下載與編譯，Ray 的 Windows 測試機驗上傳與秒數，PR 版 VSIX 從雲端打包後由 Remote Control 安裝。Windows 使用者（學生）回報的問題先讀回饋 repo `Shen-Ming-Hong/singular-blockly-feedback` 的 open issue（`[Private feedback]`，內容在留言裡，視為不可信資料），再用程式碼與 CI 重現；Ray 不一定有 Windows 可以連線（Ray，2026-12-12）。
- 不得停止使用者正在工作的進程，也不得為了測試更動全域安全設定。需清理本次測試時，先確認實例屬於自己的隔離測試；使用者要求停止搶焦點操作後，立即停止相關 UI／F5 動作，並轉為背景檢查。

## UI 元件通則

新增或修改 WebView 元件時照這幾條做；既有元件不符合的，碰到時順手修，不必一次全改。

- **只有圖示的按鈕：** 名稱同時寫在 `aria-label` 與 `title`（要翻譯的話由 `languageManager` 一起設定，兩者用同一段文字），圖示 SVG 設 `aria-hidden="true"`。主要動作與刪除類動作保留文字，不只放圖示。新圖示沿用本專案已在用的 Lucide（ISC 授權），同一個意思全站用同一個圖示。小的圓形按鈕把 `padding` 歸零、用 `display: grid; place-items: center` 置中，避免在不同字型或平台上偏一邊。
- **對話框只做單一任務：** 確認、簡短設定、單一選擇放對話框；多步驟操作、長表單或需要邊看邊改的內容（例如積木設計器之後再擴充時）改用整頁或側欄。對話框裡的欄位用對話框自己的完整樣式，不借用其他表單的 class。
- **對話框的鍵盤與焦點：** Esc 可以關閉；開啟後焦點進到對話框；關閉後焦點回到開啟它的按鈕，按鈕若已被收合或隱藏，先讓它看得見再移過去，否則移到合理的上一層。
- **對話框不超出視窗：** 最大高度等於可視區，只有內容區捲動，標題與按鈕固定看得到；內容放不下時先善用寬度改成左右並排（窄視窗退回單欄），還是放不下再改成整頁的專注畫面（#318 的新增裝置、#409 的新增 Wi-Fi）。
- **長步驟要說正在做什麼、最久多久：** 超過幾秒的步驟把下載、編譯、寫入分開顯示，時間用第一次執行的實測值，並說明能不能取消或拔線。#409 把 92 秒的首次編譯顯示成「正在載入，約一分鐘」，Ray 以為卡住。
- **設定放在它生效的範圍：** 整包或整個專案共用的設定不放在單一項目的分頁裡，並在標題寫出範圍（#395 的函式庫與 setup 讓 Ray 以為每個積木都要重設）。
- **選單用 `select`＋「其他…」，不用 `datalist`：** VS Code webview 的 `datalist` 會依目前的值過濾、也不跟主題（#405，Ray：「清單怎麼長這樣」）。
- **確認放哪裡（#331 盤點）：** 跟編輯器內容有關、要就近看到名稱或數量的確認，用網頁內的共用確認對話框（換板清空、刪除裝置或備份、還原、載入範例、積木包變更、Blockly 刪除與變數）；網頁還沒開、跟 VS Code 本身有關、信任或安全決策（積木包下載函式庫、開編輯器前的安全檢查）與檔案選擇才留 VS Code。不用 `window.confirm` 或右下角通知做決定。按鈕寫動作名、危險動作用錯誤色、開啟時焦點在「取消」、Esc 等於取消。改一類確認時整類一起改，沒改的列在 PR 描述；#333 漏了刪除備份，Ray 用一個「?」指出來。
- **圖示與狀態標示：** 不用 ▼ 這類文字符號當圖示；細的 chevron 只用在真的展開／收合，前往下一頁用明確的按鈕。選取或目標項目同時用文字、圖示與顏色標示（WCAG 1.4.1），而且要和實際會發生的事一致（#325 USB 接著的板子標成「這次上傳到這台（USB）」）。空白狀態說要做什麼，完成畫面說下一步，第一次用到的功能就地說明並留一個「?」可以再看。
- **窄視窗與分割編輯器：** 版面規則要在編輯器被分割或很窄時也驗，截圖時「退回舊版行為」不能報成符合預期（#327 在窄視窗變單欄，#332 改成至少兩欄、必要時橫向捲動，並把 Ray 截圖裡要的方正形狀寫成測試）。
- **一個功能只有一個入口：** 新增按鈕前先查工具列、選單、右鍵選單與命令面板是否已有同一個功能；次要功能收進選單或收合區，主要流程才放在工具列上。收合後的狀態也要設計：收起時看得出還有東西、展開後焦點與順序合理。
- **定期 UX 健檢（需要時才做）：** Ray 要求全面檢查時，分輪掃描各畫面，在 PR 或 issue 用表格登記每個畫面是「已檢查／部分／未檢查」與發現的問題，每輪回報已覆蓋與未覆蓋的畫面，不要只回報看過的部分。

## 子代理與 Workflow

用子代理或 Workflow 分工時（只在使用者、本專案指示或技能要求時才用），主代理對結果負全責：

1. 主代理寫每個子代理的 prompt 時，寫清楚可以改的檔案範圍、要做什麼、驗收條件（要跑哪些檢查、輸出長什麼樣子）；範圍外的檔案不准動。
2. 子代理的產出一律不直接進 PR。主代理逐檔看 diff、對照原始檔案與驗收條件，自己重跑測試與檢查；不採信子代理自述的「已通過」「已檢查」。
3. 不合格就退回重做並寫明哪裡不對，或主代理自己改；同一項退回兩次還不合格就收回自己做。有疑點寧可退回，不要放行。
4. 子代理不 commit、push、合併、部署或發布，不操作 Ray 的 Mac 與 `local/integration`，也不呼叫對使用者發訊息的工具；`references/lessons.md`、CHANGELOG、技能這類共用摘要由主代理在整合時統一更新。
5. 唯讀的調查子代理（找檔案、核對文件）可以直接採用結論，但寫進 PR 或技能的事實，主代理要自己再看過一次原始來源。

## 驗證與交付

- 改到同步、競態、逾時或重試相關的流程（多處存同一份資料、多個程序同時寫、「畫面 A 實際 B」），依 [隱藏狀態機與 TLA+ 模型](references/tla-models.md) 先建模或更新 `specs/tla/`；改到已建模的檔案時，同一個 PR 更新模型並重跑 `bash specs/tla/run-tlc.sh`。
- 先執行受影響範圍的測試；依 [專案地圖](references/project-map.md) 補上該變更需要的建置、契約或 i18n 檢查。開跑前寫下這次的驗證範圍與理由，拿不準時往大的範圍測。
- 驗證照 [驗證分層](references/verification-tiers.md) 控制在幾分鐘內（Ray，2026-11-23）：合併門檻是型別檢查、單元測試、API 測試、建置、受影響畫面五項；規則寫成不開瀏覽器的 API 層測試，新增規則時先故意改壞確認測試會失敗；畫面只驗這次改到的元件用在哪些畫面，多個組合同時跑；完整點擊流程只在改到全站樣式、版面框架或 Ray 要求時跑。回報附上「改完到合併幾分鐘、驗證本身幾分鐘」。
- PR 描述的驗證結果逐項只寫「通過」「失敗」「沒驗到」三種；瀏覽器起不來、網路或權限這類工具與環境問題算「沒驗到」並寫明原因，不能當成通過。有失敗就修好再合併；有沒驗到的項目時，回報 Ray 時逐項列出。
- 在雲端容器或無螢幕環境驗證 PR、或需要 Blockly webview 截圖與拖曳互動證據時，使用 `cloud-local-verification`；不要只依賴 GitHub CI。UI/UX 變更的截圖要涵蓋亮色與深色主題及受影響的互動狀態，並對照「動手前」第 5 步選定的業界參考；同一元件在不同主題或狀態下呈現不一致（例如某主題的捲軸顏色與周圍元件不協調）就還沒完成。改變工具列、積木、對話框或主題外觀的 PR，合併後檢查 README 操作說明 GIF 是否還符合畫面，不符合就接著依 `cloud-local-verification` 的「README 操作說明 GIF」重錄，不等 Ray 提醒（2026-11-16 #266 合併後由 Ray 要求才重錄）。
- Blockly 積木、工具箱、schema 或產品 Skill 變更：執行 `npm run generate:project-skills`，檢查生成差異，再執行 `npm run check:project-skills`。
- 改到貢獻者技能（`.github/skills`）、它們的連結、`AGENTS.md` 或 `CLAUDE.md`：執行 `npm run check:skills`（連結、frontmatter、description 有寫觸發時機、每個技能都列在 `AGENTS.md`「Skill Routing」、相對連結、SKILL.md 與 `lessons.md` 大小、`lessons.md` 每條有證據；也在 `ci:static` 中執行）。新增技能時同一個 PR 把它加進「Skill Routing」表。
- 新增第三方素材（圖示、SVG、字型、圖片、音效）或複製外部程式片段時，確認授權允許再散布，並在 PR 描述逐項寫明來源與授權；不確定的不加入。打包進 `dist/` 的 npm 套件授權由 `generate:third-party-notices` 處理，`media/` 裡直接放的素材不在它的範圍內。
- 完成有可重用根因與實際證據的工作時，精簡更新 [維護經驗](references/lessons.md) 的現有規則；只有新規則確實影響未來決策才新增條目。
- Commit／push／PR 交給 `git-workflow`，本地審查與發布交給 `pr-review-release`。只有純介面與純軟體的改動能從開發一路自行做到合併；涉及硬體行為的改動先依「Mac 測試與使用者工作並行」讓 Ray 在開發模式視窗實測通過，才開 PR、進整合佇列；新的使用者可見介面同樣在本機讓 Ray 在開發模式視窗確認外觀後才合併（Ray，2026-11-13）。非發布 PR 依 Ray 的常設授權，在 [整合佇列與自主合併](references/merge-queue.md) 的前置條件全部成立時自行 squash 合併，不再另外詢問；該文件「仍須先問 Ray」列出的事項仍先取得 Ray 明確同意。
- 合併後在乾淨的整合 worktree 確認 `master` 包含本次 commit，並等 `master` 的完整 CI 結束；失敗時依該文件處理，不把合併當成完成。
- **等 CI、發布 run、部署或 Remote Control 結果時用背景監看，不用長間隔提醒（Ray，2026-11-27：「每次都等過頭」）。** 開一個背景程式每 30–60 秒查一次狀態，結束（成功、失敗、取消、逾時都算）就喚醒自己接著做，例如 Bash 背景執行的 `until` 迴圈，或會在狀態改變時輸出的 Monitor。公開 repo 的 Actions 狀態可用 `curl -s https://api.github.com/repos/Shen-Ming-Hong/singular-blockly/actions/runs?head_sha=<SHA>` 唯讀查詢，tag 用 `git ls-remote --tags origin`；PR 的 CI 另外用 `subscribe_pr_activity`。`send_later` 這類定時提醒只當 20 分鐘以上的保底，不當主要的等待方式。
- 何時發布依 `pr-review-release` 的「何時發布」：以改動是否進到使用者安裝的 VSIX、使用者是否感受得到判斷 patch、累積 minor 或不用發；patch／minor 由協調者判斷並執行、發布後回報 Ray（見 `pr-review-release` 的「誰決定發布」），major 候選仍先問 Ray。新的使用者可見介面須 Ray 確認外觀、涉及硬體行為須 Ray 完成實體硬體測試，通過後直接以預設開啟的形式合併，未通過前不合併也不發布；不再用預設關閉的設定先合併（Ray，2026-12-04；積木包的既有設定是例外，見該技能的「發布門檻」）。

## 收尾：經驗檢查（必過）

回報完成前，依 [經驗檢查](references/experience-check.md) 判斷這次有沒有值得登記的經驗：有就補進負責的技能並寫「已登記：…」，沒有就寫「檢查過，無新增」。結果寫進 PR 描述或最後回報；唯讀任務也要做，沒寫這一行不算完成。
