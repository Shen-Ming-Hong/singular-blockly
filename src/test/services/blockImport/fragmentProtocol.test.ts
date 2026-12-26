/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import {
	FragmentError,
	MAX_FRAGMENT_BYTES,
	parseFragmentText,
	validateFragment,
} from '../../../services/blockImport/fragmentProtocol';
import { BOARDS, robotMotionFragment } from './fixture';

const context = { extensionVersion: '0.104.0', boards: BOARDS };

function expectCode(run: () => unknown, code: string, detail?: RegExp): void {
	try {
		run();
	} catch (error) {
		assert.ok(error instanceof FragmentError, `expected FragmentError, got ${String(error)}`);
		assert.strictEqual(error.code, code);
		if (detail) {
			assert.match(error.detail ?? '', detail);
		}
		return;
	}
	assert.fail(`expected ${code}`);
}

suite('Block fragment protocol (spec 085)', () => {
	test('accepts the contract example and drops ids, positions and data', () => {
		const raw = robotMotionFragment();
		raw.definitions[0].block.id = 'evil';
		raw.definitions[0].block.x = 10;
		raw.definitions[0].block.data = 'sbf1:other#x';
		raw.definitions[0].block.deletable = false;
		const fragment = validateFragment(raw, context);
		assert.strictEqual(fragment.board, 'cyberbrick');
		assert.strictEqual(fragment.source.key, 'academy:robot-motion');
		assert.strictEqual(fragment.definitions.length, 2);
		const block = fragment.definitions[0].block;
		for (const key of ['id', 'x', 'data', 'deletable']) {assert.ok(!(key in block), `${key} kept`);}
		assert.strictEqual(fragment.main?.functionName, '執行動作');
		assert.strictEqual(JSON.stringify([fragment.definitions, fragment.main]).match(/"type":/g)?.length, 12, 'every block is kept');
	});

	test('defaults main.functionName', () => {
		const raw = robotMotionFragment();
		delete raw.main.functionName;
		assert.strictEqual(validateFragment(raw, context).main?.functionName, '執行動作');
	});

	test('rejects unknown and unsupported top-level fields instead of ignoring them', () => {
		for (const field of ['workspace', 'customBlocks', 'txtVirtualControls', 'extra']) {
			const raw = robotMotionFragment();
			raw[field] = {};
			expectCode(() => validateFragment(raw, context), 'FRAGMENT_INVALID_FORMAT', new RegExp(field));
		}
	});

	test('rejects unknown nested fields', () => {
		const raw = robotMotionFragment();
		raw.source.url = 'https://example.com';
		expectCode(() => validateFragment(raw, context), 'FRAGMENT_INVALID_FORMAT', /source/);
		const raw2 = robotMotionFragment();
		raw2.definitions[0].block.icons = {};
		expectCode(() => validateFragment(raw2, context), 'FRAGMENT_INVALID_FORMAT', /icons/);
	});

	test('checks format, version and extension version', () => {
		const wrongFormat = robotMotionFragment();
		wrongFormat.format = 'other';
		expectCode(() => validateFragment(wrongFormat, context), 'FRAGMENT_INVALID_FORMAT', /format/);
		const newer = robotMotionFragment();
		newer.formatVersion = 2;
		expectCode(() => validateFragment(newer, context), 'FRAGMENT_UNSUPPORTED_VERSION');
		const fractional = robotMotionFragment();
		fractional.formatVersion = 1.5;
		expectCode(() => validateFragment(fractional, context), 'FRAGMENT_INVALID_FORMAT');
		const tooNew = robotMotionFragment();
		tooNew.minExtensionVersion = '0.104.1';
		expectCode(() => validateFragment(tooNew, context), 'FRAGMENT_EXTENSION_TOO_OLD');
		// A development host still reports the last released version, so it skips this check.
		assert.ok(validateFragment(tooNew, { ...context, skipMinExtensionVersion: true }));
		tooNew.minExtensionVersion = '0.104.0';
		assert.ok(validateFragment(tooNew, context));
		tooNew.minExtensionVersion = 'latest';
		expectCode(() => validateFragment(tooNew, context), 'FRAGMENT_INVALID_FORMAT');
	});

	test('checks the board id and source fields', () => {
		const board = robotMotionFragment();
		board.board = 'microbit';
		expectCode(() => validateFragment(board, context), 'FRAGMENT_INVALID_FORMAT', /board/);
		const title = robotMotionFragment();
		title.source.title = '一'.repeat(41);
		expectCode(() => validateFragment(title, context), 'FRAGMENT_INVALID_FORMAT', /title/);
		title.source.title = '一'.repeat(40);
		assert.ok(validateFragment(title, context));
		const key = robotMotionFragment();
		key.source.key = 'Academy';
		expectCode(() => validateFragment(key, context), 'FRAGMENT_INVALID_FORMAT', /source.key/);
	});

	test('checks definition keys, root type and main key', () => {
		const dup = robotMotionFragment();
		dup.definitions[1].key = dup.definitions[0].key;
		expectCode(() => validateFragment(dup, context), 'FRAGMENT_INVALID_FORMAT', /duplicate/);
		const mainDup = robotMotionFragment();
		mainDup.main.key = mainDup.definitions[0].key;
		expectCode(() => validateFragment(mainDup, context), 'FRAGMENT_INVALID_FORMAT', /main.key/);
		const badKey = robotMotionFragment();
		badKey.definitions[0].key = 'a b';
		expectCode(() => validateFragment(badKey, context), 'FRAGMENT_INVALID_FORMAT', /key/);
		const root = robotMotionFragment();
		root.definitions[0].block.type = 'controls_if';
		expectCode(() => validateFragment(root, context), 'FRAGMENT_INVALID_FORMAT', /block.type/);
		const none = robotMotionFragment();
		none.definitions = [];
		expectCode(() => validateFragment(none, context), 'FRAGMENT_INVALID_FORMAT', /definitions/);
	});

	test('rejects main program blocks and block pack blocks anywhere', () => {
		for (const type of ['micropython_main', 'arduino_setup_loop', 'txt_setup', 'pack_led_on']) {
			const raw = robotMotionFragment();
			raw.definitions[0].block.inputs.STACK.block.next.block.next.block = { type };
			expectCode(() => validateFragment(raw, context), 'FRAGMENT_INVALID_FORMAT', new RegExp(type));
		}
	});

	test('enforces limits', () => {
		const tooMany = robotMotionFragment();
		tooMany.definitions = Array.from({ length: 51 }, (_, index) => ({ key: `k${index}`, block: { type: 'arduino_function', fields: { NAME: `f${index}` } } }));
		expectCode(() => validateFragment(tooMany, context), 'FRAGMENT_LIMIT_EXCEEDED', /definitions/);

		const vars = robotMotionFragment();
		vars.variables = Array.from({ length: 101 }, (_, index) => ({ name: `v${index}`, type: '' }));
		expectCode(() => validateFragment(vars, context), 'FRAGMENT_LIMIT_EXCEEDED', /variables/);

		const text = robotMotionFragment();
		text.definitions[0].block.fields.NAME = 'a'.repeat(2001);
		expectCode(() => validateFragment(text, context), 'FRAGMENT_LIMIT_EXCEEDED', /text/);

		let deep: any = { type: 'math_number', fields: { NUM: 1 } };
		for (let i = 0; i < 205; i++) {deep = { type: 'math_arithmetic', inputs: { A: { block: deep } } };}
		const depth = robotMotionFragment();
		depth.definitions[0].block.inputs.STACK.block.inputs.ANGLE = { block: deep };
		expectCode(() => validateFragment(depth, context), 'FRAGMENT_LIMIT_EXCEEDED', /depth/);

		// A long next chain is not nesting, but it still counts toward the block total.
		let chain: any = { type: 'cyberbrick_delay_ms' };
		for (let i = 0; i < 5001; i++) {chain = { type: 'cyberbrick_delay_ms', next: { block: chain } };}
		const count = robotMotionFragment();
		count.definitions[0].block.inputs.STACK.block = chain;
		expectCode(() => validateFragment(count, context), 'FRAGMENT_LIMIT_EXCEEDED', /blocks/);
	});

	test('size and JSON errors from text', () => {
		expectCode(() => parseFragmentText('x'.repeat(MAX_FRAGMENT_BYTES + 1), context), 'FRAGMENT_TOO_LARGE');
		expectCode(() => parseFragmentText('{not json', context), 'FRAGMENT_INVALID_FORMAT', /json/);
		expectCode(() => parseFragmentText('[]', context), 'FRAGMENT_INVALID_FORMAT');
		const withBom = `﻿${JSON.stringify(robotMotionFragment())}`;
		assert.strictEqual(parseFragmentText(withBom, context).board, 'cyberbrick');
	});

	test('variable fields keep name and type only', () => {
		const raw = robotMotionFragment();
		raw.definitions[0].block.inputs.STACK.block.next.block.next.block = {
			type: 'variables_set',
			fields: { VAR: { name: '速度', type: '', id: 'hijack' } },
		};
		const fragment = validateFragment(raw, context);
		const block: any = fragment.definitions[0].block;
		assert.deepStrictEqual(block.inputs.STACK.block.next.block.next.block.fields.VAR, { name: '速度', type: '' });
	});

	test('variables[] from the academy site may carry an id and omit type', () => {
		// The academy motion designer writes Blockly's own variable shape, e.g. a "steps" loop.
		const raw = robotMotionFragment();
		raw.variables = [{ name: 'step', id: 'robot-motion-step-var' }];
		raw.definitions[0].block.inputs.STACK.block.next.block.next.block = {
			type: 'variables_set',
			fields: { VAR: { id: 'robot-motion-step-var' } },
		};
		const fragment = parseFragmentText(JSON.stringify(raw), context);
		assert.deepStrictEqual(fragment.variables, [{ name: 'step', type: '' }]);
		const block: any = fragment.definitions[0].block;
		assert.deepStrictEqual(block.inputs.STACK.block.next.block.next.block.fields.VAR, { name: 'step', type: '' });
	});

	test('variables[].id must be a short string and an unknown field id is still rejected', () => {
		for (const id of [12, '', 'x'.repeat(101)]) {
			const raw = robotMotionFragment();
			raw.variables = [{ name: 'step', type: '', id }];
			expectCode(() => validateFragment(raw, context), 'FRAGMENT_INVALID_FORMAT', /variables\[\]\.id/);
		}
		const raw = robotMotionFragment();
		raw.variables = [{ name: 'step', id: 'robot-motion-step-var' }];
		raw.definitions[0].block.inputs.STACK.block.next.block.next.block = {
			type: 'variables_set',
			fields: { VAR: { id: 'not-declared' } },
		};
		expectCode(() => validateFragment(raw, context), 'FRAGMENT_INVALID_FORMAT', /variable/);
	});

	test('the packaged product Skill schema matches the checks in the extension', () => {
		const schemaPath = path.resolve(
			__dirname,
			'../../../../resources/project-skills/singular-blockly/canonical/references/fragment.schema.json'
		);
		const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
		const contract = JSON.parse(
			fs.readFileSync(path.resolve(__dirname, '../../../../resources/project-skills/singular-blockly/canonical/references/block-contract.json'), 'utf8')
		);
		const contractBoards = contract.boards.map((board: { id: string }) => board.id).sort();
		assert.deepStrictEqual([...schema.properties.board.enum].sort(), contractBoards);
		assert.deepStrictEqual([...BOARDS].sort(), contractBoards);
		assert.strictEqual(schema.properties.format.const, 'singular-blockly-fragment');
		assert.strictEqual(schema.properties.formatVersion.const, 1);
		assert.strictEqual(schema.properties.source.properties.title.maxLength, 40);
		assert.strictEqual(schema.properties.definitions.maxItems, 50);
		assert.strictEqual(schema.properties.variables.maxItems, 100);
		assert.strictEqual(schema.additionalProperties, false);
	});
});
