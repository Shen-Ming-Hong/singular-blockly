# 專案安全防護規格

> 整合自 specs/010-project-safety-guard

## 概述

**目標**：防止使用者在非 Blockly 專案中誤觸擴展按鈕，避免破壞現有專案的檔案結構

**狀態**：✅ 完成

---

## 問題描述

使用者在其他專案（Node.js、Python、Java 等）中不小心按到 Singular Blockly 的按鈕，會：

1. 開啟 Blockly 編輯器
2. 建立 `blockly/` 資料夾
3. 生成 `main.json`、`src/main.cpp`、`platformio.ini` 等檔案
4. 破壞原有專案結構

---

## 三層防護機制

### P1 - 偵測與警告（核心功能）

**觸發條件**：工作區不存在 `blockly/` 資料夾

**對話框內容**：

```
這個專案還沒有 Blockly 積木。
如果繼續，會在這裡建立 blockly 資料夾和檔案。
要繼續嗎？

[繼續] [取消] [不再提醒]
```

**行為**：

-   「繼續」：建立 Blockly 結構並開啟編輯器
-   「取消」：完全中止，不做任何變更
-   「不再提醒」：儲存偏好並繼續

### P2 - 智慧專案識別

**偵測規則**：

| 專案類型    | 識別檔案                                         |
| ----------- | ------------------------------------------------ |
| Node.js     | `package.json`                                   |
| Python      | `requirements.txt`, `setup.py`, `pyproject.toml` |
| Java Maven  | `pom.xml`                                        |
| Java Gradle | `build.gradle`                                   |
| .NET        | `*.csproj`, `*.sln`                              |
| Go          | `go.mod`                                         |

**警告訊息增強**：

```
偵測到 Node.js 專案。
這個專案還沒有 Blockly 積木...
```

### P3 - 使用者偏好記憶

**儲存位置**：`.vscode/settings.json`（工作區級別）

```json
{
	"singularBlockly.safetyGuard.suppressWarning": true
}
```

**特性**：

-   工作區級別，不跨專案
-   重置方式：刪除設定或設為 `false`

---

## 實作細節

- `src/services/workspaceValidator.ts`：`validateWorkspace()` 檢查 `blockly/` 資料夾、專案類型與「不再提醒」偏好；`showSafetyWarning()` 顯示強制回應對話框，文字由 `localeService` 依語系載入。
- `src/services/projectTypeDetector.ts`：依檔名規則判斷專案類型。
- `WebViewManager.createAndShowWebView()` 決定是否開啟編輯器，並合併同時發生的開啟動作。取消時不建立任何檔案。寫入授權的完整規則見[架構文件](../01-architecture/architecture.md)的「編輯器開啟與 Workspace 寫入授權」。
- 沒有開啟資料夾時只提示先開啟資料夾；multi-root 工作區以第一個資料夾為準。

---

## 驗收標準

1. ✅ 非 Blockly 專案 100% 顯示警告
2. ✅ 現有 Blockly 專案 0 延遲開啟
3. ✅ 正確識別 5+ 種專案類型
4. ✅ 偏好設定 100% 持久化成功
5. ✅ 對話框響應時間 < 100ms

---

## 相關文件

-   實作：`src/services/workspaceValidator.ts`
-   設定：`package.json` 中的 `configuration` 區段
