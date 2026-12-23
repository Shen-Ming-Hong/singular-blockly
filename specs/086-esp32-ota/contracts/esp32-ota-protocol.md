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
{ "deviceId": "a0b1c2d3e4f5", "runtime": "esp32", "runtimeVersion": "1.0.0", "protocolVersion": 1,
  "board": "esp32", "appSha256": "<hex 或空字串>", "ipAddress": "192.168.0.12", "ssid": "School", "rssi": -61 }
```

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
| hello | `{"cmd":"hello"}` | `{"ok":true,"deviceId":"…","board":"esp32","service":"1.0.0","hasConfig":true}` |
| scan | `{"cmd":"scan"}` | `{"ok":true,"networks":[{"ssid":"…","rssi":-50,"secure":true}]}` |
| provision | `{"cmd":"provision","nets":[{"ssid":"…","password":"…"}],"token":"…","host":"sb-esp32-d3e4f5"}` | 連上第一個可用網路後 `{"ok":true,"ip":"…","ssid":"…","rssi":-60}`；15 秒連不上 `{"ok":false,"error":"wifi"}`（設定仍寫入） |
| clear | `{"cmd":"clear"}` | 抹除 NVS namespace `sb_ota` 後 `{"ok":true}` |

板子回應永遠不回傳密碼或 token。主機端交接腳本從 stdin 讀指令，只把 `SBOTA-R` 行原樣輸出到 stdout。
