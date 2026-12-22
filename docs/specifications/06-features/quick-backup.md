# 快速備份功能 (Ctrl+S)

> 整合自 specs/017-ctrl-s-quick-backup

## 概述

**目標**：讓使用者在積木編輯區按下 Ctrl+S 時觸發手動備份

**狀態**：✅ 完成

---

## 功能規格

### 觸發方式

| 系統    | 快捷鍵 |
| ------- | ------ |
| Windows | Ctrl+S |
| macOS   | Cmd+S  |
| Linux   | Ctrl+S |

### 備份命名格式

```
backup_YYYYMMDD_HHMMSS.json
```

範例：`backup_20260120_143052.json`

### 儲存位置

```
{workspace}/blockly/backup/backup_YYYYMMDD_HHMMSS.json
```

---

## 核心功能

實作在 `media/js/blocklyEdit.js` 的 `quickBackup`：

1. `init()` 監聽 Ctrl+S／Cmd+S 並攔截瀏覽器預設行為；輸入法組字中不觸發。
2. `performQuickSave()` 先檢查 3 秒冷卻時間（`COOLDOWN_MS`），再檢查工作區是否為空。TXT 專案只有虛擬控制器時不算空。
3. 通過後送出 `createBackup` 訊息，由 Extension Host 寫檔。

---

## Toast 通知

### 通知類型

| 狀態     | 顏色 | 訊息鍵                       | 範例                               |
| -------- | ---- | ---------------------------- | ---------------------------------- |
| 成功     | 綠色 | `BACKUP_QUICK_SAVE_SUCCESS`  | 備份已儲存：backup_20260120_143052 |
| 空工作區 | 橙色 | `BACKUP_QUICK_SAVE_EMPTY`    | 工作區為空，不需要備份             |
| 冷卻中   | 橙色 | `BACKUP_QUICK_SAVE_COOLDOWN` | 請稍候，上次備份剛完成             |

### Toast 規格

- 顯示時間：2.5 秒後自動消失
- 位置：畫面右下角
- 動畫：淡入淡出

---

## i18n 支援

上表三個訊息鍵在 15 個語系的 `media/locales/*/messages.js` 都有翻譯。

---

## 相關文件

- [Workspace 安全防護](../04-quality-testing/workspace-safety.md) - 空 Workspace 判斷邏輯
- [統一上傳 UI](unified-upload-ui.md) - Toast 通知元件共用
