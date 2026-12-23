# 功能規格：保留使用者自己寫的 platformio.ini 設定

**功能分支**：`claude/project-thread-w6b707`（雲端工作階段指定分支）

**建立日期**：2026-12-23

**狀態**：Implemented（2026-12-23 Ray 以 ESP32 實機測試通過）

**輸入**：Ray 轉來的實測回報（0.106.0、macOS、espressif32@7.0.1、ESP32）：多行 `lib_deps` 上傳後被改壞，PlatformIO 報 `VCSBaseException: VCS: Unknown repository type`；重開編輯器後 `monitor_speed` 與 `lib_deps` 消失。

## 查證結果（origin/master 9428bca，真實 VS Code 1.126.0 與 PlatformIO Core 6.1.19）

| 動作 | 修正前的結果 | 根因 |
| --- | --- | --- |
| 上傳或改積木，`lib_deps` 是多行 | 第一行換成逗號清單、舊縮排行留著；PlatformIO 把「A, B」當成一個函式庫，安裝時報 VCSBaseException | `syncPlatformIOSettings` 只改 `lib_deps` 那一行 |
| 上傳或改積木，使用者另外加了函式庫、編譯旗標、`lib_ldf_mode` | 不是積木產生的就刪掉或換掉 | 同一函式把整個設定當成擴充功能的 |
| 重開編輯器 | 整份換成四行的基本設定 | 編輯器開啟時板子先預設 uno，載入後變成 esp32 就送 `updateBoard`；`handleUpdateBoard` 拿整份檔案和四行範本比，有任何差異就整份覆寫 |
| 重開編輯器、復原積木、新增 PWM 設定積木 | 積木需要的函式庫被移除，下次改積木或上傳才補回 | `blocklyEdit.js` 有兩處 `updateCode` 訊息沒帶函式庫清單（一處漏帶、一處欄位名稱寫錯），擴充功能當成「都不需要」 |
| 真的換板 | 整份換成新板子的四行 | 同上 |

## Clarifications

### Session 2026-12-23

依 `sdd-gate.md`「有合理預設時寫進規格繼續」：

- Q：怎麼分辨哪些是擴充功能寫的？→ A：在 `[env:…]` 裡留一行註解，記下擴充功能上次寫入的值。記在檔案裡才會跟著專案複製、git 還原一起走；PlatformIO 忽略註解。
- Q：沒有這行註解的舊專案？→ A：和積木現在需要的相同、或是舊版曾經寫過的固定值，才算擴充功能的；其他一律當成使用者的。寧可留下一個用不到的函式庫，不刪使用者的設定。
- Q：使用者把積木需要的函式庫改成別的版本或 git 來源？→ A：用使用者的，不再加一份重複的。
- Q：換到不同晶片時，`board_build.partitions` 這類只適用原晶片的設定？→ A：改成註解留在原處，換回來時自動恢復。直接留著會讓另一種板子編譯或上傳失敗，刪掉會遺失。
- Q：換到 CyberBrick、TXT 或 None？→ A：維持現況（刪除 `platformio.ini`），不在這次範圍；列給 Ray 決定。

## 使用者情境與測試 *(必填)*

### 使用者故事 1－重開編輯器不動我的設定（優先級：P1）

1. **Given** ESP32 專案的 `platformio.ini` 有 `monitor_speed`、額外函式庫、註解與自訂區段，**When** 重開編輯器，**Then** 檔案一個位元組都沒變，也不跳出「開發板設定已更新」。
2. **Given** 專案沒有 `platformio.ini`，**When** 開啟編輯器，**Then** 照舊建立。
3. **Given** 舊版寫的 `platform = espressif32`，**When** 重開，**Then** 只把這個值更新成目前的固定版本；使用者自己指定的版本不動。

### 使用者故事 2－上傳不弄壞函式庫清單（優先級：P1）

1. **Given** 多行 `lib_deps`，**When** 上傳或改積木，**Then** 積木需要的補進清單、不再需要的移除，使用者加的留著，PlatformIO 讀到的每一筆都是單一函式庫。
2. **Given** 已經被舊版改壞的清單，**When** 下一次同步，**Then** 自動修好。

### 使用者故事 3－換板子只換板子的設定（優先級：P1）

1. **Given** ESP32 專案，**When** 換成 Uno，**Then** 環境名稱、`platform`、`board`、`framework` 換成 Uno 的，`monitor_speed`、函式庫、旗標、註解、其他區段留著，只適用 ESP32 的設定變成註解。
2. **When** 再換回 ESP32，**Then** 那些設定恢復。

### Edge Cases

- CRLF 換行、檔尾沒有換行、行尾註解：保留。
- 使用者用自己的環境名稱但 `board` 相同：視為同一塊板子，不改名。
- `default_envs` 指著舊環境：跟著改名。
- 函式庫寫在共用的 `[env]` 或 `extends` 的區段：新增設定時先引用共用的值，不蓋掉。
- 使用者刪掉記錄註解：當成舊專案處理。

## 需求 *(必填)*

- **FR-001**：重開編輯器且板子沒變時，MUST NOT 改動 `platformio.ini`，除非板子的三個基本設定是舊版寫的舊值。
- **FR-002**：同步 `lib_deps`、`build_flags`、`lib_ldf_mode` 時 MUST 只增刪擴充功能寫的項目，MUST 正確處理單行與多行寫法。
- **FR-003**：換板 MUST 只改板子的設定，其他保留；不同晶片專用的設定 MUST 註解保留並在換回時恢復。
- **FR-004**：沒有記錄的舊專案 MUST 依 Clarifications 判斷，不確定時保留。
- **FR-005**：內容沒變時 MUST NOT 寫檔（避免 PlatformIO 重新檢查與快取失效）。
- **FR-006**：換板與程式碼更新對同一檔案的讀寫 MUST 依序執行。
- **FR-007**：會改到程式碼的訊息 MUST 帶完整的函式庫與編譯設定；沒帶時 MUST NOT 當成「都不需要」。

## 成功標準 *(必填)*

- **SC-001**：真實 VS Code 重開編輯器後，自訂過的 `platformio.ini` 位元組相同。
- **SC-002**：上傳同步後，PlatformIO 的設定解析器讀出的 `lib_deps` 每筆都是單一函式庫，且包含使用者加的全部項目。
- **SC-003**：ESP32 → Uno → ESP32 後，使用者的設定全部還在且有效。

## Assumptions

- 舊專案第一次改到函式庫時才寫入記錄註解，會讓上傳前的套件檢查多跑一次。
- 多環境專案只管理一個環境：有記錄註解的、`default_envs` 指定的，或第一個。
- 屬發布門檻「硬體」（改到上傳流程的檔案寫入），合併前需要 Ray 實機測試。
