# 實作計畫：CyberBrick 換網路後，Wi-Fi 上傳自動找回板子

**分支**：`claude/project-thread-10bdq0` | **日期**：2026-11-29 | **規格**：[spec.md](./spec.md)

## 摘要

只改 Extension Host。新增 `src/services/cyberbrickOtaLanDiscovery.ts`：列出電腦的私有 IPv4 /24、分兩階段探測（先不帶 token 找 agent 的 401 特徵，再對最多 3 個候選帶 token 確認裝置 ID）。`CyberBrickOtaUploader` 透過建構參數注入這個探測器，只有 `upload()` 會在舊 IP 失敗時呼叫它；`checkReadiness()` 不掃描。USB 上傳既有的 OTA 設定檢查腳本改成多印裝置 ID 與 Wi-Fi IP，`MicropythonUploader` 透過回呼交給 `messageHandler`，由它在裝置 ID 相符時更新 `lastKnownIp`。

## 技術背景

- TypeScript 6.0.3、Node.js 24（最低 22.16），`os.networkInterfaces()` 的 `cidr`／`netmask`，`fetch` + `AbortSignal.timeout()` 讓逾時的探測真的釋放 socket。
- 板上 agent（`cyberbrickOtaAgentSource.ts`）`listen(1)`、單執行緒；對沒有 token 的請求回 `HTTP/1.1 401` 與 `{"error": "auth"}`（MicroPython `ujson.dumps` 格式，冒號後有空白）。比對時解析 JSON 再比 `error === 'auth'`，不比原始字串。
- 測試：Mocha + Sinon，`src/test/services/`。探測器的網路介面與 fetch 都可注入。

## 憲章檢查

- 簡單：不改 agent、不改 WebView 訊息、不改持久化格式、不新增設定。
- 結構化日誌：用 `log()`，不記 token、只記網段數與候選數。
- 測試：每條規則先寫 API 層測試，改壞要會失敗。
- 繁體中文文件：spec／plan／tasks 與註解用繁體中文。

## 設計

### 1. 區網探測器 `CyberBrickOtaLanDiscovery`

- `listScanTargets(excludeIps)`：從網路介面取 IPv4、非 internal、私有範圍（10/8、172.16/12、192.168/16）；每個介面取「介面網段 ∩ 介面 IP 所在的 /24」內的主機位址，去掉網路位址、廣播位址、電腦自己的 IP 與 `excludeIps`；多介面去重。
- `isOnLocalSubnet(ip)`：舊 IP 是否落在任何本機介面網段內，給上傳器決定要不要先做「短暫等待／樂觀上傳」。
- `find(device, token)`：
  1. 第一階段：併發 64、單次 700 ms，`GET http://ip:port/api/v1/health` 不帶任何認證標頭。只有 `status === 401` 且 JSON `error === 'auth'` 的位址列為候選。
  2. 第二階段：依位址順序對最多 3 個候選帶 token 打 health，`deviceId` 與 `protocolVersion` 都對才回傳。
  3. 整體上限 6 秒（SC-002），逾時就回傳「找不到」。
- 回傳 `{ status: 'found', ipAddress, health }`、`{ status: 'not-found', reason }`。

### 2. 上傳器整合（`cyberbrickOtaUploader.ts`）

- 新增選項 `lanDiscovery?: Pick<CyberBrickOtaLanDiscovery, 'find' | 'isOnLocalSubnet'>`；沒注入時行為與現在完全一樣（既有測試不受影響）。
- `upload()` 在 `checkReadiness()` 失敗後：
  - 可重新尋找的原因：`offline`、`timeout`、`token-rejected`、`identity-mismatch`（且有 token 與探測器）。
  - 舊 IP 在本機網段內且原因只有暫時性（`offline`／`timeout`／`agent-health-failed`）：先跑既有的短暫等待；等不到才重新尋找。
  - 舊 IP 不在本機網段內：跳過短暫等待，直接重新尋找。
  - 找到新位址：`withHealthMetadata` 更新 `lastKnownIp`、`lastSeenAt` 並寫回設定，用新位址繼續上傳。
  - 找不到：舊 IP 在本機網段內且原因只有暫時性 → 照舊樂觀上傳；否則以原錯誤碼失敗，訊息與下一步換成「已在這個網路找過」版本（FR-007）。
- 進度多一個 `connecting` 階段訊息：`Searching for CyberBrick on this network...`（FR-009）。

### 3. USB 上傳順便記住 IP

- `micropythonUploader.ts` 的 `uploadCode()` 檢查腳本改成印一行 JSON：`{"ota": true|false, "deviceId": "...", "ip": "..."}`。只讀 `cyberbrick_ota_config.DEVICE_ID` 與 `network.WLAN(STA_IF).isconnected()`／`ifconfig()`，不呼叫 `active()`、`connect()`。
- 解析失敗時退回現在的 `includes('YES')` 判斷。
- 新增建構後可設定的回呼 `onCyberBrickNetworkObserved?: (info: { deviceId: string; ipAddress: string }) => void`，只在 `ota` 為真、兩個值都非空時呼叫。
- `messageHandler.ts` 在 CyberBrick USB 上傳前設定回呼：找已配對、`deviceId` 相同的板子，`updateDeviceMetadata(deviceId, { lastKnownIp, lastSeenAt })`；不改 primary、不新增配對。值不進 `sendUploadResult`。

### 4. TLA+

`specs/tla/cyberbrick-ota-upload`（#308 加入，尚未合併）描述上傳與寫檔的原子性；本功能只改「上傳前選哪個位址」，不改寫檔、重啟與成功判定。#308 合併後依 `tla-models.md` 再確認一次模型的變數是否涵蓋位址；不涵蓋就在 PR 描述說明不需更新。

## 驗證矩陣

| 項目 | 方式 |
| --- | --- |
| 網段計算、私有範圍、排除自己 | `cyberbrickOtaLanDiscovery.test.ts` 純函式測試 |
| 第一階段不帶 token、非 agent 拿不到 token | 同上，fetch stub 檢查每個請求的標頭 |
| 候選上限 3、裝置 ID 不符不採用、整體逾時 | 同上 |
| 上傳器：舊 IP EHOSTDOWN → 新 IP 上傳成功並寫回設定 | `cyberbrickOtaUploader.test.ts` |
| 上傳器：token 被拒（IP 被別台佔走）→ 找到自己的板子 | 同上 |
| 上傳器：找不到 → 錯誤碼不變、下一步提示 USB | 同上 |
| 上傳器：沒注入探測器 → 行為不變 | 既有測試全過 |
| `checkReadiness()` 不掃描 | 同上 |
| USB 檢查腳本 JSON 解析與退回 | `micropythonUploaderCyberBrickHelpers.test.ts` |
| messageHandler 只在裝置 ID 相符時更新 IP | `messageHandler` 相關測試或新增 contract 測試 |
| 型別、lint、建置 | `npm run compile`、`npm run lint`、`tsc --noEmit` |
| 實機 | Ray：同 /24 換 IP、跨網段 + USB 上傳一次、關機時的訊息 |

## 回退方式

單一 squash commit；回退即還原。沒有持久化格式變更，舊版擴充讀得懂所有寫入的資料。

## 第二步（2026-11-29 Ray 要求一起做）

- **agent `C()`**（`cyberbrickOtaAgentSource.ts`）：先 `network.hostname('cyberbrick-' + 裝置 ID 英數字小寫末 8 碼)`；未連線時把 `(SSID, WIFI_PASSWORD)` 與設定檔的 `NETS` 合併去重，`w.scan()` 後只留範圍內的（都不在範圍內或掃描失敗就全部），依序 `connect`、每組等 10 秒、失敗就 `disconnect` 換下一組。目標版本 1.7.0，長憑證下原始碼約 4.0 KB（上限 4.5 KB）。
- **設定腳本**（`micropythonUploader.configureCyberBrickOtaAgent`）：寫設定檔前用 `exec` 讀舊設定，合併成 `NETS`（新的第一、依 SSID 去重、最多 5 組），連線前同樣設定主機名稱。合併邏輯抽成 `buildCyberBrickRememberedNetworksScript()` 讓 CPython 測試直接執行。
- **擴充端**（`CyberBrickOtaLanDiscovery.find`）：先 `dns.lookup('<名稱>.local', { family: 4 })`，1.5 秒逾時；結果是私有 IPv4 才做兩階段確認；找不到再掃 /24。結果多一個 `via: 'mdns' | 'scan'` 供日誌。
- **TLA+**：模型只涵蓋寫檔、重試與重開機；Wi-Fi 連線順序與主機名稱不在模型內，重跑確認性質不變。
- **相容性**：舊設定檔沒有 `NETS` 時行為與 1.6.0 相同；韌體沒有 `network.hostname` 時 `try` 略過，擴充退回掃描。
