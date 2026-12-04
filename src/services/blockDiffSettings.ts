/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/** 積木比較與新版備份管理：Ray 於 2026-12-04 確認後預設開啟，可在設定關閉回到舊版 */
export const BLOCK_DIFF_SETTING_SECTION = 'singular-blockly';
export const BLOCK_DIFF_SETTING_KEY = 'experimental.blockDiff';

export function isBlockDiffEnabled(config: { get<T>(section: string, defaultValue: T): T }): boolean {
	return config.get<boolean>(BLOCK_DIFF_SETTING_KEY, true) !== false;
}
