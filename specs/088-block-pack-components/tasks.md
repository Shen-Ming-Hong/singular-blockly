# Tasks：積木包共用零件

**Input**: [plan.md](plan.md)、[spec.md](spec.md)、[contracts/block-pack-format-v2.md](contracts/block-pack-format-v2.md)
**前提**：T020 之後（設計器）等 PR 395 合併並同步最新 `origin/master`。Phase 1 可先在分支上做，但整個功能 rebase 到 395 之後才開正式 PR。

標記：`[P]` 可平行；`[US1]`… 對應 spec 的使用情境。

## Phase 0：開工檢查

- [x] T001 確認 PR 395 已合併；`git merge origin/master`，`git diff origin/master...HEAD` 只有本功能的變更
- [x] T002 再列一次開啟中 PR 的檔案，與 `blockPacks.js`、`blockDesigner.js`、`blockPackValidator.ts`、locales 重疊的先處理順序

## Phase 1：格式與驗證（US1、US4、US6）

- [x] T010 [US6] 在 `src/test/suite/blockPacks.contract.test.ts` 加 v1 回歸快照：現有測試積木包的產生程式碼與 `lib_deps` 寫成期望值（先跑一次確認在 master 上通過）
- [x] T011 [US1] `src/types/blockPack.ts`：`BlockPackComponent`、`ComponentSetting`、`BlockFunction`、`BlockPackV2`；`BlockPack` 改成 v1｜v2 聯集
- [x] T012 [US1] `src/services/blockPackValidator.ts`：接受 `formatVersion` 1／2；v2 白名單（`components`、`functions`、`helpers`、積木 `components`）、`UNKNOWN_COMPONENT`、`INVALID_FUNCTION`、`INSTANCE_` 保留字、`{{SETTING}}` 引用檢查、數量上限
- [x] T013 [P] [US1] `src/test/suite/blockPackValidator.test.ts`：每個新規則一個失敗案例＋契約範例 `lights` 通過；先故意改壞驗證器確認測試會失敗
- [x] T014 [US1] `src/services/blockPackService.ts`：匯入確認列出所有零件與積木包層級的 `libDeps`；`blockPackService.test.ts` 補案例

## Phase 2：產生器（US1、US2、US3）

- [x] T015 [US3] 新增 `media/blockly/blockPackComponents.js`（純函式，掛在 `window.blockPackComponents`）：零件內容正規化與身分（共用或各包分開）、實例 C++ 名稱（`i_<名稱>`／FNV-1a）、`libDeps` 合併與衝突、命名空間程式碼組裝
- [x] T016 [P] [US3] `blockPacks.contract.test.ts`：兩包相同零件只一份、兩包不同零件各自加前綴、同主版本 libDeps 取高、主版本不同回報衝突、非英文實例名稱
- [x] T017 [US1] `media/blockly/blockPacks.js`：註冊 `packcomp_<pack>__<comp>` 設定積木（`NAME`＋設定項目，只能放 `setup()`、同名第二個警告）；使用零件的積木加 `INSTANCE_<ID>` 下拉選單（沿用 `servo_move` 從工作區列出設定積木）
- [x] T018 [US1][US2] `blockPacks.js` v2 產生：`generator.init` 收集用到的「零件×實例」與「積木函式×實例組合」，依 contract 的順序輸出命名空間、函式與 setup；選到不存在的實例時略過並留註解；三層孤立防護
- [x] T019 [US3] `media/blockly/generators/arduino/index.js`：`#include` 整行去重複（含內建積木）、零件 setup 單行去重複；確認 v1 快照不變
- [x] T019a [P] [US1] 契約測試：兩個實例、一積木兩零件、沒有設定積木用 `i_default`、設定積木放在 `loop()` 的警告
- [x] T019b [US3] 積木包清單提示 `COMPONENT_DIVERGED`、`LIB_DEP_CONFLICT`（WebView 清單列＋15 語系文字）
- [x] T019c 雲端 PlatformIO 實際編譯：contract 的 `lights`（兩實例）、PN532 範例、兩包共用 PN532、兩包不同 PN532

## Phase 3：設計器（US1、US2、US4、US5、US6，等 PR 395）

- [x] T020 用 `modern-web-guidance` 查清單分組、核取清單與分頁做法；以 395 合併後的真實 webview 做最小示意（零件群組、零件分頁、積木「使用的零件」），截亮色、深色、900 寬，連同業界參考三段給 Ray，**Ray 確認後**才做 T021 之後
- [x] T021 [US1] 零件新增、改名、刪除（刪除仍被使用的零件時用共用確認對話框列出受影響的積木）
- [x] T022 [US1][US2] 零件分頁：函式庫（沿用 395 的搜尋）、宣告、共用小函式、setup、設定項目（名稱、種類、預設值、範圍）
- [x] T023 [US1] 積木外形分頁加「使用的零件」核取清單；函式本體分頁的提示列出勾選零件的宣告名稱與共用小函式
- [x] T024 [US4] 函式格式往返：從 `targets.esp32.functions` 還原設計；儲存寫 `functions`，`designer` 只放外觀；`blockDesigner.contract.test.ts` 加「v2 開啟→原封儲存只差版本號」
- [ ] T025 [US6] v1 → v2 轉換：延伸 `designFromPack()`，整包共用內容轉成一個零件；設計器頂端說明；契約測試用 `gacha_nfc` 型的測試資料（不放 Ray 的原檔）比對轉換前後產生的程式效果
- [x] T026 [P] [US5] `media/js/blockPackTemplates.js`：I2C 感測器、UART 模組、NeoPixel 燈條、按鈕四個範本（實作時查 PlatformIO Registry 目前穩定版）；每個範本 `pio run` 編譯通過
- [x] T027 [US2] 撞名檢查：積木函式名、零件 helpers 中的函式名、設定項目名稱、C++ 關鍵字
- [x] T028 15 語系文字（`i18n-maintenance`）；`validate:i18n`、`test:i18n`
- [x] T029 `cloud-local-verification`：設計器零件流程、設定積木、實例下拉選單在亮色、深色、900 寬截圖與互動，uiAudit 為 0；檢查 README GIF 與說明卡片是否受影響

## Phase 4：產品 Skill 與文件（US4）

- [x] T030 [US4] `resources/project-skills/singular-blockly/canonical/references/block-packs.md`（英文）：零件格式、設定項目、實例、共用小函式、命名空間、函式格式、版本規則、完整範例；必要時同步 `compatibility/claude-SKILL.md`
- [x] T031 `npm run generate:project-skills`、`npm run check:project-skills`
- [ ] T032 用產品 Skill 的範例實際走一次 AI 寫入工作區流程，設計器開啟後原封儲存無差異（SC-004）
- [x] T033 [P] `docs/specifications/06-features/block-packs.md` 更新

## Phase 5：收尾

- [ ] T040 `speckit-converge`；`speckit-analyze` 無阻擋項
- [x] T041 合併門檻：`npm run lint`、`compile`、`ci:static`、`xvfb-run -a npm run test:unit:ci`
- [ ] T042 Ray 在 Mac 確認外觀並用 NeoPixel（兩條）或 PN532 燒錄實測（發布門檻：新介面＋產生程式碼影響燒錄），結果記進 PR 描述
- [x] T043 `AGENTS.md` 的 `SPECKIT` 區塊改回 "No feature plan is active. `speckit-plan` points this block at the plan it creates; the feature PR resets it to this line before merging so later sessions are not sent to a finished plan."
- [x] T044 技能回顧寫進 PR 描述；CHANGELOG 註明舊版擴充功能無法讀取 v2 積木包

## 收尾狀態（2026-12-23）

- T015：零件邏輯併入 `media/blockly/blockPacks.js`，沒有另建 `blockPackComponents.js`；T026 的範本放在 `media/js/blockDesigner.js`；T019 的單行去重複不做（research D8 修訂）。
- T025（把既有積木包的整包共用內容自動轉成零件）未做：既有積木包照常使用與儲存成 v1，要用零件時由作者新增。
- T042：Ray 於 2026-12-21 確認設計器版面；兩條燈條的實體硬體測試未做。Ray 於 2026-12-23 要求把客製化積木和本次版本一起發布。
