# Singular Blockly 開發歷程與功能演進

> 本文件記錄專案從 specs/001 到 specs/080 的開發軌跡（081 以後仍保留在 `specs/`），包含功能新增、架構變更、已移除功能的前因後果。

## 時間軸總覽

```
2024-12 ─┬─ 001 架構重構（清理、模組化）
         │
2025-01 ─┼─ 002 i18n 品質審查
         ├─ 003 HuskyLens 積木驗證
         ├─ 004 測試覆蓋率提升
         │
2025-02 ─┼─ 005 安全依賴更新（Phase 1）
         ├─ 006 次要依賴更新（Phase 2）
         ├─ 007 型別定義升級
         │
2025-03 ─┼─ 008 核心依賴升級（Blockly 12）
         ├─ 009 開發工具升級
         │
2025-07 ─┼─ 047 專案安全警告完整在地化
         │
2025-10 ─┼─ 010 專案安全防護機制
         │
2025-11 ─┼─ 011 ESP32 PWM 設定
         ├─ 012 ESP32 Pixetto 修正
         ├─ 013 HuskyLens tooltip 腳位提示
         │
2025-12 ─┼─ 014 Blockly 序列化修復
         ├─ 015 MCP Server 整合
         ├─ 016 ESP32 WiFi/MQTT + Bug Fixes
         ├─ 017 Ctrl+S 快速備份
         ├─ 018-019 Workspace 安全防護
         ├─ 020 HuskyLens RX/TX 腳位修正
         ├─ 021-022 CyberBrick MicroPython 支援
         ├─ 023-024 i18n 優化
         ├─ 025 拖曳競態修復
         ├─ 026 統一上傳 UI
         ├─ 027-028 CyberBrick X11/X12 擴展板
         └─ 029 CyberBrick RC 遙控（ESP-NOW 配對）
         │
2026-01 ─┼─ 030 語言選擇器
         ├─ 031 批次 Bug 修復
         ├─ 032-033 CyberBrick 計時積木（移除實驗標記）
         ├─ 034 MicroPython 全域變數提升
         ├─ 035 HuskyLens INDEX 動態輸入
         └─ 036 HuskyLens ID 導向積木
         │
2026-02 ─┼─ 037 CyberBrick Output Monitor
         ├─ 038 Arduino Serial Monitor
         ├─ 039 MicroPython print 換行修復
         ├─ 040 MCP 優雅降級
         ├─ 041 MCP bundling 修復
         ├─ 042 上傳錯誤分類
         ├─ 044 防止孤立積木三層防護
         └─ 045 RC 工具箱隱藏舊數值按鈕積木
         │
2026-04 ─┼─ 048 CyberBrick 範例瀏覽器
         ├─ 049 CyberBrick 範例名稱翻譯
         └─ 050 函式積木鎖定
         │
2026-05 ─┼─ 051 TXT Controller 與多流程執行
         ├─ 052 PlatformIO 狀態診斷面板
         ├─ 053 TXT 虛擬控制器
         ├─ 054 虛擬控制器備份預覽
         ├─ 055 虛擬控制器主題樣式
         ├─ 056 TXT M 輸出馬達／燈光
         ├─ 057 編輯器主題表面一致化
         ├─ 058 PlatformIO 引導式修復
         ├─ 059 CyberBrick USB／OTA 上傳
         ├─ 060 CyberBrick／X11 數位 LED 積木
         └─ 061 OTA Agent 自動升級
         │
2026-06 ─┼─ 062 CyberBrick OTA／RC Wi-Fi channel 共存
         └─ 063 VSCodium／Open VSX provider 自動安裝
         │
2026-08 ─┼─ 064 CyberBrick 命名防呆與 OTA 設定進度
         ├─ 065 Blockly 13 現代化
         ├─ 066 Agent Skills 取代舊 AI server
         ├─ 067 Singular 受管理的雙 Core 環境
         ├─ 068 主程式積木不可停用
         ├─ 069 CyberBrick 中文輸入與存檔穩定性
         └─ 070 使用者回饋服務
         │
2026-09 ─┼─ 071 ESP32 接收 CyberBrick RC（實驗）
         │
2026-10 ─┼─ 072 ESP32 積木包（實驗）
         └─ 073 圖形化積木設計器（實驗）
         │
2026-11 ─┼─ 074 Windows 短路徑工作位置
         ├─ 075 回饋自動遮蔽
         ├─ 076 套件下載與安裝進度
         ├─ 077 沒改程式時快速重新上傳
         ├─ 078 上傳途中改積木的快取修正
         ├─ 079 CyberBrick Wi-Fi 上傳原子寫入
         └─ 080 奇點學院 AI 灰字提示（預設關閉）
```

---

## 第一階段：基礎架構重構（001-004）

### 001 - 架構清理與模組化

**時間**：2024-12  
**目標**：清理技術債務，建立可維護的架構基礎

**主要變更**：

1. ✅ 移除空的 `src/modules/` 目錄
2. ✅ 整合 `FileService` 到 `webviewManager.ts`（取代散落的 fs 呼叫）
3. ✅ 消除 `localeService.ts` 與 `blocklyEdit.js` 的重複載入邏輯
4. ✅ 採用時間戳命名暫存檔案（解決同名覆蓋問題）
5. ✅ 動態發現 Arduino Generator 模組（取代硬編碼陣列）
6. ✅ 抽取魔術數字為常數

**架構決策**：

- 選擇 FileService 而非直接 fs 呼叫，便於測試 mock
- 採用 `discoverArduinoModules()` 動態載入，新增 generator 無需修改陣列

### 002 - i18n 翻譯品質系統

**時間**：2025-01  
**目標**：建立自動化翻譯品質驗證系統

**主要變更**：

1. ✅ 實作白名單機制過濾誤報（68.9% 高嚴重性誤報消除）
2. ✅ 建立 16 條驗證規則
3. ✅ 建立 CI/CD 整合（後續已由 deterministic CI gate 與 `i18n-maintenance` Skill 取代月度自動審計）
4. 📌 GitHub Issue #16 關閉

**白名單規則類型**：

- `KEYWORD_*`：技術術語保留（如 PWM、I2C、WiFi）
- `MEASUREMENT_PATTERN`：測量單位保留
- `CONSISTENT_TRANSLATION`：跨語言一致性

### 003 - HuskyLens 積木驗證

**時間**：2025-01  
**目標**：驗證並完善 HuskyLens AI 視覺鏡頭積木

**涵蓋積木類型**（11 種）：

- 初始化：`huskylens_init_i2c`、`huskylens_init_uart`
- 演算法：`huskylens_set_algorithm`（7 種模式）
- 物件偵測：`huskylens_request`、`huskylens_get_count`
- 資料讀取：`huskylens_get_id`、`huskylens_get_center`、`huskylens_get_size`
- 學習控制：`huskylens_learn_once`、`huskylens_forget`、`huskylens_is_learned`

**i18n 支援**：12 種語言、44 個訊息鍵

### 004 - 測試覆蓋率提升

**時間**：2025-01  
**目標**：達到 90%+ 測試覆蓋率

**當時基線**：87.21%

**策略**：

- 依賴注入模式（所有 Service 類別）
- 獨立元件測試（分離 WebView、Extension Host）
- Fail-fast 錯誤處理

---

## 第二階段：依賴現代化（005-009）

### 依賴升級策略

採用五階段漸進式升級，確保穩定性：

| 階段 | 規格 | 風險等級 | 套件數 |
| ---- | ---- | -------- | ------ |
| 1    | 005  | 低       | 5      |
| 2    | 006  | 低       | 2      |
| 3    | 007  | 中       | 3      |
| 4    | 008  | 高       | 2      |
| 5    | 009  | 中       | 3      |

### 005 - 安全依賴更新

**升級內容**：

- TypeScript 5.7.2 → 5.9.3
- @typescript-eslint 8.19.1 → 8.46.1
- sinon 20 → 21
- webpack 5.97.1 → 5.102.1
- @vscode/test-electron 2.4.1 → 2.5.2

### 006 - 次要依賴更新

**升級內容**：

- @blockly/theme-modern 6.0.10 → 6.0.12
- @types/node 20.17.12 → 20.19.22

### 007 - 型別定義升級

**升級內容**：

- @types/vscode 1.96.0 → 1.105.0（關鍵：MCP API 支援）
- @types/node 20.x → 22.x
- tsconfig target ES2022 → ES2023

### 008 - 核心依賴升級（重大）

**升級內容**：

- **Blockly 11.2.2 → 12.3.1**
- @blockly/theme-modern 6.0.12 → 7.0.1

**破壞性變更處理**：

- JSON 序列化系統變更（觸發 014 修復）
- 主題系統 API 更新
- 工作區相容性維護（舊 main.json 仍可載入）

### 009 - 開發工具升級

**升級內容**：

- @typescript-eslint/eslint-plugin 8.46.1 → 8.46.2
- ESLint ecmaVersion 2022 → 2023
- webpack-cli 5.1.4 → 6.0.1

---

## 第三階段：安全與品質（010）

### 010 - 專案安全防護機制

**時間**：2025-10  
**目標**：防止在非 Blockly 專案中誤觸造成檔案結構破壞

**三層防護**：

1. **P1 - 偵測與警告**
    - 檢查 `blockly/` 資料夾是否存在
    - 警告訊息：「這個專案還沒有 Blockly 積木。如果繼續，會在這裡建立 blockly 資料夾和檔案。要繼續嗎？」

2. **P2 - 智慧專案識別**
    - Node.js（`package.json`）
    - Python（`requirements.txt`）
    - Java Maven（`pom.xml`）
    - .NET、Go 專案

3. **P3 - 使用者偏好記憶**
    - 工作區級別「不再提醒」設定
    - 儲存於 `.vscode/settings.json`

**實作位置**：`src/services/workspaceValidator.ts`

---

## 第四階段：ESP32 硬體支援（011-013）

### 011 - ESP32 PWM 設定

**目標**：支援高頻 PWM（最高 75KHz）用於馬達驅動晶片

**積木**：`esp32_pwm_setup`

- 頻率：1-80,000 Hz
- 解析度：8, 10, 12, 13, 14, 15, 16 bit

**自動驗證**：

- 硬體限制：頻率 × 2^解析度 ≤ 80,000,000
- 不相容時自動調整並加註解說明

### 012 - ESP32 Pixetto 修正

**問題**：ESP32 生成了不必要的 `#include <SoftwareSerial.h>` 和 AVR build_flags

**修正**：

```javascript
if (window.currentBoard.includes('esp32')) {
	// 不產生 SoftwareSerial 相關程式碼
} else {
	// AVR 板保持原有行為
}
```

### 013 - HuskyLens 動態腳位提示

**需求**：tooltip 根據開發板顯示對應接線資訊

| 開發板   | I2C       | UART       |
| -------- | --------- | ---------- |
| Uno/Nano | A4/A5     | 任意數位腳 |
| Mega     | D20/D21   | 任意數位腳 |
| ESP32    | GPIO21/22 | GPIO16/17  |
| ESP32-C3 | GPIO8/9   | GPIO20/21  |

**實作**：`setTooltip()` 傳入函數，每次懸停時動態計算

---

## 第五階段：進階功能（014-016）

### 014 - Blockly 序列化修復

**問題根因**：Blockly 12.x 使用 JSON 序列化，但積木只有 XML hooks

**症狀**：

- 連接的 value block 保存後變獨立積木
- 程式碼生成到 loop() 外面導致編譯失敗

**修復範圍**（本次）：

- `encoder_setup`
- `encoder_read`
- `encoder_reset`
- `encoder_pid_setup`
- `encoder_pid_compute`

**修復策略**：

1. 新增 `saveExtraState()` / `loadExtraState()` hooks
2. 保留 XML hooks 確保向後相容
3. 實作 `scrubNakedValue()` 將獨立 value block 轉為註解

### 015 - MCP Server 整合

**目標**：讓 AI 工具（Copilot、Claude）能操作 Blockly 專案

**架構**：

- VSCode 1.105.0+ MCP API
- STDIO 傳輸層
- 獨立 bundle（`dist/mcp-server.js`）

**MCP 工具**：

| 工具                      | 用途                         |
| ------------------------- | ---------------------------- |
| `get_block_usage`         | 查詢積木用法，生成 JSON 範本 |
| `search_blocks`           | 關鍵字搜尋（中英文）         |
| `list_blocks_by_category` | 按分類列出積木               |
| `get_workspace_state`     | 讀取 main.json               |
| `get_generated_code`      | 讀取 main.cpp                |
| `refresh_editor`          | 通知 WebView 重載            |

**積木字典**：55 個自訂積木，繁體中文說明

### 016 - ESP32 WiFi/MQTT + Bug Fixes

**Bug 修復（P1）**：

1. **視角重置問題**
    - 問題：刪除積木時工作區視角跳轉
    - 修復：debounce 50ms + 儲存/恢復 scrollX, scrollY

2. **text_join 型態問題**
    - 問題：字串與數字串接產生指標運算
    - 修復：每項包裝為 `String()`

**新功能（P2）**：

**WiFi 積木**：

- `esp32_wifi_connect` - 連線（含 10 秒超時）
- `esp32_wifi_disconnect` - 斷線
- `esp32_wifi_scan` - 掃描網路
- `esp32_wifi_status` - 連線狀態
- `esp32_wifi_get_ip` - 取得 IP
- `esp32_wifi_get_ssid` - 取得 SSID
- `esp32_wifi_get_rssi` - 訊號強度

**MQTT 積木**：

- `esp32_mqtt_setup` - 設定 broker
- `esp32_mqtt_connect` - 連線
- `esp32_mqtt_publish` - 發布
- `esp32_mqtt_subscribe` - 訂閱
- `esp32_mqtt_loop` - 維持連線
- `esp32_mqtt_get_topic` / `esp32_mqtt_get_message` - 讀取訊息

**字串轉數字**：

- `text_to_number` - 整數 `.toInt()` / 浮點數 `.toFloat()`

---

## 已移除或演進的功能

### 從架構中移除

| 項目                  | 原因                  | 替代方案                   |
| --------------------- | --------------------- | -------------------------- |
| `src/modules/` 空目錄 | 未使用                | 移除                       |
| 硬編碼 generator 陣列 | 難維護                | `discoverArduinoModules()` |
| 直接 fs 呼叫          | 難測試                | FileService                |
| XML 序列化（單獨）    | Blockly 12 不完整支援 | JSON + XML 雙 hooks        |

### API 演進

| 原 API                   | 新 API          | 原因     |
| ------------------------ | --------------- | -------- |
| Blockly 11 serialization | Blockly 12 JSON | 版本升級 |
| `window.languageManager` | 保持相容        | 無變更   |
| `window.currentBoard`    | 保持相容        | 無變更   |

---

## 經驗教訓

### 成功實踐

1. **漸進式依賴升級**：五階段策略避免大爆炸式升級風險
2. **雙序列化 hooks**：保持 XML 向後相容同時支援新 JSON 系統
3. **白名單機制**：i18n 誤報從 61 件降至 0 件
4. **Agent Skills 架構**：專案內可版本化契約、runtime 衍生 metadata、原子更新與候選隔離

### 改進空間

1. **序列化問題**：Blockly 12 升級時應同步審查所有 mutation 積木
2. **測試覆蓋**：87.21% 仍未達 90% 目標
3. **ESP32 變體**：ESP32-S2/S3/C3 的特殊配置尚未完整覆蓋

---

## 第六階段：CyberBrick RC 與功能強化（017-029）

### 017-028（概述）

Phase 2 功能強化（詳見個別文件）：快速備份（017）、Workspace 安全防護（018-019）、HuskyLens RX/TX（020）、CyberBrick MicroPython v1（021-022）、i18n 擴充（023-024）、競態修復（025）、統一上傳 UI（026）、CyberBrick X11/X12 擴展板（027-028）。

### 029 - CyberBrick ESP-NOW 自訂配對

**時間**：2025-12
**目標**：讓兩台 CyberBrick 不需外部伺服器即可透過 ESP-NOW 直接配對通訊

**核心設計**：Pair ID（1-255）+ WiFi 頻道（1-11）決定配對關係，MAC 地址自動從 Pair ID 推算：`b'\x02\x00\x00\x00\x00\x{ID:02X}'`

**新增積木**（共 5 個）：`rc_pair_init_sender`、`rc_pair_init_receiver`、`rc_pair_send`、`rc_pair_wait`、`rc_pair_is_connected`

---

## 第七階段：穩定化與使用者體驗（030-045）

### 030 - 語言選擇器（2026-01）

即時切換 Blockly UI 語言，不需重啟擴充套件。

### 031 - 批次 Bug 修復（2026-01）

修復四個累積問題：多主程式積木刪除、備份預覽 URI、還原前自動備份、缺失 i18n 鍵。

### 032-033 - CyberBrick 計時積木穩定化（2025-12 / 2026-01）

`ticks_ms` / `ticks_diff` 積木從 experimental 升為穩定功能。

### 034 - MicroPython 全域變數提升（2026-01）

函式內賦值全域變數時自動注入 `global var_name`，解決 MicroPython 作用域問題。

### 035-036 - HuskyLens 進階存取（2026-01）

INDEX 欄位改為動態 Number 輸入（035），新增三個 ID 導向積木支援免迴圈直接存取特定物件（036）。

### 037-038 - Serial Monitor 整合（2026-02）

CyberBrick (mpremote) 與 Arduino (pio device monitor) 的即時輸出 Monitor，含自動偵測裝置、上傳前後狀態管理。

### 039 - MicroPython print 換行修復（2026-02）

讀取 `NEW_LINE` checkbox 的值，正確生成 `print(msg)` / `print(msg, end='')`。

### 040-041 - MCP 強化（2026-02）

Node.js 缺失時優雅降級不影響核心功能（040），SDK 完整打包進 `dist/mcp-server.js`（041）。

### 042 - 上傳錯誤分類（2026-02）

將「上傳失敗」細分為三種錯誤類型（未偵測到硬體、編譯失敗、裝置連接問題），提供明確提示。

### 044 - 防止孤立積木（2026-02）

三層防護確保控制/流程積木只在合法容器中生成程式碼。

### 045 - RC 工具箱隱藏舊數值按鈕積木（2026-02）

從 CyberBrick RC 工具箱移除回傳 `0`／`1` 的 `rc_get_button`，引導新工作區使用 Boolean `rc_is_button_pressed`；舊積木的定義、generator 與翻譯仍保留，確保既有工作區向後相容。詳見[CyberBrick RC 遙控](03-hardware-support/cyberbrick-rc.md)。

---

## 第八階段：教學體驗與名稱在地化（047-050）

### 047 - 專案安全警告完整在地化（2025-07）

將非 Blockly 專案的安全警告、繼續／取消／不再提醒與結果回饋同步到 15 個語系。文案改以 8–14 歲使用者能理解的具體後果描述，並讓 Extension Host 的英文後援與語系檔一致。

### 048 - CyberBrick 範例瀏覽器（2026-04）

在 CyberBrick 工具列加入範例 modal，從雲端 index 取得多語系範例清單並在逾時或離線時回退到套件內建副本。載入前驗證檔名、workspace 結構與 `cyberbrick` 主板，只有目前工作區非空時才要求覆蓋確認。詳見[CyberBrick 範例瀏覽器](06-features/sample-browser.md)。

### 049 - CyberBrick 範例名稱翻譯（2026-04）

範例格式加入選用的 `nameTranslations`，同步翻譯變數、函式定義、參數與呼叫積木。解析採目標語系 → 英文 → 原始繁體中文，並以現行 ASCII 識別名稱規則驗證，舊範例維持相容。

### 050 - 函式積木鎖定（2026-04）

Arduino 與 MicroPython 函式定義可由右鍵選單鎖定，避免誤刪、改名、改參數或破壞 statement stack。鎖定狀態同時支援 XML mutation 與 JSON extra state，且不影響函式呼叫。

詳見[使用者介面與範例名稱在地化](02-internationalization/user-facing-localization.md)與[函式積木鎖定](06-features/function-block-locking.md)。

---

## 第九階段：TXT Controller 與工具鏈可診斷性（051-058）

### 051 - TXT Controller 與多流程執行（2026-05）

建立 `txt_setup` 加一個以上 `txt_process` 的工作區模型，共用單一 ftrobopy 連線並以受管理執行緒執行流程；加入 SSH／SCP 上傳、工作區連線設定、SecretStorage 密碼及 M/O/I Test Panel。

### 052、058 - PlatformIO 診斷與引導式修復（2026-05）

先建立獨立診斷面板，統一呈現 pio、penv、Python、pip、mpremote 的路徑、版本、來源與修復建議；之後在同一面板加入使用者確認、無 shell、限時限量、只動使用者空間的修復流程。修復成功必須由重新診斷證明，歷史、AI packet 與 Issue draft 均先做隱私清理，且不得自動發布。

### 053-055 - TXT 虛擬控制器、備份預覽與主題（2026-05）

工作區可保存以穩定 ID 綁定的虛擬按鈕，執行時由獨立 companion runtime 提供狀態。備份預覽採專用唯讀 presenter；亮色與深色樣式分開保存，編輯器與預覽共用有效樣式解析，並補齊高對比模式的非色彩提示。

### 056 - TXT M 輸出馬達／燈光（2026-05）

既有 M 輸出積木增加 MOTOR／LAMP 元件模式，保留舊工作區的馬達預設。M 埠元件衝突及對應 O 埠共享腳位衝突在編輯時警告，於執行、上傳與匯出前硬性阻擋。

### 057 - 編輯器主題表面一致化（2026-05）

TXT 連線 modal、Sample Browser 與虛擬控制器 chrome 改由 Blockly 編輯器的亮／暗主題 class 與集中 CSS tokens 控制。切換主題不重載 WebView，也不遺失輸入、捲動位置或使用者自訂色彩；獨立的 host-themed 頁面維持明確 allowlist。

詳見[TXT Controller 支援](03-hardware-support/txt-controller.md)、[PlatformIO 診斷與引導式修復](06-features/platformio-diagnostics.md)及[編輯器主題表面](06-features/editor-theme-surfaces.md)。

---

## 第十階段：CyberBrick OTA 與數位教學（059-061）

### 059 - CyberBrick USB／OTA 上傳（2026-05）

加入工作區保存的 USB／OTA 模式、USB-first provisioning、SecretStorage 憑證、穩定 `deviceId` 配對與 authenticated streaming upload。所有寫入限制在 Singular Blockly 自有 agent/config 與 `/app/rc_main.py` bootstrap；失敗不會偷偷回退 USB，清除動作也只移除自身管理內容。

### 060 - CyberBrick／X11 數位 LED 積木（2026-05）

主板與 X11 新增以 R/G/B `ON`／`OFF` 控制的教學積木；ON 映射 255、OFF 映射 0。X11 可選 D1／D2 與單顆或全部四顆 LED。詳見[CyberBrick MicroPython](03-hardware-support/cyberbrick-micropython.md)及[CyberBrick 擴展板](03-hardware-support/cyberbrick-expansion-boards.md)。

### 061 - OTA Agent 自動升級（2026-05）

OTA 上傳前可將支援升級協定的舊 agent 安全更新至目標版本，包含 SHA-256、重啟與 readiness 驗證；升級失敗只警告，不阻斷學生程式上傳。原先規劃的 Wi‑Fi print monitor 已在合併前移除，現行 Monitor 仍優先使用 USB。詳見[CyberBrick MicroPython](03-hardware-support/cyberbrick-micropython.md)。

---

## 第十一階段：OTA 共存、編輯器相容與 CyberBrick 防呆（062-064）

### 062 - CyberBrick OTA／RC Wi-Fi channel 共存（2026-06）

RC 初始化改為「有 OTA 設定**且** STA 已連上 AP」才保留 Wi-Fi，否則照積木 channel 初始化；OTA bootstrap 最多等約 5 秒讓 Wi-Fi 穩定，仍未連線就停止背景掃描。兩台都有 OTA 但 AP 不在線時，約 5 秒後恢復 RC；一台連 AP、另一台沒有 OTA 的情境列為接受的設計邊界。RC 初始化 tooltip 與 OTA 完成提示補上學生可讀的 channel 說明。詳見[CyberBrick RC](03-hardware-support/cyberbrick-rc.md)。

### 063 - VSCodium／Open VSX provider 自動安裝（2026-06）

移除對 PlatformIO IDE 的 `extensionDependencies`，改在開啟積木編輯器時偵測並自動安裝 provider：官方 PlatformIO IDE 優先，失敗改裝 pioarduino，再失敗開啟 Extensions 搜尋；安裝後開 PlatformIO Home 觸發 Core 初始化。Core 可用性改以實際 `--version` 判斷，並支援自訂 Core 位置與 Windows `python -m platformio` fallback。詳見[PlatformIO 診斷與引導式修復](06-features/platformio-diagnostics.md)。

### 064 - CyberBrick 命名防呆與 OTA 設定進度（2026-08）

CyberBrick 工作區的變數、函式與參數改用 MicroPython 命名規則：保留中文命名，非法字元、關鍵字與重複名稱阻擋，常見執行環境與內建名稱只警告；舊工作區不自動改名，但有錯誤時阻擋上傳。OTA provisioning 改為六里程碑、不顯示數字的大型進度條，前後端單一執行並以請求識別碼隔離延遲訊息。詳見[CyberBrick MicroPython](03-hardware-support/cyberbrick-micropython.md)。

---

## 第十二階段：Blockly 13 與 Agent Skills（065-066）

### 065 - Blockly 13 現代化（2026-08）

升級至 Blockly 13.2.1 與 Modern Theme 13.2.0，統一 editor／preview runtime、locale、公開 API、動態狀態、可及性與相容性測試。

### 066 - Agent Skills 取代舊 AI server（2026-08）

將 AI 能力改為專案內英文 Agent Skills。公開積木契約由真實 Blockly runtime 與各板工具箱產生，Codex 與 Claude Code 讀取同一正式來源；外部工作區修改須通過 disposable load/save/load、正式載入 acknowledgement、隔離及最後有效版本復原。舊 server、SDK、Node.js 路徑偵測、使用者命令與設定在同一版本完整移除，最低 VS Code 提高至 1.109。

---

## 第十三階段：受管理環境、編輯穩定性與回饋（067-071）

### 067 - Singular 受管理的雙 Core 環境（2026-08，[#126](https://github.com/Shen-Ming-Hong/singular-blockly/pull/126)）

擴充自帶 Python、PlatformIO 與 `mpremote`，不再要求系統 Python。Arduino 先用 provider Core，CyberBrick 先用 managed Core，只在專案程序啟動前換一次。詳見[架構](01-architecture/architecture.md)與[跨平台驗證](04-quality-testing/managed-runtime-environment.md)。

### 068、069 - 編輯穩定性（2026-08，[#134](https://github.com/Shen-Ming-Hong/singular-blockly/pull/134)、[#135](https://github.com/Shen-Ming-Hong/singular-blockly/pull/135)）

主程式積木永遠保持啟用；自己的存檔事件不再被當成外部修改；輸入法組字不會被快捷鍵打斷；Monitor 正確顯示中文，並分清楚預期與意外的停止。詳見[Workspace 安全防護](04-quality-testing/workspace-safety.md)、[Bug 修復](06-features/bug-fixes.md)與[Serial Monitor](06-features/serial-monitor.md)。

### 070 - 使用者回饋服務（2026-08，[#142](https://github.com/Shen-Ming-Hong/singular-blockly/pull/142)）

不需 GitHub 帳號即可送出、追蹤與刪除回饋。服務端為獨立的 Cloudflare Worker，私密內容與公開 Issue 完全分開。詳見[使用者回饋服務](06-features/user-feedback.md)。

### 071 - ESP32 接收 CyberBrick RC（2026-09，[#191](https://github.com/Shen-Ming-Hong/singular-blockly/pull/191)）

ESP32 DevKit 新增六種實驗積木，接收 CyberBrick 的 ESP-NOW 訊號。詳見[CyberBrick RC](03-hardware-support/cyberbrick-rc.md)。

---

## 第十四階段：積木包、上傳體驗與學院整合（072-080）

### 072、073 - 積木包與圖形化設計器（2026-10，[#232](https://github.com/Shen-Ming-Hong/singular-blockly/pull/232)、[#235](https://github.com/Shen-Ming-Hong/singular-blockly/pull/235)、[#244](https://github.com/Shen-Ming-Hong/singular-blockly/pull/244)）

以純文字模板把函式庫包成積木，定義隨專案保存；設計器讓使用者拼外觀、填函式本體。#235 起放在實驗設定後，預設關閉。詳見[ESP32 積木包](06-features/block-packs.md)。

### 074 - Windows 短路徑工作位置（2026-11，[#293](https://github.com/Shen-Ming-Hong/singular-blockly/pull/293)）

managed Core 在 Windows 把 PlatformIO 套件與編譯輸出放到短且只含 ASCII 的資料夾，避開 260 字元與編譯命令長度限制。詳見[跨平台驗證](04-quality-testing/managed-runtime-environment.md)。

### 075 - 回饋自動遮蔽（2026-11，[#295](https://github.com/Shen-Ming-Hong/singular-blockly/pull/295)）

原本含路徑或序列埠的回饋會被整段拒收，改為自動換成佔位文字，只拒收憑證。詳見[使用者回饋服務](06-features/user-feedback.md)。

### 076-078 - 上傳進度與快速重新上傳（2026-11，[#302](https://github.com/Shen-Ming-Hong/singular-blockly/pull/302)、[#303](https://github.com/Shen-Ming-Hong/singular-blockly/pull/303)、[#307](https://github.com/Shen-Ming-Hong/singular-blockly/pull/307)）

首次準備套件時顯示下載與安裝百分比；程式沒改時直接燒錄上次的韌體。TLA+ 建模（[#306](https://github.com/Shen-Ming-Hong/singular-blockly/pull/306)）找出上傳途中改積木會記錯韌體的問題，由 078 修正。詳見[統一上傳 UI](06-features/unified-upload-ui.md)與[快速重新上傳](06-features/upload-build-cache.md)。

### 079 - CyberBrick Wi-Fi 上傳原子寫入（2026-11，[#308](https://github.com/Shen-Ming-Hong/singular-blockly/pull/308)）

裝置先寫暫存檔，雜湊相符才換掉正式程式；逾時後以裝置回報的雜湊確認，不再誤報成功。詳見[CyberBrick MicroPython](03-hardware-support/cyberbrick-micropython.md)。

### 080 - 奇點學院 AI 灰字提示（2026-11，[#310](https://github.com/Shen-Ming-Hong/singular-blockly/pull/310)）

登入奇點學院的學生可在 Python 檔案取得行內建議，預設關閉。詳見[奇點學院 AI](06-features/academy-ai-inline.md)。

---

_最後更新：2026-12-22_
