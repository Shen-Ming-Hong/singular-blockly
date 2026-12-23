# 快速驗證：積木包共用零件

1. 開啟實驗設定 `singular-blockly.experimental.blockPacks`，用 ESP32 DevKit 專案。
2. 匯入 `contracts/block-pack-format-v2.md` 的 `lights` 範例（存成 `.sbpack.json`）。
3. 在 `setup()` 放兩個「設定 NeoPixel 燈條」：`left` 腳位 5、8 顆；`right` 腳位 18、12 顆。
4. 在 `loop()` 放兩個「設定第 N 顆燈」，下拉選單各選 `left`、`right`。
5. 看產生的程式碼：`#include <Adafruit_NeoPixel.h>` 一次、`sbc_neopixel::i_left` 與 `i_right` 各一份、`setPixel` 各一份、`platformio.ini` 的 `lib_deps` 一筆。
6. `pio run` 編譯通過；接上兩條燈條時（Ray 實測），各自亮起。
7. 再匯入一個帶相同 `neopixel` 零件的積木包：程式碼中零件仍只有一份；把其中一包的 `declarations` 改一個字再匯入：兩份分別為 `sbc_lights__neopixel`、`sbc_<另一包>__neopixel`，積木包清單有提示，仍可編譯。
8. 在設計器開啟 `lights`，不改任何東西儲存：除了 `version` 加 1，積木包內容不變；產生的程式碼不變。
9. 開一個 v1 積木包（例如 Ray 的 `gacha_nfc`）：產生的程式碼與改版前位元組相同；在設計器儲存後變成 v2、一個零件，編譯通過。
