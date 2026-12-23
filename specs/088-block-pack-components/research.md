# 研究：積木包共用零件

**日期**：2026-12-21　**規格**：[spec.md](spec.md)

## 1. 業界做法

| 參考 | 做法 | 本功能取用的部分 |
| --- | --- | --- |
| [MakeCode 擴充功能與 pxt.json](https://makecode.com/extensions/pxt-json)、[命名慣例](https://makecode.com/extensions/naming-conventions) | 擴充功能以 `dependencies` 引用其他套件，積木程式放在 TypeScript `namespace` 裡；NeoPixel 這類硬體以「建立物件」積木（`neopixel.create(pin, count)`）設定腳位，再把物件交給其他積木 | 以命名空間隔離；腳位放在一個「設定」積木，而不是每個積木都選一次 |
| [Arduino Library specification](https://docs.arduino.cc/arduino-cli/library-specification) | `library.properties` 以 `depends=` 宣告依賴、`includes=` 宣告要加的標頭檔；同一個依賴只安裝一次 | 零件自己宣告標頭檔與函式庫，產生時以函式庫名稱去重複 |
| [PlatformIO `lib_deps`](https://docs.platformio.org/en/latest/projectconf/sections/env/options/library/lib_deps.html)（semver 範圍） | `owner/name@^X.Y.Z` 由 Library Manager 解析版本 | 同一函式庫同主版本取較高版本，主版本不同時提示衝突，不自己做完整的 semver 解析 |
| [mBlock Extension Builder 討論](https://forum.makeblock.com/t/trying-to-understand-the-extension-builders-coding-concepts/20524) | 每個積木各自有 declare／setup 程式區；使用者回報兩個積木的宣告重複輸出、上傳失敗，setup 有時被忽略 | 反例：共用內容放在每個積木上會重複，正是本專案目前跨積木包的問題；改成「零件」為單位 |
| [Blockly Developer Tools](https://developers.google.com/blockly/guides/create-custom-blocks/blockly-developer-tools) | 積木外形與產生器分開定義 | 積木外形仍由設計器拼出，程式碼歸零件與函式 |
| 本專案既有積木 `servo_setup`、`huskylens_init_i2c`、`pixetto_init` | 模組先用一個放在 `setup()` 的初始化積木設定腳位或介面，其他積木直接使用 | 「設定〈零件〉」積木沿用這個慣例，學生已經熟悉 |

**現況與標準的差距**：共用單位只到積木包，跨積木包會重複定義；腳位要在每個積木上選；全域名稱沒有隔離；AI 要寫出設計器能開的積木包必須產生 Blockly 序列化資料。

## 2. 設計決定

### D1：以「零件」為共用單位，屬於積木包

- **Decision**：零件定義在積木包裡（`components`），積木以 `components: ["pn532"]` 引用。跨積木包以零件 id 與正規化後的內容判斷是否同一個。
- **Rationale**：積木包仍是匯入、匯出與分享的單位，學生不需要另外管理「零件庫」；一個積木包自己就能編譯。
- **Alternatives**：獨立的零件檔（像 MakeCode 依賴套件）——要多一套匯入、版本與信任流程，對第一版過重；只在積木上標記 `shared: true` 的程式片段——無法表達「同一個物件」。

### D2：用 C++ 命名空間避免撞名，不改寫作者的程式

- **Decision**：零件的宣告與共用小函式包在 `namespace sbc_<零件id> { ... }`；積木包的函式包在 `namespace sbp_<積木包id> { using namespace sbc_<零件id>; ... }`；積木呼叫 `sbp_<積木包id>::<函式>(...)`；setup 以 `{ using namespace ...; ... }` 區塊包住。同 id 不同內容時，命名空間改為 `sbc_<積木包id>__<零件id>`。
- **Rationale**：命名空間是 C++ 原生機制，不需要解析或替換作者寫的名稱，ESP32 的 GCC 完整支援；作者在函式本體裡照常寫 `nfc.begin()`。
- **Alternatives**：以正規表示式在作者程式中加前綴——遇到字串、註解、巨集或成員名稱會改錯；要求作者自己取不撞名的名稱——就是現況，靠不住。
- **風險**：Arduino 函式庫的巨集不受命名空間限制；`attachInterrupt` 需要的 ISR 可以是命名空間內的函式。實作時以 4 個起手範本與 PN532 在 PlatformIO 實際編譯驗證。

### D3：是否「同一個零件」以快照決定，不以這次用到哪些積木決定

- **Decision**：載入積木包快照時，對每個零件 id 比較所有積木包中的正規化內容；全部相同就共用 `sbc_<id>`，有任何不同就該 id 的每一份都改用 `sbc_<積木包id>__<id>`。
- **Rationale**：產生的名稱不隨學生放了哪些積木而改變，程式碼差異與除錯都穩定。

### D4：設定項目＋自動產生的「設定〈零件〉」積木

- **Decision**：零件 `settings` 支援 `pin`、`number`、`dropdown`；在零件程式中以 `{{NAME}}` 引用；每個有設定項目的零件自動註冊 `pack_<積木包id>__<零件id>_setup` 積木，只能放在 `setup()`；沒放就用預設值。
- **Rationale**：沿用本專案初始化積木慣例與 MakeCode 的「建立」積木；值在產生時就知道，可以放進全域物件的建構式。
- **多實例（Ray，2026-12-21 選「可以接多個並命名」）**：設定積木加實例名稱欄，沿用 `servo_setup`／`servo_move` 的做法（名稱文字欄＋其他積木以下拉選單列出工作區中的設定積木）。產生時每個用到的實例各自一層命名空間：`sbc_<零件>::<實例>` 放宣告與共用小函式，`sbp_<積木包>::<實例組合>` 放用到它的積木函式，積木呼叫選到的那一份。作者照單一實例的寫法寫程式，不必寫陣列或指標；代價是每多一個實例，函式多一份，ESP32 的程式空間足夠。
- **替代做法**：要求作者寫成類別或陣列（MakeCode `neopixel.create` 傳回物件）——對老師與 AI 都較難，且要改寫既有積木函式的參數；只支援單一實例——Ray 未採用。

### D5：積木用「函式」描述，讓 AI 不必寫 Blockly 序列化資料

- **Decision**：formatVersion 2 的積木在 `targets.esp32.functions.<積木名>` 存 `{ "name", "body" }`，回傳型別與參數由積木形狀與輸入推得（與 073 的 `compileDesign` 規則相同），呼叫模板自動產生，不再手寫 `targets.esp32.blocks` 模板。`designer` 欄位改為選填，只放畫布位置等外觀資訊；沒有它時設計器從積木定義與函式重建。
- **Rationale**：PR 395 已證明可以從積木定義重建設計；把函式變成正式格式後，AI 寫的積木包往返編輯不會改名或轉換。
- **Alternatives**：讓 AI 寫 `bd_*` 的 Blockly 序列化——格式冗長、容易寫錯，產品 Skill 也要跟著 Blockly 版本變。

### D6：新格式版本號

- **Decision**：用到零件或函式格式時存成 `formatVersion: 2`；沒有用到時仍存 1。驗證器同時接受 1 和 2。舊版擴充功能看到 2 會回報 `UNSUPPORTED_FORMAT_VERSION`。
- **Rationale**：舊版驗證器對未知欄位只會回報 `UNKNOWN_FIELD`，看不出是版本太舊；換版本號訊息清楚。積木包仍在預設關閉的實驗設定後，受影響的使用者有限。
- **限制**：舊版打開含 v2 積木包的專案時，AI 寫入路徑會整份拒絕（`INVALID_BLOCK_PACK`），CHANGELOG 要寫明。

### D7：函式庫版本與標頭檔去重複

- **Decision**：`libDeps` 依 `owner/name` 分組，同主版本取 `X.Y.Z` 較大的那一筆；主版本不同時全部保留並回報衝突給積木包清單。標頭檔在 Arduino 產生器輸出前以 `#include <...>` 整行去重複，涵蓋內建積木。
- **Rationale**：不重做 PlatformIO 的 semver 解析，只處理最常見的情況。

### D8：setup 去重複

- **Decision**：零件 setup 以零件命名空間為鍵只加一次；零件之間相同的單行（例如 `Wire.begin();`）在輸出前去重複，只保留第一次出現。
- **Rationale**：第一版不做零件依賴，用整行去重複解決共用匯流排的最常見重複。
- **修訂（實作後）**：每個實例的 setup 包在自己的 `using namespace` 區塊，單行去重複會把不同實例的同名呼叫（例如兩條燈條的 `strip.begin();`）誤刪，所以不做。ESP32 上重複呼叫 `Wire.begin()` 無害；已以 PlatformIO 實際編譯 I2C 範本確認。

## 3. 相容性調查

- 現有快照驗證：`validateBlockPackSnapshot`（`src/services/blockPackValidator.ts:501`），頂層欄位白名單 `PACK_KEYS`（:36）、`TARGET_KEYS`（:44），v2 要新增白名單而不是放寬。
- 產生器入口：`addPackSupport`（`media/blockly/blockPacks.js`），`generator.init` 預先登記用到的積木包；v2 改為登記用到的零件。
- 設計器：PR 395 的 `designFromPack()` 已能從積木定義重建；v2 讓它從 `functions` 直接還原本體，不再需要「抽函式或包模板」的推測。
- 契約測試：`src/test/suite/blockDesigner.contract.test.ts`（PR 395 新增）、積木包產生器與驗證器測試要加 v1 快照不變的回歸測試。
