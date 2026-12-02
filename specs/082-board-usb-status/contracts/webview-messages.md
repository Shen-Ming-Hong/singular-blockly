# WebView 訊息契約

## WebView → Extension：`boardUsbPortsRequest`

```json
{ "command": "boardUsbPortsRequest", "requestId": "board-usb-<ms>", "payload": { "quick": true } }
```

- `quick: true`：背景每秒偵測，可用快取；`false`：切換板子或回到前景時的完整偵測。
- 沒有開啟工作區時照樣回應，`available` 為 true、`ports` 為空（列連接埠不需要工作區，但 Python 路徑由工作區的 uploader 決定；無工作區時回 `available: false`）。

## Extension → WebView：`boardUsbPortsResult`

```json
{
  "command": "boardUsbPortsResult",
  "requestId": "board-usb-<ms>",
  "success": true,
  "payload": {
    "available": true,
    "checkedAt": "2026-12-02T06:00:00.000Z",
    "ports": [{ "path": "COM5", "vendorId": "1A86", "productId": "7523", "chip": "CH340" }]
  }
}
```

- WebView 只用 `textContent` 顯示 `path`、`chip`，不得用 `innerHTML`。
- 舊版 WebView 不認得此訊息時會忽略；新版 WebView 收不到結果時維持「正在偵測 USB…」。
