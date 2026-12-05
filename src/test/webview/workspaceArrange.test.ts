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
	fitsWidth: boolean;
	fitsHeight: boolean;
}

interface WorkspaceArrangeApi {
	orderItems(
		items: Array<{ id: string; left: number; top: number; bottom: number }>,
		mainId: string | null,
		splitGap?: number
	): Array<{ id: string }>;
	layoutArea(viewport: {
		widthPx: number;
		heightPx: number;
		topInsetPx?: number;
		marginPx?: number;
		referenceScale?: number;
	}): { availableWidth: number; availableHeight: number };
	planColumns(
		items: LayoutItem[],
		options: { availableWidth: number; availableHeight: number; columnGap: number; rowGap: number; bandGap?: number }
	): LayoutPlan;
}

const repoRoot = path.resolve(__dirname, '../../..');
const api = require(path.join(repoRoot, 'media/js/workspaceArrange.js')) as WorkspaceArrangeApi;

const GAPS = { columnGap: 40, rowGap: 20, bandGap: 80 };
const block = (id: string, height: number, width = 200): LayoutItem => ({ id, width, height });

describe('Horizontal workspace clean-up layout', () => {
	it('returns an empty plan for an empty workspace', () => {
		const plan = api.planColumns([], { availableWidth: 1000, availableHeight: 600, ...GAPS });
		assert.deepStrictEqual(plan.columns, []);
		assert.deepStrictEqual(plan.positions, []);
	});

	it('keeps everything in one column when it already fits the visible height', () => {
		const plan = api.planColumns([block('main', 200), block('a', 100), block('b', 100)], {
			availableWidth: 1000,
			availableHeight: 600,
			...GAPS,
		});
		assert.deepStrictEqual(plan.columns, [['main', 'a', 'b']]);
		assert.strictEqual(plan.height, 440);
		assert.ok(plan.fitsHeight && plan.fitsWidth);
	});

	it('uses the fewest columns that fit the visible height and balances them', () => {
		// 總高 6×180 + 間距；一欄 600 高最多放 3 個，所以至少要 2 欄，且平均成 3＋3。
		const items = ['main', 'a', 'b', 'c', 'd', 'e'].map(id => block(id, 180));
		const plan = api.planColumns(items, { availableWidth: 1000, availableHeight: 600, ...GAPS });
		assert.deepStrictEqual(plan.columns, [
			['main', 'a', 'b'],
			['c', 'd', 'e'],
		]);
		assert.ok(plan.fitsHeight && plan.fitsWidth);
	});

	it('balances column heights instead of filling the first column to the top', () => {
		// 只靠高度上限切會變成 [4 個]＋[1 個]；平均後兩欄高度接近。
		const items = ['main', 'a', 'b', 'c', 'd'].map(id => block(id, 100));
		const plan = api.planColumns(items, { availableWidth: 1000, availableHeight: 500, ...GAPS });
		assert.strictEqual(plan.columns.length, 2);
		assert.deepStrictEqual(
			plan.columns.map(column => column.length),
			[3, 2]
		);
	});

	it('drops columns until the layout fits the visible width, growing downward instead', () => {
		const items = ['main', 'a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => block(id, 250, 300));
		// 高度 600 一欄只能放 2 個 → 需要 4 欄（寬 4×300＋3×40＝1320），但可視寬只有 1000 → 改成 3 欄。
		const plan = api.planColumns(items, { availableWidth: 1000, availableHeight: 600, ...GAPS });
		assert.strictEqual(plan.columns.length, 3);
		assert.ok(plan.width <= 1000);
		assert.ok(plan.fitsWidth);
		assert.ok(!plan.fitsHeight, 'extra height should grow downward');
	});

	it('keeps two columns and scrolls sideways when even two columns are too wide (Ray, 2026-12-03)', () => {
		const plan = api.planColumns([block('main', 500, 700), block('a', 500, 700)], {
			availableWidth: 1000,
			availableHeight: 600,
			...GAPS,
		});
		assert.deepStrictEqual(plan.columns, [['main'], ['a']]);
		assert.strictEqual(plan.fitsWidth, false);
	});

	it('sizes each column by its own widest block', () => {
		const items = [block('main', 300, 500), block('a', 250, 120), block('b', 300, 150), block('c', 250, 180)];
		const plan = api.planColumns(items, { availableWidth: 2000, availableHeight: 600, ...GAPS });
		assert.deepStrictEqual(plan.columns, [
			['main', 'a'],
			['b', 'c'],
		]);
		const xOf = (id: string) => plan.positions.find(position => position.id === id)!.x;
		assert.strictEqual(xOf('b'), 500 + GAPS.columnGap);
		assert.strictEqual(plan.width, 500 + GAPS.columnGap + 180);
	});

	it('fills shorter blocks back into the left columns when a tall block sets the column height', () => {
		// Ray 2026-12-03 的例子：主程式、很長的函式、兩個短函式。最長的函式決定欄高，
		// 兩個短函式補回主程式那一欄，排成兩欄的方形，不要變成三欄的 T 形。
		const items = [block('main', 300, 500), block('longTest', 1100, 520), block('calibrate', 170, 250), block('stand', 220, 340)];
		const plan = api.planColumns(items, { availableWidth: 1600, availableHeight: 700, ...GAPS });
		assert.deepStrictEqual(plan.columns, [['main', 'calibrate', 'stand'], ['longTest']]);
		assert.strictEqual(plan.height, 1100);
	});

	it('gives a block taller than the visible height its own column', () => {
		const items = [block('main', 900), block('a', 100), block('b', 100)];
		const plan = api.planColumns(items, { availableWidth: 2000, availableHeight: 600, ...GAPS });
		assert.deepStrictEqual(plan.columns, [['main'], ['a', 'b']]);
	});

	it('stacks blocks inside a column with the row gap', () => {
		const plan = api.planColumns([block('main', 100), block('a', 50)], {
			availableWidth: 1000,
			availableHeight: 600,
			...GAPS,
		});
		assert.deepStrictEqual(plan.positions, [
			{ id: 'main', x: 0, y: 0 },
			{ id: 'a', x: 0, y: 120 },
		]);
	});

	it('starts a new band below when a block is too wide to share the screen with another column', () => {
		// 寬 900 的積木和任何一欄並排都超出 1000，不分段只能排成一欄（9 個積木疊成一長條）。
		const items = [
			block('main', 200),
			block('a', 200),
			block('b', 200),
			block('c', 200),
			block('wide', 200, 900),
			block('d', 200),
			block('e', 200),
			block('f', 200),
			block('g', 200),
		];
		const plan = api.planColumns(items, { availableWidth: 1000, availableHeight: 450, ...GAPS });
		assert.deepStrictEqual(plan.columns, [['main', 'a'], ['b', 'c'], ['wide', 'd'], ['e', 'f'], ['g']]);
		const yOf = (id: string) => plan.positions.find(position => position.id === id)!.y;
		assert.strictEqual(yOf('wide'), 420 + GAPS.bandGap);
		assert.strictEqual(yOf('e'), 2 * (420 + GAPS.bandGap));
		assert.ok(plan.fitsWidth);
		assert.ok(plan.height < 9 * 200 + 8 * GAPS.rowGap, 'banded layout should be shorter than one column');
	});

	it('still uses at least two columns when the editor is too narrow for two (preview open beside it)', () => {
		// 編輯器只剩 520 寬：主程式 420 寬加任何一欄都放不下，以前會退成和直排一樣的單欄。
		const items = [block('main', 500, 420), ...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => block(id, 150, 260))];
		const plan = api.planColumns(items, { availableWidth: 520, availableHeight: 600, ...GAPS });
		const xs = new Set(plan.positions.map(position => position.x));
		assert.ok(xs.size >= 2, `expected at least two columns, got x positions ${[...xs].join(', ')}`);
		assert.strictEqual(plan.positions.find(position => position.id === 'main')!.x, 0);
		assert.strictEqual(plan.fitsWidth, false, 'the layout is wider than the editor, so it scrolls sideways');
	});

	it('keeps a single column when there is only one block', () => {
		const plan = api.planColumns([block('main', 300, 900)], { availableWidth: 400, availableHeight: 600, ...GAPS });
		assert.deepStrictEqual(plan.columns, [['main']]);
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
			40
		);
		assert.deepStrictEqual(
			ordered.map(item => item.id),
			['main', 'leftHigh', 'leftLow', 'right', 'below']
		);
	});

	for (const [name, availableWidth] of [
		['single band', 1200],
		['several bands', 520],
	] as const) {
		it(`is stable when a horizontally arranged workspace (${name}) is arranged again`, () => {
			const items = ['main', 'a', 'b', 'c', 'd', 'e', 'f'].map((id, index) =>
				block(id, 120 + (index % 3) * 60, index === 4 ? 500 : 220)
			);
			const options = { availableWidth, availableHeight: 600, ...GAPS };
			const first = api.planColumns(items, options);
			const heightOf = (id: string) => items.find(item => item.id === id)!.height;
			const again = api.orderItems(
				first.positions.map(position => ({
					id: position.id,
					left: position.x,
					top: position.y,
					bottom: position.y + heightOf(position.id),
				})),
				'main',
				GAPS.bandGap / 2
			);
			const second = api.planColumns(
				again.map(item => items.find(candidate => candidate.id === item.id)!),
				options
			);
			assert.deepStrictEqual(second.positions, first.positions);
		});
	}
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

	it('sizes the layout from the window in pixels, not from the current zoom', () => {
		const area = api.layoutArea({ widthPx: 1032, heightPx: 700, topInsetPx: 60, marginPx: 16, referenceScale: 1 });
		assert.deepStrictEqual(area, { availableWidth: 1000, availableHeight: 608 });
		// 同樣的視窗、同樣的積木，不論目前縮放多少都排出同樣的欄。
		const items = ['main', 'a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => block(id, 180, 260));
		const plan = api.planColumns(items, { ...area, ...GAPS });
		assert.ok(plan.columns.length > 1);
		const start = editorJs.indexOf('const cleanUpWorkspaceHorizontally');
		const body = editorJs.slice(start, editorJs.indexOf('const registerHorizontalCleanUpMenu'));
		assert.match(body, /getViewMetrics\(false\)/);
		assert.match(body, /arrange\.layoutArea\(/);
		assert.match(body, /referenceScale: workspace\.options\?\.zoomOptions\?\.startScale/);
		assert.doesNotMatch(body, /availableWidth: Math\.max\(0, view\.width/);
	});

	it('falls back to a reference scale of 1 and never returns a negative area', () => {
		assert.deepStrictEqual(api.layoutArea({ widthPx: 20, heightPx: 10, marginPx: 16, referenceScale: 0 }), {
			availableWidth: 0,
			availableHeight: 0,
		});
		assert.deepStrictEqual(api.layoutArea({ widthPx: 800, heightPx: 600, referenceScale: 2 }), {
			availableWidth: 400,
			availableHeight: 300,
		});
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
