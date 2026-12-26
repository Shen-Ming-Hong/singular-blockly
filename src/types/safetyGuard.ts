/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 專案安全防護機制 - TypeScript 型別定義
 *
 * Feature: 010-project-safety-guard
 * Purpose: 定義功能的 TypeScript 介面、類型別名與常數
 */

import * as path from 'path';

// ============================================================================
// Core Data Types
// ============================================================================

/**
 * 工作區驗證結果
 */
export interface WorkspaceValidationResult {
	/** 是否為 Blockly 專案(有 blockly/ 資料夾) */
	isBlocklyProject: boolean;

	/** 偵測到的專案類型(僅在非 Blockly 專案時有值) */
	projectType?: string;

	/** 是否應顯示警告對話框 */
	shouldShowWarning: boolean;

	/** 使用者是否已設定不再顯示警告 */
	suppressWarning: boolean;

	/** 工作區根路徑(絕對路徑) */
	workspacePath: string;
}

/**
 * 專案類型識別規則
 */
export interface ProjectTypeRule {
	/** 專案類型名稱(顯示用,如 'Node.js', 'Python') */
	type: string;

	/** 識別檔案名稱陣列(OR 邏輯,任一檔案存在即符合) */
	files: string[];

	/** 優先級(數字越小優先級越高,用於排序) */
	priority: number;
}

/**
 * 使用者對安全警告對話框的回應
 */
export type SafetyGuardDialogResult =
	| 'continue' // 使用者點擊「繼續」
	| 'cancel' // 使用者點擊「取消」或關閉對話框
	| 'suppress'; // 使用者點擊「不再提醒」

// ============================================================================
// Constants
// ============================================================================

/**
 * 專案類型識別規則清單
 *
 * 規則說明:
 * - 按 priority 由小到大排序檢查
 * - files 陣列為 OR 邏輯(任一檔案存在即符合)
 * - 支援萬用字元(如 *.csproj)
 */
export const PROJECT_TYPE_RULES: readonly ProjectTypeRule[] = [
	{
		type: 'Node.js',
		files: ['package.json'],
		priority: 1,
	},
	{
		type: 'Python',
		files: ['requirements.txt', 'setup.py', 'pyproject.toml'],
		priority: 2,
	},
	{
		type: 'Java Maven',
		files: ['pom.xml'],
		priority: 3,
	},
	{
		type: 'Java Gradle',
		files: ['build.gradle', 'build.gradle.kts'],
		priority: 4,
	},
	{
		type: '.NET',
		files: ['*.csproj', '*.sln'],
		priority: 5,
	},
	{
		type: 'Go',
		files: ['go.mod'],
		priority: 6,
	},
];

/**
 * VSCode 設定鍵名
 */
export const SETTING_KEY = 'singularBlockly.safetyGuard.suppressWarning';

/**
 * Blockly 專案識別資料夾名稱
 */
export const BLOCKLY_FOLDER_NAME = 'blockly';

// ============================================================================
// Message Keys (i18n)
// ============================================================================

/**
 * 國際化訊息鍵名清單
 *
 * 需在 media/locales/{lang}/messages.js 中定義對應訊息
 */
export const MESSAGE_KEYS = {
	/** 警告對話框內容(無專案類型) */
	SAFETY_WARNING_BODY_NO_TYPE: 'SAFETY_WARNING_BODY_NO_TYPE',

	/** 警告對話框內容(有專案類型) */
	SAFETY_WARNING_BODY_WITH_TYPE: 'SAFETY_WARNING_BODY_WITH_TYPE',

	/** 「繼續」按鈕文字 */
	BUTTON_CONTINUE: 'BUTTON_CONTINUE',

	/** 「取消」按鈕文字 */
	BUTTON_CANCEL: 'BUTTON_CANCEL',

	/** 「不再提醒」按鈕文字 */
	BUTTON_SUPPRESS: 'BUTTON_SUPPRESS',
} as const;

// ============================================================================
// Validation Helpers
// ============================================================================

/**
 * 驗證工作區路徑是否有效
 *
 * @param workspacePath - 待驗證的路徑
 * @returns 有效返回 true,無效返回 false
 *
 * @example
 * if (!isValidWorkspacePath(path)) {
 *   throw new Error('工作區路徑無效');
 * }
 */
export function isValidWorkspacePath(workspacePath: string): boolean {
	return (
		typeof workspacePath === 'string' &&
		workspacePath.length > 0 &&
		// 檢查是否為絕對路徑 (支援 Windows, Linux, macOS, UNC 路徑)
		path.isAbsolute(workspacePath)
	);
}
