/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

/**
 * TXT 的虛擬按鈕、孤立積木與工作區檢查：一整批 Blockly 事件只做一次，
 * 但結果要和逐事件執行相同，需要同步結果的呼叫者仍拿到最新狀態。
 */

const ROOT = path.join(__dirname, '..', '..', '..');
const EDITOR_SOURCE = fs.readFileSync(path.join(ROOT, 'media', 'js', 'blocklyEdit.js'), 'utf8');

function sliceSource(from: string, to: string): string {
	const start = EDITOR_SOURCE.indexOf(from);
	const end = EDITOR_SOURCE.indexOf(to, start);
	assert.ok(start >= 0 && end > start, `找不到 ${from}`);
	return EDITOR_SOURCE.slice(start, end);
}

function createButtonBlock(workspace: any, id: string, stableId: string, controls: () => any[]): any {
	const field = {
		label: '',
		redraws: 0,
		getText: () => field.label,
		getOptions: () => controls().map(control => [control.displayName, control.stableId]),
		doValueUpdate_() {
			field.label = field.getOptions().find(option => option[1] === stableId)?.[0] ?? field.label;
		},
		forceRerender() {
			field.redraws++;
		},
	};
	const block = {
		id,
		type: 'txt_virtual_button_state',
		workspace,
		rendered: true,
		renders: 0,
		disposed: false,
		warnings: {} as Record<string, string>,
		field,
		isDeadOrDying: () => block.disposed,
		getFieldValue: () => stableId,
		getField: () => field,
		render() {
			block.renders++;
		},
	};
	workspace.blocks.push(block);
	return block;
}

function createHarness(): any {
	const newWorkspace = () => {
		const workspace: any = { blocks: [], scans: 0 };
		workspace.getBlocksByType = () => {
			workspace.scans++;
			return [...workspace.blocks];
		};
		return workspace;
	};
	const context: any = {
		Blockly: {},
		queueMicrotask,
		txtVirtualControlsState: {
			document: { controls: [{ stableId: 'a', displayName: 'A', identifier: 'a' }] },
			invalidReferences: [],
		},
		panelRefreshes: 0,
		refreshTxtVirtualControlsUI: () => context.panelRefreshes++,
		formatVirtualControlMessage: (key: string) => key,
		getTxtVirtualControlByStableId: (stableId: string) =>
			context.txtVirtualControlsState.document.controls.find((control: any) => control.stableId === stableId) || null,
	};
	context.window = context;
	context.isInAllowedContext = () => true;
	context.setTxtBlockWarning = (block: any, key: string, message: string | null) => {
		if (message) {
			block.warnings[key] = message;
		} else {
			delete block.warnings[key];
		}
	};
	context.workspace = newWorkspace();
	context.getBlocklyWorkspace = () => context.workspace;
	vm.createContext(context);
	vm.runInContext(
		[
			sliceSource('function setTxtVirtualButtonReferenceState(', 'function getTxtVirtualButtonDropdownOptions('),
			sliceSource('function applyTxtVirtualButtonWarning(', 'function isTxtProgrammingLanguageActive('),
			sliceSource('function refreshTxtVirtualButtonReferenceForBlock(', 'function replaceTxtVirtualControlsDocument('),
		].join('\n'),
		context
	);
	return Object.assign(context, {
		newWorkspace,
		addBlock: (id: string, stableId: string, workspace = context.workspace) =>
			createButtonBlock(workspace, id, stableId, () => context.txtVirtualControlsState.document.controls),
	});
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

suite('TXT event batching contract', () => {
	test('a batch of events refreshes the virtual button blocks once', async () => {
		const harness = createHarness();
		const valid = harness.addBlock('valid', 'a');
		const missing = harness.addBlock('missing', 'gone');
		for (let index = 0; index < 100; index++) {
			harness.scheduleTxtVirtualButtonReferenceRefresh();
			harness.scheduleTxtVirtualButtonReferenceRefresh(valid);
			harness.scheduleTxtVirtualButtonReferenceRefresh(missing);
		}
		assert.strictEqual(harness.workspace.scans, 0, 'nothing runs while events are still being dispatched');
		await flush();
		assert.strictEqual(harness.workspace.scans, 1);
		assert.strictEqual(harness.panelRefreshes, 1);
		assert.deepStrictEqual(harness.txtVirtualControlsState.invalidReferences.map((item: any) => item.blockId), ['missing']);
		assert.deepStrictEqual(missing.warnings, { 'txt-virtual-control': 'TXT_VIRTUAL_CONTROLS_INVALID_WARNING' });
		assert.deepStrictEqual(valid.warnings, {});

		harness.scheduleTxtVirtualButtonReferenceRefresh();
		await flush();
		assert.strictEqual(harness.workspace.scans, 2, 'the next batch must refresh again');
	});

	test('blocks are redrawn only when what they show has changed', () => {
		const harness = createHarness();
		const block = harness.addBlock('valid', 'a');
		const missing = harness.addBlock('missing', 'gone');
		harness.setTxtVirtualButtonReferenceState(missing, { stableId: 'gone', status: 'valid' });
		harness.refreshTxtVirtualButtonReferences();
		assert.deepStrictEqual([block.field.label, block.field.redraws, missing.renders], ['A', 1, 1]);
		harness.refreshTxtVirtualButtonReferences();
		assert.deepStrictEqual([block.field.redraws, missing.renders], [1, 1]);

		harness.txtVirtualControlsState.document.controls[0].displayName = 'Renamed';
		harness.refreshTxtVirtualButtonReferences();
		assert.deepStrictEqual([block.field.label, block.field.redraws], ['Renamed', 2]);
		assert.strictEqual(block.txtVirtualButtonReference_.displayNameSnapshot, 'Renamed');
	});

	test('preflight is synchronous and fresh while a refresh is pending', () => {
		const harness = createHarness();
		harness.addBlock('valid', 'a');
		assert.strictEqual(harness.collectTxtVirtualControlPreflight().valid, true);
		harness.scheduleTxtVirtualButtonReferenceRefresh();
		harness.txtVirtualControlsState.document.controls = [];
		const preflight = harness.collectTxtVirtualControlPreflight();
		assert.strictEqual(preflight.valid, false);
		assert.deepStrictEqual(preflight.invalidReferences.map((item: any) => item.blockId), ['valid']);
	});

	test('a pending refresh uses the current workspace, skips disposed blocks, and keeps other workspaces updated', async () => {
		const harness = createHarness();
		const old = harness.addBlock('old', 'gone');
		const flyout = harness.addBlock('flyout', 'gone', harness.newWorkspace());
		harness.scheduleTxtVirtualButtonReferenceRefresh();
		harness.scheduleTxtVirtualButtonReferenceRefresh(old);
		harness.scheduleTxtVirtualButtonReferenceRefresh(flyout);
		const previous = harness.workspace;
		old.disposed = true;
		harness.workspace = harness.newWorkspace();
		const current = harness.addBlock('current', 'gone');
		await flush();
		assert.strictEqual(previous.scans, 0);
		assert.deepStrictEqual(old.warnings, {});
		assert.ok(current.warnings['txt-virtual-control']);
		assert.ok(flyout.warnings['txt-virtual-control'], 'blocks outside the editor workspace still refresh');
	});

	test('workspace validation runs once per batch, on the current workspace, with one toast', async () => {
		const toasts: string[] = [];
		const validated: any[] = [];
		const makeWorkspace = (setups: number) => ({
			getTopBlocks: () => [{}],
			getBlocksByType: (type: string) => new Array(type === 'txt_setup' ? setups : 1).fill({}),
		});
		const context: any = {
			queueMicrotask,
			boardSelect: null,
			vscode: { postMessage: (message: any) => toasts.push(message.message) },
			buildTxtMOutputPreflightSummary: (workspace: any) => {
				validated.push(workspace);
				return { warnings: [] };
			},
			applyTxtMOutputConflictWarnings() {},
			first: makeWorkspace(0),
			second: makeWorkspace(2),
		};
		context.window = context;
		context.currentBoard = 'txt';
		vm.createContext(context);
		vm.runInContext(
			`let workspace = first;
			${sliceSource('const isTxtBoardId = boardId =>', 'const mainBlockCountState =')}
			${sliceSource('const txtWorkspaceValidationState =', '/**\n	 * 工作區完全沒有積木時')}
			this.schedule = scheduleTxtWorkspaceValidation;
			this.swap = () => { workspace = second; };`,
			context
		);
		for (let index = 0; index < 50; index++) {
			context.schedule();
		}
		context.swap();
		assert.deepStrictEqual(validated, []);
		await flush();
		assert.deepStrictEqual(validated, [context.second]);
		assert.deepStrictEqual(toasts, ['Detected multiple "TXT Setup" blocks. Please delete the extra blocks.']);
	});

	test('the change handler batches while loading and board switching stay synchronous', () => {
		const handler = sliceSource('const handleWorkspaceChange = event =>', 'workspace.addChangeListener(handleWorkspaceChange)');
		assert.match(handler, /protectMainBlockState\(workspace, scheduleTxtWorkspaceValidation\)/);
		assert.match(handler, /scheduleTxtVirtualButtonReferenceRefresh\(\)/);
		assert.doesNotMatch(handler, /refreshTxtVirtualButtonReferences\(\)|updateTxtWorkspaceValidation\(/);
		assert.match(EDITOR_SOURCE, /protectMainBlockState = \(workspace, validateTxtWorkspace = updateTxtWorkspaceValidation\)/);
	});

	test('orphan checks run once per block for a batch and match the final position', async function () {
		this.timeout(30000);
		const shared = (global as any).Blockly;
		const Blockly = shared?.Blocks?.esp32_rc_receiver_init
			? shared
			: require(path.join(ROOT, 'scripts', 'generate-skill-contract.js')).loadRuntime().Blockly;
		const window = (global as any).window;
		const originalContextCheck = window.isInAllowedContext;
		const workspace = new Blockly.Workspace();
		const checked: string[] = [];
		try {
			window.isInAllowedContext = (block: any) => {
				checked.push(block.id);
				return originalContextCheck(block);
			};
			const process = workspace.newBlock('txt_process');
			const inside = workspace.newBlock('txt_wait', 'inside');
			const outside = workspace.newBlock('txt_stop_all', 'outside');
			const removed = workspace.newBlock('txt_wait', 'removed');
			process.getInput('DO').connection.connect(inside.previousConnection);
			await flush();
			await new Promise(resolve => setTimeout(resolve, 20));
			checked.length = 0;

			const move = new Blockly.Events.BlockMove(outside);
			for (let index = 0; index < 50; index++) {
				workspace.fireChangeListener(move);
			}
			removed.dispose(false);
			assert.deepStrictEqual(checked, []);
			await Promise.resolve();
			assert.deepStrictEqual([...checked].sort(), ['inside', 'outside']);
			assert.strictEqual(inside.txtWarningMessages_['txt-orphan'], undefined);
			assert.ok(outside.txtWarningMessages_['txt-orphan']);
		} finally {
			window.isInAllowedContext = originalContextCheck;
			workspace.dispose();
		}
	});
});
