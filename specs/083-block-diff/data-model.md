# 資料模型

## 程式版本（ProgramVersion）

| 欄位 | 說明 |
| --- | --- |
| `ref` | `{ kind: 'current' }` 或 `{ kind: 'backup', name }` |
| `label` | 顯示名稱（依類型推導，見下方規則） |
| `kind` | `current`、`manual`、`auto`、`before-restore` |
| `date` | ISO 時間；`current` 為 null |
| `state` | Blockly 序列化工作區（`blocks.blocks[]`） |
| `board` | 開發板 id，用來判斷能不能還原某類積木 |

**類型規則**：檔名以 `auto_restore_` 開頭 → `before-restore`；以 `auto_` 開頭 → `auto`；其他 → `manual`。

## 攤平後的積木（FlatBlock）

`id`、`type`、`container`（上層積木 id 或 null）、`input`（輸入格名或 null）、`prevId`（同一串中前一塊）、`vals`（欄位值，影子積木欄位鍵為 `INPUT.FIELD`）、`state`（該積木的序列化子樹，用來插回幽靈或放回）。

## 變更項目（DiffItem）

| 欄位 | 說明 |
| --- | --- |
| `key` | `${kind}:${id}`，同一塊積木同時修改與移動時各自一項 |
| `kind` | `add`、`mod`、`del`、`move` |
| `id`、`type` | 積木 |
| `field`、`oldValue`、`newValue` | 只有 `mod` |
| `from`、`to` | 位置說明（上層 id＋輸入格），`move` 用 |

**摘要（DiffSummary）**：`{ add, mod, del, move }` 的數量。

## 還原計畫（RestoreStep）

`removeBlock(id, healStack)`、`setField(id, field, value)`、`insertState(state, anchor)`、`moveBlock(id, anchor)`；`anchor` 依序是 `{ afterId }`、`{ parentId, input }`、`{ topLevel: true, x, y }`。計畫是純資料，由主編輯器套用；每次套用整組在同一個事件群組。

## 備份清單項目（BackupListItem，V2）

`name`、`date`、`size`、`kind`、`label`、`group`（`today`、`yesterday`、`last7`、`older`）、`summary`（DiffSummary、`same`、`error` 或尚未計算）、`selected`。

## 設定

| 鍵 | 位置 | 預設 |
| --- | --- | --- |
| `singular-blockly.experimental.blockDiff` | VS Code 設定 | `false` |
| `autoBackupEnabled` | 專案設定（`settingsManager`） | `true` |
| `autoBackupInterval` | 既有 | `30` |
| `blockDiff.listWidth` | WebView `localStorage` | `300` |
