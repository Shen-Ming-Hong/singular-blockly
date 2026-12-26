/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

// 會清空或取代作品的動作要先等備份寫好；鎖定期間略過的存檔要在解鎖後補上。
// blocklyEdit.js 不能直接載入，所以切出相關片段在 vm 裡執行。

const script = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'media', 'js', 'blocklyEdit.js'), 'utf8');

function slice(from: string, to: string): string {
	const start = script.indexOf(from);
	const end = script.indexOf(to, start);
	assert.ok(start >= 0 && end > start, `missing section: ${from}`);
	return script.slice(start, end);
}

suite('Workspace backup confirmation', () => {
	function load() {
		const posted: any[] = [];
		const toasts: Array<[string, string]> = [];
		const timers: Array<() => void> = [];
		const context: any = vm.createContext({
			window: { languageManager: { getMessage: (_key: string, fallback: string) => fallback } },
			vscode: { postMessage: (message: any) => posted.push(message) },
			toast: { show: (text: string, type: string) => toasts.push([text, type]) },
			quickBackup: { generateBackupName: () => 'auto_1' },
			appendTxtVirtualControlsPayload: (payload: any) => payload,
			currentTheme: 'light',
			setTimeout: (callback: () => void) => timers.push(callback),
			clearTimeout: () => undefined,
		});
		vm.runInContext(`${slice('const workspaceBackup = {', '/**\n * 快速備份功能')}\nthis.backup = workspaceBackup;`, context);
		return { backup: context.backup, posted, toasts, timers };
	}

	test('success is reported only after the extension confirms the file', async () => {
		const { backup, posted, toasts } = load();
		const done = backup.backUpNow({}, 'uno');
		assert.strictEqual(posted[0].command, 'createBackup');
		assert.deepStrictEqual(toasts, []);

		backup.settle({ command: 'backupCreated', name: 'someone_else', success: true });
		assert.deepStrictEqual(toasts, []);

		backup.settle({ command: 'backupCreated', name: 'auto_1', success: true });
		assert.strictEqual(await done, true);
		assert.strictEqual(toasts[0][1], 'success');
		assert.strictEqual(backup.pending.size, 0);
	});

	test('a failed, rejected or unanswered backup is never reported as saved', async () => {
		const failed = load();
		const first = failed.backup.backUpNow({}, 'uno');
		failed.backup.settle({ name: 'auto_1', success: false, error: 'disk full' });
		assert.strictEqual(await first, false);
		assert.deepStrictEqual(failed.toasts, [['disk full', 'error']]);

		// 名稱被拒絕的回覆不帶 name
		const rejected = load();
		const second = rejected.backup.request({ command: 'createBackup', name: '../x' });
		rejected.backup.settle({ success: false, error: 'bad name' });
		assert.strictEqual((await second).error, 'bad name');

		const silent = load();
		const third = silent.backup.backUpNow({}, 'uno');
		silent.timers[0]();
		assert.strictEqual(await third, false);
		assert.strictEqual(silent.toasts[0][1], 'error');
	});

	test('board switch and sample load stop before replacing the workspace', () => {
		const board = slice("log.info('[blockly] 用戶確認切換，執行自動備份');", "log.info('[blockly] 清空工作區');");
		assert.match(board, /if \(!\(await workspaceBackup\.backUpNow\([^)]*\)\)\) \{\s*boardSelect\.value = previousBoard;\s*return;/);

		const sample = slice("btn.addEventListener('click', async () => {", "command: 'loadSelectedSampleRequest'");
		assert.match(sample, /if \(!\(await workspaceBackup\.backUpNow\([^)]*\)\)\) \{\s*return;/);
	});
});

suite('Saves skipped while the editor is locked', () => {
	function load() {
		const posted: any[] = [];
		const context: any = vm.createContext({
			window: {},
			log: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined },
			vscode: { postMessage: (message: any) => posted.push(message) },
			Blockly: { serialization: { workspaces: { save: () => context.state } } },
			workspace: { scrollX: 0, scrollY: 0, getScale: () => 1 },
			boardSelect: { value: 'uno' },
			txtVirtualControlsState: { document: { controls: [], canvas: {} } },
			hasTxtVirtualControlsData: () => false,
			getTxtVirtualControlsForBoard: () => [],
			appendTxtVirtualControlsPayload: (payload: any) => payload,
			isTxtVirtualBoard: () => false,
			currentTheme: 'light',
			state: { blocks: { blocks: [{ id: 'a' }] } },
			locked: false,
		});
		vm.runInContext(
			`let isLoadingFromFileWatcher = false;
			const shouldSkipSave = () => locked || isLoadingFromFileWatcher;
			${slice('	let saveSkipped = false;', '	/**\n	 * 判斷 Blockly 序列化狀態是否為空')}
			${slice('	const isWorkspaceStateEmpty = ', '	const saveWorkspaceState = ')}
			${slice('	const saveWorkspaceState = ', '\n	};\n')}\n};
			${slice('	const saveIfSkipped = ', '	/**\n	 * T007: 執行待處理')}
			this.api = {
				save: saveWorkspaceState,
				unlock: saveIfSkipped,
				startReload() { isLoadingFromFileWatcher = true; saveSkipped = false; externallyLoadedState = serializeForComparison(); },
				endReload() { isLoadingFromFileWatcher = false; saveIfSkipped(); externallyLoadedState = null; },
			};`,
			context
		);
		return { api: context.api, context, saves: () => posted.filter(message => message.command === 'saveWorkspace').length };
	}

	test('an edit made during a clipboard or drag lock is saved once the lock ends', () => {
		const { api, context, saves } = load();
		context.locked = true;
		api.save();
		assert.strictEqual(saves(), 0);
		context.locked = false;
		api.unlock();
		assert.strictEqual(saves(), 1);
		api.unlock();
		assert.strictEqual(saves(), 1);
	});

	test('an empty workspace never reaches main.json', () => {
		const { api, context, saves } = load();
		context.state = { blocks: { blocks: [] } };
		api.save();
		context.state = {};
		api.save();
		assert.strictEqual(saves(), 0);
	});

	test('an external reload is not written back unless the user edited it', () => {
		const { api, context, saves } = load();
		api.startReload();
		api.save();
		api.endReload();
		assert.strictEqual(saves(), 0);

		api.startReload();
		context.state = { blocks: { blocks: [{ id: 'a' }, { id: 'b' }] } };
		api.save();
		api.endReload();
		assert.strictEqual(saves(), 1);
	});

	test('every unlock path retries the skipped save', () => {
		assert.match(slice('剪貼簿操作結束，解除鎖定', '\n	};'), /saveIfSkipped\(\)/);
		assert.match(slice('FileWatcher 重載完成，恢復保存操作', '}, 1500)'), /saveIfSkipped\(\)/);
		assert.match(slice('// T009: 拖曳結束後', '}, 100)'), /processPendingReload\(\);\s*saveIfSkipped\(\)/);
	});
});
