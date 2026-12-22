# 快速重新上傳（Arduino 建置快取）

> 來源：specs/077-fast-reupload、specs/078-reupload-cache-race（2026-11）；交付紀錄：[PR #303](https://github.com/Shen-Ming-Hong/singular-blockly/pull/303)、[PR #307](https://github.com/Shen-Ming-Hong/singular-blockly/pull/307)。形式化模型見 [`specs/tla/upload-build-cache`](../../../specs/tla/upload-build-cache/README.md)。

## 用途

程式沒改時再按一次上傳，跳過 `pio pkg install` 與 SCons 相依掃描，直接燒錄上次的韌體。實作在 `src/services/arduinoBuildCache.ts` 與 `src/services/arduinoUploader.ts`。

## 什麼時候可以跳過

| 步驟 | 條件 |
| --- | --- |
| 跳過 `pio pkg install` | `platformio.ini` 與執行的 Core 都和上次成功時相同，而且 ini 中的平台資料夾仍在 |
| 跳過編譯 | 上述條件，加上 `src/`、`include/`、`lib/` 每個檔案的內容雜湊相同，且上次的韌體檔大小與修改時間沒變 |

符合時以 `pio run -t nobuild -t upload` 燒錄。各平台不同：

- **AVR**：和一般上傳一樣寫入整個 `firmware.hex`。
- **ESP32**：只寫 `firmware.bin`，不寫 bootloader、分割表與 boot_app0，所以只用在上次完整燒錄過的連接埠，並比對 esptool 印出的晶片 MAC。MAC 不同或讀不到時，立刻再做一次完整上傳。
- 其他平台、多個平台或超過 500 個原始檔的專案：一律完整建置。

## 不可破壞的規則

- 不加 `PLATFORMIO_UPLOAD_FLAGS`，也不改任何建置設定或環境變數。這會改變 PlatformIO 的 `project.checksum`，整個建置資料夾會被清掉重編。
- `src/main.cpp` 內容相同時不重寫，以保留修改時間。
- 完整建置前先清掉建置記錄，編譯成功才寫回，即使之後燒錄失敗。
- 快取檔 `singular-blockly-upload-cache.json` 在建置資料夾根目錄，讀寫失敗只影響速度。改變紀錄格式或雜湊輸入時要提高 `CACHE_VERSION`。快取檔在工作區內，讀出的連接埠名稱要先驗證格式才能放進命令。

## 上傳途中改積木（078）

編輯器在上傳時不鎖定，自動存檔可能在算完指紋、編譯器讀檔之前改掉 `src/`，讓快取把韌體記成別的程式。兩道防線缺一不可：

1. 上傳期間收到的 `updateCode` 不寫入，只留最新一份，上傳結束後才寫（`messageHandler.ts` 的 `handleUpdateCode()`、`handleRequestUpload()`）。上傳開始前已在進行的寫入會先等它完成。CyberBrick 與 TXT 套用相同規則。
2. 完整建置後重算指紋，和建置前不同就不記錄（`isUnchangedSince()`），擋住在 VS Code 直接改檔的情況。

只有第 2 道不夠：程式從 A 改成 B 再改回 A 時，重算的指紋仍是 A。修改這段流程時要同步更新 TLA+ 模型並重跑 TLC。

## 已知限制

- 同一塊 ESP32 在兩次上傳之間被其他工具重刷、且這邊程式沒改時，只會寫主程式。
- 上傳中切換開發板會改寫 `platformio.ini`，沒有納入模型。

## 相關文件

- [統一上傳 UI](unified-upload-ui.md)
- [Managed Runtime 跨平台驗證](../04-quality-testing/managed-runtime-environment.md)
