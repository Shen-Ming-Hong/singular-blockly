# 訊息約定：TXT 虛擬按鈕套用

沿用 `specs/083-block-diff/contracts/webview-messages.md`，只列新增或改變的欄位。

## 比較頁 → Host

### `blockDiffRestore`（改）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `requestId` | string | 不變 |
| `keys` | string[] | 積木的變更項目；可以是空陣列 |
| `txtIds` | string[]（新，選填） | 要套用的按鈕 `stableId`，含連帶的；最多 500 個，非字串會被丟掉 |

`keys` 與 `txtIds` 都空時，Host 不做任何事。

## Host → 主編輯器

### `blockDiffApplyRestore`（改）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `baseState` | object | 不變（左邊的積木） |
| `keys` | string[] | 不變 |
| `txtIds` | string[]（新） | 同上 |
| `baseTxt` | 按鈕文件或 null（新） | 左邊那份的 `txtVirtualControls`（經 `buildTxtPreviewPayload` 修補過）；左邊不是 TXT 程式時為 null，主編輯器忽略 `txtIds` |

## 主編輯器 → Host → 比較頁

### `blockDiffRestoreResult`（改）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `restoredTxt` | string[]（新） | 實際寫入的按鈕 `stableId` |
| `adjustedTxt` | `{id, moved, renamed}[]`（新） | 建回時調整過的按鈕 |
| `error` | 新增值 `'txtRunning'` | 主編輯器在執行模式，積木與按鈕都沒寫入 |

### `blockDiffCurrentChanged`（PR #354 已加）

帶 `txt`（`TxtPreviewPayload`），比較頁用來更新右邊的按鈕。

## 安全

- `txtIds` 只是 `stableId` 清單，主編輯器只會從 `baseTxt`（Host 讀的備份檔）取資料，不接受比較頁送來的按鈕內容。
- 比較頁仍不能寫檔；所有寫入都經主編輯器的存檔流程。
