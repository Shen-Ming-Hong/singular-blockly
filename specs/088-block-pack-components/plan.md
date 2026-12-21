# 實作計畫：積木包共用零件

**Branch**: `claude/project-thread-72zhc4` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)
**Input**: `specs/088-block-pack-components/spec.md`

## Summary

在積木包加入「零件」：一個硬體模組的標頭檔、函式庫、物件宣告、共用小函式與 setup 只寫一次，積木勾選要用哪個零件。學生用「設定〈零件〉」積木建立有名稱的實例（可以多個），使用零件的積木以下拉選單選實例。產生程式碼時用 C++ 命名空間隔離零件與實例、跨積木包相同的零件只輸出一份。積木改用「函式」描述（名稱＋本體），讓 AI 依產品 Skill 寫的積木包能直接在設計器編輯。格式升為 `formatVersion: 2`，v1 照常讀取，在設計器儲存時轉換。

**實作前提**：PR 395（設計器分頁版面、整包共用區移到左側清單最上方、`designFromPack()`）合併後，從最新 `origin/master` 同步再開始 Phase 2 之後的工作。Phase 1 的驗證器與產生器可以先寫，但仍等 395 合併後再 rebase 開 PR，避免同時改 `blockDesigner.js`。

## Technical Context

**Language/Version**: TypeScript 6.0.3（Extension Host）、WebView JavaScript（Blockly 13.2.1）
**Primary Dependencies**: Blockly 13.2.1、PlatformIO（`lib_deps`）
**Storage**: `blockly/main.json` 的 `workspace.customBlocks`、`.sbpack.json`
**Testing**: Mocha + Sinon（`src/test/suite/blockPackValidator.test.ts`、`blockPacks` 產生器契約測試、`blockDesigner.contract.test.ts`）、PlatformIO 實際編譯（雲端容器）、`cloud-local-verification` 的 VS Code webview 截圖與互動
**Target Platform**: ESP32 DevKit（Arduino C++）
**Constraints**: 積木包 256 KB 上限；v1 產生結果位元組不變；WebView 不能 import 進 Node 測試，產生器用契約測試（載入 `media/blockly/blockPacks.js` 於 vm）
**Scale/Scope**: 每包 10 個零件、每零件 10 個設定項目、每零件 8 個實例

## Constitution Check

| 原則 | 狀態 | 說明 |
| --- | --- | --- |
| I 簡單可維護 | 通過 | 用 C++ 命名空間，不解析或改寫作者的程式 |
| II 模組化 | 通過 | 零件身分計算、libDeps 合併、命名空間產生寫成純函式，產生器只組裝 |
| III 避免過度開發 | 通過（有取捨） | 不做零件依賴、不做獨立零件庫、不做完整 semver；多實例依 Ray 決定納入 |
| IV 彈性 | 通過 | v1／v2 並存；模板積木仍可用 |
| V 研究導向 | 通過 | 見 [research.md](research.md)（MakeCode、Arduino Library spec、PlatformIO、mBlock 反例） |
| VI 結構化日誌 | 通過 | Extension Host 新增的驗證訊息用 `log()` |
| VII 測試覆蓋 | 通過 | 驗證器、零件身分、libDeps 合併、產生器、設計器往返都有契約測試；UI 以雲端截圖與互動驗證 |
| VIII 純函式 | 通過 | 見 II |
| IX 繁中文件 | 通過 | 規格與計畫為繁中；產品 Skill 依規定為英文 |
| X 發布管理 | 通過 | 新介面＋產生程式碼影響燒錄 → 需 Ray 確認外觀與實機測試（PN532 或 NeoPixel）後合併 |
| XI Agent Skills | 通過 | 改 `resources/project-skills/` 來源並重新產生契約 |

## Project Structure

### Documentation

```text
specs/088-block-pack-components/
├── spec.md
├── research.md
├── data-model.md
├── plan.md
├── quickstart.md
├── contracts/block-pack-format-v2.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code（會改的檔案）

```text
src/types/blockPack.ts                     # v2 型別：Component、ComponentSetting、BlockFunction
src/services/blockPackValidator.ts         # v1/v2 驗證、新錯誤代碼
src/services/blockPackService.ts           # 匯入確認列出零件的 libDeps
media/blockly/blockPacks.js                # 「共用零件（088）」一節：零件身分、實例名稱、libDeps 合併、命名空間（實作時併入既有檔案，避免新增 WebView 腳本載入順序）
media/blockly/blockPacks.js                # 設定積木、實例下拉選單、v2 產生器
media/blockly/generators/arduino/index.js  # 未修改：標頭檔沿用 definitions 去重複；setup 不做單行去重複（research D8 修訂）
media/js/blockDesigner.js                  # 零件編輯、積木勾選零件、起手範本、v1→v2 轉換（等 PR 395）
media/js/blockPackTemplates.js             # 新：四個起手範本
media/html/blocklyEdit.html、media/css/blocklyEdit.css
media/locales/*/messages.js                # 15 語系
resources/project-skills/singular-blockly/canonical/references/block-packs.md
scripts/（generate:skill-contract 若需要）
docs/specifications/06-features/block-packs.md
src/test/suite/blockPackValidator.test.ts、blockPacks.contract.test.ts、blockDesigner.contract.test.ts
```

## 分階段

**Phase 1 — 格式與產生器（不碰設計器）**
1. 型別與驗證器 v2（含 v1 回歸快照）。
2. `blockPacks.js` 共用零件一節的純函式：正規化與零件身分、實例 C++ 名稱、libDeps 合併、命名空間程式碼組裝。
3. 產生器：設定積木註冊、`INSTANCE_*` 下拉選單（沿用 `servo_move` 列出設定積木的做法）、v2 函式輸出、setup 順序與去重複、標頭檔去重複、三層孤立防護。
4. 積木包清單提示（`COMPONENT_DIVERGED`、`LIB_DEP_CONFLICT`）。
5. 雲端以 PlatformIO 實際編譯 quickstart 的 `lights` 與 PN532 範例。

**Phase 2 — 設計器（PR 395 合併後）**
1. UI 提案：以 395 合併後的真實 webview 做最小可看版本，截亮色、深色、900 寬，附業界參考三段，給 Ray 確認後才寫完整 UI。預計：左側清單最上方的整包共用區改成「零件」群組（每個零件一列＋「新增零件」選單含四個範本）與「整包共用程式」；選零件時中間顯示零件分頁（函式庫／宣告與共用小函式／setup／設定項目）；積木的外形分頁加「使用的零件」核取清單。
2. 函式格式往返：從 `functions` 還原設計、儲存時寫 `functions` 不寫 `designer.body`。
3. v1 → v2 轉換（延伸 395 的 `designFromPack()`）。
4. 起手範本四個（版本號實作時查 PlatformIO Registry）。
5. 撞名檢查（零件 helpers 函式名、積木函式名、設定項目名稱、關鍵字）。

**Phase 3 — 產品 Skill 與文件**
1. `block-packs.md` 英文說明與完整範例；`generate:project-skills`、`check:project-skills`。
2. `docs/specifications/06-features/block-packs.md`。

## 驗證矩陣

| 項目 | 方式 |
| --- | --- |
| v1 不變 | 既有積木包測試資料的產生程式碼快照比對 |
| v2 驗證 | 每個新錯誤代碼一個失敗案例（先故意改壞確認測試會失敗） |
| 去重複與命名空間 | 契約測試：兩包相同零件、兩包不同零件、兩個實例、一積木兩零件 |
| 可編譯 | 雲端 `pio run`：`lights`（兩實例）、PN532、四個範本 |
| 設計器往返 | 契約測試：v2 開啟→原封儲存→只差版本號 |
| 畫面 | 設計器零件編輯、設定積木、實例下拉選單：亮色、深色、900 寬；uiAudit 為 0 |
| i18n | `validate:i18n`、`test:i18n` |
| 實機 | Ray 在 Mac 用 NeoPixel 或 PN532 燒錄（發布門檻） |

## Complexity Tracking

| 增加的複雜度 | 為什麼需要 | 較簡單的做法為何不夠 |
| --- | --- | --- |
| 每個實例各輸出一份函式 | Ray 選了多實例，又要讓作者照單一實例寫 | 要求作者寫類別或陣列，老師與 AI 都較難 |
| `formatVersion: 2` | 新欄位要讓舊版給出清楚的拒絕訊息 | 只加欄位會在舊版顯示 `UNKNOWN_FIELD`，看不出是版本問題 |
