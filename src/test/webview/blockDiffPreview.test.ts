import assert = require('assert');
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { describe, it } from 'mocha';

type Json = Record<string, any>;

// blocklyCompare.js is a page script; take only the preview functions and run them with fakes.
const source = fs.readFileSync(path.resolve(__dirname, '../../../media/js/blocklyCompare.js'), 'utf8').replace(/\r\n/g, '\n');
const take = (name: string) => {
	const start = source.indexOf(`\nfunction ${name}(`);
	assert.ok(start >= 0, `${name} is missing`);
	return source.slice(start, source.indexOf('\n}\n', start) + 3);
};

/** `answer` decides what the preview step does with the keys it gets. */
function page(answer: (keys: string[]) => { touched: Set<string>; kept: Set<string>; skipped: number }) {
	const calls: string[] = [];
	// Blockly counts disable() calls; a missing enable() stops badges from following the view.
	let disabled = 0;
	const events = { isEnabled: () => disabled === 0, disable: () => { disabled++; }, enable: () => { disabled--; } };
	const items = ['a', 'b', 'c'].map(key => ({ key, kind: 'mod' }));
	const S: Json = { items, checked: new Set<string>(), rel: { keys: new Set() }, prev: null, right: { state: 'right' }, left: { state: 'left' } };
	const sandbox: Json = {
		S,
		workspace: { scrollX: 5, scrollY: 6, clear() {}, getTopBlocks: () => [], getBlockById: () => ({}), scroll: (x: number, y: number) => calls.push(`scroll ${x},${y}`) },
		Blockly: { Events: events },
		window: { blocklyRuntime: { loadWorkspaceState: () => calls.push('reload') }, blockDiffApply: { preview: (_ws: unknown, _base: unknown, keys: string[]) => {
			calls.push(`preview ${[...keys].join()}`);
			return answer(keys);
		} } },
		log: { warn() {}, error() {} },
		isSplit: () => true,
		canEdit: () => true,
		updateRelated() {},
		stagedItems: () => S.items.filter((it: Json) => S.checked.has(it.key)),
		separateOverlaps() {},
				clearMarksOn() {},
		decorateOn() {},
		paneRightHeader() {},
	};
	vm.runInNewContext(`${take('loadInto')}\n${take('applyPreview')}\n${take('refreshPreview')}`, sandbox);
	return {
		S,
		mark(...keys: string[]) {
			S.checked = new Set(keys);
			calls.length = 0;
			sandbox.refreshPreview();
			assert.strictEqual(disabled, 0, 'Blockly events must be on again');
			return calls.filter(call => !call.startsWith('scroll'));
		},
	};
}
const done = (keys: string[]) => ({ touched: new Set(keys.map(key => `block-${key}`)), kept: new Set<string>(), skipped: 0 });

describe('compare page preview', () => {
	it('marking one more change only draws that change, without reloading the program', () => {
		const view = page(done);
		assert.deepStrictEqual(view.mark('a'), ['preview a']);
		assert.deepStrictEqual(view.mark('a', 'b'), ['preview b']);
		assert.deepStrictEqual([...view.S.prev.keys], ['a', 'b']);
		assert.deepStrictEqual([...view.S.prev.changed], ['block-a', 'block-b']);
	});

	it('taking a mark back starts from the current program again', () => {
		const view = page(done);
		view.mark('a', 'b');
		assert.deepStrictEqual(view.mark('b'), ['reload', 'preview b']);
		assert.deepStrictEqual(view.mark(), ['reload']);
		assert.strictEqual(view.S.prev, null);
	});

	it('draws everything again when the new change cannot be added to the preview', () => {
		const skipping = page(keys => ({ ...done(keys), skipped: keys.join() === 'b' ? 1 : 0 }));
		skipping.mark('a');
		assert.deepStrictEqual(skipping.mark('a', 'b'), ['preview b', 'reload', 'preview a,b']);

		const failing = page(keys => {
			if (keys.join() === 'b') {throw new Error('no');}
			return done(keys);
		});
		failing.mark('a');
		assert.deepStrictEqual(failing.mark('a', 'b'), ['preview b', 'reload', 'preview a,b']);
		assert.deepStrictEqual([...failing.S.prev.keys], ['a', 'b']);
	});
});
