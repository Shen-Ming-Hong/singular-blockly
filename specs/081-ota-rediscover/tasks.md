# Tasks：CyberBrick 換網路後，Wi-Fi 上傳自動找回板子

**輸入**：[spec.md](./spec.md)、[plan.md](./plan.md)

## Phase 1：區網探測器（US1）

- [x] T001 [US1] 新增 `src/test/services/cyberbrickOtaLanDiscovery.test.ts`：網段計算（/24、比 /24 小的網段、多介面去重、排除自己與 internal／公網）、`isOnLocalSubnet`。
- [x] T002 [US1] 同檔：兩階段探測（第一階段沒有 `Authorization`、只有 401 `{"error":"auth"}` 成為候選、最多 3 個帶 token 確認、裝置 ID 不符不採用、整體逾時回傳 not-found）。
- [x] T003 [US1] 新增 `src/services/cyberbrickOtaLanDiscovery.ts` 讓 T001、T002 通過；日誌只記網段數、候選數與結果，不記 token（FR-010）。

## Phase 2：上傳器整合（US1、US3）

- [x] T004 [US1] `src/test/services/cyberbrickOtaUploader.test.ts`：舊 IP EHOSTDOWN → 探測找到新 IP → 上傳到新 IP，設定的 `lastKnownIp` 更新。
- [x] T005 [US1] 同檔：舊 IP 回 401（被別台佔走）→ 找到自己的板子；舊 IP 不在本機網段 → 不做短暫等待直接探測。
- [x] T006 [US3] 同檔：找不到 → 錯誤碼不變，下一步包含 USB 提示；`checkReadiness()` 不呼叫探測器。
- [x] T007 [US1] 修改 `src/services/cyberbrickOtaUploader.ts` 與 `cyberbrickUploadErrors.ts`（如需）讓 T004–T006 通過，既有測試不變。

## Phase 3：USB 上傳順便記住 IP（US2）

- [x] T008 [US2] `src/test/services/micropythonUploaderCyberBrickHelpers.test.ts`：檢查腳本 JSON 解析、舊格式退回、回呼只在 ota＋兩值非空時觸發、腳本不含 `connect(`／`active(`。
- [x] T009 [US2] 修改 `src/services/micropythonUploader.ts` 讓 T008 通過。
- [x] T010 [US2] `messageHandler` 測試：只在裝置 ID 相符時更新 `lastKnownIp`，結果訊息不含觀察值。
- [x] T011 [US2] 修改 `src/webview/messageHandler.ts`：注入區網探測器給 OTA 上傳器、設定 USB 回呼。

## Phase 4：收尾

- [x] T012 更新 `docs/specifications/03-hardware-support/cyberbrick-micropython.md` 的 OTA 位址說明。
- [x] T013 `npm run compile`、`npm run lint`、型別檢查、相關測試全過；記錄於 PR。
- [x] T014 #308 合併後同步 master，依 `tla-models.md` 確認 TLA+ 模型是否需要更新。
- [x] T015 Ray 實機測試（SC-004）：2026-11-30 家裡 Wi-Fi → 手機熱點 → 關掉熱點回到家裡，拔 USB 後 Wi-Fi 上傳成功（修正 T033 後）。

## Phase 5：第二步（mDNS 名稱、記住多組 Wi-Fi）

- [x] T016 [US4] `src/test/services/cyberbrickOtaAgentWifi.test.ts` 與 `src/test/fixtures/cyberbrickOtaAgentWifiHarness.py`：用 CPython 跑 agent `C()`（範圍內優先、最近設定優先、掃描失敗依序、舊設定相容、主機名稱），以及 Wi-Fi 設定的網路合併腳本。
- [x] T017 [US4] `cyberbrickOtaAgentSource.ts` `C()` 支援 `NETS` 與掃描；`micropythonUploader.ts` 設定腳本保留舊網路（`buildCyberBrickRememberedNetworksScript`）；agent 目標版本 1.7.0。
- [x] T018 [US5] `cyberbrickMdnsHostname()`；agent 與設定腳本連線前設定主機名稱；`CyberBrickOtaLanDiscovery` 先查 `.local` 再掃描，附測試。
- [x] T019 文件：`docs/specifications/03-hardware-support/cyberbrick-micropython.md` 補第二步與 agent 版本。
- [x] T020 Ray 實機測試（SC-006、SC-007）：2026-11-30 板子記住熱點與家裡兩組 Wi-Fi，熱點關掉後重開機自動連回家裡；`cyberbrick-8197d519.local` 在 Mac 上解析得到。

## Phase 6：設定對話框不超出視窗（Ray 2026-11-30 選 B）

- [x] T021 [US6] `media/css/blocklyEdit.css`：CyberBrick 設定對話框垂直置中、最高等於可視高度減 16px 邊距，只有內容區捲動；新增表單展開時隱藏「我的 CyberBrick」與進階設定（專注畫面）。
- [x] T022 [US6] `media/html/blocklyEdit.html`、`media/js/blocklyEdit.js`：專注畫面加「← My CyberBricks」返回連結與表單標題（沿用既有 i18n key）；展開後焦點移到返回連結，返回後焦點回到開關。
- [x] T023 [US6] 雲端截圖驗證：淺色／深色 1280×800、900×700、900×520，斷言對話框不超出視窗、焦點移動正確。
- [x] T024 Ray 確認外觀（新 UI 發布門檻）：Ray 2026-11-30 看過截圖與本機 F5 後回覆 OK。
- [x] T025 [US6] 展開圖示改版（Ray 2026-11-30 選 C）：「新增」改成「＋」按鈕，進階設定用左側 16px 細線 chevron；表單下拉選單改用與工具列開發板選單相同的細線箭頭。
- [x] T026 [US7] 第一次打開 CyberBrick 連線設定（齒輪）時顯示說明卡片（Ray 2026-11-30）：`media/js/guidedTour.js` 讓導覽卡片可以放進設定對話框，步驟為已配對清單、＋ 新增、USB 連接埠、Wi-Fi、設定按鈕；看過記在 `singularBlockly.cyberbrickConnectionTour.seen.v1`，關掉對話框也算看過；15 語系新增 12 個 `GUIDED_TOUR_CYBERBRICK_*` key。
- [x] T027 Ray 確認說明卡片外觀與文字：Ray 2026-11-30 看過截圖與本機 F5 後回覆 OK。
- [x] T028 [US7] 第一次設定時板子常在打開對話框後才插上：新增表單開著、還沒找到 CyberBrick 時每 3 秒自動重新找 USB 連接埠（背景失敗不跳通知）；找到後自動選好並掃描一次 Wi-Fi；沒找到時下拉選單顯示「請用 USB 線接上 CyberBrick…」（新 key `CYBERBRICK_USB_PORT_WAITING`）。
- [x] T029 [US7] 設定對話框標題旁加「?」按鈕，可隨時重看連線說明卡片（新 key `GUIDED_TOUR_CYBERBRICK_BUTTON`）；讀不到設定時也照樣顯示第一次的說明卡片。
- [x] T030 [US8] 設定完成後的下一步（Ray 2026-11-30 選 A）：新增表單換成完成畫面（板子名稱、記住的 Wi-Fi、是否為上傳目標、三個下一步），「完成，去上傳」關掉對話框並用說明卡片圈出上傳按鈕；成功訊息改成「拔掉 USB 後按上傳就會用 Wi-Fi 傳送」（15 語系）。
- [x] T031 Ray 確認完成畫面外觀與文字：Ray 2026-11-30 看過截圖與本機 F5 後回覆 OK。
- [x] T032 [US8] 標示目前的上傳目標板子（提案 A）：選中的卡片顯示「✓ 上傳目標」並加 `aria-current`，其他板子的按鈕改成「改傳到這台」；狀態徽章翻譯；上傳按鈕提示寫出沒接 USB 時 Wi-Fi 會傳到哪台（15 語系）。

## Phase 7：實機測試發現的接線問題與後續

- [x] T033 `src/webview/messageHandler.ts`：初始化時建立的 `CyberBrickOtaUploader` 沒帶 `lanDiscovery`，換網路後不會判斷舊 IP 已離開網段，也不跑 mDNS 與掃描。三處改走 `createCyberBrickOtaUploader()`，並補接線測試。
- [x] T034 [US9] 後續小 PR（Ray 2026-11-30 選「目前 PR 合併後另開」）：agent 1.8.0 health 回報目前 Wi-Fi 名稱與訊號，清單卡片顯示板子連在哪個 Wi-Fi；找不到板子時錯誤訊息說明板子上次所在的 Wi-Fi 並給修正方法。（電腦目前網段沒放進訊息：學生看不懂網段，改說 Wi-Fi 名稱。）
- [x] T035 [US9] USB 接著時也顯示（Ray 2026-11-30）：設定對話框停在清單畫面、偵測到 USB 板子時讀一次 Wi-Fi 狀態並重新啟動板子；USB 上傳、USB 設定 Wi-Fi 成功時也記下。只存在這台電腦的 workspaceState。
- [x] T036 Ray 實機測試（SC-009）與外觀確認：2026-12-01 Ray 在本機 F5 實測 Wi-Fi 顯示、拔插 USB 的即時狀態、斷線重連與工具列狀態膠囊，回報「目前測試OK」。
