# Implementation Plan: 奇點學院 AI 灰字提示

**Branch**: `claude/project-thread-f88fjq` | **Date**: 2026-11-29 | **Spec**: [spec.md](spec.md)

## Summary

在 Extension Host 新增隔離模組 `src/services/academyAi/`：PKCE 瀏覽器登入、SecretStorage 保存通行證、Python InlineCompletionItemProvider、狀態列與選單。功能預設關閉，關閉時完全不啟動。平台端（通行證、補全代理、限流、預算、撤銷）由 singular-academy 實作，本專案只接 v0.1 介面。

## Technical Context

**Language/Version**: TypeScript 6.0.3（strict），Node.js 24.20.0（最低 22.16.0）
**Primary Dependencies**: VS Code API `^1.126.0`（`InlineCompletionItemProvider`、`registerUriHandler`、`SecretStorage`、`StatusBarItem`、`env.openExternal`、`env.uriScheme`）；Node `crypto`；沿用 `createManagedRuntimeFetch` 以支援 `http.proxy`
**Storage**: `context.secrets` 單一 key `singular-blockly.academyAi.session`
**Testing**: Mocha + Sinon（`@vscode/test-electron`），本機 `http.createServer` mock 平台；Playwright 驅動真實 VS Code 截圖狀態列與灰字
**Target Platform**: VS Code 桌面版（含 Insiders、VSCodium）
**Constraints**: 300 ms 防抖、單一進行中請求、8 秒逾時、prefix 6000／suffix 2000 UTF-16 code units
**Scale/Scope**: 5 個新原始檔、4 個測試檔、15 語系 × 22 個執行期字串與 4 個 nls 字串

## Constitution Check

- Extension Host／WebView 分離：本功能完全在 Extension Host，不碰 WebView。✅
- `log()`、不使用 `console.log`；log 只記狀態碼與錯誤碼。✅
- 不經 `FileService`：不讀寫檔案。✅
- 安全邊界：新增外部網路與認證；以固定 HTTPS origin、PKCE、state 一次性、SecretStorage、不記錄內容處理。✅
- i18n：15 語系並跑 `validate:i18n`。✅

## Architecture

| 檔案 | 責任 |
| --- | --- |
| `academyAiProtocol.ts` | 常數、PKCE、redirect_uri、connect URL、截斷、觸發條件、錯誤分類、台灣時間隔天 00:00 |
| `academyAiClient.ts` | `exchangeToken`、`suggest`、`revoke`；解析 `{error:{code,message,reset_at}}` 與 `Retry-After` |
| `academyAiAuth.ts` | 待完成登入、URI 回呼核對、SecretStorage 讀寫、到期判斷 |
| `academyAiInlineProvider.ts` | 防抖、取消、觸發條件、呼叫 client、回報錯誤 |
| `academyAiController.ts` | 設定監聽、狀態列、選單、命令、URI handler、錯誤後的 gate 狀態 |

`extension.ts` 只建立 controller 並加入 `context.subscriptions`。`package.json` 新增設定、3 個命令（`signIn`、`signOut`、`showMenu`）與 `onUri` activation event。

## 錯誤對應

| HTTP／code | 動作 |
| --- | --- |
| 401 任一 | 清 session，狀態未登入，提示一次 |
| 403 `PYTHON_SUGGEST_NOT_ALLOWED` | 本次工作階段停止，狀態未開放 |
| 426 `VSCODE_CLIENT_UNSUPPORTED` | 本次工作階段停止，狀態請更新，提示一次 |
| 429 `PYTHON_SUGGEST_RATE_LIMIT`（或其他 429） | 暫停 `Retry-After` 秒（預設 60，上限 3600） |
| 429 `PYTHON_SUGGEST_BUDGET`／`DAILY_LIMIT` | 到 `reset_at`（預設台灣隔天 00:00，上限 32 天） |
| 400 `VSCODE_AUTH_INVALID`（token 交換） | 登入失敗訊息 |
| 503、413、其他、網路、逾時 | 略過 |

## 驗證矩陣

| 層級 | 項目 |
| --- | --- |
| 型別／lint | `tsc --noEmit`、`npm run lint` |
| 單元 | protocol、client（mock fetch）、auth（記憶體 SecretStorage）、provider（假文件與時間）、controller（設定開關、錯誤狀態） |
| API 層 | 本機 HTTP mock 平台走完整登入 → 補全 → 登出 |
| i18n | `npm run validate:i18n`、`npm run test:i18n` |
| 建置 | `npm run compile` |
| 畫面 | 真實 VS Code：狀態列各狀態（亮／暗、繁中／英文）、`.py` 灰字出現 |

## 回退

功能預設關閉；revert 單一 squash commit 即可，沒有資料或設定格式遷移（SecretStorage key 留著無害）。
