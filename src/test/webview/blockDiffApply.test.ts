import assert = require('assert');
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { describe, it } from 'mocha';

type Json = Record<string, any>;

// blockDiffApply.js is WebView code; run it against headless Blockly with a minimal window.
const Blockly = require('blockly');
const core = require(path.resolve(__dirname, '../../../media/js/blockDiffCore.js'));
const sandbox: Json = { Blockly, window: { blockDiffCore: core }, performance };
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../../media/js/blockDiffApply.js'), 'utf8'), sandbox);
const apply = sandbox.window.blockDiffApply as {
	applySteps(ws: unknown, steps: unknown[]): { done: string[] };
	preview(ws: unknown, base: Json, keys: string[]): { touched: Set<string>; skipped: number };
	revertShadows(ws: unknown, shadows: unknown[]): void;
};

/** Shape only: ids and positions dropped, so two programs compare by what they do. */
function shape(state: Json): Json {
	const strip = (v: any): any => {
		if (Array.isArray(v)) {
			return v.map(strip);
		}
		if (v && typeof v === 'object') {
			const out: Json = {};
			for (const k of Object.keys(v).sort()) {
				if (k !== 'id' && k !== 'x' && k !== 'y') {
					out[k] = strip(v[k]);
				}
			}
			return out;
		}
		return v;
	};
	return strip((state.blocks && state.blocks.blocks) || []);
}

/**
 * The backup as Blockly itself saves it. Other test files may load the project's block definitions
 * into the same Blockly (e.g. a print block with an extra "new line" field), so compare against a
 * round trip instead of the hand-written JSON.
 */
function roundTrip(state: Json): Json {
	const ws = new Blockly.Workspace();
	try {
		Blockly.serialization.workspaces.load(state, ws);
		return Blockly.serialization.workspaces.save(ws);
	} finally {
		ws.dispose();
	}
}

function applyAll(backup: Json, current: Json, readOnly = false): Json {
	// The compare page previews on a read-only workspace; the editor applies on an editable one.
	const ws = new Blockly.Workspace(readOnly ? new Blockly.Options({ readOnly: true }) : undefined);
	try {
		Blockly.serialization.workspaces.load(current, ws);
		const keys = core.diff(backup, current).items.map((i: Json) => i.key);
		apply.preview(ws, backup, keys);
		return Blockly.serialization.workspaces.save(ws);
	} finally {
		ws.dispose();
	}
}

const num = (id: string, n: number): Json => ({ shadow: { type: 'math_number', id, fields: { NUM: n } } });
const print = (id: string, text: string, next?: Json): Json => ({
	type: 'text_print',
	id,
	inputs: { TEXT: { shadow: { type: 'text', id: `${id}t`, fields: { TEXT: text } } } },
	...(next ? { next: { block: next } } : {}),
});
const vars = [{ name: 'steps', id: 'v1', type: '' }];

describe('blockDiffApply (headless Blockly)', () => {
	it('restoring everything gives the backup back, including a number that replaced a variable', () => {
		const backup = {
			blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: num('n', 3), DO: { block: print('p1', 'a') } } }] },
			variables: vars,
		};
		const current = {
			blocks: {
				languageVersion: 0,
				blocks: [
					{
						type: 'controls_repeat_ext',
						id: 'r',
						x: 0,
						y: 0,
						inputs: { TIMES: { block: { type: 'variables_get', id: 'g', fields: { VAR: { id: 'v1' } } } }, DO: { block: print('p1', 'b', print('p2', 'new')) } },
					},
				],
			},
			variables: vars,
		};
		assert.deepStrictEqual(shape(applyAll(backup, current)), shape(roundTrip(backup)));
	});

	it('puts a plugged-in number block back where a variable was', () => {
		const backup = {
			blocks: {
				languageVersion: 0,
				blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: { block: { type: 'math_number', id: 'n', fields: { NUM: 3 } } } } }],
			},
			variables: vars,
		};
		const current = {
			blocks: {
				languageVersion: 0,
				blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: { block: { type: 'variables_get', id: 'g', fields: { VAR: { id: 'v1' } } } } } }],
			},
			variables: vars,
		};
		assert.deepStrictEqual(shape(applyAll(backup, current)), shape(roundTrip(backup)));
	});

	const change = (id: string, n: number, next?: Json, plain = false, v = 'v1'): Json => ({
		type: 'math_change',
		id,
		fields: { VAR: { id: v } },
		...(plain ? {} : { inputs: { DELTA: num(`${id}n`, n) } }),
		...(next ? { next: { block: next } } : {}),
	});
	const fn = (id: string, body: Json): Json => ({ type: 'procedures_defnoreturn', id, x: 0, y: 0, fields: { NAME: 'noLink' }, inputs: { STACK: { block: body } } });
	const backupWithFunction = { blocks: { languageVersion: 0, blocks: [fn('d1', change('a', 1, change('c', 2, change('w', 3))))] }, variables: vars };

	it('brings a deleted function back with its whole body when look-alike blocks live elsewhere', () => {
		const vars3 = [...vars, { name: 'b', id: 'v2', type: '' }, { name: 'c', id: 'v3', type: '' }];
		const backup = { blocks: { languageVersion: 0, blocks: [fn('d1', change('a', 1, change('c', 2, change('w', 3, undefined, false, 'v3'), false, 'v2')))] }, variables: vars3 };
		const current = {
			blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'L', x: 0, y: 300, inputs: { DO: { block: change('a2', 0, change('w2', 0, undefined, true, 'v3'), true) } } }] },
			variables: vars3,
		};
		const kinds = core.diff(backup, current).items.map((i: Json) => i.kind);
		assert.ok(!kinds.includes('move'), 'blocks inside a deleted function must not be paired with blocks elsewhere');
		assert.deepStrictEqual(shape(applyAll(backup, current)), shape(roundTrip(backup)));
	});

	it('places restored blocks after blocks that are moved back first', () => {
		const current = {
			blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'L', x: 0, y: 300, inputs: { DO: { block: change('a', 1, change('w', 3)) } } }] },
			variables: vars,
		};
		assert.deepStrictEqual(shape(applyAll(backupWithFunction, current)), shape(roundTrip(backupWithFunction)));
	});

	it('treats the same id on a different kind of block as two different blocks', () => {
		// Lessons saved separately reuse ids: here "a" is a change block in the backup and a loop now.
		const current = {
			blocks: {
				languageVersion: 0,
				blocks: [
					{ type: 'controls_repeat_ext', id: 'a', x: 0, y: 300, inputs: { TIMES: num('t', 2), DO: { block: change('c', 9) } } },
					{ type: 'procedures_defnoreturn', id: 'd1', x: 0, y: 0, fields: { NAME: 'noLink' } },
				],
			},
			variables: vars,
		};
		const items = core.diff(backupWithFunction, current).items as Json[];
		assert.ok(!items.some(i => i.id === 'a' && i.kind === 'mod'), 'blocks of different kinds must not be compared as one');
		assert.deepStrictEqual(shape(applyAll(backupWithFunction, current)), shape(roundTrip(backupWithFunction)));
	});
	it('puts back an "else if" count and plugs the branches back in', () => {
		const bool = (id: string, v: string): Json => ({ block: { type: 'logic_boolean', id, fields: { BOOL: v } } });
		const branch = (id: string, text: string): Json => ({ block: print(id, text) });
		const backup = {
			blocks: {
				languageVersion: 0,
				blocks: [{ type: 'controls_if', id: 'i', x: 0, y: 0, extraState: { elseIfCount: 1, hasElse: true }, inputs: { IF0: bool('b0', 'TRUE'), DO0: branch('p0', 'a'), IF1: bool('b1', 'FALSE'), DO1: branch('p1', 'b'), ELSE: branch('pe', 'e') } }],
			},
		};
		const current = {
			blocks: {
				languageVersion: 0,
				blocks: [
					{
						type: 'controls_if',
						id: 'i',
						x: 0,
						y: 0,
						extraState: { elseIfCount: 3, hasElse: true },
						inputs: { IF0: bool('b0', 'TRUE'), DO0: branch('p0', 'a'), IF1: bool('b1', 'FALSE'), DO1: branch('p1', 'b'), IF2: bool('b2', 'TRUE'), DO2: branch('p2', 'x'), IF3: bool('b3', 'TRUE'), ELSE: branch('pe', 'e') },
					},
				],
			},
		};
		const plan = core.planRestore(backup, current, core.diff(backup, current).items.map((i: Json) => i.key));
		assert.deepStrictEqual(plan.skipped, []);
		assert.deepStrictEqual(shape(applyAll(backup, current)), shape(roundTrip(backup)));
	});

	it('frees a number slot held by a block that is moved elsewhere later', () => {
		const get = (id: string, v: string): Json => ({ type: 'variables_get', id, fields: { VAR: { id: v } } });
		const two = [...vars, { name: 'b', id: 'v2', type: '' }];
		const sum = (id: string, a: Json, b: Json): Json => ({ type: 'math_arithmetic', id, fields: { OP: 'ADD' }, inputs: { A: { block: a }, B: { block: b } } });
		const backup = {
			blocks: { languageVersion: 0, blocks: [{ ...sum('s', get('g1', 'v1'), get('g2', 'v2')), x: 0, y: 0 }] },
			variables: two,
		};
		const current = {
			blocks: { languageVersion: 0, blocks: [{ ...sum('s', get('g2', 'v2'), get('g1', 'v1')), x: 0, y: 0 }] },
			variables: two,
		};
		assert.deepStrictEqual(shape(applyAll(backup, current)), shape(roundTrip(backup)));
	});
	it('keeps the blocks below a removed block on a read-only workspace (the compare preview)', () => {
		const backup = { blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'L', x: 0, y: 0, inputs: { TIMES: num('n', 2), DO: { block: print('a', 'a', print('b', 'b', print('c', 'c'))) } } }] } };
		const current = {
			blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'L', x: 0, y: 0, inputs: { TIMES: num('n', 2), DO: { block: print('a', 'a', print('x', 'added', print('b', 'b', print('c', 'c')))) } } }] },
		};
		assert.deepStrictEqual(shape(applyAll(backup, current, true)), shape(roundTrip(backup)));
		const moved = { blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'L', x: 0, y: 0, inputs: { TIMES: num('n', 2), DO: { block: print('b', 'b', print('a', 'a', print('c', 'c'))) } } }] } };
		assert.deepStrictEqual(shape(applyAll(backup, moved, true)), shape(roundTrip(backup)));
	});

	it('takes away a default number the backup does not have once the block over it is removed', () => {
		const get = (id: string): Json => ({ type: 'variables_get', id, fields: { VAR: { id: 'v1' } } });
		// The backup's slot is empty; the current one has a block over a default 90. Removing the block
		// must not leave the 90 behind.
		const covered = {
			blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: { ...num('n', 90), block: get('added') } } }] },
			variables: vars,
		};
		const empty = { blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0 }] }, variables: vars };
		assert.deepStrictEqual(core.diff(roundTrip(empty), applyAll(empty, covered)).items, []);
	});

	it('restores a default number that is hidden under a block taken away later', () => {
		const backup = { blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: num('n', 3) } }] }, variables: vars };
		const current = {
			blocks: {
				languageVersion: 0,
				blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: { ...num('n2', 2), block: { type: 'variables_get', id: 'g', fields: { VAR: { id: 'v1' } } } } } }],
			},
			variables: vars,
		};
		const out = applyAll(backup, current);
		assert.strictEqual(out.blocks.blocks[0].inputs.TIMES.shadow.fields.NUM, 3);
		assert.deepStrictEqual(core.diff(roundTrip(backup), out).items, []);
	});

	it('puts a typed number back even when its id is a default number elsewhere in the current program', () => {
		const set = (id: string, value: Json): Json => ({ type: 'variables_set', id, fields: { VAR: { id: 'v1' } }, inputs: { VALUE: { block: value } } });
		const backup = { blocks: { languageVersion: 0, blocks: [{ ...set('s', { type: 'math_number', id: 'x34', fields: { NUM: 90 } }), x: 0, y: 0 }] }, variables: vars };
		const current = {
			blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: num('x34', 5) } }] },
			variables: vars,
		};
		const out = applyAll(backup, current);
		assert.deepStrictEqual(core.diff(roundTrip(backup), out).items, []);
	});

	it('puts default numbers back when a restore is undone', () => {
		const ws = new Blockly.Workspace();
		try {
			const get = { type: 'variables_get', id: 'g', fields: { VAR: { id: 'v1' } } };
			const current = { blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: { block: get } } }] }, variables: vars };
			const backup = { blocks: { languageVersion: 0, blocks: [{ type: 'controls_repeat_ext', id: 'r', x: 0, y: 0, inputs: { TIMES: num('n', 3) } }] }, variables: vars };
			Blockly.serialization.workspaces.load(current, ws);
			const before = JSON.stringify(Blockly.serialization.workspaces.save(ws));
			const plan = core.planRestore(backup, current, core.diff(backup, current).items.map((i: Json) => i.key));
			const result = apply.applySteps(ws, plan.steps) as unknown as { shadows: unknown[] };
			assert.ok(result.shadows.length > 0);
			// Undo puts the variable back (Blockly's own undo); the default number is ours to put back.
			Blockly.Events.disable();
			try {
				ws.getBlockById('r').getInput('TIMES').connection.connect(Blockly.serialization.blocks.append(get, ws).outputConnection);
			} finally {
				Blockly.Events.enable();
			}
			apply.revertShadows(ws, result.shadows);
			assert.strictEqual(JSON.stringify(Blockly.serialization.workspaces.save(ws)), before);
		} finally {
			ws.dispose();
		}
	});
});
