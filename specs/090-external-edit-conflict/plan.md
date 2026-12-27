# 實作計畫：090 外部修改衝突

**規格**：[spec.md](spec.md)　**研究**：[research.md](research.md)　**訊息**：[contracts/messages.md](contracts/messages.md)

## 技術脈絡

TypeScript（Extension Host）＋瀏覽器 JavaScript（WebView），不新增依賴、設定或指令。疊在 PR 432 上。

Constitution：純函式（VIII）放在 `workspaceParts.ts`；最少需要的功能（III），不做自動合併；測試（VII）；繁中文件（IX）。無違反。

## 做法

1. `src/services/workspaceParts.ts`（新，純函式）：`collectParts`、`sameParts`、`countChangedBlocks`、`WorkspaceEditHistory`（判斷外部內容是否根據舊版本）。
2. `src/services/workspaceConflictStore.ts`（新）：兩份備份與衝突記號的讀寫。
3. `src/services/workspaceCandidateService.ts`：
   - `commitValidDocument` 寫入前比對磁碟內容；不是已知內容就改成 held。`FileService.writeFileAtomic` 加「改名前最後檢查」。
   - 外部內容通過驗證後，在同一個交易裡判斷：存我的、載入外部、或開始衝突。
   - `resolveConflict`、關閉後由記號恢復、拖曳時延後。
4. `src/webview/messageHandler.ts`：存檔回覆、還原備份登記為內部寫入。`webviewManager.ts`：轉送新訊息、開比較頁。
5. `media/js/workspaceConflict.js`（新）：對話框與「已寫進磁碟的內容」追蹤；`blocklyEdit.js` 只接線。
6. `blockDiffController.ts`、`blocklyCompare.js`：衝突模式的兩個按鈕。
7. 備份管理的名稱、15 語系、產品 Skill、README、CHANGELOG。
8. TLA+ 模型 `specs/tla/external-edit-conflict/`，並更新 432 的 `workspace-save-queue`。

## 安全

- 訊息只帶衝突 id 與固定的選項，不收路徑。記號檔在使用者專案裡，視為不可信：備份名稱要符合固定前綴，內容照既有的文件檢查與積木包驗證。
- 狀態訊息不放積木內容。

## 驗證

單元（判斷規則、服務狀態機、訊息約定）、TLA+、真實 VS Code 跑 A～D 與 AI 接著改的情況，亮色、深色、900 px 截圖。沒有碰上傳與硬體。

## 回退

單一 PR，revert 即回到原行為；多出的備份是一般備份檔，記號檔舊版會忽略。
