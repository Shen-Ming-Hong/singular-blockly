## 🐛 Bug 修復 Bug Fix

**問題描述**: <!-- 簡短描述 bug -->  
**Issue**: #  
**影響版本**: v

---

## 問題分析 Problem Analysis

### 問題現象 Symptoms

<!-- 描述使用者遇到的問題 -->

### 根本原因 Root Cause

<!-- 說明問題的根本原因 -->

### 影響範圍 Impact

- [ ] 高 - 功能完全無法使用
- [ ] 中 - 功能部分受影響
- [ ] 低 - 影響有限或有替代方案

---

## 修復方案 Solution

### 變更摘要 Changes Summary

<!-- 說明如何修復問題 -->

### 修改檔案 Modified Files

| 檔案路徑 | 變更說明 |
| -------- | -------- |
|          |          |

---

## 測試計劃 Test Plan

### 重現步驟 Steps to Reproduce (Before Fix)

1.
2.
3.

### 驗證步驟 Verification Steps (After Fix)

1.
2.
3.

### 自動化測試 Automated Tests

- [ ] `npm run lint` 通過
- [ ] `npm run compile` 成功
- [ ] `npm run test` 通過
- [ ] 已新增回歸測試 (如適用)

---

## 回歸風險 Regression Risk

<!-- 說明此修復是否可能影響其他功能 -->

- [ ] 低 - 變更範圍小，不影響其他功能
- [ ] 中 - 變更涉及共用元件，需額外測試
- [ ] 高 - 變更核心邏輯，需全面測試

**需額外測試的功能**:

-

---

## 技能回顧 Skill Retrospective

<!-- 必填，沒填不能合併。依 maintain-singular-blockly 的 references/experience-check.md 檢查後，寫「已登記：檔案、內容、證據」或「檢查過，無新增」 -->

## 檢查清單 Checklist

- [ ] Bug 已確認修復
- [ ] 無引入新的問題
- [ ] 已考慮邊界情況
- [ ] 程式碼遵循專案規範

---

**For Reviewers**:

1. 驗證修復方案正確解決問題
2. 檢查是否有回歸風險
3. 確認測試覆蓋率
