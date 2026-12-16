# 資料模型：積木片段匯入

## Fragment（片段，見 contracts/fragment-format-v1.md）
`format`、`formatVersion`、`minExtensionVersion?`、`board`、`source{title,key}`、`variables[]?`、`definitions[]{key, block}`、`main?{key, functionName?, blocks}`。Host 解析後原樣（已驗證）傳給 WebView。

## ImportOrigin
| 欄位 | 說明 |
| --- | --- |
| `kind` | `link`、`file`、`clipboard` |
| `label` | link：最終網址主機名稱；file：檔名（不含路徑）；clipboard：空字串，由 WebView 顯示「剪貼簿」 |

## MergePlan（blockFragmentMerge.planMerge 的輸出）
| 欄位 | 說明 |
| --- | --- |
| `entries[]` | 每個定義（與 main）一筆：`{key, action: 'add'\|'update'\|'reuse'\|'rename', name, finalName, targetId?}` |
| `callRenames` | 片段內函式名稱 → 最後名稱 |
| `variablesToCreate[]` | `{name, type}` |
| `blockCount` | 這次會加入或換上的積木數 |
| `mainEmpty` | 主程式是否為空 |
| `mainFunctionName` | `main` 包成的函式最後名稱（沒有 `main` 時為 null） |

狀態轉換：`add`／`rename` → 新的根積木（新 ID、`data` 標記）；`update` → 取代目標函式 `STACK` 內容（必要時改名）；`reuse` → 不動。

## 匯入標記
`arduino_function` 積木的 `data` = `sbf1:<source.key>#<key>`。只有擴充寫入；片段帶來的 `data` 一律丟掉。

## 匯入前備份
`blockly/backup/<name>.json`，內容 `{workspace, board}`（與一般手動備份相同）。名稱 `匯入前-<title 前 20 字>-<YYYYMMDD-HHmmss>`，`isSafeBackupName` 不通過時用 `before-import-<YYYYMMDD-HHmmss>`；同名已存在時加 `-2`、`-3`。

## ImportResult（記錄）
`{outcome: 'applied'|'cancelled'|'rejected', code?, originKind, host?, blockCount?}`；不含內容、網址路徑或查詢字串。
