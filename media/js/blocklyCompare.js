/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 積木比較分頁（實驗功能）：單一畫面疊加兩份程式的差異，附變更清單與部分還原。
 * 比對規則在 blockDiffCore.js；這裡只負責畫面。還原一律請主編輯器執行，這裡不寫檔。
 */

const vscode = acquireVsCodeApi();
const core = window.blockDiffCore;

const log = {
	send(level, message, args) {
		vscode.postMessage({
			command: 'log',
			source: 'blocklyCompare',
			level,
			message,
			args: args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))),
			timestamp: new Date().toISOString(),
		});
	},
	info(message, ...args) {
		this.send('info', message, args);
	},
	warn(message, ...args) {
		this.send('warn', message, args);
	},
	error(message, ...args) {
		this.send('error', message, args);
	},
};

/** 翻譯：{0}、{1} 依序換成參數 */
function t(key, fallback, ...args) {
	const text = window.languageManager ? window.languageManager.getMessage(key, fallback) : fallback;
	return args.reduce((s, a, i) => s.split(`{${i}}`).join(String(a)), text);
}

// ---------- 圖示（Lucide，ISC） ----------
const ICON_PATHS = {
	add: '<path d="M5 12h14"/><path d="M12 5v14"/>',
	del: '<path d="M5 12h14"/>',
	mod: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
	move: '<path d="M12 2v20"/><path d="m15 19-3 3-3-3"/><path d="m19 9 3 3-3 3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m9 5 3-3 3 3"/>',
	undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
	check: '<path d="M20 6 9 17l-5-5"/>',
	lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
};
const icon = (k, size = 14) =>
	`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[k]}</svg>`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const MAIN_BLOCK_TYPES = ['arduino_setup_loop', 'micropython_main', 'txt_setup'];
const KIND_ORDER = ['add', 'mod', 'del', 'move'];

const S = {
	versions: [],
	left: null, // { ref, state, board }
	right: null,
	canRestore: false,
	importPreview: null, // { requestId } while previewing a block import (spec 085)
	enabled: true,
	items: [],
	sel: 0,
	checked: new Set(),
	restored: null, // Set of block ids just restored
	undoable: 0,
	pending: null, // requestId waiting for a result
	loadError: null,
	rel: { keys: new Set(), why: new Map(), list: [] }, // 因為待套用的變更而連帶套用的項目
	layout: 'split', // split（並排，預設）| overlay（合併）
	marks: true, // 標示差異；關掉時只看兩份程式本身
	toLeft: id => id,
};
let workspace = null;
let leftWorkspace = null; // 並排時左邊的唯讀畫面
const SPLIT_MIN_WIDTH = 640; // 畫面比這窄時自動改回合併
const LAYOUT_KEY = 'singular-blockly.compare.layout';
const MARKS_KEY = 'singular-blockly.compare.marks';
let currentTheme = window.initialTheme === 'dark' ? 'dark' : 'light';
let requestSeq = 0;
let toastTimer = null;

const $ = id => document.getElementById(id);

// ---------- 版本 ----------
const refKey = ref => (!ref ? '' : ref.kind === 'backup' ? `backup:${ref.name}` : ref.kind);
const keyToRef = key => (key === 'current' ? { kind: 'current' } : { kind: 'backup', name: key.slice('backup:'.length) });

function formatDate(iso) {
	if (!iso) {
		return '';
	}
	try {
		return new Intl.DateTimeFormat(window.languageManager?.currentLanguage || undefined, {
			month: 'numeric',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
		}).format(new Date(iso));
	} catch {
		return '';
	}
}

// 備份那一邊標上鎖頭：比較頁不會改到備份檔
function readOnlyTag(ref) {
	if (!ref || ref.kind !== 'backup') {
		return '';
	}
	const tip = t('BLOCK_DIFF_READONLY_TIP', 'Backups are only read here and never changed.');
	return ` <span class="bd-ro" title="${esc(tip)}">${icon('lock', 12)}${esc(t('BLOCK_DIFF_READONLY', 'Read-only'))}</span>`;
}

function versionName(ref) {
	if (ref && ref.kind === 'candidate') {
		return t('BLOCK_IMPORT_PREVIEW_AFTER', 'After adding the blocks');
	}
	if (!ref || ref.kind === 'current') {
		return t('BLOCK_DIFF_CURRENT', 'Current program');
	}
	const kind = core.classifyBackupName(ref.name);
	if (kind === 'auto') {
		return t('BACKUP_MGR_TITLE_AUTO', 'Auto backup');
	}
	if (kind === 'before-restore') {
		return t('BACKUP_MGR_TITLE_BEFORE', 'Before restore');
	}
	return ref.name;
}

function versionLabel(v) {
	if (v.ref.kind === 'current') {
		return versionName(v.ref);
	}
	const date = formatDate(v.date);
	return date ? `${versionName(v.ref)} · ${date}` : versionName(v.ref);
}

function fillSelects() {
	for (const [id, side] of [
		['bdFrom', S.left],
		['bdTo', S.right],
	]) {
		const sel = $(id);
		sel.innerHTML = '';
		const known = new Set();
		for (const v of S.versions) {
			const opt = document.createElement('option');
			opt.value = refKey(v.ref);
			opt.textContent = versionLabel(v);
			known.add(opt.value);
			sel.appendChild(opt);
		}
		if (side && !known.has(refKey(side.ref))) {
			const opt = document.createElement('option');
			opt.value = refKey(side.ref);
			opt.textContent = versionName(side.ref);
			sel.appendChild(opt);
		}
		if (side) {
			sel.value = refKey(side.ref);
		}
	}
}

function selectVersions(left, right) {
	S.checked.clear();
	S.restored = null;
	S.sel = 0;
	hideToast();
	vscode.postMessage({ command: 'blockDiffSelectVersions', left, right });
}

// ---------- 積木文字 ----------
const statementCache = new Map();
let probeWorkspace = null;

/** 這個積木的這個輸入是不是放一串積木的（陳述式）輸入 */
function isStatementInput(parentType, inputName) {
	const cacheKey = `${parentType}/${inputName}`;
	if (statementCache.has(cacheKey)) {
		return statementCache.get(cacheKey);
	}
	let result = /^(DO|ELSE|STACK|SUBSTACK|SETUP|LOOP|STATEMENT)/i.test(inputName);
	try {
		probeWorkspace = probeWorkspace || new Blockly.Workspace();
		const block = probeWorkspace.newBlock(parentType);
		const input = block.getInput(inputName);
		if (input) {
			result = input.type === Blockly.inputs.inputTypes.STATEMENT;
		}
		block.dispose(false);
	} catch {
		// 未知積木：用名稱猜
	}
	statementCache.set(cacheKey, result);
	return result;
}

function blockText(block, max = 40) {
	if (!block) {
		return '';
	}
	try {
		const text = block.toString(max, '?').replace(/\s+/g, ' ').trim();
		return text || block.type;
	} catch {
		return block.type;
	}
}

/** 欄位值的顯示文字：下拉選單顯示選項文字，變數顯示名稱 */
function displayValue(block, fieldKey, value) {
	if (value === null || value === undefined || value === '') {
		// 那一格沒有東西（例如數字格被拿掉、什麼都沒接）
		return t('BLOCK_DIFF_EMPTY', '(empty)');
	}
	if (fieldKey === '@disabled') {
		return value === 'true' ? t('BLOCK_DIFF_DISABLED_BLOCK', 'disabled') : t('BLOCK_DIFF_ENABLED_BLOCK', 'enabled');
	}
	if (fieldKey === '@extraState') {
		return '…';
	}
	const str = String(value);
	if (str.startsWith('var:')) {
		const v = workspace && workspace.getVariableMap().getVariableById(str.slice(4));
		// 這一邊沒有這個變數時，比較結果裡已經是變數名稱
		return v ? v.getName() : str.slice(4);
	}
	try {
		let target = block;
		const parts = fieldKey.split('.');
		for (let i = 0; i < parts.length - 1 && target; i++) {
			const input = target.getInput(parts[i]);
			target = input && input.connection ? input.connection.targetBlock() : null;
		}
		const field = target && target.getField(parts[parts.length - 1]);
		if (field && typeof field.getOptions === 'function') {
			const opt = field.getOptions(false).find(o => o[1] === str);
			if (opt && typeof opt[0] === 'string') {
				return opt[0];
			}
		}
	} catch {
		// 顯示原始值
	}
	return str.length > 24 ? `${str.slice(0, 23)}…` : str;
}

/** 積木開頭的固定文字（例如「延遲」「數位寫入 腳位」），遇到第一個可編輯欄位就停 */
function shortName(block) {
	if (!block) {
		return '';
	}
	const words = [];
	for (const input of block.inputList) {
		for (const field of input.fieldRow) {
			if (field.EDITABLE) {
				return words.join(' ').trim() || blockText(block, 24);
			}
			const text = field.getText ? field.getText().trim() : '';
			if (text) {
				words.push(text);
			}
		}
		if (words.length) {
			break;
		}
	}
	return words.join(' ').trim() || blockText(block, 24);
}

function inputLabel(parent, inputName) {
	if (!parent) {
		return t('BLOCK_DIFF_TOP_LEVEL', 'Top level');
	}
	const input = parent.getInput(inputName);
	const label = input
		? input.fieldRow
				.filter(f => !f.EDITABLE)
				.map(f => (f.getText ? f.getText() : ''))
				.join(' ')
				.trim()
		: '';
	if (MAIN_BLOCK_TYPES.includes(parent.type)) {
		return label || shortName(parent);
	}
	return label ? `${shortName(parent)} › ${label}` : shortName(parent);
}

function whereOf(place) {
	if (!place || !place.container) {
		return t('BLOCK_DIFF_TOP_LEVEL', 'Top level');
	}
	return inputLabel(workspace.getBlockById(place.container), place.input);
}

function describe(item) {
	// 並排時被刪掉的積木只在左邊畫面
	const ws = item.kind === 'del' && isSplit() && leftWorkspace ? leftWorkspace : workspace;
	const block = ws.getBlockById(item.id);
	const name = blockText(block);
	// 一整組新增或刪除的積木只列一項，後面註明還有幾塊
	const others = item.count > 1 ? ` ${t('BLOCK_DIFF_MORE_BLOCKS', '(+{0} blocks inside or after it)', item.count - 1)}` : '';
	// undo：還原時對「目前的程式」做的事，提示用它寫，免得看起來像在改備份
	if (item.kind === 'add') {
		// 套用後預覽裡這塊會不見，標記改掛在它前一塊（或外層）積木旁
		const anchorIds = [];
		// 它是一串的第一塊時，標記掛在補上來的下一塊旁；掛在外層積木旁會蓋住那一排的字
		const parent = block && block.getParent();
		const next = block && block.getNextBlock();
		if (next && !(parent && parent.getNextBlock() === block)) {
			anchorIds.push(next.id);
		}
		for (let b = parent; b; b = b.getParent()) {
			anchorIds.push(b.id);
		}
		return { text: t('BLOCK_DIFF_ITEM_ADD', 'Added {0}', name) + others, undo: name + others, where: whereOf(item.to || placeOf(block)), anchorIds };
	}
	if (item.kind === 'del') {
		return { text: t('BLOCK_DIFF_ITEM_DEL', 'Removed {0}', name) + others, undo: name + others, where: whereOf(item.from) };
	}
	if (item.kind === 'move') {
		return { text: t('BLOCK_DIFF_ITEM_MOVE', 'Moved {0}', name), undo: name, where: `${whereOf(item.from)} → ${whereOf(item.to)}` };
	}
	// 每一處都寫出是哪一格（例如「LED 燈條: R 255 → 0, G 160 → 255」），不寫「還有 N 項」
	const head = shortName(block);
	const parts = item.changes.flatMap(c => changeParts(block, c));
	const tag = p => (p.label && p.label !== head ? `${p.label} ` : '');
	const first = parts[0] || { label: '', oldText: '', newText: '' };
	return {
		text: `${head}: ${parts.map(p => `${tag(p)}${p.oldText} → ${p.newText}`).join(', ')}`,
		undo: `${head}: ${parts.map(p => `${tag(p)}${p.newText} → ${p.oldText}`).join(', ')}`,
		where: whereOf(placeOf(block)),
		badgeLabel: first.label && first.label !== head ? first.label : '',
		oldShort: first.oldText,
		newShort: first.newText,
		partCount: parts.length,
	};
}

/** 最靠近 index 前面、有字的標籤（例如 LED 燈條的「R」「G」「B」） */
function labelBefore(fieldRow, index) {
	for (let i = Math.min(index, fieldRow.length) - 1; i >= 0; i--) {
		const f = fieldRow[i];
		const text = !f.EDITABLE && f.getText ? f.getText().trim() : '';
		if (text) {
			return text;
		}
	}
	return '';
}

/** 一處修改是積木上的哪一格：用那一格前面的字，沒有字就寫「第 N 格」 */
function slotLabel(block, fieldKey) {
	if (!block) {
		return '';
	}
	const parts = fieldKey.split('.');
	if (parts.length > 1) {
		const input = block.getInput(parts[0]);
		if (!input) {
			return '';
		}
		const slots = block.inputList.filter(i => i.connection && i.connection.type === Blockly.INPUT_VALUE);
		return labelBefore(input.fieldRow, input.fieldRow.length) || t('BLOCK_DIFF_SLOT', 'slot {0}', slots.indexOf(input) + 1);
	}
	let n = 0;
	for (const input of block.inputList) {
		const at = input.fieldRow.findIndex(f => f.name === parts[0]);
		n += input.fieldRow.slice(0, at < 0 ? input.fieldRow.length : at).filter(f => f.EDITABLE).length;
		if (at >= 0) {
			return labelBefore(input.fieldRow, at) || t('BLOCK_DIFF_SLOT', 'slot {0}', n + 1);
		}
	}
	return '';
}

const shortJson = v => {
	if (v === undefined || v === null || (Array.isArray(v) && !v.length)) {
		return '—';
	}
	if (Array.isArray(v)) {
		return v.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(', ');
	}
	const str = typeof v === 'string' ? v : JSON.stringify(v);
	return str.length > 24 ? `${str.slice(0, 23)}…` : str;
};

/** 一筆修改要顯示的內容；積木的內部設定（例如函式呼叫的名稱、參數）拆開寫，不寫「…」 */
function changeParts(block, c) {
	if (c.field === '@extraState') {
		let a = {};
		let b = {};
		try {
			a = c.oldValue ? JSON.parse(c.oldValue) : {};
			b = c.newValue ? JSON.parse(c.newValue) : {};
		} catch {
			return [{ label: '', oldText: '…', newText: '…' }];
		}
		a = a && typeof a === 'object' ? a : { value: a };
		b = b && typeof b === 'object' ? b : { value: b };
		const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
		const names = { name: t('BLOCK_DIFF_FUNC_NAME', 'Name'), arguments: t('BLOCK_DIFF_PARAMS', 'Parameters') };
		const shown = keys.filter(k => !(k === 'argumentTypes' && keys.includes('arguments')));
		const list = shown.map(k => ({ label: names[k] || k, oldText: shortJson(a[k]), newText: shortJson(b[k]) }));
		return list.length ? list : [{ label: '', oldText: '…', newText: '…' }];
	}
	// 輸入槽裡的積木被換掉時，寫出換掉前後的內容（例如「左踝中位 → 90」），不寫「—」
	return [
		{
			label: c.field === '@disabled' ? '' : slotLabel(block, c.inputName ? `${c.inputName}.` : c.field),
			oldText: c.oldText || displayValue(block, c.field, c.oldValue),
			newText: c.newText || displayValue(block, c.field, c.newValue),
		},
	];
}

/** 修改的積木上真正改到的那一格：輸入槽裡的積木，或積木自己的欄位 */
function changedTargets(block, it) {
	const out = [];
	for (const c of it.changes || []) {
		if (c.field.startsWith('@')) {
			continue;
		}
		const parts = c.field.split('.');
		let target = block;
		for (let i = 0; i < parts.length - 1 && target; i++) {
			const input = target.getInput(parts[i]);
			target = input && input.connection ? input.connection.targetBlock() : null;
			if (c.inputName && i === 0) {
				break;
			}
		}
		if (!target) {
			continue;
		}
		if (target !== block) {
			out.push(target.getSvgRoot());
			continue;
		}
		const field = block.getField(parts[0]);
		const root = field && field.getSvgRoot && field.getSvgRoot();
		if (root) {
			out.push(root);
		}
	}
	return out.filter(Boolean);
}

function placeOf(block) {
	if (!block) {
		return null;
	}
	const parent = block.getSurroundParent ? block.getSurroundParent() : null;
	if (!parent) {
		return null;
	}
	const conn = block.outputConnection || block.previousConnection;
	let target = block;
	while (target.getPreviousBlock && target.getPreviousBlock() && target.getPreviousBlock() !== parent) {
		target = target.getPreviousBlock();
	}
	const input = parent.inputList.find(i => i.connection && i.connection.targetBlock() === target);
	return conn && input ? { container: parent.id, input: input.name } : null;
}

// 還原這一項會對目前的程式做什麼（備份檔只會被讀取）
const actionText = it =>
	({
		add: t('BLOCK_DIFF_ACTION_ADD', 'Take out of the current program: {0}', it.undo),
		del: t('BLOCK_DIFF_ACTION_DEL', 'Put back into the current program: {0}', it.undo),
		mod: t('BLOCK_DIFF_ACTION_MOD', 'Change the current program back: {0}', it.undo),
		move: t('BLOCK_DIFF_ACTION_MOVE', 'Move back in the current program: {0}', it.undo),
	})[it.kind];

const kindName = kind =>
	({
		add: t('BLOCK_DIFF_KIND_ADD', 'Added'),
		mod: t('BLOCK_DIFF_KIND_MOD', 'Changed'),
		del: t('BLOCK_DIFF_KIND_DEL', 'Removed'),
		move: t('BLOCK_DIFF_KIND_MOVE', 'Moved'),
	})[kind];

// ---------- 畫面 ----------
// 積木第一行文字的位置：用 Blockly 的欄位 API 找第一個看得到的欄位（純文字標籤、下拉、數值都算），
// 找不到才用 SVG 裡的文字元素，讓差異標記對齊第一行的上下中心。
function firstRowRect(block, svg) {
	for (const input of block.inputList || []) {
		for (const field of input.fieldRow || []) {
			const root = field.isVisible && field.isVisible() && field.getSvgRoot && field.getSvgRoot();
			if (root) {
				const r = root.getBoundingClientRect();
				if (r.height) {
					return r;
				}
			}
		}
	}
	const label = svg.querySelector(':scope > .blocklyText, :scope > g > .blocklyText');
	return label ? label.getBoundingClientRect() : null;
}

const workspaceOptions = () => ({
	theme: currentTheme === 'dark' ? SingularBlocklyDarkTheme : SingularBlocklyTheme,
	renderer: 'thrasos',
	media: window.BLOCKLY_MEDIA_URL,
	readOnly: true,
	move: { scrollbars: true, drag: true, wheel: false },
	zoom: { controls: true, wheel: true, startScale: 1.0, maxScale: 3, minScale: 0.3, scaleSpeed: 1.2, pinch: true },
	trashcan: false,
});

// 並排時兩邊一起縮放；同步中不再反過來觸發
// 左右兩邊各自縮放、捲動（Ray 2026-12-04：不要連動）；畫面變了只要重排標記
function onViewport() {
	return e => {
		if (e.type === Blockly.Events.VIEWPORT_CHANGE) {
			placeBadges();
			// 「回到中心」「重設縮放」有半秒的移動動畫，動畫中量到的位置不準，結束後再排一次
			clearTimeout(S.settleTimer);
			S.settleTimer = setTimeout(placeBadges, 600);
		}
	};
}

function createWorkspace() {
	workspace = window.blocklyRuntime.createWorkspace('blocklyDiv', workspaceOptions());
	workspace.addChangeListener(onViewport());
}

function ensureLeftWorkspace() {
	if (!leftWorkspace) {
		leftWorkspace = Blockly.inject('blocklyDivL', workspaceOptions());
		leftWorkspace.addChangeListener(onViewport());
	}
	return leftWorkspace;
}

function disposeLeftWorkspace() {
	if (leftWorkspace) {
		leftWorkspace.dispose();
		leftWorkspace = null;
	}
}

/** 選了並排而且畫面夠寬才真的並排 */
function isSplit() {
	if (S.layout !== 'split') {
		return false;
	}
	const cv = document.querySelector('.bd-cv');
	return !cv || cv.clientWidth >= SPLIT_MIN_WIDTH;
}

/**
 * 備份裡存的位置可能疊在一起（主程式後來變長，壓到下面的函式），套用後預覽放回的函式也可能落在別的積木上。
 * 比較頁只是拿來看，所以把疊住的頂層積木往下移到不重疊為止，不會寫回任何檔案。
 */
function separateOverlaps(ws, keep) {
	const gap = 24;
	// 剛放進去的積木要畫好才量得到大小
	if (Blockly.renderManagement && Blockly.renderManagement.triggerQueuedRenders) {
		Blockly.renderManagement.triggerQueuedRenders(ws);
	}
	// 主程式先放、原本就在的積木其次，都不動；只移動後來疊上去的積木，往下或往右挑移動比較少的方向
	const rank = b => (MAIN_BLOCK_TYPES.includes(b.type) ? 0 : !keep || keep.has(b.id) ? 1 : 2);
	const xy = b => b.getRelativeToSurfaceXY();
	const tops = ws.getTopBlocks(false).filter(b => b.rendered !== false);
	tops.sort((a, b) => rank(a) - rank(b) || xy(a).y - xy(b).y || xy(a).x - xy(b).x);
	const placed = [];
	for (const b of tops) {
		let r = b.getBoundingRectangle();
		for (let guard = 0; guard <= tops.length; guard++) {
			const hits = placed.filter(p => r.left < p.right + gap && p.left < r.right + gap && r.top < p.bottom + gap && p.top < r.bottom + gap);
			if (!hits.length) {
				break;
			}
			const dy = Math.max(...hits.map(p => p.bottom)) + gap - r.top;
			const dx = Math.max(...hits.map(p => p.right)) + gap - r.left;
			if (dx < dy) {
				b.moveBy(dx, 0);
			} else {
				b.moveBy(0, dy);
			}
			r = b.getBoundingRectangle();
		}
		placed.push(r);
	}
}

function loadInto(ws, state) {
	Blockly.Events.disable();
	try {
		ws.clear();
		window.blocklyRuntime.loadWorkspaceState(state, ws);
		separateOverlaps(ws);
	} catch (error) {
		log.error('Failed to load compare canvas', error && error.message);
	} finally {
		Blockly.Events.enable();
	}
}

/** 某一項在某一邊畫面上的積木 id；那一邊沒有這塊就回傳空陣列 */
function idsOn(it, side) {
	const leftExtra = it.leftExtra || [];
	const rightExtra = it.rightExtra || [];
	if (side === 'merged') {
		return [...(it.ids || [it.id]), ...leftExtra, ...rightExtra];
	}
	if (side === 'right') {
		return it.kind === 'del' ? [] : it.kind === 'add' ? it.ids || [it.id] : [it.id, ...rightExtra];
	}
	return it.kind === 'add' ? [] : it.kind === 'del' ? it.ids || [it.id] : [S.toLeft(it.id), ...leftExtra];
}

/**
 * 輸入槽裡的積木被換掉（例如「角度」從變數「左踝中位」改成數字 90）時，
 * 不另外列「刪除 左踝中位」，而是併進外層積木的修改：「角度：左踝中位 → 90」。
 * 還原這一項時，被換掉的積木也一起放回。
 */
function foldInputSwaps(items, split) {
	const folded = new Set();
	const leftWs = split && leftWorkspace ? leftWorkspace : workspace;
	const rightParentInput = (id, parentId) => {
		const b = workspace.getBlockById(id);
		const parent = b && b.getParent();
		if (!parent || parent.id !== parentId) {
			return null;
		}
		const input = parent.getInputWithBlock && parent.getInputWithBlock(b);
		return input ? input.name : null;
	};
	for (const mod of items) {
		if (mod.kind !== 'mod') {
			continue;
		}
		for (const c of mod.changes || []) {
			const dot = c.field.indexOf('.');
			if (dot <= 0) {
				continue;
			}
			const inputName = c.field.slice(0, dot);
			if (c.oldValue === null || c.oldValue === undefined) {
				const del = items.find(d => d.kind === 'del' && !folded.has(d) && d.from && d.from.container === mod.id && d.from.input === inputName);
				if (del) {
					folded.add(del);
					c.oldText = blockText(leftWs.getBlockById(del.id), 16);
					mod.keys = [...(mod.keys || [mod.key]), ...(del.keys || [del.key])];
					mod.leftExtra = [...(mod.leftExtra || []), ...(del.ids || [del.id])];
				}
			}
			if (c.newValue === null || c.newValue === undefined) {
				const add = items.find(a => a.kind === 'add' && !folded.has(a) && rightParentInput(a.id, mod.id) === inputName);
				if (add) {
					folded.add(add);
					c.newText = blockText(workspace.getBlockById(add.id), 16);
					mod.keys = [...(mod.keys || [mod.key]), ...(add.keys || [add.key])];
					mod.rightExtra = [...(mod.rightExtra || []), ...(add.ids || [add.id])];
				}
			}
			if (c.oldText || c.newText) {
				c.inputName = inputName;
			}
		}
	}
	return folded.size ? items.filter(it => !folded.has(it)) : items;
}

function mergedState() {
	const merged = core.mergeGhosts(S.left.state, S.right.state, S.items, { isStatementInput });
	// 被刪掉的積木可能用到只有左邊才有的變數
	const vars = new Map();
	for (const v of [...(S.right.state.variables || []), ...(S.left.state.variables || [])]) {
		if (v && v.id && !vars.has(v.id)) {
			vars.set(v.id, v);
		}
	}
	if (vars.size) {
		merged.state.variables = [...vars.values()];
	}
	return merged;
}

/**
 * 把這一塊捲到畫面中間（上下），左右則盡量讓它所在那一整串從左邊開始看得到，標記也不超出右邊。
 * Blockly 的 centerOnBlock 預設對準下面接著的整串，長的程式裡這一塊會跑到畫面外；只對準這一塊時
 * 又會把整串往右推。
 */
function centerRow(ws, id) {
	const block = ws.getBlockById(id);
	if (!block) {
		return;
	}
	ws.centerOnBlock(id, true);
	const host = ws.getParentSvg && ws.getParentSvg();
	const path = block.getSvgRoot && block.getSvgRoot().querySelector(':scope > .blocklyPath');
	const rootPath = block.getRootBlock().getSvgRoot().querySelector(':scope > .blocklyPath');
	if (!host || !path || !rootPath) {
		return;
	}
	const view = host.getBoundingClientRect();
	const row = path.getBoundingClientRect();
	const rootLeft = rootPath.getBoundingClientRect().left;
	const margin = 24;
	const badgeRoom = 72;
	let dx = view.left + margin - rootLeft;
	if (row.right + dx > view.right - badgeRoom) {
		dx = Math.max(view.right - badgeRoom - row.right, view.left + margin - row.left);
	}
	if (Math.abs(dx) >= 1) {
		ws.scroll(ws.scrollX + dx, ws.scrollY);
	}
}

// ---------- TXT 虛擬按鈕（規格 specs/084-txt-controls-diff） ----------
// 任一邊是 TXT 程式時，工具列多一顆切換鈕；按下去積木區換成左右兩份虛擬畫布，再按一下切回積木。
// 打開時，摘要數字、上一個／下一個（F7）和「待套用」都作用在按鈕的差異上；待套用的按鈕和積木一起套用。
let showTxt = false;
let txtSel = 0;
let txtMemo = null;
const isTxtV = v => Boolean(v && v.board === 'txt');
const TXT_PARTS = {
	name: ['BLOCK_DIFF_TXT_PART_NAME', 'name'],
	identifier: ['BLOCK_DIFF_TXT_PART_IDENTIFIER', 'identifier'],
	position: ['BLOCK_DIFF_TXT_PART_POSITION', 'position'],
	size: ['BLOCK_DIFF_TXT_PART_SIZE', 'size'],
	style: ['BLOCK_DIFF_TXT_PART_STYLE', 'color'],
};

/** 兩邊的按鈕文件與差異；同一組版本和主題只算一次 */
function txtData() {
	const view = window.txtControlsView;
	if (!view || !window.txtControlsDiff || !S.left || !S.right || !(isTxtV(S.left) || isTxtV(S.right))) {
		return null;
	}
	if (txtMemo && txtMemo.l === S.left && txtMemo.r === S.right && txtMemo.theme === currentTheme) {
		return txtMemo.data;
	}
	const docOf = v => (isTxtV(v) ? view.normalizeDocument(v.txt && v.txt.txtVirtualControls, currentTheme) : null);
	const leftDoc = docOf(S.left);
	const rightDoc = docOf(S.right);
	const diff = view.diffControls(leftDoc, rightDoc, currentTheme);
	const data = { leftDoc, rightDoc, items: diff.items };
	txtMemo = { l: S.left, r: S.right, theme: currentTheme, data };
	return data;
}

const txtItems = () => (txtData() || { items: [] }).items;
/** 兩邊都是 TXT 程式、右邊是目前的程式時，按鈕差異才能套用 */
const canApplyTxt = () => canEdit() && isTxtV(S.left) && isTxtV(S.right);
const isStaged = key => S.checked.has(key) || S.rel.keys.has(key);
const stagedTxtIds = () => txtItems().filter(it => isStaged(it.key)).map(it => it.id);

function txtPartsText(it) {
	return (it.parts || []).map(p => t(TXT_PARTS[p][0], TXT_PARTS[p][1])).join('、');
}

/** 念出或提示一項按鈕差異：「修改：往後（名稱、位置）」 */
function txtItemText(it) {
	const c = it.right || it.left;
	if (it.kind !== 'mod') {
		return `${kindName(it.kind)}: ${c.displayName}`;
	}
	const was = it.parts.includes('name') ? ` ${t('BLOCK_DIFF_TXT_WAS', 'was "{0}"', it.left.displayName)}` : '';
	return `${kindName(it.kind)}: ${c.displayName} (${txtPartsText(it)})${was}`;
}

/** 套用這一項會對目前的程式做什麼 */
function txtActionText(it) {
	const name = (it.left || it.right).displayName;
	return {
		add: t('BLOCK_DIFF_TXT_ACTION_ADD', 'Delete this button from the current program: {0}', name),
		del: t('BLOCK_DIFF_TXT_ACTION_DEL', 'Put this button back into the current program: {0}', name),
		mod: t('BLOCK_DIFF_TXT_ACTION_MOD', 'Change this button back: {0}', name),
	}[it.kind];
}

function toggleTxtStaged(it) {
	if (!canApplyTxt() || !it || S.pending) {
		return;
	}
	if (S.checked.has(it.key)) {
		S.checked.delete(it.key);
	} else {
		S.checked.add(it.key);
	}
	refreshPreview();
	renderChrome();
	placeBadgesSoon();
	renderTxt();
}

/** 在一邊的畫布上畫差異：有那顆按鈕就在右上角放標記，沒有就畫淡化的幽靈 */
function drawTxtOverlay(canvas, side, shown) {
	const surface = canvas.querySelector('.txt-preview-canvas-surface') || canvas;
	const items = txtItems();
	const editable = canApplyTxt();
	items.forEach((it, i) => {
		const here = shown.get(it.id);
		// 這一邊沒有這顆：另一邊（或預覽前）的樣子畫成幽靈
		const ghostOf = here ? null : side === 'left' ? it.right : it.right || it.left;
		if (!here && !ghostOf) {
			return;
		}
		const c = here || ghostOf;
		if (!here) {
			const ghost = document.createElement('div');
			ghost.className = 'bd-tghost';
			ghost.setAttribute('aria-hidden', 'true');
			ghost.textContent = c.displayName;
			Object.assign(ghost.style, { left: `${c.position.x}px`, top: `${c.position.y}px`, width: `${c.size.width}px`, height: `${c.size.height}px` });
			surface.appendChild(ghost);
		} else {
			const btn = canvas.querySelector(`.txt-virtual-control-button[data-stable-id="${CSS.escape(it.id)}"]`);
			if (btn) {
				btn.classList.add(`txt-diff-${it.kind}`);
			}
		}
		const staged = S.checked.has(it.key) ? ' staged' : S.rel.keys.has(it.key) ? ' rel' : '';
		const badge = document.createElement('button');
		badge.type = 'button';
		badge.className = `bd-tbadge ${it.kind}${i === txtSel ? ' cur' : ''}${staged}`;
		badge.dataset.key = it.key;
		badge.dataset.side = side;
		badge.innerHTML = icon(staged ? 'check' : it.kind, 14);
		const why = S.rel.why.get(it.key);
		const tip = editable
			? S.checked.has(it.key)
				? t('BLOCK_DIFF_UNSTAGE_ITEM', 'Marked to apply (click to cancel). {0}', txtActionText(it))
				: why
					? `${txtActionText(it)} (${why})`
					: `${txtItemText(it)}. ${txtActionText(it)}`
			: txtItemText(it);
		badge.title = tip;
		badge.setAttribute('aria-label', tip);
		badge.setAttribute('aria-pressed', String(S.checked.has(it.key)));
		Object.assign(badge.style, { left: `${c.position.x + c.size.width - 12}px`, top: `${Math.max(0, c.position.y - 12)}px` });
		badge.addEventListener('click', () => {
			txtSel = i;
			if (editable) {
				toggleTxtStaged(it);
				// 重畫後焦點留在同一個標記，鍵盤可以連續操作
				document.querySelector(`#bdTxt .bd-tbadge[data-key="${CSS.escape(it.key)}"][data-side="${side}"]`)?.focus();
			} else {
				renderChrome();
				renderTxt();
			}
		});
		surface.appendChild(badge);
	});
}

function renderTxt() {
	const box = $('bdTxt');
	const toggle = $('bdTxtView');
	const view = window.txtControlsView;
	const data = txtData();
	if (toggle) {
		toggle.hidden = !data;
	}
	if (!data) {
		showTxt = false;
		if (box) {
			box.hidden = true;
		}
		return;
	}
	const items = data.items;
	txtSel = Math.min(txtSel, Math.max(0, items.length - 1));
	const title = t('BLOCK_DIFF_TXT_TITLE', 'TXT virtual controls');
	const sum = items.length ? t('BLOCK_DIFF_TXT_DIFF', '{0} buttons differ', items.length) : t('BLOCK_DIFF_TXT_SAME', 'Same on both sides');
	const label = t('BLOCK_DIFF_TXT_VIEW', 'Compare virtual buttons');
	toggle.setAttribute('aria-pressed', String(showTxt));
	toggle.setAttribute('aria-label', `${label} (${sum})`);
	toggle.dataset.tip = `${label} · ${sum}`;
	toggle.classList.toggle('bd-has-diff', items.length > 0);
	box.hidden = !showTxt;
	if (!showTxt) {
		return;
	}
	$('bdTxtTitle').textContent = title;
	$('bdTxtSum').textContent = sum;
	$('bdTxtNote').textContent = canApplyTxt()
		? t('BLOCK_DIFF_TXT_NOTE_EDIT', 'Click a mark to mark that button to apply. Buttons are applied together with blocks.')
		: t('BLOCK_DIFF_TXT_NOTE', 'View only. Applying changes only changes blocks, not the virtual buttons.');
	// 有待套用的按鈕時，右邊畫成套用後的樣子（不寫入任何東西）
	const ids = canApplyTxt() ? stagedTxtIds() : [];
	const rightShown = ids.length ? window.txtControlsDiff.plan(data.leftDoc, data.rightDoc, ids).document : data.rightDoc;
	const side = (el, v, doc, which, label) => {
		el.querySelector('.bd-txt-side-h').innerHTML = `${esc(label)} <b>${esc(versionName(v.ref))}</b>`;
		const canvas = el.querySelector('.bd-txt-canvas');
		const empty = el.querySelector('.txt-virtual-controls-empty-state');
		canvas.setAttribute('aria-label', `${title}: ${versionName(v.ref)}`);
		if (!doc) {
			canvas.replaceChildren();
			canvas.hidden = true;
			empty.textContent = t('BLOCK_DIFF_TXT_NOT_TXT', 'This version is not a TXT program.');
			empty.classList.remove('hidden');
			view.renderWarnings(el.querySelector('.txt-preview-warning-list'), [], t);
			return;
		}
		canvas.hidden = false;
		empty.textContent = t('BLOCK_DIFF_TXT_EMPTY', 'No virtual buttons in this version.');
		// 重畫時保留捲動位置（標記待套用不該讓畫面跳回左上角）
		const keep = { left: canvas.scrollLeft, top: canvas.scrollTop };
		view.render(canvas, {
			doc,
			warnings: (v.txt && v.txt.previewWarnings) || [],
			theme: currentTheme,
			fmt: t,
			emptyState: empty,
			warningList: el.querySelector('.txt-preview-warning-list'),
			marks: null,
		});
		if (S.marks) {
			drawTxtOverlay(canvas, which, new Map(doc.controls.map(c => [c.stableId, c])));
		}
		canvas.scrollTo(keep);
		view.guardReadonly(canvas);
	};
	side($('bdTxtL'), S.left, data.leftDoc, 'left', t('BLOCK_DIFF_LEFT', 'Left (older)'));
	side($('bdTxtR'), S.right, data.rightDoc ? rightShown : null, 'right', t('BLOCK_DIFF_RIGHT', 'Right (newer)'));
	// 右邊正在預覽套用後的樣子時，在標題後面註明（和積木的預覽同一個寫法）
	if (ids.length && data.rightDoc) {
		$('bdTxtR').querySelector('.bd-txt-side-h').insertAdjacentHTML(
			'beforeend',
			` → <span class="bd-prev-tag" title="${esc(t('BLOCK_DIFF_PREVIEW_TIP', 'The right side shows the program after applying. Nothing is saved until you apply.'))}">${esc(t('BLOCK_DIFF_TXT_PREVIEW_TAG', 'after applying'))}</span>`
		);
	}
}

/** 虛擬按鈕畫面裡跳到第 i 項按鈕差異：捲到那顆按鈕並聚焦它的標記 */
function selectTxt(i, focus = true) {
	const items = txtItems();
	if (!items.length) {
		return;
	}
	txtSel = (i + items.length) % items.length;
	renderChrome();
	renderTxt();
	const it = items[txtSel];
	const badges = [...document.querySelectorAll(`#bdTxt .bd-tbadge[data-key="${CSS.escape(it.key)}"]`)];
	badges.forEach(b => b.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
	const target = badges.find(b => b.dataset.side === 'right') || badges[0];
	if (focus && target) {
		target.focus({ preventScroll: true });
	}
	$('bdCur').textContent = `${txtSel + 1} / ${items.length}: ${txtItemText(it)}${isStaged(it.key) ? ` (${t('BLOCK_DIFF_STAGED', 'To apply')})` : ''}`;
}

/** 上一個／下一個：看虛擬按鈕時跳按鈕，否則跳積木 */
function step(delta) {
	if (showTxt) {
		selectTxt(txtSel + delta);
	} else {
		select(S.sel + delta);
	}
}

function render(recenter) {
	if (!S.left || !S.right) {
		return;
	}
	const keep = workspace && !recenter ? { x: workspace.scrollX, y: workspace.scrollY } : null;
	const board = S.right.board || S.left.board;
	if (board && window.setCurrentBoard) {
		window.setCurrentBoard(board);
	}
	const result = core.diff(S.left.state, S.right.state);
	S.toLeft = result.toLeft || (id => id);
	S.items = core.groupItems(result);
	const split = isSplit();
	applyLayout(split);
	if (!workspace) {
		createWorkspace();
	}
	if (split) {
		const leftWs = ensureLeftWorkspace();
		if (leftWs.scale !== workspace.scale) {
			leftWs.setScale(workspace.scale);
		}
		loadInto(workspace, S.right.state);
		// 左右用到同一個 id 但積木種類不同時，左邊換成和比較結果一樣的 id
		const leftState = core.disambiguate(S.left.state, S.right.state);
		// 右邊存檔更新時左邊沒有變，不用重新載入
		if (leftWs.loadedState === leftState && leftWs.loadedBoard === board) {
			clearMarksOn(leftWs);
		} else {
			loadInto(leftWs, leftState);
			leftWs.loadedState = leftState;
			leftWs.loadedBoard = board;
		}
	} else if (!S.marks) {
		// 不標示差異時合併畫面只放目前的程式，不疊上刪掉的積木
		loadInto(workspace, S.right.state);
	} else {
		let merged;
		try {
			merged = mergedState();
		} catch (error) {
			log.error('Failed to merge ghosts', error && error.message);
			merged = { state: S.right.state };
		}
		loadInto(workspace, merged.state);
	}
	S.items = foldInputSwaps(S.items, split);
	// 清單依畫面由上到下排序（並排時刪除的積木看左邊的位置）
	const pos = it => {
		const onRight = !split || it.kind !== 'del';
		const ws = onRight ? workspace : leftWorkspace;
		const b = ws && ws.getBlockById(onRight ? it.id : idsOn(it, 'left')[0]);
		if (!b) {
			return Number.MAX_SAFE_INTEGER;
		}
		const xy = b.getRelativeToSurfaceXY();
		return xy.y * 10000 + xy.x;
	};
	S.items.sort((x, y) => pos(x) - pos(y) || KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind));
	for (const it of S.items) {
		Object.assign(it, describe(it));
	}
	const keys = new Set(S.items.map(i => i.key));
	for (const k of [...S.checked]) {
		if (!keys.has(k)) {
			S.checked.delete(k);
		}
	}
	if (S.sel >= S.items.length) {
		S.sel = Math.max(0, S.items.length - 1);
	}
	updateRelated();
	if (split) {
		applyPreview();
		paneRightHeader();
	} else {
		S.prev = null;
	}
	decorate();
	renderChrome();
	renderTxt();
	requestAnimationFrame(() =>
		requestAnimationFrame(() => {
			Blockly.svgResize(workspace);
			if (split && leftWorkspace) {
				Blockly.svgResize(leftWorkspace);
			}
			if (keep) {
				workspace.scroll(keep.x, keep.y);
			} else {
				centerMainBlock(workspace);
			}
			if (split && leftWorkspace && (!keep || !S.leftShown)) {
				centerMainBlock(leftWorkspace);
			}
			S.leftShown = split;
			placeBadges();
		})
	);
}

/** 切換合併／並排的畫面：左邊窗格、標題列、按鈕狀態 */
function applyLayout(split) {
	$('bdPaneL').hidden = !split;
	$('bdPaneRH').hidden = !split;
	const btn = $('bdLayout');
	btn.setAttribute('aria-pressed', String(S.layout === 'split'));
	const narrow = S.layout === 'split' && !split;
	const label = narrow
		? t('BLOCK_DIFF_SIDE_BY_SIDE_NARROW', 'Side by side (window too narrow, showing merged view)')
		: t('BLOCK_DIFF_SIDE_BY_SIDE', 'Side by side');
	btn.setAttribute('aria-label', label);
	btn.dataset.tip = label;
	btn.removeAttribute('title');
	const marks = $('bdMarks');
	const marksLabel = t('BLOCK_DIFF_SHOW_CHANGES', 'Highlight changes');
	marks.setAttribute('aria-pressed', String(S.marks));
	marks.setAttribute('aria-label', marksLabel);
	marks.dataset.tip = marksLabel;
	marks.removeAttribute('title');
	$('frame').classList.toggle('bd-plain', !S.marks);
	if (split && S.left && S.right) {
		$('bdPaneLH').innerHTML = `${esc(t('BLOCK_DIFF_LEFT', 'Left (older)'))} <b>${esc(versionName(S.left.ref))}</b>${readOnlyTag(S.left.ref)}`;
		paneRightHeader();
	}
	if (!split) {
		$('bdBadgesL').innerHTML = '';
	}
}

function paneRightHeader() {
	if (!S.right) {
		return;
	}
	const prev = S.prev
		? ` → <span class="bd-prev-tag" title="${esc(t('BLOCK_DIFF_PREVIEW_TIP', 'The right side shows the program after applying. Nothing is saved until you apply.'))}">${esc(
				t('BLOCK_DIFF_PREVIEW', 'Preview after applying (not saved)')
			)}</span>`
		: '';
	$('bdPaneRH').innerHTML = `${esc(t('BLOCK_DIFF_RIGHT', 'Right (newer)'))} <b>${esc(versionName(S.right.ref))}</b>${readOnlyTag(S.right.ref)}${prev}`;
}

/** 待套用（含連帶）的項目 */
const stagedItems = () => S.items.filter(it => S.checked.has(it.key) || S.rel.keys.has(it.key));

/**
 * 有待套用的項目時，右邊直接畫出套用後的樣子（Ray 2026-12-04：不加開關）。
 * 用和主編輯器真正套用時同一套步驟，套在右邊這個唯讀畫面上，不寫回任何檔案。
 * 要拿掉的積木直接不見；要取消那一項，點它原本前一塊積木旁的「＋」標記。
 */
function applyPreview(addTo = null) {
	S.prev = null;
	if (!isSplit() || !canEdit() || !window.blockDiffApply) {
		return;
	}
	const staged = stagedItems();
	if (!staged.length) {
		return;
	}
	const keys = staged.filter(it => !addTo || !addTo.keys.has(it.key)).flatMap(it => it.keys || [it.key]);
	let redo = false;
	Blockly.Events.disable();
	try {
		const before = new Set(workspace.getTopBlocks(false).map(b => b.id));
		const out = window.blockDiffApply.preview(workspace, S.left.state, keys);
		if (addTo && out.skipped) {
			// 已經套用的部分改變了比較結果，不能只加上新的：整個重來
			redo = true;
			return;
		}
		separateOverlaps(workspace, before);
		const changed = new Set([...(addTo ? addTo.changed : []), ...out.touched].filter(id => workspace.getBlockById(id)));
		for (const it of staged) {
			if (it.kind === 'del') {
				(it.ids || [it.id]).forEach(id => changed.add(id));
			}
			(it.leftExtra || []).forEach(id => changed.add(id));
		}
		S.prev = { keys: new Set(staged.map(it => it.key)), changed, kept: out.kept };
	} catch (error) {
		log.warn('Block diff preview failed', error && error.message);
		redo = true;
	} finally {
		// 停用是計數的，要和上面的 disable 一對一，漏一次標記就不再跟著畫面移動
		Blockly.Events.enable();
		if (redo) {
			loadInto(workspace, S.right.state);
			if (addTo) {
				applyPreview();
			}
		}
	}
}

/** 待套用的項目變了：右邊重畫成新的預覽（或回到目前的程式），畫面位置不動 */
function refreshPreview() {
	if (!workspace || !isSplit()) {
		return;
	}
	const keep = { x: workspace.scrollX, y: workspace.scrollY };
	const was = S.prev;
	updateRelated();
	const staged = stagedItems();
	if (was || staged.length) {
		// 只多標了幾項時接著畫就好；整個重新載入在大專案要好幾秒
		const keys = new Set(staged.map(it => it.key));
		const onlyAdded = !was || [...was.keys].every(k => keys.has(k));
		if (onlyAdded) {
			clearMarksOn(workspace);
			if (!was || staged.length > was.keys.size) {
				applyPreview(was);
			}
		} else {
			loadInto(workspace, S.right.state);
			applyPreview();
		}
		decorateOn(workspace, 'right');
		workspace.scroll(keep.x, keep.y);
	}
	paneRightHeader();
}

function setMarks(on) {
	S.marks = Boolean(on);
	try {
		window.localStorage.setItem(MARKS_KEY, S.marks ? 'on' : 'off');
	} catch {
		// 存不進去也不影響使用
	}
	render(false);
}

function setLayout(layout) {
	S.layout = layout === 'split' ? 'split' : 'overlay';
	try {
		window.localStorage.setItem(LAYOUT_KEY, S.layout);
	} catch {
		// 存不進去也不影響使用
	}
	render(true);
}

/** 和預覽、編輯器同一套規則：主程式積木置中；比可見區高時頂端對齊；沒有主程式時置中全部 */
function centerMainBlock(ws = workspace) {
	const workspace = ws;
	const block = workspace.getTopBlocks(false).find(b => MAIN_BLOCK_TYPES.includes(b.type));
	if (!block) {
		if (workspace.getTopBlocks(false).length) {
			workspace.scrollCenter();
		}
		return;
	}
	const margin = 16;
	const scale = workspace.scale;
	const view = workspace.getMetricsManager().getViewMetrics();
	const xy = block.getRelativeToSurfaceXY();
	const size = block.getHeightWidth();
	const left = (workspace.RTL ? xy.x - size.width : xy.x) * scale;
	const top = xy.y * scale;
	// 右邊留出差異標記的寬度，標記才不會被畫面邊緣切掉；放不下就靠左
	const bw = (size.width + 150) * scale;
	const bh = size.height * scale;
	const viewLeft = bw + margin * 2 > view.width ? left - margin : left + bw / 2 - view.width / 2;
	const viewTop = bh + margin * 2 > view.height ? top - margin : top + bh / 2 - view.height / 2;
	workspace.scroll(-viewLeft, -viewTop);
}

function decorate() {
	const split = isSplit();
	decorateOn(workspace, split ? 'right' : 'merged');
	if (split && leftWorkspace) {
		decorateOn(leftWorkspace, 'left');
	}
}

/** 拿掉 decorateOn 加的樣式，積木不用重新載入 */
function clearMarksOn(workspace) {
	for (const el of workspace.getCanvas().querySelectorAll('[class*="sb-diff-"]')) {
		el.classList.remove(...[...el.classList].filter(c => c.startsWith('sb-diff-')));
	}
}

function decorateOn(workspace, side) {
	if (!S.marks) {
		return;
	}
	// 右邊是套用後預覽時，待套用的項目改用預覽的樣式，不再標成差異
	const prev = side === 'right' && S.prev ? S.prev : null;
	const shown = prev ? S.items.filter(it => !prev.keys.has(it.key)) : S.items;
	const kindsById = new Map();
	for (const it of shown) {
		for (const id of idsOn(it, side)) {
			if (!kindsById.has(id)) {
				kindsById.set(id, []);
			}
			kindsById.get(id).push(it.kind);
		}
	}
	// 修改的積木只框出改到的那一格；外框沿著每個輸入槽走，整塊框起來會分不出是哪一格
	const hits = new Set();
	const soft = new Set();
	for (const it of shown) {
		if (it.kind !== 'mod') {
			continue;
		}
		const id = side === 'left' ? S.toLeft(it.id) : it.id;
		const block = workspace.getBlockById(id);
		const targets = block ? changedTargets(block, it) : [];
		if (targets.length) {
			soft.add(id);
			targets.forEach(el => hits.add(el));
		}
		for (const x of side === 'left' ? it.leftExtra || [] : side === 'right' ? it.rightExtra || [] : [...(it.leftExtra || []), ...(it.rightExtra || [])]) {
			const xb = workspace.getBlockById(x);
			if (xb) {
				hits.add(xb.getSvgRoot());
			}
		}
	}
	for (const el of hits) {
		if (el.classList.contains('blocklyEditableField') || !el.querySelector(':scope > .blocklyPath')) {
			el.classList.add('sb-diff-hit-f');
		}
	}
	for (const b of workspace.getAllBlocks(false)) {
		const root = b.getSvgRoot();
		if (prev && prev.kept.has(b.id)) {
			root.classList.add('sb-diff-prev-del');
			continue;
		}
		if (prev && prev.changed.has(b.id)) {
			root.classList.add('sb-diff-prev');
			continue;
		}
		if (hits.has(root)) {
			root.classList.add('sb-diff-hit');
			continue;
		}
		if (b.isShadow()) {
			continue;
		}
		const ks = kindsById.get(b.id) || [];
		const k = ['del', 'add', 'mod', 'move'].find(x => ks.includes(x));
		if (k === 'mod' && soft.has(b.id) && !ks.includes('move')) {
			root.classList.add('sb-diff-mod-soft');
		} else if (k) {
			root.classList.add(`sb-diff-${k}`);
		} else if (side !== 'left' && S.restored && S.restored.has(b.id)) {
			root.classList.add('sb-diff-rest');
		} else {
			root.classList.add(MAIN_BLOCK_TYPES.includes(b.type) ? 'sb-diff-same-main' : 'sb-diff-same');
		}
	}
}

/** 預覽重畫後積木要等下一個畫面才排好，標記晚一點再放 */
function placeBadgesSoon() {
	placeBadges();
	requestAnimationFrame(() => requestAnimationFrame(placeBadges));
}

function placeBadges() {
	if (!S.marks) {
		$('bdBadges').innerHTML = '';
		$('bdBadgesL').innerHTML = '';
		return;
	}
	const split = isSplit();
	placeBadgesOn(workspace, $('bdBadges'), split ? 'right' : 'merged');
	if (split && leftWorkspace) {
		placeBadgesOn(leftWorkspace, $('bdBadgesL'), 'left');
	}
}

/**
 * 一排積木最右邊的位置：外層積木加上接在它輸入槽裡、跟這一排同高的積木（例如「設為」後面的數字）。
 * 不算下面接著的積木和 C 形積木裡面的積木。
 */
function rowRight(block, cy) {
	let right = -Infinity;
	const visit = b => {
		const path = b.getSvgRoot() && b.getSvgRoot().querySelector(':scope > .blocklyPath');
		if (path) {
			const pr = path.getBoundingClientRect();
			if (pr.top <= cy && cy <= pr.bottom) {
				right = Math.max(right, pr.right);
			}
		}
		for (const input of b.inputList) {
			const child = input.connection && input.connection.type === Blockly.INPUT_VALUE && input.connection.targetBlock();
			if (child) {
				visit(child);
			}
		}
	};
	visit(block);
	// C 形積木（例如「主程式」）第一排的右邊是接在裡面的第一塊積木，標記要放在它後面，才不會蓋住字
	for (const d of block.getDescendants(false)) {
		const path = d !== block && d.getSvgRoot() && d.getSvgRoot().querySelector(':scope > .blocklyPath');
		if (path) {
			const pr = path.getBoundingClientRect();
			if (pr.top <= cy && cy <= pr.top + Math.min(pr.height, 40 * (block.workspace.scale || 1))) {
				right = Math.max(right, pr.right);
			}
		}
	}
	return right;
}

function placeBadgesOn(workspace, host, side) {
	host.innerHTML = '';
	if (!workspace || !S.items.length) {
		return;
	}
	const hostRect = host.getBoundingClientRect();
	const scale = workspace.scale;
	const placed = []; // 先建好全部標記，最後再一排一排排位置，才不會互相疊住
	// 一塊積木只掛一個標記；同時被搬移又被修改時，兩個符號放在同一個標記裡，點一下輪流選
	const firstBadge = new Map();
	const add = (block, html, cls, title, onClick, index) => {
		const svg = block.getSvgRoot();
		const path = svg && svg.querySelector(':scope > .blocklyPath');
		if (!path) {
			return null;
		}
		const r = path.getBoundingClientRect();
		const lr = firstRowRect(block, svg);
		const cy = lr && lr.height ? lr.top + lr.height / 2 : r.top + Math.min(r.height, 32 * scale) / 2;
		// 插在輸入槽裡的積木（例如「設為」後面的數字）算在外層積木那一排，標記放在整排右邊
		let outer = block;
		while (outer.outputConnection && outer.getParent()) {
			outer = outer.getParent();
		}
		const rowKey = `${outer.id}@${Math.round(cy / (12 * scale))}`;
		const merge = index !== undefined && firstBadge.get(rowKey);
		if (merge) {
			merge.insertAdjacentHTML('beforeend', html);
			merge.title = `${merge.title} / ${title}`;
			merge.setAttribute('aria-label', merge.title);
			merge._indices.push(index);
			for (const c of ['cur', 'staged', 'rel']) {
				if (new RegExp(`\\b${c}\\b`).test(cls)) {
					merge.classList.add(c);
				}
			}
			return merge;
		}
		const right = Math.max(r.right, rowRight(outer, cy));
		const el = document.createElement('button');
		el.type = 'button';
		el.className = `bd-badge ${cls}`;
		el.innerHTML = html;
		el.title = title;
		el.setAttribute('aria-label', title);
		el.style.top = `${cy - hostRect.top}px`;
		el.style.transform = `translateY(-50%) scale(${scale})`;
		if (index !== undefined) {
			el._indices = [index];
			el.addEventListener('click', () => {
				const list = el._indices;
				const at = list.indexOf(S.sel);
				select(list[at >= 0 ? (at + 1) % list.length : 0], false);
			});
		} else if (onClick) {
			el.addEventListener('click', onClick);
		} else {
			el.tabIndex = -1;
		}
		placed.push({ el, right: right - hostRect.left, cy, order: placed.length });
		if (index !== undefined) {
			firstBadge.set(rowKey, el);
		}
		return el;
	};
	let inlineFor = null;
	S.items.forEach((it, i) => {
		// 右邊已經是套用後預覽：待套用的項目不再掛差異標記（左邊還有，可以點它取消）。
		// 只有「會拿掉」的積木在預覽裡已經不見，標記掛在它原本前一塊（或外層）積木旁
		const previewed = side === 'right' && S.prev && S.prev.keys.has(it.key);
		if (previewed && it.kind !== 'add') {
			return;
		}
		if (!previewed && !idsOn(it, side).length) {
			return;
		}
		const block = previewed
			? (it.anchorIds || []).map(id => workspace.getBlockById(id)).find(Boolean)
			: workspace.getBlockById(side === 'left' && it.kind !== 'del' ? S.toLeft(it.id) : it.id);
		if (!block) {
			return;
		}
		// 方形符號標記；一組變更只掛一個
		// 修改的標記寫出改了什麼：右邊（和合併畫面）是劃掉的舊值，並排時左邊是「→ 新值」
		let extra = '';
		if (it.kind === 'mod') {
			extra = side === 'left' ? (it.newShort ? `<span>→ ${esc(it.newShort)}</span>` : '') : it.oldShort ? `<s>${esc(it.oldShort)}</s>` : '';
			// 先寫是哪一格（例如「R」）；同一塊改了不只一處：寫第一處，再加「+N」，完整內容在提示裡
			if (extra && it.badgeLabel) {
				extra = `<span>${esc(it.badgeLabel)}</span>${extra}`;
			}
			if (extra && it.partCount > 1) {
				extra += `<span>+${it.partCount - 1}</span>`;
			}
		}
		// 待套用的標記外面加一圈；連帶的用虛線，提示寫出是因為哪一項
		const staged = S.checked.has(it.key) ? ' staged' : S.rel.keys.has(it.key) ? ' rel' : '';
		const why = S.rel.why.get(it.key);
		const tip = staged ? `${actionText(it)} (${why || t('BLOCK_DIFF_STAGED', 'To apply')})` : it.text;
		const el = add(block, icon(it.kind) + extra, `${it.kind}${i === S.sel ? ' cur' : ''}${staged}`, tip, null, i);
		// 還原按鈕放在看得到那塊積木的一邊：並排時刪掉的積木只在左邊
		const inPreview = Boolean(S.prev && S.prev.keys.has(it.key));
		const inlineHere = side === 'merged' || (side === 'left' ? it.kind === 'del' || (inPreview && it.kind !== 'add') : it.kind !== 'del');
		if (el && i === S.sel && canEdit() && inlineHere) {
			inlineFor = { block, it };
		}
	});
	// 目前選到那一項的還原按鈕放在標記全部排好之後，才不會被合併的標記蓋住
	if (inlineFor) {
		const { block, it } = inlineFor;
		const staged = S.checked.has(it.key);
		add(
			block,
			icon(staged ? 'check' : 'undo', 16),
			`inline${staged ? ' staged' : ''}`,
			staged ? t('BLOCK_DIFF_UNSTAGE_ITEM', 'Marked to apply (click to cancel). {0}', actionText(it)) : actionText(it),
			() => toggleStaged(it)
		);
	}
	if (S.restored && side !== 'left') {
		for (const id of S.restored) {
			const block = workspace.getBlockById(id);
			if (block && !S.items.some(i => i.id === id)) {
				add(block, icon('undo'), 'rest', t('BLOCK_DIFF_JUST_RESTORED', 'Just restored'), null);
			}
		}
	}
	// 同一排（例如外層積木和插在它輸入槽裡的變數）的標記由左到右接著排
	host.append(...placed.map(p => p.el));
	placed.sort((a, b) => a.right - b.right || a.order - b.order);
	// 先量完全部寬度再改位置；邊改邊量會讓瀏覽器每個標記都重新排版一次
	const widths = placed.map(p => p.el.offsetWidth);
	const rows = [];
	for (const [i, p] of placed.entries()) {
		const row = rows.find(rw => Math.abs(rw.cy - p.cy) < 12 * scale);
		const left = Math.max(p.right + 8 * scale, row ? row.end + 6 * scale : -Infinity);
		p.el.style.left = `${left}px`;
		const end = left + widths[i] * scale;
		if (row) {
			row.end = end;
		} else {
			rows.push({ cy: p.cy, end });
		}
	}
}

const canEdit = () => S.canRestore && S.enabled && S.right && S.right.ref.kind === 'current';

function renderChrome() {
	const frame = $('frame');
	const edit = canEdit();
	frame.classList.toggle('readonly', !edit);
	// 看虛擬按鈕時，摘要數字和位置是按鈕的差異（沒有「移動」）
	const list = showTxt ? txtItems() : S.items;
	if (showTxt) {
		txtSel = Math.min(txtSel, Math.max(0, list.length - 1));
	}
	const sel = showTxt ? txtSel : S.sel;
	const n = k => list.filter(i => i.kind === k).length;
	$('bdChips').innerHTML = KIND_ORDER.filter(k => k !== 'move' || n('move'))
		.map(k => {
			const title = `${kindName(k)} ${n(k)}`;
			return `<span class="bd-chip ${k}${n(k) ? '' : ' zero'}" title="${esc(title)}" aria-label="${esc(title)}">${icon(k)}${n(k)}</span>`;
		})
		.join('');
	$('bdPos').textContent = list.length ? `${sel + 1} / ${list.length}` : '0 / 0';
	$('bdPrev').disabled = $('bdNext').disabled = list.length === 0;
	updateRelated();
	const nSel = S.checked.size + S.rel.keys.size;
	const rb = $('bdRestoreSel');
	rb.disabled = nSel === 0 || Boolean(S.pending);
	rb.innerHTML = `${icon('check')} ${esc(t('BLOCK_DIFF_APPLY', 'Apply {0} changes…', nSel))}`;
	rb.title = nSel ? '' : t('BLOCK_DIFF_APPLY_HINT', 'Choose changes to restore in the list first. Nothing is written until you apply.');
	const all = $('bdStageAll');
	const stageable = [...S.items, ...(canApplyTxt() ? txtItems() : [])];
	all.hidden = !stageable.length || stageable.every(it => isStaged(it.key));
	all.disabled = Boolean(S.pending);
	// 只有剛套用完、可以撤銷時才出現
	$('bdUndo').hidden = S.undoable === 0;
	$('bdUndo').disabled = Boolean(S.pending);
	$('bdClearStaged').hidden = S.checked.size === 0;
	renderNote();
}

/** 待套用的變更需要的其他變更（例如放回「呼叫 收腳」時一起放回「建立函式 收腳」），也算待套用 */
function updateRelated() {
	const rel = { keys: new Set(), why: new Map(), list: [] };
	S.rel = rel;
	// 按鈕差異重算後已經不存在的待套用項目拿掉（例如主編輯器剛存檔）
	const txtKeys = new Set(canApplyTxt() ? txtItems().map(it => it.key) : []);
	for (const k of [...S.checked]) {
		if (k.startsWith('txt:') && !txtKeys.has(k)) {
			S.checked.delete(k);
		}
	}
	if (!S.checked.size || !canEdit() || !S.left || !S.right) {
		return;
	}
	const chosen = S.items.filter(it => S.checked.has(it.key));
	let out;
	try {
		out = core.withRelated(S.left.state, S.right.state, chosen.flatMap(it => it.keys || [it.key]), { isStatementInput });
	} catch (error) {
		log.warn('Block diff could not work out related changes', error && error.message);
		return;
	}
	const itemOf = k => S.items.find(it => (it.keys || [it.key]).includes(k));
	// 一組相關變更可能分在清單的好幾列（例如刪掉的函式和它裡面的積木），每一列都要一起勾上
	for (const r of out.related) {
		const by = itemOf(r.because);
		for (const k of r.keys || [r.key]) {
			const it = itemOf(k);
			if (it && !S.checked.has(it.key) && !rel.keys.has(it.key)) {
				rel.keys.add(it.key);
				rel.list.push(it);
				rel.why.set(it.key, t('BLOCK_DIFF_RELATED_TIP', 'Goes with "{0}" so the program still works', by ? by.text : r.name));
			}
		}
	}
	updateRelatedTxt(rel);
}

/** 待放回的積木用到、目前卻沒有的按鈕，一起列為待套用（規格 084 FR-015） */
function updateRelatedTxt(rel) {
	const data = canApplyTxt() ? txtData() : null;
	if (!data) {
		return;
	}
	const blockKeys = S.items.filter(it => isStaged(it.key)).flatMap(it => it.keys || [it.key]);
	const byId = new Map(data.items.map(it => [it.id, it]));
	for (const r of window.txtControlsDiff.related(S.left.state, data.leftDoc, data.rightDoc, blockKeys)) {
		const it = byId.get(r.id);
		if (it && !S.checked.has(it.key) && !rel.keys.has(it.key)) {
			rel.keys.add(it.key);
			rel.list.push(it);
			rel.why.set(it.key, t('BLOCK_DIFF_TXT_RELATED_TIP', 'A block you are putting back reads this button'));
		}
	}
}

/** spec 085: the import preview shows Add and Cancel instead of the version pickers and restore buttons. */
function renderImportPreview() {
	const preview = Boolean(S.importPreview);
	$('frame').classList.toggle('import-preview', preview);
	$('bdImportActions').hidden = !preview;
	for (const id of ['bdFrom', 'bdTo', 'bdSwap']) {
		$(id).disabled = preview;
	}
}

function decideImportPreview(decision) {
	if (!S.importPreview) {
		return;
	}
	const { requestId } = S.importPreview;
	S.importPreview = null;
	renderImportPreview();
	vscode.postMessage({ command: 'blockImportPreviewDecision', requestId, decision });
}

function renderNote() {
	const note = $('bdNote');
	note.innerHTML = '';
	let text = '';
	let action = null;
	if (S.loadError) {
		text = t('BLOCK_DIFF_ERROR_MISSING', 'This backup no longer exists. Pick another version.');
	} else if (S.importPreview) {
		text = t('BLOCK_IMPORT_PREVIEW_NOTE', 'Preview only: the right side shows the project after adding the blocks. Nothing is written until you choose Add.');
	} else if (!S.enabled) {
		text = t('BLOCK_DIFF_DISABLED', 'Block comparison was turned off in settings, so restore is unavailable.');
	} else if (S.left && S.right && !canEdit()) {
		if (S.left.ref.kind === 'current') {
			text = t('BLOCK_DIFF_READONLY_CURRENT_LEFT', 'The current program is on the left, so you can only view.');
			action = { label: t('BLOCK_DIFF_SWAP_TO_RESTORE', 'Swap sides to restore'), run: () => selectVersions(S.right.ref, S.left.ref) };
		} else {
			text = t('BLOCK_DIFF_READONLY_BACKUPS', 'Both sides are backups, so you can only view.');
			action = { label: t('BLOCK_DIFF_USE_CURRENT', 'Put the current program on the right'), run: () => selectVersions(S.left.ref, { kind: 'current' }) };
		}
	}
	if (!text && S.left && S.right && !S.items.length) {
		// 沒有清單了，兩份一樣時在這裡說
		const same = refKey(S.left.ref) === refKey(S.right.ref);
		text = same
			? `${t('BLOCK_DIFF_SAME_VERSION', 'Both sides are the same version')}. ${t('BLOCK_DIFF_SAME_VERSION_HINT', 'Pick another version above.')}`
			: txtItems().length
				? t('BLOCK_DIFF_TXT_ONLY', 'The blocks are the same. Only the virtual buttons differ.')
				: t('BLOCK_DIFF_NO_CHANGES', 'The two programs are the same');
	}
	note.hidden = !text;
	if (!text) {
		return;
	}
	note.append(document.createTextNode(text));
	if (action) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'bd-btn';
		btn.textContent = action.label;
		btn.addEventListener('click', action.run);
		note.append(btn);
	}
}

function select(i, center = true) {
	if (!S.items.length) {
		return;
	}
	S.sel = (i + S.items.length) % S.items.length;
	renderChrome();
	placeBadges();
	const it = S.items[S.sel];
	if (center && workspace.getBlockById(it.id)) {
		centerRow(workspace, it.id);
	}
	if (center && isSplit() && leftWorkspace) {
		const leftId = idsOn(it, 'left')[0];
		if (leftId && leftWorkspace.getBlockById(leftId)) {
			centerRow(leftWorkspace, leftId);
		}
	}
	// 給螢幕閱讀器：念出目前這一項
	$('bdCur').textContent = `${S.sel + 1} / ${S.items.length}: ${it.text}${S.checked.has(it.key) || S.rel.keys.has(it.key) ? ` (${t('BLOCK_DIFF_STAGED', 'To apply')})` : ''}`;
}

// ---------- 還原 ----------
/** 還原清單上的幾項；一項可能包含整組新增或刪除的積木 */
function restore(entries) {
	// 按鈕差異（txt: 開頭）只送 stableId，按鈕的內容由 Host 從左邊那份讀
	const txt = entries.filter(it => String(it.key).startsWith('txt:'));
	const blocks = entries.filter(it => !String(it.key).startsWith('txt:'));
	const keys = blocks.flatMap(it => it.keys || [it.key]);
	const txtIds = canApplyTxt() ? txt.map(it => it.id) : [];
	if (!canEdit() || (!keys.length && !txtIds.length) || S.pending) {
		return;
	}
	const requestId = `r${Date.now()}-${++requestSeq}`;
	S.pending = { requestId, keys, txtKeys: txt.map(it => it.key), count: entries.length, type: 'restore' };
	renderChrome();
	vscode.postMessage({ command: 'blockDiffRestore', requestId, keys, txtIds });
}

/** 所有待套用的項目（積木和按鈕） */
const stagedEntries = () => [...S.items, ...(canApplyTxt() ? txtItems() : [])].filter(it => isStaged(it.key));

function undo() {
	if (!canEdit() || !S.undoable || S.pending) {
		return;
	}
	const requestId = `u${Date.now()}-${++requestSeq}`;
	S.pending = { requestId, type: 'undo' };
	renderChrome();
	vscode.postMessage({ command: 'blockDiffUndo', requestId });
}

function handleRestoreResult(msg) {
	const pending = S.pending;
	if (!pending || msg.requestId !== pending.requestId) {
		return;
	}
	S.pending = null;
	if (!msg.ok) {
		if (pending.type === 'undo') {
			S.undoable = 0;
		}
		const errors = {
			noEditor: t('BLOCK_DIFF_ERROR_NO_EDITOR', 'Open the Blockly editor to restore.'),
			missing: t('BLOCK_DIFF_ERROR_MISSING', 'This backup no longer exists. Pick another version.'),
			nothingToUndo: t('BLOCK_DIFF_ERROR_NOTHING_TO_UNDO', 'The editor was changed after the restore, so use Undo in the editor instead.'),
			backupFailed: t('BLOCK_DIFF_ERROR_BACKUP_FAILED', 'Could not back up the current program first, so nothing was changed.'),
			txtRunning: t('BLOCK_DIFF_ERROR_TXT_RUNNING', 'The virtual buttons are running. Stop the program in the editor first, then apply. Nothing was changed.'),
		};
		toast(errors[msg.error] || t('BLOCK_DIFF_ERROR_FAILED', 'Restore failed. Nothing was changed.'), false);
		renderChrome();
		return;
	}
	if (pending.type === 'undo') {
		S.undoable = Math.max(0, S.undoable - 1);
		S.restored = null;
		toast(t('BLOCK_DIFF_UNDONE', 'Undid the last restore.'), false);
	} else {
		S.undoable++;
		const restoredKeys = Array.isArray(msg.restoredKeys) ? msg.restoredKeys : [];
		S.restored = new Set(restoredKeys.filter(k => !k.startsWith('add:')).map(k => k.slice(k.indexOf(':') + 1)));
		for (const k of [...pending.keys, ...(pending.txtKeys || [])]) {
			S.checked.delete(k);
		}
		const restoredTxt = Array.isArray(msg.restoredTxt) ? msg.restoredTxt : [];
		// 以清單上的項目數計算（一項可能是一整組積木）
		const done = new Set(restoredKeys);
		const count =
			S.items.filter(it => (it.keys || [it.key]).some(k => done.has(k))).length + restoredTxt.length ||
			Math.min(restoredKeys.length, pending.count || restoredKeys.length);
		let text =
			count === 1
				? t('BLOCK_DIFF_RESTORED_ONE', 'Restored 1 change. The editor is updated.')
				: t('BLOCK_DIFF_RESTORED', 'Restored {0} changes. The editor is updated.', count);
		if (msg.backupName) {
			text += ` ${t('BLOCK_DIFF_BACKED_UP_FIRST', 'The program before this was saved under "Before restore" in the backup manager.')}`;
		}
		const skipped = Array.isArray(msg.skipped) ? msg.skipped : [];
		if (skipped.some(s => s.reason === 'extraState')) {
			text += ` ${t('BLOCK_DIFF_SKIPPED_SHAPE', 'Some changes to block shape can only be restored with Restore whole program.')}`;
		} else if (skipped.some(s => s.reason === 'stale')) {
			text += ` ${t('BLOCK_DIFF_SKIPPED_STALE', 'Some changes were already gone.')}`;
		}
		// 建回的按鈕換了位置或改了名（避開重疊或同名）
		const adjusted = Array.isArray(msg.adjustedTxt) ? msg.adjustedTxt : [];
		if (adjusted.some(a => a && a.moved)) {
			text += ` ${t('BLOCK_DIFF_TXT_MOVED_NOTE', 'Some buttons were placed in a free spot so they do not cover other buttons.')}`;
		}
		if (adjusted.some(a => a && a.renamed)) {
			text += ` ${t('BLOCK_DIFF_TXT_RENAMED_NOTE', 'Some buttons got a new name because another button already uses it.')}`;
		}
		if (Array.isArray(msg.notes) && msg.notes.includes('orphan')) {
			text += ` ${t('BLOCK_DIFF_ORPHAN_NOTE', 'Some blocks went back as separate blocks because their old place is gone. Attach them again.')}`;
		}
		toast(text, true);
	}
	// 「剛還原」的標示跟著結果更新，不用等下一次存檔重畫
	clearMarksOn(workspace);
	if (isSplit() && leftWorkspace) {
		clearMarksOn(leftWorkspace);
	}
	decorate();
	placeBadges();
	renderChrome();
}

/** 數一份程式裡的積木（不含影子積木） */
function countBlocks(state) {
	let n = 0;
	const walk = b => {
		for (let block = b; block; block = block.next && block.next.block) {
			n++;
			for (const input of Object.values(block.inputs || {})) {
				if (input && input.block) {
					walk(input.block);
				}
			}
		}
	};
	for (const b of (state && state.blocks && state.blocks.blocks) || []) {
		walk(b);
	}
	return n;
}

/** 先把一項加進「待套用」或拿掉；不會改到程式，要按「套用」並確認才寫入 */
function toggleStaged(it) {
	if (!canEdit() || !it || S.pending) {
		return;
	}
	if (S.checked.has(it.key)) {
		S.checked.delete(it.key);
	} else {
		S.checked.add(it.key);
	}
	refreshPreview();
	renderChrome();
	placeBadgesSoon();
	renderTxt();
}

/** 套用前確認：一次寫進目前的程式，寫入前先自動備份 */
function confirmApply() {
	const n = S.checked.size + S.rel.keys.size;
	if (!canEdit() || !n || S.pending) {
		return;
	}
	const dlg = $('bdConfirm');
	$('bdConfirmTitle').textContent = n === 1 ? t('BLOCK_DIFF_APPLY_TITLE_ONE', 'Apply 1 change to the current program?') : t('BLOCK_DIFF_APPLY_TITLE', 'Apply {0} changes to the current program?', n);
	const related = S.rel.list.length
		? t(
				'BLOCK_DIFF_RELATED_BODY',
				'So the program still works, {0} more go with them: {1}.',
				S.rel.list.length,
				S.rel.list.map(it => (String(it.key).startsWith('txt:') ? txtActionText(it) : actionText(it))).join('、')
			)
		: '';
	// 刪掉目前多出來的按鈕時，還在用它的積木會失去對應
	const removing = canApplyTxt() ? txtItems().filter(it => it.kind === 'add' && isStaged(it.key)) : [];
	const orphaned = removing.reduce((sum, it) => sum + window.txtControlsDiff.countReferences(S.right.state, it.id), 0);
	const orphanText = orphaned ? t('BLOCK_DIFF_TXT_ORPHAN_BODY', 'After deleting the buttons, {0} blocks will no longer have a button to read. Choose another button for them in the editor.', orphaned) : '';
	$('bdConfirmBody').textContent = [
		related,
		orphanText,
		t('BLOCK_DIFF_APPLY_BODY', 'The current program is backed up automatically first, so you can get it back from the backup manager under "Before restore".'),
	]
		.filter(Boolean)
		.join(' ');
	dlg.querySelector('[data-a="cancel"]').textContent = t('BACKUP_CANCEL', 'Cancel');
	dlg.querySelector('[data-a="ok"]').textContent = t('BLOCK_DIFF_APPLY_OK', 'Apply');
	dlg.querySelector('[data-a="ok"]').className = 'bd-btn bd-primary';
	dlg.showModal();
	dlg.querySelector('[data-a="cancel"]').focus();
}

// ---------- 提示 ----------
function toast(message, withUndo) {
	const el = $('bdToast');
	el.querySelector('span').textContent = message;
	const btn = el.querySelector('button');
	btn.textContent = t('UNDO', 'Undo');
	btn.hidden = !withUndo;
	el.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(hideToast, 8000);
}

function hideToast() {
	clearTimeout(toastTimer);
	$('bdToast').hidden = true;
}

// ---------- 主題與語言 ----------
function updateTheme(theme, notify) {
	currentTheme = theme === 'dark' ? 'dark' : 'light';
	document.body.classList.remove('theme-light', 'theme-dark');
	document.body.classList.add(`theme-${currentTheme}`);
	$('lightIcon').style.display = currentTheme === 'light' ? 'block' : 'none';
	$('darkIcon').style.display = currentTheme === 'dark' ? 'block' : 'none';
	if (workspace) {
		workspace.setTheme(currentTheme === 'dark' ? SingularBlocklyDarkTheme : SingularBlocklyTheme);
		if (leftWorkspace) {
			leftWorkspace.setTheme(currentTheme === 'dark' ? SingularBlocklyDarkTheme : SingularBlocklyTheme);
		}
		requestAnimationFrame(placeBadges);
	}
	// 虛擬按鈕的顏色跟著主題換
	renderTxt();
	if (notify) {
		vscode.postMessage({ command: 'updateTheme', theme: currentTheme });
	}
}

function updateTexts() {
	const title = t('BLOCK_DIFF_WINDOW_TITLE', 'Compare programs');
	document.title = title;
	$('bdTitle').textContent = title;
	$('bdVersions').setAttribute('aria-label', t('BLOCK_DIFF_VERSIONS', 'Choose two programs to compare'));
	$('bdLeftLabel').textContent = t('BLOCK_DIFF_LEFT', 'Left (older)');
	$('bdRightLabel').textContent = t('BLOCK_DIFF_RIGHT', 'Right (newer)');
	applyLayout(isSplit());
	for (const [id, key, fallback] of [
		['bdSwap', 'BLOCK_DIFF_SWAP', 'Swap sides'],
		['bdPrev', 'BLOCK_DIFF_PREV', 'Previous change (Shift+F7)'],
		['bdNext', 'BLOCK_DIFF_NEXT', 'Next change (F7)'],
		['themeToggle', 'THEME_TOGGLE', 'Toggle theme'],
	]) {
		$(id).title = t(key, fallback);
		$(id).setAttribute('aria-label', t(key, fallback));
	}
	$('bdChips').setAttribute('aria-label', t('BLOCK_DIFF_SUMMARY', 'Summary of changes'));

	$('bdClearStaged').textContent = t('BLOCK_DIFF_CLEAR_STAGED', 'Cancel all');
	// 圖示按鈕：文字放在提示和 aria-label
	for (const [id, label] of [
		['bdUndo', t('BLOCK_DIFF_UNDO_TITLE', 'Undo the last restore (Ctrl+Z)')],
	]) {
		$(id).removeAttribute('title');
		$(id).dataset.tip = label;
		$(id).setAttribute('aria-label', label);
	}
	$('bdStageAll').textContent = t('BLOCK_DIFF_STAGE_ALL', 'Mark all to apply');
	$('bdImportAdd').textContent = t('BLOCK_IMPORT_ADD', 'Add');
	$('bdImportCancel').textContent = t('CONFIRM_DIALOG_CANCEL', 'Cancel');
	if (S.versions.length) {
		fillSelects();
	}
}

window.rebuildBlocklyForLanguage = async () => {
	if (!workspace) {
		return;
	}
	const eventsWereEnabled = Blockly.Events.isEnabled();
	Blockly.Events.disable();
	try {
		workspace = window.blocklyRuntime.recreateWorkspace();
		workspace.addChangeListener(onViewport());
		disposeLeftWorkspace();
		workspace.setTheme(currentTheme === 'dark' ? SingularBlocklyDarkTheme : SingularBlocklyTheme);
	} finally {
		if (eventsWereEnabled) {
			Blockly.Events.enable();
		}
	}
	updateTexts();
	render(true);
};

function loadLayout() {
	try {
		// 預設左右並排；選過合併就記住
		S.layout = window.localStorage.getItem(LAYOUT_KEY) === 'overlay' ? 'overlay' : 'split';
		S.marks = window.localStorage.getItem(MARKS_KEY) !== 'off';
	} catch {
		S.layout = 'split';
	}
}

// ---------- 事件 ----------
function bindEvents() {
	$('bdStageAll').addEventListener('click', () => {
		S.checked = new Set([...S.items.map(i => i.key), ...(canApplyTxt() ? txtItems().map(i => i.key) : [])]);
		refreshPreview();
		renderChrome();
		placeBadgesSoon();
		renderTxt();
	});
	$('bdRestoreSel').addEventListener('click', confirmApply);
	$('bdImportAdd').addEventListener('click', () => decideImportPreview('add'));
	$('bdImportCancel').addEventListener('click', () => decideImportPreview('cancel'));
	$('bdClearStaged').addEventListener('click', () => {
		S.checked.clear();
		refreshPreview();
		renderChrome();
		renderTxt();
		placeBadgesSoon();
	});
	$('bdPrev').addEventListener('click', () => step(-1));
	$('bdNext').addEventListener('click', () => step(1));
	$('bdUndo').addEventListener('click', undo);
	$('bdToast').querySelector('button').addEventListener('click', () => {
		hideToast();
		undo();
	});
	const dlg = $('bdConfirm');
	dlg.querySelector('[data-a="cancel"]').addEventListener('click', () => dlg.close());
	dlg.querySelector('[data-a="ok"]').addEventListener('click', () => {
		dlg.close();
		restore(stagedEntries());
	});
	$('bdFrom').addEventListener('change', e => selectVersions(keyToRef(e.target.value), S.right.ref));
	$('bdTo').addEventListener('change', e => selectVersions(S.left.ref, keyToRef(e.target.value)));
	$('bdSwap').addEventListener('click', () => selectVersions(S.right.ref, S.left.ref));
	$('themeToggle').addEventListener('click', () => updateTheme(currentTheme === 'dark' ? 'light' : 'dark', true));
	document.addEventListener('keydown', e => {
		if (e.key === 'F7') {
			e.preventDefault();
			step(e.shiftKey ? -1 : 1);
		} else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.closest('input[type="text"], textarea')) {
			e.preventDefault();
			undo();
		}
	});
	let wasSplit = isSplit();
	new ResizeObserver(() => {
		if (!workspace) {
			return;
		}
		if (isSplit() !== wasSplit) {
			wasSplit = isSplit();
			render(true);
			return;
		}
		Blockly.svgResize(workspace);
		if (leftWorkspace && wasSplit) {
			Blockly.svgResize(leftWorkspace);
		}
		placeBadges();
	}).observe(document.querySelector('.bd-cv'));
	$('bdLayout').addEventListener('click', () => setLayout(S.layout === 'split' ? 'overlay' : 'split'));
	$('bdMarks').addEventListener('click', () => setMarks(!S.marks));
	$('bdTxtView').addEventListener('click', () => {
		showTxt = !showTxt;
		renderChrome();
		renderTxt();
		if (showTxt) {
			$('bdTxt').querySelector('.bd-txt-canvas:not([hidden])')?.focus({ preventScroll: true });
		}
	});
}

window.addEventListener('message', async event => {
	const msg = event.data || {};
	switch (msg.command) {
		case 'blockDiffLoad': {
			const sameRefs = S.left && S.right && refKey(S.left.ref) === refKey(msg.left.ref) && refKey(S.right.ref) === refKey(msg.right.ref);
			S.versions = Array.isArray(msg.versions) ? msg.versions : [];
			S.left = msg.left;
			S.right = msg.right;
			S.currentSignature = null;
			S.canRestore = Boolean(msg.canRestore);
			S.importPreview = msg.importPreview && typeof msg.importPreview.requestId === 'string' ? msg.importPreview : null;
			renderImportPreview();
			S.enabled = msg.enabled !== false;
			S.loadError = null;
			if (!sameRefs) {
				S.undoable = 0;
				S.restored = null;
				S.checked.clear();
				S.sel = 0;
			}
			if (msg.theme && msg.theme !== currentTheme) {
				updateTheme(msg.theme, false);
			}
			fillSelects();
			render(!sameRefs);
			break;
		}
		case 'blockDiffCurrentChanged': {
			// 存檔帶著 TXT 虛擬按鈕時一起換掉；沒帶（其他板子）就拿掉舊的
			// 編輯器一次修改常連續存檔兩三次，內容一樣就不重畫
			const signature = JSON.stringify([msg.state, msg.board, msg.txt]);
			if (signature === S.currentSignature) {
				break;
			}
			S.currentSignature = signature;
			const next = v => ({ ...v, state: msg.state, board: msg.board || v.board, txt: msg.txt || (msg.board && msg.board !== 'txt' ? undefined : v.txt) });
			if (S.right && S.right.ref.kind === 'current') {
				S.right = next(S.right);
			} else if (S.left && S.left.ref.kind === 'current') {
				S.left = next(S.left);
			} else {
				break;
			}
			render(false);
			break;
		}
		case 'blockDiffRestoreResult':
			handleRestoreResult(msg);
			break;
		case 'blockDiffDisabled':
			S.enabled = false;
			S.pending = null;
			renderChrome();
			placeBadges();
			break;
		case 'loadError':
			S.loadError = msg.error || 'missing';
			if (Array.isArray(msg.versions)) {
				S.versions = msg.versions;
			}
			if (msg.left && msg.right) {
				S.left = S.left ? { ...S.left, ref: msg.left } : { ref: msg.left, state: {} };
				S.right = S.right ? { ...S.right, ref: msg.right } : { ref: msg.right, state: {} };
				fillSelects();
			}
			renderNote();
			break;
		case 'updateTheme':
			updateTheme(msg.theme, false);
			break;
		case 'updateLanguage':
			if (window.languageManager && msg.resolvedLanguage) {
				await window.languageManager.setLanguage(msg.resolvedLanguage);
			}
			break;
		default:
			break;
	}
});

window.addEventListener('messageLoaded', updateTexts);
window.addEventListener('languageChanged', updateTexts);

document.addEventListener('DOMContentLoaded', () => {
	updateTheme(currentTheme, false);
	updateTexts();
	loadLayout();
	bindEvents();
	window.sbTooltip?.attach(document.body);
	createWorkspace();
	vscode.postMessage({ command: 'blockDiffReady' });
});
