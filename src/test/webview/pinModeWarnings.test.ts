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
const PIN_BLOCKS = [
	'arduino_digital_write',
	'arduino_digital_read',
	'arduino_analog_write',
	'arduino_analog_read',
	'arduino_pullup',
	'arduino_pin_mode',
];
/** 超音波積木用兩個腳位，並且會自己設定與清除警告 */
const TEST_BLOCKS = [...PIN_BLOCKS, 'ultrasonic_sensor'];
const PINS = ['3', '5', 'A0'];

/** 以正式的 arduino.js、sensors.js 建立工作區；immediate 時還原成「每次 setMode 就掃一次」當作對照組。 */
function createEditor(immediate: boolean) {
	const isBlockly = (id: string) => id.includes(`${path.sep}node_modules${path.sep}blockly${path.sep}`);
	const cached = Object.entries(require.cache).filter(([id]) => isBlockly(id));
	cached.forEach(([id]) => delete require.cache[id]);
	const Blockly = require('blockly');
	Blockly.setLocale(require('blockly/msg/en'));
	Object.keys(require.cache).filter(isBlockly).forEach(id => delete require.cache[id]);
	cached.forEach(([id, module]) => {require.cache[id] = module;});

	// 沒有畫面的 Block 不保存警告，這裡照 BlockSvg 的規則記下來
	const warnings = new Map<string, string>();
	Blockly.Block.prototype.setWarningText = function (text: string | null) {
		if (text === null) {
			warnings.delete(this.id);
		} else {
			warnings.set(this.id, text);
		}
	};

	const workspace = new Blockly.Workspace();
	let scans = 0;
	const getAllBlocks = workspace.getAllBlocks;
	workspace.getAllBlocks = function (ordered: boolean) {
		scans++;
		return getAllBlocks.call(this, ordered);
	};
	const options = () => PINS.map(pin => [pin, pin]);
	const log = { info() {}, warn() {}, error() {}, debug() {} };
	const windowStub: any = {
		languageManager: { getMessage: (key: string, fallback?: string) => fallback ?? key },
		currentBoard: 'uno',
		BOARD_CONFIGS: { uno: { interruptPins: [['3', '3']] } },
		getCurrentBoard: () => 'uno',
		getBlocklyWorkspace: () => null, // 正式頁面載入 arduino.js 時還沒有工作區
		getDigitalPinOptions: options,
		getAnalogOutputRange: () => ({ min: 0, max: 255 }),
		getAnalogPinOptions: options,
		getPWMPinOptions: options,
		getPullupPinOptions: options,
		blocklyRuntime: { createImeSafeFieldTextInput: (value: string) => new Blockly.FieldTextInput(value) },
		log,
	};
	const context = vm.createContext({ Blockly, window: windowStub, log, console, setTimeout, clearTimeout, queueMicrotask });
	for (const file of ['arduino.js', 'sensors.js']) {
		const source = path.join(PROJECT_ROOT, 'media/blockly/blocks', file);
		vm.runInContext(fs.readFileSync(source, 'utf8'), context, { filename: source });
	}
	windowStub.getBlocklyWorkspace = () => workspace;
	const tracker = windowStub.pinModeTracker;
	if (immediate) {
		tracker.scheduleBlockWarnings = tracker.updateBlockWarnings;
	}
	const settle = async () => {
		for (let i = 0; i < 3; i++) {
			await new Promise(resolve => setTimeout(resolve, 0));
		}
	};
	return { Blockly, workspace, warnings, settle, resetScans: () => {scans = 0;}, scans: () => scans };
}

type Editor = ReturnType<typeof createEditor>;

function addBlock(editor: Editor, type: string, id: string, pin: string) {
	const fields = type === 'ultrasonic_sensor' ? { TRIG_PIN: pin, ECHO_PIN: PINS[(PINS.indexOf(pin) + 1) % PINS.length] } : { PIN: pin };
	return editor.Blockly.serialization.blocks.append({ type, id, fields }, editor.workspace, { recordUndo: true });
}

suite('Arduino pin mode warnings', () => {
	test('gives the same warnings as updating after every single event', async function () {
		this.timeout(20000);
		const editors = [createEditor(true), createEditor(false)];
		let seed = 7;
		const random = (max: number) => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return Math.floor((seed / 2147483648) * max);
		};
		let nextId = 0;
		let seenWarnings = 0;
		let seenPullupWarnings = 0;
		for (let round = 0; round < 60; round++) {
			// 一批多個動作：Blockly 會把它們的事件放在同一個 task 送出
			const actions: Array<(editor: Editor) => void> = [];
			for (let i = 0; i < 1 + random(4); i++) {
				const roll = random(10);
				const pick = random(1000);
				const pin = PINS[random(PINS.length)];
				if (roll < 5) {
					const type = TEST_BLOCKS[random(TEST_BLOCKS.length)];
					const id = `block-${nextId++}`;
					actions.push(editor => addBlock(editor, type, id, pin));
				} else if (roll < 8) {
					actions.push(editor => {
						const blocks = editor.workspace.getTopBlocks(false);
						const block = blocks[pick % (blocks.length || 1)];
						block?.setFieldValue(pin, block.type === 'ultrasonic_sensor' ? ['TRIG_PIN', 'ECHO_PIN'][pick % 2] : 'PIN');
					});
				} else if (roll < 9) {
					actions.push(editor => {
						const blocks = editor.workspace.getTopBlocks(false);
						blocks[pick % (blocks.length || 1)]?.dispose(false);
					});
				} else {
					actions.push(editor => editor.workspace.undo(false));
				}
			}
			const results = [];
			for (const editor of editors) {
				actions.forEach(action => action(editor));
				await editor.settle();
				// 已刪除積木的警告不會顯示
				results.push([...editor.warnings].filter(([id]) => editor.workspace.getBlockById(id)).sort());
			}
			// 超音波積木不會被「清除這個腳位的警告」清到，逐次更新時中途的提示會殘留；整批更新只能更少，不能多
			const isSonar = ([id]: [string, string]) => editors[0].workspace.getBlockById(id).type === 'ultrasonic_sensor';
			const [expected, actual] = results;
			assert.deepStrictEqual(actual.filter(item => !isSonar(item)), expected.filter(item => !isSonar(item)), `round ${round}`);
			const extra = actual.filter(item => isSonar(item) && !expected.some(other => other[0] === item[0] && other[1] === item[1]));
			assert.deepStrictEqual(extra, [], `round ${round}: extra ultrasonic warnings`);
			seenWarnings += results[0].length;
			seenPullupWarnings += results[0].filter(([, text]) => text.includes('內部上拉電阻')).length;
		}
		assert.ok(seenWarnings > 20, `the scenario must produce conflicts (${seenWarnings})`);
		assert.ok(seenPullupWarnings > 0, 'the scenario must cover the warning a pullup block sets itself');
		editors.forEach(editor => editor.workspace.dispose());
	});

	test('keeps the warning state an ultrasonic block sets itself, on both of its pins', async () => {
		const editor = createEditor(false);
		addBlock(editor, 'arduino_digital_read', 'read', '3');
		const sonar = addBlock(editor, 'ultrasonic_sensor', 'sonar', '3');
		await editor.settle();
		assert.strictEqual(editor.warnings.get('sonar'), undefined);
		sonar.setFieldValue('5', 'ECHO_PIN');
		sonar.updateEchoPinDropdown = () => {}; // 換板子後可能留著不支援中斷的腳位
		sonar.setFieldValue('TRUE', 'USE_INTERRUPT');
		await editor.settle();
		assert.strictEqual(editor.warnings.get('sonar'), 'ULTRASONIC_WARNING');
		editor.workspace.dispose();
	});

	test('a conflict found after an ultrasonic block cleared its own warning stays visible', async () => {
		for (const editor of [createEditor(true), createEditor(false)]) {
			addBlock(editor, 'arduino_digital_write', 'write', '3');
			addBlock(editor, 'ultrasonic_sensor', 'sonar', '3');
			editor.Blockly.serialization.blocks.append({ type: 'arduino_pin_mode', id: 'mode', fields: { PIN: '3', MODE: 'INPUT' } }, editor.workspace);
			await editor.settle();
			assert.match(editor.warnings.get('sonar') ?? '', /^Pin 3 is set to INPUT mode/);
			editor.workspace.dispose();
		}
	});

	test('scans the workspace once per batch of events, not once per pin block per event', async () => {
		const editor = createEditor(false);
		const blocks = Array.from({ length: 60 }, (_, i) => addBlock(editor, 'arduino_digital_write', `write-${i}`, PINS[i % 3]));
		await editor.settle();
		editor.resetScans();
		editor.Blockly.Events.setGroup(true);
		blocks.slice(0, 30).forEach(block => block.dispose(false));
		editor.Blockly.Events.setGroup(false);
		await editor.settle();
		// 逐次更新時是 30 個刪除事件 × 30 個剩下的積木 × 2 次掃描 = 1800
		assert.ok(editor.scans() <= 5, `scans: ${editor.scans()}`);
		editor.workspace.dispose();
	});
});
