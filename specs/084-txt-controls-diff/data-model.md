# 資料模型：TXT 虛擬按鈕比較與套用

## Control（既有，`main.json` 的 `txtVirtualControls.controls[]`，格式不變）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `stableId` | string，必填 | 配對用，建立後不變 |
| `displayName` | string，必填 | 畫面上的名稱 |
| `identifier` | string，必填 | 程式用的識別名稱，同一份程式內不重複 |
| `kind` | `'button'` | 目前只有按鈕 |
| `position` | `{x, y}`，數字 ≥ 0 | 畫布座標（px） |
| `size` | `{width ≥ 72, height ≥ 40}` | 由名稱量出 |
| `style` | object | 背景與文字顏色，含各主題設定 |

## ControlDiffItem（新，比較頁與核心使用，不存檔）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `key` | `'txt:' + stableId` | 和積木的變更項目共用「待套用」集合，以前綴區分 |
| `id` | string | `stableId` |
| `kind` | `'add' \| 'mod' \| 'del'` | `add`：只在右邊（目前）；`del`：只在左邊（備份）；`mod`：兩邊都有但不同 |
| `parts` | `('name' \| 'identifier' \| 'position' \| 'size' \| 'style')[]` | 只有 `mod` 有 |
| `left` / `right` | Control 或 null | 兩邊的資料 |

排序：依右邊（沒有就左邊）的 `position.y`、再 `position.x`。

## ControlApplyPlan（新，核心算出，主編輯器使用）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `document` | 按鈕文件 | 套用後的完整文件 |
| `applied` | string[] | 實際寫入的 `stableId` |
| `adjusted` | `{id, moved, renamed}[]` | 建回時改過位置或名稱的按鈕 |
| `orphaned` | number | 刪除的按鈕會讓幾塊積木失去對應 |

## 狀態轉換：一次套用

`待套用（比較頁）` → `blockDiffRestore`（含 `txtIds`）→ Host 先自動備份 → 主編輯器：執行模式？→ 拒絕｜否 → 套用積木 → 用 plan 取代按鈕文件 → 存檔 → 回傳結果 → 比較頁清掉這些待套用、可以「復原」。
