# Workspace 安全防護機制

> 整合自 specs/018-fix-preview-board-config、specs/019-empty-workspace-guard、specs/025-fix-drag-reload-crash、specs/068-main-block-disable-guard、specs/069-cyberbrick-editing-stability

## 概述

**目標**：防止使用者資料遺失，包含空 Workspace 防護、拖曳期間競態條件修復、覆寫前備份

**狀態**：✅ 完成

---

## 問題背景

### 問題 1：方塊拖曳時意外消失

用戶在拖曳方塊過程中，有時會發生所有方塊突然消失的情況。滑鼠放開後畫面上的方塊沒有被釋放，整個程式碼都不見了。

**根本原因**：Blockly 序列化在拖曳期間返回空狀態，系統直接將空狀態寫入 `main.json`。

### 問題 2：FileWatcher 競態條件

FileWatcher 在拖曳期間觸發 `loadWorkspace` 導致積木消失與 UI 鎖定。

**根本原因**：外部檔案變更觸發重新載入，與使用者操作產生競態條件。

### 問題 3：預覽模式開發板配置錯誤

ESP32 備份檔案在預覽模式下顯示 Arduino 腳位資訊。

**根本原因**：預覽模式未正確讀取備份檔案中的 board 設定。

---

## 三層防護機制

| 層 | 位置 | 行為 |
| --- | --- | --- |
| 1. WebView 不送空狀態 | `media/js/blocklyEdit.js` | 拖曳中或工作區為空時不送出 `saveWorkspace` |
| 2. Extension Host 拒絕空狀態 | `src/webview/messageHandler.ts` 的 `handleSaveWorkspace()` | 沒有積木、也沒有 TXT 虛擬控制器時拒絕並記錄 `Rejected empty workspace save request`；只有 `forceSave` 可略過 |
| 3. 主檔與備份一起提交 | `src/services/workspaceCandidateService.ts` 的 `recordValidDocument()` | 編輯器產生的有效文件同時原子寫入 `blockly/main.json` 與 `blockly/main.json.bak`；任一步失敗就還原 |

## 外部修改與拖曳

`WorkspaceCandidateService` 是 `blockly/main.json` 唯一的 watcher。外部修改先當成候選，經真實 Blockly 載入驗證後才正式載入；失敗時隔離候選並還原最後有效版本（細節見 [Agent Skills](../06-features/agent-skills.md)）。候選抵達時若使用者正在拖曳，WebView 會把載入延到拖曳結束，不會清掉手上的積木，也不需要暫停 watcher。

## 內部存檔不當成外部修改（069）

> 來源：specs/069-cyberbrick-editing-stability（2026-08）；交付紀錄：[PR #135](https://github.com/Shen-Ming-Hong/singular-blockly/pull/135)

同一次存檔可能觸發多個檔案事件。若只忽略第一個，後續事件會把自己的存檔當成外部修改而重新載入，造成畫面跳回舊狀態。因此服務持續記住「預期的主檔狀態」：檔案存在且內容雜湊為某值，或檔案不存在。

- 儲存、候選提交、復原、內部刪除與初始化都會更新預期狀態；磁碟內容與它相符的事件一律忽略，次數不限。
- 內容確實不同時才啟動候選驗證。較舊的世代不得覆寫較新的版本。
- 新增任何會寫 `main.json` 的內部路徑時，要經過這個服務或同步更新預期狀態，否則會被當成外部修改。

## 主程式積木不可停用（068）

> 來源：specs/068-main-block-disable-guard（2026-08）；交付紀錄：[PR #134](https://github.com/Shen-Ming-Hong/singular-blockly/pull/134)

`arduino_setup_loop`、`micropython_main` 與 `txt_setup` 停用後，產生的程式會失去必要骨架，所以這三種積木永遠保持啟用。實作在 `media/js/blocklyRuntime.js`：

- `installRequiredMainBlockDisableGuard()` 包裝 Blockly 的 `blockDisable` 右鍵選單，對這三種積木隱藏「停用」，可重複呼叫。其他積木（包含 `txt_process`）照常可停用。
- `repairRequiredMainBlockDisabledReasons()` 移除實際列舉到的每一個停用原因，不寫死原因名稱；修復時關閉 Blockly 事件，不產生額外的復原步驟。
- 載入時真的修復過，WebView 才在載入結果帶 `mainBlockStateRepaired: true`。Host 只在主檔位元組仍等於載入來源時，才把修復後的文件以單一交易寫回主檔與備份；來源已變就放棄。沒有修復時不重寫主檔，只更新備份。
- 不提供設定、通知或翻譯字串，也不會自動補上缺少的主程式積木。

## 預覽模式的開發板設定

預覽備份時以備份檔案自己的 `board` 設定顯示積木與腳位，不使用目前專案的設定。

---

## 相關文件

- [快速備份功能](../06-features/quick-backup.md) - Ctrl+S 備份
- [測試覆蓋率](test-coverage.md) - 相關測試案例
