# Tasks：087 已記住的 Wi-Fi 清單（第一階段）

- [x] T001 ESP32 設定韌體：`hello`／`provision` 回 `nets`；`provision` 合併、`replace`、滿額回 `full`
- [x] T002 ESP32 執行碼：health 回 `nets`；runtime 1.1.0；協定文件更新
- [x] T003 ESP32 TS：型別 `knownNetworks`、設定保存、provision 帶 `deviceId`／`replaceSsid`、health 記錄清單、panel state
- [x] T004 CyberBrick：設定檢查腳本與解析加 `nets`、health 與 agent 1.8.2、Wi-Fi 狀態保存清單
- [x] T005 CyberBrick：佈署前讀清單與身分、`replace` 與滿額檢查
- [x] T006 WebView：共用清單揭露區、ESP32 新增 Wi-Fi／新增板子、CyberBrick 新增 Wi-Fi、存滿單選、窄視窗
- [x] T007 15 語系
- [x] T008 測試、ci:static、建置、PlatformIO 編譯、雲端截圖
- [x] T010 「新增 Wi-Fi」畫面在寬視窗改左右兩欄（Ray 2026-12-23）
- [x] T011 FR-007a：新增後優先連新網路、結果說明有沒有連上
- [x] T012 FR-013：接 USB 時從清單選要改連哪一個，不用重打密碼（ESP32、Super Mini、CyberBrick）
- [x] T013 FR-014：ESP32／Super Mini 點狀態膠囊直接開設定
- [x] T014 FR-015：設定程式的編譯與寫入分開顯示，更新後增量編譯
- [x] T015 FR-016：CyberBrick 設定失敗時保留原有 Wi-Fi 與程式
- [ ] T009 Ray 實機測試（ESP32、CyberBrick）
