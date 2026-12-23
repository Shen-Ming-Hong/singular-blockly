# ESP32 OTA 協定 v1

## HTTP（OTA 執行碼）

Base URL：`http://{lastKnownIp}:8266/api/v1`。每個請求都要：

- `Authorization: Bearer <otaToken>`
- `X-Singular-Device-Id: <deviceId>`
- `X-Singular-Protocol-Version: 1`
- `Connection: close`

沒有或錯誤的 token：`401 {"error":"auth"}`（與 CyberBrick agent 相同，供區網重新尋找辨認候選）。Device ID 不符：`409 {"error":"device"}`。

### `GET /health`

```json
{ "deviceId": "a0b1c2d3e4f5", "runtime": "esp32", "runtimeVersion": "1.1.0", "protocolVersion": 1,
  "board": "esp32", "appSha256": "<hex 或空字串>", "ipAddress": "192.168.0.12", "ssid": "School", "rssi": -61,
  "nets": ["School", "Home"] }
```

`nets`（runtime 1.1.0 起，spec 087）是板子記住的 Wi-Fi 名稱，依板上順序，最多 5 個，只有名稱、沒有密碼。舊 runtime 沒有這個欄位，主機端保留上次讀到的清單。

`appSha256` 是最近一次經 Wi-Fi 寫入並成功開機的韌體雜湊；USB 燒錄的韌體回空字串。

### `POST /upload`

- `Content-Type: application/octet-stream`、`Content-Length`、`X-Singular-Content-Sha256: <hex>`
- 本文是 `firmware.bin`。板子寫入閒置 OTA 分割區，收滿且雜湊相符才設為開機分割區，回 `200 {"ok":true,"bytesWritten":N,"contentSha256":"<hex>"}` 後 300 ms 重新開機。
- 雜湊不符 `422 {"error":"sha256"}`；空間不足 `413 {"error":"size"}`；寫入失敗 `500 {"error":"write"}`。這些情況都不切換分割區。

### `POST /reset`

回 `200 {"ok":true}` 後重新開機。

## 序列指令（設定韌體，115200 bps）

主機送一行 `SBOTA <json>\n`，板子回一行 `SBOTA-R <json>\n`。其他輸出一律忽略。

| 指令 | 主機送出 | 板子回應 |
| --- | --- | --- |
| hello | `{"cmd":"hello"}` | `{"ok":true,"deviceId":"…","board":"esp32","service":"1.1.2","hasConfig":true,"nets":["…"]}` |
| scan | `{"cmd":"scan"}` | `{"ok":true,"networks":[{"ssid":"…","rssi":-50,"secure":true}]}` |
| provision | `{"cmd":"provision","nets":[{"ssid":"…","password":"…"}],"token":"…","host":"sb-esp32-d3e4f5","replace":"…"}` | 和板上原有的網路合併後寫入，連上第一個可用網路後 `{"ok":true,"ip":"…","ssid":"…","rssi":-60,"nets":["…"]}`；15 秒連不上 `{"ok":false,"error":"wifi","nets":["…"]}`（設定仍寫入）；合併後超過 5 個 `{"ok":false,"error":"full","nets":["…"]}`（什麼都不寫） |
| clear | `{"cmd":"clear"}` | 抹除 NVS namespace `sb_ota` 後 `{"ok":true}` |

`provision` 的合併規則（service 1.1.0 起，spec 087）：送來的網路排最前面；同名的網路只更新密碼、不重複；`replace` 指定的名稱會被拿掉；其他原有網路依原順序保留；「上次連上」的記錄不動。主機只送這次新增的那一個網路，所以別台電腦加的網路不會被洗掉。

改連已記住的網路（service 1.1.2 起，spec 087 FR-013）：`provision` 只送一個沒有密碼的網路並帶 `"remembered":true`。板子用自己存的密碼，把它排到最前面並記成「上次連上」的網路（現在連不上也一樣），其他網路保留；板子沒有這個名稱時回 `{"ok":false,"error":"unknown","nets":["…"]}`，什麼都不寫。

板子回應永遠不回傳密碼或 token；`nets` 只有名稱。主機端交接腳本從 stdin 讀指令，只把 `SBOTA-R` 行原樣輸出到 stdout。
