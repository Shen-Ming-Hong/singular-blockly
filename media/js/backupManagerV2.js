/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 新版備份管理（積木比較實驗功能開啟時才使用）：
 * - 依日期分組；連續 3 份以上的自動備份收合
 * - 點一列＝和目前的程式比較（VS Code 時間軸的做法）
 * - 列尾平常顯示和目前差幾塊積木，滑鼠移過或鍵盤選到時換成一排圖示（Gmail 收件匣的做法）
 * - 右鍵或 Shift+F10 開同一組動作的選單；勾選後篩選列換成操作列
 * - 自動備份間隔改成下拉選單，含「關閉」
 * 依賴 blocklyEdit.js 的全域 vscode、backupManager、toast、showConfirmDialog、appendTxtVirtualControlsPayload。
 */
(function () {
	'use strict';

	const core = window.blockDiffCore;
	const AUTO_CHOICES = [5, 10, 15, 30, 60];
	const STATE_BATCH = 20;
	const MAX_COUNTED = 200;

	const IC = {
		plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
		manual: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
		auto: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
		restore: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
		before: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
		chev: '<path d="m9 18 6-6-6-6"/>',
		eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
		compare:
			'<circle cx="5" cy="6" r="3"/><path d="M12 6h5a2 2 0 0 1 2 2v7"/><path d="m15 9-3-3 3-3"/><circle cx="19" cy="18" r="3"/><path d="M12 18H7a2 2 0 0 1-2-2V9"/><path d="m9 15 3 3-3 3"/>',
		pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
		trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
	};
	const ico = (k, s = 16) =>
		`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`;
	const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
	const t = (key, fallback, ...args) => {
		const text = window.languageManager ? window.languageManager.getMessage(key, fallback) : fallback;
		return args.reduce((s, a, i) => s.split(`{${i}}`).join(String(a)), text);
	};
	const $ = (sel, root = document) => root.querySelector(sel);

	const SORTS = ['new', 'old', 'name', 'name-desc'];
	const FILTERS = ['all', 'manual', 'auto'];
	// 篩選和排序的選擇存在 webview 的 localStorage，關掉重開、Reload Window 之後都保留
	const VIEW_KEY = 'singular-blockly.backupManager.view';
	const loadView = () => {
		let saved = null;
		try {
			saved = JSON.parse(window.localStorage.getItem(VIEW_KEY) || 'null');
		} catch {
			saved = null;
		}
		const state = saved || {};
		return {
			filter: FILTERS.includes(state.filter) ? state.filter : 'all',
			sort: SORTS.includes(state.sort) ? state.sort : 'new',
		};
	};
	const saveView = () => {
		try {
			window.localStorage.setItem(VIEW_KEY, JSON.stringify({ filter: S.filter, sort: S.sort }));
		} catch {
			// 存不進去也不影響使用
		}
	};
	const savedView = loadView();
	const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

	const S = {
		active: false,
		items: [], // { name, date: Date, kind }
		filter: savedView.filter,
		sort: savedView.sort,
		sel: new Set(),
		open: new Set(),
		pick: null,
		renaming: null,
		menuFor: null,
		fresh: null,
		states: new Map(), // name → { stamp, state } | { stamp, error }
		sums: new Map(), // name → { add, mod, del, move } | { error }
		pendingStates: new Map(), // 正在讀的那一批：name → 送出要求時的 stamp
		interval: 30,
		autoEnabled: true,
		requestSeq: 0,
	};
	let root = null;

	const kindOf = name => {
		const k = core.classifyBackupName(name);
		return k === 'before-restore' ? 'before' : k;
	};
	const title = it =>
		it.kind === 'manual' ? it.name : it.kind === 'auto' ? t('BACKUP_MGR_TITLE_AUTO', 'Auto backup') : t('BACKUP_MGR_TITLE_BEFORE', 'Before restore');
	const kindName = kind =>
		({
			manual: t('BACKUP_MGR_KIND_MANUAL', 'Created by you'),
			auto: t('BACKUP_MGR_TITLE_AUTO', 'Auto backup'),
			before: t('BACKUP_MGR_KIND_BEFORE', 'Auto backup before a restore'),
		})[kind];
	const locale = () => window.languageManager?.currentLanguage || undefined;
	const hm = d => {
		try {
			return new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }).format(d);
		} catch {
			return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
		}
	};
	const md = d => {
		try {
			return new Intl.DateTimeFormat(locale(), { month: 'numeric', day: 'numeric' }).format(d);
		} catch {
			return `${d.getMonth() + 1}/${d.getDate()}`;
		}
	};
	const ago = d => {
		const now = Date.now();
		const minutes = Math.round((now - d.getTime()) / 60000);
		try {
			const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
			if (minutes < 60) {
				return rtf.format(-Math.max(0, minutes), 'minute');
			}
			const group = core.dateGroup(d, now);
			if (group === 'today') {
				return rtf.format(-Math.floor(minutes / 60), 'hour');
			}
			const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
			return rtf.format(-days, 'day');
		} catch {
			return '';
		}
	};
	const groupName = g =>
		({
			today: t('BACKUP_MGR_GROUP_TODAY', 'Today'),
			yesterday: t('BACKUP_MGR_GROUP_YESTERDAY', 'Yesterday'),
			last7: t('BACKUP_MGR_GROUP_LAST7', 'Previous 7 days'),
			older: t('BACKUP_MGR_GROUP_OLDER', 'Older'),
		})[g];
	const byName = name => S.items.find(i => i.name === name);
	const when = it => `${md(it.date)} ${hm(it.date)}`;

	// ---------- DOM ----------
	function build() {
		const modal = document.getElementById('backupModal');
		const content = modal && modal.querySelector('.modal-content');
		if (!content) {
			return null;
		}
		const el = document.createElement('div');
		el.id = 'backupManagerV2';
		el.className = 'bm';
		el.hidden = true;
		el.innerHTML = `
			<div class="bm-top">
				<button type="button" class="primary-btn bm-create" id="bmCreate">${ico('plus')}<span></span></button>
				<div class="bm-spacer"></div>
				<label class="bm-auto">${ico('auto')}<span id="bmAutoLabel"></span><select id="bmAuto"></select></label>
				<span id="bmAutoSaved" class="bm-saved" role="status"></span>
				<!-- 重看說明卡片（Lucide circle-help，ISC） -->
				<button type="button" class="ib bm-tips" id="bmTips"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></svg></button>
			</div>
			<form id="bmNew" class="bm-new" hidden novalidate>
				<label for="bmName" id="bmNameLabel"></label>
				<input id="bmName" autocomplete="off" aria-describedby="bmErr" maxlength="100">
				<button class="primary-btn" type="submit" id="bmNewOk"></button>
				<button class="secondary-btn" type="button" id="bmNewCancel"></button>
				<p id="bmErr" class="bm-err" role="alert" hidden></p>
			</form>
			<div class="bm-tools">
				<input type="checkbox" id="bmAll">
				<div class="bm-filter" role="group" id="bmFilter">
					<button type="button" data-f="all" aria-pressed="true"><span></span> <i></i></button>
					<button type="button" data-f="manual" aria-pressed="false"><span></span> <i></i></button>
					<button type="button" data-f="auto" aria-pressed="false"><span></span> <i></i></button>
				</div>
				<label class="bm-sort"><span id="bmSortLabel"></span><select id="bmSort"></select></label>
				<div class="bm-selbar">
					<span id="bmSelCount" aria-live="polite"></span>
					<button type="button" class="secondary-btn" id="bmCmpSel">${ico('compare')}<span></span></button>
					<button type="button" class="secondary-btn bm-danger" id="bmDelSel"></button>
					<button type="button" class="secondary-btn" id="bmClear"></button>
				</div>
			</div>
			<div id="bmPick" class="bm-pick" role="status" hidden><span></span><button type="button" class="secondary-btn"></button></div>
			<div id="bmList" class="bm-list"></div>
			<p class="bm-hint" id="bmHint"></p>
			<div id="bmMenu" class="bm-menu" popover role="menu"></div>
			<dialog id="bmRestore" class="bm-dlg" aria-labelledby="bmRestoreTitle" aria-describedby="bmRestoreBody">
				<h2 id="bmRestoreTitle"></h2>
				<p id="bmRestoreBody"></p>
				<div class="bm-dlg-acts">
					<button type="button" class="secondary-btn" data-a="cmp"></button>
					<span class="bm-spacer"></span>
					<button type="button" class="secondary-btn" data-a="no"></button>
					<button type="button" class="primary-btn" data-a="ok"></button>
				</div>
			</dialog>`;
		content.appendChild(el);
		bind(el);
		return el;
	}

	function updateTexts() {
		if (!root) {
			return;
		}
		$('#bmCreate span', root).textContent = t('BACKUP_MGR_CREATE', 'Create backup');
		$('#bmAutoLabel', root).textContent = t('BACKUP_MGR_TITLE_AUTO', 'Auto backup');
		const tips = t('GUIDED_TOUR_CYBERBRICK_BUTTON', 'Show tips');
		$('#bmTips', root).title = tips;
		$('#bmTips', root).setAttribute('aria-label', tips);
		$('#bmNameLabel', root).textContent = t('BACKUP_MGR_NAME', 'Name');
		$('#bmNewOk', root).textContent = t('BACKUP_MGR_CREATE_CONFIRM', 'Create');
		$('#bmNewCancel', root).textContent = t('BACKUP_CANCEL', 'Cancel');
		$('#bmAll', root).setAttribute('aria-label', t('BACKUP_SELECT_ALL', 'Select all'));
		$('#bmFilter', root).setAttribute('aria-label', t('BACKUP_MGR_FILTER', 'Filter'));
		const names = { all: t('BACKUP_MGR_FILTER_ALL', 'All'), manual: t('BACKUP_MGR_FILTER_MANUAL', 'Mine'), auto: t('BACKUP_MGR_FILTER_AUTO', 'Auto') };
		for (const b of root.querySelectorAll('#bmFilter button')) {
			$('span', b).textContent = names[b.dataset.f];
		}
		$('#bmSortLabel', root).textContent = t('BACKUP_MGR_SORT', 'Sort');
		const sortNames = {
			new: t('BACKUP_MGR_SORT_NEWEST', 'Newest first'),
			old: t('BACKUP_MGR_SORT_OLDEST', 'Oldest first'),
			name: t('BACKUP_MGR_SORT_NAME', 'Name (A→Z, 1→9)'),
			'name-desc': t('BACKUP_MGR_SORT_NAME_DESC', 'Name (Z→A, 9→1)'),
		};
		const sortSel = $('#bmSort', root);
		sortSel.innerHTML = SORTS.map(k => `<option value="${k}">${esc(sortNames[k])}</option>`).join('');
		sortSel.value = S.sort;
		$('#bmCmpSel span', root).textContent = t('BACKUP_MGR_COMPARE_TWO', 'Compare these two');
		$('#bmClear', root).textContent = t('BACKUP_MGR_CLEAR', 'Clear selection');
		$('#bmPick button', root).textContent = t('BACKUP_CANCEL', 'Cancel');
		$('#bmHint', root).textContent = t(
			'BACKUP_MGR_HINT',
			'Click a row to compare it with the current program. Up and Down move, Space selects, Delete deletes, right-click or Shift+F10 opens more actions.'
		);
		$('#bmMenu', root).setAttribute('aria-label', t('BACKUP_MGR_MENU', 'More actions'));
		const dlg = $('#bmRestore', root);
		$('[data-a="cmp"]', dlg).textContent = t('BACKUP_MGR_COMPARE_FIRST', 'Compare first');
		$('[data-a="no"]', dlg).textContent = t('BACKUP_CANCEL', 'Cancel');
		$('[data-a="ok"]', dlg).textContent = t('BACKUP_RESTORE_BTN', 'Restore');
		fillAuto();
	}

	function fillAuto() {
		const sel = $('#bmAuto', root);
		const choices = AUTO_CHOICES.includes(S.interval) ? AUTO_CHOICES : [...AUTO_CHOICES, S.interval].sort((a, b) => a - b);
		sel.innerHTML =
			`<option value="off">${esc(t('BACKUP_MGR_AUTO_OFF', 'Off'))}</option>` +
			choices.map(n => `<option value="${n}">${esc(t('BACKUP_MGR_AUTO_EVERY', 'Every {0} min', n))}</option>`).join('');
		sel.value = S.autoEnabled ? String(S.interval) : 'off';
	}

	// ---------- 差異數 ----------
	function currentState() {
		const ws = typeof window.getBlocklyWorkspace === 'function' ? window.getBlocklyWorkspace() : null;
		return ws ? Blockly.serialization.workspaces.save(ws) : null;
	}

	const SLICE_MS = 8;
	const isShown = () => Boolean(document.getElementById('backupModal')?.open);
	let current = null; // 這一輪拿來比較的目前程式；程式一變就作廢
	let sumsKey = null; // S.sums 是和哪一份目前程式比出來的
	let sumRun = 0;
	let sumRunning = false;

	/** 程式變了或對話框關掉：停下還沒算完的 */
	function stopSums() {
		sumRun++;
		sumRunning = false;
		current = null;
	}

	/** 目前的程式和上次不同時，舊的差異數全部作廢 */
	function takeCurrent() {
		current = currentState();
		const key = current && JSON.stringify(current);
		if (key !== sumsKey) {
			sumsKey = key;
			S.sums.clear();
		}
	}

	/** 對話框關著時程式變了：只丟掉過期的差異數，等打開再算 */
	function dropSums() {
		stopSums();
		sumsKey = null;
		if (S.sums.size) {
			S.sums.clear();
			updateSums();
		}
	}

	/** 還沒算的備份，照 S.counted 的順序（畫面上看得到的在前面） */
	function nextUncounted() {
		for (const name of S.counted || []) {
			if (S.states.get(name)?.state && !S.sums.has(name)) {
				return name;
			}
		}
		for (const [name, entry] of S.states) {
			if (entry.state && !S.sums.has(name)) {
				return name;
			}
		}
		return undefined;
	}

	/** 差異數分批算，每批約 SLICE_MS 就讓出主執行緒；對話框關著時不算 */
	async function runSums() {
		if (sumRunning || !isShown()) {
			return;
		}
		if (!current) {
			takeCurrent();
		}
		if (!current) {
			return;
		}
		const run = ++sumRun;
		sumRunning = true;
		for (;;) {
			const until = performance.now() + SLICE_MS;
			const done = new Set();
			let name = nextUncounted();
			while (name !== undefined) {
				try {
					S.sums.set(name, core.summarize(core.groupItems(core.diff(S.states.get(name).state, current))));
				} catch {
					// 讀不懂的備份不顯示差異數
					S.sums.set(name, { error: true });
				}
				done.add(name);
				if (performance.now() >= until) {
					break;
				}
				name = nextUncounted();
			}
			updateSums(done);
			if (name === undefined) {
				sumRunning = false;
				return;
			}
			await new Promise(resolve => setTimeout(resolve, 0));
			if (run !== sumRun) {
				return;
			}
			if (!isShown()) {
				stopSums();
				return;
			}
		}
	}

	function requestStates() {
		// 照清單目前的篩選和排序先算畫面上看得到的，其他的接著算
		const first = shown();
		const firstNames = new Set(first.map(it => it.name));
		const counted = [...first, ...S.items.filter(it => !firstNames.has(it.name))].slice(0, MAX_COUNTED);
		// 收合起來的自動備份排到後面，看得到的列先讀、先算
		const folded = new Set(collapse(first).flatMap(({ row, hidden }) => (S.open.has(row.name) ? [] : hidden.map(it => it.name))));
		counted.sort((a, b) => folded.has(a.name) - folded.has(b.name));
		S.counted = new Set(counted.map(it => it.name));
		requestNextStates();
	}

	/** 一次只讀一批，回來再讀下一批：看得到的列不用等全部讀完，關掉對話框就不再讀 */
	function requestNextStates() {
		if (S.pendingStates.size || !isShown()) {
			return;
		}
		const wanted = [...S.counted]
			.map(byName)
			.filter(it => it && !Object.is(S.states.get(it.name)?.stamp, it.date.getTime()))
			.slice(0, STATE_BATCH);
		if (!wanted.length) {
			return;
		}
		wanted.forEach(it => S.pendingStates.set(it.name, it.date.getTime()));
		vscode.postMessage({ command: 'getBackupStates', requestId: `bs${++S.requestSeq}`, names: wanted.map(it => it.name) });
	}

	function handleStates(message) {
		if (message.requestId !== `bs${S.requestSeq}`) {
			return;
		}
		const states = message.states || {};
		const names = new Set(S.pendingStates.keys());
		for (const [name, stamp] of S.pendingStates) {
			const state = states[name]?.state;
			S.states.set(name, state ? { state, stamp } : { error: true, stamp });
			S.sums.delete(name);
		}
		S.pendingStates.clear();
		updateSums(names);
		void runSums();
		requestNextStates();
	}

	/** 只更新每列的差異數，不重畫整個清單（重畫會打斷滑鼠提示與鍵盤焦點） */
	function updateSums(names) {
		if (!root || !S.active) {
			return;
		}
		for (const row of root.querySelectorAll('.bm-row[data-name]')) {
			const cell = (!names || names.has(row.dataset.name)) && row.querySelector('.bm-sum');
			if (cell) {
				const html = sumHtml(row.dataset.name);
				if (cell.innerHTML !== html) {
					cell.innerHTML = html;
				}
			}
		}
	}

	function sumHtml(name) {
		const c = S.sums.get(name);
		if (!c || c.error) {
			// 還在算的留白；讀不到或超過計算上限的放一槓，不要看起來像壞掉（點進去仍可比較）
			const entry = S.states.get(name);
			const waiting = S.pendingStates.has(name) || (entry ? Boolean(entry.state) && !c : S.counted && S.counted.has(name));
			return waiting ? '' : '<span class="bm-same" aria-hidden="true">—</span>';
		}
		const n = c.add + c.mod + c.del + c.move;
		if (!n) {
			return `<span class="bm-same">${esc(t('BACKUP_MGR_SAME', 'Same as now'))}</span>`;
		}
		const part = (k, sym, key, fallback) =>
			c[k] ? `<span class="bm-n ${k}" title="${esc(t(key, fallback, c[k]))}">${sym}${c[k]}<span class="bm-sr">${esc(t(key, fallback, c[k]))}</span></span>` : '';
		return (
			part('add', '+', 'BACKUP_MGR_SUM_ADD', '{0} blocks added after this backup') +
			part('mod', '~', 'BACKUP_MGR_SUM_MOD', '{0} blocks changed') +
			part('del', '−', 'BACKUP_MGR_SUM_DEL', '{0} blocks removed after this backup') +
			part('move', '↔', 'BACKUP_MGR_SUM_MOVE', '{0} blocks moved')
		);
	}

	// ---------- 清單 ----------
	const nameOrder = (a, b) => nameCollator.compare(title(a), title(b)) || b.date - a.date;
	function sorted(list) {
		const out = list.slice();
		if (S.sort === 'old') {
			out.sort((a, b) => a.date - b.date);
		} else if (S.sort === 'name') {
			out.sort(nameOrder);
		} else if (S.sort === 'name-desc') {
			out.sort((a, b) => nameOrder(b, a));
		} else {
			out.sort((a, b) => b.date - a.date);
		}
		return out;
	}
	/** 連續的自動備份只留最新一份，其餘收合（只在依日期排、看全部時） */
	function collapse(items) {
		const rows = items.map(it => ({ ...it, group: core.dateGroup(it.date, Date.now()) }));
		return S.filter === 'all' && byDate() ? core.collapseAutoRuns(rows) : rows.map(row => ({ row, hidden: [] }));
	}
	const byDate = () => S.sort === 'new' || S.sort === 'old';
	const shown = () => sorted(S.items.filter(it => S.filter === 'all' || (S.filter === 'manual' ? it.kind === 'manual' : it.kind !== 'manual')));

	function render() {
		if (!root || !S.active) {
			return;
		}
		const items = shown();
		const counts = { all: S.items.length, manual: S.items.filter(i => i.kind === 'manual').length };
		counts.auto = counts.all - counts.manual;
		for (const b of root.querySelectorAll('#bmFilter button')) {
			b.setAttribute('aria-pressed', String(b.dataset.f === S.filter));
			$('i', b).textContent = counts[b.dataset.f];
		}
		const n = S.sel.size;
		$('.bm-tools', root).classList.toggle('selecting', n > 0);
		$('#bmSelCount', root).textContent = t('BACKUP_SELECTED_COUNT', '{0} selected', n);
		const cmp = $('#bmCmpSel', root);
		cmp.disabled = n !== 2;
		cmp.title = n === 2 ? t('BACKUP_MGR_COMPARE_TWO_OLDER_LEFT', 'The older one goes on the left') : t('BACKUP_MGR_COMPARE_TWO_HINT', 'Select exactly two to compare');
		$('#bmDelSel', root).textContent = t('BACKUP_DELETE_MULTIPLE_BUTTON', 'Delete {0}', n);
		const all = $('#bmAll', root);
		all.checked = items.length > 0 && items.every(i => S.sel.has(i.name));
		all.indeterminate = n > 0 && !all.checked;
		all.disabled = !items.length;
		$('#bmPick', root).hidden = !S.pick;
		if (S.pick) {
			$('#bmPick span', root).textContent = t('BACKUP_MGR_PICK', 'Choose another backup to compare with "{0}"', `${title(S.pick)} · ${when(S.pick)}`);
		}

		const out = [];
		let group = null;
		for (const { row: it, hidden } of collapse(items)) {
			if (byDate() && it.group !== group) {
				group = it.group;
				out.push(`<h3 class="bm-g">${esc(groupName(group))}</h3>`);
			}
			out.push(rowHtml(it));
			if (hidden.length) {
				const open = S.open.has(it.name);
				const label = open
					? t('BACKUP_MGR_FEWER_AUTOS', 'Hide {0} auto backups', hidden.length)
					: t('BACKUP_MGR_MORE_AUTOS', '{0} more auto backups', hidden.length);
				out.push(
					`<button type="button" class="bm-more-autos" data-run="${esc(it.name)}" aria-expanded="${open}">${ico('chev', 14)}${esc(label)} <span>${esc(
						hm(new Date(Math.min(...hidden.map(r => r.date))))
					)}–${esc(hm(new Date(Math.max(...hidden.map(r => r.date)))))}</span></button>`
				);
				if (open) {
					for (const r of hidden) {
						out.push(rowHtml(r, true));
					}
				}
			}
		}
		if (!items.length) {
			const empty = {
				all: t('BACKUP_MGR_EMPTY_ALL', 'No backups yet. Create one to save the current program; you can compare or restore it any time.'),
				manual: t('BACKUP_MGR_EMPTY_MANUAL', 'You have not created any backups yet.'),
				auto: t('BACKUP_MGR_EMPTY_AUTO', 'No auto backups yet.'),
			};
			out.push(`<div class="bm-empty">${esc(empty[S.filter])}</div>`);
		}
		const ae = document.activeElement;
		const list = $('#bmList', root);
		const keep =
			ae && list.contains(ae)
				? { name: ae.closest('.bm-row')?.dataset.name, run: ae.dataset.run, cls: [...ae.classList].find(c => c.startsWith('bm-') || c === 'ib'), a: ae.dataset.a }
				: null;
		list.innerHTML = out.join('');
		if (S.fresh) {
			list.querySelector(`.bm-row[data-name="${CSS.escape(S.fresh)}"]`)?.classList.add('fresh');
		}
		if (keep) {
			const target = keep.run
				? list.querySelector(`.bm-more-autos[data-run="${CSS.escape(keep.run)}"]`)
				: keep.name &&
				  list.querySelector(`.bm-row[data-name="${CSS.escape(keep.name)}"] ${keep.a ? `[data-a="${keep.a}"]` : keep.cls ? `.${keep.cls}` : '.bm-open'}`);
			target?.focus();
		}
		if (S.renaming) {
			const inp = list.querySelector(`.bm-row[data-name="${CSS.escape(S.renaming)}"] .bm-rename`);
			if (inp && document.activeElement !== inp) {
				inp.focus();
				inp.select();
			}
		}
	}

	function rowHtml(it, nested = false) {
		const name = title(it);
		const sel = S.sel.has(it.name);
		const picking = S.pick && S.pick.name === it.name;
		const openLabel = S.pick
			? t('BACKUP_MGR_OPEN_PICK', '{0}, {1}. Compare with the chosen backup', name, when(it))
			: t('BACKUP_MGR_OPEN_COMPARE', '{0}, {1}. Compare with the current program', name, when(it));
		const head =
			S.renaming === it.name
				? `<input class="bm-rename" value="${esc(it.kind === 'manual' ? it.name : '')}" aria-label="${esc(t('BACKUP_MGR_NEW_NAME', 'New name'))}" maxlength="100">`
				: `<button type="button" class="bm-open" aria-label="${esc(openLabel)}"><span class="bm-t">${esc(name)}</span><span class="bm-m">${esc(hm(it.date))} · ${esc(ago(it.date))}</span></button>`;
		const renameLabel = it.kind === 'manual' ? t('BACKUP_MGR_RENAME', 'Rename') : t('BACKUP_MGR_KEEP', 'Keep and name…');
		const btn = (a, icon, label, extra = '') =>
			`<button type="button" class="ib${extra}" data-a="${a}" title="${esc(label)}" aria-label="${esc(`${label}: ${name}`)}">${ico(icon)}</button>`;
		return `<div class="bm-row${sel ? ' sel' : ''}${nested ? ' nested' : ''}${picking ? ' picking' : ''}" data-name="${esc(it.name)}">
			<input type="checkbox" class="bm-cb"${sel ? ' checked' : ''} aria-label="${esc(t('BACKUP_SELECT_ITEM', 'Select {0}', `${name} ${when(it)}`))}">
			<span class="bm-k ${it.kind}" title="${esc(kindName(it.kind))}">${ico(it.kind)}</span>
			<div class="bm-main">${head}</div>
			<span class="bm-sum" title="${esc(t('BACKUP_MGR_SUM_TITLE', 'Compared with the current program'))}">${sumHtml(it.name)}</span>
			<div class="bm-acts" role="group" aria-label="${esc(t('BACKUP_MGR_ACTIONS', 'Actions for {0}', name))}">
				${btn('pick', 'compare', t('BACKUP_MGR_COMPARE_OTHER', 'Compare with another…'))}
				${btn('ren', it.kind === 'manual' ? 'pencil' : 'manual', renameLabel)}
				${btn('restore', 'restore', t('BACKUP_MGR_RESTORE_TITLE', 'Restore: replace the current program with this backup'))}
				${btn('del', 'trash', t('BACKUP_DELETE_BTN', 'Delete'), ' danger')}
			</div></div>`;
	}

	// ---------- 動作 ----------
	function compare(a, b) {
		// a、b 是清單項目或 'cur'；目前的程式放右邊，兩份備份時較舊的放左邊
		let [l, r] = [a, b];
		if (l === 'cur') {
			[l, r] = [r, l];
		}
		if (l !== 'cur' && r !== 'cur' && l.date > r.date) {
			[l, r] = [r, l];
		}
		const ref = x => (x === 'cur' ? { kind: 'current' } : { kind: 'backup', name: x.name });
		window.blockDiff?.open(ref(l), ref(r));
		// 比較分頁開在旁邊；關掉對話框，讓還原後的主編輯器看得到
		backupManager.closeModal();
	}

	function openRow(it) {
		if (S.pick) {
			const base = S.pick;
			S.pick = null;
			render();
			if (base.name !== it.name) {
				compare(base, it);
			}
			return;
		}
		compare(it, 'cur');
	}

	function askRestore(it) {
		const dlg = $('#bmRestore', root);
		$('#bmRestoreTitle', dlg).textContent = t('BACKUP_MGR_RESTORE_Q', 'Restore "{0}"?', `${title(it)} · ${when(it)}`);
		$('#bmRestoreBody', dlg).textContent = t(
			'BACKUP_MGR_RESTORE_BODY',
			'The current program is replaced by this backup. It is saved as an auto backup first, at the top of the list.'
		);
		dlg._item = it;
		dlg.showModal();
		$('[data-a="no"]', dlg).focus();
	}

	async function askDelete(list) {
		if (!list.length) {
			return;
		}
		if (list.length === 1) {
			const it = list[0];
			const ok = await showConfirmDialog({
				message: t('BACKUP_CONFIRM_DELETE', 'Are you sure you want to delete backup "{0}"?', `${title(it)} · ${when(it)}`),
				confirmLabel: t('BUTTON_DELETE', 'Delete'),
				destructive: true,
			});
			if (ok) {
				vscode.postMessage({ command: 'deleteBackup', name: it.name, confirmed: true });
			}
			return;
		}
		const preview = list
			.slice(0, 5)
			.map(it => `${title(it)} · ${when(it)}`)
			.join('\n');
		const ok = await showConfirmDialog({
			message: t('BACKUP_CONFIRM_DELETE_MULTIPLE', 'Delete the selected backups ({0})? This cannot be undone.', list.length),
			detail: preview + (list.length > 5 ? '\n…' : ''),
			confirmLabel: t('BACKUP_DELETE_MULTIPLE_BUTTON', 'Delete {0}', list.length),
			destructive: true,
		});
		if (ok) {
			vscode.postMessage({ command: 'deleteBackups', names: list.map(it => it.name), confirmed: true });
		}
	}

	function act(it, a) {
		if (!it) {
			return;
		}
		if (a === 'pv') {
			vscode.postMessage({ command: 'previewBackup', name: it.name });
		} else if (a === 'pick') {
			S.pick = it;
			render();
			$('#bmPick button', root).focus();
		} else if (a === 'ren') {
			S.renaming = it.name;
			render();
		} else if (a === 'restore') {
			askRestore(it);
		} else if (a === 'del') {
			void askDelete([it]);
		}
	}

	const validName = v => /^[^\\/:*?"<>|]+$/.test(v) && v !== '.' && v !== '..' && !/[.\s]$/.test(v);

	function finishRename(input, commit) {
		const it = byName(S.renaming);
		const value = input.value.trim();
		if (commit && it && value && value !== it.name) {
			if (!validName(value)) {
				input.setCustomValidity(t('BACKUP_ERROR_NAME_INVALID', 'The backup name contains invalid characters. Avoid \\ / : * ? " < > |'));
				input.reportValidity();
				return;
			}
			if (S.items.some(x => x !== it && x.name.toLowerCase() === value.toLowerCase())) {
				input.setCustomValidity(t('BACKUP_MGR_ERROR_NAME_EXISTS', 'A backup with this name already exists.'));
				input.reportValidity();
				return;
			}
			S.renamingKind = it.kind;
			vscode.postMessage({ command: 'renameBackup', name: it.name, newName: value });
		}
		S.renaming = null;
		render();
		if (it) {
			root.querySelector(`.bm-row[data-name="${CSS.escape(it.name)}"] .bm-open`)?.focus();
		}
	}

	function handleRenamed(message) {
		if (message.success) {
			const wasManual = S.renamingKind === 'manual';
			S.fresh = message.newName;
			const old = S.states.get(message.name);
			if (old) {
				S.states.set(message.newName, old);
				S.states.delete(message.name);
				S.sums.delete(message.name);
				S.sums.delete(message.newName);
			}
			if (S.sel.delete(message.name)) {
				S.sel.add(message.newName);
			}
			toast.show(
				wasManual ? t('BACKUP_MGR_RENAMED', 'Renamed to "{0}"', message.newName) : t('BACKUP_MGR_KEPT', 'Named "{0}". It now appears under Mine.', message.newName),
				'success'
			);
		} else {
			toast.show(
				message.exists ? t('BACKUP_MGR_ERROR_NAME_EXISTS', 'A backup with this name already exists.') : t('BACKUP_MGR_ERROR_RENAME', 'Could not rename the backup.'),
				'error'
			);
		}
		backupManager.refreshBackupList();
	}

	// ---------- 右鍵選單 ----------
	function openMenu(it, opener, x, y) {
		const menu = $('#bmMenu', root);
		S.menuFor = it;
		const entries = [
			['eye', t('BACKUP_PREVIEW_BTN', 'Preview'), 'pv'],
			['compare', t('BACKUP_MGR_COMPARE_OTHER', 'Compare with another…'), 'pick'],
			it.kind === 'manual' ? ['pencil', t('BACKUP_MGR_RENAME', 'Rename'), 'ren'] : ['manual', t('BACKUP_MGR_KEEP', 'Keep and name…'), 'ren'],
			['restore', t('BACKUP_MGR_RESTORE', 'Restore…'), 'restore'],
			['trash', t('BACKUP_DELETE_BTN', 'Delete'), 'del'],
		];
		menu.innerHTML = entries
			.map(([k, label, a]) => `<button type="button" role="menuitem" data-a="${a}" class="${a === 'del' ? 'danger' : ''}" tabindex="-1">${ico(k, 15)}${esc(label)}</button>`)
			.join('');
		menu.showPopover();
		const w = menu.offsetWidth;
		const h = menu.offsetHeight;
		menu.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`;
		menu.style.top = `${y + h + 8 < innerHeight ? y : Math.max(8, y - h)}px`;
		menu._opener = opener;
		menu.querySelector('button').focus();
	}

	// ---------- 事件 ----------
	function bind(el) {
		const list = $('#bmList', el);
		const menu = $('#bmMenu', el);
		list.addEventListener('click', e => {
			const more = e.target.closest('.bm-more-autos');
			if (more) {
				const name = more.dataset.run;
				if (S.open.has(name)) {
					S.open.delete(name);
				} else {
					S.open.add(name);
				}
				render();
				return;
			}
			const row = e.target.closest('.bm-row');
			if (!row) {
				return;
			}
			const it = byName(row.dataset.name);
			if (e.target.matches('.bm-cb')) {
				if (e.target.checked) {
					S.sel.add(it.name);
				} else {
					S.sel.delete(it.name);
				}
				render();
				return;
			}
			const ib = e.target.closest('.ib');
			if (ib) {
				act(it, ib.dataset.a);
				return;
			}
			if (e.target.closest('.bm-open')) {
				openRow(it);
			}
		});
		list.addEventListener('contextmenu', e => {
			const row = e.target.closest('.bm-row');
			if (!row || e.target.matches('.bm-rename')) {
				return;
			}
			e.preventDefault();
			openMenu(byName(row.dataset.name), row.querySelector('.bm-open') || row, e.clientX, e.clientY);
		});
		list.addEventListener('keydown', e => {
			if (e.target.matches('.bm-rename')) {
				e.target.setCustomValidity('');
				if (e.key === 'Enter' || e.key === 'Escape') {
					e.preventDefault();
					e.stopPropagation();
					finishRename(e.target, e.key === 'Enter');
				}
				return;
			}
			const rows = [...list.querySelectorAll('.bm-open, .bm-more-autos')];
			const i = rows.indexOf(document.activeElement);
			if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && i >= 0) {
				e.preventDefault();
				rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
				return;
			}
			const row = e.target.closest('.bm-row');
			if (!row || !e.target.matches('.bm-open')) {
				return;
			}
			const it = byName(row.dataset.name);
			if (e.key === ' ') {
				e.preventDefault();
				if (S.sel.has(it.name)) {
					S.sel.delete(it.name);
				} else {
					S.sel.add(it.name);
				}
				render();
			} else if (e.key === 'Delete') {
				e.preventDefault();
				void askDelete([it]);
			} else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
				e.preventDefault();
				const r = e.target.getBoundingClientRect();
				openMenu(it, e.target, r.left + 24, r.bottom);
			}
		});
		list.addEventListener('focusout', e => {
			if (e.target.matches('.bm-rename') && S.renaming && !e.target.validationMessage) {
				finishRename(e.target, false);
			}
		});
		menu.addEventListener('keydown', e => {
			const items = [...menu.querySelectorAll('button')];
			const i = items.indexOf(document.activeElement);
			const go = j => items[(j + items.length) % items.length].focus();
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				go(i + 1);
			} else if (e.key === 'ArrowUp') {
				e.preventDefault();
				go(i - 1);
			} else if (e.key === 'Home') {
				e.preventDefault();
				go(0);
			} else if (e.key === 'End') {
				e.preventDefault();
				go(items.length - 1);
			} else if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				menu.hidePopover();
				menu._opener?.focus();
			} else if (e.key === 'Tab') {
				menu.hidePopover();
			}
		});
		menu.addEventListener('click', e => {
			const b = e.target.closest('button');
			if (!b) {
				return;
			}
			menu.hidePopover();
			act(S.menuFor, b.dataset.a);
		});
		$('#bmRestore', el).addEventListener('click', e => {
			const dlg = $('#bmRestore', el);
			const b = e.target.closest('button');
			if (!b) {
				return;
			}
			dlg.close();
			const it = dlg._item;
			if (b.dataset.a === 'cmp') {
				compare(it, 'cur');
			} else if (b.dataset.a === 'ok') {
				vscode.postMessage({ command: 'restoreBackup', name: it.name, confirmed: true });
			}
		});

		const form = $('#bmNew', el);
		$('#bmTips', el).addEventListener('click', e => window.guidedTour?.maybeStartBackupTour?.({ force: true, returnFocus: e.currentTarget }));
		$('#bmCreate', el).addEventListener('click', () => {
			form.hidden = false;
			const input = $('#bmName', el);
			input.value = t('BACKUP_MGR_DEFAULT_NAME', 'Backup {0}', `${md(new Date())} ${hm(new Date())}`).replace(/[\\/:*?"<>|]/g, '-');
			$('#bmErr', el).hidden = true;
			input.focus();
			input.select();
		});
		form.addEventListener('submit', async e => {
			e.preventDefault();
			const value = $('#bmName', el).value.trim();
			const err = $('#bmErr', el);
			err.hidden = true;
			let problem = '';
			if (!value) {
				problem = t('BACKUP_ERROR_NAME_REQUIRED', 'Enter a backup name');
			} else if (!validName(value)) {
				problem = t('BACKUP_ERROR_NAME_INVALID', 'The backup name contains invalid characters. Avoid \\ / : * ? " < > |');
			} else if (S.items.some(x => x.name.toLowerCase() === value.toLowerCase())) {
				problem = t('BACKUP_MGR_ERROR_NAME_EXISTS', 'A backup with this name already exists.');
			}
			if (problem) {
				err.textContent = problem;
				err.hidden = false;
				$('#bmName', el).focus();
				return;
			}
			try {
				const boardSelect = document.getElementById('boardSelect');
				const result = await workspaceBackup.request(
					appendTxtVirtualControlsPayload(
						{ command: 'createBackup', name: value, state: currentState(), board: boardSelect.value, theme: currentTheme },
						boardSelect.value
					)
				);
				if (!result.success) {
					err.textContent = result.error;
					err.hidden = false;
					return;
				}
				S.fresh = value;
				if (S.filter === 'auto') {
					S.filter = 'all';
				}
				form.hidden = true;
				toast.show(t('BACKUP_MGR_CREATED', 'Created "{0}"', value), 'success');
				$('#bmCreate', el).focus();
			} catch (error) {
				err.textContent = t('BACKUP_ERROR_CREATE_FAILED', 'Failed to create backup: {0}', error.message);
				err.hidden = false;
			}
		});
		const cancelNew = () => {
			form.hidden = true;
			$('#bmErr', el).hidden = true;
			$('#bmCreate', el).focus();
		};
		$('#bmNewCancel', el).addEventListener('click', cancelNew);
		form.addEventListener('keydown', e => {
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				cancelNew();
			}
		});
		$('#bmAuto', el).addEventListener('change', e => {
			const saved = $('#bmAutoSaved', el);
			const off = e.target.value === 'off';
			if (off) {
				S.autoEnabled = false;
				vscode.postMessage({ command: 'updateAutoBackupSettings', enabled: false });
			} else {
				S.autoEnabled = true;
				S.interval = Number(e.target.value);
				vscode.postMessage({ command: 'updateAutoBackupSettings', interval: S.interval, enabled: true });
			}
			backupManager.updateAutoBackupUI(S.interval, S.autoEnabled);
			saved.textContent = off ? t('BACKUP_MGR_AUTO_TURNED_OFF', 'Auto backup is off') : t('BACKUP_MGR_AUTO_SAVED', 'Saved');
			saved.classList.add('on');
			clearTimeout(saved._timer);
			saved._timer = setTimeout(() => saved.classList.remove('on'), 2500);
		});
		$('#bmFilter', el).addEventListener('click', e => {
			const b = e.target.closest('button');
			if (b) {
				S.filter = FILTERS.includes(b.dataset.f) ? b.dataset.f : 'all';
				saveView();
				requestStates();
				render();
			}
		});
		$('#bmSort', el).addEventListener('change', e => {
			S.sort = SORTS.includes(e.target.value) ? e.target.value : 'new';
			saveView();
			requestStates();
			render();
		});
		$('#bmAll', el).addEventListener('change', e => {
			for (const it of shown()) {
				if (e.target.checked) {
					S.sel.add(it.name);
				} else {
					S.sel.delete(it.name);
				}
			}
			render();
		});
		$('#bmClear', el).addEventListener('click', () => {
			S.sel.clear();
			render();
			$('#bmAll', el).focus();
		});
		$('#bmCmpSel', el).addEventListener('click', () => {
			const [a, b] = [...S.sel].map(byName).filter(Boolean);
			if (a && b) {
				compare(a, b);
			}
		});
		$('#bmDelSel', el).addEventListener('click', () => void askDelete([...S.sel].map(byName).filter(Boolean)));
		$('#bmPick button', el).addEventListener('click', () => {
			S.pick = null;
			render();
		});
	}

	// ---------- 對外 ----------
	/** 收到備份清單。新版開啟時回傳 true（舊版不用再畫） */
	function handleList(message) {
		const modal = document.getElementById('backupModal');
		const oldBody = modal && modal.querySelector('.modal-body');
		const enabled = Boolean(message && message.blockDiffEnabled) && Boolean(core) && Boolean(window.blockDiff);
		// 每次更新清單都重新讀：設定關閉時擴充套件不會回覆，留著等回覆會擋住之後的讀取
		S.pendingStates.clear();
		if (!enabled) {
			if (root) {
				root.hidden = true;
			}
			if (oldBody) {
				oldBody.style.display = '';
			}
			S.active = false;
			return false;
		}
		root = root || build();
		if (!root) {
			return false;
		}
		window.sbTooltip?.attach(root);
		if (!S.active) {
			updateTexts();
		}
		S.active = true;
		root.hidden = false;
		if (oldBody) {
			oldBody.style.display = 'none';
		}
		if (typeof message.autoBackupEnabled === 'boolean') {
			S.autoEnabled = message.autoBackupEnabled;
			fillAuto();
		}
		const backups = Array.isArray(message.backups) ? message.backups : [];
		S.items = backups
			.filter(b => b && typeof b.name === 'string')
			.map(b => ({ name: b.name, date: new Date(b.date), kind: kindOf(b.name) }))
			.sort((a, b) => b.date - a.date);
		const names = new Set(S.items.map(i => i.name));
		S.sel = new Set([...S.sel].filter(n => names.has(n)));
		if (S.pick && !names.has(S.pick.name)) {
			S.pick = null;
		}
		for (const name of [...S.states.keys()]) {
			// 讀不到的備份每次更新清單都再試一次
			if (!names.has(name) || S.states.get(name).error) {
				S.states.delete(name);
				S.sums.delete(name);
			}
		}
		stopSums();
		if (isShown()) {
			takeCurrent();
		}
		requestStates();
		render();
		void runSums();
		// 第一次打開新版備份管理時自動顯示說明卡片（清單畫好、對話框開著才開始）
		setTimeout(() => window.guidedTour?.maybeStartBackupTour?.(), 300);
		if (S.fresh) {
			setTimeout(() => {
				S.fresh = null;
				root.querySelector('.bm-row.fresh')?.classList.remove('fresh');
			}, 4000);
		}
		return true;
	}

	function setAuto(interval, enabled) {
		if (Number.isFinite(interval) && interval >= 1) {
			S.interval = interval;
		}
		if (typeof enabled === 'boolean') {
			S.autoEnabled = enabled;
		}
		if (root) {
			fillAuto();
		}
	}

	window.addEventListener('message', event => {
		const message = event.data || {};
		if (!S.active) {
			// 主程式的監聽要等工具箱載入才註冊，第一份清單常常更早到；漏掉的話第一次打開會先閃出舊版畫面
			if (message.command === 'backupListResponse') {
				handleList(message);
			}
			return;
		}
		if (message.command === 'backupStatesResponse') {
			handleStates(message);
		} else if (message.command === 'backupRenamed') {
			handleRenamed(message);
		}
	});
	window.addEventListener('languageChanged', () => {
		updateTexts();
		render();
	});

	// 程式一變（自己改、整份還原、重新載入），每列的差異數就重算；連續變動時等停下來再算。
	// 對話框關著時每次編輯都會走到這裡，不能做任何比較。
	let sumTimer = null;
	function workspaceChanged() {
		clearTimeout(sumTimer);
		if (!isShown()) {
			dropSums();
			return;
		}
		stopSums();
		sumTimer = setTimeout(() => {
			if (!isShown()) {
				dropSums();
			} else if (S.states.size) {
				stopSums();
				takeCurrent();
				updateSums();
				void runSums();
			}
		}, 300);
	}
	const watched = new WeakSet();
	function watch(ws) {
		if (ws && !watched.has(ws) && typeof ws.addChangeListener === 'function') {
			watched.add(ws);
			ws.addChangeListener(e => {
				if (!e.isUiEvent) {
					workspaceChanged();
				}
			});
		}
	}
	window.addEventListener('blocklyWorkspaceCreated', e => {
		watch(e.detail && e.detail.workspace);
		// 重建時內容是關掉事件載入的，要自己通知
		workspaceChanged();
	});
	watch(typeof window.getBlocklyWorkspace === 'function' ? window.getBlocklyWorkspace() : null);

	window.backupManagerV2 = Object.freeze({ handleList, setAuto, workspaceChanged, isActive: () => S.active });
})();
