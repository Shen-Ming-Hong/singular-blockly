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

suite('函式呼叫積木只改參數名稱', () => {
	const NAMES = ['x', 'y', 'speed', 'angle', 'v', 'velocity', ''];
	const TYPES = ['int', 'float', 'String', 'bool'];

	suiteSetup(() => loadBlocks());

	/** 還原成每次都拆掉重建的做法，當作比對基準。 */
	function alwaysRebuild(call: any): void {
		call._isOnlyParameterRename = () => false;
	}

	/** 影子積木重建時會拿到新的 id，比對時拿掉。 */
	const snapshot = (foo: ReturnType<typeof createCall>) => ({
		saved: JSON.parse(JSON.stringify(Blockly.serialization.workspaces.save(foo.workspace), (key, value) => (key === 'id' ? undefined : value))),
		labels: foo.call.inputList.map((input: any) => input.fieldRow.map((field: any) => field.getText())),
		inline: foo.call.inputsInline,
		tooltip: foo.call.getTooltip(),
	});

	function seeded(seed: number) {
		let state = seed;
		return (limit: number) => {
			state = (state * 1103515245 + 12345) % 2147483648;
			return Math.floor((state / 2147483648) * limit);
		};
	}

	test('隨機改名、換型別、增減與調換參數，結果都和重建相同', () => {
		let renames = 0;
		for (let seed = 1; seed <= 40; seed++) {
			const random = seeded(seed);
			const inputs = () => ({ ARG0: number(42), ARG1: { ...number(3), block: { type: 'math_number', id: 'real', fields: { NUM: 7 } } } });
			const current = createCall(['x', 'y'], ['int', 'int'], inputs());
			const rebuilt = createCall(['x', 'y'], ['int', 'int'], inputs());
			alwaysRebuild(rebuilt.call);
			const rename = current.call._renameParameters;
			current.call._renameParameters = function (...args: unknown[]) {
				renames++;
				return rename.apply(this, args);
			};
			let names = ['x', 'y'];
			let types = ['int', 'int'];
			for (let step = 0; step < 25; step++) {
				names = [...names];
				types = [...types];
				const index = random(Math.max(1, names.length));
				const action = random(8);
				if (action < 5 && names.length) {
					names[index] = NAMES[random(NAMES.length)];
				} else if (action === 5 && names.length) {
					types[index] = TYPES[random(TYPES.length)];
					if (random(2)) {names[index] = NAMES[random(NAMES.length)];}
				} else if (action === 6 && names.length < 4) {
					names.push(NAMES[random(NAMES.length)]);
					types.push(TYPES[random(TYPES.length)]);
				} else if (names.length) {
					names.reverse();
					types.reverse();
				}
				current.changeParameters(names, types);
				rebuilt.changeParameters(names, types);
				assert.deepStrictEqual(snapshot(current), snapshot(rebuilt), `seed ${seed} step ${step}: ${JSON.stringify([names, types])}`);
			}
			current.workspace.dispose();
			rebuilt.workspace.dispose();
		}
		assert.ok(renames > 200, `只改名的路徑要真的跑到（${renames}）`);
	});

	test('改名不拆掉預設值積木，只送出一個不佔復原步驟的事件', async () => {
		const foo = createCall(['x', 'y'], ['int', 'int'], { ARG0: number(1), ARG1: number(2) });
		const shadow = foo.call.getInputTargetBlock('ARG0');
		const eventsDelivered = () => new Promise(resolve => setTimeout(resolve, 20));
		await eventsDelivered();
		const events: any[] = [];
		foo.workspace.addChangeListener((event: any) => events.push(event));
		foo.changeParameters(['speed', 'y'], ['int', 'int']);

		assert.strictEqual(foo.call.getInputTargetBlock('ARG0'), shadow);
		await eventsDelivered();
		const own = events.filter(event => event.blockId === 'call');
		assert.deepStrictEqual(own.map(event => [event.type, event.element, event.recordUndo]), [['change', 'mutation', false]]);
		assert.deepStrictEqual(JSON.parse(own[0].newValue).arguments, ['speed', 'y']);
		assert.strictEqual(foo.workspace.getUndoStack().filter((event: any) => event.blockId === 'call' && event.type === 'change').length, 0);
	});

	test('缺少預設值的舊積木改名時，照舊補上預設值', () => {
		const foo = createCall(['x'], ['int'], {});
		foo.call.getInput('ARG0').connection.setShadowState(null);
		foo.changeParameters(['speed'], ['int']);
		assert.strictEqual(foo.value(0), 0);
	});
});
