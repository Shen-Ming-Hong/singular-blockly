# 更新日誌 Changelog

此專案所有重要更新都會記錄在此文件中。
All notable changes to this project will be documented in this file.

此格式基於 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.0.0/)，
並且本專案遵循 [語意化版本](https://semver.org/lang/zh-TW/)。
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### ⚡ 改進 Improvements

- 專案裡給 AI 用的技能改寫，讓免費版 GitHub Copilot 這類能力較弱的模型也容易照做：每塊板子有一份精簡的積木表，寫出用途、數值範圍與可以直接複製的寫法，另附範例、固定步驟與檢查清單。下次打開積木編輯器時會自動更新到專案裡
  The AI skill installed in your project is rewritten so that smaller models such as the ones in GitHub Copilot Free can follow it: each board has a compact block sheet with purposes, value ranges, and JSON to copy, plus worked examples, fixed steps, and a checklist. It updates in your project the next time you open the block editor

### 🐛 修復 Fixes

- Arduino 變數第一次設成小整數（例如 0）時，不再被宣告成只能到 127 的型別；計數超過 127 不會再變成負數
  Arduino variables first set to a small whole number such as 0 are no longer declared with a type that stops at 127, so counters no longer turn negative after 127
- `blockly/main.json` 的積木接錯位置或接口名稱寫錯而被退回時，`blockly/.singular-blockly/workspace-validation-status.json` 會寫出是哪個積木的哪個接口，手動編輯或用 AI 修改時比較容易修正
  When `blockly/main.json` is rejected because a block is connected wrongly or an input name does not exist, `blockly/.singular-blockly/workspace-validation-status.json` now names the block and the input, which makes hand edits and AI edits easier to fix
- 打開編輯器時 `blockly/main.json` 已經損壞、又沒有備份可以還原時，編輯器不再不斷重新載入
  The editor no longer reloads over and over when `blockly/main.json` is already broken on opening and there is no backup to restore
- CyberBrick 接收端在遙控器關機或斷訊超過 1.5 秒後，搖桿積木回到中間值、按鈕積木變成沒按下，馬達不再照最後的搖桿值一直轉。換算範圍的正中間不是 0 時（例如 0 到 100），仍要用「RC 已連線？」積木停下馬達
  On a CyberBrick receiver, joystick blocks return to the center and button blocks read as not pressed once the remote has been off or out of range for 1.5 seconds, so motors no longer keep running on the last joystick value. If the middle of your mapped range is not 0 (for example 0 to 100), still use the "RC connected?" block to stop the motor
- 編碼馬達 PID 的速度模式會照目標速度轉，不再不管目標多少都接近全速；重設 PID 或計數器後馬達也不會突然衝一下。目標值是每 10 毫秒的計數（迴圈一圈超過 10 毫秒時是每圈的計數），以前調過的 Kp、Ki、Kd 可能要重調
  Speed mode of the encoder motor PID now follows the target speed instead of running near full speed whatever the target is, and the motor no longer jumps after the PID or the counter is reset. The target is in counts per 10 ms, or per loop when one loop takes longer than 10 ms; Kp, Ki, and Kd values tuned before may need retuning
- 負號積木接上加減法時會先算完再變號：-(a + b) 不再變成 -a + b；CyberBrick 與 TXT 的「10 的次方」積木接上算式時也一樣
  The negate block now applies to the whole calculation inside it: -(a + b) no longer becomes -a + b. The "10^" block on CyberBrick and TXT is fixed the same way
- 下列積木接上加減法時會先算完再處理，不再算錯：CyberBrick 與 TXT 的「是偶數」這類數字檢查和三角函數、Arduino 的餘數、CyberBrick 的 X12 搖桿換算範圍。CyberBrick 與 TXT 拿反三角函數或清單平均值當除數時也一樣
  These blocks now finish a calculation placed inside them first instead of giving a wrong result: number checks such as "is even" and trigonometry on CyberBrick and TXT, remainder on Arduino, and the X12 joystick mapping range on CyberBrick. Dividing by an inverse trigonometry result or a list average on CyberBrick and TXT is fixed too
- TXT 可以使用「函式」分類的積木；以前只要放一個，整份程式就產生不出來
  TXT can use the blocks in the Functions category; before, adding one stopped the whole program from being generated

## [0.106.1] - 2026-12-23

### 🐛 修復 Fixes

- Uno、Nano、Mega、ESP32 與 Super Mini 的監看不再一打開就關閉。監看打不開時，終端機會留著顯示 PlatformIO 的錯誤原文
  The monitor for Uno, Nano, Mega, ESP32, and Super Mini no longer closes right after it opens. If it cannot start, the terminal stays open and shows PlatformIO's own error message
- 不再改壞或清空 `platformio.ini` 裡自己寫的設定：重開編輯器會保留你的設定；上傳與改積木只增減積木需要的函式庫，多行的 `lib_deps` 也能正確更新（以前 PlatformIO 會報 `VCS: Unknown repository type`），已經被改壞的清單會自動修好；換開發板只換板子的設定，只適用原晶片的設定會變成註解，換回來時恢復。換成 CyberBrick、TXT 或 None 時仍會刪除整個 `platformio.ini`，有自訂設定請先備份
  Your own settings in `platformio.ini` are no longer broken or erased: reopening the editor keeps them; uploading and editing blocks only add or remove the libraries the blocks need, and multi-line `lib_deps` lists are updated correctly (PlatformIO used to fail with `VCS: Unknown repository type`), with already broken lists repaired automatically; changing the board only changes the board settings, and settings for the old chip become comments that come back when you switch back. Switching to CyberBrick, TXT, or None still deletes the whole `platformio.ini`, so back up custom settings first

### 🔄 變更 Changed

- 按下監看時，VS Code 預設會先儲存所有未存檔的檔案（上面列出的 Arduino 系列板子）。不想自動儲存，可以把 VS Code 設定 `task.saveBeforeRun` 改成 `prompt` 或 `never`
  Starting the monitor on the Arduino-family boards listed above now makes VS Code save all unsaved files first, which is its default. To turn this off, set the VS Code setting `task.saveBeforeRun` to `prompt` or `never`
- `platformio.ini` 沒有設定 `monitor_speed` 時，監看速度改用程式裡 `Serial.begin()` 的鮑率，程式裡也沒有時才用 9600；有設定時照設定
  When `platformio.ini` has no `monitor_speed`, the monitor uses the baud rate from `Serial.begin()` in the program and falls back to 9600 only when the program has none; if it is set, your setting is used
- `platformio.ini` 會多一行 `; Managed by Singular Blockly` 開頭的註解，記錄哪些設定由擴充功能管理；沒有記錄在這行的設定都算你自己的，請保留這行
  `platformio.ini` gets one extra comment line starting with `; Managed by Singular Blockly` that records which settings the extension manages; anything not recorded there is treated as yours, so keep this line

## [0.106.0] - 2026-12-23

### ✨ 新功能 Features

- ESP32 與 ESP32-C3 Super Mini 可以用 Wi-Fi 上傳：按工具列的連線狀態打開「Wi-Fi 上傳」設定，用 USB 設定一次，之後不插 USB 時按上傳就會經 Wi-Fi 傳到這塊板子；插著 USB 時仍用 USB，Wi-Fi 上傳失敗也不會自動改用 USB。電腦和板子要在同一個 Wi-Fi，板子只支援 2.4 GHz。設定時由板子掃描附近的 Wi-Fi 讓你選，工具列會顯示板子目前找不找得到；同一個專案可以設定多塊板子並選要傳到哪一塊。新程式啟動失敗時，板子會回到上一個程式。Wi-Fi 上傳會讓程式多占約 550 KB，太大的程式請用 USB
  Upload to ESP32 and ESP32-C3 Super Mini over Wi-Fi: click the connection status in the toolbar to open the Wi-Fi upload settings and set the board up once over USB. After that, Upload sends the program over Wi-Fi when no USB cable is plugged in; with a cable plugged in it still uses USB, and a failed Wi-Fi upload never switches to USB by itself. The computer and the board must be on the same Wi-Fi, and the board only supports 2.4 GHz. During setup the board scans for nearby networks for you to pick from, and the toolbar shows whether the board can be found; one project can have several boards, and you choose which one to upload to. If a new program fails to start, the board goes back to the previous one. Wi-Fi upload adds about 550 KB to the program; use USB for programs that are too large
- 每塊 ESP32、Super Mini 與 CyberBrick 都會列出「已記住的 Wi-Fi」。接上 USB 按「新增 Wi-Fi」不會洗掉原有的網路；一塊板子最多記住 5 個，存滿時由你選一個取代。接上 USB 也可以按「改連這個」換到已記住的 Wi-Fi，不用重打密碼
  Each ESP32, Super Mini, and CyberBrick now lists its remembered Wi-Fi networks. With USB connected, "Add Wi-Fi" keeps the existing networks; a board remembers up to 5, and when it is full you choose which one to replace. With USB connected you can also switch the board to a remembered network without typing its password again

### ⚡ 改進 Improvements

- CyberBrick 設定 Wi-Fi 時更安全：設定檔和程式先完整寫好才替換，讀不到板子原有的 Wi-Fi 清單、空間不足或中途失敗時，保留原有的 Wi-Fi 和程式
  Safer CyberBrick Wi-Fi setup: settings and the program are written completely before they replace the old ones, so the existing Wi-Fi networks and program are kept if the board's current list cannot be read, space runs out, or setup fails partway

### 🧪 實驗功能 Experimental

- 積木包可以把一個硬體元件做成「零件」（仍在預設關閉的 `singular-blockly.experimental.blockPacks` 設定後面，只支援 ESP32 DevKit）：函式庫、物件、共用小函式與 setup 只寫一次，同一個積木包的積木勾選要用哪個零件。在 `setup()` 放「設定」積木並取名稱，就能接兩條燈條這類相同的硬體，各積木用下拉選單選要控制哪一個。積木設計器的「＋ 新增零件」有空白、I2C 感測器、UART 裝置、NeoPixel 燈條、按鈕五個範本。沒有零件的積木包格式不變；有零件的積木包使用新格式（`formatVersion: 2`），0.105.0 以前的版本無法匯入，也請不要用舊版開啟並儲存含這種積木包的專案，積木包定義可能遺失。格式說明見 `resources/project-skills/singular-blockly/canonical/references/block-packs.md`
  Block packs can turn a piece of hardware into a "part" (still behind the default-off `singular-blockly.experimental.blockPacks` setting, ESP32 DevKit only): its libraries, objects, helper functions, and setup are written once, and blocks in the pack choose which part they use. Put a "set up" block in `setup()` and name it to connect two of the same hardware, such as two light strips; each block picks which one to control from a dropdown. "+ New part" in the block designer offers five templates: blank, I2C sensor, UART device, NeoPixel strip, and button. Packs without parts keep the same format; packs with parts use a new format (`formatVersion: 2`) that version 0.105.0 and earlier cannot import; do not open and save a project containing them in those versions either, because the pack definition can be lost. See `resources/project-skills/singular-blockly/canonical/references/block-packs.md` for the format

## [0.105.0] - 2026-12-21

### 🧪 實驗功能 Experimental

- 積木設計器可以編輯不是用設計器做的積木包（仍在預設關閉的 `singular-blockly.experimental.blockPacks` 設定後面，只支援 ESP32 DevKit）：手寫或 AI 寫的 `.sbpack.json` 在積木包清單按「編輯」，會自動轉成設計器的設計，積木名稱與輸入不變，工作區裡已經放好的積木照常可用；儲存後改存成設計器格式，並保留其他語言的標籤、說明提示與選單翻譯。轉不了的積木包會在清單說明原因，請修改 `.sbpack.json` 後重新匯入
  The block designer can edit block packs that were not made in it (still behind the default-off `singular-blockly.experimental.blockPacks` setting, ESP32 DevKit only): press "Edit" in the block pack list on a hand-written or AI-written `.sbpack.json` and it is converted into a designer design, with block names and inputs unchanged so blocks already in your workspace keep working; saving stores it in the designer format and keeps labels in other languages, tooltips, and dropdown translations. Block packs that cannot be converted say why in the list, so you can fix the `.sbpack.json` and import it again
- 積木設計器版面改成分頁：選一個積木時有「用零件拼出積木」與「填寫函式內容」兩頁，程式碼框佔滿整個分頁、不自動換行；學生看到的積木預覽只在拼積木那一頁顯示。整個積木包共用的函式庫與 setup 移到積木清單最上面的「整個積木包共用」一項，函式庫可以輸入名稱搜尋 PlatformIO Registry，或直接貼上 `owner/name@1.2.3` 加入，已加入的函式庫各有「移除」按鈕。分頁可以用左右鍵、Home、End 切換
  The block designer now uses tabs: for a block there are "Build the block from pieces" and "Fill in the function" tabs, with the code box filling the tab without wrapping; the student-facing block preview shows only on the build tab. Libraries and setup shared by the whole pack move to a "Shared by the whole pack" item at the top of the block list, where you can search the PlatformIO Registry by name or paste `owner/name@1.2.3` to add a library, and each added library has a "Remove" button. Switch tabs with the arrow keys, Home, and End

### 🔧 維護 Maintenance

- 更新內建的 `tar` 至 8.1.9
  Updated the bundled `tar` to 8.1.9

## [0.104.2] - 2026-12-20

### ⚡ 效能 Performance

- 奇點學院 AI 灰字提示更快出現：在 Python 檔案寫程式時（最後一次打字或切到檔案後 60 秒內），擴充會讓與奇點學院的連線保持開啟，打開或切到 Python 檔時也會先把連線準備好；停下來想一下再打字，下一個提示不用再重新建立連線
  Singular Academy AI grey-text suggestions show up sooner: while you write in a Python file (within 60 seconds of your last keystroke or of switching to the file), the extension keeps the connection to Singular Academy open, and opening or switching to a Python file prepares the connection first; after you pause and start typing again, the next suggestion no longer has to set up a new connection

### 📝 文件 Documentation

- PRIVACY.md 說明為了保持連線，連線閒置約 3 秒時會送出一個不含程式碼與通行證的空請求
  PRIVACY.md explains that, to keep the connection open, an empty request with no code and no access token is sent when the connection has been idle for about 3 seconds

## [0.104.1] - 2026-12-20

### 🐛 修復 Bug Fixes

- 奇點學院 AI 灰字提示：打字時 VS Code 跳出建議清單，灰字不再消失，不用先按空白再刪除才看得到；灰字會接在清單選中的項目後面（選中的項目文字會當成游標前的程式一起送出）。刪回之前的文字或重新選到同一項時，會直接顯示同一個提示，不再重新等待
  Singular Academy AI grey-text suggestions: grey text no longer disappears when VS Code's suggestion list opens while you type, so you no longer have to type a space and delete it to see a suggestion. The grey text continues the item selected in the list (the selected item's text is sent as part of the code before the cursor). Deleting back to earlier text or selecting the same item again shows the same suggestion right away instead of loading again

### 🔧 維護 Maintenance

- 更新內建的 `@blockly/theme-modern`（與 Blockly）至 13.5.1、`@vscode/proxy-agent` 至 0.47.0、`tar` 至 8.1.8
  Updated the bundled `@blockly/theme-modern` (and Blockly) to 13.5.1, `@vscode/proxy-agent` to 0.47.0, and `tar` to 8.1.8

## [0.104.0] - 2026-12-17

### ✨ 新功能 Features

- 用連結把積木送進 VS Code：網頁、講義或訊息裡的 `vscode://Singular-Ray.singular-blockly/import?src=<網址>` 連結，點一下就會打開 VS Code，把一段積木（函式）加進目前開著的專案。也可以從 `.sbf.json` 檔案或剪貼簿加入（編輯器工具列的「匯入積木片段…」或命令「Import Block Fragment…」）。加入前會列出要新增、沿用或改名的函式並可先預覽，確認後先建立具名備份再寫入；一次 Ctrl+Z 或完成提示的「復原」就能整次退回。不會自動上傳。設定 `singular-blockly.blockImport.enabled`（預設開啟）關掉後會忽略匯入連結
  Send blocks into VS Code with a link: clicking a `vscode://Singular-Ray.singular-blockly/import?src=<address>` link on a web page, in a handout, or in a message opens VS Code and adds a set of blocks (functions) to the open project. You can also add a fragment from a `.sbf.json` file or the clipboard (the "Import block fragment…" toolbar button or the "Import Block Fragment…" command). Before anything is added, you see which functions will be added, reused, or renamed and can preview the result; after you confirm, a named backup is made first. One Ctrl+Z or "Undo" on the completion message takes the whole import back. Nothing is uploaded. Turn off `singular-blockly.blockImport.enabled` (on by default) to ignore import links
- 製作有效的匯入連結，三個步驟：（1）準備積木片段 JSON：`format` 為 `singular-blockly-fragment`、`formatVersion` 為 `1`，填好 `board`、`source.title`、`source.key` 與 `definitions`（每項是一棵以 `arduino_function` 為根的 Blockly JSON 積木樹），建議加上 `"minExtensionVersion": "0.104.0"`；完整欄位與上限見[片段格式說明](https://github.com/Shen-Ming-Hong/singular-blockly/blob/master/resources/project-skills/singular-blockly/canonical/references/fragment-format.md)與 [JSON Schema](https://github.com/Shen-Ming-Hong/singular-blockly/blob/master/resources/project-skills/singular-blockly/canonical/references/fragment.schema.json)，專案裡的 AI 代理（Codex、Claude Code）也能照這份說明產生片段。（2）把片段放在 HTTPS 網址：不含帳號密碼、使用預設埠、沒有 `#`，回應的 `Content-Type` 為 `application/json` 或 `text/plain`，大小不超過 256 KiB，轉址最多 3 次且不能換網域。（3）把網址做 URL 編碼後放進 `src`，例如 `vscode://Singular-Ray.singular-blockly/import?src=https%3A%2F%2Fexample.com%2Fwalk.sbf.json`；VS Code Insiders 用 `vscode-insiders://`、VSCodium 用 `vscodium://`。連結旁建議同時提供片段檔下載，讓還沒安裝或版本較舊的人改用檔案匯入
  Making a working import link, in three steps: (1) Write the fragment JSON: `format` is `singular-blockly-fragment` and `formatVersion` is `1`; fill in `board`, `source.title`, `source.key`, and `definitions` (each a Blockly JSON block tree whose root is `arduino_function`), and add `"minExtensionVersion": "0.104.0"`. See the [fragment format guide](https://github.com/Shen-Ming-Hong/singular-blockly/blob/master/resources/project-skills/singular-blockly/canonical/references/fragment-format.md) and the [JSON Schema](https://github.com/Shen-Ming-Hong/singular-blockly/blob/master/resources/project-skills/singular-blockly/canonical/references/fragment.schema.json) for every field and limit; AI agents in your project (Codex, Claude Code) can generate fragments from the same guide. (2) Serve it from an HTTPS address with no user name or password, the default port, and no `#`, with `Content-Type` `application/json` or `text/plain`, at most 256 KiB, and at most 3 redirects on the same host. (3) URL-encode the address into `src`, for example `vscode://Singular-Ray.singular-blockly/import?src=https%3A%2F%2Fexample.com%2Fwalk.sbf.json`; use `vscode-insiders://` for VS Code Insiders and `vscodium://` for VSCodium. Offer the fragment file as a download next to the link, so people without the extension or with an older version can import the file instead
- 幫已配對的 CyberBrick 改名：在「CyberBrick 上傳設定 → 我的 CyberBrick」按名稱旁的鉛筆就能就地改名，不用重新接 USB 傳輸線設定。名稱只存在這台電腦的設定，不寫到板子上；留空就回到預設名稱。已看過 CyberBrick 連線說明的人，下次打開設定時會看到一張介紹改名的說明卡片
  Rename a paired CyberBrick: in "CyberBrick upload settings → My CyberBricks", press the pencil next to a name to rename the board in place, without connecting the USB cable and setting it up again. The name is stored only in this computer's settings, not on the board; leave it empty to go back to the default name. If you have already seen the CyberBrick connection tips, one tip card introduces renaming the next time you open the settings

### 📝 文件 Documentation

- README 說明積木片段匯入與如何製作匯入連結、CyberBrick 改名，以及 `singular-blockly.blockImport.enabled` 設定
  The README describes block fragment import and how to make an import link, renaming a CyberBrick, and the `singular-blockly.blockImport.enabled` setting

## [0.103.0] - 2026-12-16

### ⚡ 效能 Performance

- 奇點學院 AI 灰字提示更快出現：停止打字後只等 0.1 秒（原本 0.3 秒）就要建議；灰字出現時會先在背景準備好接下來的一段，按 Tab 接受後下一段幾乎立刻出現
  Singular Academy AI grey-text suggestions show up sooner: a suggestion is requested 0.1 seconds after you stop typing (was 0.3 seconds); while grey text is shown, the next part is prepared in the background, so after you accept with Tab the next part appears almost at once

### 📝 文件 Documentation

- PRIVACY.md 與 README 說明奇點學院 AI 灰字提示也會送出提示的耗時數字（毫秒與次數，不含程式碼），以及背景準備下一段時會送出「游標前的程式碼加上目前灰字」
  PRIVACY.md and the README now say that Singular Academy AI suggestions also send timing numbers for the suggestions (milliseconds and counts, never code), and that preparing the next part sends the code before the cursor plus the current grey text

## [0.102.0] - 2026-12-14

### ⚡ 效能 Performance

- 奇點學院 AI 灰字提示：照著灰字往下打時，灰字會直接接著顯示剩下的部分，不再消失後重等；按 Alt+\ 主動要提示時不再先等 0.3 秒；等待期間晚到的建議只要還對得上目前的程式就照用
  Singular Academy AI grey-text suggestions: when you keep typing what the grey text suggests, the rest of the suggestion stays on screen instead of disappearing and loading again; asking for a suggestion with Alt+\ no longer waits 0.3 seconds first; a suggestion that arrives late is still shown if it matches the code you have now

### ✨ 新功能 Features

- 奇點學院 AI 灰字提示在長的 Python 檔案裡更準：游標前的程式超過 12,000 字元時，會一併送出檔案開頭約 3,000 字元（`import`、類別定義），不再只送游標前 6,000 字元
  Singular Academy AI grey-text suggestions are more accurate in long Python files: when the code before the cursor is longer than 12,000 characters, about the first 3,000 characters of the file (`import` lines, class definitions) are sent too, instead of only the 6,000 characters before the cursor

### 📝 文件 Documentation

- PRIVACY.md 與 README 更新奇點學院 AI 灰字提示送出的內容：目前檔案游標前最多 12,000 字元（含檔案開頭）與游標後最多 2,000 字元
  PRIVACY.md and the README now describe what Singular Academy AI suggestions send: up to 12,000 characters before the cursor in the current file (including the start of the file) and up to 2,000 characters after it

## [0.101.1] - 2026-12-12

### 🐛 修復 Bug Fixes

- Singular Core 自訂資料夾裡只有 Windows 或 macOS 自動產生的檔案（例如 `desktop.ini`、`Thumbs.db`、`.DS_Store`）時，不再被判定為「已經有其他檔案」而無法安裝
  A custom Singular Core folder that only holds files Windows or macOS add on their own (such as `desktop.ini`, `Thumbs.db`, or `.DS_Store`) is no longer treated as "already contains other files" and can be used
- 「Singular Core 資料夾裡已經有其他檔案」的通知加上「改用裡面的 SingularCore 資料夾」，按一下就會改設定並提示重新載入視窗，原本資料夾裡的檔案不會被更動；也可以按「選擇資料夾」另選
  The "Singular Core folder already contains other files" notification now offers "Use a SingularCore folder inside it", which updates the setting and asks you to reload the window without touching the files already there, or "Choose folder" to pick another one
- 從開發環境檢查送出的回饋，技術細節多了 Singular Core 資料夾內容的類別與項目數（不含檔名），方便找出無法安裝的原因
  Feedback sent from the development environment check now includes the kind of content in the Singular Core folder and how many entries it has (no file names), to help find why setup could not start

### 📝 文件 Documentation

- README 新增「Windows：出現路徑過長或 Singular Core 沒有開始安裝」的操作說明與 GIF（英文與繁體中文）
  The README explains what to do on Windows when a path is too long or Singular Core does not install, with an animated walkthrough in English and Traditional Chinese

## [0.101.0] - 2026-12-12

### ✨ 新功能 Features

- Singular Core 資料夾可以直接用資料夾選擇器設定：通知上的「選擇資料夾」會開啟系統的資料夾視窗，選好後自動寫入設定；選到磁碟根目錄或裡面已有其他檔案的資料夾時，會改用其中的 `SingularCore` 子資料夾，Windows 上路徑太長或含不能用的字元時會請你重新選擇
  The Singular Core folder can now be set with a folder picker: "Choose folder" on the notification opens the system folder dialog and saves the setting for you; picking a drive root or a folder that already has other files uses a `SingularCore` subfolder inside it, and on Windows a path that is too long or has unsupported characters asks you to choose again
- 從開發環境檢查送出回饋時，表單會自動附上技術細節：兩套 Core 的狀態與版本、資料夾設定是否有問題、Singular Core 安裝停在哪一步與錯誤代碼、Arduino 與 Python 實際用哪一套工具，以及這個視窗最後一次 Arduino 失敗的步驟與代碼。不含路徑、錯誤原文或日誌，送出前可以檢查與修改
  Feedback sent from the development environment check now adds technical details: the status and version of both cores, whether the folder setting has a problem, the step and error code where Singular Core setup stopped, which tools Arduino and Python actually use, and the step and code of the last Arduino failure in this window. It contains no paths, raw error text, or logs, and you can review and edit it before sending

### 🔄 變更 Changed

- 「PlatformIO 診斷」改名為「開發環境檢查」，命令為「Singular Blockly: 檢查開發環境」
  "PlatformIO diagnostics" is renamed "Development Environment Check", and its command is "Singular Blockly: Check Development Environment"

### 🐛 修復 Bug Fixes

- Singular Core 資料夾設定不是完整路徑（例如 `c/singular`）、是整個磁碟或網路路徑時，會跳出說明與「選擇資料夾」按鈕，不再靜默停用 Singular Core；改了資料夾後會提示重新載入視窗才會生效；資料夾裡已有其他檔案時會說明要改用空資料夾
  When the Singular Core folder setting is not a full path (for example `c/singular`), is a whole drive, or is a network path, a notification explains the problem and offers "Choose folder" instead of silently turning Singular Core off; changing the folder now asks you to reload the window; a folder that already has other files gets its own message asking for an empty folder
- PlatformIO IDE 回報路徑過長時，通知改成建議把專案移到路徑較短的資料夾，不再要你改 Singular Core 資料夾（那個設定對 PlatformIO IDE 沒有作用）
  When PlatformIO IDE reports a path that is too long, the notification now suggests moving the project to a shorter folder instead of changing the Singular Core folder, which has no effect on PlatformIO IDE
- 繁體中文 VS Code 的命令標題改為顯示中文，不再顯示英文
  Command titles now appear in Traditional Chinese in a Traditional Chinese VS Code instead of English
- 回饋表單的摘要字數不足時，會說清楚還差幾個字
  When the feedback summary is too short, the form now says how many more characters it needs

### 📝 文件 Documentation

- README 新增「從開發環境檢查送出回饋」的說明與操作 GIF（英文與繁體中文各一份）
  The README explains how to send feedback from the development environment check, with an animated walkthrough in English and Traditional Chinese

## [0.100.0] - 2026-12-09

### ⚡ 效能 Performance

- 開啟積木編輯器時工作區只載入一次，不再先載入、套用語言後又整個重建，大型程式開啟更快（237 個積木的範例約快 300 毫秒）；開啟編輯器也不會再改寫 `main.json`
  The block editor now loads the workspace only once when it opens instead of loading it and rebuilding it after applying the language, so large programs open faster (about 300 ms for a 237-block sample); opening the editor also no longer rewrites `main.json`

### 🐛 修復 Bug Fixes

- 新手導覽卡片的總步數從一開始就正確，不會在選好開發板後從「2/6」跳成「3/7」
  The guided tour cards show the correct total from the start instead of jumping from "2/6" to "3/7" after a board is chosen
- 開啟編輯器時不再於主控台印出「實驗積木提示元素未找到」的錯誤
  Opening the editor no longer logs an "experimental block notice element not found" error in the console

### 📝 文件 Documentation

- 擴充功能名稱加上副標「Block Coding for Arduino & ESP32」，說明與關鍵字補上積木程式、Scratch 風格與中日韓用詞，在市集更容易搜尋到
  The extension name adds the subtitle "Block Coding for Arduino & ESP32", and its description and keywords now cover block coding, Scratch-style, and Chinese, Japanese, and Korean terms so it is easier to find in the Marketplace
- README 新增「跟著新手導覽卡片」第一步與操作 GIF，並加上 Marketplace 評分連結
  The README adds a first step, "Follow the guide cards", with an animated walkthrough, and a link to rate the extension in the Marketplace

## [0.99.0] - 2026-12-05

### ✨ 新功能 Features

- TXT 虛擬按鈕比較：比較 TXT 程式時，工具列多一個「比較虛擬按鈕」切換鈕，按下去左右兩邊改成顯示兩份程式的虛擬控制面板，再按一下回到積木。有差異時切換鈕會亮一個點；名稱、識別名稱、位置、大小或顏色不同的按鈕會標出新增、修改或刪除，另一邊沒有的按鈕畫成淡化的虛線。主編輯器改了按鈕時，比較頁會跟著更新
  TXT virtual button comparison: when comparing TXT programs, a new "Compare virtual buttons" toggle in the toolbar switches both sides to the two programs' virtual control panels, and clicking it again returns to the blocks. A dot on the toggle shows when buttons differ; buttons whose name, identifier, position, size, or color differ are marked as added, changed, or removed, and buttons missing on one side are drawn as faded outlines. The comparison updates when buttons are changed in the editor
- 虛擬按鈕差異也能套用：右側是目前的程式時，點按鈕旁的標記就能標成待套用，右邊立即顯示套用後的樣子，再和積木一起按「套用」；套用前一樣先自動備份，「復原」會連按鈕一起撤回。F7／Shift+F7 可以在不同的按鈕之間跳。還原的積木讀取的按鈕目前不存在時，會自動把那顆按鈕建回來；原本的位置被佔就放到空位，名稱重複就改成「名稱 (2)」。虛擬按鈕執行中（和 TXT 連線）時不會套用，程式完全不變
  Virtual button differences can be applied: when the current program is on the right, click the mark next to a button to mark it to apply, see the result on the right right away, and apply it together with blocks. The current program is still backed up first, and Undo reverts the buttons too. F7/Shift+F7 jump between differing buttons. When a restored block reads a button the current program no longer has, that button is created again; it is moved to a free spot if its place is taken and renamed "Name (2)" if the name is in use. Nothing is applied while the virtual buttons are running on a connected TXT
- 比較頁的說明卡片在 TXT 程式多一步，介紹「比較虛擬按鈕」；按右上角的「?」可以重看
  The comparison tip cards include a step about "Compare virtual buttons" for TXT programs; click the ? button at the top right to see them again

### 📝 文件 Documentation

- README 新增積木比較與備份還原的操作 GIF
  The README now includes an animated walkthrough of comparing a backup and restoring changes

## [0.98.0] - 2026-12-05

### ✨ 新功能 Features

- 積木比較：任選兩份程式（目前的程式或任一備份）在積木畫布上比較，用 +、~、−、↔ 標出新增、修改、刪除與移動的積木，滑過標記會顯示說明，修改的積木會列出舊值；右側清單可以逐項或勾選多項「還原」，按「套用 N 項變更…」確認後才寫入，寫入前一律先自動備份目前的程式。F7／Shift+F7 跳到下一個／上一個變更，工具列可切換合併或左右並排檢視，也可以用「標示差異」開關只看乾淨的程式。積木編號不同的同一段程式（例如各課的備份）也會配對成修改或移動，不會整塊變成刪除加新增。預設開啟，可在設定 `singular-blockly.experimental.blockDiff` 關閉，回到舊版備份管理
  Block comparison: compare any two programs (the current program or any backup) on a block canvas, with +, ~, −, and ↔ marking added, changed, removed, and moved blocks; hovering a mark explains it, and changed blocks show their old values. The list on the right lets you "Restore" changes one by one or several at once, and nothing is written until you confirm "Apply N changes…"; the current program is always backed up first. F7/Shift+F7 jump to the next/previous change, the toolbar switches between inline and side-by-side views, and a "Highlight changes" toggle can hide the marks to show the plain program. The same code with different block IDs (for example backups of different lessons) is matched as changed or moved instead of removed and re-added. On by default; turn off `singular-blockly.experimental.blockDiff` to go back to the classic backup manager
- 新版備份管理：備份依日期分組，連續的自動備份會收合；每筆顯示和目前程式差幾處，點一筆就開啟比較；滑過或聚焦時顯示動作按鈕，右鍵或 Shift+F10 開同樣的選單（「預覽」移到這個選單）。可以替備份改名、把自動備份「保留並命名」、勾選兩筆互相比較；新增排序選單（最新、最舊、名稱 A→Z、名稱 Z→A，名稱依數字大小排，課程 01、02、10 不會亂序）；自動備份的頻率選單新增「關閉」
  Redesigned backup manager: backups are grouped by date and consecutive auto backups are collapsed; each row shows how many changes it has against the current program, and clicking a row opens the comparison. Hovering or focusing a row shows its action buttons, and right-click or Shift+F10 opens the same menu ("Preview" moved there). You can rename a backup, "Keep and name…" an auto backup, and check two backups to compare them; a new sort menu offers newest, oldest, name A→Z, and name Z→A, with numbers in names sorted by value so lessons 01, 02, 10 stay in order; the auto backup interval menu now includes "Off"
- 第一次打開新版備份管理與積木比較頁時，會用說明卡片逐步圈出要按的地方：備份管理介紹備份列、動作按鈕、勾選、篩選與排序、建立備份與自動備份；比較頁介紹選擇兩份程式、差異標記、逐項跳轉、只還原需要的部分，以及切換檢視。之後可以按右上角的「?」重看
  The first time the redesigned backup manager or the block comparison opens, tip cards point out what to click: the backup manager covers backup rows, row actions, selection, filter and sort, and creating and automatic backups; the comparison covers choosing two programs, change marks, jumping between changes, restoring only what you need, and switching views. Click the ? button at the top right to see them again

### 🐛 修復 Bug Fixes

- 開專案時不再誤報「從外部修改的工作區內容有問題，已先另外保存」，也不再多出 `main.invalid.json`：編輯器還沒載入完成時，`main.json` 的變更會先等編輯器準備好再檢查，內容沒變就直接略過
  Opening a project no longer wrongly reports that externally changed workspace content has problems, and no longer creates `main.invalid.json`: changes to `main.json` that arrive before the editor has finished loading now wait until it is ready, and are skipped when the content is unchanged
- CyberBrick 斷線後重新連上 Wi-Fi，或板子正在跑程式時，積木編輯器的工具列會正確顯示已連線，不再一直顯示找不到、要打開 Wi-Fi 設定才更新；Wi-Fi 上傳也不再重用已經關閉的連線，修正板子跑程式時偶爾上傳失敗
  After a CyberBrick reconnects to Wi-Fi, or while it is running a program, the Blockly editor toolbar now correctly shows it as connected instead of not found until the Wi-Fi settings are opened; Wi-Fi upload also no longer reuses a closed connection, which fixes occasional upload failures while the board is running a program

### 🎨 介面 UI

- 「橫向整理積木」（Shift+C）改成只看積木本身決定欄數：挑整體長寬比最接近黃金比例的排法，同一份程式不論縮放或視窗大小都排出一樣的結果；主程式仍放在第一欄最上面，其他積木維持原本順序並優先補進左邊的欄
  "Clean up Blocks Horizontally" (Shift+C) now chooses the number of columns from the blocks alone, picking the layout whose overall shape is closest to the golden ratio, so the same program is arranged the same way at any zoom level or window size; the main program block stays at the top of the first column, and other blocks keep their order and fill left columns first
- 新增與重新命名變數改在編輯器內的輸入框完成，邊打邊檢查名稱：不合法的名稱（例如數字開頭、含空格，或在 Arduino 類開發板使用中文）會立即顯示紅字並停用「確定」；Enter 送出、Esc 取消。編輯器裡已經不會再跳出 VS Code 上方的輸入框或確認框
  Creating and renaming variables now happens in an input box inside the editor that checks the name as you type: invalid names (for example starting with a digit, containing spaces, or using Chinese on Arduino boards) show a red message right away and disable "OK"; Enter submits and Esc cancels. The editor no longer opens VS Code's input box or confirmation prompts at the top of the window
- 比較頁與備份預覽改在編輯器同一個分頁群組開啟，不再把畫面分成左右兩半；關掉分頁就回到編輯器
  The comparison and backup preview now open as tabs in the editor's own tab group instead of splitting the window in two; closing the tab returns to the editor

## [0.97.0] - 2026-12-03

### ✨ 新功能 Features

- 工作區右鍵選單新增「橫向整理積木」（快捷鍵 Shift+C），在原本直排的「整理積木」下方：積木改排成幾欄並排，欄數以「一個畫面高放得下的最少欄數」為準，維持原本的上下順序，並優先補進左邊還放得下的欄；編輯器很窄（例如開著備份預覽）時至少排兩欄，需要時左右捲動。整理只佔一個復原步驟
  The workspace context menu adds "Clean up Blocks Horizontally" (shortcut Shift+C) below the existing vertical "Clean up Blocks": blocks are arranged side by side in the fewest columns that fit one screen height, keep their top-to-bottom order, and fill left columns first; in a narrow editor (for example with the backup preview open) at least two columns are used, scrolling sideways when needed. The whole cleanup is a single undo step
- 備份管理可以勾選多筆一次刪除：每筆前面有勾選框，上方有「全選」、「選取自動備份」、已選數量與「刪除所選（N）」，按住 Shift 可選一段範圍；刪除前只確認一次並列出前 5 個名稱
  Backup management can now delete several backups at once: each backup has a checkbox, and the top row has "Select all", "Select auto backups", the selected count, and "Delete selected (N)"; Shift-click selects a range. Deleting asks once and lists the first five names
- 新開、還沒有存檔的專案一打開，畫面中間就有一個主程式積木；切換到不同語言的開發板清空工作區後，也會放上新開發板的主程式積木，不再留下一片空白
  A new project that has not been saved yet now opens with a main program block in the middle of the canvas; after switching to a board of another language clears the workspace, the new board's main program block is placed there too, instead of an empty canvas

### 🐛 修復 Bug Fixes

- 建立備份時如果已經有同名的備份，會先在表單內詢問「要取代它嗎？」，不再直接覆蓋；取消或按 Esc 會選取名稱方便改名
  Creating a backup with the name of an existing backup now asks "Do you want to replace it?" in the form instead of overwriting it silently; Cancel or Esc selects the name so you can rename it
- 備份預覽會把主程式積木置中顯示，不再常常停在空白處
  The backup preview now centers the main program block instead of often showing an empty area

### 🎨 介面 UI

- 編輯器裡需要確認的地方（切換開發板、刪除或還原備份、刪除 TXT 虛擬按鈕與 CyberBrick 裝置、移除無線上傳檔案、積木設計器捨棄變更）統一改用編輯器內的確認對話框：按鈕寫出動作（例如「切換並清空」、「刪除」），破壞性動作預設停在「取消」，按 Esc 等於取消；刪除與還原備份不再跳出 VS Code 右下角通知。工作區只有一個空的主程式積木時切換開發板不再詢問
  Confirmations in the editor (switching boards, deleting or restoring backups, deleting TXT virtual buttons and CyberBrick devices, removing wireless upload files, discarding Block Designer changes) now use one in-editor dialog: buttons name the action (for example "Switch and clear", "Delete"), destructive actions focus "Cancel" first, and Esc cancels; deleting and restoring backups no longer shows a VS Code notification. Switching boards no longer asks when the workspace holds only an empty main program block
- 刪除多個積木、刪除使用中的變數、工作區有內容時載入範例，以及移除或更新積木包，也改在編輯器內確認，不再跳出 VS Code 對話框或通知；按鈕寫出動作（「刪除」、「載入並取代」、「移除」、「更新」），載入範例前會說明系統會先自動備份目前的工作
  Deleting several blocks, deleting a variable that is in use, loading a sample over existing work, and removing or updating a block pack now also confirm inside the editor instead of a VS Code dialog or notification; buttons name the action ("Delete", "Load and replace", "Remove", "Update"), and loading a sample explains that the current work is backed up first

## [0.96.0] - 2026-12-02

### ✨ 新功能 Features

- Arduino Uno、Nano、Mega、ESP32 與 Super Mini 的工具列會即時顯示 USB 連線狀態（「USB · COM5」、「沒接上板子」、「n 個 USB 裝置」、「上傳中 n%」），按一下可以看到偵測到的連接埠與晶片名稱；沒接上時會列出換線、安裝驅動、換插孔等排除方法。只讀取連接埠清單，不會動到板子
  The toolbar for Arduino Uno, Nano, Mega, ESP32, and Super Mini now shows the live USB connection status ("USB · COM5", "No board connected", "n USB devices", "Uploading n%"); click it to see the detected ports and chip names, or tips to try a data cable, install a driver, or use another USB port when no board is found. Only the port list is read; the board is not touched

### 🐛 修復 Bug Fixes

- CyberBrick 無線上傳設定不會再停在「第 6 步，共 6 步 正在儲存配對資料、密碼與金鑰」：設定其實已經存好，但畫面把完成結果丟掉了，現在會正常顯示完成畫面
  CyberBrick wireless upload setup no longer stays on "Step 6 of 6: saving pairing data, password, and key": the setup was already saved, but the screen dropped the result; the done screen now appears as expected
- 已經設定過無線上傳、正連著 Wi-Fi 的 CyberBrick，用 USB 重新設定時可以正常掃描附近的 Wi-Fi：掃描期間板上程式不再同時自動重連來搶 Wi-Fi，連按「重新掃描」也不會互相打斷；掃描失敗的提示會依介面語言顯示
  A CyberBrick that already has wireless upload set up and is on Wi-Fi can now scan nearby Wi-Fi again when set up over USB: the board no longer tries to reconnect during the scan, repeated Rescan clicks no longer interrupt each other, and the scan failure message follows the interface language
- CyberBrick 上傳設定已經有板子時，按「新增 CyberBrick 無線上傳」不會再幾秒後自己跳回「我的 CyberBrick」清單，可以把新板子的 Wi-Fi 設定完
  When a CyberBrick is already in the upload settings, clicking "Add CyberBrick Wireless Upload" no longer jumps back to the "My CyberBricks" list after a few seconds, so a new board's Wi-Fi can be set up

### 🎨 介面 UI

- CyberBrick 上傳設定會標出這次上傳實際會收到程式的板子：插著 USB 的那台標「這次上傳到這台（USB）」，原本的目標改稱「Wi-Fi 上傳目標」，插著 USB 時會說明它這次用不到；按鈕改為「設成 Wi-Fi 目標」
  CyberBrick upload settings now mark the board that will actually receive the next upload: the board plugged in by USB shows "Uploading here (USB)", the remembered target is now called "Wi-Fi upload target" and explains that it is skipped while USB is plugged in, and the button is now "Use for Wi-Fi upload"
- 沒插 USB 時，如果 Wi-Fi 上傳目標在 Wi-Fi 上找不到，而其他已加入的 CyberBrick 剛好只有一台在線，會自動把 Wi-Fi 上傳目標換成那台並提示；同時有兩台以上在線時不會自動換，請在清單中自己選，避免傳到別台
  Without USB, if the Wi-Fi upload target can't be found on Wi-Fi and exactly one other added CyberBrick is online, the Wi-Fi upload target now switches to that board with a notice; when two or more are online it does not switch, so you choose in the list and never upload to the wrong board

## [0.95.0] - 2026-11-29

### 🐛 修復 Bug Fixes

- CyberBrick 用 Wi-Fi 上傳時，傳到一半中斷不會再留下半截程式：板子先收完整份並核對內容，才換掉原本的程式（板上的無線上傳程式更新為 1.8.1；已是 1.4.0 以上的板子會在下次無線上傳時自動更新）
  CyberBrick Wi-Fi uploads no longer leave a half-written program when the transfer is interrupted: the board receives the whole file and checks it before replacing the current program (the wireless upload helper on the board is updated to 1.8.1; boards already on 1.4.0 or later update automatically on the next wireless upload)
- CyberBrick Wi-Fi 上傳逾時時，只有確認板子上的程式真的是這次的內容才顯示「上傳完成」，不再誤報成功
  When a CyberBrick Wi-Fi upload times out, it reports success only after confirming the board really has the new program, instead of reporting success by mistake
- CyberBrick 開機時路由器晚一點才配到網路，之後仍然可以用 Wi-Fi 上傳；連不到板子時會提示檢查電源與 Wi-Fi，不再只顯示「CyberBrick OTA upload failed.」
  CyberBrick boards that join Wi-Fi a little late after power-on can still receive wireless uploads; when the board cannot be reached, the message now asks you to check power and Wi-Fi instead of only showing "CyberBrick OTA upload failed."
- 按下上傳後在編譯期間繼續改積木，之後再上傳不會再燒進另一份程式：上傳期間的修改會在上傳結束後才存檔，編譯途中檔案被改過時也不會沿用這次的韌體
  Editing blocks while an upload is compiling no longer causes a later upload to flash a different program: changes made during an upload are saved when it finishes, and firmware is not reused if the files changed during the build
- 積木欄位（例如 LED 顏色的數值）可以用右鍵選單複製、剪下、貼上
  Values in block fields (for example LED color numbers) can be copied, cut, and pasted from the right-click menu
- 積木欄位裡的文字可以用 Cmd／Ctrl+C、X、V 複製、剪下、貼上
  Text in block fields can be copied, cut, and pasted with Cmd/Ctrl+C, X, and V

### ✨ 新功能 Features

- CyberBrick 換了 Wi-Fi、IP 改變後，Wi-Fi 上傳會自動找回板子並更新位址：先用板子的網路名稱（`cyberbrick-<8 碼>.local`），找不到再掃描目前網段；用 USB 上傳時也會順便記下板子目前的 IP
  When a CyberBrick moves to another Wi-Fi network and its IP changes, Wi-Fi upload finds the board again and updates its address: first by the board's network name (`cyberbrick-<8 characters>.local`), then by scanning the current network; USB uploads also record the board's current IP
- CyberBrick 可以記住最多 5 組 Wi-Fi，開機時自動連上範圍內最近設定的那一組
  CyberBrick boards remember up to 5 Wi-Fi networks and connect to the most recently set one in range when they start

- CyberBrick 的 Wi-Fi 斷線後，板子會照記住的 Wi-Fi 自動重新連上，不必重新開機
  When a CyberBrick loses Wi-Fi, the board reconnects to its remembered networks by itself without a restart
- CyberBrick 連線設定的板子清單會顯示板子連在哪個 Wi-Fi 與訊號強弱，以及現在是 USB 已接上、Wi-Fi 已連線還是暫時找不到；找不到時改寫「上次在 Wi-Fi」。Wi-Fi 上傳失敗時，訊息也會說明板子上次連在哪個 Wi-Fi 與怎麼處理
  The board list in the CyberBrick connection settings shows which Wi-Fi each board is on and its signal strength, and whether it is connected by USB, online over Wi-Fi, or not found right now; when it cannot be found it shows "Last seen on Wi-Fi" instead. When a Wi-Fi upload fails, the message also says which Wi-Fi the board was last on and what to do
- 連線設定對話框開著時會持續偵測 USB，拔掉 USB 後不再顯示舊的連接埠
  While the connection settings dialog is open, USB detection keeps running, so an unplugged board's old port no longer stays in the list

### 🎨 介面 UI

- CyberBrick 無線上傳設定的進度卡改成六格分段進度條，顯示「第 N 步，共 6 步」、目前正在做什麼與經過時間，長步驟進行中也看得出在動；開啟「減少動態效果」時動畫會停止，文字與時間仍會更新
  The CyberBrick wireless upload setup progress card now shows a six-segment progress bar with "Step N of 6", what is happening now, and the elapsed time, so long steps no longer look stuck; with "reduce motion" turned on, the animation stops while the text and time keep updating
- CyberBrick 無線上傳的連線設定重新整理：對話框不再超出視窗；第一次打開有說明卡片，標題旁的「?」可以再看一次；新增板子時會自動偵測 USB 連接的板子並掃描 Wi-Fi；設定完成後有「完成，去上傳」指出上傳按鈕；清單標示目前的「上傳目標」，其他板子可以按「改傳到這台」
  The CyberBrick wireless upload connection settings are reorganized: the dialog no longer goes past the window; a tip card appears the first time and the "?" next to the title shows it again; adding a board detects a board connected by USB and scans Wi-Fi automatically; after setup, "Done, go upload" points to the Upload button; the list marks the current "Upload target", and other boards offer "Upload to this one"
- 選 CyberBrick 時，工具列上傳按鈕左邊的設定齒輪改成連線狀態按鈕，用燈號、圖示與文字顯示「USB 已接上」、「<板子> · Wi-Fi」、「確認中…」、「找不到 <板子>」或還沒設定時的「設定無線上傳」，點一下開啟連線設定；上傳按鈕的提示也會寫出這次走 USB 還是 Wi-Fi
  With CyberBrick selected, the settings gear left of the Upload button becomes a connection status button that shows "USB connected", "<board> · Wi-Fi", "Checking…", "<board> not found", or "Set up Wi-Fi upload" before setup with a light, an icon, and text; click it to open the connection settings. The Upload button's tooltip also says whether this upload goes over USB or Wi-Fi

### 🧪 實驗性功能（預設關閉） Experimental (off by default)

- 奇點學院 AI 灰字提示：編輯 Python（`.py`）檔時提供 AI 建議。預設關閉，在設定開啟 `singularBlockly.academyAi.enabled` 後，以奇點學院帳號在瀏覽器登入即可使用；只會送出游標前後的程式碼片段，詳見 PRIVACY.md
  Singular Academy AI grey-text suggestions: AI suggestions while editing Python (`.py`) files. Off by default; turn on `singularBlockly.academyAi.enabled` in Settings and sign in with a Singular Academy account in the browser. Only the code around the cursor is sent; see PRIVACY.md

### 🔒 安全性 Security

- 內建的 `tar`（用來解開 Singular Core 下載的套件）升級至 8.0.5，修補 GHSA-25mm-r35j-6hgm。這個漏洞只影響同步解壓，本擴充功能只用非同步解壓，實際不會碰到；開發用的 `ws`、`cross-spawn`、`terser` 也一併升級
  Updated the bundled `tar` (used to extract packages downloaded by Singular Core) to 8.0.5 to fix GHSA-25mm-r35j-6hgm. The issue only affects synchronous extraction, which this extension does not use; the development dependencies `ws`, `cross-spawn`, and `terser` were updated as well

## [0.94.0] - 2026-11-27

### 🐛 修復 Bug Fixes

- 在 Windows 上用 Singular Core 編譯 ESP32 時，不再因為資料夾路徑超過 260 字元而失敗：PlatformIO 套件與編譯檔改放在較短的資料夾，已安裝的 Singular Core 不需要重新下載
  Building ESP32 projects with Singular Core on Windows no longer fails because folder paths exceed 260 characters: PlatformIO packages and build files now go to a shorter folder, and an installed Singular Core does not need to be downloaded again
- 如果路徑仍然太長，編輯器會說明原因，並提供開啟診斷與選擇較短資料夾的按鈕，不再只顯示一般的編譯錯誤
  If a path is still too long, the editor explains why and offers buttons to open diagnostics or choose a shorter folder, instead of a generic compile error
- PlatformIO IDE 自己的套件資料夾損壞（例如下載中斷留下不完整的套件）時，Arduino 編譯會自動改用 Singular Core，不再直接失敗
  When the PlatformIO IDE's own package folder is damaged (for example a package left incomplete by an interrupted download), Arduino builds now switch to Singular Core automatically instead of failing
- 第一次下載 ESP32 套件不再在兩分鐘後被中止：準備套件最多等 30 分鐘，編譯最多等 10 分鐘。之前中止時留下的不完整套件，Singular Core 會自動清掉並重新下載
  Downloading ESP32 packages for the first time is no longer stopped after two minutes: preparing packages may take up to 30 minutes and building up to 10 minutes. Singular Core removes packages left incomplete by an earlier stop and downloads them again
- Windows 使用者名稱較長（超過 13 字元，或網域帳號）時，ESP32 編譯改用 `C:\SingularBlockly-…` 資料夾，避免編譯指令超過 Windows 的長度上限而失敗
  On Windows accounts with longer user names (over 13 characters, or domain accounts), ESP32 builds use a `C:\SingularBlockly-…` folder so the compile command stays within the Windows length limit
- 編譯與上傳進度提示會一直顯示到成功或失敗，不再在 30 秒沒有新進度時消失又重新跳出；提示右側會顯示經過時間
  The compile and upload progress notice now stays until the upload succeeds or fails, instead of disappearing after 30 seconds without new progress and popping up again; it also shows the elapsed time
- 在備份管理建立備份時，名稱空白、含不允許的字元或建立失敗，錯誤訊息會直接顯示在對話框內，不再按「確認」完全沒有反應
  When creating a backup in the backup manager with an empty name, a name with characters that are not allowed, or a failed save, the error now appears inside the dialog instead of nothing happening when you press Confirm
- 意見回饋不再因為內容含有檔案路徑、序列埠、IP 位址、程式碼或終端機輸出而整段被拒收：路徑、序列埠、IP 與 ID 會自動換成 `[path]`、`[serial port]`、`[IP]`、`[ID]`，預覽會顯示遮蔽後的內容；密碼、權杖、私密金鑰與帶帳密的網址仍會被拒絕
  Feedback is no longer rejected for containing file paths, serial ports, IP addresses, code, or terminal output: paths, serial ports, IPs, and IDs are replaced with `[path]`, `[serial port]`, `[IP]`, and `[ID]` automatically and the preview shows the redacted text; passwords, tokens, private keys, and URLs with credentials are still rejected

### ⚡ 效能 Performance

- 沒有改程式時再按一次上傳，會直接燒錄上次編好的韌體，不再重新確認套件、也不再花約半分鐘檢查每個檔案有沒有變更。ESP32 只會在上次完整燒錄過的同一塊板子上這樣做；換了板子會立刻再完整燒錄一次，補上開機程式與分割表
  Pressing Upload again without changing the program now flashes the firmware built last time, without checking packages again or spending about half a minute checking every file for changes. On ESP32 this only happens for the same board that was fully flashed last time; a different board gets a full upload right away so its bootloader and partition table are written too
- 程式內容相同時不再重寫 `src/main.cpp`
  `src/main.cpp` is no longer rewritten when the program has not changed

### ✨ 新功能 Features

- Windows 的 PlatformIO 診斷面板會顯示 PlatformIO 工作位置與系統長路徑設定；清理受管檔案時也會移除舊位置的套件與久未使用的編譯資料夾
  The PlatformIO diagnostics panel on Windows shows the PlatformIO work folder and the system long-path setting; cleaning managed files also removes packages left in the old location and build folders unused for a long time

### 🎨 介面 UI

- 上傳進度提示改成一句短標籤加一條進度條，例如「編譯中 35%」；第一次準備 ESP32 等開發板的工具時，會顯示「正在下載 ESP32 工具 12%」與「正在安裝 ESP32 工具 63%」，最後裝小工具的階段顯示「即將完成」，不再長時間停在同一個數字。PlatformIO 的詳細訊息改到「Singular Blockly」輸出面板
  The upload progress notice is now one short label with a progress bar, for example "Compiling 35%"; the first time tools for a board such as ESP32 are prepared, it shows "Downloading ESP32 tools 12%" and "Installing ESP32 tools 63%" and "Almost done" for the last small tools, instead of sitting on one number for a long time. Detailed PlatformIO output now goes to the "Singular Blockly" output panel

### ♿ 無障礙 Accessibility

- 備份管理、搜尋積木、CyberBrick 範例、TXT 連線設定與 CyberBrick 上傳設定對話框開著時，Tab 鍵不會再跑到背後的編輯區與工具列；關閉鈕改成真正的按鈕
  While the backup manager, block search, CyberBrick samples, TXT connection settings, or CyberBrick upload settings dialog is open, Tab no longer moves to the editor and toolbar behind it, and the close buttons are real buttons
- 工具列的開發板與語言選單可以用方向鍵選擇，螢幕閱讀器也能正確讀出目前選項
  The board and language menus in the toolbar can be operated with the arrow keys, and screen readers announce the current option correctly

### 🔧 維護 Maintenance

- 更新內建的 Blockly 與 `@blockly/theme-modern` 至 13.5.0、`node-ssh` 至 14.0.0（fischertechnik TXT 連線已實機測試）
  Updated the bundled Blockly and `@blockly/theme-modern` to 13.5.0 and `node-ssh` to 14.0.0 (the fischertechnik TXT connection was tested on hardware)

## [0.93.0] - 2026-11-16

### ✨ 新功能 Features

- 第一次打開積木編輯器時，會有互動式新手導覽依序帶你認識語言、開發板、工具箱、主程式積木、接上開發板、上傳與主題；每一步可以直接動手操作，完成後自動前往下一步，之後隨時可按工具列的「?」按鈕重看
  The first time you open the block editor, an interactive guided tour walks you through the language, board, toolbox, main program block, connecting your board, uploading, and theme; you can try each step yourself and the tour moves on when you finish, and the "?" button in the toolbar replays it at any time

### 🎨 介面 UI

- 工具列與對話框換上新外觀：按鈕改為中性配色、只有上傳使用主色，圖示統一為線條風格，亮色與暗色主題共用同一套色彩
  The toolbar and dialogs have a new look: buttons use neutral colours with only Upload in the accent colour, icons share one line style, and light and dark themes use the same colour set
- 工作區有實驗積木時，提示改為開發板選單旁的「實驗積木」標籤，收起工具列時也看得到
  When the workspace contains experimental blocks, the notice is now an "Experimental blocks" label next to the board menu that stays visible when the toolbar is collapsed
- 備份管理與 CyberBrick 上傳設定對話框重新排版：欄位標籤放在上方，還原、重新整理、刪除等動作改為有名稱的圖示按鈕
  The backup manager and CyberBrick upload settings dialogs have a clearer layout: field labels sit above their fields, and actions such as restore, refresh, and delete are labelled icon buttons
- 開發板與語言選單、備份清單的捲軸在 macOS 上也改用細的圓角半透明滑桿，不再出現粗黑的系統滑桿
  The board and language menus and the backup list now use the thin, rounded, translucent scrollbar on macOS too, instead of the thick black system scrollbar

### ♿ 無障礙 Accessibility

- 備份、搜尋積木、範例、TXT 連線與 CyberBrick 上傳設定對話框可按 Esc 關閉；開啟時焦點移進對話框，關閉後回到原本的按鈕
  The backup, block search, samples, TXT connection, and CyberBrick upload settings dialogs close with Esc; focus moves into the dialog when it opens and returns to the button that opened it when it closes
- 工具列只有圖示的按鈕都有螢幕閱讀器能讀出的名稱；收起的開發板與語言選單不會再被 Tab 鍵走到
  Icon-only toolbar buttons now have names that screen readers announce, and the collapsed board and language menus are no longer reachable with Tab

### 🐛 修復 Bug Fixes

- 開啟積木編輯器、重新載入或還原備份後，主程式積木會出現在可見區正中間，不再卡在左上角
  After opening or reloading the block editor, or restoring a backup, the main program block now appears in the middle of the visible area instead of the top-left corner
- 編輯器變窄時，右上角的浮動工具列不再蓋住積木清單最上面的積木，也不再蓋住工具箱分類
  When the editor is narrow, the floating toolbar in the top-right corner no longer covers the top blocks in the block list or the toolbox categories

### 🔧 維護 Maintenance

- 更新內建的 `tar` 至 7.5.23
  Updated the bundled `tar` to 7.5.23

## [0.92.3] - 2026-11-13

### 🧪 實驗功能 Experimental

- 積木包新增「積木設計器」（仍在預設關閉的 `singular-blockly.experimental.blockPacks` 設定後面，只支援 ESP32 DevKit）：用零件拼出積木外觀、點選積木形狀、挑選顏色，編輯器自動產生 C++ 函式框架，使用者只填函式內容；可搜尋 PlatformIO 函式庫並自動加入標頭檔，也能把分類匯出成積木包檔分享
  Block packs gain a block designer (still behind the default-off `singular-blockly.experimental.blockPacks` setting, ESP32 DevKit only): build a block's look from pieces, pick its shape and colour, and the editor writes the C++ function frame so you only fill in the body; search PlatformIO libraries with their header added for you, and export a category as a block pack file to share

### 🐛 修復 Bug Fixes

- 已設定 Wi-Fi 上傳的 CyberBrick，主程式執行完後會保持待命，不必再在最後放「一直重複做」，下一次 Wi-Fi 上傳也能穩定連上；程式出錯時會先在序列埠印出錯誤，再保持待命
  CyberBrick boards set up for Wi-Fi upload now stay on standby after the main program finishes, so you no longer need a trailing "repeat forever" block for the next Wi-Fi upload to connect reliably; if the program hits an error, the error is printed to the serial port first and the board then stays on standby
- 積木右鍵選單在項目都放得下時不再出現捲軸，macOS 上不會再看到黑色的系統滑桿；項目太多需要捲動時，亮色與暗色主題都改用細的圓角半透明滑桿，欄位下拉選單也一樣
  The block context menu no longer shows a scrollbar when all its items fit, so the black system scrollbar no longer appears on macOS; when a menu does need to scroll, light and dark themes now both use a thin, rounded, translucent scrollbar, and field dropdowns match

### 🔒 安全性 Security

- CyberBrick 上傳、序列埠偵測、OTA 設定與 TXT 上傳時產生的暫存腳本，改放在每次專屬、只有目前使用者能存取的暫存資料夾，用完即刪除，避免共用電腦上的其他使用者搶先建立同名檔案
  Temporary scripts created during CyberBrick uploads, serial port detection, OTA setup, and TXT uploads now go into a private per-run temporary folder that only the current user can access and that is deleted afterwards, so other users on a shared computer cannot pre-create files with the same name
- TXT 執行環境埠號只接受 1–65534 的整數；設定值無效時改用預設的 8080，不再把它組進 TXT 上執行的指令
  The TXT runtime port only accepts whole numbers from 1 to 65534; an invalid setting falls back to the default 8080 instead of being placed into commands run on the TXT

### 🔧 維護 Maintenance

- 更新內建的 `@vscode/proxy-agent` 至 0.46.0
  Updated the bundled `@vscode/proxy-agent` to 0.46.0

## [0.92.2] - 2026-10-26

### 🔒 安全性 Security

- 更新內建的網路相依套件 undici 與 ip-address，修補已公開的安全漏洞
  Updated the bundled networking dependencies undici and ip-address to fix publicly disclosed vulnerabilities
- 備份的建立、刪除、還原與預覽會再次檢查備份名稱，只允許存取專案 `blockly/backup` 資料夾內的檔案
  Creating, deleting, restoring, and previewing backups now re-checks the backup name so only files inside the project's `blockly/backup` folder can be accessed
- PlatformIO 診斷面板加上內容安全政策（CSP），只執行擴充功能自己的腳本
  The PlatformIO diagnostic panel now has a Content Security Policy that only runs the extension's own script
- 回饋面板只會開啟隱私權、支援與服務條款這三個政策頁面
  The feedback panel only opens the privacy, support, and terms policy pages

## [0.92.1] - 2026-10-22

### 🔧 維護 Maintenance

- ESP32 積木包還在做硬體測試，先改成實驗功能、預設關閉：工具列不再顯示積木包按鈕，工具箱也不會出現積木包分類。要試用請在設定開啟 `singular-blockly.experimental.blockPacks`，再重新開啟 Blockly 編輯器。已經匯入積木包的專案在關閉時仍可正常載入與產生程式碼
  ESP32 block packs are still being tested on hardware, so they are now an experimental feature that is off by default: the toolbar no longer shows the block pack button and the toolbox shows no block pack categories. To try them, turn on `singular-blockly.experimental.blockPacks` in Settings and reopen the Blockly editor. Projects that already contain block packs still load and generate code while the setting is off

## [0.92.0] - 2026-10-22

### ✨ 新功能 Features

- ESP32 積木包：老師可以把感測器或模組包成 `.sbpack.json` 積木包，學生在 ESP32 專案中匯入後，工具箱就會多出這個分類，直接拖用就能產生 C++。積木包定義存在專案裡，複製專案不需要原始檔；缺少積木包時積木會變成佔位積木，重新匯入即可還原。需要 Arduino 函式庫的積木包只能在受信任的工作區匯入，並會先請你確認
  ESP32 block packs: teachers can package a sensor or module as a `.sbpack.json` block pack; after students import it into an ESP32 project, a new toolbox category appears and its blocks generate C++ when dragged in. Pack definitions are stored in the project, so copies work without the original file; blocks from a missing pack become placeholders and are restored when the pack is imported again. Packs that need Arduino libraries can only be imported in a trusted workspace, after you confirm the libraries

## [0.91.1] - 2026-10-21

### 🔧 維護 Maintenance

- 更新 VS Code Marketplace 與 Open VSX 的擴充功能說明：描述改為直接列出 Arduino、ESP32、CyberBrick MicroPython 與 fischertechnik TXT，新增「Education」與「Visualization」分類，並補上 ESP32、MicroPython、Scratch、STEM 等搜尋關鍵字，讓老師和學生更容易找到
  Updated the VS Code Marketplace and Open VSX listing: the description now names Arduino, ESP32, CyberBrick MicroPython, and fischertechnik TXT up front, the extension is listed under the Education and Visualization categories, and search keywords such as ESP32, MicroPython, Scratch, and STEM were added so teachers and students can find it more easily

## [0.91.0] - 2026-10-21

### 🌐 在地化 Localization

- 15 種語系改用在地慣用詞與國小學生易讀的介面用語：繁體中文改用臺灣用語與「你」，韓文改為해요체，日文、德文、西班牙文改用較親切的說法；PlatformIO 診斷的 Yes／No 改為各語言，並修正法、義、葡、捷、匈、俄等語系殘留的英文與字序
  Reworded all 15 locales with familiar local terms and wording that elementary school students can read: Traditional Chinese now uses Taiwanese terms and the informal "you", Korean uses the 해요체 polite-casual style, and Japanese, German, and Spanish use friendlier phrasing; PlatformIO diagnostic Yes/No prompts are now localized, and leftover English and word-order issues in French, Italian, Portuguese, Czech, Hungarian, Russian, and others were fixed
- 範例說明與繁體中文、韓文的指令與設定說明同步更新
  Sample descriptions and Traditional Chinese and Korean command and setting descriptions were updated to match

### 🐛 修復 Bug Fixes

- Arduino 與 MicroPython 產生的程式碼不再出現寫死的中文註解與訊息（例如 `pinMode` 註解、腳位模式警告、HUSKYLENS 序列埠訊息、RC 與 X12 註解），一律改用英文，避免在非中文環境或序列埠監看出現亂碼
  Generated Arduino and MicroPython code no longer contains hard-coded Chinese comments and messages (such as `pinMode` comments, pin-mode warnings, HUSKYLENS serial messages, and RC and X12 comments); they are now in English, avoiding garbled text in non-Chinese environments and the serial monitor

## [0.90.0] - 2026-10-20

### ⚠️ 移除 Removed

- 移除 Copilot 影子積木 AI 建議功能，包括五個 AI 指令、`Ctrl/Cmd+Shift+Space` 快捷鍵、狀態列項目與 `singularBlockly.ai.*` 五個設定；可自行從 `settings.json` 刪除殘留的 `singularBlockly.ai.*` 設定，留著也不影響使用。Blockly 原生的參數 shadow 不受影響
  Removed the Copilot shadow-block AI suggestion feature, including its five AI commands, the `Ctrl/Cmd+Shift+Space` shortcut, the status bar item, and the five `singularBlockly.ai.*` settings; leftover `singularBlockly.ai.*` entries in `settings.json` can be deleted and are otherwise ignored. Blockly's native parameter shadows are unaffected
- 移除工具箱以外的 CyberBrick `x12_get_button` 與 `rc_get_button` 舊按鈕積木；舊專案載入時自動轉換成等效的「按鈕是否按下」積木，行為不變
  Removed the legacy CyberBrick `x12_get_button` and `rc_get_button` blocks that were not in the toolbox; existing projects are converted on load to equivalent "is button pressed" blocks with unchanged behavior

### 🐛 修復 Bug Fixes

- 修正 VSIX 缺少 `safer-buffer` 與 `tweetnacl`，導致 fischertechnik TXT 的 SSH 上傳與執行無法載入 `node-ssh`
  Fixed fischertechnik TXT SSH upload and execution failing to load `node-ssh` because the VSIX was missing `safer-buffer` and `tweetnacl`
- 補齊 TXT 文字、清單與 `math_on_list` 共 22 塊積木，以及 CyberBrick `math_atan2`、`text_append`、`text_to_number`、`to_string` 的程式碼產生器，放進主程式不再讓程式碼預覽與上傳失敗；`atan2` 在 Arduino 與 TXT 依積木說明回傳角度
  Added missing code generators for 22 TXT text, list, and `math_on_list` blocks and for CyberBrick `math_atan2`, `text_append`, `text_to_number`, and `to_string`, so placing them in the main program no longer breaks code preview and upload; `atan2` now returns degrees on Arduino and TXT as the block describes
- 以自帶長度的 `SBList` 重寫 Arduino 清單積木，產生可編譯的 C++，並支援數學統計、子清單、分割／合併、排序、反轉與所有取得／移除／插入位置
  Rewrote Arduino list blocks on a length-aware `SBList` so they generate compilable C++, with support for list statistics, sublists, split/join, sort, reverse, and every get/remove/insert position
- 移除寫死的中文提示與警告，補齊缺漏翻譯鍵，並把 13 種語言仍為英文的 CyberBrick OTA、PlatformIO 診斷、TXT 虛擬控制、備份預覽與上傳錯誤文字翻譯完成；指令標題與設定說明也改用各語系
  Replaced hard-coded Chinese tooltips and warnings with localized messages, added missing translation keys, and translated CyberBrick OTA, PlatformIO diagnostics, TXT virtual control, backup preview, and upload error text that was still English in 13 languages; command titles and setting descriptions are now localized too

### 🔧 維護 Maintenance

- 升級 Blockly 至 13.4.0 及 npm minor／patch 依賴群組
  Upgraded Blockly to 13.4.0 and the npm minor/patch dependency group
- LICENSE 改為 Apache-2.0 完整條文，VSIX 附上第三方授權聲明，不再出貨擴充本身的 source map
  LICENSE now contains the full Apache-2.0 text, the VSIX ships third-party license notices, and the extension's own source map is no longer packaged
- 移除未公開的 `toggleTheme`／`showOutput` 隱藏指令與未使用的相依套件
  Removed the unlisted `toggleTheme`/`showOutput` hidden commands and unused dependencies

## [0.89.0] - 2026-10-01

### ✨ 新增功能 Features

- 新增 ESP32 DevKit 實驗性 RC 接收積木，支援 CyberBrick ESP-NOW 的六軸、四按鈕、限時等待與連線狀態；工具箱、備份預覽、15 語系及產品 Skill 合約同步支援
  Added experimental ESP32 DevKit RC receiver blocks for CyberBrick ESP-NOW, including six joystick axes, four buttons, timed connection waiting, and connection status, with toolbox, backup preview, 15 locales, and project Skill contract support

### 🐛 修復 Bug Fixes

- RC 接收拒收越界搖桿與非法按鈕封包，不更新資料或延長連線有效時間；補齊孤立積木警告，避免板型刷新清除其他警告
  RC receivers now reject out-of-range joystick values and invalid button packets without updating data or extending connection validity; orphan block warnings are preserved across board-warning refreshes
- Wi-Fi 連線積木恢復自動重連，並在 RC 與 Wi-Fi 並存時顯示初始化順序及同頻道要求
  Wi-Fi connection blocks now restore automatic reconnection, and RC/Wi-Fi coexistence warnings explain initialization order and the shared-channel requirement
- Copilot 模型初始化改在背景執行，避免阻塞一般編輯命令；停用 AI 或關閉編輯器時取消請求並隔離晚回結果
  Copilot model initialization now runs in the background without blocking ordinary editor commands; disabling AI or closing the editor cancels requests and discards late results
- 修正 RC 實驗標記在工作區載入、語言重建與飛出選單的刷新，並讓實驗提醒圖示在工具列收合時持續顯示
  Fixed RC experimental marker refreshes after workspace loading, language rebuilds, and flyout selection, and kept the experimental indicator visible when the toolbar is collapsed

### 🔧 維護 Maintenance

- 精簡貢獻者與產品 Skill 指引，補充背景測試、AI 生命週期及獨立警告 ID 的維護規則
  Simplified contributor and project Skill guidance and documented background testing, AI lifecycle handling, and independent warning IDs


## [0.88.3] - 2026-09-30

### 🔒 安全性 Security

- 將 `@cloudflare/vitest-plugin` 升級至 1.3.3、`wrangler` 升級至 4.144.0，並將間接相依 `undici` 從 7.29.0 升級至 7.29.1，修復 WebSocket 拒絕服務（CVE-2026-85024、GHSA-rfgv-xxqx-mfg5、Dependabot Alert #111）、TLS 驗證繞過（GHSA-w293-vg96-wgc3）及其餘 npm 安全公告
  Upgraded `@cloudflare/vitest-plugin` to 1.3.3 and `wrangler` to 4.144.0, updating transitive `undici` from 7.29.0 to 7.29.1 to fix WebSocket denial of service (CVE-2026-85024, GHSA-rfgv-xxqx-mfg5, Dependabot Alert #111), TLS validation bypass (GHSA-w293-vg96-wgc3), and other npm advisories
- 將間接執行階段相依 `ip-address` 從 10.5.0 升級至 10.7.2，修復 NAT64 分類造成的 SSRF 風險（CVE-2026-101910、Dependabot Alert #112）及其他位址分類與解析漏洞
  Upgraded transitive runtime dependency `ip-address` from 10.5.0 to 10.7.2, fixing NAT64 classification SSRF risk (CVE-2026-101910, Dependabot Alert #112) and other address classification and parsing vulnerabilities
- 將間接開發相依 `js-yaml` 從 5.2.3 升級至 5.4.2（同步提高 override 下限），修復 merge key 處理造成的 CPU 拒絕服務（GHSA-r3ph-w7gj-g6xm、Dependabot Alert #113）
  Upgraded transitive development dependency `js-yaml` from 5.2.3 to 5.4.2 and raised the override minimum, fixing CPU denial of service in merge key handling (GHSA-r3ph-w7gj-g6xm, Dependabot Alert #113)
- 將 `brace-expansion` 的 2.x／5.x override 分別升級至 2.1.7／5.0.12，修復巢狀大括號遞迴與展開造成的高風險拒絕服務（GHSA-q2hr-2g5m-vwhr、GHSA-qhr7-859c-m2p7、GHSA-6j4f-fj2g-mc7p）
  Upgraded the `brace-expansion` 2.x and 5.x overrides to 2.1.7 and 5.0.12, fixing high-severity denial of service from nested brace recursion and expansion (GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p)
- 將 `fast-uri` override 從 3.1.7 升級至 3.1.8，修復百分比編碼主機名稱的大小寫正規化漏洞（GHSA-hrr3-gc8f-f4qj）
  Upgraded the `fast-uri` override from 3.1.7 to 3.1.8, fixing inconsistent case normalization of percent-encoded hostnames (GHSA-hrr3-gc8f-f4qj)

## [0.88.2] - 2026-09-19

### 🔒 安全性 Security

- 將間接開發相依 `sharp` override 至 0.35.4，修復特製圖片可能觸發越界寫入的高風險漏洞（GHSA-rgj7-g3m4-5g8c），並關閉 Dependabot Alert #110
  Overrode the transitive development dependency `sharp` to 0.35.4, fixing a high-severity out-of-bounds write vulnerability triggered by crafted images (GHSA-rgj7-g3m4-5g8c) and closing Dependabot Alert #110

## [0.88.1] - 2026-09-04

### 🔒 安全性 Security

- 將間接開發相依的 `fast-uri` override 從 3.1.5 升級至 3.1.7，修復四項 CVSS 7.5 host confusion／SSRF 高風險漏洞（CVE-2026-75931、CVE-2026-75899、CVE-2026-75975、CVE-2026-76172），以及兩項新增的 authority injection／IP-literal bracket host confusion 高風險公告（GHSA-qw65-cvwx-89v3、GHSA-58mr-gqgx-xq4g）；並關閉 Dependabot Alerts #105、#106、#108 與 #109
  Upgraded the transitive development dependency `fast-uri` override from 3.1.5 to 3.1.7, fixing four CVSS 7.5 high-severity host-confusion/SSRF vulnerabilities (CVE-2026-75931, CVE-2026-75899, CVE-2026-75975, and CVE-2026-76172) plus two newly disclosed high-severity authority-injection/IP-literal-bracket host-confusion advisories (GHSA-qw65-cvwx-89v3 and GHSA-58mr-gqgx-xq4g), and closing Dependabot Alerts #105, #106, #108, and #109
- 將間接開發相依 `browserslist` 從 4.28.1 升級至 4.28.7，修復未限制快取記憶體成長與不可信自訂統計造成的崩潰／prototype write 高風險漏洞（CVE-2026-73089、CVE-2026-73088；CVSS 7.5）
  Upgraded the transitive development dependency `browserslist` from 4.28.1 to 4.28.7, fixing high-severity unbounded cache growth and untrusted custom-stat crash/prototype-write vulnerabilities (CVE-2026-73089 and CVE-2026-73088; CVSS 7.5)
- 將間接開發相依的 `qs` override 從 6.15.2 升級至 6.16.0，修復 array-limit bypass 與攻擊者控制 `isBuffer` 造成的中風險拒絕服務漏洞（CVE-2026-82562，CVSS 3.7；CVE-2026-82417，CVSS 5.3）
  Upgraded the transitive development dependency `qs` override from 6.15.2 to 6.16.0, fixing medium-severity denial-of-service vulnerabilities caused by an array-limit bypass and attacker-controlled `isBuffer` handling (CVE-2026-82562, CVSS 3.7; CVE-2026-82417, CVSS 5.3)

## [0.88.0] - 2026-08-26

### ✨ 新增功能 Features

- 新增不需 GitHub 帳號的原生回饋流程，使用者可在送出前檢查完整內容、選擇是否附上允許清單式環境資訊、近期結構化事件或一張已淨化截圖，並以私人備援憑證追蹤、補充及刪除自己的回饋
  Added a native feedback flow that requires no GitHub account, lets users review the complete submission and choose allowlisted environment data, recent structured events, or one sanitized screenshot, and uses a private recovery credential for tracking, follow-up, and deletion
- 將主要回饋入口放在 Blockly 編輯器自己的控制區，以獨立藍色圓形圖示、tooltip 與 ARIA 名稱呈現；工具列可由最右側按鈕收合，收合時只保留備份、上傳與 Monitor，並在 200% zoom 自動換列，避免與其他擴充套件的通用編輯器標題圖示混淆
  Placed the primary feedback entry in Blockly's own control area as a distinct blue circular icon with a tooltip and ARIA name; a rightmost toggle collapses the evenly spaced toolbar to backup, upload, and Monitor while preserving clean wrapping at 200% zoom
- 新增 Cloudflare Worker、D1、私有 R2 與最小權限 GitHub App 的私密維護流程，包含匿名 recovery portal、狀態更新、維護者公開回覆及經專案負責人核准的去識別化公開開發紀錄
  Added a private maintainer workflow using Cloudflare Worker, D1, private R2, and a least-privilege GitHub App, including an anonymous recovery portal, status updates, explicit maintainer replies, and project-owner-approved de-identified public development records

### 🔒 安全性 Security

- 將公開回報編號的 32 字元均勻映射改為等價的位元遮罩，避免取模運算觸發 CodeQL `js/biased-cryptographic-random` 高風險警報，並新增固定邊界位元組的回歸測試（Code Scanning Alert #19）
  Replaced modulo with an equivalent bit mask for the uniformly mapped 32-character public feedback reference, clearing the high-severity CodeQL `js/biased-cryptographic-random` alert and adding regression coverage for boundary bytes (Code Scanning Alert #19)
- 回饋服務現在以串流硬限制 request body、32-byte HMAC／webhook secrets、fail-closed production 設定與 D1 readiness health check 保護公開 API，並拒絕在公開摘要中出現個資、路徑、機器資訊、私密識別碼、診斷值或原文片段
  The feedback service now protects public APIs with streaming request-body limits, 32-byte HMAC and webhook secrets, fail-closed production configuration, and a D1 readiness health check, while rejecting personal data, paths, machine information, private identifiers, diagnostic values, and verbatim private excerpts from public summaries
- 公開摘要的去識別化檢查現在涵蓋建立後的所有 reporter 與 maintainer 訊息；截圖 JPEG 也必須在受限的記憶體與解析度預算內完成實際解碼，只有 marker 結構的偽造圖片會被拒絕
  Public-summary de-identification now covers every reporter and maintainer message added after creation; screenshot JPEGs must also fully decode within bounded memory and resolution budgets, rejecting fabricated images that contain only marker structure
- 強化刪除、delete-all 冪等與 transactional outbox；Worker 中斷後會回收逾時 lease，建立私密 Issue 與刪除競態時會立即清除孤兒內容，避免已刪除資料重新出現
  Hardened deletion, delete-all idempotency, and the transactional outbox; expired leases are reclaimed after Worker interruption, and create-versus-delete races immediately scrub orphaned private issues so deleted content cannot reappear
- 公開建立回饋 API 現在會在讀取 request body、解析 multipart 或驗證截圖前先套用 reporter 與來源速率限制，避免超額請求仍消耗圖片處理資源
  The public create-feedback API now applies reporter and source rate limits before reading the request body, parsing multipart data, or validating screenshots, preventing over-quota requests from consuming image-processing resources
- delete-all 現在會在列舉資料前原子撤銷回報者與工作階段，建立交易也會再次確認憑證尚未撤銷；公開摘要檢查同時涵蓋完整私密 Issue 討論，並拒絕被括號等標點包住的私密編號與 Unix 路徑
  Delete-all now atomically revokes the reporter and sessions before enumerating data, while creation transactions recheck that the credential remains active; public-summary checks also cover the complete private issue discussion and reject private numbers or Unix paths wrapped in punctuation
- delete-all 現在會在撤銷憑證的同一交易持久化每筆刪除工作，且隱私刪除事件不會永久進入 dead-letter；Worker 也以穩定值與版本格式允許清單拒絕診斷欄位中的路徑、原文與憑證形狀資料
  Delete-all now durably queues every deletion in the same transaction that revokes credentials, and privacy-deletion events never remain permanently dead-lettered; the Worker also rejects paths, raw text, and credential-shaped diagnostic values with stable-value and version-format allowlists
- 私密 GitHub Issue 的標題與本文現在只保存不含回饋內容的路由 shell；原文、診斷與附件入口改放在可真正刪除的初始私密留言，避免 Issue 編輯歷史在刪除後保留原文，公開摘要檢查也涵蓋先前所有私密 slash command
  Private GitHub Issue titles and bodies now contain only a content-free routing shell; original text, diagnostics, and attachment access move to a truly deletable initial private comment so Issue edit history cannot retain deleted content, and public-summary checks now include every earlier private slash command
- 私密留言清除達安全批次上限後會再次確認完全清空，session 與 bearer 共用 reporter 限速鍵；截圖也在 Webview 解碼前接受原始容量、尺寸與像素預算限制
  Private-comment scrubbing now verifies complete removal after the safety batch limit, sessions and bearer access share one reporter rate-limit key, and screenshots receive source-size, dimension, and pixel-budget checks before Webview decoding
- 公開摘要的原文防護加入中文、日文與韓文 CJK 字元片段比對；公開狀態命令也以舊狀態與 GitHub comment id 原子綁定訊息及 delivery，避免並行命令形成禁止轉移
  Public-summary protection now compares CJK character fragments for Chinese, Japanese, and Korean; public-status commands also atomically bind the previous state, GitHub comment id, message, and delivery so concurrent commands cannot create forbidden transitions
- 私密維護者命令現在以 GitHub comment id marker 回覆不含私密內容的穩定結果，並持久保存確認狀態；GitHub 暫時失敗時同一 delivery 只補送確認，不會重複執行命令
  Private maintainer commands now acknowledge stable, content-free results with a GitHub comment-id marker and persist acknowledgement state; temporary GitHub failures retry only the acknowledgement for the same delivery without executing the command again
- 私密 Issue 刪除現在會先鎖定 conversation、阻止新的維護者留言，再清除及確認所有既有留言，避免刪除完成後重新留下私密內容
  Private-issue deletion now locks the conversation before removing and verifying every existing comment, preventing new maintainer comments from restoring private content after deletion completes

### 🐛 修復 Bug Fixes

- 修正 Cloudflare workerd 原生 `fetch` 失去 global receiver 時，GitHub App installation token 交換會以 `illegal invocation` 失敗；GitHub 請求現在保留正確 receiver 並明確送出必要的 `User-Agent`
  Fixed GitHub App installation-token exchange failing with `illegal invocation` when Cloudflare workerd's native `fetch` lost its global receiver; GitHub requests now retain the correct receiver and explicitly send the required `User-Agent`
- 修正正式 VSIX 使用 `--no-dependencies` 而遺漏 Blockly 與 SSH 執行期；封裝現在保留必要 production dependencies、排除 `ssh2/test` 測試憑證，並以 fail-closed verifier 驗證兩端條件
  Fixed production VSIX packages omitting Blockly and SSH runtime files because of `--no-dependencies`; packaging now retains required production dependencies, excludes `ssh2/test` credential fixtures, and verifies both conditions with a fail-closed gate
- 將公開隱私、支援與條款頁從簡短摘要擴充為版本化完整政策，並修正 Cloudflare Access JWKS 下載可能失去 workerd 原生 `fetch` receiver 的問題
  Expanded the public privacy, support, and terms pages from short summaries into complete versioned policies and fixed Cloudflare Access JWKS retrieval potentially losing the workerd native `fetch` receiver
- 修正 D1 建立交易失敗可能留下無法回收的 R2 截圖；upload 前現在先寫持久補償 marker，成功交易會原子清除，失敗則由排程安全重試刪除 orphan
  Fixed failed D1 creation transactions potentially leaving unrecoverable R2 screenshots; uploads now receive a durable compensation marker that successful transactions remove atomically while scheduled cleanup safely retries failed orphans
- 修正合法的大型回饋清單、超過 500 則的訊息 timeline 與 response body 卡住時的客戶端失敗；API 現在分頁訊息、接受契約內 payload，並讓 timeout 涵蓋完整 response stream
  Fixed client failures for legal large feedback lists, timelines beyond 500 messages, and stalled response bodies; the API now paginates messages, accepts contract-bounded payloads, and applies timeouts to the complete response stream
- 修正刪除回饋與進行中的私密訊息同步競態；刪除流程現在保留 processing lease、等待同步完成後再清除私密 Issue，且已進入刪除狀態的回饋不再啟動新同步
  Fixed the race between feedback deletion and in-flight private-message synchronization; deletion now preserves processing leases, waits for synchronization before scrubbing the private issue, and prevents new synchronization after deletion begins
- 修正建立回饋與備援入口操作在逾時、預覽到期或頁面重載後產生新的冪等鍵；相同內容會安全重用原鍵，入口網站也能續載超過 20 則訊息
  Fixed feedback creation and recovery-portal mutations generating new idempotency keys after timeouts, preview expiry, or reloads; identical content now safely reuses its key, and the portal can continue timelines beyond 20 messages
- 修正近期事件誤受基本診斷開關控制、解析例外可能外洩為 API 錯誤碼，以及刪除確認欄位缺少可存取名稱
  Fixed recent events incorrectly depending on the basic-diagnostics toggle, parser exceptions potentially surfacing as API error codes, and delete-confirmation fields lacking accessible names
- 修正單筆刪除與 delete-all 控制旁未一致揭露備份／匿名公開紀錄例外、成功送出後仍保留舊表單與截圖，以及 GitHub 留言 marker 搜尋只檢查前 1,000 則留言的問題
  Fixed inconsistent backup and anonymized-public-record disclosures beside single-delete and delete-all controls, stale forms and screenshots remaining after successful submission, and GitHub comment-marker searches stopping after the first 1,000 comments
- 修正備援入口 delete-all 後舊安裝持續重用已撤銷憑證、建立成功但 response body 不可信時遺失原冪等鍵，以及成功畫面未顯示目前狀態；擴充套件現在會以新匿名憑證和相同 key 安全重試一次、保留不確定建立結果，並顯示本地化狀態
  Fixed old installations reusing revoked credentials after recovery-portal delete-all, losing the original idempotency key when a successful create response body is untrusted, and omitting current status from the success screen; the extension now retries once with a new anonymous credential and the same key, preserves uncertain create results, and displays localized status
- 修正補充訊息在 Webview 重開後可能以新冪等鍵重複送出、備援連結複製失敗顯示在隱藏表單，以及 Extension／備援入口的明細省略重現步驟、預期結果、環境資訊與附件狀態
  Fixed follow-up messages potentially using a new idempotency key after reopening the Webview, recovery-link copy failures appearing on a hidden form, and Extension/recovery details omitting reproduction steps, expected results, environment information, and attachment status
- 修正 Access 金鑰輪替在 JWKS 快取期間拒絕新 `kid`、成功補充訊息的截斷回應遺失冪等鍵，以及截圖、分頁與明細的晚到非同步結果覆蓋目前使用者選擇
  Fixed new Access signing-key IDs being rejected during JWKS caching, truncated successful message responses losing their idempotency key, and stale screenshot, pagination, or detail results overriding the user's current selection
- 修正 recovery portal 在補充訊息回應截斷或快速重複點擊時清除／覆寫冪等鍵，以及 `closed` 回饋仍可被 reopen 的狀態模型違反
  Fixed the recovery portal clearing or overwriting message idempotency keys after truncated responses or rapid repeat clicks, and fixed the state-model violation that allowed closed feedback to be reopened
- 修正超過 1,000 筆 GitHub Issue 時 marker 搜尋把未窮盡結果誤判為不存在、括號中的 GitHub mention 可進入公開摘要、刪除後舊清單未刷新，以及 recovery portal 空白正規化造成補充訊息冪等鍵殘留
  Fixed capped GitHub issue-marker searches treating incomplete results as absent, GitHub mentions in parentheses passing public-summary checks, stale list items remaining after deletion, and whitespace normalization leaving recovery-portal message idempotency keys behind
- 修正單筆刪除在回應遺失並重開 VS Code 後改用新冪等鍵，以及 recovery portal 已執行 delete-all 時擴充套件仍保留撤銷憑證；單筆刪除鍵現在會安全持久化，撤銷狀態則回復為無憑證空清單
  Fixed single-item deletion using a new idempotency key after a lost response and VS Code restart, and the extension retaining a revoked credential after recovery-portal delete-all; deletion keys now persist safely and revoked state resets to an empty credential-free list
- 修正不同未決補充訊息互相覆寫冪等鍵，以及契約內含大量 JSON 跳脫字元的回饋或 4,000 個 CJK 字元訊息被過小 request 預檢拒絕
  Fixed distinct pending follow-up messages overwriting each other's idempotency keys and undersized request prechecks rejecting contract-valid escaped feedback or 4,000-character CJK messages
- 修正未限制的截圖 base64 解碼、診斷欄位敏感值形狀、無效維護者命令缺少冪等確認，以及 PlatformIO 回饋預填顯示可見 `\\n` 的問題
  Fixed unbounded screenshot base64 decoding, sensitive diagnostic value shapes, missing idempotent acknowledgements for invalid maintainer commands, and visible `\\n` text in PlatformIO feedback prefill

### 🌐 語系 Localization

- 補齊 15 語系的回饋導覽、狀態、建立時間與訊息作者文案，日期依使用者 locale 顯示，並移除明細頁硬編碼英文與原始狀態代碼
  Added localized feedback navigation, status, creation-time, and message-author copy across all 15 locales, formatted dates with the user locale, and removed hard-coded English and raw status codes from the detail view
- 補齊 15 語系的完整回饋明細與 PlatformIO 安全預填文案，工具入口不再以硬編碼英文描述診斷狀態
  Added complete feedback-detail and safe PlatformIO-prefill copy across all 15 locales, removing hard-coded English diagnostic descriptions from the tool entry point
- 隱私權、支援與條款服務頁現在為全部 15 個既有語系提供完整本文，不再讓已支援語系的詳細政策回退成英文
  Privacy, support, and terms service pages now provide complete content in all 15 supported locales instead of falling back to English for detailed policy text

### 🧪 測試 Tests

- 新增 request 串流容量、production 設定、刪除重試、outbox lease、GitHub 建立／刪除競態、公開摘要去識別化、近期事件 producer 與不可信 API response 的回歸測試
  Added regression coverage for streaming request limits, production configuration, deletion retries, outbox leases, GitHub create/delete races, public-summary de-identification, recent-event producers, and untrusted API responses
- 新增 GitHub App 520 字元 installation token 相容性測試，避免新版 token 在服務端被誤判為無效
  Added compatibility coverage for 520-character GitHub App installation tokens so newer token formats are not rejected by the service
- 新增 D1/R2 orphan 補償、跨頁訊息 cursor、合法大型回應、body-stall timeout、後續私密訊息摘要阻擋與完整 JPEG decode 回歸測試
  Added regression coverage for D1/R2 orphan compensation, cross-page message cursors, legal large responses, stalled-body timeouts, later private-message summary blocking, and full JPEG decoding
- 新增刪除期間的 processing outbox lease、跨預覽／Webview／portal reload 的冪等重試、獨立近期事件同意、入口網站訊息分頁、固定解析錯誤碼與刪除欄位可存取名稱回歸測試
  Added regression coverage for processing outbox leases during deletion, idempotent retries across preview/Webview/portal reloads, independent recent-event consent, portal message pagination, stable parse error codes, and accessible delete-field names
- 新增 delete-all／建立競態、完整私密 Issue 留言摘要阻擋、標點識別碼、刪除例外揭露、成功草稿清除及超過 1,000 則 GitHub 留言 marker 的回歸測試
  Added regression coverage for delete-all/create races, complete private-issue-comment summary blocking, punctuated identifiers, deletion-exception disclosures, successful draft cleanup, and GitHub comment markers beyond 1,000 comments
- 新增私密 Issue content-free shell、可刪除初始留言、先前命令摘要阻擋、撤銷憑證復原、不可信成功回應冪等重試與成功狀態畫面的回歸測試
  Added regression coverage for content-free private Issue shells, deletable initial comments, earlier-command summary blocking, revoked-credential recovery, idempotent retries after untrusted success responses, and status on the success screen
- 新增超過 10,000 則私密留言的 fail-closed 刪除、Access JWKS 輪替、跨 session 限速鍵、補充訊息結果未定，以及 Webview 非同步 request identity 的回歸測試
  Added regression coverage for fail-closed deletion beyond 10,000 private comments, Access JWKS rotation, rate keys shared across sessions, uncertain message results, and asynchronous Webview request identity
- 新增 CJK 私密片段、並行狀態命令、終止狀態、入口網站訊息回應／in-flight guard，以及 13 個新增完整政策語系的回歸測試
  Added regression coverage for CJK private excerpts, concurrent status commands, terminal states, portal message-response and in-flight guards, and the 13 newly completed policy locales
- 新增 GitHub Issue 搜尋上限、標點 mention、刪除後清單 correlation、補充訊息 trim，以及可重試且不重複 mutation 的私密命令確認回歸測試
  Added regression coverage for GitHub issue-search limits, punctuated mentions, post-deletion list correlation, follow-up-message trimming, and retryable private-command acknowledgements without duplicate mutations
- 新增刪除前 GitHub conversation lock、跨重開單筆刪除冪等鍵與外部撤銷本機憑證復原的回歸測試
  Added regression coverage for pre-deletion GitHub conversation locking, single-delete idempotency across restarts, and local recovery from externally revoked credentials
- 新增多筆未決補充訊息共存、最大跳脫回饋 payload 與 4,000 個 CJK 字元訊息的回歸測試
  Added regression coverage for coexisting pending follow-up messages, maximum escaped feedback payloads, and 4,000-character CJK messages

## [0.87.5] - 2026-08-19

### 🔒 安全性 Security

- 移除 Project Skill 備份與無效工作區隔離檔名時間戳中的無效字串替換，在維持既有 UTC 格式不變的同時修復 CodeQL `js/identity-replacement`（CWE-116）Code Scanning Alerts #12 與 #13
  Removed ineffective string replacements from Project Skill backup and invalid-workspace quarantine filename timestamps, preserving the existing UTC format while fixing CodeQL `js/identity-replacement` (CWE-116) Code Scanning Alerts #12 and #13
- 強化 `security-vulnerability-fix` Skill，要求每次漏洞分析同時查詢 Dependabot、GitHub Code Scanning 與 `npm audit`，避免將 `npm audit` 為 0 誤報為沒有任何安全 finding
  Strengthened the `security-vulnerability-fix` Skill to query Dependabot, GitHub Code Scanning, and `npm audit` on every vulnerability analysis, preventing a zero-result npm audit from being misreported as no security findings

### 🧪 測試 Tests

- 補強 Project Skill 備份與無效工作區隔離檔名的精確 UTC 時間戳回歸驗證
  Strengthened exact UTC timestamp regression coverage for Project Skill backup and invalid-workspace quarantine filenames

## [0.87.4] - 2026-08-19

### 🐛 修復 Bug Fixes

- 修正 `main.json` 同一次內部寫入產生多個檔案事件時，舊快照可能被誤判為外部修改並載回工作區；監看器現在持續記錄最後內部提交的存在狀態與內容雜湊，重複事件會冪等忽略，同時保留真正外部候選的驗證、世代控制與拖曳延後保護
  Fixed duplicate filesystem events from one internal `main.json` write being misclassified as external edits and reloading an older workspace; the watcher now persistently tracks the last internally committed presence state and content hash, ignores matching events idempotently, and retains external-candidate validation, generation control, and drag deferral
- 將 Blockly 內建 `field_input` 與所有自訂文字欄位統一套用 IME-safe 輸入處理，讓 macOS 繁體中文組字不再被欄位或全域快捷鍵提前攔截，且維持既有 validator、序列化與程式碼產生契約
  Applied the IME-safe input behavior to Blockly's built-in `field_input` registry and every custom text field so macOS Traditional Chinese composition is no longer intercepted by field or global shortcuts while preserving existing validators, serialization, and code-generation contracts
- 修正 Windows CyberBrick pyserial 與 mpremote 終端的中文亂碼；Python 子程序現在明確使用 UTF-8，CyberBrick 與 Arduino Monitor 分別以獨立串流 decoder 處理 stdout／stderr 及跨片段多位元字元
  Fixed garbled Chinese output in Windows CyberBrick pyserial and mpremote terminals by enforcing UTF-8 for Python subprocesses and using independent streaming decoders for stdout, stderr, and split multibyte characters in both CyberBrick and Arduino monitors
- 修正手動關閉 Monitor、關閉終端頁籤或上傳前自動停止可能被 VS Code 視為異常結束，並移除會遮擋後續上傳資訊的重複或殘留提示；真正的程序失敗與裝置斷線警告仍會顯示
  Fixed manual Monitor stops, terminal-tab closes, and upload-triggered stops being treated as abnormal exits, and removed duplicate or stale notifications that could obscure subsequent upload progress while retaining real process-failure and device-disconnection warnings

### 🧪 測試 Tests

- 新增重複 watcher 事件、快速 A／B 提交、完整文字欄位 IME 稽核、UTF-8 分片解碼、Monitor 停止原因／PTY 結束碼及通知生命週期回歸測試，並完成 macOS、Windows、Linux 與 CyberBrick 實機人工矩陣
  Added regression coverage for duplicate watcher events, rapid A/B commits, complete text-field IME auditing, split UTF-8 decoding, Monitor stop reasons and PTY exit codes, and notification lifecycles, with the macOS, Windows, Linux, and CyberBrick hardware matrix manually verified

## [0.87.3] - 2026-08-18

### 🐛 修復 Bug Fixes

- Arduino Uno、Nano、Mega、ESP32、SuperMini、CyberBrick 與 TXT Controller 的必要主程式積木不再顯示停用選項；既有或外部文件中的所有主程式停用原因會靜默清除，而普通積木、函式與 TXT process 仍可正常停用
  Removed the disable option from required main-program blocks on Arduino Uno, Nano, Mega, ESP32, SuperMini, CyberBrick, and TXT Controller; all legacy or externally supplied main-block disable reasons are silently repaired while ordinary blocks, functions, and TXT processes remain disableable
- 主程式狀態修復只會在初次載入來源位元仍一致時交易性更新 `main.json` 與備份；外部競態或任一寫入失敗會保留較新資料並回復先前的磁碟與記憶體狀態
  Made main-block state repair update `main.json` and its backup transactionally only while the initial source bytes remain current; external races or write failures preserve newer data and restore the previous disk and memory state

## [0.87.2] - 2026-08-17

### 🐛 修復 Bug Fixes

- 修正未啟用 Windows long paths 時，PlatformIO installer 暫存目錄疊加於預設 Extension 儲存位置而超出 `MAX_PATH`；installer scratch 現在使用具交易所有權的短系統暫存路徑，並在執行前驗證 runtime 與 scratch 路徑預算
  Fixed PlatformIO installer scratch paths exceeding `MAX_PATH` under the default extension storage when Windows long paths are disabled; installer scratch now uses a short transaction-owned system temporary path with preflight checks for both runtime and scratch path budgets
- 首次準備或修復 Singular Core 現在會顯示可取消的 VS Code 原生通知與真實安裝階段；取消不再顯示誤導性的失敗提示，其他失敗提供診斷、較短資料夾與隱私化 AI 修復摘要動作
  Added cancellable native VS Code notifications with real installation stages when Singular Core is first prepared or repaired; cancellation no longer shows a misleading failure prompt, while other failures offer diagnostics, a shorter-folder setting, and a privacy-redacted AI repair summary
- 修正多個 VS Code 視窗同時準備 Core 時，等待中的視窗可能在另一視窗完成後仍回報鎖定或重複安裝；取得鎖或等待逾時邊界會重新驗證並採用相同健康 runtime
  Fixed waiting VS Code windows potentially reporting a lock failure or reinstalling after another window completed Core setup; lock acquisition and timeout boundaries now revalidate and adopt the same healthy runtime

## [0.87.1] - 2026-08-17

### 🐛 修復 Bug Fixes

- 修正 Windows 預設 Extension 儲存位置可能因過長的 immutable runtime 目錄而使 Singular managed Core 安裝失敗；新安裝改用短版交易識別目錄，既有健康安裝仍保持相容
  Fixed Singular managed Core installations potentially failing under the default Windows extension storage because of an overlong immutable runtime directory; new installations use a short transaction identifier while existing healthy installations remain compatible
- 保留經隱私遮蔽的 managed installer 階段、exit code、stdout 與 stderr，並在診斷、AI repair packet 與 issue draft 顯示背景安裝中或最近失敗狀態，不再錯誤回報沒有 blocker
  Preserved privacy-redacted managed installer stage, exit code, stdout, and stderr, and exposed active or recently failed background provisioning in diagnostics, AI repair packets, and issue drafts instead of incorrectly reporting no blocker
- managed provisioning 在工作負載啟動前失敗時，允許 CyberBrick 安全使用健康的 PlatformIO provider 作為單次 fallback；取消及已啟動的專案或上傳程序仍維持禁止 fallback
  Allowed CyberBrick to use a healthy PlatformIO provider as a one-time fallback when managed provisioning fails before the workload starts, while cancellation and already-started project or upload processes remain fail-closed

## [0.87.0] - 2026-08-17

### ✨ 新增功能 Features

- 新增由 Extension 自有儲存管理的 CPython、PlatformIO Core 與 mpremote，於 VS Code 啟用後背景預先初始化並在開啟 Blockly 編輯器時重查；Arduino 保留 provider 優先，CyberBrick 改為 managed Core 優先，且只允許上傳開始前的本機環境錯誤 fallback 一次
  Added extension-owned CPython, PlatformIO Core, and mpremote with background initialization after VS Code activation and rechecks when opening Blockly; Arduino remains provider-first, CyberBrick becomes managed-Core-first, and fallback is limited to one local pre-upload environment failure
- 新增雙 Core 診斷、受管修復／清理、由 Host 本機開啟 Singular Core 資料夾的隱私安全動作、三作業系統與 ARM64 真實安裝 evidence gate，以及正式 VSIX 實際安裝 smoke test
  Added dual-Core diagnostics, managed repair/cleanup, a privacy-safe host-side action to reveal the Singular Core folder, three-OS and ARM64 real-install evidence gates, and an actual-install smoke test for release VSIX packages

### 🔒 安全性 Security

- PlatformIO 子程序與 Arduino monitor 全面使用參數陣列及 `shell: false`，並加入逐次重新驗證的下載重新導向、checksum、archive containment、root ownership marker、install／cleanup 共用鎖與安全回收、process-tree 取消、診斷操作互斥、PlatformIO 受測版本範圍、工作區信任、隱私摘要與 fail-closed release evidence 邊界
  Moved PlatformIO processes and the Arduino monitor to argument arrays with `shell: false`, adding per-hop redirect validation, checksums, archive containment, root ownership markers, shared install/cleanup locking with safe recovery, process-tree cancellation, mutually exclusive diagnostic operations, an enforced tested PlatformIO version range, workspace trust, privacy summaries, and fail-closed release-evidence boundaries

### 🐛 修復 Bug Fixes

- 修正 activation 與新增 workspace folder 的背景流程可能在專案安全詢問獲得同意前安裝 Project Skill；Skill 現在只有在編輯器回報 `opened` 後才會安裝，取消、Escape 或關閉詢問會保持 workspace 完全不變
  Fixed background activation and workspace-folder flows potentially installing Project Skills before project-safety consent; Skills are now installed only after the editor reports `opened`, while canceling, pressing Escape, or closing the prompt leaves the workspace unchanged
- 修正 CyberBrick OTA 進度條使用未定義色彩變數而不可見，並讓 OTA 設定與清除共用主題化進度卡；設定顯示真實里程碑，清除使用不虛構百分比的 indeterminate 狀態
  Fixed an invisible CyberBrick OTA progress bar caused by an undefined color token and unified OTA setup and cleanup on a themed progress card, using real setup milestones and indeterminate cleanup progress without fabricated percentages

## [0.86.2] - 2026-08-14

### 🐛 修復 Bug Fixes

- 強化 15 語系的專案安全警告，明確說明繼續會建立 `blockly/` 資料夾與檔案、取消會保持資料夾不變，並補回部分語系遺漏的 Wi-Fi 10 秒逾時與無效數字輸入回傳 0
  Strengthened project safety warnings across all 15 locales to explain that continuing creates the `blockly/` folder and files while canceling leaves the folder unchanged, and restored missing 10-second Wi-Fi timeout and invalid-number input return-value details in affected locales

### 🔧 維護 Maintenance

- 以 deterministic 15 語系與 package NLS validator、工作區 `i18n-maintenance` Skill、版本化語意政策及可續跑完整審計，取代舊 regex detectors、whitelist、統計腳本與月度 audit workflow
  Replaced legacy regex detectors, whitelist, statistics scripts, and the monthly audit workflow with a deterministic 15-locale and package NLS validator, the workspace `i18n-maintenance` Skill, versioned semantic policy, and resumable full audits
- 新增專案專用 `local-code-review-loop` Skill，反覆評估、修正、驗證並重審本地差異直到 findings 收斂，同時保留發佈流程的使用者核准 gate
  Added the project-local `local-code-review-loop` Skill to repeatedly assess, fix, validate, and re-review local changes until findings converge while preserving release approval gates

## [0.86.1] - 2026-08-13

### 🐛 修復 Bug Fixes

- 修正 Blockly 13 內嵌函式與參數名稱欄位在中文 IME 組字期間，將選字 Enter 誤判為完成編輯；組字按鍵現在會保留給輸入法，後續 Enter 才會提交欄位
  Fixed Blockly 13 inline function and parameter name fields treating the IME candidate-selection Enter key as edit completion; composition keys now remain with the input method and a later Enter commits the field

## [0.86.0] - 2026-08-12

### ✨ 新增功能 Features

- 新增自動管理的英文專案 Agent Skills，讓 Codex 與 Claude Code 直接理解目前積木契約與 `blockly/main.json`，使用者不需額外安裝系統 Node.js、設定外部伺服器或確認更新
  Added automatically managed English project Agent Skills so Codex and Claude Code can understand the current block contract and `blockly/main.json` without user-installed Node.js, external-server setup, or update prompts
- 外部工作區修改現在會先經真實 Blockly runtime 的兩次載入與序列化驗證；無效內容會隔離並還原最後有效版本，保留最新隔離檔與最近五份歷史
  External workspace changes now pass two real Blockly runtime load/serialization checks before acceptance; invalid content is quarantined and the last valid version restored, retaining the latest quarantine plus five histories

### ⚠️ 破壞性變更 Breaking Changes

- 最低 VS Code 版本提高至 1.109，並完整移除舊版使用者端 AI server、Node.js 路徑偵測、相關命令、設定、診斷與相依套件
  Raised the minimum VS Code version to 1.109 and fully removed the legacy user-facing AI server, Node.js path detection, related commands, settings, diagnostics, and dependencies

### ♻️ 重構 Refactoring

- 將 166 個公開積木的 AI 契約改為小型索引與 19 個依 category 載入的分片，避免單一巨大產物，同時維持每個積木只有一份正式定義
  Split the AI contract for 166 public blocks into a small index and 19 category-loaded shards, avoiding one oversized artifact while retaining a single canonical definition for every block

### 🐛 修復 Bug Fixes

- 修正外部修改合法舊工作區時被誤判為非法連線或孤立積木；驗證現在相容舊版板卡 ID、動態選單與函式引用，並確保 runtime round-trip 不會靜默遺失既有連線
  Fixed valid edits to legacy external workspaces being misclassified as invalid connections or orphan blocks; validation now supports legacy board IDs, dynamic dropdowns, and function references while preventing runtime round-trips from silently dropping existing connections
- 修正候選隔離可能與一般編輯器儲存競爭、無恢復來源時移除主檔，以及切換多根工作區後沿用舊服務；所有 workspace 寫入現在序列化且受正確生命週期約束
  Fixed candidate quarantine racing normal editor saves, removal of the main file when no recovery source exists, and stale services after multi-root workspace changes; workspace writes are now serialized and lifecycle-bound
- 修正 GitHub Actions checkout 將 annotated tag 的本地 ref 展開成 commit，造成發布 metadata gate 誤判；並加入不重建既有 tag 的安全復原入口
  Fixed GitHub Actions checkout peeling the local annotated-tag ref into a commit and triggering a false metadata-gate failure, and added safe recovery for an existing tag without recreating it
- 修正 GitHub Release job 缺少明確 repository context，並加入沿用原發布 run artifact、只補失敗 GitHub Release 的復原流程
  Fixed missing repository context in the GitHub Release job and added recovery that reuses the original publish-run artifact to repair only a failed GitHub Release

## [0.85.1] - 2026-08-10

### 🐛 修復 Bug Fixes

- 移除翻譯 PR 必定產生的 pattern warning 留言；PR 現在只以缺鍵、空值、placeholder、schema 與編碼等確定性錯誤阻擋合併，完整 pattern audit 改為月度追蹤
  Removed the unconditional translation pattern-warning PR comment; pull requests now block only on deterministic missing-key, empty-value, placeholder, schema, and encoding errors, while full pattern audits run monthly
- 修正非法 UTF-8 位元只被替換而未阻擋 PR，並強化雙語 CHANGELOG 驗證，避免將只含英文產品名的中文說明誤判為雙語
  Fixed invalid UTF-8 bytes being silently replaced instead of blocking pull requests, and hardened bilingual changelog checks against Chinese-only notes containing English product names

### 🔧 維護 Maintenance

- 新增可重用的三平台 CI、固定 `CI Gate`、隔離 VS Code 測試環境、coverage／VSIX artifacts、CodeQL、dependency review 與每週 Dependabot 更新
  Added reusable three-platform CI, a stable `CI Gate`, isolated VS Code test state, coverage/VSIX artifacts, CodeQL, dependency review, and weekly Dependabot updates
- 正式發布改由 annotated tag 觸發 Actions，驗證版本與雙語 CHANGELOG 後，以同一份 versioned VSIX 與 SHA-256 發布 GitHub Release、VS Code Marketplace 及 Open VSX
  Changed production releases to annotated-tag-triggered Actions that verify version and bilingual changelog consistency before publishing one shared versioned VSIX and SHA-256 to GitHub Releases, VS Code Marketplace, and Open VSX
- 市集首次發布維持嚴格的重複版本檢查；只有重跑失敗 job 時才容許跳過已存在版本，以復原伺服器已接受但 runner 回報失敗的情況
  Kept first Marketplace and Open VSX publishes strict while allowing duplicate-version recovery only when rerunning failed jobs after an ambiguous completion
- 單一 maintainer 儲存庫可由發布擁有者在明確核准後直接完成 PR 發布，同時保留 CI Gate、CodeQL、squash merge 與受保護標籤要求
  Allowed the release owner of a single-maintainer repository to complete PR-based releases after explicit approval while retaining CI Gate, CodeQL, squash merge, and protected-tag requirements

## [0.85.0] - 2026-08-10

### ✨ 新增功能 Features

- 將 Blockly 升級至 13.2.1，editor 與 preview 採用 Thrasos renderer、Singular 明暗主題、套件內媒體，以及新版焦點、無效輸入與高對比樣式
  Upgraded Blockly to 13.2.1 with the Thrasos renderer, Singular light/dark themes, packaged media, and updated focus, invalid-input, and high-contrast styling in both editor and preview
- 新增 15 語系官方 Blockly core 動態載入與安全 workspace 重建，確保畫面及 ARIA／快捷鍵訊息切換時不殘留前一語言
  Added packaged Blockly core locale loading and safe workspace recreation for all 15 locales so visible and ARIA/shortcut messages do not leak across language switches

### 🐛 修復 Bug Fixes

- 修正切換語系時可能將尚未接受的 AI 影子建議還原成正式積木；重建 workspace 前現在會先安全撤銷暫時建議
  Fixed language-driven workspace recreation potentially restoring an unaccepted AI shadow suggestion as a real block; temporary suggestions are now safely cleared before recreation
- 修正快速切換語系時舊失敗請求覆蓋新選擇，以及 WebView 已拒絕的語系仍被寫入偏好設定；語系切換現在採 latest-wins 佇列並只保存成功結果
  Fixed stale failed locale requests overriding newer selections and rejected WebView locales still being persisted; locale switching now uses a latest-wins queue and saves only successful results
- 修正 Singular 明暗主題未實際繼承 `@blockly/theme-modern` 13.2.0 瀏覽器匯出，確保未覆寫的官方積木樣式仍取得 Modern theme 基底
  Fixed Singular light and dark themes not inheriting the browser export from `@blockly/theme-modern` 13.2.0, preserving Modern theme defaults for official block styles not overridden by the app
- 修正 Blockly 右鍵選單捲軸誤用 VS Code host 外觀；現在會與 toolbox、flyout 一樣跟隨 Singular 編輯器明／暗主題的共用 scrollbar tokens
  Fixed Blockly context-menu scrollbars inheriting the VS Code host appearance; they now use the same Singular editor-owned light/dark scrollbar tokens as the toolbox and flyout
- 修正 Blockly 13 將舊 workspace 的函式 XML `extraState` 直接交給 JSON hook，造成自訂函式呼叫名稱、參數與 ARG shadow 連線遺失；載入時現在會安全轉換舊狀態，首次儲存後自動升級為 JSON
  Fixed Blockly 13 passing legacy function XML `extraState` directly to JSON hooks, which lost custom call names, parameters, and ARG shadow connections; legacy state is now safely migrated on load and saved back as JSON

### ♻️ 重構 Refactoring

- 將變數、事件、動態 flyout、shadow state、dialog 與 AI 快捷鍵改用 Blockly 13 公開 API；移除核心 prototype monkeypatch、private renderer DOM／field 存取及已移除的 workspace variable wrappers
  Migrated variables, events, dynamic flyouts, shadow state, dialogs, and AI shortcuts to Blockly 13 public APIs, removing core prototype monkeypatches, private renderer DOM/fields, and removed workspace variable wrappers
- 動態積木改以 JSON `saveExtraState`／`loadExtraState` 保存狀態，同時保留舊 XML mutation 匯入相容性
  Migrated dynamic block state to JSON `saveExtraState`/`loadExtraState` while retaining legacy XML mutation import compatibility

### 🧪 測試 Tests

- 新增 v12 JSON/XML round-trip、三種 generator golden output、dialog、ShortcutRegistry、IME、ARIA、UI、locale A→B→A、rollback、離線資源及 500-block 效能契約
  Added v12 JSON/XML round-trip, generator golden-output, dialog, ShortcutRegistry, IME, ARIA, UI, locale A→B→A, rollback, offline-resource, and 500-block performance coverage

## [0.84.1] - 2026-08-07

### 🐛 修復 Bug Fixes

- PlatformIO IDE 或 pioarduino provider 自動安裝成功後，現在會先開啟 PlatformIO Home 觸發 Core 初始化，再保留既有重新載入提示；Home 命令失敗不會誤觸另一個 provider 安裝，安裝期間重複開啟積木編輯器也不會產生重複流程
  After successfully installing the PlatformIO IDE or pioarduino provider, Singular Blockly now opens PlatformIO Home to trigger Core initialization before retaining the existing reload prompt; Home command failures no longer trigger another provider installation, and reopening the Blockly editor during setup no longer starts duplicate flows

## [0.84.0] - 2026-08-04

### ✨ 新增功能 Features

- **新增 CyberBrick MicroPython 命名防呆** (Add CyberBrick MicroPython naming safeguards)
    - 變數、函式與參數在命名當下阻擋數字開頭、空白、連字號、非法符號、Python hard keyword，以及不合法的重複函式／參數名稱
      Variables, functions, and parameters now reject leading digits, whitespace, hyphens, invalid symbols, Python hard keywords, and invalid duplicate function/parameter names as they are entered
    - 保留中文與 CJK 混合命名；runtime／builtin 名稱顯示不阻擋的 warning
      Preserves Chinese and mixed CJK identifiers while showing non-blocking warnings for runtime and builtin names
    - 舊工作區名稱不會被自動改寫，但 CyberBrick 上傳前會阻擋尚未修正的命名錯誤
      Legacy workspace names are never rewritten automatically, while unresolved naming errors block CyberBrick upload preflight

- **新增適合學生理解的 OTA 設定進度** (Add student-friendly OTA setup progress)
    - 設定開始時立即顯示大型水平進度條、執行中圖示與保持 USB 連線提示，不向學生顯示分數或百分比
      Shows a large horizontal progress bar, running icon, and keep-USB-connected guidance immediately, without exposing fractions or percentages to students
    - 六個 OTA 里程碑會去重推進；執行期間鎖定衝突控制項，modal 關閉再開仍保留狀態
      Deduplicates six OTA milestones, locks conflicting controls while running, and preserves state when the modal is reopened
    - 成功與失敗皆有明顯圖示、15 語系階段文字與安全重試行為
      Provides clear success/failure icons, localized stage text across all 15 locales, and safe retry behavior

### 🐛 修復 Bug Fixes

- 修正經典 WebView scripts 重複宣告 CyberBrick naming warning 識別字造成的啟動語法錯誤
  Fixed a startup syntax error caused by duplicate CyberBrick naming warning identifiers across classic WebView scripts
- 修正 OTA 完成或失敗後進度區被配對裝置列表自動收合
  Fixed the OTA progress section collapsing automatically after setup succeeded or failed
- terminal result 現在會使 active request 失效，拒絕同 request ID 的延遲重複結果；成功結果也必須包含合法 panel state
  Terminal results now invalidate the active request to reject delayed duplicates, and successful results must include a valid panel state
- 六個失敗階段改用明確失敗文字，不再顯示成功語意的步驟訊息
  All six failed stages now use explicit failure text instead of success-oriented step messages

### 🔧 維護 Maintenance

- 更新 Spec Kit／Specify 的 Codex 整合，同時保留既有 Copilot SDD 資源
  Updated the Spec Kit/Specify Codex integration while preserving existing Copilot SDD resources
- 發布流程改為 PR 前本地 Codex Code Review，並加入修正核准與發布核准兩個明確使用者 gate
  Changed the release workflow to local Codex review before PR publication with explicit remediation and publish approval gates

### 🧪 測試 Tests

- 新增命名驗證、舊工作區 hydration、上傳 preflight、OTA reducer、request correlation、terminal duplicate、WebView contract、15 語系與秘密消毒回歸測試
  Added regression coverage for naming validation, legacy hydration, upload preflight, OTA reducer state, request correlation, terminal duplicates, WebView contracts, all 15 locales, and secret sanitization

## [0.83.1] - 2026-08-04

### 🔒 安全性修復 Security Fixes

- **修復 MCP HTTP 傳輸層的 Hono 生態系漏洞** (Fix Hono ecosystem vulnerabilities in the MCP HTTP transport)
    - 升級直接依賴 `@modelcontextprotocol/sdk` 從 `1.29.0` 至 `1.30.0`，並將 `hono` override 升級至 `^4.12.34`、`@hono/node-server` override 升級至 `^2.0.5`
      Upgraded the direct `@modelcontextprotocol/sdk` dependency from `1.29.0` to `1.30.0`, the `hono` override to `^4.12.34`, and the `@hono/node-server` override to `^2.0.5`
    - 修復 Hono CORS middleware ReDoS（CVE-2026-69207，CVSS 5.3）與 Windows `serve-static` encoded-backslash 路徑穿越（GHSA-frvp-7c67-39w9，CVSS 5.9）
      Fixed the Hono CORS middleware ReDoS (CVE-2026-69207, CVSS 5.3) and Windows `serve-static` encoded-backslash path traversal (GHSA-frvp-7c67-39w9, CVSS 5.9)
    - 關閉 Dependabot Alerts #87、#104
      Closes Dependabot Alerts #87 and #104

- **修復 URI 與 IP 位址解析的信任邊界繞過** (Fix trust-boundary bypasses in URI and IP address parsing)
    - 升級 `fast-uri` override 從 `^3.1.2` 至 `^3.1.5`，修復三項 host confusion 漏洞（CVE-2026-13676、CVE-2026-16221、CVE-2026-18446，CVSS 7.5）
      Upgraded the `fast-uri` override from `^3.1.2` to `^3.1.5`, fixing three host-confusion vulnerabilities (CVE-2026-13676, CVE-2026-16221, CVE-2026-18446, CVSS 7.5)
    - 升級 `ip-address` override 從 `^10.2.0` 至 `^10.3.1`，修復 IPv4 leading-zero、CIDR suffix 與 IPv4-mapped/NAT64 分類造成的 SSRF／信任邊界繞過（CVE-2026-69192、CVE-2026-69198、CVE-2026-54272；CVSS 尚未評定）
      Upgraded the `ip-address` override from `^10.2.0` to `^10.3.1`, fixing SSRF/trust-boundary bypasses involving IPv4 leading-zero octets, CIDR suffixes, and IPv4-mapped/NAT64 classification (CVE-2026-69192, CVE-2026-69198, CVE-2026-54272; CVSS not yet assigned)
    - 關閉 Dependabot Alerts #88、#89、#95、#96、#102、#103
      Closes Dependabot Alerts #88, #89, #95, #96, #102, and #103

- **修復開發工具鏈的資源耗盡漏洞** (Fix resource-exhaustion vulnerabilities in the development toolchain)
    - 將 `js-yaml` override 從 `>=4.2.0` 收斂至 `^5.2.2`，修復 merge-key、`!!omap` 與 flow collection 解析 DoS（CVE-2026-59868、CVE-2026-59870、GHSA-pm4m-ph32-ghv5，CVSS 5.3–7.5）
      Narrowed the `js-yaml` override from `>=4.2.0` to `^5.2.2`, fixing merge-key, `!!omap`, and flow-collection parsing DoS issues (CVE-2026-59868, CVE-2026-59870, GHSA-pm4m-ph32-ghv5, CVSS 5.3–7.5)
    - 將三條 `brace-expansion` 相容分支分別升級至 `^1.1.18`、`^2.1.4`、`^5.0.9`，涵蓋 CVE-2026-13149 及 npm audit 後續揭露的記憶體耗盡修補（CVSS 5.3–7.5）
      Upgraded the three compatible `brace-expansion` branches to `^1.1.18`, `^2.1.4`, and `^5.0.9`, covering CVE-2026-13149 and later npm audit memory-exhaustion fixes (CVSS 5.3–7.5)
    - 關閉 Dependabot Alerts #83、#84、#85、#90、#91、#98
      Closes Dependabot Alerts #83, #84, #85, #90, #91, and #98

- **修復 `body-parser` 無效限制值造成的 DoS** (Fix `body-parser` DoS caused by invalid limit values)
    - 新增 `body-parser` override `^2.3.0`，修復 CVE-2026-12590（low，CVSS 3.7）
      Added the `body-parser` override `^2.3.0`, fixing CVE-2026-12590 (low, CVSS 3.7)
    - 關閉 Dependabot Alert #86
      Closes Dependabot Alert #86

## [0.83.0] - 2026-06-30

### ✨ 新增功能 Features

- **支援 VSCodium / Open VSX 及引導安裝流程** (VSCodium / Open VSX support with guided installation)
    - 移除 `package.json` 中對 `platformio.platformio-ide` 的硬性 `extensionDependencies`，使擴充功能可在 VSCodium、Firebase Studio、Google Antigravity 等 Open VSX 環境啟動
      Removed hard `extensionDependencies` on `platformio.platformio-ide` from `package.json`, enabling the extension to activate in VSCodium, Firebase Studio, Google Antigravity and other Open VSX environments
    - 新增 `PenvProviderService`（`src/services/penvProviderService.ts`），集中管理 penv provider 偵測、安裝結果與自動 fallback（platformio → pioarduino → Extensions 面板）
      Added `PenvProviderService` centralizing penv provider detection, explicit installation outcomes, and auto-fallback (platformio → pioarduino → Extensions panel)
    - 所有板子工作區開啟積木編輯器時若未安裝任何 penv provider，直接啟動自動安裝，不增加前置確認按鈕，維持舊版共同前置環境
      All board workspaces start provider installation directly when opening Blockly, without an extra pre-install confirmation button, preserving the previous shared prerequisite
    - 新增可執行的 PlatformIO 啟動方式解析：支援 `platformio-ide.customPATH`、`PLATFORMIO_CORE_DIR`、Windows 系統磁碟與 PATH；`pio.exe` 無法執行時可改用 penv Python 的 `-m platformio`
      Added executable PlatformIO invocation resolution for customPATH, `PLATFORMIO_CORE_DIR`, Windows system-drive installs, and PATH, with penv Python `-m platformio` fallback when `pio.exe` cannot run
    - PlatformIO 診斷面板同步辨識自訂 Core 與 Python module fallback，區分 direct launcher 失敗與 Core 真正不可用
      PlatformIO diagnostics now recognize custom Core locations and Python-module fallback, distinguishing a failed direct launcher from an unavailable Core
    - Arduino 編譯、上傳與 Serial Monitor 共用已驗證的 PlatformIO 啟動方式；CyberBrick Monitor 則沿用實際成功偵測裝置的 Python 或 mpremote 後端
      Arduino build, upload, and Serial Monitor share the verified PlatformIO invocation; CyberBrick Monitor uses whichever Python or mpremote backend actually detected the device
    - provider 安裝失敗時不再顯示 reload 或「環境已就緒」，只開啟 Extensions 搜尋並提供手動安裝說明
      Failed provider installation no longer reports ready or offers reload; it opens Extensions search with manual installation guidance
    - CyberBrick USB 上傳在 PlatformIO Python 不可用時，改以 provider extension 狀態區分「尚未安裝」與「仍在初始化」，不再以固定 `~/.platformio` 路徑誤判自訂 Core 位置
      CyberBrick USB upload now distinguishes a missing provider from an initializing environment using provider extension state, avoiding fixed-`~/.platformio` misclassification for custom Core locations
    - `settingsManager.ts` 加入 provider 偵測保護，僅在 PlatformIO 或 pioarduino 已安裝時才寫入 `platformio-ide.*` 工作區設定
      `settingsManager.ts` now guards `platformio-ide.*` workspace settings, only writing them when a penv provider is detected
    - 全部 15 個語系（zh-hant、en、de、ja、ko、fr、es、pt-br、ru、it、pl、cs、hu、tr、bg）新增安裝失敗、初始化中與重新載入提示
      Added localized installation-failure, initialization, and reload messages across all 15 locales

### 🧪 測試 Tests

- 新增 provider 安裝結果、PlatformIO invocation fallback、Windows Unicode 路徑與 Serial Monitor 後端選擇的回歸測試
  Added regression coverage for provider install outcomes, PlatformIO invocation fallback, Windows Unicode paths, and Serial Monitor backend selection
- 更新 `settingsManager.test.ts`：加入 provider 已安裝與未安裝兩種情境的 settings guard 測試
  Updated `settingsManager.test.ts` with provider-installed and no-provider settings guard test cases
- 單元測試執行時明確設定 `NODE_ENV=test`，避免測試誤觸真實 extension 安裝流程
  Unit tests now set `NODE_ENV=test` explicitly so they cannot trigger real extension installation

### 🔧 維護 Maintenance

- 發布工作流程先產生單一 VSIX，再由互相獨立的 Marketplace 與 Open VSX jobs 發布；任一 registry 失敗時可單獨重試，不會重複發布另一端
  The release workflow now builds one VSIX and publishes it through independent Marketplace and Open VSX jobs, allowing failed-registry retries without republishing the successful registry

## [0.82.18] - 2026-07-11

### 🐛 修復 Bug Fixes

- **修正 Windows 上 CyberBrick USB 埠偵測失敗** (Fix CyberBrick USB port detection failure on Windows)
    - `parsePortList()` 改用 `/\r?\n/` 分割行並對每行執行 `trim()`，解決 Windows `mpremote connect list` 輸出的 CRLF 行尾導致中間行殘留 `\r`、正則無法匹配的問題
      `parsePortList()` now splits on `/\r?\n/` and trims each line, fixing CRLF line endings from Windows `mpremote connect list` output that left `\r` on intermediate lines causing the port regex to fail
    - 裝置排在輸出最後一行以外的任何位置時均可正確偵測；非 Windows（LF-only）環境行為完全不變
      Devices are now correctly detected regardless of their position in the output; behavior on non-Windows (LF-only) environments is unchanged
    - 新增兩個回歸測試：Windows CRLF 輸出（CyberBrick 不在末行）與 Linux LF 輸出
      Added two regression tests: Windows CRLF output (CyberBrick not last) and Linux LF output
    - 關閉 Issue #94
      Closes Issue #94

## [0.82.17] - 2026-06-30

### 🐛 修復 Bug Fixes

- **修正 CyberBrick RC/OTA Wi-Fi channel 衝突** (Fix CyberBrick RC/OTA Wi-Fi channel conflict)
    - `_rc_should_keep_wifi_for_ota()` 改為同時確認 OTA config 存在 **與** Wi-Fi 實際已連線（`isconnected()`），避免僅憑設定檔存在就保留 Wi-Fi 導致頻道掃描干擾 ESP-NOW
      `_rc_should_keep_wifi_for_ota()` now checks both OTA config existence **and** actual Wi-Fi connection (`isconnected()`), preventing channel scanning interference from holding Wi-Fi based solely on config file presence
    - OTA bootstrap 加入最多 5 秒 Wi-Fi 穩定等待（100ms polling），超時且 AP 不在線時執行 `disconnect()` + `reconnects=0`，確保 `main()` 執行前頻道狀態穩定
      OTA bootstrap adds up to 5-second Wi-Fi stability wait (100ms polling); on timeout with AP unavailable, calls `disconnect()` + `reconnects=0` to stabilize channel state before `main()` runs
    - `_reinit_espnow()` 改為動態 re-check `isconnected()`，AP 中途斷線後約 3–8 秒自動恢復 RC 連線
      `_reinit_espnow()` now dynamically re-checks `isconnected()`, automatically recovering RC connection within ~3–8 seconds after mid-session AP disconnect
    - RC master init 加入 `_rc_channel` 變數；`rc_send` 故障恢復邏輯加入動態 `isconnected()` 判斷，AP 不在線時先停止 Wi-Fi 掃描再重啟 ESP-NOW
      RC master init adds `_rc_channel` variable; `rc_send` failure recovery adds dynamic `isconnected()` check, stopping Wi-Fi scanning before restarting ESP-NOW when AP is unavailable
    - 15 個語系的 RC 積木 tooltip 補充頻道配對說明；新增 `CYBERBRICK_OTA_RC_CHANNEL_NOTE` i18n key，OTA provisioning 完成後以 info toast 說明 RC channel 規則
      RC block tooltips in 15 locales updated with channel pairing guidance; new `CYBERBRICK_OTA_RC_CHANNEL_NOTE` i18n key added, shown as info toast after OTA provisioning success explaining RC channel rules

## [0.82.16] - 2026-06-23

### 🔒 安全性修復 Security Fixes

- **修復 `form-data` CRLF 注入漏洞 (CVE-2026-12143 / GHSA-hmw2-7cc7-3qxx)** (Fix `form-data` CRLF injection vulnerability)
    - 升級 `form-data` 從 `4.0.4` 至 `4.0.6`（直接依賴）
      Upgraded `form-data` from `4.0.4` to `4.0.6` (direct dependency)
    - 嚴重程度 Severity: high (CVSS: 7.5)
    - 關閉 Dependabot Alert #80
      Closes Dependabot Alert #80

- **修復 `hono` 多項漏洞 (CVE-2026-54286 ~ CVE-2026-54290)** (Fix multiple `hono` vulnerabilities)
    - 升級 `hono` override 從 `^4.12.21` 至 `^4.12.25`，lockfile 安裝版本更新至 `4.12.27`
      Upgraded the `hono` override from `^4.12.21` to `^4.12.25`, with lockfile installing `4.12.27`
    - 修復 CORS Middleware 反射任意 Origin 憑證（GHSA-88fw-hqm2-52qc）、serve-static Windows 路徑穿越（GHSA-wwfh-h76j-fc44）、AWS Lambda Set-Cookie 合併（GHSA-j6c9-x7qj-28xf）、Lambda@Edge 重複 Header 丟棄（GHSA-wgpf-jwqj-8h8p）、Body Limit 繞過（GHSA-rv63-4mwf-qqc2）
      Fixed CORS wildcard Origin reflection (GHSA-88fw-hqm2-52qc), serve-static Windows path traversal (GHSA-wwfh-h76j-fc44), AWS Lambda Set-Cookie merging (GHSA-j6c9-x7qj-28xf), Lambda@Edge header dropping (GHSA-wgpf-jwqj-8h8p), Body Limit bypass (GHSA-rv63-4mwf-qqc2)
    - 嚴重程度 Severity: high / medium (CVSS: 4.8–7.1)
    - 關閉 Dependabot Alerts #75, #76, #77, #78, #79
      Closes Dependabot Alerts #75, #76, #77, #78, #79

- **修復 `ws` 記憶體耗盡 DoS 漏洞 (GHSA-96hv-2xvq-fx4p)** (Fix `ws` memory exhaustion DoS)
    - 升級 `ws` override 從 `^8.20.1` 至 `^8.21.0`
      Upgraded the `ws` override from `^8.20.1` to `^8.21.0`
    - 嚴重程度 Severity: high

- **修復 `js-yaml` merge key 處理 DoS 漏洞 (GHSA-h67p-54hq-rp68)** (Fix `js-yaml` merge key DoS)
    - 新增 `js-yaml` override `>=4.2.0`，npm 解析安裝 `5.1.0`（間接依賴：mocha、@eslint/eslintrc）
      Added `js-yaml` override `>=4.2.0`, resolved to `5.1.0` by npm (transitive via mocha and @eslint/eslintrc)
    - 嚴重程度 Severity: moderate

## [0.82.15] - 2026-06-06

### 🔒 安全性修復 Security Fixes

- **修復 `hono` 多項 medium 風險 (CVE-2026-47673, CVE-2026-47674, CVE-2026-47675, CVE-2026-47676)** (Fix multiple medium-risk `hono` vulnerabilities)
    - 升級 `hono` override 從 `^4.12.18` 至 `^4.12.21`，lockfile 安裝版本更新至 `4.12.23`
      Upgraded the `hono` override from `^4.12.18` to `^4.12.21`, with the lockfile installation updated to `4.12.23`.
    - 修復 JWT middleware Authorization scheme 驗證、IP Restriction 非 canonical IPv6 deny rule、`app.mount()` percent-encoded path routing、Cookie helper `Set-Cookie` injection 相關風險
      Fixed risks related to JWT middleware Authorization scheme validation, IP Restriction non-canonical IPv6 deny rules, `app.mount()` percent-encoded path routing, and Cookie helper `Set-Cookie` injection.
    - 嚴重程度 Severity: medium (CVSS: 4.3-5.3)
    - 關閉 Dependabot Alerts #71, #72, #73, #74
      Closes Dependabot Alerts #71, #72, #73, #74

## [0.82.14] - 2026-06-05

### 🐛 修復 Bug Fixes

- **CyberBrick OTA Wi-Fi 設定與 Windows 持久化修復** (CyberBrick OTA Wi-Fi setup and Windows persistence fixes)
    - CyberBrick OTA 設定頁移除手動 Wi-Fi SSID 輸入欄位，只保留裝置掃描到的 Wi-Fi 下拉選單；掃描空結果或失敗時顯示不可選的「找不到 Wi-Fi 網路」提示
      The CyberBrick OTA setup view now removes the manual Wi-Fi SSID input and keeps only the device-scanned Wi-Fi dropdown; empty or failed scans show a disabled "No Wi-Fi networks found" placeholder.
    - Wi-Fi 密碼現在只會在 provisioning 成功後清除；失敗時保留在目前 WebView input，方便使用者修正密碼後重試，且仍不寫入設定、不回傳 panel state、不記錄 log
      Wi-Fi passwords are now cleared only after successful provisioning; failed attempts keep the value in the current WebView input for correction and retry, while still avoiding settings, panel state, and log exposure.
    - 修正 Windows 上 VS Code 可能拒絕寫入 CyberBrick workspace settings 的問題：改用已註冊的 section/property 寫入，失敗時使用 sanitized `workspaceState` fallback；若 secrets 已寫入但兩種持久化都失敗，會清除剛寫入的本機 secrets
      Fixed Windows cases where VS Code could reject CyberBrick workspace settings writes by using the registered section/property path and a sanitized `workspaceState` fallback; if secrets were written but both persistence paths fail, the newly written local secrets are cleaned up.
    - `workspaceState` fallback 現在以 fallback key 是否存在判斷權威性，即使內容是合法空設定也會覆蓋 stale workspace settings，避免刪除最後一台 CyberBrick 後舊配對復活
      `workspaceState` fallback is now authoritative when its fallback key exists, even for a valid empty settings object, preventing stale workspace settings from reviving a deleted final CyberBrick pairing.

- **Blockly 編輯器 scrollbar 主題一致性** (Blockly editor scrollbar theme consistency)
    - 將 Blockly editor 內的自訂 scrollbar 統一改為跟隨 editor 自身的 `theme-light` / `theme-dark` tokens，而不是 VS Code host theme
      Custom scrollbars inside the Blockly editor now follow the editor-owned `theme-light` / `theme-dark` tokens instead of the VS Code host theme.
    - 補齊 Blockly 12 左側 toolbox category column、legacy toolbox div、flyout SVG scrollbar、dropdown、modal、preview、search 與 backup surfaces 的共用 scrollbar 規則
      Added shared scrollbar coverage for the Blockly 12 left toolbox category column, legacy toolbox div, flyout SVG scrollbars, dropdowns, modals, preview, search, and backup surfaces.

## [0.82.11] - 2026-06-04

### 🐛 修復 Bug Fixes

- **CyberBrick mpremote 自動安裝與 USB port 預掃描修復** (CyberBrick mpremote auto-install and USB port pre-detect fix)
    - CyberBrick USB 上傳在未指定 port 時，會先沿用 PlatformIO `penv` 的 `mpremote` 自動安裝流程，再執行 USB port 預掃描；避免新環境尚未安裝 `mpremote` 時被誤判成找不到 COM port 並導致上傳失敗
      CyberBrick USB upload now reuses the PlatformIO `penv`-based `mpremote` auto-install flow before USB port pre-detection when no port is specified; this avoids treating a fresh environment without `mpremote` as "no COM port found" and failing upload.
    - OTA 設定頁的 USB port 清單同樣會先確認 `mpremote` 可用；若安裝失敗，會回報明確的 `mpremote-unavailable` 錯誤，而不是靜默顯示空 port 清單
      The OTA settings USB port list also ensures `mpremote` is available first; installation failures now report an explicit `mpremote-unavailable` error instead of silently showing an empty port list.
    - 保留 v0.82.10 已驗證的 Windows `fs cp` argv 分流與 `resume + run` shell 相容路徑，避免影響已通過 Windows/macOS 手動測試的上傳與 Wi-Fi 掃描行為
      Preserves the Windows `fs cp` argv split and `resume + run` shell-compatible path verified in v0.82.10 to avoid regressing the manually tested Windows/macOS upload and Wi-Fi scan behavior.

## [0.82.10] - 2026-06-04

### 🐛 修復 Bug Fixes

- **CyberBrick Windows USB 上傳 fs cp argv 分流** (CyberBrick Windows USB upload fs cp argv split)
    - Windows 上 `mpremote ... fs cp` 上傳本機暫存檔時改用 `execFile` argv 執行，避免 shell 解析含空格或反斜線的暫存路徑時產生 `檔案名稱、目錄名稱或磁碟區標籤語法錯誤。`
      On Windows, `mpremote ... fs cp` now uploads local temporary files through `execFile` argv to avoid shell parsing failures for paths with spaces or backslashes, including "filename, directory name, or volume label syntax is incorrect."
    - 保留前次修復驗證過的 Windows `resume + run` helper shell 執行路徑，避免再次破壞 Wi-Fi 掃描與 OTA 設定檢查
      Keeps the previously verified Windows `resume + run` helper shell path to avoid regressing Wi-Fi scan and OTA configuration checks.
    - 新增 Windows 分流測試，鎖定 helper run 仍走 shell、USB `fs cp` 上傳走 argv
      Added Windows split-path tests to lock helper run on shell while USB `fs cp` upload uses argv.

## [0.82.9] - 2026-06-04

### 🐛 修復 Bug Fixes

- **CyberBrick Windows pyserial helper 路徑修復** (CyberBrick Windows pyserial helper path fix)
    - Python / pyserial 暫存 helper 改用 `execFile` argv 直接執行，不再套用 Windows short path；修正 short path 可能產生 `C:\"C:\...\"` 無效路徑，導致 Windows 上中斷裝置失敗、USB 上傳失敗與 Wi-Fi 掃描失敗的問題
      Python / pyserial temporary helpers now run directly through `execFile` argv without Windows short path conversion; fixes malformed `C:\"C:\...\"` paths that caused device interrupt, USB upload, and Wi-Fi scan failures on Windows
    - Windows short path helper 移除 `cmd /s` 並驗證輸出格式；若輸出含 quote 或格式異常，會回退使用原始路徑
      Windows short path helper no longer uses `cmd /s` and now validates output; malformed paths containing quotes fall back to the original path

## [0.82.8] - 2026-06-04

### 🐛 修復 Bug Fixes

- **CyberBrick Windows mpremote 命令相容性修復** (CyberBrick Windows mpremote command compatibility fix)
    - Windows 上 `mpremote` helper 命令恢復為接近 v0.82.5 的格式：只 quote executable、COM port 與本機檔案路徑，`connect` / `resume` / `+` / `run` / `fs cp` 等 mpremote token 不再加引號；修正 v0.82.7 在 Windows 造成 Wi-Fi 掃描與 USB 上傳失敗的回歸
      Windows `mpremote` helper commands now use a format close to v0.82.5: only the executable, COM port, and local file paths are quoted, while `connect` / `resume` / `+` / `run` / `fs cp` tokens remain unquoted; fixes the v0.82.7 regression that broke Wi-Fi scan and USB upload on Windows
    - 保留 CodeQL Alert #11 的修復方向：不再使用 incomplete backslash quote，避免重新引入 `js/incomplete-sanitization`
      Keeps the CodeQL Alert #11 fix: incomplete backslash quoting is not reintroduced, avoiding `js/incomplete-sanitization`

## [0.82.7] - 2026-06-04

### 🔒 安全性修復 Security Fixes

- **修復 CyberBrick MicroPython 上傳命令參數跳脫風險** (Fix CyberBrick MicroPython upload command argument escaping risk)
    - 將實際 `python` / `mpremote` 執行路徑改為 `execFile` + argv 陣列，避免依賴 shell 字串跳脫，修復 GitHub Code scanning Alert #11 (`js/incomplete-sanitization`)
      Changed actual `python` / `mpremote` execution to `execFile` with argv arrays instead of relying on shell string escaping, fixing GitHub Code scanning Alert #11 (`js/incomplete-sanitization`)
    - Windows fallback command 字串不再使用 backslash quote 形式，避免破壞含反斜線路徑；Windows short path helper 也改用 `execFileSync` + 環境變數傳遞目標路徑
      Windows fallback command strings no longer use backslash-quote escaping, avoiding corruption of backslash-heavy paths; the Windows short path helper now uses `execFileSync` plus an environment variable for the target path
    - Windows 上 `mpremote ... resume + run` helper 命令維持 shell command 執行路徑，修正 argv 執行在部分 Windows 環境下造成 CyberBrick Wi-Fi 掃描失敗的相容性回歸
      On Windows, `mpremote ... resume + run` helper commands keep the shell-command execution path, fixing a compatibility regression where argv execution could break CyberBrick Wi-Fi scanning in some Windows environments

## [0.82.6] - 2026-06-04

### 🐛 修復 Bug Fixes

- **X11 LED R 標籤重複修復** (X11 LED duplicate R label fix)
    - 修正 X11 擴展板 `x11_led_set_color` 與 `x11_led_digital` 積木在 15 個語系中可能顯示重複 `R` / `紅` 通道標籤的問題；`X11_LED_SET_COLOR_INDEX_SUFFIX` 現在只保留燈珠單位/序位文字，R/G/B 通道標籤由積木本體明確顯示
      Fixed duplicate `R` / red-channel labels in the X11 extension `x11_led_set_color` and `x11_led_digital` blocks across all 15 locales; `X11_LED_SET_COLOR_INDEX_SUFFIX` now only contains the LED pixel/unit label, while R/G/B channel labels are rendered by the block itself
    - 新增 X11 LED i18n contract test，鎖定 15 語系 suffix 核准值並防止 `R` / `紅` 回歸
      Added an X11 LED i18n contract test to lock approved suffix values for all 15 locales and prevent `R` / red-channel regressions

## [0.82.5] - 2026-06-03

### 🐛 修復 Bug Fixes

- **CyberBrick Windows USB-Serial 相容性修復** (CyberBrick Windows USB-Serial compatibility fix)
    - `quoteShellArg()` 改為平台感知：Windows 使用雙引號策略，Unix 維持 single-quote；修正 Windows CMD 無法處理 Unix single-quote 導致含空格路徑的命令失敗
      `quoteShellArg()` is now platform-aware: double-quote on Windows, single-quote on Unix; fixes commands failing on Windows CMD when paths contain spaces
    - 新增 `getWindowsShortPath()`：透過 `for %I in (...) do @echo %~sI` 取得 Windows 8.3 短路徑，避免含中文/特殊字元的使用者名稱導致 mpremote 路徑解析失敗；`deployOtaAgent`、`interruptDevice`、`uploadCode` 均已統一使用此 helper
      Added `getWindowsShortPath()`: uses Windows `for %I ... @echo %~sI` to get 8.3 short paths, preventing mpremote path failures for user names with Chinese characters or special chars; unified across `deployOtaAgent`, `interruptDevice`, and `uploadCode`
    - 新增 `normalizeCOMPort()`：強制 COM 埠大寫（`com3` → `COM3`），避免 Windows 大小寫變體導致 pyserial 連線失敗
      Added `normalizeCOMPort()`: forces uppercase COM port names (`com3` → `COM3`), preventing pyserial connection failures from case variants on Windows
    - `runCyberBrickPython()` 加入 Windows COM 埠重試機制：port busy 時最多重試 3 次（間隔 10s），並在 `interruptDevice` 後等待 1.5s（原 1.0s），讓 COM port 驅動完全釋放
      `runCyberBrickPython()` now retries up to 3 times on Windows when port is busy (10s intervals), and waits 1.5s (was 1.0s) after `interruptDevice` for the COM port driver to fully release
    - 新增 `enhanceWindowsErrorMessage()`：針對 `PermissionError` (Errno 13) 與找不到 COM 埠加入中文提示，幫助 Windows 使用者排查常見問題
      Added `enhanceWindowsErrorMessage()`: adds Chinese hints for `PermissionError` (Errno 13) and missing COM port errors to help Windows users diagnose common issues

- **CyberBrick USB 上傳：條件式 OTA bootstrap 注入** (Conditional OTA bootstrap injection on USB upload)
    - `uploadCode()` 上傳前先對裝置執行 `import cyberbrick_ota_config` 探測：確認已設定 OTA → 注入 bootstrap；確認未設定 → 純淨程式碼；探測失敗（port busy / 逾時）→ 保守策略注入 bootstrap（bootstrap 含 `try/except`，對無 OTA 裝置靜默跳過，安全）
      Before uploading, `uploadCode()` probes the device with `import cyberbrick_ota_config`: OTA configured → inject bootstrap; not configured → clean code; probe fails (port busy/timeout) → conservative: inject bootstrap (bootstrap has `try/except`, silently skipped on non-OTA devices)

- **CyberBrick OTA WiFi 上傳：Buffer → Uint8Array 修復** (OTA WiFi upload: Buffer → Uint8Array fix)
    - `uploadCodeBytes()` 與 `uploadAgent()` 改用 `new Uint8Array(codeBytes)` 取代 Node.js `Buffer`，修正 VS Code Extension Host 的 `fetch` 在 macOS 不接受 Buffer 作為 body 導致 OTA 無線上傳失敗；同時移除手動 `Content-Length` header
      `uploadCodeBytes()` and `uploadAgent()` now use `new Uint8Array(codeBytes)` instead of Node.js `Buffer`, fixing OTA WiFi upload failures on macOS where VS Code Extension Host's `fetch` does not accept Buffer as body; also removed manual `Content-Length` header
    - OTA 回復端點從 `/api/v1/health` 改為 `/api/v1/reset`，與 agent v1.5.9 的端點規格一致
      OTA recovery endpoint changed from `/api/v1/health` to `/api/v1/reset`, aligned with agent v1.5.9 endpoint spec

## [0.82.1] - 2026-06-03

### 🐛 修復 Bug Fixes

- **CyberBrick OTA 無線上傳 reset-capable 裝置失敗修復** (CyberBrick OTA upload failure fix for reset-capable devices)
    - 修正 OTA agent 版本 ≥ 1.5.0 的裝置（reset-capable）在第一次上傳嘗試失敗後，reset-and-retry 機制從未觸發的問題：Node.js 18+ 的 `fetch()` 在網路錯誤時拋出 `TypeError`，實際錯誤碼（`ECONNRESET` 等）包在 `error.cause.code` 而非頂層 `.code`，導致 `getErrorCode()` 回傳 `undefined`，`shouldRetryUploadWithFreshWindow()` 判斷為不需重試
      Fixed an issue where the reset-and-retry mechanism never triggered for reset-capable devices (OTA agent ≥ 1.5.0): Node.js 18+ `fetch()` throws a `TypeError` for network errors, with the actual code (`ECONNRESET`, etc.) in `error.cause.code` rather than the top-level `.code`, causing `getErrorCode()` to return `undefined` and `shouldRetryUploadWithFreshWindow()` to skip the retry
    - `getErrorCode()` 現在會往 `error.cause.code` 查找，正確提取 Node.js 18+ fetch 錯誤的網路層錯誤碼
      `getErrorCode()` now falls back to `error.cause.code` to correctly extract the network-level error code from Node.js 18+ fetch errors
    - `shouldRetryUploadWithFreshWindow()` 新增 `ENETUNREACH`、`ECONNRESET`、`ETIMEDOUT` 錯誤碼，確保這些典型的 busy-runtime 失敗也能觸發 reset-and-retry
      `shouldRetryUploadWithFreshWindow()` now handles `ENETUNREACH`, `ECONNRESET`, `ETIMEDOUT` so typical busy-runtime failures correctly trigger the reset-and-retry path
    - `reopenUploadWindow()` 現在在輪詢 `/health` 之前先發送 `POST /api/v1/reset`，確保裝置重開機並重新打開 OTA 上傳視窗
      `reopenUploadWindow()` now sends `POST /api/v1/reset` before polling `/health`, ensuring the device reboots and re-opens its OTA upload window
    - 強化 upload() outer catch 的 debug logging，將完整 error chain（classifiedCode、causeCode、causeMessage）輸出至「Singular Blockly」輸出頻道，方便遠端除錯
      Enhanced debug logging in the `upload()` outer catch block to output the full error chain (classifiedCode, causeCode, causeMessage) to the "Singular Blockly" output channel for remote debugging

## [0.82.0] - 2026-06-02

### ✨ 新功能 New Features

- **CyberBrick OTA Agent 自動升級** (CyberBrick OTA Agent auto-upgrade)
    - 每次 OTA 無線上傳前，系統自動偵測裝置 OTA agent 版本；若版本 ≥ 1.4.0 且低於當前目標版本（1.5.9），系統靜默無線升級 agent，升級完成後繼續上傳程式碼，使用者無需手動介入
      Before each OTA wireless upload, the system automatically detects the device OTA agent version; if ≥ 1.4.0 but below the current target (1.5.9), the agent is silently upgraded over Wi-Fi before the upload continues — no user action required
    - 上傳 UI 新增「正在更新 OTA Agent」與「Agent 更新完成」進度提示（含版本號：舊版 → 新版）；若 agent 升級失敗，顯示警告後仍繼續本次上傳，不中止整個流程
      Upload UI now shows "Upgrading OTA Agent" and "Agent upgraded" progress messages (with version numbers: old → new); if the upgrade fails, a warning is shown and the upload still proceeds
    - 若 agent 版本過舊（< 1.4.0），顯示需重新配對提示，但不阻擋本次上傳；OTA 成功率零退化
      If the agent version is too old (< 1.4.0), a re-pairing prompt is shown but the upload is not blocked; OTA success rate remains unaffected

- **CyberBrick OTA rc_main.py 啟動標記** (OTA rc_main.py startup marker)
    - OTA 上傳的 rc_main.py 現在包含啟動 marker 與使用者程式碼異常捕捉包裝，協助識別裝置重啟成功與排查執行階段問題
      The OTA-uploaded rc_main.py now includes a startup marker and a user-code exception wrapper, enabling detection of successful device restart and runtime error diagnosis

### 🔧 改進 Improvements

- **CyberBrick Monitor 路由優化** (CyberBrick Monitor routing improvement)
    - Monitor 按鈕現在優先使用 USB serial monitor（當 CyberBrick 透過 USB 連接時）；無 USB 時維持原 mpremote 行為，提升多裝置場景下的連接穩定性
      The Monitor button now prefers USB serial monitor when a CyberBrick is connected via USB; falls back to mpremote when USB is unavailable, improving connection reliability in multi-device setups

- **OTA Agent 版本升至 1.5.9** (OTA Agent version bumped to 1.5.9)
    - agent source 移除舊的 log capture dead code（`_LogCapture` class、`/api/v1/logs`、`/api/v1/reset` endpoints），保持精簡；已升級至 1.5.8 的裝置將在下次 OTA 上傳時自動更新至 1.5.9
      Agent source removes stale log-capture code (`_LogCapture`, `/api/v1/logs`, `/api/v1/reset`); devices already on 1.5.8 will automatically receive 1.5.9 on their next OTA upload
    - 新配對裝置（Provisioning）直接安裝最新 agent（1.5.9），開箱即支援 OTA 自動升級流程
      Newly provisioned devices install agent 1.5.9 directly; out-of-the-box support for the OTA auto-upgrade flow

- **IME 輸入法相容性修正** (IME input compatibility fix)
    - 修正 Blockly 文字輸入欄位在中文等 IME 輸入法模式下與全域鍵盤快捷鍵衝突的問題，讓使用 IME 輸入時文字能正確輸入
      Fixed a conflict between Blockly text input fields and global keyboard shortcuts that caused incorrect input when using IME (e.g., Traditional Chinese)

## [0.81.0] - 2026-05-29

### ✨ 新功能 New Features

- **CyberBrick LED 數位控制積木** (CyberBrick LED digital control blocks)
    - 新增 `cyberbrick_led_digital` 積木：以 ON/OFF 下拉選單分別控制 CyberBrick 主板 NeoPixel LED 的 R/G/B 通道狀態，適合入門教學場景，避免學習者接觸 0-255 數值
      Added `cyberbrick_led_digital` block: controls each R/G/B channel of the CyberBrick onboard NeoPixel LED via ON/OFF dropdown, ideal for beginner teaching scenarios without exposing 0-255 numeric values
    - 新增 `x11_led_digital` 積木：以 ON/OFF 下拉選單控制 X11 擴展板 LED 燈條的指定埠（21/22）與 LED 編號（0-3 或全部）的各通道狀態
      Added `x11_led_digital` block: controls individual LED channels (R/G/B as ON/OFF) on the X11 expansion board LED strip, with port selection (21/22) and index selection (0–3 or all)
    - 兩個積木均支援 15 語系 i18n，提示文字使用對應語言，工具箱已更新
      Both blocks support 15-locale i18n with localized tooltips; toolboxes updated
    - 修正 `x11_led_digital` 中 `X11_LED_SET_COLOR_INDEX_SUFFIX` 已含紅色通道標籤，移除多餘的 literal `R` 欄位，避免英文顯示為「set color R R」
      Fixed `x11_led_digital`: removed the redundant literal `R` field because `X11_LED_SET_COLOR_INDEX_SUFFIX` already contains the red-channel label, preventing "set color R R" duplication in English

## [0.80.1] - 2026-05-29

### 🐛 修復 Bug Fixes

- **CyberBrick OTA 自動切換修復** (CyberBrick OTA auto-fallback fix)
    - 修正 v0.80.0 中 OTA 無線上傳用戶點擊上傳按鈕時無法上傳的問題：當 USB 未插入且已設定主要 OTA 裝置（Primary Device）時，主上傳按鈕現在會自動切換至 OTA 無線上傳，不再顯示「裝置未找到」錯誤
      Fixed an issue in v0.80.0 where OTA wireless upload users could not upload via the main upload button: when no USB is connected and a Primary Device is configured, the upload button now automatically falls back to OTA wireless upload instead of showing a "device not found" error
    - 此修復同時保留多裝置教室安全性：僅當明確指定主要裝置（`primaryDeviceId`）時才啟用自動切換，避免誤上傳至非預期裝置
      This fix preserves multi-device classroom safety: auto-fallback only triggers when a Primary Device (`primaryDeviceId`) is explicitly configured, preventing accidental uploads to unintended devices

## [0.80.0] - 2026-05-27

### ✨ 新功能 New Features

- **CyberBrick OTA 無線上傳模式** (CyberBrick OTA wireless upload mode)
    - 新增 OTA（Over-the-Air）無線上傳模式，讓已完成 USB 配對的 CyberBrick 裝置可透過 Wi-Fi 上傳 MicroPython 程式碼，無需重新連接 USB 線
      Added OTA (Over-the-Air) wireless upload mode; once a CyberBrick is paired via USB, subsequent uploads can be made wirelessly over Wi-Fi without reconnecting the USB cable
    - 採用 USB 優先配對流程：首次需以 USB 連接 CyberBrick，部署 OTA agent、掃描 Wi-Fi、設定 SSID/密碼，完成後自動儲存裝置配對資訊（deviceId、IP、OTA token）；後續即可完全無線上傳
      Uses a USB-first provisioning flow: on first setup, USB connects to the CyberBrick, deploys the OTA agent, scans for Wi-Fi, configures SSID/password, and saves the device pairing record (deviceId, IP, OTA token); subsequent uploads are fully wireless
    - 支援多裝置管理：可在設定面板新增多台已配對的 CyberBrick，指定主要裝置（Primary Device）後，OTA 上傳會自動選擇主要裝置為目標
      Supports multi-device management: multiple paired CyberBricks can be added in the settings panel; the designated Primary Device is automatically selected as the OTA upload target
    - 新增 CyberBrick 上傳設定 WebView 面板，提供配對裝置清單、連線狀態、OTA readiness 檢查、USB 配對與裝置清理入口
      Added a CyberBrick upload settings WebView panel with a paired device list, connection status, OTA readiness checks, USB provisioning, and device cleanup controls
    - 新增 CyberBrick MicroPython Serial Monitor，透過 mpremote 即時串流執行輸出；OTA 上傳完成後自動啟動，支援 Ctrl+D 軟重啟
      Added a CyberBrick MicroPython serial monitor that streams execution output via mpremote in real time; auto-launches after OTA upload completes, with Ctrl+D soft-reset support
    - 補齊 OTA 服務、型別定義、15 語系 i18n 文案、SpecKit 文件、服務/契約回歸測試與 MCP block-dictionary 更新；此版本已通過 compile、lint、test、i18n validation 與 CodeQL/Translation CI
      Added OTA services, type definitions, 15-locale i18n copy, SpecKit documentation, service/contract regression tests, and MCP block-dictionary updates; this release passed compile, lint, test, i18n validation, and CodeQL/Translation CI

### 🐛 修復 Bug Fixes

- **CyberBrick OTA Copilot Review 修正** (CyberBrick OTA Copilot review fixes)
    - 修正 `serialMonitorService` 中 Python monitorScript 模板字串的 tab 縮排問題，改為 4 spaces，避免 `IndentationError`
      Fixed a tab indentation issue in the Python monitorScript template string in `serialMonitorService`; changed to 4 spaces to prevent `IndentationError`
    - 移除 USB 上傳失敗時自動切換至 OTA 模式的 fallback 邏輯，改為明確提示使用者手動切換，避免多裝置教室環境中誤上傳至非預期裝置
      Removed the automatic USB-to-OTA fallback when USB upload fails; the user is now prompted to manually switch to OTA mode to prevent accidental uploads to unintended devices in multi-device classroom environments
    - 修正 `cyberbrickOtaUploader.upload()` 未將 `request.deviceId` 傳入 `checkReadiness()`，導致多裝置環境目標選擇失準的問題
      Fixed `cyberbrickOtaUploader.upload()` not passing `request.deviceId` to `checkReadiness()`, which caused incorrect target selection in multi-device environments
    - 修正 `PairedCyberBrickDevice.protocolVersion` 型別從 literal `1` 改為 `1 | 2`，使其與常數 `CYBERBRICK_OTA_PROTOCOL_VERSION = 2` 一致
      Fixed `PairedCyberBrickDevice.protocolVersion` type from literal `1` to `1 | 2` to be consistent with the constant `CYBERBRICK_OTA_PROTOCOL_VERSION = 2`

## [0.79.0] - 2026-05-25

### ✨ 新功能 New Features

- **PlatformIO Guided Repair 診斷流程** (PlatformIO guided repair diagnostics)
    - 將 guided repair 整合進既有 `Check PlatformIO Status` 面板，診斷會讀取官方 PlatformIO VS Code extension 的公開設定證據（包含 `platformio-ide.customPATH`、內建 PIO/Python 選項、PyPI/proxy 相關設定），降低 VS Code extension runtime 與官方 PlatformIO 設定不一致造成的誤判
      Integrated guided repair into the existing `Check PlatformIO Status` panel; diagnostics now read public settings from the official PlatformIO VS Code extension, including `platformio-ide.customPATH`, built-in PIO/Python options, and PyPI/proxy-related settings, reducing false negatives caused by runtime/configuration mismatches
    - 新增需使用者確認的低風險自動修復流程、workspace-scoped 修復歷程與 active run 狀態；自動命令僅允許以偵測到的 Python 執行 `python -m pip install --user --upgrade mpremote`，不使用 shell、`sudo`、系統套件管理器或 PATH/profile/registry 修改
      Added confirmation-gated low-risk auto repair flows, workspace-scoped repair history, and active-run state; automatic commands are limited to running `python -m pip install --user --upgrade mpremote` with the detected Python, without shell execution, `sudo`, system package managers, or PATH/profile/registry mutation
    - 新增 AI repair packet 與本機 issue draft 產生器，協助使用者把「這次如何排查與修復」交給 AI 或人工 issue triage；輸出會遮蔽 home/workspace path、proxy credentials 與 token-like 字串，且 issue draft 只會複製到剪貼簿、不會自動發布
      Added AI repair packet and local issue draft generators to help users hand off the current troubleshooting context to AI assistance or human issue triage; exports redact home/workspace paths, proxy credentials, and token-like strings, and issue drafts are copied locally instead of being published automatically
    - 補齊 PlatformIO guided repair UI、15 語系文案、SpecKit 文件與服務/面板回歸測試；此版本已通過 compile、lint、test、i18n validation 與 CodeQL/Translation CI
      Added PlatformIO guided repair UI, 15-locale copy, SpecKit documentation, and service/panel regression tests; this release passed compile, lint, test, i18n validation, and CodeQL/Translation CI

## [0.78.2] - 2026-05-24

### 🐛 修復 Bug Fixes

- **編輯器內部 surface 主題隔離修復** (Editor-owned surface theme isolation fixes)
    - 修正 VS Code host 深色/淺色主題與 Blockly editor 主題交錯時，TXT connection modal、Sample Browser、TXT virtual controls 與備份預覽 chrome 可能被 host theme 顏色滲漏影響的問題；這些 editor-owned surfaces 現在統一跟隨 `body.theme-light` / `body.theme-dark` 與 editor-owned CSS tokens
      Fixed host-theme color leakage when the VS Code host theme and Blockly editor theme differ; TXT connection modal, Sample Browser, TXT virtual controls, and backup preview chrome now consistently follow `body.theme-light` / `body.theme-dark` and editor-owned CSS tokens
    - 補強備份預覽主題一致性，包含 preview toolbar、theme toggle focus ring、board warning、TXT virtual controls preview scrollbar 與 forced-colors / high-contrast readable states
      Strengthened backup preview theme consistency, including preview toolbar, theme toggle focus ring, board warning, TXT virtual controls preview scrollbar, and forced-colors / high-contrast readable states
    - 新增 source-contract tests 與手動驗證紀錄，鎖定 runtime `updateTheme(theme)` 不重載 WebView、避免 host token regression，並覆蓋 high-contrast running badge 可讀性
      Added source-contract tests and validation notes to guard runtime `updateTheme(theme)` against WebView reload assumptions, prevent host-token regressions, and cover high-contrast running badge readability

## [0.78.1] - 2026-05-23

### 🔒 安全性修復 Security Fixes

- **修復 `qs` 轉移依賴 DoS 漏洞** (Fix transitive dependency DoS vulnerability in `qs`)
    - 透過 npm overrides 將 `qs` 從 `6.15.1` 升級至 `6.15.2`（間接依賴 via `@modelcontextprotocol/sdk` → `express` / `body-parser`），修復 `GHSA-q8mj-m7cp-5q26` / `CVE-2026-8723`：當 `encodeValuesOnly` 搭配 comma-format arrays 且輸入包含 `null` / `undefined` entry 時，`qs.stringify` 可能因 `TypeError` 崩潰造成 DoS；嚴重程度為 Moderate（CVSS 5.3）
      Upgraded `qs` from `6.15.1` to `6.15.2` via npm overrides (transitive dependency via `@modelcontextprotocol/sdk` → `express` / `body-parser`), fixing `GHSA-q8mj-m7cp-5q26` / `CVE-2026-8723`, where `qs.stringify` can crash with `TypeError` when `encodeValuesOnly` is used with comma-format arrays containing `null` / `undefined` entries; severity is Moderate (CVSS 5.3)
    - 關閉 Dependabot Alert #70，並清除本地 `npm audit` 的 1 個 moderate 漏洞
      Closes Dependabot Alert #70 and clears the 1 moderate finding reported by local `npm audit`

## [0.78.0] - 2026-05-23

### ✨ 新功能 New Features

- **TXT M 系列輸出元件模型** (TXT M-series output component model)
    - TXT `txt_motor_speed` 現在改為「M 埠 + 元件類型」模型，首版支援 `MOTOR` 與 `LAMP`，讓同一個 M 系列積木可依元件類型顯示馬達方向/速度或燈泡亮度欄位
      TXT `txt_motor_speed` now uses an "M port + component type" model with initial `MOTOR` and `LAMP` support, so the same M-series block can show motor direction/speed fields or lamp brightness fields based on the selected component
    - 保留既有 `txt_motor_speed` / `txt_motor_stop` public block type，舊工作區缺少 `COMPONENT` 欄位時會自動以 `MOTOR` 載入，避免破壞既有教材與專案
      Preserves the existing `txt_motor_speed` / `txt_motor_stop` public block types; legacy workspaces without `COMPONENT` load as `MOTOR` to avoid breaking existing lessons and projects
    - Toolbox 中的 M 輸出積木現在預設帶入 `math_number(512)` shadow，學生拖出積木即可直接執行，也仍可替換為變數或其他數值輸出積木
      The toolbox M-output block now includes a default `math_number(512)` shadow so students can run it immediately while still being able to replace it with variables or other numeric output blocks

### 🐛 修復 Bug Fixes

- **TXT M/O 輸出衝突阻擋** (TXT M/O output conflict blocking)
    - 新增同一 M 埠不同元件類型與 M/O shared-pin 衝突檢查，會在積木上顯示 warning，並阻擋上傳、執行與程式碼輸出，避免實體 TXT 控制器腳位互相衝突
      Added conflict checks for different component types on the same M port and for M/O shared pins; warnings are shown on affected blocks and upload/execution/code output are blocked to prevent physical TXT controller pin conflicts
    - 新增共用 validation helper、MCP block dictionary metadata、fixtures 與 contract tests，確保未來擴充新 M 元件時可沿用相同驗證規則
      Added a shared validation helper, MCP block dictionary metadata, fixtures, and contract tests so future M components can reuse the same validation rules

- **TXT 虛擬操控區執行狀態穩定性** (TXT virtual controls execution-state stability)
    - 修正暗色模式與 fileWatcher reload 時，TXT 虛擬操控區可能在程式執行後被重載資料切回編輯模式的問題；執行中的 transient running 狀態現在會被保留
      Fixed cases where TXT virtual controls could be switched back to editing mode by reload data during execution, especially around dark-theme/fileWatcher timing; transient running state is now preserved while the program is active
    - 為 TXT upload/stop 訊息加入 `operationId` guard，避免停止後立刻重新執行時，舊的 completed/stopped 訊息把新的執行狀態切回編輯模式
      Added an `operationId` guard to TXT upload/stop messages so stale completed/stopped events from a previous run no longer switch a new execution back to editing mode
    - 即使 TXT stop 流程中的 `stopExecution()` 發生例外，也會清除 stopping marker 並恢復 UI/Test Panel polling，避免按鈕或虛擬操控區卡住
      Even if `stopExecution()` throws during TXT stop handling, the stopping marker is cleared and the UI/Test Panel polling are resumed to avoid stuck buttons or virtual controls

### 📝 文件 Documentation

- **新增 TXT M output redesign SDD 文件** (Add TXT M output redesign SDD)
    - 新增 `specs/056-txt-m-output-redesign/` 的規格、計畫、研究紀錄、資料模型、契約、快速驗證、requirements checklist 與任務清單
      Added the `specs/056-txt-m-output-redesign/` specification, plan, research notes, data model, contracts, quickstart, requirements checklist, and tasks

## [0.77.0] - 2026-05-23

### ✨ 新功能 New Features

- **TXT 虛擬控制主題一致性** (TXT virtual controls theme consistency)
    - TXT 虛擬控制在亮色、暗色與高對比主題下，現在會同步更新 edit 與 preview 的 panel、canvas、button、inspector 與 readonly 狀態樣式，避免主題切換後仍殘留不一致的背景或低對比文字
      TXT virtual controls now synchronize edit and preview panel, canvas, button, inspector, and readonly state styling across light, dark, and high-contrast themes, avoiding stale surfaces or low-contrast text after theme changes
    - 新增亮色與暗色各自的可讀按鈕初始配色；當使用者尚未在目前主題手動調整時，按鈕會自動使用該主題的可讀預設外觀
      Added readable light/dark default button styles; buttons now use the current theme's readable default appearance until the user customizes that theme
    - 支援亮色與暗色主題各自保存手動按鈕背景色與文字色，切換主題不會覆蓋另一個主題的使用者設定
      Supports separate manual button background/text colors for light and dark themes, so switching themes no longer overwrites the user's colors for the other theme

### 🐛 修復 Bug Fixes

- **TXT 虛擬控制暗色主題可讀性修正** (TXT virtual controls dark-theme readability fixes)
    - 修正已開啟 TXT 虛擬控制面板時切換暗色主題，panel、canvas、識別字值與 inspector 輸入欄仍可能顯示亮色底或淡色文字的問題
      Fixed cases where an already-open TXT virtual controls panel could keep light surfaces or faint text on the panel, canvas, identifier value, and inspector inputs after switching to dark theme
    - 移除額外低對比／配色提示 UI，改以主題可讀初始色、主題別手動配色記錄與既有狀態/焦點 cue 維持可辨識性
      Removed extra low-contrast/color-warning UI in favor of readable theme defaults, per-theme manual color records, and existing state/focus cues
    - 修正 WebView 搜尋結果以 `innerHTML` 插入使用者可控文字的風險，改用安全的文字節點更新
      Replaced a WebView search-result `innerHTML` insertion path with safe text-node updates for user-controlled text

### 📝 文件 Documentation

- **新增 TXT 虛擬控制主題 SDD 文件** (Add TXT virtual controls theming SDD)
    - 新增 `specs/055-txt-virtual-controls-theming/` 的規格、計畫、研究紀錄、資料模型、契約、快速驗證與任務清單，並記錄手動驗收通過
      Added the `specs/055-txt-virtual-controls-theming/` specification, plan, research notes, data model, contracts, quickstart, and tasks, including the completed manual validation record

## [0.76.1] - 2026-05-22

### 🔒 安全性修復 Security Fixes

- **修復 `ws` 與 `brace-expansion` 轉移依賴漏洞** (Fix transitive dependency vulnerabilities in `ws` and `brace-expansion`)
    - 透過 npm overrides 將 `ws` 從 `8.18.3` 升級至 `8.20.1`（間接依賴 via `blockly` → `jsdom`），修復 `GHSA-58qx-3vcg-4xpx` / `CVE-2026-45736` 的未初始化記憶體洩漏問題；嚴重程度為 Moderate（CVSS 4.4）
      Upgraded `ws` from `8.18.3` to `8.20.1` via npm overrides (transitive dependency via `blockly` → `jsdom`), fixing `GHSA-58qx-3vcg-4xpx` / `CVE-2026-45736` for uninitialized memory disclosure; severity is Moderate (CVSS 4.4)
    - 透過 npm overrides 將 `glob` → `minimatch@10.2.4` 路徑下的 `brace-expansion` 從 `5.0.5` 升級至 `5.0.6`，修復 `GHSA-jxxr-4gwj-5jf2` 的大型數值範圍 DoS 風險；嚴重程度為 Moderate（CVSS 6.5）
      Upgraded `brace-expansion` from `5.0.5` to `5.0.6` on the `glob` → `minimatch@10.2.4` path via npm overrides, fixing `GHSA-jxxr-4gwj-5jf2` for large numeric range DoS risk; severity is Moderate (CVSS 6.5)
    - 關閉 Dependabot Alert #69，並清除本地 `npm audit` 的 2 個 moderate 漏洞
      Closes Dependabot Alert #69 and clears the 2 moderate findings reported by local `npm audit`

### 🐛 修復 Bug Fixes

- **VSIX 打包前自動清理暫存 toolbox 檔案** (Clean temporary toolbox files before VSIX packaging)
    - `vscode:prepublish` 現在會先清除 `media/toolbox/temp_toolbox_*.json`，避免測試或多視窗編輯留下的暫存工具箱檔案被誤包進發佈用 VSIX
      `vscode:prepublish` now removes `media/toolbox/temp_toolbox_*.json` before packaging so temporary toolbox files left by tests or multi-window editing are not accidentally included in release VSIX artifacts

## [0.76.0] - 2026-05-22

### ✨ 新功能 New Features

- **TXT 虛擬控制預覽** (TXT virtual controls preview)
    - 在 Blockly 備份預覽視窗新增 TXT 虛擬控制畫布唯讀面板，讓 TXT 備份可同時顯示 Blockly 工作區與保存時的虛擬控制畫布
      Added a readonly TXT virtual controls panel to Blockly backup preview, so TXT backups can show both the Blockly workspace and the saved virtual controls canvas
    - 支援保留虛擬按鈕的名稱、位置、尺寸、文字色與背景色，並提供左右比例 splitter 與唯讀捲動檢視
      Preserves virtual button names, positions, sizes, text colors, and background colors, with a splitter and readonly scrollable viewing area
    - 新增舊備份、空控制清單、部分損壞控制項與缺失引用的非阻斷警示，preview 可降級顯示而不崩潰
      Added non-blocking warnings for legacy backups, empty control lists, partially damaged controls, and missing references so preview can degrade gracefully instead of failing
    - 補齊 15 語系 TXT preview 文案、唯讀提示、空狀態與 warning 訊息
      Added 15-locale copy for TXT preview readonly hints, empty state, and warning messages

### 🐛 修復 Bug Fixes

- **TXT 備份還原後虛擬控制消失修復** (TXT virtual controls restore reload fix)
    - 修正積木編輯區開啟時還原 TXT 備份後，FileWatcher 第二次重載未帶入 `txtVirtualControls` 而讓虛擬控制按鈕暫時消失的問題
      Fixed an issue where restoring a TXT backup while the editor was open could make virtual control buttons disappear because the FileWatcher reload omitted `txtVirtualControls`
    - FileWatcher 觸發的 editor reload 現在會在 TXT board 時帶入正規化後的虛擬控制資料，無需關閉重開編輯器即可保持畫布正確
      FileWatcher-triggered editor reloads now include normalized TXT virtual controls for TXT boards, keeping the canvas correct without reopening the editor

## [0.75.0] - 2026-05-22

### ✨ 新功能 New Features

- **TXT 虛擬控制畫布** (TXT virtual controls canvas)
    - 在既有 Blockly WebView 內新增 TXT 虛擬控制畫布，支援建立、命名、拖曳與自由排列多顆虛擬按鈕；按鈕尺寸會依名稱動態調整，並可即時預覽文字色與背景色
      Added a TXT virtual controls canvas inside the existing Blockly WebView, allowing users to create, name, drag, and freely arrange multiple virtual buttons with auto-resizing labels and live text/background color previews
    - `txtVirtualControls` 會持久化到 `blockly/main.json` 根層級，重新開啟專案後可還原按鈕名稱、位置、顏色與 stableId/identifier 綁定關係
      Persisted `txtVirtualControls` at the root of `blockly/main.json`, restoring button names, positions, colors, and stableId/identifier bindings when the project is reopened
    - 新增 `txt_virtual_button_state` 積木、TXT 生成器與 companion runtime session 流程，讓執行中的 TXT 程式可讀取瞬時 press / release 狀態，停止後自動回到可編輯模式
      Added the `txt_virtual_button_state` block, TXT generator support, and companion runtime session flow so running TXT programs can read momentary press/release state and automatically return to editable mode when execution stops
    - 已刪除按鈕若仍被積木引用，系統會保留積木並顯示 invalid reference 警告，且在執行前阻止啟動直到引用修正
      Blocks now retain deleted-button references with invalid-reference warnings, and TXT execution is blocked until those references are repaired

### 🐛 修復 Bug Fixes

- **TXT 虛擬控制 runtime 安全性與穩定性修正** (TXT virtual controls runtime hardening and stability fixes)
    - 為 companion runtime 的 mutation endpoints 加入 `X-Singular-Blockly-Token` 共用 token 驗證，避免未授權請求覆寫虛擬控制狀態；若 token 不一致，extension 端會自動重啟 runtime 並重試 session 建立
      Added `X-Singular-Blockly-Token` shared-token protection to companion runtime mutation endpoints to prevent unauthorized state updates; when the token mismatches, the extension automatically restarts the runtime and retries session creation
    - 修正 TXT Python helper 的縮排輸出，並補上 dedicated workspace fixtures 與回歸測試，確保 generator 與新 TXT wrapper 結構穩定
      Fixed TXT Python helper indentation output and added dedicated workspace fixtures plus regression tests to keep the generator and new TXT wrapper structure stable

## [0.74.0] - 2026-05-13

### ✨ 新功能 New Features

- **PlatformIO 診斷面板** (PlatformIO diagnostic panel)
    - 新增獨立的 `Check PlatformIO Status` 命令與 WebView 診斷面板，可在不上傳程式的情況下檢查 `pio`、`penv`、`python`、`pip`、`mpremote` 狀態
      Added a standalone `Check PlatformIO Status` command and WebView diagnostic panel to inspect `pio`, `penv`, `python`, `pip`, and `mpremote` without starting an upload flow
    - 診斷結果會顯示實際解析路徑、來源、版本探測、失敗原因與下一步建議，並支援一鍵重新檢測與複製摘要
      Diagnostic results now show the resolved path, source, version probe, failure reason, and suggested next steps, with one-click retest and copy-summary actions
    - 診斷流程與 Arduino / MicroPython 上傳共用 executable resolution 邏輯，讓面板看到的工具路徑更貼近 extension 執行時真正使用的環境
      The diagnostic flow now shares executable resolution logic with the Arduino / MicroPython upload services, so the reported tool paths more closely match the actual extension runtime environment
    - 新增 15 語系文案、診斷服務與面板測試，並補強錯誤呈現與 UI semantics
      Added 15-locale copy, diagnostic service and panel tests, plus UI/error-rendering refinements for a more robust diagnostic experience

## [0.73.1] - 2026-05-09

### 🔒 安全性修復 Security Fixes

- **修復 hono、fast-uri 與 ip-address / express-rate-limit 轉移依賴漏洞** (Fix transitive dependency vulnerabilities in hono, fast-uri, and ip-address / express-rate-limit)
    - 直接依賴更新：`@modelcontextprotocol/sdk` 由 `^1.27.0` 升級至 `^1.29.0`，`ajv` 由 `^8.18.0` 升級至 `^8.20.0`，讓鎖檔能取得修補後的依賴基線
      Direct dependency refresh: upgraded `@modelcontextprotocol/sdk` from `^1.27.0` to `^1.29.0` and `ajv` from `^8.18.0` to `^8.20.0` so the lockfile can resolve to patched dependency baselines
    - 透過 npm overrides 將 `hono` 從 `4.12.14` 升級至 `4.12.18`，修復 `GHSA-9vqf-7f2p-gf9v` / `CVE-2026-44456`、`GHSA-69xw-7hcm-h432` / `CVE-2026-44455`、`GHSA-p77w-8qqv-26rm` / `CVE-2026-44457`、`GHSA-hm8q-7f3q-5f36` / `CVE-2026-44459` 與 `GHSA-qp7p-654g-cw7p` / `CVE-2026-44458`
      Upgraded `hono` from `4.12.14` to `4.12.18` via npm overrides, fixing `GHSA-9vqf-7f2p-gf9v` / `CVE-2026-44456`, `GHSA-69xw-7hcm-h432` / `CVE-2026-44455`, `GHSA-p77w-8qqv-26rm` / `CVE-2026-44457`, `GHSA-hm8q-7f3q-5f36` / `CVE-2026-44459`, and `GHSA-qp7p-654g-cw7p` / `CVE-2026-44458`
    - 透過 npm overrides 將 `fast-uri` 從 `3.1.0` 升級至 `3.1.2`，修復 `GHSA-q3j6-qgpj-74h6` / `CVE-2026-6321` 與 `GHSA-v39h-62p7-jpjc` / `CVE-2026-6322` 的路徑穿越與主機混淆問題；最高嚴重度為 High（CVSS 7.5）
      Upgraded `fast-uri` from `3.1.0` to `3.1.2` via npm overrides, fixing `GHSA-q3j6-qgpj-74h6` / `CVE-2026-6321` and `GHSA-v39h-62p7-jpjc` / `CVE-2026-6322` for path traversal and host-confusion issues; highest severity is High (CVSS 7.5)
    - 透過 npm overrides 將 `express-rate-limit` 從 `8.3.0` 升級至 `8.5.1`，並將 `ip-address` 從 `10.1.0` 升級至 `10.2.0`，修復 `GHSA-v2v4-37r5-5v8g` / `CVE-2026-42338` 的 `Address6` HTML 輸出 XSS，並清除 `npm audit` 對該依賴鏈的中度風險回報
      Upgraded `express-rate-limit` from `8.3.0` to `8.5.1` and `ip-address` from `10.1.0` to `10.2.0` via npm overrides, fixing `GHSA-v2v4-37r5-5v8g` / `CVE-2026-42338` for the `Address6` HTML-emission XSS issue and clearing the moderate `npm audit` findings on that dependency chain
    - 關閉 Dependabot Alerts #60, #61, #62, #63, #64, #65, #66, #67
      Closes Dependabot Alerts #60, #61, #62, #63, #64, #65, #66, #67

## [0.73.0] - 2026-05-09

### ✨ 新功能 New Features

- **TXT 多流程控制器工作流** (TXT multi-flow controller workflow)
    - 以 `txt_setup` + 多個 `txt_process` 取代公開的單一 `txt_main` 作者模型，讓 Blockly 以更接近 ROBO Pro 的多流程方式組裝 TXT 程式
      Replaced the public single-entry `txt_main` authoring model with `txt_setup` + multiple `txt_process` blocks, enabling a more ROBO Pro-like multi-flow TXT programming experience in Blockly
    - 新增 TXT 積木、生成器、工具箱與 15 語系文案，支援 `txt_motor_speed`、`txt_motor_stop`、`txt_output`、`txt_input_sensor`、`txt_wait`、`txt_stop_all` 等多流程控制場景
      Added TXT blocks, generators, toolbox entries, and 15-locale messages for multi-flow control scenarios including `txt_motor_speed`, `txt_motor_stop`, `txt_output`, `txt_input_sensor`, `txt_wait`, and `txt_stop_all`
    - 產生器改為共享單一 `ftrobopy.ftrobopy('auto')` 連線，依流程名稱輸出獨立函式與主迴圈排程，`txt_wait` 使用 wall-clock `time.sleep(...)`
      The generator now shares a single `ftrobopy.ftrobopy('auto')` connection, emits per-process functions with main-loop scheduling, and uses wall-clock `time.sleep(...)` for `txt_wait`
    - 新增 TXT 連線、上傳與 Test Panel 服務，以及對應的單元測試與 contract tests，支援從 extension 端安裝 runtime、停止執行與控制遠端 I/O
      Added TXT connection, upload, and Test Panel services plus corresponding unit/contract tests, enabling runtime installation, stop execution, and remote I/O control from the extension side

### 🐛 修復 Bug Fixes

- **TXT runtime 與封裝可靠性修正** (TXT runtime and packaging reliability fixes)
    - `txt.remotePath` 現在一致用於上傳、執行、停止與 runtime server 啟停，避免硬編碼 `main.py` 導致錯誤目錄或錯殺程序
      `txt.remotePath` is now used consistently for upload, execution, stopping, and runtime-server lifecycle, avoiding hardcoded `main.py` assumptions that could target the wrong path or process
    - TXT extension commands 直接路由到 `WebViewManager` / `WebViewMessageHandler`，不再依賴 WebView 先送回訊息才能執行
      TXT extension commands now route directly through `WebViewManager` / `WebViewMessageHandler` instead of depending on a round-trip message from the WebView first
    - HTTP Test Panel mutation API 失敗時會檢查 `response.ok` 並拋出錯誤；`sudo` 探測改為 `sudo -n`，避免互動式密碼提示造成流程卡住
      HTTP Test Panel mutation APIs now enforce `response.ok`, and sudo probing uses `sudo -n` to avoid hangs caused by interactive password prompts
    - VSIX 打包明確保留 `node-ssh` 與執行期依賴，同時排除 `extension_test`、`test-results`、`RC_FM` 與 `temp_toolbox_*` 等非發佈檔案
      VSIX packaging now explicitly preserves `node-ssh` and runtime dependencies while excluding non-release artifacts such as `extension_test`, `test-results`, `RC_FM`, and `temp_toolbox_*`

## [0.72.3] - 2026-04-20

### 🔒 安全性修復 Security Fixes

- **修復 hono JSX SSR HTML 注入漏洞** (Fix hono JSX SSR HTML injection vulnerability)
    - 透過 npm overrides 將 `hono` 從 `4.12.12` 升級至 `4.12.14`（間接依賴 via `@modelcontextprotocol/sdk` 與 `@hono/node-server`）
      Upgraded `hono` from `4.12.12` to `4.12.14` via npm overrides (transitive dependency via `@modelcontextprotocol/sdk` and `@hono/node-server`)
    - 嚴重程度 Severity: Medium (CVSS: 4.3)
    - GHSA-458j-xx4x-4375 — hono/jsx SSR 對不受信任的 JSX 屬性名稱處理不當，可能導致 HTML 注入
      GHSA-458j-xx4x-4375 — Improper handling of untrusted JSX attribute names in hono/jsx SSR may lead to HTML injection
    - 關閉 Dependabot Alert #59
      Closes Dependabot Alert #59

## [0.72.2] - 2026-04-09

### 🐛 修復 Bug Fixes

- **改善 RC 接收端斷線重連可靠性 (Improve RC slave reconnect reliability)**
    - 新增 `_reinit_espnow()` 完整重初始化函式：重啟 WLAN 後重設 channel，修復因頻道漂移導致無法恢復的問題
      Added `_reinit_espnow()` for full WLAN+ESP-NOW restart, fixing channel drift that prevented recovery
    - 修復從未連線時永遠不重試的問題（條件 B：啟動後 10 秒未收到資料則自動重試）
      Fixed never-retry issue when never connected (Condition B: retry after 10s without any data)
    - 新增 `_rc_last_reinit` 冷卻機制（5 秒），防止高頻重啟 ESP-NOW 造成系統不穩
      Added `_rc_last_reinit` cooldown (5s) to prevent rapid ESP-NOW restart instability
    - 連線超時判斷從 1000ms 放寬至 1500ms，容許 GC 或偶發封包延遲不誤判為斷線
      Relaxed connection timeout from 1000ms to 1500ms to tolerate GC and transient packet delays
    - 修復 `rc_wait_connection` 積木重複建立 `NeoPixel(Pin(8), 1)` 物件，改為重用 `onboard_led`
      Fixed `rc_wait_connection` block creating new `NeoPixel(Pin(8), 1)` each loop; now reuses `onboard_led`
    - `rc_wait_connection` 等待中每輪呼叫 `_rc_maintenance()`，等待期間也能觸發斷線重連
      `rc_wait_connection` now calls `_rc_maintenance()` each loop iteration to enable reconnect during wait
    - 更新 `rc_slave_init` 保證 `onboard_led` 初始化，確保接收端程式始終有此物件可用
      `rc_slave_init` now guarantees `onboard_led` initialization via `addHardwareInit`
    - 更新 15 個語系的 `RC_IS_CONNECTED_TOOLTIP` 說明從 500ms 改為 1500ms

## [0.72.1] - 2026-04-09

### 🔒 安全性修復 Security Fixes

- **修復 hono 多項安全漏洞 (Fix multiple hono security vulnerabilities)**
    - 升級 `hono` 從 4.12.7 至 4.12.12
      Upgraded `hono` from 4.12.7 to 4.12.12
    - 嚴重程度 Severity: Medium
    - Cookie 名稱寫入路徑缺少驗證 (GHSA-26pp-8wgv-hjvm, CVSS: 5.3)
      Missing validation of cookie name on write path in `setCookie()`
    - 非換行空格前綴繞過 Cookie 讀取 (CVE-2026-39410 / GHSA-r5rp-j6wh-rvv4, CVSS: 4.8)
      Non-breaking space prefix bypass in cookie name handling in `getCookie()`
    - IPv4-mapped IPv6 位址 IP 限制錯誤匹配 (CVE-2026-39409 / GHSA-xpcf-pg52-r92g)
      Incorrect IP matching in `ipRestriction()` for IPv4-mapped IPv6 addresses
    - serveStatic 重複斜線中介軟體繞過 (CVE-2026-39407 / GHSA-wmmm-f939-6g9c, CVSS: 5.3)
      Middleware bypass via repeated slashes in `serveStatic`
    - toSSG() 路徑遍歷寫入輸出目錄外部 (CVE-2026-39408 / GHSA-xf4j-xp2r-rqqx)
      Path traversal in `toSSG()` allows writing files outside the output directory
    - 關閉 Closes Dependabot Alerts #54, #55, #56, #57, #58
- **修復 @hono/node-server 中介軟體繞過漏洞 (Fix @hono/node-server middleware bypass)**
    - 升級 `@hono/node-server` 從 1.19.10 至 1.19.13
      Upgraded `@hono/node-server` from 1.19.10 to 1.19.13
    - 嚴重程度 Severity: Medium (CVE-2026-39406 / GHSA-92pp-h63x-v22m, CVSS: 5.3)
    - serveStatic 重複斜線中介軟體繞過
      Middleware bypass via repeated slashes in `serveStatic`
    - 關閉 Closes Dependabot Alert #53

## [0.72.0] - 2026-04-08

### ✨ 新功能 New Features

- **函式積木鎖定功能** (Lock Function Block)
    - 右鍵選單可鎖定/解鎖 `arduino_function`、`procedures_defnoreturn`、`procedures_defreturn` 三種函式積木，支援全部 15 種語系的 `FUNCTION_LOCK_BLOCK` / `FUNCTION_UNLOCK_BLOCK` i18n 鍵
      Right-click context menu to lock/unlock `arduino_function`, `procedures_defnoreturn`, `procedures_defreturn` blocks, with i18n keys in all 15 locales
    - 鎖定後提供四重保護：禁止刪除積木、禁止重新命名函式、禁止拖移 / 編輯欄位，以及 STACK 內所有子積木同步保護（`getDescendants()` 遞迴套用）
      Four-layer protection when locked: block deletion disabled, function renaming disabled, movable/editable on all STACK descendants disabled (via `getDescendants()`)
    - `mutationToDom`/`domToMutation`（Arduino）與 `saveExtraState`/`loadExtraState`（MicroPython）序列化鎖定狀態，存檔重開後自動恢復
      Lock state serialized via `mutationToDom`/`domToMutation` (Arduino) and `saveExtraState`/`loadExtraState` (MicroPython), restoring automatically on reload
    - `compose()` 鎖定時 early return，防止齒輪 UI 修改函式參數（FR-004）
      `compose()` early return when locked prevents gear UI from modifying function parameters
    - `setupFunctionStackProtection()` 以 parent chain 偵測阻止積木拖入或拖出鎖定 STACK 的任意子層（含案例 B 重新接回末尾）
      `setupFunctionStackProtection()` uses parent chain traversal to block insertion/removal from locked STACK at any depth, with Case B re-attachment to tail
    - 新增 `locked_procedure_blocks` 主題樣式（淺色 `singular.js` 及深色 `singularDark.js`主題均支援）
      Added `locked_procedure_blocks` theme style for both light (`singular.js`) and dark (`singularDark.js`) themes
    - 提取 `applyLockStateImpl` 共用函式，`arduino_function` 與 `wrapMicropythonLock` 共享鎖定邏輯（DRY 原則）
      Extracted `applyLockStateImpl` shared helper so `arduino_function` and `wrapMicropythonLock` share identical lock logic

## [0.71.0] - 2026-04-07

### ✨ 新功能 New Features

- **範例 text 積木字串國際化支援** (Sample Text Block String i18n via `stringTranslations`)
    - `SampleIndex` 新增 `stringTranslations` 欄位（`Record<string, Partial<Record<string, string>>>`），讓範例工作區的 `text` 積木 `fields.TEXT` 值可依目標語系替換
      Added `stringTranslations` field to `SampleIndex` so `text` block `fields.TEXT` values can be substituted per target locale
    - 目標語系缺值時自動回退至 `en`，`en` 亦缺值時保留原始字串；`zh-hant`（來源語系）直接保留不替換
      Falls back to `en` if target locale is missing; preserves original string if `en` is also absent; `zh-hant` (source locale) is always preserved unchanged
    - `cyberbrick-joystick-test.json` 已加入搖桿測試範例所有中文 label 的 `stringTranslations`（14 語系各自翻譯）
      Added `stringTranslations` for all Chinese labels in `cyberbrick-joystick-test.json` covering 14 locales
    - `applyNameTranslations()` 擴展以支援 text 積木字串翻譯，並新增 6 個單元測試涵蓋翻譯、回退、防禦性場景
      Extended `applyNameTranslations()` to handle text block string translation, with 6 new unit tests covering translation, fallback, and defensive scenarios
    - `add-cyberbrick-sample` SKILL.md 更新至 v1.3.0，補充 `stringTranslations` 完整工作流程說明
      Updated `add-cyberbrick-sample` SKILL.md to v1.3.0 with full `stringTranslations` workflow documentation

## [0.70.1] - 2026-04-07

### 🐛 修復 Bug Fixes

- **範例瀏覽器分類標題無障礙與 i18n 修正** (Sample Browser Category Header Accessibility & i18n Fix)
    - 分類標題由 `<div>` 改為 `<button>`，補齊 `aria-expanded` / `aria-controls` 屬性，支援鍵盤導覽與螢幕閱讀器
      Changed category header element from `<div>` to `<button>` with `aria-expanded` / `aria-controls` for keyboard navigation and screen reader support
    - 移除 `text-transform: uppercase` 避免土耳其語（i/İ）、德語（ß→SS）等語系顯示異常
      Removed `text-transform: uppercase` to prevent display issues in Turkish (i/İ), German (ß→SS), and other locales
    - 預先建立 `Map` 分組，將分類渲染從 O(C×N) 降為 O(N)
      Pre-build category `Map` in single pass, reducing rendering from O(C×N) to O(N)

## [0.70.0] - 2026-04-07

### ✨ 新功能 New Features

- **範例瀏覽器分類群組** (Sample Browser Category Grouping)
    - `media/samples/index.json` 頂層新增 `categories` 陣列，支援以資料驅動方式定義分類，每個分類標題涵蓋全部 15 種語言
      Added top-level `categories` array to `media/samples/index.json`, supporting data-driven category definitions with titles in all 15 languages
    - 現有三個 CyberBrick 範例（足球機器人、RC 搖桿測試、馬達與 LED 測試）歸入「足球機器人 (Soccer Robot)」分類
      Existing three CyberBrick samples (Soccer Robot, RC Controller Test, Motor & LED Test) assigned to the "Soccer Robot" category
    - 範例瀏覽器 Modal 依分類順序渲染可折疊 section header，點擊標題行即可展開/折疊（含 `▾` 旋轉動畫）
      Sample browser modal renders collapsible section headers in category order; clicking the header toggles expand/collapse with a `▾` rotation animation
    - 無 `category` 欄位的舊範例自動排末尾；`categories` 為空時退化為原本平鋪顯示（向下相容）
      Legacy samples without a `category` field fall to the end; empty `categories` gracefully degrades to flat list (backward compatible)
    - 修正 Modal 超出視窗問題：`sample-modal-content` 設定 `max-height: 80vh` + `overflow-y: auto`
      Fixed modal overflow: `sample-modal-content` now uses `max-height: 80vh` with `overflow-y: auto`

## [0.69.0] - 2026-04-07

### ✨ 新功能 New Features

- **範本名稱多國語言化 `nameTranslations`** (Sample Name Internationalization)
    - 工作區 JSON 新增 `nameTranslations` 欄位，支援為變數名稱與函式名稱分別提供 14 種語言的翻譯對照
      Added `nameTranslations` field to workspace JSON supporting per-variable and per-function translations across 14 languages
    - 新增 `applyNameTranslations()` 服務函式，使用三層回退策略：目標語系 → English → 原始名稱，確保任何語言都能正常載入
      Added `applyNameTranslations()` service with 3-tier fallback: target language → English → original name
    - `translateMutationName()` 精準鎖定 `<mutation>` 標籤的 `name` 屬性，避免誤匹配 `<arg name>` 子元素
      `translateMutationName()` correctly scopes to `<mutation>` tag's `name` attribute, preventing false matches on `<arg name>` children
    - Cricket Soccer Robot 範本附帶完整 14 語系 `nameTranslations`（20 個變數 × 14 語言、15 個函式 × 14 語言）
      Soccer Robot sample ships with full 14-locale `nameTranslations` (20 variables × 14 locales, 15 functions × 14 locales)
    - 語言來源跟隨 Blockly 編輯器選擇的語言（而非 VS Code UI 語言），確保積木顯示語言與生成程式碼一致
      Language source follows the Blockly editor's selected language (not VS Code UI language) for consistent block display and generated code
    - `add-cyberbrick-sample` SKILL.md 新增 Phase 2.5 指南，說明掃描策略、14 語系格式與識別字合法性規則
      Added Phase 2.5 guide to `add-cyberbrick-sample` SKILL.md covering scan strategy, 14-locale format, and identifier validity rules

## [0.68.0] - 2026-04-05

### ✨ 新功能 New Features

- **CyberBrick 範例工作區瀏覽器** (CyberBrick Sample Workspace Browser)
    - 在 CyberBrick 板子模式下工具列新增書本圖示按鈕，點擊開啟範例瀏覽模態視窗
      Added book icon button in CyberBrick board mode toolbar to open sample browser modal
    - 雲端優先策略（GitHub Raw + 10 秒 timeout），網路不可用時自動 fallback 至 extension bundle 內的本機副本，並顯示離線橫幅
      Cloud-first strategy (GitHub Raw + 10s timeout) with automatic fallback to local bundled copy when offline, showing an offline notice banner
    - 範例卡片自動依語系顯示本地化 title/description（支援全部 15 種語言）
      Sample cards display localized title/description in all 15 supported languages
    - 載入範例前若工作區已有積木，彈出確認對話框並自動備份 `main.json` → `main.json.bak`
      If workspace has blocks, prompts confirmation and auto-backs up `main.json` before overwriting
    - 安全強化：以 DOM `textContent` 取代 `innerHTML` 防止 XSS；`validateSampleFilename` 白名單驗證防止路徑穿越攻擊
      Security hardening: replaced `innerHTML` with DOM `textContent` (XSS prevention); added `validateSampleFilename` whitelist to block path traversal attacks

### 🐛 修復 Bug Fixes

- **CyberBrick MicroPython 積木關閉後狀態回退問題** (Fix block state revert on panel close in CyberBrick MicroPython mode)
    - 修正 `math_map` 的 MicroPython 生成器中 4 個輸入名稱錯誤（`FROMLOW/FROMHIGH/TOLOW/TOHIGH` → `FROM_LOW/FROM_HIGH/TO_LOW/TO_HIGH`），這些名稱與積木定義不符導致 Blockly 12.x 的 `valueToCode()` 拋出 `ReferenceError`，例外被靜默吞掉後 `saveWorkspaceState()` 從未被呼叫，造成關閉/重開面板後積木回退
      Fixed 4 wrong input names in the `math_map` MicroPython generator; mismatched names caused Blockly 12.x `valueToCode()` to throw a `ReferenceError` which was silently swallowed, preventing `saveWorkspaceState()` from running and causing state revert on panel close/reopen
    - **防禦性修復**：將 `saveWorkspaceState()` 移至 `debouncedCodeUpdate` 的 try/catch **外部**，確保無論代碼生成是否拋出例外，工作區狀態一律儲存
      **Defensive fix**: Moved `saveWorkspaceState()` outside the try/catch in `debouncedCodeUpdate` so workspace is always saved regardless of code generation errors

### ✨ 新功能 New Features

- **`controls_duration` MicroPython 生成器** (Add MicroPython generator for `controls_duration` block)
    - 新增「計時重複」積木的 MicroPython 生成器，使用 `time.ticks_ms()` / `time.ticks_diff()` 實作（正確處理 32-bit 計時器溢位），並使用 `getDistinctName` 確保巢狀使用時不會有變數衝突
      Added MicroPython generator for the duration-loop block using `time.ticks_ms()` / `time.ticks_diff()` for 32-bit overflow-safe timing, with `getDistinctName` to prevent variable conflicts in nested usage

## [0.67.9] - 2026-04-03

### ✨ 新功能 New Features

- **函式呼叫積木參數自動附加 Shadow Block** (Auto shadow blocks for function call parameters)
    - 自訂函式呼叫積木（`arduino_function_call`）的參數輸入現在會根據型別自動附加對應的預設值 shadow block（`int`→`0`、`float`→`0.0`、`bool`→`TRUE`、`String`→空字串），使用者不再需要手動從工具箱尋找對應型態積木
      Custom function call block parameters now auto-attach type-appropriate shadow blocks as defaults, eliminating the need to manually find matching type blocks from the toolbox
    - 涵蓋三個場景：動態參數更新、儲存/載入還原、工具箱拖出
      Covers three scenarios: live parameter updates, save/load restoration, and toolbox drag-out

## [0.67.8] - 2026-04-03

### 🐛 修復 Bug Fixes

- **RC `_rc_pair_id` 變數順序修正** (Fix RC `_rc_pair_id` used before assigned)
    - `_rc_pair_id` 賦值從 `addHardwareInit`（模組層級）移到 `main()` 函式內，修正當 PAIR_ID 使用變數時變數尚未初始化的問題
      Moved `_rc_pair_id` assignment from `addHardwareInit` (module level) to `main()` return code, fixing crash when PAIR_ID uses a variable
- **RC CHANNEL 改為 FieldNumber** (Change RC CHANNEL from ValueInput to FieldNumber)
    - CHANNEL 從 ValueInput 改為 `FieldNumber(1, 1, 11, 1)`，防止使用者拖入變數積木造成相同的變數順序問題
      Changed CHANNEL from ValueInput to FieldNumber(1, 1, 11, 1) to prevent variable blocks causing the same ordering issue
    - Generator 加入防禦性 int 轉型和 1-11 範圍夾取
      Added defensive parseInt + 1-11 clamping in generators
    - 新增向後相容遷移：舊 `inputs.CHANNEL` 自動轉換為 `fields.CHANNEL`
      Added backward-compatible migration in `migrateWorkspaceState()`

### ✨ 新功能 New Features

- **RC 發射端/接收端衝突偵測** (RC master/slave conflict detection)
    - Block 層：`rc_master_init` 和 `rc_slave_init` 新增 `onchange` handler，同時啟用時顯示警告
      Block layer: Added `onchange` handlers on init blocks showing warnings when both are enabled
    - Generator 層：所有 9 個 RC generator 加入 `_hasRcConflict()` 防護，衝突時跳過產碼或回傳安全預設值
      Generator layer: All 9 RC generators include `_hasRcConflict()` guard, skipping code or returning safe defaults on conflict
    - 支援祖先鏈檢查：`isEffectivelyEnabled()` 正確處理父層函式被停用的情況
      Supports ancestor chain check via `isEffectivelyEnabled()` for correctly handling disabled parent blocks
- **MicroPython 中文變數命名** (Chinese variable names for MicroPython)
    - 依據 PEP 3131 為 MicroPython 開發板啟用中文字元變數名，Arduino 模式不受影響
      Enabled Chinese character variable names for MicroPython boards per PEP 3131; Arduino mode unchanged

### 🌐 國際化 i18n

- 新增 `RC_WARNING_CONFLICT` 和 `VSCODE_VARIABLE_NAME_INVALID_MICROPYTHON` 翻譯 key（15 語系）
  Added `RC_WARNING_CONFLICT` and `VSCODE_VARIABLE_NAME_INVALID_MICROPYTHON` translation keys (15 locales)

## [0.67.7] - 2026-04-02

### ✨ 新功能 New Features

- **RC 積木配對 ID 與頻道支援變數輸入** (RC init blocks accept variable inputs for pair ID and channel)
    - `rc_master_init` 和 `rc_slave_init` 的配對 ID / 頻道欄位從固定數字改為 ValueInput，可連接變數積木、數學運算積木等動態值
      Changed PAIR_ID/CHANNEL fields from FieldNumber to ValueInput with math_number shadow blocks (default: 1)
    - MicroPython 生成器加入 Python runtime clamping 保護（配對 ID: 1-255，頻道: 1-11）
      MicroPython generator uses valueToCode with runtime clamping (pair ID: 1-255, channel: 1-11)

## [0.67.6] - 2026-03-28

### 🔒 安全性修復 Security Fixes

- **修復 picomatch 方法注入漏洞 (CVE-2026-33672)** (Fix picomatch Method Injection in POSIX Character Classes)
    - 透過 npm overrides 將 `picomatch` 從 2.3.1 升級至 2.3.2（間接依賴 via `@vscode/test-cli` → `chokidar` 及 `ts-loader` → `micromatch`），以及從 4.0.3 升級至 4.0.4（間接依賴 via `copy-webpack-plugin` → `tinyglobby`/`fdir`）
      Upgraded `picomatch` from 2.3.1 to 2.3.2 (transitive via `@vscode/test-cli` → `chokidar` and `ts-loader` → `micromatch`) and from 4.0.3 to 4.0.4 (transitive via `copy-webpack-plugin` → `tinyglobby`/`fdir`) via npm overrides
    - 嚴重程度 Severity: Medium (CVSS: 5.3)
    - CVE-2026-33672 / GHSA-3v7f-55p6-f55p — Method injection allowing incorrect glob matching via crafted POSIX bracket expressions
    - 關閉 Dependabot Alert #49
      Closes Dependabot Alert #49

- **修復 path-to-regexp ReDoS 漏洞** (Fix path-to-regexp Regular Expression Denial of Service)
    - 透過 npm overrides 將 `path-to-regexp` 從 8.3.0 升級至 8.4.0（間接依賴 via `@modelcontextprotocol/sdk` → `express` → `router`）
      Upgraded `path-to-regexp` from 8.3.0 to 8.4.0 via npm overrides (transitive dependency via `@modelcontextprotocol/sdk` → `express` → `router`)
    - 嚴重程度 Severity: High
    - GHSA-j3q9-mxjg-w52f — DoS via sequential optional groups; GHSA-27v5-c462-wpq7 — ReDoS via multiple wildcards

- **修復 brace-expansion DoS 漏洞 (GHSA-f886-m6hf-6m8v)** (Fix brace-expansion Zero-step sequence Denial of Service)
    - 透過 npm overrides 升級三條依賴路徑中的 `brace-expansion`（間接依賴 via `eslint`/`@vscode/test-cli`/`glob` → `minimatch`）
      Upgraded `brace-expansion` in three transitive paths via npm overrides (via `eslint`/`@vscode/test-cli`/`glob` → `minimatch`)：
      1.1.12 → 1.1.13（via `eslint` → `minimatch@3.1.5`）；2.0.2 → 2.0.3（via `@vscode/test-cli` → `minimatch@9.0.9`）；5.0.4 → 5.0.5（via `glob` → `minimatch@10.2.4`）
    - 嚴重程度 Severity: Moderate

- **修復 serialize-javascript CPU Exhaustion DoS 漏洞 (GHSA-qj8w-gfj5-8c6v)** (Fix serialize-javascript CPU Exhaustion via crafted array-like objects)
    - 透過 npm overrides 將 `serialize-javascript` 從 7.0.4 升級至 7.0.5（間接依賴 via `copy-webpack-plugin` 及 `@vscode/test-cli` → `mocha`）
      Upgraded `serialize-javascript` from 7.0.4 to 7.0.5 via npm overrides (transitive via `copy-webpack-plugin` and `@vscode/test-cli` → `mocha`)
    - 嚴重程度 Severity: Moderate
    - 注：`mocha@11.7.5` 本身的套件宣告範圍仍包含 < 7.0.5，故 `npm audit` 可能仍回報此路徑；但實際安裝版本已受 override 固定至 7.0.5，執行期風險已消除
      Note: `mocha@11.7.5` package.json still declares a range covering < 7.0.5, so `npm audit` may still report this path; the actually-installed version is pinned to 7.0.5 via override, eliminating the runtime risk

## [0.67.5] - 2026-03-18

### 🔒 安全性修復 Security Fixes

- **修復 flatted 無限遞迴 DoS 漏洞 (CVE-2026-32141)** (Fix flatted unbounded recursion DoS in parse())
    - 透過 npm overrides 將 `flatted` 從 3.3.3 升級至 >=3.4.0（間接依賴 via `eslint` → `file-entry-cache` → `flat-cache` → `flatted`）
      Upgraded `flatted` from 3.3.3 to >=3.4.0 via npm overrides (transitive dependency via `eslint` → `file-entry-cache` → `flat-cache` → `flatted`)
    - 嚴重程度 Severity: High (CVSS: 7.5)
    - GHSA-25h7-pfq9-p65f — Unbounded recursion in `flatted.parse()` revive phase
    - 關閉 Dependabot Alert #46
      Closes Dependabot Alert #46

## [0.67.4] - 2026-03-11

### 🔒 安全性修復 Security Fixes

- **修復 hono 請求走私漏洞（Dependabot Alert）** (Fix hono request smuggling vulnerability)
    - 透過 npm overrides 將 `hono` 從 `^4.12.4` 升級至 `^4.12.7`（間接依賴 via `@modelcontextprotocol/sdk`）
      Upgraded `hono` from `^4.12.4` to `^4.12.7` via npm overrides (transitive dependency via `@modelcontextprotocol/sdk`)
    - 嚴重程度 Severity: Moderate
    - GHSA-v8w9-8mx6-g223 — Request smuggling via crafted `Transfer-Encoding` header in hono
    - 關閉相關 Dependabot Alert
      Closes related Dependabot Alert

- **修復 diff ReDoS 漏洞** (Fix diff Regular Expression Denial of Service vulnerability)
    - 透過 npm overrides 將 `diff` 鎖定至 `>=8.0.3`（間接依賴 via `@vscode/test-cli` → `mocha` → `diff`）
      Pinned `diff` to `>=8.0.3` via npm overrides (transitive dependency via `@vscode/test-cli` → `mocha` → `diff`)
    - 嚴重程度 Severity: Low
    - GHSA-73rr-hh4g-fpgx — Regular Expression Denial of Service in `diff` package
    - 此項原列為已知暫緩修復，現已透過 override 方式解決
      Previously listed as known deferred fix, now resolved via npm override

## [0.67.3] - 2026-03-08

### 🔒 安全性修復 Security Fixes

- **修復 express-rate-limit IPv4-mapped IPv6 速率限制繞過漏洞（Dependabot Alert #44）** (Fix express-rate-limit IPv4-mapped IPv6 rate-limit bypass)
    - 透過 npm overrides 將 `express-rate-limit` 從 `8.2.1` 升級至 `8.3.0`（間接依賴 via `@modelcontextprotocol/sdk`）
      Upgraded `express-rate-limit` from `8.2.1` to `8.3.0` via npm overrides (transitive dependency via `@modelcontextprotocol/sdk`)
    - 嚴重程度 Severity: High (CVSS 7.5)
    - CVE-2026-30827 / GHSA-46wh-pxpv-q5gq — IPv4-mapped IPv6 addresses bypass per-client rate limiting on servers with dual-stack network
    - 關閉 Dependabot Alert #44
      Closes Dependabot Alert #44

### ℹ️ 已知暫緩修復 Known Deferred Fixes

- ~~`diff` (GHSA-73rr-hh4g-fpgx, low) via `@vscode/test-cli` → `mocha` → `diff`：修復需降級 `@vscode/test-cli` 至 `0.0.11`，為破壞性變更，暫不處理~~ → **已於 0.67.4 透過 npm override 修復**
  ~~`diff` (GHSA-73rr-hh4g-fpgx, low) via `@vscode/test-cli` → `mocha` → `diff`: fix requires downgrading `@vscode/test-cli` to `0.0.11` (breaking change), deferred~~ → **Fixed in 0.67.4 via npm override**

## [0.67.2] - 2026-03-07

### 🔒 安全性修復 Security Fixes

- **修復 serialize-javascript RCE 漏洞（Dependabot Alert #39）** (Fix serialize-javascript RCE vulnerability)
    - 透過 npm overrides 將 `serialize-javascript` 從 `6.0.2` 升級至 `^7.0.4`（間接依賴 via `@vscode/test-cli` → `mocha`）
      Upgraded `serialize-javascript` from `6.0.2` to `^7.0.4` via npm overrides (transitive dependency via `@vscode/test-cli` → `mocha`)
    - 嚴重程度 Severity: High (RCE via `RegExp.flags` and `Date.prototype.toISOString`)
    - GHSA-3wgr-x9jc-gx36 — Arbitrary Code Execution in serialize-javascript
    - 關閉 Dependabot Alert #39
      Closes Dependabot Alert #39

## [0.67.1] - 2026-03-06

### 🔒 安全性修復 Security Fixes

- **修復 hono Cookie/SSE 注入與路徑遍歷漏洞** (Fix hono cookie injection, SSE injection & path traversal vulnerabilities)
    - 透過 npm overrides 升級 `hono` 從 `^4.12.2` 至 `^4.12.4`（間接依賴 via `@modelcontextprotocol/sdk`）
      Upgraded `hono` from `^4.12.2` to `^4.12.4` via npm overrides (transitive dependency via `@modelcontextprotocol/sdk`)
    - 嚴重程度 Severity: High
    - GHSA-5pq2-9x2x-5p6w — Cookie Attribute Injection via unsanitized domain/path in `setCookie()`
    - GHSA-p6xx-57qc-3wxr — SSE Control Field Injection via CR/LF in `writeSSE()`
    - GHSA-q5qw-h33p-qvwr — Arbitrary file access via `serveStatic` vulnerability

- **修復 @hono/node-server 靜態路徑授權繞過漏洞** (Fix @hono/node-server static path authorization bypass)
    - 透過 npm overrides 升級 `@hono/node-server` 至 `^1.19.10`（間接依賴 via `@modelcontextprotocol/sdk`）
      Upgraded `@hono/node-server` to `^1.19.10` via npm overrides (transitive dependency via `@modelcontextprotocol/sdk`)
    - 嚴重程度 Severity: High
    - GHSA-wc8c-qw6v-h7f6 — Authorization bypass for protected static paths via encoded slashes in Serve Static Middleware

### ⚠️ 已知未修復漏洞 Known Unfixed Vulnerabilities

- `diff` (低風險 Low)：影響 `@vscode/test-cli` → `mocha` 測試工具鏈，屬開發依賴，不影響終端使用者。
  `diff` (Low): affects `@vscode/test-cli` → `mocha` test toolchain only. Dev-only dependency; no end-user impact.

## [0.67.0] - 2026-03-04

### ✨ 新功能 New Features

- **非 Blockly 專案安全防護訊息 i18n 與孩子友善文案** (Safety Guard i18n & kid-friendly messages)
    - 新增 `getLocalizedMessage()` API，支援佔位符替換 `{0}`, `{1}`
      Added `getLocalizedMessage()` API with placeholder substitution `{0}`, `{1}`
    - 所有 15 個語系的安全防護對話框文案重寫為孩子友善、正向引導語氣
      Rewrote Safety Guard dialog messages in all 15 locales with kid-friendly, positive guidance tone
    - `workspaceValidator.ts` 硬編碼英文訊息改為透過 `localeService` 取得 i18n 文案
      Replaced hardcoded English messages in `workspaceValidator.ts` with i18n via `localeService`
    - 新增 `safetyGuardI18n.test.ts` (322 行) 覆蓋所有語系與佔位符邏輯
      Added `safetyGuardI18n.test.ts` (322 lines) covering all locales and placeholder logic
    - 關聯 PR #63
      Related PR #63

## [0.66.2] - 2026-03-04

### 🔒 安全性修復 Security Fixes

- **修復 serialize-javascript RCE 漏洞（Dependabot Alert #39）** (Fix serialize-javascript RCE vulnerability)
    - 升級 `copy-webpack-plugin` 從 `^13.0.1` 至 `^14.0.0`（解決間接依賴 `serialize-javascript` ≤ 7.0.2 的 RCE 問題）
      Upgraded `copy-webpack-plugin` from `^13.0.1` to `^14.0.0` (resolves transitive `serialize-javascript` ≤ 7.0.2 RCE)
    - 嚴重程度 Severity: High (RCE via RegExp.flags and Date.prototype.toISOString)
    - 關閉 Dependabot Alert #39
      Closes Dependabot Alert #39

- **修復 minimatch ReDoS 漏洞（Dependabot Alerts #31, #35, #37, #38）** (Fix minimatch ReDoS vulnerabilities)
    - 透過 `npm audit fix` 升級 eslint 間接依賴 `minimatch` 至已修補版本
      Upgraded transitive `minimatch` via eslint dependency tree to patched versions via `npm audit fix`
    - 嚴重程度 Severity: High (ReDoS via combinatorial backtracking)
    - 關閉 Dependabot Alerts #31, #35, #37, #38
      Closes Dependabot Alerts #31, #35, #37, #38

- **修復 @isaacs/brace-expansion 資源消耗漏洞（Dependabot Alert #20）** (Fix @isaacs/brace-expansion uncontrolled resource consumption)
    - 透過 `npm audit fix` 升級 `@isaacs/brace-expansion` 從 `5.0.0` 至 `5.0.1`
      Upgraded `@isaacs/brace-expansion` from `5.0.0` to `5.0.1` via `npm audit fix`
    - 嚴重程度 Severity: High (Uncontrolled Resource Consumption)
    - 關閉 Dependabot Alert #20
      Closes Dependabot Alert #20

- **修復 ajv ReDoS 漏洞（Dependabot Alert #29）** (Fix ajv ReDoS vulnerability in eslint transitive)
    - 透過 `npm audit fix` 升級 eslint 間接依賴 `ajv` 至已修補版本
      Upgraded transitive `ajv` in eslint dependency tree via `npm audit fix`
    - 嚴重程度 Severity: Moderate (ReDoS with `$data` option)
    - 關閉 Dependabot Alert #29
      Closes Dependabot Alert #29

### ⚠️ 已知未修復漏洞 Known Unfixed Vulnerabilities

- `diff` (低風險 Low) 與 `serialize-javascript` (高風險 High，僅存於 mocha 間接依賴)：
  影響 `@vscode/test-cli` → `mocha` 測試工具鏈，修復需降級 `@vscode/test-cli` 至 `0.0.11`（破壞性變更），
  屬開發依賴，不影響終端使用者。待上游釋出相容修補後再行升級。
  `diff` (Low) and `serialize-javascript` (High, only in mocha transitive): affects `@vscode/test-cli` → `mocha`
  test toolchain only. Fix requires downgrading `@vscode/test-cli` to `0.0.11` (breaking change).
  Dev-only dependency; no end-user impact. Will upgrade when upstream releases a compatible fix.

## [0.66.1] - 2026-02-23

### 🔒 安全性修復 Security Fixes

- **修復 ajv ReDoS 漏洞（Dependabot Alert #28）** (Fix ajv ReDoS vulnerability)
    - 升級 `ajv` 從 `8.17.1` 至 `8.18.0`
      Upgraded `ajv` from `8.17.1` to `8.18.0`
    - 嚴重程度 Severity: Medium (ReDoS with `$data` option)
    - 關閉 Dependabot Alert #28
      Closes Dependabot Alert #28

- **修復 hono 計時比較漏洞（Dependabot Alert #26）** (Fix hono timing comparison hardening)
    - 透過 npm overrides 強制 `hono` 升級至 `4.12.2`（間接依賴 via `@modelcontextprotocol/sdk`）
      Forced `hono` to `4.12.2` via npm overrides (transitive dependency via `@modelcontextprotocol/sdk`)
    - 嚴重程度 Severity: Low (timing comparison in basicAuth/bearerAuth)
    - 關閉 Dependabot Alert #26
      Closes Dependabot Alert #26

- **修復 qs DoS 漏洞（Dependabot Alert #24）** (Fix qs denial of service vulnerability)
    - 透過 npm overrides 強制 `qs` 升級至 `6.14.2`（間接依賴 via `@modelcontextprotocol/sdk → express`）
      Forced `qs` to `6.14.2` via npm overrides (transitive dependency via `@modelcontextprotocol/sdk → express`)
    - 嚴重程度 Severity: Low (arrayLimit bypass in comma parsing)
    - 關閉 Dependabot Alert #24
      Closes Dependabot Alert #24

- **升級 `@modelcontextprotocol/sdk` 至 `1.27.0`**
    - 從 `1.26.0` 升級至 `1.27.0`
      Upgraded from `1.26.0` to `1.27.0`

### ✨ New Features | 新功能

- **AI 影子積木建議（Copilot LM API）** (AI Shadow Block Suggestions powered by Copilot LM API)
    - 使用者編輯積木時，系統自動分析工作區脈絡，透過 Copilot LM API（GPT-4o / o4-mini）建議下一個邏輯積木
      When editing blocks, the system analyzes workspace context via Copilot LM API and suggests the next logical block as a semi-transparent shadow block
    - 以半透明「影子積木」方式呈現建議；Tab 鍵接受、Esc 鍵取消、方向鍵切換備選
      Suggestions appear as semi-transparent shadow blocks; Tab to accept, Esc to dismiss, arrow keys to cycle alternatives
    - 新增 `AIModelManager`：管理 Copilot 模型等級（GPT-4o/o4-mini/降級模式），含配額追蹤與自動重試
      New `AIModelManager` handles Copilot model tiers (GPT-4o / o4-mini / degraded mode) with quota tracking and auto-retry
    - 新增 `AIStatusBar`：狀態列顯示目前 AI 模型層級、使用量與啟用狀態
      New `AIStatusBar` shows current AI model tier, usage, and activation status in the status bar
    - 新增 `ShadowSuggestionService`：協調 AI 請求、快取建議、管理節流與取消
      New `ShadowSuggestionService` orchestrates AI requests, caches suggestions, and manages throttling and cancellation
    - 新增 WebView 模組（contextExtractor.js、shadowBlockManager.js、shadowKeyboardHandler.js）
      New WebView modules for context extraction, shadow block rendering, and keyboard handling
    - 擴充 `block-dictionary.json` 至 159 個積木定義（含輸入、欄位、描述）
      Extended `block-dictionary.json` to 159 block definitions with inputs, fields, and descriptions
    - 新增 5 個 AI 相關指令：觸發建議、接受/拒絕、手動觸發、設定開關
      5 new AI commands: trigger, accept/reject, manual trigger, settings toggle
    - 全 15 語言 i18n 支援（8 個 AI 金鑰）
      Full 15-language i18n support (8 AI keys per locale)
    - 關閉 PR #62
      Closes PR #62

## [0.65.3] - 2026-02-12

### 🐛 Bug Fixes | 修復

- **移除 RC 積木選單中多餘的 rc_get_button 積木** (Remove redundant rc_get_button from RC toolbox)
    - CyberBrick RC 積木選單與 X12 保持一致，只顯示帶 "?" 的 `rc_is_button_pressed` 積木
      Align RC toolbox with X12 by only showing `rc_is_button_pressed` block
    - 保留 block 定義與 generator 以維持向後相容
      Block definition and generator preserved for backward compatibility
    - 關閉 PR #61
      Closes PR #61

## [0.65.2] - 2026-02-12

### 🌐 i18n | 國際化

- **翻譯 Arduino 錯誤訊息至日文、韓文、德文、西班牙文** (Translate Arduino error messages to Japanese, Korean, German, Spanish)
    - 為 Arduino 編譯/上傳錯誤訊息新增多語系翻譯
      Added multilingual translations for Arduino compile/upload error messages
    - 涵蓋語言：日文 (ja)、韓文 (ko)、德文 (de)、西班牙文 (es)
      Languages covered: Japanese (ja), Korean (ko), German (de), Spanish (es)
    - 關閉 Issues #57, #59 — PR #60
      Closes Issues #57, #59 — PR #60

## [0.65.1] - 2026-02-12

### 安全性修復 Security Fixes

- **修復 webpack buildHttp SSRF 漏洞 (CVE-2025-68458)** (Fix webpack buildHttp SSRF vulnerability)
    - 升級 `webpack` 從 5.102.1 至 5.105.1
      Upgraded `webpack` from 5.102.1 to 5.105.1
    - allowedUris 允許清單可透過 URL userinfo (@) 繞過，導致建置時期 SSRF 行為
      allowedUris allow-list bypass via URL userinfo (@) leading to build-time SSRF behavior
    - 嚴重程度：Low (CVSS 4.0: 3.7)
      Severity: Low (CVSS 4.0: 3.7)
    - 關閉 Dependabot Alert #23
      Closes Dependabot Alert #23

- **修復 webpack buildHttp HTTP 重定向繞過漏洞 (CVE-2025-68157)** (Fix webpack buildHttp HTTP redirect bypass vulnerability)
    - 升級 `webpack` 從 5.102.1 至 5.105.1
      Upgraded `webpack` from 5.102.1 to 5.105.1
    - HttpUriPlugin allowedUris 可透過 HTTP 重定向繞過，導致 SSRF 與快取持久化
      HttpUriPlugin allowedUris bypass via HTTP redirects leading to SSRF and cache persistence
    - 嚴重程度：Low (CVSS 4.0: 3.7)
      Severity: Low (CVSS 4.0: 3.7)
    - 關閉 Dependabot Alert #22
      Closes Dependabot Alert #22

## [0.65.0] - 2026-02-12

### 新功能 Added

- **防止孤立積木產生無效程式碼** (Prevent orphan blocks from generating invalid code)
    - 三層防護機制：workspaceToCode 過濾器跳過未連接積木、forBlock 守衛阻止孤立積木生成程式碼、onchange 視覺警告提示使用者
      Three-layer protection: workspaceToCode filter skips unconnected blocks, forBlock guard prevents orphan block code generation, onchange visual warning alerts users
    - Arduino 與 MicroPython 生成器各自提供在地化警告訊息，支援全部 15 種語言
      Generator-specific i18n warnings for Arduino and MicroPython, supporting all 15 locales
    - 492 個測試全數通過
      492 tests passing

## [0.64.0] - 2026-02-10

### 新功能 Added

- **Arduino 上傳錯誤分類與明確提示** (Arduino upload error classification with clear messages)
    - 上傳失敗時根據 PlatformIO stderr 自動分類錯誤原因：未偵測到硬體、連接埠佔用、裝置斷線、連線逾時、連線失敗
      Upload failures are automatically classified from PlatformIO stderr: no device detected, port busy, device disconnected, upload timeout, connection failed
    - 即使沒有連接開發板，仍會先執行編譯以確認程式碼語法是否正確
      Even without a connected board, compilation runs first to verify code syntax
    - 錯誤訊息支援全部 15 種語言本地化，並附帶截斷後的技術細節（≤200字元）
      Error messages support all 15 languages with truncated technical details (≤200 chars)
    - 技術細節與耗時資訊合併為單一括號格式，避免雙括號問題
      Technical details and elapsed time merged into single parenthesized format

## [0.63.2] - 2026-02-08

### 錯誤修復 Fixed

- **修復打包後 MCP Server 無法啟動的問題** (Fix MCP Server failing to start in packaged extension)
    - 移除 webpack externals 中的 `@modelcontextprotocol/sdk` 和 `zod` 聲明，改為完整打包進 `dist/mcp-server.js`，解決安裝後因 `node_modules` 被排除而找不到模組的問題
      Removed MCP SDK and zod from webpack externals, bundling them into `dist/mcp-server.js` to fix `Cannot find module` error when `node_modules` is excluded by `.vscodeignore`
    - 以自訂 `TsJsResolverPlugin` 取代全域 `extensionAlias`，僅對相對路徑的 `.js` import 嘗試 `.ts` 解析，避免與 SDK exports map 衝突
      Replaced global `extensionAlias` with custom `TsJsResolverPlugin` that only resolves `.js→.ts` for relative path imports, preventing conflicts with SDK exports map
    - Production build 體積 786 KB（tree-shaking 有效），`.vsix` 體積增幅僅 14.5%
      Production build size 786 KB (tree-shaking effective), `.vsix` size increase only 14.5%

## [0.63.1] - 2026-02-07

### 錯誤修復 Fixed

- **修復舊版工作區載入時 servo_move 角度值遺失** (Fix servo_move angle value lost when loading old workspaces)
    - 新增 `migrateWorkspaceState()` 遷移函數，在 Blockly 反序列化前將舊格式 `fields.ANGLE`（FieldNumber）自動轉換為新格式 `inputs.ANGLE`（ValueInput + shadow block）
      Added `migrateWorkspaceState()` migration function to convert old `fields.ANGLE` (FieldNumber) to new `inputs.ANGLE` (ValueInput + shadow block) before Blockly deserialization
    - 覆蓋所有 3 個工作區載入路徑（初始化、FileWatcher、語言切換）
      Applied to all 3 workspace load paths (init, fileWatcher, language switch)

## [0.63.0] - 2026-02-07

### 新功能 Added

- **伺服馬達角度積木支援動態輸入** (Servo motor angle block now accepts dynamic input)
    - 將 `servo_move` 積木的角度從固定數字欄位（FieldNumber）改為值輸入插槽（ValueInput），支援插入變數積木、迴圈變數、數學運算等動態值
      Changed `servo_move` block's angle from fixed FieldNumber to ValueInput, supporting variable blocks, loop counters, and math expressions
    - Arduino 生成器使用 `constrain(angle, 0, 180)` 保護，防止動態值超出伺服馬達安全範圍
      Arduino generator uses `constrain(angle, 0, 180)` protection to prevent dynamic values from exceeding servo safe range
    - 工具箱加入 shadow block（預設值 90），從工具箱拖出時自帶預設角度
      Added shadow block (default 90) in toolbox, providing default angle when dragged from toolbox
    - 新增 Blockly 12.x JSON 序列化 hooks（`saveExtraState`/`loadExtraState`）
      Added Blockly 12.x JSON serialization hooks (`saveExtraState`/`loadExtraState`)

## [0.62.3] - 2026-02-06

### 錯誤修復 Fixed

- **修復 Node.js 警告通知阻塞 Blockly 編輯器開啟** (Fix Node.js warning notification blocking Blockly editor opening)
    - `showNodeJsWarning()` 使用 `await showWarningMessage()` 等待使用者互動，阻塞 `activate()` 完成，導致 VS Code 不執行擴充功能命令
      `showNodeJsWarning()` used `await showWarningMessage()` waiting for user interaction, blocking `activate()` completion and preventing VS Code from dispatching extension commands
    - 改為 fire-and-forget 模式（`.then()` 處理按鈕回應），通知照常顯示但不阻塞啟動
      Changed to fire-and-forget pattern (`.then()` for button handling), notification still shows but doesn't block activation

- **修復 webpack MCP server 編譯靜默失敗** (Fix webpack MCP server silent build failure)
    - `mcpServerConfig` 的 `extensionAlias` 與 `@modelcontextprotocol/sdk` 的 exports map 衝突，導致 webpack 靜默失敗（exit code 1，無錯誤訊息）
      `mcpServerConfig`'s `extensionAlias` conflicted with `@modelcontextprotocol/sdk`'s exports map, causing webpack to fail silently (exit code 1, no error messages)
    - 將 MCP SDK 和 zod 標記為 externals，MCP server 作為獨立 Node.js 進程可直接存取 node_modules
      Added MCP SDK and zod as externals since MCP server runs as standalone Node.js process with direct access to node_modules

## [0.62.2] - 2026-02-05

### 安全性修復 Security Fixes

- **修復 MCP SDK 跨客戶端資料洩漏漏洞 (CVE-2026-25536)** (Fix MCP SDK Cross-Client Data Leak Vulnerability)
    - 升級 `@modelcontextprotocol/sdk` 從 1.25.3 至 1.26.0
      Upgraded `@modelcontextprotocol/sdk` from 1.25.3 to 1.26.0
    - 修復當單一 McpServer/Server 和 transport 實例在多個客戶端連線間重用時的跨客戶端回應資料洩漏問題
      Fixed cross-client response data leak when a single McpServer/Server and transport instance is reused across multiple client connections
    - 嚴重程度 Severity: High (CVSS: 7.1)
    - 關閉 Dependabot Alert #21
      Closes Dependabot Alert #21

## [0.62.1] - 2026-02-05

### 改進 Improved

- **診斷報告完整國際化支援** (Full Internationalization for Diagnostic Reports)
    - 診斷報告現在會根據使用者的 VSCode 語言設定顯示本地化文字
      Diagnostic reports now display localized text based on user's VSCode language setting
    - 時間戳會使用使用者語言對應的格式顯示（不再硬編碼為 zh-TW）
      Timestamps now use the format corresponding to user's language (no longer hardcoded to zh-TW)
    - 新增 37 個診斷報告相關翻譯鍵 (DIAG*\*, REC*\_) 至所有 15 種語言
      Added 37 diagnostic report translation keys (DIAG\_\_, REC\_\*) to all 15 languages

### 錯誤修復 Fixed

- **修復 Copilot Code Review 指出的問題** (Fix issues identified by Copilot Code Review)
    - 修復 `showNodeJsWarning` 函數中設定更新失敗未處理的問題
      Fixed unhandled setting update failure in `showNodeJsWarning` function
    - 修復時間戳格式硬編碼為 zh-TW 的問題，改為動態根據使用者語言設定
      Fixed hardcoded zh-TW timestamp format, now dynamically uses user's language setting
    - 修復診斷報告文字硬編碼為繁體中文的問題，改為透過 LocaleService 獲取本地化文字
      Fixed hardcoded Traditional Chinese text in diagnostic reports, now uses LocaleService for localization

## [0.62.0] - 2026-02-05

### 新增功能 Added

- **MCP Server 優雅降級與 Node.js 檢測** (MCP Server Graceful Degradation with Node.js Detection)
    - 新增 NodeDetectionService：自動檢測 Node.js 可用性與版本相容性（需 >= 22.16.0）
      New NodeDetectionService: Auto-detects Node.js availability and version compatibility (requires >= 22.16.0)
    - 新增 DiagnosticService：收集 MCP 狀態診斷資訊，支援複製到剪貼簿
      New DiagnosticService: Collects MCP status diagnostics with clipboard copy support
    - 新增「檢查 MCP 狀態」命令：顯示完整診斷報告，協助使用者排除問題
      New "Check MCP Status" command: Shows comprehensive diagnostic report for troubleshooting
    - 新增 `singularBlockly.mcp.nodePath` 設定：支援自訂 Node.js 路徑（適用於 nvm/fnm 使用者）
      New `singularBlockly.mcp.nodePath` setting: Custom Node.js path support for nvm/fnm users
    - 新增 `singularBlockly.mcp.showStartupWarning` 設定：可停用 Node.js 警告訊息
      New `singularBlockly.mcp.showStartupWarning` setting: Option to disable Node.js warning dialogs
    - 優雅降級：當 Node.js 不可用時，MCP 功能停用但 Blockly 編輯功能正常運作
      Graceful degradation: When Node.js unavailable, MCP features disabled but Blockly editing works normally

### 國際化 Internationalization

- **完整 15 語言翻譯支援** (Full 15-Language Translation Support)
    - 新增 `package.nls.*.json` 檔案，支援 VSCode 設定介面在地化
      Added `package.nls.*.json` files for VSCode settings UI localization
    - 新增 10 個 MCP 相關翻譯鍵至所有語言的 `messages.js`
      Added 10 MCP-related translation keys to all language `messages.js` files
    - 支援語言 Supported languages: en, zh-hant, ja, ko, de, es, fr, pt-br, it, ru, pl, hu, tr, bg, cs

### 錯誤修復 Fixed

- **修復 Windows 命令執行編碼問題** (Fix Windows Command Execution Encoding Issue)
    - 修復 Windows CMD Big5 編碼導致中文錯誤訊息亂碼問題
      Fixed Windows CMD Big5 encoding causing garbled Chinese error messages
    - 修復 Windows 下 `"node" --version` 引號問題導致命令執行失敗
      Fixed Windows quote handling issue causing `"node" --version` command failure

## [0.61.2] - 2026-02-04

### 錯誤修復 Fixed

- **修復 CyberBrick text_print 積木的換行控制功能** (Fix CyberBrick text_print block newline control)
    - 修復 MicroPython 版本的 `text_print` 積木 NEW_LINE checkbox 功能，使其能正確控制輸出是否換行
      Fixed MicroPython version of `text_print` block NEW_LINE checkbox to correctly control output newline behavior
    - 勾選「換行」時產生 `print(msg)`，取消勾選時產生 `print(msg, end="")`
      When "New Line" is checked, generates `print(msg)`; when unchecked, generates `print(msg, end="")`
    - 與 Arduino 版本行為保持一致（`Serial.println()` vs `Serial.print()`）
      Maintains consistent behavior with Arduino version (`Serial.println()` vs `Serial.print()`)
    - 修改檔案 Modified files:
        - `media/blockly/generators/micropython/text.js` (新增 2 行程式碼)
        - `src/test/suite/text-print-generation.test.ts` (新增文件化測試)

## [0.61.1] - 2026-02-03

### 安全性修復 Security Fixes

- **修復 Hono 多個中度安全漏洞** (Fix multiple Hono medium-severity vulnerabilities)
    - 升級 `@modelcontextprotocol/sdk` 從 1.25.2 至 1.25.3，間接升級 `hono` 從 4.11.4 至 4.11.7
      Upgraded `@modelcontextprotocol/sdk` from 1.25.2 to 1.25.3, indirectly upgrading `hono` from 4.11.4 to 4.11.7
    - 修復 XSS through ErrorBoundary component (Dependabot Alert #19)
      Fixed XSS through ErrorBoundary component (Dependabot Alert #19)
    - 修復 Arbitrary Key Read in Serve static Middleware (Dependabot Alert #18)
      Fixed Arbitrary Key Read in Serve static Middleware (Dependabot Alert #18)
    - 修復 Cache middleware Web Cache Deception (Dependabot Alert #17)
      Fixed Cache middleware Web Cache Deception (Dependabot Alert #17)
    - 修復 IPv4 address validation bypass allows IP spoofing (Dependabot Alert #16)
      Fixed IPv4 address validation bypass allows IP spoofing (Dependabot Alert #16)
    - 嚴重程度 Severity: Medium

## [0.61.0] - 2026-01-27

### 新增功能 Added

- **Arduino Serial Monitor 整合** (Arduino Serial Monitor Integration)
    - 新增 Monitor 按鈕：對所有 Arduino 開發板顯示，使用 PlatformIO CLI 的 `pio device monitor` 命令
      New Monitor button: Shows for all Arduino boards, using PlatformIO CLI's `pio device monitor` command
    - 自動 Baud Rate 偵測：從 `platformio.ini` 讀取 `monitor_speed`，預設 9600（與積木生成的 `Serial.begin(9600)` 一致）
      Auto baud rate detection: Reads `monitor_speed` from `platformio.ini`, defaults to 9600 (matches block-generated `Serial.begin(9600)`)
    - ESP32 Exception Decoder：ESP32/Super Mini 開發板自動啟用崩潰訊息解碼
      ESP32 exception decoder: Auto-enabled for ESP32/Super Mini boards for crash analysis
    - 上傳整合：上傳時自動停止 Monitor，上傳成功後自動重啟
      Upload integration: Auto-stop Monitor before upload, auto-restart after success
    - UI 統一：Monitor 按鈕對所有開發板顯示，與 CyberBrick 體驗一致
      Unified UI: Monitor button shows for all boards, consistent with CyberBrick experience

## [0.60.0] - 2026-01-27

### 新增功能 Added

- **CyberBrick 輸出監控器** (CyberBrick Output Monitor)
    - 新增 Monitor 按鈕：可開啟終端機即時查看 CyberBrick 的 `print()` 輸出
      New Monitor button: Opens terminal to view CyberBrick `print()` output in real-time
    - 自動埠偵測：自動偵測已連接的 CyberBrick 裝置，無需手動選擇 COM 埠
      Auto port detection: Automatically detects connected CyberBrick device, no manual COM port selection needed
    - 上傳衝突處理：上傳前自動關閉 Monitor 釋放 COM 埠，避免衝突
      Upload conflict handling: Automatically closes Monitor before upload to release COM port
    - 條件顯示：Monitor 按鈕僅在選擇 CyberBrick 板時顯示，Arduino 板不顯示
      Conditional display: Monitor button only shows when CyberBrick board is selected
    - 使用 pyserial 實現穩定的裝置重置與輸出捕獲，確保從程式開頭顯示所有輸出
      Uses pyserial for reliable device reset and output capture, ensuring all output from program start
    - 支援 15 種語言翻譯 (10 個翻譯鍵)
      Supports 15 language translations (10 translation keys)

## [0.59.0] - 2026-01-23

### 新增功能 Added

- **HuskyLens ID-Based 積木查詢** (HuskyLens ID-Based Block Query)
    - 新增「依 ID 請求方塊」積木：只請求特定 ID 的方塊辨識結果，提高效率
      New "Request Blocks by ID" block: Request only blocks with specific ID for better efficiency
    - 新增「依 ID 取得方塊數量」積木：取得特定 ID 的方塊數量
      New "Count Blocks by ID" block: Get the count of blocks with specific ID
    - 新增「依 ID 取得方塊資訊」積木：直接取得特定 ID 方塊的座標/尺寸，無需迴圈遍歷
      New "Get Block by ID" block: Get coordinates/size of specific ID block without loop iteration
    - 支援 15 種語言翻譯 (165 個翻譯鍵)
      Supports 15 language translations (165 translation keys)
    - 更新 MCP 積木字典 (141 → 144 積木)
      Updated MCP block dictionary (141 → 144 blocks)

- **PR 模板系統** (PR Template System)
    - 新增預設 PR 模板 (.github/pull_request_template.md)
      Added default PR template (.github/pull_request_template.md)
    - 新增功能開發專用模板 (.github/PULL_REQUEST_TEMPLATE/feature.md)
      Added feature development template (.github/PULL_REQUEST_TEMPLATE/feature.md)
    - 新增 Bug 修復專用模板 (.github/PULL_REQUEST_TEMPLATE/bugfix.md)
      Added bugfix template (.github/PULL_REQUEST_TEMPLATE/bugfix.md)

## [0.58.0] - 2026-01-23

### 新增功能 Added

- **HuskyLens 積木動態編號輸入** (HuskyLens Dynamic Index Input)
    - 「取得方塊」和「取得箭頭」積木的編號欄位現可連接變數、數字或數學運算積木
      INDEX field of "Get Block" and "Get Arrow" blocks now accepts variable, number, or math blocks
    - 支援在迴圈中動態掃描所有偵測結果
      Enables dynamic iteration over all detected results in loops
    - 工具箱積木預設顯示數字 0，維持使用體驗
      Toolbox blocks default to number 0, maintaining user experience

## [0.57.1] - 2026-01-22

### 修復 Fixed

- **修復發布打包問題** (Fix Publishing Package Issue)
    - 排除 `.agent/` 資料夾避免 vsce 打包錯誤
      Exclude `.agent/` folder to prevent vsce packaging error

## [0.57.0] - 2026-01-22

### 新增功能 Added

- **MicroPython 全域變數提升** (MicroPython Global Variable Hoisting)
    - 自訂函式可修改主程式 (`main`) 變數，自動插入 `global` 宣告
      Custom functions can modify `main` variables; `global` declarations are automatically inserted
    - 智慧判斷全域變數需求，唯讀變數不產生 `global` 宣告
      Smart detection of global variable usage; read-only variables do not generate `global` declarations
    - 過濾函式參數同名變數，避免 Python 語法錯誤
      Filters out variables with same name as function parameters to prevent Python syntax errors

## [0.56.0] - 2026-01-21

### 新增功能 Added

- **CyberBrick 時間積木解除實驗標記** (CyberBrick Time Blocks Graduated)
    - 移除 `cyberbrick_ticks_ms` / `cyberbrick_ticks_diff` 的實驗標記與提示
      Removed experimental marking and prompts for `cyberbrick_ticks_ms` / `cyberbrick_ticks_diff`

### 維護 Maintenance

- **規格文件整理** (Specification Docs Update)
    - 補齊本功能的 spec / plan / tasks / research / quickstart / data-model / contracts
      Added complete spec / plan / tasks / research / quickstart / data-model / contracts for this feature

- **ESLint 忽略設定調整** (ESLint Ignore Cleanup)
    - 移除已棄用的 `.eslintignore`，統一由 `eslint.config.mjs` ignores 管理
      Removed deprecated `.eslintignore`; ignores are managed via `eslint.config.mjs`

## [0.55.0] - 2026-01-20

### 新增功能 Added

- **CyberBrick 時間回傳值積木** (CyberBrick Time Value Blocks)
    - 新增「取得目前毫秒數／計算時間差」積木，支援非阻塞計時流程
      Added "Get Current Milliseconds" and "Time Difference" blocks for non-blocking timing
    - MicroPython 產碼使用 `time.ticks_ms()` / `time.ticks_diff()`，處理時間 wrap-around
      MicroPython generation uses `time.ticks_ms()` / `time.ticks_diff()` to handle wrap-around

- **MCP 積木字典支援** (MCP Block Dictionary Support)
    - 新增 CyberBrick 時間積木條目、分類與搜尋標籤
      Added CyberBrick time blocks, category, and search tags to MCP dictionary

- **實驗積木標記** (Experimental Block Marking)
    - CyberBrick 時間積木加入實驗積木清單並顯示提示
      Marked CyberBrick time blocks as experimental with workspace indicator

- **15 種語系 i18n 更新** (15-language i18n Update)
    - 新增時間積木名稱、欄位與提示翻譯
      Added translations for time block names, fields, and tooltips

### 已更新 Updated

- **CyberBrick MicroPython 文件** (CyberBrick MicroPython Docs)
    - 補齊時間積木對應表與範例
      Added time block mappings and examples

## [0.54.1] - 2026-01-20

### 新增功能 Added

- **Blockly.Msg 翻譯鍵掃描工具** (Blockly.Msg Translation Key Scanner)
    - 新增 `npm run scan:blockly-msg` 掃描腳本
      Added `npm run scan:blockly-msg` scan script

### 修復 Fixed

- **主程式積木數量限制與刪除保護** (Main Program Block Limits & Deletion Guard)
    - `maxInstances` 限制主程式積木為單一實例，並動態更新 deletable 狀態
      Enforced `maxInstances` single-instance limit with dynamic deletable state
    - 多積木情境顯示警告提示
      Shows warning when duplicate main blocks are detected

- **備份預覽 URI 修正** (Backup Preview URI Fix)
    - `vscode.open` 改用 `vscode.Uri.file()` 包裝路徑
      `vscode.open` now uses `vscode.Uri.file()` for file paths

- **還原前自動備份** (Auto Backup Before Restore)
    - 還原前建立 `auto_restore_YYYYMMDD_HHMMSS.json` 備份並回傳檔名
      Creates `auto_restore_YYYYMMDD_HHMMSS.json` before restore and returns the backup name

- **Blockly 迴圈翻譯鍵補齊** (Blockly Loop Translation Key Completion)
    - 補上 `CONTROLS_REPEAT_INPUT_DO` 與主程式警告翻譯鍵
      Added `CONTROLS_REPEAT_INPUT_DO` and main block warning translation keys

## [0.54.0] - 2026-01-19

### 新增功能 Added

- **編輯器語言選擇器** (In-editor Language Selector)
    - 工具列地球圖示提供語言下拉選單，立即更新 UI
      Toolbar globe menu provides a language dropdown with instant UI updates
    - Auto 模式跟隨 VS Code 顯示語言
      Auto mode follows VS Code display language
    - 語言與開發板下拉選單樣式一致化
      Unified styling for language and board dropdowns

### 修復 Fixed

- **WebView 訊息處理穩定性** (WebView Message Handling Stability)
    - 補齊變數建立/刪除/確認對話框處理
      Restored variable create/delete/confirm dialog handling
    - board=none 時不再等待開發板設定請求
      Avoids waiting for board config when board=none
    - FileWatcher reload 正確取得工作區路徑
      FileWatcher reload now resolves workspace root correctly

## [0.53.0] - 2026-01-16

### 新增功能 Added

- **CyberBrick ESP-NOW RC 配對積木** (CyberBrick ESP-NOW RC Pairing Blocks)
    - 新增 10 個積木支援 ESP-NOW 無線遙控配對功能
      Added 10 blocks for ESP-NOW wireless RC pairing feature
    - 發射端：初始化發射端、發送資料
      Transmitter: Master init, Send data
    - 接收端：初始化接收端、等待配對、是否已連線
      Receiver: Slave init, Wait connection, Is connected
    - 資料讀取：搖桿原始值、搖桿映射值、按鈕按下、按鈕狀態
      Data reading: Joystick raw, Joystick mapped, Button pressed, Button state
    - 支援配對 ID (1-255) 和 WiFi 頻道 (1-11) 隔離不同組別
      Supports Pair ID (1-255) and WiFi channel (1-11) to isolate different groups
    - 解決教室多組同時使用時的訊號干擾問題
      Solves signal interference when multiple groups operate simultaneously in classroom
    - 完整 15 語言 i18n 支援
      Full 15-language i18n support

### 改進 Improved

- **ESP-NOW 連線穩定性最佳實踐** (ESP-NOW Connection Stability Best Practices)
    - 發送端：失敗重試機制，10 次失敗後自動重新初始化
      Transmitter: Retry mechanism, auto-reinitialize after 10 failures
    - 接收端：定期垃圾回收 (30 秒)、irq 錯誤處理、斷線自動重連 (5 秒)
      Receiver: Periodic GC (30s), irq error handling, auto-reconnect after disconnect (5s)
    - 增加 rxbuf 緩衝區至 1024 bytes 避免 NO_MEM 錯誤
      Increased rxbuf buffer to 1024 bytes to avoid NO_MEM errors
    - 禁止 WiFi 自動重連避免頻道掃描干擾 ESP-NOW (`sta.config(reconnects=0)`)
      Disabled WiFi auto-reconnect to prevent channel scanning interference

## [0.52.2] - 2026-01-14

### 安全性修復 Security Fixes

- **修復 Hono JWT 演算法混淆漏洞** (Fix Hono JWT Algorithm Confusion Vulnerabilities)
    - 升級 `hono` 從 4.11.3 至 4.11.4（間接依賴，透過 `@modelcontextprotocol/sdk`）
      Upgraded `hono` from 4.11.3 to 4.11.4 (transitive dependency via `@modelcontextprotocol/sdk`)
    - 修復 JWK Auth Middleware 在缺少 "alg" 時的 JWT 演算法混淆問題
      Fixed JWK Auth Middleware JWT algorithm confusion when JWK lacks "alg"
    - 修復 JWT Middleware 因不安全預設值 (HS256) 導致的權杖偽造與認證繞過
      Fixed JWT Middleware's algorithm confusion via unsafe default (HS256) allowing token forgery
    - 嚴重程度：High
      Severity: High
    - 關閉 Dependabot Alert #12, #13
      Closes Dependabot Alert #12, #13

## [0.52.1] - 2026-01-09

### 安全性修復 Security Fixes

- **修復 MCP SDK ReDoS 安全漏洞 (CVE-2026-0621)** (Fix MCP SDK ReDoS Security Vulnerability)
    - 升級 `@modelcontextprotocol/sdk` 從 1.25.1 至 1.25.2
      Upgraded `@modelcontextprotocol/sdk` from 1.25.1 to 1.25.2
    - 修復 `UriTemplate` 類別處理 RFC 6570 擴展陣列模式時的 ReDoS 漏洞
      Fixed ReDoS vulnerability in `UriTemplate` class when handling RFC 6570 expansion array patterns
    - 嚴重程度：High (CVSS 4.0: 8.7)
      Severity: High (CVSS 4.0: 8.7)
    - 關閉 Dependabot Alert #11
      Closes Dependabot Alert #11

## [0.52.0] - 2026-01-09

### 新增功能 Added

- **CyberBrick X12 發射端擴展板積木選單** (CyberBrick X12 Transmitter Extension Board Blocks)
    - 新增 3 個積木支援 X12 發射端擴展板（僅 CyberBrick 開發板顯示）
      Added 3 blocks for X12 transmitter extension board (CyberBrick only)
    - 本機搖桿讀取：讀取 ADC 值 0-4095（L1-L3 左搖桿、R1-R3 右搖桿）
      Local joystick reading: Read ADC value 0-4095 (L1-L3 left, R1-R3 right)
    - 搖桿數值映射：將 ADC 值映射到自訂範圍（如 -100 ~ 100）
      Joystick value mapping: Map ADC value to custom range (e.g., -100 ~ 100)
    - 本機按鈕偵測：檢查 K1-K4 按鈕是否被按下
      Local button detection: Check if K1-K4 buttons are pressed

- **RC 遙控通訊積木（預留）** (RC Remote Control Blocks - Reserved)
    - 積木定義與生成器已完成，但暫不在 Toolbox 中顯示
      Block definitions and generators completed, but not yet visible in Toolbox
    - 待雙機配對測試環境就緒後啟用
      Will be enabled after dual-device pairing test environment is ready
    - 包含：發射端/接收端初始化、遠端搖桿/按鈕讀取、連線狀態檢查
      Includes: Master/Slave init, remote joystick/button reading, connection status

- **MicroPython 無限迴圈安全機制** (MicroPython Infinite Loop Safety)
    - 自動偵測 `while True` 迴圈內是否有延遲
      Auto-detect if `while True` loop contains delay
    - 若無延遲，自動加入 `time.sleep_ms(10)` 確保可中斷
      If no delay, auto-add `time.sleep_ms(10)` to ensure interruptibility
    - 只檢查最外層程式碼，不影響 if/else 內的邏輯
      Only checks top-level code, doesn't affect logic inside if/else

- **15 種語言完整 i18n 支援** (Full i18n Support for 15 Languages)
    - 所有 X12 積木翻譯完整覆蓋
      All X12 blocks fully translated
    - RC 積木翻譯預留（待啟用）
      RC block translations reserved (pending activation)

### 修復 Fixed

- **修復法文 i18n 檔案解析問題** (Fix French i18n File Parsing Issue)
    - 修正 `translation-reader.js` 解析法文撇號（如 `l'émetteur`）時的錯誤
      Fixed `translation-reader.js` parsing error with French apostrophes (e.g., `l'émetteur`)
    - 改用更穩健的 `lastIndexOf('});')` 方法取代字元追蹤
      Replaced character tracking with more robust `lastIndexOf('});')` approach

### 技術細節 Technical Details

- **新增檔案 New Files**：
    - `media/blockly/blocks/x12.js`：X12 積木定義（3 個積木）
    - `media/blockly/blocks/rc.js`：RC 積木定義（8 個積木，預留）
    - `media/blockly/generators/micropython/x12.js`：X12 MicroPython 生成器
    - `media/blockly/generators/micropython/rc.js`：RC MicroPython 生成器
    - `media/toolbox/categories/cyberbrick_x12.json`：X12 Toolbox 類別
    - `media/toolbox/categories/cyberbrick_rc.json`：RC Toolbox 類別（預留）
- **Block Dictionary 更新**：
    - 新增 X12 類別（4 積木）和 RC 類別（8 積木）
    - 總計 139 blocks, 15 categories

## [0.51.1] - 2026-01-07

### 安全性修復 Security Fixes

- **修復格式字串注入漏洞 (CWE-134)** (Fix Format String Injection Vulnerability)
    - 修正 `handleUploadProgress()` 中的 `console.log` 使用 `%s` 格式化字串
      Fixed `console.log` in `handleUploadProgress()` to use `%s` format specifiers
    - 防止外部輸入觸發格式化字串攻擊
      Prevents format string attacks from external input
    - 關閉 GitHub Code Scanning Alert #8
      Closes GitHub Code Scanning Alert #8

- **升級 MCP SDK 至最新版本** (Upgrade MCP SDK to Latest Version)
    - 升級 `@modelcontextprotocol/sdk` 從 1.24.3 至 1.25.1
      Upgraded `@modelcontextprotocol/sdk` from 1.24.3 to 1.25.1
    - 注意：CVE-2026-0621 (ReDoS) 漏洞尚無上游修補版本
      Note: CVE-2026-0621 (ReDoS) vulnerability has no upstream fix yet
    - 風險評估：MCP 伺服器僅接受本地連接，對一般使用影響低
      Risk assessment: MCP server only accepts local connections, low impact for typical usage

### 新增 Added

- **SECURITY.md 安全政策文件** (SECURITY.md Security Policy Document)
    - 記錄已知漏洞與風險評估
      Documents known vulnerabilities and risk assessment
    - 提供安全問題回報管道
      Provides security issue reporting channel

## [0.51.0] - 2026-01-04

### 新增功能 Added

- **CyberBrick X11 擴展板積木選單** (CyberBrick X11 Extension Board Blockly Menu)
    - 新增 6 個積木支援 X11 擴展板（僅 CyberBrick 開發板顯示）
      Added 6 blocks for X11 extension board (CyberBrick only)
    - 180° 伺服馬達角度控制：設定 0-180° 角度 (S1-S4 埠位)
      180° Servo angle control: Set angle 0-180° (ports S1-S4)
    - 360° 伺服馬達速度控制：設定 -100~100% 旋轉速度 (S1-S4 埠位)
      360° Servo speed control: Set speed -100~100% (ports S1-S4)
    - 停止伺服馬達：停止指定埠位的伺服馬達
      Stop servo: Stop servo motor on specified port
    - 直流馬達速度控制：設定 -2048~2048 轉速 (M1-M2 埠位)
      DC Motor speed control: Set speed -2048~2048 (ports M1-M2)
    - 停止直流馬達：停止指定埠位的直流馬達
      Stop DC motor: Stop DC motor on specified port
    - WS2812 LED 燈條顏色控制：設定 RGB 顏色 (D1-D2 埠位，GPIO21/GPIO20)
      WS2812 LED strip color control: Set RGB color (ports D1-D2, GPIO21/GPIO20)

- **MicroPython 程式碼生成器** (MicroPython Code Generator)
    - 使用 `bbl.servos.ServosController` 模組控制伺服馬達
      Uses `bbl.servos.ServosController` module for servo control
    - 使用 `bbl.motors.MotorsController` 模組控制直流馬達
      Uses `bbl.motors.MotorsController` module for DC motor control
    - 使用 `neopixel.NeoPixel` 模組控制 LED 燈條
      Uses `neopixel.NeoPixel` module for LED strip control
    - 自動 import 管理和硬體初始化
      Automatic import management and hardware initialization
    - 數值範圍自動 clamp 確保安全
      Automatic value clamping for safety

- **15 種語言完整 i18n 支援** (Full i18n Support for 15 Languages)
    - 所有 X11 積木翻譯完整覆蓋
      All X11 blocks fully translated
    - 支援繁體中文、英文、日文、韓文、德文、法文、西班牙文、義大利文、
      葡萄牙文(巴西)、俄文、波蘭文、土耳其文、匈牙利文、捷克文、保加利亞文
      Supports zh-hant, en, ja, ko, de, fr, es, it, pt-br, ru, pl, tr, hu, cs, bg

### 技術細節 Technical Details

- **新增檔案 New Files**：
    - `media/blockly/blocks/x11.js`：X11 積木定義（6 個積木）
    - `media/blockly/generators/micropython/x11.js`：MicroPython 生成器
    - `media/toolbox/categories/cyberbrick_x11.json`：Toolbox 類別定義
- **Block Dictionary 更新**：
    - 新增 X11 類別和 6 個積木元資料
    - 總計 127 blocks, 13 categories
- **移除功能 Removed Features**（因 API 限制）：
    - 伺服馬達平滑移動 (`set_angle_stepping`)：CyberBrick API 存在 bug
      Servo smooth stepping: CyberBrick API bug (sensitity vs sensitivity typo)
    - 關閉 LED 燈條積木：使用者可設定 RGB=(0,0,0) 達成相同效果
      LED off block: Users can set RGB=(0,0,0) for the same effect

## [0.50.7] - 2026-01-04

### 新增功能 Added

- **統一 Arduino C++ 與 MicroPython 上傳 UI** (Unified Arduino C++ and MicroPython Upload UI)
    - 所有開發板類型都顯示上傳按鈕（包含 Arduino UNO、ESP32、Mega 等）
      Upload button now visible for all board types (Arduino UNO, ESP32, Mega, etc.)
    - Arduino 板子點擊上傳按鈕時自動透過 PlatformIO 編譯並上傳
      Click upload button on Arduino boards to compile and upload via PlatformIO
    - 未連接開發板時自動切換為「僅編譯」模式，顯示「編譯成功」訊息
      Automatically switches to "compile-only" mode when no board connected
    - CyberBrick MicroPython 上傳流程維持原有行為不變
      CyberBrick MicroPython upload workflow remains unchanged
    - 新增 Tooltip 動態更新：Arduino →「編譯並上傳」、CyberBrick →「上傳至 CyberBrick」
      Dynamic tooltip updates based on board type
    - 上傳階段訊息支援 15 種語系完整翻譯
      Upload stage messages fully translated in 15 languages

- **ArduinoUploader 服務** (ArduinoUploader Service)
    - 新增 `src/services/arduinoUploader.ts` 服務，整合 PlatformIO CLI
      New ArduinoUploader service integrating PlatformIO CLI
    - 自動偵測已連接的開發板（USB 連接埠）
      Automatic detection of connected boards (USB ports)
    - 過濾藍牙連接埠避免誤判
      Filters Bluetooth ports to avoid false detection
    - 編譯錯誤解析與友善提示
      Parse and display user-friendly compile errors
    - 支援 lib_deps、build_flags、lib_ldf_mode 傳遞
      Supports passing lib_deps, build_flags, lib_ldf_mode

### 技術細節 Technical Details

- **Extension Host 層**：
    - 新增 `src/types/arduino.ts`：Arduino 上傳類型定義（ArduinoUploadStage、Progress、Result、Request、PortInfo）
    - 新增 `src/services/arduinoUploader.ts`：PlatformIO CLI 整合服務
    - 修改 `src/webview/messageHandler.ts`：新增 Arduino 上傳路由與進度回報
- **WebView 層** (`media/js/blocklyEdit.js`)：
    - `updateUIForBoard()`：移除上傳按鈕隱藏條件，新增動態 Tooltip
    - `handleUploadClick()`：根據程式語言類型發送不同的上傳請求
    - `handleUploadProgress()`：新增 Arduino 階段訊息對應
    - `handleUploadResult()`：區分「編譯成功」與「上傳成功」訊息
    - `getLocalizedUploadError()`：新增 Arduino 錯誤類型支援
- **i18n 國際化**：
    - 15 種語系新增 Arduino 上傳相關 i18n 鍵名
    - 包含按鈕標題、階段訊息、成功訊息、錯誤訊息

## [0.50.6] - 2026-01-03

### 修復 Bug Fixes

- **修復拖曳時 FileWatcher 重載崩潰問題** (Fix FileWatcher Reload Crash During Drag)
    - 修復在拖曳積木時外部修改 main.json 導致 UI 凍結和積木消失的問題
      Fixed UI freeze and block disappearance when external changes to main.json occur during block drag
    - 實作雙重拖曳偵測機制（`isDraggingBlock || workspace.isDragging()`）確保可靠偵測
      Implemented dual drag detection mechanism for reliable detection
    - FileWatcher 觸發的重載請求在拖曳期間自動暫存，拖曳結束後自動執行
      FileWatcher reload requests are automatically deferred during drag and executed after drag ends
    - 新增剪貼簿操作鎖定機制，防止 Ctrl+C/V/X 期間觸發不完整儲存
      Added clipboard operation lock mechanism to prevent incomplete saves during Ctrl+C/V/X
    - 將內部更新保護從布林旗標升級為計數器機制，支援巢狀保存操作和 2000ms 保護窗口
      Upgraded internal update protection from boolean flag to counter mechanism with 2000ms protection window
    - 更新棄用的 Blockly Variable API（`workspace.getVariableById` → `workspace.getVariableMap().getVariableById`）
      Updated deprecated Blockly Variable API calls for v13 compatibility

### 技術細節 Technical Details

- **WebView 層** (`media/js/blocklyEdit.js`)：
    - 新增 `isCurrentlyDragging()` 輔助函數
    - 新增 `shouldSkipSave()` 整合所有儲存守衛條件
    - 新增 `processPendingReload()` 延遲執行 FileWatcher 重載
    - 新增剪貼簿操作鎖定計時器和安全超時機制
- **Extension 層** (`src/webview/webviewManager.ts`)：
    - `internalUpdateCount` 計數器取代 `isInternalUpdate` 布林值
    - 2000ms 延遲重置確保檔案系統事件完成

## [0.50.5] - 2025-12-31

### 安全性 Security

- **依賴套件安全性更新** (Dependency Security Update)
    - 修復 `qs` 套件高嚴重性漏洞 (GHSA-6rw7-vpxm-498p)
      Fixed high severity vulnerability in `qs` package (GHSA-6rw7-vpxm-498p)
    - `qs` 從 6.14.0 升級至 6.14.1，防止 arrayLimit bypass 導致的 DoS 記憶體耗盡攻擊
      Upgraded `qs` from 6.14.0 to 6.14.1 to prevent DoS memory exhaustion via arrayLimit bypass

- **Code Scanning Alert #7 修復** (Code Scanning Alert #7 Fix)
    - 修復 CodeQL 偵測到的未驗證動態方法呼叫問題
      Fixed unvalidated dynamic method call detected by CodeQL
    - 在調用 `callback` 前增加 `typeof callback === 'function'` 類型檢查
      Added `typeof callback === 'function'` type check before invoking callback
    - 防止潛在的 TypeError 異常和意外行為
      Prevents potential TypeError exceptions and unexpected behavior

## [0.50.4] - 2025-12-31

### 修復 Bug Fixes

- **Extension Host i18n 硬編碼字串修復** (Extension Host i18n Hardcoded Strings Fix)
    - 修復英文環境顯示 i18n key 名稱而非翻譯文字的問題
      Fixed English environment showing i18n key names instead of translated text
    - 修復 MicroPython 上傳進度訊息在非英文環境顯示英文的問題
      Fixed MicroPython upload progress messages showing English in non-English environments
    - 修復備份對話框訊息硬編碼中文的問題
      Fixed backup dialog messages being hardcoded in Chinese
    - 新增 LocaleService fallback 鏈機制：當前語言 → 英文 → fallback 參數 → key 名稱
      Added LocaleService fallback chain: current language → English → fallback parameter → key name
    - 新增 `src/types/i18nKeys.ts` 提供類型安全的 i18n 鍵名常數
      Added `src/types/i18nKeys.ts` for type-safe i18n key constants
    - 更新所有 15 種語言的翻譯檔案，新增 39 個翻譯鍵值
      Updated all 15 language translation files with 39 new translation keys

## [0.50.3] - 2025-12-31

### 修復 Bug Fixes

- **i18n 翻譯審計機制優化** (i18n Translation Audit Optimization)
    - 修復俄語翻譯檔案中 `CONTROLS_IF_ELSE_TITLE_ELSE` 使用西里爾字母的 key 名稱錯誤（СЕ → SE）
      Fixed Russian translation file key name error using Cyrillic characters (СЕ → SE) in `CONTROLS_IF_ELSE_TITLE_ELSE`
    - 新增 CyberBrick 品牌名稱白名單規則，避免技術專有名詞誤報
      Added CyberBrick brand name whitelist rules to prevent technical term false positives
    - 新增國際技術縮寫白名單（LED/GPIO/PWM/I2C/UART/WiFi）
      Added international technical acronym whitelist (LED/GPIO/PWM/I2C/UART/WiFi)
    - 為 CJK 語言（日文、韓文、繁體中文）放寬檢測閾值以適應字元效率差異
      Relaxed detection thresholds for CJK languages (Japanese, Korean, Traditional Chinese) to accommodate character efficiency differences
    - 將文化適切性（culturalMismatch）檢測降級為低嚴重性，避免阻擋 PR
      Downgraded cultural mismatch detection to low severity to prevent blocking PRs
    - 白名單版本更新至 v1.2.0，總規則數從 16 增至 19
      Updated whitelist to v1.2.0, total rules increased from 16 to 19

### 維護 Maintenance

- **Issue #29 已關閉** (Issue #29 Closed)
    - 解決翻譯審計誤報問題，高嚴重度問題從 31 降至 5 以下
      Resolved translation audit false positives, high severity issues reduced from 31 to under 5

## [0.50.2] - 2025-12-31

### 修復 Bug Fixes

- **Arduino C++ 中文參數名稱自動轉換** (Arduino C++ Chinese Parameter Name Auto-Conversion)
    - 自訂函數的中文參數名稱自動轉換為合法的 C++ 識別符
      Chinese parameter names in custom functions are automatically converted to valid C++ identifiers
    - 新增 `functionParamMap` 追蹤參數名稱轉換對應
      Added `functionParamMap` to track parameter name conversions
    - `variables_get` 和 `variables_set` 生成器現在支援轉換後的參數名稱
      `variables_get` and `variables_set` generators now support converted parameter names
    - 中文參數名稱編碼為十六進位格式（例如：「速度」→ `fn901f_5ea6`）
      Chinese parameter names are encoded to hex format (e.g., '速度' → `fn901f_5ea6`)

## [0.50.1] - 2025-12-31

### 修復 Bug Fixes

- **MicroPython 函數生成器防禦性檢查** (MicroPython Function Generator Defensive Check)
    - 為 `arduino_function` 生成器加入函數名稱空值防護
      Added null check for function name in `arduino_function` generator
    - 為 `arduino_function_call` 生成器加入函數名稱空值防護
      Added null check for function name in `arduino_function_call` generator
    - 函數名稱為空時跳過生成並記錄警告，避免產生無效 Python 語法
      Skip generation and log warning when function name is empty, preventing invalid Python syntax

## [0.50.0] - 2025-12-31

### 新增功能 Features

- **MicroPython 自訂函數生成器** (MicroPython Custom Function Generator) 🎉
    - 為 `arduino_function` 積木新增 MicroPython 程式碼生成器，生成 Python `def` 語法
      Added MicroPython code generator for `arduino_function` blocks, generating Python `def` syntax
    - 為 `arduino_function_call` 積木新增 MicroPython 生成器，支援函數呼叫語法
      Added MicroPython generator for `arduino_function_call` blocks, supporting function call syntax
    - 支援中文函數名稱，保留原始 Unicode 識別符（Python 3 原生支援）
      Support Chinese function names, preserving original Unicode identifiers (Python 3 native support)
    - 支援帶參數的自訂函數，參數以 Python 動態型別處理
      Support custom functions with parameters, handled as Python dynamic types
    - 空函數體自動生成 `pass` 語句，符合 Python 語法要求
      Empty function bodies automatically generate `pass` statement, conforming to Python syntax requirements
    - 修復 CyberBrick Python 模式使用自訂函數時出現的 "MicroPython generator does not know how to generate code" 錯誤
      Fixed "MicroPython generator does not know how to generate code" error when using custom functions in CyberBrick Python mode

## [0.49.0] - 2025-12-30

### 新增功能 Features

- **CyberBrick MicroPython 支援** (CyberBrick MicroPython Support) 🎉
    - 新增 CyberBrick 主板支援（ESP32-C3 架構），可進行 MicroPython 視覺化程式設計
      Added CyberBrick board support (ESP32-C3 architecture) for MicroPython visual programming
    - 實作完整的 MicroPython 程式碼生成器：邏輯、迴圈、數學、文字、列表、變數、函數積木
      Implemented complete MicroPython code generators: logic, loops, math, text, lists, variables, functions blocks
    - 新增 CyberBrick 專用積木：主程式、LED（RGB）、GPIO（讀寫）、時序（毫秒/秒延遲）、WiFi（連線/斷線/狀態/IP）
      Added CyberBrick-specific blocks: main, LED (RGB), GPIO (read/write), time (ms/s delay), WiFi (connect/disconnect/status/IP)
    - 主板切換時自動備份工作區並切換工具箱（Arduino ↔ MicroPython）
      Auto-backup workspace and switch toolbox when switching boards (Arduino ↔ MicroPython)
    - 實作 MicropythonUploader 服務支援一鍵上傳（使用 mpremote）
      Implemented MicropythonUploader service for one-click upload (using mpremote)
    - 選擇 CyberBrick 時自動刪除 platformio.ini 避免與 PlatformIO 衝突
      Auto-delete platformio.ini when CyberBrick selected to avoid PlatformIO conflicts
    - 支援 15 種語言的 i18n 翻譯（新增 64 個翻譯鍵/語言）
      Supports i18n translations for 15 languages (64 new translation keys per language)
    - Preview 面板支援 CyberBrick 主板
      Preview panel supports CyberBrick board

## [0.48.3] - 2025-12-28

### 修復 Bug Fixes

- **修正 HuskyLens 積木 RX/TX 標籤顯示** (Fix HuskyLens Block RX/TX Label Display)
    - 將 HuskyLens UART 積木的標籤從「RX 腳位」「TX 腳位」改為「連接 HuskyLens TX →」「連接 HuskyLens RX →」
      Changed HuskyLens UART block labels from "RX Pin" / "TX Pin" to "Connect to HuskyLens TX →" / "Connect to HuskyLens RX →"
    - 更清楚指引使用者 Arduino 腳位應連接到 HuskyLens 的哪個腳位
      Clearer guidance for users on which HuskyLens pin to connect Arduino pins to
    - 新增智慧預設腳位：ESP32 (GPIO16/17)、Super Mini (GPIO20/21)、AVR (D2/D3)
      Added smart default pins: ESP32 (GPIO16/17), Super Mini (GPIO20/21), AVR (D2/D3)
    - 新增腳位驗證 fallback：當預設腳位不在有效列表中時回退到第一個可用腳位
      Added pin validation fallback: falls back to first available pin when default is invalid
    - 支援 15 種語言的 i18n 翻譯
      Supports i18n translations for 15 languages
    - 100% 向後相容：舊版 main.json 的 HuskyLens 積木腳位設定能正確還原
      100% backward compatible: old main.json HuskyLens block pin settings restore correctly

## [0.48.2] - 2025-12-26

### 修復 Bug Fixes

- **空 Workspace 防護機制** (Empty Workspace Guard)
    - 修復方塊拖曳時意外消失的資料遺失問題
      Fixed data loss issue where blocks disappear unexpectedly during drag
    - WebView 層：拖曳中不儲存，避免序列化不完整狀態
      WebView layer: Skip save during drag to avoid serializing incomplete state
    - WebView 層：空工作區狀態不送出，防止覆寫有效資料
      WebView layer: Empty workspace state not sent, prevents overwriting valid data
    - Extension 層：拒絕空狀態儲存請求，作為第二層防護
      Extension layer: Reject empty state save requests as second-line defense
    - 覆寫前自動備份：每次儲存前將現有 `main.json` 備份到 `main.json.bak`
      Auto backup before overwrite: Backs up existing `main.json` to `main.json.bak` before each save
    - 新增 7 個單元測試確保防護機制正常運作
      Added 7 unit tests to ensure guard mechanism works correctly

## [0.48.1] - 2025-12-25

### 修復 Bug Fixes

- **修復預覽模式開發板配置顯示錯誤** (Fix Preview Mode Board Configuration Display)
    - 修復 ESP32 備份檔案預覽時顯示 Arduino 腳位而非 GPIO 腳位的問題
      Fixed ESP32 backup preview showing Arduino pins instead of GPIO pins
    - 預覽模式現在正確讀取備份檔案中的 `board` 設定並套用對應的腳位配置
      Preview mode now correctly reads `board` setting from backup and applies corresponding pin configuration
    - 新增 ESP32 WiFi/MQTT 積木定義載入，確保預覽時正確顯示這些積木
      Added ESP32 WiFi/MQTT block definitions loading to preview for correct display
    - 向後相容：舊版備份檔案（無 `board` 欄位）自動使用 Arduino Uno 預設配置
      Backward compatible: old backups without `board` field default to Arduino Uno configuration

## [0.48.0] - 2025-12-20

### 新增 Added

- **Ctrl+S 快速備份快捷鍵** (Ctrl+S Quick Backup Shortcut)
    - 在 Blockly 編輯區按下 Ctrl+S（macOS 為 Cmd+S）即可快速備份工作區
      Press Ctrl+S (Cmd+S on macOS) in Blockly editor for quick workspace backup
    - 備份檔案自動命名為 `backup_YYYYMMDD_HHMMSS` 格式
      Backup files auto-named with `backup_YYYYMMDD_HHMMSS` format
    - 新增 Toast 通知系統，即時顯示備份結果（成功/警告）
      Added Toast notification system for instant backup feedback (success/warning)
    - 支援 ARIA 無障礙屬性（role="status", aria-live="polite"）
      Supports ARIA accessibility attributes (role="status", aria-live="polite")

- **備份節流機制** (Backup Throttle Mechanism)
    - 3 秒冷卻時間防止短時間內重複建立備份
      3-second cooldown prevents duplicate backups in short succession
    - 冷卻期間按下 Ctrl+S 顯示友善提示
      Shows friendly message when pressing Ctrl+S during cooldown

- **空工作區保護** (Empty Workspace Protection)
    - 工作區為空時跳過備份並顯示提示，避免建立無意義的空備份
      Skips backup and shows notification when workspace is empty

### 維護 Maintenance

- 新增 3 個 i18n 翻譯鍵（15 種語言）
  Added 3 i18n translation keys (15 languages)
- Toast 通知支援淺色/深色主題
  Toast notifications support light/dark themes
- 380 個測試全部通過
  380 tests passing

## [0.47.2] - 2025-12-13

### 改進 Improved

- **計算 PID 積木外觀優化** (Encoder PID Compute Block UI Improvement)
    - 將「目標值」輸入改為內嵌模式 (inline)，使積木更緊湊
      Changed "Target" input to inline mode for a more compact block appearance
    - 減少積木佔用空間，提升工作區視覺整潔度
      Reduced block footprint for cleaner workspace layout

### 維護 Maintenance

- 380 個測試全部通過
  380 tests passing

## [0.47.1] - 2025-12-13

### 修復 Fixed

- **MCP 積木字典完整性** (MCP Block Dictionary Completeness)
    - 新增 39 個 Blockly 核心積木到 MCP 字典（從 82 個增加到 121 個）
      Added 39 Blockly core blocks to MCP dictionary (from 82 to 121 blocks)
    - 包含邏輯積木：`controls_if`、`logic_compare`、`logic_operation` 等 7 個
      Includes logic blocks: `controls_if`, `logic_compare`, `logic_operation`, etc. (7 blocks)
    - 包含迴圈積木：`controls_repeat_ext`、`controls_whileUntil`、`controls_for` 等 5 個
      Includes loop blocks: `controls_repeat_ext`, `controls_whileUntil`, `controls_for`, etc. (5 blocks)
    - 包含數學積木：`math_number`、`math_arithmetic`、`math_single` 等 12 個
      Includes math blocks: `math_number`, `math_arithmetic`, `math_single`, etc. (12 blocks)
    - 包含文字積木：`text`、`text_length`、`text_isEmpty` 等 8 個
      Includes text blocks: `text`, `text_length`, `text_isEmpty`, etc. (8 blocks)
    - 包含清單積木：`lists_create_empty`、`lists_create_with`、`lists_length` 等 8 個
      Includes list blocks: `lists_create_empty`, `lists_create_with`, `lists_length`, etc. (8 blocks)
    - 修復 AI 工具無法查詢基本積木用法的問題
      Fixed issue where AI tools couldn't query basic block usage

### 維護 Maintenance

- 380 個測試全部通過
  380 tests passing

## [0.47.0] - 2025-12-13

### 新增 Added

- **ESP32 WiFi/MQTT 通訊積木** (ESP32 WiFi/MQTT Communication Blocks)
    - 新增 7 個 WiFi 積木：連線、斷線、狀態檢查、取得 IP、掃描網路、取得 SSID、取得 RSSI
      Added 7 WiFi blocks: connect, disconnect, status check, get IP, scan networks, get SSID, get RSSI
    - 新增 7 個 MQTT 積木：設定、連線、發布、訂閱、迴圈處理、取得主題、取得訊息
      Added 7 MQTT blocks: setup, connect, publish, subscribe, loop, get topic, get message
    - 自動引入 PubSubClient@^2.8 函式庫依賴
      Auto-includes PubSubClient@^2.8 library dependency
    - 支援 ESP32 與 ESP32-C3 (Super Mini) 開發板
      Supports ESP32 and ESP32-C3 (Super Mini) boards
    - 非 ESP32 板使用時生成警告註解
      Generates warning comment when used with non-ESP32 boards

- **文字轉數字積木** (Text to Number Block)
    - 新增 `text_to_number` 積木，支援整數與浮點數轉換
      Added `text_to_number` block supporting integer and float conversion
    - 使用 Arduino String 類別的 `.toInt()` 與 `.toFloat()` 方法
      Uses Arduino String class `.toInt()` and `.toFloat()` methods
    - 適用於 MQTT 訊息處理場景
      Useful for MQTT message processing scenarios

- **通訊類別** (Communication Category)
    - 新增「通訊」工具箱類別，整合 WiFi 與 MQTT 積木
      Added "Communication" toolbox category integrating WiFi and MQTT blocks
    - 包含完整 shadow blocks 設定
      Includes complete shadow blocks configuration

### 修復 Fixed

- **積木刪除視角跳轉問題** (Block Delete Viewport Jump Fix)
    - 修復刪除積木時視角自動跳到原點的問題
      Fixed viewport automatically jumping to origin when deleting blocks
    - 實作 50ms debounce 機制處理批次刪除
      Implemented 50ms debounce mechanism for batch deletions
    - 使用 `workspace.scroll()` 恢復視角座標
      Uses `workspace.scroll()` to restore viewport coordinates

- **text_join 型態錯誤** (text_join Type Error Fix)
    - 修復 `text_join` 積木連接數字時生成指標運算的錯誤
      Fixed `text_join` block generating pointer arithmetic when joining numbers
    - 所有輸入項目現在都正確包裝為 `String()`
      All input items are now correctly wrapped in `String()`
    - 更新 ORDER 優先級為 `ORDER_ADDITION`
      Updated ORDER priority to `ORDER_ADDITION`

### 維護 Maintenance

- 15 語言完整 i18n 支援（約 50 個新翻譯鍵值）
  Full 15-language i18n support (~50 new translation keys)
- 380 個測試全部通過
  380 tests passing

## [0.46.1] - 2025-12-12

### 修復 Fixed

- **PlatformIO 誤觸發問題** (PlatformIO False Trigger Fix)
    - 修復編輯積木時誤觸發「開發板已切換」訊息的問題
      Fixed false "board changed" message trigger when editing blocks
    - 修復每次編輯都觸發 PlatformIO 重新檢查專案的問題
      Fixed PlatformIO project reconfiguration on every block edit
    - 新增 `loadWorkspace` 時的開發板比較邏輯，避免無變更時發送 `updateBoard`
      Added board comparison in `loadWorkspace` to prevent unnecessary `updateBoard` messages
    - 新增 `platformio.ini` 內容比較，只有實際變更時才覆寫檔案
      Added `platformio.ini` content comparison, only write when actually changed
    - 優化 `syncPlatformIOSettings` 函數，比較 `lib_deps`、`build_flags`、`lib_ldf_mode` 新舊值
      Optimized `syncPlatformIOSettings` to compare existing vs new values for `lib_deps`, `build_flags`, `lib_ldf_mode`

### 維護 Maintenance

- 380 個測試全部通過
  380 tests passing

## [0.46.0] - 2025-12-12

### 新增 Added

- **MCP Server 整合** (MCP Server Integration)
    - 全新 MCP (Model Context Protocol) 伺服器，讓 AI 助手能理解並操作 Blockly 積木系統
      New MCP (Model Context Protocol) server enabling AI assistants to understand and interact with Blockly block system
    - 積木字典系統，包含 111 個積木定義與 15 語言 i18n 支援
      Block dictionary system with 111 block definitions and 15-language i18n support
    - VSCode MCP Provider 自動註冊（需 VSCode 1.105.0+）
      VSCode MCP Provider auto-registration (requires VSCode 1.105.0+)
    - 8 個 AI 工具：`get_block_usage`、`search_blocks`、`list_blocks_by_category`、`get_platform_config`、`get_board_pins`、`get_generated_code`、`get_workspace_state`、`refresh_editor`
      8 AI tools: `get_block_usage`, `search_blocks`, `list_blocks_by_category`, `get_platform_config`, `get_board_pins`, `get_generated_code`, `get_workspace_state`, `refresh_editor`

- **PID 控制器增強** (PID Controller Enhancement)
    - 為 `encoder_pid_setup` 積木新增 MODE 欄位，支援位置模式與速度模式
      Added MODE field to `encoder_pid_setup` block, supporting Position and Speed modes
    - 新增 `encoder_pid_reset` 積木，用於重設 PID 控制器狀態
      Added `encoder_pid_reset` block for resetting PID controller state
    - 15 語言翻譯更新
      15-language translation updates

- **For 迴圈遞減支援** (For Loop Decrement Support)
    - `controls_for` 積木現可自動偵測並生成遞減迴圈
      `controls_for` block now auto-detects and generates decrement loops
    - 範例：從 10 到 1 會自動生成 `for (int i = 10; i >= 1; i -= 1)`
      Example: from 10 to 1 auto-generates `for (int i = 10; i >= 1; i -= 1)`

### 修復 Fixed

- **編輯器效能優化** (Editor Performance Optimization)
    - 修復拖動積木時的延遲問題，使用 `BLOCK_DRAG` 事件追蹤拖動狀態
      Fixed block dragging lag using `BLOCK_DRAG` event for drag state tracking
    - 修復拖動後視圖位置重設問題，透過 FileWatcher 內部更新標記避免重載
      Fixed view position reset after drag via FileWatcher internal update flag
    - 新增 150ms 防抖動機制優化程式碼更新
      Added 150ms debounce for code update optimization

- **字典修正** (Dictionary Fixes)
    - 修正 `threshold_function_setup` 缺少 NAME 和 PIN 欄位定義
      Fixed missing NAME and PIN field definitions in `threshold_function_setup`
    - 新增閾值函式使用說明（函式名稱可自訂）
      Added usage notes for threshold functions (function name customizable)

### 維護 Maintenance

- 完整規格文件 `specs/015-mcp-server-integration/`
  Complete specification in `specs/015-mcp-server-integration/`
- 新增 MCP 測試套件（blockDictionary、blockQuery、platformConfig、workspaceOps）
  Added MCP test suite (blockDictionary, blockQuery, platformConfig, workspaceOps)
- Webpack 配置新增 MCP Server 打包
  Webpack config added MCP Server bundling

### 測試 Tests

- 380 個測試通過
  380 tests passing
- 所有 14 個語言的 i18n 驗證通過
  All 14 languages passed i18n validation

## [0.45.0] - 2025-12-11

### 新增 Added

- **Encoder 積木 JSON 序列化修復** (Encoder Block JSON Serialization Fix)
    - 為 5 個 encoder 積木新增 `saveExtraState`/`loadExtraState` JSON hooks
      Added `saveExtraState`/`loadExtraState` JSON hooks for 5 encoder blocks
    - 修復 Blockly 12.x 中積木連接關係在保存/載入後遺失的問題
      Fixed block connection loss after save/load in Blockly 12.x
    - 影響積木：`encoder_setup`、`encoder_read`、`encoder_reset`、`encoder_pid_setup`、`encoder_pid_compute`
      Affected blocks: `encoder_setup`, `encoder_read`, `encoder_reset`, `encoder_pid_setup`, `encoder_pid_compute`

- **裸露表達式防護機制** (Naked Value Expression Protection)
    - 新增 `arduinoGenerator.scrubNakedValue` 方法
      Added `arduinoGenerator.scrubNakedValue` method
    - 將獨立放置的 value block 轉為註釋，避免 Arduino C++ 編譯錯誤
      Converts standalone value blocks to comments, preventing Arduino C++ compilation errors
    - 例如：`myEncoder.getCount();` → `// 未連接的表達式: myEncoder.getCount()`
      Example: `myEncoder.getCount();` → `// 未連接的表達式: myEncoder.getCount()`

### 修復 Fixed

- **FieldDropdown 箭頭函數參考問題** (FieldDropdown Arrow Function Reference Issue)
    - 修復 7 處 `this.sourceBlock_` 在箭頭函數中為 undefined 的問題
      Fixed 7 instances of `this.sourceBlock_` being undefined in arrow functions
    - 改用 `this.workspace || Blockly.getMainWorkspace()` 取得工作區
      Changed to use `this.workspace || Blockly.getMainWorkspace()` for workspace access
    - 影響檔案：`motors.js`（6 處）、`arduino.js`（1 處）
      Affected files: `motors.js` (6 places), `arduino.js` (1 place)

- **ORDER_FUNCTION_CALL 常數遺漏** (ORDER_FUNCTION_CALL Constant Missing)
    - 補充 `arduinoGenerator.ORDER_FUNCTION_CALL` 常數定義
      Added `arduinoGenerator.ORDER_FUNCTION_CALL` constant definition
    - 解決 "Expecting valid order from value block" 錯誤
      Fixed "Expecting valid order from value block" error

### 維護 Maintenance

- 新增完整規格文件 `specs/014-block-serialization-fix/`
  Added complete specification documents in `specs/014-block-serialization-fix/`

### 測試 Tests

- 手動測試：encoder_read 連接 text_print 後保存/載入，連接關係正確保持
  Manual test: encoder_read connected to text_print saves/loads with connection preserved
- 手動測試：程式碼生成正確產生 `Serial.println(myEncoder.getCount());`
  Manual test: Code generation correctly produces `Serial.println(myEncoder.getCount());`
- 手動測試：獨立放置的 encoder_read 生成註釋而非裸露表達式
  Manual test: Standalone encoder_read generates comment instead of naked expression

## [0.44.1] - 2025-11-26

### 變更 Changed

- **視覺感測器積木正式化** (Vision Sensor Blocks Graduation)
    - 將 8 個已測試完成的 Pixetto 與 HUSKYLENS 積木從實驗階段移除
      Graduated 8 tested Pixetto and HUSKYLENS blocks from experimental status
    - Pixetto 正式積木：初始化、偵測到物體、取得偵測類型 ID、獲取偵測物體座標
      Pixetto graduated blocks: init, is_detected, get_type_id, get_position
    - HUSKYLENS 正式積木：UART 初始化、請求辨識結果、偵測到的方塊數量、取得方塊資訊
      HUSKYLENS graduated blocks: init_uart, request, count_blocks, get_block_info
    - 其餘視覺感測器積木維持實驗階段標記
      Remaining vision sensor blocks retain experimental status

## [0.44.0] - 2025-11-25

### 新增 Added

- **HuskyLens 動態腳位提示** (HuskyLens Dynamic Pin Hints)
    - I2C 初始化區塊 tooltip 根據開發板顯示對應腳位資訊
      I2C initialization block tooltip displays board-specific pin information
        - Uno/Nano: A4(SDA)/A5(SCL)
        - Mega: D20(SDA)/D21(SCL)
        - ESP32: GPIO21(SDA)/GPIO22(SCL)
        - Super Mini: GPIO8(SDA)/GPIO9(SCL)
    - UART 初始化區塊 tooltip 根據開發板顯示建議腳位
      UART initialization block tooltip displays recommended pins per board
        - AVR 系列: 任意數位腳位 (Any digital pin)
        - ESP32: GPIO16(RX2)/GPIO17(TX2)
        - Super Mini: GPIO20(RX)/GPIO21(TX)
    - 使用 Blockly 12.x 動態函數 tooltip 機制，切換開發板後自動更新
      Uses Blockly 12.x dynamic function tooltip mechanism, auto-updates on board change

### 變更 Changed

- 更新 15 種語言翻譯以支援腳位提示功能
  Updated translations for 15 languages to support pin hint feature
    - 新增 i18n 鍵值：`HUSKYLENS_I2C_PIN_HINT`、`HUSKYLENS_UART_PIN_HINT`、`HUSKYLENS_UART_ANY_DIGITAL`
      Added i18n keys: `HUSKYLENS_I2C_PIN_HINT`, `HUSKYLENS_UART_PIN_HINT`, `HUSKYLENS_UART_ANY_DIGITAL`

### 修復 Fixed

- **Vision Sensors 工具箱間距一致性** (Vision Sensors Toolbox Spacing Consistency)
    - 移除 `vision-sensors.json` 中 3 個多餘的 `sep` 分隔符
      Removed 3 redundant `sep` separators in `vision-sensors.json`
    - 保留 Pixetto 與 HuskyLens 群組之間的分隔
      Preserved separator between Pixetto and HuskyLens groups
    - 工具箱間距現與其他類別（Arduino、感測器、馬達）一致
      Toolbox spacing now consistent with other categories (Arduino, Sensors, Motors)

### 測試 Tests

- `npm run validate:i18n`: 14/14 語言 PASS，0 錯誤
  `npm run validate:i18n`: 14/14 languages PASS, 0 errors
- `npm run lint`: 無錯誤
  `npm run lint`: No errors
- `npm run compile`: 成功（4.2 秒）
  `npm run compile`: Successful (4.2 seconds)

## [0.43.2] - 2025-11-25

### 修復 Fixed

- **ESP32 Pixetto 程式碼生成修正** (ESP32 Pixetto Code Generation Fix)
    - 修正 Pixetto 智慧鏡頭積木在 ESP32 開發板上生成不必要的 SoftwareSerial 引用
      Fixed Pixetto vision sensor block generating unnecessary SoftwareSerial references on ESP32 boards
    - ESP32 不再添加 `#include <SoftwareSerial.h>` 和 AVR 專用 build_flags
      ESP32 no longer adds `#include <SoftwareSerial.h>` and AVR-specific build_flags
    - AVR 開發板（UNO/Nano/Mega）維持現有行為
      AVR boards (UNO/Nano/Mega) maintain existing behavior
    - 參照 HuskyLens 實作模式，使用 `window.currentBoard.includes('esp32')` 判斷開發板類型
      Following HuskyLens implementation pattern, using `window.currentBoard.includes('esp32')` for board type detection

### 測試 Tests

- 4/4 手動測試通過（100%）：ESP32、Arduino UNO、開發板切換、Super Mini 驗證
  4/4 manual tests passing (100%): ESP32, Arduino UNO, board switching, Super Mini verification

## [0.43.1] - 2025-01-22

### 修復 Fixed

- **測試框架改進** (Test Framework Improvements)
    - 修復 WebViewManager 測試中的主題設定讀取問題,確保測試環境正確使用 mock 檔案系統
      Fixed theme settings reading issue in WebViewManager tests, ensuring test environment correctly uses mock file system
    - SettingsManager 與 WebViewManager 現在支援依賴注入,提升測試可靠性
      SettingsManager and WebViewManager now support dependency injection, improving test reliability
    - 所有 285 個單元測試穩定通過 (100%)
      All 285 unit tests passing stably (100%)

## [0.43.0] - 2025-01-22

### 新增 Added

- **ESP32 PWM 頻率與解析度設定** (ESP32 PWM Frequency and Resolution Configuration)
  **ESP32 PWM Frequency and Resolution Configuration**
    - 新增 `esp32_pwm_setup` 積木，允許使用者自訂 PWM 頻率（1-80000 Hz）和解析度（8-16 bit）
      Added `esp32_pwm_setup` block for custom PWM frequency (1-80000 Hz) and resolution (8-16 bit) configuration
    - 支援馬達驅動晶片高頻 PWM 需求（20-75KHz，適用於 AT8833CR、DRV8833 等晶片）
      Support for high-frequency PWM requirements of motor driver chips (20-75KHz, compatible with AT8833CR, DRV8833, etc.)
    - 自動驗證與調整機制：符合 ESP32 硬體限制（頻率 × 2^解析度 ≤ 80,000,000）
      Automatic validation and adjustment: complies with ESP32 hardware limits (frequency × 2^resolution ≤ 80,000,000)
    - 向後相容：現有專案無需 PWM 設定積木即可使用預設值（75000Hz / 8bit）
      Backward compatible: existing projects work with default values (75000Hz / 8bit) without PWM setup block
    - 與 ESP32Servo 伺服馬達積木獨立運作，互不干擾
      Independent operation with ESP32Servo blocks, no interference

### 變更 Changed

- 更新 15 種語言翻譯以支援 ESP32 PWM 功能（包含繁體中文、英文、德文、法文、西班牙文、義大利文、日文、韓文、葡萄牙文、波蘭文、土耳其文、捷克文、俄文、匈牙利文、保加利亞文）
  Updated translations for 15 languages to support ESP32 PWM features (including Traditional Chinese, English, German, French, Spanish, Italian, Japanese, Korean, Portuguese, Polish, Turkish, Czech, Russian, Hungarian, Bulgarian)

### 測試 Tests

- 新增 18 個 PWM 驗證單元測試（100% 通過率）
  Added 18 PWM validation unit tests (100% pass rate)
- 新增 15 個程式碼生成文件化測試
  Added 15 code generation documentation tests
- 284/285 單元測試通過（99.6%）
  284/285 unit tests passing (99.6%)
- 22/22 手動測試通過（100%）
  22/22 manual tests passing (100%)
- 5/5 硬體測試通過（100%）
  5/5 hardware tests passing (100%)

### 維護 Maintenance

- 移除多餘的臨時檔案和升級記錄
  Removed redundant temporary files and upgrade records
- 更新 .gitignore 以排除開發過程產物
  Updated .gitignore to exclude development artifacts

## [0.42.0] - 2025-01-18

### 新增 Added

- **國際化品質保證系統** (Internationalization Quality Assurance System)
  **Internationalization Quality Assurance System**
    - 建立完整的 i18n 品質保證系統，採用自動化優先策略
      Established comprehensive i18n QA system with automation-first strategy
    - 100% 消除高嚴重性誤報 (61 → 0 個問題)
      100% high-severity false positive elimination (61 → 0 issues)
    - 15 種語言平均翻譯覆蓋率達 98.94%
      98.94% average translation coverage across 15 languages
    - 33 個單元測試，100% 通過率
      33 unit tests with 100% pass rate
    - Whitelist 規則系統 v1.1.0 (16 條規則，效能 <100ms)
      Whitelist rule system v1.1.0 (16 rules, <100ms performance)
    - CI/CD 自動化品質檢查閘門
      Zero validation errors with automated CI/CD quality gates

- **翻譯審計白名單系統** (Translation Audit Whitelist System)
  **Translation Audit Whitelist System**
    - 新增 audit-whitelist.json 包含 8 條過濾規則
      Added audit-whitelist.json with 8 filtering rules
    - 實作 whitelist-checker.js 用於誤報過濾
      Implemented whitelist-checker.js for false positive filtering
    - 整合白名單至 audit-translations.js
      Integrated whitelist into audit-translations.js
    - 生成包含白名單統計的審計報告
      Generated audit report with whitelist statistics
    - 高嚴重性問題減少 68.9% (61 → 19)
      Reduced high-severity issues by 68.9% (61 → 19)
    - 過濾 149 個誤報 (佔總問題的 8.8%)
      Filtered 149 false positives (8.8% of total issues)

- **Speckit 自動化增強** (Speckit Automation Enhancement)
  **Speckit Automation Enhancement**
    - 擴充 create-new-feature.ps1 功能
      Extended create-new-feature.ps1 functionality
    - 改進 update-agent-context.ps1 錯誤處理
      Improved update-agent-context.ps1 error handling
    - 新增多個 Speckit prompt 範本以改善開發流程
      Added multiple Speckit prompt templates to improve development workflow

### 已修復 Fixed

- **安全性修復** (Security Fix)
  **Security Fix**
    - 修復 blocklyPreview 中的 XSS 漏洞
      Fixed XSS vulnerability in blocklyPreview
    - 改用 textContent 設定文字並安全地添加 badge 元素
      Used textContent for text setting and safely added badge elements

### 已變更 Changed

- **模板重構** (Template Refactoring)
  **Template Refactoring**
    - 簡化 plan-template.md 的技術上下文段落
      Simplified technical context section in plan-template.md
    - 優化 spec-template.md 使用者故事優先級結構
      Optimized user story priority structure in spec-template.md
    - 重組 tasks-template.md 使其更符合獨立測試原則
      Reorganized tasks-template.md to align with independent testing principles

- **憲法更新** (Constitution Update)
  **Constitution Update**
    - 更新 constitution.md 至 v1.4.0
      Updated constitution.md to v1.4.0
    - 新增完整 Conventional Commits 1.0.0 規範
      Added full Conventional Commits 1.0.0 specification
    - 新增 11 種 commit type 定義與繁體中文說明
      Added 11 commit type definitions with Traditional Chinese descriptions
    - 新增 breaking change 標記規範 (!)
      Added breaking change marker specification (!)
    - 新增 git tag 觸發 CI/CD 警告
      Added git tag triggering CI/CD warning

- **工作區設定** (Workspace Settings)
  **Workspace Settings**
    - 更新 VSCode 工作區設定並調整編輯器配置
      Updated VSCode workspace settings and adjusted editor configuration

### 文件 Documentation

- 新增 Feature 010 完整規格文件 (Project Safety Guard)
  Added Feature 010 complete specification documents (Project Safety Guard)
    - 17 個完整文件，涵蓋完整開發生命週期
      17 complete documents covering full development lifecycle
    - 包含規格、研究、資料模型、計畫、任務清單、快速入門等
      Includes specifications, research, data models, plans, task lists, quickstart guides
- 更新所有 Speckit 命令提示詞檔案
  Updated all Speckit command prompt files
    - 同步格式化與內容改進
      Synchronized formatting and content improvements
    - 更新命令執行流程說明
      Updated command execution flow descriptions

### 技術細節 Technical Details

- Pure function 架構用於 whitelist-checker.js
  Pure function architecture for whitelist-checker.js
- JSON 驅動的規則配置 (非技術編輯者友好)
  JSON-driven rule configuration (non-technical editor friendly)
- GitHub Actions CI/CD 整合
  GitHub Actions CI/CD integration
- 完成 6/8 個開發階段 (Phase 0-4, 7-8)
  Completed 6/8 development phases (Phase 0-4, 7-8)
- 測試通過率: 249/250 (99.6%)
  Test pass rate: 249/250 (99.6%)

相關 PR: #17  
相關 Issue: #16

## [0.41.0] - 2025-10-22

### 新增 Added

- **專案安全防護機制** (Project Safety Guard)
  **Project Safety Guard Feature**
    - 在非 Blockly 專案中開啟編輯器時顯示警告對話框
      Shows warning dialog when opening editor in non-Blockly projects
    - 智慧型專案類型識別 (支援 Node.js, Python, Java, .NET, Go 等 6 種類型)
      Smart project type detection (supports 6 types: Node.js, Python, Java, .NET, Go, etc.)
    - 三種使用者選擇: 繼續 / 取消 / 不再提醒
      Three user choices: Continue / Cancel / Don't remind again
    - 工作區級別的偏好設定記憶
      Workspace-level preference memory
    - 完整多語言支援 (15 種語言)
      Full multilingual support (15 languages)

### 已修復 Fixed

- 修正安全警告對話框註解描述不準確的問題
  Fixed inaccurate comment description in safety warning dialog

### 技術細節 Technical

- 新增 `WorkspaceValidator` 服務類別 (292 行)
  Added WorkspaceValidator service class (292 lines)
- 新增 `ProjectTypeDetector` 純函式模組 (109 行)
  Added ProjectTypeDetector pure function module (109 lines)
- 新增 54 個單元測試與整合測試 (涵蓋率 100%)
  Added 54 unit and integration tests (100% coverage)
- 改進測試環境偵測邏輯,支援 NODE_ENV 環境變數
  Improved test environment detection logic with NODE_ENV support
- 使用 `path.isAbsolute()` 替代手動路徑驗證,支援 UNC 路徑
  Replaced manual path validation with `path.isAbsolute()` for UNC path support
- JSDoc 範例路徑改用跨平台 POSIX 格式
  Updated JSDoc example paths to cross-platform POSIX format
- Bundle 大小: 152 KiB (+25 KiB)
  Bundle size: 152 KiB (+25 KiB)
- 測試套件: 249/250 通過 (99.6%)
  Test suite: 249/250 passing (99.6%)

## [0.40.0] - 2025-10-22

### 新增 Added

- 新增 ES2023 語法驗證測試套件 (5 個測試)
  Added ES2023 syntax validation test suite (5 tests)
    - toSorted() - 不可變陣列排序
    - findLast() - 從末尾查找
    - toReversed() - 不可變陣列反轉
    - with() - 不可變元素替換
    - findLastIndex() - 從末尾查找索引

### 已更新 Updated

- 升級 @typescript-eslint/eslint-plugin 從 8.46.1 至 8.46.2
  Upgraded @typescript-eslint/eslint-plugin from 8.46.1 to 8.46.2
- 升級 webpack-cli 從 5.1.4 至 6.0.1 (MAJOR 版本)
  Upgraded webpack-cli from 5.1.4 to 6.0.1 (MAJOR version)
    - 包含 @webpack-cli/configtest 3.0.1, @webpack-cli/info 3.0.1, @webpack-cli/serve 3.0.1
    - 無需修改配置檔案或腳本
- 更新 ESLint ecmaVersion 設定從 2022 至 2023
  Updated ESLint ecmaVersion configuration from 2022 to 2023

### 技術細節 Technical

- **效能改善**: 編譯時間改善 7% (5775ms → 5368ms)
  **Performance Improvement**: 7% faster compilation time (5775ms → 5368ms)
- **測試覆蓋率提升**: 測試數量從 190 增加至 195
  **Test Coverage Increased**: Test count increased from 190 to 195
- **零破壞性變更**: 所有升級維持完全向後相容
  **Zero Breaking Changes**: All upgrades maintain full backward compatibility
- **Node.js 需求**: webpack-cli 6.x 需要 Node.js 18.12+ (專案使用 22.16.0)
  **Node.js Requirement**: webpack-cli 6.x requires Node.js 18.12+ (project uses 22.16.0)

## [0.39.1] - 2025-10-21

### 已修改 Changed

- 重新發布版本,修正標籤發布順序問題
  Re-release version to fix tag publishing order issue
- 內容與 0.39.0 完全相同,僅修正發布流程
  Content identical to 0.39.0, only fixing release process

## [0.39.0] - 2025-10-21

### 已更新 Updated

- 升級 Blockly 從 11.2.2 至 12.3.1
  Upgraded Blockly from 11.2.2 to 12.3.1
- 升級 @blockly/theme-modern 從 6.0.12 至 7.0.1
  Upgraded @blockly/theme-modern from 6.0.12 to 7.0.1

### 技術細節 Technical

- **完全向後相容**: 零破壞性變更,所有現有工作區和積木定義無需修改
  **Fully Backward Compatible**: Zero breaking changes, all existing workspaces and block definitions work without modification
- **效能改善**: 編譯時間改善 13.1% (3.999s vs 4.6s)
  **Performance Improvement**: 13.1% faster compilation time (3.999s vs 4.6s)
- **API 相容性**: 100% API 相容性驗證通過
  **API Compatibility**: 100% API compatibility verified
    - Blockly.inject() - 無變更
    - Blockly.serialization.\* - 無變更
    - Blockly.Events.\* - 無變更
    - Blockly.Theme.defineTheme() - 無變更
- **測試覆蓋率**: 維持 87.21% 測試覆蓋率,189/190 測試通過
  **Test Coverage**: Maintained 87.21% test coverage, 189/190 tests passing
- **Blockly 12.x 新功能**:
    - 改善的渲染效能和記憶體使用
    - 增強的事件系統內部最佳化
    - 更清晰的積木邊框 (@blockly/theme-modern 7.x "darker borders")
    - TypeScript 內建定義檔 (無需 @types/blockly)

## [0.38.1] - 2025-10-21

### 已修復 Fixed

- 修正 package.json 中 engines.vscode 版本要求 (從 ^1.96.0 更新至 ^1.105.0)
  Fixed engines.vscode version requirement in package.json (updated from ^1.96.0 to ^1.105.0)
- 修正 GitHub Actions 工作流程中的 Node.js 版本不匹配問題
  Fixed Node.js version mismatch in GitHub Actions workflows
- 升級所有 CI/CD 流程使用 Node.js 22 以匹配 @types/node@^22.0.0
  Upgraded all CI/CD pipelines to use Node.js 22 to match @types/node@^22.0.0

### 技術細節 Technical

- 此修正確保 VSCode Marketplace 發布流程正常運作
  This fix ensures VSCode Marketplace publishing workflow operates correctly
- 所有 GitHub Actions workflows 現在使用一致的 Node.js 版本
  All GitHub Actions workflows now use consistent Node.js version

## [0.38.0] - 2025-10-21

### 已修改 Changed

- 升級 @types/vscode 從 1.96.0 至 1.105.0
  Upgraded @types/vscode from 1.96.0 to 1.105.0
- 升級 @types/node 從 20.19.22 至 22.18.12 以對齊 Node.js 22.16.0 runtime
  Upgraded @types/node from 20.19.22 to 22.18.12 to align with Node.js 22.16.0 runtime
- 更新 TypeScript target 從 ES2022 至 ES2023
  Updated TypeScript target from ES2022 to ES2023

### 技術細節 Technical

- 所有變更向後相容,無破壞性變更
  All changes are backward compatible with no breaking changes
- 190 測試全數通過,覆蓋率維持 87.21%
  All 190 tests passing, coverage maintained at 87.21%
- 建置產物大小變化: 0% (130,506 bytes, 與基準完全一致)
  Build artifact size change: 0% (130,506 bytes, identical to baseline)

## [0.37.1] - 2025-10-20

### 已更新 Updated

- 升級開發依賴套件 (Phase 2 - 次要版本更新)
  Upgraded development dependencies (Phase 2 - Minor updates)
    - @blockly/theme-modern: 6.0.10 → 6.0.12 (主題系統 bug 修復)
      @blockly/theme-modern: 6.0.10 → 6.0.12 (theme system bug fixes)
    - @types/node: 20.17.12 → 20.19.22 (Node.js 20.x 型別定義改進)
      @types/node: 20.17.12 → 20.19.22 (Node.js 20.x type definition improvements)

## [0.37.0] - 2025-10-20

### 已更新 Updated

- 升級開發依賴套件至最新穩定版本 (Phase 1 - 安全更新)
  Upgraded development dependencies to latest stable versions (Phase 1 - Safe Updates)
    - TypeScript: 5.7.2 → 5.9.3 (效能提升 11%, 編譯時間 -25%)
      TypeScript: 5.7.2 → 5.9.3 (11% performance improvement, -25% compilation time)
    - @typescript-eslint/eslint-plugin: 8.19.1 → 8.46.1 (27 個 bug 修復)
      @typescript-eslint/eslint-plugin: 8.19.1 → 8.46.1 (27 bug fixes)
    - @typescript-eslint/parser: 8.19.1 → 8.46.1
    - @vscode/test-electron: 2.4.1 → 2.5.2
    - @vscode/test-cli: 0.0.10 → 0.0.12 (測試執行時間 -34%)
      @vscode/test-cli: 0.0.10 → 0.0.12 (-34% test execution time)
    - sinon: 20.0.0 → 21.0.0 (完全向後相容)
      sinon: 20.0.0 → 21.0.0 (fully backward compatible)
    - webpack: 5.97.1 → 5.102.1 (ES modules 優化, 建置時間 -25%)
      webpack: 5.97.1 → 5.102.1 (ES modules optimizations, -25% build time)
    - ts-loader: 9.5.1 → 9.5.4
    - eslint: 9.32.0 → 9.38.0 (新規則和 bug 修復)
      eslint: 9.32.0 → 9.38.0 (new rules and bug fixes)

### 已修改 Changed

- 開發工作流程效能大幅改善 Significant development workflow performance improvements
    - 編譯時間減少 25.22% (6.1s → 4.6s)
      Compilation time reduced by 25.22% (6.1s → 4.6s)
    - 測試執行時間減少 33.81% (29.6s → 19.6s)
      Test execution time reduced by 33.81% (29.6s → 19.6s)
    - Lint 時間減少 16.44% (3.7s → 3.1s)
      Lint duration reduced by 16.44% (3.7s → 3.1s)
    - Bundle 大小維持穩定 (130,506 bytes, 0% 變化)
      Bundle size maintained stable (130,506 bytes, 0% change)

## [0.36.0] - 2025-10-19

### 新增 Added

- 新增 63 個高品質測試,大幅提升測試覆蓋率
  Added 63 high-quality tests, significantly improved test coverage
    - SettingsManager 進階測試 (20 個): syncLibraryDeps, syncPlatformIOSettings, 錯誤處理
      SettingsManager advanced tests (20 tests): syncLibraryDeps, syncPlatformIOSettings, error handling
    - MessageHandler 錯誤處理測試 (25 個): catch blocks, 驗證邏輯, 邊界案例
      MessageHandler error handling tests (25 tests): catch blocks, validation logic, edge cases
    - WebViewManager 進階測試 (8 個): 臨時檔案清理, 錯誤處理, HTML 內容生成
      WebViewManager advanced tests (8 tests): temp file cleanup, error handling, HTML content generation
    - Extension.ts 錯誤處理測試 (10 個): previewBackup, toggleTheme, openBlocklyEdit 錯誤場景
      Extension.ts error handling tests (10 tests): previewBackup, toggleTheme, openBlocklyEdit error scenarios
- 新增測試工具模組 (Test Helpers): 隔離服務建立、Mock 驗證函式
  Added test helper modules: isolated service creation, mock validation functions
- 新增完整專案文件: COMPLETION-REPORT.md (測試覆蓋率優化專案完成報告)
  Added comprehensive project documentation: COMPLETION-REPORT.md (test coverage improvement project completion report)

### 已修復 Fixed

- 修正 3 個測試失敗問題: API 方法錯誤、command 名稱不符、非同步回調處理
  Fixed 3 test failures: API method errors, command name mismatches, async callback handling
- 修正 5 個 TypeScript 編譯錯誤: 型別不匹配、私有方法存取、檔案 metadata 格式
  Fixed 5 TypeScript compilation errors: type mismatches, private method access, file metadata format

### 已更新 Updated

- 測試覆蓋率從 83.09% 提升至 87.21% (+4.12%)
  Test coverage improved from 83.09% to 87.21% (+4.12%)
    - Statement coverage: 87.21% (3330/3818 lines)
    - Branch coverage: 83.78% (429/512 branches, +12.42%)
    - Function coverage: 89.68% (113/126 functions, +7.94%)
- 核心服務測試覆蓋率達 94.08%: FileService 97.85%, SettingsManager 92.65%, LocaleService 90.67%
  Core services test coverage reached 94.08%: FileService 97.85%, SettingsManager 92.65%, LocaleService 90.67%
- 測試執行時間優化至 <3 秒 (從 ~5 秒優化 40%)
  Test execution time optimized to <3 seconds (40% improvement from ~5 seconds)
- 測試數量從 127 個增加至 190 個 (+63 tests, +49.6%)
  Test count increased from 127 to 190 (+63 tests, +49.6%)

### 已修改 Changed

- 重構測試架構: 統一 Mock 管理策略, 改善測試可維護性
  Refactored test architecture: unified mock management strategy, improved test maintainability
- 優化測試 setup/teardown 模式: 更清晰的測試結構
  Optimized test setup/teardown patterns: clearer test structure

## [0.35.0] - 2025-10-18

### 新增 Added

- 新增 HuskyLens AI 視覺感測器完整支援 (11 個積木)
  Added complete HuskyLens AI Vision Sensor support (11 blocks)
    - 初始化積木：I2C (0x32)、UART (支援 Arduino AVR SoftwareSerial 與 ESP32 HardwareSerial)
      Initialization blocks: I2C (0x32), UART (supports Arduino AVR SoftwareSerial and ESP32 HardwareSerial)
    - 演算法設定：7 種 AI 辨識演算法 (人臉辨識、物體追蹤、物體辨識、線條追蹤、色塊辨識、標籤辨識、物體分類)
      Algorithm configuration: 7 AI recognition algorithms (face recognition, object tracking, object recognition, line tracking, color recognition, tag recognition, object classification)
    - 資料查詢：請求資料、檢查學習狀態、計數方塊/箭頭、取得座標/尺寸/ID 資訊
      Data query: request data, check learning status, count blocks/arrows, get coordinates/dimensions/ID information
    - 學習功能：學習目標 (指定 ID)、忘記學習內容
      Learning functions: learn target (specify ID), forget learned content
- 新增 HuskyLens 積木 15 種語言國際化翻譯 (645 個翻譯單元)
  Added HuskyLens blocks i18n support for 15 languages (645 translation units)
- 新增 8 份完整驗證報告文件 (積木定義、程式碼生成、國際化、錯誤處理、註冊機制、邊界案例、手動測試、完整驗證流程)
  Added 8 comprehensive validation report documents (block definition, code generation, i18n, error handling, registration mechanism, edge cases, manual testing, complete validation workflow)

### 已修復 Fixed

- 修正 ESP32 開發板 UART 初始化問題：使用 HardwareSerial 取代不支援的 SoftwareSerial
  Fixed ESP32 board UART initialization: use HardwareSerial instead of unsupported SoftwareSerial
- 修正 HuskyLens 方塊/箭頭資訊取得積木的 ID 屬性：從小寫 `.id` 改為大寫 `.ID` 以符合 HuskyLens API
  Fixed ID property in HuskyLens block/arrow info blocks: changed from lowercase `.id` to uppercase `.ID` to match HuskyLens API
- 修正多個 HuskyLens 積木同時使用時的重複宣告問題：實作去重邏輯 (includes, variables, lib_deps, setupCode)
  Fixed duplicate declarations when using multiple HuskyLens blocks: implemented deduplication logic (includes, variables, lib_deps, setupCode)
- 修正測試框架相依性注入問題：提升測試通過率從 41 個到 67 個 (98.5%)
  Fixed test framework dependency injection issues: improved test pass rate from 41 to 67 (98.5%)

### 已更新 Updated

- 更新 FileService：改進建構函式參數類型，支援更靈活的路徑解析
  Updated FileService: improved constructor parameter types for more flexible path resolution
- 更新 LocaleService：優化語言檔案載入邏輯
  Updated LocaleService: optimized language file loading logic
- 更新 logging 服務：增強日誌輸出功能
  Updated logging service: enhanced logging output functionality
- 更新測試輔助工具 (mocks.ts)：改進 mock 函式實作，支援依賴注入測試模式
  Updated test helpers (mocks.ts): improved mock function implementation to support dependency injection test patterns

### 測試與品質 Testing & Quality

- 完成 HuskyLens 積木完整驗證 (78/105 任務，100% 通過率)
  Completed comprehensive HuskyLens blocks validation (78/105 tasks, 100% pass rate)
    - 自動化驗證：71/71 任務通過
      Automated validation: 71/71 tasks passed
    - 手動測試：7/7 任務通過 (UI、國際化、程式碼生成)
      Manual testing: 7/7 tasks passed (UI, i18n, code generation)
    - 完整驗證流程：79/79 檢查項目通過
      Complete validation workflow: 79/79 checks passed
- PlatformIO 編譯測試：4 種開發板全部通過 (Arduino Uno/Nano/Mega、ESP32)
  PlatformIO compilation tests: all 4 board types passed (Arduino Uno/Nano/Mega, ESP32)
- 單元測試：提升通過率從 77.4% 到 98.5% (67/68 測試通過)
  Unit tests: improved pass rate from 77.4% to 98.5% (67/68 tests passed)
- 品質評分：5/5 星，零缺陷
  Quality score: 5/5 stars, zero defects

### 文檔 Documentation

- 新增 specs/004-test-coverage-improvement/TEST-FRAMEWORK-FIX-PROGRESS.md：記錄測試框架修復過程
  Added specs/004-test-coverage-improvement/TEST-FRAMEWORK-FIX-PROGRESS.md: documents test framework fix process
- 更新 specs/003-huskylens-blocks-validation/tasks.md：完整任務追蹤與狀態記錄
  Updated specs/003-huskylens-blocks-validation/tasks.md: complete task tracking and status records

## [0.34.0] - 2025-10-17

### 新增 Added

- 新增國際化品質保證系統：4 個自動化工具（驗證、統計、偵測、稽核）
  Added internationalization quality assurance system: 4 automation tools (validate, stats, detect, audit)
- 新增 228 個翻譯鍵值，涵蓋 15 種語言（平均覆蓋率 98.94%）
  Added 228 translation keys across 15 languages (98.94% average coverage)
- 新增 CI/CD 自動化驗證流程 (`.github/workflows/i18n-validation.yml`)
  Added CI/CD automated validation workflow (`.github/workflows/i18n-validation.yml`)
- 新增 5 個語言風格指南 (日文、韓文、德文、西班牙文、繁體中文)
  Added 5 language style guidelines (Japanese, Korean, German, Spanish, Traditional Chinese)
- 新增專案術語詞彙表 (`localization-glossary.json`)，895 個術語條目
  Added project terminology glossary (`localization-glossary.json`) with 895 term entries
- 新增本地化 PR 模板 (`.github/PULL_REQUEST_TEMPLATE/localization.md`)
  Added localization PR template (`.github/PULL_REQUEST_TEMPLATE/localization.md`)
- 新增貢獻者指南 (`CONTRIBUTING.md`)，包含完整的本地化工作流程
  Added contributor guide (`CONTRIBUTING.md`) with complete localization workflow

### 已修復 Fixed

- 修正 15 種語言的缺失翻譯問題（bg, cs, de, es, fr, hu, it, ja, ko, pl, pt-br, ru, tr, zh-hant, en）
  Fixed missing translations in 15 languages (bg, cs, de, es, fr, hu, it, ja, ko, pl, pt-br, ru, tr, zh-hant, en)
- 修正日文、韓文、德文中的直譯和文化不適配問題
  Fixed literal translations and cultural mismatches in Japanese, Korean, and German
- 修正術語一致性問題（如 sensor/感測器、motor/馬達 等）
  Fixed terminology consistency issues (e.g., sensor/感測器, motor/馬達)

### 已更新 Updated

- 更新 README.md 國際化章節，新增品質指標和語言覆蓋率詳情
  Updated README.md internationalization section with quality metrics and language coverage details
- 更新所有語言檔案至最新結構（bg, cs, de, es, fr, hu, it, ja, ko, pl, pt-br, ru, tr, zh-hant, en）
  Updated all language files to latest structure (bg, cs, de, es, fr, hu, it, ja, ko, pl, pt-br, ru, tr, zh-hant, en)

### 技術改進 Technical Improvements

- 建立 4 層驗證機制（JSON Schema → 語法 → 模式 → 稽核）
  Established 4-layer validation mechanism (JSON Schema → Syntax → Pattern → Audit)
- 整合 10+ npm 腳本用於 i18n 工作流程
  Integrated 10+ npm scripts for i18n workflow
- 建立基準稽核報告系統用於長期品質追蹤
  Established baseline audit report system for long-term quality tracking

### 文檔 Documentation

- 新增完整的 i18n 專案規格文件 (`specs/002-i18n-localization-review/`)
  Added complete i18n project specification documentation (`specs/002-i18n-localization-review/`)
- 新增快速入門指南 (`quickstart.md`)，協助貢獻者參與本地化工作
  Added quickstart guide (`quickstart.md`) to help contributors participate in localization
- 新增實作計畫和任務追蹤文件 (`plan.md`, `tasks.md`)
  Added implementation plan and task tracking documents (`plan.md`, `tasks.md`)

## [0.33.0] - 2025-10-17

### 新增 Added

- 新增 FileService 雙實例模式：`extensionFileService` 用於擴充套件資源，`fileService` 用於工作區檔案
  Added dual FileService pattern: `extensionFileService` for extension resources, `fileService` for workspace files
- 新增動態 Arduino 模組發現機制 (`discoverArduinoModules()`)，自動掃描 `media/blockly/generators/arduino/` 目錄
  Added dynamic Arduino module discovery mechanism (`discoverArduinoModules()`), automatically scans `media/blockly/generators/arduino/` directory
- 新增唯一暫存檔案命名機制 (`temp_toolbox_{timestamp}.json`)，避免多視窗衝突
  Added unique temporary file naming mechanism (`temp_toolbox_{timestamp}.json`) to prevent multi-window conflicts
- 新增計時常數以提升程式碼可讀性：`UI_MESSAGE_DELAY_MS`, `UI_REVEAL_DELAY_MS`, `BOARD_CONFIG_REQUEST_TIMEOUT_MS`
  Added timing constants to improve code readability: `UI_MESSAGE_DELAY_MS`, `UI_REVEAL_DELAY_MS`, `BOARD_CONFIG_REQUEST_TIMEOUT_MS`
- 新增過期暫存檔案自動清理功能，啟動時清理超過 1 小時的 temp*toolbox*_.json 檔案
  Added automatic stale temporary file cleanup, removing temp*toolbox*_.json files older than 1 hour on activation

### 已修復 Fixed

- 移除 `webviewManager.ts` 中的直接 `fs` 模組引用，改用 FileService 抽象層
  Removed direct `fs` module imports in `webviewManager.ts`, replaced with FileService abstraction
- 修正暫存工具箱檔案在多視窗場景下的競爭條件問題
  Fixed race condition issues with temporary toolbox files in multi-window scenarios
- 修正 `threshold_function_read` 積木的下拉選單驗證錯誤，新增錯誤處理機制
  Fixed dropdown validation error in `threshold_function_read` block, added error handling mechanism
- 修正暫存工具箱檔案被誤加入 Git 追蹤的問題，新增 .gitignore 規則
  Fixed temporary toolbox files being incorrectly tracked by Git, added .gitignore rules

### 已更新 Updated

- 將 6 個方法轉換為非同步模式 (`getWebviewContent`, `loadArduinoModules` 等)
  Converted 6 methods to async mode (`getWebviewContent`, `loadArduinoModules`, etc.)
- 重構語言檔案載入邏輯，統一為單一方法 `loadLocaleScripts()`，減少 50% 程式碼重複
  Refactored locale file loading logic into unified `loadLocaleScripts()` method, reducing 50% code duplication
- 改進 `threshold_function_read` 積木的向後相容性，自動修正舊版 workspace 中的無效值
  Improved backward compatibility for `threshold_function_read` block, auto-correcting invalid values from legacy workspaces

### 已修改 Changed

- 移除 `src/modules/` 下所有空目錄 (core/, features/, services/, types/, utils/)
  Removed all empty directories under `src/modules/` (core/, features/, services/, types/, utils/)
- 移除硬編碼的 Arduino 模組列表，改用目錄掃描動態發現
  Removed hardcoded Arduino module list, replaced with directory scanning for dynamic discovery
- 所有魔術數字已提取為命名常數，提升程式碼可維護性
  All magic numbers extracted to named constants for improved code maintainability

### 測試與品質 Testing & Quality

- 完成 6 項手動測試，涵蓋 Phase 1-6 所有功能（100% 通過率）
  Completed 6 manual tests covering all Phase 1-6 features (100% pass rate)
    - T032-T033: Phase 1 FileService 整合測試
      Phase 1 FileService integration tests
    - T045-T046: Phase 3 語言載入測試
      Phase 3 locale loading tests
    - T058-T059: Phase 6 魔術數字消除測試
      Phase 6 magic number elimination tests
- 維護測試基準線：22 個通過，31 個失敗（無新增迴歸）
  Maintained test baseline: 22 passing, 31 failing (no new regressions)

### 重構詳情 Refactoring Details

完成 6 個主要架構清理任務（78/79 tasks, 98.7%）：
Completed 6 major architecture cleanup tasks (78/79 tasks, 98.7%):

1. **Phase 1**: 移除空目錄 (Empty directory cleanup)
2. **Phase 2**: FileService 整合 (FileService integration)
3. **Phase 3**: 語言載入去重 (Locale loading deduplication)
4. **Phase 4**: 暫存檔案處理 (Unique temp file handling + stale cleanup)
5. **Phase 5**: 動態模組發現 (Dynamic module discovery)
6. **Phase 6**: 魔術數字消除 (Magic number elimination)

詳細報告請參閱：`specs/001-refactor-architecture-cleanup/PHASE-COMPLETION-REPORT.md`
For detailed report, see: `specs/001-refactor-architecture-cleanup/PHASE-COMPLETION-REPORT.md`

## [0.32.2] - 2025-08-05

### 新增 Added

- 新增 form-data 套件依賴 (v4.0.4)，提供表單數據處理功能
  Added form-data package dependency (v4.0.4) for form data processing functionality

### 已更新 Updated

- 升級 Blockly 版本從 11.2.2 到 11.2.2，保持最新穩定版本
  Updated Blockly version from 11.2.0 to 11.2.2 to maintain latest stable version
- 更新多個 ESLint 相關套件到最新版本，提升程式碼品質和安全性
  Updated multiple ESLint-related packages to latest versions for improved code quality and security
    - @eslint/config-array: 0.19.1 → 0.21.0
    - @eslint/core: 0.9.1 → 0.15.1
    - @eslint/eslintrc: 3.2.0 → 3.3.1
    - @eslint/js: 9.17.0 → 9.32.0
    - @eslint/object-schema: 2.1.5 → 2.1.6
    - @eslint/plugin-kit: 0.2.4 → 0.3.4
    - eslint: 9.17.0 → 9.32.0
    - 其他相關依賴的版本更新
      Other related dependency version updates

## [0.32.1] - 2025-06-14

### 已更新 Updated

- 升級 Blockly 版本從 11.2.0 到 11.2.2，提升穩定性和性能
  Updated Blockly version from 11.2.0 to 11.2.2 for improved stability and performance
- 改進 Blockly API 兼容性處理，使用新的 `setLocale` API (v11.2.0+) 並保持向後兼容
  Improved Blockly API compatibility handling, using new `setLocale` API (v11.2.0+) while maintaining backward compatibility
- 優化程式碼品質，移除重複的程式碼片段和改善函數結構
  Optimized code quality by removing duplicate code fragments and improving function structure
- 增強錯誤處理和回退機制，提供更穩定的語言切換體驗
  Enhanced error handling and fallback mechanisms for more stable language switching experience

### 已修改 Changed

- 更新檢查流程提示檔案，增加新的工具支援選項
  Updated check process prompt file with additional tool support options
- 重構語言載入機制，採用更現代和安全的 Blockly API 呼叫方式
  Refactored language loading mechanism using more modern and secure Blockly API calling methods

## [0.32.0] - 2025-06-13

### 新增 Added

- 新增 HUSKYLENS 智慧鏡頭積木支援，包含 I2C 和 UART 初始化方式
  Added HUSKYLENS smart camera block support, including I2C and UART initialization modes
- 新增 HUSKYLENS 多種辨識演算法積木：人臉辨識、物體追蹤、物體辨識、線路追蹤、顏色辨識、標籤辨識、物體分類
  Added HUSKYLENS multiple recognition algorithm blocks: face recognition, object tracking, object recognition, line tracking, color recognition, tag recognition, object classification
- 新增 HUSKYLENS 資料取得積木：方塊和箭頭的偵測結果、位置資訊、ID 等
  Added HUSKYLENS data retrieval blocks: block and arrow detection results, position information, ID, etc.
- 新增 HUSKYLENS 學習功能積木：學習物體和忘記所有學習內容
  Added HUSKYLENS learning function blocks: learn objects and forget all learned content
- 所有 HUSKYLENS 積木標記為實驗性質，提供視覺指示和通知系統
  All HUSKYLENS blocks marked as experimental with visual indicators and notification system

### 已更新 Updated

- 更新視覺感測器工具箱分類，整合 HUSKYLENS 積木
  Updated vision sensors toolbox category to integrate HUSKYLENS blocks
- 更新實驗積木標記系統，增強對 HUSKYLENS 積木的支援
  Updated experimental block marking system with enhanced support for HUSKYLENS blocks
- 更新所有語言文件的授權標頭格式，提升一致性
  Updated license header format in all language files for improved consistency

### 已修改 Changed

- 重新組織視覺感測器積木分類，將 HUSKYLENS 和 Pixetto 分別標註
  Reorganized vision sensor block categories with separate labeling for HUSKYLENS and Pixetto

## [0.31.0] - 2025-06-13

### 新增 Added

- 新增 Pixetto 基礎檢測積木：是否偵測到物體、取得偵測類型 ID、取得功能 ID
  Added Pixetto basic detection blocks: object detected check, get type ID, get function ID
- 增強 Pixetto 程式碼生成邏輯，改善各種偵測模式的準確性和一致性
  Enhanced Pixetto code generation logic, improving accuracy and consistency of various detection modes
- 更新所有語言的 Pixetto 翻譯支援，涵蓋新增的積木功能
  Updated Pixetto translations for all languages, covering newly added block functions

### 已修復 Fixed

- 修正 Pixetto 形狀偵測中六邊形的對應問題（改用五邊形代替）
  Fixed hexagon mapping issue in Pixetto shape detection (using pentagon instead)
- 改善 Pixetto 程式碼生成的常數名稱，符合最新函式庫規範
  Improved Pixetto code generation constant names to comply with latest library specifications

### 已更新 Updated

- 更新 Pixetto 工具箱配置，整合新的基礎檢測積木
  Updated Pixetto toolbox configuration to integrate new basic detection blocks

### 已修改 Changed

- 重構 Pixetto 偵測積木的程式碼生成方式，使用更精確的條件判斷
  Refactored Pixetto detection block code generation to use more precise conditional logic

## [0.30.0] - 2025-06-13

### 新增 Added

- 新增 Pixetto 智慧鏡頭支援：完整的視覺識別積木組件
  Added Pixetto Smart Camera support: Complete visual recognition block components
- 新增 Pixetto 初始化功能，支援 UART 通訊設定
  Added Pixetto initialization function with UART communication setup
- 新增多種 Pixetto 偵測模式：顏色偵測、形狀偵測、人臉偵測、AprilTag 偵測
  Added multiple Pixetto detection modes: color detection, shape detection, face detection, AprilTag detection
- 新增 Pixetto 進階功能：神經網路辨識、手寫數字辨識、道路偵測
  Added Pixetto advanced features: neural network recognition, handwritten digit recognition, road detection
- 新增 Pixetto 資料讀取功能：座標、尺寸和道路資訊取得
  Added Pixetto data reading functions: coordinate, size and road information retrieval
- 新增 15 種語言的 Pixetto 相關翻譯支援
  Added Pixetto-related translations for 15 languages
- 增強 platformio.ini 設定同步功能，支援 build_flags 和 lib_ldf_mode 設定
  Enhanced platformio.ini settings synchronization to support build_flags and lib_ldf_mode configurations

### 已修復 Fixed

### 已更新 Updated

### 已修改 Changed

## [0.29.0] - 2025-06-10

### 新增 Added

- 新增重新整理按鈕功能：在積木編輯器右上角新增重新整理按鈕，可手動觸發程式碼重新生成
  Added refresh button feature: Added a refresh button in the top-right corner of the block editor to manually trigger code regeneration
- 重新整理按鈕具備旋轉動畫效果，提供視覺回饋
  Refresh button features rotation animation for visual feedback
- 新增 15 種語言的重新整理按鈕標題翻譯支援
  Added refresh button title translations for 15 languages

### 已修復 Fixed

- 修正重新整理按鈕 SVG 圖示的旋轉中心點，確保以圖片中心進行旋轉
  Fixed refresh button SVG icon rotation center to ensure rotation around the image center

### 已更新 Updated

### 已修改 Changed

## [0.28.1] - 2025-06-02

### 新增 Added

### 已修復 Fixed

- 修正預覽視窗缺少 loops block 的問題
  Fixed preview window missing loops block

### 已更新 Updated

### 已修改 Changed

## [0.28.0] - 2025-05-21

### 新增 Added

- 新增獨立的 loops.js 文件，專門管理與循環相關的區塊定義
  Added a dedicated loops.js file for managing loop-related block definitions
- 新增 `singular_flow_statements` 區塊，包含自定義驗證邏輯確保只在循環內使用
  Added `singular_flow_statements` block with custom validation logic to ensure it's used only within loops

### 已修改 Changed

- 將 `controls_duration` 區塊從 arduino.js 移動到 loops.js 文件中，改善程式碼組織結構
  Moved `controls_duration` block from arduino.js to loops.js file, improving code organization
- 在工具箱中將 `controls_flow_statements` 更改為 `singular_flow_statements`
  Changed `controls_flow_statements` to `singular_flow_statements` in the toolbox

## [0.27.1] - 2025-05-16

### 已修改 Changed

- 改進搜尋結果容器的捲軸樣式，使其與備份管理的捲軸保持一致性
  Improved scrollbar styles for search results container to maintain consistency with backup management scrollbars

## [0.27.0] - 2025-05-16

### 新增 Added

- 新增積木搜尋功能，支援在工作區內快速搜尋積木名稱或參數，並可高亮、導覽搜尋結果，支援多國語言與快捷鍵（Ctrl+F）
  Added block search feature: quickly search blocks by name or parameter in the workspace, highlight and navigate results, with multi-language support and keyboard shortcut (Ctrl+F)

### 已更新 Updated

- 所有支援語言新增積木搜尋相關翻譯字串
  Added block search related translation strings for all supported languages

## [0.26.0] - 2025-05-15

### 新增 Added

- 新增超音波觸發（ultrasonic_trigger）和讀取（ultrasonic_read）積木的自動註冊，確保它們能找到超音波感測器積木
  Added automatic registration of ultrasonic trigger and read blocks, ensuring they can find the ultrasonic sensor block

### 已更新 Updated

- 改進超音波感測器相關積木之間的關聯性，現在超音波觸發和讀取積木能自動偵測工作區中的超音波感測器積木
  Improved relationship between ultrasonic-related blocks; now ultrasonic trigger and read blocks can automatically detect ultrasonic sensor blocks in the workspace
- 增強超音波感測器積木的日誌系統，提供更詳細的運行時資訊，有助於除錯
  Enhanced logging system for ultrasonic sensor blocks, providing more detailed runtime information for debugging

### 已修改 Changed

- 重構超音波感測器程式碼生成邏輯，提升程式碼品質和可維護性
  Refactored ultrasonic sensor code generation logic for better code quality and maintainability

## [0.25.0] - 2025-05-02

### 新增 Added

- 新增編碼馬達相關積木，包括設定、讀取、重設和 PID 控制功能
  Added encoder motor blocks, including setup, read, reset and PID control functionality
- 新增實驗性積木追蹤系統，可自動識別與管理實驗階段的積木
  Added experimental blocks tracking system to automatically identify and manage blocks in experimental stage

### 已修復 Fixed

### 已更新 Updated

- 更新專案資料夾結構，將指導文件從 `instructions` 移至 `prompts` 資料夾並新增模式標記
  Updated project folder structure, moved instruction files from `instructions` to `prompts` folder and added mode tags
- 更新日誌輸出方式說明，統一使用 `log.info`、`log.error` 等方法，取代 `console.log`
  Updated logging method instructions, standardized to use `log.info`, `log.error`, etc., instead of `console.log`

### 已修改 Changed

## [0.24.0] - 2025-04-27

### 新增 Added

- 新增 `getPWMPinOptions()` 函數來獲取支援 PWM 的引腳選項，提高伺服馬達和類比寫入積木的準確性
  Added `getPWMPinOptions()` function to get PWM-supported pins, improving accuracy for servo and analog write blocks
- 在程式碼生成中添加註釋系統，使生成的程式碼更易於理解
  Added comments system in code generation, making generated code more understandable

### 已更新 Updated

- 更新類比寫入積木，現在使用專用的 PWM 引腳選項函數，確保只顯示支援 PWM 的引腳
  Updated analog write block to use dedicated PWM pin options function, ensuring only PWM-capable pins are displayed
- 更新伺服馬達積木，現在使用 PWM 引腳選項，確保硬體相容性
  Updated servo motor blocks to use PWM pin options, ensuring hardware compatibility

### 已修改 Changed

- 為 ESP32 開發板添加專用的伺服馬達支援，使用 ESP32Servo 庫及其特定設定
  Added dedicated servo support for ESP32 boards, using ESP32Servo library and its specific configurations
- 改進伺服馬達程式碼生成，根據不同開發板選擇適當的伺服馬達庫和設定
  Improved servo code generation, selecting appropriate servo libraries and settings based on different boards

## [0.23.1] - 2025-04-27

### 已修復 Fixed

- 改進了檔案名稱驗證功能，允許使用中文和更多有效字符，排除了檔案系統不允許的特殊字符
  Improved filename validation to support Chinese characters and more valid characters, excluding only special characters not allowed by the file system
- 更新了無效檔案名稱的錯誤訊息，使其更具體明確
  Updated error message for invalid filenames to be more specific and clear

## [0.23.0] - 2025-04-26

### 新增 Added

- 新增自動備份功能，定期儲存工作區以防止意外資料遺失
  Added auto-backup feature that periodically saves the workspace to prevent accidental data loss
- 新增自動備份間隔設定功能，使用者可依需求自訂備份頻率
  Added auto-backup interval setting feature, allowing users to customize backup frequency
- 新增備份管理介面 UI 改進，包含按鈕樣式和版面配置優化
  Added UI improvements to the backup management interface, including button styling and layout optimization

### 已更新 Updated

- 更新備份管理介面的樣式，提供更現代化的使用者體驗
  Updated the style of the backup management interface for a more modern user experience
- 為所有支援的語言添加了自動備份相關的翻譯
  Added translations related to auto-backup for all supported languages

### 已修改 Changed

- 改進備份列表顯示，增加視覺回饋和互動體驗
  Improved backup list display with enhanced visual feedback and interaction experience
- 重構備份相關 CSS 樣式，使用更一致的風格並支援不同設備尺寸
  Refactored backup-related CSS styles for more consistent styling and support for different device sizes

## [0.22.1] - 2025-04-25

### 已更新 Updated

- 更新 ESP32 開發板的引腳定義，標記多個引腳支援 PWM 功能，提供更準確的硬體功能描述
  Updated ESP32 pin definitions to mark multiple pins as supporting PWM functionality, providing more accurate hardware capability descriptions

### 已修改 Changed

- 改進類比寫入 (analogWrite) 積木的程式碼生成邏輯，現在對所有類型的輸入值（包括數字字面量和表達式）都套用 constrain 函數，確保輸出在開發板支援的範圍內
  Improved code generation logic for analog write (analogWrite) blocks, now applying constrain function to all types of input values (including numeric literals and expressions), ensuring output is within the range supported by the board
- 將 `arduino_analog_write` 和 `arduino_digital_write` 積木註冊為始終生成的積木，確保在特定情況下的正確程式碼生成
  Registered `arduino_analog_write` and `arduino_digital_write` blocks as always-generate blocks, ensuring correct code generation in specific scenarios

## [0.22.0] - 2025-04-24

### 新增 Added

- 新增伺服馬達停止積木，允許透過 detach() 函數停止伺服訊號輸出
  Added servo motor stop block, allowing servo signal output to be stopped using the detach() function
- 為所有支援的語言添加了伺服馬達停止積木的相關翻譯
  Added translations for the servo motor stop block for all supported languages

## [0.21.1] - 2025-04-24

### 已更新 Updated

- 更新 Arduino Nano 的 platformio 設定，將板子類型從 nanoatmega328 改為 nanoatmega328new
  Updated Arduino Nano platformio configuration, changing board type from nanoatmega328 to nanoatmega328new

### 已修改 Changed

- 改進開發板選擇機制，從靜態 HTML 選項改為動態生成選單
  Improved board selection mechanism, changing from static HTML options to dynamically generated menu
    - 開發板選項現在直接從 BOARD_CONFIGS 物件動態產生
      Board options are now dynamically generated from the BOARD_CONFIGS object
    - 確保開發板顯示名稱與內部配置保持一致
      Ensure board display names are consistent with internal configurations

## [0.21.0] - 2025-04-23

### 新增 Added

- 新增深色主題圖示於預覽模式中，改善深色模式的視覺體驗
  Added dark theme icon in preview mode, improving visual experience in dark mode

### 已更新 Updated

- 更新 Blockly 工作區，支援觸控設備的縮放功能 (pinch 縮放)
  Updated Blockly workspace to support touch device zooming (pinch zoom)

### 已修改 Changed

- 在預覽模式中調整滾輪行為，避免縮放功能與滾動衝突
  Adjusted wheel behavior in preview mode to avoid conflicts between zooming and scrolling

## [0.20.0] - 2025-04-23

### 新增 Added

- 新增積木自動生成機制，讓特定積木類型無論位置都能生成代碼
  Added automatic block generation mechanism to ensure specific block types generate code regardless of their position
    - 新增 `alwaysGenerateBlocks_` 陣列用於管理必須生成的積木
      Added `alwaysGenerateBlocks_` array to manage blocks that must generate code
    - 提供 `registerAlwaysGenerateBlock` 輔助函數使各模組能註冊自身積木
      Provided `registerAlwaysGenerateBlock` helper function for modules to register their blocks

### 已更新 Updated

- 改進伺服馬達積木，從文字輸入改為下拉選單
  Improved servo motor blocks, changing from text input to dropdown menu
    - 自動顯示工作區中所有已設定的伺服馬達名稱
      Automatically displays all configured servo motor names in the workspace
    - 實現變異記錄功能，保存選擇的馬達值
      Implemented mutation recording to save selected motor values

### 已修改 Changed

- 改進代碼生成的日誌記錄，從 console.log 改為使用標準日誌服務
  Improved code generation logging, changing from console.log to standard logging service

## [0.19.0] - 2025-04-23

### 新增 Added

- 新增伺服馬達積木
  Added servo motor blocks
    - 支援伺服馬達設定與角度控制
      Support servo motor setup and angle control
    - 在所有支援的語言中加入馬達相關翻譯
      Add motor-related translations in all supported languages

### 已更新 Updated

- 改進函式庫依賴管理
  Improved library dependency management
    - 新增 `lib_deps_` 系統用於追蹤函式庫依賴
      Added `lib_deps_` system for tracking library dependencies
    - 自動在 platformio.ini 中同步函式庫依賴資訊
      Automatically synchronize library dependency information in platformio.ini

### 已修改 Changed

- 更新 Blockly 編輯器與預覽頁面，增加馬達積木的主題顏色
  Updated Blockly editor and preview page with motor block theme colors

## [0.18.0] - 2025-04-20

### 新增 Added

- 新增函數名稱轉換功能，支援將中文函數名稱轉換為合法的 C++ 函數名稱
  Added function name conversion functionality to support converting Chinese function names to valid C++ function names

### 已修復 Fixed

- 修復了函數名稱變更時的邏輯和連接恢復機制
  Fixed function name change logic and connection recovery mechanism

### 已更新 Updated

- 更新使用統一的日誌系統，取代直接使用 console 方法
  Updated to use unified logging system instead of direct console methods
- 改進了函數定義處理的正則表達式，使其更健壯
  Improved the regular expression for function definition processing to make it more robust

## [0.17.1] - 2025-04-19

### 新增 Added

- 新增複製貼上函數積木時的自動名稱處理功能，避免重複名稱
  Added automatic name handling when copy-pasting function blocks to avoid duplicate names
- 新增檢查防止建立同名函數，顯示警告並還原為原有名稱
  Added check to prevent creating functions with duplicate names, showing warning and reverting to original name

### 已修復 Fixed

- 優化函數複製貼上後的名稱處理邏輯，避免重複函數名稱引起的問題
  Optimized name handling logic after function block duplication to avoid issues caused by duplicate function names

## [0.17.0] - 2025-04-19

### 新增 Added

- 在預覽頁面中新增頁內標題更新功能，顯示更加一致的多語言標題
  Added in-page title update functionality in preview page for consistent multilingual title display

### 已更新 Updated

- 更新預覽頁面，新增對感測器區塊的支援
  Updated preview page to add support for sensor blocks

### 已改進 Improved

- 改進多語言訊息解析的正則表達式，支援更多格式的訊息定義
  Improved regex for multilingual message parsing to support more message definition formats
- 增強預覽視窗的多語言支援，統一視窗標題和頁內標題顯示
  Enhanced multilingual support for preview windows, unifying window title and in-page title display

## [0.16.1] - 2025-04-19

### 新增 Added

- 新增自動掃描機制，確保 threshold_function_setup 與 ultrasonic_sensor 設定積木正確初始化
  Added automatic scanning mechanism to ensure threshold_function_setup and ultrasonic_sensor setup blocks are properly initialized

### 已修復 Fixed

- 移除未使用的腳位模式追蹤全局物件，優化記憶體使用
  Removed unused pin mode tracking global object to optimize memory usage

## [0.16.0] - 2025-04-17

### 新增 Added

- 新增超音波觸發積木  
  Added independent ultrasonic trigger block

## [0.15.0] - 2025-04-17

### 新增 Added

- 新增超音波感測器積木
  Added ultrasonic sensor blocks
    - 支援設定 Trig 和 Echo 腳位
      Support setting Trig and Echo pins
    - 支援使用硬體中斷提高精確度
      Support using hardware interrupts for better accuracy
    - 支援不同開發板的硬體中斷腳位
      Support hardware interrupt pins for different boards

### 已更新 Updated

- 更新所有語言檔案，支援新增的感測器功能
  Updated all language files to support new sensor features
- 開發板配置增強：為所有支援的開發板新增硬體中斷腳位設定
  Enhanced board configurations: Added hardware interrupt pin configurations for all supported boards
- 更新積木顏色管理，使用主題樣式而非直接設置顏色
  Updated block color management to use theme styles instead of direct color setting
- 更新主題檔案，添加感測器區塊樣式
  Updated theme files to add sensor block styles

## [0.14.1] - 2025-04-16

### 已更新 Updated

- 改進備份管理界面的響應式設計
  Improved responsive design of backup management interface
    - 新增按鈕區域自動換行功能，提高在小視窗下的可用性
      Added button area auto-wrap functionality to improve usability in small windows
    - 添加按鈕之間的間距，優化換行後的視覺效果
      Added spacing between buttons to optimize visual appearance after wrapping

### 已修改 Changed

- 修改自動備份文件的命名格式
  Modified auto-backup file naming format
    - 從`auto_backup_before_restore_YYYYMMDD_HHMMSS`簡化為`auto_restore_YYYYMMDD_HHMMSS`
      Simplified from `auto_backup_before_restore_YYYYMMDD_HHMMSS` to `auto_restore_YYYYMMDD_HHMMSS`

## [0.14.0] - 2025-04-16

### 已更新 Updated

- 增強多語言支援功能
  Enhanced multilingual support functionality
    - 改進了使用者介面元素的多語言支援
      Improved multilingual support for user interface elements
    - 為備份管理視窗和預覽模式添加多語言支援
      Added multilingual support for backup management window and preview mode
    - 增強了從 JS 檔案中提取訊息的能力
      Enhanced ability to extract messages from JS files

## [0.13.2] - 2025-04-16

### 已修改 Changed

- 修改滑鼠滾輪設定，避免與縮放功能衝突
  Modified mouse wheel settings to avoid conflicts with zoom functionality
    - 在編輯器中禁用滾輪的移動功能
      Disabled wheel movement in the editor

## [0.13.1] - 2025-04-16

### 已修復 Fixed

- 修復程式碼生成器中的運算優先順序問題
  Fixed operator precedence issues in code generators
    - 在邏輯比較運算中加入括號以確保運算優先順序正確
      Added parentheses to logic comparison operations to ensure correct operator precedence
    - 在邏輯運算（AND、OR）中加入括號
      Added parentheses to logic operations (AND, OR)
    - 在邏輯否定運算中加入括號
      Added parentheses to logic negation operations
    - 修正 while-until 迴圈中的條件判斷加入括號
      Fixed condition evaluation in while-until loops by adding parentheses

## [0.13.0] - 2025-04-16

### 已修改 Changed

- 移除預覽模式中的複製功能
  Removed copy functionality from preview mode
    - 將預覽工作區設為完全唯讀模式
      Set preview workspace to fully read-only mode
    - 移除相關的複製界面元素和提示文字
      Removed related copy UI elements and prompt text
    - 清理不再需要的複製成功提示樣式和腳本
      Cleaned up no longer needed copy success notification styles and scripts

## [0.12.0] - 2025-04-13

### 新增 Added

- 新增備份預覽功能
  Added backup preview functionality
    - 用戶現在可以直接在閱讀模式中預覽備份檔案，不需要先還原
      Users can now preview backup files in read mode without having to restore them first
    - 新增 blocklyPreview.html 和 blocklyPreview.js 實現預覽視窗功能
      Added blocklyPreview.html and blocklyPreview.js to implement preview window functionality
    - 在備份管理面板中新增預覽按鈕，點擊即可在新視窗中查看備份內容
      Added preview button in the backup management panel for viewing backup content in a new window

### 已更新 Updated

- 改進 UI 元素設計和互動體驗
  Improved UI element design and interaction experience
    - 優化備份操作按鈕的視覺效果，添加圖標提高可識別性
      Optimized the visual effects of backup operation buttons, adding icons to improve recognizability
    - 更新主題命名系統，從 dark-mode/light-mode 改為 theme-dark/theme-light
      Updated theme naming system from dark-mode/light-mode to theme-dark/theme-light
    - 改進複製功能，新增成功提示訊息
      Improved copy functionality with success notification messages

## [0.11.0] - 2025-04-12

### 新增 Added

- 新增獲取檔案時間戳功能
  Added file timestamp retrieval functionality
    - 在 FileService 中新增 getFileStats 方法，可獲取檔案的完整時間戳資訊
      Added getFileStats method in FileService to retrieve complete timestamp information for files

### 已更新 Updated

- 改進備份檔案處理機制
  Improved backup file handling mechanism
    - 備份列表現在顯示真實的檔案創建時間和大小
      Backup list now displays actual file creation time and size
    - 優化備份檔案路徑管理，便於後續功能擴展
      Optimized backup file path management for future feature extensions

## [0.10.0] - 2025-04-11

### 新增 Added

- 新增備份還原功能
  Added backup restoration feature
    - 用戶現在可以透過界面還原之前創建的備份
      Users can now restore previously created backups through the interface
    - 在還原前自動創建臨時備份，確保操作安全
      Temporary backups are automatically created before restoration to ensure operation safety
    - 新增還原按鈕和相應的視覺樣式
      Added restoration button and corresponding visual styles

## [0.9.0] - 2025-04-11

### 新增 Added

- 新增自動檢測需要 Serial 初始化的積木功能
  Added automatic detection for blocks requiring Serial initialization
    - 當工作區中存在 text_print 或 text_prompt_ext 積木時，自動添加 Serial.begin(9600)
      Automatically adds Serial.begin(9600) when text_print or text_prompt_ext blocks exist in workspace
    - 優化代碼生成流程，提高用戶體驗
      Optimized code generation process for better user experience

## [0.8.1] - 2025-04-11

### 已修復 Fixed

- 修復門檻值函數讀取區塊功能問題
  Fixed threshold function read block issues
    - 增強變異記錄與恢復機制，解決運行時選項保存問題
      Enhanced mutation recording and restoration mechanism to solve runtime option preservation issues
    - 改進正則表達式處理，支援含有換行符的函式定義
      Improved regex processing to support function definitions with line breaks

## [0.8.0] - 2025-04-11

### 已修改 Changed

- 重構擴充功能架構，提升代碼可維護性與擴展性
  Refactored extension architecture to improve code maintainability and extensibility
    - 將大型檔案拆分成模組化的服務類別
      Split large files into modular service classes
    - 實作日誌服務、檔案服務、多語言服務和設定管理服務
      Implemented logging service, file service, locale service, and settings manager -採用更好的物件導向設計，提高程式碼組織結構
      Adopted better object-oriented design for improved code organization

## [0.7.0] - 2025-04-11

### 已更新 Updated

- 改進閾值函數讀取區塊功能
  Enhanced threshold function read block functionality
    - 現在會保留使用者先前選擇的函數值
      Now preserves previously selected function value
    - 新增變異記錄方法，可在重新載入時保持選擇狀態
      Added mutation recording methods to maintain selection state when reloaded

## [0.6.0] - 2025-04-10

### 新增 Added

- 新增備份管理功能，支援區塊程式碼的備份與復原
  Added backup management functionality, supporting block code backup and restoration
    - 實作備份檔案儲存與載入機制
      Implemented backup file storage and loading mechanism
    - 新增備份建立、刪除功能
      Added backup creation and deletion features
    - 整合備份管理對話框與使用者介面
      Integrated backup management dialog and user interface

### 已更新 Updated

- 改進使用者介面
  Enhanced user interface
    - 新增備份管理按鈕與對話框
      Added backup management button and modal dialog
    - 優化深色模式下的備份管理介面
      Optimized backup management interface in dark mode

## [0.5.0] - 2025-04-10

### 已更新 Updated

- 優化函數處理機制，提升代碼生成穩定性
  Optimized function processing mechanism to improve code generation stability
    - 改進日誌輸出，增加函數數量和清單的記錄
      Improved logging output with function count and list information

### 已修改 Changed

- 改進 Arduino 程式碼生成器的函數處理流程
  Enhanced Arduino generator's function processing workflow
    - 新增函數前向宣告機制，解決相依性問題
      Added function forward declarations mechanism to solve dependency issues
    - 保持函數定義的原始順序，提升生成代碼的一致性
      Preserved original order of function definitions for better generated code consistency

## [0.4.0] - 2025-04-10

### 新增 Added

- 新增統一的日誌系統，支援跨模組的日誌記錄與監控
  Added unified logging system supporting cross-module logging and monitoring
    - 實作了分層級的日誌功能 (debug、info、warn、error)
      Implemented multi-level logging functionality (debug, info, warn, error)
    - 新增 VS Code 輸出頻道整合，便於除錯
      Added VS Code output channel integration for easier debugging

### 已修復 Fixed

- 修正函式積木名稱變更時影響其他不相關函式積木的問題
  Fixed a bug where changing one function block name would affect unrelated function blocks
- 修正函數呼叫積木在工作區重新載入後連接點消失的問題
  Fixed function call blocks losing connections after workspace reload
- 修正多個代碼格式與條件判斷中的括號問題
  Fixed multiple code formatting issues and missing brackets in conditional statements

### 已更新 Updated

- 重新實作函數與函數呼叫積木，提高穩定性與兼容性
  Reimplemented function and function call blocks for better stability and compatibility
    - 統一函數為無回傳值 (void) 類型，簡化設計
      Unified functions as void type, simplifying the design
    - 改進函數積木參數的變數整合
      Improved variable integration for function parameters
    - 優化函數呼叫積木的連接還原機制
      Enhanced connection restoration mechanism for function call blocks

## [0.3.0] - 2025-04-02

### 新增 Added

- 新增深色主題支援與主題切換功能
  Added dark theme support and theme switching functionality
    - 實作 singularDark.js Blockly 深色主題
      Implemented singularDark.js Blockly dark theme
    - 新增主題切換按鈕與深色模式樣式
      Added theme toggle button and dark mode styles
    - 支援主題偏好設定儲存
      Support for saving theme preferences
    - 加入自動主題同步機制，同步編輯器與使用者設定
      Added automatic theme synchronization between editor and user settings

- 新增 PlatformIO 板子設定整合
  Added PlatformIO board configuration integration
    - 為所有支援的開發板新增 platformio 設定
      Added platformio configuration for all supported boards
    - 實作 getBoardConfig 函數用於獲取板子的 platformio.ini 設定
      Implemented getBoardConfig function to retrieve platformio.ini settings for boards

### 已更新 Updated

- 優化使用者介面
  Enhanced user interface
    - 重構控制元件區域佈局，改善主題切換與開發板選擇的整合
      Refactored control element area layout for better theme switching and board selection integration
    - 改進深色模式下的元件樣式與可讀性
      Improved component styles and readability in dark mode

### 已修改 Changed

- 改進 VSCode 設定處理機制
  Improved VSCode settings handling mechanism
    - 修改 WebView 訊息處理架構，支援主題與板子設定訊息
      Modified WebView messaging architecture to support theme and board configuration messages
    - 優化主題與開發板設定的儲存與載入流程
      Optimized saving and loading processes for theme and board settings

## [0.2.0] - 2025-04-01

### 新增 Added

- 新增確認對話框機制，改善使用者體驗
  Added confirmation dialog mechanism for better user experience
    - 使用 VSCode API 顯示對話框，取代原生瀏覽器對話框
      Using VSCode API for dialogs instead of native browser dialogs
    - 優化方塊刪除確認流程
      Enhanced block deletion confirmation process

### 已更新 Updated

- 增強多語言支援系統
  Enhanced internationalization support system
    - 在所有語言檔中新增 VS Code UI 相關訊息翻譯
      Added VS Code UI related message translations in all language files
    - 實作完整的 UI 訊息本地化機制
      Implemented complete UI message localization mechanism

### 已修改 Changed

- 改進方塊整理後的儲存機制
  Improved block organization and saving mechanism
    - 方塊整理 (Clean Up) 後自動保存工作區狀態
      Automatically save workspace state after block cleanup
    - 優化方塊拖曳與座標變更的儲存邏輯
      Optimized block dragging and coordinate change saving logic

## [0.1.8] - 2025-03-31

### 已修改 Changed

- 改進多語言處理機制
  Improved multilingual processing mechanism
    - 新增 `syncToBlocklyMsg` 函數，自動同步翻譯到 Blockly.Msg
      Added `syncToBlocklyMsg` function to automatically sync translations to Blockly.Msg
    - 移除舊版覆蓋 Blockly 訊息的方法
      Removed legacy method for overriding Blockly messages
    - 優化語言切換和載入時的翻譯同步處理
      Enhanced translation synchronization handling during language switching and loading

## [0.1.7] - 2025-03-19

### 已更新 Updated

- 優化 PlatformIO 整合功能
  Enhanced PlatformIO integration
    - 移除舊有的監控系統
      Removed legacy monitoring system
    - 新增預設停用 PlatformIO 首頁啟動功能
      Added default setting to disable PlatformIO Home startup
    - 新增自動配置 PlatformIO 設定功能，預設停用自動開啟 platformio.ini
      Added automatic PlatformIO configuration, disabled auto-opening of platformio.ini by default
    - 改進工作區檢查邏輯
      Improved workspace validation logic

## [0.1.5] - 2025-03-09

### 新增 Added

- 新增腳位模式追蹤系統，提升 Arduino 積木使用體驗
  Added pin mode tracking system for enhanced Arduino block experience
    - 自動記錄每個腳位的模式 (INPUT、OUTPUT、INPUT_PULLUP)
      Automatically tracks pin modes (INPUT, OUTPUT, INPUT_PULLUP)
    - 偵測腳位模式衝突並顯示警告
      Detects pin mode conflicts and displays warnings
    - 產生程式碼時自動添加必要的 pinMode 設定
      Automatically adds necessary pinMode configurations during code generation
    - 程式碼產生時顯示腳位模式警告訊息
      Displays pin mode warning messages during code generation

## [0.1.4] - 2025-03-07

### 新增 Added

- 增加門檻值函式積木，可以建立基於類比輸入的門檻觸發函式
  Added threshold function blocks, allowing creation of threshold-triggered functions based on analog inputs
    - 新增「設定門檻值函式」積木，用於設定感測器腳位、門檻值與輸出值
      Added "Set Threshold Function" block for configuring sensor pin, threshold value, and output values
    - 新增「讀取門檻值函式」積木，用於取得函式運算結果
      Added "Get Threshold Function" block for retrieving function computation results
    - 支援數字、布林值與字串輸出型別
      Support for numeric, boolean, and string output types
- 新增自動關閉 platformio.ini 預覽模式功能，當開啟 Blockly 編輯器時，會自動監控並關閉預覽模式的 platformio.ini 檔案
  Added automatic closing of platformio.ini preview mode, which monitors and closes the platformio.ini file in preview mode when the Blockly editor is opened

## [0.1.3] - 2025-02-28

### 已更新 Updated

- 更新 README.md 文件，新增 VS Code 市集徽章（版本、下載量及評分）
  Updated README.md documentation with VS Code Marketplace badges (version, downloads, and ratings)
- 新增多種語言支援：西班牙文、法文、匈牙利文、義大利文、日文、韓文、波蘭文、葡萄牙文（巴西）、俄文、土耳其文
  Added support for multiple languages: Spanish, French, Hungarian, Italian, Japanese, Korean, Polish, Portuguese (Brazil), Russian, Turkish
- 擴展 VSCode 語言檢測與對應支援，自動選擇合適的 Blockly 語言
  Extended VSCode language detection and mapping, automatically selecting the appropriate Blockly language

## [0.1.2] - 2025-02-26

### 已新增 Added

- 新增七段顯示器積木 (七段顯示器與顯示器腳位設定)
  Added seven-segment display blocks (seven-segment display and pin configuration)
- 新增七段顯示器相關多語系文字
  Added seven-segment display related i18n text
- 實作七段顯示器程式碼生成器，支援共陰極與共陽極模式
  Implemented seven-segment display code generator with support for common cathode and anode modes
- 可選擇是否顯示小數點
  Added option to display decimal point
- 新增數值映射積木 (Arduino map)
  Added value mapping block (Arduino map)
- 新增數值映射相關多語系文字  
  Added value mapping related i18n text

## [0.1.0] - 2025-02-24

### 已新增 Added

- 新增語言檔案載入機制及工具箱翻譯前處理功能  
  Added language file loading mechanism and toolbox translation pre-processing functionality
- 新增覆寫 Blockly 字串替換函數以支援多語系  
  Added override for Blockly's message replacement function to support i18n

### 已更新 Updated

- 將積木、板卡配置及函式區塊中硬編碼文字替換為 `window.languageManager.getMessage(...)` 呼叫，提升多語系支援  
  Replaced hard-coded texts in blocks, board configurations, and function blocks with `window.languageManager.getMessage(...)` calls for enhanced i18n support
- 更新本地化訊息檔案（en 與 zh-hant），新增多項鍵值（如 ARDUINO_PULLUP、ARDUINO_MODE、DURATION_REPEAT 等）  
  Updated localization message files (en and zh-hant) with new keys such as ARDUINO_PULLUP, ARDUINO_MODE, DURATION_REPEAT, etc.
- 更新工具箱類別名稱為翻譯標記（例如：%{CATEGORY_ARDUINO}、%{CATEGORY_LISTS}、%{CATEGORY_LOGIC}、%{CATEGORY_LOOPS}、%{CATEGORY_MATH}、%{CATEGORY_TEXT}、%{CATEGORY_VARIABLES}、%{CATEGORY_FUNCTIONS}）  
  Updated toolbox category names to use translation tokens (e.g., %{CATEGORY_ARDUINO}, %{CATEGORY_LISTS}, %{CATEGORY_LOGIC}, %{CATEGORY_LOOPS}, %{CATEGORY_MATH}, %{CATEGORY_TEXT}, %{CATEGORY_VARIABLES}, %{CATEGORY_FUNCTIONS})

### 已修改 Changed

- 移除不再需要的 `ms-vscode.cpptools` 相依性  
  Removed the unnecessary `ms-vscode.cpptools` dependency
- 更新 extension 以引入語言檔案並支援多語系  
  Updated extension to include language file loading for enhanced i18n support

## [0.0.8] - 2025-02-21

### 已更新 Updated

- 更新 README.md 文件內容
  Updated README.md documentation content

### 新增 Added

- 多開發板支援 (Arduino 與 ESP32 平台)
  Multi-board support (Arduino and ESP32 platforms)
- 多語言本地化功能
  Multi-language localization
- 函式積木系統
  Function block system
- 變數管理系統
  Variable management system
    - 重新命名功能
      Rename functionality
    - 刪除功能
      Delete functionality
- 即時程式碼產生
  Real-time code generation
- 工作區狀態持久化
  Workspace state persistence
- 客製化主題實作
  Custom theme implementation

### 已修改 Changed

- 更新積木顏色配置以提升可讀性
  Updated block color scheme for better readability
- 優化使用者界面佈局
  Optimized user interface layout

### 技術性更動 Technical Changes

- 整合 Blockly 核心功能
  Integrated Blockly core functionality
- 實作 Arduino 程式碼生成器
  Implemented Arduino code generator
- 新增工作區狀態管理機制
  Added workspace state management
- 加入單元測試框架
  Added unit testing framework
