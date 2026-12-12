/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const LOCALES = ['en', 'zh-hant', 'ja', 'ko', 'de', 'fr', 'es', 'it', 'pt-br', 'ru', 'pl', 'cs', 'hu', 'bg', 'tr'];
const NON_ENGLISH_LOCALES = LOCALES.filter(locale => locale !== 'en');
const REQUIRED_PROJECT_ARIA_KEYS = ['BLOCKLY_ARIA_CONFIGURATION_ICON', 'BLOCKLY_ARIA_LOCKED_ICON'];
const KNOWN_EMPTY_MESSAGE_KEYS = new Set([
	'PROCEDURES_DEFNORETURN_TITLE',
	'PROCEDURES_DEFNORETURN_DO',
	'PROCEDURES_DEFRETURN_DO',
	'CONTROLS_IF_ELSE_TITLE_ELSE',
	'HUSKYLENS_BLOCK_INFO_TYPE',
	'HUSKYLENS_ARROW_INFO_TYPE',
	'PIXETTO_ROAD_CENTER_X',
	'HUSKYLENS_REQUEST_BLOCKS_ID_SUFFIX',
	'HUSKYLENS_COUNT_BLOCKS_ID_SUFFIX',
	'HUSKYLENS_GET_BLOCK_ID_INDEX_SUFFIX',
]);

function messageFile(locale, root = PROJECT_ROOT) {
	return path.join(root, 'media', 'locales', locale, 'messages.js');
}

// VS Code 用 `zh-tw` 當繁體中文的顯示語言代碼，只認 package.nls.zh-tw.json；
// 叫 zh-hant 的檔案在繁中 VS Code 不會載入，命令名稱會變成英文。
const PACKAGE_NLS_LOCALE = { 'zh-hant': 'zh-tw' };

function packageNlsFile(locale, root = PROJECT_ROOT) {
	if (locale === 'en') {return path.join(root, 'package.nls.json');}
	return path.join(root, `package.nls.${PACKAGE_NLS_LOCALE[locale] ?? locale}.json`);
}

module.exports = {
	KNOWN_EMPTY_MESSAGE_KEYS,
	LOCALES,
	NON_ENGLISH_LOCALES,
	PROJECT_ROOT,
	REQUIRED_PROJECT_ARIA_KEYS,
	messageFile,
	packageNlsFile,
};
