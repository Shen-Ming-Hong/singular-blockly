import assert = require('assert');
import * as fs from 'fs';
import * as path from 'path';
import { describe, it } from 'mocha';

interface LayoutItem {
	id: string;
	width: number;
	height: number;
}

interface LayoutPlan {
	columns: string[][];
	positions: Array<{ id: string; x: number; y: number }>;
	width: number;
	height: number;
}

interface WorkspaceArrangeApi {
	orderItems(
		items: Array<{ id: string; left: number; top: number; bottom: number }>,
		mainId: string | null,
		splitGap?: number
	): Array<{ id: string }>;
	planColumns(items: LayoutItem[], options: { columnGap: number; rowGap: number; ratio?: number }): LayoutPlan;
}

const repoRoot = path.resolve(__dirname, '../../..');
const api = require(path.join(repoRoot, 'media/js/workspaceArrange.js')) as WorkspaceArrangeApi;

const GAPS = { columnGap: 40, rowGap: 20 };
const SPLIT_GAP = 40;
const block = (id: string, height: number, width = 200): LayoutItem => ({ id, width, height });

describe('Horizontal workspace clean-up layout', () => {
	it('returns an empty plan for an empty workspace', () => {
		const plan = api.planColumns([], GAPS);
		assert.deepStrictEqual(plan.columns, []);
		assert.deepStrictEqual(plan.positions, []);
	});

	it('keeps a single column when there is only one block', () => {
		const plan = api.planColumns([block('main', 300, 900)], GAPS);
		assert.deepStrictEqual(plan.columns, [['main']]);
	});

	it('picks the column count whose overall shape is closest to the golden ratio (Ray, 2026-12-05)', () => {
		// 12 個一樣大的積木：1 欄太高、6 欄太扁；3 欄（4×3）寬 3×200＋2×40＝680、高 4×100＋3×20＝460，比例 1.48 最接近 1.62。
		const items = Array.from({ length: 12 }, (_, index) => block(index === 0 ? 'main' : `f${index}`, 100));
		const plan = api.planColumns(items, GAPS);
		assert.strictEqual(plan.columns.length, 3);
		assert.deepStrictEqual(
			plan.columns.map(column => column.length),
			[4, 4, 4]
		);
		assert.strictEqual(plan.width, 680);
		assert.strictEqual(plan.height, 460);
	});

	it('does not depend on the screen size or zoom: the same blocks always give the same layout', () => {
		const items = [block('main', 900, 560), block('calib', 340, 240), block('stand', 260, 400)].concat(
			Array.from({ length: 8 }, (_, index) => block(`f${index}`, 250 + (index % 3) * 60, 560 + (index % 2) * 90))
		);
		const first = api.planColumns(items, GAPS);
		const again = api.planColumns(
			items.map(item => ({ ...item })),
			{ ...GAPS }
		);
		assert.deepStrictEqual(again.positions, first.positions);
		// 主程式加十個函式：排成多欄的方形，不是兩欄的長條（#345 的問題）。
		assert.ok(first.columns.length >= 3, `expected at least three columns, got ${first.columns.length}`);
		const shape = first.width / first.height;
		assert.ok(shape > 1 && shape < 2.6, `layout shape ${shape.toFixed(2)} should be close to the golden ratio`);
	});

	it('uses a custom target ratio when given one', () => {
		const items = Array.from({ length: 12 }, (_, index) => block(`b${index}`, 100));
		assert.strictEqual(api.planColumns(items, { ...GAPS, ratio: 0.1 }).columns.length, 1);
		assert.strictEqual(api.planColumns(items, { ...GAPS, ratio: 4 }).columns.length, 4);
	});

	it('sizes each column by its own widest block', () => {
		const items = [block('main', 300, 500), block('a', 250, 120), block('b', 300, 150), block('c', 250, 180)];
		const plan = api.planColumns(items, GAPS);
		assert.deepStrictEqual(plan.columns, [['main'], ['a', 'c'], ['b']]);
		const xOf = (id: string) => plan.positions.find(position => position.id === id)!.x;
		assert.strictEqual(xOf('a'), 500 + GAPS.columnGap);
		assert.strictEqual(xOf('b'), 500 + GAPS.columnGap + 180 + GAPS.columnGap);
		assert.strictEqual(plan.width, 500 + 180 + 150 + 2 * GAPS.columnGap);
	});

	it('fills shorter blocks back into the left columns when a tall block sets the column height', () => {
		// Ray 2026-12-03 的例子：主程式、很長的函式、兩個短函式。最長的函式決定欄高，
		// 兩個短函式補回主程式那一欄，排成兩欄的方形，不要變成三欄的 T 形。
		const items = [block('main', 300, 500), block('longTest', 1100, 520), block('calibrate', 170, 250), block('stand', 220, 340)];
		const plan = api.planColumns(items, GAPS);
		assert.deepStrictEqual(plan.columns, [['main', 'calibrate', 'stand'], ['longTest']]);
		assert.strictEqual(plan.height, 1100);
	});

	it('stacks blocks inside a column with the row gap', () => {
		const plan = api.planColumns([block('main', 100), block('a', 50)], { ...GAPS, ratio: 0.5 });
		assert.deepStrictEqual(plan.positions, [
			{ id: 'main', x: 0, y: 0 },
			{ id: 'a', x: 0, y: 120 },
		]);
	});

	it('puts the main block first and keeps the others in left-to-right, top-to-bottom order', () => {
		const ordered = api.orderItems(
			[
				{ id: 'right', left: 500, top: 0, bottom: 200 },
				{ id: 'main', left: 300, top: 50, bottom: 400 },
				{ id: 'leftLow', left: 0, top: 220, bottom: 300 },
				{ id: 'leftHigh', left: 0, top: 10, bottom: 200 },
				{ id: 'below', left: 0, top: 900, bottom: 1000 },
			],
			'main',
			SPLIT_GAP
		);
		assert.deepStrictEqual(
			ordered.map(item => item.id),
			['main', 'leftHigh', 'leftLow', 'right', 'below']
		);
	});

	it('is stable when a horizontally arranged workspace is arranged again', () => {
		const items = ['main', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, index) =>
			block(id, 120 + (index % 3) * 60, index === 4 ? 500 : 220)
		);
		const first = api.planColumns(items, GAPS);
		const heightOf = (id: string) => items.find(item => item.id === id)!.height;
		const again = api.orderItems(
			first.positions.map(position => ({
				id: position.id,
				left: position.x,
				top: position.y,
				bottom: position.y + heightOf(position.id),
			})),
			'main',
			SPLIT_GAP
		);
		const second = api.planColumns(
			again.map(item => items.find(candidate => candidate.id === item.id)!),
			GAPS
		);
		assert.deepStrictEqual(second.positions, first.positions);
	});
});

describe('Horizontal workspace clean-up wiring', () => {
	const editorJs = fs.readFileSync(path.join(repoRoot, 'media/js/blocklyEdit.js'), 'utf8');
	const editorHtml = fs.readFileSync(path.join(repoRoot, 'media/html/blocklyEdit.html'), 'utf8');

	it('loads the layout helper before the editor script', () => {
		const helperIndex = editorHtml.indexOf('{workspaceArrangeUri}');
		assert.ok(helperIndex > 0);
		assert.ok(helperIndex < editorHtml.indexOf('{jsUri}'));
	});

	it('registers a workspace context menu item next to the built-in clean up', () => {
		assert.match(editorJs, /id: HORIZONTAL_CLEANUP_MENU_ID/);
		assert.match(editorJs, /HORIZONTAL_CLEANUP_MENU_ID = 'singularCleanUpHorizontal'/);
		assert.match(editorJs, /scopeType: Blockly\.ContextMenuRegistry\.ScopeType\.WORKSPACE/);
		assert.match(editorJs, /Blockly\.Msg\.CLEAN_UP_HORIZONTAL/);
	});

	it('binds Shift+C as the keyboard shortcut and shows it in the menu', () => {
		assert.match(
			editorJs,
			/createSerializedKey\(Blockly\.utils\.KeyCodes\.C, \[Blockly\.utils\.KeyCodes\.SHIFT\]\)/
		);
		assert.match(editorJs, /associatedKeyboardShortcut: HORIZONTAL_CLEANUP_MENU_ID/);
	});

	it('lays out without the visible size or zoom (Ray, 2026-12-05)', () => {
		const start = editorJs.indexOf('const cleanUpWorkspaceHorizontally');
		const body = editorJs.slice(start, editorJs.indexOf('const registerHorizontalCleanUpMenu'));
		assert.match(body, /arrange\.planColumns\([\s\S]*?\{ columnGap: HORIZONTAL_CLEANUP_COLUMN_GAP, rowGap \}\s*\)/);
		assert.doesNotMatch(body, /availableWidth|availableHeight/);
	});

	it('groups the moves into a single undo step', () => {
		const start = editorJs.indexOf('const cleanUpWorkspaceHorizontally');
		const body = editorJs.slice(start, editorJs.indexOf('const registerHorizontalCleanUpMenu'));
		assert.match(body, /Blockly\.Events\.setGroup\(true\)/);
		assert.match(body, /Blockly\.Events\.setGroup\(existingGroup\)/);
	});

	it('translates the menu label in every locale', () => {
		const localesDir = path.join(repoRoot, 'media/locales');
		for (const locale of fs.readdirSync(localesDir)) {
			const messages = fs.readFileSync(path.join(localesDir, locale, 'messages.js'), 'utf8');
			assert.match(messages, /\n\tCLEAN_UP_HORIZONTAL: '[^']+',\n/, locale);
		}
	});
});
