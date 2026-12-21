/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import {
	blockPackLibDeps,
	getBlockPackBlockType,
	parseBlockPack,
	validateBlockPack,
	validateBlockPackSnapshot,
} from '../../services/blockPackValidator';

const ROOT = path.join(__dirname, '..', '..', '..');
const EXAMPLES = path.join(ROOT, 'resources', 'block-pack-examples');
const SCHEMA = path.join(ROOT, 'media', 'schemas', 'block-pack.schema.json');

function readExample(name: string): any {
	return JSON.parse(fs.readFileSync(path.join(EXAMPLES, name), 'utf8'));
}

function minimalPack(): any {
	return {
		formatVersion: 1,
		id: 'buzzer',
		version: '1.0.0',
		defaultLocale: 'en',
		category: { name: 'Buzzer', colour: 30 },
		blocks: [
			{
				name: 'beep',
				shape: 'statement',
				label: 'beep on {PIN} for {MS} ms',
				inputs: [
					{ name: 'PIN', kind: 'pin', mode: 'digital', direction: 'output' },
					{ name: 'MS', kind: 'number', default: 100, min: 1, max: 5000 },
				],
			},
		],
		targets: { esp32: { blocks: { beep: 'tone({{PIN}}, 440, {{MS}});\n' } } },
	};
}

function designerSection(): any {
	return {
		formatVersion: 1,
		globals: '',
		blocks: [
			{
				name: 'beep',
				state: {
					blocks: {
						languageVersion: 0,
						blocks: [{ type: 'bd_block', fields: { SHAPE: 'statement' }, inputs: { PIECES: { block: { type: 'bd_text', fields: { TEXT: 'beep' } } } } }],
					},
				},
				body: '  tone(pin, 440, ms);\n',
			},
		],
	};
}

function codes(value: unknown): string[] {
	const result = validateBlockPack(value);
	return result.ok ? [] : result.errors.map(error => `${error.code}@${error.path}`);
}

suite('Block pack validator', () => {
	test('accepts the shipped examples and a minimal pack', () => {
		assert.deepStrictEqual(codes(minimalPack()), []);
		for (const name of ['hc-sr04.sbpack.json', 'dht11.sbpack.json', 'neopixel-lights.sbpack.json']) {
			assert.deepStrictEqual(codes(readExample(name)), [], name);
		}
	});

	test('rejects each invalid example with a stable error code and path', () => {
		const expected: Record<string, string[]> = {
			'unsupported-board.sbpack.json': ['UNSUPPORTED_BOARD@targets.uno'],
			'unknown-template-input.sbpack.json': ['UNKNOWN_TEMPLATE_INPUT@targets.esp32.blocks.beep'],
			'label-mismatch.sbpack.json': ['LABEL_INPUT_MISMATCH@blocks[0].label'],
			'url-lib-dep.sbpack.json': ['INVALID_LIB_DEP@targets.esp32.libDeps[0]'],
		};
		for (const [name, errors] of Object.entries(expected)) {
			assert.deepStrictEqual(codes(readExample(path.join('invalid', name))), errors, name);
		}
	});

	test('reports structural errors', () => {
		const pack = minimalPack();
		pack.extra = true;
		pack.blocks[0].inputs.push({ name: 'PIN', kind: 'statement' });
		pack.blocks[0].label = 'beep on {PIN} for {MS} ms';
		delete pack.targets.esp32.blocks.beep;
		const result = codes(pack);
		assert.ok(result.includes('UNKNOWN_FIELD@extra'));
		assert.ok(result.includes('DUPLICATE_NAME@blocks[0].inputs[2].name'));
		assert.ok(result.includes('MISSING_TEMPLATE@targets.esp32.blocks.beep'));

		assert.deepStrictEqual(codes({ ...minimalPack(), formatVersion: 99 }), ['UNSUPPORTED_FORMAT_VERSION@formatVersion']);
		assert.deepStrictEqual(codes({ ...minimalPack(), formatVersion: 2 }), ['UNKNOWN_FIELD@targets.esp32.blocks', 'MISSING_TEMPLATE@targets.esp32.functions.beep']);
		assert.deepStrictEqual(codes({ ...minimalPack(), id: 'Bad-Id' }), ['INVALID_VALUE@id']);

		const analogOutput = minimalPack();
		analogOutput.blocks[0].inputs[0].mode = 'analog';
		assert.deepStrictEqual(codes(analogOutput), ['INVALID_VALUE@blocks[0].inputs[0].direction']);

		const outputOnStatement = minimalPack();
		outputOnStatement.blocks[0].output = 'Number';
		assert.deepStrictEqual(codes(outputOnStatement), ['INVALID_VALUE@blocks[0].output']);
	});

	test('localized labels must include the default locale and every input once in each language', () => {
		const pack = minimalPack();
		pack.blocks[0].label = { 'zh-hant': '在 {PIN} 嗶 {MS} 毫秒' };
		assert.deepStrictEqual(codes(pack), ['MISSING_FIELD@blocks[0].label.en']);
		pack.blocks[0].label = { en: 'beep on {PIN} for {MS} ms', ja: '{PIN} で鳴らす' };
		assert.deepStrictEqual(codes(pack), ['LABEL_INPUT_MISMATCH@blocks[0].label']);
		pack.blocks[0].label = { en: 'beep on {PIN} for {MS} ms', xx: 'x {PIN} {MS}' };
		assert.deepStrictEqual(codes(pack), ['INVALID_VALUE@blocks[0].label.xx']);
	});

	test('parses text with size and JSON checks', () => {
		assert.deepStrictEqual(parseBlockPack('{').ok, false);
		assert.deepStrictEqual(parseBlockPack(' '.repeat(256 * 1024 + 1)).ok, false);
		assert.strictEqual(parseBlockPack(JSON.stringify(minimalPack())).ok, true);
	});

	test('validates project snapshots and rejects duplicate pack ids', () => {
		const pack = { ...minimalPack(), importedAt: '2026-10-22T03:00:00Z', sourceName: 'buzzer.sbpack.json' };
		assert.strictEqual(validateBlockPackSnapshot({ formatVersion: 1, packs: [pack] }).ok, true);
		const duplicate = validateBlockPackSnapshot({ formatVersion: 1, packs: [pack, pack] });
		assert.strictEqual(duplicate.ok, false);
		assert.deepStrictEqual(!duplicate.ok && duplicate.errors, [{ code: 'DUPLICATE_NAME', path: 'customBlocks.packs[1].id' }]);
		assert.strictEqual(validateBlockPackSnapshot({ packs: [] }).ok, false);
	});

	test('derives block types and library dependencies', () => {
		assert.strictEqual(getBlockPackBlockType('hc_sr04', 'distance'), 'pack_hc_sr04_distance');
		assert.deepStrictEqual(blockPackLibDeps(readExample('dht11.sbpack.json')), [
			'adafruit/DHT sensor library@^1.4.6',
			'adafruit/Adafruit Unified Sensor@^1.1.14',
		]);
		assert.deepStrictEqual(blockPackLibDeps(minimalPack()), []);
	});

	test('the authoring schema agrees with the validator on every example', () => {
		const Ajv2020 = require('ajv/dist/2020').default;
		const validate = new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(fs.readFileSync(SCHEMA, 'utf8')));
		for (const name of ['hc-sr04.sbpack.json', 'dht11.sbpack.json', 'neopixel-lights.sbpack.json']) {
			assert.strictEqual(validate(readExample(name)), true, `${name}: ${JSON.stringify(validate.errors)}`);
		}
		const v2WithTemplates = readExample('neopixel-lights.sbpack.json');
		v2WithTemplates.targets.esp32.blocks = { clear: 'x();' };
		assert.strictEqual(validate(v2WithTemplates), false);
		const v2BadLib = readExample('neopixel-lights.sbpack.json');
		v2BadLib.components[0].targets.esp32.libDeps = ['https://example.com/a.zip'];
		assert.strictEqual(validate(v2BadLib), false);
		assert.strictEqual(validate({ ...minimalPack(), components: [] }), false);
		assert.strictEqual(validate(minimalPack()), true);
		// Schema 無法表達跨欄位規則（標籤與模板引用），其餘結構錯誤必須同樣被拒絕
		for (const name of ['unsupported-board.sbpack.json', 'url-lib-dep.sbpack.json']) {
			assert.strictEqual(validate(readExample(path.join('invalid', name))), false, name);
		}
		const designed = { ...minimalPack(), category: { name: 'Buzzer', colour: '#a5745b' }, designer: designerSection() };
		assert.strictEqual(validate(designed), true, JSON.stringify(validate.errors));
		assert.strictEqual(validate({ ...minimalPack(), category: { name: 'Buzzer', colour: 'red' } }), false);
	});

	test('accepts hex category colours and the designer section, and rejects malformed ones', () => {
		assert.deepStrictEqual(codes({ ...minimalPack(), category: { name: 'Buzzer', colour: '#A5745b' } }), []);
		assert.deepStrictEqual(codes({ ...minimalPack(), category: { name: 'Buzzer', colour: '#abc' } }), ['INVALID_VALUE@category.colour']);
		assert.deepStrictEqual(codes({ ...minimalPack(), designer: designerSection() }), []);

		const withNullBody = designerSection();
		withNullBody.blocks[0].body = null;
		assert.deepStrictEqual(codes({ ...minimalPack(), designer: withNullBody }), []);

		const broken = designerSection();
		broken.formatVersion = 2;
		broken.blocks[0].extra = 1;
		broken.blocks[0].name = 'Bad Name';
		broken.blocks[0].state = 'not an object';
		assert.deepStrictEqual(codes({ ...minimalPack(), designer: broken }), [
			'UNSUPPORTED_FORMAT_VERSION@designer.formatVersion',
			'UNKNOWN_FIELD@designer.blocks[0].extra',
			'INVALID_VALUE@designer.blocks[0].name',
			'INVALID_VALUE@designer.blocks[0].state',
			'INVALID_VALUE@designer.blocks',
		]);

		// 設計狀態只能有設計器積木，且每個積木都要有一份設計
		const foreign = designerSection();
		foreign.blocks[0].state.blocks.blocks[0].inputs.PIECES.block.type = 'text_print';
		assert.deepStrictEqual(codes({ ...minimalPack(), designer: foreign }), ['INVALID_VALUE@designer.blocks[0].state']);
		const noRoot = designerSection();
		noRoot.blocks[0].state = { blocks: { languageVersion: 0, blocks: [] } };
		assert.deepStrictEqual(codes({ ...minimalPack(), designer: noRoot }), ['INVALID_VALUE@designer.blocks[0].state']);
		assert.deepStrictEqual(codes({ ...minimalPack(), designer: { ...designerSection(), blocks: [] } }), ['INVALID_VALUE@designer.blocks']);

		const huge = designerSection();
		huge.blocks[0].state = { padding: 'x'.repeat(100001) };
		assert.deepStrictEqual(codes({ ...minimalPack(), designer: huge }), ['INVALID_VALUE@designer.blocks[0].state']);
	});

	suite('formatVersion 2 components (088)', () => {
		function v2(): any {
			return readExample('neopixel-lights.sbpack.json');
		}

		test('accepts the component example and lists component libraries for the import confirmation', () => {
			assert.deepStrictEqual(codes(v2()), []);
			assert.deepStrictEqual(blockPackLibDeps(v2()), ['adafruit/Adafruit NeoPixel@^1.12.3']);
			const snapshot = validateBlockPackSnapshot({ formatVersion: 1, packs: [v2(), readExample('dht11.sbpack.json')] });
			assert.strictEqual(snapshot.ok, true);
		});

		test('version 1 packs cannot use version 2 fields', () => {
			const pack = { ...minimalPack(), components: [] };
			assert.deepStrictEqual(codes(pack), ['UNKNOWN_FIELD@components']);
			assert.deepStrictEqual(codes({ ...minimalPack(), formatVersion: 3 }), ['UNSUPPORTED_FORMAT_VERSION@formatVersion']);
		});

		test('rejects unknown or repeated components, reserved input names and call templates', () => {
			const pack = v2();
			pack.blocks[0].components = ['neopixel', 'neopixel', 'oled'];
			pack.targets.esp32.blocks = { clear: 'clearAll();' };
			delete pack.targets.esp32.functions.clear;
			assert.deepStrictEqual(codes(pack), [
				'UNKNOWN_COMPONENT@blocks[0].components[1]',
				'UNKNOWN_COMPONENT@blocks[0].components[2]',
				'UNKNOWN_FIELD@targets.esp32.blocks',
				'MISSING_TEMPLATE@targets.esp32.functions.clear',
			]);
			const reserved = v2();
			reserved.blocks[0].inputs[0].name = 'INSTANCE_X';
			reserved.blocks[0].label = 'set pixel {INSTANCE_X} red {R} green {G} blue {B}';
			assert.deepStrictEqual(codes(reserved), ['INVALID_VALUE@blocks[0].inputs[0].name']);
		});

		test('checks functions: names, params and dropdown values', () => {
			const pack = v2();
			pack.targets.esp32.functions.clear.name = 'setPixel';
			pack.targets.esp32.functions.set_pixel.params = { N: 'index', R: 'int', MISSING: 'x' };
			assert.deepStrictEqual(codes(pack), [
				'INVALID_FUNCTION@targets.esp32.functions.set_pixel.params.R',
				'INVALID_FUNCTION@targets.esp32.functions.set_pixel.params.MISSING',
				'INVALID_FUNCTION@targets.esp32.functions.clear.name',
			]);
			const menu = v2();
			menu.blocks[1].inputs = [{ name: 'MODE', kind: 'dropdown', options: [['on', 'ON'], ['off', 'OFF']] }];
			menu.blocks[1].label = 'turn {MODE}';
			assert.deepStrictEqual(codes(menu), ['INVALID_FUNCTION@targets.esp32.functions.clear']);

		});

		test('checks component ids, settings and setting references', () => {
			const pack = v2();
			const component = pack.components[0];
			pack.components.push({ ...JSON.parse(JSON.stringify(component)) });
			component.settings.push({ name: 'NAME', kind: 'number', default: 1 }, { name: 'TEXT', kind: 'text', default: 'x' });
			component.settings[0].default = '99x';
			component.targets.esp32.setup = 'strip.begin({{SPEED}});';
			component.targets.esp32.libDeps = ['https://example.com/lib.zip'];
			component.instanceName = '1strip';
			assert.deepStrictEqual(codes(pack), [
				'INVALID_VALUE@components[0].instanceName',
				'INVALID_VALUE@components[0].settings[0].default',
				'DUPLICATE_NAME@components[0].settings[2].name',
				'INVALID_VALUE@components[0].settings[3].kind',
				'INVALID_LIB_DEP@components[0].targets.esp32.libDeps[0]',
				'UNKNOWN_TEMPLATE_INPUT@components[0].targets.esp32.setup',
				'DUPLICATE_NAME@components[1].id',
			]);
			const badId = v2();
			badId.components[0].id = 'neo__pixel';
			badId.blocks.forEach((block: any) => (block.components = []));
			assert.deepStrictEqual(codes(badId), ['INVALID_VALUE@components[0].id']);
		});
	});
});
