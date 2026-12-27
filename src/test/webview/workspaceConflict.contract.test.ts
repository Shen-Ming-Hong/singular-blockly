/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

// 使用者和 AI 同時改了積木時的對話框（spec 090）：在 vm 裡用假的 DOM 執行 workspaceConflict.js。

const mediaRoot = path.join(__dirname, '..', '..', '..', 'media');
const read = (...parts: string[]) => fs.readFileSync(path.join(mediaRoot, ...parts), 'utf8');

class FakeElement {
	textContent = '';
	hidden = false;
	disabled = false;
	open = false;
	isConnected = true;
	focused = 0;
	private readonly listeners: Record<string, Array<(event: any) => void>> = {};
	addEventListener(type: string, listener: (event: any) => void) {(this.listeners[type] ??= []).push(listener);}
	fire(type: string) {
		const event = { prevented: false, preventDefault() {this.prevented = true;} };
		this.listeners[type]?.forEach(listener => listener(event));
		return event;
	}
	showModal() {this.open = true;}
	close() {this.open = false;}
	focus() {this.focused++;}
}

suite('Workspace conflict dialog', () => {
	const conflict = { command: 'workspaceConflict', conflictId: 'c1', editorChanges: 2, externalChanges: 1, canCompare: true };
	let elements: Record<string, FakeElement>;
	let posted: any[];
	let toasts: string[];
	let dragging: boolean;
	let screen: string;
	let opener: FakeElement;
	let api: any;

	setup(() => {
		elements = {};
		posted = [];
		toasts = [];
		dragging = false;
		screen = 'one';
		opener = new FakeElement();
		const window: any = {};
		vm.runInNewContext(read('js', 'workspaceConflict.js'), {
			window,
			document: { getElementById: (id: string) => (elements[id] ??= new FakeElement()), activeElement: opener, body: {} },
		});
		api = window.workspaceConflict;
		api.init({
			serialize: () => screen,
			currentDocument: () => (screen ? { board: 'uno', workspace: screen } : undefined),
			isDragging: () => dragging,
			postMessage: (message: any) => posted.push(message),
			toast: (text: string) => toasts.push(text),
		});
	});

	const el = (name: string) => elements[`workspaceConflict${name}`];

	test('the page has a labelled alert dialog and loads the script', () => {
		const html = read('html', 'blocklyEdit.html');
		assert.match(html, /<dialog id="workspaceConflictDialog"[^>]*role="alertdialog"[^>]*aria-labelledby="workspaceConflictTitle"[^>]*aria-describedby="workspaceConflictMessage workspaceConflictList"/);
		for (const id of ['Title', 'Message', 'List', 'EditorChanges', 'ExternalChanges', 'Compare', 'External', 'Editor']) {
			assert.ok(html.includes(`id="workspaceConflict${id}"`), id);
		}
		assert.ok(html.includes('{workspaceConflictUri}'));
	});

	test('the change report notices edits made after it', () => {
		assert.strictEqual(api.changedSinceReport(), false, 'nothing was reported yet');
		assert.strictEqual(api.reportEditor().workspace, 'one');
		assert.strictEqual(api.changedSinceReport(), false);
		screen = 'two';
		assert.strictEqual(api.changedSinceReport(), true);
		api.noteLoaded();
		assert.strictEqual(api.changedSinceReport(), false);
	});

	test('asks with both change counts, focuses Compare and leaves the choice open while comparing', () => {
		api.handleMessage(conflict);
		assert.ok(el('Dialog').open);
		assert.match(el('EditorChanges').textContent, /2$/);
		assert.match(el('ExternalChanges').textContent, /1$/);
		assert.strictEqual(el('Compare').focused, 1);
		el('Compare').fire('click');
		assert.ok(el('Dialog').open && !el('Editor').disabled);
		el('External').fire('click');
		el('Editor').fire('click');
		assert.deepStrictEqual(posted.map(message => [message.conflictId, message.choice]), [['c1', 'compare'], ['c1', 'external']], 'only one version can be chosen');
	});

	test('Escape keeps the version on the screen and does not close before the file is written', () => {
		api.handleMessage(conflict);
		assert.strictEqual(el('Dialog').fire('cancel').prevented, true);
		assert.deepStrictEqual([posted[0].choice, el('Dialog').open], ['editor', true]);
	});

	test('without a common base or the compare feature it hides the counts and Compare', () => {
		api.handleMessage({ command: 'workspaceConflict', conflictId: 'c1', canCompare: false });
		assert.deepStrictEqual([el('List').hidden, el('Compare').hidden, el('Editor').focused], [true, true, 1]);
	});

	test('waits for the end of a drag', () => {
		dragging = true;
		api.handleMessage(conflict);
		assert.ok(!elements.workspaceConflictDialog?.open);
		dragging = false;
		api.onEditorIdle();
		assert.ok(el('Dialog').open);
	});

	test('a failed choice asks again; a finished one closes, returns the focus and says where the other version is', () => {
		api.handleMessage(conflict);
		el('Editor').fire('click');
		assert.ok(el('Editor').disabled);
		api.handleMessage(conflict);
		assert.ok(el('Dialog').open && !el('Editor').disabled);
		api.handleMessage({ command: 'workspaceConflictResolved', conflictId: 'c1', choice: 'editor', backupName: 'x' });
		assert.deepStrictEqual([el('Dialog').open, opener.focused, toasts.length], [false, 1, 1]);
		assert.match(toasts[0], /backups/);
		api.onEditorIdle();
		assert.ok(!el('Dialog').open, 'it does not open again');
	});

	test('the editor never replaces blocks the user changed after the report, or during a drag', () => {
		const script = read('js', 'blocklyEdit.js');
		const load = script.slice(script.indexOf('const handleWorkspaceLoadMessage ='), script.indexOf('Blockly.serialization.workspaces.load(', script.indexOf('const handleWorkspaceLoadMessage =')));
		const guard = load.slice(load.indexOf("message.source === 'validatedCandidate' && !message.force"));
		assert.ok(guard.indexOf('editorBusy: true') > 0 && guard.indexOf('changedSinceReport()') > guard.indexOf('editorBusy: true'));
		assert.match(script, /editorIdleWanted = false;\s*vscode\.postMessage\(\{ command: 'workspaceEditorIdle' \}\)/);
	});

	test('conflict backups have their own icon and title in the backup manager', () => {
		const script = read('js', 'backupManagerV2.js');
		for (const kind of ['conflict-editor', 'conflict-external']) {
			assert.ok(script.includes(`IC['${kind}'] =`), kind);
			assert.ok(script.includes(`'${kind}': t(`), kind);
			assert.ok(read('js', 'blockDiffCore.js').includes(`return '${kind}'`), kind);
		}
	});
});
