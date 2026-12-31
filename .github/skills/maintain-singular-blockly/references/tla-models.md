# 隱藏狀態機與 TLA+ 模型

本專案把程式裡沒有寫明、散在欄位、旗標、時間順序裡的狀態流轉，用 TLA+ 建模，再用 TLC 窮舉所有操作順序。模型與執行腳本在 `specs/tla/`，第一次的盤點與反例見 `specs/tla/README.md`（2026-11-28，#306；修正 #307、#308）。

## 什麼改動要走這個流程

符合任一項，就先找出（或更新）隱藏狀態機，再動手：

- 同一份資料存在多個地方，需要互相同步：編輯器畫面、`blockly/main.json` 與 `.bak`、`src/` 產生的程式、`.pio` 建置產物與快取紀錄、板子上的檔案、設定與 SecretStorage、回饋服務的 D1 與 GitHub。
- 會有兩個以上的程序同時改同一筆資料：WebView 訊息（`onDidReceiveMessage` 不會等前一則處理完）、檔案監看、背景安裝、上傳、板子端代理程式、排程。
- 有逾時、重試、排程或「等一下再確認」的判斷，例如 OTA 上傳的逾時與回復、managed runtime 下載、回饋服務每分鐘的同步。
- 有「畫面顯示 A、實際結果是 B」的回報，或偶發、難以重現的錯誤。

純畫面、純計算、單一同步函式的改動不需要。

## 步驟

1. **盤點：** 寫下有哪些狀態、哪些操作會轉換狀態、誰會同時動它、出錯的後果。加到 `specs/tla/README.md` 的候選表。
2. **建模：** 新增 `specs/tla/<名稱>/`，放 `<Module>.tla`、`<Module>.cfg`（只放 CONSTANTS 和完整性質清單）、`expected.txt`、`README.md`。README 開頭用表格列出每個模型動作對應的程式位置。不變式寫成使用者聽得懂的句子（「畫面說成功，板子存的就是新程式」）；活性性質寫「最後一定會一致」。修正用 `.cfg` 的布林常數開關，讓 TLC 能證明每個修正都是必要的。
3. **只描述現況，先開規格 PR：** `expected.txt` 照實寫 `violated`。反例用白話回報 Ray：操作順序、使用者會看到什麼、空窗多長、多常見；依影響排出建議修哪幾條、哪幾條刻意不修（附理由），等 Ray 決定。
4. **修正（Ray 同意後）：** 優先選不改資料結構的修法（寫入前比對、延後寫入、暫存檔加改名）；需要 migration 先問 Ray。修完把 `expected.txt` 改成 `holds`，並把每條反例寫成自動測試；先在舊寫法上確認測試會失敗。裝置端程式可以用 CPython 執行產生出來的原始碼（例：`src/test/fixtures/cyberbrickOtaAgentHarness.py`）。照原本的上傳、硬體與發布門檻驗證。

## 怎麼跑

```bash
bash specs/tla/run-tlc.sh            # 全部模型，約 10 秒
bash specs/tla/run-tlc.sh <模型資料夾>
```

需要 Java 11 以上。腳本會下載固定版本的 TLC，並核對 SHA-256；每條性質各跑一次，結果都和 `expected.txt` 相符時結束碼才是 0。反例在 `specs/tla/<模型>/out/<性質>.txt`。要證明某個修正是必要的，把 `.cfg` 裡對應的常數改成 `FALSE` 再跑一次，應該要出現反例。

## 改到已建模的功能時

改到任一模型 README 對應表裡的檔案（目前是 Arduino 快速重新上傳的快取與 `updateCode` 寫入時機、CyberBrick OTA 的上傳與代理程式、編輯器存檔 `blockly/main.json` 的排隊與外部修改分辨），同一個 PR 要：

1. 對照新程式更新模型的動作與 README 對應表。
2. 重跑 `bash specs/tla/run-tlc.sh`，結果寫進 PR 描述的驗證段落。
3. 性質從 `holds` 變成 `violated` 時，不合併，先修好或回報 Ray。
