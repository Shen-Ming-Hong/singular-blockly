# 實作計畫：CyberBrick Wi-Fi 上傳不再留下半截程式，也不再誤報成功

**輸入**：[spec.md](./spec.md)；反例來源 `specs/tla/cyberbrick-ota-upload/`

## 摘要

板子端代理程式改成「寫暫存檔、雜湊相符才換檔」，health 回報程式檔的雜湊；擴充功能在兩次逾時後用這個雜湊決定是否回報成功。

## 技術背景

- 裝置端：`src/services/cyberbrickOtaAgentSource.ts` 產生的 MicroPython 原始碼（目前約 3.3 KB，上限 4.5 KB），由既有的自動升級機制部署。
- 擴充功能端：`src/services/cyberbrickOtaUploader.ts`。
- 測試：Mocha；新增以 CPython 執行真實代理程式原始碼的測試（`src/test/fixtures/cyberbrickOtaAgentHarness.py`）。

## 憲章檢查

- 安全邊界：沒有新增 endpoint 或權限，health 仍需驗證 token；新增欄位只是雜湊（通過）。
- 相容性：protocol version 不變，新欄位向下相容；舊版代理程式逾時後改為回報逾時（較保守）（通過）。
- 發布門檻：影響硬體行為，Ray 實機測試通過前不合併（待 Ray）。

## 設計

1. 代理程式 `F(c,l,n,p,e)`：寫入 `p+'.part'`；`m==n and s==e` 時 `o.rename(t,p)`，失敗就 `o.remove(p)` 後再改名；否則 `o.remove(t)`。`U` 與 `M` 傳入預期雜湊。
2. 代理程式 `G(p)`：以 512 bytes 為單位讀檔算 SHA-256，讀不到回空字串；health 加上 `'appSha256':G(R)`。
3. `CYBERBRICK_OTA_AGENT_TARGET_VERSION` 改為 `1.6.0`。
4. `tryRecoverFromUploadTimeout(..., contentSha256)`：`health.appSha256` 與送出的雜湊相同（不分大小寫）才回報成功。
5. TLA+：`AtomicWrite`、`VerifyOnRecover` 兩個常數，修正後都為 `TRUE`。

## 驗證

- `bash specs/tla/run-tlc.sh cyberbrick-ota-upload`；兩個常數任一設為 `FALSE` 時要出現反例。
- 單元測試：`cyberbrickOtaAgentWrites.test.ts`、`cyberbrickOtaUploader.test.ts`、`micropythonUploaderCyberBrickHelpers.test.ts`；新測試在舊程式上先確認會失敗。
- 完整 `test:unit:ci`、型別檢查、ESLint、`npm run compile`。
- Ray 實機測試（SC-003）。

## 回退

單一 commit。若要回退，同一個 PR 要把目標版本改回 1.5.9；已升到 1.6.0 的裝置不會降級，新的 health 欄位對舊擴充功能沒有影響。
