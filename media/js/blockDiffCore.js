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
	function fieldValue(value, varNames) {
		if (value && typeof value === 'object') {
			// Variable fields serialize as { id }; compare by name so two files that made the
			// same variable separately (different ids) still match.
			if (typeof value.id === 'string') {
				const name = varNames && varNames.get(value.id);
				return name !== undefined ? `var:${name}` : `var:${value.id}`;
			}
			return JSON.stringify(value);
		}
		return value === undefined || value === null ? '' : String(value);
	}

	/** Fold shadow-only inputs (and nested shadows) into the parent's values as INPUT.FIELD keys. */
	function collectShadowValues(prefix, shadow, vals, varNames) {
		if (!shadow || typeof shadow !== 'object') {
			return;
		}
		for (const [name, value] of Object.entries(shadow.fields || {})) {
			vals[`${prefix}.${name}`] = fieldValue(value, varNames);
		}
		for (const [name, input] of Object.entries(shadow.inputs || {})) {
			if (input && input.shadow && !input.block) {
				collectShadowValues(`${prefix}.${name}`, input.shadow, vals, varNames);
			}
		}
	}

	/**
	 * extraState compared by content: keys sorted, empty lists, nulls and the top-level format `version`
	 * dropped, so the same mutation saved by an older release (no `version`, missing empty `arguments`)
	 * is not reported as a change.
	 */
	function stableJson(value) {
		const norm = (v, top) => {
			if (Array.isArray(v)) {
				return v.map(x => norm(x, false));
			}
			if (v && typeof v === 'object') {
				const out = {};
				for (const k of Object.keys(v).sort()) {
					const x = v[k];
					if (x === null || x === undefined || (Array.isArray(x) && !x.length) || (top && k === 'version')) {
						continue;
					}
					out[k] = norm(x, false);
				}
				return out;
			}
			return v;
		};
		return JSON.stringify(norm(value, true));
	}

	function blockValues(block, varNames) {
		const vals = {};
		for (const [name, value] of Object.entries(block.fields || {})) {
			vals[name] = fieldValue(value, varNames);
		}
		for (const [name, input] of Object.entries(block.inputs || {})) {
			if (!input) {
				continue;
			}
			// A real block plugged over a shadow hides the shadow; only shadow-only inputs count as values.
			if (input.shadow && (!input.block || input.block.id === input.shadow.id)) {
				collectShadowValues(name, input.shadow, vals, varNames);
			}
		}
		if (block.extraState !== undefined) {
			vals['@extraState'] = stableJson(block.extraState);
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
		const varNames = new Map();
		for (const v of (state && Array.isArray(state.variables) && state.variables) || []) {
			if (v && typeof v.id === 'string' && typeof v.name === 'string') {
				varNames.set(v.id, v.name);
			}
		}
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
				vals: blockValues(block, varNames),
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

	/** Blocks of each stack (slot), in order. */
	function slotLists(map) {
		const out = new Map();
		for (const blk of [...map.values()].sort((x, y) => x.order - y.order)) {
			const key = blk.container === null ? blk.slot : `${blk.container}/${blk.input}`;
			if (!out.has(key)) {
				out.set(key, []);
			}
			out.get(key).push(blk);
		}
		return out;
	}

	/** LCS over two arrays with an equality test; returns matched index pairs. */
	function lcsPairs(a, b, eq) {
		const n = a.length;
		const m = b.length;
		const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
		for (let i = n - 1; i >= 0; i--) {
			for (let j = m - 1; j >= 0; j--) {
				dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
			}
		}
		const pairs = [];
		let i = 0;
		let j = 0;
		while (i < n && j < m) {
			if (eq(a[i], b[j]) && dp[i][j] === dp[i + 1][j + 1] + 1) {
				pairs.push([i, j]);
				i++;
				j++;
			} else if (dp[i + 1][j] >= dp[i][j + 1]) {
				i++;
			} else {
				j++;
			}
		}
		return pairs;
	}

	/** Field values only (no shadow inputs): the "name" of a block such as a function or variable. */
	function headSignature(blk) {
		const fields = blk.state && blk.state.fields ? Object.keys(blk.state.fields).sort() : [];
		return `${blk.type}|${fields.map(f => `${f}=${blk.vals[f]}`).join('|')}`;
	}

	/**
	 * Pair blocks whose ids differ between the two files (for example lessons saved separately,
	 * or a program rebuilt by hand). Top-level stacks pair by type and their own field values
	 * (a function's name), or by type when only one of that type is unmatched on each side.
	 * Inside paired or same-id blocks, each stack is aligned by type in order.
	 * Returns Map rightId → leftId for the extra pairs.
	 */
	function matchUnpaired(A, B) {
		const remap = new Map();
		const taken = new Set();
		const matchedA = id => B.has(id) || taken.has(id);
		const leftOf = id => (A.has(id) ? id : remap.get(id));
		const pair = (bId, aId) => {
			remap.set(bId, aId);
			taken.add(aId);
		};

		// Top-level stacks.
		const looseA = [...A.values()].filter(a => a.container === null && a.prevId === null && !B.has(a.id));
		const looseB = [...B.values()].filter(b => b.container === null && b.prevId === null && !A.has(b.id));
		for (const pass of ['head', 'type']) {
			for (const b of looseB) {
				if (remap.has(b.id)) {
					continue;
				}
				const sameType = looseA.filter(a => !taken.has(a.id) && a.type === b.type);
				let hit = null;
				if (pass === 'head') {
					hit = sameType.find(a => headSignature(a) === headSignature(b)) || null;
				} else if (sameType.length === 1 && looseB.filter(x => !remap.has(x.id) && x.type === b.type).length === 1) {
					hit = sameType[0];
				}
				if (hit) {
					pair(b.id, hit.id);
				}
			}
		}

		// Align every stack under paired blocks (same id or matched above), breadth first.
		const slotsA = slotLists(A);
		const slotsB = slotLists(B);
		const queue = [];
		for (const b of B.values()) {
			if (A.has(b.id)) {
				queue.push([b.id, b.id]);
			}
		}
		for (const [bId, aId] of remap) {
			queue.push([bId, aId]);
		}
		const seen = new Set();
		const alignSlot = (keyA, keyB) => {
			const la = slotsA.get(keyA) || [];
			const lb = slotsB.get(keyB) || [];
			if (!la.length || !lb.length) {
				return;
			}
			// Pass 1 pairs blocks with the same type and field values; pass 2 pairs what is left by type.
			for (const sig of [headSignature, blk => blk.type]) {
				const tag = (blk, side) => {
					const l = side === 'b' ? leftOf(blk.id) : matchedA(blk.id) ? blk.id : null;
					return l ? `m:${l}` : `t:${sig(blk)}`;
				};
				const ta = la.map(x => tag(x, 'a'));
				const tb = lb.map(x => tag(x, 'b'));
				for (const [i, j] of lcsPairs(ta, tb, (x, y) => x === y)) {
					if (ta[i].startsWith('t:')) {
						pair(lb[j].id, la[i].id);
						queue.push([lb[j].id, la[i].id]);
					}
				}
			}
		};
		const drain = () => {
			while (queue.length) {
				const [bId, aId] = queue.shift();
				if (seen.has(bId)) {
					continue;
				}
				seen.add(bId);
				const a = A.get(aId);
				const b = B.get(bId);
				if (a.container === null && a.prevId === null && b.container === null && b.prevId === null) {
					alignSlot(a.slot, b.slot);
				}
				const inputs = new Set([...Object.keys(a.state.inputs || {}), ...Object.keys(b.state.inputs || {})]);
				for (const name of inputs) {
					alignSlot(`${aId}/${name}`, `${bId}/${name}`);
				}
			}
		};
		drain();

		// Last pass: a block that moved to another place and got a new id. Pair it only when its
		// type and field values are unique among the leftovers on both sides, and only when the
		// place it sits in is itself matched (or it is top level). Blocks inside a function or loop
		// that was deleted or added as a whole go with it, instead of being paired with look-alikes
		// elsewhere (restoring such a pair would pull blocks out of another part of the program).
		const placedA = a => a.container === null || matchedA(a.container);
		const placedB = b => b.container === null || A.has(b.container) || remap.has(b.container);
		const leftA = [...A.values()].filter(a => !matchedA(a.id) && placedA(a));
		const leftB = [...B.values()].filter(b => !A.has(b.id) && !remap.has(b.id) && placedB(b));
		const count = (list, sig) => list.filter(x => headSignature(x) === sig).length;
		for (const b of leftB) {
			const sig = headSignature(b);
			if (count(leftB, sig) !== 1 || count(leftA, sig) !== 1) {
				continue;
			}
			const a = leftA.find(x => headSignature(x) === sig);
			if (a && !taken.has(a.id)) {
				pair(b.id, a.id);
				queue.push([b.id, a.id]);
			}
		}
		drain();
		return remap;
	}

	/**
	 * Compare two serialized workspaces. `left` is the base (older), `right` the version shown.
	 * Returns { items, left: Map, right: Map, toLeft(id), toRight(id) }.
	 * Item ids are right-side ids for add/mod/move and left-side ids for del.
	 * DiffItem: { key, kind: 'add'|'mod'|'del'|'move', id, type, changes?, from?, to? }
	 */
	/**
	 * Lessons saved separately can reuse the same block id for unrelated blocks (cuby00640 is an LED
	 * block in one file and a function in another). An id only means "the same block" when the type
	 * matches too, so left blocks whose id is used by a different type on the right get a new id
	 * (`<id>~<n>`). Deterministic and idempotent: every entry point calls it, and the compare page
	 * shows the left side with the same ids.
	 */
	function disambiguate(leftState, rightState) {
		const rightTypes = new Map();
		const rightShadows = new Set(); // ids used only by shadows on the right
		const rightReal = new Set();
		const asShadow = (input, blk) => Boolean(input && input.shadow && blk && input.shadow.id === blk.id);
		const collect = (blk, shadow) => {
			if (!blk || typeof blk !== 'object') {
				return;
			}
			if (typeof blk.id === 'string') {
				rightTypes.set(blk.id, blk.type);
				(shadow ? rightShadows : rightReal).add(blk.id);
			}
			for (const input of Object.values(blk.inputs || {})) {
				collect(input && input.block, asShadow(input, input && input.block));
				collect(input && input.shadow, true);
			}
			collect(blk.next && blk.next.block, false);
		};
		for (const top of topBlocks(rightState)) {
			collect(top, false);
		}
		// A real block whose id is only a shadow on the right is a different block too (a number typed
		// into a slot vs. the slot's default value); restoring it under that id would clash with the shadow.
		const clash = (blk, shadow) =>
			blk &&
			typeof blk.id === 'string' &&
			rightTypes.has(blk.id) &&
			(rightTypes.get(blk.id) !== blk.type || (!shadow && rightShadows.has(blk.id) && !rightReal.has(blk.id)));
		let any = false;
		const leftIds = new Set();
		const scan = (blk, shadow) => {
			if (!blk || typeof blk !== 'object') {
				return;
			}
			if (typeof blk.id === 'string') {
				leftIds.add(blk.id);
			}
			any = any || clash(blk, shadow);
			for (const input of Object.values(blk.inputs || {})) {
				scan(input && input.block, asShadow(input, input && input.block));
				scan(input && input.shadow, true);
			}
			scan(blk.next && blk.next.block, false);
		};
		for (const top of topBlocks(leftState)) {
			scan(top, false);
		}
		if (!any) {
			return leftState;
		}
		const copy = clone(leftState);
		const rename = (blk, shadow) => {
			if (!blk || typeof blk !== 'object') {
				return;
			}
			if (clash(blk, shadow)) {
				let n = 1;
				while (leftIds.has(`${blk.id}~${n}`) || rightTypes.has(`${blk.id}~${n}`)) {
					n++;
				}
				blk.id = `${blk.id}~${n}`;
				leftIds.add(blk.id);
			}
			for (const input of Object.values(blk.inputs || {})) {
				const same = input && input.shadow && input.block && input.shadow.id === input.block.id;
				rename(input && input.block, asShadow(input, input && input.block));
				if (same) {
					// the block is the shadow itself: keep both ids in step
					input.shadow.id = input.block.id;
				} else {
					rename(input && input.shadow, true);
				}
			}
			rename(blk.next && blk.next.block, false);
		};
		for (const top of topBlocks(copy)) {
			rename(top, false);
		}
		return copy;
	}

	function diff(leftState, rightState) {
		leftState = disambiguate(leftState, rightState);
		const A = flatten(leftState);
		const Braw = flatten(rightState);
		const remap = matchUnpaired(A, Braw);
		const back = new Map([...remap].map(([b, a]) => [a, b]));
		const toLeft = id => (id === null || id === undefined ? id : remap.get(id) || id);
		const toRight = id => (id === null || id === undefined ? id : back.get(id) || id);
		// Right blocks re-keyed into left ids so the comparison below works on one id space.
		const B = new Map();
		for (const b of Braw.values()) {
			const id = toLeft(b.id);
			const slot = b.container === null ? `top:${toLeft(b.slot.slice(4))}` : `${toLeft(b.container)}/${b.input}`;
			B.set(id, { ...b, id, rid: b.id, container: toLeft(b.container), prevId: toLeft(b.prevId), slot });
		}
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
				items.push({ key: `add:${b.rid}`, kind: 'add', id: b.rid, type: b.type });
				continue;
			}
			const keys = Object.keys({ ...a.vals, ...b.vals }).filter(k => (a.vals[k] ?? null) !== (b.vals[k] ?? null));
			if (keys.length) {
				items.push({
					key: `mod:${b.rid}`,
					kind: 'mod',
					id: b.rid,
					type: b.type,
					changes: keys.map(k => ({ field: k, oldValue: a.vals[k] ?? null, newValue: b.vals[k] ?? null })),
				});
			}
			if (!sameSlot(a, b) || reordered.has(b.id)) {
				items.push({
					key: `move:${b.rid}`,
					kind: 'move',
					id: b.rid,
					type: b.type,
					from: { container: toRight(a.container), input: a.input },
					to: { container: toRight(b.container), input: b.input },
				});
			}
		}
		for (const a of [...A.values()].sort((x, y) => x.order - y.order)) {
			if (!B.has(a.id)) {
				items.push({ key: `del:${a.id}`, kind: 'del', id: a.id, type: a.type, from: { container: toRight(a.container), input: a.input } });
			}
		}
		return { items, left: A, right: Braw, toLeft, toRight };
	}

	/**
	 * Fold added (or removed) blocks that sit inside or after another added (removed) block into
	 * that block's item, so a new function shows as one change instead of one per row.
	 * Takes the result of diff(); returns items with `keys` (all member keys, root first),
	 * `ids` (member block ids) and `count`.
	 */
	function groupItems(result) {
		const { items, left: A, right: B } = result;
		const byKey = new Map(items.map(i => [i.key, i]));
		const rootOf = (it) => {
			const map = it.kind === 'add' ? B : A;
			let cur = it;
			for (let guard = 0; guard < 10000; guard++) {
				const blk = map.get(cur.id);
				const parentId = blk && (blk.prevId || blk.container);
				const parent = parentId ? byKey.get(`${it.kind}:${parentId}`) : null;
				if (!parent) {
					return cur;
				}
				cur = parent;
			}
			return cur;
		};
		const groups = new Map();
		const out = [];
		for (const it of items) {
			if (it.kind !== 'add' && it.kind !== 'del') {
				out.push({ ...it, keys: [it.key], ids: [it.id], count: 1 });
				continue;
			}
			const root = rootOf(it);
			let g = groups.get(root.key);
			if (!g) {
				g = { ...root, keys: [root.key], ids: [root.id], count: 1 };
				groups.set(root.key, g);
				out.push(g);
			}
			if (it !== root) {
				g.keys.push(it.key);
				g.ids.push(it.id);
				g.count++;
			}
		}
		return out;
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

	/** auto_conflict_* → conflict-editor / conflict-external, auto_restore_* → before-restore, auto_* → auto, anything else → manual. */
	function classifyBackupName(name) {
		const n = String(name || '');
		if (n.startsWith('auto_restore_')) {
			return 'before-restore';
		}
		if (n.startsWith('auto_conflict_editor_')) {
			return 'conflict-editor';
		}
		if (n.startsWith('auto_conflict_external_')) {
			return 'conflict-external';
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
		leftState = disambiguate(leftState, rightState);
		const isStatementInputFn = opts && typeof opts.isStatementInput === 'function' ? opts.isStatementInput : null;
		const { left: A, toRight } = diff(leftState, rightState);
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
			const prevId = toRight(a.prevId);
			const containerId = toRight(a.container);
			if (prevId && idx.has(prevId)) {
				const prev = idx.get(prevId);
				const after = prev.next && prev.next.block;
				prev.next = { block: ghost };
				if (after) {
					chainTail(ghost).next = { block: after };
				}
				placed = true;
			} else if (containerId && idx.has(containerId)) {
				const parent = idx.get(containerId);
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
	function anchorFor(a, willExist, A, toRight, inPlace) {
		const live = toRight || (id => id);
		if (inPlace && a.container && willExist.has(a.container)) {
			// Go after the nearest block above it (in the backup) that is already in the backup's place.
			// A block above it that sits elsewhere in the current program (it was moved too) would drag
			// this block along to the wrong place, so skip it; with none left, go first in the input.
			for (let p = a.prevId ? A.get(a.prevId) : null; p; p = p.prevId ? A.get(p.prevId) : null) {
				if (willExist.has(p.id) && inPlace(p.id, a)) {
					return { afterId: live(p.id) };
				}
			}
			return { parentId: live(a.container), input: a.input };
		}
		if (a.prevId && willExist.has(a.prevId)) {
			return { afterId: live(a.prevId) };
		}
		if (a.container && willExist.has(a.container)) {
			// First block of an input: keep it first; later blocks whose prev is gone go to the input head too.
			return { parentId: live(a.container), input: a.input };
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
	 * Returns { steps, skipped: [{ key, reason }] } — reason 'stale' when a key is no longer in the diff.
	 */
	function planRestore(leftState, currentState, keys) {
		leftState = disambiguate(leftState, currentState);
		const { items, left: A, right: B, toLeft, toRight } = diff(leftState, currentState);
		const wanted = new Set(keys || []);
		const chosen = items.filter(i => wanted.has(i.key));
		const steps = [];
		const skipped = [];
		const missing = [...wanted].filter(k => !items.some(i => i.key === k));
		for (const key of missing) {
			skipped.push({ key, reason: 'stale' });
		}

		// Ids below are in the left file's id space; anchors are turned back into live ids.
		const liveIds = [...B.keys()].map(toLeft);
		const removing = new Set(chosen.filter(i => i.kind === 'add').map(i => i.id));
		const willExist = new Set(liveIds);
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
					// Reload the backup's mutation (a renamed call, "else if" count, parameters...). Blocks in
					// inputs the reshaped block still has are plugged back; the rest are moved or removed below.
					changes.push({ field: '@extraState', value: c.oldValue, raw: clone(A.get(toLeft(it.id)).state.extraState) });
					continue;
				}
				// The backup's value sits in a shadow the current program no longer has (a block was plugged in
				// without one, e.g. "repeat 3" → "repeat <steps>"): put the shadow back instead of setting a field.
				const dot = c.field.indexOf('.');
				if (dot > 0) {
					const input = c.field.slice(0, dot);
					const leftIn = A.get(toLeft(it.id)).state.inputs && A.get(toLeft(it.id)).state.inputs[input];
					const live = B.get(it.id) && B.get(it.id).state;
					const liveIn = live && live.inputs && live.inputs[input];
					const covered = inp => Boolean(inp && inp.block && !(inp.shadow && inp.shadow.id === inp.block.id));
					// Also when the current shadow is hidden under a block that is taken away later: setting a
					// field would reach that block, not the shadow.
					if (
						leftIn &&
						leftIn.shadow &&
						!covered(leftIn) &&
						!(liveIn && liveIn.shadow && liveIn.shadow.type === leftIn.shadow.type && !covered(liveIn))
					) {
						if (!changes.some(x => x.field === `@shadow.${input}`)) {
							changes.push({ field: `@shadow.${input}`, value: null, raw: clone(leftIn.shadow) });
						}
						continue;
					}
					// The other way round: the backup has no shadow in this input (a block was dropped in with
					// none, e.g. a servo angle set to a formula), but the current one keeps one under the block.
					// Setting a field cannot express "no shadow", so take the shadow away.
					if (!(leftIn && leftIn.shadow) && liveIn && liveIn.shadow) {
						if (!changes.some(x => x.field === `@shadow.${input}`)) {
							changes.push({ field: `@shadow.${input}`, value: null, raw: null });
						}
						continue;
					}
				}
				changes.push({ field: c.field, value: A.get(toLeft(it.id)).vals[c.field] ?? null, raw: rawFieldValue(A.get(toLeft(it.id)).state, c.field) });
			}
			if (changes.length) {
				steps.push({ op: 'setFields', id: it.id, changes });
			}
		}

		// A block taken out of a value input (removed, or moved back elsewhere) uncovers the shadow under
		// it. When the backup has no shadow there (e.g. "angle <formula>" with no default number), take
		// the shadow away too, or a stray default value appears.
		for (const it of chosen.filter(i => i.kind === 'add' || i.kind === 'move')) {
			const b = B.get(it.id);
			const parentLeft = b && b.container ? A.get(toLeft(b.container)) : null;
			const parentLive = b && b.container ? B.get(b.container) : null;
			const liveIn = parentLive && parentLive.state.inputs && parentLive.state.inputs[b.input];
			const leftIn = parentLeft && parentLeft.state.inputs && parentLeft.state.inputs[b.input];
			if (!parentLeft || !liveIn || !liveIn.shadow || (leftIn && leftIn.shadow)) {
				continue;
			}
			const field = `@shadow.${b.input}`;
			let step = steps.find(st => st.op === 'setFields' && st.id === b.container);
			if (!step) {
				step = { op: 'setFields', id: b.container, changes: [] };
				steps.push(step);
			}
			if (!step.changes.some(c => c.field === field)) {
				step.changes.push({ field, value: null, raw: null });
			}
		}

		// 2. Put deleted blocks back and move blocks back, together in the left file's order, so a
		// block is always placed after the block it follows there (a restored block that goes after a
		// moved one must wait until that one is back in place).
		const placedNow = new Set(liveIds);
		for (const id of removing) {
			placedNow.delete(id);
		}
		// Left ids that already sit where the backup has them (same input or stack), or are put there by an
		// earlier step of this plan.
		const settled = new Set();
		const slotKey = x => (x.container === null || x.container === undefined ? x.slot : `${x.container}/${x.input}`);
		const inPlace = (leftId, a) => {
			if (settled.has(leftId)) {
				return true;
			}
			const b = B.get(toRight(leftId));
			if (!b || removing.has(toRight(leftId))) {
				return false;
			}
			const liveSlot = b.container === null ? `top:${toLeft(b.slot.slice(4))}` : `${toLeft(b.container)}/${b.input}`;
			return liveSlot === slotKey(a);
		};
		const placing = [
			...restoringDel.map(a => ({ a, move: null })),
			...chosen.filter(i => i.kind === 'move').map(it => ({ a: A.get(toLeft(it.id)), move: it })),
		].sort((x, y) => x.a.order - y.a.order);
		for (const { a, move } of placing) {
			if (move) {
				steps.push({ op: 'move', id: move.id, anchor: anchorFor(a, placedNow, A, toRight, inPlace) });
				settled.add(a.id);
				continue;
			}
			const state = prunedCopy(A, a.id, () => false);
			reidShadows(state, `sbrestore${a.id}:`);
			steps.push({ op: 'insert', key: `del:${a.id}`, id: a.id, state, anchor: anchorFor(a, placedNow, A, toRight, inPlace) });
			placedNow.add(a.id);
			settled.add(a.id);
		}

		// 3. Remove added blocks last so anchors above still resolve.
		for (const it of chosen.filter(i => i.kind === 'add')) {
			steps.push({ op: 'remove', id: it.id });
		}
		return { steps, skipped, variables: variablesForSteps(steps, leftState, currentState) };
	}

	/**
	 * Variables the restored blocks use that the current program no longer has.
	 * A variable with the same name and type in the current program is reused (the step's
	 * reference is rewritten to its id); otherwise it is returned so it can be created first,
	 * keeping the left file's name, type and id. Without this Blockly picks some other variable.
	 */
	function variablesForSteps(steps, leftState, currentState) {
		const leftVars = new Map((leftState.variables || []).map(v => [v.id, v]));
		const current = currentState.variables || [];
		const currentById = new Map(current.map(v => [v.id, v]));
		const keyOf = v => `${v.type || ''}\u0000${v.name}`;
		const byName = new Map(current.map(v => [keyOf(v), v.id]));
		const usedIds = new Set(current.map(v => v.id));
		const create = new Map(); // left id -> variable to create
		const fix = ref => {
			if (!ref || typeof ref !== 'object' || typeof ref.id !== 'string') {
				return;
			}
			const v = leftVars.get(ref.id);
			const live = currentById.get(ref.id);
			if (!v) {
				return;
			}
			// Files made separately can reuse the same variable id for different names; match by name.
			if (live && keyOf(live) === keyOf(v)) {
				return;
			}
			const same = byName.get(keyOf(v));
			if (same) {
				ref.id = same;
				return;
			}
			if (!create.has(v.id)) {
				let id = v.id;
				for (let n = 1; usedIds.has(id); n++) {
					id = `${v.id}_${n}`;
				}
				usedIds.add(id);
				create.set(v.id, { name: v.name, type: v.type || '', id });
			}
			ref.id = create.get(v.id).id;
		};
		const walk = blk => {
			if (!blk || typeof blk !== 'object') {
				return;
			}
			for (const value of Object.values(blk.fields || {})) {
				fix(value);
			}
			for (const input of Object.values(blk.inputs || {})) {
				walk(input.block);
				walk(input.shadow);
			}
			if (blk.next) {
				walk(blk.next.block);
				walk(blk.next.shadow);
			}
		};
		for (const step of steps) {
			if (step.op === 'insert') {
				walk(step.state);
			} else if (step.op === 'setFields') {
				for (const c of step.changes) {
					fix(c.raw);
				}
			}
		}
		return [...create.values()];
	}

	const STATEMENT_INPUT = /^(DO|ELSE|STACK|SUBSTACK|SETUP|LOOP|STATEMENT)/i;
	const FUNCTION_DEF = 'arduino_function';
	const FUNCTION_CALL = 'arduino_function_call';
	const funcName = state => {
		if (!state) {
			return null;
		}
		const field = state.fields && state.fields.NAME;
		if (typeof field === 'string' && field) {
			return field;
		}
		return state.extraState && typeof state.extraState.name === 'string' ? state.extraState.name : null;
	};

	/**
	 * Items that must go with `keys` so the restored program still works:
	 * - putting back a function call whose function the current program lacks brings back that function
	 *   (and, in turn, functions it calls);
	 * - removing an added function that added calls still use removes those calls too;
	 * - renaming a function back renames the calls that were renamed with it.
	 * Returns { keys: all keys to restore, related: [{ key, because, reason, name }] } — whole add/del
	 * groups are added, so a function comes back with its body.
	 */
	function withRelated(leftState, currentState, keys, opts) {
		leftState = disambiguate(leftState, currentState);
		const result = diff(leftState, currentState);
		const { items, left: A, right: B } = result;
		const isStatementInput =
			opts && typeof opts.isStatementInput === 'function' ? opts.isStatementInput : (type, input) => STATEMENT_INPUT.test(input || '');
		const toRight = id => (typeof result.toRight === 'function' ? result.toRight(id) : id);
		// The item that puts a left block back (del) or moves it back (move), and the item that removes
		// (add) or moves away a current block.
		const itemForLeft = leftId => items.find(i => (i.kind === 'del' && i.id === leftId) || (i.kind === 'move' && toLeftId(result, i.id) === leftId));
		const itemForRight = rightId => items.find(i => (i.kind === 'add' || i.kind === 'move') && i.id === rightId);
		const realIn = (state, input) => {
			const inp = state && state.inputs && state.inputs[input];
			return inp && inp.block && !(inp.shadow && inp.shadow.id === inp.block.id) ? inp.block.id : null;
		};
		const groupOf = new Map();
		for (const g of groupItems(result)) {
			for (const k of g.keys) {
				groupOf.set(k, g);
			}
		}
		const byKey = new Map(items.map(i => [i.key, i]));
		const set = new Set((keys || []).filter(k => byKey.has(k)));
		const related = [];
		const take = (key, because, reason, name) => {
			const g = groupOf.get(key);
			let added = false;
			for (const k of g ? g.keys : [key]) {
				if (!set.has(k)) {
					set.add(k);
					added = true;
				}
			}
			if (added) {
				related.push({ key: g ? g.key : key, keys: g ? [...g.keys] : [key], because, reason, name });
			}
			return added;
		};
		const blockOf = it => (it.kind === 'del' ? A.get(it.id) : B.get(it.id));
		for (let changed = true, guard = 0; changed && guard < 100; guard++) {
			changed = false;
			// Function names the program will have after restoring the chosen items.
			const defs = new Set();
			for (const b of B.values()) {
				if (b.type === FUNCTION_DEF && !set.has(`add:${b.id}`)) {
					defs.add(funcName(b.state));
				}
			}
			for (const k of set) {
				const it = byKey.get(k);
				if (it.kind === 'del' && it.type === FUNCTION_DEF) {
					defs.add(funcName(A.get(it.id).state));
				}
				if (it.kind === 'mod' && it.type === FUNCTION_DEF) {
					const left = A.get(toLeftId(result, it.id));
					defs.delete(funcName(B.get(it.id).state));
					defs.add(funcName(left && left.state));
				}
			}
			for (const k of [...set]) {
				const it = byKey.get(k);
				// A value that differs only because a block is plugged over it ("by 1" vs "by <deg>"): the
				// change is really that block coming back or going away, so take that item along.
				if (it.kind === 'mod') {
					const leftBlock = A.get(toLeftId(result, it.id));
					for (const c of it.changes || []) {
						const dot = c.field.indexOf('.');
						if (dot <= 0) {
							continue;
						}
						const input = c.field.slice(0, dot);
						const lid = realIn(leftBlock && leftBlock.state, input);
						const rid = realIn(B.get(it.id) && B.get(it.id).state, input);
						for (const other of [lid && itemForLeft(lid), rid && itemForRight(rid)]) {
							if (other && other.key !== k && take(other.key, k, 'input', null)) {
								changed = true;
							}
						}
					}
				}
				// Putting a block back into a value input takes that input from whatever holds it now, which
				// would end up loose; move that block back too (or remove it, if it was added).
				if (it.kind === 'del' || it.kind === 'move') {
					const a = A.get(it.kind === 'del' ? it.id : toLeftId(result, it.id));
					const parent = a && a.container ? A.get(a.container) : null;
					// Going back into a block the current program no longer has (e.g. a removed function):
					// that block has to come back first, or this one would end up loose.
					const home = parent && items.find(i => i.kind === 'del' && i.id === parent.id);
					if (home && home.key !== k && take(home.key, k, 'container', null)) {
						changed = true;
					}
					// A loose stack in the backup: the block it hangs under has to go back to that stack too.
					const above = a && !a.container && a.prevId ? itemForLeft(a.prevId) : null;
					if (above && above.key !== k && take(above.key, k, 'stack', null)) {
						changed = true;
					}
					if (parent && !isStatementInput(parent.type, a.input)) {
						const live = B.get(toRight(a.container));
						const rid = realIn(live && live.state, a.input);
						const other = rid && rid !== it.id && itemForRight(rid);
						if (other && other.key !== k && take(other.key, k, 'input', null)) {
							changed = true;
						}
					}
				}
				// A call that comes back (or is renamed back) needs its function.
				let needed = null;
				if (it.kind === 'del' && it.type === FUNCTION_CALL) {
					needed = funcName(A.get(it.id).state);
				} else if (it.kind === 'mod' && it.type === FUNCTION_CALL) {
					const left = A.get(toLeftId(result, it.id));
					needed = funcName(left && left.state);
				}
				if (needed && !defs.has(needed)) {
					const def = items.find(d => d.kind === 'del' && d.type === FUNCTION_DEF && funcName(A.get(d.id).state) === needed);
					if (def && take(def.key, k, 'function', needed)) {
						changed = true;
					}
				}
				// Removing an added function: added calls to it go too.
				if (it.kind === 'add' && it.type === FUNCTION_DEF) {
					const name = funcName(blockOf(it).state);
					if (!defs.has(name)) {
						for (const c of items) {
							if (c.kind === 'add' && c.type === FUNCTION_CALL && !set.has(c.key) && funcName(B.get(c.id).state) === name && take(c.key, k, 'caller', name)) {
								changed = true;
							}
						}
					}
				}
				// Renaming a function back: calls renamed with it are renamed back too.
				if (it.kind === 'mod' && it.type === FUNCTION_DEF) {
					const newName = funcName(B.get(it.id).state);
					for (const c of items) {
						if (c.kind === 'mod' && c.type === FUNCTION_CALL && !set.has(c.key) && funcName(B.get(c.id).state) === newName && take(c.key, k, 'rename', newName)) {
							changed = true;
						}
					}
				}
			}
		}
		return { keys: [...set], related };
	}

	const toLeftId = (result, id) => (typeof result.toLeft === 'function' ? result.toLeft(id) : id);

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
		disambiguate,
		flatten,
		diff,
		summarize,
		groupItems,
		classifyBackupName,
		dateGroup,
		collapseAutoRuns,
		mergeGhosts,
		planRestore,
		withRelated,
		rawFieldValue,
		fieldValue,
	});
});
