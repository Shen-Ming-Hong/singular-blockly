/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { validateBlockPack } from '../../services/blockPackValidator';

const ROOT = path.join(__dirname, '..', '..', '..');

function runScript(relativePath: string): void {
	const filePath = path.join(ROOT, relativePath);
	vm.runInThisContext(`(function () {\n${fs.readFileSync(filePath, 'utf8')}\n})();`, { filename: filePath });
}

/** 依英文後援字串代入 {0}，與 WebView 的 formatBlockPackMessage 相同 */
function formatMessage(_key: string, fallback: string, ...args: unknown[]): string {
	return fallback.replace(/\{(\d+)\}/g, (match, index) => (args[Number(index)] === undefined ? match : String(args[Number(index)])));
}

suite('Block designer WebView contract', () => {
	let Blockly: any;
	let win: any;
	let designer: any;
	let generator: any;
	let originalGenerator: any;
	let originalBoard: string;
	const restoreGlobals: Array<() => void> = [];

	function setGlobal(name: string, value: unknown): void {
		const g = global as any;
		const had = Object.prototype.hasOwnProperty.call(g, name);
		const previous = g[name];
		g[name] = value;
		restoreGlobals.push(() => {
			if (had) {g[name] = previous;}
			else {delete g[name];}
		});
	}

	suiteSetup(() => {
		const { loadRuntime } = require(path.join(ROOT, 'scripts', 'generate-skill-contract.js'));
		Blockly = (global as any).Blockly?.Blocks?.arduino_setup_loop ? (global as any).Blockly : loadRuntime().Blockly;
		win = (global as any).window;
		originalGenerator = win.arduinoGenerator;
		originalBoard = win.currentBoard;
		delete win.arduinoGenerator;
		runScript('media/blockly/generators/arduino/index.js');
		runScript('media/blockly/generators/arduino/text.js');
		runScript('media/blockly/generators/arduino/math.js');
		runScript('media/blockly/generators/arduino/logic.js');
		// 每個 suite 都重新載入，讓積木包產生器註冊在這次建立的 arduinoGenerator 上
		if (Blockly.registry.hasItem(Blockly.registry.Type.SERIALIZER, 'customBlocks')) {
			Blockly.registry.unregister(Blockly.registry.Type.SERIALIZER, 'customBlocks');
		}
		runScript('media/blockly/blockPacks.js');
		generator = win.arduinoGenerator;
		setGlobal('formatBlockPackMessage', formatMessage);
		if (!(global as any).document) {
			setGlobal('document', { readyState: 'complete', getElementById: () => null, addEventListener() {} });
		}
		runScript('media/js/blockDesigner.js');
		designer = win.blockDesigner.internals;
		designer.defineDesignBlocks();
	});

	suiteTeardown(() => {
		win.blockPacks?.activatePacks([]);
		win.arduinoGenerator = originalGenerator;
		win.currentBoard = originalBoard;
		delete win.blockDesigner;
		restoreGlobals.reverse().forEach(restore => restore());
	});

	setup(() => {
		win.currentBoard = 'esp32';
		win.blockPacks.activatePacks([]);
	});

	/** 從起始設計加入零件後編譯 */
	function compile(addPieces: (root: any, append: (type: string, fields: Record<string, unknown>) => any) => void): any {
		const workspace = new Blockly.Workspace();
		try {
			Blockly.serialization.workspaces.load(designer.starterState('readSensor', 'read sensor'), workspace);
			const root = workspace.getTopBlocks(false).find((block: any) => block.type === 'bd_block');
			let last = root.getInput('PIECES').connection;
			while (last.targetBlock()) {last = last.targetBlock().nextConnection;}
			const append = (type: string, fields: Record<string, unknown>) => {
				const piece = workspace.newBlock(type);
				// CHECK 先設定，讓預設值欄位換成對應的型別
				if (fields.CHECK !== undefined) {piece.setFieldValue(fields.CHECK, 'CHECK');}
				for (const [name, value] of Object.entries(fields)) {piece.setFieldValue(value, name);}
				last.connect(piece.previousConnection);
				last = piece.nextConnection;
				return piece;
			};
			addPieces(root, append);
			return designer.compileDesign(root);
		} finally {
			workspace.dispose();
		}
	}

	function packFrom(compiled: any, body: string): any {
		return {
			formatVersion: 1,
			id: 'custom_1',
			version: '1.0.0',
			defaultLocale: 'en',
			category: { name: 'My blocks', colour: '#a5745b' },
			blocks: [compiled.block],
			targets: {
				esp32: {
					globals: designer.functionSource(compiled, body) + '\n',
					blocks: { [compiled.block.name]: compiled.template },
				},
			},
			designer: { formatVersion: 1, globals: '', blocks: [{ name: compiled.block.name, state: designer.starterState('readSensor', 'read sensor'), body }] },
		};
	}

	test('builds the function frame, call template and value defaults from the pieces', () => {
		const compiled = compile((_root, append) => {
			append('bd_value', { NAME: 'speed', CHECK: 'Number', DEFAULT: 42 });
			append('bd_value', { NAME: 'on', CHECK: 'Boolean', DEFAULT: 'false' });
			append('bd_value', { NAME: 'msg', CHECK: 'String', DEFAULT: 'hi' });
		});
		assert.deepStrictEqual(compiled.problems, []);
		assert.strictEqual(compiled.signature, 'float readSensor(int pin, float speed, bool on, String msg)');
		assert.strictEqual(compiled.template, 'readSensor({{PIN}}, {{SPEED}}, {{ON}}, {{MSG}})');
		assert.strictEqual(compiled.block.label, 'read sensor {PIN} {SPEED} {ON} {MSG}');
		assert.deepStrictEqual(
			compiled.block.inputs.slice(1).map((input: any) => [input.name, input.check, input.default]),
			[
				['SPEED', 'Number', 42],
				['ON', 'Boolean', 'false'],
				['MSG', 'String', 'hi'],
			]
		);
		assert.deepStrictEqual(compiled.paramNames, { PIN: 'pin', SPEED: 'speed', ON: 'on', MSG: 'msg' });
	});

	test('a designed pack passes the import validator and generates the function once with the call', () => {
		const compiled = compile((_root, append) => {
			append('bd_value', { NAME: 'on', CHECK: 'Boolean', DEFAULT: 'false' });
		});
		const pack = packFrom(compiled, '  return analogRead(pin) * (on ? 2 : 1);\n');
		assert.deepStrictEqual(validateBlockPack(pack).ok ? [] : (validateBlockPack(pack) as any).errors, []);

		const [category] = win.blockPacks.toolboxCategories([pack]);
		assert.deepStrictEqual(category.contents[0].inputs, { ON: { shadow: { type: 'logic_boolean', fields: { BOOL: 'FALSE' } } } });

		const workspace = new Blockly.Workspace();
		try {
			win.blockPacks.setPacks(workspace, [pack]);
			const setupLoop = workspace.newBlock('arduino_setup_loop');
			const print = workspace.newBlock('text_print');
			setupLoop.getInput('LOOP').connection.connect(print.previousConnection);
			const read = workspace.newBlock('pack_custom_1_read_sensor');
			print.getInput('TEXT').connection.connect(read.outputConnection);
			read.setFieldValue('34', 'PIN');
			const code = generator.workspaceToCode(workspace);
			assert.strictEqual(code.match(/float readSensor\(int pin, bool on\) \{/g)?.length, 1);
			assert.match(code, /readSensor\(34, \(false\)\)/);
		} finally {
			workspace.dispose();
		}
	});

	test('a block with an inner statement returns bool and runs the inner blocks when true', () => {
		const compiled = compile((root, append) => {
			root.setFieldValue('statement', 'SHAPE');
			append('bd_statement', { NAME: 'DO' });
		});
		assert.deepStrictEqual(compiled.problems, []);
		assert.strictEqual(compiled.returnType, 'bool');
		assert.strictEqual(compiled.template, 'if (readSensor({{PIN}})) {\n{{DO}}}');
	});

	test('reports naming problems instead of producing invalid C++', () => {
		const compiled = compile((root, append) => {
			root.setFieldValue('statement', 'SHAPE');
			append('bd_number', { NAME: 'pin' });
			append('bd_dropdown', { NAME: 'mode', OPTIONS: ' , ' });
		});
		assert.deepStrictEqual(compiled.problems, ['Two pieces are both named "pin".', 'The menu "mode" needs at least one option.']);
	});

	test('checks return statements against the block shape', () => {
		const problems = designer.returnProblems;
		assert.deepStrictEqual(problems('float', '  return analogRead(pin);\n'), []);
		assert.deepStrictEqual(problems('float', '  // return 1;\n  delay(1);\n'), ['The function must return a number, but the code has no return.']);
		assert.deepStrictEqual(problems('bool', '  if (x) return;\n  return true;\n'), ['Every return needs a true/false value after it.']);
		assert.deepStrictEqual(problems('void', '  return 1;\n'), [
			'This block only does something, so return cannot have a value. Use return; or remove it.',
		]);
		assert.deepStrictEqual(problems('float', '  return "hot";\n'), ['A return gives the wrong kind of value. This block returns a number.']);
		for (const body of ['  return true;\n', '  return 0;\n', '  return -1.5;\n']) {
			assert.deepStrictEqual(problems('String', body), ['A return gives the wrong kind of value. This block returns a text.'], body);
		}
		assert.deepStrictEqual(problems('String', '  return String(analogRead(pin));\n'), []);
		assert.deepStrictEqual(problems('String', ''), []);
		assert.strictEqual(designer.functionSource({ notes: [], signature: 'String label()', returnType: 'String' }, ''), 'String label() {\n  return "";\n}');
	});

	test('blocks plugged into a removed input move to the top level instead of breaking the load', () => {
		const before = compile((_root, append) => append('bd_value', { NAME: 'speed', CHECK: 'Number', DEFAULT: 7 }));
		const after = compile(() => undefined);
		const oldPack = packFrom(before, '');
		const newPack = packFrom(after, '');
		const source = new Blockly.Workspace();
		const target = new Blockly.Workspace();
		try {
			win.blockPacks.setPacks(source, [oldPack]);
			const read = source.newBlock('pack_custom_1_read_sensor');
			read.moveBy(100, 50);
			const number = source.newBlock('math_number');
			number.setFieldValue(99, 'NUM');
			read.getInput('SPEED').connection.connect(number.outputConnection);
			const state = Blockly.serialization.workspaces.save(source);
			state.customBlocks = { formatVersion: 1, packs: [newPack] };
			Blockly.serialization.workspaces.load(win.blockPacks.prepareState(state), target);
			const types = target.getTopBlocks(false).map((block: any) => block.type).sort();
			assert.deepStrictEqual(types, ['math_number', 'pack_custom_1_read_sensor']);
			const moved = target.getTopBlocks(false).find((block: any) => block.type === 'math_number');
			assert.strictEqual(moved.getFieldValue('NUM'), 99);
		} finally {
			source.dispose();
			target.dispose();
		}
	});

	/** 依轉換出來的設計重建積木包，與設計器儲存時相同 */
	function packFromDesign(original: any, design: any): any {
		const workspace = new Blockly.Workspace();
		try {
			const compiledList = design.entries.map((entry: any) => {
				workspace.clear();
				Blockly.serialization.workspaces.load(entry.state, workspace);
				return designer.compileDesign(workspace.getTopBlocks(false).find((block: any) => block.type === 'bd_block'));
			});
			const functions = compiledList.map((compiled: any, index: number) => designer.functionSource(compiled, design.entries[index].body));
			const target = { ...original.targets.esp32 };
			target.globals = [design.globals, ...functions].filter(Boolean).join('\n\n') + '\n';
			target.blocks = Object.fromEntries(compiledList.map((compiled: any) => [compiled.block.name, compiled.template]));
			return {
				pack: {
					...original,
					blocks: compiledList.map((compiled: any) => compiled.block),
					targets: { esp32: target },
					designer: {
						formatVersion: 1,
						globals: design.globals,
						blocks: design.entries.map((entry: any, index: number) => ({ name: compiledList[index].block.name, state: entry.state, body: entry.body })),
					},
				},
				compiledList,
			};
		} finally {
			workspace.dispose();
		}
	}

	const localizeZh = (text: any) => (typeof text === 'string' ? text : text?.['zh-hant'] ?? text?.en ?? '');

	test('a pack written without the designer (for example by AI) opens as an editable design and keeps its blocks', () => {
		const original = {
			formatVersion: 1,
			id: 'card_reader',
			version: '1.0.0',
			author: 'AI',
			defaultLocale: 'zh-hant',
			category: { name: { 'zh-hant': '讀卡', en: 'Card reader' }, colour: 200 },
			blocks: [
				{ name: 'new_card', shape: 'value', output: 'Boolean', label: { 'zh-hant': '感應到新卡片', en: 'new card' }, tooltip: { en: 'tip' } },
				{
					name: 'blink_led',
					shape: 'statement',
					label: { 'zh-hant': '閃爍 {PIN} {TIMES} 次', en: 'blink {PIN} {TIMES} times' },
					inputs: [
						{ name: 'PIN', kind: 'pin', direction: 'output' },
						{ name: 'TIMES', kind: 'number', default: 3, min: 1, max: 10 },
					],
				},
				{ name: 'forget_all', shape: 'statement', label: '清除全部' },
			],
			targets: {
				esp32: {
					includes: ['Preferences.h'],
					setup: 'readerBegin();',
					globals: [
						'Preferences store;',
						'bool readerSeen = false;',
						'',
						'void readerBegin() {',
						'  store.begin("reader", false);',
						'}',
						'',
						'// 讀到新卡片才回傳 true',
						'bool readerNewCard() {',
						'  if (readerSeen) { return false; }',
						'  readerSeen = true; // "}" 不算',
						'  return true;',
						'}',
						'',
						'void blinkLed(int pin, int times) {',
						'  for (int i = 0; i < times; i++) { digitalWrite(pin, HIGH); delay(100); digitalWrite(pin, LOW); delay(100); }',
						'}',
						'',
						'void readerForget() {',
						'  store.clear();',
						'}',
						'',
					].join('\n'),
					blocks: {
						new_card: 'readerNewCard()',
						blink_led: 'blinkLed({{PIN}}, {{TIMES}});\n',
						forget_all: 'readerForget();\n',
					},
				},
			},
		};
		const design = designer.designFromPack(original, localizeZh);
		assert.strictEqual(design.ok, true, design.reason);
		// 只有這個積木用到的函式搬進設計器，可以直接改；被 setup 使用的函式留在共用區
		assert.strictEqual(design.entries[0].body, '  // 讀到新卡片才回傳 true\n  if (readerSeen) { return false; }\n  readerSeen = true; // "}" 不算\n  return true;\n');
		assert.match(design.entries[1].body, /for \(int i = 0; i < times; i\+\+\)/);
		assert.match(design.globals, /void readerBegin\(\)/);
		assert.doesNotMatch(design.globals, /readerNewCard|blinkLed|readerForget/);

		const { pack, compiledList } = packFromDesign(original, design);
		assert.deepStrictEqual(compiledList.flatMap((compiled: any) => compiled.problems), []);
		// 積木名稱與輸入名稱不變，已放在工作區的積木照常可用
		assert.deepStrictEqual(pack.blocks.map((block: any) => block.name), ['new_card', 'blink_led', 'forget_all']);
		assert.deepStrictEqual(pack.blocks[1].inputs.map((input: any) => [input.name, input.kind]), [['PIN', 'pin'], ['TIMES', 'number']]);
		assert.strictEqual(pack.blocks[0].output, 'Boolean');
		assert.deepStrictEqual(pack.blocks.map((block: any) => block.label), ['感應到新卡片', '閃爍 {PIN} {TIMES} 次', '清除全部']);
		assert.deepStrictEqual(validateBlockPack(pack).ok ? [] : (validateBlockPack(pack) as any).errors, []);

		const workspace = new Blockly.Workspace();
		try {
			win.blockPacks.setPacks(workspace, [pack]);
			const setupLoop = workspace.newBlock('arduino_setup_loop');
			const blink = workspace.newBlock('pack_card_reader_blink_led');
			setupLoop.getInput('LOOP').connection.connect(blink.previousConnection);
			blink.setFieldValue('2', 'PIN');
			blink.setFieldValue(5, 'TIMES');
			const forget = workspace.newBlock('pack_card_reader_forget_all');
			blink.nextConnection.connect(forget.previousConnection);
			const code = generator.workspaceToCode(workspace);
			assert.match(code, /blinkLed\(2, 5\);/);
			assert.match(code, /forgetAll\(\);/);
			assert.match(code, /void forgetAll\(\) \{\n {2}store\.clear\(\);\n\}/);
			assert.match(code, /readerBegin\(\);/);
		} finally {
			workspace.dispose();
		}
	});

	test('templates that are not a single function call become a function that runs the same code', () => {
		const original = {
			formatVersion: 1,
			id: 'misc',
			version: '1.0.0',
			defaultLocale: 'en',
			category: { name: 'Misc', colour: 120 },
			blocks: [
				{
					name: 'set_level',
					shape: 'statement',
					label: 'set {PIN} {LEVEL} say {MSG}',
					inputs: [
						{ name: 'PIN', kind: 'pin', direction: 'output' },
						{ name: 'LEVEL', kind: 'dropdown', options: [['on', 'HIGH'], ['off', 'LOW']] },
						{ name: 'MSG', kind: 'text', default: 'hi' },
					],
				},
				{ name: 'when_pressed', shape: 'statement', label: 'when pressed {DO}', inputs: [{ name: 'DO', kind: 'statement' }] },
				{ name: 'half', shape: 'value', output: 'Number', label: 'half of {X}', inputs: [{ name: 'X', kind: 'value', check: 'Number' }] },
			],
			targets: {
				esp32: {
					globals: '',
					blocks: {
						set_level: 'digitalWrite({{PIN}}, {{LEVEL}});\nSerial.println({{MSG}});\n',
						when_pressed: 'if (digitalRead(0) == LOW) {\n{{DO}}}\n',
						half: '{{X}} / 2.0',
					},
				},
			},
		};
		const design = designer.designFromPack(original, (text: any) => text);
		assert.strictEqual(design.ok, true, design.reason);
		assert.strictEqual(design.entries[0].body, '  digitalWrite(pin, (level == 1 ? LOW : HIGH));\n  Serial.println(msg.c_str());\n');
		assert.strictEqual(design.entries[1].body, '  return digitalRead(0) == LOW;\n');
		assert.strictEqual(design.entries[2].body, '  return x / 2.0;\n');
		const { pack, compiledList } = packFromDesign(original, design);
		assert.deepStrictEqual(compiledList.flatMap((compiled: any) => compiled.problems), []);
		assert.deepStrictEqual(pack.blocks.map((block: any) => block.name), ['set_level', 'when_pressed', 'half']);
		assert.strictEqual(pack.targets.esp32.blocks.when_pressed, 'if (whenPressed()) {\n{{DO}}}');
		assert.deepStrictEqual(validateBlockPack(pack).ok ? [] : (validateBlockPack(pack) as any).errors, []);
	});

	test('a pack the designer cannot represent is reported instead of opened', () => {
		const pack = {
			formatVersion: 1,
			id: 'odd',
			version: '1.0.0',
			defaultLocale: 'en',
			category: { name: 'Odd', colour: 0 },
			blocks: [{ name: 'any_value', shape: 'value', label: 'value', output: null }],
			targets: { esp32: { blocks: { any_value: '1' } } },
		};
		assert.strictEqual(designer.designFromPack(pack, (text: any) => text).ok, false);
	});
	/** 設計器草稿：一個積木、一個零件範本 */
	function componentDraft(template: any, compiled: any, body: string): any {
		const component = template.make();
		return {
			id: 'custom_1',
			version: '1.0.0',
			shared: { includes: [], libDeps: [], declarations: '', helpers: '', setup: '' },
			components: [component],
			entries: [{ state: designer.starterState('readSensor', 'read sensor'), body, components: [component.id] }],
		};
	}

	const draftOptions = { name: 'My parts', colour: '#a5745b', locale: 'en', localize: (text: any) => text };

	test('every starter part template saves as a valid format 2 pack whose blocks reach the part (088)', () => {
		const compiled = compile(() => {});
		for (const template of designer.COMPONENT_TEMPLATES) {
			const draft = componentDraft(template, compiled, '  return 0;\n');
			const pack = designer.packFromDraft(draft, [compiled], draftOptions);
			const result = validateBlockPack(pack);
			assert.deepStrictEqual(result.ok ? [] : (result as any).errors, [], template.key);
			assert.strictEqual(pack.formatVersion, 2);
			assert.strictEqual(pack.targets.esp32.blocks, undefined);
			assert.deepStrictEqual(pack.targets.esp32.functions.read_sensor, { name: 'readSensor', body: '  return 0;', params: { PIN: 'pin' } });
			assert.deepStrictEqual(pack.blocks[0].components, [draft.components[0].id]);

			const workspace = new Blockly.Workspace();
			try {
				win.blockPacks.setPacks(workspace, [pack]);
				const setupLoop = workspace.newBlock('arduino_setup_loop');
				const print = workspace.newBlock('text_print');
				setupLoop.getInput('LOOP').connection.connect(print.previousConnection);
				const read = workspace.newBlock('pack_custom_1_read_sensor');
				print.getInput('TEXT').connection.connect(read.outputConnection);
				const code = generator.workspaceToCode(workspace);
				const id = draft.components[0].id;
				// 沒放設定積木時用預設值的 i_default；函式放在積木包與零件實例的命名空間
				assert.match(code, new RegExp(`namespace sbc_${id} \\{`), template.key);
				assert.match(code, /sbp_custom_1::i_default::readSensor\(/, template.key);
				assert.doesNotMatch(code, /\{\{[A-Z]/, template.key);
			} finally {
				workspace.dispose();
			}
		}
	});

	test('without parts the designer still saves format 1, and a format 2 pack reopens with its bodies and parts (088)', () => {
		const compiled = compile(() => {});
		const v1 = designer.packFromDraft(
			{ id: 'custom_1', version: '1.0.0', shared: { includes: [], libDeps: [], declarations: '', helpers: '', setup: '' }, components: [], entries: [{ state: designer.starterState('readSensor', 'read sensor'), body: '  return 1;\n', components: [] }] },
			[compiled],
			draftOptions
		);
		assert.strictEqual(v1.formatVersion, 1);
		assert.strictEqual(v1.components, undefined);
		assert.strictEqual(v1.targets.esp32.blocks.read_sensor, 'readSensor({{PIN}})');

		const neopixel = designer.COMPONENT_TEMPLATES.find((item: any) => item.key === 'neopixel');
		const pack = designer.packFromDraft(componentDraft(neopixel, compiled, '  return strip.numPixels();\n'), [compiled], draftOptions);
		const { designer: _design, ...withoutDesign } = pack;
		const design = designer.designFromPack(withoutDesign, (text: any) => text);
		assert.strictEqual(design.ok, true, design.reason);
		assert.strictEqual(design.entries[0].body, '  return strip.numPixels();\n');
		assert.deepStrictEqual(design.entries[0].components, ['neopixel']);
		const reopened = designer.componentFromPack(pack.components[0], (text: any) => text);
		assert.strictEqual(reopened.target.declarations, 'Adafruit_NeoPixel strip({{COUNT}}, {{PIN}}, NEO_GRB + NEO_KHZ800);');
		assert.deepStrictEqual(reopened.target.libDeps, ['adafruit/Adafruit NeoPixel@^1.12.3']);
	});

	test('the shipped NeoPixel example opens in the designer (088)', () => {
		const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'block-pack-examples', 'neopixel-lights.sbpack.json'), 'utf8'));
		const design = designer.designFromPack(example, (text: any) => (typeof text === 'object' ? text.en : text));
		assert.strictEqual(design.ok, true, design.reason);
		assert.deepStrictEqual(design.entries.map((entry: any) => entry.components), [['neopixel'], ['neopixel']]);
	});

	test('opening and saving a hand-written format 2 pack keeps every translation of its parts (088)', () => {
		const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'block-pack-examples', 'neopixel-lights.sbpack.json'), 'utf8'));
		const localize = (text: any) => (typeof text === 'object' ? text['zh-hant'] : text);
		const original = example.components[0];
		assert.deepStrictEqual(designer.componentToPack(designer.componentFromPack(original, localize)), original);
		// 改過的標籤才換成新文字
		const edited = designer.componentFromPack(original, localize);
		edited.settings[0].label = '資料腳位';
		assert.strictEqual(designer.componentToPack(edited).settings[0].label, '資料腳位');
		assert.deepStrictEqual(designer.componentToPack(edited).settings[1].label, original.settings[1].label);
	});

	test('only helper definitions clash with a block function, not method calls of the same name (088)', () => {
		assert.strictEqual(designer.definesFunction('void clearAll() {\n  strip.clear();\n  if (clear()) {\n  }\n}', 'clear'), false);
		assert.strictEqual(designer.definesFunction('int a;\nvoid clear() {\n}', 'clear'), true);
		assert.strictEqual(designer.definesFunction('const char *clear(int a, int b)\n{\n}', 'clear'), true);
	});
});
