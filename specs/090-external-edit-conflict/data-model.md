# 資料模型：090

- **程式部分（parts）**：`Map<鍵, 內容>`。每塊積木一筆（類型、欄位、extraState、啟用狀態、接在誰的哪個位置、影子值），另有變數、開發板、積木包、TXT 控制項。不含座標、縮放、收合。
- **修改紀錄（edits）**：編輯器每次存檔改掉的部分與舊值，加上時間。保留 5 分鐘；載入外部內容後清空。剛開啟時不知道之前改過什麼，第一次載入外部內容前也留備份。
- **待判斷的存檔（held）**：因為磁碟內容不是編輯器已知的內容而沒寫的最新一筆，同時寫進備份。
- **衝突（conflict）**：`id`、我的版本、外部版本（原始位元組）、兩個備份名稱、畫面目前顯示哪一份、兩邊各改了幾塊。
- **衝突記號**：`blockly/.singular-blockly/workspace-conflict.json`，`{ schemaVersion: 1, editorBackup, externalBackup? }`。讀取時備份名稱要通過 `isSafeBackupName` 與固定前綴檢查。
- **備份名稱**：`auto_conflict_editor_<時間>`（我的版本）、`auto_conflict_external_<時間>`（外部版本）。

狀態：一致 → 有 held → 驗證外部內容 →（不衝突：載入或存檔）或（衝突：等待選擇）→ 一致。
