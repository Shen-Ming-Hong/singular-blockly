/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

// 共用確認對話框（issue #331）：webview 內需要使用者確認的地方都走 showConfirmDialog，
// 按鈕寫出動作、破壞性動作預設聚焦在取消；切換開發板清空後要補一個主程式積木。

const mediaRoot = path.join(__dirname, '..', '..', '..', 'media');
const read = (...parts: string[]) => fs.readFileSync(path.join(mediaRoot, ...parts), 'utf8');

function callsOf(script: string, name: string): string[] {
	const calls: string[] = [];
	let index = script.indexOf(`${name}({`);
	while (index >= 0) {
		const end = script.indexOf('});', index);
		calls.push(script.slice(index, end));
		index = script.indexOf(`${name}({`, end);
	}
	return calls;
}

suite('Shared confirm dialog contract', () => {
	test('the dialog is a labelled native <dialog> with action and cancel buttons', () => {
		const html = read('html', 'blocklyEdit.html');
		assert.match(html, /<dialog id="confirmDialog"[^>]*role="alertdialog"[^>]*aria-labelledby="confirmDialogTitle"[^>]*aria-describedby="confirmDialogMessage"/);
		for (const id of ['confirmDialogTitle', 'confirmDialogMessage', 'confirmDialogDetail', 'confirmDialogConfirm', 'confirmDialogCancel']) {
			assert.ok(html.includes(`id="${id}"`), `${id} missing`);
		}
	});

	test('destructive confirmations focus Cancel and Esc resolves as cancel', () => {
		const script = read('js', 'blocklyEdit.js');
		const body = script.slice(script.indexOf('function showConfirmDialog('), script.indexOf('function dropTrailingQuestion('));
		assert.ok(body.length > 0, 'showConfirmDialog not found');
		assert.match(body, /dialog\.showModal\(\)/);
		assert.match(body, /\(options\.destructive \? cancelBtn : confirmBtn\)\.focus\(\)/);
		assert.match(body, /dialog\.addEventListener\('cancel', onCancel\)/);
		assert.match(body, /opener\.focus/);
	});

	test('every caller names its action and destructive ones say so', () => {
		const scripts = [read('js', 'blocklyEdit.js'), read('js', 'blockDesigner.js')];
		const calls = scripts.flatMap(script => callsOf(script, 'showConfirmDialog'));
		assert.ok(calls.length >= 7, `expected at least 7 callers, found ${calls.length}`);
		for (const call of calls) {
			assert.match(call, /confirmLabel:/, `caller without an action label: ${call.slice(0, 120)}`);
			assert.match(call, /destructive: true/, `caller without destructive flag: ${call.slice(0, 120)}`);
		}
		assert.ok(!scripts.some(script => script.includes('showAsyncConfirm')), 'old showAsyncConfirm is still used');
	});

	test('backup delete and restore confirm in the page before asking the extension', () => {
		const script = read('js', 'blocklyEdit.js');
		for (const [method, command] of [['deleteBackup', "command: 'deleteBackup'"], ['restoreBackup', "command: 'restoreBackup'"]]) {
			const start = script.indexOf(`${method}: async function (backupName) {`);
			assert.ok(start >= 0, `${method} not found`);
			const body = script.slice(start, script.indexOf('\n\t},', start));
			const confirmIndex = body.indexOf('await showConfirmDialog(');
			const postIndex = body.indexOf(command);
			assert.ok(confirmIndex >= 0 && postIndex > confirmIndex, `${method} must confirm before posting`);
			assert.match(body, /if \(!confirmed\) \{\s*return;/);
			assert.match(body.slice(postIndex), /confirmed: true/);
		}
	});

	test('board switch adds the new board main block after the toolbox updates', () => {
		const script = read('js', 'blocklyEdit.js');
		const helper = script.slice(script.indexOf('const ensureMainBlockForBoard'), script.indexOf('const protectMainBlockState'));
		assert.match(helper, /getTopBlocks\(false\)\.length > 0\)/);
		assert.match(helper, /getMainBlockType\(boardId\)/);

		const toolboxIndex = script.indexOf('await updateToolboxForBoard(workspace, selectedBoard);');
		const ensureIndex = script.indexOf('ensureMainBlockForBoard(workspace, selectedBoard)');
		assert.ok(toolboxIndex >= 0 && ensureIndex > toolboxIndex, 'main block must be added after the toolbox switches boards');
		assert.ok(ensureIndex - toolboxIndex < 400, 'main block should be added right after the toolbox update');
	});

	test('a new project gets a main block only when the extension says main.json did not exist', () => {
		const script = read('js', 'blocklyEdit.js');
		const init = script.slice(script.indexOf("case 'init':"), script.indexOf("case 'languageUpdated':"));
		assert.match(init, /message\.newProject === true \? ensureMainBlockForBoard\(/);

		const handler = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'webview', 'messageHandler.ts'), 'utf8');
		assert.match(handler, /const newProject = !this\.fileService\.fileExists\(mainJsonPath\);/);
		assert.match(handler, /\.\.\.\(newProject \? \{ newProject: true \} : \{\}\)/);
	});

	test('a lone empty main block does not count as content when switching language', () => {
		const script = read('js', 'blocklyEdit.js');
		assert.match(script, /const onlyEmptyMainBlock = isOnlyEmptyMainBlock\(workspace\);/);
		assert.match(script, /\(hasBlocks && !onlyEmptyMainBlock\)/);
	});

	test('the backup list lets people tick several backups and delete them with one confirmation', () => {
		const html = read('html', 'blocklyEdit.html');
		assert.match(html, /<input type="checkbox" id="backupSelectAll">/);
		assert.match(html, /id="backupSelectedCount"[^>]*aria-live="polite"/);
		assert.match(html, /id="backupDeleteSelected"[^>]*disabled/);

		const script = read('js', 'blocklyEdit.js');
		const bulk = script.slice(script.indexOf('deleteSelectedBackups: async function'), script.indexOf('handleBackupsDeleted: function'));
		const confirmIndex = bulk.indexOf('await showConfirmDialog(');
		const postIndex = bulk.indexOf("command: 'deleteBackups'");
		assert.ok(confirmIndex >= 0 && postIndex > confirmIndex, 'bulk delete must confirm before posting');
		assert.match(bulk.slice(postIndex), /confirmed: true/);
		assert.match(script, /checkbox\.setAttribute\('aria-label'/);
		assert.match(script, /selectAll\.indeterminate = count > 0 && count < total;/);
	});

	test('Blockly, sample and block pack confirmations stay in the page', () => {
		const script = read('js', 'blocklyEdit.js');
		const install = script.slice(script.indexOf('window.blocklyRuntime.installDialogAdapter('), script.indexOf('});', script.indexOf('window.blocklyRuntime.installDialogAdapter(')));
		assert.match(install, /confirm: message =>\s*showConfirmDialog\(/);
		assert.ok(!/window\.confirm = function/.test(script), 'window.confirm must not be overridden any more');
		assert.ok(!script.includes("command: 'confirmDialog'"), 'the VS Code confirm round trip is retired');

		const sample = script.slice(script.indexOf("btn.addEventListener('click', async () => {"), script.indexOf("command: 'loadSelectedSampleRequest'"));
		assert.match(sample, /await showConfirmDialog\(/);

		const pack = script.slice(script.indexOf('async confirmThen(kind, pack, affectedBlocks, onConfirmed) {'), script.indexOf('confirmPreview() {'));
		assert.match(pack, /await showConfirmDialog\(/);
		assert.ok(!pack.includes('postMessage'), 'block pack confirmation no longer asks the extension');
	});

	test('variable names are prompted in the page with the same rules as before', () => {
		const html = read('html', 'blocklyEdit.html');
		assert.match(html, /<dialog id="promptDialog"[^>]*aria-labelledby="promptDialogMessage"/);
		assert.match(html, /<form method="dialog" id="promptDialogForm"/);
		assert.match(html, /<input id="promptDialogInput"[^>]*aria-describedby="promptDialogHint"/);
		assert.match(html, /id="promptDialogHint"[^>]*aria-live="polite"/);

		const script = read('js', 'blocklyEdit.js');
		const install = script.slice(script.indexOf('window.blocklyRuntime.installDialogAdapter('), script.indexOf('\n});', script.indexOf('window.blocklyRuntime.installDialogAdapter(')));
		assert.match(install, /prompt: \(message, defaultValue\) =>/);
		assert.match(install, /validateVariableNameForBoard\(value, boardId\)/);

		const start = script.indexOf('function validateVariableNameForBoard(');
		const source = script.slice(start, script.indexOf('\n}\n', start) + 2);
		const context: any = { window: { BOARD_CONFIGS: { esp32_mpy: { language: 'micropython' }, uno: { language: 'arduino' } } } };
		vm.createContext(context);
		vm.runInContext(fs.readFileSync(path.join(mediaRoot, 'js', 'cyberbrickNameValidation.js'), 'utf8'), context);
		context.window.cyberbrickNameValidation = context.cyberbrickNameValidation;
		vm.runInContext(source, context);
		const check = (value: string, board: string) => context.validateVariableNameForBoard(value, board);

		assert.strictEqual(check('speed_1', 'uno'), null);
		assert.strictEqual(check('', 'uno')?.severity, 'error');
		assert.strictEqual(check('9speed', 'uno')?.severity, 'error');
		assert.strictEqual(check('速度', 'uno')?.severity, 'error', 'Arduino names stay C identifiers');
		assert.strictEqual(check('for', 'uno'), null, 'Arduino keeps its old rules');
		assert.strictEqual(check('速度', 'esp32_mpy'), null, 'MicroPython allows Chinese names');
		assert.strictEqual(check('1motor', 'cyberbrick')?.severity, 'error');
		assert.strictEqual(check('motor speed', 'cyberbrick')?.severity, 'error');
		assert.strictEqual(check('print', 'cyberbrick')?.severity, 'warning', 'shadowing a builtin only warns');
		assert.strictEqual(check('馬達2', 'cyberbrick'), null);
		assert.strictEqual(check('x'.repeat(1001), 'uno')?.severity, 'error');
	});

	test('new strings exist in every locale', () => {
		const keys = ['SAMPLE_BROWSER_CONFIRM_BACKUP', 'SAMPLE_BROWSER_CONFIRM_REPLACE', 'BACKUP_SELECT_ALL', 'BACKUP_SELECT_AUTO', 'BACKUP_SELECT_ITEM', 'BACKUP_SELECTED_COUNT', 'BACKUP_DELETE_SELECTED', 'BACKUP_DELETE_SELECTED_NONE', 'BACKUP_CONFIRM_DELETE_MULTIPLE', 'BACKUP_DELETE_MULTIPLE_BUTTON', 'BACKUP_DELETE_MULTIPLE_FAILED', 'CONFIRM_DIALOG_CONTINUE', 'CONFIRM_DIALOG_CANCEL', 'CONFIRM_DIALOG_DELETE', 'BOARD_SWITCH_CONFIRM', 'CYBERBRICK_OTA_CLEANUP_CONFIRM_BUTTON', 'BLOCK_DESIGNER_DISCARD_CONFIRM'];
		const locales = fs.readdirSync(path.join(mediaRoot, 'locales'), { withFileTypes: true }).filter(entry => entry.isDirectory());
		assert.strictEqual(locales.length, 15);
		for (const locale of locales) {
			const messages = read('locales', locale.name, 'messages.js');
			for (const key of keys) {
				assert.match(messages, new RegExp(`\\b${key}:`), `${locale.name} missing ${key}`);
			}
		}
	});
});
