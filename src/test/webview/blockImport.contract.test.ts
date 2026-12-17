/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

// spec 085：積木片段匯入在編輯器裡的流程。WebView 程式不能在 Node 載入，這裡檢查合約；
// 實際的套用、Ctrl+Z 與畫面用雲端本地驗證（Playwright 開真的 VS Code）確認。

const projectRoot = path.join(__dirname, '..', '..', '..');
const read = (...parts: string[]) => fs.readFileSync(path.join(projectRoot, ...parts), 'utf8');

suite('Block import WebView contract (spec 085)', () => {
	test('the editor loads the merge plan and the import flow after its own script', () => {
		const html = read('media', 'html', 'blocklyEdit.html');
		const main = html.indexOf('<script src="{jsUri}"></script>');
		const mergeAt = html.indexOf('<script src="{blockFragmentMergeUri}"></script>');
		const flowAt = html.indexOf('<script src="{blockImportUri}"></script>');
		assert.ok(main >= 0 && mergeAt > main && flowAt > mergeAt, 'scripts must load in order: editor, merge, flow');
		const manager = read('src', 'webview', 'webviewManager.ts');
		assert.match(manager, /\['\{blockFragmentMergeUri\}', 'media\/js\/blockFragmentMerge\.js'\]/);
		assert.match(manager, /\['\{blockImportUri\}', 'media\/js\/blockImport\.js'\]/);
	});

	test('the shared confirm dialog has a list, one checkbox and a secondary button', () => {
		const html = read('media', 'html', 'blocklyEdit.html');
		assert.match(html, /<ul id="confirmDialogList" class="confirm-dialog-list" hidden>/);
		assert.match(html, /<label id="confirmDialogOption"[^>]*hidden>\s*<input id="confirmDialogCheckbox" type="checkbox">/);
		assert.match(html, /<button id="confirmDialogSecondary" class="secondary-btn"[^>]*hidden>/);
		const script = read('media', 'js', 'blocklyEdit.js');
		assert.match(script, /function showConfirmDialog\(options\) \{\s*return showConfirmChoice\(options\)\.then\(choice => choice\.action === 'confirm'\);/);
	});

	test('the import asks in the page with Add first, Preview second and Cancel', () => {
		const flow = read('media', 'js', 'blockImport.js');
		const ask = flow.slice(flow.indexOf('await showConfirmChoice({'), flow.indexOf('});', flow.indexOf('await showConfirmChoice({')));
		assert.match(ask, /title: t\('BLOCK_IMPORT_CONFIRM_TITLE'/);
		assert.match(ask, /checkbox: hasMainCall/);
		assert.match(ask, /confirmLabel: t\('BLOCK_IMPORT_ADD'/);
		assert.match(ask, /secondaryLabel: previewAvailable \? t\('BLOCK_IMPORT_PREVIEW'/);
		assert.ok(!/destructive: true/.test(ask), 'adding blocks is not destructive, so Add keeps the focus');
		assert.match(flow, /let includeMainCall = hasMainCall && plan\.mainEmpty;/);
	});

	test('the merged workspace passes the shared candidate gate before the dialog and again before applying', () => {
		const flow = read('media', 'js', 'blockImport.js');
		const run = flow.slice(flow.indexOf('async function run(message) {'), flow.indexOf('function fireMutation('));
		const firstGate = run.indexOf('validate(merge.buildMergedState(base, plan');
		const dialog = run.indexOf('await showConfirmChoice(');
		const backup = run.indexOf("command: 'blockImportBackup'");
		const waitBackup = run.indexOf("await waitFor('blockImportBackupResult'");
		const secondGate = run.indexOf('validate(merge.buildMergedState(live, finalPlan');
		const apply = run.indexOf('apply(ws, finalPlan, includeMainCall)');
		assert.ok(firstGate >= 0 && dialog > firstGate, 'check before asking');
		assert.ok(backup > dialog && waitBackup > backup, 'back up after the user says Add');
		assert.ok(secondGate > waitBackup && apply > secondGate, 'apply only after the backup and the second check');
		assert.match(run.slice(waitBackup, secondGate), /if \(!backup\.ok\) \{[\s\S]*reject\(requestId, 'BACKUP_FAILED'\);\s*return;/);
		const manager = read('media', 'js', 'blocklyEdit.js');
		assert.match(manager, /validateCandidate: request => validateWorkspaceCandidateDocument\(request\)/);
	});

	test('everything is applied in one Blockly event group so one Ctrl+Z undoes it', () => {
		const flow = read('media', 'js', 'blockImport.js');
		const apply = flow.slice(flow.indexOf('function apply(ws, plan, includeMainCall) {'), flow.indexOf('function undoImport('));
		assert.match(apply, /^function apply[\s\S]*?Blockly\.Events\.setGroup\(true\);\s*const group = Blockly\.Events\.getGroup\(\);/);
		assert.match(apply, /finally \{\s*Blockly\.Events\.setGroup\(false\);/);
		for (const append of apply.match(/serialization\.blocks\.append\([^;]*;/g) || []) {
			assert.match(append, /recordUndo: true/, `append must record undo: ${append}`);
		}
		assert.match(flow, /top\.group !== group/);
	});

	test('the import never uploads or opens a serial port', () => {
		const flow = read('media', 'js', 'blockImport.js');
		assert.ok(!/upload|serialport|monitor/i.test(flow.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'no upload in the import flow');
	});

	test('the completion message is announced and offers Undo and View backup', () => {
		const flow = read('media', 'js', 'blockImport.js');
		assert.match(flow, /live\.setAttribute\('role', 'status'\)/);
		assert.match(flow, /t\('BLOCK_IMPORT_UNDO', 'Undo'\)/);
		assert.match(flow, /t\('BLOCK_IMPORT_VIEW_BACKUP', 'View backup'\)/);
		assert.match(flow, /el\.matches\(':hover'\) && !el\.contains\(document\.activeElement\)/);
		const css = read('media', 'css', 'blocklyEdit.css');
		assert.match(css, /\.block-import-snackbar \{[^}]*left: 136px;/);
	});

	test('the compare tab shows Add and Cancel in import preview and reports the choice', () => {
		const html = read('media', 'html', 'blocklyCompare.html');
		assert.match(html, /id="bdImportActions" hidden><button class="bd-btn bd-primary" id="bdImportAdd"/);
		const compare = read('media', 'js', 'blocklyCompare.js');
		assert.match(compare, /command: 'blockImportPreviewDecision', requestId, decision/);
		// Fragments carry function mutations as XML text; the preview must compare JSON with JSON.
		assert.match(read('media', 'js', 'blockImport.js'), /state: prepareWorkspace\(merge\.buildMergedState\(/);
		const controller = read('src', 'webview', 'blockDiffController.ts');
		assert.match(controller, /canRestore: !this\.importPreview &&/);
	});

	test('the toolbar has an Import block fragment button that runs the command', () => {
		const html = read('media', 'html', 'blocklyEdit.html');
		const secondary = html.slice(html.indexOf('id="toolbarSecondaryActions"'), html.indexOf('id="toolbarPrimaryActions"'));
		assert.match(secondary, /<button id="blockImportButton" type="button"/);
		const script = read('media', 'js', 'blocklyEdit.js');
		assert.match(script, /getElementById\('blockImportButton'\)\?\.addEventListener\('click', \(\) => \{\s*vscode\.postMessage\(\{ command: 'blockImportRequest' \}\);/);
	});

	test('the fragment is not written to the log', () => {
		const script = read('media', 'js', 'blocklyEdit.js');
		assert.match(script, /\['validateWorkspaceCandidate', 'init', 'loadWorkspace', 'blockImportStart'\]\.includes\(message\.command\)/);
	});

	test('every locale has the import strings', () => {
		const english = read('media', 'locales', 'en', 'messages.js');
		const keys = [...english.matchAll(/\b(BLOCK_IMPORT_[A-Z_]+):/g)].map(match => match[1]);
		assert.ok(keys.length >= 40, `expected the import strings, found ${keys.length}`);
		const locales = fs.readdirSync(path.join(projectRoot, 'media', 'locales'), { withFileTypes: true }).filter(entry => entry.isDirectory());
		assert.strictEqual(locales.length, 15);
		for (const locale of locales) {
			const messages = read('media', 'locales', locale.name, 'messages.js');
			for (const key of keys) {
				assert.match(messages, new RegExp(`\\b${key}:`), `${locale.name} missing ${key}`);
			}
		}
	});
});
