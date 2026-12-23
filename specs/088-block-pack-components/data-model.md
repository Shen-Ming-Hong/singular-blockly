# 資料模型：積木包共用零件

完整欄位與規則見 [contracts/block-pack-format-v2.md](contracts/block-pack-format-v2.md)。

| 實體 | 存在哪裡 | 主要屬性 | 關係 |
| --- | --- | --- | --- |
| 積木包 BlockPack v2 | `blockly/main.json` 的 `workspace.customBlocks.packs[]`、`.sbpack.json` | `formatVersion: 2`、`components[]`、`blocks[]`、`targets.esp32`（`functions`、`globals`、`helpers`、`setup`、`includes`、`libDeps`）、選填 `designer` | 有 0–10 個零件、1–50 個積木 |
| 零件 Component | 積木包內 | `id`、`name`、`instanceName`、`settings[]`、`targets.esp32`（`includes`、`libDeps`、`declarations`、`helpers`、`setup`） | 被同包 0–N 個積木引用；跨包以 `id`＋正規化內容辨識 |
| 設定項目 ComponentSetting | 零件內 | `name`、`kind`（pin／number／dropdown）、`default` 與各 kind 的限制 | 在零件程式以 `{{NAME}}` 引用 |
| 積木 PackBlock | 積木包內 | v1 屬性＋`components[]` | 函式在 `targets.esp32.functions[name]` 或模板在 `targets.esp32.blocks[name]` |
| 積木函式 BlockFunction | `targets.esp32.functions` | `name`、`body`；回傳型別與參數由積木推得 | 一個積木一個 |
| 實例 ComponentInstance | 工作區積木（不在積木包內） | 「設定〈零件〉」積木的 `NAME` 與設定值 | 屬於一個零件；被使用零件的積木以 `INSTANCE_<ID>` 欄選用 |
| 零件身分 ComponentIdentity（執行時） | WebView 載入快照時計算 | 零件 id → 共用或各包分開、命名空間名稱 | 決定產生的 `sbc_*` 名稱 |
| 積木包提示 PackNotice（執行時） | WebView 積木包清單 | `COMPONENT_DIVERGED`、`LIB_DEP_CONFLICT` | 顯示在相關積木包列 |

## 狀態轉換

- **v1 → v2**：只在設計器儲存時發生。整包的 `includes`、`libDeps`、`globals`、`setup` 轉成一個零件（`id` 取積木包 id、名稱取分類名稱），所有積木 `components` 都指向它；能拆成函式的積木改存 `functions`，不能的保留模板。沒有實例名稱欄需求時（舊積木包沒有設定項目），使用者看不到實例下拉選單以外的差異。
- **v2 → v2**：設計器儲存時版本號 patch 加 1（同 PR 395）。
- **v2 → v1**：不支援。
