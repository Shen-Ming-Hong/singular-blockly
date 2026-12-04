/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/** 積木比較與新版備份管理在 Ray 確認外觀前以實驗設定開啟，預設關閉 */
export const BLOCK_DIFF_SETTING_SECTION = 'singular-blockly';
export const BLOCK_DIFF_SETTING_KEY = 'experimental.blockDiff';

export function isBlockDiffEnabled(config: { get<T>(section: string, defaultValue: T): T }): boolean {
	return config.get<boolean>(BLOCK_DIFF_SETTING_KEY, false) === true;
}
