/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import { collectParts, countChanges, sameParts, SAME_BLOCK_WINDOW_MS, STALE_BASE_WINDOW_MS, WorkspaceEditHistory } from '../../services/workspaceParts';
import { WorkspaceDocument } from '../../types/workspaceValidation';

const delay = (id: string | undefined, ms: number, extra = {}) => ({ type: 'arduino_delay', ...(id ? { id } : {}), fields: { TIME: ms }, ...extra });
const parts = (blocks: unknown[], extra: Partial<WorkspaceDocument> = {}, state = {}) =>
	collectParts({ board: 'uno', ...extra, workspace: { blocks: { languageVersion: 0, blocks }, ...state } } as WorkspaceDocument);

suite('Workspace parts', () => {
	test('position, collapse state and key order do not count as changes', () => {
		assert.ok(sameParts(
			parts([delay('a', 1, { x: 1, y: 2 })]),
			parts([{ fields: { TIME: 1 }, id: 'a', x: 90, collapsed: true, type: 'arduino_delay' }])
		));
	});

	test('fields, order, connections, disabled state, variables, board and block packs count', () => {
		const base = parts([delay('a', 1, { next: { block: delay('b', 1) } })]);
		for (const changed of [
			parts([delay('a', 2, { next: { block: delay('b', 1) } })]),
			parts([delay('b', 1, { next: { block: delay('a', 1) } })]),
			parts([delay('a', 1), delay('b', 1)]),
			parts([delay('a', 1, { next: { block: delay('b', 1, { disabledReasons: ['x'] }) } })]),
			parts([delay('a', 1, { next: { block: delay('b', 1) } })], {}, { variables: [{ id: 'v', name: 'n' }] }),
			parts([delay('a', 1, { next: { block: delay('b', 1) } })], {}, { customBlocks: { packs: [] } }),
			parts([delay('a', 1, { next: { block: delay('b', 1) } })], { board: 'nano' }),
		]) {assert.ok(!sameParts(base, changed));}
	});

	test('a shadow value is part of the block that shows it', () => {
		const withShadow = (value: number) => parts([{ type: 'p', id: 'a', inputs: { V: { shadow: { type: 'math_number', id: `s${value}`, fields: { NUM: value } } } } }]);
		assert.strictEqual(countChanges(withShadow(1), withShadow(2)), 1);
	});

	test('blocks without an id and repeated ids are all kept', () => {
		assert.strictEqual(parts([delay(undefined, 1), delay(undefined, 2), delay('a', 1), delay('a', 2)]).size, 5);
	});

	test('a deep stack does not overflow', () => {
		let block: any = delay('0', 1);
		for (let i = 1; i < 20_000; i++) {block = delay(String(i), 1, { next: { block } });}
		assert.strictEqual(parts([block]).size, 20_001);
	});

	test('counts changed blocks, or other changes when no block changed', () => {
		const base = parts([delay('a', 1), delay('b', 1)]);
		assert.strictEqual(countChanges(base, parts([delay('a', 2), delay('c', 1)])), 3);
		assert.strictEqual(countChanges(base, parts([delay('a', 1), delay('b', 1)], { board: 'nano' })), 1);
	});
});

suite('Workspace edit history', () => {
	const p = (a: number, b: number, c = 1) => parts([delay('a', a), delay('b', b), delay('c', c)]);
	const history = (...steps: Array<[ReturnType<typeof p>, ReturnType<typeof p>, number]>) => {
		const value = new WorkspaceEditHistory();
		for (const step of steps) {value.record(...step);}
		return value;
	};

	test('finds the version an external edit started from, across several saves', () => {
		const edits = history([p(1, 1), p(2, 1), 0], [p(2, 1), p(3, 1), 1000], [p(3, 1), p(3, 1, 5), 2000]);
		assert.ok(sameParts(edits.findStaleBase(p(3, 1, 5), p(1, 9), 60_000)!, p(1, 1)));
	});

	test('an external edit that keeps the user edits is not stale', () => {
		const edits = history([p(1, 1), p(2, 1), 0]);
		assert.strictEqual(edits.findStaleBase(p(2, 1), p(2, 9), 1000), undefined);
	});

	test('returning exactly to an earlier version is deliberate', () => {
		const edits = history([p(1, 1), p(2, 1), 0]);
		assert.strictEqual(edits.findStaleBase(p(2, 1), p(1, 1), 1000), undefined);
	});

	test('the same block changed on both sides is a conflict only within a short time', () => {
		const edits = history([p(1, 1), p(2, 1), 0]);
		assert.ok(edits.findStaleBase(p(2, 1), p(7, 1), SAME_BLOCK_WINDOW_MS));
		assert.strictEqual(edits.findStaleBase(p(2, 1), p(7, 1), SAME_BLOCK_WINDOW_MS + 1), undefined);
	});

	test('edits older than the window are ignored but still remembered for the backup', () => {
		const edits = history([p(1, 1), p(2, 1), 0]);
		assert.strictEqual(edits.findStaleBase(p(2, 1), p(1, 9), STALE_BASE_WINDOW_MS + 1), undefined);
		assert.strictEqual(edits.hasEdits, true);
		edits.clear();
		assert.strictEqual(edits.hasEdits, false);
	});

	test('a full rewrite with new block ids is not mistaken for an old copy', () => {
		const added = parts([delay('a', 1), delay('b', 1), delay('n', 1)]);
		const edits = history([parts([delay('a', 1), delay('b', 1)]), added, 0]);
		const rewrite = parts([delay('x', 1), delay('y', 1), delay('z', 1)]);
		assert.strictEqual(edits.findStaleBase(added, rewrite, SAME_BLOCK_WINDOW_MS + 1), undefined);
	});
});
