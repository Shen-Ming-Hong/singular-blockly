/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

type MessageListener = (event: { data: unknown }) => void;

function createRuntimeHarness() {
	const listeners = new Map<string, Set<(...args: any[]) => void>>();
	const postedMessages: any[] = [];
	let promptAdapter: ((message: string, defaultValue: string, callback: (value: string | null) => void) => void) | null = null;
	let confirmAdapter: ((message: string, callback: (confirmed: boolean) => void) => void) | null = null;
	let uuidSequence = 0;
	const focusTarget = { isConnected: true, focusCalls: 0, focus() { this.focusCalls++; } };
	const windowStub: any = {
		BLOCKLY_RUNTIME_CONFIG: { mode: 'edit', mediaUri: 'vscode-resource:/blockly/media/', localeUris: {} },
		crypto: { randomUUID: () => `uuid-${++uuidSequence}` },
		addEventListener(type: string, listener: (...args: any[]) => void) {
			const typeListeners = listeners.get(type) || new Set();
			typeListeners.add(listener);
			listeners.set(type, typeListeners);
		},
		removeEventListener(type: string, listener: (...args: any[]) => void) {
			listeners.get(type)?.delete(listener);
		},
	};
	class FieldTextInputStub {
		readonly delegatedEvents: unknown[] = [];

		constructor(
			readonly value: unknown,
			readonly validator?: unknown
		) {}

		onHtmlInputKeyDown_(event: unknown) {
			this.delegatedEvents.push(event);
		}
	}
	const blocklyStub: any = {
		FieldTextInput: FieldTextInputStub,
		fieldRegistry: { unregister() {}, register() {} },
		inject: () => ({ dispose() {} }),
		serialization: { workspaces: { save: () => ({}), load: () => undefined } },
		dialog: {
			setPrompt(adapter: typeof promptAdapter) { promptAdapter = adapter; },
			setConfirm(adapter: typeof confirmAdapter) { confirmAdapter = adapter; },
		},
	};
	const context = vm.createContext({
		window: windowStub,
		document: { activeElement: focusTarget },
		Blockly: blocklyStub,
		Date,
		Object,
		String,
		Map,
		Set,
		TypeError,
	});
	const runtimePath = path.join(__dirname, '..', '..', '..', 'media', 'js', 'blocklyRuntime.js');
	vm.runInContext(fs.readFileSync(runtimePath, 'utf8'), context, { filename: runtimePath });
	windowStub.blocklyRuntime.installDialogAdapter(
		{ postMessage: (message: unknown) => postedMessages.push(message) },
		() => 'cyberbrick'
	);

	return {
		windowStub,
		postedMessages,
		focusTarget,
		prompt(message: string, defaultValue: string, callback: (value: string | null) => void) {
			assert.ok(promptAdapter);
			promptAdapter!(message, defaultValue, callback);
		},
		confirm(message: string, callback: (confirmed: boolean) => void) {
			assert.ok(confirmAdapter);
			confirmAdapter!(message, callback);
		},
		dispatchMessage(data: unknown) {
			for (const listener of listeners.get('message') || []) {
				(listener as MessageListener)({ data });
			}
		},
	};
}

suite('Blockly IME-safe field contract', () => {
	test('組字按鍵保留給 IME，一般完成編輯按鍵交回 Blockly', () => {
		const harness = createRuntimeHarness();
		const validator = () => undefined;
		const field = harness.windowStub.blocklyRuntime.createImeSafeFieldTextInput('myFunction', validator);
		let preventDefaultCalls = 0;
		let stopPropagationCalls = 0;

		field.onHtmlInputKeyDown_({
			key: 'Enter',
			isComposing: true,
			preventDefault: () => preventDefaultCalls++,
			stopPropagation: () => stopPropagationCalls++,
		});
		field.onHtmlInputKeyDown_({ key: 'Process' });
		field.onHtmlInputKeyDown_({ key: 'Enter', keyCode: 229 });
		field.onHtmlInputKeyDown_({ key: 'Escape', which: 229 });
		harness.windowStub.isBlocklyTextInputCompositionActive = () => true;
		field.onHtmlInputKeyDown_({ key: 'Tab' });

		assert.strictEqual(field.delegatedEvents.length, 0);
		assert.strictEqual(preventDefaultCalls, 0, 'IME composition must keep its default browser behavior');
		assert.strictEqual(stopPropagationCalls, 0, 'IME composition must remain available to the browser input method');

		harness.windowStub.isBlocklyTextInputCompositionActive = () => false;
		for (const key of ['Enter', 'Escape', 'Tab']) {
			field.onHtmlInputKeyDown_({ key });
		}

		assert.deepStrictEqual(
			Array.from(field.delegatedEvents, (event: any) => event.key),
			['Enter', 'Escape', 'Tab']
		);
		assert.strictEqual(field.value, 'myFunction');
		assert.strictEqual(field.validator, validator);
	});
});

suite('Blockly dialog adapter contract', () => {
	test('prompt 以 request ID 配對取消結果，且重複結果只完成一次', () => {
		const harness = createRuntimeHarness();
		const results: Array<string | null> = [];
		harness.prompt('Variable name', 'speed', value => results.push(value));

		assert.deepStrictEqual(JSON.parse(JSON.stringify(harness.postedMessages[0])), {
			command: 'blocklyDialogPrompt',
			requestId: 'dlg-uuid-1',
			message: 'Variable name',
			defaultValue: 'speed',
			board: 'cyberbrick',
		});
		harness.dispatchMessage({ command: 'blocklyDialogPromptResult', requestId: 'dlg-uuid-1', value: null });
		harness.dispatchMessage({ command: 'blocklyDialogPromptResult', requestId: 'dlg-uuid-1', value: 'duplicate' });

		assert.deepStrictEqual(results, [null]);
		assert.strictEqual(harness.focusTarget.focusCalls, 1);
	});

	test('confirm 只接受同 ID 的 boolean result', () => {
		const harness = createRuntimeHarness();
		const results: boolean[] = [];
		harness.confirm('Delete?', confirmed => results.push(confirmed));
		const request = harness.postedMessages[0];

		harness.dispatchMessage({ command: 'blocklyDialogConfirmResult', requestId: request.requestId, confirmed: 'yes' });
		harness.dispatchMessage({ command: 'blocklyDialogConfirmResult', requestId: 'unknown', confirmed: true });
		assert.deepStrictEqual(results, []);

		harness.dispatchMessage({ command: 'blocklyDialogConfirmResult', requestId: request.requestId, confirmed: false });
		assert.deepStrictEqual(results, [false]);
	});

	test('confirm 有頁面內對話框時直接用它，不送給 Extension Host', async () => {
		const harness = createRuntimeHarness();
		const asked: string[] = [];
		harness.windowStub.blocklyRuntime.installDialogAdapter(
			{ postMessage: (message: unknown) => harness.postedMessages.push(message) },
			() => 'uno',
			{ confirm: (message: string) => { asked.push(message); return Promise.resolve(true); } }
		);
		const results: boolean[] = [];
		harness.confirm('Delete 3 blocks?', confirmed => results.push(confirmed));
		await new Promise(resolve => setImmediate(resolve));

		assert.deepStrictEqual(asked, ['Delete 3 blocks?']);
		assert.deepStrictEqual(results, [true]);
		assert.strictEqual(harness.postedMessages.length, 0);
	});

	test('prompt 有頁面內輸入框時直接用它，取消回傳 null', async () => {
		const harness = createRuntimeHarness();
		const asked: Array<[string, string]> = [];
		const answers = ['motor_speed', null];
		harness.windowStub.blocklyRuntime.installDialogAdapter(
			{ postMessage: (message: unknown) => harness.postedMessages.push(message) },
			() => 'uno',
			{ prompt: (message: string, defaultValue: string) => { asked.push([message, defaultValue]); return Promise.resolve(answers.shift()); } }
		);
		const results: Array<string | null> = [];
		harness.prompt('New variable name:', '', value => results.push(value));
		harness.prompt('Rename all "speed" variables to:', 'speed', value => results.push(value));
		await new Promise(resolve => setImmediate(resolve));

		assert.deepStrictEqual(asked, [['New variable name:', ''], ['Rename all "speed" variables to:', 'speed']]);
		assert.deepStrictEqual(results, ['motor_speed', null]);
		assert.strictEqual(harness.postedMessages.length, 0);
	});

	test('dispose 會取消所有 pending callbacks', () => {
		const harness = createRuntimeHarness();
		const promptResults: Array<string | null> = [];
		const confirmResults: boolean[] = [];
		harness.prompt('Name', '', value => promptResults.push(value));
		harness.confirm('Continue?', value => confirmResults.push(value));

		harness.windowStub.blocklyRuntime.disposeDialogAdapter();

		assert.deepStrictEqual(promptResults, [null]);
		assert.deepStrictEqual(confirmResults, [false]);
	});
});
