# Agent Skills 與安全工作區整合

> 來源：specs/066-agent-skills-mcp-retirement（2026-08）；交付紀錄：[PR #121](https://github.com/Shen-Ming-Hong/singular-blockly/pull/121)。舊版外部伺服器整合已退役，不再屬於產品架構。

## 目標

Singular Blockly 對已成立的 Blockly 專案靜默建立及更新專案內 Agent Skill，讓支援的 AI 直接讀取目前工作區格式與實際 Blockly runtime 衍生的積木契約。一般使用者不需要安裝系統 Node.js、啟動外部程序或操作 Skill 檔案；任意一般資料夾只有在使用者明確同意建立 Blockly 專案後才會安裝 Skill。

## 專案內配置

```text
.agents/skills/singular-blockly/
├── SKILL.md                         # 唯一正式入口（英文）
├── managed-manifest.json            # 已安裝版本與受管理雜湊
├── project-notes.md                 # 只在缺少時建立，之後由使用者管理
└── references/
    ├── boards/<board>*.md           # 每塊板子的精簡積木表，AI 主要讀這一份
    ├── examples.md                  # 可以載入的完整範例
    ├── block-contract.json          # category 分片索引
    ├── block-contract/*.json        # runtime 衍生的公開積木 category 分片
    ├── workspace-format.md          # 完整文件修改與復原規則
    └── workspace.schema.json        # main.json 外層 schema

.claude/skills/singular-blockly/
└── SKILL.md                         # 指向正式入口的精簡相容檔
```

正式來源位於 `.agents/skills`；Claude 相容入口是一般檔案，不使用符號連結，也不複製完整契約。所有受管理的人類可讀內容固定使用英文。

## 安裝與更新

- Extension activation 與新增 workspace folder 都不安裝 Skill。開啟 Blockly 編輯器時，只有 `opened`（既有專案或明確選擇繼續）結果才檢查及安裝 Skill；既有 `blockly/` 專案不重複詢問，但仍需等 editor-open authority boundary。
- 安全詢問前只讀取既有專案 marker 與偏好；缺少 `.vscode/settings.json` 時不建立 `.vscode/`。取消、Escape 或關閉詢問不得建立或修改 `.agents/`、`.claude/`、`blockly/` 或 `.vscode/`。
- 受管理檔案由封裝 manifest 的固定相對路徑與 SHA-256 決定，installed manifest 最後提交。
- 已修改的受管理檔案先逐位元備份到 `blockly/.singular-blockly/skill-backups/<UTC timestamp>/`，再以同目錄暫存檔和原子 rename 更新。
- `project-notes.md`、自訂檔案與新 manifest 未明列的內容不會被覆寫。
- 任一步驟失敗會逆序回復；失敗只寫結構化診斷與可安全建立的英文 AI 狀態，不顯示一般通知，也不阻擋 Blockly。

## 積木契約

`scripts/generate-skill-contract.js` 在貢獻者環境載入 Blockly 英文訊息、產品積木定義、每個板型工具箱與動態 flyout，對所有公開積木建立 headless block 並執行 round-trip。產物以小型索引列出 type 到 category 分片的路由；多 category 共用積木集中於 `shared` 分片，讓代理只讀本次需要的 metadata。契約記錄：

- category 與 board membership；
- previous、next、output 與 input connection checks；
- field 類型、預設值，以及固定或動態 dropdown 選項模式；
- minimal state 與必要 extra state；
- Blockly 版本與支援 board 清單。

### 每塊板子的積木表

`scripts/generate-skill-board-sheets.js` 從同一份契約產生 `boards/<board>.md`（常用積木）、`<board>-more.md` 與 `<board>-vision.md`，每個積木寫出用途、欄位選項、數值範圍與可以直接複製的 JSON。單檔上限 18,000 bytes：免費版 Copilot 的讀檔工具超過 20,480 bytes 就不直接回傳內容，分片契約因此讀不到，要靠搜尋或另寫程式擷取。積木契約分片仍保留給執行期驗證與積木表答不了的細節。

使用 `npm run generate:project-skills` 重建契約、積木表及 manifest，使用 `npm run check:project-skills` 在 CI 驗證 tracked 資產沒有過時。

## 外部工作區驗證

```text
外部寫入 main.json
  → Extension Host 解析並配置 generation/requestId/10 秒 deadline
  → WebView disposable Blockly workspace load/save
  → 第二個 disposable workspace 再次 load/save
  → live workspace 完成相容修復並回傳最終 normalized document
  → 原子提交該 normalized main.json 與 main.json.bak
```

未知積木、板型不符、非法 field、遺失序列化連線、缺少必要 extra state、新增孤立積木、空白資料、通道中斷與逾時都不會進入正式畫面。動態 dropdown 由候選 runtime 實際選項驗證；舊版板卡 ID 與函式引用則在成功提交前正規化。原始候選保存為 `blockly/main.invalid.json` 及最近五份 UTC 歷史，`main.json` 由磁碟 `.bak` 或記憶體快照恢復；沒有恢復來源時保留原主檔，不以空白資料取代。

退回時的 AI 狀態檔除了穩定的 `code`，連接錯誤也會以 `blockType` 與 `field` 指出是哪個積木的哪個接口。

候選隔離／恢復與一般編輯器儲存共用單一交易佇列。多根工作區只綁定 primary workspace folder；切換 primary root 時關閉舊專案面板並重建監看服務，避免跨專案寫入。

### 使用者和外部程式同時修改（spec 090）

編輯器存檔前會確認磁碟上是它認得的內容；不是就不覆寫，先把這次存檔留成備份。外部內容通過驗證後，若使用者也改了程式，或外部是根據使用者修改之前的舊版本寫的，編輯器停下來讓使用者選一份，另一份留在備份（`auto_conflict_editor_*`、`auto_conflict_external_*`）。還沒選就關掉編輯器，下次打開會再問。狀態檔這時是 `conflict`，AI 不該再寫檔；使用者留下自己的版本時是 `user-kept-editor`。所有先後順序以 `specs/tla/external-edit-conflict` 檢查。

警告只顯示在地化問題類型、專案相對隔離位置與「顯示 Output 詳情」動作；日誌和 AI 狀態不得包含工作區完整內容、憑證或專案外部絕對路徑。

## 支援基準

- VS Code 最低版本以 `package.json` 的 `engines.vscode` 為準（066 交付時為 1.109，之後已隨編輯器基線提高）；
- Codex 從 `.agents/skills` 發現正式契約；
- Claude Code 從 `.claude/skills` 相容入口定位相同契約；
- Arduino、CyberBrick 與 TXT 的既有輸出分別維持 `src/main.cpp`、`src/rc_main.py`、`src/main.py`。
