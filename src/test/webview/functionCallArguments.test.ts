/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

const PROJECT_ROOT = path.join(__dirname, '..', '..', '..');

let Blockly: any;

/** 載入一份獨立的 Blockly 與正式的積木定義，不影響其他測試共用的那一份。 */
function loadBlocks(): void {
	const isBlockly = (id: string) => id.includes(`${path.sep}node_modules${path.sep}blockly${path.sep}`);
	const cached = Object.entries(require.cache).filter(([id]) => isBlockly(id));
	cached.forEach(([id]) => delete require.cache[id]);
	Blockly = require('blockly');
	Blockly.setLocale(require('blockly/msg/en'));
	Object.keys(require.cache).filter(isBlockly).forEach(id => delete require.cache[id]);
	cached.forEach(([id, module]) => {require.cache[id] = module;});

	const log = { info() {}, warn() {}, error() {}, debug() {} };
	const windowStub = {
		BLOCKLY_RUNTIME_CONFIG: { mode: 'edit', mediaUri: '', localeUris: {} },
		languageManager: { getMessage: (_key: string, fallback?: string) => fallback ?? '' },
		getCurrentBoard: () => 'uno',
		log,
		addEventListener() {},
		removeEventListener() {},
	};
	const document = { createElement: Blockly.utils.xml.createElement };
	const context = vm.createContext({ Blockly, window: windowStub, document, log, console, setTimeout, clearTimeout });
	for (const file of ['js/blocklyRuntime.js', 'blockly/blocks/functions.js']) {
		const source = path.join(PROJECT_ROOT, 'media', file);
		vm.runInContext(fs.readFileSync(source, 'utf8'), context, { filename: source });
	}
}

/** 建立函式 foo 與一個呼叫積木。 */
function createCall(args: string[], types: string[], inputs: Record<string, unknown>) {
	const workspace = new Blockly.Workspace();
	Blockly.serialization.workspaces.load({
		blocks: {
			languageVersion: 0,
			blocks: [
				{ type: 'arduino_function', id: 'def', fields: { NAME: 'foo' }, extraState: { version: 1, arguments: args, argumentTypes: types } },
				{ type: 'arduino_function_call', id: 'call', extraState: { version: 1, name: 'foo', arguments: args, argumentTypes: types }, inputs },
			],
		},
	}, workspace);

	const definition = workspace.getBlockById('def');
	const call = workspace.getBlockById('call');
	return {
		workspace,
		call,
		changeParameters(newArgs: string[], newTypes: string[]) {
			definition.arguments_ = newArgs;
			definition.argumentTypes_ = newTypes;
			call.updateFromFunctionBlock_();
		},
		value: (index: number, field = 'NUM') => call.getInputTargetBlock(`ARG${index}`)?.getFieldValue(field),
	};
}

const number = (value: number) => ({ shadow: { type: 'math_number', fields: { NUM: value } } });

suite('函式呼叫積木的參數值', () => {
	suiteSetup(loadBlocks);

	test('新增參數時，已填的數字保留', () => {
		const foo = createCall(['x'], ['int'], { ARG0: number(42) });
		foo.changeParameters(['x', 'y'], ['int', 'int']);
		assert.strictEqual(foo.value(0), 42);
		assert.strictEqual(foo.value(1), 0);
		assert.strictEqual(foo.call.getInputTargetBlock('ARG0').isShadow(), true);
	});

	test('刪除前面的參數時，後面參數的值跟著原本的參數', () => {
		const foo = createCall(['x', 'y'], ['int', 'int'], { ARG0: number(1), ARG1: number(2) });
		foo.changeParameters(['y'], ['int']);
		assert.strictEqual(foo.value(0), 2);
	});

	test('參數改名時值保留；型別換成文字時改用文字的預設值', () => {
		const foo = createCall(['x'], ['int'], { ARG0: number(42) });
		foo.changeParameters(['speed'], ['float']);
		assert.strictEqual(foo.value(0), 42);
		foo.changeParameters(['speed'], ['String']);
		assert.strictEqual(foo.value(0, 'TEXT'), '');
	});

	test('接上的積木與它底下已填的值都保留', () => {
		const foo = createCall(['x'], ['int'], { ARG0: { ...number(42), block: { type: 'math_number', id: 'real', fields: { NUM: 7 } } } });
		foo.changeParameters(['x', 'y'], ['int', 'int']);
		assert.strictEqual(foo.call.getInputTargetBlock('ARG0').id, 'real');
		foo.workspace.getBlockById('real').dispose();
		assert.strictEqual(foo.value(0), 42);
	});
});
