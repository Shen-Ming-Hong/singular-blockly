/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * TXT 虛擬按鈕的比較與套用計畫：純函式，比較頁、主編輯器和 Node 測試共用。
 * 這裡不碰 DOM 也不碰 Blockly；按鈕文件的格式見 specs/084-txt-controls-diff/data-model.md。
 *
 * - diff：用 stableId 配對兩份按鈕，分成新增（只在右邊）、修改、刪除（只在左邊）
 * - related：待還原的積木用到、目前卻沒有的按鈕
 * - plan：把選定的按鈕差異套回目前的文件；建回的按鈕找空位、名稱重複就改名
 */

(function (root, factory) {
	'use strict';

	const api = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.txtControlsDiff = api;
	}
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
	'use strict';

	const KEY_PREFIX = 'txt:';
	const GAP = 8; // 建回的按鈕和其他按鈕至少隔開的距離（px）
	const STEP = 8; // 找空位時每一步移動的距離（px）
	const MAX_RADIUS = 2000;
	const READ_BUTTON_BLOCK = 'txt_virtual_button_state';
	const PARTS = ['name', 'identifier', 'position', 'size', 'style'];

	const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
	const controlsOf = doc => (doc && Array.isArray(doc.controls) ? doc.controls.filter(c => c && typeof c.stableId === 'string' && c.stableId) : []);
	const defaultStyleOf = control => JSON.stringify((control && control.style) || {});
	const num = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
	const rectOf = c => ({
		x: num(c && c.position && c.position.x, 0),
		y: num(c && c.position && c.position.y, 0),
		w: num(c && c.size && c.size.width, 120),
		h: num(c && c.size && c.size.height, 48),
	});

	/** 兩顆按鈕差在哪些地方；顏色用 styleOf（通常是目前主題下實際顯示的顏色）比較 */
	function changedParts(a, b, styleOf) {
		const parts = [];
		if (a.displayName !== b.displayName) {
			parts.push('name');
		}
		if (a.identifier !== b.identifier) {
			parts.push('identifier');
		}
		const ra = rectOf(a);
		const rb = rectOf(b);
		if (ra.x !== rb.x || ra.y !== rb.y) {
			parts.push('position');
		}
		if (ra.w !== rb.w || ra.h !== rb.h) {
			parts.push('size');
		}
		if (JSON.stringify(styleOf(a)) !== JSON.stringify(styleOf(b))) {
			parts.push('style');
		}
		return parts;
	}

	/**
	 * 比較兩份按鈕文件。回傳依畫面由上到下、由左到右排好的差異項目：
	 * { key: 'txt:<id>', id, kind: 'add' | 'mod' | 'del', parts, left, right }
	 */
	function diff(leftDoc, rightDoc, styleOf) {
		const style = typeof styleOf === 'function' ? styleOf : defaultStyleOf;
		const left = new Map(controlsOf(leftDoc).map(c => [c.stableId, c]));
		const right = new Map(controlsOf(rightDoc).map(c => [c.stableId, c]));
		const items = [];
		for (const [id, l] of left) {
			const r = right.get(id);
			if (!r) {
				items.push({ key: KEY_PREFIX + id, id, kind: 'del', parts: [], left: l, right: null });
				continue;
			}
			const parts = changedParts(l, r, style);
			if (parts.length) {
				items.push({ key: KEY_PREFIX + id, id, kind: 'mod', parts, left: l, right: r });
			}
		}
		for (const [id, r] of right) {
			if (!left.has(id)) {
				items.push({ key: KEY_PREFIX + id, id, kind: 'add', parts: [], left: null, right: r });
			}
		}
		const at = it => rectOf(it.right || it.left);
		return items.sort((a, b) => at(a).y - at(b).y || at(a).x - at(b).x || a.id.localeCompare(b.id));
	}

	/** 在一份積木狀態裡依序走過每一塊積木（含輸入格與下一塊） */
	function eachBlock(state, visit) {
		const walk = block => {
			for (let b = block; b && typeof b === 'object'; b = b.next && b.next.block) {
				visit(b);
				for (const input of Object.values(b.inputs || {})) {
					if (input && input.block) {
						walk(input.block);
					}
				}
			}
		};
		for (const top of (state && state.blocks && Array.isArray(state.blocks.blocks) && state.blocks.blocks) || []) {
			walk(top);
		}
	}

	const buttonIdOf = block => (block && block.type === READ_BUTTON_BLOCK && block.fields && typeof block.fields.BUTTON_ID === 'string' ? block.fields.BUTTON_ID : '');

	/** 一份積木裡有幾塊「讀取虛擬按鈕」用到這顆按鈕 */
	function countReferences(state, id) {
		let n = 0;
		eachBlock(state, b => {
			if (buttonIdOf(b) === id) {
				n++;
			}
		});
		return n;
	}

	/**
	 * 待還原的積木（del:、mod: 開頭的鍵）在左邊用到、但目前沒有的按鈕。
	 * 回傳 [{ id, because }]，because 是第一個用到它的積木變更鍵。
	 */
	function related(leftState, leftDoc, rightDoc, blockKeys) {
		const inLeft = new Set(controlsOf(leftDoc).map(c => c.stableId));
		const inRight = new Set(controlsOf(rightDoc).map(c => c.stableId));
		const byId = new Map();
		eachBlock(leftState, b => {
			if (typeof b.id === 'string') {
				byId.set(b.id, b);
			}
		});
		const out = [];
		const seen = new Set();
		for (const key of blockKeys || []) {
			const m = /^(del|mod):(.+)$/.exec(String(key));
			if (!m) {
				continue;
			}
			const id = buttonIdOf(byId.get(m[2]));
			if (id && inLeft.has(id) && !inRight.has(id) && !seen.has(id)) {
				seen.add(id);
				out.push({ id, because: key });
			}
		}
		return out;
	}

	/** 實際積木裡用到、目前沒有、但備份裡有的按鈕（主編輯器套用積木後再檢查一次） */
	function missingReferences(state, baseDoc, currentDoc) {
		const inBase = new Set(controlsOf(baseDoc).map(c => c.stableId));
		const inCurrent = new Set(controlsOf(currentDoc).map(c => c.stableId));
		const out = [];
		eachBlock(state, b => {
			const id = buttonIdOf(b);
			if (id && inBase.has(id) && !inCurrent.has(id) && !out.includes(id)) {
				out.push(id);
			}
		});
		return out;
	}

	const overlaps = (a, b) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;

	/**
	 * 從 rect 的原位置開始，依距離由近到遠找第一個不和 others 重疊（含間距）的位置；
	 * 座標不小於 0。找不到就放在所有按鈕下方。回傳 { x, y }。
	 */
	function findFreeSpot(rect, others) {
		const free = (x, y) => others.every(o => !overlaps({ x, y, w: rect.w, h: rect.h }, o));
		if (free(rect.x, rect.y)) {
			return { x: rect.x, y: rect.y };
		}
		for (let r = STEP; r <= MAX_RADIUS; r += STEP) {
			const ring = [];
			for (let dx = -r; dx <= r; dx += STEP) {
				for (const dy of Math.abs(dx) === r ? rangeStep(-r, r) : [-r, r]) {
					const x = rect.x + dx;
					const y = rect.y + dy;
					if (x >= 0 && y >= 0) {
						ring.push({ x, y, d: Math.hypot(dx, dy) });
					}
				}
			}
			ring.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
			const hit = ring.find(p => free(p.x, p.y));
			if (hit) {
				return { x: hit.x, y: hit.y };
			}
		}
		const bottom = others.reduce((m, o) => Math.max(m, o.y + o.h), 0);
		return { x: Math.max(0, rect.x), y: bottom + GAP * 2 };
	}

	function rangeStep(from, to) {
		const out = [];
		for (let v = from; v <= to; v += STEP) {
			out.push(v);
		}
		return out;
	}

	/** 名稱重複時加上「 (2)」「 (3)」…，直到不在 taken 裡 */
	function uniqueName(name, taken) {
		if (!taken.has(name)) {
			return name;
		}
		for (let n = 2; ; n++) {
			const next = `${name} (${n})`;
			if (!taken.has(next)) {
				return next;
			}
		}
	}

	/** 識別名稱重複時加上 _2、_3…（和主編輯器建立按鈕時的規則相同） */
	function uniqueIdentifier(identifier, taken) {
		if (!taken.has(identifier)) {
			return identifier;
		}
		for (let n = 2; ; n++) {
			const next = `${identifier}_${n}`;
			if (!taken.has(next)) {
				return next;
			}
		}
	}

	/**
	 * 把 ids 這些按鈕差異從 baseDoc（左邊、備份）套回 currentDoc（目前）：
	 * - 兩邊都有：換成備份的樣子
	 * - 只在備份：建回來；位置被佔就找空位
	 * - 只在目前：刪掉
	 * 寫入的按鈕名稱或識別名稱和其他按鈕重複時改成不重複。currentDoc 不會被改動。
	 * 回傳 { document, applied, adjusted: [{ id, moved, renamed }] }。
	 */
	function plan(baseDoc, currentDoc, ids) {
		const base = new Map(controlsOf(baseDoc).map(c => [c.stableId, c]));
		const document = clone(currentDoc && typeof currentDoc === 'object' ? currentDoc : { schemaVersion: 1, canvas: { mode: 'editing' }, controls: [] });
		document.controls = controlsOf(document);
		const wanted = [...new Set((ids || []).filter(id => typeof id === 'string'))];
		const applied = [];
		const written = [];
		const recreated = new Set();
		for (const id of wanted) {
			const from = base.get(id);
			const at = document.controls.findIndex(c => c.stableId === id);
			if (from && at >= 0) {
				document.controls[at] = clone(from);
				written.push(id);
			} else if (from) {
				document.controls.push(clone(from));
				written.push(id);
				recreated.add(id);
			} else if (at >= 0) {
				document.controls.splice(at, 1);
			} else {
				continue;
			}
			applied.push(id);
		}
		const adjusted = [];
		const writtenSet = new Set(written);
		// 沒動到的按鈕保留原名，寫入的按鈕依序避開
		const names = new Set(document.controls.filter(c => !writtenSet.has(c.stableId)).map(c => c.displayName));
		const idents = new Set(document.controls.filter(c => !writtenSet.has(c.stableId)).map(c => c.identifier));
		for (const id of written) {
			const c = document.controls.find(x => x.stableId === id);
			const note = { id, moved: false, renamed: false };
			const name = uniqueName(c.displayName, names);
			if (name !== c.displayName) {
				c.displayName = name;
				note.renamed = true;
			}
			const ident = uniqueIdentifier(c.identifier, idents);
			if (ident !== c.identifier) {
				c.identifier = ident;
				note.renamed = true;
			}
			names.add(c.displayName);
			idents.add(c.identifier);
			if (recreated.has(id)) {
				const others = document.controls.filter(x => x.stableId !== id).map(rectOf);
				const spot = findFreeSpot(rectOf(c), others);
				if (spot.x !== rectOf(c).x || spot.y !== rectOf(c).y) {
					c.position = { x: spot.x, y: spot.y };
					note.moved = true;
				}
			}
			if (note.moved || note.renamed) {
				adjusted.push(note);
			}
		}
		return { document, applied, adjusted };
	}

	return { KEY_PREFIX, PARTS, diff, related, missingReferences, countReferences, findFreeSpot, uniqueName, uniqueIdentifier, plan };
});
