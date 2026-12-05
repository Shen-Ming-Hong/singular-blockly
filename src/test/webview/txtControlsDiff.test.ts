import assert = require('assert');
import * as path from 'path';
import { describe, it } from 'mocha';

type Json = Record<string, any>;
interface Item {
	key: string;
	id: string;
	kind: 'add' | 'mod' | 'del';
	parts: string[];
}
interface Plan {
	document: Json;
	applied: string[];
	adjusted: Array<{ id: string; moved: boolean; renamed: boolean }>;
}
interface TxtControlsDiff {
	diff(left: Json | null, right: Json | null, styleOf?: (c: Json) => unknown): Item[];
	related(leftState: Json, leftDoc: Json | null, rightDoc: Json | null, keys: string[]): Array<{ id: string; because: string }>;
	missingReferences(state: Json, baseDoc: Json | null, currentDoc: Json | null): string[];
	countReferences(state: Json, id: string): number;
	findFreeSpot(rect: Json, others: Json[]): { x: number; y: number };
	uniqueName(name: string, taken: Set<string>): string;
	plan(base: Json | null, current: Json | null, ids: string[]): Plan;
}

// 規格 specs/084-txt-controls-diff：按鈕用 stableId 配對，分新增、修改、刪除
const lib = require(path.resolve(__dirname, '../../../media/js/txtControlsDiff.js')) as TxtControlsDiff;

const btn = (id: string, name = id, x = 24, y = 24, extra: Json = {}): Json => ({
	stableId: id,
	displayName: name,
	identifier: name.toLowerCase(),
	kind: 'button',
	position: { x, y },
	size: { width: 120, height: 48 },
	style: { backgroundColor: '#005a9e', textColor: '#ffffff' },
	...extra,
});
const doc = (...controls: Json[]): Json => ({ schemaVersion: 1, canvas: { mode: 'editing' }, controls });
const readBlock = (id: string, buttonId: string): Json => ({ type: 'txt_virtual_button_state', id, fields: { BUTTON_ID: buttonId } });
const program = (...blocks: Json[]): Json => ({
	blocks: { blocks: [{ type: 'txt_setup', id: 'main', inputs: { DO: { block: { type: 'controls_if', id: 'if1', inputs: { IF0: { block: blocks[0] } } } } } }, ...blocks.slice(1)] },
});

describe('txtControlsDiff', () => {
	describe('diff', () => {
		it('pairs buttons by stableId and sorts top to bottom, left to right', () => {
			const left = doc(btn('a', 'Go', 24, 24), btn('b', 'Back', 24, 96), btn('gone', 'Old', 300, 10));
			const right = doc(btn('a', 'Go', 24, 24), btn('b', 'Reverse', 200, 96), btn('new', 'Stop', 168, 60));
			const items = lib.diff(left, right);
			assert.deepStrictEqual(
				items.map(i => [i.key, i.kind]),
				[
					['txt:gone', 'del'],
					['txt:new', 'add'],
					['txt:b', 'mod'],
				]
			);
			assert.deepStrictEqual(items[2].parts, ['name', 'identifier', 'position']);
		});

		it('reports each changed part and nothing for equal buttons', () => {
			const a = btn('a');
			const sized = btn('a', 'a', 24, 24, { size: { width: 140, height: 48 } });
			const colored = btn('a', 'a', 24, 24, { style: { backgroundColor: '#c62828', textColor: '#ffffff' } });
			assert.deepStrictEqual(lib.diff(doc(a), doc(btn('a'))), []);
			assert.deepStrictEqual(lib.diff(doc(a), doc(sized))[0].parts, ['size']);
			assert.deepStrictEqual(lib.diff(doc(a), doc(colored))[0].parts, ['style']);
		});

		it('compares colors through styleOf, so theme-only differences do not count', () => {
			const light = btn('a', 'a', 24, 24, { style: { themeStyles: { light: { backgroundColor: '#111111' } } } });
			const dark = btn('a', 'a', 24, 24, { style: { themeStyles: { light: { backgroundColor: '#111111' }, dark: { backgroundColor: '#eeeeee' } } } });
			const lightOnly = (c: Json) => c.style.themeStyles.light;
			assert.deepStrictEqual(lib.diff(doc(light), doc(dark), lightOnly), []);
		});

		it('treats a missing document as having no buttons', () => {
			assert.deepStrictEqual(lib.diff(null, doc(btn('a'))).map(i => i.kind), ['add']);
			assert.deepStrictEqual(lib.diff(doc(btn('a')), null).map(i => i.kind), ['del']);
		});
	});

	describe('related', () => {
		it('lists buttons that restored blocks read but the current program lacks', () => {
			const left = program(readBlock('r1', 'a'), readBlock('r2', 'b'));
			const out = lib.related(left, doc(btn('a'), btn('b')), doc(btn('b')), ['del:r1', 'del:r2', 'move:main']);
			assert.deepStrictEqual(out, [{ id: 'a', because: 'del:r1' }]);
		});

		it('also covers a block whose chosen button changed back (mod)', () => {
			const left = program(readBlock('r1', 'a'));
			assert.deepStrictEqual(lib.related(left, doc(btn('a')), doc(), ['mod:r1']), [{ id: 'a', because: 'mod:r1' }]);
		});

		it('ignores buttons the backup does not have', () => {
			assert.deepStrictEqual(lib.related(program(readBlock('r1', 'ghost')), doc(), doc(), ['del:r1']), []);
		});
	});

	it('counts and finds references to buttons in a program', () => {
		const state = program(readBlock('r1', 'a'), readBlock('r2', 'a'), readBlock('r3', 'b'));
		assert.strictEqual(lib.countReferences(state, 'a'), 2);
		assert.deepStrictEqual(lib.missingReferences(state, doc(btn('a'), btn('b')), doc(btn('b'))), ['a']);
	});

	describe('plan', () => {
		it('reverts, recreates and removes the chosen buttons without touching the others', () => {
			const base = doc(btn('a', 'Go'), btn('b', 'Back', 24, 96), btn('c', 'Old', 400, 300));
			const current = doc(btn('a', 'Go'), btn('b', 'Reverse', 200, 96), btn('d', 'Stop', 168, 200));
			const out = lib.plan(base, current, ['b', 'c', 'd']);
			assert.deepStrictEqual(out.applied, ['b', 'c', 'd']);
			assert.deepStrictEqual(
				out.document.controls.map((c: Json) => [c.stableId, c.displayName, c.position.x, c.position.y]),
				[
					['a', 'Go', 24, 24],
					['b', 'Back', 24, 96],
					['c', 'Old', 400, 300],
				]
			);
			assert.deepStrictEqual(out.adjusted, []);
			assert.strictEqual(current.controls.length, 3, 'the current document is not changed');
		});

		it('moves a recreated button to the nearest free spot when its place is taken', () => {
			const base = doc(btn('a', 'Go', 24, 24));
			const current = doc(btn('x', 'Other', 24, 24));
			const out = lib.plan(base, current, ['a']);
			const placed = out.document.controls.find((c: Json) => c.stableId === 'a');
			const other = out.document.controls.find((c: Json) => c.stableId === 'x');
			const r = (c: Json) => ({ x: c.position.x, y: c.position.y, w: c.size.width, h: c.size.height });
			const a = r(placed);
			const b = r(other);
			const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
			assert.strictEqual(overlap, false);
			assert.ok(a.x >= 0 && a.y >= 0);
			assert.deepStrictEqual(out.adjusted, [{ id: 'a', moved: true, renamed: false }]);
		});

		it('renames a recreated button whose name or identifier is taken by another button', () => {
			const base = doc(btn('a', 'Go', 300, 300));
			const current = doc(btn('x', 'Go', 24, 24));
			const out = lib.plan(base, current, ['a']);
			const placed = out.document.controls.find((c: Json) => c.stableId === 'a');
			assert.strictEqual(placed.displayName, 'Go (2)');
			assert.strictEqual(placed.identifier, 'go_2');
			assert.strictEqual(out.document.controls.find((c: Json) => c.stableId === 'x').displayName, 'Go');
			assert.deepStrictEqual(out.adjusted, [{ id: 'a', moved: false, renamed: true }]);
		});

		it('skips ids that neither side has', () => {
			assert.deepStrictEqual(lib.plan(doc(), doc(btn('a')), ['nope']).applied, []);
		});
	});

	it('keeps searching outward and never returns negative coordinates', () => {
		const others = [{ x: 0, y: 0, w: 200, h: 100 }];
		const spot = lib.findFreeSpot({ x: 0, y: 0, w: 120, h: 48 }, others);
		assert.ok(spot.x >= 0 && spot.y >= 0);
		assert.ok(spot.x >= 208 || spot.y >= 108);
		assert.strictEqual(lib.uniqueName('Go', new Set(['Go', 'Go (2)'])), 'Go (3)');
	});
});
