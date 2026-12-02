# 研究：ESP32 與 Arduino 工具列 USB 連線狀態

## 1. 如何列出 USB 序列埠

- **決定**：沿用 `MicropythonUploader.listSerialPorts('all')`（PlatformIO Python＋`serial.tools.list_ports`），新增 `strict` 選項讓失敗時拋出，服務據此回報「無法偵測」。
- **理由**：Arduino 與 ESP32 使用者一定有 PlatformIO Core；pyserial 回傳 VID／PID，可排除藍牙與內建序列埠。`serialMonitorService` 已用同一方法。
- **其他做法**：`pio device list --json-output` 啟動較慢（約 1 秒以上）；npm `serialport` 需要原生模組，會讓 VSIX 依平台打包；mpremote 只有 CyberBrick 使用者才會裝。

## 2. 偵測頻率與成本

- **決定**：WebView 每秒問一次；擴充在 macOS／Linux 比對 `/dev` 底下 `cu.*`、`tty.usb*`、`ttyACM*`、`ttyUSB*` 名稱，沒變且結果未滿 30 秒就沿用；Windows 最多每 2 秒實際偵測；同時只跑一個偵測。
- **理由**：與 #319 的 CyberBrick 快速模式一致，Ray 2026-12-01 要求狀態更即時；`readdirSync('/dev')` 成本可忽略。
- **其他做法**：Windows 用 `reg query HKLM\HARDWARE\DEVICEMAP\SERIALCOMM` 當變化訊號，仍要啟動程序，效益有限，留待實測後再評估。

## 3. 介面樣式

- **決定**：沿用 CyberBrick 狀態膠囊（燈號＋圖示＋文字），點一下以原生 Popover 顯示小框。
- **參考**：Arduino IDE 2 板子與連接埠選擇器（顯示連接埠與板子名稱、拔除即消失）；MakeCode micro:bit WebUSB 配對狀態；VS Code UX Guidelines Status Bar（圖示＋短文字、點擊看細節）；WCAG 2.2 1.4.1、2.5.8、4.1.3；Modern Web Guidance「viewport-aware-dropdowns」（Popover＋`position-area`＋`position-try-fallbacks`，以 `@supports` 漸進增強）。
- **其他做法**：上傳按鈕加小圓點（不易注意、沒地方放排除方法）；VS Code 狀態列（不在學生視線範圍、與 CyberBrick 不一致）。Ray 2026-12-02 選定方案 A。

## 4. 晶片名稱

- **決定**：VID 2341／2A03→Arduino；1A86→CH340（PID 55D4→CH9102）；10C4→CP210x；0403→FTDI；303A→ESP32 USB。其他不顯示晶片名稱。
- **理由**：涵蓋本專案支援板子常見的 USB 晶片，Arduino IDE 2 與 PlatformIO 也用 VID:PID 辨識。
