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
	preview(ws: unknown, base: Json, keys: string[]): { touched: Set<string> };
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

function applyAll(backup: Json, current: Json): Json {
	const ws = new Blockly.Workspace();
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
		assert.deepStrictEqual(shape(applyAll(backup, current)), shape(backup));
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
		assert.deepStrictEqual(shape(applyAll(backup, current)), shape(backup));
	});
});
