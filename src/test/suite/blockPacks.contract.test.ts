/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

const ROOT = path.join(__dirname, '..', '..', '..');
const EXAMPLES = path.join(ROOT, 'resources', 'block-pack-examples');

function readExample(name: string): any {
	return JSON.parse(fs.readFileSync(path.join(EXAMPLES, name), 'utf8'));
}

function runScript(relativePath: string): void {
	const filePath = path.join(ROOT, relativePath);
	// 包在函式內執行，避免重複載入時頂層 const 重複宣告
	vm.runInThisContext(`(function () {\n${fs.readFileSync(filePath, 'utf8')}\n})();`, { filename: filePath });
}

suite('Block pack WebView runtime contract', () => {
	let Blockly: any;
	let win: any;
	let generator: any;
	let originalGenerator: any;
	let originalBoard: string;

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
		// 每個 suite 都重新載入，讓積木包產生器註冊在這次建立的 arduinoGenerator 上
		if (Blockly.registry.hasItem(Blockly.registry.Type.SERIALIZER, 'customBlocks')) {
			Blockly.registry.unregister(Blockly.registry.Type.SERIALIZER, 'customBlocks');
		}
		runScript('media/blockly/blockPacks.js');
		generator = win.arduinoGenerator;
	});

	suiteTeardown(() => {
		win.blockPacks?.activatePacks([]);
		win.arduinoGenerator = originalGenerator;
		win.currentBoard = originalBoard;
	});

	setup(() => {
		win.currentBoard = 'esp32';
		win.blockPacks.activatePacks([]);
	});

	function buildProgram(workspace: any): any {
		const setupLoop = workspace.newBlock('arduino_setup_loop');
		const hot = workspace.newBlock('pack_dht11_when_hot');
		setupLoop.getInput('LOOP').connection.connect(hot.previousConnection);
		const print = workspace.newBlock('text_print');
		hot.getInput('DO').connection.connect(print.previousConnection);
		const distance = workspace.newBlock('pack_hc_sr04_distance');
		print.getInput('TEXT').connection.connect(distance.outputConnection);
		const second = workspace.newBlock('pack_dht11_read');
		const print2 = workspace.newBlock('text_print');
		hot.nextConnection.connect(print2.previousConnection);
		print2.getInput('TEXT').connection.connect(second.outputConnection);
		hot.setFieldValue('4', 'PIN');
		second.setFieldValue('4', 'PIN');
		second.setFieldValue('true', 'WHAT');
		distance.setFieldValue('5', 'TRIG');
		distance.setFieldValue('18', 'ECHO');
		return setupLoop;
	}

	test('registers pack blocks, generates code once per pack, and collects library dependencies', () => {
		const workspace = new Blockly.Workspace();
		try {
			win.blockPacks.setPacks(workspace, [readExample('dht11.sbpack.json'), readExample('hc-sr04.sbpack.json')]);
			buildProgram(workspace);
			const code = generator.workspaceToCode(workspace);
			assert.strictEqual(code.match(/#include <DHT\.h>/g)?.length, 1);
			assert.strictEqual(code.match(/float dht11Read\(/g)?.length, 1);
			assert.strictEqual(code.match(/float hcSr04Distance\(/g)?.length, 1);
			assert.match(code, /if \(dht11Read\(4, false\) > \(30\)\) \{/);
			assert.match(code, /Serial\.println\(hcSr04Distance\(5, 18\)\);/);
			assert.match(code, /Serial\.println\(dht11Read\(4, true\)\);/);
			assert.deepStrictEqual(generator.lib_deps_, [
				'adafruit/DHT sensor library@^1.4.6',
				'adafruit/Adafruit Unified Sensor@^1.1.14',
			]);
		} finally {
			workspace.dispose();
		}
	});

	test('non-ESP32 boards get comments and safe fallback values instead of pack code', () => {
		const workspace = new Blockly.Workspace();
		try {
			win.blockPacks.setPacks(workspace, [readExample('dht11.sbpack.json'), readExample('hc-sr04.sbpack.json')]);
			buildProgram(workspace);
			win.currentBoard = 'uno';
			const code = generator.workspaceToCode(workspace);
			assert.doesNotMatch(code, /DHT\.h|dht11Read\(|hcSr04Distance\(/);
			assert.match(code, /\/\/ \[block pack\] pack_dht11_when_hot is not supported on this board/);
			assert.match(code, /Serial\.println\(0 \/\* \[block pack\] pack_dht11_read is not supported on this board \*\/\);/);
			assert.deepStrictEqual(generator.lib_deps_, []);
		} finally {
			workspace.dispose();
		}
	});

	test('substitutes text, number, value and pin inputs safely', () => {
		const pack = {
			formatVersion: 1,
			id: 'demo',
			version: '1.0.0',
			defaultLocale: 'en',
			category: { name: 'Demo', colour: 120 },
			blocks: [
				{
					name: 'say',
					shape: 'statement',
					label: 'say {MSG} {TIMES} times at 100% on {PIN} plus {EXTRA}',
					inputs: [
						{ name: 'MSG', kind: 'text', default: 'hi' },
						{ name: 'TIMES', kind: 'number', default: 2, min: 1, max: 5 },
						{ name: 'PIN', kind: 'pin', mode: 'digital', direction: 'output' },
						{ name: 'EXTRA', kind: 'value', check: 'Number', default: 7 },
					],
				},
				{ name: 'sum', shape: 'value', output: 'Number', label: 'sum', inputs: [] },
				{ name: 'mix', shape: 'value', output: 'Number', label: 'mix', inputs: [] },
			],
			targets: {
				esp32: {
					setup: 'Serial.begin(115200);\ndelay(10);',
					blocks: { say: 'say({{MSG}}, {{TIMES}}, {{PIN}}, {{EXTRA}});', sum: '1 + 2', mix: 'f("(") + g(")")' },
				},
			},
		};
		const workspace = new Blockly.Workspace();
		try {
			win.blockPacks.setPacks(workspace, [pack]);
			const block = workspace.newBlock('pack_demo_say');
			assert.ok(!win.blockPacks.pinOptions(pack.blocks[0].inputs![2]).some(([, value]: string[]) => ['34', '35', '36', '39'].includes(value)));
			assert.match(block.inputList.map((input: any) => input.fieldRow.map((field: any) => field.getText()).join(' ')).join(' '), /100%/);
			block.setFieldValue('a "quoted"\\ line\nnext', 'MSG');
			block.setFieldValue(9, 'TIMES');
			generator.init(workspace);
			assert.strictEqual(generator.forBlock.pack_demo_say.call(block, block, generator), '// [Skipped] pack_demo_say must be inside setup(), loop(), or a function\n');
			const setupLoop = workspace.newBlock('arduino_setup_loop');
			setupLoop.getInput('SETUP').connection.connect(block.previousConnection);
			const sum = workspace.newBlock('pack_demo_sum');
			block.getInput('EXTRA').connection.connect(sum.outputConnection);
			const code = generator.workspaceToCode(workspace);
			assert.match(code, /say\("a \\"quoted\\"\\\\ line\\nnext", 5, 0, \(\(1 \+ 2\)\)\);/);
			assert.strictEqual(code.match(/\/\/ Block pack: demo\n {2}Serial\.begin\(115200\);\n {2}delay\(10\);/g)?.length, 1);
			sum.dispose();
			assert.match(generator.workspaceToCode(workspace), /say\(.*, \(7\)\);/);
			const mix = workspace.newBlock('pack_demo_mix');
			block.getInput('EXTRA').connection.connect(mix.outputConnection);
			assert.match(generator.workspaceToCode(workspace), /, \(\(f\("\("\) \+ g\("\)"\)\)\)\);/);
		} finally {
			workspace.dispose();
		}
	});

	test('the customBlocks serializer round-trips packs, is omitted when empty, and unregisters removed packs', () => {
		const first = new Blockly.Workspace();
		const second = new Blockly.Workspace();
		const empty = new Blockly.Workspace();
		try {
			const dht = readExample('dht11.sbpack.json');
			win.blockPacks.setPacks(first, [dht]);
			first.newBlock('pack_dht11_read');
			const saved = Blockly.serialization.workspaces.save(first);
			assert.strictEqual(saved.customBlocks.formatVersion, 1);
			assert.deepStrictEqual(saved.customBlocks.packs.map((pack: any) => pack.id), ['dht11']);
			win.blockPacks.activatePacks([]);
			assert.strictEqual(Blockly.Blocks.pack_dht11_read, undefined);
			Blockly.serialization.workspaces.load(saved, second);
			assert.deepStrictEqual(second.getAllBlocks(false).map((block: any) => block.type), ['pack_dht11_read']);
			assert.deepStrictEqual(Blockly.serialization.workspaces.save(second), saved);
			assert.strictEqual('customBlocks' in Blockly.serialization.workspaces.save(empty), false);
		} finally {
			first.dispose();
			second.dispose();
			empty.dispose();
		}
	});

	test('missing pack blocks become placeholders that keep the full original state and are restored later', () => {
		const dht = readExample('dht11.sbpack.json');
		const source = new Blockly.Workspace();
		const withoutPack = new Blockly.Workspace();
		try {
			win.blockPacks.setPacks(source, [dht, readExample('hc-sr04.sbpack.json')]);
			buildProgram(source);
			const original = Blockly.serialization.workspaces.save(source);
			const missing = JSON.parse(JSON.stringify(original));
			missing.customBlocks.packs = missing.customBlocks.packs.filter((pack: any) => pack.id !== 'dht11');
			win.blockPacks.activatePacks([]);
			Blockly.serialization.workspaces.load(win.blockPacks.prepareState(missing), withoutPack);
			const types = withoutPack.getAllBlocks(false).map((block: any) => block.type).sort();
			assert.deepStrictEqual(types, ['arduino_setup_loop', 'block_pack_placeholder_statement', 'block_pack_placeholder_value', 'text_print']);
			win.currentBoard = 'esp32';
			assert.match(generator.workspaceToCode(withoutPack), /\/\/ \[block pack\] missing pack_dht11_when_hot/);
			assert.match(generator.workspaceToCode(withoutPack), /Serial\.println\(0 \/\* \[block pack\] missing pack_dht11_read \*\/\);/);
			assert.strictEqual(win.blockPacks.countPackBlocks(withoutPack, 'dht11'), 2);
			assert.strictEqual(win.blockPacks.countPackBlocks(withoutPack, 'dht11', ['read']), 1);

			const saved = Blockly.serialization.workspaces.save(withoutPack);
			saved.customBlocks = { formatVersion: 1, packs: [dht, readExample('hc-sr04.sbpack.json')] };
			const restored = win.blockPacks.prepareState(saved);
			assert.strictEqual(JSON.stringify(restored.blocks), JSON.stringify(original.blocks));
		} finally {
			source.dispose();
			withoutPack.dispose();
		}
	});

	test('derives toolbox categories, contract entries and a code preview from a pack', () => {
		const dht = readExample('dht11.sbpack.json');
		const hc = readExample('hc-sr04.sbpack.json');
		const [category] = win.blockPacks.toolboxCategories([hc]);
		assert.strictEqual(category.kind, 'category');
		assert.strictEqual(category.colour, '200');
		assert.deepStrictEqual(category.contents, [{ kind: 'block', type: 'pack_hc_sr04_distance', fields: { TRIG: '4', ECHO: '5' } }]);
		const [, , ...rest] = win.blockPacks.toolboxCategories([dht])[0].contents;
		assert.deepStrictEqual(rest, []);
		assert.deepStrictEqual(win.blockPacks.toolboxCategories([dht])[0].contents[1].inputs, {
			LIMIT: { shadow: { type: 'math_number', fields: { NUM: 30 } } },
		});

		const entries = win.blockPacks.contractEntries([dht], [
			{ id: 'esp32', language: 'arduino' },
			{ id: 'uno', language: 'arduino' },
			{ id: 'cyberbrick', language: 'micropython' },
		]);
		const read = entries.find((entry: any) => entry.type === 'pack_dht11_read');
		assert.deepStrictEqual(read.boards, ['esp32', 'uno']);
		assert.deepStrictEqual(read.variants.esp32.fields[1], { name: 'WHAT', kind: 'dropdown', optionsMode: 'static', options: ['false', 'true'] });
		assert.ok(entries.some((entry: any) => entry.type === 'block_pack_placeholder_value'));

		const preview = win.blockPacks.previewCode(dht);
		assert.match(preview, /^#include <DHT\.h>/);
		assert.match(preview, /dht11Read\(4, false\);/);
		assert.match(preview, /if \(dht11Read\(4, false\) > \(30\)\) \{/);
	});

	test('the edit and preview WebViews load the block pack runtime after the generators', () => {
		const manager = fs.readFileSync(path.join(ROOT, 'src', 'webview', 'webviewManager.ts'), 'utf8');
		assert.strictEqual(manager.match(/media\/blockly\/blockPacks\.js/g)?.length, 2);
		for (const html of ['blocklyEdit.html', 'blocklyPreview.html']) {
			const source = fs.readFileSync(path.join(ROOT, 'media', 'html', html), 'utf8');
			const packIndex = source.indexOf('{blockPacksUri}');
			assert.ok(packIndex > source.indexOf('{arduinoGeneratorUri}'), html);
			assert.ok(packIndex > source.indexOf('{boardConfigsUri}'), html);
		}
	});

	suite('formatVersion 2 components (088)', () => {
		function lights(): any {
			return readExample('neopixel-lights.sbpack.json');
		}

		function program(workspace: any): { setupLoop: any; addSetup: (type: string, fields: Record<string, unknown>) => any; addLoop: (type: string, fields?: Record<string, unknown>) => any } {
			const setupLoop = workspace.newBlock('arduino_setup_loop');
			const append = (inputName: string, block: any) => {
				let last = setupLoop.getInputTargetBlock(inputName);
				if (!last) {
					setupLoop.getInput(inputName).connection.connect(block.previousConnection);
					return;
				}
				while (last.getNextBlock()) {
					last = last.getNextBlock();
				}
				last.nextConnection.connect(block.previousConnection);
			};
			const create = (type: string, fields: Record<string, unknown> = {}) => {
				const block = workspace.newBlock(type);
				for (const [name, value] of Object.entries(fields)) {
					block.setFieldValue(value, name);
				}
				return block;
			};
			return {
				setupLoop,
				addSetup: (type, fields) => {
					const block = create(type, fields);
					append('SETUP', block);
					return block;
				},
				addLoop: (type, fields) => {
					const block = create(type, fields);
					append('LOOP', block);
					return block;
				},
			};
		}

		test('one instance with default settings when no set-up block is placed', () => {
			const workspace = new Blockly.Workspace();
			try {
				win.blockPacks.setPacks(workspace, [lights()]);
				const { addLoop } = program(workspace);
				addLoop('pack_lights_set_pixel', { R: 10 });
				addLoop('pack_lights_clear');
				const code = generator.workspaceToCode(workspace);
				assert.strictEqual(code.match(/#include <Adafruit_NeoPixel\.h>/g)?.length, 1);
				assert.match(code, /namespace sbc_neopixel \{\nnamespace i_default \{\nAdafruit_NeoPixel strip\(8, 5, NEO_GRB \+ NEO_KHZ800\);/);
				assert.strictEqual(code.match(/void clearAll\(\)/g)?.length, 1);
				assert.match(code, /namespace sbp_lights \{\nnamespace i_default \{\nusing namespace sbc_neopixel::i_default;\nvoid setPixel\(float n, int r, int g, int b\) \{/);
				assert.match(code, /using namespace sbc_neopixel::i_default;\n {4}strip\.begin\(\);/);
				assert.match(code, /sbp_lights::i_default::setPixel\(\(0\), 10, 0, 0\);/);
				assert.match(code, /sbp_lights::i_default::clear\(\);/);
				assert.deepStrictEqual(generator.lib_deps_, ['adafruit/Adafruit NeoPixel@^1.12.3']);
			} finally {
				workspace.dispose();
			}
		});

		test('named instances each get their own objects, functions and set-up; the block picks one', () => {
			const workspace = new Blockly.Workspace();
			try {
				win.blockPacks.setPacks(workspace, [lights()]);
				const { addSetup, addLoop } = program(workspace);
				addSetup('packcomp_lights__neopixel', { NAME: 'left', PIN: '18', COUNT: 12 });
				addSetup('packcomp_lights__neopixel', { NAME: '右燈', PIN: '19', COUNT: 4 });
				const duplicate = addSetup('packcomp_lights__neopixel', { NAME: 'left', PIN: '21', COUNT: 1 });
				addLoop('pack_lights_set_pixel', { INSTANCE_NEOPIXEL: 'left' });
				addLoop('pack_lights_set_pixel', { INSTANCE_NEOPIXEL: '右燈' });
				const missing = addLoop('pack_lights_clear', { INSTANCE_NEOPIXEL: 'gone' });
				assert.strictEqual(missing.getFieldValue('INSTANCE_NEOPIXEL'), 'gone');
				const code = generator.workspaceToCode(workspace);
				const right = 'i_' + code.match(/sbp_lights::(i_[0-9a-f]{8})::setPixel/)![1].slice(2);
				assert.match(code, /namespace i_left \{\nAdafruit_NeoPixel strip\(12, 18, /);
				assert.match(code, new RegExp(`namespace ${right} \\{\\nAdafruit_NeoPixel strip\\(4, 19, `));
				assert.doesNotMatch(code, /strip\(1, 21/);
				assert.strictEqual(code.match(/void setPixel\(/g)?.length, 2);
				assert.match(code, /\{ \/\/ left\n {4}using namespace sbc_neopixel::i_left;/);
				assert.match(code, /\{ \/\/ 右燈\n/);
				assert.match(code, /sbp_lights::i_left::setPixel\(/);
				assert.match(code, /\/\/ \[Skipped\] pack_lights_clear: the selected component name is not set up in setup\(\)/);
				assert.doesNotMatch(code, /i_default/);
				assert.deepStrictEqual(
					duplicate.getField('NAME') && win.blockPacks.isPackBlockType('packcomp_lights__neopixel'),
					true
				);
			} finally {
				workspace.dispose();
			}
		});

		test('two packs with the same component share one copy; different content gets prefixed namespaces', () => {
			const other = lights();
			other.id = 'party';
			other.category = { name: 'Party', colour: 10 };
			const workspace = new Blockly.Workspace();
			try {
				win.blockPacks.setPacks(workspace, [lights(), other]);
				const { addLoop } = program(workspace);
				addLoop('pack_lights_set_pixel');
				addLoop('pack_party_set_pixel');
				let code = generator.workspaceToCode(workspace);
				assert.strictEqual(code.match(/namespace sbc_neopixel \{/g)?.length, 1);
				assert.strictEqual(code.match(/Adafruit_NeoPixel strip\(/g)?.length, 1);
				assert.strictEqual(code.match(/strip\.begin\(\);/g)?.length, 1);
				assert.deepStrictEqual(win.blockPacks.packNotices([lights(), other]), []);

				other.components[0].targets.esp32.declarations = 'Adafruit_NeoPixel strip({{COUNT}}, {{PIN}}, NEO_RGB + NEO_KHZ800);';
				other.components[0].targets.esp32.libDeps = ['adafruit/Adafruit NeoPixel@^2.0.0'];
				win.blockPacks.setPacks(workspace, [lights(), other]);
				code = generator.workspaceToCode(workspace);
				assert.match(code, /namespace sbc_lights__neopixel \{/);
				assert.match(code, /namespace sbc_party__neopixel \{/);
				assert.doesNotMatch(code, /namespace sbc_neopixel \{/);
				assert.deepStrictEqual(win.blockPacks.packNotices([lights(), other]), [
					{ code: 'COMPONENT_DIVERGED', component: 'neopixel', packs: ['lights', 'party'] },
					{ code: 'LIB_DEP_CONFLICT', library: 'adafruit/Adafruit NeoPixel', packs: ['lights', 'party'] },
				]);
			} finally {
				workspace.dispose();
			}
		});

		test('library versions in the same major merge to the highest', () => {
			assert.deepStrictEqual(win.blockPacks.mergeLibDeps(['a/B@^1.2.0', 'a/B@1.10.1', 'c/D@^1.0.0', 'a/B@^1.4.4']), {
				libDeps: ['a/B@1.10.1', 'c/D@^1.0.0'],
				conflicts: [],
			});
			assert.deepStrictEqual(win.blockPacks.mergeLibDeps(['a/B@^1.2.0', 'a/B@^2.0.0']), {
				libDeps: ['a/B@^1.2.0', 'a/B@^2.0.0'],
				conflicts: ['a/B'],
			});
		});

		test('a block function brings along the block functions it calls, in pack order', () => {
			const pack = lights();
			pack.blocks.push({ name: 'half', shape: 'value', output: 'Number', label: 'half', inputs: [] });
			pack.targets.esp32.functions.half = { name: 'half', body: '  return 0.5;' };
			pack.targets.esp32.functions.clear.body = '  setPixel(half(), 0, 0, 0);';
			const workspace = new Blockly.Workspace();
			try {
				win.blockPacks.setPacks(workspace, [pack]);
				const { addSetup, addLoop } = program(workspace);
				addSetup('packcomp_lights__neopixel', { NAME: 'back\\', PIN: '18', COUNT: 12 });
				addLoop('pack_lights_clear').setFieldValue('back\\', 'INSTANCE_NEOPIXEL');
				const code = generator.workspaceToCode(workspace);
				const position = (text: string) => {
					assert.ok(code.includes(text), `${text}\n${code}`);
					return code.indexOf(text);
				};
				// 沒用零件的函式在積木包層級，其餘依積木包順序，呼叫時都已宣告
				assert.ok(position('float half() {') < position('void setPixel('));
				assert.ok(position('void setPixel(') < position('void clear() {'));
				// 名稱結尾的反斜線不能把下一行變成註解
				assert.doesNotMatch(code, /\/\/[^\n]*\\\n/);
			} finally {
				workspace.dispose();
			}
		});

		test('deleting a part counts the set-up blocks that would become placeholders', () => {
			const workspace = new Blockly.Workspace();
			try {
				win.blockPacks.setPacks(workspace, [lights()]);
				const { addSetup } = program(workspace);
				addSetup('packcomp_lights__neopixel', { NAME: 'a' });
				assert.strictEqual(win.blockPacks.countPackBlocks(workspace, 'lights', [], ['neopixel']), 1);
				assert.strictEqual(win.blockPacks.countPackBlocks(workspace, 'lights', []), 0);
			} finally {
				workspace.dispose();
			}
		});

		test('set-up blocks outside setup() and removed packs keep the workspace loadable', () => {
			const workspace = new Blockly.Workspace();
			const restored = new Blockly.Workspace();
			try {
				win.blockPacks.setPacks(workspace, [lights()]);
				const { addLoop } = program(workspace);
				const loopy = addLoop('packcomp_lights__neopixel', { NAME: 'loopy' });
				// 新放的設定積木：腳位是作者指定的預設值，不是選單的第一個
				assert.strictEqual(loopy.getFieldValue('PIN'), '5');
				addLoop('pack_lights_clear');
				const code = generator.workspaceToCode(workspace);
				assert.match(code, /\/\/ \[Skipped\] packcomp_lights__neopixel must be inside setup\(\)/);
				assert.match(code, /sbp_lights::i_default::clear\(\);/);
				const saved = Blockly.serialization.workspaces.save(workspace);
				delete saved.customBlocks;
				win.blockPacks.activatePacks([]);
				Blockly.serialization.workspaces.load(win.blockPacks.prepareState(saved), restored);
				assert.deepStrictEqual(
					restored.getAllBlocks(true).map((block: any) => block.type).sort(),
					['arduino_setup_loop', 'block_pack_placeholder_statement', 'block_pack_placeholder_statement'].sort()
				);
			} finally {
				workspace.dispose();
				restored.dispose();
			}
		});

		test('version 1 packs keep their exact output next to version 2 packs', () => {
			const workspace = new Blockly.Workspace();
			const alone = new Blockly.Workspace();
			try {
				win.blockPacks.setPacks(alone, [readExample('dht11.sbpack.json'), readExample('hc-sr04.sbpack.json')]);
				buildProgram(alone);
				const before = generator.workspaceToCode(alone);
				win.blockPacks.setPacks(workspace, [readExample('dht11.sbpack.json'), readExample('hc-sr04.sbpack.json'), lights()]);
				buildProgram(workspace);
				assert.strictEqual(generator.workspaceToCode(workspace), before);
				assert.match(win.blockPacks.previewCode(lights()), /void setPixel\(float n, int r, int g, int b\) \{/);
			} finally {
				workspace.dispose();
				alone.dispose();
			}
		});
	});
});
