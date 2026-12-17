/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as path from 'path';
import { validateFragment } from '../../../services/blockImport/fragmentProtocol';
import { BOARDS, robotMotionFragment } from './fixture';

const merge = require(path.resolve(__dirname, '../../../../media/js/blockFragmentMerge.js'));

const context = { extensionVersion: '0.104.0', boards: BOARDS };

function fragment(mutate?: (raw: any) => void): any {
	const raw = robotMotionFragment();
	mutate?.(raw);
	return validateFragment(raw, context);
}

function mainBlock(statements?: any): any {
	return { type: 'micropython_main', id: 'main', x: 0, y: 0, inputs: statements ? { MAIN: { block: statements } } : {} };
}

function workspace(roots: any[], variables: any[] = []): any {
	return { blocks: { languageVersion: 0, blocks: roots }, variables };
}

function fn(id: string, name: string, stack: any, data?: string): any {
	return {
		type: 'arduino_function',
		id,
		x: 0,
		y: 300,
		extraState: '<mutation xmlns="http://www.w3.org/1999/xhtml"></mutation>',
		fields: { NAME: name },
		...(data ? { data } : {}),
		inputs: stack ? { STACK: { block: stack } } : {},
	};
}

function call(name: string, next?: any): any {
	return {
		type: 'arduino_function_call',
		extraState: `<mutation xmlns="http://www.w3.org/1999/xhtml" version="1" name="${name}" has_return="false" return_type="void"></mutation>`,
		...(next ? { next: { block: next } } : {}),
	};
}

suite('Block fragment merge plan (spec 085)', () => {
	test('adds everything to an empty project and offers the main call', () => {
		const plan = merge.planMerge(fragment(), workspace([mainBlock()]));
		assert.deepStrictEqual(plan.entries.map((entry: any) => [entry.action, entry.finalName]), [
			['add', '走路'],
			['add', '立正'],
			['add', '執行動作'],
		]);
		assert.strictEqual(plan.mainEmpty, true);
		assert.strictEqual(plan.mainInput, 'MAIN');
		assert.strictEqual(plan.mainFunctionName, '執行動作');
		assert.deepStrictEqual(plan.variablesToCreate, [{ name: '速度', type: '' }]);
		assert.strictEqual(plan.blockCount, 13);
		for (const root of plan.newRoots) {
			assert.match(root.state.data, /^sbf1:academy:robot-motion#/);
			assert.ok(!('id' in root.state));
		}
		const merged = merge.buildMergedState(workspace([mainBlock()]), plan, { includeMainCall: true });
		const main = merged.blocks.blocks.find((root: any) => root.type === 'micropython_main');
		assert.strictEqual(merge.callName(main.inputs.MAIN.block), '執行動作');
		assert.strictEqual(merged.blocks.blocks.length, 4);
		assert.strictEqual(merged.variables.length, 1);
	});

	test('does not touch a main program that has content unless asked', () => {
		const existing = workspace([mainBlock({ type: 'cyberbrick_delay_ms', id: 'd1' })]);
		const plan = merge.planMerge(fragment(), existing);
		assert.strictEqual(plan.mainEmpty, false);
		const untouched = merge.buildMergedState(existing, plan, { includeMainCall: false });
		assert.deepStrictEqual(untouched.blocks.blocks[0], existing.blocks.blocks[0]);
		const ticked = merge.buildMergedState(existing, plan, { includeMainCall: true });
		const tail = ticked.blocks.blocks[0].inputs.MAIN.block.next.block;
		assert.strictEqual(merge.callName(tail), '執行動作');
		assert.strictEqual(existing.blocks.blocks[0].inputs.MAIN.block.next, undefined, 'current state not mutated');
	});

	test('sending the same source again only updates the tagged functions', () => {
		const first = merge.planMerge(fragment(), workspace([mainBlock()]));
		const roots = [mainBlock(call('執行動作'))];
		first.newRoots.forEach((root: any, index: number) => roots.push({ ...root.state, id: `f${index}`, x: 500, y: index * 100 }));
		const second = merge.planMerge(fragment(raw => {
			raw.definitions[0].block.inputs.STACK.block.inputs.ANGLE.shadow.fields.NUM = 75;
		}), workspace(roots, [{ name: '速度', type: '', id: 'v1' }]));
		assert.deepStrictEqual(second.entries.map((entry: any) => entry.action), ['update', 'reuse', 'reuse']);
		assert.deepStrictEqual(second.updates.map((update: any) => update.targetId), ['f0'], 'unchanged functions are left alone');
		assert.strictEqual(second.newRoots.length, 0);
		assert.deepStrictEqual(second.variablesToCreate, []);
		const merged = merge.buildMergedState(workspace(roots), second, {});
		const walk = merged.blocks.blocks.find((root: any) => root.id === 'f0');
		assert.strictEqual(walk.inputs.STACK.block.inputs.ANGLE.shadow.fields.NUM, 75);
		assert.strictEqual(walk.x, 500, 'position kept');
		assert.strictEqual(merged.blocks.blocks.length, roots.length, 'no new functions');
	});

	test('sending identical blocks again changes nothing, even after a rename on the first import', () => {
		// The project already had its own 立正, so the first import added 立正2.
		const own = fn('own', '立正', { type: 'cyberbrick_delay_ms', id: 'd' });
		const first = merge.planMerge(fragment(), workspace([mainBlock(), own]));
		assert.deepStrictEqual(first.entries.map((entry: any) => entry.finalName), ['走路', '立正2', '執行動作']);
		const roots = [mainBlock(), own];
		first.newRoots.forEach((root: any, index: number) => roots.push({ ...root.state, id: `f${index}`, x: 500, y: index * 100 }));
		const second = merge.planMerge(fragment(), workspace(roots, [{ name: '速度', type: '', id: 'v1' }]));
		assert.deepStrictEqual(second.entries.map((entry: any) => [entry.action, entry.finalName]), [
			['reuse', '走路'],
			['reuse', '立正2'],
			['reuse', '執行動作'],
		]);
		assert.deepStrictEqual(second.updates, []);
		assert.deepStrictEqual(second.newRoots, []);
		const merged = merge.buildMergedState(workspace(roots), second, {});
		assert.deepStrictEqual(merged.blocks.blocks, roots, 'the preview shows no change');
	});

	test('an update that renames the function renames calls already in the project', () => {
		const roots = [
			mainBlock(call('舊走路')),
			fn('f0', '舊走路', { type: 'cyberbrick_delay_ms' }, 'sbf1:academy:robot-motion#motion-walk'),
		];
		const plan = merge.planMerge(fragment(), workspace(roots));
		assert.strictEqual(plan.entries[0].action, 'update');
		assert.deepStrictEqual(plan.projectRenames, { 舊走路: '走路' });
		const merged = merge.buildMergedState(workspace(roots), plan, {});
		assert.strictEqual(merge.callName(merged.blocks.blocks[0].inputs.MAIN.block), '走路');
		assert.strictEqual(merged.blocks.blocks[1].fields.NAME, '走路');
	});

	test('same name and same content is reused', () => {
		const raw = robotMotionFragment();
		const stand = JSON.parse(JSON.stringify(raw.definitions[1].block.inputs.STACK.block));
		stand.id = 'x1';
		const roots = [mainBlock(), fn('mine', '立正', stand)];
		const plan = merge.planMerge(fragment(), workspace(roots));
		const entry = plan.entries.find((item: any) => item.key === 'motion-stand');
		assert.strictEqual(entry.action, 'reuse');
		assert.strictEqual(entry.targetId, 'mine');
		assert.ok(!plan.newRoots.some((root: any) => root.key === 'motion-stand'));
	});

	test('same name with different content is renamed and the fragment calls follow', () => {
		const roots = [mainBlock(), fn('mine', '走路', { type: 'cyberbrick_delay_ms', id: 'd' }), fn('mine2', '走路2', null)];
		const plan = merge.planMerge(fragment(), workspace(roots));
		const walk = plan.entries.find((item: any) => item.key === 'motion-walk');
		assert.strictEqual(walk.action, 'rename');
		assert.strictEqual(walk.finalName, '走路3');
		const main = plan.newRoots.find((root: any) => root.key === 'main');
		assert.strictEqual(merge.callName(main.state.inputs.STACK.block), '走路3');
		assert.strictEqual(merge.callName(main.state.inputs.STACK.block.next.block), '立正');
		const summary = merge.summarize(plan);
		assert.deepStrictEqual(summary.renamed, [{ from: '走路', to: '走路3' }]);
		assert.deepStrictEqual(summary.added, ['立正', '執行動作']);
	});

	test('main function name collisions follow the same rule', () => {
		const roots = [mainBlock(), fn('mine', '執行動作', { type: 'cyberbrick_delay_ms' })];
		const plan = merge.planMerge(fragment(), workspace(roots));
		assert.strictEqual(plan.mainFunctionName, '執行動作2');
		const merged = merge.buildMergedState(workspace(roots), plan, { includeMainCall: true });
		assert.strictEqual(merge.callName(merged.blocks.blocks[0].inputs.MAIN.block), '執行動作2');
	});

	test('variables are matched by name and type', () => {
		const plan = merge.planMerge(fragment(raw => {
			raw.variables = [{ name: '速度', type: '' }, { name: '速度', type: 'Number' }, { name: '角度', type: '' }];
		}), workspace([mainBlock()], [{ name: '速度', type: '', id: 'v1' }]));
		assert.deepStrictEqual(plan.variablesToCreate, [{ name: '速度', type: 'Number' }, { name: '角度', type: '' }]);
	});

	test('Arduino main programs get the call in LOOP', () => {
		const plan = merge.planMerge(fragment(raw => { raw.board = 'uno'; }), workspace([{ type: 'arduino_setup_loop', id: 'm', inputs: {} }]));
		assert.strictEqual(plan.mainInput, 'LOOP');
		assert.strictEqual(plan.mainEmpty, true);
	});

	test('call names with XML characters are escaped', () => {
		const state = merge.mainCallState({ mainFunctionName: 'a"<b>&' });
		assert.strictEqual(merge.callName(state), 'a"<b>&');
		assert.match(state.extraState, /name="a&quot;&lt;b&gt;&amp;"/);
	});

	test('fragmentBlockTypes lists every type', () => {
		assert.deepStrictEqual(merge.fragmentBlockTypes(fragment()).sort(), [
			'arduino_function',
			'arduino_function_call',
			'cyberbrick_delay_ms',
			'math_number',
			'x11_servo_180_angle',
		]);
	});
});
