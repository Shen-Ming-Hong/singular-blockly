# 契約：積木包格式 v2（零件）

延伸 [072 的積木包格式](../../072-esp32-block-packs/contracts/block-pack-format.md)。v1 的所有規則不變；以下只寫 v2 新增或改變的部分。驗證器同時接受 `formatVersion: 1` 與 `2`，未知欄位一律拒絕。

## 範例

```json
{
  "formatVersion": 2,
  "id": "lights",
  "version": "1.0.0",
  "defaultLocale": "zh-hant",
  "category": { "name": { "zh-hant": "燈條", "en": "Light strip" }, "colour": "#e67e22" },
  "components": [
    {
      "id": "neopixel",
      "name": { "zh-hant": "NeoPixel 燈條", "en": "NeoPixel strip" },
      "instanceName": "strip1",
      "settings": [
        { "name": "PIN", "kind": "pin", "mode": "digital", "direction": "output", "default": "5" },
        { "name": "COUNT", "kind": "number", "default": 8, "min": 1, "max": 300 }
      ],
      "targets": {
        "esp32": {
          "includes": ["Adafruit_NeoPixel.h"],
          "libDeps": ["adafruit/Adafruit NeoPixel@^1.12.3"],
          "declarations": "Adafruit_NeoPixel strip({{COUNT}}, {{PIN}}, NEO_GRB + NEO_KHZ800);",
          "helpers": "void clearAll() {\n  strip.clear();\n  strip.show();\n}",
          "setup": "strip.begin();\nstrip.setBrightness(50);\nclearAll();"
        }
      }
    }
  ],
  "blocks": [
    {
      "name": "set_pixel",
      "shape": "statement",
      "label": { "zh-hant": "設定第 {N} 顆燈 紅 {R} 綠 {G} 藍 {B}", "en": "set pixel {N} red {R} green {G} blue {B}" },
      "components": ["neopixel"],
      "inputs": [
        { "name": "N", "kind": "value", "check": "Number" },
        { "name": "R", "kind": "number", "default": 255, "min": 0, "max": 255 },
        { "name": "G", "kind": "number", "default": 0, "min": 0, "max": 255 },
        { "name": "B", "kind": "number", "default": 0, "min": 0, "max": 255 }
      ]
    }
  ],
  "targets": {
    "esp32": {
      "functions": {
        "set_pixel": { "name": "setPixel", "body": "strip.setPixelColor(n, strip.Color(r, g, b));\nstrip.show();" }
      }
    }
  }
}
```

## 頂層

| 欄位 | v2 規則 |
| --- | --- |
| `formatVersion` | `2`。積木包沒有 `components`、也沒有 `functions` 時，儲存仍用 `1` |
| `components` | 選填，最多 10 個；`id` 在積木包內不可重複 |
| `designer` | 選填；格式與 v1 相同（`formatVersion: 1`、`globals`、`blocks[].name/state/body`），供設計器還原；程式碼產生只看 `targets` 與 `components`。沒有它時設計器從積木定義與 `functions` 重建（函式名稱要能轉回積木名稱、`params` 與 camelCase 一致、選單值為 0、1、2…） |

## 零件 `components[]`

| 欄位 | 必填 | 規則 |
| --- | --- | --- |
| `id` | 是 | `/^[a-z][a-z0-9_]{1,31}$/`，不可含連續兩個底線 |
| `name` | 是 | `LocalizedText`，每段最多 200 字 |
| `instanceName` | 否 | 設定積木名稱欄的預設值，`/^[A-Za-z][A-Za-z0-9_]{0,31}$/`；省略時用 `id` 加 `1` |
| `settings` | 否 | 最多 10 個；欄位同 v1 輸入的 `pin`、`number`、`dropdown` 三種（含 `default`），名稱 `/^[A-Z][A-Z0-9_]{0,31}$/`，不可為 `NAME` |
| `targets.esp32.includes` | 否 | 同 v1 `includes` |
| `targets.esp32.libDeps` | 否 | 同 v1 `libDeps`（只接受 PlatformIO Registry `owner/name@version`） |
| `targets.esp32.declarations` | 否 | 物件與變數宣告，最多 20000 字 |
| `targets.esp32.helpers` | 否 | 共用小函式，最多 20000 字 |
| `targets.esp32.setup` | 否 | 初始化程式，最多 20000 字 |

`declarations`、`helpers`、`setup` 可用 `{{SETTING}}` 引用自己的設定項目；引用不存在的名稱回報 `UNKNOWN_TEMPLATE_INPUT`。

## 積木 `blocks[]`

- 新增選填 `components`：字串陣列，元素必須是本積木包的零件 `id`，不可重複（`UNKNOWN_COMPONENT`）。
- 輸入名稱不可以 `INSTANCE_` 開頭（保留給實例下拉選單）。

## 目標 `targets.esp32`（v2）

| 欄位 | 規則 |
| --- | --- |
| `functions` | 物件，鍵為積木名稱；值 `{ "name": C++ 識別字, "body": 字串 }`。v2 積木必須在 `functions` 或 `blocks`（模板）其中之一，不可兩者都有 |
| `blocks` | v1 的呼叫模板，v2 仍接受（給轉不成函式的舊積木），這種積木在設計器顯示為「模板積木」 |
| `globals` | 積木包層級的共用變數（不屬於任何零件） |
| `helpers` | 積木包層級的共用小函式 |
| `setup` | 積木包層級的初始化程式，在所有零件 setup 之後執行 |
| `includes`、`libDeps` | 同 v1，積木包層級 |

函式的回傳型別與參數由積木形狀與輸入推得，規則同 073 `compileDesign`：`pin`／`dropdown`／整數 `number` → `int`，小數 `number` → `float`，`text` → `String`，`value` 依 `check`，參數名稱為輸入名稱的小寫；`statement` 輸入不成為參數，積木形狀變成 `if (fn(...)) { ... }` 且函式回傳 `bool`。

函式名稱在同一積木包內不可重複，也不可與該積木使用的零件 `helpers` 中的函式同名（設計器檢查；驗證器只檢查識別字與重複）。

## 自動產生的 Blockly 型別

| 用途 | 型別 | 欄位 |
| --- | --- | --- |
| 設定〈零件〉 | `packcomp_<積木包id>__<零件id>` | `NAME`（實例名稱文字欄）＋各設定項目 |
| 使用零件的積木 | `pack_<積木包id>_<積木名>`（同 v1） | 原有輸入＋每個使用的零件一個 `INSTANCE_<零件id 大寫>` 下拉選單 |

## 產生程式碼

```cpp
#include <Adafruit_NeoPixel.h>          // 標頭檔沿用產生器的 definitions，同一標頭只輸出一次

namespace sbc_neopixel {                 // 零件，每個用到的實例一層
namespace i_left {
Adafruit_NeoPixel strip(8, 5, NEO_GRB + NEO_KHZ800);
void clearAll() { strip.clear(); strip.show(); }
}
}

namespace sbp_lights {                   // 積木包函式，依用到的實例組合各一份
namespace i_left {
using namespace sbc_neopixel::i_left;
void setPixel(int n, int r, int g, int b) { strip.setPixelColor(n, strip.Color(r, g, b)); strip.show(); }
}
}

void setup() {
  { using namespace sbc_neopixel::i_left; strip.begin(); strip.setBrightness(50); clearAll(); }
  ...
}
// 積木位置：sbp_lights::i_left::setPixel(0, 255, 0, 0);
```

- **實例 C++ 名稱**：實例名稱只含英文字母、數字、底線時為 `i_<名稱>`；否則 `i_<名稱的 FNV-1a 32 位元十六進位>`。工作區沒有設定積木時用 `i_default` 與預設值。
- **零件命名空間**：快照中該零件 id 在所有積木包的正規化內容都相同時為 `sbc_<零件id>`；有不同時每一份都改為 `sbc_<積木包id>__<零件id>`，實例清單也分開。
- **積木包命名空間**：`sbp_<積木包id>`；積木使用兩個零件時，內層名稱為各實例名稱以 `__` 相接（依 `components` 順序）。
- **setup 順序**：零件實例（依設定積木在 `setup()` 中的順序；沒有設定積木的預設實例在最前）→ 積木包層級 setup。零件之間完全相同的單行只保留第一次。
- **libDeps**：依 `owner/name` 分組，同主版本保留版本號最大的一筆；主版本不同全部保留，並回報 `LIB_DEP_CONFLICT` 給積木包清單。

## 錯誤代碼（新增）

| 代碼 | 時機 |
| --- | --- |
| `UNKNOWN_COMPONENT` | 積木引用不存在的零件，或重複引用 |
| `INVALID_FUNCTION` | 函式名稱不是 C++ 識別字、是關鍵字、重複，或同一積木同時有函式與模板 |

`LIB_DEP_CONFLICT` 與「零件內容不同」不是驗證錯誤，是積木包清單的提示。

## 實作後的修訂（2026-12-21）

- v2 禁用呼叫模板 `targets.esp32.blocks`（命名空間會讓手寫模板呼叫不到函式），每個積木都必須有 `targets.esp32.functions.<積木名>`；`functions` 可帶 `params` 指定參數名稱。
- 零件設定的 `kind` 為 `pin`、`number`、`dropdown`；設計器第一版只提供 `pin` 與 `number`。
- 每個零件實例的 setup 包在 `{ // 實例名稱  using namespace ...; ... }` 區塊，不做跨零件單行去重複（見 research D8 修訂）。
