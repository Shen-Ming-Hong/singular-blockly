# 資料模型

## BoardUsbPort（只在記憶體）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `path` | string | 連接埠名稱，例如 `COM5`、`/dev/ttyUSB0` |
| `vendorId` | string | 4 碼大寫十六進位 USB VID；沒有 VID 的連接埠不列入 |
| `productId` | string | 4 碼大寫十六進位 USB PID，可能為空 |
| `chip` | string? | 依 VID:PID 推得的名稱 |
| `description` | string? | 作業系統提供的描述 |

## BoardUsbPortList

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ports` | BoardUsbPort[] | 依名稱自然排序 |
| `available` | boolean | 偵測工具是否成功執行；false 時 `ports` 為空 |
| `checkedAt` | string | ISO 時間 |

## WebView 膠囊狀態（優先順序由上而下）

| 狀態 | 條件 | 燈號 | 文字 |
| --- | --- | --- | --- |
| `uploading` | `uploadState.isUploading` | 藍、閃爍 | 上傳中 n% |
| `checking` | 尚未收到結果 | 灰、閃爍 | 正在偵測 USB… |
| `unavailable` | `available === false` | 空心 | 無法偵測 USB |
| `usb` | `ports.length > 0` | 綠 | USB · 連接埠／n 個 USB 裝置 |
| `none` | `ports.length === 0` | 空心 | 沒接上板子 |
