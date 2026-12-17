/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 編輯器內的互動式新手導覽：依序把要按的按鈕或區域圈起來，旁邊顯示說明卡片。
 * - 每一步都停下來讓使用者自己操作被圈起來的地方；做完會自動進到下一步，也可以按「下一步」。
 * - 遮罩只是視覺提示，不擋點擊；拖曳積木時暫時收起遮罩，下拉選單或積木清單打開時一起圈進來。
 * - 第一次打開編輯器時自動跑一次；看過（完成、略過或按 Esc）就記在這個 webview 的 localStorage。
 * - 工具列的「?」按鈕可隨時重看。
 * - 只在 WebView 內運作，不新增 Extension Host 訊息；樣式在 blocklyEdit.css 的 .guided-tour-*。
 */
(function () {
	'use strict';

	const SEEN_KEY = 'singularBlockly.guidedTour.seen.v1';
	// 第一次打開 CyberBrick 連線設定（齒輪）時的說明卡片，和主導覽分開記錄。
	const CYBERBRICK_SEEN_KEY = 'singularBlockly.cyberbrickConnectionTour.seen.v1';
	// 已配對板子改名（Ray 2026-12-17 要求補卡片）：看過連線說明的人下次打開設定時只補這一張。
	const CYBERBRICK_RENAME_SEEN_KEY = 'singularBlockly.cyberbrickRenameTip.seen.v1';
	// 第一次打開新版備份管理時的說明卡片。
	const BACKUP_SEEN_KEY = 'singularBlockly.backupManagerTour.seen.v1';
	// 第一次打開積木比較頁時的說明卡片。
	const COMPARE_SEEN_KEY = 'singularBlockly.compareTour.seen.v1';
	const AUTO_START_DELAY_MS = 1200;
	const AUTO_START_MAX_TRIES = 20;
	const TRACK_INTERVAL_MS = 250;
	const ADVANCE_DELAY_MS = 700;

	/**
	 * 卡片上的「第幾步 / 共幾步」。
	 * 會算進去的步驟：現在就看得到的，以及還在後面、標了 countAhead 的（要等使用者先做完前面的步驟才會出現）。
	 * 這樣總步數在導覽途中不會因為按鈕剛出現而變多。
	 */
	function tourProgress(steps, index, isAvailable) {
		const counted = (step, i) => isAvailable(step) || (i > index && !!step.countAhead);
		let total = 0;
		let before = 0;
		steps.forEach((step, i) => {
			if (i === index || counted(step, i)) {
				total += 1;
				if (i < index) before += 1;
			}
		});
		return { current: before + 1, total: Math.max(total, 1) };
	}

	function msg(key, fallback) {
		return window.languageManager?.getMessage(key, fallback) || fallback;
	}

	function hasSeenTour(key = SEEN_KEY) {
		try {
			return window.localStorage.getItem(key) === '1';
		} catch {
			// 無法讀取時當成看過，避免每次都自動跳出。
			return true;
		}
	}

	// key 可以是陣列：一次走完的導覽同時把其中各張「新功能卡片」也記成看過。
	function markTourSeen(key = SEEN_KEY) {
		try {
			for (const item of [].concat(key)) {
				window.localStorage.setItem(item, '1');
			}
		} catch {
			// 寫不進去也不影響使用。
		}
	}

	function isVisible(el) {
		if (!el) return false;
		const rect = el.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return false;
		const style = window.getComputedStyle(el);
		return style.visibility !== 'hidden' && style.display !== 'none';
	}

	function getWorkspace() {
		return window.Blockly?.getMainWorkspace?.() || null;
	}

	// 各平台的主程式積木（Arduino 的 setup/loop、MicroPython 的 main）。
	const MAIN_BLOCK_TYPES = ['arduino_setup_loop', 'micropython_main'];

	function mainBlock() {
		const workspace = getWorkspace();
		return (
			workspace?.getTopBlocks(false).find((b) => MAIN_BLOCK_TYPES.includes(b.type) && isVisible(b.getSvgRoot?.())) || null
		);
	}

	function mainWorkspaceTarget() {
		// 空白工作區沒有主程式積木可圈，這一步就略過。
		return mainBlock()?.getSvgRoot() || null;
	}

	function visibleFlyout() {
		return [...document.querySelectorAll('.blocklyFlyout')].find(isVisible) || null;
	}

	function currentBoardText() {
		return document.getElementById('boardSelect')?.value || '';
	}

	function blockCount() {
		return getWorkspace()?.getAllBlocks(false).length || 0;
	}

	function mainBlockChildCount() {
		return mainBlock()?.getDescendants(false).length || 0;
	}

	/**
	 * 導覽步驟。
	 * target：要圈起來的元素；找不到或看不見的步驟會略過。
	 * extra：使用者操作時要一起圈進來的元素（積木清單）。開發板與語言的原生選單在 top layer，不必圈。
	 * snapshot／done：記下開始時的狀態，之後狀態改變就代表使用者做完了。
	 */
	function buildSteps() {
		return [
			{
				key: 'LANGUAGE',
				fallbackTitle: 'Choose your language',
				target: () => document.getElementById('languageSelect'),
				events: ['languageChanged'],
			},
			{
				key: 'BOARD',
				fallbackTitle: 'Choose your board',
				target: () => document.querySelector('.board-select'),
				snapshot: currentBoardText,
				done: (before) => currentBoardText() !== before,
			},
			{
				key: 'TOOLBOX',
				fallbackTitle: 'Get blocks from the toolbox',
				target: () => document.querySelector('.blocklyToolbox, .blocklyToolboxDiv'),
				extra: () => [visibleFlyout()],
				snapshot: blockCount,
				done: (before) => blockCount() > before,
			},
			{
				key: 'WORKSPACE',
				fallbackTitle: 'Snap blocks together',
				target: mainWorkspaceTarget,
				// 選好開發板前還沒有主積木；先算進總步數，選板子後才不會從「2 / 6」跳成「3 / 7」。
				countAhead: true,
				padding: 10,
				snapshot: mainBlockChildCount,
				done: (before) => mainBlockChildCount() > before,
			},
			{
				// 上傳前先提醒接上硬體；沒有可圈的元素，卡片放在畫面中間。
				key: 'CONNECT',
				fallbackTitle: 'Connect your board',
				target: null,
				when: () => isVisible(document.getElementById('uploadButton')),
				countAhead: true,
				manual: true,
			},
			{
				key: 'UPLOAD',
				fallbackTitle: 'Upload to your board',
				target: () => document.getElementById('uploadButton'),
				countAhead: true,
			},
			{
				key: 'THEME',
				fallbackTitle: 'Light or dark',
				target: () => document.getElementById('themeToggle'),
				snapshot: () => document.body.className,
				done: (before) => document.body.className !== before,
			},
		];
	}

	const FALLBACK_BODIES = {
		LANGUAGE: 'Click the globe to pick a language you can read. Blocks and labels switch right away.',
		BOARD: 'Pick the board you have, such as Arduino Uno, ESP32, or CyberBrick. The toolbox then shows the blocks that board can use.',
		TOOLBOX: 'Click a category to open its blocks, then drag a block onto the workspace.',
		WORKSPACE: 'Attach blocks to this main block. The code is written to your project file as you work.',
		CONNECT: 'Plug your board into this computer with a USB cable before you upload. A paired CyberBrick can also upload over Wi-Fi. Click Next when it is connected.',
		UPLOAD: 'Click here to build and upload your program. The first upload may take a few minutes while tools are prepared.',
		THEME: 'Switch the editor between light and dark here. To see this tour again, click the ? button in the toolbar.',
	};

	/**
	 * CyberBrick 連線設定的說明步驟，卡片放在設定對話框裡（top layer），才不會被對話框蓋住。
	 * 沒有已配對的板子時對話框直接是新增表單，走 USB → Wi-Fi → 設定；已有板子時先介紹清單和「＋ 新增」。
	 */
	function buildCyberBrickSteps() {
		const byId = (id) => document.getElementById(id);
		// 表單是「標籤＋欄位」兩兩排列的 grid，圈的時候把標籤一起圈進來。
		const field = (id) => byId(id)?.closest('.cyberbrick-wifi-ssid-field, .cyberbrick-password-field, .cyberbrick-upload-inline-field') || byId(id);
		const label = (id) => document.querySelector(`label[for="${id}"]`);
		return [
			{
				key: 'CYBERBRICK_PAIRED',
				fallbackTitle: 'Your CyberBricks',
				target: () => byId('cyberbrickPairedDevicesList'),
				manual: true,
			},
			buildCyberBrickRenameStep(),
			{
				key: 'CYBERBRICK_ADD',
				fallbackTitle: 'Add another CyberBrick',
				target: () => byId('cyberbrickProvisioningToggle'),
				// 按下「＋」就換到新增表單，自動接著介紹表單。
				done: () => byId('cyberbrickProvisioningToggle')?.getAttribute('aria-expanded') === 'true',
			},
			{
				key: 'CYBERBRICK_USB',
				fallbackTitle: 'Plug in with USB',
				target: () => field('cyberbrickUsbPortSelect'),
				extra: () => [label('cyberbrickUsbPortSelect')],
				snapshot: () => byId('cyberbrickUsbPortSelect')?.value || '',
				done: (before) => (byId('cyberbrickUsbPortSelect')?.value || '') !== before && !!byId('cyberbrickUsbPortSelect')?.value,
			},
			{
				key: 'CYBERBRICK_WIFI',
				fallbackTitle: 'Choose Wi-Fi',
				target: () => field('cyberbrickWifiSsidSelect'),
				extra: () => [label('cyberbrickWifiSsidSelect'), field('cyberbrickWifiPasswordInput'), label('cyberbrickWifiPasswordInput')],
				manual: true,
			},
			{
				key: 'CYBERBRICK_SETUP',
				fallbackTitle: 'Set up once, then use Wi-Fi',
				target: () => byId('cyberbrickProvisionButton'),
				manual: true,
				// 按鈕在對話框底部，卡片放上面才不會蓋到視窗底部的通知。
				above: true,
			},
		];
	}

	/** 圈第一台板子名稱旁的鉛筆按鈕；沒有已配對的板子時自動略過。 */
	function buildCyberBrickRenameStep() {
		return {
			key: 'CYBERBRICK_RENAME',
			fallbackTitle: 'Rename a CyberBrick',
			target: () => document.querySelector('#cyberbrickPairedDevicesList .cyberbrick-rename-btn'),
			// 圈名稱和鉛筆，讓人看出是改哪一個名字。
			extra: () => [document.querySelector('#cyberbrickPairedDevicesList .cyberbrick-paired-device-title')],
			manual: true,
		};
	}

	const CYBERBRICK_FALLBACK_BODIES = {
		CYBERBRICK_RENAME:
			'Click the pencil to give a CyberBrick your own name. The new name is only saved on this computer, so no USB cable is needed.',
		CYBERBRICK_PAIRED:
			'These are the CyberBricks you have set up. A board plugged in by USB gets your program over USB. Otherwise the Wi-Fi upload target gets it over Wi-Fi. Click Use for Wi-Fi upload to change the target.',
		CYBERBRICK_ADD: 'To use another CyberBrick, click here and set it up once with a USB cable.',
		CYBERBRICK_USB: 'Plug the CyberBrick into this computer with a USB cable. When it is found, its port is chosen here for you.',
		CYBERBRICK_WIFI: 'Pick the Wi-Fi network this computer uses and type its password. The CyberBrick remembers each network you set up.',
		CYBERBRICK_SETUP:
			'Click here and keep the USB cable plugged in until it finishes. After that you can unplug it and upload over Wi-Fi. If the CyberBrick gets a new address, Singular Blockly finds it again.',
	};

	/**
	 * 新版備份管理的說明步驟，卡片放在備份管理對話框裡（top layer）。
	 * 清單是空的時，跟列有關的步驟會自動略過，只介紹篩選與建立備份。
	 */
	function buildBackupSteps() {
		const firstRow = () => document.querySelector('#backupManagerV2 #bmList .bm-row[data-name]');
		return [
			{
				key: 'BACKUP_ROW',
				fallbackTitle: 'Compare with a backup',
				target: firstRow,
				// 列和上面的日期標題貼得很近，圈小一點才不會蓋到標題。
				padding: 3,
				manual: true,
			},
			{
				// 動作按鈕平常只在滑過時出現；這一步先讓第一列的按鈕顯示出來。
				key: 'BACKUP_ACTIONS',
				fallbackTitle: 'More actions',
				target: () => firstRow()?.querySelector('.bm-acts'),
				available: () => isVisible(firstRow()),
				enter: () => firstRow()?.classList.add('tour-show'),
				leave: () => document.querySelectorAll('#backupManagerV2 .bm-row.tour-show').forEach((row) => row.classList.remove('tour-show')),
				manual: true,
			},
			{
				key: 'BACKUP_SELECT',
				fallbackTitle: 'Select backups',
				target: () => firstRow()?.querySelector('.bm-cb'),
				extra: () => [document.getElementById('bmAll')],
				// 圈起來的是很窄的一欄勾選框，卡片靠左對齊，才不會偏到對話框外面。
				alignStart: true,
				manual: true,
			},
			{
				key: 'BACKUP_SORT',
				fallbackTitle: 'Filter and sort',
				target: () => document.getElementById('bmFilter'),
				extra: () => [document.querySelector('#backupManagerV2 .bm-sort')],
				manual: true,
			},
			{
				key: 'BACKUP_CREATE',
				fallbackTitle: 'Back up your work',
				target: () => document.getElementById('bmCreate'),
				extra: () => [document.querySelector('#backupManagerV2 .bm-auto')],
				manual: true,
			},
		];
	}

	const BACKUP_FALLBACK_BODIES = {
		BACKUP_ROW:
			'Each row is a backup. The numbers on the right show how many blocks were added, changed, removed, or moved compared with your current program. Click a row to compare them block by block.',
		BACKUP_ACTIONS:
			'Point at a row to show these buttons: compare with another backup, rename, restore the whole backup, or delete it. Right-click a row, or press Shift+F10, for the same menu with Preview.',
		BACKUP_SELECT: 'Check two backups to compare them with each other, or check several to delete them at once.',
		BACKUP_SORT:
			'Show only your own or automatic backups, and sort by time or name. Numbers in names stay in order, such as lesson 01, 02, 10.',
		BACKUP_CREATE:
			'Click here to save a backup with a name. Automatic backups are made on the schedule chosen here; choose Off to stop them. To see these tips again, click the ? button.',
	};

	/**
	 * 積木比較頁的說明步驟。只能看、不能還原時（兩邊都是備份或目前的程式在左邊），還原那一步自動略過。
	 */
	function buildCompareSteps() {
		const byId = (id) => document.getElementById(id);
		const firstMark = () => [...document.querySelectorAll('.bd-badges .bd-badge')].find(isVisible) || null;
		return [
			{
				key: 'COMPARE_VERSIONS',
				fallbackTitle: 'Choose two programs',
				target: () => byId('bdVersions'),
				manual: true,
			},
			{
				key: 'COMPARE_MARKS',
				fallbackTitle: 'See what changed',
				target: firstMark,
				padding: 4,
				manual: true,
			},
			{
				key: 'COMPARE_NAV',
				fallbackTitle: 'Go through the changes',
				target: () => byId('bdPrev'),
				extra: () => [byId('bdPos'), byId('bdNext')],
				manual: true,
			},
			{
				key: 'COMPARE_RESTORE',
				fallbackTitle: 'Restore only what you need',
				target: () => byId('bdStageAll'),
				extra: () => [byId('bdRestoreSel')],
				manual: true,
			},
			{
				// 只有 TXT 程式才有這個按鈕，其他開發板自動略過這一步
				key: 'COMPARE_TXT',
				fallbackTitle: 'Compare the virtual buttons',
				target: () => byId('bdTxtView'),
				manual: true,
			},
			{
				key: 'COMPARE_VIEW',
				fallbackTitle: 'Change the view',
				target: () => byId('bdMarks'),
				extra: () => [byId('bdLayout')],
				manual: true,
			},
		];
	}

	const COMPARE_FALLBACK_BODIES = {
		COMPARE_VERSIONS:
			'Pick the two programs to compare: the older one on the left and the newer one on the right. The arrows between them swap the sides.',
		COMPARE_MARKS:
			'Marks next to blocks show what changed: + added, ~ changed, − removed, and ↔ moved. A changed block also shows its old value. Point at a mark for details, and click it to select that change.',
		COMPARE_NAV: 'Jump to the previous or next change here, or press Shift+F7 and F7.',
		COMPARE_RESTORE:
			'When the current program is on the right, click a mark, then the restore arrow next to it to mark that change, or use Mark all to apply. Nothing changes until you click Apply, and the current program is backed up first.',
		COMPARE_TXT:
			'Show the TXT virtual buttons of both programs. Marks show which buttons were added, changed, or removed; click a mark to apply that button together with your blocks. Click again to go back to the blocks.',
		COMPARE_VIEW:
			'Turn off the highlighting to see the plain program, or show the two programs side by side. To see these tips again, click the ? button.',
	};

	let active = null;

	function unionRect(elements, pad) {
		let top = Infinity;
		let left = Infinity;
		let right = -Infinity;
		let bottom = -Infinity;
		for (const el of elements) {
			if (!isVisible(el)) continue;
			const r = el.getBoundingClientRect();
			top = Math.min(top, r.top);
			left = Math.min(left, r.left);
			right = Math.max(right, r.right);
			bottom = Math.max(bottom, r.bottom);
		}
		if (top === Infinity) return null;
		return { top: top - pad, left: left - pad, right: right + pad, bottom: bottom + pad, width: right - left + pad * 2, height: bottom - top + pad * 2 };
	}

	function placeCard(card, rect, preferAbove = false, alignStart = false) {
		const margin = 12;
		const edge = 16;
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const cw = card.offsetWidth;
		const ch = card.offsetHeight;
		let top;
		let left;
		if (!rect) {
			top = (vh - ch) / 2;
			left = (vw - cw) / 2;
		} else if (preferAbove && rect.top - margin - ch >= edge) {
			top = rect.top - margin - ch;
			left = rect.right - cw;
		} else if (rect.bottom + margin + ch <= vh - edge) {
			top = rect.bottom + margin;
			left = alignStart ? rect.left : rect.left + rect.width / 2 - cw / 2;
		} else if (rect.right + margin + cw <= vw - edge) {
			top = rect.top;
			left = rect.right + margin;
		} else if (rect.left - margin - cw >= edge) {
			top = rect.top;
			left = rect.left - margin - cw;
		} else if (rect.top - margin - ch >= edge) {
			top = rect.top - margin - ch;
			left = rect.left + rect.width / 2 - cw / 2;
		} else {
			top = vh - ch - edge;
			left = vw - cw - edge;
		}
		card.style.top = `${Math.max(edge, Math.min(top, vh - ch - edge))}px`;
		card.style.left = `${Math.max(edge, Math.min(left, vw - cw - edge))}px`;
	}

	function start(options = {}) {
		stop({ markSeen: false });

		// 語言與主題在可收合的工具列裡；導覽期間先展開，結束後還原。CyberBrick 說明在對話框裡，不動工具列。
		const secondary = options.container || options.compact ? null : document.getElementById('toolbarSecondaryActions');
		const wasCollapsed = !!secondary?.hidden;
		const setExpanded = (expanded) => {
			if (typeof window.setToolbarActionsExpanded === 'function') {
				window.setToolbarActionsExpanded(expanded);
			} else if (secondary) {
				secondary.hidden = !expanded;
			}
		};
		if (wasCollapsed) setExpanded(true);

		// 每一步是否可用要在走到那一步時才判斷：例如先選好開發板，主程式積木和上傳按鈕才會出現。
		const steps = options.steps || buildSteps();
		const bodies = options.bodies || FALLBACK_BODIES;
		const seenKey = options.seenKey || SEEN_KEY;
		const isAvailable = (step) => (step.available ? step.available() : step.target ? isVisible(step.target()) : step.when ? step.when() : true);
		const availableIndexes = () => steps.map((step, i) => (isAvailable(step) ? i : -1)).filter((i) => i >= 0);

		const layer = document.createElement('div');
		layer.className = 'guided-tour-layer';
		layer.id = 'guidedTour';
		const spot = document.createElement('div');
		spot.className = 'guided-tour-spotlight';
		spot.setAttribute('aria-hidden', 'true');
		const card = document.createElement('div');
		card.className = 'guided-tour-card';
		card.setAttribute('role', 'dialog');
		card.setAttribute('aria-modal', 'false');
		card.setAttribute('aria-labelledby', 'guidedTourTitle');
		card.setAttribute('aria-describedby', 'guidedTourBody');
		card.innerHTML = `
			<div class="guided-tour-progress"></div>
			<h2 class="guided-tour-title" id="guidedTourTitle"></h2>
			<p class="guided-tour-body" id="guidedTourBody"></p>
			<p class="guided-tour-hint" aria-live="polite"></p>
			<div class="guided-tour-actions">
				<button type="button" class="guided-tour-skip"></button>
				<span class="guided-tour-spacer"></span>
				<button type="button" class="guided-tour-back"></button>
				<button type="button" class="guided-tour-next"></button>
			</div>`;
		layer.append(spot, card);
		(options.container || document.body).appendChild(layer);

		const progress = card.querySelector('.guided-tour-progress');
		const title = card.querySelector('.guided-tour-title');
		const body = card.querySelector('.guided-tour-body');
		const hint = card.querySelector('.guided-tour-hint');
		const skip = card.querySelector('.guided-tour-skip');
		const back = card.querySelector('.guided-tour-back');
		const next = card.querySelector('.guided-tour-next');
		let index = 0;
		let baseline;
		let doneStep = false;
		let advanceTimer = null;

		function position() {
			const step = steps[index];
			const pad = step.padding ?? 6;
			const elements = [step.target ? step.target() : null, ...(step.extra ? step.extra() : [])];
			const rect = unionRect(elements, pad);
			if (rect) {
				spot.hidden = false;
				spot.style.top = `${rect.top}px`;
				spot.style.left = `${rect.left}px`;
				spot.style.width = `${rect.width}px`;
				spot.style.height = `${rect.height}px`;
			} else {
				// 沒有要圈的元素：遮罩縮成畫面中央的一點，整個畫面一起變暗。
				spot.hidden = true;
				spot.style.top = '50%';
				spot.style.left = '50%';
				spot.style.width = '0px';
				spot.style.height = '0px';
			}
			placeCard(card, rect, !!step.above, !!step.alignStart);
		}

		function renderText() {
			const step = steps[index];
			const last = isLast();
			const { current, total } = tourProgress(steps, index, isAvailable);
			progress.textContent = `${current} / ${total}`;
			// 只有一張卡片時不顯示「1 / 1」
			progress.hidden = steps.length <= 1;
			title.textContent = msg(`GUIDED_TOUR_${step.key}_TITLE`, step.fallbackTitle);
			body.textContent = msg(`GUIDED_TOUR_${step.key}_BODY`, bodies[step.key]).replace('{0}', step.bodyArg || '');
			hint.hidden = !!step.manual;
			hint.textContent = doneStep
				? msg('GUIDED_TOUR_STEP_DONE', 'Nice work!')
				: msg('GUIDED_TOUR_TRY_IT', 'Try it now. You can also click Next.');
			hint.classList.toggle('is-done', doneStep);
			skip.textContent = options.container || options.compact ? msg('GUIDED_TOUR_CYBERBRICK_SKIP', 'Skip') : msg('GUIDED_TOUR_SKIP', 'Skip tour');
			skip.hidden = last;
			back.textContent = msg('GUIDED_TOUR_BACK', 'Back');
			back.hidden = !steps.slice(0, index).some(isAvailable);
			const doneText = options.container || options.compact
				? msg('GUIDED_TOUR_CYBERBRICK_DONE', 'Got it')
				: msg('GUIDED_TOUR_DONE', 'Start coding');
			next.textContent = last ? doneText : msg('GUIDED_TOUR_NEXT', 'Next');
		}

		function render(focusNext) {
			renderText();
			position();
			if (focusNext) next.focus({ preventScroll: true });
		}

		function isLast() {
			return !steps.slice(index + 1).some(isAvailable);
		}

		function go(i, direction = 1) {
			clearTimeout(advanceTimer);
			let target = i;
			while (target >= 0 && target < steps.length && !isAvailable(steps[target])) target += direction;
			if (target >= steps.length) {
				stop();
				return;
			}
			if (target < 0) target = index;
			steps[index]?.leave?.();
			index = target;
			const step = steps[index];
			step.enter?.();
			baseline = step.snapshot ? step.snapshot() : undefined;
			doneStep = false;
			render(true);
		}

		function completeStep() {
			if (doneStep) return;
			doneStep = true;
			renderText();
			if (!isLast()) {
				advanceTimer = setTimeout(() => go(index + 1), ADVANCE_DELAY_MS);
			}
		}

		function track() {
			const step = steps[index];
			// 事件可能晚到，另外直接看工作區是否正在拖曳。
			layer.classList.toggle('is-dragging', !!(workspace?.isDragging?.() || document.querySelector('.blocklyDragging')));
			if (!doneStep && step.done && !layer.classList.contains('is-dragging') && step.done(baseline)) completeStep();
			position();
		}

		next.addEventListener('click', () => (isLast() ? stop() : go(index + 1)));
		back.addEventListener('click', () => go(index - 1, -1));
		skip.addEventListener('click', () => stop());

		// 遮罩不擋點擊，所以 Esc 要在整個文件上監聽；正在操作下拉選單或對話框時讓它們先處理。
		const onKeydown = (event) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			// 在對話框裡的說明：Esc 會關掉對話框，由下面的 close 事件結束說明。
			if (options.container) return;
			if (document.querySelector('dialog[open], .blocklyWidgetDiv:not(:empty), .blocklyDropDownDiv[style*="display: block"]')) return;
			// 原生 select 的選單開著時，Esc 由瀏覽器關閉選單
			if (document.querySelector('select:open')) return;
			stop();
		};
		const onLanguageChanged = () => {
			setTimeout(() => {
				if (steps[index].events?.includes('languageChanged')) completeStep();
				else renderText();
				position();
			}, 0);
		};
		const onResize = () => position();

		// 拖曳積木時先收起遮罩，讓整個工作區都看得到。
		const workspace = getWorkspace();
		const onBlocklyEvent = (event) => {
			if (event.type === window.Blockly?.Events?.BLOCK_DRAG) {
				layer.classList.toggle('is-dragging', !!event.isStart);
			}
		};
		workspace?.addChangeListener(onBlocklyEvent);
		// 對話框關掉時說明一起結束，並記成看過。
		const onContainerClose = () => stop();
		options.container?.addEventListener('close', onContainerClose);
		document.addEventListener('keydown', onKeydown);
		window.addEventListener('resize', onResize);
		window.addEventListener('languageChanged', onLanguageChanged);
		const tracker = setInterval(track, TRACK_INTERVAL_MS);

		active = {
			layer,
			go,
			returnFocus: options.returnFocus || null,
			seenKey,
			cleanup() {
				steps[index]?.leave?.();
				clearInterval(tracker);
				clearTimeout(advanceTimer);
				workspace?.removeChangeListener(onBlocklyEvent);
				options.container?.removeEventListener('close', onContainerClose);
				document.removeEventListener('keydown', onKeydown);
				window.removeEventListener('resize', onResize);
				window.removeEventListener('languageChanged', onLanguageChanged);
				if (wasCollapsed) setExpanded(false);
			},
		};
		if (availableIndexes().length === 0) {
			stop({ markSeen: false });
			return false;
		}
		go(0);
		return true;
	}

	function stop(options = {}) {
		if (!active) return;
		const { layer, cleanup, returnFocus, seenKey } = active;
		active = null;
		cleanup();
		layer.remove();
		if (options.markSeen !== false) markTourSeen(seenKey);
		if (returnFocus && isVisible(returnFocus)) {
			returnFocus.focus();
		} else if (returnFocus) {
			// 「?」按鈕在收合的工具列裡時，改把焦點放到展開按鈕。
			document.getElementById('toolbarActionsToggle')?.focus();
		}
	}

	function isBusy() {
		return !!document.querySelector('dialog[open], .modal.show, .modal[style*="block"], .blocklyWidgetDiv:not(:empty)');
	}

	function maybeAutoStart() {
		if (hasSeenTour()) return;
		let tries = 0;
		const attempt = () => {
			if (active || hasSeenTour()) return;
			const ready = document.querySelector('.blocklySvg') && getWorkspace();
			if (!ready || isBusy()) {
				if (++tries < AUTO_START_MAX_TRIES) setTimeout(attempt, AUTO_START_DELAY_MS);
				return;
			}
			start();
		};
		setTimeout(attempt, AUTO_START_DELAY_MS);
	}

	/**
	 * 第一次打開 CyberBrick 連線設定時顯示說明卡片；看過（完成、略過或關掉對話框）就不再自動出現。
	 * 主導覽正在進行時不插隊。
	 */
	function maybeStartCyberBrickConnectionTour(options = {}) {
		const dialog = document.getElementById('cyberbrickUploadSettingsModal');
		if (!dialog?.open) return false;
		// 按標題旁的「?」可以隨時重看；自動顯示只在第一次，而且不打斷正在進行的主導覽。
		if (!options.force && active) return false;
		if (!options.force && hasSeenTour(CYBERBRICK_SEEN_KEY)) {
			// 看過連線說明、還沒看過改名的人：清單裡有板子時只補改名這一張卡片
			if (hasSeenTour(CYBERBRICK_RENAME_SEEN_KEY) || !document.querySelector('#cyberbrickPairedDevicesList .cyberbrick-rename-btn')) return false;
			return start({
				container: dialog,
				steps: [buildCyberBrickRenameStep()],
				bodies: CYBERBRICK_FALLBACK_BODIES,
				seenKey: CYBERBRICK_RENAME_SEEN_KEY,
				returnFocus: options.returnFocus || null,
			});
		}
		return start({
			container: dialog,
			steps: buildCyberBrickSteps(),
			bodies: CYBERBRICK_FALLBACK_BODIES,
			seenKey: [CYBERBRICK_SEEN_KEY, CYBERBRICK_RENAME_SEEN_KEY],
			returnFocus: options.returnFocus || null,
		});
	}

	/**
	 * 第一次打開新版備份管理時顯示說明卡片；看過（完成、略過或關掉對話框）就不再自動出現。
	 * 備份管理右上角的「?」可以隨時重看。主導覽或其他說明正在進行時不插隊。
	 */
	function maybeStartBackupTour(options = {}) {
		const dialog = document.getElementById('backupModal');
		if (!dialog?.open || !isVisible(document.getElementById('backupManagerV2'))) return false;
		if (!options.force && (active || hasSeenTour(BACKUP_SEEN_KEY))) return false;
		return start({
			container: dialog,
			steps: buildBackupSteps(),
			bodies: BACKUP_FALLBACK_BODIES,
			seenKey: BACKUP_SEEN_KEY,
			returnFocus: options.returnFocus || null,
		});
	}

	/**
	 * 第一次打開積木比較頁時顯示說明卡片；看過（完成、略過或按 Esc）就不再自動出現。
	 * 比較頁右上角的「?」可以隨時重看。等兩份程式比較完、畫面畫好才開始。
	 */
	function maybeStartCompareTour(options = {}) {
		if (!window.isCompareMode) return false;
		if (!options.force && (active || hasSeenTour(COMPARE_SEEN_KEY))) return false;
		return start({
			compact: true,
			steps: buildCompareSteps(),
			bodies: COMPARE_FALLBACK_BODIES,
			seenKey: COMPARE_SEEN_KEY,
			returnFocus: options.returnFocus || null,
		});
	}

	function maybeAutoStartCompareTour() {
		if (hasSeenTour(COMPARE_SEEN_KEY)) return;
		let tries = 0;
		const attempt = () => {
			if (active || hasSeenTour(COMPARE_SEEN_KEY)) return;
			// 積木匯入預覽只有「加入」「取消」，不介紹版本選單與還原；留到下次一般比較再自動顯示
			if (document.querySelector('.bd-frame.import-preview')) return;
			// 比較結果畫好：有差異標記，或顯示「兩份一樣」之類的說明
			const ready = document.querySelector('.blocklySvg') && (document.querySelector('.bd-badges .bd-badge') || isVisible(document.getElementById('bdNote')));
			if (!ready || isBusy()) {
				if (++tries < AUTO_START_MAX_TRIES) setTimeout(attempt, AUTO_START_DELAY_MS);
				return;
			}
			maybeStartCompareTour();
		};
		setTimeout(attempt, AUTO_START_DELAY_MS);
	}

	/**
	 * CyberBrick 設定完成、對話框關掉後，圈出上傳按鈕提醒「拔掉 USB 再按上傳就會走 Wi-Fi」。
	 * 只有一張卡片，按「知道了」結束；用另一個 seenKey，不影響主導覽與連線說明是否看過，每次設定完成都提醒。
	 */
	function showCyberBrickUploadHint(name) {
		if (!isVisible(document.getElementById('uploadButton'))) return false;
		return start({
			compact: true,
			steps: [
				{
					key: 'CYBERBRICK_UPLOAD',
					fallbackTitle: 'Upload over Wi-Fi',
					target: () => document.getElementById('uploadButton'),
					manual: true,
					bodyArg: name || 'CyberBrick',
				},
			],
			bodies: {
				CYBERBRICK_UPLOAD: 'Unplug the USB cable, then click here. Your program is sent to {0} over Wi-Fi.',
			},
			seenKey: 'singularBlockly.cyberbrickUploadHint.unused',
		});
	}

	function updateButtonText() {
		const compareTips = document.getElementById('bdTips');
		if (compareTips) {
			const compareLabel = msg('GUIDED_TOUR_CYBERBRICK_BUTTON', 'Show tips');
			compareTips.title = compareLabel;
			compareTips.setAttribute('aria-label', compareLabel);
		}
		const tipsButton = document.getElementById('cyberbrickConnectionTourButton');
		if (tipsButton) {
			const tipsLabel = msg('GUIDED_TOUR_CYBERBRICK_BUTTON', 'Show tips');
			tipsButton.title = tipsLabel;
			tipsButton.setAttribute('aria-label', tipsLabel);
		}
		const button = document.getElementById('guidedTourButton');
		if (!button) return;
		const label = msg('GUIDED_TOUR_BUTTON', 'Start guided tour');
		button.title = label;
		button.setAttribute('aria-label', label);
	}

	function init() {
		const button = document.getElementById('guidedTourButton');
		if (button) {
			button.addEventListener('click', () => start({ returnFocus: button }));
		}
		const tipsButton = document.getElementById('cyberbrickConnectionTourButton');
		if (tipsButton) {
			tipsButton.addEventListener('click', () => maybeStartCyberBrickConnectionTour({ force: true, returnFocus: tipsButton }));
		}
		const compareTips = document.getElementById('bdTips');
		if (compareTips) {
			compareTips.addEventListener('click', () => maybeStartCompareTour({ force: true, returnFocus: compareTips }));
		}
		updateButtonText();
		window.addEventListener('languageChanged', updateButtonText);
		window.addEventListener('messageLoaded', updateButtonText);
		// 比較頁只介紹比較，不跑編輯器的新手導覽
		if (window.isCompareMode) {
			maybeAutoStartCompareTour();
		} else {
			maybeAutoStart();
		}
	}

	window.guidedTour = {
		start,
		stop,
		go: (i) => active?.go(i),
		isActive: () => !!active,
		maybeStartCyberBrickConnectionTour,
		maybeStartBackupTour,
		maybeStartCompareTour,
		showCyberBrickUploadHint,
		// 給契約測試用：不碰 DOM 的步數計算。
		tourProgress,
	};

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();
