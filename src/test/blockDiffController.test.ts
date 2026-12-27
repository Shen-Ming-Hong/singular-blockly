/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import assert = require('assert');
import * as path from 'path';
import { describe, it, beforeEach } from 'mocha';
import { BlockDiffController, BlockDiffHost, BlockDiffFiles, parseVersionRef } from '../webview/blockDiffController';

const MAIN = path.join('blockly', 'main.json');
const backupPath = (name: string) => path.join('blockly', 'backup', `${name}.json`);

function program(id: string) {
	return JSON.stringify({ workspace: { blocks: { blocks: [{ type: 'controls_if', id }] } }, board: 'uno' });
}

describe('BlockDiffController', () => {
	let files: Record<string, string>;
	let enabled: boolean;
	let panelMessages: any[];
	let mainMessages: any[];
	let mainOpen: boolean;
	let created: number;
	let backups: string[];
	let backupFails: boolean;
	let conflictChoices: Array<[string, string]>;
	let disposed: number;
	let controller: BlockDiffController;

	beforeEach(() => {
		files = { [MAIN]: program('current'), [backupPath('backup_1')]: program('old') };
		enabled = true;
		panelMessages = [];
		mainMessages = [];
		mainOpen = true;
		created = 0;
		backups = [];
		backupFails = false;
		conflictChoices = [];
		disposed = 0;
		const fileApi: BlockDiffFiles = {
			fileExists: p => p in files,
			readFile: async p => files[p],
			listFiles: async () => Object.keys(files).filter(p => p.startsWith(path.join('blockly', 'backup'))).map(p => path.basename(p)),
			getFileStats: async () => ({ mtime: new Date('2026-12-01T00:00:00Z') }),
		};
		const host: BlockDiffHost = {
			isEnabled: () => enabled,
			files: () => fileApi,
			createPanel: async () => {
				created++;
				return { webview: { postMessage: (m: unknown) => (panelMessages.push(m), true) }, reveal: () => undefined, dispose: () => void disposed++ };
			},
			postToMain: m => {
				if (!mainOpen) {
					return false;
				}
				mainMessages.push(m);
				return true;
			},
			backupBeforeRestore: async () => {
				if (backupFails) {
					throw new Error('disk full');
				}
				backups.push(`auto_restore_${backups.length + 1}`);
				return backups[backups.length - 1];
			},
			getTheme: async () => 'dark',
			onConflictChoice: (id, choice) => void conflictChoices.push([id, choice]),
		};
		controller = new BlockDiffController(host);
	});

	async function openReady(left: any = { kind: 'backup', name: 'backup_1' }, right: any = { kind: 'current' }) {
		await controller.handleMainMessage({ command: 'openBlockDiff', left, right });
		await controller.handleCompareMessage({ command: 'blockDiffReady' });
	}

	it('compares the two versions of a conflict and passes on only a valid choice', async () => {
		files[backupPath('auto_conflict_editor_1')] = program('mine');
		files[backupPath('auto_conflict_external_1')] = program('theirs');
		await controller.openConflict('c1', 'auto_conflict_editor_1', 'auto_conflict_external_1');
		await controller.handleCompareMessage({ command: 'blockDiffReady' });
		const load = panelMessages.find(message => message.command === 'blockDiffLoad');
		assert.deepStrictEqual(load.workspaceConflict, { conflictId: 'c1' });
		assert.deepStrictEqual([load.left.ref.name, load.right.ref.name, load.canRestore], ['auto_conflict_editor_1', 'auto_conflict_external_1', false]);

		await controller.handleCompareMessage({ command: 'workspaceConflictChoice', conflictId: 'other', choice: 'editor' });
		await controller.handleCompareMessage({ command: 'workspaceConflictChoice', conflictId: 'c1', choice: 'compare' });
		assert.deepStrictEqual(conflictChoices, []);
		await controller.handleCompareMessage({ command: 'workspaceConflictChoice', conflictId: 'c1', choice: 'external' });
		assert.deepStrictEqual(conflictChoices, [['c1', 'external']]);

		const count = panelMessages.length;
		await controller.refreshConflict('c1');
		assert.ok(panelMessages.length > count, 'a newer external version reloads the page');
		controller.closeConflict();
		assert.strictEqual(disposed, 1);
	});

	it('leaves a normal comparison open when a conflict ends', async () => {
		await openReady();
		controller.closeConflict();
		assert.strictEqual(disposed, 0);
	});

	it('ignores open requests while the setting is off', async () => {
		enabled = false;
		await controller.handleMainMessage({ command: 'openBlockDiff', left: { kind: 'current' }, right: { kind: 'current' } });
		assert.strictEqual(created, 0);
		assert.strictEqual(controller.isOpen, false);
	});

	it('rejects unsafe backup names', async () => {
		assert.strictEqual(parseVersionRef({ kind: 'backup', name: '../main' }), null);
		assert.strictEqual(parseVersionRef({ kind: 'backup', name: 'a/b' }), null);
		await controller.handleMainMessage({ command: 'openBlockDiff', left: { kind: 'backup', name: '../../etc/passwd' }, right: { kind: 'current' } });
		assert.strictEqual(created, 0);
	});

	it('sends both programs and the version list once the page is ready', async () => {
		await openReady();
		const load = panelMessages.find(m => m.command === 'blockDiffLoad');
		assert.ok(load);
		assert.strictEqual(load.canRestore, true);
		assert.strictEqual(load.theme, 'dark');
		assert.strictEqual(load.left.state.blocks.blocks[0].id, 'old');
		assert.strictEqual(load.right.state.blocks.blocks[0].id, 'current');
		assert.deepStrictEqual(load.versions.map((v: any) => v.ref.kind), ['current', 'backup']);
	});

	it('sends the TXT virtual controls of each side, reading the current ones from main.json', async () => {
		const button = (id: string) => ({ stableId: id, displayName: id, identifier: id, kind: 'button', position: { x: 10, y: 10 }, size: { width: 120, height: 48 }, style: { backgroundColor: '#005a9e', textColor: '#ffffff' } });
		const txtProgram = (blockId: string, ids: string[]) =>
			JSON.stringify({ workspace: { blocks: { blocks: [{ type: 'controls_if', id: blockId }] } }, board: 'txt', txtVirtualControls: { schemaVersion: 1, canvas: { mode: 'editing' }, controls: ids.map(button) } });
		files[MAIN] = txtProgram('current', ['a', 'b']);
		files[backupPath('backup_1')] = txtProgram('old', ['a']);
		await openReady();
		let load = panelMessages.find(m => m.command === 'blockDiffLoad');
		assert.deepStrictEqual(load.left.txt.txtVirtualControls.controls.map((c: any) => c.stableId), ['a']);
		assert.deepStrictEqual(load.right.txt.txtVirtualControls.controls.map((c: any) => c.stableId), ['a', 'b']);
		// 主編輯器存檔只帶積木；面板仍從 main.json 讀到最新的
		controller.onMainSaved({ blocks: { blocks: [] } }, 'txt');
		files[MAIN] = txtProgram('current', ['a', 'b', 'c']);
		await controller.handleCompareMessage({ command: 'blockDiffReady' });
		load = panelMessages.filter(m => m.command === 'blockDiffLoad').pop();
		assert.deepStrictEqual(load.right.txt.txtVirtualControls.controls.map((c: any) => c.stableId), ['a', 'b', 'c']);
		// 存檔帶著虛擬按鈕時，即時更新也帶過去
		const doc = JSON.parse(txtProgram('current', ['a', 'd'])).txtVirtualControls;
		controller.onMainSaved({ blocks: { blocks: [] } }, 'txt', doc);
		const changed = panelMessages.filter(m => m.command === 'blockDiffCurrentChanged').pop();
		assert.deepStrictEqual(changed.txt.txtVirtualControls.controls.map((c: any) => c.stableId), ['a', 'd']);
	});

	it('sends no TXT controls for other boards', async () => {
		await openReady();
		const load = panelMessages.find(m => m.command === 'blockDiffLoad');
		assert.strictEqual(load.left.txt, undefined);
		assert.strictEqual(load.right.txt, undefined);
	});

	it('reports a missing backup with the version list', async () => {
		await openReady({ kind: 'backup', name: 'gone' });
		const err = panelMessages.find(m => m.command === 'loadError');
		assert.ok(err);
		assert.deepStrictEqual(err.refs, ['backup:gone']);
		assert.ok(Array.isArray(err.versions));
	});

	it('forwards restore requests to the main editor with the left program', async () => {
		await openReady();
		await controller.handleCompareMessage({ command: 'blockDiffRestore', requestId: 'r1', keys: ['a', 1, 'b'] });
		assert.strictEqual(mainMessages.length, 1);
		assert.strictEqual(mainMessages[0].command, 'blockDiffApplyRestore');
		assert.deepStrictEqual(mainMessages[0].keys, ['a', 'b']);
		assert.strictEqual(mainMessages[0].baseState.blocks.blocks[0].id, 'old');
		assert.deepStrictEqual(backups, ['auto_restore_1'], 'backs up the current program before writing');
		await controller.handleMainMessage({ command: 'blockDiffRestoreResult', requestId: 'r1', ok: true });
		const res = panelMessages.find(m => m.command === 'blockDiffRestoreResult');
		assert.strictEqual(res.backupName, 'auto_restore_1');
	});

	// 規格 084：按鈕差異和積木一起套用；按鈕內容一律從左邊那份讀
	it('forwards TXT button ids with the left program\'s controls, backing up first', async () => {
		const txt = (ids: string[]) =>
			JSON.stringify({
				workspace: { blocks: { blocks: [{ type: 'txt_setup', id: 'old' }] } },
				board: 'txt',
				txtVirtualControls: { schemaVersion: 1, canvas: { mode: 'editing' }, controls: ids.map(id => ({ stableId: id, displayName: id, identifier: id, kind: 'button', position: { x: 10, y: 10 }, size: { width: 120, height: 48 }, style: {} })) },
			});
		files[MAIN] = txt(['a']);
		files[backupPath('backup_1')] = txt(['a', 'b']);
		await openReady();
		await controller.handleCompareMessage({ command: 'blockDiffRestore', requestId: 't1', keys: [], txtIds: ['b', 7, ''] });
		assert.strictEqual(mainMessages.length, 1);
		assert.deepStrictEqual(mainMessages[0].txtIds, ['b']);
		assert.deepStrictEqual(mainMessages[0].baseTxt.controls.map((c: any) => c.stableId), ['a', 'b']);
		assert.deepStrictEqual(backups, ['auto_restore_1'], 'buttons alone also back up first');
	});

	it('drops button ids when the left program is not a TXT program, and ignores empty requests', async () => {
		await openReady();
		await controller.handleCompareMessage({ command: 'blockDiffRestore', requestId: 't2', keys: [], txtIds: [] });
		assert.strictEqual(mainMessages.length, 0);
		assert.deepStrictEqual(backups, []);
		await controller.handleCompareMessage({ command: 'blockDiffRestore', requestId: 't3', keys: ['a'], txtIds: ['b'] });
		assert.deepStrictEqual(mainMessages[0].txtIds, []);
		assert.strictEqual(mainMessages[0].baseTxt, null);
	});

	it('does not touch the program when the backup before a partial restore fails', async () => {
		await openReady();
		backupFails = true;
		await controller.handleCompareMessage({ command: 'blockDiffRestore', requestId: 'r2', keys: ['a'] });
		assert.strictEqual(mainMessages.length, 0);
		const res = panelMessages.find(m => m.command === 'blockDiffRestoreResult');
		assert.deepStrictEqual({ ok: res.ok, error: res.error }, { ok: false, error: 'backupFailed' });
	});

	it('refuses to restore when the right side is not the current program', async () => {
		await openReady({ kind: 'current' }, { kind: 'backup', name: 'backup_1' });
		await controller.handleCompareMessage({ command: 'blockDiffRestore', requestId: 'r1', keys: ['a'] });
		assert.strictEqual(mainMessages.length, 0);
	});

	it('tells the page when the setting is turned off', async () => {
		await openReady();
		enabled = false;
		await controller.handleCompareMessage({ command: 'blockDiffRestore', requestId: 'r1', keys: ['a'] });
		assert.strictEqual(mainMessages.length, 0);
		assert.ok(panelMessages.some(m => m.command === 'blockDiffDisabled'));
	});

	it('answers with noEditor when the main editor is closed', async () => {
		await openReady();
		mainOpen = false;
		await controller.handleCompareMessage({ command: 'blockDiffUndo', requestId: 'u1' });
		const res = panelMessages.find(m => m.command === 'blockDiffRestoreResult');
		assert.deepStrictEqual({ ok: res.ok, error: res.error, requestId: res.requestId }, { ok: false, error: 'noEditor', requestId: 'u1' });
	});

	it('forwards saves and restore results to the page', async () => {
		await openReady();
		controller.onMainSaved({ blocks: { blocks: [] } }, 'esp32');
		await controller.handleMainMessage({ command: 'blockDiffRestoreResult', requestId: 'r1', ok: true, restored: 2 });
		const changed = panelMessages.find(m => m.command === 'blockDiffCurrentChanged');
		assert.strictEqual(changed.board, 'esp32');
		assert.strictEqual(changed.txt, undefined);
		const res = panelMessages.find(m => m.command === 'blockDiffRestoreResult');
		assert.strictEqual(res.restored, 2);
	});

});

describe('BlockDiffController import preview (spec 085)', () => {
	let panelMessages: any[];
	let decisions: Array<[string, string]>;
	let disposed: number;
	let controller: BlockDiffController;
	const candidate = { state: { blocks: { blocks: [{ type: 'arduino_function', id: 'new' }] } }, board: 'uno' };

	beforeEach(() => {
		panelMessages = [];
		decisions = [];
		disposed = 0;
		const fileApi: BlockDiffFiles = {
			fileExists: p => p === MAIN,
			readFile: async () => program('current'),
			listFiles: async () => [],
			getFileStats: async () => undefined,
		};
		controller = new BlockDiffController({
			isEnabled: () => true,
			files: () => fileApi,
			createPanel: async () => ({
				webview: { postMessage: (m: unknown) => (panelMessages.push(m), true) },
				reveal: () => undefined,
				dispose: () => {
					disposed++;
					controller.handlePanelDisposed();
				},
			}),
			postToMain: () => true,
			backupBeforeRestore: async () => undefined,
			getTheme: async () => 'light',
			onImportPreviewDecision: (requestId, decision) => decisions.push([requestId, decision]),
		});
	});

	it('shows the current program against the unsaved result, without restore', async () => {
		assert.strictEqual(await controller.openImportPreview('import-1', candidate), true);
		await controller.handleCompareMessage({ command: 'blockDiffReady' });
		const load = panelMessages.find(m => m.command === 'blockDiffLoad');
		assert.deepStrictEqual(load.left.ref, { kind: 'current' });
		assert.deepStrictEqual(load.right.ref, { kind: 'candidate' });
		assert.deepStrictEqual(load.right.state, candidate.state);
		assert.strictEqual(load.canRestore, false);
		assert.deepStrictEqual(load.importPreview, { requestId: 'import-1' });
	});

	it('shows the program the editor planned from, not a snapshot left from an earlier preview', async () => {
		const stale = { state: { blocks: { languageVersion: 0, blocks: [{ type: 'stale' }] } }, board: 'cyberbrick' };
		const live = { state: { blocks: { languageVersion: 0, blocks: [{ type: 'live' }] } }, board: 'cyberbrick' };
		await controller.openImportPreview('import-1', candidate, stale);
		await controller.handleCompareMessage({ command: 'blockImportPreviewDecision', requestId: 'import-1', decision: 'add' });
		await controller.openImportPreview('import-2', candidate, live);
		await controller.handleCompareMessage({ command: 'blockDiffReady' });
		const load = panelMessages.filter(m => m.command === 'blockDiffLoad').pop();
		assert.deepStrictEqual(load.left.state, live.state);
	});

	it('reports Add once and closes the tab', async () => {
		await controller.openImportPreview('import-1', candidate);
		await controller.handleCompareMessage({ command: 'blockDiffReady' });
		await controller.handleCompareMessage({ command: 'blockImportPreviewDecision', requestId: 'import-1', decision: 'add' });
		assert.deepStrictEqual(decisions, [['import-1', 'add']]);
		assert.strictEqual(disposed, 1);
	});

	it('treats closing the tab as cancel and ignores other request ids', async () => {
		await controller.openImportPreview('import-1', candidate);
		await controller.handleCompareMessage({ command: 'blockImportPreviewDecision', requestId: 'import-2', decision: 'add' });
		assert.deepStrictEqual(decisions, []);
		controller.handlePanelDisposed();
		assert.deepStrictEqual(decisions, [['import-1', 'cancel']]);
	});

	it('does not let the preview switch versions or accept a candidate ref from the page', async () => {
		await controller.openImportPreview('import-1', candidate);
		await controller.handleCompareMessage({ command: 'blockDiffReady' });
		panelMessages.length = 0;
		await controller.handleCompareMessage({ command: 'blockDiffSelectVersions', left: { kind: 'current' }, right: { kind: 'current' } });
		assert.strictEqual(panelMessages.length, 0);
		assert.strictEqual(parseVersionRef({ kind: 'candidate' }), null);
	});
});
