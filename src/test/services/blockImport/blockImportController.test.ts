/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as path from 'path';
import * as sinon from 'sinon';
import * as logging from '../../../services/logging';
import { BlockImportController, BlockImportFiles, importBackupName } from '../../../services/blockImport/blockImportController';
import { BOARDS, robotMotionFragment } from './fixture';

type Posted = Record<string, any>;

interface Harness {
	controller: BlockImportController;
	posted: Posted[];
	errors: string[];
	warnings: string[];
	infos: string[];
	written: Map<string, unknown>;
	fetchCalls: string[];
	previewCalls: Array<{ requestId: string; board: string }>;
	setClipboard(text: string): void;
	setEnabled(value: boolean): void;
	setTrusted(value: boolean): void;
	setFolder(value: boolean): void;
	setProject(value: boolean): void;
	setBackupFails(value: boolean): void;
	setEditorReady(value: boolean): void;
	setPreview(value: boolean): void;
}

const ROOT = path.join(path.sep, 'tmp', 'my-robot');

function createHarness(fetchBody?: string): Harness {
	const state = {
		clipboard: '',
		enabled: true,
		trusted: true,
		folder: true,
		project: true,
		backupFails: false,
		editorReady: true,
		preview: true,
	};
	const posted: Posted[] = [];
	const errors: string[] = [];
	const warnings: string[] = [];
	const infos: string[] = [];
	const written = new Map<string, unknown>();
	const fetchCalls: string[] = [];
	const previewCalls: Array<{ requestId: string; board: string }> = [];
	const existing = new Set<string>();

	const api: any = {
		workspace: {
			get workspaceFolders() {
				return state.folder ? [{ uri: { fsPath: ROOT } }] : undefined;
			},
			get isTrusted() {
				return state.trusted;
			},
			getConfiguration: () => ({ get: (_key: string, fallback: unknown) => (state.enabled ? fallback : false) }),
			fs: { stat: async () => ({ size: 10 }), readFile: async () => new Uint8Array() },
		},
		window: {
			showErrorMessage: (text: string) => {
				errors.push(text);
				return Promise.resolve(undefined);
			},
			showWarningMessage: (text: string) => {
				warnings.push(text);
				return Promise.resolve(undefined);
			},
			showInformationMessage: (text: string) => {
				infos.push(text);
				return Promise.resolve(undefined);
			},
			showQuickPick: async (items: string[]) => items[1],
		},
		env: { clipboard: { readText: async () => state.clipboard } },
		commands: { executeCommand: async () => undefined },
	};

	const files: BlockImportFiles = {
		fileExists: rel => (rel === path.join('blockly', 'main.json') ? state.project : existing.has(rel)),
		createDirectory: async () => undefined,
		writeJsonFile: async (rel, data) => {
			if (state.backupFails) {
				throw new Error('disk full');
			}
			existing.add(rel);
			written.set(rel, data);
		},
	};

	const controller = new BlockImportController({
		vscodeApi: api,
		localizer: { getLocalizedMessage: async (_key, fallback) => fallback ?? '' },
		files: () => files,
		fetchImpl: (async (url: string) => {
			fetchCalls.push(url);
			return new Response(fetchBody ?? '', { status: 200, headers: { 'content-type': 'application/json' } });
		}) as unknown as typeof fetch,
		extensionVersion: '0.103.0',
		boards: () => BOARDS,
		now: () => new Date(2026, 11, 16, 9, 5, 7),
		editor: {
			ensureEditorReady: async () => state.editorReady,
			postToEditor: message => {
				posted.push(message as Posted);
				return true;
			},
			openPreview: async (requestId, _state, board) => {
				previewCalls.push({ requestId, board });
				return state.preview;
			},
			isPreviewAvailable: () => state.preview,
		},
	});

	return {
		controller,
		posted,
		errors,
		warnings,
		infos,
		written,
		fetchCalls,
		previewCalls,
		setClipboard: text => (state.clipboard = text),
		setEnabled: value => (state.enabled = value),
		setTrusted: value => (state.trusted = value),
		setFolder: value => (state.folder = value),
		setProject: value => (state.project = value),
		setBackupFails: value => (state.backupFails = value),
		setEditorReady: value => (state.editorReady = value),
		setPreview: value => (state.preview = value),
	};
}

const fragmentText = () => JSON.stringify(robotMotionFragment());
const uri = (query: string) => ({ query }) as any;

suite('Block import controller (spec 085)', () => {
	test('a clipboard import hands the checked fragment to the editor', async () => {
		const h = createHarness();
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		assert.strictEqual(h.posted.length, 1);
		const start = h.posted[0];
		assert.strictEqual(start.command, 'blockImportStart');
		assert.match(start.requestId, /^[A-Za-z0-9._:-]{1,128}$/);
		assert.deepStrictEqual(start.origin, { kind: 'clipboard', label: '' });
		assert.strictEqual(start.projectName, 'my-robot');
		assert.strictEqual(start.previewAvailable, true);
		assert.strictEqual(start.fragment.board, 'cyberbrick');
		assert.ok(h.controller.busy);
	});

	test('a second import while one waits is refused with a warning', async () => {
		const h = createHarness();
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		await h.controller.importFromClipboard();
		assert.strictEqual(h.posted.length, 1);
		assert.strictEqual(h.warnings.length, 1);
	});

	test('project and trust are checked before anything is downloaded', async () => {
		for (const setup of [
			(h: Harness) => h.setFolder(false),
			(h: Harness) => h.setProject(false),
			(h: Harness) => h.setTrusted(false),
		]) {
			const h = createHarness(fragmentText());
			setup(h);
			await h.controller.handleUri(uri(`src=${encodeURIComponent('https://academy.example.org/f/1.json')}`));
			assert.strictEqual(h.fetchCalls.length, 0);
			assert.strictEqual(h.posted.length, 0);
			assert.strictEqual(h.errors.length, 1);
			assert.match(h.errors[0], /not changed/);
			assert.ok(!h.controller.busy);
		}
	});

	test('a link import downloads over https and names the host as the origin', async () => {
		const h = createHarness(fragmentText());
		await h.controller.handleUri(uri(`src=${encodeURIComponent('https://academy.example.org/f/1.json?t=secret')}`));
		assert.deepStrictEqual(h.fetchCalls, ['https://academy.example.org/f/1.json?t=secret']);
		assert.deepStrictEqual(h.posted[0].origin, { kind: 'link', label: 'academy.example.org' });
	});

	test('the log keeps the host and result but never the link path, query or fragment', async () => {
		const logStub = sinon.stub(logging, 'log');
		try {
			const h = createHarness(fragmentText());
			await h.controller.handleUri(uri(`src=${encodeURIComponent('https://academy.example.org/f/secret-path.json?t=token123')}`));
			const requestId = h.posted[0].requestId;
			await h.controller.handleEditorMessage({ command: 'blockImportDone', requestId, outcome: 'applied', summary: { blockCount: 12 } });
			const logged = JSON.stringify(logStub.getCalls().map(call => call.args));
			assert.match(logged, /academy\.example\.org/);
			assert.match(logged, /"blockCount":12/);
			assert.ok(!logged.includes('secret-path'), 'no link path');
			assert.ok(!logged.includes('token123'), 'no query');
			assert.ok(!logged.includes('人形機器人'), 'no fragment content');
		} finally {
			logStub.restore();
		}
	});

	test('a turned-off setting stops links before any download', async () => {
		const h = createHarness(fragmentText());
		h.setEnabled(false);
		await h.controller.handleUri(uri(`src=${encodeURIComponent('https://academy.example.org/f/1.json')}`));
		assert.strictEqual(h.fetchCalls.length, 0);
		assert.strictEqual(h.infos.length, 1);
	});

	test('a bad fragment shows one error and leaves no import waiting', async () => {
		const h = createHarness();
		h.setClipboard('{"format":"something-else"}');
		await h.controller.importFromClipboard();
		assert.strictEqual(h.posted.length, 0);
		assert.strictEqual(h.errors.length, 1);
		assert.ok(!h.controller.busy);
	});

	test('the backup is written before the editor applies anything, with a named file', async () => {
		const h = createHarness();
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		const requestId = h.posted[0].requestId;
		await h.controller.handleEditorMessage({ command: 'blockImportBackup', requestId, state: { blocks: { blocks: [] } }, board: 'cyberbrick' });
		const reply = h.posted[1];
		assert.strictEqual(reply.command, 'blockImportBackupResult');
		assert.strictEqual(reply.ok, true);
		assert.strictEqual(reply.name, importBackupName(robotMotionFragment().source.title, new Date(2026, 11, 16, 9, 5, 7)));
		const file = path.join('blockly', 'backup', `${reply.name}.json`);
		assert.deepStrictEqual(h.written.get(file), { workspace: { blocks: { blocks: [] } }, board: 'cyberbrick' });
	});

	test('a failed backup is reported and nothing is applied', async () => {
		const h = createHarness();
		h.setBackupFails(true);
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		const requestId = h.posted[0].requestId;
		await h.controller.handleEditorMessage({ command: 'blockImportBackup', requestId, state: {}, board: 'cyberbrick' });
		assert.strictEqual(h.posted[1].ok, false);
		await h.controller.handleEditorMessage({ command: 'blockImportDone', requestId, outcome: 'rejected', code: 'BACKUP_FAILED' });
		assert.strictEqual(h.errors.length, 1);
		assert.ok(!h.controller.busy);
	});

	test('messages for another import are ignored', async () => {
		const h = createHarness();
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		await h.controller.handleEditorMessage({ command: 'blockImportBackup', requestId: 'import-other', state: {}, board: 'cyberbrick' });
		assert.strictEqual(h.posted.length, 1);
		assert.strictEqual(h.written.size, 0);
	});

	test('a board mismatch names both boards in the error', async () => {
		const h = createHarness();
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		const requestId = h.posted[0].requestId;
		await h.controller.handleEditorMessage({
			command: 'blockImportDone',
			requestId,
			outcome: 'rejected',
			code: 'FRAGMENT_BOARD_MISMATCH',
			detail: 'CyberBrick',
			projectBoard: 'Arduino Uno',
		});
		assert.strictEqual(h.errors.length, 1);
		assert.match(h.errors[0], /CyberBrick/);
		assert.match(h.errors[0], /Arduino Uno/);
	});

	test('preview opens the compare tab and its decision goes back to the editor', async () => {
		const h = createHarness();
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		const requestId = h.posted[0].requestId;
		await h.controller.handleEditorMessage({ command: 'blockImportPreview', requestId, state: { blocks: {} }, board: 'cyberbrick' });
		assert.deepStrictEqual(h.previewCalls, [{ requestId, board: 'cyberbrick' }]);
		h.controller.handlePreviewDecision(requestId, 'cancel');
		assert.deepStrictEqual(h.posted[1], { command: 'blockImportPreviewDecision', requestId, decision: 'cancel' });
	});

	test('preview says unavailable when the compare tab cannot open', async () => {
		const h = createHarness();
		h.setPreview(false);
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		const requestId = h.posted[0].requestId;
		await h.controller.handleEditorMessage({ command: 'blockImportPreview', requestId, state: { blocks: {} }, board: 'cyberbrick' });
		assert.strictEqual(h.posted[1].decision, 'unavailable');
	});

	test('closing the editor frees the slot for the next import', async () => {
		const h = createHarness();
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		h.controller.onEditorClosed();
		assert.ok(!h.controller.busy);
		await h.controller.importFromClipboard();
		assert.strictEqual(h.posted.length, 2);
	});

	test('an editor that never gets ready cancels quietly', async () => {
		const h = createHarness();
		h.setEditorReady(false);
		h.setClipboard(fragmentText());
		await h.controller.importFromClipboard();
		assert.strictEqual(h.posted.length, 0);
		assert.strictEqual(h.errors.length, 0);
		assert.ok(!h.controller.busy);
	});

	test('the toolbar button runs the picker', async () => {
		const h = createHarness();
		h.setClipboard(fragmentText());
		assert.strictEqual(await h.controller.handleEditorMessage({ command: 'blockImportRequest' }), true);
		await new Promise(resolve => setTimeout(resolve, 0));
		assert.strictEqual(h.posted[0]?.command, 'blockImportStart');
	});

	test('backup names keep the title short and fall back when it is unusable', () => {
		const date = new Date(2026, 0, 2, 3, 4, 5);
		assert.strictEqual(importBackupName('機器人動作', date), '匯入前-機器人動作-20260102-030405');
		assert.strictEqual(importBackupName('a'.repeat(30), date), `匯入前-${'a'.repeat(20)}-20260102-030405`);
		assert.strictEqual(importBackupName('/:*?', date), 'before-import-20260102-030405');
		assert.strictEqual(importBackupName('   ', date), 'before-import-20260102-030405');
	});
});
