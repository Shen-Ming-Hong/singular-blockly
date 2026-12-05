import assert = require('assert');
import * as path from 'path';
import { describe, it } from 'mocha';

type Json = Record<string, any>;
interface DiffItem {
	key: string;
	kind: 'add' | 'mod' | 'del' | 'move';
	id: string;
	changes?: Array<{ field: string; oldValue: string | null; newValue: string | null }>;
}
interface Step {
	op: string;
	id?: string;
	key?: string;
	state?: Json;
	anchor?: Json;
	changes?: Array<{ field: string; value: string | null; raw: unknown }>;
}
interface BlockDiffCore {
	diff(left: Json, right: Json): { items: DiffItem[] };
	summarize(items: DiffItem[]): { add: number; mod: number; del: number; move: number };
	classifyBackupName(name: string): string;
	dateGroup(date: number | string, now: number): string;
	collapseAutoRuns(rows: Array<{ kind: string; group: string; name: string }>): Array<{ row: { name: string }; hidden: Array<{ name: string }> }>;
	mergeGhosts(left: Json, right: Json, items: DiffItem[], opts?: Json): { state: Json; ghosts: Set<string>; orphans: Set<string> };
	withRelated(left: Json, current: Json, keys: string[], opts?: Json): { keys: string[]; related: Array<{ key: string; keys: string[]; because: string; reason: string; name: string }> };
	planRestore(
		left: Json,
		current: Json,
		keys: string[]
	): { steps: Step[]; skipped: Array<{ key: string; reason: string }>; variables: Array<{ name: string; type: string; id: string }> };
}

const core = require(path.resolve(__dirname, '../../../media/js/blockDiffCore.js')) as BlockDiffCore;

// ---- tiny builders shaped like Blockly.serialization.workspaces.save() ----
const dw = (id: string, pin: string, level: string, next?: Json): Json => ({
	type: 'arduino_digital_write',
	id,
	fields: { PIN: pin },
	inputs: { VALUE: { shadow: { type: 'arduino_level', id: `${id}_lv`, fields: { LEVEL: level } } } },
	...(next ? { next: { block: next } } : {}),
});
const dl = (id: string, ms: number, next?: Json): Json => ({ type: 'arduino_delay', id, fields: { TIME: ms }, ...(next ? { next: { block: next } } : {}) });
const main = (setup?: Json, loop?: Json, x = 20, y = 20): Json => ({
	type: 'arduino_setup_loop',
	id: 'main',
	x,
	y,
	inputs: { ...(setup ? { SETUP: { block: setup } } : {}), ...(loop ? { LOOP: { block: loop } } : {}) },
});
const ws = (...blocks: Json[]): Json => ({ blocks: { languageVersion: 0, blocks } });
const kinds = (items: DiffItem[]) => items.map(i => i.key).sort();

describe('blockDiffCore.diff', () => {
	const left = ws(main(dl('d0', 100), dw('a', '13', 'HIGH', dl('b', 1000, dw('c', '13', 'LOW', dl('d', 1000))))));

	it('finds no change when only canvas position changes', () => {
		const right = ws(main(dl('d0', 100), dw('a', '13', 'HIGH', dl('b', 1000, dw('c', '13', 'LOW', dl('d', 1000)))), 400, 300));
		assert.deepStrictEqual(core.diff(left, right).items, []);
	});

	it('classifies add, mod (incl. shadow field), del and move', () => {
		// b moved from LOOP to SETUP, a pin changed, c level changed (shadow), d deleted, e (another type) added
		const right = ws(main(dl('d0', 100, dl('b', 1000)), dw('a', '12', 'HIGH', dw('c', '13', 'HIGH', dw('e', '7', 'LOW')))));
		const { items } = core.diff(left, right);
		assert.deepStrictEqual(kinds(items), ['add:e', 'del:d', 'mod:a', 'mod:c', 'move:b']);
		const modC = items.find(i => i.key === 'mod:c')!;
		assert.deepStrictEqual(modC.changes, [{ field: 'VALUE.LEVEL', oldValue: 'LOW', newValue: 'HIGH' }]);
		assert.deepStrictEqual(core.summarize(items), { add: 1, mod: 2, del: 1, move: 1 });
	});

	it('reports a reorder inside the same stack as a move, but not neighbours of an insertion', () => {
		const swapped = ws(main(dl('d0', 100), dl('b', 1000, dw('a', '13', 'HIGH', dw('c', '13', 'LOW', dl('d', 1000))))));
		assert.deepStrictEqual(kinds(core.diff(left, swapped).items), ['move:a']);
		const inserted = ws(main(dl('d0', 100), dw('a', '13', 'HIGH', dl('x', 5, dl('b', 1000, dw('c', '13', 'LOW', dl('d', 1000)))))));
		assert.deepStrictEqual(kinds(core.diff(left, inserted).items), ['add:x']);
	});

	it('reports the same block as both mod and move', () => {
		const right = ws(main(dl('d0', 100, dl('b', 7)), dw('a', '13', 'HIGH', dw('c', '13', 'LOW', dl('d', 1000)))));
		assert.deepStrictEqual(kinds(core.diff(left, right).items), ['mod:b', 'move:b']);
	});

	it('pairs a block with a new id by type and place, and keeps real additions', () => {
		const same = ws(main(dl('d0', 100), dw('a2', '13', 'HIGH', dl('b', 1000, dw('c', '13', 'LOW', dl('d', 1000))))));
		assert.deepStrictEqual(core.diff(left, same).items, []);
		const changed = ws(main(dl('d0', 100), dw('a2', '12', 'HIGH', dl('b', 1000, dw('c', '13', 'LOW', dl('d', 1000))))));
		assert.deepStrictEqual(kinds(core.diff(left, changed).items), ['mod:a2']);
		const pasted = ws(main(dl('d0', 100), dw('a', '13', 'HIGH', dw('a2', '13', 'HIGH', dl('b', 1000, dw('c', '13', 'LOW', dl('d', 1000)))))));
		assert.deepStrictEqual(kinds(core.diff(left, pasted).items), ['add:a2']);
	});

	it('matches a function saved in another file (all ids different) by its name', () => {
		const setVar = (id: string, varId: string, n: number, next?: Json): Json => ({
			type: 'variables_set',
			id,
			fields: { VAR: { id: varId } },
			inputs: { VALUE: { block: { type: 'math_number', id: `${id}_n`, fields: { NUM: n } } } },
			...(next ? { next: { block: next } } : {}),
		});
		const fn = (id: string, p: string, rows: Array<[string, number]>, x: number) => {
			let chain: Json | undefined;
			for (let i = rows.length - 1; i >= 0; i--) {
				chain = setVar(`${p}${i}`, `${p}v_${rows[i][0]}`, rows[i][1], chain);
			}
			return { type: 'procedures_defnoreturn', id, x, y: 0, fields: { NAME: '校正值' }, inputs: { STACK: { block: chain } } };
		};
		const vars = (p: string, names: string[]) => names.map(n => ({ id: `${p}v_${n}`, name: n }));
		const names = ['左踝', '左髖', '右踝', '右髖', '擺動', '傾斜', '每度', '步數'];
		const oldFn = fn('f_old', 'o', [['左踝', 90], ['左髖', 90], ['右踝', 90], ['右髖', 90], ['擺動', 20]], 0);
		// The old version also waited at the end; the new one dropped that wait
		let tail: Json = oldFn.inputs.STACK.block as Json;
		while (tail.next) {
			tail = tail.next.block;
		}
		tail.next = { block: dl('o_wait', 500) };
		const oldFile = { blocks: { languageVersion: 0, blocks: [oldFn] }, variables: vars('o', names) };
		const newFile = {
			blocks: { languageVersion: 0, blocks: [fn('f_new', 'n', [['左踝', 90], ['左髖', 95], ['右踝', 90], ['右髖', 90], ['傾斜', 15], ['每度', 5], ['步數', 4]], 300)] },
			variables: vars('n', names),
		};
		const { items } = core.diff(oldFile, newFile);
		assert.ok(!items.some(i => i.id === 'f_new' || i.id === 'f_old'), 'the function itself is the same block');
		assert.deepStrictEqual(items.filter(i => i.kind === 'del').map(i => i.id), ['o_wait']);
		assert.ok(items.find(i => i.key === 'mod:n1_n'), 'changed number shows as a change');
		assert.ok(!items.some(i => ['n0', 'n2', 'n3'].includes(i.id)), 'unchanged rows are not reported');
		assert.strictEqual(items.filter(i => i.kind === 'add').length + items.filter(i => i.kind === 'mod').length >= 3, true);

		// Restoring a removed row anchors to live (right-side) ids
		const plan = core.planRestore(oldFile, newFile, ['del:o_wait']);
		assert.deepStrictEqual(plan.steps[0].anchor, { afterId: 'n4' });
		// The ghost goes inside the live function, not to the top level
		const merged = core.mergeGhosts(oldFile, newFile, items);
		assert.strictEqual(merged.orphans.size, 0);
	});

	it('treats variable fields by id and mutations as values', () => {
		const v = (id: string, name: string, extra?: Json) => ws({ type: 'variables_set', id: 's', x: 0, y: 0, fields: { VAR: { id, name, type: '' } }, ...(extra ? { extraState: extra } : {}) });
		assert.deepStrictEqual(core.diff(v('v1', 'a'), v('v1', 'renamed')).items, []);
		assert.deepStrictEqual(kinds(core.diff(v('v1', 'a'), v('v2', 'b')).items), ['mod:s']);
		assert.deepStrictEqual(core.diff(v('v1', 'a', { n: 1 }), v('v1', 'a', { n: 2 })).items[0].changes![0].field, '@extraState');
	});

	it('ignores key order, empty lists and the format version in mutations', () => {
		const v = (extra: Json) => ws({ type: 'arduino_function_call', id: 'c', x: 0, y: 0, extraState: extra });
		assert.deepStrictEqual(core.diff(v({ name: 'f', version: 1, arguments: [] }), v({ name: 'f' })).items, []);
		assert.deepStrictEqual(kinds(core.diff(v({ name: 'f' }), v({ name: 'g' })).items), ['mod:c']);
	});

	it('handles empty and missing workspaces', () => {
		assert.deepStrictEqual(core.diff({}, ws()).items, []);
		assert.deepStrictEqual(kinds(core.diff({}, ws(dl('z', 1))).items), ['add:z']);
	});
});

describe('blockDiffCore helpers', () => {
	it('classifies backup names', () => {
		assert.strictEqual(core.classifyBackupName('auto_restore_20261203_101010'), 'before-restore');
		assert.strictEqual(core.classifyBackupName('auto_20261203_103000'), 'auto');
		assert.strictEqual(core.classifyBackupName('上課前備份'), 'manual');
	});

	it('groups dates by local day', () => {
		const now = new Date(2026, 11, 3, 15, 0).getTime();
		assert.strictEqual(core.dateGroup(new Date(2026, 11, 3, 0, 5).getTime(), now), 'today');
		assert.strictEqual(core.dateGroup(new Date(2026, 11, 2, 23, 59).getTime(), now), 'yesterday');
		assert.strictEqual(core.dateGroup(new Date(2026, 10, 28, 10, 0).getTime(), now), 'last7');
		assert.strictEqual(core.dateGroup(new Date(2026, 10, 20, 10, 0).getTime(), now), 'older');
	});

	it('collapses runs of three or more autos in the same group', () => {
		const rows = [
			{ name: 'm', kind: 'manual', group: 'today' },
			{ name: 'a1', kind: 'auto', group: 'today' },
			{ name: 'a2', kind: 'auto', group: 'today' },
			{ name: 'a3', kind: 'auto', group: 'today' },
			{ name: 'b1', kind: 'auto', group: 'yesterday' },
			{ name: 'b2', kind: 'auto', group: 'yesterday' },
		];
		const out = core.collapseAutoRuns(rows);
		assert.deepStrictEqual(out.map(e => [e.row.name, e.hidden.map(h => h.name)]), [['m', []], ['a1', ['a2', 'a3']], ['b1', []], ['b2', []]]);
	});
});

describe('blockDiffCore.mergeGhosts', () => {
	it('puts deleted blocks back after their old previous block, else into the input, else top level', () => {
		const left = ws(main(dl('s1', 1, dl('s2', 2)), dl('l1', 3, dl('l2', 4))), dl('free', 9));
		const right = ws(main(dl('s1', 1), undefined));
		const { items } = core.diff(left, right);
		const m = core.mergeGhosts(left, right, items);
		assert.deepStrictEqual([...m.ghosts].sort(), ['free', 'l1', 'l2', 's2']);
		const top = m.state.blocks.blocks;
		assert.strictEqual(top[0].inputs.SETUP.block.next.block.id, 's2');
		assert.strictEqual(top[0].inputs.LOOP.block.id, 'l1');
		assert.strictEqual(top[0].inputs.LOOP.block.next.block.id, 'l2');
		assert.ok(top.some((b: Json) => b.id === 'free'));
		assert.deepStrictEqual([...m.orphans], ['free']);
	});

	it('never duplicates ids: ghost shadows get new ids and kept children are not copied', () => {
		const left = ws(main(undefined, dw('a', '13', 'HIGH', dl('k', 1))));
		const right = ws(main(undefined, dl('k', 1)));
		const m = core.mergeGhosts(left, right, core.diff(left, right).items);
		const ids: string[] = [];
		const walk = (b: Json) => {
			if (!b) {
				return;
			}
			ids.push(b.id);
			for (const i of Object.values(b.inputs || {}) as Json[]) {
				if (i.shadow) {
					walk(i.shadow);
				}
				if (i.block && i.block !== i.shadow) {
					walk(i.block);
				}
			}
			walk(b.next && b.next.block);
		};
		m.state.blocks.blocks.forEach(walk);
		assert.strictEqual(new Set(ids).size, ids.length);
		assert.ok(ids.includes('sbghost:a_lv'));
	});
});

describe('blockDiffCore.planRestore', () => {
	const left = ws(main(dl('s1', 1, dl('s2', 2)), dw('a', '13', 'LOW', dl('b', 1000))));

	it('restores a deleted block after its previous block', () => {
		const current = ws(main(dl('s1', 1), dw('a', '13', 'LOW', dl('b', 1000))));
		const { steps } = core.planRestore(left, current, ['del:s2']);
		assert.strictEqual(steps.length, 1);
		assert.strictEqual(steps[0].op, 'insert');
		assert.deepStrictEqual(steps[0].anchor, { afterId: 's1' });
		assert.strictEqual(steps[0].state!.next, undefined);
	});

	it('falls back to the old input, then to top level', () => {
		const noPrev = ws(main(undefined, dw('a', '13', 'LOW', dl('b', 1000))));
		const plan = core.planRestore(left, noPrev, ['del:s2']);
		assert.deepStrictEqual(plan.steps[0].anchor, { parentId: 'main', input: 'SETUP' });
		const both = core.planRestore(left, noPrev, ['del:s1', 'del:s2']);
		assert.deepStrictEqual(both.steps.map(s => s.anchor), [{ parentId: 'main', input: 'SETUP' }, { afterId: 's1' }]);
		const gone = core.planRestore(ws(dl('x', 1, dl('y', 2))), ws(), ['del:y']);
		assert.strictEqual(gone.steps[0].anchor!.topLevel, true);
	});

	it('removes only an added block and restores field values with their raw form', () => {
		const current = ws(main(dl('s1', 1, dl('s2', 2)), dw('a', '13', 'HIGH', dl('n', 5, dl('b', 1000)))));
		const { steps } = core.planRestore(left, current, ['add:n', 'mod:a']);
		assert.deepStrictEqual(steps.map(s => s.op), ['setFields', 'remove']);
		assert.deepStrictEqual(steps[0].changes, [{ field: 'VALUE.LEVEL', value: 'LOW', raw: 'LOW' }]);
		assert.strictEqual(steps[1].id, 'n');
	});

	it('moves a block back and skips stale keys', () => {
		const current = ws(main(dl('s1', 1, dl('s2', 2, dl('b', 1000))), dw('a', '13', 'LOW')));
		const { steps, skipped } = core.planRestore(left, current, ['move:b', 'del:zzz']);
		assert.deepStrictEqual(steps, [{ op: 'move', id: 'b', anchor: { afterId: 'a' } }]);
		assert.deepStrictEqual(skipped, [{ key: 'del:zzz', reason: 'stale' }]);
	});

	describe('variables the restored blocks use', () => {
		const servo = (id: string, angle?: Json): Json => ({
			type: 'servo_move',
			id,
			fields: { VAR: 'S1' },
			inputs: { ANGLE: { shadow: { type: 'math_number', id: `sh_${id}`, fields: { NUM: 90 } }, ...(angle ? { block: angle } : {}) } },
		});
		const getter = (id: string, varId: string): Json => ({ type: 'variables_get', id, fields: { VAR: { id: varId } } });
		const withVars = (state: Json, variables: Json[]) => ({ ...state, variables });

		it('creates a variable the current program no longer has, with the backup name and id', () => {
			const backup = withVars(ws(main(undefined, servo('s1', getter('g1', 'v_mid')))), [{ name: '左踝中位', id: 'v_mid' }]);
			const current = withVars(ws(main(undefined, servo('s1'))), [{ name: 'j', id: 'v_j' }]);
			const plan = core.planRestore(backup, current, ['mod:s1', 'del:g1']);
			assert.deepStrictEqual(plan.variables, [{ name: '左踝中位', type: '', id: 'v_mid' }]);
			const insert = plan.steps.find(s => s.op === 'insert')!;
			assert.deepStrictEqual(insert.state!.fields.VAR, { id: 'v_mid' });
		});

		it('reuses a current variable with the same name instead of making a second one', () => {
			const backup = withVars(ws(main(undefined, servo('s1', getter('g1', 'v_old')))), [{ name: '左踝中位', id: 'v_old' }]);
			const current = withVars(ws(main(undefined, servo('s1'))), [{ name: '左踝中位', id: 'v_new' }]);
			const plan = core.planRestore(backup, current, ['mod:s1', 'del:g1']);
			assert.deepStrictEqual(plan.variables, []);
			assert.deepStrictEqual(plan.steps.find(s => s.op === 'insert')!.state!.fields.VAR, { id: 'v_new' });
		});

		it('does not reuse a current variable that only shares the id under another name', () => {
			const backup = withVars(ws(main(undefined, servo('s1', getter('g1', 'cuby84')))), [{ name: '左踝中位', id: 'cuby84' }]);
			const current = withVars(ws(main(undefined, servo('s1'))), [{ name: 'j', id: 'cuby84' }]);
			const plan = core.planRestore(backup, current, ['mod:s1', 'del:g1']);
			assert.deepStrictEqual(plan.variables, [{ name: '左踝中位', type: '', id: 'cuby84_1' }]);
			assert.deepStrictEqual(plan.steps.find(s => s.op === 'insert')!.state!.fields.VAR, { id: 'cuby84_1' });
		});
	});
});

describe('blockDiffCore.withRelated', () => {
	const def = (id: string, name: string, body?: Json): Json => ({
		type: 'arduino_function',
		id,
		x: 400,
		y: 20,
		fields: { NAME: name },
		...(body ? { inputs: { STACK: { block: body } } } : {}),
	});
	const call = (id: string, name: string, next?: Json): Json => ({
		type: 'arduino_function_call',
		id,
		fields: { NAME: name },
		extraState: { name },
		...(next ? { next: { block: next } } : {}),
	});

	it('puts a renamed call back by its mutation, and mutations that change parameters too', () => {
		const backup = ws(main(undefined, call('c1', '向右轉')), def('f1', '向右轉'));
		const current = ws(main(undefined, call('c1', '向左轉')), def('f1', '向左轉'));
		const keys = core.diff(backup, current).items.map(i => i.key);
		const plan = core.planRestore(backup, current, keys);
		const callStep = plan.steps.find(st => st.op === 'setFields' && st.id === 'c1') as { changes: { field: string; raw: Json }[] } | undefined;
		assert.ok(callStep);
		const mutation = callStep!.changes.find(c => c.field === '@extraState');
		assert.deepStrictEqual(mutation && mutation.raw, { name: '向右轉' });
		assert.deepStrictEqual(plan.skipped, []);
		const withArgs = (id: string, name: string, args: string[]): Json => ({ type: 'arduino_function_call', id, extraState: { name, arguments: args } });
		const b2 = ws(main(undefined, withArgs('c1', 'f', ['a'])));
		const c2 = ws(main(undefined, withArgs('c1', 'f', ['a', 'b'])));
		const plan2 = core.planRestore(b2, c2, core.diff(b2, c2).items.map(i => i.key));
		assert.deepStrictEqual(plan2.skipped, []);
		assert.ok(plan2.steps.some(st => st.op === 'setFields' && (st as Json).changes.some((c: Json) => c.field === '@extraState')));
	});

	it('brings back the function a restored call needs, with its body, and functions it calls', () => {
		const backup = ws(main(undefined, call('c1', '收腳')), def('f1', '收腳', call('c2', '站好', dl('w1', 10))), def('f2', '站好', dl('w2', 20)));
		const current = ws(main(undefined, undefined));
		const out = core.withRelated(backup, current, ['del:c1']);
		assert.deepStrictEqual(out.keys.sort(), ['del:c1', 'del:c2', 'del:f1', 'del:f2', 'del:w1', 'del:w2']);
		assert.deepStrictEqual(
			out.related.map(r => [r.key, r.reason, r.name]),
			[
				['del:f1', 'function', '收腳'],
				['del:f2', 'function', '站好'],
			]
		);
	});

	it('does not bring back a function the current program still has', () => {
		const backup = ws(main(undefined, call('c1', '收腳')), def('f1', '收腳', dl('w1', 10)));
		const current = ws(main(undefined, undefined), def('f1', '收腳', dl('w1', 10)));
		assert.deepStrictEqual(core.withRelated(backup, current, ['del:c1']).related, []);
	});

	it('removes added calls together with the added function they use', () => {
		const backup = ws(main(undefined, dl('w0', 1)));
		const current = ws(main(undefined, dl('w0', 1, call('c1', '擺左腳'))), def('f1', '擺左腳', dl('w1', 10)));
		const out = core.withRelated(backup, current, ['add:f1', 'add:w1']);
		assert.ok(out.keys.includes('add:c1'));
		assert.deepStrictEqual(out.related.map(r => [r.key, r.reason]), [['add:c1', 'caller']]);
	});

	it('renames calls back together with their function', () => {
		const backup = ws(main(undefined, call('c1', '傾斜')), def('f1', '傾斜'));
		const current = ws(main(undefined, call('c1', '慢慢傾斜')), def('f1', '慢慢傾斜'));
		const out = core.withRelated(backup, current, ['mod:f1']);
		assert.deepStrictEqual(out.related.map(r => [r.key, r.reason]), [['mod:c1', 'rename']]);
	});

	describe('takes along what a single restore needs to land where the backup has it', () => {
		const get = (id: string): Json => ({ type: 'variables_get', id, fields: { VAR: { id: 'v1' } } });
		const num1 = (id: string, n: number): Json => ({ shadow: { type: 'math_number', id, fields: { NUM: n } } });
		const rep = (id: string, times: Json, body?: Json, next?: Json): Json => ({
			type: 'controls_repeat_ext',
			id,
			inputs: { TIMES: times, ...(body ? { DO: { block: body } } : {}) },
			...(next ? { next: { block: next } } : {}),
		});

		it('a value that differs only because a block covers it brings that block back', () => {
			const backup = ws(main(undefined, rep('r', { ...num1('n', 1), block: get('g') })));
			const current = ws(main(undefined, rep('r', num1('n', 1))));
			const out = core.withRelated(backup, current, ['mod:r']);
			assert.ok(out.keys.includes('del:g'), JSON.stringify(out));
		});

		it('putting a block back into a value slot removes the block that took the slot', () => {
			const set = (id: string, value: Json): Json => ({ type: 'variables_set', id, fields: { VAR: { id: 'v1' } }, inputs: { VALUE: { block: value } } });
			const backup = ws(main(undefined, set('s', { type: 'math_number', id: 'a', fields: { NUM: 5 } })));
			const current = ws(main(undefined, set('s', get('b'))));
			const out = core.withRelated(backup, current, ['del:a']);
			assert.ok(out.keys.includes('add:b'), JSON.stringify(out));
			// A stack input takes more than one block, so nothing else is needed there.
			const stackBackup = ws(main(undefined, dl('x', 1)));
			const stackCurrent = ws(main(undefined, dw('y', '13', 'HIGH')));
			assert.deepStrictEqual(core.withRelated(stackBackup, stackCurrent, ['del:x']).keys, ['del:x']);
		});

		it('moving a block back into a block the current program lacks brings that block back', () => {
			const backup = ws(main(undefined, rep('r', num1('n', 2), dl('w', 1))));
			const current = ws(main(undefined, dl('w', 1)));
			const out = core.withRelated(backup, current, ['move:w']);
			assert.ok(out.keys.includes('del:r'), JSON.stringify(out));
			// Every key taken along is listed in some related entry, so the list can stage each row it sits in.
			const listed = new Set(out.related.flatMap(r => r.keys));
			assert.deepStrictEqual(out.keys.filter(k => k !== 'move:w' && !listed.has(k)), []);
		});

		it('a block of a loose stack brings the block it hangs under', () => {
			const backup = ws(main(undefined, undefined), { ...dl('a', 1, dl('b', 2)), x: 300, y: 0 });
			const current = ws(main(undefined, dl('a', 1, dl('b', 2))));
			const out = core.withRelated(backup, current, ['move:b']);
			assert.ok(out.keys.includes('move:a'), JSON.stringify(out));
		});

		it('a moved block skips a block above it that is somewhere else now', () => {
			const backup = ws(main(undefined, rep('r', num1('n', 2), dl('a', 1, dl('b', 2)))));
			const current = ws(main(undefined, rep('r', num1('n', 2), undefined, dl('a', 1, dl('b', 2)))));
			const plan = core.planRestore(backup, current, ['move:b']);
			assert.deepStrictEqual(plan.steps.find(st => st.op === 'move')!.anchor, { parentId: 'r', input: 'DO' });
		});
	});
});
