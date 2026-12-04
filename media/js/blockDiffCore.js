/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * Block diff core: pure functions shared by the editor WebView, the compare
 * WebView, and Node tests. Nothing here touches Blockly or the DOM.
 *
 * Programs are compared by block id and structure (parent block, input name,
 * order inside a stack, field values), never by canvas coordinates.
 */

(function (root, factory) {
	'use strict';

	const api = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.blockDiffCore = api;
	}
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
	'use strict';

	const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

	/** Normalize a serialized field value so equal values compare equal. */
	function fieldValue(value) {
		if (value && typeof value === 'object') {
			// Variable fields serialize as { id, name, type }; the id is the identity.
			if (typeof value.id === 'string') {
				return `var:${value.id}`;
			}
			return JSON.stringify(value);
		}
		return value === undefined || value === null ? '' : String(value);
	}

	/** Fold shadow-only inputs (and nested shadows) into the parent's values as INPUT.FIELD keys. */
	function collectShadowValues(prefix, shadow, vals) {
		if (!shadow || typeof shadow !== 'object') {
			return;
		}
		for (const [name, value] of Object.entries(shadow.fields || {})) {
			vals[`${prefix}.${name}`] = fieldValue(value);
		}
		for (const [name, input] of Object.entries(shadow.inputs || {})) {
			if (input && input.shadow && !input.block) {
				collectShadowValues(`${prefix}.${name}`, input.shadow, vals);
			}
		}
	}

	function blockValues(block) {
		const vals = {};
		for (const [name, value] of Object.entries(block.fields || {})) {
			vals[name] = fieldValue(value);
		}
		for (const [name, input] of Object.entries(block.inputs || {})) {
			if (!input) {
				continue;
			}
			// A real block plugged over a shadow hides the shadow; only shadow-only inputs count as values.
			if (input.shadow && (!input.block || input.block.id === input.shadow.id)) {
				collectShadowValues(name, input.shadow, vals);
			}
		}
		if (block.extraState !== undefined) {
			vals['@extraState'] = JSON.stringify(block.extraState);
		}
		if (block.enabled === false || block.disabledReasons) {
			vals['@disabled'] = 'true';
		}
		return vals;
	}

	function topBlocks(state) {
		return (state && state.blocks && Array.isArray(state.blocks.blocks) && state.blocks.blocks) || [];
	}

	/**
	 * Flatten a serialized workspace into id → FlatBlock.
	 * FlatBlock: { id, type, container, input, prevId, slot, order, vals, state, x, y }
	 * `slot` identifies the stack a block lives in: `${container}/${input}` or `top:${rootId}`.
	 */
	function flatten(state) {
		const map = new Map();
		let order = 0;
		const walk = (block, container, input, prevId, slot, pos) => {
			if (!block || typeof block.id !== 'string' || map.has(block.id)) {
				return;
			}
			map.set(block.id, {
				id: block.id,
				type: block.type,
				container,
				input,
				prevId,
				slot,
				order: order++,
				vals: blockValues(block),
				state: block,
				x: pos ? pos.x : undefined,
				y: pos ? pos.y : undefined,
			});
			for (const [name, inp] of Object.entries(block.inputs || {})) {
				if (inp && inp.block && !(inp.shadow && inp.shadow.id === inp.block.id)) {
					walk(inp.block, block.id, name, null, `${block.id}/${name}`, null);
				}
			}
			if (block.next && block.next.block) {
				walk(block.next.block, container, input, block.id, slot, null);
			}
		};
		for (const block of topBlocks(state)) {
			walk(block, null, null, null, `top:${block.id}`, { x: block.x || 0, y: block.y || 0 });
		}
		return map;
	}

	/** Longest common subsequence of two id arrays, returned as a Set of ids. */
	function lcsSet(a, b) {
		const n = a.length;
		const m = b.length;
		const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
		for (let i = n - 1; i >= 0; i--) {
			for (let j = m - 1; j >= 0; j--) {
				dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
			}
		}
		const out = new Set();
		let i = 0;
		let j = 0;
		while (i < n && j < m) {
			if (a[i] === b[j]) {
				out.add(a[i]);
				i++;
				j++;
			} else if (dp[i + 1][j] >= dp[i][j + 1]) {
				i++;
			} else {
				j++;
			}
		}
		return out;
	}

	function sameSlot(a, b) {
		if (a.container !== b.container || a.input !== b.input) {
			return false;
		}
		// Top-level stacks: moving a block from one free-floating stack to another is a move.
		if (a.container === null) {
			return a.slot === b.slot;
		}
		return true;
	}

	/**
	 * Compare two serialized workspaces. `left` is the base (older), `right` the version shown.
	 * Returns { items, left: Map, right: Map }.
	 * DiffItem: { key, kind: 'add'|'mod'|'del'|'move', id, type, changes?, from?, to? }
	 */
	function diff(leftState, rightState) {
		const A = flatten(leftState);
		const B = flatten(rightState);
		const items = [];

		// Order changes inside a stack that stayed in the same slot.
		const slotSeq = map => {
			const seq = new Map();
			for (const blk of [...map.values()].sort((x, y) => x.order - y.order)) {
				const other = map === A ? B : A;
				const peer = other.get(blk.id);
				if (!peer || !sameSlot(blk, peer)) {
					continue;
				}
				const key = blk.container === null ? blk.slot : `${blk.container}/${blk.input}`;
				if (!seq.has(key)) {
					seq.set(key, []);
				}
				seq.get(key).push(blk.id);
			}
			return seq;
		};
		const seqA = slotSeq(A);
		const seqB = slotSeq(B);
		const reordered = new Set();
		for (const [key, ids] of seqB) {
			const keep = lcsSet(seqA.get(key) || [], ids);
			for (const id of ids) {
				if (!keep.has(id)) {
					reordered.add(id);
				}
			}
		}

		for (const b of [...B.values()].sort((x, y) => x.order - y.order)) {
			const a = A.get(b.id);
			if (!a) {
				items.push({ key: `add:${b.id}`, kind: 'add', id: b.id, type: b.type });
				continue;
			}
			const keys = Object.keys({ ...a.vals, ...b.vals }).filter(k => (a.vals[k] ?? null) !== (b.vals[k] ?? null));
			if (keys.length) {
				items.push({
					key: `mod:${b.id}`,
					kind: 'mod',
					id: b.id,
					type: b.type,
					changes: keys.map(k => ({ field: k, oldValue: a.vals[k] ?? null, newValue: b.vals[k] ?? null })),
				});
			}
			if (!sameSlot(a, b) || reordered.has(b.id)) {
				items.push({
					key: `move:${b.id}`,
					kind: 'move',
					id: b.id,
					type: b.type,
					from: { container: a.container, input: a.input },
					to: { container: b.container, input: b.input },
				});
			}
		}
		for (const a of [...A.values()].sort((x, y) => x.order - y.order)) {
			if (!B.has(a.id)) {
				items.push({ key: `del:${a.id}`, kind: 'del', id: a.id, type: a.type, from: { container: a.container, input: a.input } });
			}
		}
		return { items, left: A, right: B };
	}

	function summarize(items) {
		const out = { add: 0, mod: 0, del: 0, move: 0 };
		for (const it of items || []) {
			if (out[it.kind] !== undefined) {
				out[it.kind]++;
			}
		}
		return out;
	}

	/** auto_restore_* → before-restore, auto_* → auto, anything else → manual. */
	function classifyBackupName(name) {
		const n = String(name || '');
		if (n.startsWith('auto_restore_')) {
			return 'before-restore';
		}
		if (n.startsWith('auto_')) {
			return 'auto';
		}
		return 'manual';
	}

	function startOfDay(ms) {
		const d = new Date(ms);
		d.setHours(0, 0, 0, 0);
		return d.getTime();
	}

	/** 'today' | 'yesterday' | 'last7' | 'older' in local time. */
	function dateGroup(date, now) {
		const t = new Date(date).getTime();
		const days = Math.round((startOfDay(now) - startOfDay(t)) / 86400000);
		if (days <= 0) {
			return 'today';
		}
		if (days === 1) {
			return 'yesterday';
		}
		if (days < 7) {
			return 'last7';
		}
		return 'older';
	}

	/**
	 * Collapse runs of 3+ consecutive auto backups in the same date group.
	 * Input rows must be sorted newest first; each row needs { kind, group }.
	 * Returns [{ row, hidden: rows[] }] where hidden is the rest of a collapsed run.
	 */
	function collapseAutoRuns(rows) {
		const out = [];
		for (let i = 0; i < rows.length; i++) {
			const row = rows[i];
			if (row.kind !== 'auto') {
				out.push({ row, hidden: [] });
				continue;
			}
			let j = i;
			while (j + 1 < rows.length && rows[j + 1].kind === 'auto' && rows[j + 1].group === row.group) {
				j++;
			}
			const run = rows.slice(i, j + 1);
			if (run.length >= 3) {
				out.push({ row, hidden: run.slice(1) });
			} else {
				for (const r of run) {
					out.push({ row: r, hidden: [] });
				}
			}
			i = j;
		}
		return out;
	}

	// ---------- Ghost merge (compare view) ----------

	/** Re-id every shadow in a subtree so a ghost copy never collides with live shadow ids. */
	function reidShadows(block, prefix) {
		for (const input of Object.values(block.inputs || {})) {
			if (!input) {
				continue;
			}
			if (input.shadow) {
				input.shadow.id = `${prefix}${input.shadow.id}`;
				reidShadows(input.shadow, prefix);
			}
			if (input.block) {
				reidShadows(input.block, prefix);
			}
		}
		if (block.next && block.next.block) {
			reidShadows(block.next.block, prefix);
		}
	}

	/**
	 * Copy of a left block keeping only children that pass `keepChild`.
	 * Shadows stay; other children and the next chain are dropped unless kept.
	 */
	function prunedCopy(A, id, keepChild) {
		const src = A.get(id).state;
		const copy = clone(src);
		delete copy.x;
		delete copy.y;
		for (const [name, input] of Object.entries(copy.inputs || {})) {
			const orig = src.inputs[name];
			if (orig && orig.block && !(orig.shadow && orig.shadow.id === orig.block.id)) {
				if (keepChild(orig.block.id)) {
					input.block = prunedCopy(A, orig.block.id, keepChild);
				} else if (input.shadow) {
					input.block = undefined;
					delete input.block;
				} else {
					delete copy.inputs[name];
				}
			}
		}
		if (src.next && src.next.block && keepChild(src.next.block.id)) {
			copy.next = { block: prunedCopy(A, src.next.block.id, keepChild) };
		} else {
			delete copy.next;
		}
		return copy;
	}

	function indexState(state) {
		const idx = new Map();
		const walk = block => {
			if (!block) {
				return;
			}
			idx.set(block.id, block);
			for (const input of Object.values(block.inputs || {})) {
				if (input && input.block) {
					walk(input.block);
				}
			}
			if (block.next && block.next.block) {
				walk(block.next.block);
			}
		};
		for (const b of topBlocks(state)) {
			walk(b);
		}
		return idx;
	}

	function chainTail(block) {
		let b = block;
		while (b.next && b.next.block) {
			b = b.next.block;
		}
		return b;
	}

	/**
	 * Build the merged state for the compare canvas: right state plus every block only present
	 * on the left, put back where it used to be. Returns { state, ghosts: Set<id>, orphans: Set<id> }.
	 * `opts.isStatementInput(parentType, inputName)` tells whether an input holds a stack; when it
	 * is missing, an input counts as a stack if either block in it has a next chain.
	 */
	function mergeGhosts(leftState, rightState, items, opts) {
		const isStatementInputFn = opts && typeof opts.isStatementInput === 'function' ? opts.isStatementInput : null;
		const A = flatten(leftState);
		const merged = clone(rightState) || {};
		if (!merged.blocks) {
			merged.blocks = { languageVersion: 0, blocks: [] };
		}
		if (!Array.isArray(merged.blocks.blocks)) {
			merged.blocks.blocks = [];
		}
		const deleted = new Set((items || []).filter(i => i.kind === 'del').map(i => i.id));
		const idx = indexState(merged);
		const ghosts = new Set();
		const orphans = new Set();
		const isDeleted = id => deleted.has(id);
		const roots = [...A.values()]
			.filter(a => deleted.has(a.id))
			.filter(a => !(a.prevId && isDeleted(a.prevId)))
			.filter(a => !(a.prevId === null && a.container && isDeleted(a.container)))
			.sort((x, y) => x.order - y.order);

		for (const a of roots) {
			const ghost = prunedCopy(A, a.id, isDeleted);
			reidShadows(ghost, 'sbghost:');
			const ghostIdx = indexState({ blocks: { blocks: [ghost] } });
			for (const id of ghostIdx.keys()) {
				if (deleted.has(id)) {
					ghosts.add(id);
				}
			}
			let placed = false;
			if (a.prevId && idx.has(a.prevId)) {
				const prev = idx.get(a.prevId);
				const after = prev.next && prev.next.block;
				prev.next = { block: ghost };
				if (after) {
					chainTail(ghost).next = { block: after };
				}
				placed = true;
			} else if (a.container && idx.has(a.container)) {
				const parent = idx.get(a.container);
				parent.inputs = parent.inputs || {};
				const input = parent.inputs[a.input] || (parent.inputs[a.input] = {});
				const existing = input.block && !(input.shadow && input.shadow.id === input.block.id) ? input.block : null;
				const isStatementInput = isStatementInputFn
					? Boolean(isStatementInputFn(parent.type, a.input))
					: Boolean(a.state.next || (existing && existing.next));
				if (!existing) {
					input.block = ghost;
					placed = true;
				} else if (isStatementInput) {
					chainTail(ghost).next = { block: existing };
					input.block = ghost;
					placed = true;
				}
			}
			if (!placed) {
				ghost.x = a.x !== undefined ? a.x : 0;
				ghost.y = a.y !== undefined ? a.y : 0;
				merged.blocks.blocks.push(ghost);
				orphans.add(a.id);
			}
			for (const [id, blk] of ghostIdx) {
				idx.set(id, blk);
			}
		}
		return { state: merged, ghosts, orphans };
	}

	// ---------- Restore planning (editor applies the steps with Blockly) ----------

	/**
	 * Where a left block should go in `willExist` (ids present after earlier steps).
	 * Anchor: { afterId } | { parentId, input } | { topLevel: true, x, y }
	 */
	function anchorFor(a, willExist, A) {
		if (a.prevId && willExist.has(a.prevId)) {
			return { afterId: a.prevId };
		}
		if (a.container && willExist.has(a.container)) {
			// First block of an input: keep it first; later blocks whose prev is gone go to the input head too.
			return { parentId: a.container, input: a.input };
		}
		let x = a.x;
		let y = a.y;
		if (x === undefined) {
			// Nested block whose parents are gone: use its old root's position, nudged so it is visible.
			let root = a;
			while (root && root.x === undefined) {
				root = A.get(root.prevId || root.container);
			}
			x = root ? root.x + 40 : 40;
			y = root ? root.y + 40 : 40;
		}
		// orphan: the block used to be attached somewhere that no longer exists.
		return { topLevel: true, x, y, orphan: Boolean(a.container || a.prevId) };
	}

	/**
	 * Plan restoring `keys` (DiffItem keys from diff(left, current)) so the current program
	 * matches the left version for those items only.
	 * Step: { op: 'remove', id } | { op: 'setFields', id, changes:[{field,value}] }
	 *     | { op: 'insert', key, state, anchor } | { op: 'move', id, anchor }
	 * Returns { steps, skipped: [{ key, reason }] } — reason 'extraState' when a mutation changed.
	 */
	function planRestore(leftState, currentState, keys) {
		const { items, left: A, right: B } = diff(leftState, currentState);
		const wanted = new Set(keys || []);
		const chosen = items.filter(i => wanted.has(i.key));
		const steps = [];
		const skipped = [];
		const missing = [...wanted].filter(k => !items.some(i => i.key === k));
		for (const key of missing) {
			skipped.push({ key, reason: 'stale' });
		}

		const willExist = new Set(B.keys());
		const removing = new Set(chosen.filter(i => i.kind === 'add').map(i => i.id));
		for (const id of removing) {
			willExist.delete(id);
		}
		const restoringDel = chosen.filter(i => i.kind === 'del').map(i => A.get(i.id)).sort((x, y) => x.order - y.order);
		for (const a of restoringDel) {
			willExist.add(a.id);
		}

		// 1. Field changes first (they never move anything).
		for (const it of chosen.filter(i => i.kind === 'mod')) {
			const changes = [];
			for (const c of it.changes) {
				if (c.field === '@extraState') {
					skipped.push({ key: it.key, reason: 'extraState' });
					continue;
				}
				changes.push({ field: c.field, value: A.get(it.id).vals[c.field] ?? null, raw: rawFieldValue(A.get(it.id).state, c.field) });
			}
			if (changes.length) {
				steps.push({ op: 'setFields', id: it.id, changes });
			}
		}

		// 2. Put deleted blocks back, parents and earlier blocks first.
		const placedNow = new Set(B.keys());
		for (const id of removing) {
			placedNow.delete(id);
		}
		for (const a of restoringDel) {
			const state = prunedCopy(A, a.id, () => false);
			reidShadows(state, `sbrestore${a.id}:`);
			steps.push({ op: 'insert', key: `del:${a.id}`, id: a.id, state, anchor: anchorFor(a, placedNow, A) });
			placedNow.add(a.id);
		}

		// 3. Moves back to the left position.
		for (const it of chosen.filter(i => i.kind === 'move')) {
			steps.push({ op: 'move', id: it.id, anchor: anchorFor(A.get(it.id), placedNow, A) });
		}

		// 4. Remove added blocks last so anchors above still resolve.
		for (const it of chosen.filter(i => i.kind === 'add')) {
			steps.push({ op: 'remove', id: it.id });
		}
		return { steps, skipped };
	}

	/** The serialized value for a field key ('NAME', 'INPUT.FIELD', '@disabled') on a left block. */
	function rawFieldValue(state, key) {
		if (key === '@disabled') {
			return state.enabled === false || Boolean(state.disabledReasons);
		}
		const parts = key.split('.');
		let blk = state;
		for (let i = 0; i < parts.length - 1; i++) {
			const input = blk && blk.inputs && blk.inputs[parts[i]];
			blk = input && input.shadow;
		}
		if (!blk || !blk.fields) {
			return null;
		}
		const value = blk.fields[parts[parts.length - 1]];
		return value === undefined ? null : clone(value);
	}

	return Object.freeze({
		flatten,
		diff,
		summarize,
		classifyBackupName,
		dateGroup,
		collapseAutoRuns,
		mergeGhosts,
		planRestore,
		rawFieldValue,
		fieldValue,
	});
});
