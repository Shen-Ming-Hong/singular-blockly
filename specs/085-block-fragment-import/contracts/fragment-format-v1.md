# 積木片段介面約定 v1（抄本）

> 來源：Ray 主頻道保管的「積木片段介面約定 v1 與 Singular Blockly spec 085」Claude 文件第一部分（2026-12-16 轉入本討論串）。
> 本檔是唯一格式來源的抄本，供 spec 085 規劃與測試使用。**格式要改請先回報 Ray 的主頻道，不要單方面改這份檔案**；
> 學院端（spec 165）依同一份約定實作。擴充發布時，同一份內容（含 JSON Schema）放到
> `resources/project-skills/singular-blockly/canonical/references/fragment-format.md` 與 `fragment.schema.json`。

Ray 2026-12-16 同意四個預設：主程式預設不動、同一來源重送就更新、學院暫存網址只給學院自己的頁面、第一版不收積木包。

## 1. 片段文件

```json
{
  "format": "singular-blockly-fragment",
  "formatVersion": 1,
  "minExtensionVersion": "0.104.0",
  "board": "cyberbrick",
  "source": {
    "title": "人形機器人動作設計",
    "key": "academy:robot-motion"
  },
  "variables": [{ "name": "速度", "type": "" }],
  "definitions": [
    {
      "key": "motion-k3f9a2",
      "block": {
        "type": "arduino_function",
        "extraState": "<mutation xmlns=\"http://www.w3.org/1999/xhtml\"></mutation>",
        "fields": { "NAME": "走路" },
        "inputs": { "STACK": { "block": { "type": "x11_servo_180_angle", "fields": { "PORT": "1" }, "inputs": { "ANGLE": { "shadow": { "type": "math_number", "fields": { "NUM": 60 } } } } } } }
      }
    }
  ],
  "main": {
    "key": "main",
    "functionName": "執行動作",
    "blocks": { "type": "arduino_function_call", "extraState": "<mutation xmlns=\"http://www.w3.org/1999/xhtml\" version=\"1\" name=\"走路\" has_return=\"false\" return_type=\"void\"></mutation>" }
  }
}
```

### 欄位

| 欄位 | 必填 | 規則 |
| --- | --- | --- |
| `format` | 是 | 固定 `singular-blockly-fragment` |
| `formatVersion` | 是 | 整數。本約定為 `1`。擴充遇到比自己支援的大，拒絕並提示更新 |
| `minExtensionVersion` | 否 | `x.y.z`。擴充版本比它舊就拒絕並提示更新 |
| `board` | 是 | 積木合約 `boards[].id` 之一（目前 cyberbrick、esp32、mega、nano、supermini、txt、uno） |
| `source.title` | 是 | 1–40 字，顯示在確認視窗。只當顯示文字，不當網域證明 |
| `source.key` | 是 | `^[a-z0-9][a-z0-9:._-]{0,63}$`。同一個來源固定不變，用來辨認「重送」 |
| `variables[]` | 否 | 最多 100 個；`name` 1–40 字、`type` 字串（一般變數為 `""`，省略時視為 `""`）、`id` 可省略（1–100 字）。以名稱＋型別對應現有變數 |
| `definitions[]` | 是 | 1–50 個 |
| `definitions[].key` | 是 | `^[A-Za-z0-9_-]{1,64}$`，同一片段內不可重複，也不可等於 `main.key` |
| `definitions[].block` | 是 | Blockly JSON 序列化的一棵積木樹。根的 `type` v1 只允許 `arduino_function` |
| `main` | 否 | 想執行的那一串積木 |
| `main.key` | 是（有 `main` 時） | 同 `definitions[].key` 規則 |
| `main.functionName` | 否 | 預設 `執行動作`。擴充會把 `main.blocks` 放進這個名稱的新函式 |
| `main.blocks` | 是（有 `main` 時） | 一串敘述積木（Blockly JSON，`next` 串接） |

### 積木樹規則

- 只能用積木合約裡、`boards` 含片段 `board` 的積木類型，欄位、輸入、接點依該板子的 `variants[board]`。
- 不可出現 `micropython_main`、`arduino_setup_loop`、`txt_setup` 或任何以 `pack_` 開頭的積木。
- `id`、`x`、`y`、`collapsed`、`deletable`、`movable`、`editable`、`data` 可以省略；有填也會被擴充丟掉重設。
- 變數欄位寫 `{ "name": "速度", "type": "" }`。
- 擴充端相容（2026-12-17，學院正式站實際輸出）：`variables[]` 可帶 `id`，變數欄位也可只寫 `{ "id": "…" }`，擴充用 `variables[]` 的 `id` 換成名稱與型別後丟掉 `id`；對不到宣告的 `id` 仍視為格式錯誤。
- 呼叫自訂函式用 `arduino_function_call`，`extraState` 裡的 `name` 必須是本片段 `definitions` 裡的函式名稱，或專案裡一定存在的函式（後者擴充不保證，不建議）。

### 上限

| 項目 | 上限 |
| --- | --- |
| 檔案大小 | 256 KiB（UTF-8 位元組） |
| 積木總數 | 5,000 |
| 巢狀深度 | 200 |
| 單一文字欄位 | 2,000 字 |

不收的頂層欄位：`workspace`、`customBlocks`、`txtVirtualControls`，以及本表沒列的任何欄位（直接拒絕，不默默忽略，避免來源以為生效了）。

## 2. 深連結

```
vscode://Singular-Ray.singular-blockly/import?src=<URL 編碼的 https 網址>
```

- scheme 可為 `vscode`、`vscode-insiders`、`vscodium`；authority 不分大小寫。
- 只認 `src` 一個參數，其他參數忽略。
- `src` 規則：`https:`、無帳號密碼、無非標準埠、無 `#`、長度 ≤ 2,048。
- 擴充抓取：`GET`、不帶 cookie 與身分、`Accept: application/json`、逾時 10 秒、最多 3 次同網域轉址（跨網域轉址直接拒絕）、`Content-Type` 為 `application/json` 或 `text/plain`、超過 256 KiB 立即中斷。
- 確認視窗顯示的來源網域＝最終抓取網址的主機名稱。

網站無法知道使用者有沒有裝擴充，所以「送到 VS Code」旁邊一定要有：「沒反應？安裝或更新 Singular Blockly」與「改用下載積木片段」。

## 3. 檔案與剪貼簿

- 檔名建議 `<名稱>.sbf.json`，內容與第 1 節相同。
- 剪貼簿內容是同一份 JSON 文字。

## 4. 擴充的合併結果（網站可以依賴的行為）

1. 不取代：現有積木、主程式、變數一律保留。匯入前建立具名備份。
2. 同一 `source.key`＋同一 `definitions[].key` 的函式已在專案裡 → 只換那個函式的內容（「更新」）。
3. 同名但不是同一來源 → 內容一樣就不重複加；不一樣就改名（`走路2`），片段內的呼叫一起改。
4. `main` 放進新函式 `main.functionName`；主程式是空的時候，預設也在主程式最後呼叫它；主程式有內容時不動，使用者可以在確認視窗勾選。
5. 片段任何一處不合法 → 整個拒絕，專案完全不變。
6. 不自動上傳到裝置。
7. 一次 Ctrl+Z 復原整次匯入。

擴充在積木的 `data` 屬性寫入 `sbf1:<source.key>#<key>`，網站不要自己寫 `data`。

## 5. 錯誤代碼（擴充端顯示用，網站不會收到）

`FRAGMENT_NO_PROJECT`、`FRAGMENT_UNTRUSTED_WORKSPACE`、`FRAGMENT_BAD_LINK`、`FRAGMENT_FETCH_FAILED`、`FRAGMENT_TOO_LARGE`、`FRAGMENT_INVALID_FORMAT`、`FRAGMENT_UNSUPPORTED_VERSION`、`FRAGMENT_EXTENSION_TOO_OLD`、`FRAGMENT_BOARD_MISMATCH`、`FRAGMENT_UNKNOWN_BLOCK`、`FRAGMENT_LIMIT_EXCEEDED`，以及現有工作區驗證代碼（`INVALID_FIELD`、`INVALID_CONNECTION`、`ORPHAN_BLOCK`、`ROUND_TRIP_FAILED` 等）。

## 6. 學院暫存網址（只給學院自己的頁面）

- `POST /api/blockly-fragments`：同站來源、已登入；body 是片段（≤ 256 KiB，先做第 1 節的格式檢查，不檢查積木合約）。成功回 `201 {url, expires_at}`，`url` 形如 `https://academy.singular-ai.org/api/blockly-fragments/<32 字元以上隨機代號>`。
- `GET /api/blockly-fragments/<代號>`：不需登入；10 分鐘內最多讀 3 次；過期或超過次數回 404。回應 `Content-Type: application/json`、`Cache-Control: no-store`。
- 伺服器只存代號的 SHA-256；不記錄片段內容；過期資料在下一次 POST 時順便清掉。
- 每人每分鐘 20 次（429 `BLOCKLY_FRAGMENT_RATE_LIMIT`）。
- 不開放其他網域呼叫 POST（不加 CORS），不當成公開暫存服務。
