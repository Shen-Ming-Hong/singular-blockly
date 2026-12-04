/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

export const MAX_BACKUP_NAME_LENGTH = 200;
// 與 WebView 的 isValidFilename 一致，另外排除控制字元，讓備份名稱只能指向 blockly/backup 內的檔案
const UNSAFE_BACKUP_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]/;

export function isSafeBackupName(name: unknown): name is string {
	return (
		typeof name === 'string' &&
		name.trim().length > 0 &&
		name.length <= MAX_BACKUP_NAME_LENGTH &&
		name !== '.' &&
		name !== '..' &&
		!UNSAFE_BACKUP_NAME_CHARS.test(name)
	);
}
