/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */
const vscode = acquireVsCodeApi();
window.blocklyRuntime.installDialogAdapter(vscode, () => window.getCurrentBoard?.() || window.currentBoard || 'none', {
	// Blockly 內建的確認（刪除多個積木、刪除使用中的變數）都是刪除，用頁面內的共用確認對話框。
	confirm: message =>
		showConfirmDialog({
			message,
			confirmLabel: window.languageManager?.getMessage('CONFIRM_DIALOG_DELETE', 'Delete') || 'Delete',
			destructive: true,
		}),
	// 新增／重新命名變數：頁面內輸入框，邊打邊檢查名稱。
	prompt: (message, defaultValue) => {
		const boardId = window.getCurrentBoard?.() || window.currentBoard || 'none';
		return showPromptDialog({
			message,
			defaultValue,
			validate: value => validateVariableNameForBoard(value, boardId),
		});
	},
});

const TOOLBAR_EXPANDED_STATE_KEY = 'toolbarActionsExpanded';
const savedState = vscode.getState();
let toolbarActionsExpanded = typeof savedState?.[TOOLBAR_EXPANDED_STATE_KEY] === 'boolean'
	? savedState[TOOLBAR_EXPANDED_STATE_KEY]
	: false;

const SENSITIVE_LOG_KEY_PATTERN = /(password|token|secret|authorization|auth)/i;

function sanitizeLogValue(value, depth = 0) {
	if (value === null || value === undefined) {
		return value;
	}
	if (typeof value !== 'object') {
		return value;
	}
	if (depth > 3) {
		return '[MaxDepth]';
	}
	if (Array.isArray(value)) {
		return value.map(item => sanitizeLogValue(item, depth + 1));
	}
	const sanitized = {};
	Object.keys(value).forEach(key => {
		sanitized[key] = SENSITIVE_LOG_KEY_PATTERN.test(key) ? '[REDACTED]' : sanitizeLogValue(value[key], depth + 1);
	});
	return sanitized;
}

function formatLogArgs(args) {
	return args.map(arg => {
		const sanitized = sanitizeLogValue(arg);
		return typeof sanitized === 'object' ? JSON.stringify(sanitized) : String(sanitized);
	});
}

// 日誌系統
const log = {
	/**
	 * 輸出偵錯等級的日誌
	 * @param {string} message - 主要訊息
	 * @param {...any} args - 額外參數，會被轉換為字串或JSON
	 */
	debug: function (message, ...args) {
		// 格式化額外參數
		const formattedArgs = formatLogArgs(args);

		vscode.postMessage({
			command: 'log',
			source: 'blocklyEdit',
			level: 'debug',
			message: message,
			args: formattedArgs,
			timestamp: new Date().toISOString(),
		});
	},

	/**
	 * 輸出一般資訊等級的日誌
	 * @param {string} message - 主要訊息
	 * @param {...any} args - 額外參數，會被轉換為字串或JSON
	 */
	info: function (message, ...args) {
		// 格式化額外參數
		const formattedArgs = formatLogArgs(args);

		vscode.postMessage({
			command: 'log',
			source: 'blocklyEdit',
			level: 'info',
			message: message,
			args: formattedArgs,
			timestamp: new Date().toISOString(),
		});
	},

	/**
	 * 輸出警告等級的日誌
	 * @param {string} message - 主要訊息
	 * @param {...any} args - 額外參數，會被轉換為字串或JSON
	 */
	warn: function (message, ...args) {
		// 格式化額外參數
		const formattedArgs = formatLogArgs(args);

		vscode.postMessage({
			command: 'log',
			source: 'blocklyEdit',
			level: 'warn',
			message: message,
			args: formattedArgs,
			timestamp: new Date().toISOString(),
		});
	},

	/**
	 * 輸出錯誤等級的日誌
	 * @param {string} message - 主要訊息
	 * @param {...any} args - 額外參數，會被轉換為字串或JSON
	 */
	error: function (message, ...args) {
		// 格式化額外參數
		const formattedArgs = formatLogArgs(args);

		vscode.postMessage({
			command: 'log',
			source: 'blocklyEdit',
			level: 'error',
			message: message,
			args: formattedArgs,
			timestamp: new Date().toISOString(),
		});
	},
};

// 儲存當前主題設定
let currentTheme = window.initialTheme || 'light';
// 儲存語言偏好與解析後語言
let currentLanguagePreference = 'auto';
let currentResolvedLanguage = window.languageManager ? window.languageManager.currentLanguage : 'en';
let isLanguageSwitchReloading = false;
let pendingLanguageReloadTimer = null;
let txtSshSetupDone = false;
let isBlocklyTextInputComposing = false;

function isTextEditableElement(element) {
	if (element instanceof HTMLTextAreaElement) {
		return true;
	}
	if (element instanceof HTMLInputElement) {
		const nonTextInputTypes = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);
		return !nonTextInputTypes.has((element.type || 'text').toLowerCase());
	}
	return element instanceof HTMLElement ? element.isContentEditable : false;
}

function isBlocklyWidgetTextInput(element) {
	return element instanceof Element && isTextEditableElement(element) && Boolean(element.closest('.blocklyWidgetDiv'));
}

function isBlocklyTextInputCompositionEvent(event) {
	return Boolean(
		event &&
			(event.isComposing ||
				event.key === 'Process' ||
				event.keyCode === 229 ||
				event.which === 229 ||
				(isBlocklyTextInputComposing && isBlocklyWidgetTextInput(event.target)))
	);
}

function shouldBypassGlobalKeyboardShortcut(event) {
	if (isBlocklyTextInputCompositionEvent(event)) {
		return true;
	}
	const target = event && event.target instanceof Element ? event.target : null;
	const activeElement = document.activeElement instanceof Element ? document.activeElement : null;
	return isTextEditableElement(target) || isTextEditableElement(activeElement);
}

document.addEventListener(
	'compositionstart',
	event => {
		if (isBlocklyWidgetTextInput(event.target)) {
			isBlocklyTextInputComposing = true;
		}
	},
	true
);

document.addEventListener(
	'compositionend',
	event => {
		if (isBlocklyWidgetTextInput(event.target)) {
			setTimeout(() => {
				isBlocklyTextInputComposing = false;
			}, 0);
		}
	},
	true
);

document.addEventListener(
	'focusout',
	event => {
		if (isBlocklyWidgetTextInput(event.target)) {
			isBlocklyTextInputComposing = false;
		}
	},
	true
);

/**
 * 在積木欄位的輸入框上按右鍵時，保留欄位編輯器，讓 VS Code 右鍵選單的「剪下／複製／貼上」有對象可以作用。
 * Blockly 13.5 在欄位輸入框失焦、而且焦點沒有移到其他元素（relatedTarget 為 null）時會直接關閉欄位編輯器；
 * VS Code 開右鍵選單時正是這樣把焦點從輸入框移走，選單裡的指令要等選單關閉後才對 WebView 執行，
 * 那時編輯器已經關掉，什麼都沒複製到。一般網頁的輸入框開右鍵選單時也會保留選取，這裡比照處理。
 * 只放行右鍵後緊接著的那一次失焦；點工作區、按 Tab 或 Esc 仍照 Blockly 原本的方式關閉編輯器。
 * 選單關閉、焦點回到 WebView 時，把焦點還給同一個輸入框，可以接著打字。
 */
const BLOCKLY_FIELD_CONTEXT_MENU_FOCUS_GRACE_MS = 1000;
let blocklyFieldContextMenuAt = 0;
let blocklyFieldInputKeptOpen = null;

window.addEventListener(
	'contextmenu',
	event => {
		blocklyFieldContextMenuAt = isBlocklyWidgetTextInput(event.target) ? Date.now() : 0;
	},
	true
);

function shouldKeepBlocklyFieldEditorOnFocusOut(event) {
	return (
		isBlocklyWidgetTextInput(event.target) &&
		event.relatedTarget === null &&
		blocklyFieldContextMenuAt > 0 &&
		Date.now() - blocklyFieldContextMenuAt <= BLOCKLY_FIELD_CONTEXT_MENU_FOCUS_GRACE_MS
	);
}

window.addEventListener(
	'focusout',
	event => {
		if (!shouldKeepBlocklyFieldEditorOnFocusOut(event)) {
			return;
		}
		blocklyFieldContextMenuAt = 0;
		blocklyFieldInputKeptOpen = event.target;
		isBlocklyTextInputComposing = false;
		// 在捕獲階段攔下，Blockly 掛在 WidgetDiv 上的 focusout 就不會把編輯器關掉。
		event.stopImmediatePropagation();
	},
	true
);

window.addEventListener('focus', () => {
	const input = blocklyFieldInputKeptOpen;
	blocklyFieldInputKeptOpen = null;
	if (input && input.isConnected && (document.activeElement === document.body || document.activeElement === null)) {
		input.focus({ preventScroll: true });
	}
});

/**
 * 文字輸入框裡的 Cmd/Ctrl + C、X、V 直接在 WebView 內執行。
 * VS Code 的 WebView 預設會擋下這三個快捷鍵，轉給 VS Code 的「複製／剪下／貼上」指令，再回頭對 WebView 執行；
 * Ray 在 macOS 回報（2026-11-29）積木本身可以 Cmd+C／Cmd+V，但積木欄位裡的文字複製、貼上都沒反應，
 * 這條轉送路徑在 Mac 上沒有作用在輸入框。在捕獲階段自己執行，並攔下事件不再交給 VS Code，避免重複貼上。
 * 只處理文字輸入框，積木本身的複製貼上仍交給 Blockly；輸入法選字中不攔。
 */
const TEXT_INPUT_CLIPBOARD_COMMANDS = { 67: 'copy', 86: 'paste', 88: 'cut' };

function getTextInputClipboardCommand(event) {
	if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
		return null;
	}
	if (isBlocklyTextInputCompositionEvent(event) || !isTextEditableElement(event.target)) {
		return null;
	}
	return TEXT_INPUT_CLIPBOARD_COMMANDS[event.keyCode] || null;
}

window.addEventListener(
	'keydown',
	event => {
		const command = getTextInputClipboardCommand(event);
		if (!command) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		document.execCommand(command);
	},
	true
);

window.isBlocklyTextInputCompositionActive = () => isBlocklyTextInputComposing;

const cyberBrickUploadSettingsState = {
	loaded: false,
	saving: false,
	requestSeq: 0,
	settings: {
		schemaVersion: 1,
		uploadMode: 'usb',
		pairedDevices: [],
	},
	secretPresence: {},
	readiness: null,
	wifiStatus: {},
	usbPorts: [],
	autoDetectedUsbPort: '',
	wifiNetworks: [],
	otaProvisioningState: window.cyberbrickOtaProvisioningState.createInitialState(),
	activeProgressOperation: null,
	cleanupProgressStatus: 'idle',
	progressStartedAt: null,
	progressTimer: null,
	cleanupRequestId: null,
	cleanupStatus: '',
};

const CYBERBRICK_NAMING_WARNING_ID = 'cyberbrick-naming';
let cyberBrickNamingRefreshTimer = null;
let latestCyberBrickNamingValidation = { issues: [], canUpload: true };

const LANGUAGE_OPTIONS = [
	{ code: 'auto', nativeName: '', isAuto: true },
	{ code: 'en', nativeName: 'English' },
	{ code: 'zh-hant', nativeName: '繁體中文' },
	{ code: 'ja', nativeName: '日本語' },
	{ code: 'ko', nativeName: '한국어' },
	{ code: 'es', nativeName: 'Español' },
	{ code: 'fr', nativeName: 'Français' },
	{ code: 'de', nativeName: 'Deutsch' },
	{ code: 'it', nativeName: 'Italiano' },
	{ code: 'pt-br', nativeName: 'Português (Brasil)' },
	{ code: 'ru', nativeName: 'Русский' },
	{ code: 'pl', nativeName: 'Polski' },
	{ code: 'hu', nativeName: 'Magyar' },
	{ code: 'cs', nativeName: 'Čeština' },
	{ code: 'bg', nativeName: 'Български' },
	{ code: 'tr', nativeName: 'Türkçe' },
];

/**
 * Toast 通知系統
 * 用於顯示快速備份等操作的即時回饋
 */
const toast = {
	currentToast: null,
	currentTimeout: null,
	progress: null, // 進行中的長時間工作：{ text, startTime, timer }

	/**
	 * 顯示 Toast 通知
	 * @param {string} message - 要顯示的訊息
	 * @param {string} type - 通知類型：'success' | 'warning' | 'error'
	 * @param {number} duration - 顯示時長（毫秒），預設 2500ms
	 */
	show: function (message, type = 'success', duration = 2500) {
		// 移除現有 Toast
		this.hide();

		// 建立 Toast 元素（含 ARIA 無障礙屬性）
		const toastEl = document.createElement('div');
		toastEl.className = `toast ${type}`;
		toastEl.textContent = message;
		toastEl.setAttribute('role', 'status');
		toastEl.setAttribute('aria-live', 'polite');
		document.body.appendChild(toastEl);
		// 對話框開著時，一般元素會被壓在下面；手動 popover 進到最上層才看得到
		if (document.querySelector('dialog[open]')) {
			toastEl.popover = 'manual';
			toastEl.showPopover();
		}

		this.currentToast = toastEl;

		// 觸發動畫（使用 requestAnimationFrame 確保 DOM 更新後再添加 class）
		requestAnimationFrame(() => {
			toastEl.classList.add('visible');
		});

		// 自動隱藏；上傳仍在進行時，短暫通知結束後回到進度提示
		this.currentTimeout = setTimeout(() => {
			this.currentTimeout = null;
			toastEl.classList.remove('visible');
			setTimeout(() => {
				if (toastEl.parentNode) {
					toastEl.remove();
				}
				if (this.currentToast === toastEl) {
					this.currentToast = null;
					if (this.progress) {
						this.showProgress(this.progress.text, undefined, this.progress.value);
					}
				}
			}, 300); // 等待淡出動畫完成
		}, duration);
	},

	/**
	 * 顯示或更新長時間工作的進度提示（編譯、上傳）
	 * 不會自動計時隱藏，只在 endProgress() 時結束；經過時間每秒更新。
	 * 已顯示時就地更新文字與進度條，不重播進場動畫，避免提示閃爍或看起來消失又出現。
	 * @param {string} message - 目前狀態的短標籤，例如「編譯中 65%」
	 * @param {number} [startTime] - 工作開始時間（Date.now()），用於顯示經過時間
	 * @param {number|null} [value] - 進度條數值 0-100；null 或省略時顯示不定進度（spec 076）
	 */
	showProgress: function (message, startTime, value) {
		if (!this.progress) {
			this.progress = { text: message, value: null, startTime: startTime || Date.now(), timer: null };
		}
		this.progress.text = message;
		if (value !== undefined) {
			this.progress.value = typeof value === 'number' && isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : null;
		}
		if (startTime) {
			this.progress.startTime = startTime;
		}

		const current = this.currentToast;
		if (current && current.classList.contains('progress')) {
			current.querySelector('.toast-message').textContent = message;
			this.updateProgressBar();
			this.updateProgressElapsed();
			return;
		}
		if (current) {
			// 其他短暫通知顯示中：等它結束後再回到進度提示
			return;
		}

		this.hide();
		const toastEl = document.createElement('div');
		toastEl.className = 'toast info progress';
		const messageEl = document.createElement('span');
		messageEl.className = 'toast-message';
		messageEl.id = 'uploadProgressLabel';
		messageEl.setAttribute('role', 'status');
		messageEl.setAttribute('aria-live', 'polite');
		messageEl.textContent = message;
		// 經過時間每秒變動，不交給螢幕閱讀器朗讀（WCAG 4.1.3 只需要宣告狀態變化）
		const elapsedEl = document.createElement('span');
		elapsedEl.className = 'toast-elapsed';
		elapsedEl.setAttribute('aria-hidden', 'true');
		// 細進度條：以狀態文字為名稱，螢幕閱讀器可讀到數值（WAI-ARIA progressbar）
		const barEl = document.createElement('div');
		barEl.className = 'toast-progress-bar';
		barEl.setAttribute('role', 'progressbar');
		barEl.setAttribute('aria-labelledby', 'uploadProgressLabel');
		barEl.setAttribute('aria-valuemin', '0');
		barEl.setAttribute('aria-valuemax', '100');
		const fillEl = document.createElement('div');
		fillEl.className = 'toast-progress-fill';
		barEl.appendChild(fillEl);
		toastEl.append(messageEl, elapsedEl, barEl);
		document.body.appendChild(toastEl);
		this.currentToast = toastEl;
		this.updateProgressBar();
		this.updateProgressElapsed();

		requestAnimationFrame(() => {
			toastEl.classList.add('visible');
		});

		if (!this.progress.timer) {
			this.progress.timer = setInterval(() => this.updateProgressElapsed(), 1000);
		}
	},

	/**
	 * 依 progress.value 更新進度條：有數值時為確定進度，null 時為不定進度（不宣告 aria-valuenow）
	 */
	updateProgressBar: function () {
		if (!this.progress || !this.currentToast) {
			return;
		}
		const barEl = this.currentToast.querySelector('.toast-progress-bar');
		const fillEl = this.currentToast.querySelector('.toast-progress-fill');
		if (!barEl || !fillEl) {
			return;
		}
		const value = this.progress.value;
		if (typeof value === 'number') {
			barEl.classList.remove('indeterminate');
			barEl.setAttribute('aria-valuenow', String(value));
			fillEl.style.width = `${value}%`;
		} else {
			barEl.classList.add('indeterminate');
			barEl.removeAttribute('aria-valuenow');
			fillEl.style.width = '';
		}
	},

	/**
	 * 更新進度提示的經過時間
	 */
	updateProgressElapsed: function () {
		if (!this.progress || !this.currentToast || !this.currentToast.classList.contains('progress')) {
			return;
		}
		const elapsedEl = this.currentToast.querySelector('.toast-elapsed');
		if (elapsedEl) {
			elapsedEl.textContent = formatProgressElapsed(Date.now() - this.progress.startTime);
		}
	},

	/**
	 * 結束進度提示（成功、失敗或取消時呼叫）
	 */
	endProgress: function () {
		if (!this.progress) {
			return;
		}
		if (this.progress.timer) {
			clearInterval(this.progress.timer);
		}
		this.progress = null;
		if (this.currentToast && this.currentToast.classList.contains('progress')) {
			this.hide();
		}
	},

	/**
	 * 隱藏當前 Toast
	 */
	hide: function () {
		if (this.currentTimeout) {
			clearTimeout(this.currentTimeout);
			this.currentTimeout = null;
		}
		if (this.currentToast) {
			this.currentToast.remove();
			this.currentToast = null;
		}
		// 移除所有殘留的 Toast 元素
		document.querySelectorAll('.toast').forEach(el => el.remove());
	},
};

/**
 * 把經過毫秒數格式化成進度提示用的短字串，例如 "8s"、"1:05"
 * @param {number} ms - 經過時間（毫秒）
 * @returns {string}
 */
function formatProgressElapsed(ms) {
	const totalSeconds = Math.max(0, Math.floor(ms / 1000));
	if (totalSeconds < 60) {
		return `${totalSeconds}s`;
	}
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = String(totalSeconds % 60).padStart(2, '0');
	return `${minutes}:${seconds}`;
}

/**
 * 當前程式語言（用於決定使用哪個生成器）
 * @type {'arduino' | 'micropython' | 'txt'}
 */
window.currentProgrammingLanguage = 'arduino';

const TXT_VIRTUAL_CONTROL_DEFAULT_STYLES = {
	light: {
		backgroundColor: '#005a9e',
		textColor: '#ffffff',
	},
	dark: {
		backgroundColor: '#ffca28',
		textColor: '#1f1f1f',
	},
};
const TXT_VIRTUAL_CONTROL_DEFAULT_STYLE = TXT_VIRTUAL_CONTROL_DEFAULT_STYLES.light;
const TXT_VIRTUAL_CONTROLS_PANEL_DEFAULT_WIDTH = 340;
const TXT_VIRTUAL_CONTROLS_PANEL_MIN_WIDTH = 280;
const TXT_VIRTUAL_CONTROLS_PANEL_MAX_WIDTH = 560;
const TXT_VIRTUAL_CONTROLS_SPLITTER_WIDTH = 10;
const TXT_VIRTUAL_CONTROLS_MIN_BLOCKLY_WIDTH = 360;
const TXT_VIRTUAL_CONTROLS_TOOLBAR_GAP = 12;
const TXT_VIRTUAL_CONTROL_MIN_WIDTH = 96;
const TXT_VIRTUAL_CONTROL_MIN_HEIGHT = 48;
const TXT_VIRTUAL_CONTROL_HORIZONTAL_PADDING = 32;
const TXT_VIRTUAL_CONTROL_CANVAS_PADDING = 20;
const TXT_VIRTUAL_CONTROL_RESERVED_IDENTIFIERS = new Set([
	'false',
	'none',
	'true',
	'and',
	'as',
	'assert',
	'async',
	'await',
	'break',
	'class',
	'continue',
	'def',
	'del',
	'elif',
	'else',
	'except',
	'finally',
	'for',
	'from',
	'global',
	'if',
	'import',
	'in',
	'is',
	'lambda',
	'nonlocal',
	'not',
	'or',
	'pass',
	'raise',
	'return',
	'try',
	'while',
	'with',
	'yield',
]);

const txtVirtualControlsState = {
	document: createEmptyTxtVirtualControlsDocument(),
	panelOpen: false,
	panelWidth: TXT_VIRTUAL_CONTROLS_PANEL_DEFAULT_WIDTH,
	selectedStableId: null,
	sessionId: null,
	invalidReferences: [],
	pendingLoadButtonReferences: new Map(),
	pressedStates: {},
	drag: null,
	panelResize: null,
	nameInputComposing: false,
	resizeObserver: null,
	resizeFrame: 0,
	activePressStableId: null,
	initialized: false,
};

function createEmptyTxtVirtualControlsDocument() {
	return {
		schemaVersion: 1,
		canvas: {
			mode: 'editing',
		},
		controls: [],
	};
}

function cloneTxtVirtualControlsDocument(document, options = {}) {
	if (!document || typeof document !== 'object') {
		return createEmptyTxtVirtualControlsDocument();
	}

	const controls = Array.isArray(document.controls) ? document.controls : [];
	return {
		schemaVersion: 1,
		canvas: {
			mode: options.forceEditingMode ? 'editing' : document.canvas?.mode === 'running' ? 'running' : 'editing',
			...(document.canvas?.lastViewport
				? {
					lastViewport: {
						scrollX: Number.isFinite(document.canvas.lastViewport.scrollX) ? document.canvas.lastViewport.scrollX : 0,
						scrollY: Number.isFinite(document.canvas.lastViewport.scrollY) ? document.canvas.lastViewport.scrollY : 0,
						zoom: Number.isFinite(document.canvas.lastViewport.zoom) ? document.canvas.lastViewport.zoom : 1,
					},
				}
				: {}),
		},
		controls: controls
			.map(control => {
				if (!control || typeof control !== 'object' || !control.stableId) {
					return null;
				}

				const displayName = String(control.displayName || control.stableId).trim() || String(control.stableId);
				const stableId = String(control.stableId).trim();
				const identifier = String(control.identifier || stableId).trim() || stableId;
				const measuredSize = measureTxtVirtualControlSize(displayName);

				return {
					stableId,
					displayName,
					identifier,
					kind: 'button',
					position: {
						x: Number.isFinite(control.position?.x) ? control.position.x : 24,
						y: Number.isFinite(control.position?.y) ? control.position.y : 24,
					},
					size: {
						width: Math.max(measuredSize.width, Number.isFinite(control.size?.width) ? control.size.width : measuredSize.width),
						height: Math.max(measuredSize.height, Number.isFinite(control.size?.height) ? control.size.height : measuredSize.height),
					},
					style: normalizeTxtVirtualControlStyle(control.style),
				};
			})
			.filter(Boolean),
	};
}

function formatVirtualControlMessage(key, fallback, ...args) {
	let message = window.languageManager?.getMessage(key, fallback) || fallback;
	args.forEach((arg, index) => {
		message = message.replace(new RegExp(`\\{${index}\\}`, 'g'), String(arg));
	});
	return message;
}

function isTxtVirtualBoard(boardId) {
	if (!boardId || boardId === 'none') {
		return false;
	}
	if (boardId === 'txt') {
		return true;
	}
	return Boolean(window.BOARD_CONFIGS?.[boardId]?.language === 'txt');
}

function getCurrentBoardId() {
	return window.currentBoard || document.getElementById('boardSelect')?.value || 'none';
}

function clearCyberBrickNamingWarnings(workspace = window.getBlocklyWorkspace()) {
	workspace?.getAllBlocks(false).forEach(block => block.setWarningText?.(null, CYBERBRICK_NAMING_WARNING_ID));
}

function applyCyberBrickNamingIssues(workspace, issues) {
	clearCyberBrickNamingWarnings(workspace);
	const messagesByBlockId = new Map();
	for (const issue of issues) {
		const message = window.languageManager?.getMessage(issue.messageKey, issue.code) || issue.code;
		for (const blockId of issue.blockIds) {
			const messages = messagesByBlockId.get(blockId) || [];
			messages.push(message);
			messagesByBlockId.set(blockId, messages);
		}
	}
	for (const [blockId, messages] of messagesByBlockId) {
		workspace.getBlockById(blockId)?.setWarningText([...new Set(messages)].join('\n'), CYBERBRICK_NAMING_WARNING_ID);
	}
}

function refreshCyberBrickNamingIssues(workspace = window.getBlocklyWorkspace()) {
	const api = window.cyberbrickNameValidation;
	if (!workspace || !api?.collectWorkspaceIssues) {
		return latestCyberBrickNamingValidation;
	}
	latestCyberBrickNamingValidation = api.collectWorkspaceIssues(workspace, getCurrentBoardId());
	applyCyberBrickNamingIssues(workspace, latestCyberBrickNamingValidation.issues);
	return latestCyberBrickNamingValidation;
}

function scheduleCyberBrickNamingIssueRefresh(workspace = window.getBlocklyWorkspace()) {
	clearTimeout(cyberBrickNamingRefreshTimer);
	cyberBrickNamingRefreshTimer = setTimeout(() => refreshCyberBrickNamingIssues(workspace), 0);
}

function withCyberBrickNameHydrationScope(loader) {
	const api = window.cyberbrickNameValidation;
	api.beginHydration();
	try {
		return loader();
	} finally {
		api.endHydration();
		refreshCyberBrickNamingIssues();
	}
}

function runCyberBrickNamingUploadPreflight(workspace) {
	if (getCurrentBoardId() !== 'cyberbrick') {
		return true;
	}
	const validation = refreshCyberBrickNamingIssues(workspace);
	if (validation.canUpload) {
		return true;
	}
	toast.show(
		window.languageManager?.getMessage('CYBERBRICK_NAME_UPLOAD_BLOCKED', 'Fix the highlighted CyberBrick names before uploading.'),
		'error'
	);
	const firstBlockId = validation.issues.find(issue => issue.severity === 'error' && issue.blockIds.length)?.blockIds[0];
	if (firstBlockId) {
		workspace.centerOnBlock(firstBlockId);
		workspace.getBlockById(firstBlockId)?.select?.();
	}
	return false;
}

function hasTxtVirtualControlsData() {
	return Array.isArray(txtVirtualControlsState.document.controls) && txtVirtualControlsState.document.controls.length > 0;
}

function appendTxtVirtualControlsPayload(payload, boardId) {
	if (!isTxtVirtualBoard(boardId)) {
		return payload;
	}

	return {
		...payload,
		txtVirtualControls: cloneTxtVirtualControlsDocument(txtVirtualControlsState.document, { forceEditingMode: true }),
	};
}

function getTxtVirtualControlsElements() {
	return {
		container: document.querySelector('.container'),
		blocklyArea: document.getElementById('blocklyArea'),
		toggleContainer: document.getElementById('txtVirtualControlsToggleContainer'),
		toggleButton: document.getElementById('txtVirtualControlsToggle'),
		splitter: document.getElementById('txtVirtualControlsSplitter'),
		panel: document.getElementById('txtVirtualControlsPanel'),
		title: document.getElementById('txtVirtualControlsPanelTitle'),
		modeBadge: document.getElementById('txtVirtualControlsModeBadge'),
		addButton: document.getElementById('txtVirtualControlsAddButton'),
		emptyState: document.getElementById('txtVirtualControlsEmptyState'),
		canvas: document.getElementById('txtVirtualControlsCanvas'),
		canvasHint: document.getElementById('txtVirtualControlsCanvasHint'),
		inspector: document.getElementById('txtVirtualControlsInspector'),
		inspectorEmpty: document.getElementById('txtVirtualControlsInspectorEmpty'),
		nameLabel: document.getElementById('txtVirtualControlNameLabel'),
		nameInput: document.getElementById('txtVirtualControlNameInput'),
		identifierLabel: document.getElementById('txtVirtualControlIdentifierLabel'),
		identifierValue: document.getElementById('txtVirtualControlIdentifierValue'),
		backgroundLabel: document.getElementById('txtVirtualControlBackgroundLabel'),
		backgroundInput: document.getElementById('txtVirtualControlBackgroundInput'),
		textLabel: document.getElementById('txtVirtualControlTextLabel'),
		textInput: document.getElementById('txtVirtualControlTextInput'),
		deleteButton: document.getElementById('txtVirtualControlDeleteButton'),
	};
}

function measureTxtVirtualControlSize(displayName) {
	const canvas = measureTxtVirtualControlSize.canvas || (measureTxtVirtualControlSize.canvas = document.createElement('canvas'));
	const context = canvas.getContext('2d');
	if (context) {
		context.font = "600 14px var(--vscode-font-family, 'Segoe WPC', 'Segoe UI', sans-serif)";
	}
	const textWidth = context ? Math.ceil(context.measureText(displayName || '').width) : 0;
	return {
		width: Math.max(TXT_VIRTUAL_CONTROL_MIN_WIDTH, textWidth + TXT_VIRTUAL_CONTROL_HORIZONTAL_PADDING),
		height: TXT_VIRTUAL_CONTROL_MIN_HEIGHT,
	};
}

function getNextTxtVirtualControlPosition(index) {
	const column = index % 2;
	const row = Math.floor(index / 2);
	return {
		x: TXT_VIRTUAL_CONTROL_CANVAS_PADDING + column * 156,
		y: TXT_VIRTUAL_CONTROL_CANVAS_PADDING + row * 88,
	};
}

function buildTxtVirtualControlIdentifier(displayName, stableId) {
	const normalized = (displayName || '')
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9_]+/g, '_')
		.replace(/^_+|_+$/g, '');

	let baseIdentifier = normalized || 'button';
	if (/^[0-9]/.test(baseIdentifier)) {
		baseIdentifier = `button_${baseIdentifier}`;
	}
	if (TXT_VIRTUAL_CONTROL_RESERVED_IDENTIFIERS.has(baseIdentifier)) {
		baseIdentifier = `${baseIdentifier}_button`;
	}

	const existingIdentifiers = new Set(
		txtVirtualControlsState.document.controls.filter(control => control.stableId !== stableId).map(control => control.identifier)
	);
	let identifier = baseIdentifier;
	let suffix = 2;
	while (existingIdentifiers.has(identifier)) {
		identifier = `${baseIdentifier}_${suffix}`;
		suffix += 1;
	}

	return identifier;
}

function generateTxtVirtualControlStableId() {
	if (window.crypto && typeof window.crypto.randomUUID === 'function') {
		return window.crypto.randomUUID();
	}
	return `txt-virtual-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function getSelectedTxtVirtualControl() {
	return txtVirtualControlsState.document.controls.find(control => control.stableId === txtVirtualControlsState.selectedStableId) || null;
}

function getTxtVirtualControlByStableId(stableId) {
	return txtVirtualControlsState.document.controls.find(control => control.stableId === stableId) || null;
}

function getTxtVirtualControlsStyleApi() {
	return window.txtVirtualControlsContrast || null;
}

function getTxtVirtualControlThemeMode(theme = currentTheme) {
	const styleApi = getTxtVirtualControlsStyleApi();
	if (styleApi && typeof styleApi.normalizeThemeMode === 'function') {
		return styleApi.normalizeThemeMode(theme);
	}
	return theme === 'dark' ? 'dark' : 'light';
}

function getTxtVirtualControlDefaultStyle(theme = currentTheme) {
	const styleApi = getTxtVirtualControlsStyleApi();
	if (styleApi && typeof styleApi.getDefaultButtonStyle === 'function') {
		return styleApi.getDefaultButtonStyle(theme);
	}
	const mode = getTxtVirtualControlThemeMode(theme);
	return { ...(TXT_VIRTUAL_CONTROL_DEFAULT_STYLES[mode] || TXT_VIRTUAL_CONTROL_DEFAULT_STYLE) };
}

function normalizeTxtVirtualControlColor(value, fallback) {
	const styleApi = getTxtVirtualControlsStyleApi();
	if (styleApi && typeof styleApi.normalizeHexColor === 'function') {
		return styleApi.normalizeHexColor(value, fallback);
	}
	const color = String(value || '').trim();
	return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : fallback;
}


function normalizeTxtVirtualControlThemeEntry(value, theme) {
	if (!value || typeof value !== 'object') {
		return null;
	}

	const fallback = getTxtVirtualControlDefaultStyle(theme);
	return {
		backgroundColor: normalizeTxtVirtualControlColor(value.backgroundColor, fallback.backgroundColor),
		textColor: normalizeTxtVirtualControlColor(value.textColor, fallback.textColor),
		customized: value.customized !== false,
	};
}

function normalizeTxtVirtualControlThemeStyles(style, legacyStyle) {
	const rawThemeStyles = style && typeof style === 'object' && style.themeStyles && typeof style.themeStyles === 'object'
		? style.themeStyles
		: null;
	const themeStyles = {};

	if (rawThemeStyles) {
		['light', 'dark'].forEach(theme => {
			const normalized = normalizeTxtVirtualControlThemeEntry(rawThemeStyles[theme], theme);
			if (normalized) {
				themeStyles[theme] = normalized;
			}
		});
		return themeStyles;
	}

	const lightDefault = getTxtVirtualControlDefaultStyle('light');
	const isLegacyCustomized =
		legacyStyle.backgroundColor !== lightDefault.backgroundColor || legacyStyle.textColor !== lightDefault.textColor;
	if (isLegacyCustomized) {
		themeStyles[getTxtVirtualControlThemeMode(currentTheme)] = {
			...legacyStyle,
			customized: true,
		};
	}

	return themeStyles;
}

function getTxtVirtualControlEffectiveStyle(style, theme = currentTheme) {
	const styleApi = getTxtVirtualControlsStyleApi();
	if (styleApi && typeof styleApi.getEffectiveButtonStyle === 'function') {
		return styleApi.getEffectiveButtonStyle(style, theme);
	}

	const mode = getTxtVirtualControlThemeMode(theme);
	const fallback = getTxtVirtualControlDefaultStyle(mode);
	const themeStyle = normalizeTxtVirtualControlThemeEntry(style?.themeStyles?.[mode], mode);
	return themeStyle || fallback;
}

function normalizeTxtVirtualControlStyle(style) {
	const rawStyle = style && typeof style === 'object' ? style : {};
	const lightDefault = getTxtVirtualControlDefaultStyle('light');
	const legacyStyle = {
		backgroundColor: normalizeTxtVirtualControlColor(rawStyle.backgroundColor, lightDefault.backgroundColor),
		textColor: normalizeTxtVirtualControlColor(rawStyle.textColor, lightDefault.textColor),
	};
	const themeStyles = normalizeTxtVirtualControlThemeStyles(rawStyle, legacyStyle);

	return {
		...legacyStyle,
		themeStyles,
	};
}

function getTxtVirtualControlEffectiveStyleForControl(control, theme = currentTheme) {
	if (!control || typeof control !== 'object') {
		return TXT_VIRTUAL_CONTROL_DEFAULT_STYLE;
	}
	const style = control.style && typeof control.style === 'object'
		? control.style
		: normalizeTxtVirtualControlStyle({});
	return getTxtVirtualControlEffectiveStyle(style, theme);
}

function setTxtVirtualControlThemeStyle(control, patch) {
	const mode = getTxtVirtualControlThemeMode(currentTheme);
	const currentStyle = getTxtVirtualControlEffectiveStyle(control.style, mode);
	const nextStyle = {
		backgroundColor: normalizeTxtVirtualControlColor(
			patch.backgroundColor ?? currentStyle.backgroundColor,
			currentStyle.backgroundColor
		),
		textColor: normalizeTxtVirtualControlColor(patch.textColor ?? currentStyle.textColor, currentStyle.textColor),
		customized: true,
	};
	const themeStyles = {
		...(control.style?.themeStyles || {}),
		[mode]: nextStyle,
	};
	control.style = {
		...(control.style || {}),
		backgroundColor: nextStyle.backgroundColor,
		textColor: nextStyle.textColor,
		themeStyles,
	};
}

function getTxtVirtualControlButtonTitle(control) {
	return `${control.displayName} — ${control.identifier}`;
}

function buildTxtVirtualControlButtonAriaLabel(control) {
	const states = [];
	if (txtVirtualControlsState.selectedStableId === control.stableId) {
		states.push(formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_STATE_SELECTED', 'selected'));
	}
	if (txtVirtualControlsState.document.canvas.mode === 'running') {
		states.push(formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_STATE_RUNNING', 'running'));
	} else {
		states.push(formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_STATE_EDITABLE', 'editable'));
	}
	if (txtVirtualControlsState.pressedStates[control.stableId]) {
		states.push(formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_STATE_PRESSED', 'pressed'));
	}

	return formatVirtualControlMessage(
		'TXT_VIRTUAL_CONTROLS_BUTTON_ARIA_LABEL',
		'{0}. Identifier {1}. State: {2}.',
		control.displayName,
		control.identifier,
		states.join(', ')
	);
}

function setTxtVirtualControlPendingLoadOptions(workspaceState) {
	const pendingReferences = new Map();

	const visitBlockState = blockState => {
		if (!blockState || typeof blockState !== 'object') {
			return;
		}

		if (blockState.type === 'txt_virtual_button_state') {
			const stableId = typeof blockState.fields?.BUTTON_ID === 'string' ? blockState.fields.BUTTON_ID.trim() : '';
			if (stableId && stableId !== '__none__') {
				const displayNameSnapshot =
					typeof blockState.extraState?.displayNameSnapshot === 'string'
						? blockState.extraState.displayNameSnapshot.trim()
						: '';
				pendingReferences.set(stableId, displayNameSnapshot || stableId);
			}
		}

		if (blockState.inputs && typeof blockState.inputs === 'object') {
			Object.values(blockState.inputs).forEach(inputState => {
				if (inputState?.block) {
					visitBlockState(inputState.block);
				}
			});
		}

		if (blockState.next?.block) {
			visitBlockState(blockState.next.block);
		}
	};

	const topBlocks = workspaceState?.blocks?.blocks;
	if (Array.isArray(topBlocks)) {
		topBlocks.forEach(visitBlockState);
	}

	txtVirtualControlsState.pendingLoadButtonReferences = pendingReferences;
}

function clearTxtVirtualControlPendingLoadOptions() {
	txtVirtualControlsState.pendingLoadButtonReferences = new Map();
}

// 工具列只有圖示的按鈕：名稱跟著 title 寫進 aria-label，圖示本身對輔助技術隱藏。
function getVisibleButtonText(button) {
	const clone = button.cloneNode(true);
	clone.querySelectorAll('svg, style').forEach(node => node.remove());
	return clone.textContent.trim();
}

function syncIconButtonLabel(button) {
	if (!(button instanceof HTMLButtonElement) || getVisibleButtonText(button)) {
		return;
	}
	const title = button.getAttribute('title');
	if (title && button.getAttribute('aria-label') !== title) {
		button.setAttribute('aria-label', title);
	}
	button.querySelectorAll('svg').forEach(svg => svg.setAttribute('aria-hidden', 'true'));
}

function initToolbarIconButtonLabels() {
	const toolbar = document.querySelector('.controls-container');
	if (!toolbar) {
		return;
	}
	toolbar.querySelectorAll('button').forEach(syncIconButtonLabel);
	toolbar.querySelectorAll('button svg').forEach(svg => svg.setAttribute('aria-hidden', 'true'));
	// 按鈕可能被複製替換（例如上傳按鈕重新綁定事件），新加入的按鈕也要同步。
	new MutationObserver(records => {
		for (const record of records) {
			if (record.type === 'attributes') {
				syncIconButtonLabel(record.target);
				continue;
			}
			for (const node of record.addedNodes) {
				if (node instanceof Element) {
					[node, ...node.querySelectorAll('button')].forEach(syncIconButtonLabel);
				}
			}
		}
	}).observe(toolbar, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
}

// 原生 <dialog class="modal"> 對話框的鍵盤與焦點：showModal() 讓背景不能操作、焦點留在對話框內；
// 這裡另外處理 Esc 走各自的關閉流程、開啟時焦點進入、關閉後回到開啟它的按鈕。
// 積木包與積木設計器（內含 Blockly 小工具）仍是 div，自己處理焦點；TXT 測試面板另外管理。
const MANAGED_MODALS = [
	{ id: 'backupModal', close: '#backupModal .modal-close' },
	{ id: 'functionSearchModal', close: '#functionSearchModal .modal-close' },
	{ id: 'sampleModal', close: '#sampleModalClose' },
	{ id: 'txtConnectionModal', close: '#txtModalClose' },
	{ id: 'cyberbrickUploadSettingsModal', close: '#cyberbrickUploadSettingsClose' },
];
const modalOpeners = new Map();
let lastFocusOutsideModals = null;

function isModalShown(modal) {
	if (!modal || !modal.isConnected) {
		return false;
	}
	return modal instanceof HTMLDialogElement ? modal.open : getComputedStyle(modal).display !== 'none';
}

function showModalDialog(modal) {
	if (modal && !modal.open) {
		modal.showModal();
	}
}

function closeModalDialog(modal) {
	if (modal?.open) {
		modal.close();
	}
}

function isFocusableAndVisible(element) {
	return Boolean(element) && element.isConnected && element.getClientRects().length > 0 && !element.closest('[hidden]');
}

function getModalFocusTarget(modal) {
	const candidates = modal.querySelectorAll(
		'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
	);
	return Array.from(candidates).find(isFocusableAndVisible) || null;
}

function updateModalCloseLabels() {
	const label = window.languageManager?.getMessage('MODAL_CLOSE_LABEL', 'Close') || 'Close';
	for (const { close } of MANAGED_MODALS) {
		const button = document.querySelector(close);
		if (button) {
			button.setAttribute('aria-label', label);
			button.setAttribute('title', label);
		}
	}
}

function handleManagedModalShown(modal) {
	// 開啟流程可能已先把焦點移進對話框（例如搜尋欄），所以用最後一個在對話框外的焦點當開啟者。
	const active = document.activeElement;
	const opener = active && active !== document.body && !modal.contains(active) ? active : lastFocusOutsideModals;
	if (opener) {
		modalOpeners.set(modal.id, opener);
	}
	// 等開啟流程自己設定焦點（例如搜尋欄）後，焦點仍在外面才移進對話框。
	setTimeout(() => {
		if (!isModalShown(modal) || modal.contains(document.activeElement)) {
			return;
		}
		const content = modal.querySelector('.modal-content') || modal;
		const target = getModalFocusTarget(modal);
		if (target) {
			target.focus();
		} else {
			content.setAttribute('tabindex', '-1');
			content.focus();
		}
	}, 0);
}

function handleManagedModalHidden(modal) {
	const opener = modalOpeners.get(modal.id);
	modalOpeners.delete(modal.id);
	const active = document.activeElement;
	if (active && active !== document.body && !modal.contains(active)) {
		return;
	}
	// 開啟它的按鈕若被收起（例如工具列收合），改回到展開更多動作的按鈕。
	const fallback = document.getElementById('toolbarActionsToggle');
	const target = isFocusableAndVisible(opener) ? opener : isFocusableAndVisible(fallback) ? fallback : null;
	target?.focus();
}

function initModalAccessibility() {
	for (const { id, close } of MANAGED_MODALS) {
		const modal = document.getElementById(id);
		if (!modal) {
			continue;
		}
		// 原生 <dialog> 本身就是 dialog 角色，showModal() 時是 modal；只補上標題關聯。
		const title = modal.querySelector('.modal-header h2[id]');
		if (title && !modal.hasAttribute('aria-labelledby')) {
			modal.setAttribute('aria-labelledby', title.id);
		}
		let wasShown = isModalShown(modal);
		new MutationObserver(() => {
			const shown = isModalShown(modal);
			if (shown === wasShown) {
				return;
			}
			wasShown = shown;
			if (shown) {
				handleManagedModalShown(modal);
			} else {
				handleManagedModalHidden(modal);
			}
		}).observe(modal, { attributes: true, attributeFilter: ['open', 'style', 'class', 'hidden'] });
		// 原生 Esc（close request）也走各自的關閉按鈕，讓收起表單等清理照常執行。
		modal.addEventListener('cancel', event => {
			const closeButton = document.querySelector(close);
			if (closeButton) {
				event.preventDefault();
				closeButton.click();
			}
		});
	}
	updateModalCloseLabels();

	document.addEventListener('focusin', event => {
		const target = event.target instanceof Element ? event.target : null;
		if (target && !target.closest('.modal')) {
			lastFocusOutsideModals = target;
		}
	});

	// 先攔下 Esc 交給各自的關閉按鈕；cancel 事件是沒攔到時（例如連按 Esc）的備援。
	document.addEventListener('keydown', event => {
		if (event.key !== 'Escape' || event.defaultPrevented || isBlocklyTextInputCompositionEvent(event)) {
			return;
		}
		if (typeof Blockly !== 'undefined' && (Blockly.WidgetDiv?.isVisible?.() || Blockly.DropDownDiv?.isVisible?.())) {
			return;
		}
		const open = MANAGED_MODALS.map(entry => ({ entry, modal: document.getElementById(entry.id) })).filter(({ modal }) =>
			isModalShown(modal)
		);
		const top = open[open.length - 1];
		const closeButton = top && document.querySelector(top.entry.close);
		if (closeButton) {
			event.preventDefault();
			closeButton.click();
		}
	});
}

let toolboxClearanceObserver = null;
let observedToolboxElement = null;

/** 把工具箱寬度寫進 CSS 變數，讓浮動工具列只在工具箱右側排列。 */
function updateToolbarToolboxClearance() {
	const workspace = typeof Blockly !== 'undefined' && window.getBlocklyWorkspace ? window.getBlocklyWorkspace() : null;
	const toolbox = workspace && workspace.getToolbox ? workspace.getToolbox() : null;
	const width = toolbox ? Math.ceil(toolbox.getWidth()) : 0;
	document.documentElement.style.setProperty('--blockly-toolbox-width', `${width}px`);

	const element = document.querySelector('.blocklyToolbox');
	if (element !== observedToolboxElement && typeof ResizeObserver !== 'undefined') {
		toolboxClearanceObserver = toolboxClearanceObserver || new ResizeObserver(() => updateToolbarToolboxClearance());
		if (observedToolboxElement) {
			toolboxClearanceObserver.unobserve(observedToolboxElement);
		}
		if (element) {
			toolboxClearanceObserver.observe(element);
		}
		observedToolboxElement = element;
	}
}

window.addEventListener('resize', () => updateToolbarToolboxClearance());

function scheduleBlocklyResize() {
	if (txtVirtualControlsState.resizeFrame) {
		cancelAnimationFrame(txtVirtualControlsState.resizeFrame);
	}
	txtVirtualControlsState.resizeFrame = requestAnimationFrame(() => {
		txtVirtualControlsState.resizeFrame = 0;
		const workspace = typeof Blockly !== 'undefined' ? window.getBlocklyWorkspace() : null;
		if (workspace) {
			Blockly.svgResize(workspace);
		}
	});
}

function clampTxtVirtualControlsPanelWidth(nextWidth, containerWidth = window.innerWidth) {
	const numericWidth = Number.isFinite(nextWidth) ? nextWidth : TXT_VIRTUAL_CONTROLS_PANEL_DEFAULT_WIDTH;
	const maxWidth = Math.max(
		TXT_VIRTUAL_CONTROLS_PANEL_MIN_WIDTH,
		Math.min(
			TXT_VIRTUAL_CONTROLS_PANEL_MAX_WIDTH,
			(containerWidth || window.innerWidth) - TXT_VIRTUAL_CONTROLS_MIN_BLOCKLY_WIDTH - TXT_VIRTUAL_CONTROLS_SPLITTER_WIDTH - 24
		)
	);
	return Math.max(TXT_VIRTUAL_CONTROLS_PANEL_MIN_WIDTH, Math.min(maxWidth, Math.round(numericWidth)));
}

function applyTxtVirtualControlsPanelLayout() {
	const elements = getTxtVirtualControlsElements();
	if (!elements.container) {
		return;
	}

	if (txtVirtualControlsState.panelOpen) {
		txtVirtualControlsState.panelWidth = clampTxtVirtualControlsPanelWidth(
			txtVirtualControlsState.panelWidth,
			elements.container.clientWidth
		);
	}

	const openWidth = txtVirtualControlsState.panelOpen ? txtVirtualControlsState.panelWidth : 0;
	elements.container.style.setProperty('--txt-virtual-controls-panel-width', `${openWidth}px`);
	elements.container.style.setProperty(
		'--txt-virtual-controls-toolbar-offset',
		txtVirtualControlsState.panelOpen ? `${openWidth + TXT_VIRTUAL_CONTROLS_SPLITTER_WIDTH + TXT_VIRTUAL_CONTROLS_TOOLBAR_GAP}px` : '0px'
	);

	if (elements.panel) {
		elements.panel.classList.toggle('open', txtVirtualControlsState.panelOpen);
	}
	if (elements.splitter) {
		elements.splitter.classList.toggle('open', txtVirtualControlsState.panelOpen);
		elements.splitter.setAttribute('aria-hidden', txtVirtualControlsState.panelOpen ? 'false' : 'true');
	}
}

function initTxtVirtualControlsResizeObserver() {
	if (txtVirtualControlsState.resizeObserver || typeof ResizeObserver === 'undefined') {
		return;
	}

	const elements = getTxtVirtualControlsElements();
	if (!elements.blocklyArea) {
		return;
	}

	txtVirtualControlsState.resizeObserver = new ResizeObserver(() => {
		scheduleBlocklyResize();
	});
	txtVirtualControlsState.resizeObserver.observe(elements.blocklyArea);
}

function handleTxtVirtualControlsSplitterPointerDown(event) {
	const elements = getTxtVirtualControlsElements();
	if (!txtVirtualControlsState.panelOpen || !elements.container || !elements.splitter) {
		return;
	}

	event.preventDefault();
	elements.splitter.setPointerCapture?.(event.pointerId);
	txtVirtualControlsState.panelResize = {
		pointerId: event.pointerId,
		containerWidth: elements.container.clientWidth,
		containerRight: elements.container.getBoundingClientRect().right,
	};
	document.body.classList.add('txt-virtual-controls-resizing');
	window.addEventListener('pointermove', handleTxtVirtualControlsSplitterPointerMove);
	window.addEventListener('pointerup', handleTxtVirtualControlsSplitterPointerUp, { once: true });
	window.addEventListener('pointercancel', handleTxtVirtualControlsSplitterPointerUp, { once: true });
}

function handleTxtVirtualControlsSplitterPointerMove(event) {
	if (!txtVirtualControlsState.panelResize) {
		return;
	}

	txtVirtualControlsState.panelWidth = clampTxtVirtualControlsPanelWidth(
		txtVirtualControlsState.panelResize.containerRight - event.clientX,
		txtVirtualControlsState.panelResize.containerWidth
	);
	applyTxtVirtualControlsPanelLayout();
	scheduleBlocklyResize();
}

function handleTxtVirtualControlsSplitterPointerUp() {
	window.removeEventListener('pointermove', handleTxtVirtualControlsSplitterPointerMove);
	const elements = getTxtVirtualControlsElements();
	if (elements.splitter && txtVirtualControlsState.panelResize?.pointerId !== undefined) {
		elements.splitter.releasePointerCapture?.(txtVirtualControlsState.panelResize.pointerId);
	}
	txtVirtualControlsState.panelResize = null;
	document.body.classList.remove('txt-virtual-controls-resizing');
	scheduleBlocklyResize();
}

function setTxtVirtualControlsPanelOpen(isOpen) {
	txtVirtualControlsState.panelOpen = Boolean(isOpen && isTxtVirtualBoard(getCurrentBoardId()));
	const elements = getTxtVirtualControlsElements();
	applyTxtVirtualControlsPanelLayout();
	if (elements.toggleButton) {
		elements.toggleButton.classList.toggle('active', txtVirtualControlsState.panelOpen);
		elements.toggleButton.setAttribute('aria-expanded', txtVirtualControlsState.panelOpen ? 'true' : 'false');
	}
	scheduleBlocklyResize();
}

function updateTxtVirtualControlsTexts() {
	const elements = getTxtVirtualControlsElements();
	if (!elements.panel) {
		return;
	}

	if (elements.toggleButton) {
		elements.toggleButton.title = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_TOGGLE_TITLE', 'Toggle TXT virtual controls');
	}
	if (elements.title) {
		elements.title.textContent = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_TITLE', 'TXT Virtual Controls');
	}
	if (elements.modeBadge) {
		elements.modeBadge.textContent =
			txtVirtualControlsState.document.canvas.mode === 'running'
				? formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_MODE_RUNNING', 'Running')
				: formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_MODE_EDITING', 'Editing');
	}
	if (elements.addButton) {
		elements.addButton.textContent = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_ADD_BUTTON', 'Add Button');
	}
	if (elements.emptyState) {
		elements.emptyState.textContent = formatVirtualControlMessage(
			'TXT_VIRTUAL_CONTROLS_EMPTY_STATE',
			'Create a virtual button here, then read it from Blockly blocks.'
		);
	}
	if (elements.canvasHint) {
		elements.canvasHint.textContent =
			txtVirtualControlsState.document.canvas.mode === 'running'
				? formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_RUNNING_HINT', 'Buttons are locked in place while the TXT program is running.')
				: formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_EDITING_HINT', 'Drag buttons to reposition them. Button size follows the display name.');
	}
	if (elements.inspectorEmpty) {
		elements.inspectorEmpty.textContent = formatVirtualControlMessage(
			'TXT_VIRTUAL_CONTROLS_SELECT_PROMPT',
			'Select a virtual button to edit its name and colors.'
		);
	}
	if (elements.nameLabel) {
		elements.nameLabel.textContent = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_NAME_LABEL', 'Display name');
	}
	if (elements.identifierLabel) {
		elements.identifierLabel.textContent = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_IDENTIFIER_LABEL', 'Identifier');
	}
	if (elements.backgroundLabel) {
		elements.backgroundLabel.textContent = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_BACKGROUND_LABEL', 'Button color');
	}
	if (elements.textLabel) {
		elements.textLabel.textContent = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_TEXT_LABEL', 'Text color');
	}
	if (elements.deleteButton) {
		elements.deleteButton.textContent = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_DELETE_BUTTON', 'Delete Button');
	}
}

function renderTxtVirtualControlsInspector() {
	const elements = getTxtVirtualControlsElements();
	const selectedControl = getSelectedTxtVirtualControl();
	const isRunning = txtVirtualControlsState.document.canvas.mode === 'running';

	if (!elements.inspector || !elements.inspectorEmpty) {
		return;
	}

	elements.inspector.classList.toggle('hidden', !selectedControl);
	elements.inspectorEmpty.classList.toggle('hidden', Boolean(selectedControl));

	if (!selectedControl) {
		return;
	}

	if (elements.nameInput) {
		elements.nameInput.value = selectedControl.displayName;
		elements.nameInput.disabled = isRunning;
	}
	if (elements.backgroundInput) {
		const selectedStyle = getTxtVirtualControlEffectiveStyleForControl(selectedControl);
		elements.backgroundInput.value = selectedStyle.backgroundColor;
		elements.backgroundInput.disabled = isRunning;
	}
	if (elements.textInput) {
		const selectedStyle = getTxtVirtualControlEffectiveStyleForControl(selectedControl);
		elements.textInput.value = selectedStyle.textColor;
		elements.textInput.disabled = isRunning;
	}
	if (elements.identifierValue) {
		elements.identifierValue.textContent = selectedControl.identifier;
	}
	if (elements.deleteButton) {
		elements.deleteButton.disabled = isRunning;
	}
}

function renderTxtVirtualControlsCanvas() {
	const elements = getTxtVirtualControlsElements();
	if (!elements.canvas || !elements.emptyState) {
		return;
	}

	const controls = txtVirtualControlsState.document.controls;
	elements.canvas.replaceChildren();
	elements.emptyState.classList.toggle('hidden', controls.length > 0);

	controls.forEach(control => {
		const effectiveStyle = getTxtVirtualControlEffectiveStyleForControl(control);
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'txt-virtual-control-button';
		button.dataset.stableId = control.stableId;
		button.dataset.identifier = control.identifier;
		button.textContent = control.displayName;
		button.style.left = `${control.position.x}px`;
		button.style.top = `${control.position.y}px`;
		button.style.width = `${control.size.width}px`;
		button.style.height = `${control.size.height}px`;
		button.style.backgroundColor = effectiveStyle.backgroundColor;
		button.style.color = effectiveStyle.textColor;
		button.classList.toggle('selected', txtVirtualControlsState.selectedStableId === control.stableId);
		button.classList.toggle('running', txtVirtualControlsState.document.canvas.mode === 'running');
		button.classList.toggle('pressed', Boolean(txtVirtualControlsState.pressedStates[control.stableId]));
		button.setAttribute('aria-label', buildTxtVirtualControlButtonAriaLabel(control));
		button.title = getTxtVirtualControlButtonTitle(control);
		button.addEventListener('pointerdown', event => handleTxtVirtualControlPointerDown(event, control.stableId));
		elements.canvas.appendChild(button);
	});
}

function renderTxtVirtualControlsPanel() {
	const elements = getTxtVirtualControlsElements();
	if (!elements.panel) {
		return;
	}

	const isTxtBoard = isTxtVirtualBoard(getCurrentBoardId());
	const isRunning = txtVirtualControlsState.document.canvas.mode === 'running';
	if (elements.toggleContainer) {
		elements.toggleContainer.style.display = isTxtBoard ? 'flex' : 'none';
	}
	if (!isTxtBoard) {
		setTxtVirtualControlsPanelOpen(false);
		return;
	}
	elements.panel.classList.toggle('running', isRunning);
	elements.panel.classList.toggle('editing', !isRunning);
	if (elements.modeBadge) {
		elements.modeBadge.classList.toggle('running', isRunning);
		elements.modeBadge.classList.toggle('editing', !isRunning);
	}
	if (elements.canvas) {
		elements.canvas.classList.toggle('running', isRunning);
		elements.canvas.classList.toggle('editing', !isRunning);
	}

	applyTxtVirtualControlsPanelLayout();
	updateTxtVirtualControlsTexts();
	if (elements.addButton) {
		elements.addButton.disabled = isRunning;
	}
	renderTxtVirtualControlsCanvas();
	renderTxtVirtualControlsInspector();
	const hasInvalidReferences = txtVirtualControlsState.invalidReferences.length > 0;
	elements.panel.classList.toggle('has-invalid-references', hasInvalidReferences);
	if (elements.toggleButton) {
		elements.toggleButton.classList.toggle('has-invalid-references', hasInvalidReferences);
	}
}

function refreshTxtVirtualControlsUI() {
	if (!txtVirtualControlsState.initialized) {
		return;
	}
	renderTxtVirtualControlsPanel();
}

function selectTxtVirtualControl(stableId) {
	txtVirtualControlsState.selectedStableId = stableId || null;
	renderTxtVirtualControlsPanel();
}

function createTxtVirtualButtonControl() {
	const nextIndex = txtVirtualControlsState.document.controls.length + 1;
	const displayName = formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_DEFAULT_BUTTON_NAME', 'Button {0}', nextIndex);
	const stableId = generateTxtVirtualControlStableId();
	const identifier = buildTxtVirtualControlIdentifier(displayName, stableId);
	const position = getNextTxtVirtualControlPosition(txtVirtualControlsState.document.controls.length);
	const size = measureTxtVirtualControlSize(displayName);

	txtVirtualControlsState.document.controls.push({
		stableId,
		displayName,
		identifier,
		kind: 'button',
		position,
		size,
		style: normalizeTxtVirtualControlStyle({ themeStyles: {} }),
	});
	selectTxtVirtualControl(stableId);
	refreshTxtVirtualButtonReferences();
	window.saveBlocklyWorkspaceState?.();
}

function deleteSelectedTxtVirtualControl() {
	const selectedControl = getSelectedTxtVirtualControl();
	if (!selectedControl || txtVirtualControlsState.document.canvas.mode === 'running') {
		return;
	}

	const referencedBlocks = getTxtVirtualControlReferenceBlocks(selectedControl.stableId);
	const confirmMessage = referencedBlocks.length > 0
		? formatVirtualControlMessage(
			'TXT_VIRTUAL_CONTROLS_DELETE_CONFIRM_REFERENCED',
			'Delete "{0}"? {1} Blockly block references will become invalid until you choose another button.',
			selectedControl.displayName,
			referencedBlocks.length
		)
		: formatVirtualControlMessage(
			'TXT_VIRTUAL_CONTROLS_DELETE_CONFIRM',
			'Delete virtual button "{0}"?',
			selectedControl.displayName
		);

	showConfirmDialog({
		message: confirmMessage,
		confirmLabel: window.languageManager?.getMessage('CONFIRM_DIALOG_DELETE', 'Delete') || 'Delete',
		destructive: true,
	}).then(confirmed => {
		if (!confirmed) {
			return;
		}

		txtVirtualControlsState.document.controls = txtVirtualControlsState.document.controls.filter(
			control => control.stableId !== selectedControl.stableId
		);
		txtVirtualControlsState.selectedStableId = null;
		delete txtVirtualControlsState.pressedStates[selectedControl.stableId];
		refreshTxtVirtualButtonReferences();
		window.saveBlocklyWorkspaceState?.();
		renderTxtVirtualControlsPanel();
	});
}

function updateSelectedTxtVirtualControl(patch) {
	const selectedControl = getSelectedTxtVirtualControl();
	if (!selectedControl || txtVirtualControlsState.document.canvas.mode === 'running') {
		return;
	}

	Object.assign(selectedControl, patch);
	selectedControl.size = measureTxtVirtualControlSize(selectedControl.displayName);
	refreshTxtVirtualButtonReferences();
	window.saveBlocklyWorkspaceState?.();
	renderTxtVirtualControlsPanel();
}

function commitSelectedTxtVirtualControlName(rawValue, options = {}) {
	const selectedControl = getSelectedTxtVirtualControl();
	if (!selectedControl || txtVirtualControlsState.document.canvas.mode === 'running') {
		return;
	}

	const nextRawDisplayName = typeof rawValue === 'string' ? rawValue : '';
	const hasVisibleText = nextRawDisplayName.trim().length > 0;
	if (!hasVisibleText && options.allowEmptyDraft) {
		return;
	}

	const nextDisplayName = hasVisibleText
		? nextRawDisplayName
		: formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_UNNAMED', 'Button');
	const nextIdentifier = buildTxtVirtualControlIdentifier(nextDisplayName, selectedControl.stableId);
	if (nextDisplayName === selectedControl.displayName && nextIdentifier === selectedControl.identifier) {
		return;
	}

	updateSelectedTxtVirtualControl({
		displayName: nextDisplayName,
		identifier: nextIdentifier,
	});
}

function getTxtVirtualControlReferenceBlocks(stableId) {
	const workspace = typeof Blockly !== 'undefined' ? window.getBlocklyWorkspace() : null;
	if (!workspace) {
		return [];
	}

	return workspace.getBlocksByType('txt_virtual_button_state', false).filter(block => {
		const fieldValue = block.getFieldValue('BUTTON_ID');
		return fieldValue === stableId;
	});
}

function setTxtVirtualButtonReferenceState(block, state) {
	block.txtVirtualButtonReference_ = {
		stableId: state?.stableId || '',
		displayNameSnapshot: state?.displayNameSnapshot || '',
		identifierSnapshot: state?.identifierSnapshot || '',
		status: state?.status === 'valid' ? 'valid' : 'invalid',
	};
	return block.txtVirtualButtonReference_;
}

function getTxtVirtualButtonReferenceState(block) {
	return block.txtVirtualButtonReference_ || setTxtVirtualButtonReferenceState(block, {});
}

function getTxtVirtualButtonDropdownOptions(block) {
	const controls = txtVirtualControlsState.document.controls;
	const pendingLoadReferences = txtVirtualControlsState.pendingLoadButtonReferences || new Map();
	const options = controls.map(control => [control.displayName, control.stableId]);
	const optionValues = new Set(options.map(option => option[1]));

	pendingLoadReferences.forEach((displayNameSnapshot, stableId) => {
		if (!stableId || stableId === '__none__' || optionValues.has(stableId)) {
			return;
		}

		options.unshift([
			formatVirtualControlMessage(
				'TXT_VIRTUAL_CONTROLS_MISSING_OPTION',
				'{0} (missing)',
				displayNameSnapshot || stableId
			),
			stableId,
		]);
		optionValues.add(stableId);
	});

	const currentValue = block?.getFieldValue ? block.getFieldValue('BUTTON_ID') : '';
	if (currentValue && currentValue !== '__none__' && !optionValues.has(currentValue)) {
		const referenceState = getTxtVirtualButtonReferenceState(block);
		options.unshift([
			formatVirtualControlMessage(
				'TXT_VIRTUAL_CONTROLS_MISSING_OPTION',
				'{0} (missing)',
				referenceState.displayNameSnapshot || pendingLoadReferences.get(currentValue) || currentValue
			),
			currentValue,
		]);
		optionValues.add(currentValue);
	}
	if (!optionValues.has('__none__')) {
		options.push([
			formatVirtualControlMessage(
				options.length === 0 ? 'TXT_VIRTUAL_CONTROLS_EMPTY_OPTION' : 'TXT_VIRTUAL_CONTROLS_UNSELECTED_WARNING',
				options.length === 0 ? 'Create a button first' : 'Select a virtual button first.'
			),
			'__none__',
		]);
	}
	return options;
}

function applyTxtVirtualButtonWarning(block, referenceMessage) {
	const orphanMessage =
		typeof window.isInAllowedContext === 'function' && !window.isInAllowedContext(block)
			? window.languageManager?.getMessage('TXT_ORPHAN_WARNING_MULTI') ||
				'This block must be placed inside a "TXT Setup" or "TXT Process" block'
			: '';
	if (typeof window.setTxtBlockWarning === 'function') {
		const warningKeys = window.TXT_WARNING_KEYS || {};
		window.setTxtBlockWarning(block, warningKeys.VIRTUAL_CONTROL || 'txt-virtual-control', referenceMessage || null);
		window.setTxtBlockWarning(block, warningKeys.ORPHAN || 'txt-orphan', orphanMessage || null);
		return;
	}
	const warnings = [referenceMessage, orphanMessage].filter(Boolean);
	block.setWarningText(warnings.length > 0 ? warnings.join('\n') : null);
}

function isTxtProgrammingLanguageActive() {
	return window.currentProgrammingLanguage === 'txt' || window.currentBoard === 'txt';
}

function getTxtMOutputValidationApi() {
	return window.txtMOutputValidation || null;
}

function buildTxtMOutputPreflightSummary(workspace) {
	const validation = getTxtMOutputValidationApi();
	if (!validation || typeof validation.buildPreflightSummary !== 'function') {
		return {
			conflicts: [],
			warnings: [],
			blockWarnings: {},
			canGenerate: true,
			canExport: true,
			canUpload: true,
		};
	}

	return validation.buildPreflightSummary(workspace, { messageProvider: window.languageManager });
}

function applyTxtMOutputConflictWarnings(workspace, mOutputValidation) {
	if (!workspace || typeof window.setTxtBlockWarning !== 'function') {
		return;
	}

	const warningKey = window.TXT_WARNING_KEYS?.M_OUTPUT_CONFLICT || 'txt-m-output-conflict';
	const blocks = workspace.getAllBlocks(false);
	const blockWarnings = mOutputValidation?.blockWarnings || {};
	blocks.forEach(block => {
		if (!block || !['txt_motor_speed', 'txt_motor_stop', 'txt_output'].includes(block.type)) {
			return;
		}
		const warnings = blockWarnings[block.id] || [];
		window.setTxtBlockWarning(block, warningKey, warnings.length > 0 ? warnings.join('\n') : null);
	});
}

function getTxtMOutputBlockedMessage(mOutputValidation, fallbackKey, fallbackMessage) {
	const warningText = (mOutputValidation?.warnings || []).filter(Boolean).join('\n');
	if (warningText) {
		return warningText;
	}
	return window.languageManager?.getMessage(fallbackKey, fallbackMessage) || fallbackMessage;
}

function validateTxtMOutputPreflight(workspace, action, options = {}) {
	const mOutputValidation = buildTxtMOutputPreflightSummary(workspace);
	applyTxtMOutputConflictWarnings(workspace, mOutputValidation);

	if (!isTxtProgrammingLanguageActive()) {
		return mOutputValidation;
	}

	const allowed = action === 'upload' ? mOutputValidation.canUpload : mOutputValidation.canExport && mOutputValidation.canGenerate;
	if (!allowed && options.showToast !== false) {
		const message = getTxtMOutputBlockedMessage(
			mOutputValidation,
			action === 'upload' ? 'TXT_M_OUTPUT_UPLOAD_BLOCKED' : 'TXT_M_OUTPUT_CODE_OUTPUT_BLOCKED',
			action === 'upload'
				? 'TXT M output conflict detected. Fix the highlighted M/O output blocks before running.'
				: 'TXT M output conflict detected. Fix the highlighted M/O output blocks before generating code.'
		);
		toast.show(message, 'warning');
	}

	return mOutputValidation;
}

function refreshTxtVirtualButtonReferenceForBlock(block) {
	if (!block || block.type !== 'txt_virtual_button_state') {
		return null;
	}

	const stableId = block.getFieldValue('BUTTON_ID') === '__none__' ? '' : block.getFieldValue('BUTTON_ID');
	const referencedControl = stableId ? getTxtVirtualControlByStableId(stableId) : null;
	const referenceState = getTxtVirtualButtonReferenceState(block);

	if (!stableId) {
		setTxtVirtualButtonReferenceState(block, {
			...referenceState,
			stableId: '',
			status: 'invalid',
		});
		applyTxtVirtualButtonWarning(
			block,
			formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_UNSELECTED_WARNING', 'Select a virtual button first.')
		);
		return {
			blockId: block.id,
			stableId: '',
			lastKnownDisplayName: referenceState.displayNameSnapshot || undefined,
			reason: 'missing-control',
		};
	}

	if (referencedControl) {
		setTxtVirtualButtonReferenceState(block, {
			stableId,
			displayNameSnapshot: referencedControl.displayName,
			identifierSnapshot: referencedControl.identifier,
			status: 'valid',
		});
		applyTxtVirtualButtonWarning(block, '');
		// stableId 在 rename 前後不變，setValue(stableId) 會直接略過，
		// 因此要直接更新 FieldDropdown 內部值並強制重繪欄位文字。
		const field = block.getField('BUTTON_ID');
		if (field) {
			let matchedOption = null;
			if (typeof field.getOptions === 'function') {
				const opts = field.getOptions(false);
				matchedOption = Array.isArray(opts) ? opts.find(o => o[1] === stableId) : null;
			}

			// 畫面上的名稱已經是最新的就不重繪；按鈕多的專案每次編輯都重繪全部欄位會很慢。
			if (matchedOption && field.getText?.() === matchedOption[0]) {
				return null;
			}

			if (typeof field.doValueUpdate_ === 'function') {
				field.doValueUpdate_(stableId);
			}

			if (matchedOption) {
				field.selectedOption_ = matchedOption;
				field.isDirty_ = true;
			} else if (typeof field.getOptions === 'function') {
				const opts = field.getOptions(false);
				const fallbackMatch = Array.isArray(opts) ? opts.find(o => o[1] === stableId) : null;
				if (fallbackMatch) {
					field.selectedOption_ = fallbackMatch;
					field.isDirty_ = true;
				}
			}

			if (typeof field.forceRerender === 'function') {
				field.forceRerender();
			} else if (block.rendered) {
				block.render();
			}
		} else if (block.rendered) {
			block.render();
		}
		return null;
	}

	const alreadyInvalid = referenceState.status === 'invalid' && referenceState.stableId === stableId;
	setTxtVirtualButtonReferenceState(block, {
		...referenceState,
		stableId,
		status: 'invalid',
	});
	applyTxtVirtualButtonWarning(
		block,
		formatVirtualControlMessage(
			'TXT_VIRTUAL_CONTROLS_INVALID_WARNING',
			'Virtual button "{0}" no longer exists. Choose another button before running.',
			referenceState.displayNameSnapshot || stableId
		)
	);
	if (block.rendered && !alreadyInvalid) {
		block.render();
	}
	return {
		blockId: block.id,
		stableId,
		lastKnownDisplayName: referenceState.displayNameSnapshot || undefined,
		reason: 'missing-control',
	};
}

function refreshTxtVirtualButtonReferences() {
	const workspace = typeof Blockly !== 'undefined' ? window.getBlocklyWorkspace() : null;
	if (!workspace) {
		txtVirtualControlsState.invalidReferences = [];
		refreshTxtVirtualControlsUI();
		return [];
	}

	txtVirtualControlsState.invalidReferences = workspace
		.getBlocksByType('txt_virtual_button_state', false)
		.map(block => refreshTxtVirtualButtonReferenceForBlock(block))
		.filter(Boolean);
	refreshTxtVirtualControlsUI();
	return txtVirtualControlsState.invalidReferences;
}

// 等待重新整理的虛擬按鈕積木；all 表示整個工作區都要。
const txtVirtualButtonRefreshQueue = { scheduled: false, all: false, blocks: new Set() };

/**
 * 把重新整理併成每批事件一次：Blockly 會在同一個工作裡連續派送整批事件（刪 100 個積木就是上百個），
 * 派送時工作區已經是最終狀態，每個事件都重做只是重複。用 microtask 是因為它在整批派送完之後、
 * 畫面更新與下一次點擊或計時器之前執行，不會有人看到過期的狀態，也不用處理工作區在等待期間被換掉。
 * 需要立刻拿到結果的地方（上傳前檢查、改按鈕名稱）仍直接呼叫 refreshTxtVirtualButtonReferences()。
 * @param {Blockly.Block} [block] 只整理這個積木；不給就整理目前工作區的全部虛擬按鈕積木
 */
function scheduleTxtVirtualButtonReferenceRefresh(block) {
	const queue = txtVirtualButtonRefreshQueue;
	if (block) {
		queue.blocks.add(block);
	} else {
		queue.all = true;
	}
	if (queue.scheduled) {
		return;
	}
	queue.scheduled = true;
	queueMicrotask(() => {
		const { all, blocks } = queue;
		queue.scheduled = false;
		queue.all = false;
		queue.blocks = new Set();
		if (all) {
			refreshTxtVirtualButtonReferences();
		}
		// 比較頁、預覽與工具箱的積木不在編輯工作區裡，要各自整理
		const editorWorkspace = all ? window.getBlocklyWorkspace() : null;
		blocks.forEach(pendingBlock => {
			if (!pendingBlock.isDeadOrDying() && (!all || pendingBlock.workspace !== editorWorkspace)) {
				refreshTxtVirtualButtonReferenceForBlock(pendingBlock);
			}
		});
	});
}

function collectTxtVirtualControlPreflight() {
	const invalidReferences = refreshTxtVirtualButtonReferences();
	return {
		valid: invalidReferences.length === 0,
		invalidReferences,
	};
}

function replaceTxtVirtualControlsDocument(document, options = {}) {
	const shouldPreserveExecutionMode = Boolean(
		options.preserveExecutionMode && txtVirtualControlsState.document.canvas.mode === 'running'
	);
	const previousSessionId = txtVirtualControlsState.sessionId;
	const previousPressedStates = { ...(txtVirtualControlsState.pressedStates || {}) };
	const previousActivePressStableId = txtVirtualControlsState.activePressStableId;

	txtVirtualControlsState.document = cloneTxtVirtualControlsDocument(document, { forceEditingMode: true });
	const stableIds = new Set(txtVirtualControlsState.document.controls.map(control => control.stableId));

	if (shouldPreserveExecutionMode && stableIds.size > 0) {
		txtVirtualControlsState.document.canvas.mode = 'running';
		txtVirtualControlsState.sessionId = previousSessionId;
		txtVirtualControlsState.pressedStates = Object.fromEntries(
			txtVirtualControlsState.document.controls.map(control => [control.stableId, Boolean(previousPressedStates[control.stableId])])
		);
		txtVirtualControlsState.activePressStableId =
			previousActivePressStableId && stableIds.has(previousActivePressStableId) && previousPressedStates[previousActivePressStableId]
				? previousActivePressStableId
				: null;
	} else {
		txtVirtualControlsState.sessionId = null;
		txtVirtualControlsState.pressedStates = {};
		txtVirtualControlsState.activePressStableId = null;
	}
}

function applyTxtVirtualControlsDocument(document, options = {}) {
	replaceTxtVirtualControlsDocument(document, options);
	if (!txtVirtualControlsState.document.controls.some(control => control.stableId === txtVirtualControlsState.selectedStableId)) {
		txtVirtualControlsState.selectedStableId = txtVirtualControlsState.document.controls[0]?.stableId || null;
	}
	refreshTxtVirtualButtonReferences();
	renderTxtVirtualControlsPanel();
}

/**
 * 給比較頁套用按鈕差異用（media/js/blockDiffRestore.js；規格 specs/084-txt-controls-diff）。
 * 只提供讀取、整份取代與是否執行中；按鈕的取捨由 txtControlsDiff.plan 算好。
 */
window.txtVirtualControlsBridge = Object.freeze({
	getDocument: () => cloneTxtVirtualControlsDocument(txtVirtualControlsState.document, { forceEditingMode: true }),
	replaceDocument: document => applyTxtVirtualControlsDocument(document),
	isRunning: () => txtVirtualControlsState.document.canvas.mode === 'running',
	isTxtBoard: () => isTxtVirtualBoard(getCurrentBoardId()),
});

function setTxtVirtualControlsExecutionState(mode, sessionId, operationId = null) {
	if (mode === 'running' && operationId) {
		uploadState.activeTxtOperationId = operationId;
		uploadState.stoppingTxtOperationId = null;
	}
	txtVirtualControlsState.document.canvas.mode = mode === 'running' ? 'running' : 'editing';
	txtVirtualControlsState.sessionId = mode === 'running' ? sessionId || null : null;
	if (mode !== 'running') {
		txtVirtualControlsState.activePressStableId = null;
		txtVirtualControlsState.pressedStates = {};
	} else {
		txtVirtualControlsState.pressedStates = Object.fromEntries(
			txtVirtualControlsState.document.controls.map(control => [control.stableId, false])
		);
	}
	renderTxtVirtualControlsPanel();
}

function handleTxtVirtualControlsExecutionBlocked(invalidReferences) {
	txtVirtualControlsState.invalidReferences = Array.isArray(invalidReferences) ? invalidReferences : [];
	refreshTxtVirtualButtonReferences();
	toast.show(
		formatVirtualControlMessage(
			'TXT_VIRTUAL_CONTROLS_BLOCKED_TOAST',
			'Cannot run until every virtual button block points to an existing button.'
		),
		'warning',
		4500
	);
}

function handleTxtVirtualControlsRuntimeError(message) {
	setTxtVirtualControlsExecutionState('editing');
	toast.show(
		formatVirtualControlMessage('TXT_VIRTUAL_CONTROLS_RUNTIME_ERROR', 'Virtual controls stopped: {0}', message || 'runtime error'),
		'error',
		5000
	);
}

function handleTxtVirtualControlPointerDown(event, stableId) {
	const control = getTxtVirtualControlByStableId(stableId);
	if (!control) {
		return;
	}

	selectTxtVirtualControl(stableId);
	if (txtVirtualControlsState.document.canvas.mode === 'running') {
		event.preventDefault();
		if (txtVirtualControlsState.activePressStableId !== stableId) {
			txtVirtualControlsState.activePressStableId = stableId;
			txtVirtualControlsState.pressedStates[stableId] = true;
			renderTxtVirtualControlsCanvas();
			vscode.postMessage({
				command: 'txtVirtualControlStateChanged',
				stableId,
				pressed: true,
				sessionId: txtVirtualControlsState.sessionId,
			});
		}
		window.addEventListener('pointerup', releaseActiveTxtVirtualControlPress, { once: true });
		window.addEventListener('pointercancel', releaseActiveTxtVirtualControlPress, { once: true });
		return;
	}

	const elements = getTxtVirtualControlsElements();
	if (!elements.canvas) {
		return;
	}

	txtVirtualControlsState.drag = {
		stableId,
		startX: event.clientX,
		startY: event.clientY,
		originX: control.position.x,
		originY: control.position.y,
		canvasWidth: elements.canvas.clientWidth,
		canvasHeight: elements.canvas.clientHeight,
		moved: false,
	};
	window.addEventListener('pointermove', handleTxtVirtualControlPointerMove);
	window.addEventListener('pointerup', handleTxtVirtualControlPointerUp, { once: true });
	window.addEventListener('pointercancel', handleTxtVirtualControlPointerUp, { once: true });
}

function releaseActiveTxtVirtualControlPress() {
	const stableId = txtVirtualControlsState.activePressStableId;
	if (!stableId) {
		return;
	}
	txtVirtualControlsState.activePressStableId = null;
	txtVirtualControlsState.pressedStates[stableId] = false;
	renderTxtVirtualControlsCanvas();
	vscode.postMessage({
		command: 'txtVirtualControlStateChanged',
		stableId,
		pressed: false,
		sessionId: txtVirtualControlsState.sessionId,
	});
}

function handleTxtVirtualControlPointerMove(event) {
	if (!txtVirtualControlsState.drag) {
		return;
	}

	const control = getTxtVirtualControlByStableId(txtVirtualControlsState.drag.stableId);
	if (!control) {
		return;
	}

	const deltaX = event.clientX - txtVirtualControlsState.drag.startX;
	const deltaY = event.clientY - txtVirtualControlsState.drag.startY;
	txtVirtualControlsState.drag.moved = txtVirtualControlsState.drag.moved || Math.abs(deltaX) > 2 || Math.abs(deltaY) > 2;
	control.position.x = Math.max(
		0,
		Math.min(txtVirtualControlsState.drag.canvasWidth - control.size.width, txtVirtualControlsState.drag.originX + deltaX)
	);
	control.position.y = Math.max(
		0,
		Math.min(txtVirtualControlsState.drag.canvasHeight - control.size.height, txtVirtualControlsState.drag.originY + deltaY)
	);
	renderTxtVirtualControlsCanvas();
}

function handleTxtVirtualControlPointerUp() {
	window.removeEventListener('pointermove', handleTxtVirtualControlPointerMove);
	if (txtVirtualControlsState.drag?.moved) {
		window.saveBlocklyWorkspaceState?.();
	}
	txtVirtualControlsState.drag = null;
	renderTxtVirtualControlsInspector();
}

function initTxtVirtualControlsUI() {
	if (txtVirtualControlsState.initialized) {
		refreshTxtVirtualControlsUI();
		return;
	}

	txtVirtualControlsState.initialized = true;
	const elements = getTxtVirtualControlsElements();
	applyTxtVirtualControlsPanelLayout();
	if (elements.toggleButton) {
		elements.toggleButton.addEventListener('click', () => setTxtVirtualControlsPanelOpen(!txtVirtualControlsState.panelOpen));
	}
	if (elements.splitter) {
		elements.splitter.addEventListener('pointerdown', handleTxtVirtualControlsSplitterPointerDown);
	}
	if (elements.panel) {
		elements.panel.addEventListener('transitionend', event => {
			if (event.propertyName === 'width' || event.propertyName === 'flex-basis') {
				scheduleBlocklyResize();
			}
		});
	}
	initTxtVirtualControlsResizeObserver();
	if (elements.addButton) {
		elements.addButton.addEventListener('click', createTxtVirtualButtonControl);
	}
	if (elements.nameInput) {
		elements.nameInput.addEventListener('compositionstart', () => {
			txtVirtualControlsState.nameInputComposing = true;
		});
		elements.nameInput.addEventListener('compositionend', () => {
			txtVirtualControlsState.nameInputComposing = false;
		});
		elements.nameInput.addEventListener('input', event => {
			if (event.isComposing || txtVirtualControlsState.nameInputComposing) {
				return;
			}
			commitSelectedTxtVirtualControlName(event.target.value, { allowEmptyDraft: true });
		});
		elements.nameInput.addEventListener('blur', event => {
			txtVirtualControlsState.nameInputComposing = false;
			commitSelectedTxtVirtualControlName(event.target.value);
		});
	}
	if (elements.backgroundInput) {
		elements.backgroundInput.addEventListener('input', event => {
			const selectedControl = getSelectedTxtVirtualControl();
			if (!selectedControl) {
				return;
			}
			setTxtVirtualControlThemeStyle(selectedControl, {
				backgroundColor: event.target.value,
			});
			updateSelectedTxtVirtualControl({
				style: selectedControl.style,
			});
		});
	}
	if (elements.textInput) {
		elements.textInput.addEventListener('input', event => {
			const selectedControl = getSelectedTxtVirtualControl();
			if (!selectedControl) {
				return;
			}
			setTxtVirtualControlThemeStyle(selectedControl, {
				textColor: event.target.value,
			});
			updateSelectedTxtVirtualControl({
				style: selectedControl.style,
			});
		});
	}
	if (elements.deleteButton) {
		elements.deleteButton.addEventListener('click', deleteSelectedTxtVirtualControl);
	}

	window.getTxtVirtualButtonDropdownOptions = getTxtVirtualButtonDropdownOptions;
	window.setTxtVirtualButtonReferenceState = setTxtVirtualButtonReferenceState;
	window.getTxtVirtualButtonReferenceState = getTxtVirtualButtonReferenceState;
	window.scheduleTxtVirtualButtonReferenceRefresh = scheduleTxtVirtualButtonReferenceRefresh;
	window.refreshTxtVirtualButtonReferences = refreshTxtVirtualButtonReferences;
	window.collectTxtVirtualControlPreflight = collectTxtVirtualControlPreflight;
	window.getTxtVirtualControlsForSave = () => cloneTxtVirtualControlsDocument(txtVirtualControlsState.document, { forceEditingMode: true });
	window.applyTxtVirtualControlsDocument = applyTxtVirtualControlsDocument;
	window.setTxtVirtualControlsExecutionState = setTxtVirtualControlsExecutionState;
	window.handleTxtVirtualControlsExecutionBlocked = handleTxtVirtualControlsExecutionBlocked;
	window.handleTxtVirtualControlsRuntimeError = handleTxtVirtualControlsRuntimeError;

	renderTxtVirtualControlsPanel();
}

/**
 * 根據當前程式語言生成程式碼
 * @param {Blockly.Workspace} workspace - Blockly 工作區
 * @returns {string} 生成的程式碼
 */
function generateCode(workspace) {
	const lang = window.currentProgrammingLanguage;
	if (lang === 'micropython' && window.micropythonGenerator) {
		log.info('[blockly] 使用 MicroPython 生成器生成程式碼');
		return window.micropythonGenerator.workspaceToCode(workspace);
	}
	if (lang === 'txt' && window.txtGenerator) {
		log.info('[blockly] 使用 TXT 生成器生成程式碼');
		return window.txtGenerator.workspaceToCode(workspace);
	}
	log.info('[blockly] 使用 Arduino 生成器生成程式碼');
	return window.arduinoGenerator.workspaceToCode(workspace);
}

/** 上一次 generateCode() 得到的函式庫與編譯設定；每個 updateCode 訊息都要帶，否則 platformio.ini 不會同步 */
function getGeneratedBuildSettings() {
	const generator = getCurrentGenerator();
	return {
		lib_deps: generator.lib_deps_ || [],
		build_flags: generator.build_flags_ || [],
		lib_ldf_mode: generator.lib_ldf_mode_ || null,
	};
}

/**
 * 獲取當前使用的生成器
 * @returns {Blockly.Generator} 當前的程式碼生成器
 */
function getCurrentGenerator() {
	const lang = window.currentProgrammingLanguage;
	if (lang === 'micropython' && window.micropythonGenerator) {
		log.info('[blockly] 取得 MicroPython 生成器');
		return window.micropythonGenerator;
	}
	if (lang === 'txt' && window.txtGenerator) {
		log.info('[blockly] 取得 TXT 生成器');
		return window.txtGenerator;
	}
	log.info('[blockly] 取得 Arduino 生成器');
	return window.arduinoGenerator;
}

/**
 * 請擴充套件寫入具名備份，並等到真的寫好才回報成功。
 * 會清空或取代工作區的動作（切換板子、載入範例）都要先等到 success。
 */
const workspaceBackup = {
	TIMEOUT_MS: 15000,
	/** @type {Map<string, Array<(result: { success: boolean, error?: string }) => void>>} */
	pending: new Map(),

	/**
	 * @param {object} message createBackup 訊息（至少要有 name）
	 * @returns {Promise<{ success: boolean, error?: string }>}
	 */
	request: function (message) {
		return new Promise(resolve => {
			const waiting = this.pending.get(message.name) || [];
			const timer = setTimeout(() => finish({ success: false, error: this.failureText('timeout') }), this.TIMEOUT_MS);
			const finish = result => {
				clearTimeout(timer);
				const index = waiting.indexOf(finish);
				if (index >= 0) waiting.splice(index, 1);
				if (waiting.length === 0) this.pending.delete(message.name);
				resolve(result);
			};
			waiting.push(finish);
			this.pending.set(message.name, waiting);
			vscode.postMessage(message);
		});
	},

	/** 收到 backupCreated 時呼叫；名稱被拒絕的回覆不帶 name，算在最早的那個請求上 */
	settle: function (message) {
		const waiting = message.name ? this.pending.get(message.name) : [...this.pending.values()][0];
		waiting?.[0]?.({
			success: message.success === true,
			error: message.success === true ? undefined : message.error || this.failureText('unknown'),
		});
	},

	failureText: function (reason) {
		const template = window.languageManager?.getMessage('BACKUP_ERROR_CREATE_FAILED', 'Failed to create backup: {0}');
		return (template || 'Failed to create backup: {0}').replace('{0}', reason);
	},

	/**
	 * 用時間命名立刻備份：成功時顯示備份名稱，失敗時顯示原因。
	 * @returns {Promise<boolean>} false 表示沒有備份成功，呼叫端必須停下來
	 */
	backUpNow: async function (state, board) {
		const name = quickBackup.generateBackupName();
		const result = await this.request(
			appendTxtVirtualControlsPayload({ command: 'createBackup', name, state, board, theme: currentTheme, isQuickBackup: true }, board)
		);
		if (!result.success) {
			toast.show(result.error, 'error', 6000);
			return false;
		}
		const template = window.languageManager?.getMessage('BACKUP_QUICK_SAVE_SUCCESS', '備份已儲存：{0}') || '備份已儲存：{0}';
		toast.show(template.replace('{0}', name), 'success');
		return true;
	},
};

/**
 * 快速備份功能（Ctrl+S / Cmd+S）
 * 提供即時備份工作區的快捷鍵功能
 */
const quickBackup = {
	/** 上次成功備份的時間戳（毫秒） */
	lastSaveTime: 0,

	/** 節流冷卻時間（毫秒），預設 3000ms */
	COOLDOWN_MS: 3000,

	/**
	 * 初始化快速備份功能
	 * 綁定 Ctrl+S (Windows/Linux) 和 Cmd+S (macOS) 鍵盤事件
	 */
	init: function () {
		document.addEventListener('keydown', e => {
			if (shouldBypassGlobalKeyboardShortcut(e)) {
				return;
			}
			if ((e.ctrlKey || e.metaKey) && e.key === 's') {
				e.preventDefault(); // 阻止瀏覽器預設的「儲存網頁」對話框
				this.performQuickSave();
			}
		});
		log.info('快速備份功能已初始化 (Ctrl+S / Cmd+S)');
	},

	/**
	 * 檢查是否可以執行備份（節流檢查）
	 * @returns {boolean} true 表示可以備份，false 表示在冷卻期間
	 */
	canSave: function () {
		const now = Date.now();
		return now - this.lastSaveTime >= this.COOLDOWN_MS;
	},

	/**
	 * 記錄備份時間戳
	 */
	recordSave: function () {
		this.lastSaveTime = Date.now();
	},

	/**
	 * 生成備份名稱（格式：backup_YYYYMMDD_HHMMSS）
	 * @returns {string} 備份名稱
	 */
	generateBackupName: function () {
		const now = new Date();
		const pad = n => String(n).padStart(2, '0');
		return `backup_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(
			now.getMinutes()
		)}${pad(now.getSeconds())}`;
	},

	/**
	 * 執行快速備份
	 */
	performQuickSave: async function () {
		// 1. 節流檢查
		if (!this.canSave()) {
			const message = window.languageManager
				? window.languageManager.getMessage('BACKUP_QUICK_SAVE_COOLDOWN', '請稍候，上次備份剛完成')
				: '請稍候，上次備份剛完成';
			toast.show(message, 'warning');
			log.info('快速備份：冷卻期間，跳過備份');
			return;
		}

		// 2. 空工作區檢查
		const workspace = window.getBlocklyWorkspace();
		if (!workspace) {
			log.warn('快速備份：無法取得工作區');
			return;
		}

		const state = Blockly.serialization.workspaces.save(workspace);
		const boardId = document.getElementById('boardSelect')?.value || 'arduino_uno';
		if ((!state || !state.blocks || !state.blocks.blocks || state.blocks.blocks.length === 0) && !hasTxtVirtualControlsData()) {
			const message = window.languageManager
				? window.languageManager.getMessage('BACKUP_QUICK_SAVE_EMPTY', '工作區為空，不需要備份')
				: '工作區為空，不需要備份';
			toast.show(message, 'warning');
			log.info('快速備份：工作區為空，跳過備份');
			return;
		}

		// 3. 冷卻從送出時開始算；寫入失敗就解除，讓使用者可以馬上再試
		this.recordSave();
		if (!(await workspaceBackup.backUpNow(state, boardId))) {
			this.lastSaveTime = 0;
		}
	},
};

/**
 * 動態生成開發板選擇下拉選單選項
 */
function populateBoardOptions() {
	const boardSelect = document.getElementById('boardSelect');
	if (!boardSelect) {
		log.warn('找不到開發板選擇下拉選單元素');
		return;
	}

	// 清空現有選項
	boardSelect.replaceChildren();

	// 添加 "None" 選項
	const noneOption = document.createElement('option');
	noneOption.value = 'none';
	noneOption.textContent = 'None';
	boardSelect.appendChild(noneOption);

	// 從 BOARD_CONFIGS 動態生成選項
	if (window.BOARD_CONFIGS) {
		Object.keys(window.BOARD_CONFIGS).forEach(boardKey => {
			const boardConfig = window.BOARD_CONFIGS[boardKey];
			const option = document.createElement('option');
			option.value = boardKey;
			option.textContent = boardConfig.name;
			boardSelect.appendChild(option);
		});
	} else {
		log.warn('無法找到 BOARD_CONFIGS 物件，無法動態生成開發板選項');
	}

	// 設定預設選擇
	if (window.currentBoard && boardSelect.querySelector(`option[value="${window.currentBoard}"]`)) {
		boardSelect.value = window.currentBoard;
	} else {
		boardSelect.value = 'none';
	}
}

/**
 * 動態生成語言選單選項。原生 <select>（appearance: base-select）由瀏覽器處理鍵盤與無障礙；
 * 第一個子元素是顯示地球圖示的 <button>，重建選項時保留。
 */
function populateLanguageSelect() {
	const select = document.getElementById('languageSelect');
	if (!select) {
		log.warn('找不到語言選單元素');
		return;
	}

	const languageManager = window.languageManager;
	if (!languageManager) {
		log.warn('語言管理器尚未載入，無法更新語言選單');
		return;
	}

	select.querySelectorAll('option').forEach(option => option.remove());
	LANGUAGE_OPTIONS.forEach(option => {
		const optionEl = document.createElement('option');
		optionEl.value = option.code;
		optionEl.textContent = option.isAuto ? languageManager.getMessage('LANGUAGE_AUTO', 'Auto (follow VS Code)') : option.nativeName;
		select.appendChild(optionEl);
	});

	updateLanguageSelectionUI();
}

/**
 * 讓語言選單顯示目前的語言偏好
 */
function updateLanguageSelectionUI() {
	const select = document.getElementById('languageSelect');
	if (select && select.value !== currentLanguagePreference) {
		select.value = currentLanguagePreference;
	}
}

/**
 * 套用語言更新（偏好 + 解析後語言）
 */
async function applyLanguageUpdate(languagePreference, resolvedLanguage) {
	const previousPreference = currentLanguagePreference;
	const targetPreference = languagePreference || 'auto';
	const targetLanguage = resolvedLanguage || currentResolvedLanguage;
	if (window.languageManager && targetLanguage) {
		const switched = await window.languageManager.setLanguage(targetLanguage);
		if (!switched) {
			currentLanguagePreference = previousPreference;
			updateLanguageSelectionUI();
			return false;
		}
	}
	currentLanguagePreference = targetPreference;
	currentResolvedLanguage = targetLanguage;
	updateLanguageSelectionUI();
	return true;
}

/**
 * 重新載入工作區以套用最新語言
 */
async function refreshWorkspaceForLanguage() {
	const workspace = typeof Blockly !== 'undefined' ? window.getBlocklyWorkspace() : null;
	if (!workspace) {
		return;
	}

	if (isLanguageSwitchReloading) {
		return;
	}

	if (typeof workspace.isDragging === 'function' && workspace.isDragging()) {
		if (pendingLanguageReloadTimer) clearTimeout(pendingLanguageReloadTimer);
		return new Promise((resolve, reject) => {
			pendingLanguageReloadTimer = setTimeout(() => {
				pendingLanguageReloadTimer = null;
				refreshWorkspaceForLanguage().then(resolve, reject);
			}, 200);
		});
	}

	try {
		isLanguageSwitchReloading = true;
		const state = Blockly.serialization.workspaces.save(workspace);
		if (typeof window.rebuildEditorWorkspaceForLanguage === 'function') {
			await window.rebuildEditorWorkspaceForLanguage(state);
			return true;
		}
		const eventsWereEnabled = Blockly.Events?.isEnabled ? Blockly.Events.isEnabled() : false;

		if (eventsWereEnabled && Blockly.Events?.disable) {
			Blockly.Events.disable();
		}

		workspace.clear();
		migrateWorkspaceState(state);
		withCyberBrickNameHydrationScope(() => window.blocklyRuntime.loadWorkspaceState(state, workspace));
		window.blocklyRuntime.repairRequiredMainBlockDisabledReasons(workspace);
		rebuildPwmConfig(workspace);
		workspace.render();

		if (eventsWereEnabled && Blockly.Events?.enable) {
			Blockly.Events.enable();
		}
		return true;
	} catch (error) {
		log.warn('語言切換後重載工作區失敗:', error);
		throw error;
	} finally {
		isLanguageSwitchReloading = false;
	}
}

window.rebuildBlocklyForLanguage = refreshWorkspaceForLanguage;

/**
 * 處理語言選單點擊
 */
async function handleLanguageSelection(languageCode) {
	if (!languageCode) {
		return;
	}

	if (languageCode !== 'auto') {
		const switched = await applyLanguageUpdate(languageCode, languageCode);
		if (!switched) {
			return;
		}
	} else {
		currentLanguagePreference = 'auto';
		updateLanguageSelectionUI();
	}

	vscode.postMessage({
		command: 'updateLanguage',
		language: languageCode,
	});
}

function updateToolbarActionsText() {
	const toggleButton = document.getElementById('toolbarActionsToggle');
	if (!toggleButton) {
		return;
	}
	const languageManager = window.languageManager;
	const label = toolbarActionsExpanded
		? languageManager?.getMessage('TOOLBAR_ACTIONS_COLLAPSE', 'Show fewer actions') || 'Show fewer actions'
		: languageManager?.getMessage('TOOLBAR_ACTIONS_EXPAND', 'Show more actions') || 'Show more actions';
	toggleButton.title = label;
	toggleButton.setAttribute('aria-label', label);
}

function setToolbarActionsExpanded(isExpanded, options = {}) {
	const secondaryActions = document.getElementById('toolbarSecondaryActions');
	const toggleButton = document.getElementById('toolbarActionsToggle');
	if (!secondaryActions || !toggleButton) {
		return;
	}

	toolbarActionsExpanded = isExpanded;
	secondaryActions.hidden = !isExpanded;
	toggleButton.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
	updateToolbarActionsText();

	if (options.persist) {
		const currentState = vscode.getState() || {};
		vscode.setState({
			...currentState,
			[TOOLBAR_EXPANDED_STATE_KEY]: isExpanded,
		});
		vscode.postMessage({
			command: 'toolbarActionsStateChanged',
			expanded: isExpanded,
		});
	}
}

function initToolbarActions() {
	const toggleButton = document.getElementById('toolbarActionsToggle');
	if (!toggleButton) {
		return;
	}
	toggleButton.addEventListener('click', () => {
		setToolbarActionsExpanded(!toolbarActionsExpanded, { persist: true });
	});
	setToolbarActionsExpanded(toolbarActionsExpanded);
}

/**
 * 更新主編輯視窗的UI文字為多語言版本
 */
function updateEditorUITexts() {
	// 獲取語言管理器
	const languageManager = window.languageManager;
	if (!languageManager) {
		log.warn('語言管理器尚未載入，無法更新主編輯視窗文字');
		return;
	}

	updateModalCloseLabels();

	// 更新主題切換按鈕title屬性
	const themeToggle = document.getElementById('themeToggle');
	if (themeToggle) {
		themeToggle.setAttribute('title', languageManager.getMessage('THEME_TOGGLE', '切換主題'));
	}

	// 語言選單只有圖示，名稱同時寫在 title 與 aria-label
	const languageSelect = document.getElementById('languageSelect');
	if (languageSelect) {
		const label = languageManager.getMessage('LANGUAGE_SELECT_TOOLTIP', 'Select Language');
		languageSelect.setAttribute('title', label);
		languageSelect.setAttribute('aria-label', label);
	}

	const provideFeedbackButton = document.getElementById('provideFeedbackButton');
	if (provideFeedbackButton) {
		const label = languageManager.getMessage('FEEDBACK_PROVIDE_ACTION', 'Provide feedback');
		provideFeedbackButton.title = label;
		provideFeedbackButton.setAttribute('aria-label', label);
	}
	updateToolbarActionsText();

	// 更新語言下拉選單內容
	populateLanguageSelect();

	// 更新選擇開發板標籤文字
	const boardSelectLabel = document.getElementById('boardSelectLabel');
	if (boardSelectLabel) {
		boardSelectLabel.textContent = languageManager.getMessage('BOARD_SELECT_LABEL', '選擇開發板：');
	}

	updateCyberBrickUploadSettingsTexts();

	// 更新實驗積木提示文字
	if (window.experimentalBlocksNotice) {
		try {
			if (typeof window.experimentalBlocksNotice.updateTexts === 'function') {
				window.experimentalBlocksNotice.updateTexts();
			} else {
				log.warn('[實驗積木] experimentalBlocksNotice.updateTexts 不是函式');
			}
		} catch (e) {
			log.error('[實驗積木] 更新實驗積木提示文字時發生錯誤:', e);
		}
	}
}

/**
 * 更新備份管理視窗的文字為多語言版本
 */
function updateBackupModalTexts() {
	// 獲取語言管理器
	const languageManager = window.languageManager;
	if (!languageManager) {
		log.warn('語言管理器尚未載入，無法更新備份管理視窗文字');
		return;
	}

	const setText = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.textContent = value;
		}
	};

	const setPlaceholder = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.placeholder = value;
		}
	};

	const setTitle = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.title = value;
		}
	};

	// 更新標題和按鈕
	setText('backupModalTitle', languageManager.getMessage('BACKUP_MANAGER_TITLE', '備份管理'));
	setText('createBackupBtn', languageManager.getMessage('BACKUP_CREATE_NEW', '建立新備份'));
	setText('backupNameLabel', languageManager.getMessage('BACKUP_NAME_LABEL', '備份名稱：'));
	setPlaceholder('backupName', languageManager.getMessage('BACKUP_NAME_PLACEHOLDER', '輸入備份名稱'));
	setText('confirmBackupBtn', languageManager.getMessage('BACKUP_CONFIRM', '確認'));
	setText('cancelBackupBtn', languageManager.getMessage('BACKUP_CANCEL', '取消'));
	setText('backupOverwriteReplaceBtn', languageManager.getMessage('BACKUP_OVERWRITE_REPLACE', '取代'));
	setText('backupOverwriteCancelBtn', languageManager.getMessage('BACKUP_CANCEL', '取消'));
	setText('backupListTitle', languageManager.getMessage('BACKUP_LIST_TITLE', '備份列表'));
	setText('emptyBackupMessage', languageManager.getMessage('BACKUP_LIST_EMPTY', '尚無備份'));
	setText('backupSelectAllLabel', languageManager.getMessage('BACKUP_SELECT_ALL', '全選'));
	setText('backupSelectAuto', languageManager.getMessage('BACKUP_SELECT_AUTO', '選取自動備份'));
	backupManager.updateSelectionUI?.();

	// 更新自動備份區塊文字
	setText('autoBackupIntervalLabel', languageManager.getMessage('AUTO_BACKUP_INTERVAL_LABEL', '備份間隔時間：'));
	setText('autoBackupMinutesText', languageManager.getMessage('AUTO_BACKUP_MINUTES', '分鐘'));
	setText('saveAutoBackupBtn', languageManager.getMessage('AUTO_BACKUP_SAVE', '儲存設定'));

	// 更新備份按鈕標題
	setTitle('backupButton', languageManager.getMessage('BACKUP_BUTTON_TITLE', '備份管理'));

	// 更新重新整理按鈕標題
	setTitle('refreshButton', languageManager.getMessage('REFRESH_BUTTON_TITLE', '重新整理程式碼'));

	// spec 085：工具列「更多」裡的匯入積木片段
	const blockImportLabel = languageManager.getMessage('BLOCK_IMPORT_BUTTON_TITLE', 'Import block fragment…');
	setTitle('blockImportButton', blockImportLabel);
	document.getElementById('blockImportButton')?.setAttribute('aria-label', blockImportLabel);
}

/**
 * 更新積木搜尋視窗的文字為多語言版本
 */
function updateFunctionSearchModalTexts() {
	// 獲取語言管理器
	const languageManager = window.languageManager;
	if (!languageManager) {
		log.warn('語言管理器尚未載入，無法更新積木搜尋視窗文字');
		return;
	}

	const setText = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.textContent = value;
		}
	};

	const setPlaceholder = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.placeholder = value;
		}
	};

	const setTitle = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.title = value;
		}
	};

	// 更新標題和按鈕
	setText('functionSearchModalTitle', languageManager.getMessage('FUNCTION_SEARCH_TITLE', '搜尋積木'));
	setPlaceholder('functionSearchInput', languageManager.getMessage('FUNCTION_SEARCH_PLACEHOLDER', '輸入積木名稱或參數...'));
	// 不再設置按鈕文字，因為使用圖標
	setText('prevResultBtn', languageManager.getMessage('FUNCTION_SEARCH_PREV', '上一個'));
	setText('nextResultBtn', languageManager.getMessage('FUNCTION_SEARCH_NEXT', '下一個'));
	setText('emptySearchMessage', languageManager.getMessage('FUNCTION_SEARCH_EMPTY', '尚未搜尋'));

	// 更新搜尋按鈕標題，包含快捷鍵提示
	const buttonTitle = languageManager.getMessage('FUNCTION_SEARCH_BUTTON_TITLE', '搜尋積木');
	const shortcutTip = languageManager.getMessage('FUNCTION_KEYBOARD_SHORTCUT_TIP', '(快捷鍵: Ctrl+F)');
	setTitle('functionSearchToggle', `${buttonTitle} ${shortcutTip}`);
}

/**
 * 更新 TXT I/O 測試面板的文字為多語言版本
 */
function updateTxtTestPanelTexts() {
	const lm = window.languageManager;
	if (!lm) return;
	const setText = (id, value) => {
		const el = document.getElementById(id);
		if (el) el.textContent = value;
	};
	const setTitle = (id, value) => {
		const el = document.getElementById(id);
		if (el) el.title = value;
	};
	setText('txtTestPanelTitle', lm.getMessage('TXT_TEST_PANEL_TITLE', 'TXT I/O Test Panel'));
	setText('txtTestMotorsTitle', lm.getMessage('TXT_TEST_MOTORS_TITLE', 'Motors'));
	setText('txtTestOutputsTitle', lm.getMessage('TXT_TEST_OUTPUTS_TITLE', 'Outputs'));
	setText('txtTestInputsTitle', lm.getMessage('TXT_TEST_INPUTS_TITLE', 'Inputs'));
	setText('txtTestStopAllBtn', lm.getMessage('TXT_TEST_STOP_ALL', 'STOP ALL'));
	setTitle('txtTestPanelButton', lm.getMessage('TXT_TEST_PANEL_BUTTON_TITLE', 'TXT I/O Test Panel'));
	for (let i = 1; i <= 4; i++) {
		updateMotorDisplay(i);
	}
}

function getTxtPasswordPlaceholder() {
	return (
		window.languageManager?.getMessage('TXT_PASSWORD_DEFAULT_PLACEHOLDER', 'Default: ftc (leave empty to use default)') ||
		'Default: ftc (leave empty to use default)'
	);
}

function getTxtSensorOptions() {
	return [
		{ value: 'BUTTON', label: window.languageManager?.getMessage('TXT_SENSOR_BUTTON', 'Button') || 'Button' },
		{ value: 'GATE', label: window.languageManager?.getMessage('TXT_SENSOR_GATE', 'Light Gate') || 'Light Gate' },
		{ value: 'ULTRASONIC', label: window.languageManager?.getMessage('TXT_SENSOR_ULTRASONIC', 'Ultrasonic') || 'Ultrasonic' },
	];
}

function refreshTxtSensorSelectOptions() {
	for (let i = 1; i <= 8; i++) {
		const select = document.getElementById(`txtInputSensorSelect${i}`);
		if (!select) {
			continue;
		}

		const currentValue = select.value || txtTestState.sensorTypes[i - 1] || 'BUTTON';
		const options = getTxtSensorOptions();
		select.replaceChildren();

		options.forEach(option => {
			const optionEl = document.createElement('option');
			optionEl.value = option.value;
			optionEl.textContent = option.label;
			select.appendChild(optionEl);
		});

		select.value = options.some(option => option.value === currentValue) ? currentValue : 'BUTTON';
		txtTestState.sensorTypes[i - 1] = select.value;
	}
}

function updateTxtConnectionPanelTexts() {
	const languageManager = window.languageManager;
	if (!languageManager) {
		log.warn('語言管理器尚未載入，無法更新 TXT 連線設定文字');
		return;
	}

	const setText = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.textContent = value;
		}
	};

	const setTitle = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.title = value;
		}
	};

	setText('txtConnectionPanelTitle', languageManager.getMessage('TXT_CONNECTION_PANEL_TITLE', 'TXT Controller Connection Settings'));
	setText('txtHostLabel', languageManager.getMessage('TXT_HOST_LABEL', 'Host IP'));
	setText('txtUsernameLabel', languageManager.getMessage('TXT_USERNAME_LABEL', 'Username'));
	setText('txtPasswordLabel', languageManager.getMessage('TXT_PASSWORD_LABEL', 'Password'));
	setText('txtRemotePathLabel', languageManager.getMessage('TXT_REMOTE_PATH_LABEL', 'Remote Path'));
	setText('txtSaveConfigBtn', languageManager.getMessage('TXT_SAVE_CONFIG_BTN', 'Save Settings'));
	setText('txtTestConnectionBtn', languageManager.getMessage('TXT_TEST_CONNECTION_BTN', 'Test Connection'));
	setTitle('txtConfigButton', languageManager.getMessage('TXT_CONNECTION_PANEL_TITLE', 'TXT Controller Connection Settings'));

	const passwordInput = document.getElementById('txtPasswordInput');
	if (passwordInput && passwordInput.value !== TXT_PASSWORD_SENTINEL) {
		passwordInput.placeholder = getTxtPasswordPlaceholder();
	}

	const sshHint = document.getElementById('txtSshHint');
	if (sshHint) {
		if (txtSshSetupDone) {
			sshHint.textContent = languageManager.getMessage(
				'TXT_SSH_SETUP_DONE',
				'✓ SSH setup complete. Future connections will not require confirmation on the TXT screen.'
			);
			sshHint.classList.add('txt-connection-hint-success');
		} else {
			sshHint.textContent = languageManager.getMessage(
				'TXT_SSH_CONFIRM_HINT',
				'Tip: If the TXT screen shows a confirmation prompt, press OK on the device to allow SSH access.'
			);
			sshHint.classList.remove('txt-connection-hint-success');
		}
	}
}

// 註冊工具箱元件
Blockly.registry.register(Blockly.registry.Type.TOOLBOX_ITEM, Blockly.ToolboxCategory.registrationName, Blockly.ToolboxCategory);

/**
 * 積木清單（flyout）避開右上角的浮動工具列。
 *
 * 工具列（.controls-container）疊在工作區上方；編輯器較窄時，打開分類後最上面的積木
 * 會被工具列蓋住。開啟分類時若頂端的積木和工具列重疊，就把清單內容整體往下移到工具列
 * 下方；寬到不會重疊時維持原樣。捲動高度同步加上這段位移，最後一個積木仍捲得到。
 */
class SingularVerticalFlyout extends Blockly.VerticalFlyout {
	constructor(workspaceOptions) {
		super(workspaceOptions);
		this.toolbarInset_ = 0;
		const metricsManager = this.getWorkspace().getMetricsManager();
		const getScrollMetrics = metricsManager.getScrollMetrics.bind(metricsManager);
		metricsManager.getScrollMetrics = (getWorkspaceCoordinates, cachedViewMetrics, cachedContentMetrics) => {
			const metrics = getScrollMetrics(getWorkspaceCoordinates, cachedViewMetrics, cachedContentMetrics);
			if (this.toolbarInset_ > 0) {
				const scale = this.getWorkspace().scale;
				metrics.height += (this.toolbarInset_ * scale) / (getWorkspaceCoordinates ? scale : 1);
			}
			return metrics;
		};
	}

	layout_(contents) {
		super.layout_(contents);
		this.toolbarInset_ = this.getToolbarInset_(contents);
		if (this.toolbarInset_ > 0) {
			for (const item of contents) {
				item.getElement().moveBy(0, this.toolbarInset_);
			}
		}
	}

	/** 回傳要往下移的距離（flyout 工作區單位）；工具列沒有蓋到積木時回傳 0。 */
	getToolbarInset_(contents) {
		const toolbar = document.querySelector('.controls-container');
		const target = this.targetWorkspace;
		if (!toolbar || !target || this.RTL) {
			return 0;
		}
		const bar = toolbar.getBoundingClientRect();
		const scale = this.getWorkspace().scale;
		if (bar.width === 0 || bar.height === 0 || !scale) {
			return 0;
		}
		const svg = target.getParentSvg().getBoundingClientRect();
		const toolbox = target.getToolbox();
		const flyoutLeft = svg.left + (toolbox ? toolbox.getWidth() : 0);
		const barTop = (bar.top - svg.top) / scale;
		const barBottom = (bar.bottom - svg.top) / scale;
		const barLeft = (bar.left - flyoutLeft) / scale;
		for (const item of contents) {
			const rect = item.getElement().getBoundingRectangle();
			if (rect.top >= barBottom) {
				break;
			}
			const overlaps = rect.getWidth() > 0 && rect.bottom > barTop && rect.right > barLeft;
			if (overlaps) {
				return barBottom - this.MARGIN + this.GAP_Y / 2;
			}
		}
		return 0;
	}
}

Blockly.registry.register(Blockly.registry.Type.FLYOUTS_VERTICAL_TOOLBOX, 'singularVerticalFlyout', SingularVerticalFlyout);

/**
 * 編輯器內的確認對話框（取代右下角的 VS Code 通知）。
 * 對照 WAI-ARIA APG Alert Dialog：開啟時焦點移進來，破壞性動作預設停在「取消」；Esc 等於取消；
 * 關閉後焦點回到開啟前的位置。按鈕寫出動作（例如「刪除」），不用「確定」。
 * @param {{title?: string, message: string, detail?: string, confirmLabel?: string, cancelLabel?: string, destructive?: boolean}} options
 * @returns {Promise<boolean>} 使用者是否按了確認按鈕
 */
function showConfirmDialog(options) {
	return showConfirmChoice(options).then(choice => choice.action === 'confirm');
}

let confirmDialogQueue = Promise.resolve();

/**
 * 同一個共用確認框，多了清單、一個勾選框與一個次要按鈕（例如積木匯入的「預覽」）。
 * 一個決定只有一個主要按鈕；次要按鈕與取消都用次要樣式。
 * @param {{title?: string, message: string, items?: string[], detail?: string, checkbox?: {label: string, checked?: boolean},
 *   confirmLabel?: string, secondaryLabel?: string, cancelLabel?: string, destructive?: boolean}} options
 * @returns {Promise<{action: 'confirm' | 'secondary' | 'cancel', checked: boolean}>}
 */
function showConfirmChoice(options) {
	// 同時有兩個確認時依序顯示，不疊在一起。
	const run = () => new Promise(resolve => {
		const dialog = document.getElementById('confirmDialog');
		if (!dialog) {
			resolve({ action: 'cancel', checked: false });
			return;
		}
		const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
		const titleEl = document.getElementById('confirmDialogTitle');
		const messageEl = document.getElementById('confirmDialogMessage');
		const listEl = document.getElementById('confirmDialogList');
		const detailEl = document.getElementById('confirmDialogDetail');
		const optionEl = document.getElementById('confirmDialogOption');
		const checkboxEl = document.getElementById('confirmDialogCheckbox');
		const checkboxLabelEl = document.getElementById('confirmDialogCheckboxLabel');
		const confirmBtn = document.getElementById('confirmDialogConfirm');
		const secondaryBtn = document.getElementById('confirmDialogSecondary');
		const cancelBtn = document.getElementById('confirmDialogCancel');

		titleEl.textContent = options.title || '';
		titleEl.hidden = !options.title;
		messageEl.textContent = options.message || '';
		const items = Array.isArray(options.items) ? options.items.filter(item => typeof item === 'string' && item) : [];
		if (listEl) {
			listEl.replaceChildren(...items.map(item => {
				const li = document.createElement('li');
				li.textContent = item;
				return li;
			}));
			listEl.hidden = items.length === 0;
		}
		detailEl.textContent = options.detail || '';
		detailEl.hidden = !options.detail;
		const hasCheckbox = Boolean(options.checkbox && options.checkbox.label && optionEl && checkboxEl);
		if (optionEl) {
			optionEl.hidden = !hasCheckbox;
		}
		if (hasCheckbox) {
			checkboxLabelEl.textContent = options.checkbox.label;
			checkboxEl.checked = Boolean(options.checkbox.checked);
		}
		confirmBtn.textContent = options.confirmLabel || t('CONFIRM_DIALOG_CONTINUE', 'Continue');
		if (secondaryBtn) {
			secondaryBtn.textContent = options.secondaryLabel || '';
			secondaryBtn.hidden = !options.secondaryLabel;
		}
		cancelBtn.textContent = options.cancelLabel || t('CONFIRM_DIALOG_CANCEL', 'Cancel');
		dialog.classList.toggle('is-destructive', Boolean(options.destructive));
		dialog.setAttribute('aria-labelledby', options.title ? 'confirmDialogTitle' : 'confirmDialogMessage');

		const opener = document.activeElement;
		let settled = false;
		const finish = action => {
			if (settled) {
				return;
			}
			settled = true;
			confirmBtn.removeEventListener('click', onConfirm);
			secondaryBtn?.removeEventListener('click', onSecondary);
			cancelBtn.removeEventListener('click', onCancel);
			dialog.removeEventListener('cancel', onCancel);
			const checked = hasCheckbox ? Boolean(checkboxEl.checked) : false;
			if (dialog.open) {
				dialog.close();
			}
			if (opener && opener !== document.body && opener.isConnected) {
				opener.focus?.();
			}
			resolve({ action, checked });
		};
		const onConfirm = () => finish('confirm');
		const onSecondary = () => finish('secondary');
		const onCancel = event => {
			event?.preventDefault?.();
			finish('cancel');
		};
		confirmBtn.addEventListener('click', onConfirm);
		secondaryBtn?.addEventListener('click', onSecondary);
		cancelBtn.addEventListener('click', onCancel);
		dialog.addEventListener('cancel', onCancel);
		dialog.showModal();
		(options.destructive ? cancelBtn : confirmBtn).focus();
	});
	const result = confirmDialogQueue.then(run, run);
	confirmDialogQueue = result.catch(() => ({ action: 'cancel', checked: false }));
	return result;
}

/**
 * 頁面內的輸入對話框（Blockly 新增／重新命名變數）。Enter 送出、Esc 取消；
 * validate 回傳 { severity: 'error' | 'warning', message } 或 null，錯誤時不能送出，警告只提示。
 * @param {{message: string, defaultValue?: string, confirmLabel?: string, cancelLabel?: string, validate?: (value: string) => ({severity: string, message: string} | null)}} options
 * @returns {Promise<string | null>} 輸入的文字，取消時為 null
 */
function showPromptDialog(options) {
	const run = () => new Promise(resolve => {
		const dialog = document.getElementById('promptDialog');
		if (!dialog) {
			resolve(null);
			return;
		}
		const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
		const form = document.getElementById('promptDialogForm');
		const messageEl = document.getElementById('promptDialogMessage');
		const input = document.getElementById('promptDialogInput');
		const hint = document.getElementById('promptDialogHint');
		const confirmBtn = document.getElementById('promptDialogConfirm');
		const cancelBtn = document.getElementById('promptDialogCancel');

		messageEl.textContent = options.message || '';
		input.value = options.defaultValue || '';
		confirmBtn.textContent = options.confirmLabel || t('VSCODE_OK', 'OK');
		cancelBtn.textContent = options.cancelLabel || t('CONFIRM_DIALOG_CANCEL', 'Cancel');

		// 剛打開、還沒輸入時不顯示「不能空白」，只讓確定按鈕不能按。
		let touched = false;
		const check = () => {
			const issue = typeof options.validate === 'function' ? options.validate(input.value) : null;
			const isError = issue?.severity === 'error';
			const showIssue = issue && (touched || !isError);
			hint.textContent = showIssue ? issue.message : '';
			hint.classList.toggle('is-warning', Boolean(showIssue) && !isError);
			input.setAttribute('aria-invalid', showIssue && isError ? 'true' : 'false');
			confirmBtn.disabled = isError;
			return !isError;
		};

		const opener = document.activeElement;
		let settled = false;
		const finish = value => {
			if (settled) {
				return;
			}
			settled = true;
			form.removeEventListener('submit', onSubmit);
			input.removeEventListener('input', onInput);
			cancelBtn.removeEventListener('click', onCancel);
			dialog.removeEventListener('cancel', onCancel);
			if (dialog.open) {
				dialog.close();
			}
			if (opener && opener !== document.body && opener.isConnected) {
				opener.focus?.();
			}
			resolve(value);
		};
		const onSubmit = event => {
			event.preventDefault();
			touched = true;
			if (check()) {
				// 和原本 VS Code 輸入框一樣，前後空白不算名稱的一部分。
				finish(input.value.trim());
			}
		};
		const onInput = () => {
			touched = true;
			check();
		};
		const onCancel = event => {
			event?.preventDefault?.();
			finish(null);
		};
		form.addEventListener('submit', onSubmit);
		input.addEventListener('input', onInput);
		cancelBtn.addEventListener('click', onCancel);
		dialog.addEventListener('cancel', onCancel);
		check();
		dialog.showModal();
		input.focus();
		input.select();
	});
	const result = confirmDialogQueue.then(run, run);
	confirmDialogQueue = result.catch(() => null);
	return result;
}

/**
 * 變數名稱規則，與擴充功能原本的輸入框一致：Arduino 用 C 識別字；MicroPython 允許中文；
 * CyberBrick 用 cyberbrickNameValidation 的完整規則（Python 關鍵字、內建名稱警告等）。
 */
function validateVariableNameForBoard(value, boardId) {
	const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
	if (value.length > 1000) {
		return { severity: 'error', message: t('VSCODE_VARIABLE_NAME_INVALID', 'Variable name can only contain letters, numbers, and underscores, and cannot start with a number') };
	}
	const api = window.cyberbrickNameValidation;
	if (boardId === 'cyberbrick' && api?.validateName) {
		const result = api.validateName({ name: value, kind: 'variable' });
		if (result.severity === 'valid') {
			return null;
		}
		return { severity: result.severity === 'warning' ? 'warning' : 'error', message: t(result.messageKey, result.messageKey) };
	}
	const trimmed = value.trim();
	if (!trimmed) {
		return { severity: 'error', message: t('VSCODE_VARIABLE_NAME_EMPTY', 'Variable name cannot be empty') };
	}
	const isMicroPython = window.BOARD_CONFIGS?.[boardId]?.language === 'micropython';
	const pattern = isMicroPython
		? /^[A-Za-z_一-鿿㐀-䶿豈-﫿][A-Za-z0-9_一-鿿㐀-䶿豈-﫿]*$/
		: /^[A-Za-z_][A-Za-z0-9_]*$/;
	if (pattern.test(trimmed)) {
		return null;
	}
	return isMicroPython
		? { severity: 'error', message: t('VSCODE_VARIABLE_NAME_INVALID_MICROPYTHON', 'Variable name can only contain Chinese characters, letters, numbers, and underscores, and cannot start with a number') }
		: { severity: 'error', message: t('VSCODE_VARIABLE_NAME_INVALID', 'Variable name can only contain letters, numbers, and underscores, and cannot start with a number') };
}

/**
 * 舊的確認文字最後一行常是「確定要繼續嗎？」；對話框已用按鈕寫出動作，這行就拿掉。
 * 只有多行時才拿，避免整段訊息被清空。
 */
function dropTrailingQuestion(text) {
	const lines = String(text ?? '').trim().split('\n');
	if (lines.length > 1 && /[?？;]\s*$/.test(lines[lines.length - 1])) {
		lines.pop();
	}
	return lines.join('\n').trim();
}

// 備份管理功能
const backupManager = {
	// 備份列表
	backupList: [],
	// 自動備份計時器
	autoBackupTimer: null,
	// 自動備份間隔（分鐘）
	autoBackupInterval: 30,
	// 勾選要一次刪除的備份名稱
	selectedBackups: new Set(),
	// Shift 點選範圍用的上一個勾選位置
	lastSelectedIndex: -1,

	// 初始化備份管理器
	init: function () {
		// 綁定按鈕事件
		document.getElementById('backupButton').addEventListener('click', this.openModal.bind(this));
		document.querySelector('.modal-close').addEventListener('click', this.closeModal.bind(this));
		document.getElementById('createBackupBtn').addEventListener('click', this.showBackupForm.bind(this));
		document.getElementById('confirmBackupBtn').addEventListener('click', this.createBackup.bind(this));
		document.getElementById('cancelBackupBtn').addEventListener('click', this.hideBackupForm.bind(this));
		document.getElementById('backupName').addEventListener('input', () => {
			this.clearBackupError();
			this.hideOverwriteConfirm();
		});
		document.getElementById('backupOverwriteReplaceBtn').addEventListener('click', () => this.createBackup({ allowOverwrite: true }));
		document.getElementById('backupOverwriteCancelBtn').addEventListener('click', this.cancelOverwrite.bind(this));
		document.getElementById('backupOverwriteConfirm').addEventListener('keydown', event => {
			// Esc 只收起取代確認，回到名稱欄位；不關掉整個備份管理對話框。
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				this.cancelOverwrite();
			}
		});
		document.getElementById('saveAutoBackupBtn').addEventListener('click', this.saveAutoBackupSettings.bind(this));
		document.getElementById('backupSelectAll').addEventListener('change', event => this.setAllSelected(event.target.checked));
		document.getElementById('backupSelectAuto').addEventListener('click', () => this.selectAutoBackups());
		document.getElementById('backupDeleteSelected').addEventListener('click', () => this.deleteSelectedBackups());

		// 更新多國語言文字
		updateBackupModalTexts();

		// 初始化備份列表
		this.refreshBackupList();

		// 請求自動備份設定
		this.requestAutoBackupSettings();
	},

	// 打開模態對話框
	openModal: function () {
		showModalDialog(document.getElementById('backupModal'));
		// 刷新備份列表
		this.refreshBackupList();
	},

	// 關閉模態對話框
	closeModal: function () {
		closeModalDialog(document.getElementById('backupModal'));
		this.hideBackupForm();
	},
	// 顯示建立備份表單
	showBackupForm: function () {
		// 隱藏控制欄
		document.querySelector('.backup-control-bar:not(.backup-create-form .backup-control-bar)').style.display = 'none';
		// 顯示表單
		document.querySelector('.backup-create-form').style.display = 'block';

		// 設定預設的備份名稱（格式：backup_YYYYMMDD_HHMMSS）
		const now = new Date();
		const year = now.getFullYear();
		const month = String(now.getMonth() + 1).padStart(2, '0');
		const day = String(now.getDate()).padStart(2, '0');
		const hours = String(now.getHours()).padStart(2, '0');
		const minutes = String(now.getMinutes()).padStart(2, '0');
		const seconds = String(now.getSeconds()).padStart(2, '0');
		const defaultName = `backup_${year}${month}${day}_${hours}${minutes}${seconds}`;

		this.clearBackupError();
		document.getElementById('backupName').value = defaultName;
		document.getElementById('backupName').focus();
	},

	// 顯示備份名稱錯誤。VS Code webview 的沙箱沒有 allow-modals，alert() 會被忽略，所以錯誤寫在欄位下方。
	showBackupError: function (message) {
		const errorEl = document.getElementById('backupNameError');
		const input = document.getElementById('backupName');
		if (!errorEl || !input) {
			return;
		}
		errorEl.textContent = message;
		errorEl.hidden = false;
		input.setAttribute('aria-invalid', 'true');
		input.focus();
	},

	clearBackupError: function () {
		const errorEl = document.getElementById('backupNameError');
		if (errorEl) {
			errorEl.textContent = '';
			errorEl.hidden = true;
		}
		document.getElementById('backupName')?.removeAttribute('aria-invalid');
	},

	// 找出名稱相同的既有備份。Windows 與 macOS 的檔案系統預設不分大小寫，所以比對時忽略大小寫。
	findExistingBackup: function (backupName) {
		const target = backupName.toLowerCase();
		return (this.backupList || []).find(backup => typeof backup?.name === 'string' && backup.name.toLowerCase() === target);
	},

	// 名稱重複時，在表單內詢問是否取代（webview 沙箱擋掉 confirm()，不能用瀏覽器對話框）。
	showOverwriteConfirm: function (existingName) {
		const panel = document.getElementById('backupOverwriteConfirm');
		const messageEl = document.getElementById('backupOverwriteMessage');
		if (!panel || !messageEl) {
			return;
		}
		const template = window.languageManager
			? window.languageManager.getMessage('BACKUP_OVERWRITE_CONFIRM', '已經有名為「{0}」的備份。要取代它嗎？')
			: '已經有名為「{0}」的備份。要取代它嗎？';
		messageEl.textContent = template.replace('{0}', existingName);
		panel.hidden = false;
		document.getElementById('confirmBackupBtn')?.setAttribute('disabled', '');
		// 焦點先放在不會破壞資料的「取消」，取代要明確再按一次。
		document.getElementById('backupOverwriteCancelBtn')?.focus();
	},

	hideOverwriteConfirm: function () {
		const panel = document.getElementById('backupOverwriteConfirm');
		if (panel) {
			panel.hidden = true;
		}
		document.getElementById('confirmBackupBtn')?.removeAttribute('disabled');
	},

	// 取消取代：留在表單，選取名稱方便直接改成別的名字。
	cancelOverwrite: function () {
		this.hideOverwriteConfirm();
		const input = document.getElementById('backupName');
		input?.focus();
		input?.select();
	},

	// 隱藏建立備份表單
	hideBackupForm: function () {
		this.clearBackupError();
		this.hideOverwriteConfirm();
		// 顯示控制欄
		document.querySelector('.backup-control-bar:not(.backup-create-form .backup-control-bar)').style.display = 'flex';
		// 隱藏表單
		document.querySelector('.backup-create-form').style.display = 'none';
	},

	// 建立備份
	createBackup: async function (options) {
		const allowOverwrite = Boolean(options && options.allowOverwrite);
		let backupName = document.getElementById('backupName').value.trim();
		if (!backupName) {
			this.showBackupError(window.languageManager.getMessage('BACKUP_ERROR_NAME_REQUIRED', 'Enter a backup name'));
			return;
		}
		// 安全性檢查：確保檔案名稱有效
		if (!this.isValidFilename(backupName)) {
			this.showBackupError(
				window.languageManager.getMessage(
					'BACKUP_ERROR_NAME_INVALID',
					'The backup name contains invalid characters. Avoid \\ / : * ? " < > |'
				)
			);
			return;
		}

		const existingBackup = this.findExistingBackup(backupName);
		if (existingBackup && !allowOverwrite) {
			this.showOverwriteConfirm(existingBackup.name);
			return;
		}
		if (existingBackup) {
			// 取代時沿用既有檔名的大小寫，避免在不分大小寫的檔案系統上看起來像兩個備份。
			backupName = existingBackup.name;
		}

		// 獲取工作區狀態
		try {
			const workspace = window.getBlocklyWorkspace();
			const state = Blockly.serialization.workspaces.save(workspace);
			const boardSelect = document.getElementById('boardSelect');

			// 等擴充套件確認寫好；失敗時留在表單並顯示原因
			const result = await workspaceBackup.request(
				appendTxtVirtualControlsPayload({
				command: 'createBackup',
				name: backupName,
				state: state,
				board: boardSelect.value,
				theme: currentTheme,
				}, boardSelect.value)
			);
			if (!result.success) {
				this.showBackupError(result.error);
				return;
			}

			// 隱藏表單
			this.hideBackupForm();

			// 顯示成功訊息
			log.info(`建立備份 "${backupName}" 成功`);
		} catch (error) {
			log.error('建立備份失敗:', error);
			this.showBackupError(
				window.languageManager.getMessage('BACKUP_ERROR_CREATE_FAILED', 'Failed to create backup: {0}').replace('{0}', error.message)
			);
		}
	},

	// 驗證檔案名稱
	isValidFilename: function (filename) {
		// 允許中文、字母、數字、底線、連字符和點號，排除檔案系統不允許的特殊字符
		return /^[^\\/:*?"<>|]+$/.test(filename);
	},

	// 刷新備份列表
	refreshBackupList: function () {
		// 發送請求到 VSCode 擴展
		vscode.postMessage({
			command: 'getBackupList',
		});
	},
	// 更新備份列表 UI
	updateBackupListUI: function (backups) {
		const backupListEl = document.getElementById('backupList');
		// 清空列表
		backupListEl.replaceChildren();
		this.backupList = Array.isArray(backups) ? backups : [];
		// 清單更新後只保留仍然存在的勾選
		const names = new Set(this.backupList.map(backup => backup.name));
		this.selectedBackups = new Set([...this.selectedBackups].filter(name => names.has(name)));
		this.lastSelectedIndex = -1;

		// 如果沒有備份，顯示空白訊息
		if (!backups || backups.length === 0) {
			const emptyMessage = window.languageManager ? window.languageManager.getMessage('BACKUP_LIST_EMPTY', '尚無備份') : '尚無備份';
			backupListEl.innerHTML = `<div class="empty-backup-list">${emptyMessage}</div>`;
			this.updateSelectionUI();
			return;
		}

		// 更新列表
		this.backupList = backups;
		const selectLabel = window.languageManager?.getMessage('BACKUP_SELECT_ITEM', 'Select {0}') || 'Select {0}';
		backups.forEach((backup, index) => {
			// 創建備份項目
			const backupItem = document.createElement('div');
			backupItem.className = 'backup-item';
			backupItem.dataset.name = backup.name;

			// 勾選框：一次刪除多筆；Shift 點選可選一段範圍。
			const checkbox = document.createElement('input');
			checkbox.type = 'checkbox';
			checkbox.className = 'backup-item-select';
			checkbox.checked = this.selectedBackups.has(backup.name);
			checkbox.setAttribute('aria-label', selectLabel.replace('{0}', backup.name));
			checkbox.addEventListener('click', event => this.toggleBackupSelection(index, checkbox.checked, event.shiftKey));
			backupItem.classList.toggle('is-selected', checkbox.checked);
			backupItem.appendChild(checkbox);

			// 備份信息
			const backupInfo = document.createElement('div');
			backupInfo.className = 'backup-info';

			const backupName = document.createElement('div');
			backupName.className = 'backup-name';
			backupName.textContent = backup.name;

			const backupDate = document.createElement('div');
			backupDate.className = 'backup-date';
			backupDate.textContent = new Date(backup.date).toLocaleString();

			backupInfo.appendChild(backupName);
			backupInfo.appendChild(backupDate); // 操作按鈕
			const backupActions = document.createElement('div');
			backupActions.className = 'backup-actions'; // 預覽按鈕
			const previewBtn = document.createElement('button');
			previewBtn.className = 'backup-preview';
			const previewText = window.languageManager ? window.languageManager.getMessage('BACKUP_PREVIEW_BTN', '預覽') : '預覽';
			previewBtn.innerHTML = `<svg class="backup-action-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" /></svg><span>${previewText}</span>`;
			previewBtn.addEventListener('click', () => this.previewBackup(backup.name)); // 還原按鈕
			const restoreBtn = document.createElement('button');
			restoreBtn.className = 'backup-restore';
			const restoreText = window.languageManager ? window.languageManager.getMessage('BACKUP_RESTORE_BTN', '還原') : '還原';
			restoreBtn.innerHTML = `<svg class="backup-action-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg><span>${restoreText}</span>`;
			restoreBtn.addEventListener('click', () => this.restoreBackup(backup.name)); // 刪除按鈕
			const deleteBtn = document.createElement('button');
			deleteBtn.className = 'backup-delete';
			const deleteText = window.languageManager ? window.languageManager.getMessage('BACKUP_DELETE_BTN', '刪除') : '刪除';
			deleteBtn.innerHTML = `<svg class="backup-action-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /><line x1="10" x2="10" y1="11" y2="17" /><line x1="14" x2="14" y1="11" y2="17" /></svg>`;
			// 刪除只留圖示，避免和還原一樣醒目；名稱放在 title 與 aria-label。
			deleteBtn.title = deleteText;
			deleteBtn.setAttribute('aria-label', deleteText);
			deleteBtn.addEventListener('click', () => this.deleteBackup(backup.name));

			backupActions.appendChild(restoreBtn);
			backupActions.appendChild(previewBtn);
			backupActions.appendChild(deleteBtn);

			// 組合到備份項目
			backupItem.appendChild(backupInfo);
			backupItem.appendChild(backupActions);

			// 添加到列表
			backupListEl.appendChild(backupItem);
		});
		this.updateSelectionUI();
	},

	// 勾選或取消一筆；按著 Shift 時把上一筆到這一筆之間都設成同樣狀態。
	toggleBackupSelection: function (index, checked, extendRange) {
		const from = extendRange && this.lastSelectedIndex >= 0 ? Math.min(this.lastSelectedIndex, index) : index;
		const to = extendRange && this.lastSelectedIndex >= 0 ? Math.max(this.lastSelectedIndex, index) : index;
		for (let i = from; i <= to; i++) {
			const name = this.backupList[i]?.name;
			if (!name) {
				continue;
			}
			if (checked) {
				this.selectedBackups.add(name);
			} else {
				this.selectedBackups.delete(name);
			}
		}
		this.lastSelectedIndex = index;
		this.updateSelectionUI();
	},

	setAllSelected: function (checked) {
		this.selectedBackups = checked ? new Set(this.backupList.map(backup => backup.name)) : new Set();
		this.lastSelectedIndex = -1;
		this.updateSelectionUI();
	},

	// 自動備份（auto_ 開頭，含還原前自動留的 auto_restore_）通常累積最多，一鍵選起來。
	selectAutoBackups: function () {
		this.selectedBackups = new Set(this.backupList.map(backup => backup.name).filter(name => name.startsWith('auto_')));
		this.lastSelectedIndex = -1;
		this.updateSelectionUI();
	},

	// 依目前勾選同步勾選框、全選框（含部分選取）、已選數量與「刪除所選」按鈕。
	updateSelectionUI: function () {
		const bar = document.getElementById('backupSelectionBar');
		if (!bar) {
			return;
		}
		const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
		const total = this.backupList.length;
		const count = this.selectedBackups.size;
		bar.hidden = total === 0;
		document.querySelectorAll('#backupList .backup-item').forEach(item => {
			const selected = this.selectedBackups.has(item.dataset.name);
			item.classList.toggle('is-selected', selected);
			const checkbox = item.querySelector('.backup-item-select');
			if (checkbox) {
				checkbox.checked = selected;
			}
		});
		const selectAll = document.getElementById('backupSelectAll');
		selectAll.checked = total > 0 && count === total;
		selectAll.indeterminate = count > 0 && count < total;
		document.getElementById('backupSelectAuto').hidden = !this.backupList.some(backup => backup.name.startsWith('auto_'));
		document.getElementById('backupSelectedCount').textContent = count > 0 ? t('BACKUP_SELECTED_COUNT', '{0} selected').replace('{0}', count) : '';
		const deleteBtn = document.getElementById('backupDeleteSelected');
		deleteBtn.disabled = count === 0;
		deleteBtn.textContent = count > 0
			? t('BACKUP_DELETE_SELECTED', 'Delete selected ({0})').replace('{0}', count)
			: t('BACKUP_DELETE_SELECTED_NONE', 'Delete selected');
	},

	// 一次刪除勾選的備份：頁面內確認一次，擴充功能逐一刪除後回報一次結果。
	deleteSelectedBackups: async function () {
		const names = this.backupList.map(backup => backup.name).filter(name => this.selectedBackups.has(name));
		if (names.length === 0) {
			return;
		}
		if (names.length === 1) {
			await this.deleteBackup(names[0]);
			return;
		}
		const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
		const preview = names.slice(0, 5).join('\n') + (names.length > 5 ? '\n…' : '');
		const confirmed = await showConfirmDialog({
			message: t('BACKUP_CONFIRM_DELETE_MULTIPLE', 'Delete {0} backups? This cannot be undone.').replace('{0}', names.length),
			detail: preview,
			confirmLabel: t('BACKUP_DELETE_MULTIPLE_BUTTON', 'Delete {0}').replace('{0}', names.length),
			destructive: true,
		});
		if (!confirmed) {
			return;
		}
		vscode.postMessage({
			command: 'deleteBackups',
			names,
			confirmed: true,
		});
	},

	// 一次刪除的結果：清掉已刪的勾選，有失敗就提示。
	handleBackupsDeleted: function (message) {
		const deleted = Array.isArray(message.deleted) ? message.deleted : [];
		deleted.forEach(name => this.selectedBackups.delete(name));
		const failedCount = Array.isArray(message.failed) ? message.failed.length : 0;
		if (failedCount > 0) {
			const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
			toast.show(t('BACKUP_DELETE_MULTIPLE_FAILED', '{0} backups could not be deleted.').replace('{0}', failedCount), 'error');
		}
		this.refreshBackupList();
	}, // 刪除備份
	deleteBackup: async function (backupName) {
		// 在頁面內確認（Ray，2026-12-03）；確認後才請擴充功能刪除，擴充功能不再跳通知。
		const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
		const confirmed = await showConfirmDialog({
			message: t('BACKUP_CONFIRM_DELETE', 'Are you sure you want to delete backup "{0}"?').replace('{0}', backupName),
			confirmLabel: t('BUTTON_DELETE', 'Delete'),
			destructive: true,
		});
		if (!confirmed) {
			return;
		}
		vscode.postMessage({
			command: 'deleteBackup',
			name: backupName,
			confirmed: true,
		});
	},
	// 還原備份
	restoreBackup: async function (backupName) {
		// 還原會覆蓋目前的工作區，在頁面內確認後才送出。
		const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
		const confirmed = await showConfirmDialog({
			message: t('BACKUP_CONFIRM_RESTORE', 'Are you sure you want to restore backup "{0}"? This will overwrite the current workspace.').replace('{0}', backupName),
			confirmLabel: t('BUTTON_RESTORE', 'Restore'),
			destructive: true,
		});
		if (!confirmed) {
			return;
		}
		vscode.postMessage({
			command: 'restoreBackup',
			name: backupName,
			confirmed: true,
		});
	},
	// 預覽備份
	previewBackup: function (backupName) {
		log.info(`預覽備份: ${backupName}`);

		// 發送預覽命令到 VSCode 擴展，只需要傳遞備份名稱
		// 擴展端會負責構造完整的檔案路徑
		vscode.postMessage({
			command: 'previewBackup',
			name: backupName,
		});
	},

	// 請求自動備份設定
	requestAutoBackupSettings: function () {
		vscode.postMessage({
			command: 'getAutoBackupSettings',
		});
	},

	// 更新自動備份設定界面
	updateAutoBackupUI: function (minutes, enabled) {
		// 更新輸入框的值
		document.getElementById('autoBackupInterval').value = minutes;

		// 更新內部變數
		this.autoBackupInterval = minutes;
		// 新版備份管理可以關閉自動備份；舊版沒有這個選項，沒傳時維持原狀
		if (typeof enabled === 'boolean') {
			this.autoBackupEnabled = enabled;
		}

		// 如果計時器已存在，先清除
		if (this.autoBackupTimer) {
			clearInterval(this.autoBackupTimer);
		}

		// 設置自動備份計時器 (轉換為毫秒)
		this.startAutoBackupTimer();

		log.info(`自動備份間隔設定為 ${minutes} 分鐘`);
	},

	// 開始自動備份計時器
	startAutoBackupTimer: function () {
		// 如果間隔為0或已關閉，則不啟用自動備份
		if (this.autoBackupInterval <= 0 || this.autoBackupEnabled === false) {
			return;
		}

		const intervalMs = this.autoBackupInterval * 60 * 1000;
		this.autoBackupTimer = setInterval(this.createAutoBackup.bind(this), intervalMs);
		log.info(`已啟動自動備份，間隔: ${this.autoBackupInterval} 分鐘`);
	},

	// 儲存自動備份設定
	saveAutoBackupSettings: function () {
		const intervalInput = document.getElementById('autoBackupInterval');
		let interval = parseInt(intervalInput.value, 10);

		// 確保值有效 (最小為1分鐘)
		if (isNaN(interval) || interval < 1) {
			interval = 1;
			intervalInput.value = '1';
		}

		// 發送設定更新到 VSCode 擴展
		vscode.postMessage({
			command: 'updateAutoBackupSettings',
			interval: interval,
		});

		// 更新自動備份計時器
		this.updateAutoBackupUI(interval);

		// 顯示成功訊息
		const successMessage = window.languageManager
			? window.languageManager.getMessage('AUTO_BACKUP_SAVED', '自動備份設定已儲存')
			: '自動備份設定已儲存';

		vscode.postMessage({
			command: 'log',
			source: 'blocklyEdit',
			level: 'info',
			message: successMessage,
			timestamp: new Date().toISOString(),
		});
	},

	// 建立自動備份
	createAutoBackup: function () {
		try {
			const workspace = window.getBlocklyWorkspace();
			if (!workspace) {
				log.warn('無法建立自動備份: 未找到有效的工作區');
				return;
			}

			const state = Blockly.serialization.workspaces.save(workspace);
			if ((!state || !state.blocks || state.blocks.blocks.length === 0) && !hasTxtVirtualControlsData()) {
				log.info('工作區為空，不建立自動備份');
				return;
			}

			const boardSelect = document.getElementById('boardSelect');

			// 生成自動備份名稱 (格式: auto_YYYYMMDD_HHMMSS)
			const autoBackupPrefix = window.languageManager ? window.languageManager.getMessage('AUTO_BACKUP_PREFIX', 'auto_') : 'auto_';

			const now = new Date();
			const year = now.getFullYear();
			const month = String(now.getMonth() + 1).padStart(2, '0');
			const day = String(now.getDate()).padStart(2, '0');
			const hours = String(now.getHours()).padStart(2, '0');
			const minutes = String(now.getMinutes()).padStart(2, '0');
			const seconds = String(now.getSeconds()).padStart(2, '0');
			const backupName = `${autoBackupPrefix}${year}${month}${day}_${hours}${minutes}${seconds}`;

			// 發送建立備份請求到 VSCode 擴展
			vscode.postMessage(
				appendTxtVirtualControlsPayload({
				command: 'createBackup',
				name: backupName,
				state: state,
				board: boardSelect.value,
				theme: currentTheme,
				isAutoBackup: true,
				}, boardSelect.value)
			);

			log.info(`已建立自動備份: ${backupName}`);
		} catch (error) {
			log.error('自動備份失敗:', error);
		}
	},
};

// 積木搜尋功能
const functionSearch = {
	// 搜尋結果
	searchResults: [],
	// 當前選中的結果索引
	currentResultIndex: -1,

	// 初始化搜尋功能
	init: function () {
		// 綁定按鈕事件
		document.getElementById('functionSearchToggle').addEventListener('click', this.openModal.bind(this));
		document.getElementById('functionSearchModal').querySelector('.modal-close').addEventListener('click', this.closeModal.bind(this));
		document.getElementById('functionSearchBtn').addEventListener('click', this.performSearch.bind(this));
		document.getElementById('functionSearchInput').addEventListener('keypress', e => {
			if (e.key === 'Enter') {
				this.performSearch();
			}
		});
		// 點擊modal外部關閉
		document.getElementById('functionSearchModal').addEventListener('click', event => {
			// 如果點擊的是modal本身而不是其內容
			if (event.target === document.getElementById('functionSearchModal')) {
				log.info('點擊了搜尋模態視窗背景，準備關閉');
				this.closeModal();
			}
		});

		// 綁定結果導航按鈕
		document.getElementById('prevResultBtn').addEventListener('click', this.navigateToPrevResult.bind(this));
		document.getElementById('nextResultBtn').addEventListener('click', this.navigateToNextResult.bind(this));

		// 設置快捷鍵 (Ctrl+F)
		document.addEventListener('keydown', e => {
			if (shouldBypassGlobalKeyboardShortcut(e)) {
				return;
			}
			if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
				e.preventDefault(); // 阻止瀏覽器默認搜尋
				this.openModal();
			}
		});

		// 更新多國語言文字
		updateFunctionSearchModalTexts();
	},

	// 打開搜尋對話框
	openModal: function () {
		showModalDialog(document.getElementById('functionSearchModal'));
		document.getElementById('functionSearchInput').focus();
	},

	// 關閉搜尋對話框
	closeModal: function () {
		closeModalDialog(document.getElementById('functionSearchModal'));
	},

	// 執行搜尋
	performSearch: function () {
		const query = document.getElementById('functionSearchInput').value.trim().toLowerCase();
		if (!query) {
			return;
		}

		log.info(`執行函式積木搜尋: "${query}"`);

		const workspace = window.getBlocklyWorkspace();
		if (!workspace) {
			log.warn('無法執行搜尋: 未找到有效的工作區');
			return;
		}

		// 清除先前的搜尋結果
		this.clearResults();

		// 搜尋積木
		this.searchResults = this.searchBlocks(query);

		// 顯示搜尋結果
		this.displayResults();

		// 如果有結果，自動選擇第一個
		if (this.searchResults.length > 0) {
			this.currentResultIndex = 0;
			this.highlightCurrentResult();
			this.updateNavigationVisibility(true);
		} else {
			this.updateNavigationVisibility(false);
		}
	},

	// 在工作區中搜尋積木
	searchBlocks: function (query) {
		const workspace = window.getBlocklyWorkspace();
		const allBlocks = workspace.getAllBlocks(false);

		return allBlocks.filter(block => {
			// 搜尋積木類型
			if (block.type.toLowerCase().includes(query)) {
				return true;
			}

			// 搜尋積木文字內容
			for (const input of block.inputList) {
				for (const field of input.fieldRow) {
					if (!field.isVisible() || !field.getValue()) {
						continue;
					}

					const fieldValue = String(field.getValue()).toLowerCase();
					if (fieldValue.includes(query)) {
						return true;
					}
				}
			}

			return false;
		});
	},

	// 顯示搜尋結果
	displayResults: function () {
		const resultsContainer = document.getElementById('searchResults');
		resultsContainer.replaceChildren();

		if (this.searchResults.length === 0) {
			const emptyMessage = window.languageManager
				? window.languageManager.getMessage('FUNCTION_SEARCH_NO_RESULTS', '沒有找到匹配的函式積木')
				: '沒有找到匹配的函式積木';

			resultsContainer.innerHTML = `<div class="empty-search-results">${emptyMessage}</div>`;
			return;
		}

		// 創建結果列表
		const resultList = document.createElement('div');
		resultList.className = 'result-list';

		this.searchResults.forEach((block, index) => {
			const resultItem = document.createElement('div');
			resultItem.className = 'result-item';
			resultItem.setAttribute('data-index', index);
			resultItem.id = `search-result-${index}`; // 添加唯一ID

			// 獲取積木預覽文字
			const previewTexts = [];
			block.inputList.forEach(input => {
				input.fieldRow.forEach(field => {
					if (field.isVisible() && field.getValue()) {
						const text = field.getText ? field.getText() : String(field.getValue());
						if (text) {
							previewTexts.push(text);
						}
					}
				});
			});

			const blockName = block.type;
			const previewText = previewTexts.length > 0 ? previewTexts.join(' ') : '';

			const functionPrefix = window.languageManager
				? window.languageManager.getMessage('FUNCTION_RESULT_PREFIX', '函式: ')
				: '函式: ';

			const titleElement = document.createElement('div');
			titleElement.className = 'result-title';
			titleElement.textContent = `${functionPrefix}${blockName}`;

			const previewElement = document.createElement('div');
			previewElement.className = 'result-preview';
			previewElement.textContent = previewText;

			resultItem.appendChild(titleElement);
			resultItem.appendChild(previewElement);

			// 點擊結果項時聚焦到積木
			resultItem.addEventListener('click', () => {
				this.currentResultIndex = index;
				this.highlightCurrentResult();
			});

			resultList.appendChild(resultItem);
		});

		resultsContainer.appendChild(resultList);

		// 更新結果計數
		document.getElementById('resultCounter').textContent = `1/${this.searchResults.length}`;
	},

	// 清除所有搜尋結果
	clearResults: function () {
		this.searchResults = [];
		this.currentResultIndex = -1;
		document.getElementById('searchResults').replaceChildren();
	},

	// 清除高亮顯示
	clearHighlight: function () {
		// 移除所有積木的高亮樣式
		const workspace = window.getBlocklyWorkspace();
		if (workspace) {
			workspace.getAllBlocks().forEach(block => {
				block.getSvgRoot()?.classList.remove('singular-search-highlight');
			});
		}
	},

	// 高亮當前選中的結果
	highlightCurrentResult: function () {
		if (this.currentResultIndex < 0 || this.currentResultIndex >= this.searchResults.length) {
			return;
		}

		// 清除先前的高亮
		this.clearHighlight();

		// 獲取當前積木
		const block = this.searchResults[this.currentResultIndex];

		// 高亮顯示積木
		block.getSvgRoot()?.classList.add('singular-search-highlight');

		// 移動到積木位置
		this.centerOnBlock(block);

		// 更新結果計數
		document.getElementById('resultCounter').textContent = `${this.currentResultIndex + 1}/${this.searchResults.length}`;

		// 更新結果項的視覺選中狀態
		const resultItems = document.querySelectorAll('.result-item');
		resultItems.forEach(item => {
			item.classList.remove('selected');
			if (parseInt(item.getAttribute('data-index')) === this.currentResultIndex) {
				item.classList.add('selected');
				// 確保當前項目在視圖中可見
				item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
			}
		});
	},

	// 將視圖中心移動到指定積木
	centerOnBlock: function (block) {
		if (!block) {
			return;
		}

		// 通過 Blockly API 將視圖中心移動到積木位置
		window.getBlocklyWorkspace().centerOnBlock(block.id);
	},

	// 導航到下一個結果
	navigateToNextResult: function () {
		if (this.searchResults.length === 0) {
			return;
		}

		this.currentResultIndex = (this.currentResultIndex + 1) % this.searchResults.length;
		this.highlightCurrentResult();
	},

	// 導航到上一個結果
	navigateToPrevResult: function () {
		if (this.searchResults.length === 0) {
			return;
		}

		this.currentResultIndex = (this.currentResultIndex - 1 + this.searchResults.length) % this.searchResults.length;
		this.highlightCurrentResult();
	},

	// 更新導航按鈕的可見性
	updateNavigationVisibility: function (visible) {
		const navContainer = document.querySelector('.search-navigation');
		navContainer.style.display = visible ? 'flex' : 'none';
	},
};

// 主題切換處理函數
function toggleTheme() {
	// 切換主題
	currentTheme = currentTheme === 'light' ? 'dark' : 'light';

	// 更新主題狀態
	updateTheme(currentTheme);

	// 儲存設定到 VS Code
	vscode.postMessage({
		command: 'updateTheme',
		theme: currentTheme,
	});
}

// 重新整理程式碼處理函數
function handleRefreshCode() {
	try {
		log.info('開始重新整理程式碼...');

		// 獲取重新整理按鈕和圖示
		const refreshButton = document.getElementById('refreshButton');
		const refreshSvg = refreshButton.querySelector('.refresh-svg');

		// 啟動旋轉動畫
		refreshSvg.classList.add('spinning');

		// 獲取工作區
		const workspace = window.getBlocklyWorkspace();
		if (!workspace) {
			log.error('無法獲取 Blockly 工作區');
			return;
		}

		const mOutputValidation = validateTxtMOutputPreflight(workspace, 'code-output', { showToast: true });
		if (isTxtProgrammingLanguageActive() && (!mOutputValidation.canExport || !mOutputValidation.canGenerate)) {
			refreshSvg.classList.remove('spinning');
			log.warn('TXT M output validation blocked refresh code output');
			return;
		}

		// 根據當前程式語言生成程式碼
		const code = generateCode(workspace);

		// 發送更新訊息到擴充功能
		vscode.postMessage({
			command: 'updateCode',
			code: code,
			language: window.currentProgrammingLanguage,
			mOutputValidation,
			...getGeneratedBuildSettings(),
		});

		log.info(`程式碼重新整理完成 (語言: ${window.currentProgrammingLanguage})`);

		// 2秒後停止旋轉動畫
		setTimeout(() => {
			refreshSvg.classList.remove('spinning');
		}, 2000);
	} catch (error) {
		log.error('重新整理程式碼時發生錯誤:', error);

		// 停止旋轉動畫
		const refreshButton = document.getElementById('refreshButton');
		const refreshSvg = refreshButton.querySelector('.refresh-svg');
		refreshSvg.classList.remove('spinning');
	}
}

// 更新主題
function updateTheme(theme) {
	const lightIcon = document.getElementById('lightIcon');
	const darkIcon = document.getElementById('darkIcon');

	// 更新 body 的 class，與預覽模式保持一致
	document.body.classList.remove('theme-light', 'theme-dark');
	document.body.classList.add(`theme-${theme}`);

	if (theme === 'dark') {
		lightIcon.style.display = 'none';
		darkIcon.style.display = 'block';

		// 套用深色主題到 Blockly
		if (window.getBlocklyWorkspace()) {
			window.getBlocklyWorkspace().setTheme(window.SingularBlocklyDarkTheme);
		}
	} else {
		lightIcon.style.display = 'block';
		darkIcon.style.display = 'none';

		// 套用淺色主題到 Blockly
		if (window.getBlocklyWorkspace()) {
			window.getBlocklyWorkspace().setTheme(window.SingularBlocklyTheme);
		}
	}

	refreshTxtVirtualControlsUI();
}

// 監聽語言變更事件
window.addEventListener('languageChanged', function (event) {
	log.info(`語言已變更為: ${event.detail.language}`);
	// 更新主編輯視窗UI文字
	updateEditorUITexts();
	// 更新備份管理視窗的文字
	updateBackupModalTexts();
	// 更新函式積木搜尋視窗的文字
	updateFunctionSearchModalTexts();
	// 更新 TXT 連線設定視窗的文字
	updateTxtConnectionPanelTexts();
	// 更新 TXT I/O 測試面板的文字
	updateTxtTestPanelTexts();
	// 更新 TXT 感測器下拉選單文字
	refreshTxtSensorSelectOptions();
	refreshTxtVirtualControlsUI();
	// 更新語言選單文字（例如 Auto 標籤）
	populateLanguageSelect();

	// 如果備份列表已顯示，更新其UI
	if (document.getElementById('backupModal').open) {
		// 刷新備份列表以更新按鈕文字
		backupManager.refreshBackupList();
	}
});

document.addEventListener('DOMContentLoaded', async () => {
	log.info('Blockly Edit page loaded');

	initToolbarIconButtonLabels();
	initToolbarActions();
	// 更新主編輯視窗UI文字的多語言支援
	updateEditorUITexts();
	// 更新 TXT 連線設定視窗的多語言支援
	updateTxtConnectionPanelTexts();

	// 動態生成開發板選項
	populateBoardOptions();
	// 動態生成語言選單
	populateLanguageSelect();
	document.getElementById('themeToggle').addEventListener('click', toggleTheme);
	const provideFeedbackButton = document.getElementById('provideFeedbackButton');
	if (provideFeedbackButton) {
		provideFeedbackButton.addEventListener('click', () => {
			vscode.postMessage({ command: 'provideFeedback' });
		});
	}
	// 語言選單：選了就切換；切換失敗時 updateLanguageSelectionUI 會改回原本的選項
	const languageSelect = document.getElementById('languageSelect');
	if (languageSelect) {
		languageSelect.addEventListener('change', () => handleLanguageSelection(languageSelect.value));
	}
	// 註冊重新整理按鈕事件
	document.getElementById('refreshButton').addEventListener('click', handleRefreshCode);

	// 初始化備份管理器
	backupManager.init();
	initModalAccessibility();
	// 初始化函式積木搜尋功能
	functionSearch.init();
	// 初始化快速備份功能 (Ctrl+S / Cmd+S)
	quickBackup.init();

	// 初始化範例瀏覽器功能
	initSampleBrowser();
	// 初始化積木包管理（ESP32）
	blockPackManager.init();
	// 初始化 CyberBrick 上傳設定齒輪與對話框
	initCyberBrickUploadSettingsPanel();

	// T015: 初始化剪貼簿操作監聽器 (Ctrl+C/V/X)
	// 監聽複製、貼上、剪下操作以鎖定保存
	document.addEventListener('keydown', e => {
		if (shouldBypassGlobalKeyboardShortcut(e)) {
			return;
		}
		if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x'].includes(e.key.toLowerCase())) {
			// 開始剪貼簿操作鎖定
			startClipboardLock();
		}
	});
	document.addEventListener('keyup', e => {
		if (shouldBypassGlobalKeyboardShortcut(e)) {
			return;
		}
		if (['c', 'v', 'x'].includes(e.key.toLowerCase())) {
			// 延遲結束剪貼簿操作鎖定（確保事件處理完成）
			setTimeout(() => {
				endClipboardLock();
			}, 100);
		}
	});
	log.info('剪貼簿操作監聽器已初始化 (Ctrl+C/V/X)');

	// 初始化實驗積木提示
	try {
		if (window.experimentalBlocksNotice) {
			if (typeof window.experimentalBlocksNotice.init === 'function') {
				window.experimentalBlocksNotice.init();
			} else {
				log.warn('[實驗積木] experimentalBlocksNotice.init 不是函式');
			}
		} else {
			log.warn('[實驗積木] 實驗積木提示管理器未定義');
		}
	} catch (e) {
		log.error('[實驗積木] 初始化實驗積木提示時發生錯誤:', e);
	}
	// 在初始化時先輸出一次實驗積木清單
	log.info('初始化階段輸出實驗積木清單');
	if (typeof window.logExperimentalBlocks === 'function') {
		window.logExperimentalBlocks();
	}
	// 載入 toolbox 配置
	const response = await fetch(window.TOOLBOX_URL);
	const toolboxConfig = await response.json();
	// Blockly utils 兼容性包裝器
	const blocklyUtils = {
		replaceMessageReferences: text => {
			// 如果文本為空或未定義，直接返回
			if (!text) {
				return text;
			}

			// 檢查是否有原生 API
			if (Blockly.utils && typeof Blockly.utils.replaceMessageReferences === 'function') {
				return Blockly.utils.replaceMessageReferences(text);
			}

			// 實現自定義的語言變數替換邏輯
			return text.replace(/%{([^}]*)}/g, function (match, key) {
				if (window.languageManager && typeof window.languageManager.getMessage === 'function') {
					return window.languageManager.getMessage(key, match);
				}
				return match; // 如果沒有語言管理器，返回原始匹配文本
			});
		},
	};

	// 新增：在注入前處理 toolbox 配置中的翻譯
	const processTranslations = obj => {
		if (typeof obj === 'object') {
			for (let key in obj) {
				if (typeof obj[key] === 'string') {
					obj[key] = blocklyUtils.replaceMessageReferences(obj[key]);
				} else if (typeof obj[key] === 'object') {
					processTranslations(obj[key]);
				}
			}
		}
		return obj;
	};

	// 處理翻譯
	processTranslations(toolboxConfig);

	// 根據當前主題設定選擇初始主題
	const theme = currentTheme === 'dark' ? window.SingularBlocklyDarkTheme : window.SingularBlocklyTheme;
	let workspace = window.blocklyRuntime.createWorkspace('blocklyDiv', {
		toolbox: toolboxConfig,
		theme: theme, // 使用根據設定選擇的主題
		renderer: 'thrasos',
		media: window.BLOCKLY_MEDIA_URL,
		trashcan: true, // 添加垃圾桶
		plugins: { flyoutsVerticalToolbox: 'singularVerticalFlyout' }, // 積木清單避開浮動工具列
		maxInstances: {
			micropython_main: 1,
			txt_setup: 1,
			arduino_setup_loop: 1,
		},
		move: {
			scrollbars: true,
			drag: true,
			wheel: false, // 設為 false 避免與縮放功能衝突
		},
		zoom: {
			controls: true, // 添加放大縮小控制
			wheel: true, // 允許使用滾輪縮放
			startScale: 1.0, // 初始縮放比例
			maxScale: 3, // 最大縮放比例
			minScale: 0.3, // 最小縮放比例
			scaleSpeed: 1.2, // 縮放速度
			pinch: true, // 支援觸控設備的縮放
		},
	});
	// 根據初始主題設定更新 UI
	updateTheme(currentTheme);
	updateToolbarToolboxClearance();
	initTxtVirtualControlsUI();

	// 創建預設變數 i
	if (!workspace.getVariableMap().getVariable('i')) {
		workspace.getVariableMap().createVariable('i');
	}

	// 初始化時根據當前開發板過濾 toolbox (預設為 arduino_uno)
	// 這確保在沒有儲存狀態時,toolbox 也能正確顯示
	const initialBoard = window.currentBoard || 'arduino_uno';
	await updateToolboxForBoard(workspace, initialBoard);

	// 添加工作區點擊事件，用於清除搜尋高亮顯示
	const handleWorkspaceSurfaceClick = e => {
		// 檢查點擊是否發生在積木上
		const targetElement = e.target;
		// 如果點擊的是工作區背景或空白區域 (非積木)
		if (!targetElement.closest('.blocklyDraggable') && !targetElement.closest('.blocklyBubbleCanvas')) {
			// 清除所有積木的高亮樣式
			workspace.getAllBlocks().forEach(block => {
				block.getSvgRoot()?.classList.remove('singular-search-highlight');
			});
		}
	};

	// 註冊函式類別的 flyout callback
	const functionFlyoutCallback = function (workspace) {
		const blocks = [{ kind: 'block', type: 'arduino_function' }];

		// 為每個已定義的函式建立 JSON call block state。
		const functions = workspace.getBlocksByType('arduino_function', false);
		if (functions.length > 0) {
			functions.forEach(functionBlock => {
				const funcName = functionBlock.getFieldValue('NAME');
				if (funcName) {
					const arguments_ = Array.isArray(functionBlock.arguments_) ? functionBlock.arguments_.slice() : [];
					const argumentTypes = Array.isArray(functionBlock.argumentTypes_)
						? functionBlock.argumentTypes_.slice()
						: [];
					const inputs = {};
					argumentTypes.forEach((type, index) => {
						const shadow = window.getParameterShadowState(type);
						if (shadow) {
							inputs[`ARG${index}`] = { shadow };
						}
					});
					blocks.push({
						kind: 'block',
						type: 'arduino_function_call',
						extraState: {
							version: 1,
							name: funcName,
							arguments: arguments_,
							argumentTypes,
						},
						...(Object.keys(inputs).length > 0 ? { inputs } : {}),
					});
				}
			});
		}

		return blocks;
	};

	const attachWorkspaceBaseIntegrations = targetWorkspace => {
		targetWorkspace.getInjectionDiv().addEventListener('click', handleWorkspaceSurfaceClick);
		// Blockly 13 的公開 variables flyout 會回傳 JSON items，並使用 dialog adapter。
		targetWorkspace.registerToolboxCategoryCallback('VARIABLE', Blockly.Variables.flyoutCategory);
		targetWorkspace.registerToolboxCategoryCallback('FUNCTION', functionFlyoutCallback);
		if (typeof window.setupFunctionStackProtection === 'function') {
			window.setupFunctionStackProtection(targetWorkspace);
		}
	};
	attachWorkspaceBaseIntegrations(workspace);

	// 載入鎖定標記，防止 FileWatcher 觸發的 loadWorkspace 立即保存導致無限循環
	let isLoadingFromFileWatcher = false;

	// 存檔在鎖定期間被略過；解除鎖定時要補存，否則那次修改永遠不會寫進 main.json
	let saveSkipped = false;
	// 外部重載剛載入完的內容；解除鎖定時和它相同，代表使用者沒有改過，不用補存
	let externallyLoadedState = null;

	/**
	 * 判斷 Blockly 序列化狀態是否為空
	 * @param {Object} state Blockly.serialization.workspaces.save() 的回傳值
	 * @returns {boolean} true 表示狀態為空
	 */
	const isWorkspaceStateEmpty = state => {
		return !state || !state.blocks || !state.blocks.blocks || state.blocks.blocks.length === 0;
	};

	// 保存工作區狀態的函數
	const saveWorkspaceState = () => {
		// T014: 使用整合的 shouldSkipSave() 守衛條件
		if (shouldSkipSave()) {
			saveSkipped = true;
			return;
		}
		saveSkipped = false;

		try {
			const state = Blockly.serialization.workspaces.save(workspace);

			txtVirtualControlsState.document.canvas.lastViewport = {
				scrollX: workspace.scrollX,
				scrollY: workspace.scrollY,
				zoom: workspace.getScale(),
			};

			// 空狀態檢查 - 防止意外覆寫有效資料
			if (isWorkspaceStateEmpty(state) && !hasTxtVirtualControlsData()) {
				log.warn('跳過保存：工作區為空');
				return;
			}

			vscode.postMessage(
				appendTxtVirtualControlsPayload({
				command: 'saveWorkspace',
				state: state,
				board: boardSelect.value,
				}, boardSelect.value)
			);
		} catch (error) {
			log.error('保存工作區狀態失敗:', error);
		}
	};
	window.saveBlocklyWorkspaceState = saveWorkspaceState;
	// 檢查是否為積木相關事件的輔助函數
	const isBlockChangeEvent = event => {
		return (
			event.type === Blockly.Events.BLOCK_MOVE ||
			event.type === Blockly.Events.BLOCK_CHANGE ||
			event.type === Blockly.Events.BLOCK_DELETE ||
			event.type === Blockly.Events.BLOCK_CREATE
		);
	};

	// 主程式積木類型判定與刪除保護
	const getMainBlockType = boardId => {
		if (!boardId) {
			return 'arduino_setup_loop';
		}
		if (boardId === 'txt') {
			return 'txt_setup';
		}
		if (boardId === 'cyberbrick') {
			return 'micropython_main';
		}
		const boardConfig = window.BOARD_CONFIGS ? window.BOARD_CONFIGS[boardId] : null;
		if (boardConfig && boardConfig.language === 'micropython') {
			return 'micropython_main';
		}
		return 'arduino_setup_loop';
	};

	const isTxtBoardId = boardId => {
		if (!boardId) {
			return false;
		}
		if (boardId === 'txt') {
			return true;
		}
		const boardConfig = window.BOARD_CONFIGS ? window.BOARD_CONFIGS[boardId] : null;
		return boardConfig?.language === 'txt';
	};

	const mainBlockCountState = {
		blockType: null,
		count: 0,
	};

	const txtWorkspaceValidationState = {
		signature: null,
	};

	const updateTxtWorkspaceValidation = workspace => {
		if (!workspace) {
			return;
		}

		const boardId = window.currentBoard || (boardSelect ? boardSelect.value : 'arduino_uno');
		if (!isTxtBoardId(boardId)) {
			txtWorkspaceValidationState.signature = null;
			return;
		}

		const topBlocks = workspace.getTopBlocks(false).filter(block => block && !block.isInsertionMarker_);
		const setupBlocks = workspace.getBlocksByType('txt_setup', false);
		const processBlocks = workspace.getBlocksByType('txt_process', false);
		const hasTopLevelContent = topBlocks.length > 0;
		const mOutputValidation = buildTxtMOutputPreflightSummary(workspace);
		applyTxtMOutputConflictWarnings(workspace, mOutputValidation);
		const mOutputWarningMessage = (mOutputValidation.warnings || []).join('\n');

		let warningMessage = '';
		if (setupBlocks.length > 1) {
			warningMessage =
				window.languageManager?.getMessage(
					'TXT_SETUP_DUPLICATE_WARNING',
					'Detected multiple "TXT Setup" blocks. Please delete the extra blocks.'
				) || 'Detected multiple "TXT Setup" blocks. Please delete the extra blocks.';
		} else if (hasTopLevelContent && setupBlocks.length === 0) {
			warningMessage =
				window.languageManager?.getMessage(
					'TXT_SETUP_REQUIRED_WARNING',
					'TXT workspace requires one "TXT Setup" block.'
				) || 'TXT workspace requires one "TXT Setup" block.';
		} else if (hasTopLevelContent && processBlocks.length === 0) {
			warningMessage =
				window.languageManager?.getMessage(
					'TXT_PROCESS_REQUIRED_WARNING',
					'TXT workspace requires at least one "TXT Process" block.'
				) || 'TXT workspace requires at least one "TXT Process" block.';
		} else if (mOutputWarningMessage) {
			warningMessage = mOutputWarningMessage;
		}

		const signature = `${setupBlocks.length}:${processBlocks.length}:${hasTopLevelContent ? 1 : 0}:${mOutputWarningMessage}:${warningMessage}`;
		if (!warningMessage) {
			txtWorkspaceValidationState.signature = signature;
			return;
		}

		if (txtWorkspaceValidationState.signature === signature) {
			return;
		}

		txtWorkspaceValidationState.signature = signature;
		vscode.postMessage({
			command: 'showToast',
			type: 'warning',
			message: warningMessage,
		});
	};

	/**
	 * 事件觸發的 TXT 檢查每批事件只做一次（原因同 scheduleTxtVirtualButtonReferenceRefresh）。
	 * 執行時才讀 workspace，拿到的一定是目前的工作區；載入與換板仍直接呼叫 updateTxtWorkspaceValidation。
	 */
	let txtWorkspaceValidationScheduled = false;
	const scheduleTxtWorkspaceValidation = () => {
		if (txtWorkspaceValidationScheduled) {
			return;
		}
		txtWorkspaceValidationScheduled = true;
		queueMicrotask(() => {
			txtWorkspaceValidationScheduled = false;
			updateTxtWorkspaceValidation(workspace);
		});
	};

	/**
	 * 工作區完全沒有積木時，放一個該板子的主程式積木並回傳該積木（沒放就回傳 null）。
	 * 只在空白時加，已經有積木（包含別的板子留下的）就不動。
	 */
	const ensureMainBlockForBoard = (workspace, boardId) => {
		if (!workspace || workspace.getTopBlocks(false).length > 0) {
			return null;
		}
		const blockType = getMainBlockType(boardId);
		if (!Blockly.Blocks[blockType]) {
			return null;
		}
		try {
			return Blockly.serialization.blocks.append({ type: blockType, x: 0, y: 0 }, workspace);
		} catch (error) {
			log.warn('[blockly] 建立主程式積木失敗', error);
			return null;
		}
	};

	/**
	 * 工作區是否只有一個什麼都沒接的主程式積木。
	 */
	const isOnlyEmptyMainBlock = workspace => {
		const topBlocks = workspace?.getTopBlocks(false) || [];
		if (topBlocks.length !== 1) {
			return false;
		}
		const [block] = topBlocks;
		return ['arduino_setup_loop', 'micropython_main', 'txt_setup'].includes(block.type) && block.getChildren(false).length === 0;
	};

	const protectMainBlockState = (workspace, validateTxtWorkspace = updateTxtWorkspaceValidation) => {
		if (!workspace) {
			return false;
		}
		window.blocklyRuntime.installRequiredMainBlockDisableGuard();
		const mainBlockStateRepaired = window.blocklyRuntime.repairRequiredMainBlockDisabledReasons(workspace);

		const boardId = window.currentBoard || (boardSelect ? boardSelect.value : 'arduino_uno');
		const blockType = getMainBlockType(boardId);
		const blocks = workspace.getBlocksByType(blockType, false);
		const isTxtBoard = isTxtBoardId(boardId);

		if (!blocks || blocks.length === 0) {
			mainBlockCountState.blockType = blockType;
			mainBlockCountState.count = 0;
			if (isTxtBoard) {
				validateTxtWorkspace(workspace);
			}
			return mainBlockStateRepaired;
		}

		const shouldBeDeletable = blocks.length > 1;
		blocks.forEach(block => {
			if (block && typeof block.setDeletable === 'function') {
				block.setDeletable(shouldBeDeletable);
			}
		});

		const shouldWarn =
			blocks.length > 1 && (mainBlockCountState.blockType !== blockType || mainBlockCountState.count !== blocks.length);

		if (shouldWarn) {
			const warningMessage =
				(isTxtBoard
					? window.languageManager?.getMessage(
						'TXT_SETUP_DUPLICATE_WARNING',
						'Detected multiple "TXT Setup" blocks. Please delete the extra blocks.'
					)
					: window.languageManager?.getMessage('MAIN_BLOCK_DUPLICATE_WARNING', '偵測到多個主程式積木，請刪除多餘的積木')) ||
				(isTxtBoard
					? 'Detected multiple "TXT Setup" blocks. Please delete the extra blocks.'
					: '偵測到多個主程式積木，請刪除多餘的積木');

			vscode.postMessage({
				command: 'showToast',
				type: 'warning',
				message: warningMessage,
			});
		}

		mainBlockCountState.blockType = blockType;
		mainBlockCountState.count = blocks.length;
		if (isTxtBoard) {
			validateTxtWorkspace(workspace);
		}
		return mainBlockStateRepaired;
	};

	// 拖動狀態追蹤：避免在拖動過程中執行昂貴的操作
	let isDraggingBlock = false;
	let pendingCodeUpdate = false;
	let codeUpdateDebounceTimer = null;

	// === 025-fix-drag-reload-crash: 新增狀態變數 ===
	// T002: 剪貼簿操作鎖定旗標 - 防止 Ctrl+C/V/X 期間觸發不完整儲存
	let isClipboardOperationInProgress = false;
	// T003: FileWatcher 重載請求暫存 - 延遲到拖曳結束後執行
	let pendingExternalWorkspaceLoad = null;
	// T004: 剪貼簿操作鎖定計時器
	let clipboardLockTimer = null;
	// T004a: 剪貼簿操作最大鎖定時間（防止無限延長）
	const CLIPBOARD_MAX_LOCK_TIME = 5000; // 5000ms
	let clipboardLockStartTime = null;

	/**
	 * T005: 檢查是否正在拖曳中（雙重檢查機制）
	 * 使用 OR 邏輯同時檢查 isDraggingBlock 旗標和 workspace.isDragging()
	 * @returns {boolean} 是否正在拖曳
	 */
	const isCurrentlyDragging = () => {
		return isDraggingBlock || (workspace && workspace.isDragging());
	};

	/**
	 * T006: 檢查是否應該跳過儲存操作
	 * 整合所有儲存守衛條件：拖曳、剪貼簿鎖定、FileWatcher 載入
	 * @returns {boolean} 是否應該跳過儲存
	 */
	const shouldSkipSave = () => {
		// 條件 1: 正在拖曳中
		if (isCurrentlyDragging()) {
			log.info('跳過保存：正在拖曳');
			return true;
		}
		// 條件 2: 語言切換重載中
		if (isLanguageSwitchReloading) {
			log.info('跳過保存：語言切換重載中');
			return true;
		}
		// 條件 3: 剪貼簿操作鎖定中
		if (isClipboardOperationInProgress) {
			log.info('跳過保存：剪貼簿操作鎖定中');
			return true;
		}
		// 條件 4: 正在從 FileWatcher 載入
		if (isLoadingFromFileWatcher) {
			log.info('跳過保存：正在從 FileWatcher 載入');
			return true;
		}
		return false;
	};

	/** 解除鎖定後，補上鎖定期間被略過的存檔 */
	const saveIfSkipped = () => {
		if (!saveSkipped) {
			return;
		}
		if (externallyLoadedState !== null && !isLoadingFromFileWatcher) {
			if (serializeForComparison() === externallyLoadedState) {
				saveSkipped = false;
				return;
			}
		}
		saveWorkspaceState();
	};

	const serializeForComparison = () =>
		JSON.stringify([Blockly.serialization.workspaces.save(workspace), boardSelect.value, txtVirtualControlsState.document.controls]);

	/**
	 * T007: 執行待處理的 FileWatcher 重載請求
	 * 在拖曳結束後檢查並執行暫存的重載請求
	 */
	const processPendingReload = () => {
		if (pendingExternalWorkspaceLoad && !isCurrentlyDragging()) {
			log.info('拖曳結束，執行待處理的外部工作區重載');
			const pendingMessage = pendingExternalWorkspaceLoad;
			pendingExternalWorkspaceLoad = null;
			void handleWorkspaceLoadMessage(pendingMessage);
		}
	};

	/**
	 * T012: 開始剪貼簿操作鎖定
	 * 設置鎖定旗標並啟動安全超時計時器
	 */
	const startClipboardLock = () => {
		isClipboardOperationInProgress = true;
		clipboardLockStartTime = Date.now();

		// 清除之前的計時器
		if (clipboardLockTimer) {
			clearTimeout(clipboardLockTimer);
		}

		// 設置安全超時（防止無限鎖定）
		clipboardLockTimer = setTimeout(() => {
			if (isClipboardOperationInProgress) {
				log.warn(`剪貼簿操作鎖定超過 ${CLIPBOARD_MAX_LOCK_TIME}ms，強制解鎖`);
				endClipboardLock();
			}
		}, CLIPBOARD_MAX_LOCK_TIME);

		log.info('剪貼簿操作開始，設置鎖定');
	};

	/**
	 * T013: 結束剪貼簿操作鎖定
	 * 清除鎖定旗標和計時器
	 */
	const endClipboardLock = () => {
		isClipboardOperationInProgress = false;
		clipboardLockStartTime = null;

		if (clipboardLockTimer) {
			clearTimeout(clipboardLockTimer);
			clipboardLockTimer = null;
		}

		log.info('剪貼簿操作結束，解除鎖定');
		saveIfSkipped();
	};
	// === 025-fix-drag-reload-crash: 狀態變數結束 ===

	// 視角保持狀態：用於在積木刪除時保持視角位置
	// stableViewport: 持續追蹤「穩定狀態」的視角（沒有拖曳時的位置）
	// viewportState: 當拖曳開始時鎖定的視角（用於恢復）
	// viewportLocked: 是否正在鎖定視角（用於攔截 VIEWPORT_CHANGE 事件）
	// lockedViewport: 鎖定時的視角位置
	let stableViewport = null;
	let viewportState = null;
	let viewportRestoreTimer = null;
	let stableViewportUpdateTimer = null;
	let viewportLocked = false;
	let lockedViewport = null;

	// 延遲執行程式碼更新的函數（避免頻繁更新造成卡頓）
	const debouncedCodeUpdate = () => {
		if (codeUpdateDebounceTimer) {
			clearTimeout(codeUpdateDebounceTimer);
		}
		codeUpdateDebounceTimer = setTimeout(() => {
			try {
				const mOutputValidation = validateTxtMOutputPreflight(workspace, 'code-output', { showToast: false });
				if (isTxtProgrammingLanguageActive() && (!mOutputValidation.canExport || !mOutputValidation.canGenerate)) {
					log.warn('TXT M output validation blocked automatic code output');
					return;
				}
				const code = generateCode(workspace);
				vscode.postMessage({
					command: 'updateCode',
					code: code,
					language: window.currentProgrammingLanguage,
					mOutputValidation,
					...getGeneratedBuildSettings(),
				});
			} catch (err) {
				log.warn('代碼生成錯誤（積木設定有問題，仍繼續儲存工作區）:', err);
			}
			// 無論代碼生成是否成功，都執行儲存和標記完成
			saveWorkspaceState();
			pendingCodeUpdate = false;
		}, 300); // T015: 300ms 延遲，配合剪貼簿操作鎖定機制
	};

	// 單一的工作區變更監聯器
	const handleWorkspaceChange = event => {
		// 視角鎖定機制：在刪除進行中時，立即恢復視角以防止閃爍
		if (viewportLocked && event.type === Blockly.Events.VIEWPORT_CHANGE) {
			// 立即將視角拉回鎖定位置
			if (lockedViewport) {
				workspace.scroll(lockedViewport.scrollX, lockedViewport.scrollY);
			}
			return;
		}

		// 持續追蹤穩定的視角位置（在沒有拖曳時更新）
		// 這樣當拖曳開始時，我們有拖曳「之前」的正確視角位置
		// 使用 workspace.scrollX/scrollY 而非 getMetrics().viewLeft/viewTop
		// 因為 scroll() 方法使用的是 scrollX/scrollY 的座標系統
		if (!isDraggingBlock && !viewportRestoreTimer && !viewportLocked) {
			clearTimeout(stableViewportUpdateTimer);
			stableViewportUpdateTimer = setTimeout(() => {
				stableViewport = {
					scrollX: workspace.scrollX,
					scrollY: workspace.scrollY,
					scale: workspace.getScale(),
				};
			}, 50); // 50ms 延遲避免過於頻繁更新
		}

		// 處理 BLOCK_DRAG 事件來追蹤拖動狀態
		if (event.type === Blockly.Events.BLOCK_DRAG) {
			isDraggingBlock = event.isStart;

			// 視角保持機制：在拖曳開始時，使用之前追蹤的穩定視角
			// 因為 BLOCK_DRAG isStart 觸發時，Blockly 可能已經開始移動視角了
			if (event.isStart && !viewportState) {
				// 優先使用之前追蹤的穩定視角，如果沒有則使用當前位置
				if (stableViewport) {
					viewportState = { ...stableViewport };
				} else {
					viewportState = {
						scrollX: workspace.scrollX,
						scrollY: workspace.scrollY,
						scale: workspace.getScale(),
					};
				}
			}

			if (!event.isStart && pendingCodeUpdate) {
				// 拖動結束且有待處理的更新，執行延遲更新
				debouncedCodeUpdate();
			}

			// 拖曳結束但沒有刪除積木時，清除視角狀態（延遲清除以確保不會過早清除）
			if (!event.isStart) {
				setTimeout(() => {
					// 如果沒有進行中的視角恢復計時器，表示沒有刪除事件，可以清除狀態
					if (!viewportRestoreTimer && viewportState) {
						viewportState = null;
					}
				}, 200);

				// T009: 拖曳結束後，延遲 100ms 執行待處理的 FileWatcher 重載請求
				setTimeout(() => {
					processPendingReload();
					saveIfSkipped();
				}, 100);
			}
			return;
		}

		// 忽略拖動中的 UI 事件
		if (event.isUiEvent) {
			return;
		}

		if (
			event.type === Blockly.Events.BLOCK_CREATE ||
			event.type === Blockly.Events.BLOCK_DELETE ||
			(event.type === Blockly.Events.BLOCK_CHANGE && event.element === 'field')
		) {
			scheduleCyberBrickNamingIssueRefresh(workspace);
		}

		// 視角保持機制：在積木刪除時鎖定視角位置，防止 Blockly 內部的視角跳動
		if (event.type === Blockly.Events.BLOCK_DELETE) {
			// 立即鎖定視角，使用穩定視角或當前視角
			if (!viewportLocked) {
				lockedViewport = stableViewport
					? { ...stableViewport }
					: {
							scrollX: workspace.scrollX,
							scrollY: workspace.scrollY,
							scale: workspace.getScale(),
						};
				viewportLocked = true;
			}

			// 使用 debounce 機制處理批次刪除
			clearTimeout(viewportRestoreTimer);
			viewportRestoreTimer = setTimeout(() => {
				// 解除鎖定並做最終恢復
				if (lockedViewport) {
					workspace.scroll(lockedViewport.scrollX, lockedViewport.scrollY);
					if (workspace.getScale() !== lockedViewport.scale) {
						workspace.setScale(lockedViewport.scale);
					}
				}
				// 延遲解除鎖定，確保 Blockly 的所有後續視角變更都被攔截
				setTimeout(() => {
					viewportLocked = false;
					lockedViewport = null;
					viewportState = null;
				}, 200);
				viewportRestoreTimer = null;
			}, 50);
		}

		// 監聽 esp32_pwm_setup 積木的變更並即時更新全域配置
		if (event.type === Blockly.Events.BLOCK_CHANGE && event.blockId) {
			const block = workspace.getBlockById(event.blockId);
			if (block && block.type === 'esp32_pwm_setup') {
				const frequency = parseInt(block.getFieldValue('FREQUENCY')) || 75000;
				const resolution = parseInt(block.getFieldValue('RESOLUTION')) || 8;
				window.esp32PwmFrequency = frequency;
				window.esp32PwmResolution = resolution;
				log.debug(`[PWM Config] 即時更新: ${frequency}Hz @ ${resolution}bit`);
			}
		}

		// T013: 剪貼簿操作期間新增積木時動態延長鎖定
		if (event.type === Blockly.Events.BLOCK_CREATE && isClipboardOperationInProgress) {
			// 檢查是否已超過最大鎖定時間
			const lockDuration = clipboardLockStartTime ? Date.now() - clipboardLockStartTime : 0;
			if (lockDuration < CLIPBOARD_MAX_LOCK_TIME) {
				// 重設鎖定計時器，延長鎖定直到所有積木建立完成
				if (clipboardLockTimer) {
					clearTimeout(clipboardLockTimer);
				}
				clipboardLockTimer = setTimeout(() => {
					endClipboardLock();
				}, 300); // 300ms 後如果沒有新的 BLOCK_CREATE 事件就解除鎖定
				log.info('剪貼簿操作：偵測到新積木建立，延長鎖定時間');
			}
		}

		// 監聽 esp32_pwm_setup 積木的新增/刪除
		if (event.type === Blockly.Events.BLOCK_CREATE || event.type === Blockly.Events.BLOCK_DELETE) {
			// 檢查是否是 esp32_pwm_setup 積木
			let isEsp32PwmBlock = false;
			if (event.type === Blockly.Events.BLOCK_DELETE && event.oldJson && event.oldJson.type === 'esp32_pwm_setup') {
				isEsp32PwmBlock = true;
			} else if (event.type === Blockly.Events.BLOCK_CREATE && event.blockId) {
				const block = workspace.getBlockById(event.blockId);
				if (block && block.type === 'esp32_pwm_setup') {
					isEsp32PwmBlock = true;
				}
			}

			// 延遲重建配置,確保所有積木事件完成
			setTimeout(() => {
				rebuildPwmConfig(workspace);

				// 如果是 esp32_pwm_setup 積木的新增/刪除，立即觸發程式碼更新
				if (isEsp32PwmBlock) {
					log.debug('[PWM Config] PWM 設定積木變動，觸發程式碼更新');
					try {
						const code = generateCode(workspace);
						vscode.postMessage({
							command: 'updateCode',
							code: code,
							language: window.currentProgrammingLanguage,
							...getGeneratedBuildSettings(),
						});
					} catch (error) {
						log.error('[PWM Config] 程式碼生成失敗:', error);
					}
				}
			}, 100);
		}

		if (
			event.type === Blockly.Events.BLOCK_CREATE ||
			event.type === Blockly.Events.BLOCK_DELETE ||
			(event.type === Blockly.Events.BLOCK_CHANGE && event.element === 'disabled') ||
			(event.type === Blockly.Events.BLOCK_CHANGE &&
				event.element === 'field' &&
				window.blockPacks?.isPackBlockType(workspace.getBlockById(event.blockId)?.type))
		) {
			protectMainBlockState(workspace, scheduleTxtWorkspaceValidation);
			updateEsp32BlockWarnings(workspace, window.getCurrentBoard());
		}

		// 工作區完全載入後修復函數呼叫積木和連接點
		if (event.type === Blockly.Events.FINISHED_LOADING) {
			// 工作區載入完成時輸出實驗積木清單
			log.info('工作區載入完成，輸出實驗積木清單');
			if (typeof window.logExperimentalBlocks === 'function') {
				window.logExperimentalBlocks();
			}

			// 工作區載入完成後，自動更新實驗積木清單
			log.info('工作區載入完成，更新實驗積木清單');
			updateExperimentalBlocksList(workspace);

			// 檢查是否需要顯示實驗積木提示
			setTimeout(() => {
				window.experimentalBlocksNotice?.checkAndShow?.();
			}, 1000);

			// 收集工具箱中的實驗積木
			if (typeof window.collectExperimentalBlocksFromFlyout === 'function') {
				log.info('工作區載入完成，收集工具箱中的實驗積木');
				window.collectExperimentalBlocksFromFlyout();
			}

			// 延遲執行以確保所有積木已完全載入
			setTimeout(() => {
				log.info('工作區載入完成，開始修復函數呼叫積木關聯');

				// 1. 獲取所有函數定義積木
				const functionBlocks = workspace.getBlocksByType('arduino_function', false);
				const functionNamesMap = new Map();

				// 2. 建立函數名稱映射表
				functionBlocks.forEach(block => {
					const name = block.getFieldValue('NAME');
					if (name) {
						functionNamesMap.set(name, block);
					}
				});

				// 3. 更新所有函數呼叫積木
				const callBlocks = workspace.getBlocksByType('arduino_function_call', false);
				callBlocks.forEach(block => {
					// 強制更新呼叫積木
					block.updateFromFunctionBlock_();
					log.info(`修復函數呼叫積木: ${block.getFieldValue('NAME')}`);
				});

				// 4. 為所有函數呼叫積木重建連接點
				if (window._functionCallBlocks && window._functionCallBlocks.length > 0) {
					log.info(`開始重建 ${window._functionCallBlocks.length} 個函數呼叫積木的連接點`);

					// 進行兩次連接嘗試，以增加成功率
					window._functionCallBlocks.forEach(block => {
						try {
							// 檢查呼叫積木是否還在工作區中
							if (block.workspace) {
								// 第一次嘗試：通過更新函數定義來重建連接
								block.updateFromFunctionBlock_();

								// 強制立即更新形狀
								if (block._doUpdateShape) {
									block._doUpdateShape();
								}

								log.info(`重建 ${block.getFieldValue('NAME')} 連接點完成`);
							}
						} catch (err) {
							log.warn(`重建函數呼叫積木連接失敗:`, err);
						}
					});

					// 重置追蹤列表，避免重複處理
					window._functionCallBlocks = [];
				}

				log.info('函數呼叫積木修復完成');

				// 5. 觸發工作區變更，確保連接狀態刷新
				try {
					// 使用標準的 fireChangeListener 方法來觸發變更事件
					const changeEvent = new Blockly.Events.BlockMove();
					workspace.fireChangeListener(changeEvent);
					log.info('工作區連接狀態已刷新');
				} catch (err) {
					log.warn('刷新工作區連接狀態失敗:', err);
				}
			}, 800); // 延長等待時間，確保所有積木已完全載入和初始化
		}
		if (isBlockChangeEvent(event)) {
			scheduleTxtVirtualButtonReferenceRefresh();
		}

		// 監聽函數定義變更，自動刷新工具箱
		if (isBlockChangeEvent(event)) {
			// 檢查是否是函數積木的變更
			const isRelatedToFunction = event.type === Blockly.Events.BLOCK_CREATE || event.type === Blockly.Events.BLOCK_DELETE;

			if (isRelatedToFunction) {
				const block = workspace.getBlockById(event.blockId);
				if (block && block.type === 'arduino_function') {
					// 強制刷新函數類別
					const toolbox = workspace.getToolbox();
					if (toolbox) {
						// 延遲執行以避免頻繁刷新
						if (workspace._refreshFunctionTimeout) {
							clearTimeout(workspace._refreshFunctionTimeout);
						}

						workspace._refreshFunctionTimeout = setTimeout(() => {
							toolbox.refreshSelection();
						}, 300);
					}
				}
			}
		} // 更新程式碼
		if (isBlockChangeEvent(event)) {
			// 記錄積木變動事件
			const eventType = event.type.toString().replace('Blockly.Events.', '');
			const blockId = event.blockId || '(未知ID)';
			let blockInfo = '(未知積木)';
			let blockType = null;

			// 對於刪除事件，需要特殊處理，因為積木已經從工作區中移除
			if (event.type === Blockly.Events.BLOCK_DELETE) {
				// 對於刪除事件，我們可以從事件的oldJson屬性中獲取積木類型
				if (event.oldJson && event.oldJson.type) {
					blockType = event.oldJson.type;
					blockInfo = `刪除的積木類型: ${blockType}`; // 檢查被刪除的積木是否在實驗積木清單中
					if (window.experimentalBlocks.includes(blockType)) {
						log.info(`偵測到實驗性積木被刪除: ${blockType}`);

						// 檢查工作區中是否還有同類型的其他積木
						const sameTypeBlocks = workspace.getBlocksByType(blockType, false); // 積木被刪除，但不從實驗積木清單中移除，確保記錄完整
						// 只記錄日誌，不調用 unregisterExperimentalBlock
						if (!sameTypeBlocks || sameTypeBlocks.length === 0) {
							log.info(`工作區中已沒有 ${blockType} 積木，但保留在實驗積木清單中`);
						} else {
							log.info(`工作區仍有 ${sameTypeBlocks.length} 個 ${blockType} 積木，保留在實驗積木清單中`);
						}
					}
				}
			} else {
				// 對於非刪除事件，嘗試獲取更多積木信息
				try {
					const block = workspace.getBlockById(blockId);
					if (block) {
						blockType = block.type;
						blockInfo = `類型: ${blockType}`;
					}
				} catch (e) {
					// 忽略錯誤
				}
			}
			log.info(`積木變動事件: ${eventType}, ID: ${blockId}, ${blockInfo}`);

			// 檢查是否是實驗性積木
			let isExperimental = false;
			if (blockType && window.experimentalBlocks.includes(blockType)) {
				isExperimental = true;
				log.info(`注意: 變動的積木 "${blockType}" 已在實驗積木清單中`);

				// 如果使用了實驗積木，顯示提示
				window.experimentalBlocksNotice?.checkAndShow?.();
			} else if (blockType && window.potentialExperimentalBlocks.includes(blockType)) {
				log.info(`注意: 變動的積木 "${blockType}" 是潛在實驗積木，將在更新清單時檢查`);
			} // 在積木創建或刪除後，更新實驗積木清單
			if (event.type === Blockly.Events.BLOCK_CREATE || event.type === Blockly.Events.BLOCK_DELETE) {
				// 延遲執行以確保其他事件處理已完成
				setTimeout(() => {
					log.info('檢測到積木變動，主動更新實驗積木清單');
					updateExperimentalBlocksList(workspace);

					// 積木變動後檢查是否需要顯示實驗積木提示
					window.experimentalBlocksNotice?.checkAndShow?.();

					// 積木變動時也嘗試收集工具箱中的實驗積木
					if (typeof window.collectExperimentalBlocksFromFlyout === 'function') {
						log.info('積木變動，收集工具箱中的實驗積木');
						window.collectExperimentalBlocksFromFlyout();
					}
				}, 100);
			}

			// 輸出最新的實驗積木清單（僅非拖動時）
			if (!isDraggingBlock) {
				log.info('實驗積木清單檢查開始 >>>>>>');
				if (typeof window.logExperimentalBlocks === 'function') {
					window.logExperimentalBlocks();
				}
				log.info('實驗積木清單檢查結束 <<<<<<');
			}

			// 程式碼更新：拖動中時延遲執行，避免卡頓
			if (isDraggingBlock) {
				// 標記有待處理的更新，等拖動結束後執行
				pendingCodeUpdate = true;
			} else {
				// 非拖動時使用 debounce 更新，避免短時間內多次更新
				debouncedCodeUpdate();
			}
		}
	};
	workspace.addChangeListener(handleWorkspaceChange);

	window.rebuildEditorWorkspaceForLanguage = async state => {
		workspace = window.blocklyRuntime.recreateWorkspace();
		attachWorkspaceBaseIntegrations(workspace);
		workspace.addChangeListener(handleWorkspaceChange);
		const boardId = window.currentBoard || document.getElementById('boardSelect')?.value || 'arduino_uno';
		await updateToolboxForBoard(workspace, boardId);

		const eventsWereEnabled = Blockly.Events?.isEnabled ? Blockly.Events.isEnabled() : false;
		if (eventsWereEnabled && Blockly.Events?.disable) Blockly.Events.disable();
		try {
			migrateWorkspaceState(state);
			withCyberBrickNameHydrationScope(() => window.blocklyRuntime.loadWorkspaceState(state, workspace));
		} finally {
			if (eventsWereEnabled && Blockly.Events?.enable) Blockly.Events.enable();
		}

		if (!workspace.getVariableMap().getVariable('i')) {
			workspace.getVariableMap().createVariable('i');
		}
		rebuildPwmConfig(workspace);
		protectMainBlockState(workspace);
		refreshCyberBrickNamingIssues(workspace);
		updateEsp32BlockWarnings(workspace, boardId);
		updateTheme(currentTheme);
		workspace.render();
		Blockly.svgResize(workspace);
		updateToolbarToolboxClearance();
		window.updateExperimentalBlocksList?.(workspace);
		window.experimentalBlockMarker?.refreshMarks();
		return workspace;
	};

	// 處理開發板選擇
	let switchBoardTo = null;
	if (boardSelect) {
		/** Switches the board (the select's change event, and an import into an empty project). */
		switchBoardTo = async selectedBoard => {
			const previousBoard = window.currentBoard || 'none';

			// 取得舊板子和新板子的語言類型
			const previousConfig = window.BOARD_CONFIGS[previousBoard];
			const newConfig = window.BOARD_CONFIGS[selectedBoard];
			const previousLanguage = previousConfig?.language || 'arduino';
			const newLanguage = newConfig?.language || 'arduino';

			// 檢測語言類型是否變更（arduino ↔ micropython）
			const isLanguageChanging = previousLanguage !== newLanguage;

			// 檢查工作區是否為空
			const workspaceState = Blockly.serialization.workspaces.save(workspace);
			const hasBlocks = workspaceState?.blocks?.blocks && workspaceState.blocks.blocks.length > 0;
			// 只有一個空的主程式積木（例如剛開的新專案或剛切過板子）不算內容，換語言時不必確認也不必備份。
			const onlyEmptyMainBlock = isOnlyEmptyMainBlock(workspace);
			const hasWorkspaceContent = Boolean(
				(hasBlocks && !onlyEmptyMainBlock) || (isTxtVirtualBoard(previousBoard) && hasTxtVirtualControlsData())
			);

			// 標記是否需要強制儲存（當工作區被清空後）
			let forceEmptySave = false;

			// 如果語言變更且工作區非空，顯示確認對話框
			if (isLanguageChanging && hasWorkspaceContent) {
				log.info(`[blockly] 偵測到語言變更 (${previousLanguage} → ${newLanguage})，工作區非空，顯示確認對話框`);

				// 構建確認訊息
				const warningTitle = window.languageManager
					? window.languageManager.getMessage('BOARD_SWITCH_WARNING_TITLE', '切換開發板類型')
					: '切換開發板類型';
				const warningMessage = window.languageManager
					? window.languageManager.getMessage(
							'BOARD_SWITCH_WARNING_MESSAGE',
							'切換到不同類型的開發板將清空目前的工作區。\n系統會先自動備份您的工作。\n\n確定要繼續嗎？'
						)
					: '切換到不同類型的開發板將清空目前的工作區。\n系統會先自動備份您的工作。\n\n確定要繼續嗎？';

				// 用頁面內的共用確認對話框（webview 沙箱擋掉 confirm()）
				const confirmed = await showConfirmDialog({
					title: warningTitle,
					message: dropTrailingQuestion(warningMessage),
					confirmLabel: window.languageManager?.getMessage('BOARD_SWITCH_CONFIRM', 'Switch and clear') || 'Switch and clear',
					destructive: true,
				});

				if (!confirmed) {
					// 用戶取消，恢復原來的板子選擇
					log.info('[blockly] 用戶取消切換，恢復原板子選擇');
					boardSelect.value = previousBoard;
					return;
				}

				// 備份真的寫好才清空；寫不進去就留在原本的板子
				log.info('[blockly] 用戶確認切換，執行自動備份');
				if (!(await workspaceBackup.backUpNow(workspaceState, previousBoard))) {
					boardSelect.value = previousBoard;
					return;
				}

				// 清空工作區
				log.info('[blockly] 清空工作區');
				workspace.clear();
				applyTxtVirtualControlsDocument(createEmptyTxtVirtualControlsDocument());

				// 標記需要強制儲存空工作區
				forceEmptySave = true;
			} else if (isLanguageChanging && !hasWorkspaceContent) {
				log.info(`[blockly] 偵測到語言變更 (${previousLanguage} → ${newLanguage})，工作區為空，跳過確認對話框`);
				if (onlyEmptyMainBlock) {
					// 舊語言的空主程式積木換成新板子的（下面 ensureMainBlockForBoard 會補上）。
					workspace.clear();
					forceEmptySave = true;
				}
			}

			// 更新全局的currentBoard
			window.setCurrentBoard(selectedBoard);
			// 根據開發板更新 toolbox (顯示/隱藏 ESP32 專屬積木)
			await updateToolboxForBoard(workspace, selectedBoard);
			// 清空後（或本來就是空的）放一個新板子的主程式積木，不留一片空白畫布（Ray，2026-12-03）。
			const addedMainBlock = ensureMainBlockForBoard(workspace, selectedBoard);
			protectMainBlockState(workspace);
			refreshCyberBrickNamingIssues(workspace);
			if (addedMainBlock) {
				scheduleNewMainBlockPlacement(workspace, addedMainBlock);
			}
			// 觸發工作區更新以重新整理積木
			workspace.getAllBlocks().forEach(block => {
				if (block.type.startsWith('arduino_')) {
					block.render();
				}
			});

			// 非 Arduino 主板專用邏輯（MicroPython 及 TXT）
			const boardConfig = window.BOARD_CONFIGS[selectedBoard];
			if (boardConfig?.language === 'micropython' || boardConfig?.language === 'txt') {
				// 切換到非 Arduino 主板時，刪除 platformio.ini 避免與 PlatformIO 衝突
				log.info(`[blockly] 切換到 ${boardConfig.language} 主板，發送刪除 platformio.ini 請求`);
				vscode.postMessage({ command: 'deletePlatformioIni' });
			}

			// 產生器還留著舊板子的函式庫，先用新板子產生一次；產生失敗就不送清單，等下次程式更新再同步。
			let boardSettings = {};
			if (newLanguage === 'arduino' && selectedBoard !== 'none') {
				try {
					generateCode(workspace);
					boardSettings = getGeneratedBuildSettings();
				} catch (error) {
					log.warn('切換開發板後產生程式失敗，先不更新函式庫清單:', error);
				}
			}
			vscode.postMessage({ command: 'updateBoard', board: selectedBoard, ...boardSettings });

			// 如果需要強制儲存（工作區被清空後），直接發送空狀態
			if (forceEmptySave) {
				log.info('[blockly] 強制儲存空工作區狀態與新板子設定');
				const emptyState = Blockly.serialization.workspaces.save(workspace);
				vscode.postMessage(
					appendTxtVirtualControlsPayload({
					command: 'saveWorkspace',
					state: emptyState,
					board: selectedBoard,
					forceSave: true,
					}, selectedBoard)
				);
			} else {
				saveWorkspaceState();
			}
		};
		boardSelect.addEventListener('change', event => switchBoardTo(event.target.value));
	}

	const postWorkspaceLoadFailure = (message, code = 'LIVE_LOAD_FAILED', details = {}) => {
		if (message.initialLoadRequestId) {
			vscode.postMessage({
				command: 'workspaceInitialLoadResult',
				requestId: message.initialLoadRequestId,
				success: false,
				issue: { code, ...details },
			});
		}
		if (message.requestId) {
			vscode.postMessage({
				command: 'workspaceLiveLoadResult',
				requestId: message.requestId,
				generation: message.generation,
				success: false,
				issue: { code, ...details },
			});
		}
	};
	const isWorkspaceLoadExpired = message => Boolean(message.deadlineAt && Date.now() >= message.deadlineAt);
	const getFunctionNamesById = targetWorkspace => {
		const names = new Map();
		try {
			targetWorkspace.getBlocksByType('arduino_function', false).forEach(block => {
				const name = block.getFieldValue('NAME');
				if (name) names.set(block.id, name);
			});
		} catch (error) {
			log.info('取得現有函數名稱失敗', error);
		}
		return names;
	};
	const repairFunctionReferences = (targetWorkspace, previousNames, updateGeneratedCode = false) => {
		const functionNameChanges = new Map();
		targetWorkspace.getBlocksByType('arduino_function', false).forEach(block => {
			const oldName = previousNames.get(block.id);
			const newName = block.getFieldValue('NAME');
			if (oldName && newName && oldName !== newName) {
				functionNameChanges.set(oldName, newName);
				block.oldName_ = newName;
			}
		});
		const callBlocks = targetWorkspace.getBlocksByType('arduino_function_call', false);
		for (const callBlock of callBlocks) {
			const replacement = functionNameChanges.get(callBlock.getFieldValue('NAME'));
			if (replacement) callBlock.getField('NAME')?.setValue(replacement);
			if (typeof callBlock.updateFromFunctionBlock_ === 'function') callBlock.updateFromFunctionBlock_();
		}
		if (updateGeneratedCode) {
			try {
				vscode.postMessage({
					command: 'updateCode',
					code: generateCode(targetWorkspace),
					language: window.currentProgrammingLanguage,
					...getGeneratedBuildSettings(),
				});
			} catch (error) {
				log.warn('更新程式碼失敗:', error);
			}
		}
	};

	// 積木包更新或移除後重新載入目前工作區：重新初始化積木並保留視角
	window.reloadBlocklyWorkspaceForBlockPacks = state => {
		const target = window.getBlocklyWorkspace();
		const previousNames = getFunctionNamesById(target);
		const view = { scrollX: target.scrollX, scrollY: target.scrollY, scale: target.getScale() };
		withCyberBrickNameHydrationScope(() => window.blocklyRuntime.loadWorkspaceState(state, target));
		rebuildPwmConfig(target);
		protectMainBlockState(target);
		repairFunctionReferences(target, previousNames, true);
		target.setScale(view.scale);
		target.scroll(view.scrollX, view.scrollY);
	};

	/**
	 * 浮動工具列蓋住可見區上方的部分（像素，相對於可見區頂端）。
	 */
	const getToolbarTopInset = workspace => {
		let topInset = 0;
		const toolbar = document.querySelector('.controls-container');
		const svgRect = workspace.getParentSvg().getBoundingClientRect();
		const barRect = toolbar?.getBoundingClientRect();
		if (barRect && barRect.width > 0 && barRect.height > 0) {
			topInset = Math.max(0, barRect.bottom - svgRect.top - workspace.getMetricsManager().getAbsoluteMetrics().top);
		}
		return { topInset, svgRect, barRect };
	};

	/**
	 * 開啟編輯器（含 Ctrl+R 重新載入）或還原備份後，把主程式積木移到可見區正中間。
	 * - 水平置中於工具箱右側的可見區；垂直置中，但積木頂端不躲到浮動工具列下面。
	 * - 主程式積木比可見區高時改成頂端對齊，讓使用者先看到開頭。
	 * - 沒有主程式積木時置中全部積木；TXT 存有上次視角時沿用該視角。
	 */
	const centerMainBlockInView = workspace => {
		if (!workspace || workspace !== window.getBlocklyWorkspace() || workspace.isDragging?.()) {
			return;
		}
		const boardId = window.getCurrentBoard?.() || boardSelect?.value;
		if (isTxtBoardId(boardId) && txtVirtualControlsState.document?.canvas?.lastViewport) {
			return;
		}
		Blockly.svgResize(workspace);
		const block = workspace.getBlocksByType(getMainBlockType(boardId), false).find(candidate => !candidate.isInFlyout);
		if (!block) {
			if (workspace.getTopBlocks(false).length > 0) {
				workspace.scrollCenter();
			}
			return;
		}

		const margin = 16;
		const scale = workspace.scale;
		const view = workspace.getMetricsManager().getViewMetrics();
		const xy = block.getRelativeToSurfaceXY();
		const size = block.getHeightWidth();
		const blockLeft = (workspace.RTL ? xy.x - size.width : xy.x) * scale;
		const blockTop = xy.y * scale;
		const blockWidth = size.width * scale;
		const blockHeight = size.height * scale;

		const { topInset, svgRect, barRect } = getToolbarTopInset(workspace);

		const viewLeft = blockLeft + blockWidth / 2 - view.width / 2;
		let viewTop;
		if (blockHeight + margin * 2 > view.height - topInset) {
			viewTop = blockTop - topInset - margin;
		} else {
			viewTop = blockTop + blockHeight / 2 - view.height / 2;
			// 只有工具列真的擋到積木（水平上有重疊）時才往下讓。
			const absLeft = workspace.getMetricsManager().getAbsoluteMetrics().left;
			const blockScreenLeft = svgRect.left + absLeft + (view.width - blockWidth) / 2;
			const overlapsBar = barRect && blockScreenLeft + blockWidth > barRect.left && blockScreenLeft < barRect.right;
			const minViewTop = blockTop - topInset - margin;
			if (overlapsBar && viewTop > minViewTop) {
				viewTop = minViewTop;
			}
		}
		// Workspace.scroll 的座標是內容原點相對於可見區左上角的偏移（取負值）。
		workspace.scroll(-viewLeft, -viewTop);
	};

	const scheduleMainBlockCentering = workspace => {
		requestAnimationFrame(() => requestAnimationFrame(() => centerMainBlockInView(workspace || window.getBlocklyWorkspace())));
	};

	/**
	 * 切換開發板後新放的主程式積木：直接把積木移到可見區正中間（不捲動畫布）。
	 * 工作區只剩一個小積木時，Blockly 的捲動範圍不夠把它捲到中間，所以改移積木本身。
	 * 積木頂端不躲到浮動工具列下面；這次移動不進復原紀錄，移完再存一次位置。
	 */
	const scheduleNewMainBlockPlacement = (workspace, block) => {
		requestAnimationFrame(() => requestAnimationFrame(() => {
			if (!workspace || block.isDisposed?.() || workspace !== window.getBlocklyWorkspace()) {
				return;
			}
			Blockly.svgResize(workspace);
			const margin = 16;
			const scale = workspace.scale;
			const view = workspace.getMetricsManager().getViewMetrics(true);
			const size = block.getHeightWidth();
			const xy = block.getRelativeToSurfaceXY();
			const { topInset } = getToolbarTopInset(workspace);
			const targetX = view.left + (view.width - size.width) / 2 + (workspace.RTL ? size.width : 0);
			const targetY = view.top + Math.max((topInset + margin) / scale, (view.height - size.height) / 2);
			Blockly.Events.disable();
			try {
				block.moveBy(targetX - xy.x, targetY - xy.y);
			} finally {
				Blockly.Events.enable();
			}
			saveWorkspaceState();
		}));
	};

	/**
	 * 右鍵選單「橫向整理積木」（快捷鍵 Shift+C）：從目前可見區左上角起由左而右排成數欄（欄數與縮放無關），規則見
	 * media/js/workspaceArrange.js。與 Blockly 內建的「整理積木」（單欄直排、快捷鍵 C）並列，
	 * 一次整理只佔一個復原步驟。
	 */
	const HORIZONTAL_CLEANUP_MENU_ID = 'singularCleanUpHorizontal';
	const HORIZONTAL_CLEANUP_COLUMN_GAP = 48;
	const HORIZONTAL_CLEANUP_ORDER_SPLIT_GAP = 48;
	const HORIZONTAL_CLEANUP_MARGIN_PX = 16;

	const cleanUpWorkspaceHorizontally = workspace => {
		const arrange = window.workspaceArrange;
		if (!workspace || !arrange || workspace.isDragging?.()) {
			return false;
		}
		const movable = workspace.getTopBlocks(false).filter(block => block.isMovable() && !block.isInFlyout);
		if (movable.length === 0) {
			return false;
		}
		const boardId = window.getCurrentBoard?.() || boardSelect?.value;
		const mainType = getMainBlockType(boardId);
		const main = movable.find(block => block.type === mainType);

		const rects = new Map(movable.map(block => [block.id, block.getBoundingRectangle()]));
		const ordered = arrange.orderItems(
			movable.map(block => {
				const rect = rects.get(block.id);
				return { id: block.id, left: rect.left, top: rect.top, bottom: rect.bottom };
			}),
			main ? main.id : null,
			HORIZONTAL_CLEANUP_ORDER_SPLIT_GAP
		);

		// 版面只看積木本身（與縮放、視窗大小無關），擺放起點是目前可見區的左上角、避開工具列。
		const scale = workspace.scale;
		const view = workspace.getMetricsManager().getViewMetrics(true);
		const margin = HORIZONTAL_CLEANUP_MARGIN_PX / scale;
		const topInset = getToolbarTopInset(workspace).topInset / scale;
		const rowGap = Math.max(workspace.getRenderer().getConstants().MIN_BLOCK_HEIGHT || 0, 24);
		const plan = arrange.planColumns(
			ordered.map(item => {
				const rect = rects.get(item.id);
				return { id: item.id, width: rect.right - rect.left, height: rect.bottom - rect.top };
			}),
			{ columnGap: HORIZONTAL_CLEANUP_COLUMN_GAP, rowGap }
		);

		const originX = view.left + margin;
		const originY = view.top + topInset + margin;
		const blocksById = new Map(movable.map(block => [block.id, block]));
		const existingGroup = Blockly.Events.getGroup();
		if (!existingGroup) {
			Blockly.Events.setGroup(true);
		}
		workspace.setResizesEnabled(false);
		try {
			for (const position of plan.positions) {
				const block = blocksById.get(position.id);
				const rect = rects.get(position.id);
				block.moveBy(originX + position.x - rect.left, originY + position.y - rect.top, ['cleanup']);
			}
		} finally {
			workspace.setResizesEnabled(true);
			Blockly.Events.setGroup(existingGroup);
		}
		return true;
	};

	/**
	 * 快捷鍵 Shift+C：和內建「整理積木」的 C 成對，焦點在工作區時可用。
	 */
	const registerHorizontalCleanUpShortcut = () => {
		const shortcuts = Blockly.ShortcutRegistry?.registry;
		if (!shortcuts || shortcuts.getRegistry()[HORIZONTAL_CLEANUP_MENU_ID]) {
			return false;
		}
		shortcuts.register({
			name: HORIZONTAL_CLEANUP_MENU_ID,
			preconditionFn: workspace => !workspace.isDragging() && !workspace.isReadOnly() && !workspace.isFlyout,
			callback: workspace => cleanUpWorkspaceHorizontally(workspace),
			keyCodes: [
				Blockly.ShortcutRegistry.registry.createSerializedKey(Blockly.utils.KeyCodes.C, [Blockly.utils.KeyCodes.SHIFT]),
			],
			displayText: () => Blockly.Msg.CLEAN_UP_HORIZONTAL || 'Clean up Blocks Horizontally',
		});
		return true;
	};

	const registerHorizontalCleanUpMenu = () => {
		const registry = Blockly.ContextMenuRegistry?.registry;
		if (!registry || registry.getItem(HORIZONTAL_CLEANUP_MENU_ID)) {
			return;
		}
		const hasShortcut = registerHorizontalCleanUpShortcut();
		registry.register({
			id: HORIZONTAL_CLEANUP_MENU_ID,
			...(hasShortcut ? { associatedKeyboardShortcut: HORIZONTAL_CLEANUP_MENU_ID } : {}),
			scopeType: Blockly.ContextMenuRegistry.ScopeType.WORKSPACE,
			// 內建「整理積木」的 weight 是 3，排在它正下方。
			weight: 3.5,
			displayText: () => Blockly.Msg.CLEAN_UP_HORIZONTAL || 'Clean up Blocks Horizontally',
			preconditionFn: scope =>
				scope.workspace && !scope.workspace.isFlyout && scope.workspace.getTopBlocks(false).length > 1
					? 'enabled'
					: 'disabled',
			callback: scope => {
				cleanUpWorkspaceHorizontally(scope.workspace);
			},
		});
	};
	registerHorizontalCleanUpMenu();

	const handleWorkspaceLoadMessage = async (message, { initialOpen = false } = {}) => {
		const workspace = window.getBlocklyWorkspace();
		if (!workspace) {
			log.warn('找不到主工作區，無法載入狀態');
			postWorkspaceLoadFailure(message);
			return;
		}

		try {
			let mainBlockStateRepaired = false;
			// 如果是 FileWatcher 觸發的重載，設置鎖定標記防止無限循環
			const isFromFileWatcher = message.source === 'fileWatcher';
			const isExternalCandidate = isFromFileWatcher || message.source === 'validatedCandidate';
			const workspaceState = message.state?.workspace || message.state || message.workspace;
			const txtVirtualControls = message.txtVirtualControls || message.state?.txtVirtualControls;
			const preserveTxtVirtualControlExecutionMode = isExternalCandidate && txtVirtualControlsState.document.canvas.mode === 'running';

			// 外部候選不得在拖曳期間改動 live workspace。
			if (isExternalCandidate && isCurrentlyDragging()) {
				log.info('[WorkspaceCandidate] 偵測到拖曳中，延遲重載請求');
				pendingExternalWorkspaceLoad = message;
				return; // 提前返回，等待拖曳結束後執行
			}
			if (isWorkspaceLoadExpired(message)) {
				postWorkspaceLoadFailure(message, 'VALIDATION_TIMEOUT');
				return;
			}

			setTxtVirtualControlPendingLoadOptions(workspaceState);
			replaceTxtVirtualControlsDocument(txtVirtualControls, { preserveExecutionMode: preserveTxtVirtualControlExecutionMode });
			if (!txtVirtualControlsState.document.controls.some(control => control.stableId === txtVirtualControlsState.selectedStableId)) {
				txtVirtualControlsState.selectedStableId = txtVirtualControlsState.document.controls[0]?.stableId || null;
			}

			if (isExternalCandidate) {
				isLoadingFromFileWatcher = true;
				log.info('外部工作區重載，暫停保存操作');
			}

			if (message.board) {
				// 取得當前板子以比較是否實際變更
				const previousBoard = boardSelect.value;
				// 先設定板子類型
				boardSelect.value = message.board;
				window.setCurrentBoard(message.board);
				// 根據開發板更新 toolbox (顯示/隱藏 ESP32 專屬積木)
				await updateToolboxForBoard(workspace, message.board);
				protectMainBlockState(workspace);
				// 只有當板子實際變更時才發送 updateBoard 訊息
				// 避免載入工作區時誤觸發 PlatformIO 重新檢查
				if (previousBoard !== message.board) {
					log.info(`開發板從 ${previousBoard} 變更為 ${message.board}，發送更新訊息`);
					vscode.postMessage({
						command: 'updateBoard',
						board: message.board,
					});
				}

				// 非 Arduino 專案載入時，確保刪除 platformio.ini 避免衝突
				const boardConfig = window.BOARD_CONFIGS[message.board];
				if (boardConfig?.language === 'micropython' || boardConfig?.language === 'txt') {
					log.info(`[blockly] 載入 ${boardConfig.language} 專案，檢查並刪除 platformio.ini`);
					vscode.postMessage({ command: 'deletePlatformioIni' });
				}
			}

			// 載入主題設定
			if (message.theme) {
				currentTheme = message.theme;
				updateTheme(currentTheme);
			}
			if (isWorkspaceLoadExpired(message)) {
				isLoadingFromFileWatcher = false;
				clearTxtVirtualControlPendingLoadOptions();
				postWorkspaceLoadFailure(message, 'VALIDATION_TIMEOUT');
				return;
			}

			if (workspaceState) {
				const preSaveFunctionNames = getFunctionNamesById(workspace);

				// 開啟編輯器的第一次載入不能觸發存檔：載入與修復產生的事件會走到 handleWorkspaceChange
				// 而改寫 main.json（只是格式遷移，使用者沒有動過）。以前靠語言初始化重建工作區把這些
				// 排隊中的事件丟掉，現在不重建了，所以第一次載入時直接關掉事件，再補上重建時會做的步驟。
				const eventsWereEnabled = initialOpen && Blockly.Events?.isEnabled ? Blockly.Events.isEnabled() : false;
				if (eventsWereEnabled) Blockly.Events.disable();
				try {
					// 遷移舊版格式後再載入工作區內容
					migrateWorkspaceState(workspaceState);
					withCyberBrickNameHydrationScope(() => window.blocklyRuntime.loadWorkspaceState(workspaceState, workspace));
					applyTxtVirtualControlsDocument(txtVirtualControls, { preserveExecutionMode: preserveTxtVirtualControlExecutionMode });
					clearTxtVirtualControlPendingLoadOptions();

					// 重建 ESP32 PWM 配置
					rebuildPwmConfig(workspace);
					mainBlockStateRepaired = protectMainBlockState(workspace);
					updateEsp32BlockWarnings(workspace, message.board || window.getCurrentBoard());
					refreshTxtVirtualButtonReferences();
					repairFunctionReferences(workspace, preSaveFunctionNames, true);
				} finally {
					if (eventsWereEnabled) Blockly.Events.enable();
				}
				if (initialOpen) {
					if (!workspace.getVariableMap().getVariable('i')) {
						workspace.getVariableMap().createVariable('i');
					}
					refreshCyberBrickNamingIssues(workspace);
					workspace.render();
					Blockly.svgResize(workspace);
					updateToolbarToolboxClearance();
				}
				if (txtVirtualControls?.canvas?.lastViewport) {
					requestAnimationFrame(() => {
						workspace.scroll(txtVirtualControls.canvas.lastViewport.scrollX || 0, txtVirtualControls.canvas.lastViewport.scrollY || 0);
						if (Number.isFinite(txtVirtualControls.canvas.lastViewport.zoom)) {
							workspace.setScale(txtVirtualControls.canvas.lastViewport.zoom);
						}
					});
				}
				requestAnimationFrame(() => {
					if (workspace !== window.getBlocklyWorkspace()) return;
					window.updateExperimentalBlocksList?.(workspace);
					window.experimentalBlockMarker?.refreshMarks();
				});
			}
			if (!workspaceState) {
				applyTxtVirtualControlsDocument(txtVirtualControls, { preserveExecutionMode: preserveTxtVirtualControlExecutionMode });
				clearTxtVirtualControlPendingLoadOptions();
			}

			// 如果是 FileWatcher 觸發的重載，延遲後重置鎖定標記
			if (isExternalCandidate) {
				saveSkipped = false;
				externallyLoadedState = serializeForComparison();
				setTimeout(() => {
					isLoadingFromFileWatcher = false;
					log.info('FileWatcher 重載完成，恢復保存操作');
					saveIfSkipped();
					externallyLoadedState = null;
				}, 1500); // 給足夠時間讓所有事件處理完成
			}
			if (isWorkspaceLoadExpired(message)) {
				isLoadingFromFileWatcher = false;
				postWorkspaceLoadFailure(message, 'VALIDATION_TIMEOUT');
				return;
			}
			const normalizedDocument = appendTxtVirtualControlsPayload({
				...(message.document || {}),
				workspace: window.blocklyRuntime.saveWorkspaceState(workspace),
				board: message.board || 'none',
			}, message.board || 'none');
			if (message.requestId) {
				vscode.postMessage({
					command: 'workspaceLiveLoadResult',
					requestId: message.requestId,
					generation: message.generation,
					success: true,
					normalizedDocument,
				});
			}
			if (message.initialLoadRequestId) {
				vscode.postMessage({
					command: 'workspaceInitialLoadResult',
					requestId: message.initialLoadRequestId,
					success: true,
					normalizedDocument,
					...(mainBlockStateRepaired ? { mainBlockStateRepaired: true } : {}),
				});
			}
		} catch (error) {
			log.error('載入工作區狀態失敗:', error);
			// 發生錯誤時也要重置鎖定標記
			isLoadingFromFileWatcher = false;
			clearTxtVirtualControlPendingLoadOptions();
			// 開啟編輯器時的檔案沒有先驗證過，載入失敗後再驗證一次，才知道是哪個積木有問題
			const validation = message.initialLoadRequestId && message.document ? validateWorkspaceCandidateDocument(message) : null;
			const { code, ...details } = validation?.issue || {};
			postWorkspaceLoadFailure(message, code, details);
		}
	};

	const validateWorkspaceCandidateDocument = message => {
		const documentState = message.document;
		const originalBoard = window.currentBoard;
		const originalLanguage = window.currentProgrammingLanguage;
		const originalWorkspaceGetter = window.getBlocklyWorkspace;
		const liveWorkspace = typeof originalWorkspaceGetter === 'function' ? originalWorkspaceGetter() : null;
		let firstWorkspace;
		let secondWorkspace;
		try {
			if (!documentState || typeof documentState !== 'object' || !documentState.workspace) {
				throw { code: 'EMPTY_WORKSPACE' };
			}
			const contract = window.SINGULAR_BLOCK_CONTRACT;
			const contractByType = new Map((contract?.blocks || []).map(block => [block.type, block]));
			// 積木包快照已由 Extension Host 驗證；把它推導出的積木與佔位積木加入 contract，並在結束時還原註冊
			if (window.blockPacks) {
				const candidatePacks = window.blockPacks.normalizeSnapshot(documentState.workspace?.customBlocks);
				for (const entry of window.blockPacks.contractEntries(candidatePacks, contract?.boards)) {
					contractByType.set(entry.type, entry);
				}
				window.blockPacks.activatePacks(candidatePacks);
			}
			if (!window.BOARD_CONFIGS?.[documentState.board] || !contract?.boards?.some(board => board.id === documentState.board)) {
				throw { code: 'BOARD_MISMATCH' };
			}

			const serialized = JSON.parse(JSON.stringify(documentState.workspace));
			const candidateBlocks = serialized?.blocks?.blocks;
			const normalizedTxtVirtualControls = documentState.board === 'txt'
				? cloneTxtVirtualControlsDocument(documentState.txtVirtualControls, { forceEditingMode: true })
				: undefined;
			const hasCandidateBlocks = Array.isArray(candidateBlocks) && candidateBlocks.length > 0;
			const hasTxtVirtualControls = Boolean(normalizedTxtVirtualControls?.controls.length);
			if (!hasCandidateBlocks && !hasTxtVirtualControls) {
				throw { code: 'EMPTY_WORKSPACE' };
			}
			const validateField = (field, value, blockType) => {
				if (field.optionsMode !== 'dynamic' && field.options && !field.options.includes(String(value))) {
					throw { code: 'INVALID_FIELD', blockType, field: field.name };
				}
				if (field.kind === 'number' || field.kind === 'angle') {
					if ((typeof value !== 'number' && typeof value !== 'string') || !Number.isFinite(Number(value))) {
						throw { code: 'INVALID_FIELD', blockType, field: field.name };
					}
				} else if (field.kind === 'variable') {
					const validVariable =
						typeof value === 'string' ||
						(value && typeof value === 'object' && (typeof value.id === 'string' || typeof value.name === 'string'));
					if (!validVariable) throw { code: 'INVALID_FIELD', blockType, field: field.name };
				} else if (!['string', 'number', 'boolean'].includes(typeof value)) {
					throw { code: 'INVALID_FIELD', blockType, field: field.name };
				}
			};
			const validateDynamicDropdowns = (candidateState, normalizedState, targetWorkspace) => {
				const compareBlock = (candidateBlock, normalizedBlock) => {
					if (!candidateBlock || !normalizedBlock || candidateBlock.type !== normalizedBlock.type) {
						throw { code: 'INVALID_CONNECTION', blockType: candidateBlock?.type };
					}
					const variant = contractByType.get(candidateBlock.type)?.variants?.[documentState.board];
					const dynamicFields = new Map(
						(variant?.fields || []).filter(field => field.optionsMode === 'dynamic').map(field => [field.name, field])
					);
					for (const [fieldName, candidateValue] of Object.entries(candidateBlock.fields || {})) {
						if (!dynamicFields.has(fieldName)) continue;
						const normalizedValue = normalizedBlock.fields?.[fieldName];
						if (String(candidateValue) !== String(normalizedValue)) {
							throw { code: 'INVALID_FIELD', blockType: candidateBlock.type, field: fieldName };
						}
						const runtimeBlock = typeof normalizedBlock.id === 'string' ? targetWorkspace.getBlockById(normalizedBlock.id) : null;
						const runtimeField = runtimeBlock?.getField(fieldName);
						if (!runtimeField || typeof runtimeField.getOptions !== 'function') {
							throw { code: 'INVALID_FIELD', blockType: candidateBlock.type, field: fieldName };
						}
						let options;
						try {
							options = runtimeField.getOptions(false).map(option => String(option[1]));
						} catch {
							throw { code: 'INVALID_FIELD', blockType: candidateBlock.type, field: fieldName };
						}
						if (!options.includes(String(normalizedValue))) {
							throw { code: 'INVALID_FIELD', blockType: candidateBlock.type, field: fieldName };
						}
					}
					for (const [inputName, candidateInput] of Object.entries(candidateBlock.inputs || {})) {
						const normalizedInput = normalizedBlock.inputs?.[inputName];
						for (const slot of ['block', 'shadow']) {
							if (candidateInput?.[slot]) compareBlock(candidateInput[slot], normalizedInput?.[slot]);
						}
					}
					if (candidateBlock.next?.block) compareBlock(candidateBlock.next.block, normalizedBlock.next?.block);
				};
				const candidateRoots = candidateState?.blocks?.blocks || [];
				const normalizedRoots = normalizedState?.blocks?.blocks || [];
				candidateRoots.forEach((candidateRoot, index) => {
					const normalizedRoot = typeof candidateRoot.id === 'string'
						? normalizedRoots.find(root => root.id === candidateRoot.id)
						: normalizedRoots[index];
					compareBlock(candidateRoot, normalizedRoot);
				});
			};
			const requiredExtraState = new Set(['arduino_function_call']);
			const visitStates = states => {
				for (const state of states || []) {
					const blockContract = state && contractByType.get(state.type);
					if (!state || typeof state.type !== 'string' || !Blockly.Blocks[state.type] || !blockContract) {
						throw { code: 'UNKNOWN_BLOCK_TYPE', blockType: state?.type };
					}
					const blockVariant = blockContract.variants?.[documentState.board];
					if (!blockContract.boards.includes(documentState.board) || !blockVariant) {
						throw { code: 'BOARD_MISMATCH', blockType: state.type };
					}
					const fields = new Map(blockVariant.fields.map(field => [field.name, field]));
					for (const [name, value] of Object.entries(state.fields || {})) {
						const field = fields.get(name);
						if (!field) throw { code: 'INVALID_FIELD', blockType: state.type, field: name };
						validateField(field, value, state.type);
					}
					const hasSupportedExtraState =
						state.extraState &&
						(typeof state.extraState === 'object' ||
							(typeof state.extraState === 'string' && state.extraState.trim().length > 0));
					if (requiredExtraState.has(state.type) && !hasSupportedExtraState) {
						throw { code: 'INVALID_EXTRA_STATE', blockType: state.type };
					}
					// The contract describes the block's minimal runtime shape. Dynamic
					// inputs such as controls_if ELSE/IF1/DO1 and mutator-created function
					// parameters are restored from extraState, so their connection shape
					// must be decided by the real Blockly runtime rather than the minimal
					// contract. Keep recursively checking their child types and fields here.
					for (const inputState of Object.values(state.inputs || {})) {
						if (!inputState || typeof inputState !== 'object') {
							throw { code: 'INVALID_CONNECTION', blockType: state.type };
						}
						for (const childState of [inputState.block, inputState.shadow].filter(Boolean)) {
							const childContract = contractByType.get(childState.type);
							if (!childContract) throw { code: 'UNKNOWN_BLOCK_TYPE', blockType: childState.type };
							visitStates([childState]);
						}
					}
					if (state.next?.block) {
						const childContract = contractByType.get(state.next.block.type);
						if (!childContract) throw { code: 'UNKNOWN_BLOCK_TYPE', blockType: state.next.block.type };
						visitStates([state.next.block]);
					}
				}
			};
			visitStates(candidateBlocks);
			const loadWithConnectionClassification = (state, targetWorkspace) => {
				try {
					withCyberBrickNameHydrationScope(() => window.blocklyRuntime.loadWorkspaceState(state, targetWorkspace));
				} catch (error) {
					const problem = window.blocklyRuntime.describeConnectionError(error, state);
					if (problem) throw { code: 'INVALID_CONNECTION', ...problem };
					throw error;
				}
			};

			window.currentBoard = documentState.board;
			window.currentProgrammingLanguage = window.BOARD_CONFIGS[documentState.board]?.language || 'arduino';
			firstWorkspace = new Blockly.Workspace();
			window.getBlocklyWorkspace = () => firstWorkspace;
			loadWithConnectionClassification(serialized, firstWorkspace);
			repairFunctionReferences(firstWorkspace, getFunctionNamesById(liveWorkspace));

			const allowedRoots = ['arduino_setup_loop', 'micropython_main', 'txt_setup', 'arduino_function'];
			const newOrphan = window.blocklyRuntime.findNewOrphanStatementBlock(firstWorkspace, liveWorkspace, allowedRoots);
			if (newOrphan) {
				throw { code: 'ORPHAN_BLOCK', blockType: newOrphan.type };
			}

			const normalizedWorkspace = window.blocklyRuntime.saveWorkspaceState(firstWorkspace);
			const lostConnection = window.blocklyRuntime.findLostConnection(serialized, normalizedWorkspace);
			if (lostConnection) throw { code: 'INVALID_CONNECTION', ...lostConnection };
			validateDynamicDropdowns(serialized, normalizedWorkspace, firstWorkspace);
			secondWorkspace = new Blockly.Workspace();
			window.getBlocklyWorkspace = () => secondWorkspace;
			loadWithConnectionClassification(normalizedWorkspace, secondWorkspace);
			repairFunctionReferences(secondWorkspace, new Map());
			const secondNormalized = window.blocklyRuntime.saveWorkspaceState(secondWorkspace);
			const secondLostConnection = window.blocklyRuntime.findLostConnection(normalizedWorkspace, secondNormalized);
			if (secondLostConnection) throw { code: 'INVALID_CONNECTION', ...secondLostConnection };
			validateDynamicDropdowns(normalizedWorkspace, secondNormalized, secondWorkspace);
			if (!secondNormalized?.blocks?.blocks?.length && !hasTxtVirtualControls) throw { code: 'ROUND_TRIP_FAILED' };
			const normalizedDocument = { ...documentState, workspace: secondNormalized };
			if (normalizedTxtVirtualControls) {
				normalizedDocument.txtVirtualControls = normalizedTxtVirtualControls;
			} else {
				delete normalizedDocument.txtVirtualControls;
			}
			return {
				command: 'workspaceCandidateValidationResult',
				requestId: message.requestId,
				generation: message.generation,
				valid: true,
				normalizedDocument,
			};
		} catch (error) {
			const issue = error && typeof error.code === 'string' ? error : { code: 'ROUND_TRIP_FAILED' };
			return {
				command: 'workspaceCandidateValidationResult',
				requestId: message.requestId,
				generation: message.generation,
				valid: false,
				issue: {
					code: issue.code,
					...(typeof issue.blockType === 'string' ? { blockType: issue.blockType.slice(0, 128) } : {}),
					...(typeof issue.field === 'string' ? { field: issue.field.slice(0, 128) } : {}),
				},
			};
		} finally {
			firstWorkspace?.dispose();
			secondWorkspace?.dispose();
			window.blockPacks?.activatePacks(window.blockPacks.getPacks(liveWorkspace));
			window.getBlocklyWorkspace = originalWorkspaceGetter;
			window.currentBoard = originalBoard;
			window.currentProgrammingLanguage = originalLanguage;
		}
	};

	// spec 085：積木片段匯入（media/js/blockImport.js）
	document.getElementById('blockImportButton')?.addEventListener('click', () => {
		vscode.postMessage({ command: 'blockImportRequest' });
	});
	window.blockImport?.init({
		getWorkspace: () => window.getBlocklyWorkspace(),
		getBoard: () => (boardSelect ? boardSelect.value : window.currentBoard),
		isProjectEmpty: target => {
			const hasTxt = isTxtVirtualBoard(window.currentBoard) && hasTxtVirtualControlsData();
			return !hasTxt && (target.getTopBlocks(false).length === 0 || isOnlyEmptyMainBlock(target));
		},
		mainBlockTypeFor: board => getMainBlockType(board),
		switchBoard: async board => {
			if (!boardSelect || !switchBoardTo) {
				return;
			}
			boardSelect.value = board;
			await switchBoardTo(board);
		},
		validateCandidate: request => validateWorkspaceCandidateDocument(request),
		appendTxtPayload: (message, board) => appendTxtVirtualControlsPayload(message, board),
		save: () => saveWorkspaceState(),
		postMessage: message => vscode.postMessage(message),
		toast: (text, type) => toast.show(text, type, 6000),
		openBackups: () => backupManager.openModal(),
	});

	// 監聽來自擴充功能的訊息
	window.addEventListener('message', async event => {
		const message = event.data;
		const workspace = window.getBlocklyWorkspace();
		const containsWorkspaceDocument = ['validateWorkspaceCandidate', 'init', 'loadWorkspace', 'blockImportStart'].includes(message.command);
		log.info(
			`收到訊息: ${message.command}`,
			containsWorkspaceDocument
				? { requestId: message.requestId, generation: message.generation, source: message.source }
				: message
		);

		switch (message.command) {
			case 'validateWorkspaceCandidate':
				vscode.postMessage(validateWorkspaceCandidateDocument(message));
				break;
			case 'blockImportStart':
			case 'blockImportBackupResult':
			case 'blockImportPreviewDecision':
				window.blockImport?.handleMessage(message);
				break;
			case 'blockPackReady':
			case 'blockPackRejected':
				blockPackManager.handleMessage(message);
				break;
			case 'blockPackLibraryResults':
			case 'blockPackLibraryHeaders':
			case 'blockPackExported':
				window.blockDesigner?.handleMessage(message);
				break;
			// 新增：處理獲取板子設定的請求
			case 'getBoardConfig':
				// 從全局函數獲取板子設定
				log.info(`收到獲取板子設定請求，板子類型: ${message.board}`);
				if (typeof window.getBoardConfig === 'function') {
					const config = window.getBoardConfig(message.board);
					log.info(`找到板子設定: `, config);
					// 回傳設定到擴充功能
					vscode.postMessage({
						command: 'boardConfigResult',
						config: config,
						messageId: message.messageId, // 返回原始訊息ID以便識別
					});
					log.info(`已發送設定回覆，訊息ID: ${message.messageId}`);
				} else {
					// 如果函數不存在，返回空字串
					log.warn('在 WebView 中找不到 getBoardConfig 函數');
					vscode.postMessage({
						command: 'boardConfigResult',
						config: '',
						messageId: message.messageId,
					});
				}
				break;
			case 'init':
				if (typeof message.toolbarActionsExpanded === 'boolean') {
					setToolbarActionsExpanded(message.toolbarActionsExpanded);
				}
				await handleWorkspaceLoadMessage(message, { initialOpen: true });
				await applyLanguageUpdate(message.languagePreference || 'auto', message.resolvedLanguage || currentResolvedLanguage);
				// 還沒有 main.json 的新專案：放一個主程式積木，不留空白畫布（Ray，2026-12-03）。
				// 只認擴充功能明確標示的新專案；main.json 讀不到或格式壞掉時不加，避免蓋掉使用者的檔案。
				{
					const liveWorkspace = window.getBlocklyWorkspace();
					const newMainBlock = message.newProject === true ? ensureMainBlockForBoard(liveWorkspace, window.getCurrentBoard()) : null;
					if (newMainBlock) {
						protectMainBlockState(liveWorkspace);
						scheduleNewMainBlockPlacement(liveWorkspace, newMainBlock);
					} else {
						// 語言切換可能重建工作區，所以等語言套用完才置中主程式積木。
						scheduleMainBlockCentering();
					}
				}
				break;
			case 'languageUpdated':
				await applyLanguageUpdate(message.languagePreference || 'auto', message.resolvedLanguage || currentResolvedLanguage);
				break;
			case 'loadWorkspace':
				await handleWorkspaceLoadMessage(message);
				// 載入時事件是關掉的，備份管理的差異數要另外通知重算
				window.backupManagerV2?.workspaceChanged?.();
				// 還原備份會換掉整個工作區，置中主程式積木；外部檔案變更的重載保留目前視角。
				if (!message.source && !message.requestId) {
					scheduleMainBlockCentering();
				}
				break;
			case 'updateTheme':
			case 'setTheme':
				// 直接從 VSCode 設定主題
				currentTheme = message.theme || 'light';
				updateTheme(currentTheme);
				break;

			// 處理備份列表回應
			case 'backupListResponse':
				// 積木比較實驗功能開啟時改用新版備份管理
				if (!window.backupManagerV2?.handleList(message)) {
					backupManager.updateBackupListUI(message.backups);
				}
				break;

			// 處理備份建立回應
			case 'backupCreated':
				workspaceBackup.settle(message);
				backupManager.refreshBackupList();
				break;

			// 處理備份刪除回應
			case 'backupDeleted':
				if (message.success === false && message.error) {
					toast.show(message.error, 'error', 6000);
				}
				backupManager.refreshBackupList();
				break;
			case 'backupsDeleted':
				backupManager.handleBackupsDeleted(message);
				break;

			// 處理備份還原回應
			case 'backupRestored':
				if (message.success) {
					// 關閉備份對話框
					backupManager.closeModal();
					// 顯示成功訊息
					vscode.postMessage({
						command: 'log',
						source: 'blocklyEdit',
						level: 'info',
						message: `成功還原備份: ${message.name}`,
						timestamp: new Date().toISOString(),
					});
				} else if (message.error) {
					toast.show(message.error, 'error', 6000);
				}
				break;

			// 處理自動備份設定回應
			case 'autoBackupSettingsResponse':
				backupManager.updateAutoBackupUI(message.interval, message.enabled);
				window.backupManagerV2?.setAuto(message.interval, message.enabled);
				break;

			// CyberBrick MicroPython 上傳功能
			case 'cyberbrickUploadSettingsLoaded':
				handleCyberBrickUploadSettingsLoaded(message);
				break;

			case 'cyberbrickUploadSettingsSaved':
				handleCyberBrickUploadSettingsSaved(message);
				break;

			case 'boardUsbPortsResult':
				handleBoardUsbPortsResult(message);
				break;
			case 'esp32OtaState':
			case 'esp32OtaSetupProgress':
			case 'esp32OtaClearProgress':
			case 'esp32OtaProgramProgress':
			case 'esp32OtaProvisionResult':
			case 'esp32OtaClearResult':
			case 'esp32OtaScanProgress':
			case 'esp32OtaScanResult':
			case 'esp32OtaReleaseResult':
			case 'esp32OtaWifiCheckResult':
			case 'esp32OtaBootResult':
				handleEsp32OtaMessage(message);
				break;

			case 'cyberbrickUsbPortsResult':
				handleCyberBrickUsbPortsResult(message);
				break;

			case 'cyberbrickWifiScanProgress':
				handleCyberBrickWifiScanProgress(message);
				break;

			case 'cyberbrickWifiScanResult':
				handleCyberBrickWifiScanResult(message);
				break;

			case 'cyberbrickOtaProvisionProgress':
				handleCyberBrickOtaProvisionProgress(message);
				break;

			case 'cyberbrickOtaProvisionResult':
				handleCyberBrickOtaProvisionResult(message);
				break;

			case 'cyberbrickOtaReadinessResult':
				handleCyberBrickOtaReadinessResult(message);
				break;

			case 'cyberbrickOtaUploadProgress':
				handleCyberBrickOtaUploadProgress(message);
				break;

			case 'cyberbrickOtaUploadResult':
				handleCyberBrickOtaUploadResult(message);
				break;

			case 'cyberbrickOtaCleanupResult':
				handleCyberBrickOtaCleanupResult(message);
				break;

			case 'cyberbrickPairedDeviceDeleteResult':
				handleCyberBrickPairedDeviceDeleteResult(message);
				break;

			case 'cyberbrickUsbWifiReadResult':
				handleCyberBrickUsbWifiReadResult(message);
				break;

			case 'cyberbrickWifiStatusCheckResult':
				handleCyberBrickWifiStatusCheckResult(message);
				break;

			case 'uploadProgress':
				handleUploadProgress(message);
				break;

			case 'uploadResult':
				handleUploadResult(message);
				break;

			case 'portListResponse':
				handlePortListResponse(message);
				break;

			// TXT Controller SSH 上傳功能
			case 'txtUploadProgress':
				if (shouldApplyTxtUploadProgress(message)) {
					handleTxtUploadProgress(message);
				}
				break;

			case 'txtUploadResult':
				if (shouldApplyTxtUploadResult(message)) {
					handleTxtUploadResult(message);
				}
				break;

			case 'txtVirtualControlsExecutionStateChanged':
				if (!isStaleTxtOperationMessage(message)) {
					setTxtVirtualControlsExecutionState(message.mode, message.sessionId, message.operationId);
				}
				break;

			case 'txtVirtualControlsExecutionBlocked':
				if (!isStaleTxtOperationMessage(message)) {
					handleTxtVirtualControlsExecutionBlocked(message.invalidReferences);
				}
				break;

			case 'txtVirtualControlsRuntimeError':
				if (!isStaleTxtOperationMessage(message)) {
					handleTxtVirtualControlsRuntimeError(message.error);
				}
				break;

			case 'txtExecutionStopped':
				if (shouldApplyTxtStoppedMessage(message)) {
					setTxtVirtualControlsExecutionState('editing', null, message.operationId);
					setUploadButtonState('txt-ready');
					completeTxtOperation(getTxtOperationId(message));
					toast.show(window.languageManager?.getMessage('TXT_STOP_SUCCESS', 'Program stopped') || 'Program stopped', 'info');
				}
				break;

			// TXT Controller 連線設定回應
			case 'txtConfigSaved':
				toast.show(window.languageManager?.getMessage('TXT_CONFIG_SAVED', 'Settings saved') || 'Settings saved', 'success');
				break;

			case 'txtConfigLoaded':
				handleTxtConfigLoaded(message);
				break;

			case 'txtConnectionTestResult':
				handleTxtConnectionTestResult(message);
				break;

			case 'txtTestIoUpdate':
				handleTxtTestIoUpdate(message.snapshot);
				break;

			case 'txtTestPollFailed':
				handleTxtTestPollFailure();
				break;

			case 'txtTestSensorConfigFailed':
				// 感測器設定失敗：UI 反映錯誤但不中斷連線
				handleTxtTestSensorConfigFailed(message.error);
				break;

			case 'txtTestPause':
				pauseTxtTestPolling();
				break;

			case 'txtTestResume':
				resumeTxtTestPolling();
				break;

			case 'txtInstallRuntimeStart':
				updateTxtTestStatus('connecting');
				break;

			case 'txtInstallRuntimeDone':
				if (message.success) {
					updateTxtTestStatus('connected');
					startTxtTestPolling();
					// io_server.py 每次重啟都從 SWITCH 初始化；把 UI 目前的感測器選擇同步過去
					vscode.postMessage({ command: 'txtTestSetSensorConfig', sensorTypes: [...txtTestState.sensorTypes] });
				} else {
					updateTxtTestStatus('disconnected');
				}
				break;

			// Serial Monitor 功能
			case 'monitorConnecting':
				handleMonitorConnecting(message);
				break;

			case 'monitorStarted':
				handleMonitorStarted(message);
				break;

			case 'monitorStopped':
				handleMonitorStopped(message);
				break;

			case 'monitorError':
				handleMonitorError(message);
				break;
			// T007: 範例瀏覽器 — 顯示範例卡片
			case 'showSampleBrowser': {
				const sampleModal = document.getElementById('sampleModal');
				const sampleSpinner = document.getElementById('sampleSpinner');
				const sampleCardContainer = document.getElementById('sampleCardContainer');
				const sampleEmptyNotice = document.getElementById('sampleEmptyNotice');
				const sampleModalTitle = document.getElementById('sampleModalTitle');
				const sampleLoadingText = document.getElementById('sampleLoadingText');
				const sampleOfflineNotice = document.getElementById('sampleOfflineNotice');
				if (!sampleModal) break;

				// 設定模態標題
				if (sampleModalTitle && window.languageManager) {
					sampleModalTitle.textContent = window.languageManager.getMessage('SAMPLE_BROWSER_TITLE', 'CyberBrick Samples');
				}
				if (sampleLoadingText && window.languageManager) {
					sampleLoadingText.textContent = window.languageManager.getMessage('SAMPLE_BROWSER_LOADING', 'Loading samples...');
				}

				// 隱藏 spinner
				if (sampleSpinner) sampleSpinner.style.display = 'none';

				// T014 (US2): 離線提示
				if (sampleOfflineNotice) {
					if (message.isOffline) {
						const offlineText = window.languageManager
							? window.languageManager.getMessage('SAMPLE_BROWSER_OFFLINE_NOTICE', 'Using built-in samples (offline)')
							: 'Using built-in samples (offline)';
						sampleOfflineNotice.textContent = offlineText;
						sampleOfflineNotice.style.display = 'block';
					} else {
						sampleOfflineNotice.style.display = 'none';
					}
				}

				// 清空、選染卡片
				if (sampleCardContainer) {
					sampleCardContainer.replaceChildren();
					const samples = message.samples || [];
					const categories = message.categories || [];
					const lang = message.language || 'en';
					const loadBtnText = window.languageManager
						? window.languageManager.getMessage('SAMPLE_BROWSER_LOAD_BUTTON', 'Load')
						: 'Load';

					if (samples.length === 0) {
						if (sampleEmptyNotice) {
							const emptyText = window.languageManager
								? window.languageManager.getMessage('SAMPLE_BROWSER_EMPTY', 'No samples available')
								: 'No samples available';
							sampleEmptyNotice.textContent = emptyText;
							sampleEmptyNotice.style.display = 'block';
						}
					} else {
						if (sampleEmptyNotice) sampleEmptyNotice.style.display = 'none';

						const appendSampleCard = (entry, container) => {
							const title = (entry.title && (entry.title[lang] || entry.title['en'])) || entry.id;
							const desc = (entry.description && (entry.description[lang] || entry.description['en'])) || '';
							const card = document.createElement('div');
							card.className = 'sample-card';

							const titleElement = document.createElement('div');
							titleElement.className = 'sample-card-title';
							titleElement.textContent = title;

							const descriptionElement = document.createElement('div');
							descriptionElement.className = 'sample-card-description';
							descriptionElement.textContent = desc;

							const btn = document.createElement('button');
							btn.className = 'primary-btn sample-card-load-btn';
							btn.textContent = loadBtnText;
							btn.dataset.filename = String(entry.filename || '');

							card.appendChild(titleElement);
							card.appendChild(descriptionElement);
							card.appendChild(btn);

							// T008: 卡片載入按鈕事件
							btn.addEventListener('click', async () => {
								const liveWorkspace = window.getBlocklyWorkspace();
								// 只有一個空的主程式積木不算內容，不必確認。
								const hasBlocks =
									(liveWorkspace.getAllBlocks(false).length > 0 && !isOnlyEmptyMainBlock(liveWorkspace)) ||
									(isTxtVirtualBoard(boardSelect.value) && hasTxtVirtualControlsData());
								if (hasBlocks) {
									const t = (key, fallback) => window.languageManager?.getMessage(key, fallback) || fallback;
									const confirmed = await showConfirmDialog({
										message: dropTrailingQuestion(
											t('SAMPLE_BROWSER_CONFIRM_LOAD', 'Loading this sample will replace the current workspace. Continue?')
										),
										detail: t('SAMPLE_BROWSER_CONFIRM_BACKUP', 'Your current work is backed up automatically first.'),
										confirmLabel: t('SAMPLE_BROWSER_CONFIRM_REPLACE', 'Load and replace'),
										destructive: true,
									});
									if (!confirmed) {
										return;
									}
									const state = Blockly.serialization.workspaces.save(window.getBlocklyWorkspace());
									if (!(await workspaceBackup.backUpNow(state, boardSelect.value))) {
										return;
									}
								}
								vscode.postMessage({
									command: 'loadSelectedSampleRequest',
									filename: entry.filename,
									hasBlocks: hasBlocks,
									confirmed: hasBlocks,
									language: currentResolvedLanguage,
								});
							});
							container.appendChild(card);
						};

						if (categories.length === 0) {
							// 無分類資料：退化為原本平鋪顯示
							const grid = document.createElement('div');
							grid.className = 'sample-category-cards';
							samples.forEach(entry => appendSampleCard(entry, grid));
							sampleCardContainer.appendChild(grid);
						} else {
							// 依 categories 順序渲染可折疊分類群組
							// 預先建立 Map 分組，單次掃描避免 O(C×N) 重複 filter
							const categoryMap = new Map();
							const uncategorised = [];
							samples.forEach(entry => {
								if (entry.category) {
									if (!categoryMap.has(entry.category)) categoryMap.set(entry.category, []);
									categoryMap.get(entry.category).push(entry);
								} else {
									uncategorised.push(entry);
								}
							});

							categories.forEach(cat => {
								const catSamples = categoryMap.get(cat.id);
								if (!catSamples || catSamples.length === 0) return;

								const group = document.createElement('div');
								group.className = 'sample-category-group';

								const gridId = `sample-category-cards-${cat.id}`;
								const grid = document.createElement('div');
								grid.className = 'sample-category-cards';
								grid.id = gridId;

								const header = document.createElement('button');
								header.className = 'sample-category-header';
								header.type = 'button';
								header.textContent = (cat.title && (cat.title[lang] || cat.title['en'])) || cat.id;
								header.setAttribute('aria-expanded', 'true');
								header.setAttribute('aria-controls', gridId);
								header.addEventListener('click', () => {
									const willCollapse = !group.classList.contains('sample-category-collapsed');
									group.classList.toggle('sample-category-collapsed', willCollapse);
									header.setAttribute('aria-expanded', willCollapse ? 'false' : 'true');
								});

								catSamples.forEach(entry => appendSampleCard(entry, grid));

								group.appendChild(header);
								group.appendChild(grid);
								sampleCardContainer.appendChild(group);
							});

							// 無分類的 sample 排末尾
							if (uncategorised.length > 0) {
								const grid = document.createElement('div');
								grid.className = 'sample-category-cards';
								uncategorised.forEach(entry => appendSampleCard(entry, grid));
								sampleCardContainer.appendChild(grid);
							}
						}
					}
				}
				break;
			}

			// T009: 載入工作區
			case 'loadSampleWorkspace': {
				const sampleModalEl = document.getElementById('sampleModal');
				closeModalDialog(sampleModalEl);
				await handleWorkspaceLoadMessage(message);
				break;
			}
		}
	});

	// 請求初始狀態
	vscode.postMessage({
		command: 'requestInitialState',
	});

	// handleResize 的定義
	const handleResize = () => {
		applyTxtVirtualControlsPanelLayout();
		scheduleBlocklyResize();
		renderTxtVirtualControlsCanvas();
	};

	// 註冊到 window 的 resize 事件
	window.addEventListener('resize', handleResize);

	// 初始觸發一次 resize
	handleResize();

});

// 覆寫 Blockly 的字串替換函數以支援多語言
Blockly.utils.replaceMessageReferences = function (message) {
	if (!message) {
		return message;
	}
	return message.replace(/%{([^}]*)}/g, function (match, key) {
		if (window.languageManager && typeof window.languageManager.getMessage === 'function') {
			return window.languageManager.getMessage(key, match);
		}
		return match;
	});
};

/**
 * 從工作區重建 ESP32 PWM 配置
 * 掃描工作區中的 esp32_pwm_setup 積木並重建全域變數
 * @param {Blockly.Workspace} workspace - Blockly 工作區實例
 */
/**
 * 遷移舊版 workspace JSON 格式，確保向下相容性
 * - servo_move: 將舊的 fields.ANGLE (FieldNumber) 轉換為 inputs.ANGLE (ValueInput + shadow block)
 * @param {Object} state - Blockly workspace JSON state
 * @returns {Object} 遷移後的 state
 */
function migrateWorkspaceState(state) {
	if (!state || !state.blocks || !state.blocks.blocks) {
		return state;
	}

	let migrationCount = 0;
	const topBlocks = Array.isArray(state.blocks.blocks) ? state.blocks.blocks : [];

	function migrateTxtLegacyBlock(block) {
		if (!block) {
			return null;
		}

		if (block.type === 'txt_init') {
			migrationCount++;
			log.info('migrateWorkspaceState: 移除 legacy txt_init 積木');
			return migrateTxtLegacyBlock(block.next && block.next.block ? block.next.block : null);
		}

		if (block.type === 'txt_input_read') {
			const existingFields = block.fields || {};
			block.type = 'txt_input_sensor';
			block.fields = {
				...existingFields,
				SENSOR_TYPE: existingFields.SENSOR_TYPE || 'BUTTON',
				INPUT: existingFields.INPUT || '1',
			};
			migrationCount++;
			log.info(`migrateWorkspaceState: 遷移 txt_input_read 到 txt_input_sensor (I${block.fields.INPUT})`);
		}

		if (block.inputs) {
			for (const inputName in block.inputs) {
				const input = block.inputs[inputName];
				if (input && input.block) {
					const migratedChild = migrateTxtLegacyBlock(input.block);
					if (migratedChild) {
						input.block = migratedChild;
					} else {
						delete input.block;
					}
				}
			}
		}

		if (block.next && block.next.block) {
			const migratedNext = migrateTxtLegacyBlock(block.next.block);
			if (migratedNext) {
				block.next.block = migratedNext;
			} else {
				delete block.next;
			}
		}

		return block;
	}

	/**
	 * 遞迴遍歷所有積木，執行遷移
	 * @param {Object} block - Blockly block JSON
	 */
	function migrateBlock(block) {
		if (!block) return null;

		block = migrateTxtLegacyBlock(block);
		if (!block) return null;

		// 遷移 servo_move: fields.ANGLE → inputs.ANGLE (shadow block)
		if (block.type === 'servo_move' && block.fields && 'ANGLE' in block.fields) {
			const angleValue = block.fields.ANGLE;
			delete block.fields.ANGLE;

			// 只在 inputs.ANGLE 不存在時建立 shadow block（避免覆蓋已遷移的資料）
			if (!block.inputs || !block.inputs.ANGLE) {
				if (!block.inputs) block.inputs = {};
				block.inputs.ANGLE = {
					shadow: {
						type: 'math_number',
						fields: { NUM: angleValue },
					},
				};
				migrationCount++;
				log.info(`migrateWorkspaceState: 遷移 servo_move 角度 ${angleValue} 從 field 到 ValueInput`);
			}
		}

		// 遷移 rc_master_init / rc_slave_init: inputs.CHANNEL → fields.CHANNEL
		// CHANNEL 從 ValueInput 改為 FieldNumber，需要保留舊的頻道值
		if ((block.type === 'rc_master_init' || block.type === 'rc_slave_init') && block.inputs && block.inputs.CHANNEL) {
			const channelInput = block.inputs.CHANNEL;
			// 嘗試從 shadow 或 block 取得頻道值
			let channelValue = 1;
			const source = channelInput.shadow || channelInput.block;
			if (source && source.type === 'math_number' && source.fields && source.fields.NUM != null) {
				channelValue = Math.max(1, Math.min(11, Number(source.fields.NUM) || 1));
			}
			delete block.inputs.CHANNEL;
			if (!block.fields) block.fields = {};
			block.fields.CHANNEL = channelValue;
			migrationCount++;
			log.info(`migrateWorkspaceState: 遷移 ${block.type} 頻道 ${channelValue} 從 ValueInput 到 FieldNumber`);
		}

		// 遞迴處理 next 積木
		if (block.next && block.next.block) {
			const migratedNext = migrateBlock(block.next.block);
			if (migratedNext) {
				block.next.block = migratedNext;
			} else {
				delete block.next;
			}
		}

		// 遞迴處理 inputs 中的積木
		if (block.inputs) {
			for (const inputName in block.inputs) {
				const input = block.inputs[inputName];
				if (input && input.block) {
					const migratedInputBlock = migrateBlock(input.block);
					if (migratedInputBlock) {
						input.block = migratedInputBlock;
					} else {
						delete input.block;
					}
				}
			}
		}

		return block;
	}

	const migratedTopBlocks = [];
	const legacyTxtMainBlocks = [];

	for (const topBlock of topBlocks) {
		if (!topBlock) {
			continue;
		}

		if (topBlock.type === 'txt_main') {
			legacyTxtMainBlocks.push(topBlock);
			continue;
		}

		if (topBlock.type === 'txt_init') {
			migrationCount++;
			log.info('migrateWorkspaceState: 移除頂層 legacy txt_init 積木');
			continue;
		}

		const migratedTopBlock = migrateBlock(topBlock);
		if (migratedTopBlock) {
			migratedTopBlocks.push(migratedTopBlock);
		}
	}

	if (legacyTxtMainBlocks.length > 0) {
		let setupBlock = migratedTopBlocks.find(block => block && block.type === 'txt_setup');
		if (!setupBlock) {
			const anchorBlock = legacyTxtMainBlocks[0];
			setupBlock = {
				type: 'txt_setup',
				id: `migrated_txt_setup_${anchorBlock.id || migrationCount}`,
				x: typeof anchorBlock.x === 'number' ? anchorBlock.x : 96,
				y: typeof anchorBlock.y === 'number' ? anchorBlock.y : 96,
			};
			migratedTopBlocks.unshift(setupBlock);
			migrationCount++;
			log.info('migrateWorkspaceState: 建立 txt_setup 以取代 legacy txt_main');
		}

		legacyTxtMainBlocks.forEach((legacyBlock, index) => {
			const migratedProcessBranch = migrateBlock(legacyBlock.inputs && legacyBlock.inputs.DO ? legacyBlock.inputs.DO.block : null);
			const migratedProcessBlock = {
				type: 'txt_process',
				id: `migrated_txt_process_${index + 1}_${legacyBlock.id || migrationCount}`,
				x: typeof legacyBlock.x === 'number' ? legacyBlock.x + 320 : 416,
				y: typeof legacyBlock.y === 'number' ? legacyBlock.y : 96,
				fields: {
					NAME: '',
				},
			};

			if (migratedProcessBranch) {
				migratedProcessBlock.inputs = {
					DO: {
						block: migratedProcessBranch,
					},
				};
			}

			migratedTopBlocks.push(migratedProcessBlock);
			migrationCount++;
			log.info(`migrateWorkspaceState: 遷移 txt_main 到 txt_process (${index + 1})`);
		});
	}

	state.blocks.blocks = migratedTopBlocks.map(block => migrateBlock(block)).filter(Boolean);

	if (migrationCount > 0) {
		log.info(`migrateWorkspaceState: 共遷移 ${migrationCount} 個積木`);
	}

	return state;
}

function rebuildPwmConfig(workspace) {
	try {
		const pwmBlocks = workspace.getAllBlocks().filter(block => block.type === 'esp32_pwm_setup');

		if (pwmBlocks.length > 0) {
			// 多個 PWM 設定積木時,以最後一個為準 (後蓋前原則)
			const lastBlock = pwmBlocks[pwmBlocks.length - 1];
			window.esp32PwmFrequency = parseInt(lastBlock.getFieldValue('FREQUENCY')) || 75000;
			window.esp32PwmResolution = parseInt(lastBlock.getFieldValue('RESOLUTION')) || 8;
			log.debug(`[PWM Config] 從積木重建: ${window.esp32PwmFrequency}Hz @ ${window.esp32PwmResolution}bit`);
		} else {
			// 無 PWM 設定積木,使用預設值
			window.esp32PwmFrequency = 75000;
			window.esp32PwmResolution = 8;
			log.debug('[PWM Config] 使用預設值: 75000Hz @ 8bit');
		}
	} catch (error) {
		log.error('[PWM Config] 重建失敗:', error);
		// 容錯:設定預設值
		window.esp32PwmFrequency = 75000;
		window.esp32PwmResolution = 8;
	}
}

/**
 * 根據開發板類型動態更新 toolbox 以顯示或隱藏 ESP32 專屬積木
 * 也支援 CyberBrick（MicroPython）的工具箱切換
 * @param {Blockly.WorkspaceSvg} workspace - Blockly 工作區實例
 * @param {string} boardId - 開發板 ID (例如 'esp32', 'esp32_super_mini', 'arduino_uno', 'cyberbrick')
 */
async function updateToolboxForBoard(workspace, boardId) {
	try {
		// 檢查是否為 CyberBrick（MicroPython）
		const isCyberBrick = boardId === 'cyberbrick';
		// 檢查是否為 TXT Controller
		const isTxt = window.BOARD_CONFIGS && window.BOARD_CONFIGS[boardId] && window.BOARD_CONFIGS[boardId].language === 'txt';

		// 根據開發板類型選擇工具箱 URL
		let toolboxUrl;
		if (isCyberBrick) {
			toolboxUrl = window.CYBERBRICK_TOOLBOX_URL;
		} else if (isTxt) {
			toolboxUrl = window.TXT_TOOLBOX_URL;
		} else {
			toolboxUrl = window.TOOLBOX_URL;
		}

		// 重新載入對應的 toolbox 配置
		const response = await fetch(toolboxUrl);
		let toolboxConfig = await response.json();

		// 檢查是否為 ESP32 系列開發板（包括 CyberBrick 的某些功能）
		const isESP32Board = boardId === 'esp32' || boardId === 'supermini';

		// 如果不是 CyberBrick 也不是 TXT，才需要過濾 ESP32 專屬積木
		if (!isCyberBrick && !isTxt) {
			// 遞迴過濾 toolbox 中的積木和分類
			const filterToolboxContents = contents => {
				if (!contents || !Array.isArray(contents)) return contents;

				return contents.filter(item => {
					if (item.kind === 'category' && item.name === '%{CATEGORY_RC}') {
						return boardId === 'esp32';
					}
					// 如果是 esp32_pwm_setup 積木,只在 ESP32 開發板時顯示
					if (item.type === 'esp32_pwm_setup') {
						return isESP32Board;
					}

					// 如果是「通訊」分類 (communication),只在 ESP32 開發板時顯示
					if (item.kind === 'category' && item.name === '%{CATEGORY_COMMUNICATION}') {
						return isESP32Board;
					}

					// 如果是 category,遞迴處理其內容
					if (item.kind === 'category' && item.contents) {
						item.contents = filterToolboxContents(item.contents);
					}

					// 保留其他所有項目
					return true;
				});
			};

			// 處理 toolbox 根層級
			if (toolboxConfig.contents) {
				toolboxConfig.contents = filterToolboxContents(toolboxConfig.contents);
			}
		}

		// 處理翻譯 (與初始化時相同)
		const blocklyUtils = {
			replaceMessageReferences: text => {
				if (!text) return text;
				if (Blockly.utils && typeof Blockly.utils.replaceMessageReferences === 'function') {
					return Blockly.utils.replaceMessageReferences(text);
				}
				if (typeof text !== 'string') return text;
				return text.replace(/%\{([^}]+)\}/g, (match, key) => {
					return Blockly.Msg[key] || match;
				});
			},
		};

		const processTranslations = obj => {
			if (typeof obj === 'object') {
				for (let key in obj) {
					if (typeof obj[key] === 'string') {
						obj[key] = blocklyUtils.replaceMessageReferences(obj[key]);
					} else if (typeof obj[key] === 'object') {
						processTranslations(obj[key]);
					}
				}
			}
			return obj;
		};

		processTranslations(toolboxConfig);

		// 積木包分類（作者文字不經過 %{} 翻譯替換）插在「函式」分類前，只在 ESP32 DevKit 顯示
		if (boardId === 'esp32' && blockPackManager.isEnabled() && window.blockPacks && Array.isArray(toolboxConfig.contents)) {
			const packCategories = window.blockPacks.toolboxCategories(window.blockPacks.getPacks(workspace));
			if (packCategories.length > 0) {
				const functionIndex = toolboxConfig.contents.findIndex(item => item.kind === 'category' && item.custom === 'FUNCTION');
				toolboxConfig.contents.splice(functionIndex >= 0 ? functionIndex : toolboxConfig.contents.length, 0, ...packCategories);
			}
		}

		// 更新 workspace 的 toolbox
		workspace.updateToolbox(toolboxConfig);
		log.info(`[blockly] 已根據開發板 ${boardId} 更新工具箱 (CyberBrick: ${isCyberBrick}, TXT: ${isTxt}, ESP32: ${isESP32Board})`);

		// 更新 UI 元素（上傳按鈕、生成器切換等）
		updateUIForBoard(boardId, isCyberBrick, isTxt);

		// 更新工作區中已存在的 ESP32 專屬積木警告
		updateEsp32BlockWarnings(workspace, boardId);
	} catch (error) {
		log.error('[blockly] 工具箱更新失敗:', error);
	}
}

/**
 * 根據開發板更新 UI 元素（上傳按鈕、生成器等）
 * @param {string} boardId - 開發板 ID
 * @param {boolean} isCyberBrick - 是否為 CyberBrick
 * @param {boolean} isTxt - 是否為 TXT Controller
 */
function updateUIForBoard(boardId, isCyberBrick, isTxt = false) {
	// 更新上傳按鈕顯示（所有板子都顯示上傳按鈕，但 'none' 時按鈕需要特殊處理）
	const uploadContainer = document.getElementById('uploadContainer');
	const uploadButton = document.getElementById('uploadButton');

	if (uploadContainer) {
		// T016: 所有板子都顯示上傳按鈕
		uploadContainer.style.display = 'block';
	}

	// T017: 根據板子類型更新 Tooltip
	if (uploadButton && window.languageManager) {
		if (isCyberBrick) {
			updateCyberBrickUploadButtonTitle();
			uploadButton.classList.remove('spinning', 'txt-mode', 'txt-running', 'txt-uploading');
		} else if (isTxt) {
			uploadButton.title = window.languageManager.getMessage('UPLOAD_BUTTON_TITLE_TXT', 'Upload to TXT Controller');
			uploadButton.classList.remove('spinning', 'txt-running', 'txt-uploading');
			uploadButton.classList.add('txt-mode');
		} else {
			uploadButton.title = window.languageManager.getMessage('UPLOAD_BUTTON_TITLE_ARDUINO', 'Compile and Upload');
			updateEsp32OtaUploadButtonTitle();
			uploadButton.classList.remove('spinning', 'txt-mode', 'txt-running', 'txt-uploading');
		}
	}

	// T019: 記錄當前使用的程式語言
	if (isCyberBrick) {
		window.currentProgrammingLanguage = 'micropython';
	} else if (isTxt) {
		window.currentProgrammingLanguage = 'txt';
		setUploadButtonState('txt-ready');
	} else {
		window.currentProgrammingLanguage = 'arduino';
	}

	log.info(`[blockly] UI 已更新: 開發板=${boardId}, 語言=${window.currentProgrammingLanguage}, 上傳按鈕=顯示`);

	// 初始化上傳按鈕事件
	initUploadButton();

	// 初始化 Monitor 按鈕事件並更新可見性
	initMonitorButton();
	updateMonitorButtonVisibility();

	// T015: 根據板子類型顯示/隱藏範例瀏覽器按鈕（僅 CyberBrick 顯示）
	const sampleContainer = document.getElementById('sampleContainer');
	if (sampleContainer) {
		sampleContainer.style.display = isCyberBrick ? 'flex' : 'none';
	}
	updateCyberBrickUploadSettingsVisibility(boardId);
	updateBoardUsbStatusVisibility(boardId);
	requestEsp32OtaState(boardId);
	blockPackManager.updateVisibility(boardId);
	if (isCyberBrick) {
		requestCyberBrickUploadSettingsLoad();
	}

	// T015: 根據板子類型顯示/隱藏 TXT 設定按鈕
	const txtConfigContainer = document.getElementById('txtConfigContainer');
	if (txtConfigContainer) {
		txtConfigContainer.style.display = isTxt ? 'flex' : 'none';
	}
	refreshTxtVirtualControlsUI();
	if (!isTxt) {
		setTxtVirtualControlsPanelOpen(false);
		setTxtVirtualControlsExecutionState('editing');
	}

	// 切換到 TXT 時自動開啟設定對話框
	if (isTxt) {
		const txtModal = document.getElementById('txtConnectionModal');
		if (txtModal) {
			showModalDialog(txtModal);
		}
		// 載入已儲存的 TXT 設定
		vscode.postMessage({ command: 'txtLoadConfig' });
		// 初始化 TXT 連線面板按鈕事件（每次切換時重新綁定）
		initTxtConnectionPanel();
	}
}

// ===== CyberBrick MicroPython 上傳功能 =====

/**
 * 初始化 TXT 連線設定面板的按鈕事件
 */
function initTxtConnectionPanel() {
	// 關閉 modal 的輔助函式
	function closeTxtModal() {
		const modal = document.getElementById('txtConnectionModal');
		closeModalDialog(modal);
	}

	// 綁定 modal close 按鈕（X）
	const closeBtn = document.getElementById('txtModalClose');
	if (closeBtn) {
		const newCloseBtn = closeBtn.cloneNode(true);
		closeBtn.parentNode.replaceChild(newCloseBtn, closeBtn);
		newCloseBtn.addEventListener('click', closeTxtModal);
	}

	// 點擊 modal 背景（外部）關閉
	const modal = document.getElementById('txtConnectionModal');
	if (modal) {
		modal.addEventListener('click', (e) => {
			if (e.target === modal) closeTxtModal();
		});
	}

	// 綁定工具列 TXT 設定按鈕（重新開啟 modal）
	const txtConfigButton = document.getElementById('txtConfigButton');
	if (txtConfigButton) {
		const newBtn = txtConfigButton.cloneNode(true);
		txtConfigButton.parentNode.replaceChild(newBtn, txtConfigButton);
		newBtn.addEventListener('click', () => {
			const m = document.getElementById('txtConnectionModal');
			showModalDialog(m);
		});
	}

	// 儲存設定按鈕
	const saveBtn = document.getElementById('txtSaveConfigBtn');
	if (saveBtn) {
		const newSaveBtn = saveBtn.cloneNode(true);
		saveBtn.parentNode.replaceChild(newSaveBtn, saveBtn);
		newSaveBtn.addEventListener('click', () => {
			const host = document.getElementById('txtHostInput')?.value?.trim() || '';
			const username = document.getElementById('txtUsernameInput')?.value?.trim() || '';
			const rawPassword = document.getElementById('txtPasswordInput')?.value || '';
			const remotePath = document.getElementById('txtRemotePathInput')?.value?.trim() || '';
			// 若使用者未修改密碼欄位（哨兵值），傳空字串讓後端保留舊密碼
			const password = rawPassword === TXT_PASSWORD_SENTINEL ? '' : rawPassword;
			vscode.postMessage({
				command: 'txtSaveConfig',
				host,
				username,
				password,
				remotePath,
			});
			// 儲存後關閉 modal
			closeTxtModal();
		});
	}

	// 測試連線按鈕
	const testBtn = document.getElementById('txtTestConnectionBtn');
	if (testBtn) {
		const newTestBtn = testBtn.cloneNode(true);
		testBtn.parentNode.replaceChild(newTestBtn, testBtn);
		newTestBtn.addEventListener('click', () => {
			const host = document.getElementById('txtHostInput')?.value?.trim() || '';
			const username = document.getElementById('txtUsernameInput')?.value?.trim() || '';
			const rawPassword = document.getElementById('txtPasswordInput')?.value || '';
			const remotePath = document.getElementById('txtRemotePathInput')?.value?.trim() || '';
			let passwordMode = 'stored';
			let password;
			if (rawPassword === TXT_PASSWORD_SENTINEL) {
				passwordMode = 'stored';
			} else if (rawPassword.length > 0) {
				passwordMode = 'custom';
				password = rawPassword;
			} else {
				passwordMode = 'default';
			}
			const statusEl = document.getElementById('txtConnectionStatus');
			if (statusEl) {
				statusEl.textContent = window.languageManager?.getMessage('TXT_TESTING', '連線中...');
				statusEl.className = 'txt-connection-status';
			}
			vscode.postMessage({
				command: 'txtTestConnection',
				host,
				username,
				remotePath,
				password,
				passwordMode,
			});
		});
	}

	// SSH 確認提示
	updateTxtConnectionPanelTexts();
}

function createCyberBrickUploadRequestId(prefix) {
	cyberBrickUploadSettingsState.requestSeq += 1;
	return `${prefix}-${Date.now()}-${cyberBrickUploadSettingsState.requestSeq}`;
}

function isCyberBrickUploadBoard(boardId) {
	return boardId === 'cyberbrick';
}

function updateCyberBrickUploadSettingsTexts() {
	const languageManager = window.languageManager;
	if (!languageManager) {
		return;
	}

	const setText = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.textContent = value;
		}
	};
	const setTitle = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.title = value;
		}
	};
	// 狀態膠囊自己寫提示與 aria-label（含目前狀態），語言切換後重畫
	renderCyberBrickToolbarStatus();
	setText('cyberbrickUploadSettingsTitle', languageManager.getMessage('CYBERBRICK_UPLOAD_SETTINGS_TITLE', 'CyberBrick Upload Settings'));
	setText('cyberbrickPairedDevicesTitle', languageManager.getMessage('CYBERBRICK_PAIRED_DEVICES_TITLE', 'My CyberBricks'));
	setText('cyberbrickProvisioningTitle', languageManager.getMessage('CYBERBRICK_PROVISIONING_TITLE', 'Add CyberBrick Wireless Upload'));
	setText('cyberbrickProvisioningFormTitle', languageManager.getMessage('CYBERBRICK_PROVISIONING_TITLE', 'Add CyberBrick Wireless Upload'));
	setText('cyberbrickProvisioningBackLabel', languageManager.getMessage('CYBERBRICK_PAIRED_DEVICES_TITLE', 'My CyberBricks'));
	setText('cyberbrickUsbPortLabel', languageManager.getMessage('CYBERBRICK_USB_PORT_LABEL', 'USB Port'));
	// 重新整理、重新掃描是圖示按鈕，文字放在 title 與 aria-label。
	const setIconButtonLabel = (id, value) => {
		const element = document.getElementById(id);
		if (element) {
			element.title = value;
			element.setAttribute('aria-label', value);
		}
	};
	setIconButtonLabel('cyberbrickRefreshUsbPorts', languageManager.getMessage('CYBERBRICK_USB_PORT_REFRESH', 'Refresh'));
	setText('cyberbrickFriendlyNameLabel', languageManager.getMessage('CYBERBRICK_FRIENDLY_NAME_LABEL', 'Device Name'));
	setText('cyberbrickWifiSsidLabel', languageManager.getMessage('CYBERBRICK_WIFI_SSID_LABEL', 'Wi-Fi SSID'));
	setIconButtonLabel('cyberbrickWifiScanButton', languageManager.getMessage('CYBERBRICK_WIFI_SCAN_BUTTON', 'Rescan'));
	setText('cyberbrickWifiPasswordLabel', languageManager.getMessage('CYBERBRICK_WIFI_PASSWORD_LABEL', 'Wi-Fi Password'));
	updateCyberBrickWifiPasswordToggleState();
	setText('cyberbrickProvisionButton', languageManager.getMessage('CYBERBRICK_PROVISION_BUTTON', 'Set Up Wireless Upload'));
	setText('cyberbrickOtaCleanupTitle', languageManager.getMessage('CYBERBRICK_OTA_CLEANUP_TITLE', 'Advanced Settings'));
	setText(
		'cyberbrickOtaCleanupDescription',
		languageManager.getMessage(
			'CYBERBRICK_OTA_CLEANUP_DESCRIPTION',
			'Remove Singular Blockly OTA files from the USB-connected CyberBrick and return this project to USB-only upload.'
		)
	);
	setText('cyberbrickOtaCleanupButton', languageManager.getMessage('CYBERBRICK_OTA_CLEANUP_BUTTON', 'Remove OTA from Device'));
	renderCyberBrickUploadSettings();
}

function initCyberBrickUploadSettingsPanel() {
	const button = document.getElementById('cyberbrickUploadSettingsButton');
	const closeBtn = document.getElementById('cyberbrickUploadSettingsClose');
	const refreshPortsBtn = document.getElementById('cyberbrickRefreshUsbPorts');
	const scanWifiBtn = document.getElementById('cyberbrickWifiScanButton');
	const passwordToggleBtn = document.getElementById('cyberbrickWifiPasswordToggle');
	const provisionBtn = document.getElementById('cyberbrickProvisionButton');
	const cleanupBtn = document.getElementById('cyberbrickOtaCleanupButton');
	const modal = document.getElementById('cyberbrickUploadSettingsModal');

	if (button) {
		button.addEventListener('click', openCyberBrickUploadSettingsModal);
	}
	startCyberBrickToolbarStatusWatch();
	startBoardUsbStatusWatch();
	initEsp32OtaPanel();
	if (closeBtn) {
		closeBtn.addEventListener('click', closeCyberBrickUploadSettingsModal);
	}
	if (refreshPortsBtn) {
		refreshPortsBtn.addEventListener('click', requestCyberBrickUsbPorts);
	}
	if (scanWifiBtn) {
		scanWifiBtn.addEventListener('click', requestCyberBrickWifiScan);
	}
	if (passwordToggleBtn) {
		passwordToggleBtn.addEventListener('click', toggleCyberBrickWifiPasswordVisibility);
	}
	if (provisionBtn) {
		provisionBtn.addEventListener('click', requestCyberBrickOtaProvisioning);
	}
	if (cleanupBtn) {
		cleanupBtn.addEventListener('click', () => {
			void requestCyberBrickOtaCleanup();
		});
	}
	const provisioningToggle = document.getElementById('cyberbrickProvisioningToggle');
	if (provisioningToggle) {
		provisioningToggle.addEventListener('click', () => {
			cyberBrickAddWifiTarget = null;
			renderCyberBrickAddWifiMode();
			toggleCyberBrickAccordion('cyberbrickProvisioningToggle', 'cyberbrickProvisioningBody', 'cyberbrickProvisioningToggle');
			// 展開後切到專注畫面、開關按鈕被隱藏，焦點移到返回連結，避免焦點掉到 body
			if (provisioningToggle.getAttribute('aria-expanded') === 'true') {
				document.getElementById('cyberbrickProvisioningBack')?.focus();
			}
		});
	}
	// 選的 Wi-Fi 是否已記住會改變要不要先選取代（spec 087）
	document.getElementById('cyberbrickWifiSsidSelect')?.addEventListener('change', () => renderCyberBrickAddWifiMode());
	const provisioningBack = document.getElementById('cyberbrickProvisioningBack');
	if (provisioningBack) {
		provisioningBack.addEventListener('click', () => {
			const addedTo = cyberBrickAddWifiTarget;
			closeCyberBrickProvisioningAccordion();
			const addButton = addedTo
				? [...document.querySelectorAll('#cyberbrickPairedDevicesList [data-known-wifi-key]')].find(el => el.dataset.knownWifiKey === `cyberbrick:${addedTo}`)
				: null;
			(addButton || provisioningToggle)?.focus();
		});
	}
	const advancedToggle = document.getElementById('cyberbrickAdvancedToggle');
	if (advancedToggle) {
		advancedToggle.addEventListener('click', () => {
			toggleCyberBrickAccordion('cyberbrickAdvancedToggle', 'cyberbrickAdvancedBody', 'cyberbrickAdvancedToggle');
		});
	}
	if (modal) {
		modal.addEventListener('click', event => {
			if (event.target === modal) {
				closeCyberBrickUploadSettingsModal();
			}
		});
		// Esc 也會關掉對話框，所以在 close 事件停止 USB 自動偵測。
		modal.addEventListener('close', stopCyberBrickUsbPortWatch);
		modal.addEventListener('close', stopCyberBrickLiveRefresh);
	}
	document.getElementById('cyberbrickProvisioningDoneBack')?.addEventListener('click', backToCyberBrickListFromDone);
	document.getElementById('cyberbrickProvisioningDoneUpload')?.addEventListener('click', finishCyberBrickProvisioningAndUpload);
	const usbPortSelect = document.getElementById('cyberbrickUsbPortSelect');
	if (usbPortSelect) {
		usbPortSelect.addEventListener('change', maybeAutoScanCyberBrickWifi);
	}

	updateCyberBrickUploadSettingsTexts();
	renderCyberBrickUploadSettings();
}

let cyberBrickConnectionTourPending = false;

function openCyberBrickUploadSettingsModal() {
	hideCyberBrickProvisioningDone();
	clearFinishedCyberBrickProvisioning();
	resetCyberBrickProvisioningAutoView();
	cyberBrickRenameState = null;
	showModalDialog(document.getElementById('cyberbrickUploadSettingsModal'));
	renderCyberBrickUploadSettings();
	if (cyberBrickUploadSettingsState.otaProvisioningState.status === 'running') {
		return;
	}
	cyberBrickConnectionTourPending = true;
	startCyberBrickUsbPortWatch();
	startCyberBrickLiveRefresh();
	requestCyberBrickUploadSettingsLoad();
	requestCyberBrickUsbPorts();
}

function closeCyberBrickUploadSettingsModal() {
	closeModalDialog(document.getElementById('cyberbrickUploadSettingsModal'));
	const passwordInput = document.getElementById('cyberbrickWifiPasswordInput');
	if (passwordInput) {
		passwordInput.type = 'password';
		updateCyberBrickWifiPasswordToggleState();
	}
}

function requestCyberBrickUploadSettingsLoad() {
	vscode.postMessage({
		command: 'cyberbrickUploadSettingsLoad',
		requestId: createCyberBrickUploadRequestId('cyberbrick-settings-load'),
		payload: {
			board: window.currentBoard || 'none',
		},
	});
}

// 第一次設定時板子常常是打開對話框之後才插上 USB：新增表單開著、還沒找到 CyberBrick 時每 3 秒重新找一次，
// 找到後自動選好並掃描 Wi-Fi（Arduino IDE 2、MakeCode 的自動偵測開發板做法）。
const CYBERBRICK_USB_PORT_WATCH_MS = 1000;
// 第一次列出連接埠可能要等 mpremote 準備好；超過這個時間還沒回來就當成遺失，讓自動偵測可以再問。
const CYBERBRICK_USB_PORTS_REQUEST_STALE_MS = 30000;
let cyberBrickUsbPortsRequestInFlight = false;
let cyberBrickUsbPortsRequestedAt = 0;
let cyberBrickUsbPortsSilentRequestId = '';
let cyberBrickUsbPortWatchTimer = null;
let cyberBrickWifiAutoScannedPort = '';

function isCyberBrickProvisioningFormVisible() {
	const dialog = document.getElementById('cyberbrickUploadSettingsModal');
	const body = document.getElementById('cyberbrickProvisioningBody');
	return !!dialog?.open && !!body && !body.classList.contains('hidden');
}

function startCyberBrickUsbPortWatch() {
	if (cyberBrickUsbPortWatchTimer) {
		return;
	}
	cyberBrickUsbPortWatchTimer = setInterval(() => {
		const dialog = document.getElementById('cyberbrickUploadSettingsModal');
		if (!dialog?.open) {
			stopCyberBrickUsbPortWatch();
			return;
		}
		const requestPending =
			cyberBrickUsbPortsRequestInFlight && Date.now() - cyberBrickUsbPortsRequestedAt < CYBERBRICK_USB_PORTS_REQUEST_STALE_MS;
		// 對話框開著就持續偵測插拔（Arduino IDE 2、MakeCode 的連接埠清單也是即時更新）：
		// 插上時自動選好，拔掉時清單與 Wi-Fi 讀取狀態一起更新，不會一直顯示已經不在的連接埠。
		if (
			requestPending ||
			cyberBrickUsbWifiReadRequestId ||
			cyberBrickUploadSettingsState.otaProvisioningState.status === 'running' ||
			cyberBrickUploadSettingsState.cleanupProgressStatus === 'running'
		) {
			return;
		}
		requestCyberBrickUsbPorts({ silent: true });
	}, CYBERBRICK_USB_PORT_WATCH_MS);
}

function stopCyberBrickUsbPortWatch() {
	if (cyberBrickUsbPortWatchTimer) {
		clearInterval(cyberBrickUsbPortWatchTimer);
		cyberBrickUsbPortWatchTimer = null;
	}
}

// 選好 USB 連接埠、Wi-Fi 清單還是空的時候自動掃描一次；同一個連接埠不重複自動掃描，之後由「重新掃描」按鈕處理。
function maybeAutoScanCyberBrickWifi() {
	const usbPort = getSelectedCyberBrickUsbPort();
	if (
		!usbPort ||
		usbPort === cyberBrickWifiAutoScannedPort ||
		cyberBrickUploadSettingsState.wifiNetworks.length > 0 ||
		!isCyberBrickProvisioningFormVisible() ||
		cyberBrickUploadSettingsState.otaProvisioningState.status === 'running'
	) {
		return;
	}
	cyberBrickWifiAutoScannedPort = usbPort;
	requestCyberBrickWifiScan();
}

function requestCyberBrickUsbPorts(options = {}) {
	if (cyberBrickUploadSettingsState.otaProvisioningState.status === 'running') {
		return;
	}
	const requestId = createCyberBrickUploadRequestId('cyberbrick-usb-ports');
	cyberBrickUsbPortsRequestInFlight = true;
	cyberBrickUsbPortsRequestedAt = Date.now();
	cyberBrickUsbPortsSilentRequestId = options.silent === true ? requestId : '';
	vscode.postMessage({
		command: 'cyberbrickUsbPortsRequest',
		requestId,
		// 背景偵測用快速模式：擴充只在 /dev 的序列埠名稱變了才重新跑 mpremote
		payload: { filter: 'cyberbrick', quick: options.silent === true },
	});
}

function getSelectedCyberBrickUsbPort() {
	const portSelect = document.getElementById('cyberbrickUsbPortSelect');
	return portSelect && typeof portSelect.value === 'string' ? portSelect.value : '';
}

// 同一時間只掃一次：每次掃描都會先送 Ctrl-C 給板子，重疊的掃描會把前一個打斷或拿不到序列埠
// （Ray 2026-12-02 的 log：連按重新掃描後一連串 KeyboardInterrupt 與 port busy）。
// 板子沒回應時 40 秒後當作遺失，讓使用者可以再掃。
const CYBERBRICK_WIFI_SCAN_STALE_MS = 40000;
let cyberBrickWifiScanRequestId = '';
let cyberBrickWifiScanStartedAt = 0;

function setCyberBrickWifiScanBusy(busy) {
	const button = document.getElementById('cyberbrickWifiScanButton');
	if (button) {
		button.disabled = busy;
		button.setAttribute('aria-busy', busy ? 'true' : 'false');
	}
}

function requestCyberBrickWifiScan() {
	if (cyberBrickUploadSettingsState.otaProvisioningState.status === 'running') {
		return;
	}
	if (cyberBrickWifiScanRequestId && Date.now() - cyberBrickWifiScanStartedAt < CYBERBRICK_WIFI_SCAN_STALE_MS) {
		return;
	}
	const usbPort = getSelectedCyberBrickUsbPort();
	if (!usbPort) {
		toast.show(window.languageManager?.getMessage('CYBERBRICK_USB_PORT_REQUIRED', 'Choose a CyberBrick USB port first.'), 'warning', 4000);
		return;
	}
	// 新增表單已經用這個連接埠跟板子溝通，設定完成後不必再為了讀 Wi-Fi 重新啟動一次
	cyberBrickUsbWifiReadPort = usbPort;
	markCyberBrickUsbTouched(usbPort);
	cyberBrickWifiScanRequestId = createCyberBrickUploadRequestId('cyberbrick-wifi-scan');
	cyberBrickWifiScanStartedAt = Date.now();
	setCyberBrickWifiScanBusy(true);
	vscode.postMessage({
		command: 'cyberbrickWifiScanRequest',
		requestId: cyberBrickWifiScanRequestId,
		payload: { usbPort },
	});
}

// 設定完成畫面要顯示的板子名稱與 Wi-Fi 名稱（不含密碼）
let cyberBrickLastProvisionRequest = null;

function getCyberBrickMessage(key, fallback) {
	return window.languageManager?.getMessage(key, fallback) || fallback;
}

/**
 * 設定完成後的下一步（Ray 2026-11-30）：表單換成完成畫面，說明「拔掉 USB 後按上傳就走 Wi-Fi」；
 * 「完成，去上傳」關掉對話框並用說明卡片圈出上傳按鈕（Apple HIG 配對完成畫面、Material 3 成功狀態）。
 */
// 「幫這台新增 Wi-Fi」（spec 087）：沿用新增表單，綁定這台（USB 接錯不寫入），名稱欄收起，
// 上方說明原本的網路會保留；存滿 5 個時先選要取代哪一個。
let cyberBrickAddWifiTarget = null;
let cyberBrickReplaceSsid = '';

function getCyberBrickAddWifiDevice() {
	if (!cyberBrickAddWifiTarget) {
		return null;
	}
	return (cyberBrickUploadSettingsState.settings.pairedDevices || []).find(device => device.deviceId === cyberBrickAddWifiTarget) || null;
}

function startCyberBrickAddWifi(deviceId) {
	if (cyberBrickUploadSettingsState.otaProvisioningState.status === 'running') {
		return;
	}
	hideCyberBrickProvisioningDone();
	clearFinishedCyberBrickProvisioning();
	cyberBrickAddWifiTarget = deviceId;
	cyberBrickReplaceSsid = '';
	openCyberBrickProvisioningAccordion();
	renderCyberBrickAddWifiMode();
	document.getElementById('cyberbrickProvisioningBack')?.focus();
}

function cyberBrickNeedsReplace(device) {
	const status = device ? cyberBrickUploadSettingsState.wifiStatus?.[device.deviceId] : null;
	return knownWifiWouldOverflow(status?.knownNetworks, getSelectedCyberBrickWifiSsid());
}

function renderCyberBrickAddWifiMode() {
	const device = getCyberBrickAddWifiDevice();
	if (cyberBrickAddWifiTarget && !device) {
		cyberBrickAddWifiTarget = null;
	}
	const adding = Boolean(device);
	const defaultTitle = getCyberBrickMessage('CYBERBRICK_PROVISIONING_TITLE', 'Add CyberBrick Wireless Upload');
	const name = device ? device.friendlyName || getCyberBrickDefaultFriendlyName(device.deviceId) : '';
	const formTitle = document.getElementById('cyberbrickProvisioningFormTitle');
	if (formTitle) {
		formTitle.textContent = adding ? getCyberBrickMessage('KNOWN_WIFI_ADD_TITLE', 'Add Wi-Fi to {0}').replace('{0}', name) : defaultTitle;
	}
	for (const id of ['cyberbrickFriendlyNameLabel', 'cyberbrickFriendlyNameInput']) {
		const el = document.getElementById(id);
		if (el) {
			el.hidden = adding;
		}
	}
	const note = document.getElementById('cyberbrickKeepNote');
	const fieldset = document.getElementById('cyberbrickReplace');
	const status = device ? cyberBrickUploadSettingsState.wifiStatus?.[device.deviceId] : null;
	const full = adding && cyberBrickNeedsReplace(device);
	if (note) {
		note.hidden = !adding || full;
		if (adding && !full) {
			renderKnownWifiKeepNote(note, status?.knownNetworks);
		}
	}
	if (fieldset) {
		fieldset.hidden = !full;
		if (full) {
			const live = cyberBrickLiveConnection.get(device.deviceId) || '';
			cyberBrickReplaceSsid = renderKnownWifiReplace(fieldset, {
				name,
				ssids: status.knownNetworks,
				currentSsid: status.connected ? status.ssid : '',
				live: Boolean(status.connected) && live !== 'not-found' && live !== 'checking',
				selected: cyberBrickReplaceSsid,
				onSelect: ssid => {
					cyberBrickReplaceSsid = ssid;
					renderCyberBrickAddWifiMode();
					fieldset.querySelector(`input[value="${CSS.escape(ssid)}"]`)?.focus();
				},
			});
		} else {
			cyberBrickReplaceSsid = '';
		}
	}
	const button = document.getElementById('cyberbrickProvisionButton');
	if (button) {
		button.textContent = adding
			? full
				? getCyberBrickMessage('KNOWN_WIFI_REPLACE_AND_ADD', 'Replace and add')
				: getCyberBrickMessage('KNOWN_WIFI_ADD', 'Add Wi-Fi')
			: getCyberBrickMessage('CYBERBRICK_PROVISION_BUTTON', 'Set Up Wireless Upload');
	}
}

function findProvisionedCyberBrick() {
	const devices = cyberBrickUploadSettingsState.settings.pairedDevices || [];
	const requestedName = cyberBrickLastProvisionRequest?.friendlyName || '';
	const byName = requestedName ? devices.find(device => device.friendlyName === requestedName) : null;
	if (byName) {
		return byName;
	}
	// 沒填名字時找最近更新的那一台
	return [...devices].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0] || null;
}

function showCyberBrickProvisioningDone() {
	const body = document.querySelector('#cyberbrickUploadSettingsModal .modal-body');
	const device = findProvisionedCyberBrick();
	if (!body || !device) {
		return;
	}
	const name = device.friendlyName || device.deviceId;
	const ssid = cyberBrickLastProvisionRequest?.ssid || '';
	const isSelected = device.deviceId === cyberBrickUploadSettingsState.settings.primaryDeviceId;
	const setText = (id, text) => {
		const el = document.getElementById(id);
		if (el) {
			el.textContent = text;
		}
	};
	setText('cyberbrickProvisioningDoneTitle', getCyberBrickMessage('CYBERBRICK_DONE_TITLE', '{0} can upload over Wi-Fi now').replace('{0}', name));
	setText(
		'cyberbrickProvisioningDoneSummary',
		(isSelected
			? getCyberBrickMessage('CYBERBRICK_DONE_SELECTED', 'It remembers the Wi-Fi "{0}" and is the board Wi-Fi upload sends to.')
			: getCyberBrickMessage('CYBERBRICK_DONE_NOT_SELECTED', 'It remembers the Wi-Fi "{0}". To upload to it over Wi-Fi, click Use for Wi-Fi upload next to it in My CyberBricks.')
		).replace('{0}', ssid)
	);
	setText('cyberbrickProvisioningDoneStepUnplug', getCyberBrickMessage('CYBERBRICK_DONE_STEP_UNPLUG', 'Unplug the USB cable. While USB is plugged in, upload uses USB.'));
	setText('cyberbrickProvisioningDoneStepUpload', getCyberBrickMessage('CYBERBRICK_DONE_STEP_UPLOAD', 'Click Upload in the toolbar to send your program over Wi-Fi.'));
	setText('cyberbrickProvisioningDoneStepMove', getCyberBrickMessage('CYBERBRICK_DONE_STEP_MOVE', 'In a new place, set up that Wi-Fi once with USB.'));
	setText('cyberbrickProvisioningDoneBack', getCyberBrickMessage('CYBERBRICK_DONE_BACK', 'Back to My CyberBricks'));
	setText('cyberbrickProvisioningDoneUpload', getCyberBrickMessage('CYBERBRICK_DONE_UPLOAD', 'Done, go upload'));
	body.dataset.provisionedName = name;
	body.classList.add('is-provisioning-done');
	body.scrollTop = 0;
	document.getElementById('cyberbrickProvisioningDoneTitle')?.focus();
}

function hideCyberBrickProvisioningDone() {
	document.querySelector('#cyberbrickUploadSettingsModal .modal-body')?.classList.remove('is-provisioning-done');
}

// 設定成功後，下一次看到的應該是裝置清單，而不是留著上一輪「設定好了」的進度與新增表單
function clearFinishedCyberBrickProvisioning() {
	if (cyberBrickUploadSettingsState.otaProvisioningState.status !== 'succeeded') {
		return;
	}
	cyberBrickUploadSettingsState.otaProvisioningState = window.cyberbrickOtaProvisioningState.createInitialState();
	renderCyberBrickProvisioningProgress();
}

function finishCyberBrickProvisioningAndUpload() {
	const name = document.querySelector('#cyberbrickUploadSettingsModal .modal-body')?.dataset.provisionedName || '';
	hideCyberBrickProvisioningDone();
	clearFinishedCyberBrickProvisioning();
	closeCyberBrickProvisioningAccordion();
	closeCyberBrickUploadSettingsModal();
	window.guidedTour?.showCyberBrickUploadHint?.(name);
}

function backToCyberBrickListFromDone() {
	hideCyberBrickProvisioningDone();
	clearFinishedCyberBrickProvisioning();
	closeCyberBrickProvisioningAccordion();
	document.getElementById('cyberbrickProvisioningToggle')?.focus();
}

function requestCyberBrickOtaProvisioning() {
	if (
		cyberBrickUploadSettingsState.otaProvisioningState.status === 'running' ||
		cyberBrickUploadSettingsState.cleanupProgressStatus === 'running'
	) {
		toast.show(
			window.languageManager?.getMessage('CYBERBRICK_PROVISION_IN_PROGRESS', 'Wireless upload setup is already running.'),
			'warning',
			4000
		);
		return;
	}
	const usbPort = getSelectedCyberBrickUsbPort();
	const friendlyNameInput = document.getElementById('cyberbrickFriendlyNameInput');
	const passwordInput = document.getElementById('cyberbrickWifiPasswordInput');
	const friendlyName = friendlyNameInput && typeof friendlyNameInput.value === 'string' ? friendlyNameInput.value.trim() : '';
	const ssid = getSelectedCyberBrickWifiSsid();
	const wifiPassword = passwordInput && typeof passwordInput.value === 'string' ? passwordInput.value : '';

	if (!usbPort || !ssid) {
		toast.show(
			window.languageManager?.getMessage('CYBERBRICK_PROVISION_REQUIRED_FIELDS', 'Choose a USB port and Wi-Fi SSID first.'),
			'warning',
			5000
		);
		return;
	}
	const addWifiDevice = getCyberBrickAddWifiDevice();
	if (addWifiDevice && cyberBrickNeedsReplace(addWifiDevice) && !cyberBrickReplaceSsid) {
		document.querySelector('#cyberbrickReplace input')?.focus();
		return;
	}

	cyberBrickLastProvisionRequest = { friendlyName: addWifiDevice ? '' : friendlyName, ssid, addWifiDeviceId: addWifiDevice?.deviceId || '' };
	sendCyberBrickProvisionRequest({
		usbPort,
		friendlyName: addWifiDevice ? '' : friendlyName,
		ssid,
		wifiPassword,
		...(addWifiDevice ? { expectedDeviceId: addWifiDevice.deviceId } : {}),
		...(addWifiDevice && cyberBrickReplaceSsid ? { replaceSsid: cyberBrickReplaceSsid } : {}),
	});
}

/** 接著 USB 時改連板子已記住的 Wi-Fi：和新增走同一條流程，密碼用板子上存的（spec 087 FR-013）。 */
function switchCyberBrickWifi(deviceId, ssid) {
	const usbPort = cyberBrickUploadSettingsState.autoDetectedUsbPort || cyberBrickUploadSettingsState.usbPorts?.[0]?.path || '';
	if (
		!usbPort ||
		cyberBrickUploadSettingsState.otaProvisioningState.status === 'running' ||
		cyberBrickUploadSettingsState.cleanupProgressStatus === 'running'
	) {
		return;
	}
	cyberBrickLastProvisionRequest = { friendlyName: '', ssid, addWifiDeviceId: deviceId, switching: true };
	sendCyberBrickProvisionRequest({ usbPort, friendlyName: '', ssid, wifiPassword: '', expectedDeviceId: deviceId, useRemembered: true });
	renderCyberBrickPairedDevices();
}

function sendCyberBrickProvisionRequest(payload) {
	const requestId = createCyberBrickUploadRequestId('cyberbrick-provision');
	cyberBrickUploadSettingsState.activeProgressOperation = 'provisioning';
	cyberBrickUploadSettingsState.cleanupProgressStatus = 'idle';
	cyberBrickUploadSettingsState.cleanupRequestId = null;
	cyberBrickUploadSettingsState.cleanupStatus = '';
	cyberBrickUploadSettingsState.otaProvisioningState = window.cyberbrickOtaProvisioningState.reduceState(
		cyberBrickUploadSettingsState.otaProvisioningState,
		{ type: 'start', requestId }
	);
	renderCyberBrickProvisioningProgress();
	cyberBrickUsbWifiReadPort = payload.usbPort;
	markCyberBrickUsbTouched(payload.usbPort);
	vscode.postMessage({ command: 'cyberbrickOtaProvisionRequest', requestId, payload });
}

function applyCyberBrickUploadPanelState(panelState) {
	if (!panelState || typeof panelState !== 'object') {
		return;
	}
	const incomingSettings = panelState.settings && typeof panelState.settings === 'object' ? panelState.settings : {};
	cyberBrickUploadSettingsState.loaded = true;
	cyberBrickUploadSettingsState.settings = {
		schemaVersion: 2,
		primaryDeviceId: typeof incomingSettings.primaryDeviceId === 'string' ? incomingSettings.primaryDeviceId : undefined,
		pairedDevices: Array.isArray(incomingSettings.pairedDevices) ? incomingSettings.pairedDevices : [],
	};
	cyberBrickUploadSettingsState.secretPresence =
		panelState.secretPresence && typeof panelState.secretPresence === 'object' ? panelState.secretPresence : {};
	cyberBrickUploadSettingsState.readiness = panelState.readiness || null;
	cyberBrickUploadSettingsState.wifiStatus =
		panelState.wifiStatus && typeof panelState.wifiStatus === 'object' ? panelState.wifiStatus : {};
	const readyDeviceId = panelState.readiness?.ready ? panelState.readiness.device?.deviceId : '';
	if (readyDeviceId && document.getElementById('cyberbrickUploadSettingsModal')?.open && cyberBrickLiveConnection.get(readyDeviceId) !== 'usb') {
		cyberBrickLiveConnection.set(readyDeviceId, 'wifi');
	}
	renderCyberBrickUploadSettings();
	// 第一次打開連線設定的說明卡片要等清單載入，才知道該介紹清單還是新增表單。
	if (cyberBrickConnectionTourPending) {
		cyberBrickConnectionTourPending = false;
		window.guidedTour?.maybeStartCyberBrickConnectionTour?.();
	}
	// 連接埠可能比清單先回來：清單載入後再判斷一次要不要用 USB 讀 Wi-Fi
	maybeReadCyberBrickUsbWifi();
}

function renderCyberBrickUploadSettings() {
	renderCyberBrickUsbPorts();
	renderCyberBrickWifiNetworks();
	renderCyberBrickPairedDevices();
	renderCyberBrickSecretPresenceHint();
	renderCyberBrickProvisioningProgress();
	renderCyberBrickAddWifiMode();
}

function toggleCyberBrickAccordion(sectionId, bodyId, toggleId) {
	const toggle = document.getElementById(toggleId);
	const section = toggle?.closest('.cyberbrick-accordion-section');
	const body = document.getElementById(bodyId);
	if (!section || !body || !toggle) {
		return;
	}
	const isOpen = section.classList.toggle('is-open');
	body.classList.toggle('hidden', !isOpen);
	toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

function openCyberBrickProvisioningAccordion() {
	const section = document.getElementById('cyberbrickProvisioningToggle')?.closest('.cyberbrick-accordion-section');
	const body = document.getElementById('cyberbrickProvisioningBody');
	const toggle = document.getElementById('cyberbrickProvisioningToggle');
	if (!section || !body || !toggle || section.classList.contains('is-open')) {
		return;
	}
	section.classList.add('is-open');
	body.classList.remove('hidden');
	toggle.setAttribute('aria-expanded', 'true');
}

function closeCyberBrickProvisioningAccordion() {
	const section = document.getElementById('cyberbrickProvisioningToggle')?.closest('.cyberbrick-accordion-section');
	const body = document.getElementById('cyberbrickProvisioningBody');
	const toggle = document.getElementById('cyberbrickProvisioningToggle');
	if (cyberBrickAddWifiTarget) {
		cyberBrickAddWifiTarget = null;
		cyberBrickReplaceSsid = '';
		renderCyberBrickAddWifiMode();
	}
	if (!section || !body || !toggle || !section.classList.contains('is-open')) {
		return;
	}
	section.classList.remove('is-open');
	body.classList.add('hidden');
	toggle.setAttribute('aria-expanded', 'false');
}

function renderCyberBrickUsbPorts() {
	const portSelect = document.getElementById('cyberbrickUsbPortSelect');
	if (!portSelect) {
		return;
	}
	const previousValue = portSelect.value;
	portSelect.textContent = '';
	const placeholder = document.createElement('option');
	placeholder.value = '';
	placeholder.textContent =
		cyberBrickUploadSettingsState.usbPorts.length === 0
			? window.languageManager?.getMessage('CYBERBRICK_USB_PORT_WAITING', 'Plug in the CyberBrick with USB...') || 'Plug in the CyberBrick with USB...'
			: window.languageManager?.getMessage('CYBERBRICK_USB_PORT_PLACEHOLDER', 'Select USB port') || 'Select USB port';
	portSelect.appendChild(placeholder);
	for (const port of cyberBrickUploadSettingsState.usbPorts) {
		const option = document.createElement('option');
		option.value = port.path;
		option.textContent = port.displayName || port.path;
		portSelect.appendChild(option);
	}
	if (previousValue && cyberBrickUploadSettingsState.usbPorts.some(port => port.path === previousValue)) {
		portSelect.value = previousValue;
		return;
	}
	const autoDetected = cyberBrickUploadSettingsState.autoDetectedUsbPort;
	if (autoDetected && cyberBrickUploadSettingsState.usbPorts.some(port => port.path === autoDetected)) {
		portSelect.value = autoDetected;
		return;
	}
	if (cyberBrickUploadSettingsState.usbPorts.length === 1) {
		portSelect.value = cyberBrickUploadSettingsState.usbPorts[0].path;
	}
}

function getCyberBrickWifiEmptyPlaceholderText() {
	return window.languageManager?.getMessage('CYBERBRICK_WIFI_SSID_EMPTY_PLACEHOLDER', 'No Wi-Fi networks found') || 'No Wi-Fi networks found';
}

function renderCyberBrickWifiNetworks() {
	const ssidSelect = document.getElementById('cyberbrickWifiSsidSelect');
	if (!ssidSelect) {
		return;
	}
	const previousValue = ssidSelect.value;
	const seenSsids = new Set();
	const networks = Array.isArray(cyberBrickUploadSettingsState.wifiNetworks) ? cyberBrickUploadSettingsState.wifiNetworks : [];
	const visibleNetworks = networks.filter(network => {
		if (!network || typeof network.ssid !== 'string') {
			return false;
		}
		const ssid = network.ssid.trim();
		if (!ssid || seenSsids.has(ssid)) {
			return false;
		}
		seenSsids.add(ssid);
		return true;
	});

	ssidSelect.textContent = '';
	if (visibleNetworks.length === 0) {
		const placeholder = document.createElement('option');
		placeholder.value = '';
		placeholder.textContent = getCyberBrickWifiEmptyPlaceholderText();
		placeholder.disabled = true;
		placeholder.selected = true;
		ssidSelect.appendChild(placeholder);
		ssidSelect.value = '';
		return;
	}

	for (const network of visibleNetworks) {
		const option = document.createElement('option');
		option.value = network.ssid.trim();
		const hasRssi = typeof network.rssi === 'number';
		// 和 ESP32 的 Wi-Fi 選單一樣寫「訊號強／普通／弱」，不寫 dBm（一般人看不懂數字）
		option.textContent = hasRssi ? `${network.ssid.trim()} — ${getCyberBrickWifiSignalText(network.rssi)}` : network.ssid.trim();
		ssidSelect.appendChild(option);
	}

	if (previousValue && Array.from(ssidSelect.options).some(option => option.value === previousValue)) {
		ssidSelect.value = previousValue;
	} else {
		ssidSelect.value = visibleNetworks[0].ssid.trim();
	}
}

function getSelectedCyberBrickWifiSsid() {
	const ssidSelect = document.getElementById('cyberbrickWifiSsidSelect');
	return ssidSelect && typeof ssidSelect.value === 'string' ? ssidSelect.value.trim() : '';
}

function getCyberBrickWifiPasswordToggleLabel(isVisible) {
	return isVisible
		? window.languageManager?.getMessage('CYBERBRICK_WIFI_PASSWORD_HIDE', 'Hide Wi-Fi password') || 'Hide Wi-Fi password'
		: window.languageManager?.getMessage('CYBERBRICK_WIFI_PASSWORD_SHOW', 'Show Wi-Fi password') || 'Show Wi-Fi password';
}

function updateCyberBrickWifiPasswordToggleState() {
	const passwordInput = document.getElementById('cyberbrickWifiPasswordInput');
	const passwordToggle = document.getElementById('cyberbrickWifiPasswordToggle');
	if (!passwordInput || !passwordToggle) {
		return;
	}
	const isVisible = passwordInput.type === 'text';
	const label = getCyberBrickWifiPasswordToggleLabel(isVisible);
	passwordToggle.classList.toggle('revealed', isVisible);
	passwordToggle.setAttribute('aria-pressed', isVisible ? 'true' : 'false');
	passwordToggle.setAttribute('aria-label', label);
	passwordToggle.title = label;
}

function toggleCyberBrickWifiPasswordVisibility() {
	const passwordInput = document.getElementById('cyberbrickWifiPasswordInput');
	if (!passwordInput) {
		return;
	}
	passwordInput.type = passwordInput.type === 'text' ? 'password' : 'text';
	updateCyberBrickWifiPasswordToggleState();
	passwordInput.focus();
}

function getFirstCyberBrickWifiSsid(networks) {
	if (!Array.isArray(networks)) {
		return '';
	}
	const firstNetwork = networks.find(network => network && typeof network.ssid === 'string' && network.ssid.trim());
	return firstNetwork ? firstNetwork.ssid.trim() : '';
}

function selectFirstCyberBrickWifiSsidFromScan(networks) {
	const ssidSelect = document.getElementById('cyberbrickWifiSsidSelect');
	const firstSsid = getFirstCyberBrickWifiSsid(networks);
	if (ssidSelect && firstSsid) {
		ssidSelect.value = firstSsid;
	}
}

function clearCyberBrickWifiPasswordInput() {
	const passwordInput = document.getElementById('cyberbrickWifiPasswordInput');
	if (!passwordInput) {
		return;
	}
	passwordInput.value = '';
	passwordInput.type = 'password';
	updateCyberBrickWifiPasswordToggleState();
}

/**
 * 上傳按鈕的提示寫出這次會走哪條路：接著 USB 走 USB，否則用 Wi-Fi 傳到目標板子（Ray 2026-11-30）。
 * 同時更新工具列的 CyberBrick 狀態膠囊。
 */
function updateCyberBrickUploadButtonTitle() {
	renderCyberBrickToolbarStatus();
	const uploadButton = document.getElementById('uploadButton');
	const board = typeof window.getCurrentBoard === 'function' ? window.getCurrentBoard() : window.currentBoard;
	if (!uploadButton || board !== 'cyberbrick') {
		return;
	}
	const baseTitle = getCyberBrickMessage('UPLOAD_BUTTON_TITLE', 'Upload to CyberBrick');
	const status = getCyberBrickToolbarStatus();
	if (status.key === 'usb') {
		uploadButton.title = getCyberBrickMessage('UPLOAD_BUTTON_TITLE_CYBERBRICK_USB', '{0} (over USB)').replace('{0}', baseTitle);
	} else if (status.key === 'lost') {
		uploadButton.title = getCyberBrickMessage('UPLOAD_BUTTON_TITLE_CYBERBRICK_LOST', '{0} (over Wi-Fi to {1}, which cannot be found right now)')
			.replace('{0}', baseTitle)
			.replace('{1}', status.name);
	} else if (status.target) {
		uploadButton.title = getCyberBrickMessage('UPLOAD_BUTTON_TITLE_CYBERBRICK_TARGET', '{0} (without USB, over Wi-Fi to {1})')
			.replace('{0}', baseTitle)
			.replace('{1}', status.name);
	} else {
		uploadButton.title = baseTitle;
	}
}

// ---- 主畫面工具列的 CyberBrick 連線狀態膠囊（Ray 2026-11-30 選方案 A） ----
// 參考 Scratch 3 擴充狀態圖示、MakeCode 配對圖示、Arduino IDE 2 連接埠、ESPHome 線上／離線與 VS Code 狀態列：
// 燈號＋圖示＋文字一起表達（WCAG 1.4.1），狀態改變用 aria-live 念出（WCAG 4.1.3），點一下開設定。
const CYBERBRICK_TOOLBAR_TICK_MS = 1000;
const CYBERBRICK_TOOLBAR_WIFI_ONLINE_MS = 4000;
const CYBERBRICK_TOOLBAR_WIFI_LOST_FAST_MS = 2000;
const CYBERBRICK_TOOLBAR_WIFI_LOST_SLOW_MS = 10000;
const CYBERBRICK_TOOLBAR_LOST_FAST_WINDOW_MS = 60000;
const CYBERBRICK_USB_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="7" r="1" /><circle cx="4" cy="20" r="1" /><path d="M4.7 19.3 19 5" /><path d="m21 3-3 1 2 2Z" /><path d="M9.26 7.68 5 12l2 5" /><path d="m10 14 5 2 3.5-3.5" /><path d="m18 12 1-1 1 1-1 1Z" /></svg>';
const CYBERBRICK_CHECKING_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-15.5 6.2" /><path d="M3 12A9 9 0 0 1 18.5 5.8" /><path d="M18 2v4h-4" /><path d="M6 22v-4h4" /></svg>';
const CYBERBRICK_GEAR_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></svg>';
const CYBERBRICK_UPLOAD_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4" /><path d="m7 9 5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></svg>';
let cyberBrickToolbarTimer = null;
let cyberBrickToolbarLastWifiCheckAt = 0;
let cyberBrickToolbarLastKey = '';
let cyberBrickUploadPercent = null;
const cyberBrickLostSince = new Map();
// 上一次 Wi-Fi 確認是不是幾乎立刻失敗（作業系統直接擋下、沒有真的送出探測）
const cyberBrickWifiRefusedInstantly = new Map();
const CYBERBRICK_WIFI_INSTANT_REFUSAL_MS = 300;

// 上傳實際會走哪條路：插著 CyberBrick 的 USB 就一定用 USB 傳到那塊板子（Host 取第一個偵測到的連接埠），
// 沒插才用 Wi-Fi 傳到 Wi-Fi 上傳目標。畫面要標出「這次會收到的那台」，而不是只標記住的 Wi-Fi 目標
// （Arduino IDE 2、MakeCode 都把目前接著、下一次會收到程式的裝置放在最明顯的位置）。
function getCyberBrickUploadRoute() {
	const ports = cyberBrickUploadSettingsState.usbPorts || [];
	if (ports.length > 0) {
		const port = cyberBrickUploadSettingsState.autoDetectedUsbPort || ports[0]?.path || '';
		const deviceId = (port && cyberBrickUsbDeviceByPort.get(port)) || '';
		const known = (cyberBrickUploadSettingsState.settings.pairedDevices || []).some(device => device.deviceId === deviceId);
		return { via: 'usb', deviceId: known ? deviceId : '' };
	}
	return { via: 'wifi', deviceId: cyberBrickUploadSettingsState.settings.primaryDeviceId || '' };
}

function createCyberBrickTargetTag(text, muted) {
	const tag = document.createElement('span');
	tag.className = muted ? 'cyberbrick-selected-tag is-muted' : 'cyberbrick-selected-tag';
	tag.innerHTML =
		'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m8 12 3 3 5-6" /></svg>';
	const tagText = document.createElement('span');
	tagText.textContent = text;
	tag.appendChild(tagText);
	return tag;
}

function getCyberBrickToolbarStatus() {
	const settings = cyberBrickUploadSettingsState.settings || {};
	const devices = settings.pairedDevices || [];
	let target = devices.find(device => device.deviceId === settings.primaryDeviceId) || null;
	let key;
	if (uploadState.isUploading) {
		key = 'uploading';
	} else if ((cyberBrickUploadSettingsState.usbPorts || []).length > 0) {
		key = 'usb';
		// 插著 USB 時程式送到 USB 那塊板子：提示只寫它的名字（認不出是哪台就不寫），不寫記住的 Wi-Fi 目標
		target = devices.find(device => device.deviceId === getCyberBrickUploadRoute().deviceId) || null;
	} else if (!target) {
		key = 'none';
	} else {
		const live = cyberBrickLiveConnection.get(target.deviceId) || '';
		key = live === 'wifi' ? 'wifi' : live === 'not-found' ? 'lost' : 'checking';
	}
	const name = target ? target.friendlyName || getCyberBrickShortDeviceLabel(target.deviceId) : '';
	return { key, target, name };
}

function getCyberBrickToolbarStatusText(status) {
	switch (status.key) {
		case 'uploading':
			return (
				getCyberBrickMessage('CYBERBRICK_TOOLBAR_UPLOADING', 'Uploading') + (typeof cyberBrickUploadPercent === 'number' ? ` ${cyberBrickUploadPercent}%` : '…')
			);
		case 'usb':
			return getCyberBrickMessage('CYBERBRICK_TOOLBAR_USB', 'USB connected');
		case 'wifi':
			return getCyberBrickMessage('CYBERBRICK_TOOLBAR_WIFI', '{0} · Wi-Fi').replace('{0}', status.name);
		case 'lost':
			return getCyberBrickMessage('CYBERBRICK_TOOLBAR_LOST', '{0} not found').replace('{0}', status.name);
		case 'none':
			return getCyberBrickMessage('CYBERBRICK_TOOLBAR_NONE', 'Set up Wi-Fi upload');
		default:
			return getCyberBrickMessage('CYBERBRICK_TOOLBAR_CHECKING', 'Checking…');
	}
}

function renderCyberBrickToolbarStatus() {
	const button = document.getElementById('cyberbrickUploadSettingsButton');
	const icon = document.getElementById('cyberbrickToolbarStatusIcon');
	const textEl = document.getElementById('cyberbrickToolbarStatusText');
	if (!button || !icon || !textEl) {
		return;
	}
	const status = getCyberBrickToolbarStatus();
	const text = getCyberBrickToolbarStatusText(status);
	for (const key of ['uploading', 'usb', 'wifi', 'lost', 'none', 'checking']) {
		button.classList.toggle(`is-${key}`, key === status.key);
	}
	const iconHtml = {
		uploading: CYBERBRICK_UPLOAD_ICON,
		usb: CYBERBRICK_USB_ICON,
		wifi: CYBERBRICK_WIFI_ICON,
		lost: CYBERBRICK_WIFI_OFF_ICON,
		none: CYBERBRICK_GEAR_ICON,
		checking: CYBERBRICK_CHECKING_ICON,
	}[status.key];
	if (icon.dataset.key !== status.key) {
		icon.innerHTML = iconHtml;
		icon.dataset.key = status.key;
	}
	textEl.textContent = text;
	// 提示：板子名稱、上次所在的 Wi-Fi 與時間，再加上「點一下開啟設定」
	const lines = [text];
	if (status.target) {
		const wifi = cyberBrickUploadSettingsState.wifiStatus?.[status.target.deviceId];
		const wifiLine = wifi ? createCyberBrickWifiLine(wifi, status.key === 'lost' ? 'not-found' : status.key === 'checking' ? 'checking' : '').textContent : '';
		lines.push(status.key === 'usb' ? status.name : `${status.name}${status.target.lastKnownIp ? ` · ${status.target.lastKnownIp}` : ''}`);
		if (wifiLine) {
			lines.push(wifiLine);
		}
	}
	const hint = getCyberBrickMessage('CYBERBRICK_TOOLBAR_OPEN_HINT', 'Click to open CyberBrick upload settings');
	lines.push(hint);
	button.title = lines.join('\n');
	button.setAttribute('aria-label', `${text}. ${hint}`);
	// 只在狀態種類改變時念出來，避免上傳百分比一直打斷螢幕閱讀器
	const liveRegion = document.getElementById('cyberbrickToolbarStatusLive');
	if (liveRegion && cyberBrickToolbarLastKey !== status.key) {
		if (cyberBrickToolbarLastKey) {
			liveRegion.textContent = text;
		}
		cyberBrickToolbarLastKey = status.key;
	}
}

function isCyberBrickToolbarWatchActive() {
	const board = typeof window.getCurrentBoard === 'function' ? window.getCurrentBoard() : window.currentBoard;
	return (
		board === 'cyberbrick' &&
		// 不看 document.hasFocus()：WebView 只有在使用者點進編輯器時才有焦點，焦點在終端機或檔案總管時也要偵測插拔
		document.visibilityState === 'visible' &&
		!document.getElementById('cyberbrickUploadSettingsModal')?.open
	);
}

// 設定對話框關著時的背景確認：只在選 CyberBrick、編輯器分頁看得到時才問；上傳、序列埠監看與設定 Wi-Fi 時暫停。
// USB 每 1 秒列一次連接埠（只讀系統清單，不開序列埠）；Wi-Fi 在線 4 秒一次，找不到時前 1 分鐘每 2 秒、之後每 10 秒；作業系統當場擋下的失敗不算數，2 秒後再問。
// health 只回幾十毫秒的小 JSON，板子端負擔很小（Ray 2026-12-01 要求狀態更即時）。
function tickCyberBrickToolbarStatus(force = false) {
	if (!isCyberBrickToolbarWatchActive()) {
		return;
	}
	renderCyberBrickToolbarStatus();
	if (uploadState.isUploading || monitorState.isRunning || cyberBrickUploadSettingsState.otaProvisioningState.status === 'running') {
		return;
	}
	const requestPending = cyberBrickUsbPortsRequestInFlight && Date.now() - cyberBrickUsbPortsRequestedAt < CYBERBRICK_USB_PORTS_REQUEST_STALE_MS;
	if (!requestPending) {
		requestCyberBrickUsbPorts({ silent: true });
	}
	const status = getCyberBrickToolbarStatus();
	if (!status.target || !status.target.lastKnownIp || status.key === 'usb' || hasPendingCyberBrickWifiCheck(status.target.deviceId)) {
		return;
	}
	const now = Date.now();
	let interval = CYBERBRICK_TOOLBAR_WIFI_ONLINE_MS;
	if (status.key === 'lost') {
		const lostFor = now - (cyberBrickLostSince.get(status.target.deviceId) || now);
		interval = getCyberBrickLostCheckInterval(lostFor, cyberBrickWifiRefusedInstantly.get(status.target.deviceId) === true);
	} else if (status.key === 'checking' && !cyberBrickLiveConnection.has(status.target.deviceId)) {
		interval = 0;
	}
	if (force || now - cyberBrickToolbarLastWifiCheckAt >= interval) {
		cyberBrickToolbarLastWifiCheckAt = now;
		requestCyberBrickWifiStatusCheck(status.target.deviceId, CYBERBRICK_WIFI_RECHECK_DELAYS_MS.length);
		// 目標找不到時也問其他板子，才知道是不是剛好只有一台在線可以自動換過去
		if (status.key === 'lost') {
			for (const device of cyberBrickUploadSettingsState.settings.pairedDevices || []) {
				if (device.deviceId !== status.target.deviceId && device.lastKnownIp && !hasPendingCyberBrickWifiCheck(device.deviceId) && cyberBrickLiveConnection.get(device.deviceId) !== 'usb') {
					requestCyberBrickWifiStatusCheck(device.deviceId, CYBERBRICK_WIFI_RECHECK_DELAYS_MS.length);
				}
			}
		}
	}
}

// 找不到板子時多久再問一次。macOS 問不到某個 IP 的 ARP 之後，接下來 20 秒（net.link.ether.inet.host_down_time）
// 連那個 IP 都會被系統當場擋下、封包根本沒送出去；這種幾毫秒就回來的失敗不算真的問過，2 秒後再試，
// 系統一放行就馬上真的問到。否則慢速模式約 30 秒才真的問一次，板子重連後要等很久（Ray 2026-12-05 回報）。
function getCyberBrickLostCheckInterval(lostForMs, refusedInstantly) {
	if (refusedInstantly || lostForMs < CYBERBRICK_TOOLBAR_LOST_FAST_WINDOW_MS) {
		return CYBERBRICK_TOOLBAR_WIFI_LOST_FAST_MS;
	}
	return CYBERBRICK_TOOLBAR_WIFI_LOST_SLOW_MS;
}

function startCyberBrickToolbarStatusWatch() {
	if (cyberBrickToolbarTimer) {
		return;
	}
	cyberBrickToolbarTimer = setInterval(() => tickCyberBrickToolbarStatus(), CYBERBRICK_TOOLBAR_TICK_MS);
	// 切回這個視窗或分頁時立刻確認一次，不等下一輪
	window.addEventListener('focus', () => tickCyberBrickToolbarStatus(true));
	document.addEventListener('visibilitychange', () => tickCyberBrickToolbarStatus(true));
	renderCyberBrickToolbarStatus();
}

/**
 * USB 開發板（Arduino Uno／Nano／Mega、ESP32、Super Mini）的即時連線狀態（沿用 CyberBrick 狀態膠囊）。
 * 只看系統的 USB 序列埠清單，不開啟序列埠；上傳仍由 PlatformIO 自動偵測。
 * 參考 Arduino IDE 2 的板子與連接埠選擇器、MakeCode 的 WebUSB 配對狀態、VS Code 狀態列項目。
 */
const BOARD_USB_STATUS_BOARDS = new Set(['uno', 'nano', 'mega', 'esp32', 'supermini']);
const BOARD_USB_TICK_MS = 1000;
const BOARD_USB_REQUEST_STALE_MS = 15000;
const boardUsbState = {
	ports: null,
	available: true,
	requestInFlight: false,
	requestedAt: 0,
	uploadPercent: null,
	lastKey: '',
	timer: null,
};

function isBoardUsbStatusBoard(boardId) {
	return BOARD_USB_STATUS_BOARDS.has(boardId);
}

function getCurrentBoardId() {
	return typeof window.getCurrentBoard === 'function' ? window.getCurrentBoard() : window.currentBoard;
}

function updateBoardUsbStatusVisibility(boardId) {
	const container = document.getElementById('boardUsbStatusContainer');
	if (!container) {
		return;
	}
	const visible = isBoardUsbStatusBoard(boardId);
	container.style.display = visible ? 'flex' : 'none';
	applyBoardUsbStatusTarget(boardId);
	if (visible) {
		renderBoardUsbStatus();
		tickBoardUsbStatus(true);
	} else {
		document.getElementById('boardUsbStatusPopover')?.hidePopover?.();
	}
}

/**
 * 膠囊點下去開什麼：ESP32／Super Mini 直接開 Wi-Fi 上傳設定（和 CyberBrick 一樣點一下就到，Ray 2026-12-23），
 * 連接埠資訊搬進設定裡；沒有 Wi-Fi 上傳的板子維持開彈出框看連接埠。
 */
function applyBoardUsbStatusTarget(boardId) {
	const button = document.getElementById('boardUsbStatusButton');
	const popover = document.getElementById('boardUsbStatusPopover');
	const info = document.getElementById('boardUsbInfo');
	const modalSection = document.getElementById('esp32OtaUsbSection');
	if (!button || !popover || !info || !modalSection) {
		return;
	}
	if (isEsp32OtaBoard(boardId)) {
		popover.hidePopover?.();
		button.removeAttribute('popovertarget');
		button.setAttribute('aria-haspopup', 'dialog');
		button.setAttribute('aria-controls', 'esp32OtaModal');
		modalSection.append(info);
	} else {
		button.setAttribute('popovertarget', 'boardUsbStatusPopover');
		button.removeAttribute('aria-haspopup');
		button.setAttribute('aria-controls', 'boardUsbStatusPopover');
		popover.append(info);
	}
}

function getBoardUsbStatusKey() {
	if (uploadState.isUploading) {
		return 'uploading';
	}
	if (!Array.isArray(boardUsbState.ports)) {
		return 'checking';
	}
	// 偵測工具失敗（例如 Singular Core 還在安裝）時不能說「沒接上板子」（spec 082 FR-006）
	if (!boardUsbState.available) {
		return 'unavailable';
	}
	if (boardUsbState.ports.length > 0) {
		return 'usb';
	}
	// 沒插 USB、這個專案的 ESP32 已設定 Wi-Fi 上傳：用 Wi-Fi 確認過在線才寫 Wi-Fi，
	// 問不到時先寫確認中、確定找不到才寫找不到（比照 CyberBrick 工具列膠囊，spec 086）
	if (!getEsp32OtaPrimaryDevice()) {
		return 'none';
	}
	return esp32OtaLive.state === 'wifi' ? 'wifi' : esp32OtaLive.state === 'not-found' ? 'lost' : 'wifi-checking';
}

function getBoardUsbStatusText(key) {
	const ports = boardUsbState.ports || [];
	switch (key) {
		case 'uploading':
			return (
				getCyberBrickMessage('CYBERBRICK_TOOLBAR_UPLOADING', 'Uploading') +
				(typeof boardUsbState.uploadPercent === 'number' ? ` ${boardUsbState.uploadPercent}%` : '…')
			);
		case 'usb':
			return ports.length === 1
				? getCyberBrickMessage('BOARD_USB_STATUS_CONNECTED', 'USB · {0}').replace('{0}', getBoardUsbShortPortName(ports[0].path))
				: getCyberBrickMessage('BOARD_USB_STATUS_MULTIPLE', '{0} USB devices').replace('{0}', String(ports.length));
		case 'wifi':
			return getCyberBrickMessage('ESP32_OTA_STATUS_WIFI', 'Wi-Fi · {0}').replace('{0}', getEsp32OtaPrimaryDevice()?.friendlyName || 'ESP32');
		case 'lost':
			return getCyberBrickMessage('CYBERBRICK_TOOLBAR_LOST', '{0} not found').replace('{0}', getEsp32OtaPrimaryDevice()?.friendlyName || 'ESP32');
		case 'wifi-checking':
			return getCyberBrickMessage('CYBERBRICK_TOOLBAR_CHECKING', 'Checking…');
		case 'none':
			return getCyberBrickMessage('BOARD_USB_STATUS_NONE', 'No board connected');
		case 'unavailable':
			return getCyberBrickMessage('BOARD_USB_STATUS_UNAVAILABLE', "Can't check USB");
		default:
			return getCyberBrickMessage('BOARD_USB_STATUS_CHECKING', 'Checking USB…');
	}
}

// /dev/cu.usbserial-0001 → cu.usbserial-0001，COM5 保持原樣
function getBoardUsbShortPortName(path) {
	const text = String(path || '');
	return text.startsWith('/dev/') ? text.slice(5) : text;
}

/** ESP32 設定過 Wi-Fi 上傳時，上傳按鈕的提示寫出這次走哪條路（和 CyberBrick 上傳按鈕同一套句子）。 */
function updateEsp32OtaUploadButtonTitle() {
	const uploadButton = document.getElementById('uploadButton');
	const device = getEsp32OtaPrimaryDevice();
	if (!uploadButton || !device || uploadState.isUploading) {
		return;
	}
	const baseTitle = getCyberBrickMessage('UPLOAD_BUTTON_TITLE_ARDUINO', 'Compile and Upload');
	const name = device.friendlyName || 'ESP32';
	if ((boardUsbState.ports || []).length > 0) {
		uploadButton.title = getCyberBrickMessage('UPLOAD_BUTTON_TITLE_CYBERBRICK_USB', '{0} (over USB)').replace('{0}', baseTitle);
	} else if (esp32OtaLive.state === 'not-found') {
		uploadButton.title = getCyberBrickMessage('UPLOAD_BUTTON_TITLE_CYBERBRICK_LOST', '{0} (over Wi-Fi to {1}, which cannot be found right now)').replace('{0}', baseTitle).replace('{1}', name);
	} else {
		uploadButton.title = getCyberBrickMessage('UPLOAD_BUTTON_TITLE_CYBERBRICK_TARGET', '{0} (without USB, over Wi-Fi to {1})').replace('{0}', baseTitle).replace('{1}', name);
	}
}

function renderBoardUsbStatus() {
	const button = document.getElementById('boardUsbStatusButton');
	const icon = document.getElementById('boardUsbStatusIcon');
	const textEl = document.getElementById('boardUsbStatusText');
	if (!button || !icon || !textEl) {
		return;
	}
	const key = getBoardUsbStatusKey();
	const text = getBoardUsbStatusText(key);
	for (const k of ['uploading', 'usb', 'none', 'unavailable', 'checking', 'lost']) {
		button.classList.toggle(`is-${k}`, k === key);
	}
	// Wi-Fi 確認中沿用 USB 偵測中的樣式
	button.classList.toggle('is-checking', key === 'checking' || key === 'wifi-checking');
	// Wi-Fi 上傳沿用「已連線」的綠色燈號，圖示改成 Wi-Fi
	button.classList.toggle('is-usb', key === 'usb' || key === 'wifi');
	// unavailable 沿用 none 的空心燈號樣式
	button.classList.toggle('is-none', key === 'none' || key === 'unavailable');
	if (icon.dataset.key !== key) {
		// 圖示是本檔的固定 SVG 常數，不含外部輸入
		icon.innerHTML = {
			uploading: CYBERBRICK_UPLOAD_ICON,
			usb: CYBERBRICK_USB_ICON,
			wifi: CYBERBRICK_WIFI_ICON,
			none: CYBERBRICK_USB_ICON,
			unavailable: CYBERBRICK_USB_ICON,
			checking: CYBERBRICK_CHECKING_ICON,
			'wifi-checking': CYBERBRICK_CHECKING_ICON,
			lost: CYBERBRICK_WIFI_OFF_ICON,
		}[key];
		icon.dataset.key = key;
	}
	textEl.textContent = text;
	updateEsp32OtaUploadButtonTitle();
	const hint = isEsp32OtaBoard(getCurrentBoardId())
		? getCyberBrickMessage('ESP32_OTA_STATUS_OPEN_HINT', 'Click to open Wi-Fi upload settings')
		: getCyberBrickMessage('BOARD_USB_STATUS_OPEN_HINT', 'Click to see the detected USB ports');
	const lines = [text, ...(boardUsbState.ports || []).map(port => (port.chip ? `${port.path} · ${port.chip}` : port.path)), hint];
	button.title = lines.join('\n');
	button.setAttribute('aria-label', `${text}. ${hint}`);
	const liveRegion = document.getElementById('boardUsbStatusLive');
	if (liveRegion && boardUsbState.lastKey !== key) {
		if (boardUsbState.lastKey && key !== 'checking' && key !== 'wifi-checking') {
			liveRegion.textContent = text;
		}
		boardUsbState.lastKey = key;
	}
	renderBoardUsbPopover();
}

function renderBoardUsbPopover() {
	const title = document.getElementById('boardUsbPopoverTitle');
	const list = document.getElementById('boardUsbPortList');
	const empty = document.getElementById('boardUsbPopoverEmpty');
	const note = document.getElementById('boardUsbPopoverNote');
	if (!title || !list || !empty || !note) {
		return;
	}
	title.textContent = getCyberBrickMessage('BOARD_USB_POPOVER_TITLE', 'USB connection');
	const ports = boardUsbState.ports || [];
	list.replaceChildren(
		...ports.map(port => {
			const item = document.createElement('li');
			const dot = document.createElement('span');
			dot.className = 'cyberbrick-status-chip-dot';
			dot.style.setProperty('--cyberbrick-chip-dot', 'var(--ui-success)');
			dot.setAttribute('aria-hidden', 'true');
			const path = document.createElement('span');
			path.className = 'board-usb-port-path';
			path.textContent = port.path;
			item.append(dot, path);
			if (port.chip) {
				const chip = document.createElement('span');
				chip.className = 'board-usb-port-chip';
				chip.textContent = port.chip;
				item.append(chip);
			}
			return item;
		})
	);
	const unavailable = Array.isArray(boardUsbState.ports) && !boardUsbState.available;
	list.hidden = ports.length === 0;
	// 沒插 USB 但上傳會走 Wi-Fi 時，不列「找不到 USB」的排除步驟（spec 086）
	const viaWifi = ports.length === 0 && Boolean(getEsp32OtaPrimaryDevice());
	empty.hidden = ports.length > 0 || !Array.isArray(boardUsbState.ports) || unavailable || viaWifi;
	note.hidden = false;
	document.getElementById('boardUsbEmptyLead').textContent = getCyberBrickMessage('BOARD_USB_EMPTY_LEAD', 'No USB board found. Try these:');
	document.getElementById('boardUsbTipCable').textContent = getCyberBrickMessage('BOARD_USB_TIP_CABLE', 'Use a USB cable that carries data, not a charge-only cable.');
	document.getElementById('boardUsbTipDriver').textContent = getCyberBrickMessage('BOARD_USB_TIP_DRIVER', 'Boards with a CH340 or CP210x chip may need a driver on Windows.');
	document.getElementById('boardUsbTipReplug').textContent = getCyberBrickMessage('BOARD_USB_TIP_REPLUG', 'Unplug the board and plug it into another USB port.');
	note.textContent = viaWifi
		? getCyberBrickMessage('ESP32_OTA_POPOVER_NO_USB', 'No USB board connected.')
		: unavailable
		? getCyberBrickMessage('BOARD_USB_UNAVAILABLE_NOTE', "USB status shows up once the build tools are ready. Upload still works as usual.")
		: ports.length > 1
			? getCyberBrickMessage('BOARD_USB_MULTIPLE_NOTE', 'More than one USB device is connected. Upload uses the first board PlatformIO finds, so unplug the others if it picks the wrong one.')
			: getCyberBrickMessage('BOARD_USB_POPOVER_NOTE', 'Upload finds the board automatically. Only the port list is read; the board is not touched.');
}

function handleBoardUsbPortsResult(message) {
	boardUsbState.requestInFlight = false;
	const ports = message?.payload?.ports;
	if (message?.success && Array.isArray(ports)) {
		const before = JSON.stringify([boardUsbState.available, boardUsbState.ports]);
		boardUsbState.available = message.payload.available !== false;
		boardUsbState.ports = ports.filter(port => port && typeof port.path === 'string');
		if (before === JSON.stringify([boardUsbState.available, boardUsbState.ports])) {
			return;
		}
	}
	renderBoardUsbStatus();
}

// 選了 USB 板子、編輯器分頁看得到時每秒問一次；上傳與序列埠監看時暫停（連接埠被占用，清單也不會變）
function tickBoardUsbStatus(force = false) {
	if (!isBoardUsbStatusBoard(getCurrentBoardId()) || document.visibilityState !== 'visible') {
		return;
	}
	if (!uploadState.isUploading) {
		boardUsbState.uploadPercent = null;
	}
	// 每次都重畫：切換語言或上傳結束後文字馬上更新（只改 textContent，成本很小）
	renderBoardUsbStatus();
	if (uploadState.isUploading || monitorState.isRunning) {
		return;
	}
	const pending = boardUsbState.requestInFlight && Date.now() - boardUsbState.requestedAt < BOARD_USB_REQUEST_STALE_MS;
	tickEsp32OtaWifiCheck(force);
	if (pending && !force) {
		return;
	}
	boardUsbState.requestInFlight = true;
	boardUsbState.requestedAt = Date.now();
	vscode.postMessage({ command: 'boardUsbPortsRequest', requestId: `board-usb-${boardUsbState.requestedAt}`, payload: { quick: !force } });
}

// ESP32 Wi-Fi 上傳的在線確認（比照 CyberBrick 工具列膠囊）：沒插 USB、已設定 Wi-Fi 上傳時，
// 在線每 4 秒、找不到時前 1 分鐘每 2 秒、之後每 10 秒問一次板子的 health（區網內幾十毫秒的小 JSON）。
// 第一次問不到先顯示確認中，0.5、1.5 秒後再問，都失敗才說找不到；作業系統當場擋下的失敗不算，2 秒後再問。
// 找不到超過 20 秒時請擴充功能在區網找一次（板子換了 IP），每段找不到只找一次，不會一直掃網路。
const ESP32_OTA_REDISCOVER_AFTER_MS = 20000;
const esp32OtaLive = {
	state: '', // '' | 'checking' | 'wifi' | 'not-found'
	deviceId: '',
	lostSince: 0,
	lastCheckAt: 0,
	pending: null, // { requestId, requestedAt, attempt }
	recheckTimer: null,
	refusedInstantly: false,
	rediscovered: false,
	holdUntil: 0,
	wifi: null, // 最近一次健康檢查回報的 { ssid, rssi }
};

function resetEsp32OtaLive(deviceId = '') {
	clearTimeout(esp32OtaLive.recheckTimer);
	Object.assign(esp32OtaLive, { state: '', deviceId, lostSince: 0, lastCheckAt: 0, pending: null, recheckTimer: null, refusedInstantly: false, rediscovered: false, holdUntil: 0, wifi: null });
}

function setEsp32OtaLiveState(state) {
	if (state === 'not-found' && esp32OtaLive.state !== 'not-found') {
		esp32OtaLive.lostSince = Date.now();
		esp32OtaLive.rediscovered = false;
	}
	// 找回板子時重新讀設定：在區網重新找到時 IP 可能變了，卡片要顯示新的 IP
	const refound = state === 'wifi' && esp32OtaLive.state === 'not-found';
	esp32OtaLive.state = state;
	if (refound) {
		requestEsp32OtaState();
	}
	renderBoardUsbStatus();
	if (document.getElementById('esp32OtaModal')?.open) {
		renderEsp32OtaModal();
	}
}

function requestEsp32OtaWifiCheck(attempt) {
	const rediscover = esp32OtaLive.state === 'not-found' && !esp32OtaLive.rediscovered && Date.now() - esp32OtaLive.lostSince >= ESP32_OTA_REDISCOVER_AFTER_MS;
	if (rediscover) {
		esp32OtaLive.rediscovered = true;
	}
	const requestId = `esp32-ota-wifi-${++esp32OtaState.requestSeq}`;
	esp32OtaLive.pending = { requestId, requestedAt: Date.now(), attempt };
	esp32OtaLive.lastCheckAt = Date.now();
	vscode.postMessage({ command: 'esp32OtaWifiCheckRequest', requestId, payload: { board: getCurrentBoardId(), rediscover } });
}

function tickEsp32OtaWifiCheck(force = false) {
	const device = getEsp32OtaPrimaryDevice();
	const usbPlugged = (boardUsbState.ports || []).length > 0;
	if (!device || usbPlugged || !boardUsbState.available) {
		// 插著 USB 時上傳走 USB；拔掉後重新確認，不沿用插上前的結果
		if (esp32OtaLive.state || esp32OtaLive.pending) {
			resetEsp32OtaLive(device?.deviceId || '');
		}
		return;
	}
	if (esp32OtaLive.deviceId !== device.deviceId) {
		resetEsp32OtaLive(device.deviceId);
	}
	// 設定或掃描 Wi-Fi 時板子在跑設定程式，不要打擾；Wi-Fi 上傳後板子重新開機時由背景確認回報，不另外問
	if (esp32OtaState.busy || esp32OtaLive.recheckTimer || Date.now() < esp32OtaLive.holdUntil) {
		return;
	}
	const now = Date.now();
	if (esp32OtaLive.pending && now - esp32OtaLive.pending.requestedAt < CYBERBRICK_WIFI_CHECK_STALE_MS) {
		return;
	}
	esp32OtaLive.pending = null;
	let interval = CYBERBRICK_TOOLBAR_WIFI_ONLINE_MS;
	if (esp32OtaLive.state === 'not-found') {
		interval = getCyberBrickLostCheckInterval(now - esp32OtaLive.lostSince, esp32OtaLive.refusedInstantly);
	} else if (!esp32OtaLive.state) {
		interval = 0;
	}
	if (force || now - esp32OtaLive.lastCheckAt >= interval) {
		requestEsp32OtaWifiCheck(CYBERBRICK_WIFI_RECHECK_DELAYS_MS.length);
	}
}

function handleEsp32OtaWifiCheckResult(message) {
	const pending = esp32OtaLive.pending;
	if (!pending || pending.requestId !== message.requestId) {
		return;
	}
	esp32OtaLive.pending = null;
	if (message.payload?.skipped || (boardUsbState.ports || []).length > 0) {
		return;
	}
	const reachable = message.success && message.payload?.reachable === true;
	esp32OtaLive.refusedInstantly = isCyberBrickWifiInstantRefusal(reachable, pending.requestedAt, Date.now());
	if (reachable) {
		// 健康檢查帶回目前連的 Wi-Fi 與訊號，裝置卡和 CyberBrick 一樣顯示
		if (typeof message.payload?.ssid === 'string') {
			esp32OtaLive.wifi = { ssid: message.payload.ssid, rssi: message.payload.rssi };
		}
		setEsp32OtaLiveState('wifi');
		return;
	}
	const scheduleRecheck = attempt => {
		const delay = CYBERBRICK_WIFI_RECHECK_DELAYS_MS[attempt];
		if (delay === undefined) {
			return false;
		}
		esp32OtaLive.recheckTimer = setTimeout(() => {
			esp32OtaLive.recheckTimer = null;
			if (getEsp32OtaPrimaryDevice() && !(boardUsbState.ports || []).length) {
				requestEsp32OtaWifiCheck(attempt);
			}
		}, delay);
		return true;
	};
	const previous = esp32OtaLive.state;
	if ((previous === '' || previous === 'wifi') && scheduleRecheck(0)) {
		setEsp32OtaLiveState('checking');
		return;
	}
	if (previous === 'checking' && scheduleRecheck(pending.attempt + 1)) {
		return;
	}
	setEsp32OtaLiveState('not-found');
}

function startBoardUsbStatusWatch() {
	if (boardUsbState.timer) {
		return;
	}
	boardUsbState.timer = setInterval(() => tickBoardUsbStatus(), BOARD_USB_TICK_MS);
	window.addEventListener('focus', () => tickBoardUsbStatus());
	document.addEventListener('visibilitychange', () => tickBoardUsbStatus());
	document.getElementById('boardUsbStatusPopover')?.addEventListener('toggle', event => {
		if (event.newState === 'open') {
			renderBoardUsbPopover();
		}
	});
	renderBoardUsbStatus();
}

// ---- ESP32 Wi-Fi 上傳（spec 086） ----
// 參考 Arduino IDE 2 的網路連接埠、ESPHome 的裝置頁（名稱、IP、Wi-Fi 一起寫出）與 VS Code 的設定對話框：
// 第一次用 USB 設定，之後沒插 USB 時上傳自動走 Wi-Fi；密碼與 token 只留在 Extension Host 與板子上。
const ESP32_OTA_BOARDS = new Set(['esp32', 'supermini']);
const ESP32_OTA_SETUP_STEPS = ['usb-selected', 'setup-flashed', 'identity-read', 'wifi-configured', 'program-restored', 'wifi-verified'];
const ESP32_OTA_CLEAR_STEPS = ['setup-flashed', 'identity-read', 'board-cleared', 'program-restored'];
const ESP32_OTA_SCAN_STEPS = ['setup-flashed', 'wifi-scanned'];
const esp32OtaState = {
	panel: null,
	busy: null, // 'setup' | 'clear'
	steps: [],
	startedAt: 0,
	elapsedTimer: null,
	requestSeq: 0,
	lastResult: null, // { kind: 'success' | 'error', text }
	opener: null,
	// 專注畫面（spec 087）：null＝清單；'new'＝新增板子；deviceId＝幫這塊板子新增 Wi-Fi
	addTarget: null,
	replaceSsid: '', // 存滿 5 個時選要取代的網路
	switchTo: null, // 正在改連哪個已記住的 Wi-Fi：{ deviceId, ssid }
	// 這台電腦還沒列出的板子回報「已存滿」時，板子上的網路名稱（只有名稱），讓人選要取代哪一個
	fullBoardNets: null,
	advancedOpen: false,
	done: null, // 設定完成畫面 { deviceId, ssid }
	// 掃描 Wi-Fi（比照 CyberBrick）：ESP32 要先燒設定程式才能掃，掃完留在板上給設定沿用
	scan: { networks: null, port: null, usedSetupFirmware: false, status: '', selected: null },
};

function isEsp32OtaBoard(boardId) {
	return ESP32_OTA_BOARDS.has(boardId);
}

function getEsp32OtaPrimaryDevice() {
	const panel = esp32OtaState.panel;
	if (!panel || !isEsp32OtaBoard(getCurrentBoardId()) || panel.board !== getCurrentBoardId()) {
		return null;
	}
	return (panel.devices || []).find(device => device.deviceId === panel.primaryDeviceId && device.hasToken) || null;
}

function requestEsp32OtaState(boardId = getCurrentBoardId()) {
	if (!isEsp32OtaBoard(boardId)) {
		esp32OtaState.panel = null;
		return;
	}
	vscode.postMessage({ command: 'esp32OtaStateRequest', requestId: `esp32-ota-${++esp32OtaState.requestSeq}`, payload: { board: boardId } });
}

function getEsp32OtaErrorText(code) {
	const map = {
		offline: ['ESP32_OTA_ERROR_OFFLINE', 'The board was not found on Wi-Fi. Check it is on and on the same Wi-Fi as this computer, or plug in USB and upload once. A program that uses RC on another channel pauses Wi-Fi upload.'],
		auth: ['ESP32_OTA_ERROR_AUTH', 'The board did not accept this computer. Set up Wi-Fi upload again over USB.'],
		'device-mismatch': ['ESP32_OTA_ERROR_DEVICE', 'Another board answered at that address, so nothing was sent.'],
		protocol: ['ESP32_OTA_ERROR_PROTOCOL', 'The board runs an older Wi-Fi upload. Upload once over USB to update it.'],
		sha256: ['ESP32_OTA_ERROR_SHA', 'The program arrived damaged. The board kept its old program; try again.'],
		'firmware-too-large': ['ESP32_OTA_ERROR_TOO_LARGE', 'The program is too large for Wi-Fi upload. Use USB or make the program smaller.'],
		timeout: ['ESP32_OTA_ERROR_TIMEOUT', 'The new program did not start, so the board went back to the old one. Check the program, or upload over USB to see its messages.'],
		'usb-device-mismatch': ['ESP32_OTA_ERROR_USB_DEVICE', 'The board on USB is not the one set up here, so nothing was changed.'],
		'wifi-full': ['KNOWN_WIFI_ERROR_FULL', 'The board already remembers 5 Wi-Fi networks. Choose one to replace, then try again.'],
		'wifi-not-remembered': ['KNOWN_WIFI_ERROR_NOT_REMEMBERED', 'The board no longer remembers this Wi-Fi. Use Add Wi-Fi to add it again.'],
		wifi: ['ESP32_OTA_ERROR_WIFI', 'Check the Wi-Fi name and password. The password needs 8 to 63 characters, or leave it empty for an open network.'],
		serial: ['ESP32_OTA_ERROR_SERIAL', 'Could not talk to the board over USB. Check the cable and port, close the serial monitor, and try again.'],
	};
	const entry = map[code] || ['ESP32_OTA_ERROR_GENERIC', 'Wi-Fi upload did not finish. Try again, or use USB.'];
	return getCyberBrickMessage(entry[0], entry[1]);
}

function openEsp32OtaModal(opener) {
	const modal = document.getElementById('esp32OtaModal');
	if (!modal) {
		return;
	}
	esp32OtaState.opener = opener || document.activeElement;
	esp32OtaState.lastResult = null;
	esp32OtaState.done = null;
	esp32OtaState.addTarget = null;
	esp32OtaState.replaceSsid = '';
	esp32OtaState.advancedOpen = false;
	esp32OtaState.scan = { networks: null, port: null, usedSetupFirmware: false, status: '', selected: null };
	document.getElementById('esp32OtaSsidInput').value = '';
	renderEsp32OtaModal();
	modal.showModal();
	requestEsp32OtaState();
	tickBoardUsbStatus(true);
	const focusTarget = getEsp32OtaPrimaryDevice()
		? document.querySelector('#esp32OtaPairedCard [data-known-wifi-key]') || document.getElementById('esp32OtaAddBoardButton')
		: document.getElementById('esp32OtaScanButton');
	focusTarget?.focus();
}

function closeEsp32OtaModal() {
	const modal = document.getElementById('esp32OtaModal');
	// USB 作業進行中不關閉（關掉也不會中斷，只會看不到進度，掃描後也來不及把程式燒回去）
	if (!modal?.open || esp32OtaState.busy) {
		return;
	}
	modal.close();
}

function renderEsp32OtaPortOptions() {
	const select = document.getElementById('esp32OtaPortSelect');
	if (!select) {
		return;
	}
	const ports = boardUsbState.ports || [];
	const previous = select.value;
	if (ports.length === 0) {
		const option = document.createElement('option');
		option.value = '';
		option.textContent = getCyberBrickMessage('ESP32_OTA_NO_PORT', 'Plug the board in with a USB cable');
		select.replaceChildren(option);
		return;
	}
	select.replaceChildren(
		...ports.map(port => {
			const option = document.createElement('option');
			option.value = port.path;
			option.textContent = port.chip ? `${port.path} · ${port.chip}` : port.path;
			return option;
		})
	);
	if (ports.some(port => port.path === previous)) {
		select.value = previous;
	}
}

function renderEsp32OtaModal() {
	const modal = document.getElementById('esp32OtaModal');
	if (!modal) {
		return;
	}
	const boardId = getCurrentBoardId();
	const boardName = boardId === 'supermini' ? 'Super Mini' : 'ESP32';
	const device = getEsp32OtaPrimaryDevice();
	const busy = Boolean(esp32OtaState.busy);
	document.getElementById('esp32OtaTitle').textContent = getCyberBrickMessage('ESP32_OTA_TITLE', '{0} Wi-Fi upload').replace('{0}', boardName);
	const close = document.getElementById('esp32OtaClose');
	close.setAttribute('aria-label', getCyberBrickMessage('ESP32_OTA_CLOSE', 'Close'));
	close.title = close.getAttribute('aria-label');
	document.getElementById('esp32OtaIntro').textContent = getCyberBrickMessage(
		'ESP32_OTA_INTRO',
		'Set it up once over USB. After that, when no USB cable is plugged in, Upload sends the program over Wi-Fi to this board.'
	);

	// 已設定的板子：沿用 CyberBrick「我的 CyberBrick」裝置卡（名稱、id／IP、Wi-Fi、狀態徽章、USB 提示）
	// 新增 Wi-Fi／新增板子是專注畫面（spec 087）：清單與進階設定先收起，只留返回連結與表單。
	const target = device ? esp32OtaState.addTarget : null;
	const targetDevice = target && target !== 'new' ? (esp32OtaState.panel?.devices || []).find(item => item.deviceId === target) || null : null;
	if (target && target !== 'new' && !targetDevice) {
		esp32OtaState.addTarget = null;
	}
	const focusMode = Boolean(device && (targetDevice || target === 'new'));
	modal.querySelector('.modal-body')?.classList.toggle('is-esp32-ota-focus', focusMode);
	const pairedSection = document.getElementById('esp32OtaPairedSection');
	pairedSection.classList.toggle('hidden', !device || focusMode);
	// 新增畫面有自己的 USB 提示，連接埠資訊只在清單和第一次設定時顯示
	document.getElementById('esp32OtaUsbSection').classList.toggle('hidden', focusMode || Boolean(esp32OtaState.done));
	document.getElementById('esp32OtaPairedTitle').textContent = getCyberBrickMessage('ESP32_OTA_PAIRED_TITLE', 'Board on Wi-Fi');
	document.getElementById('esp32OtaAddBoardLabel').textContent = getCyberBrickMessage('ESP32_OTA_ADD_BOARD', 'Set up another board');
	document.getElementById('esp32OtaAddBoardButton').disabled = busy;
	// 這個專案設定過的同型板子都列出來（比照「我的 CyberBrick」）：目前目標在最上面，其他可切換或移除
	const list = document.getElementById('esp32OtaPairedCard');
	const knownFocus = captureKnownWifiFocus(list);
	list.replaceChildren();
	if (device && !focusMode) {
		for (const item of getEsp32OtaPairedDevices()) {
			list.appendChild(createEsp32OtaDeviceCard(item, item.deviceId === device.deviceId));
		}
		restoreKnownWifiFocus(list, knownFocus);
	}

	// 表單：沒設定過就直接顯示；設定過只在專注畫面顯示（原本的「更換 Wi-Fi」揭露區拿掉，spec 087 FR-009）
	const formSection = document.getElementById('esp32OtaFormSection');
	formSection.classList.toggle('hidden', Boolean(device) && !focusMode);
	formSection.classList.add('is-open');
	document.getElementById('esp32OtaFormBody').classList.remove('hidden');
	const formBack = document.getElementById('esp32OtaFormBack');
	formBack.hidden = !focusMode;
	formBack.disabled = busy;
	document.getElementById('esp32OtaFormBackLabel').textContent = getCyberBrickMessage('ESP32_OTA_PAIRED_TITLE', 'Board on Wi-Fi');
	const formTitle = document.getElementById('esp32OtaFormTitle');
	formTitle.textContent = targetDevice
		? getCyberBrickMessage('KNOWN_WIFI_ADD_TITLE', 'Add Wi-Fi to {0}').replace('{0}', targetDevice.friendlyName)
		: target === 'new'
			? getCyberBrickMessage('ESP32_OTA_ADD_BOARD_TITLE', 'Set up another board over USB')
			: getCyberBrickMessage('ESP32_OTA_FORM_TITLE', 'Set up over USB');
	renderEsp32OtaAddWifiExtras(targetDevice || getEsp32OtaUnlistedFullBoard(boardName));

	// 進階設定：移除 Wi-Fi 上傳（比照 CyberBrick 的「進階設定」）
	document.getElementById('esp32OtaAdvancedSection').classList.toggle('hidden', !device || focusMode);
	const advancedOpen = Boolean(device && esp32OtaState.advancedOpen);
	document.getElementById('esp32OtaAdvancedSection').classList.toggle('is-open', advancedOpen);
	document.getElementById('esp32OtaAdvancedToggle').setAttribute('aria-expanded', String(advancedOpen));
	document.getElementById('esp32OtaAdvancedBody').classList.toggle('hidden', !advancedOpen);
	document.getElementById('esp32OtaAdvancedTitle').textContent = getCyberBrickMessage('CYBERBRICK_OTA_CLEANUP_TITLE', 'Advanced Settings');
	document.getElementById('esp32OtaClearDescription').textContent = getCyberBrickMessage(
		'ESP32_OTA_CLEAR_DESCRIPTION',
		'Erase the Wi-Fi name and password from the board and from this computer, and go back to USB-only upload.'
	);
	const clearButton = document.getElementById('esp32OtaClearButton');
	clearButton.textContent = getCyberBrickMessage('ESP32_OTA_CLEAR', 'Remove Wi-Fi upload…');
	clearButton.disabled = busy;

	renderEsp32OtaDone();
	document.getElementById('esp32OtaPortLabel').textContent = getCyberBrickMessage('ESP32_OTA_PORT', 'USB port');
	document.getElementById('esp32OtaSsidLabel').textContent = getCyberBrickMessage('ESP32_OTA_SSID', 'Wi-Fi name');
	document.getElementById('esp32OtaPasswordLabel').textContent = getCyberBrickMessage('ESP32_OTA_PASSWORD', 'Wi-Fi password');
	const toggle = document.getElementById('esp32OtaPasswordToggle');
	const passwordInput = document.getElementById('esp32OtaPasswordInput');
	const showing = passwordInput.type === 'text';
	const toggleLabel = showing
		? getCyberBrickMessage('ESP32_OTA_PASSWORD_HIDE', 'Hide Wi-Fi password')
		: getCyberBrickMessage('ESP32_OTA_PASSWORD_SHOW', 'Show Wi-Fi password');
	toggle.setAttribute('aria-label', toggleLabel);
	toggle.title = toggleLabel;
	document.getElementById('esp32OtaPrivacy').textContent = getCyberBrickMessage(
		'ESP32_OTA_PRIVACY',
		'The board restarts a few times and your program is uploaded again at the end. The password is kept only on this computer and on the board.'
	);
	renderEsp32OtaSsidOptions(device);
	const scanButton = document.getElementById('esp32OtaScanButton');
	const scanLabel = esp32OtaState.scan.networks
		? getCyberBrickMessage('ESP32_OTA_SCAN_AGAIN', 'Scan again')
		: getCyberBrickMessage('ESP32_OTA_SCAN', 'Scan Wi-Fi');
	scanButton.setAttribute('aria-label', scanLabel);
	scanButton.setAttribute('aria-busy', String(busy === 'scan'));
	const refreshButton = document.getElementById('esp32OtaRefreshPorts');
	const refreshLabel = getCyberBrickMessage('CYBERBRICK_USB_PORT_REFRESH', 'Refresh');
	refreshButton.setAttribute('aria-label', refreshLabel);
	refreshButton.title = refreshLabel;
	refreshButton.disabled = busy;
	// 還沒掃描時，在選單下方說明重新整理鈕會做什麼（只有圖示的按鈕要有文字說明，WCAG 2.2 SC 3.3.2）
	document.getElementById('esp32OtaScanStatus').textContent =
		esp32OtaState.busy === 'scan'
			? ''
			: esp32OtaState.scan.status || getCyberBrickMessage('ESP32_OTA_SCAN_HINT', 'Loads the Wi-Fi setup program on the board to list nearby Wi-Fi. Your program goes back on the board when you finish or close.');
	renderEsp32OtaPortOptions();
	const hasPort = (boardUsbState.ports || []).length > 0;
	const setupButton = document.getElementById('esp32OtaSetupButton');
	const replacing = Boolean(targetDevice && esp32OtaNeedsReplace(targetDevice));
	setupButton.textContent = targetDevice
		? replacing
			? getCyberBrickMessage('KNOWN_WIFI_REPLACE_AND_ADD', 'Replace and add')
			: getCyberBrickMessage('KNOWN_WIFI_ADD', 'Add Wi-Fi')
		: getCyberBrickMessage('ESP32_OTA_SETUP', 'Set up over USB');
	setupButton.disabled = busy || !hasPort || (replacing && !esp32OtaState.replaceSsid);
	setupButton.title = !hasPort ? getCyberBrickMessage('ESP32_OTA_NO_PORT', 'Plug the board in with a USB cable') : '';
	scanButton.disabled = busy || !hasPort;
	scanButton.title = !hasPort ? getCyberBrickMessage('ESP32_OTA_NO_PORT', 'Plug the board in with a USB cable') : scanLabel;
	for (const id of ['esp32OtaPortSelect', 'esp32OtaSsidSelect', 'esp32OtaSsidInput', 'esp32OtaPasswordInput', 'esp32OtaPasswordToggle']) {
		document.getElementById(id).disabled = busy;
	}

	const errorEl = document.getElementById('esp32OtaError');
	errorEl.hidden = esp32OtaState.lastResult?.kind !== 'error';
	errorEl.textContent = esp32OtaState.lastResult?.kind === 'error' ? esp32OtaState.lastResult.text : '';
	renderEsp32OtaProgress();
}

/** 這個專案設定過、可以用 Wi-Fi 上傳的同型板子，目前目標排第一。 */
function getEsp32OtaPairedDevices() {
	const primary = getEsp32OtaPrimaryDevice();
	if (!primary) {
		return [];
	}
	const others = (esp32OtaState.panel?.devices || []).filter(item => item.deviceId !== primary.deviceId && item.board === primary.board && item.hasToken);
	return [primary, ...others];
}

function createEsp32OtaDeviceCard(device, isPrimary = true) {
	const card = document.createElement('div');
	card.className = isPrimary ? 'cyberbrick-paired-device-card primary' : 'cyberbrick-paired-device-card';
	if (isPrimary) {
		card.setAttribute('aria-current', 'true');
	}
	const body = document.createElement('div');
	const titleRow = document.createElement('div');
	titleRow.className = 'cyberbrick-paired-device-title-row';
	const title = document.createElement('div');
	title.className = 'cyberbrick-paired-device-title';
	title.textContent = device.friendlyName;
	titleRow.appendChild(title);
	const meta = document.createElement('div');
	meta.className = 'cyberbrick-paired-device-meta';
	meta.textContent = `${getCyberBrickShortDeviceLabel(device.deviceId)} · ${device.lastKnownIp || getCyberBrickMessage('CYBERBRICK_DEVICE_IP_UNKNOWN', 'IP not known')}`;
	const wifi = document.createElement('div');
	wifi.className = 'cyberbrick-paired-device-wifi';
	const icon = document.createElement('span');
	icon.innerHTML = CYBERBRICK_WIFI_ICON;
	const wifiText = document.createElement('span');
	const wifiParts = [];
	const liveWifi = esp32OtaLive.state === 'wifi' && esp32OtaLive.deviceId === device.deviceId ? esp32OtaLive.wifi : null;
	const ssid = liveWifi?.ssid || device.ssid;
	if (ssid) {
		const signal = liveWifi ? getCyberBrickWifiSignalText(liveWifi.rssi) : '';
		wifiParts.push(getCyberBrickMessage('ESP32_OTA_DEVICE_WIFI', 'Wi-Fi: {0}').replace('{0}', ssid) + (signal ? ` · ${signal}` : ''));
	}
	// 現在找不到時，Wi-Fi 那行只是「上次看到」，變灰（比照 CyberBrick 卡片）
	wifi.classList.toggle('is-unknown', isPrimary && esp32OtaLive.state === 'not-found');
	wifiText.textContent = wifiParts.join(' · ');
	wifi.append(icon, wifiText);
	// 已記住的 Wi-Fi 清單＋新增 Wi-Fi（spec 087）：橫跨整張卡片，放在按鈕下方
	const knownWifi = createKnownWifiDisclosure({
		key: `esp32:${device.deviceId}`,
		ssids: device.knownNetworks?.ssids,
		currentSsid: ssid,
		live: Boolean(liveWifi),
		checkedAt: device.knownNetworks?.checkedAt,
		onAdd: () => startEsp32OtaAddWifi(device.deviceId),
		onUse: name => switchEsp32OtaWifi(device.deviceId, name),
		useReady: (boardUsbState.ports || []).length > 0,
		deviceName: device.friendlyName,
		addDisabled: Boolean(esp32OtaState.busy),
	});
	if (!isPrimary) {
		body.append(titleRow, meta, wifi);
		card.append(body, createEsp32OtaDeviceActions(device, false), knownWifi);
		return card;
	}
	const tags = document.createElement('div');
	tags.className = 'cyberbrick-paired-device-tags';
	tags.appendChild(createCyberBrickTargetTag(getCyberBrickMessage('CYBERBRICK_SELECTED_TARGET', 'Wi-Fi upload target'), (boardUsbState.ports || []).length > 0));
	const status = document.createElement('span');
	status.className = 'cyberbrick-status-badge';
	// 和 CyberBrick 卡片一樣顯示即時連線：USB 接著／Wi-Fi 在線／確認中／找不到
	const usbPlugged = (boardUsbState.ports || []).length > 0;
	const live = usbPlugged ? 'usb' : esp32OtaLive.state || 'checking';
	const liveEntry = CYBERBRICK_LIVE_MESSAGE_KEYS[live];
	status.classList.add('is-live', `is-live-${live}`);
	status.classList.toggle('warning', live === 'not-found');
	status.textContent = getCyberBrickMessage(liveEntry[0], liveEntry[1]);
	body.append(titleRow, tags, meta, wifi, status);
	// 插著 USB 時這次上傳走 USB（和 CyberBrick 卡片的 USB 提示同一句意思）
	if ((boardUsbState.ports || []).length > 0) {
		const hint = document.createElement('div');
		hint.className = 'cyberbrick-paired-device-hint';
		hint.textContent = getCyberBrickMessage('ESP32_OTA_USB_HINT', 'While the board is plugged in by USB, uploads go over USB. Unplug it to upload over Wi-Fi.');
		body.appendChild(hint);
	}
	card.append(body, createEsp32OtaDeviceActions(device, true), knownWifi);
	return card;
}

/** 卡片上的「＋ 新增 Wi-Fi」：切到綁定這塊板子的新增畫面（spec 087）。 */
function startEsp32OtaAddWifi(deviceId) {
	if (esp32OtaState.busy) {
		return;
	}
	esp32OtaState.addTarget = deviceId;
	esp32OtaState.replaceSsid = '';
	esp32OtaState.fullBoardNets = null;
	esp32OtaState.lastResult = null;
	esp32OtaState.scan.selected = null;
	renderEsp32OtaModal();
	document.getElementById('esp32OtaFormTitle')?.focus();
}

function leaveEsp32OtaAddWifi() {
	if (esp32OtaState.busy) {
		return;
	}
	const previous = esp32OtaState.addTarget;
	esp32OtaState.addTarget = null;
	esp32OtaState.replaceSsid = '';
	esp32OtaState.fullBoardNets = null;
	esp32OtaState.lastResult = null;
	renderEsp32OtaModal();
	const back = previous && previous !== 'new'
		? [...document.querySelectorAll('#esp32OtaPairedCard [data-known-wifi-key]')].find(el => el.dataset.knownWifiKey === `esp32:${previous}`)
		: document.getElementById('esp32OtaAddBoardButton');
	(back || document.getElementById('esp32OtaClose'))?.focus();
}

/** 這塊板子已存滿、而且新網路不是已記住的其中一個：要先選取代哪一個。 */
/** 還沒列在這台電腦、但回報已存滿的板子（別台電腦設定過）：當成暫時的目標，只用來選取代（spec 087）。 */
function getEsp32OtaUnlistedFullBoard(boardName) {
	const listed = esp32OtaState.addTarget && esp32OtaState.addTarget !== 'new'
		? (esp32OtaState.panel?.devices || []).some(item => item.deviceId === esp32OtaState.addTarget)
		: false;
	if (listed || !Array.isArray(esp32OtaState.fullBoardNets) || !esp32OtaState.fullBoardNets.length) {
		return null;
	}
	return { deviceId: '', unlisted: true, friendlyName: boardName, knownNetworks: { ssids: esp32OtaState.fullBoardNets }, ssid: '' };
}

function esp32OtaNeedsReplace(targetDevice) {
	return knownWifiWouldOverflow(targetDevice?.knownNetworks?.ssids, getEsp32OtaSelectedSsid());
}

/** 新增 Wi-Fi 畫面的說明：會保留哪些網路、存滿時選取代、要接 USB（spec 087 FR-005、FR-006、FR-008）。 */
function renderEsp32OtaAddWifiExtras(targetDevice) {
	const note = document.getElementById('esp32OtaKeepNote');
	const fieldset = document.getElementById('esp32OtaReplace');
	const usbNote = document.getElementById('esp32OtaUsbNote');
	if (!note || !fieldset || !usbNote) {
		return;
	}
	if (!targetDevice) {
		note.hidden = true;
		fieldset.hidden = true;
		renderKnownWifiUsbNote(usbNote, '');
		return;
	}
	const ssids = targetDevice.knownNetworks?.ssids;
	const full = esp32OtaNeedsReplace(targetDevice);
	note.hidden = full;
	fieldset.hidden = !full;
	if (full) {
		const primary = getEsp32OtaPrimaryDevice();
		const live = primary?.deviceId === targetDevice.deviceId && esp32OtaLive.state === 'wifi' && esp32OtaLive.deviceId === targetDevice.deviceId;
		esp32OtaState.replaceSsid = renderKnownWifiReplace(fieldset, {
			name: targetDevice.friendlyName,
			ssids,
			currentSsid: (live && esp32OtaLive.wifi?.ssid) || targetDevice.ssid,
			live,
			selected: esp32OtaState.replaceSsid,
			onSelect: ssid => {
				esp32OtaState.replaceSsid = ssid;
				renderEsp32OtaModal();
				fieldset.querySelector(`input[value="${CSS.escape(ssid)}"]`)?.focus();
			},
		});
		fieldset.disabled = Boolean(esp32OtaState.busy);
	} else {
		esp32OtaState.replaceSsid = '';
		renderKnownWifiKeepNote(note, ssids);
	}
	if (targetDevice.unlisted) {
		renderKnownWifiUsbNote(usbNote, '');
		return;
	}
	const hasPort = (boardUsbState.ports || []).length > 0;
	renderKnownWifiUsbNote(
		usbNote,
		(hasPort
			? getCyberBrickMessage('KNOWN_WIFI_USB_READY_ESP32', 'The board on USB is checked first: it must be {0}. Adding takes about 40 seconds, then your program goes back on the board.')
			: getCyberBrickMessage('KNOWN_WIFI_USB_NEEDED', 'Plug {0} in with a USB cable to add Wi-Fi. The password is not sent over Wi-Fi.')
		).replace('{0}', targetDevice.friendlyName)
	);
}

function createEsp32OtaDeviceActions(device, isPrimary) {
	const actions = document.createElement('div');
	actions.className = 'cyberbrick-paired-device-actions';
	const busy = Boolean(esp32OtaState.busy);
	if (!isPrimary) {
		const select = document.createElement('button');
		select.type = 'button';
		select.className = 'secondary-btn';
		select.textContent = getCyberBrickMessage('CYBERBRICK_USE_THIS_BUTTON', 'Use for Wi-Fi upload');
		select.disabled = busy;
		select.addEventListener('click', () => {
			vscode.postMessage({ command: 'esp32OtaSelectRequest', requestId: `esp32-ota-${++esp32OtaState.requestSeq}`, payload: { board: getCurrentBoardId(), deviceId: device.deviceId } });
		});
		actions.appendChild(select);
	}
	const forget = document.createElement('button');
	forget.type = 'button';
	forget.className = 'secondary-btn';
	forget.textContent = getCyberBrickMessage('CYBERBRICK_DELETE_DEVICE_BUTTON', 'Delete');
	forget.disabled = busy;
	forget.addEventListener('click', () => void confirmEsp32OtaForget(device));
	actions.appendChild(forget);
	return actions;
}

/** 只在這台電腦忘記這塊板子與它的密碼；板子上的設定要插 USB 在進階設定移除（比照 CyberBrick 的移除）。 */
async function confirmEsp32OtaForget(device) {
	const confirmed = await showConfirmDialog({
		title: getCyberBrickMessage('ESP32_OTA_FORGET_TITLE', 'Remove this board from this project?'),
		message: getCyberBrickMessage('ESP32_OTA_FORGET_MESSAGE', 'This computer forgets {0} and its Wi-Fi password. The board keeps its Wi-Fi settings until you remove Wi-Fi upload over USB.').replace('{0}', device.friendlyName),
		confirmLabel: getCyberBrickMessage('CYBERBRICK_DELETE_DEVICE_BUTTON', 'Delete'),
		destructive: true,
	});
	if (!confirmed) {
		return;
	}
	vscode.postMessage({ command: 'esp32OtaForgetRequest', requestId: `esp32-ota-${++esp32OtaState.requestSeq}`, payload: { board: getCurrentBoardId(), deviceId: device.deviceId } });
}

/** 設定完成畫面：沿用 CyberBrick 的完成畫面（標題、摘要、三個接下來的步驟、回到設定／完成去上傳）。 */
function renderEsp32OtaDone() {
	const bodyEl = document.querySelector('#esp32OtaModal .modal-body');
	const done = esp32OtaState.done;
	bodyEl?.classList.toggle('is-provisioning-done', Boolean(done));
	if (!done) {
		return;
	}
	const setText = (id, text) => {
		document.getElementById(id).textContent = text;
	};
	// 板子名稱等設定狀態回來後再更新（結果訊息可能比狀態先到）
	const paired = esp32OtaState.panel?.devices?.find(item => item.deviceId === done.deviceId);
	const name = paired?.friendlyName || (getCurrentBoardId() === 'supermini' ? 'Super Mini' : 'ESP32');
	setText('esp32OtaDoneTitle', getCyberBrickMessage('CYBERBRICK_DONE_TITLE', '{0} can upload over Wi-Fi now').replace('{0}', name));
	setText('esp32OtaDoneSummary', getCyberBrickMessage('ESP32_OTA_DONE_SUMMARY', 'It remembers the Wi-Fi "{0}". Without USB, Upload sends the program to it over Wi-Fi.').replace('{0}', done.ssid));
	setText('esp32OtaDoneStepUnplug', getCyberBrickMessage('CYBERBRICK_DONE_STEP_UNPLUG', 'Unplug the USB cable. While USB is plugged in, upload uses USB.'));
	setText('esp32OtaDoneStepUpload', getCyberBrickMessage('CYBERBRICK_DONE_STEP_UPLOAD', 'Click Upload in the toolbar to send your program over Wi-Fi.'));
	setText('esp32OtaDoneStepMove', getCyberBrickMessage('CYBERBRICK_DONE_STEP_MOVE', 'In a new place, set up that Wi-Fi once with USB.'));
	setText('esp32OtaDoneBack', getCyberBrickMessage('ESP32_OTA_DONE_BACK', 'Back to Wi-Fi upload settings'));
	setText('esp32OtaDoneUpload', getCyberBrickMessage('CYBERBRICK_DONE_UPLOAD', 'Done, go upload'));
}

function leaveEsp32OtaDone() {
	esp32OtaState.done = null;
	esp32OtaState.lastResult = null;
	esp32OtaState.addTarget = null;
	renderEsp32OtaModal();
	document.getElementById('esp32OtaClose')?.focus();
}

function renderEsp32OtaProgress() {
	const cardEl = document.getElementById('esp32OtaProgress');
	if (!cardEl) {
		return;
	}
	const kind = esp32OtaState.busy || esp32OtaState.lastResult?.flow;
	const showCard = Boolean(esp32OtaState.busy) || esp32OtaState.lastResult?.kind === 'success';
	const wasHidden = cardEl.classList.contains('hidden');
	const wasRunning = cardEl.classList.contains('running');
	cardEl.classList.toggle('hidden', !showCard);
	if (!showCard) {
		return;
	}
	const appeared = wasHidden || (wasRunning && !esp32OtaState.busy);
	const allSteps = kind === 'clear' ? ESP32_OTA_CLEAR_STEPS : kind === 'scan' ? ESP32_OTA_SCAN_STEPS : ESP32_OTA_SETUP_STEPS;
	const done = esp32OtaState.steps;
	const succeeded = !esp32OtaState.busy && esp32OtaState.lastResult?.kind === 'success';
	cardEl.classList.toggle('running', Boolean(esp32OtaState.busy));
	cardEl.classList.toggle('success', succeeded);
	cardEl.classList.toggle('idle', false);
	const activeIndex = allSteps.findIndex(step => !done.includes(step));
	const states = allSteps.map((step, index) => (done.includes(step) || succeeded ? 'done' : index === activeIndex ? 'active' : 'pending'));
	renderCyberBrickProvisioningSegments(document.getElementById('esp32OtaProgressSegments'), states);
	const bar = document.getElementById('esp32OtaProgressbar');
	bar.setAttribute('aria-valuemax', String(allSteps.length));
	bar.setAttribute('aria-valuenow', String(states.filter(state => state === 'done').length));
	document.getElementById('esp32OtaProgressIcon').innerHTML = succeeded ? CYBERBRICK_WIFI_ICON : CYBERBRICK_CHECKING_ICON;
	document.getElementById('esp32OtaProgressLabel').textContent = succeeded
		? esp32OtaState.lastResult.text
		: kind === 'clear'
			? getCyberBrickMessage('ESP32_OTA_CLEARING', 'Removing Wi-Fi upload')
			: kind === 'scan'
				? getCyberBrickMessage('ESP32_OTA_SCANNING', 'Scanning Wi-Fi from the board')
				: esp32OtaState.switchTo
					? getCyberBrickMessage('KNOWN_WIFI_SWITCHING', 'Switching to "{0}"').replace('{0}', esp32OtaState.switchTo.ssid)
					: getCyberBrickMessage('ESP32_OTA_SETTING_UP', 'Setting up Wi-Fi upload');
	const stepIndex = activeIndex < 0 ? allSteps.length - 1 : activeIndex;
	document.getElementById('esp32OtaProgressStepCount').textContent = succeeded
		? ''
		: getCyberBrickMessage('ESP32_OTA_STEP_COUNT', 'Step {0} of {1}').replace('{0}', String(stepIndex + 1)).replace('{1}', String(allSteps.length));
	let stepText = {
		'usb-selected': ['ESP32_OTA_STEP_USB', 'Checking the USB board…'],
		'setup-flashed': ['ESP32_OTA_STEP_FLASH', 'Preparing the Wi-Fi setup program (the first time can take 1 to 2 minutes)…'],
		'identity-read': ['ESP32_OTA_STEP_IDENTITY', 'Reading the board ID…'],
		'wifi-configured': ['ESP32_OTA_STEP_WIFI', 'Saving Wi-Fi on the board…'],
		'board-cleared': ['ESP32_OTA_STEP_CLEARED', 'Removing Wi-Fi settings from the board…'],
		'program-restored': ['ESP32_OTA_STEP_PROGRAM', 'Uploading your program again over USB…'],
		'wifi-verified': ['ESP32_OTA_STEP_VERIFY', 'Checking the board answers over Wi-Fi…'],
		'wifi-scanned': ['ESP32_OTA_STEP_SCAN', 'Looking for nearby Wi-Fi…'],
	}[allSteps[stepIndex]];
	if (allSteps[stepIndex] === 'setup-flashed' && done.includes('setup-writing')) {
		// 同一步的後半段：編譯完了，正在寫進板子
		stepText = ['ESP32_OTA_STEP_WRITE', 'Writing the Wi-Fi setup program to the board…'];
	}
	document.getElementById('esp32OtaProgressStepText').textContent = succeeded ? '' : getCyberBrickMessage(stepText[0], stepText[1]);
	document.getElementById('esp32OtaKeepConnected').textContent = esp32OtaState.busy
		? getCyberBrickMessage('ESP32_OTA_KEEP_CONNECTED', 'Keep the USB cable plugged in until this finishes.')
		: '';
	document.getElementById('esp32OtaProgressElapsed').textContent =
		esp32OtaState.busy && esp32OtaState.startedAt ? formatProgressElapsed(Date.now() - esp32OtaState.startedAt) : '';
	// 卡片剛出現或剛有結果時捲到看得到的地方（清單很長、從下方的進階設定觸發時）
	if (appeared) {
		cardEl.scrollIntoView({ block: 'nearest' });
	}
}

function collectEsp32OtaProgramPayload() {
	const blocklyWorkspace = window.getBlocklyWorkspace?.();
	const code = blocklyWorkspace ? generateCode(blocklyWorkspace) : '';
	const generator = getCurrentGenerator();
	return {
		code,
		lib_deps: generator?.lib_deps_ ? Object.values(generator.lib_deps_) : [],
		build_flags: generator?.build_flags_ ? Object.values(generator.build_flags_) : [],
		lib_ldf_mode: generator?.lib_ldf_mode_ || undefined,
	};
}

function startEsp32OtaFlow(flow) {
	esp32OtaState.busy = flow;
	esp32OtaState.steps = [];
	esp32OtaState.lastResult = null;
	esp32OtaState.startedAt = Date.now();
	clearInterval(esp32OtaState.elapsedTimer);
	esp32OtaState.elapsedTimer = setInterval(renderEsp32OtaProgress, 1000);
	renderEsp32OtaModal();
}

function finishEsp32OtaFlow(result) {
	esp32OtaState.busy = null;
	esp32OtaState.lastResult = result;
	clearInterval(esp32OtaState.elapsedTimer);
	esp32OtaState.elapsedTimer = null;
	renderEsp32OtaModal();
	renderBoardUsbStatus();
}

function getEsp32OtaSignalText(net) {
	// 和 CyberBrick 的 Wi-Fi 選單共用同一套訊號分級
	const signal = getCyberBrickWifiSignalText(net.rssi);
	return net.secure ? signal : `${signal} · ${getCyberBrickMessage('ESP32_OTA_OPEN_NETWORK', 'no password')}`;
}

function submitEsp32OtaScan() {
	const port = document.getElementById('esp32OtaPortSelect').value;
	if (esp32OtaState.busy || !port) {
		return;
	}
	esp32OtaState.scan.usedSetupFirmware = true;
	esp32OtaState.scan.port = port;
	startEsp32OtaFlow('scan');
	vscode.postMessage({
		command: 'esp32OtaScanRequest',
		requestId: `esp32-ota-${++esp32OtaState.requestSeq}`,
		payload: { board: getCurrentBoardId(), port },
	});
}

function finishEsp32OtaScan(message) {
	esp32OtaState.busy = null;
	clearInterval(esp32OtaState.elapsedTimer);
	esp32OtaState.elapsedTimer = null;
	if (!message.success) {
		esp32OtaState.lastResult = { kind: 'error', flow: 'scan', text: getEsp32OtaErrorText(message.error?.code) };
		return;
	}
	const networks = Array.isArray(message.payload?.networks) ? message.payload.networks : [];
	esp32OtaState.scan.networks = networks;
	esp32OtaState.scan.status = networks.length
		? getCyberBrickMessage('ESP32_OTA_SCAN_FOUND', 'Found {0} Wi-Fi networks, strongest first. For a hidden network, choose Other network. The board only sees 2.4 GHz Wi-Fi.').replace('{0}', String(networks.length))
		: getCyberBrickMessage('ESP32_OTA_SCAN_NONE', 'No Wi-Fi found. Bring the board closer and scan again, or type the name. The board only sees 2.4 GHz Wi-Fi.');
	esp32OtaState.lastResult = null;
	const select = document.getElementById('esp32OtaSsidSelect');
	// 掃描後預設選訊號最強的網路，焦點移到下拉選單（比照 CyberBrick 的 Wi-Fi 選單）
	esp32OtaState.scan.selected = networks[0]?.ssid ?? ESP32_OTA_OTHER_NETWORK;
	requestAnimationFrame(() => {
		(esp32OtaState.scan.selected === ESP32_OTA_OTHER_NETWORK ? document.getElementById('esp32OtaSsidInput') : select)?.focus();
	});
}

const ESP32_OTA_OTHER_NETWORK = '\u0000other';

/** Wi-Fi 名稱下拉選單：記住的網路、掃描到的網路（依訊號強弱），最後是「其他網路…」可自行輸入。 */
function renderEsp32OtaSsidOptions(device) {
	const select = document.getElementById('esp32OtaSsidSelect');
	const input = document.getElementById('esp32OtaSsidInput');
	if (!select || !input) {
		return;
	}
	// 新增 Wi-Fi 時列出這塊板子已記住的網路；新增板子時沒有（spec 087）
	const optionsDevice = esp32OtaState.addTarget === 'new'
		? null
		: (esp32OtaState.panel?.devices || []).find(item => item.deviceId === esp32OtaState.addTarget) || device;
	const remembered = optionsDevice?.knownNetworks?.ssids || [];
	const scannedAll = esp32OtaState.scan.networks || [];
	const scanned = scannedAll.filter(net => !remembered.includes(net.ssid));
	const option = (value, text) => {
		const el = document.createElement('option');
		el.value = value;
		el.textContent = text;
		return el;
	};
	const rememberedText = getCyberBrickMessage('ESP32_OTA_REMEMBERED', 'remembered');
	select.replaceChildren(
		...remembered.map(ssid => {
			const net = scannedAll.find(item => item.ssid === ssid);
			return option(ssid, `${ssid} — ${net ? `${getEsp32OtaSignalText(net)} · ` : ''}${rememberedText}`);
		}),
		...scanned.map(net => option(net.ssid, `${net.ssid} — ${getEsp32OtaSignalText(net)}`)),
		option(ESP32_OTA_OTHER_NETWORK, getCyberBrickMessage('ESP32_OTA_OTHER_NETWORK', 'Other network…'))
	);
	const values = [...select.options].map(item => item.value);
	// 新增 Wi-Fi 時預設選還沒記住的網路（沒有掃描結果就是「其他網路…」），不要預設成已經記住的那個
	const adding = Boolean(esp32OtaState.addTarget && esp32OtaState.addTarget !== 'new');
	const wanted = esp32OtaState.scan.selected ?? (adding ? scanned[0]?.ssid ?? ESP32_OTA_OTHER_NETWORK : values[0]);
	select.value = values.includes(wanted) ? wanted : values[0];
	esp32OtaState.scan.selected = select.value;
	const typing = select.value === ESP32_OTA_OTHER_NETWORK;
	input.hidden = !typing;
	input.placeholder = getCyberBrickMessage('ESP32_OTA_SSID_PLACEHOLDER', 'Type the Wi-Fi name');
	input.setAttribute('aria-label', getCyberBrickMessage('ESP32_OTA_SSID_OTHER_LABEL', 'Other Wi-Fi name'));
}

function getEsp32OtaSelectedSsid() {
	const select = document.getElementById('esp32OtaSsidSelect');
	return select?.value === ESP32_OTA_OTHER_NETWORK ? document.getElementById('esp32OtaSsidInput').value.trim() : (select?.value || '');
}

/** 掃描後沒有完成設定就關掉對話框：用 USB 把原本的程式燒回去，板子不會停在設定程式。 */
function releaseEsp32OtaSetupFirmware() {
	if (!esp32OtaState.scan.usedSetupFirmware) {
		return;
	}
	esp32OtaState.scan.usedSetupFirmware = false;
	vscode.postMessage({
		command: 'esp32OtaReleaseRequest',
		requestId: `esp32-ota-${++esp32OtaState.requestSeq}`,
		payload: { board: getCurrentBoardId(), port: esp32OtaState.scan.port, ...collectEsp32OtaProgramPayload() },
	});
}

function submitEsp32OtaSetup() {
	if (esp32OtaState.busy) {
		return;
	}
	const port = document.getElementById('esp32OtaPortSelect').value;
	const ssidSelect = document.getElementById('esp32OtaSsidSelect');
	const ssidInput = document.getElementById('esp32OtaSsidInput');
	const ssid = getEsp32OtaSelectedSsid();
	const password = document.getElementById('esp32OtaPasswordInput').value;
	if (!ssid || (password.length > 0 && password.length < 8)) {
		esp32OtaState.lastResult = { kind: 'error', text: getEsp32OtaErrorText('wifi') };
		renderEsp32OtaModal();
		(ssid ? document.getElementById('esp32OtaPasswordInput') : ssidInput.hidden ? ssidSelect : ssidInput).focus();
		return;
	}
	// 幫已設定的板子新增 Wi-Fi：綁定這塊板子（USB 接錯不寫入），存滿時帶上要取代的網路（spec 087）
	const target = esp32OtaState.addTarget && esp32OtaState.addTarget !== 'new' ? esp32OtaState.addTarget : '';
	const listedTarget = target ? (esp32OtaState.panel?.devices || []).find(item => item.deviceId === target) : null;
	const targetDevice = listedTarget || getEsp32OtaUnlistedFullBoard('');
	const needsReplace = Boolean(targetDevice && esp32OtaNeedsReplace(targetDevice));
	if (needsReplace && !esp32OtaState.replaceSsid) {
		document.querySelector('#esp32OtaReplace input')?.focus();
		return;
	}
	esp32OtaState.addedSsid = ssid;
	startEsp32OtaFlow('setup');
	vscode.postMessage({
		command: 'esp32OtaProvisionRequest',
		requestId: `esp32-ota-${++esp32OtaState.requestSeq}`,
		payload: {
			board: getCurrentBoardId(),
			port,
			ssid,
			password,
			...(target ? { deviceId: target } : {}),
			...(needsReplace && esp32OtaState.replaceSsid ? { replaceSsid: esp32OtaState.replaceSsid } : {}),
			...collectEsp32OtaProgramPayload(),
		},
	});
	document.getElementById('esp32OtaPasswordInput').value = '';
}

/** 接著 USB 時改連板子已記住的 Wi-Fi：和新增走同一條流程，只是密碼用板子上存的（spec 087 FR-013）。 */
function switchEsp32OtaWifi(deviceId, ssid) {
	const port = (boardUsbState.ports || [])[0]?.path;
	if (esp32OtaState.busy || !port) {
		return;
	}
	esp32OtaState.switchTo = { deviceId, ssid };
	startEsp32OtaFlow('setup');
	vscode.postMessage({
		command: 'esp32OtaProvisionRequest',
		requestId: `esp32-ota-${++esp32OtaState.requestSeq}`,
		payload: { board: getCurrentBoardId(), port, ssid, password: '', useRemembered: true, deviceId, ...collectEsp32OtaProgramPayload() },
	});
}

/** 新增的結果。板子和電腦要在同一個 Wi-Fi 才能上傳；沒連上新的也要說，不能只顯示「已新增」（WCAG 2.2 SC 3.3.3）。 */
function getKnownWifiAddedText(name, ssid, joined) {
	return `${getCyberBrickMessage('KNOWN_WIFI_ADDED', 'Added "{0}" to {1}. The other remembered Wi-Fi networks are kept.')
		.replace('{0}', ssid)
		.replace('{1}', name)} ${
		joined
			? getCyberBrickMessage('KNOWN_WIFI_ADDED_JOINED', 'The board uses it from now on. To upload over Wi-Fi, connect this computer to it too.')
			: getCyberBrickMessage('KNOWN_WIFI_ADDED_NOT_JOINED', 'The board could not join it just now. Check the password, and that it is a 2.4 GHz Wi-Fi nearby.')
	}`;
}

/** 改連的結果：說出板子接下來連哪個；連不上時說明其他已記住的仍會照常嘗試。 */
function getKnownWifiSwitchedText(name, ssid, joined) {
	return (joined
		? getCyberBrickMessage('KNOWN_WIFI_SWITCHED', '{0} now uses "{1}". To upload over Wi-Fi, connect this computer to it too.')
		: getCyberBrickMessage('KNOWN_WIFI_SWITCHED_NOT_JOINED', '{0} could not join "{1}" just now. It tries this one first, then the other remembered ones. Check that this Wi-Fi is nearby.')
	)
		.replace('{0}', name)
		.replace('{1}', ssid);
}

async function confirmEsp32OtaClear(device) {
	const port = (boardUsbState.ports || [])[0]?.path || document.getElementById('esp32OtaPortSelect').value;
	if (!port) {
		esp32OtaState.lastResult = { kind: 'error', text: getCyberBrickMessage('ESP32_OTA_CLEAR_NEEDS_USB', 'Plug the board in with a USB cable to remove Wi-Fi upload.') };
		renderEsp32OtaModal();
		return;
	}
	const confirmed = await showConfirmDialog({
		title: getCyberBrickMessage('ESP32_OTA_CLEAR_TITLE', 'Remove Wi-Fi upload?'),
		message: getCyberBrickMessage('ESP32_OTA_CLEAR_MESSAGE', 'The Wi-Fi name and password are erased from {0} and from this computer. Your program is uploaded again over USB.').replace('{0}', device.friendlyName),
		detail: getCyberBrickMessage('ESP32_OTA_CLEAR_DETAIL', 'To use Wi-Fi upload again, set it up over USB.'),
		confirmLabel: getCyberBrickMessage('ESP32_OTA_CLEAR_CONFIRM', 'Remove'),
		destructive: true,
	});
	if (!confirmed) {
		return;
	}
	startEsp32OtaFlow('clear');
	vscode.postMessage({
		command: 'esp32OtaClearRequest',
		requestId: `esp32-ota-${++esp32OtaState.requestSeq}`,
		payload: { board: getCurrentBoardId(), port, deviceId: device.deviceId, ...collectEsp32OtaProgramPayload() },
	});
}

function handleEsp32OtaMessage(message) {
	switch (message.command) {
		case 'esp32OtaState':
			if (message.payload && message.payload.board === getCurrentBoardId()) {
				esp32OtaState.panel = message.payload;
			}
			break;
		case 'esp32OtaScanResult':
			finishEsp32OtaScan(message);
			break;
		case 'esp32OtaWifiCheckResult':
			handleEsp32OtaWifiCheckResult(message);
			return;
		case 'esp32OtaBootResult':
			// 上傳完成後的背景確認：板子用新程式回到 Wi-Fi 就顯示在線；回到舊程式或沒回來才提醒
			esp32OtaLive.holdUntil = 0;
			esp32OtaLive.lastCheckAt = Date.now();
			if (message.success) {
				setEsp32OtaLiveState('wifi');
			} else {
				setEsp32OtaLiveState('checking');
				toast.show(
					message.payload?.status === 'rolled-back'
						? getCyberBrickMessage('ESP32_OTA_BOOT_ROLLED_BACK', 'The new program did not start properly, so the board went back to the previous one. Upload once over USB to see the error.')
						: getCyberBrickMessage('ESP32_OTA_BOOT_NO_ANSWER', 'The program was sent, but the board has not come back on Wi-Fi yet. If it does not run, upload once over USB to see the error.'),
					'warning',
					9000
				);
			}
			return;
		case 'esp32OtaReleaseResult':
			if (!message.success) {
				toast.show(getCyberBrickMessage('ESP32_OTA_RELEASE_FAILED', 'Your program was not put back on the board. Press Upload once over USB.'), 'error', 9000);
			}
			break;
		case 'esp32OtaScanProgress':
		case 'esp32OtaSetupProgress':
		case 'esp32OtaClearProgress': {
			const step = message.payload?.step;
			if (typeof step === 'string' && !esp32OtaState.steps.includes(step)) {
				esp32OtaState.steps.push(step);
			}
			break;
		}
		case 'esp32OtaProvisionResult': {
			const switchTo = esp32OtaState.switchTo;
			esp32OtaState.switchTo = null;
			if (message.success || esp32OtaState.steps.includes('wifi-configured')) {
				esp32OtaState.scan.usedSetupFirmware = false;
			}
			if (message.success) {
				const result = message.payload || {};
				const addedTo = esp32OtaState.addTarget && esp32OtaState.addTarget !== 'new' ? esp32OtaState.addTarget : '';
				esp32OtaState.addTarget = null;
				esp32OtaState.replaceSsid = '';
				esp32OtaState.fullBoardNets = null;
				if (switchTo) {
					knownWifiExpanded.add(`esp32:${switchTo.deviceId}`);
					const name = (esp32OtaState.panel?.devices || []).find(item => item.deviceId === switchTo.deviceId)?.friendlyName || '';
					const text = result.programRestored
						? getKnownWifiSwitchedText(name, switchTo.ssid, result.joinedRequested)
						: getCyberBrickMessage('ESP32_OTA_SETUP_SAVED_NO_PROGRAM', 'Wi-Fi is saved. Press Upload once over USB to put your program back.');
					finishEsp32OtaFlow({ kind: 'success', flow: 'setup', text });
					toast.show(text, result.programRestored && result.joinedRequested ? 'success' : 'warning', 9000);
				} else if (addedTo) {
					// 新增 Wi-Fi 完成：回到清單、展開這塊板子的清單讓人看到新網路，舊的都還在（spec 087）
					knownWifiExpanded.add(`esp32:${addedTo}`);
					const name = (esp32OtaState.panel?.devices || []).find(item => item.deviceId === addedTo)?.friendlyName || '';
					const text = result.programRestored
						? getKnownWifiAddedText(name, esp32OtaState.addedSsid || '', result.joinedRequested)
						: getCyberBrickMessage('ESP32_OTA_SETUP_SAVED_NO_PROGRAM', 'Wi-Fi is saved. Press Upload once over USB to put your program back.');
					finishEsp32OtaFlow({ kind: 'success', flow: 'setup', text });
					toast.show(text, result.programRestored && result.joinedRequested ? 'success' : 'warning', 9000);
				} else {
					if (result.wifiConnected) {
						// 連上 Wi-Fi 才顯示完成畫面；沒連上或沒燒回程式時留在進度卡說明要做什麼
						esp32OtaState.done = { deviceId: result.deviceId, ssid: result.ssid || getEsp32OtaSelectedSsid() };
					}
					finishEsp32OtaFlow({
						kind: 'success',
						flow: 'setup',
						text: result.wifiConnected
							? getCyberBrickMessage('ESP32_OTA_SETUP_DONE', 'Done. Unplug USB and press Upload to send programs over Wi-Fi.')
							: result.programRestored
								? getCyberBrickMessage('ESP32_OTA_SETUP_SAVED_OFFLINE', 'Saved, but the board could not join the Wi-Fi now. Check the password, or bring it near the Wi-Fi and try Upload.')
								: getCyberBrickMessage('ESP32_OTA_SETUP_SAVED_NO_PROGRAM', 'Wi-Fi is saved. Press Upload once over USB to put your program back.'),
					});
				}
			} else {
				if (message.error?.code === 'wifi-full' && Array.isArray(message.error.nets)) {
					esp32OtaState.fullBoardNets = message.error.nets.filter(name => typeof name === 'string' && name).slice(0, KNOWN_WIFI_MAX);
				}
				const text = getEsp32OtaErrorText(message.error?.code);
				finishEsp32OtaFlow({ kind: 'error', flow: 'setup', text });
				if (switchTo) {
					// 表單裡的錯誤訊息在清單畫面看不到
					toast.show(text, 'error', 9000);
				}
			}
			break;
		}
		case 'esp32OtaClearResult':
			esp32OtaState.scan.usedSetupFirmware = false;
			finishEsp32OtaFlow(
				message.success
					? { kind: 'success', flow: 'clear', text: getCyberBrickMessage('ESP32_OTA_CLEAR_DONE', 'Wi-Fi upload removed. Uploads use USB again.') }
					: { kind: 'error', flow: 'clear', text: getEsp32OtaErrorText(message.error?.code) }
			);
			break;
		default:
			break;
	}
	renderBoardUsbStatus();
	if (document.getElementById('esp32OtaModal')?.open) {
		renderEsp32OtaModal();
	}
}

function initEsp32OtaPanel() {
	document.getElementById('boardUsbStatusButton')?.addEventListener('click', event => {
		if (isEsp32OtaBoard(getCurrentBoardId())) {
			openEsp32OtaModal(event.currentTarget);
		}
	});
	document.getElementById('esp32OtaClose')?.addEventListener('click', closeEsp32OtaModal);
	document.getElementById('esp32OtaSetupButton')?.addEventListener('click', submitEsp32OtaSetup);
	document.getElementById('esp32OtaScanButton')?.addEventListener('click', submitEsp32OtaScan);
	document.getElementById('esp32OtaRefreshPorts')?.addEventListener('click', () => tickBoardUsbStatus(true));
	document.getElementById('esp32OtaFormBack')?.addEventListener('click', leaveEsp32OtaAddWifi);
	document.getElementById('esp32OtaAddBoardButton')?.addEventListener('click', () => {
		if (esp32OtaState.busy) {
			return;
		}
		esp32OtaState.addTarget = 'new';
		esp32OtaState.replaceSsid = '';
		esp32OtaState.fullBoardNets = null;
		esp32OtaState.lastResult = null;
		esp32OtaState.scan.selected = null;
		renderEsp32OtaModal();
		document.getElementById('esp32OtaFormTitle')?.focus();
	});
	document.getElementById('esp32OtaAdvancedToggle')?.addEventListener('click', () => {
		esp32OtaState.advancedOpen = !esp32OtaState.advancedOpen;
		renderEsp32OtaModal();
	});
	document.getElementById('esp32OtaClearButton')?.addEventListener('click', () => {
		const device = getEsp32OtaPrimaryDevice();
		if (device) {
			void confirmEsp32OtaClear(device);
		}
	});
	document.getElementById('esp32OtaDoneBack')?.addEventListener('click', leaveEsp32OtaDone);
	document.getElementById('esp32OtaDoneUpload')?.addEventListener('click', () => {
		esp32OtaState.done = null;
		closeEsp32OtaModal();
	});
	document.getElementById('esp32OtaSsidSelect')?.addEventListener('change', event => {
		esp32OtaState.scan.selected = event.currentTarget.value;
		renderEsp32OtaModal();
		if (esp32OtaState.scan.selected === ESP32_OTA_OTHER_NETWORK) {
			document.getElementById('esp32OtaSsidInput').focus();
		}
	});
	document.getElementById('esp32OtaPasswordToggle')?.addEventListener('click', () => {
		const input = document.getElementById('esp32OtaPasswordInput');
		const toggle = document.getElementById('esp32OtaPasswordToggle');
		input.type = input.type === 'password' ? 'text' : 'password';
		toggle.setAttribute('aria-pressed', String(input.type === 'text'));
		renderEsp32OtaModal();
	});
	const modal = document.getElementById('esp32OtaModal');
	modal?.addEventListener('cancel', event => {
		// 設定進行中不關閉：關掉也不會中斷 USB 作業，只會讓人看不到進度
		if (esp32OtaState.busy) {
			event.preventDefault();
		}
	});
	modal?.addEventListener('close', () => {
		document.getElementById('esp32OtaPasswordInput').value = '';
		releaseEsp32OtaSetupFirmware();
		const opener = esp32OtaState.opener;
		esp32OtaState.opener = null;
		if (opener && opener.isConnected && opener.offsetParent !== null) {
			opener.focus();
		}
	});
	modal?.addEventListener('click', event => {
		if (event.target === modal && !esp32OtaState.busy) {
			closeEsp32OtaModal();
		}
	});
}

const CYBERBRICK_STATUS_MESSAGE_KEYS = {
	ready: ['CYBERBRICK_STATUS_READY', 'Ready for Wi-Fi'],
	'needs setup': ['CYBERBRICK_STATUS_NEEDS_SETUP', 'Needs setup again'],
	'restart failed': ['CYBERBRICK_STATUS_RESTART_FAILED', 'Restart failed'],
};

function getCyberBrickStatusText(device) {
	const summary = device.statusSummary || (device.lastKnownIp ? 'ready' : 'needs setup');
	const entry = CYBERBRICK_STATUS_MESSAGE_KEYS[summary];
	return entry ? getCyberBrickMessage(entry[0], entry[1]) : summary;
}

// 板子目前連在哪個 Wi-Fi（spec 081 T034）：參考 ESPHome、Google Home、Sonos 的裝置頁直接寫出 Wi-Fi 名稱與訊號，
// 並註明資訊來源與時間，讓學生分得出「現在的狀態」和「上次看到的狀態」。
const CYBERBRICK_WIFI_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.55a11 11 0 0 1 14.08 0" /><path d="M1.42 9a16 16 0 0 1 21.16 0" /><path d="M8.53 16.11a6 6 0 0 1 6.95 0" /><circle cx="12" cy="20" r="1" /></svg>';
const CYBERBRICK_WIFI_OFF_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 2 20 20" /><path d="M8.5 16.43a5 5 0 0 1 7 0" /><path d="M2 8.82a15 15 0 0 1 4.17-2.65" /><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" /><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" /><path d="M5 13a10 10 0 0 1 5.24-2.76" /><circle cx="12" cy="20" r="1" /></svg>';

function getCyberBrickWifiSignalText(rssi) {
	if (typeof rssi !== 'number') {
		return '';
	}
	if (rssi >= -60) {
		return getCyberBrickMessage('CYBERBRICK_WIFI_SIGNAL_STRONG', 'strong signal');
	}
	if (rssi >= -72) {
		return getCyberBrickMessage('CYBERBRICK_WIFI_SIGNAL_FAIR', 'fair signal');
	}
	return getCyberBrickMessage('CYBERBRICK_WIFI_SIGNAL_WEAK', 'weak signal');
}

function formatCyberBrickRelativeTime(isoTime) {
	const time = Date.parse(isoTime || '');
	if (Number.isNaN(time)) {
		return '';
	}
	const seconds = Math.round((time - Date.now()) / 1000);
	const lang = window.languageManager?.currentLanguage || document.documentElement.lang || 'en';
	try {
		const formatter = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
		const abs = Math.abs(seconds);
		if (abs < 60) {
			return formatter.format(0, 'second');
		}
		if (abs < 3600) {
			return formatter.format(Math.round(seconds / 60), 'minute');
		}
		if (abs < 86400) {
			return formatter.format(Math.round(seconds / 3600), 'hour');
		}
		return formatter.format(Math.round(seconds / 86400), 'day');
	} catch (error) {
		return '';
	}
}

function createCyberBrickWifiLine(wifiStatus, live) {
	const line = document.createElement('div');
	line.className = 'cyberbrick-paired-device-wifi';
	const icon = document.createElement('span');
	const text = document.createElement('span');
	line.appendChild(icon);
	line.appendChild(text);
	if (!wifiStatus || typeof wifiStatus !== 'object') {
		line.classList.add('is-unknown');
		icon.innerHTML = CYBERBRICK_WIFI_ICON;
		text.textContent = getCyberBrickMessage('CYBERBRICK_WIFI_UNKNOWN', 'Wi-Fi: not known yet (plug in USB or upload once)');
		return line;
	}
	let mainText;
	// 現在找不到（或正在確認）時，Wi-Fi 那行只是「上次看到」：變灰、拿掉當下才有意義的訊號強度
	// （Home Assistant 離線裝置保留「上次更新」、Material 對過時資料降低強調）。
	const stale = live === 'not-found' || live === 'checking';
	if (wifiStatus.connected && stale) {
		line.classList.add('is-stale');
		icon.innerHTML = CYBERBRICK_WIFI_OFF_ICON;
		mainText = getCyberBrickMessage('CYBERBRICK_WIFI_LAST_SEEN', 'Last seen on Wi-Fi: {0}').replace(
			'{0}',
			wifiStatus.ssid || getCyberBrickMessage('CYBERBRICK_WIFI_NAME_UNKNOWN', 'unknown name')
		);
	} else if (wifiStatus.connected) {
		icon.innerHTML = CYBERBRICK_WIFI_ICON;
		mainText = getCyberBrickMessage('CYBERBRICK_WIFI_CONNECTED', 'Wi-Fi: {0}').replace(
			'{0}',
			wifiStatus.ssid || getCyberBrickMessage('CYBERBRICK_WIFI_NAME_UNKNOWN', 'unknown name')
		);
		const signal = getCyberBrickWifiSignalText(wifiStatus.rssi);
		if (signal) {
			mainText += ` · ${signal}`;
		}
	} else {
		line.classList.add('is-disconnected');
		icon.innerHTML = CYBERBRICK_WIFI_OFF_ICON;
		mainText = getCyberBrickMessage('CYBERBRICK_WIFI_NOT_CONNECTED', 'Not connected to any Wi-Fi');
	}
	text.textContent = mainText;
	const when = formatCyberBrickRelativeTime(wifiStatus.seenAt);
	const sourceTemplate =
		wifiStatus.source === 'usb'
			? getCyberBrickMessage('CYBERBRICK_WIFI_SOURCE_USB', 'read over USB, {0}')
			: getCyberBrickMessage('CYBERBRICK_WIFI_SOURCE_WIFI', 'reported over Wi-Fi, {0}');
	if (when) {
		const source = document.createElement('span');
		source.className = 'cyberbrick-wifi-source';
		source.textContent = ` (${sourceTemplate.replace('{0}', when)})`;
		text.appendChild(source);
	}
	return line;
}

// 清單會被即時狀態輪詢與 Wi-Fi 重新確認一直重畫（每幾秒一次）。新增表單要不要自動展開，
// 只在情況改變時（打開對話框、清單從空變成有、開始或結束設定）決定一次；
// 否則使用者按了「新增 CyberBrick 無線上傳」，下一次重畫又把它收回清單。
let cyberBrickProvisioningAutoView = '';

function resetCyberBrickProvisioningAutoView() {
	cyberBrickProvisioningAutoView = '';
}

// ===== 已記住的 Wi-Fi 清單（spec 087）=====
// 每張板子卡片下方一條「已記住的 Wi-Fi（N）」揭露區（WAI-ARIA APG Disclosure），預設收合，收合時仍寫出連線中的網路；
// 清單以板子回報為準（Wi-Fi 在線時 health、插 USB 時讀一次），只有名稱、沒有密碼。
// 參考 iOS／macOS「已知網路」、Android「已儲存的網路」：新增網路不會洗掉舊的，舊的一一列出。
const KNOWN_WIFI_MAX = 5;
const KNOWN_WIFI_CHEVRON_ICON =
	'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>';
const KNOWN_WIFI_CHECK_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>';
const KNOWN_WIFI_PLUS_ICON =
	'<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>';
const KNOWN_WIFI_INFO_ICON =
	'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>';
const KNOWN_WIFI_WARN_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>';
const KNOWN_WIFI_USB_ICON =
	'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="7" r="1" /><circle cx="4" cy="20" r="1" /><path d="M4.7 19.3 19 5" /><path d="m21 3-3 1 2 2Z" /><path d="M9.26 7.68 5 12l2 5" /><path d="m10 14 5 2 3.5-3.5" /><path d="m18 12 1-1 1 1-1 1Z" /></svg>';
/** 展開中的清單（`esp32:<id>`／`cyberbrick:<id>`）；卡片每幾秒會因即時狀態重畫，展開狀態存在這裡。 */
const knownWifiExpanded = new Set();

/** 連線中（或上次連線）的網路排第一，其餘照板子上的順序。 */
function orderKnownWifi(ssids, currentSsid) {
	const list = Array.isArray(ssids) ? ssids.filter(name => typeof name === 'string' && name) : [];
	return currentSsid && list.includes(currentSsid) ? [currentSsid, ...list.filter(name => name !== currentSsid)] : list;
}

function knownWifiDomKey(key) {
	return String(key).replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * 卡片上的清單。`ssids` 為 undefined 表示還沒讀到（舊的執行碼或還沒插過 USB），不顯示錯的數量。
 * `live` 為 true 時 currentSsid 標「連線中」，否則標「上次連線」。
 * `onUse`：接著這塊板子的 USB 時，讓它改連清單上的某一個（密碼留在板子上，不用重打）。
 * `useReady` 為 false 時不顯示按鈕，改在清單下方說明要接 USB。
 */
function createKnownWifiDisclosure({ key, ssids, currentSsid, live, checkedAt, onAdd, addDisabled, addDisabledReason, onUse, useReady, deviceName }) {
	const wrap = document.createElement('div');
	wrap.className = 'known-wifi';
	const domKey = knownWifiDomKey(key);
	const addButton = document.createElement('button');
	addButton.type = 'button';
	addButton.className = 'secondary-btn known-wifi-add';
	addButton.dataset.knownWifiKey = key;
	addButton.dataset.knownWifiRole = 'add';
	addButton.innerHTML = KNOWN_WIFI_PLUS_ICON;
	const addLabel = document.createElement('span');
	addLabel.textContent = getCyberBrickMessage('KNOWN_WIFI_ADD', 'Add Wi-Fi');
	addButton.appendChild(addLabel);
	addButton.disabled = Boolean(addDisabled);
	if (addDisabled && addDisabledReason) {
		addButton.title = addDisabledReason;
	}
	addButton.addEventListener('click', event => {
		event.preventDefault();
		event.stopPropagation();
		onAdd?.();
	});

	if (!Array.isArray(ssids)) {
		const row = document.createElement('div');
		row.className = 'known-wifi-footer';
		const text = document.createElement('span');
		text.className = 'known-wifi-checked';
		text.textContent = getCyberBrickMessage('KNOWN_WIFI_NOT_READ', 'Remembered Wi-Fi: shows after you plug in USB or upload once.');
		row.append(text, addButton);
		wrap.appendChild(row);
		return wrap;
	}

	const ordered = orderKnownWifi(ssids, currentSsid);
	const expanded = knownWifiExpanded.has(key);
	const listId = `knownWifiList-${domKey}`;
	const toggle = document.createElement('button');
	toggle.type = 'button';
	toggle.className = 'known-wifi-toggle';
	toggle.dataset.knownWifiKey = key;
	toggle.dataset.knownWifiRole = 'toggle';
	toggle.setAttribute('aria-expanded', String(expanded));
	toggle.setAttribute('aria-controls', listId);
	toggle.innerHTML = KNOWN_WIFI_CHEVRON_ICON;
	const title = document.createElement('span');
	title.className = 'known-wifi-title';
	title.textContent = getCyberBrickMessage('KNOWN_WIFI_TITLE', 'Remembered Wi-Fi ({0})').replace('{0}', String(ordered.length));
	toggle.appendChild(title);
	if (!expanded && currentSsid && ordered.includes(currentSsid)) {
		const note = document.createElement('span');
		note.className = 'known-wifi-count-note';
		note.textContent = (live
			? getCyberBrickMessage('KNOWN_WIFI_CONNECTED_NOTE', 'Connected: {0}')
			: getCyberBrickMessage('KNOWN_WIFI_LAST_NOTE', 'Last connected: {0}')
		).replace('{0}', currentSsid);
		toggle.appendChild(note);
	}
	toggle.addEventListener('click', event => {
		event.preventDefault();
		event.stopPropagation();
		if (knownWifiExpanded.has(key)) {
			knownWifiExpanded.delete(key);
		} else {
			knownWifiExpanded.add(key);
		}
		const nowExpanded = knownWifiExpanded.has(key);
		toggle.setAttribute('aria-expanded', String(nowExpanded));
		list.hidden = !nowExpanded;
		footer.hidden = !nowExpanded;
		toggle.querySelector('.known-wifi-count-note')?.toggleAttribute('hidden', nowExpanded);
	});
	wrap.appendChild(toggle);

	const list = document.createElement('ul');
	list.className = 'known-wifi-list';
	list.id = listId;
	list.hidden = !expanded;
	for (const ssid of ordered) {
		const item = document.createElement('li');
		const isCurrent = ssid === currentSsid;
		const icon = document.createElement('span');
		icon.className = 'known-wifi-icon';
		icon.innerHTML = isCurrent && !live ? CYBERBRICK_WIFI_OFF_ICON : CYBERBRICK_WIFI_ICON;
		const name = document.createElement('span');
		name.className = 'known-wifi-name';
		name.textContent = ssid;
		name.title = ssid;
		item.append(icon, name);
		if (isCurrent) {
			const tag = document.createElement('span');
			if (live) {
				// 「連線中」同時用文字、圖示、顏色標示（WCAG 2.2 SC 1.4.1）
				tag.className = 'known-wifi-current';
				tag.innerHTML = KNOWN_WIFI_CHECK_ICON;
				const tagText = document.createElement('span');
				tagText.textContent = getCyberBrickMessage('KNOWN_WIFI_CONNECTED', 'Connected');
				tag.appendChild(tagText);
			} else {
				tag.className = 'known-wifi-last';
				tag.textContent = getCyberBrickMessage('KNOWN_WIFI_LAST', 'Last connected');
			}
			item.appendChild(tag);
		}
		if (onUse && useReady && !(isCurrent && live)) {
			const useButton = document.createElement('button');
			useButton.type = 'button';
			useButton.className = 'secondary-btn known-wifi-use';
			useButton.dataset.knownWifiKey = key;
			useButton.dataset.knownWifiRole = `use:${ssid}`;
			useButton.textContent = getCyberBrickMessage('KNOWN_WIFI_USE', 'Switch to this');
			// 每列的按鈕文字相同，名稱要說出是哪塊板子、哪個 Wi-Fi；開頭和看得到的字一致（WCAG 2.2 SC 2.4.6、2.5.3）
			useButton.setAttribute('aria-label', `${useButton.textContent}: ${ssid} (${deviceName || ''})`);
			useButton.disabled = Boolean(addDisabled);
			useButton.addEventListener('click', event => {
				event.preventDefault();
				event.stopPropagation();
				onUse(ssid);
			});
			item.appendChild(useButton);
		}
		list.appendChild(item);
	}
	if (ordered.length === 0) {
		const item = document.createElement('li');
		item.className = 'known-wifi-empty';
		item.textContent = getCyberBrickMessage('KNOWN_WIFI_EMPTY', 'No Wi-Fi remembered.');
		list.appendChild(item);
	}
	wrap.appendChild(list);

	const footer = document.createElement('div');
	footer.className = 'known-wifi-footer';
	footer.hidden = !expanded;
	const checked = document.createElement('span');
	checked.className = 'known-wifi-checked';
	const when = formatCyberBrickRelativeTime(checkedAt);
	checked.textContent = when ? getCyberBrickMessage('KNOWN_WIFI_CHECKED', 'Last checked {0}').replace('{0}', when) : '';
	if (onUse && !useReady && ordered.length > 1) {
		const hint = document.createElement('span');
		hint.className = 'known-wifi-checked known-wifi-use-hint';
		hint.textContent = getCyberBrickMessage('KNOWN_WIFI_USE_HINT', 'Plug in USB to choose which one the board joins.');
		footer.appendChild(hint);
	}
	footer.append(checked, addButton);
	wrap.appendChild(footer);
	return wrap;
}

/** 重畫前記下焦點在哪個清單按鈕上，重畫後放回同一個（鍵盤使用者不會掉到對話框外）。 */
function captureKnownWifiFocus(container) {
	const active = document.activeElement;
	if (!active || !container?.contains(active) || !active.dataset?.knownWifiKey) {
		return null;
	}
	return { key: active.dataset.knownWifiKey, role: active.dataset.knownWifiRole };
}

function restoreKnownWifiFocus(container, focus) {
	if (!focus || !container) {
		return;
	}
	const target = [...container.querySelectorAll('[data-known-wifi-key]')].find(
		el => el.dataset.knownWifiKey === focus.key && el.dataset.knownWifiRole === focus.role
	);
	target?.focus();
}

/** 新增 Wi-Fi 畫面最上方：原本記住的網路會保留，並列出來。 */
function renderKnownWifiKeepNote(el, ssids) {
	if (!el) {
		return;
	}
	el.replaceChildren();
	const icon = document.createElement('span');
	icon.className = 'known-wifi-keep-icon';
	icon.innerHTML = KNOWN_WIFI_INFO_ICON;
	const body = document.createElement('div');
	const lead = document.createElement('strong');
	if (Array.isArray(ssids) && ssids.length > 0) {
		lead.textContent = getCyberBrickMessage('KNOWN_WIFI_KEEP_COUNT', 'The {0} Wi-Fi networks it remembers are kept.').replace('{0}', String(ssids.length));
		body.appendChild(lead);
		const list = document.createElement('ul');
		for (const ssid of ssids) {
			const item = document.createElement('li');
			item.textContent = ssid;
			list.appendChild(item);
		}
		body.appendChild(list);
	} else {
		lead.textContent = getCyberBrickMessage('KNOWN_WIFI_KEEP_ANY', 'The Wi-Fi networks it already remembers are kept.');
		body.appendChild(lead);
	}
	const limit = document.createElement('p');
	limit.textContent = getCyberBrickMessage('KNOWN_WIFI_KEEP_LIMIT', 'A board remembers up to {0}. When it is full you choose which one to replace.').replace('{0}', String(KNOWN_WIFI_MAX));
	body.appendChild(limit);
	el.append(icon, body);
}

/**
 * 存滿時選要取代哪一個（Ray 2026-12-21「照建議」：不自動刪最舊的）。選到連線中的網路時就地提醒會斷線。
 * 回傳目前選的名稱。
 */
function renderKnownWifiReplace(fieldset, { name, ssids, currentSsid, live, selected, onSelect }) {
	if (!fieldset) {
		return '';
	}
	const ordered = orderKnownWifi(ssids, currentSsid);
	const chosen = ordered.includes(selected) ? selected : '';
	fieldset.replaceChildren();
	const legend = document.createElement('legend');
	legend.textContent = getCyberBrickMessage('KNOWN_WIFI_FULL_TITLE', 'Already {0} Wi-Fi networks: choose one to replace').replace('{0}', String(KNOWN_WIFI_MAX));
	const note = document.createElement('p');
	note.className = 'known-wifi-replace-note';
	note.textContent = getCyberBrickMessage('KNOWN_WIFI_FULL_NOTE', '{0} remembers up to {1}. The others are kept.').replace('{0}', name).replace('{1}', String(KNOWN_WIFI_MAX));
	fieldset.append(legend, note);
	const groupName = `${fieldset.id}-choice`;
	for (const ssid of ordered) {
		const label = document.createElement('label');
		const radio = document.createElement('input');
		radio.type = 'radio';
		radio.name = groupName;
		radio.value = ssid;
		radio.checked = ssid === chosen;
		radio.addEventListener('change', () => onSelect?.(ssid));
		const text = document.createElement('span');
		text.className = 'known-wifi-name';
		text.textContent = ssid;
		label.append(radio, text);
		if (ssid === currentSsid && live) {
			const tag = document.createElement('span');
			tag.className = 'known-wifi-current';
			tag.innerHTML = KNOWN_WIFI_CHECK_ICON;
			const tagText = document.createElement('span');
			tagText.textContent = getCyberBrickMessage('KNOWN_WIFI_CONNECTED', 'Connected');
			tag.appendChild(tagText);
			label.appendChild(tag);
		}
		fieldset.appendChild(label);
	}
	if (chosen && chosen === currentSsid && live) {
		const warn = document.createElement('p');
		warn.className = 'known-wifi-replace-warn';
		warn.setAttribute('role', 'alert');
		warn.innerHTML = KNOWN_WIFI_WARN_ICON;
		const warnText = document.createElement('span');
		warnText.textContent = getCyberBrickMessage('KNOWN_WIFI_REPLACE_CURRENT', '{0} is on {1} now. After replacing it, the board goes offline until it joins another remembered network.')
			.replace('{0}', name)
			.replace('{1}', chosen);
		warn.appendChild(warnText);
		fieldset.appendChild(warn);
	}
	return chosen;
}

/** 新增後板子上會有幾個：同名覆蓋、取代的移除。 */
function knownWifiWouldOverflow(ssids, ssid, replaceSsid) {
	if (!Array.isArray(ssids)) {
		return false;
	}
	return ssids.filter(name => name !== ssid && name !== replaceSsid).length + 1 > KNOWN_WIFI_MAX;
}

function renderKnownWifiUsbNote(el, text) {
	if (!el) {
		return;
	}
	el.replaceChildren();
	el.hidden = !text;
	if (!text) {
		return;
	}
	const icon = document.createElement('span');
	icon.className = 'known-wifi-usb-icon';
	icon.innerHTML = KNOWN_WIFI_USB_ICON;
	const span = document.createElement('span');
	span.textContent = text;
	el.append(icon, span);
}

function applyCyberBrickProvisioningAutoView(view) {
	if (view === cyberBrickProvisioningAutoView) {
		return;
	}
	cyberBrickProvisioningAutoView = view;
	if (view === 'list') {
		closeCyberBrickProvisioningAccordion();
	} else {
		openCyberBrickProvisioningAccordion();
	}
}

function renderCyberBrickPairedDevices() {
	const list = document.getElementById('cyberbrickPairedDevicesList');
	if (!list) {
		return;
	}
	// 改名中不要重畫：清單每幾秒會因即時狀態重畫，重畫會打斷輸入（中文輸入法的組字也會被打斷）。
	// 結束改名（儲存或取消）時會再畫一次。
	if (cyberBrickRenameState && list.querySelector('.cyberbrick-rename-form')?.isConnected) {
		return;
	}
	// 即時狀態重畫會換掉整個清單：焦點在某台的鉛筆按鈕上時，重畫後放回同一台（鍵盤使用者不會掉到對話框外）
	const focusedRename = document.activeElement?.classList?.contains('cyberbrick-rename-btn') && list.contains(document.activeElement)
		? document.activeElement.dataset.deviceId
		: '';
	if (focusedRename && !cyberBrickRenameFocusAfterRender) {
		cyberBrickRenameFocusAfterRender = { kind: 'button', deviceId: focusedRename };
	}
	const knownFocus = captureKnownWifiFocus(list);
	list.textContent = '';
	const devices = cyberBrickUploadSettingsState.settings.pairedDevices || [];
	if (devices.length === 0) {
		const empty = document.createElement('div');
		empty.className = 'cyberbrick-upload-help cyberbrick-paired-device-empty';
		empty.textContent =
			window.languageManager?.getMessage('CYBERBRICK_PAIRED_DEVICES_EMPTY', 'No CyberBrick added yet. Expand \'Add CyberBrick Wireless Upload\' below to get started.') ||
			"No CyberBrick added yet. Expand 'Add CyberBrick Wireless Upload' below to get started.";
		list.appendChild(empty);
		applyCyberBrickProvisioningAutoView('empty');
		updateCyberBrickUploadButtonTitle();
		return;
	}

	// 只有設定進行中或失敗（要重試）才自動停在新增表單；成功或閒置都回到清單
	const provisioningStatus = cyberBrickUploadSettingsState.otaProvisioningState.status;
	if (cyberBrickLastProvisionRequest?.switching) {
		// 改連已記住的 Wi-Fi 沒有表單要填或重試，從頭到尾都留在清單
		applyCyberBrickProvisioningAutoView('list');
	} else {
		applyCyberBrickProvisioningAutoView(provisioningStatus === 'running' || provisioningStatus === 'failed' ? 'provisioning' : 'list');
	}
	const route = getCyberBrickUploadRoute();
	for (const device of devices) {
		const card = document.createElement('div');
		card.className = 'cyberbrick-paired-device-card';
		const isSelected = device.deviceId === cyberBrickUploadSettingsState.settings.primaryDeviceId;
		const isUsbTarget = route.via === 'usb' && device.deviceId === route.deviceId;
		// 框線與 aria-current 跟著「這次上傳會收到的那台」：插著 USB 是 USB 那台，沒插才是 Wi-Fi 上傳目標
		if (route.via === 'usb' ? isUsbTarget : isSelected) {
			card.classList.add('primary');
			card.setAttribute('aria-current', 'true');
		}

		const body = document.createElement('div');
		const isRenaming = cyberBrickRenameState?.deviceId === device.deviceId;
		const title = isRenaming ? createCyberBrickRenameForm(device) : createCyberBrickDeviceTitleRow(device);
		const meta = document.createElement('div');
		meta.className = 'cyberbrick-paired-device-meta';
		let metaText = `${getCyberBrickShortDeviceLabel(device.deviceId)} · ${device.lastKnownIp || (window.languageManager?.getMessage('CYBERBRICK_DEVICE_IP_UNKNOWN', 'IP not known') || 'IP not known')}`;
		if (device.agentVersion) {
			metaText += ` · Agent v${device.agentVersion}`;
		}
		meta.textContent = metaText;
		const status = document.createElement('span');
		status.className = 'cyberbrick-status-badge';
		// USB 剛讀到板子沒連上 Wi-Fi 時，不要再寫「可用 Wi-Fi」
		const offWifi = cyberBrickUploadSettingsState.wifiStatus?.[device.deviceId]?.connected === false;
		// 即時連線方式（USB 接著／Wi-Fi 在線／確認中／找不到）跟「上次看到的 Wi-Fi」分開顯示
		// （ESPHome、Home Assistant 裝置頁把目前狀態和最後一次看到分開）。
		const live = cyberBrickLiveConnection.get(device.deviceId) || '';
		const liveEntry = CYBERBRICK_LIVE_MESSAGE_KEYS[live];
		if (liveEntry) {
			status.classList.add('is-live', `is-live-${live}`);
			if (live === 'not-found') {
				status.classList.add('warning');
			}
			status.textContent = getCyberBrickMessage(liveEntry[0], liveEntry[1]);
		} else {
			if (!device.lastKnownIp || offWifi) {
				status.classList.add('warning');
			}
			status.textContent = offWifi
				? getCyberBrickMessage('CYBERBRICK_STATUS_NOT_ON_WIFI', 'Not on Wi-Fi now')
				: getCyberBrickStatusText(device);
		}
		body.appendChild(title);
		// 用文字標出「這次上傳到這台（USB）」與「Wi-Fi 上傳目標」（不只靠框線顏色，WCAG 2.2 SC 1.4.1）；
		// 插著 USB 時 Wi-Fi 目標這次用不到，標籤改成次要顏色。
		if (isUsbTarget || isSelected) {
			const tags = document.createElement('div');
			tags.className = 'cyberbrick-paired-device-tags';
			if (isUsbTarget) {
				tags.appendChild(createCyberBrickTargetTag(getCyberBrickMessage('CYBERBRICK_USB_TARGET', 'Uploading here (USB)'), false));
			}
			if (isSelected) {
				tags.appendChild(createCyberBrickTargetTag(getCyberBrickMessage('CYBERBRICK_SELECTED_TARGET', 'Wi-Fi upload target'), route.via === 'usb'));
			}
			body.appendChild(tags);
		}
		body.appendChild(meta);
		body.appendChild(createCyberBrickWifiLine(cyberBrickUploadSettingsState.wifiStatus?.[device.deviceId], live));
		body.appendChild(status);
		if (isSelected && route.via === 'usb' && !isUsbTarget) {
			const usbHint = document.createElement('div');
			usbHint.className = 'cyberbrick-paired-device-hint';
			usbHint.textContent = getCyberBrickMessage(
				'CYBERBRICK_WIFI_TARGET_USB_HINT',
				'While a CyberBrick is plugged in by USB, uploads go over USB. Unplug it to upload to this one over Wi-Fi.'
			);
			body.appendChild(usbHint);
		}

		const actions = document.createElement('div');
		actions.className = 'cyberbrick-paired-device-actions';
		// 不是 Wi-Fi 上傳目標的板子才有切換按鈕；標籤放在名稱下方，按鈕欄只放按鈕，窄視窗也不會擠掉板子資訊。
		let selectButton = null;
		if (!isSelected) {
			selectButton = document.createElement('button');
			selectButton.type = 'button';
			selectButton.className = 'secondary-btn';
			selectButton.textContent = getCyberBrickMessage('CYBERBRICK_USE_THIS_BUTTON', 'Use for Wi-Fi upload');
			selectButton.addEventListener('click', event => {
				event.preventDefault();
				event.stopPropagation();
				saveCyberBrickPrimaryDevice(device.deviceId);
			});
		}
		const deleteButton = document.createElement('button');
		deleteButton.type = 'button';
		deleteButton.className = 'secondary-btn';
		deleteButton.textContent = window.languageManager?.getMessage('CYBERBRICK_DELETE_DEVICE_BUTTON', 'Delete') || 'Delete';
		deleteButton.addEventListener('click', event => {
			event.preventDefault();
			event.stopPropagation();
			void confirmCyberBrickDeviceDelete(device);
		});
		if (selectButton) {
			actions.appendChild(selectButton);
		}
		actions.appendChild(deleteButton);

		card.appendChild(body);
		// 改名時名稱欄用整張卡片的寬度，其他按鈕先收起來（PatternFly Inline edit：編輯列只留儲存與取消）
		if (isRenaming) {
			card.classList.add('is-renaming');
		} else {
			card.appendChild(actions);
		}
		// 已記住的 Wi-Fi 清單＋新增 Wi-Fi（spec 087）：板子回報的名稱；現在找不到時是上次讀到的結果
		const wifiStatus = cyberBrickUploadSettingsState.wifiStatus?.[device.deviceId];
		const provisioningRunning = cyberBrickUploadSettingsState.otaProvisioningState.status === 'running';
		card.appendChild(
			createKnownWifiDisclosure({
				key: `cyberbrick:${device.deviceId}`,
				ssids: wifiStatus?.knownNetworks,
				currentSsid: wifiStatus?.connected ? wifiStatus.ssid : '',
				live: Boolean(wifiStatus?.connected) && live !== 'not-found' && live !== 'checking',
				checkedAt: wifiStatus?.knownNetworksSeenAt,
				onAdd: () => startCyberBrickAddWifi(device.deviceId),
				onUse: name => switchCyberBrickWifi(device.deviceId, name),
				// 認得出 USB 上是哪一台時，只有那一台能選；認不出來就由設定流程核對身分
				useReady: route.via === 'usb' && (!route.deviceId || route.deviceId === device.deviceId),
				deviceName: device.friendlyName || getCyberBrickDefaultFriendlyName(device.deviceId),
				addDisabled: provisioningRunning,
			})
		);
		list.appendChild(card);
	}
	restoreKnownWifiFocus(list, knownFocus);
	updateCyberBrickUploadButtonTitle();
	const focusTarget = cyberBrickRenameFocusAfterRender;
	cyberBrickRenameFocusAfterRender = null;
	if (focusTarget) {
		focusCyberBrickRenameTarget(list, focusTarget);
	}
}

// 已配對板子的名稱只存在這台電腦的設定裡，就地改名不用接 USB、也不寫回板子（Ray 2026-12-17）。
// 互動照 VS Code 檔案總管的就地改名與 PatternFly Inline edit：鉛筆按鈕 → 輸入框，Enter 儲存、Esc 取消。
const CYBERBRICK_FRIENDLY_NAME_MAX_LENGTH = 40;
let cyberBrickRenameState = null;
let cyberBrickRenameFocusAfterRender = null;

function getCyberBrickDefaultFriendlyName(deviceId) {
	return `CyberBrick ${String(deviceId || '').slice(-4) || 'device'}`;
}

function createCyberBrickDeviceTitleRow(device) {
	const row = document.createElement('div');
	row.className = 'cyberbrick-paired-device-title-row';
	const title = document.createElement('div');
	title.className = 'cyberbrick-paired-device-title';
	title.textContent = device.friendlyName || 'CyberBrick';
	const renameButton = document.createElement('button');
	renameButton.type = 'button';
	renameButton.className = 'cyberbrick-rename-btn';
	renameButton.dataset.deviceId = device.deviceId;
	const label = getCyberBrickMessage('CYBERBRICK_RENAME_DEVICE_BUTTON', 'Rename {0}').replace('{0}', device.friendlyName || 'CyberBrick');
	renameButton.setAttribute('aria-label', label);
	renameButton.title = label;
	// Lucide「pencil」（ISC）
	renameButton.innerHTML =
		'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" /></svg>';
	renameButton.addEventListener('click', event => {
		event.preventDefault();
		event.stopPropagation();
		startCyberBrickRename(device.deviceId);
	});
	row.appendChild(title);
	row.appendChild(renameButton);
	return row;
}

function createCyberBrickRenameForm(device) {
	const state = cyberBrickRenameState;
	const defaultName = getCyberBrickDefaultFriendlyName(device.deviceId);
	const form = document.createElement('form');
	form.className = 'cyberbrick-rename-form';
	form.noValidate = true;
	const inputId = `cyberbrickRenameInput-${String(device.deviceId).replace(/[^A-Za-z0-9_-]/g, '')}`;
	const hintId = `${inputId}-hint`;
	const label = document.createElement('label');
	label.className = 'cyberbrick-rename-label';
	label.htmlFor = inputId;
	label.textContent = getCyberBrickMessage('CYBERBRICK_RENAME_INPUT_LABEL', 'Name for this CyberBrick');
	const row = document.createElement('div');
	row.className = 'cyberbrick-rename-row';
	const input = document.createElement('input');
	input.type = 'text';
	input.id = inputId;
	input.className = 'cyberbrick-upload-input cyberbrick-rename-input';
	input.autocomplete = 'off';
	input.spellcheck = false;
	input.maxLength = CYBERBRICK_FRIENDLY_NAME_MAX_LENGTH;
	input.placeholder = defaultName;
	input.value = state?.draft ?? device.friendlyName ?? '';
	input.setAttribute('aria-describedby', hintId);
	input.disabled = Boolean(state?.saving);
	input.addEventListener('input', () => {
		if (cyberBrickRenameState) {
			cyberBrickRenameState.draft = input.value;
		}
	});
	input.addEventListener('keydown', event => {
		// Esc 只取消改名，不關掉整個設定對話框；輸入法組字中的 Esc 留給輸入法
		if (event.key === 'Escape' && !event.isComposing) {
			event.preventDefault();
			event.stopPropagation();
			cancelCyberBrickRename();
		}
	});
	const saveButton = document.createElement('button');
	saveButton.type = 'submit';
	saveButton.className = 'primary-btn';
	saveButton.textContent = getCyberBrickMessage('CYBERBRICK_RENAME_SAVE', 'Save');
	saveButton.disabled = Boolean(state?.saving);
	const cancelButton = document.createElement('button');
	cancelButton.type = 'button';
	cancelButton.className = 'secondary-btn';
	cancelButton.textContent = getCyberBrickMessage('CYBERBRICK_RENAME_CANCEL', 'Cancel');
	cancelButton.disabled = Boolean(state?.saving);
	cancelButton.addEventListener('click', event => {
		event.preventDefault();
		cancelCyberBrickRename();
	});
	form.addEventListener('submit', event => {
		event.preventDefault();
		submitCyberBrickRename(device, input.value);
	});
	const hint = document.createElement('div');
	hint.id = hintId;
	hint.className = 'cyberbrick-rename-hint';
	hint.textContent = getCyberBrickMessage(
		'CYBERBRICK_RENAME_HINT',
		'Only changes the name shown on this computer; no USB cable needed. Leave it empty to go back to "{0}".'
	).replace('{0}', defaultName);
	row.appendChild(input);
	row.appendChild(saveButton);
	row.appendChild(cancelButton);
	form.appendChild(label);
	form.appendChild(row);
	form.appendChild(hint);
	return form;
}

function startCyberBrickRename(deviceId) {
	const device = (cyberBrickUploadSettingsState.settings.pairedDevices || []).find(item => item.deviceId === deviceId);
	if (!device) {
		return;
	}
	cyberBrickRenameState = { deviceId, draft: device.friendlyName || '', saving: false, requestId: '' };
	cyberBrickRenameFocusAfterRender = { kind: 'input', deviceId };
	renderCyberBrickPairedDevices();
}

function finishCyberBrickRename() {
	const deviceId = cyberBrickRenameState?.deviceId;
	cyberBrickRenameState = null;
	cyberBrickRenameFocusAfterRender = deviceId ? { kind: 'button', deviceId } : null;
	renderCyberBrickPairedDevices();
}

function cancelCyberBrickRename() {
	if (cyberBrickRenameState?.saving) {
		return;
	}
	finishCyberBrickRename();
}

function submitCyberBrickRename(device, rawValue) {
	const state = cyberBrickRenameState;
	if (!state || state.saving || state.deviceId !== device.deviceId) {
		return;
	}
	const nextName = String(rawValue || '').replace(/\s+/g, ' ').trim();
	const effectiveName = nextName || getCyberBrickDefaultFriendlyName(device.deviceId);
	if (effectiveName === (device.friendlyName || '')) {
		finishCyberBrickRename();
		return;
	}
	state.saving = true;
	state.draft = rawValue;
	state.requestId = createCyberBrickUploadRequestId('cyberbrick-rename-save');
	// 先把輸入框與按鈕停用（不重畫，保留焦點位置），等擴充端回覆
	document.querySelectorAll('#cyberbrickPairedDevicesList .cyberbrick-rename-form :is(input, button)').forEach(element => {
		element.disabled = true;
	});
	vscode.postMessage({
		command: 'cyberbrickUploadSettingsSave',
		requestId: state.requestId,
		payload: {
			pairedDeviceUpdates: [{ deviceId: device.deviceId, friendlyName: nextName }],
		},
	});
}

/** 改名的儲存回覆：成功就回到清單、焦點回到鉛筆按鈕；失敗就留在輸入框讓使用者再試。回傳 true 代表已處理。 */
function handleCyberBrickRenameSaved(message) {
	const state = cyberBrickRenameState;
	if (!state || !state.requestId || message.requestId !== state.requestId) {
		return false;
	}
	if (!message.success) {
		state.saving = false;
		state.requestId = '';
		document.querySelectorAll('#cyberbrickPairedDevicesList .cyberbrick-rename-form :is(input, button)').forEach(element => {
			element.disabled = false;
		});
		document.querySelector('#cyberbrickPairedDevicesList .cyberbrick-rename-input')?.focus();
		toast.show(
			message.error?.message || getCyberBrickMessage('CYBERBRICK_RENAME_FAILED', 'Could not rename this CyberBrick. Try again.'),
			'error',
			5000
		);
		return true;
	}
	const deviceId = state.deviceId;
	cyberBrickRenameState = null;
	cyberBrickRenameFocusAfterRender = { kind: 'button', deviceId };
	// 套用新狀態時會重畫清單，重畫完焦點回到這台的鉛筆按鈕
	applyCyberBrickUploadPanelState(message.payload);
	const renamed = (cyberBrickUploadSettingsState.settings.pairedDevices || []).find(item => item.deviceId === deviceId);
	if (renamed) {
		toast.show(getCyberBrickMessage('CYBERBRICK_RENAME_SAVED', 'Renamed to "{0}".').replace('{0}', renamed.friendlyName), 'success');
	}
	return true;
}

function focusCyberBrickRenameTarget(list, target) {
	if (target.kind === 'input') {
		const input = list.querySelector('.cyberbrick-rename-input');
		if (input) {
			input.focus();
			input.select();
		}
		return;
	}
	const button = Array.from(list.querySelectorAll('.cyberbrick-rename-btn')).find(item => item.dataset.deviceId === target.deviceId);
	button?.focus();
}

function renderCyberBrickSecretPresenceHint() {
	const hint = document.getElementById('cyberbrickSecretPresenceHint');
	if (!hint) {
		return;
	}
	const primaryId = cyberBrickUploadSettingsState.settings.primaryDeviceId;
	const presence = primaryId ? cyberBrickUploadSettingsState.secretPresence[primaryId] : undefined;
	hint.textContent = presence?.wifiPasswordSet
		? window.languageManager?.getMessage('CYBERBRICK_WIFI_PASSWORD_STORED', 'A Wi-Fi password is stored securely for the selected device.') || 'A Wi-Fi password is stored securely for the selected device.'
		: window.languageManager?.getMessage('CYBERBRICK_WIFI_PASSWORD_NOT_STORED', 'Wi-Fi password will be stored securely only after OTA setup via USB.') ||
			'Wi-Fi password will be stored securely only after OTA setup via USB.';
}

function getCyberBrickProgressMessage(key, fallback) {
	return window.languageManager?.getMessage(key, fallback) || fallback;
}

/**
 * 進度卡的分段進度條：一段代表一個步驟。已完成的填滿、目前這一段持續流動（不知道這一步還要多久，
 * 參考 Material 的 indeterminate linear progress），之後的留空。清除流程沒有中間步驟，只畫一段。
 */
function renderCyberBrickProvisioningSegments(container, states) {
	if (container.children.length !== states.length) {
		container.replaceChildren(
			...states.map(() => {
				const segment = document.createElement('span');
				segment.className = 'cyberbrick-provisioning-segment';
				return segment;
			})
		);
	}
	states.forEach((state, index) => {
		container.children[index].dataset.state = state;
	});
}

/**
 * 設定進行中時每秒更新經過時間；動畫被系統的「減少動態效果」關掉時，這個數字仍會前進，讓使用者知道沒有卡住。
 */
function updateCyberBrickProvisioningElapsed() {
	const elapsed = document.getElementById('cyberbrickProvisioningElapsed');
	const startedAt = cyberBrickUploadSettingsState.progressStartedAt;
	if (elapsed) {
		elapsed.textContent = startedAt ? formatProgressElapsed(Date.now() - startedAt) : '';
	}
}

function syncCyberBrickProvisioningElapsedTimer(isRunning) {
	if (isRunning) {
		if (!cyberBrickUploadSettingsState.progressStartedAt) {
			cyberBrickUploadSettingsState.progressStartedAt = Date.now();
		}
		if (!cyberBrickUploadSettingsState.progressTimer) {
			cyberBrickUploadSettingsState.progressTimer = setInterval(updateCyberBrickProvisioningElapsed, 1000);
		}
	} else {
		if (cyberBrickUploadSettingsState.progressTimer) {
			clearInterval(cyberBrickUploadSettingsState.progressTimer);
		}
		cyberBrickUploadSettingsState.progressTimer = null;
		cyberBrickUploadSettingsState.progressStartedAt = null;
	}
	updateCyberBrickProvisioningElapsed();
}

function renderCyberBrickProvisioningProgress() {
	const provisioningApi = window.cyberbrickOtaProvisioningState;
	const state = cyberBrickUploadSettingsState.otaProvisioningState;
	const isCleanup = cyberBrickUploadSettingsState.activeProgressOperation === 'cleanup';
	const status = isCleanup ? cyberBrickUploadSettingsState.cleanupProgressStatus : state.status;
	const container = document.getElementById('cyberbrickProvisioningStatus');
	const progressbar = document.getElementById('cyberbrickProvisioningProgressbar');
	const segments = document.getElementById('cyberbrickProvisioningSegments');
	const icon = document.getElementById('cyberbrickProvisioningIcon');
	const label = document.getElementById('cyberbrickProvisioningProgressLabel');
	const stepCount = document.getElementById('cyberbrickProvisioningStepCount');
	const stepText = document.getElementById('cyberbrickProvisioningStepText');
	const keepConnected = document.getElementById('cyberbrickProvisioningKeepConnected');
	if (!container || !progressbar || !segments || !icon || !label || !stepCount || !stepText || !keepConnected) {
		return;
	}
	const appeared = container.classList.contains('hidden') && status !== 'idle';
	container.classList.toggle('hidden', status === 'idle');
	if (appeared) {
		container.scrollIntoView({ block: 'nearest' });
	}
	container.classList.remove('idle', 'running', 'succeeded', 'failed');
	container.classList.add(status);
	syncCyberBrickProvisioningElapsedTimer(status === 'running');

	const keepConnectedText = getCyberBrickProgressMessage(
		'CYBERBRICK_PROVISION_KEEP_CONNECTED',
		'Please do not press again or unplug the USB cable.'
	);
	icon.textContent = status === 'succeeded' ? '✓' : status === 'failed' ? '!' : '';

	if (isCleanup) {
		// 清除流程沒有中間步驟：執行中是一段持續流動的不定進度，不顯示假的步數
		renderCyberBrickProvisioningSegments(segments, [status === 'running' ? 'active' : status === 'failed' ? 'failed' : 'done']);
		label.textContent = cyberBrickUploadSettingsState.cleanupStatus;
		stepCount.textContent = '';
		stepText.textContent = '';
		keepConnected.textContent = status === 'running' ? keepConnectedText : '';
		progressbar.setAttribute('aria-valuemax', '1');
		if (status === 'running') {
			progressbar.removeAttribute('aria-valuenow');
			progressbar.setAttribute('aria-busy', 'true');
		} else {
			progressbar.setAttribute('aria-valuenow', '1');
			progressbar.removeAttribute('aria-busy');
		}
		progressbar.setAttribute('aria-valuetext', label.textContent);
		setCyberBrickProvisioningControlsDisabled(status === 'running');
		return;
	}

	const steps = provisioningApi.COUNTED_STEPS;
	const current = provisioningApi.getCurrentStep(state);
	renderCyberBrickProvisioningSegments(
		segments,
		steps.map(step => {
			if (state.completedSteps.has(step)) {
				return 'done';
			}
			if (current && current.step === step) {
				return current.status === 'failed' ? 'failed' : 'active';
			}
			return 'pending';
		})
	);

	let stepCountText = '';
	let currentStepText = '';
	if (current && current.step) {
		stepCountText = getCyberBrickProgressMessage('CYBERBRICK_PROVISION_STEP_COUNT', 'Step {0} of {1}')
			.replace('{0}', String(current.index))
			.replace('{1}', String(current.total));
		currentStepText = getCyberBrickProvisioningStepText(current.messageKey);
	}

	if (status === 'running') {
		label.textContent = cyberBrickLastProvisionRequest?.switching
			? getCyberBrickMessage('KNOWN_WIFI_SWITCHING', 'Switching to "{0}"').replace('{0}', cyberBrickLastProvisionRequest.ssid)
			: getCyberBrickProgressMessage('CYBERBRICK_PROVISION_RUNNING', 'Setting up wireless upload');
		keepConnected.textContent = keepConnectedText;
	} else if (status === 'succeeded') {
		label.textContent = getCyberBrickProgressMessage('CYBERBRICK_PROVISION_SUCCEEDED', 'Wireless upload setup completed.');
		stepCountText = '';
		currentStepText = '';
		keepConnected.textContent = '';
	} else if (status === 'failed') {
		label.textContent = getCyberBrickProgressMessage('CYBERBRICK_PROVISION_FAILED', 'CyberBrick OTA setup failed.');
		keepConnected.textContent = getCyberBrickProgressMessage('CYBERBRICK_PROVISION_RETRY', 'Check this step, then try again.');
	} else {
		label.textContent = '';
		stepCountText = '';
		currentStepText = '';
		keepConnected.textContent = '';
	}
	stepCount.textContent = stepCountText;
	stepText.textContent = currentStepText;

	progressbar.setAttribute('aria-valuemax', String(steps.length));
	progressbar.setAttribute('aria-valuenow', String(status === 'succeeded' ? steps.length : state.completedSteps.size));
	progressbar.removeAttribute('aria-busy');
	progressbar.setAttribute('aria-valuetext', [label.textContent, [stepCountText, currentStepText].filter(Boolean).join(' ')].filter(Boolean).join(': '));
	setCyberBrickProvisioningControlsDisabled(status === 'running');
}

function setCyberBrickProvisioningControlsDisabled(disabled) {
	const controlIds = [
		'cyberbrickUsbPortSelect',
		'cyberbrickRefreshUsbPorts',
		'cyberbrickFriendlyNameInput',
		'cyberbrickWifiSsidSelect',
		'cyberbrickWifiScanButton',
		'cyberbrickWifiPasswordInput',
		'cyberbrickWifiPasswordToggle',
		'cyberbrickProvisionButton',
		'cyberbrickOtaCleanupButton',
	];
	for (const id of controlIds) {
		const control = document.getElementById(id);
		if (control) {
			control.disabled = disabled;
		}
	}
	document.querySelectorAll('.cyberbrick-paired-device-actions button').forEach(button => {
		button.disabled = disabled;
	});
}

// 進度卡目前這一步的英文備用文字；正式文字來自各語系的 messages.js
const CYBERBRICK_PROVISION_STEP_FALLBACKS = Object.freeze({
	CYBERBRICK_PROVISION_STEP_ACTIVE_DETECT_USB: 'Checking the USB connection.',
	CYBERBRICK_PROVISION_STEP_ACTIVE_READ_DEVICE_ID: 'Reading the device identity.',
	CYBERBRICK_PROVISION_STEP_READ_DEVICE_ID_CREATING: 'Creating device identity.',
	CYBERBRICK_PROVISION_STEP_ACTIVE_INSTALL_AGENT: 'Installing the OTA agent on CyberBrick.',
	CYBERBRICK_PROVISION_STEP_ACTIVE_CONFIGURE_WIFI: 'Connecting CyberBrick to Wi-Fi.',
	CYBERBRICK_PROVISION_STEP_ACTIVE_VERIFY_AGENT: 'Checking that the OTA agent is running.',
	CYBERBRICK_PROVISION_STEP_ACTIVE_STORE_SECRETS: 'Saving pairing and security information.',
	CYBERBRICK_PROVISION_STEP_DETECT_USB_FAILED: 'Could not use the CyberBrick USB connection.',
	CYBERBRICK_PROVISION_STEP_READ_DEVICE_ID_FAILED: 'Could not read or create the device identity.',
	CYBERBRICK_PROVISION_STEP_INSTALL_AGENT_FAILED: 'Could not install the OTA agent.',
	CYBERBRICK_PROVISION_STEP_CONFIGURE_WIFI_FAILED: 'Could not finish the Wi-Fi setup.',
	CYBERBRICK_PROVISION_STEP_VERIFY_AGENT_FAILED: 'Could not verify the OTA agent.',
	CYBERBRICK_PROVISION_STEP_STORE_SECRETS_FAILED: 'Could not save pairing and security information.',
	CYBERBRICK_PROVISION_STEP_UNKNOWN: 'OTA setup step updated.',
});

function getCyberBrickProvisioningStepText(messageKey) {
	const fallback = CYBERBRICK_PROVISION_STEP_FALLBACKS[messageKey] || CYBERBRICK_PROVISION_STEP_FALLBACKS.CYBERBRICK_PROVISION_STEP_UNKNOWN;
	return getCyberBrickProgressMessage(messageKey || 'CYBERBRICK_PROVISION_STEP_UNKNOWN', fallback);
}

function getCyberBrickShortDeviceLabel(deviceId) {
	if (!deviceId) {
		return 'device: unknown';
	}
	return `id: …${deviceId.slice(-6)}`;
}

function getCyberBrickPrimaryDevice() {
	const primaryId = cyberBrickUploadSettingsState.settings.primaryDeviceId;
	const devices = cyberBrickUploadSettingsState.settings.pairedDevices || [];
	return devices.find(device => device.deviceId === primaryId) || null;
}

function saveCyberBrickPrimaryDevice(deviceId, requestId = createCyberBrickUploadRequestId('cyberbrick-primary-save')) {
	vscode.postMessage({
		command: 'cyberbrickUploadSettingsSave',
		requestId,
		payload: {
			primaryDeviceId: deviceId,
		},
	});
}

async function confirmCyberBrickDeviceDelete(device) {
	const message = window.languageManager?.getMessage(
		'CYBERBRICK_DELETE_DEVICE_CONFIRM',
		'Delete this paired CyberBrick and its local secrets?'
	) || 'Delete this paired CyberBrick and its local secrets?';
	const confirmed = await showConfirmDialog({
		message,
		detail: device.friendlyName || device.deviceId,
		confirmLabel: window.languageManager?.getMessage('CONFIRM_DIALOG_DELETE', 'Delete') || 'Delete',
		destructive: true,
	});
	if (!confirmed) {
		return;
	}
	vscode.postMessage({
		command: 'cyberbrickPairedDeviceDeleteRequest',
		requestId: createCyberBrickUploadRequestId('cyberbrick-device-delete'),
		payload: { deviceId: device.deviceId },
	});
}

async function requestCyberBrickOtaCleanup() {
	if (
		cyberBrickUploadSettingsState.otaProvisioningState.status === 'running' ||
		cyberBrickUploadSettingsState.cleanupProgressStatus === 'running'
	) {
		return;
	}
	const usbPort = getSelectedCyberBrickUsbPort();
	if (!usbPort) {
		toast.show(window.languageManager?.getMessage('CYBERBRICK_USB_PORT_REQUIRED', 'Choose a CyberBrick USB port first.'), 'warning', 4000);
		return;
	}

	const confirmMessage =
		window.languageManager?.getMessage(
			'CYBERBRICK_OTA_CLEANUP_CONFIRM',
			'This will remove Singular Blockly OTA files from the USB-connected CyberBrick, strip the OTA startup block from /app/rc_main.py, delete matching local pairing secrets if found, and switch this project back to USB. It will not touch /boot.py or factory files. Continue?'
		) ||
		'This will remove Singular Blockly OTA files from the USB-connected CyberBrick, strip the OTA startup block from /app/rc_main.py, delete matching local pairing secrets if found, and switch this project back to USB. It will not touch /boot.py or factory files. Continue?';
	const confirmed = await showConfirmDialog({
		message: dropTrailingQuestion(confirmMessage) || confirmMessage,
		detail: usbPort,
		confirmLabel:
			window.languageManager?.getMessage('CYBERBRICK_OTA_CLEANUP_CONFIRM_BUTTON', 'Remove OTA files') || 'Remove OTA files',
		destructive: true,
	});
	if (!confirmed) {
		return;
	}

	cyberBrickUploadSettingsState.activeProgressOperation = 'cleanup';
	cyberBrickUploadSettingsState.cleanupProgressStatus = 'running';
	const requestId = createCyberBrickUploadRequestId('cyberbrick-ota-cleanup');
	cyberBrickUploadSettingsState.cleanupRequestId = requestId;
	cyberBrickUploadSettingsState.cleanupStatus =
		window.languageManager?.getMessage('CYBERBRICK_OTA_CLEANUP_RUNNING', 'Removing OTA files over USB...') || 'Removing OTA files over USB...';
	renderCyberBrickProvisioningProgress();
	markCyberBrickUsbTouched(usbPort);
	vscode.postMessage({
		command: 'cyberbrickOtaCleanupRequest',
		requestId,
		payload: { usbPort },
	});
}

function handleCyberBrickUploadSettingsLoaded(message) {
	if (!message.success) {
		const errorMessage = message.error?.message || window.languageManager?.getMessage('CYBERBRICK_UPLOAD_SETTINGS_LOAD_FAILED', 'Could not load CyberBrick upload settings.');
		toast.show(errorMessage, 'error', 5000);
		// 讀不到設定時畫面仍是新增表單，說明卡片照樣顯示。
		if (cyberBrickConnectionTourPending) {
			cyberBrickConnectionTourPending = false;
			window.guidedTour?.maybeStartCyberBrickConnectionTour?.();
		}
		return;
	}
	applyCyberBrickUploadPanelState(message.payload);
}

function handleCyberBrickUploadSettingsSaved(message) {
	cyberBrickUploadSettingsState.saving = false;
	// 改名不關對話框，也不顯示「上傳設定已儲存」
	if (handleCyberBrickRenameSaved(message)) {
		return;
	}
	if (!message.success) {
		cyberBrickAutoSwitchSave = null;
		const errorMessage = message.error?.message || window.languageManager?.getMessage('CYBERBRICK_UPLOAD_SETTINGS_SAVE_FAILED', 'Could not save CyberBrick upload settings.');
		toast.show(errorMessage, 'error', 5000);
		return;
	}
	applyCyberBrickUploadPanelState(message.payload);
	if (cyberBrickAutoSwitchSave && message.requestId === cyberBrickAutoSwitchSave.requestId) {
		// 自動換目標：只說換成哪台，不關掉使用者正在看的對話框
		toast.show(cyberBrickAutoSwitchSave.notice, 'info', 8000);
		cyberBrickAutoSwitchSave = null;
		return;
	}
	toast.show(window.languageManager?.getMessage('CYBERBRICK_UPLOAD_SETTINGS_SAVED', 'CyberBrick upload settings saved.'), 'success');
	closeCyberBrickUploadSettingsModal();
}

// 設定對話框開著、偵測到 USB 板子時讀一次它連在哪個 Wi-Fi（spec 081 T034，Ray 2026-11-30）。
// 讀取會中斷板上程式並重新啟動板子，所以同一次插上只讀一次；拔掉再插才會再讀。
let cyberBrickUsbWifiReadPort = '';
let cyberBrickUsbWifiReadRequestId = '';
// 讀取、設定或清除時板子會重新啟動，USB 會短暫消失再出現；這段時間內不把它當成「重新插上」，
// 否則會一讀再讀、讓板子不停重開。
const CYBERBRICK_USB_TOUCH_COOLDOWN_MS = 60000;
// 重新啟動時 USB 消失再出現大約幾秒；超過這段時間還不見就當成真的拔掉了。
const CYBERBRICK_USB_RESTART_GRACE_MS = 10000;
const cyberBrickUsbTouchedAt = new Map();

function markCyberBrickUsbTouched(usbPort) {
	if (usbPort) {
		cyberBrickUsbTouchedAt.set(usbPort, Date.now());
	}
}

function wasCyberBrickUsbRecentlyTouched(usbPort) {
	return Date.now() - (cyberBrickUsbTouchedAt.get(usbPort) || 0) < CYBERBRICK_USB_TOUCH_COOLDOWN_MS;
}

function setCyberBrickUsbWifiReadStatus(text) {
	const status = document.getElementById('cyberbrickUsbWifiReadStatus');
	if (!status) {
		return;
	}
	status.textContent = text || '';
	status.classList.toggle('hidden', !text);
}

function maybeReadCyberBrickUsbWifi() {
	const dialog = document.getElementById('cyberbrickUploadSettingsModal');
	const ports = cyberBrickUploadSettingsState.usbPorts || [];
	if (ports.length === 0) {
		// 板子拔掉了：下次插上再讀一次
		cyberBrickUsbWifiReadPort = '';
		return;
	}
	const usbPort = cyberBrickUploadSettingsState.autoDetectedUsbPort || (ports.length === 1 ? ports[0]?.path || ports[0]?.port || '' : '');
	if (
		!dialog?.open ||
		!usbPort ||
		usbPort === cyberBrickUsbWifiReadPort ||
		cyberBrickUsbWifiReadRequestId ||
		wasCyberBrickUsbRecentlyTouched(usbPort) ||
		isCyberBrickProvisioningFormVisible() ||
		cyberBrickUploadSettingsState.otaProvisioningState.status === 'running' ||
		(cyberBrickUploadSettingsState.settings.pairedDevices || []).length === 0
	) {
		return;
	}
	cyberBrickUsbWifiReadPort = usbPort;
	markCyberBrickUsbTouched(usbPort);
	cyberBrickUsbWifiReadRequestId = createCyberBrickUploadRequestId('cyberbrick-usb-wifi');
	setCyberBrickUsbWifiReadStatus(
		getCyberBrickMessage('CYBERBRICK_USB_WIFI_READING', 'Checking which Wi-Fi the CyberBrick on USB is using. It restarts once.')
	);
	vscode.postMessage({
		command: 'cyberbrickUsbWifiReadRequest',
		requestId: cyberBrickUsbWifiReadRequestId,
		payload: { usbPort },
	});
}

// 每塊板子目前怎麼連著：'usb'、'checking'（剛拔掉 USB，正在用 Wi-Fi 確認）、'wifi'、'not-found'。
// 只在對話框開著時更新；關掉就清空，下次打開重新確認。
const CYBERBRICK_LIVE_MESSAGE_KEYS = {
	usb: ['CYBERBRICK_LIVE_USB', 'Connected by USB'],
	checking: ['CYBERBRICK_LIVE_CHECKING', 'Checking over Wi-Fi...'],
	wifi: ['CYBERBRICK_LIVE_WIFI', 'Online over Wi-Fi'],
	'not-found': ['CYBERBRICK_LIVE_NOT_FOUND', 'Not found on Wi-Fi right now'],
};
// 板子剛重新啟動時 Wi-Fi 要幾秒才連上：拔掉 USB 後分幾次確認，都失敗才說找不到。
const CYBERBRICK_WIFI_RECHECK_DELAYS_MS = [500, 1500];
// 設定視窗開著時每 4 秒用 Wi-Fi 問一次（健康檢查很輕；同一塊板子上一次還沒回來就不重送）
const CYBERBRICK_LIVE_REFRESH_MS = 4000;
const cyberBrickLiveConnection = new Map();
const cyberBrickUsbDeviceByPort = new Map();
const cyberBrickWifiCheckRequests = new Map();
const cyberBrickWifiRecheckTimers = new Map();
let cyberBrickLiveRefreshTimer = null;

function setCyberBrickLiveConnection(deviceId, live) {
	if (!deviceId) {
		return;
	}
	if (live === 'not-found' && cyberBrickLiveConnection.get(deviceId) !== 'not-found') {
		cyberBrickLostSince.set(deviceId, Date.now());
	}
	cyberBrickLiveCheckedAt.set(deviceId, Date.now());
	if (live) {
		cyberBrickLiveConnection.set(deviceId, live);
	} else {
		cyberBrickLiveConnection.delete(deviceId);
	}
	renderCyberBrickPairedDevices();
	updateCyberBrickUploadButtonTitle();
	maybeAutoSwitchCyberBrickWifiTarget();
}

// Ray 2026-12-02 選定：沒插 USB、Wi-Fi 上傳目標確定找不到，而其他板子都確認過、剛好只有一台在線時，
// 自動把 Wi-Fi 上傳目標換成那台並提示；兩台以上在線時不猜（教室裡可能傳到別人的車），留給使用者在清單選。
// 參考 Arduino IDE 2 的連接埠選擇（選了就記住）與 AirPlay（多台裝置時由使用者挑目標）。
const CYBERBRICK_AUTO_SWITCH_SETTLE_MS = 10000;
// 只信最近確認過的狀態：對話框關著時其他板子很久沒問，舊的「在線」不算
const CYBERBRICK_AUTO_SWITCH_FRESH_MS = 15000;
const cyberBrickLiveCheckedAt = new Map();
let cyberBrickAutoSwitchAt = 0;
let cyberBrickAutoSwitchSave = null;

function pickCyberBrickAutoSwitchTarget(settings, usbPorts, liveConnection, checkedAt, now) {
	const devices = settings?.pairedDevices || [];
	const primaryId = settings?.primaryDeviceId || '';
	if (devices.length < 2 || !primaryId || (usbPorts || []).length > 0) {
		return null;
	}
	const isFresh = deviceId => now - (checkedAt.get(deviceId) || 0) < CYBERBRICK_AUTO_SWITCH_FRESH_MS;
	if (!devices.some(device => device.deviceId === primaryId) || liveConnection.get(primaryId) !== 'not-found' || !isFresh(primaryId)) {
		return null;
	}
	const others = devices.filter(device => device.deviceId !== primaryId);
	// 還有板子在確認中或沒問過，就先不換，免得其實有兩台在線
	const unsettled = others.some(device => {
		const live = liveConnection.get(device.deviceId) || '';
		return device.lastKnownIp && ((live !== 'wifi' && live !== 'not-found') || !isFresh(device.deviceId));
	});
	if (unsettled) {
		return null;
	}
	const online = others.filter(device => liveConnection.get(device.deviceId) === 'wifi' && isFresh(device.deviceId));
	return online.length === 1 ? online[0] : null;
}

function maybeAutoSwitchCyberBrickWifiTarget() {
	if (Date.now() - cyberBrickAutoSwitchAt < CYBERBRICK_AUTO_SWITCH_SETTLE_MS) {
		return;
	}
	if (uploadState.isUploading || cyberBrickUploadSettingsState.otaProvisioningState.status === 'running') {
		return;
	}
	const settings = cyberBrickUploadSettingsState.settings || {};
	const next = pickCyberBrickAutoSwitchTarget(
		settings,
		cyberBrickUploadSettingsState.usbPorts,
		cyberBrickLiveConnection,
		cyberBrickLiveCheckedAt,
		Date.now()
	);
	if (!next) {
		return;
	}
	const previous = getCyberBrickPrimaryDevice();
	cyberBrickAutoSwitchAt = Date.now();
	cyberBrickAutoSwitchSave = {
		requestId: createCyberBrickUploadRequestId('cyberbrick-primary-auto'),
		notice: getCyberBrickMessage('CYBERBRICK_AUTO_SWITCHED_TARGET', "{0} isn't on Wi-Fi right now, so the Wi-Fi upload target is now {1}, which is online.")
			.replace('{0}', previous?.friendlyName || previous?.deviceId || '')
			.replace('{1}', next.friendlyName || next.deviceId),
	};
	saveCyberBrickPrimaryDevice(next.deviceId, cyberBrickAutoSwitchSave.requestId);
}

// 回到 VS Code 視窗時立刻問一次，不等下一輪
window.addEventListener('focus', () => {
	if (cyberBrickLiveRefreshTimer && document.getElementById('cyberbrickUploadSettingsModal')?.open) {
		pollCyberBrickLiveConnections();
	}
});

// 擴充功能那邊 1.5 秒沒回就算這次沒找到；超過這個時間還沒收到結果，就當這次確認遺失，下一輪照常再問。
// 少了這個上限，一次沒回來的確認會讓工具列永遠不再問這塊板子，重連後仍顯示找不到（2026-12-05 Ray 回報）。
const CYBERBRICK_WIFI_CHECK_STALE_MS = 8000;

function hasPendingCyberBrickWifiCheck(deviceId, now) {
	const at = typeof now === 'number' ? now : Date.now();
	let pending = false;
	for (const [requestId, request] of cyberBrickWifiCheckRequests) {
		if (request.deviceId !== deviceId) {
			continue;
		}
		if (at - (request.requestedAt || 0) >= CYBERBRICK_WIFI_CHECK_STALE_MS) {
			cyberBrickWifiCheckRequests.delete(requestId);
			continue;
		}
		pending = true;
	}
	return pending;
}

function requestCyberBrickWifiStatusCheck(deviceId, attempt = 0) {
	const requestId = createCyberBrickUploadRequestId('cyberbrick-wifi-check');
	cyberBrickWifiCheckRequests.set(requestId, { deviceId, attempt, requestedAt: Date.now() });
	vscode.postMessage({ command: 'cyberbrickWifiStatusCheckRequest', requestId, payload: { deviceId } });
}

function scheduleCyberBrickWifiRecheck(deviceId, attempt) {
	clearTimeout(cyberBrickWifiRecheckTimers.get(deviceId));
	const delay = CYBERBRICK_WIFI_RECHECK_DELAYS_MS[attempt];
	if (delay === undefined) {
		return false;
	}
	cyberBrickWifiRecheckTimers.set(
		deviceId,
		setTimeout(() => {
			cyberBrickWifiRecheckTimers.delete(deviceId);
			const dialog = document.getElementById('cyberbrickUploadSettingsModal');
			if ((dialog?.open || isCyberBrickToolbarWatchActive()) && cyberBrickLiveConnection.get(deviceId) !== 'usb') {
				requestCyberBrickWifiStatusCheck(deviceId, attempt);
			}
		}, delay)
	);
	return true;
}

function isCyberBrickWifiInstantRefusal(reachable, requestedAt, now) {
	return !reachable && typeof requestedAt === 'number' && now - requestedAt < CYBERBRICK_WIFI_INSTANT_REFUSAL_MS;
}

function handleCyberBrickWifiStatusCheckResult(message) {
	const pending = cyberBrickWifiCheckRequests.get(message?.requestId);
	if (!pending) {
		return;
	}
	cyberBrickWifiCheckRequests.delete(message.requestId);
	const { deviceId, attempt } = pending;
	cyberBrickWifiRefusedInstantly.set(
		deviceId,
		isCyberBrickWifiInstantRefusal(message.success && message.payload?.reachable === true, pending.requestedAt, Date.now())
	);
	if (message.success && message.payload?.panelState) {
		cyberBrickUploadSettingsState.wifiStatus =
			message.payload.panelState.wifiStatus && typeof message.payload.panelState.wifiStatus === 'object'
				? message.payload.panelState.wifiStatus
				: cyberBrickUploadSettingsState.wifiStatus;
		cyberBrickUploadSettingsState.settings.pairedDevices =
			message.payload.panelState.settings?.pairedDevices || cyberBrickUploadSettingsState.settings.pairedDevices;
	}
	if (cyberBrickLiveConnection.get(deviceId) === 'usb') {
		// 確認途中又插回 USB：以 USB 為準
		renderCyberBrickPairedDevices();
		return;
	}
	if (message.success && message.payload?.reachable) {
		setCyberBrickLiveConnection(deviceId, 'wifi');
		return;
	}
	// 原本在線（或還沒確認過）卻第一次問不到：先顯示確認中，0.5 秒、1.5 秒後再問，避免 Wi-Fi 一時不穩就說找不到
	const previous = cyberBrickLiveConnection.get(deviceId) || '';
	if ((previous === '' || previous === 'wifi') && scheduleCyberBrickWifiRecheck(deviceId, 0)) {
		setCyberBrickLiveConnection(deviceId, 'checking');
		return;
	}
	// 還在確認中就再試；試完才說找不到
	if (previous === 'checking' && scheduleCyberBrickWifiRecheck(deviceId, attempt + 1)) {
		renderCyberBrickPairedDevices();
		return;
	}
	setCyberBrickLiveConnection(deviceId, 'not-found');
}

function startCyberBrickLiveRefresh() {
	if (cyberBrickLiveRefreshTimer) {
		return;
	}
	cyberBrickLiveRefreshTimer = setInterval(() => {
		const dialog = document.getElementById('cyberbrickUploadSettingsModal');
		if (!dialog?.open) {
			stopCyberBrickLiveRefresh();
			return;
		}
		pollCyberBrickLiveConnections();
	}, CYBERBRICK_LIVE_REFRESH_MS);
	pollCyberBrickLiveConnections();
}

// 重算「多久以前」，並用 Wi-Fi 問一次沒有接 USB、也不在確認重試中的板子
function pollCyberBrickLiveConnections() {
	for (const device of cyberBrickUploadSettingsState.settings.pairedDevices || []) {
		const live = cyberBrickLiveConnection.get(device.deviceId) || '';
		if ((live === '' || live === 'wifi' || live === 'not-found') && device.lastKnownIp && !hasPendingCyberBrickWifiCheck(device.deviceId)) {
			requestCyberBrickWifiStatusCheck(device.deviceId, CYBERBRICK_WIFI_RECHECK_DELAYS_MS.length);
		}
	}
	renderCyberBrickPairedDevices();
}

function stopCyberBrickLiveRefresh() {
	if (cyberBrickLiveRefreshTimer) {
		clearInterval(cyberBrickLiveRefreshTimer);
		cyberBrickLiveRefreshTimer = null;
	}
	// 即時狀態留著給工具列的狀態膠囊用；重新確認的計時器到點時會自己檢查還要不要問
	updateCyberBrickUploadButtonTitle();
}

// 對照 USB 連接埠清單更新即時狀態：還插著的板子標成 USB（重新打開對話框時也一樣），
// 連接埠消失的板子改用 Wi-Fi 確認。
function handleCyberBrickUsbPortsGone(ports, previousPorts = []) {
	const isRestarting = port => Date.now() - (cyberBrickUsbTouchedAt.get(port) || 0) < CYBERBRICK_USB_RESTART_GRACE_MS;
	// 主畫面不會用 USB 讀板子，所以不知道消失的連接埠是哪一塊；只靠 USB 供電的板子一拔就斷電，
	// 上傳目標之前的「Wi-Fi 已連線」不再可信，改成確認中並馬上用 Wi-Fi 問。
	const vanishedUnknown = previousPorts.some(
		item => item?.path && !ports.some(current => current.path === item.path) && !cyberBrickUsbDeviceByPort.has(item.path) && !isRestarting(item.path)
	);
	if (vanishedUnknown) {
		const settings = cyberBrickUploadSettingsState.settings || {};
		const targetId = settings.primaryDeviceId;
		if (targetId && (settings.pairedDevices || []).some(device => device.deviceId === targetId) && cyberBrickLiveConnection.get(targetId) !== 'checking') {
			setCyberBrickLiveConnection(targetId, 'checking');
			scheduleCyberBrickWifiRecheck(targetId, 0);
		}
	}
	for (const [port, deviceId] of [...cyberBrickUsbDeviceByPort]) {
		if (ports.some(item => item.path === port)) {
			if (cyberBrickLiveConnection.get(deviceId) !== 'usb') {
				setCyberBrickLiveConnection(deviceId, 'usb');
			}
			continue;
		}
		if (isRestarting(port)) {
			// 讀完 Wi-Fi 後板子正在重新啟動，USB 只是暫時消失
			continue;
		}
		cyberBrickUsbDeviceByPort.delete(port);
		if (cyberBrickLiveConnection.get(deviceId) === 'usb') {
			setCyberBrickLiveConnection(deviceId, 'checking');
			scheduleCyberBrickWifiRecheck(deviceId, 0);
		}
	}
}

function handleCyberBrickUsbWifiReadResult(message) {
	if (!message || message.requestId !== cyberBrickUsbWifiReadRequestId) {
		return;
	}
	cyberBrickUsbWifiReadRequestId = '';
	markCyberBrickUsbTouched(message.payload?.usbPort || cyberBrickUsbWifiReadPort);
	setCyberBrickUsbWifiReadStatus('');
	if (message.success && message.payload?.panelState) {
		const deviceId = message.payload.deviceId;
		const usbPort = message.payload.usbPort;
		if (deviceId && usbPort && (cyberBrickUploadSettingsState.usbPorts || []).some(port => port.path === usbPort)) {
			cyberBrickUsbDeviceByPort.set(usbPort, deviceId);
			cyberBrickLiveConnection.set(deviceId, 'usb');
		}
		applyCyberBrickUploadPanelState(message.payload.panelState);
		return;
	}
	if (message.payload?.skipped === 'busy') {
		// 正在上傳或監看序列埠：這次不讀，下次插上再試
		cyberBrickUsbWifiReadPort = '';
	}
}

function getCyberBrickUsbPortsSignature(ports, autoDetected) {
	return `${(ports || []).map(port => port?.path || '').sort().join('|')}#${autoDetected || ''}`;
}

function handleCyberBrickUsbPortsResult(message) {
	cyberBrickUsbPortsRequestInFlight = false;
	const silent = !!message.requestId && message.requestId === cyberBrickUsbPortsSilentRequestId;
	cyberBrickUsbPortsSilentRequestId = '';
	if (!message.success) {
		// 背景自動偵測失敗不跳通知，避免每 3 秒一個錯誤；按重新整理時才顯示。
		if (silent) {
			return;
		}
		toast.show(message.error?.message || window.languageManager?.getMessage('CYBERBRICK_USB_PORTS_FAILED', 'Could not list CyberBrick USB ports.'), 'error', 5000);
		return;
	}
	const ports = Array.isArray(message.payload?.ports) ? message.payload.ports : [];
	const autoDetected = typeof message.payload?.autoDetected === 'string' ? message.payload.autoDetected : '';
	const signature = getCyberBrickUsbPortsSignature(ports, autoDetected);
	const changed = signature !== getCyberBrickUsbPortsSignature(cyberBrickUploadSettingsState.usbPorts, cyberBrickUploadSettingsState.autoDetectedUsbPort);
	const previousPorts = cyberBrickUploadSettingsState.usbPorts || [];
	cyberBrickUploadSettingsState.usbPorts = ports;
	cyberBrickUploadSettingsState.autoDetectedUsbPort = autoDetected;
	handleCyberBrickUsbPortsGone(ports, previousPorts);
	updateCyberBrickUploadButtonTitle();
	if (silent && !changed) {
		// 背景偵測沒變化：不重畫下拉選單，免得使用者正在選的時候被關掉
		return;
	}
	// 拔掉的連接埠：之後再插上時重新自動掃描 Wi-Fi
	if (cyberBrickWifiAutoScannedPort && !ports.some(port => port.path === cyberBrickWifiAutoScannedPort)) {
		cyberBrickWifiAutoScannedPort = '';
	}
	if (cyberBrickUsbWifiReadPort && !ports.some(port => port.path === cyberBrickUsbWifiReadPort)) {
		cyberBrickUsbWifiReadPort = '';
	}
	renderCyberBrickUsbPorts();
	maybeAutoScanCyberBrickWifi();
	maybeReadCyberBrickUsbWifi();
}

function handleCyberBrickWifiScanProgress(message) {
	if (message?.success) {
		toast.show(window.languageManager?.getMessage('CYBERBRICK_WIFI_SCAN_RUNNING', 'Scanning Wi-Fi from CyberBrick...') || 'Scanning Wi-Fi from CyberBrick...', 'info', 2500);
	}
}

function handleCyberBrickWifiScanResult(message) {
	if (cyberBrickWifiScanRequestId && message?.requestId && message.requestId !== cyberBrickWifiScanRequestId) {
		// 已經被當成遺失、又重新掃描過：舊的結果不要蓋掉新的
		return;
	}
	cyberBrickWifiScanRequestId = '';
	setCyberBrickWifiScanBusy(false);
	if (!message.success && message.error) {
		toast.show(
			getCyberBrickMessage('CYBERBRICK_WIFI_SCAN_FAILED', 'Could not scan nearby Wi-Fi. Wait a moment, then click Rescan.'),
			'warning',
			6000
		);
	}
	cyberBrickUploadSettingsState.wifiNetworks = Array.isArray(message.payload?.networks) ? message.payload.networks : [];
	renderCyberBrickWifiNetworks();
	if (message.success) {
		selectFirstCyberBrickWifiSsidFromScan(cyberBrickUploadSettingsState.wifiNetworks);
	}
}

function handleCyberBrickOtaProvisionProgress(message) {
	const parsed = window.cyberbrickOtaProvisioningState.parseProgressMessage(
		message,
		cyberBrickUploadSettingsState.otaProvisioningState.activeRequestId
	);
	if (!parsed) {
		return;
	}
	cyberBrickUploadSettingsState.activeProgressOperation = 'provisioning';
	cyberBrickUploadSettingsState.otaProvisioningState = window.cyberbrickOtaProvisioningState.reduceState(
		cyberBrickUploadSettingsState.otaProvisioningState,
		parsed
	);
	renderCyberBrickProvisioningProgress();
}

function handleCyberBrickOtaProvisionResult(message) {
	const parsed = window.cyberbrickOtaProvisioningState.parseResultMessage(
		message,
		cyberBrickUploadSettingsState.otaProvisioningState.activeRequestId
	);
	if (!parsed) {
		return;
	}
	cyberBrickUploadSettingsState.activeProgressOperation = 'provisioning';
	cyberBrickUploadSettingsState.otaProvisioningState = window.cyberbrickOtaProvisioningState.reduceState(
		cyberBrickUploadSettingsState.otaProvisioningState,
		parsed
	);
	if (parsed.payload?.panelState) {
		applyCyberBrickUploadPanelState(parsed.payload.panelState);
	}
	renderCyberBrickProvisioningProgress();
	setCyberBrickProvisioningControlsDisabled(false);
	if (parsed.success) {
		const successMessage =
			window.languageManager?.getMessage('CYBERBRICK_PROVISION_SUCCEEDED', 'Wireless upload is ready. Unplug USB and click Upload to send over Wi-Fi.') ||
			'Wireless upload is ready. Unplug USB and click Upload to send over Wi-Fi.';
		clearCyberBrickWifiPasswordInput();
		const dialog = document.getElementById('cyberbrickUploadSettingsModal');
		const addedTo = cyberBrickLastProvisionRequest?.addWifiDeviceId || '';
		if (addedTo) {
			// 新增 Wi-Fi 完成：不是新板子，不顯示完成畫面；回到清單並展開這台的清單（spec 087）
			const device = (cyberBrickUploadSettingsState.settings.pairedDevices || []).find(item => item.deviceId === addedTo);
			knownWifiExpanded.add(`cyberbrick:${addedTo}`);
			// 設定時有拿到 IP 才算連上這個 Wi-Fi；沒連上也已存進板子，要說清楚
			const joined = Boolean(cyberBrickUploadSettingsState.otaProvisioningState.steps.get('configure-wifi')?.ipAddress);
			const ssid = cyberBrickLastProvisionRequest?.ssid || '';
			const name = device?.friendlyName || '';
			closeCyberBrickProvisioningAccordion();
			clearFinishedCyberBrickProvisioning();
			renderCyberBrickPairedDevices();
			toast.show(
				cyberBrickLastProvisionRequest?.switching
					? getKnownWifiSwitchedText(name, ssid, joined)
					: getKnownWifiAddedText(name, ssid, joined),
				joined ? 'success' : 'warning',
				9000
			);
		} else if (dialog?.open) {
			showCyberBrickProvisioningDone();
		} else {
			toast.show(successMessage, 'success', 6000);
		}
		const rcChannelNote = window.languageManager?.getMessage(
			'CYBERBRICK_OTA_RC_CHANNEL_NOTE',
			'RC channel note: Both devices on same Wi-Fi → use Wi-Fi channel, RC and OTA both work. Neither on Wi-Fi → use configured channel, RC works. One on Wi-Fi, other not → RC may fail to pair.'
		);
		if (rcChannelNote && !addedTo) {
			setTimeout(() => toast.show(rcChannelNote, 'info', 8000), 500);
		}
		requestCyberBrickUploadSettingsLoad();
	} else {
		// Add Wi-Fi refusals (spec 087) say what to do; the form already shows the list to replace from.
		const addWifiErrors = {
			'wifi-not-remembered': ['KNOWN_WIFI_ERROR_NOT_REMEMBERED', 'The board no longer remembers this Wi-Fi. Use Add Wi-Fi to add it again.'],
			'wifi-list-full': ['KNOWN_WIFI_ERROR_FULL', 'The board already remembers 5 Wi-Fi networks. Choose one to replace, then try again.'],
			'usb-device-mismatch': ['ESP32_OTA_ERROR_USB_DEVICE', 'The board on USB is not the one set up here, so nothing was changed.'],
		};
		const specific = addWifiErrors[parsed.error?.code];
		const errorMessage = specific
			? getCyberBrickMessage(specific[0], specific[1])
			: window.languageManager?.getMessage('CYBERBRICK_PROVISION_FAILED', 'CyberBrick OTA setup failed.') || 'CyberBrick OTA setup failed.';
		toast.show(errorMessage, specific ? 'warning' : 'error', 7000);
		if (parsed.error?.code === 'wifi-list-full') {
			renderCyberBrickAddWifiMode();
			document.querySelector('#cyberbrickReplace input')?.focus();
		}
	}
}

function handleCyberBrickOtaReadinessResult(message) {
	if (message.success) {
		cyberBrickUploadSettingsState.readiness = message.payload;
		renderCyberBrickUploadSettings();
	} else if (message.error) {
		toast.show(message.error.message, 'warning', 5000);
	}
}

function handleCyberBrickOtaUploadProgress(message) {
	if (message.payload?.stageMessage) {
		setUploadButtonState('uploading');
		// OTA 沒有百分比：顯示不定進度條
		toast.showProgress(message.payload.stageMessage, undefined, null);
	}
}

function handleCyberBrickOtaUploadResult(message) {
	setUploadButtonState('ready');
	toast.endProgress();
	if (message.success) {
		toast.show(message.payload?.userFacingSummary || window.languageManager?.getMessage('CYBERBRICK_OTA_UPLOAD_SUCCEEDED', 'CyberBrick OTA upload complete.'), 'success', 5000);
		requestCyberBrickUploadSettingsLoad();
		return;
	}
	toast.show(
		message.error?.message || message.payload?.userFacingSummary || window.languageManager?.getMessage('CYBERBRICK_OTA_UPLOAD_FAILED', 'CyberBrick OTA upload failed. USB fallback is manual only.'),
		'error',
		8000
	);
}

function handleCyberBrickPairedDeviceDeleteResult(message) {
	if (message.success) {
		applyCyberBrickUploadPanelState(message.payload);
		toast.show(window.languageManager?.getMessage('CYBERBRICK_DEVICE_DELETED', 'Paired CyberBrick deleted.'), 'success');
	} else {
		toast.show(message.error?.message || window.languageManager?.getMessage('CYBERBRICK_DEVICE_DELETE_FAILED', 'Could not delete paired CyberBrick.'), 'error', 5000);
	}
}

function handleCyberBrickOtaCleanupResult(message) {
	if (!message || message.requestId !== cyberBrickUploadSettingsState.cleanupRequestId) {
		return;
	}
	cyberBrickUploadSettingsState.cleanupRequestId = null;
	cyberBrickUploadSettingsState.activeProgressOperation = 'cleanup';
	if (message.success) {
		cyberBrickUploadSettingsState.cleanupProgressStatus = 'succeeded';
		cyberBrickUploadSettingsState.cleanupStatus =
			window.languageManager?.getMessage(
				'CYBERBRICK_OTA_CLEANUP_SUCCEEDED',
				'OTA files removed. Matching local pairing was cleared if found. Upload mode is now USB.'
			) || 'OTA files removed. Matching local pairing was cleared if found. Upload mode is now USB.';
		if (message.payload?.panelState) {
			applyCyberBrickUploadPanelState(message.payload.panelState);
		} else {
			renderCyberBrickProvisioningProgress();
		}
		toast.show(cyberBrickUploadSettingsState.cleanupStatus, 'success', 6000);
		requestCyberBrickUploadSettingsLoad();
		return;
	}
	cyberBrickUploadSettingsState.cleanupProgressStatus = 'failed';
	cyberBrickUploadSettingsState.cleanupStatus =
		message.error?.message ||
		window.languageManager?.getMessage('CYBERBRICK_OTA_CLEANUP_FAILED', 'Could not remove OTA files from CyberBrick.') ||
		'Could not remove OTA files from CyberBrick.';
	if (message.payload?.panelState) {
		applyCyberBrickUploadPanelState(message.payload.panelState);
	} else {
		renderCyberBrickProvisioningProgress();
	}
	toast.show(cyberBrickUploadSettingsState.cleanupStatus, 'error', 7000);
}

function updateCyberBrickUploadSettingsVisibility(boardId) {
	const container = document.getElementById('cyberbrickUploadSettingsContainer');
	if (!container) {
		return;
	}
	container.style.display = isCyberBrickUploadBoard(boardId) ? 'flex' : 'none';
}

/**
 * 上傳按鈕狀態
 */
const uploadState = {
	isUploading: false,
	txtRunning: false, // TXT 模式：程式正在執行中
	selectedPort: null,
	startTime: 0, // 上傳開始時間戳記
	txtOperationSeq: 0,
	activeTxtOperationId: null,
	stoppingTxtOperationId: null,
};

function getTxtOperationId(message) {
	if (typeof message?.operationId !== 'string') {
		return null;
	}
	const operationId = message.operationId.trim();
	return operationId || null;
}

function beginTxtOperation() {
	uploadState.txtOperationSeq += 1;
	const operationId = `txt-${Date.now()}-${uploadState.txtOperationSeq}`;
	uploadState.activeTxtOperationId = operationId;
	uploadState.stoppingTxtOperationId = null;
	return operationId;
}

function isStaleTxtOperationMessage(message) {
	const operationId = getTxtOperationId(message);
	if (!operationId) {
		return false;
	}
	return operationId !== uploadState.activeTxtOperationId && operationId !== uploadState.stoppingTxtOperationId;
}

function shouldApplyTxtUploadProgress(message) {
	const operationId = getTxtOperationId(message);
	if (!operationId) {
		return true;
	}
	return operationId === uploadState.activeTxtOperationId && operationId !== uploadState.stoppingTxtOperationId;
}

function shouldApplyTxtUploadResult(message) {
	const operationId = getTxtOperationId(message);
	if (!operationId) {
		return true;
	}
	return operationId === uploadState.activeTxtOperationId && operationId !== uploadState.stoppingTxtOperationId;
}

function shouldApplyTxtStoppedMessage(message) {
	const operationId = getTxtOperationId(message);
	if (!operationId) {
		return true;
	}
	if (uploadState.activeTxtOperationId && uploadState.activeTxtOperationId !== operationId) {
		return false;
	}
	if (uploadState.stoppingTxtOperationId && uploadState.stoppingTxtOperationId !== operationId) {
		return false;
	}
	return true;
}

function completeTxtOperation(operationId) {
	if (!operationId || uploadState.activeTxtOperationId === operationId) {
		uploadState.activeTxtOperationId = null;
	}
	if (!operationId || uploadState.stoppingTxtOperationId === operationId) {
		uploadState.stoppingTxtOperationId = null;
	}
}

/**
 * 初始化上傳按鈕事件
 */
function initUploadButton() {
	const uploadButton = document.getElementById('uploadButton');
	if (!uploadButton) return;

	// 移除舊的事件監聽器（避免重複綁定）
	uploadButton.replaceWith(uploadButton.cloneNode(true));
	const newUploadButton = document.getElementById('uploadButton');

	newUploadButton.addEventListener('click', handleUploadClick);
}

/**
 * 處理上傳按鈕點擊
 */
async function handleUploadClick() {
	// TXT 模式：若程式正在執行，點擊按鈕發送停止請求
	if (window.currentProgrammingLanguage === 'txt' && uploadState.txtRunning) {
		log.info('[blockly] TXT 執行中，發送停止請求');
		const operationId = uploadState.activeTxtOperationId;
		uploadState.stoppingTxtOperationId = operationId;
		vscode.postMessage({ command: 'txtStopExecution', operationId });
		setUploadButtonState('txt-uploading'); // 暫時停用按鈕（等待停止確認）
		return;
	}

	if (uploadState.isUploading) {
		log.info('[blockly] 上傳中，忽略點擊');
		return;
	}

	// T018: 檢查是否已選擇開發板
	const currentBoard = window.currentBoard || 'none';
	if (currentBoard === 'none') {
		toast.show(window.languageManager?.getMessage('UPLOAD_SELECT_BOARD', '請先選擇開發板'), 'warning');
		return;
	}

	const workspace = window.getBlocklyWorkspace();
	if (!workspace) {
		toast.show(window.languageManager?.getMessage('UPLOAD_FAILED', '上傳失敗') + ': 工作區未初始化', 'error');
		return;
	}
	const isTxt = window.currentProgrammingLanguage === 'txt';

	// 檢查工作區是否有積木
	const blocks = workspace.getAllBlocks(false);
	if (blocks.length === 0) {
		toast.show(window.languageManager?.getMessage('UPLOAD_EMPTY_WORKSPACE', '工作區為空，請先添加積木'), 'warning');
		return;
	}
	if (!runCyberBrickNamingUploadPreflight(workspace)) {
		return;
	}

	const mOutputValidation = isTxt ? validateTxtMOutputPreflight(workspace, 'upload', { showToast: true }) : null;
	if (isTxt && mOutputValidation && !mOutputValidation.canUpload) {
		log.warn('TXT M output validation blocked TXT upload');
		return;
	}

	// 生成程式碼
	const code = generateCode(workspace);
	if (!code || code.trim().length === 0) {
		toast.show(window.languageManager?.getMessage('UPLOAD_NO_CODE', '無法生成程式碼'), 'error');
		return;
	}

	// 紀錄上傳開始時間
	uploadState.startTime = Date.now();

	// 根據程式語言類型發送不同的上傳請求
	const isMicroPython = window.currentProgrammingLanguage === 'micropython';

	if (isMicroPython) {
		// CyberBrick MicroPython 上傳請求（自動偵測 USB，無 USB 時自動嘗試 OTA）
		log.info('[blockly] 發送 MicroPython 上傳請求');
		setUploadButtonState('uploading');
		vscode.postMessage({
			command: 'requestUpload',
			code: code,
			board: currentBoard,
			port: uploadState.selectedPort,
		});
	} else if (isTxt) {
		// fischertechnik TXT Controller SSH 上傳請求
		log.info('[blockly] 發送 TXT 上傳請求');
		const operationId = beginTxtOperation();
		const virtualControlPreflight = collectTxtVirtualControlPreflight();
		setUploadButtonState('txt-uploading');
		vscode.postMessage({
			command: 'txtUpload',
			operationId,
			code: code,
			board: currentBoard,
			txtVirtualControls: cloneTxtVirtualControlsDocument(txtVirtualControlsState.document, { forceEditingMode: true }),
			virtualControlPreflight,
			mOutputValidation,
		});
	} else {
		// T018: Arduino C++ 上傳請求（包含 lib_deps, build_flags）
		log.info('[blockly] 發送 Arduino 上傳請求');
		setUploadButtonState('uploading');
		const generator = getCurrentGenerator();
		vscode.postMessage({
			command: 'requestUpload',
			code: code,
			board: currentBoard,
			port: uploadState.selectedPort,
			// Arduino 專屬欄位
			lib_deps: generator?.lib_deps_ ? Object.values(generator.lib_deps_) : [],
			build_flags: generator?.build_flags_ ? Object.values(generator.build_flags_) : [],
			lib_ldf_mode: generator?.lib_ldf_mode_ || undefined,
		});
	}
}

/**
 * 設置上傳按鈕狀態
 * @param {'ready'|'uploading'|'success'|'error'} state - 按鈕狀態
 */
function setUploadButtonState(state) {
	const uploadButton = document.getElementById('uploadButton');
	if (!uploadButton) return;

	switch (state) {
		case 'uploading':
			uploadState.isUploading = true;
			uploadState.txtRunning = false;
			uploadButton.disabled = true;
			uploadButton.classList.remove('txt-mode', 'txt-running', 'txt-uploading');
			break;
		case 'txt-uploading':
			// TXT 模式：連線/上傳中（顯示上傳箭頭，停用按鈕，不播放旋轉動畫）
			uploadState.isUploading = true;
			uploadState.txtRunning = false;
			uploadButton.disabled = true;
			uploadButton.classList.add('txt-uploading');
			uploadButton.classList.remove('spinning', 'txt-mode', 'txt-running');
			break;
		case 'txt-running':
			// TXT 模式：程式執行中（顯示停止圖示，啟用按鈕）
			uploadState.isUploading = false;
			uploadState.txtRunning = true;
			uploadButton.disabled = false;
			uploadButton.classList.add('txt-running');
			uploadButton.classList.remove('spinning', 'txt-mode', 'txt-uploading');
			uploadButton.title =
				window.languageManager?.getMessage('TXT_STOP_PROGRAM_TITLE', 'Stop Program') || 'Stop Program';
			break;
		case 'txt-ready':
			// TXT 模式：就緒（顯示播放圖示，啟用按鈕）
			uploadState.isUploading = false;
			uploadState.txtRunning = false;
			uploadButton.disabled = false;
			uploadButton.classList.add('txt-mode');
			uploadButton.classList.remove('spinning', 'txt-running', 'txt-uploading');
			uploadButton.title =
				window.languageManager?.getMessage('UPLOAD_BUTTON_TITLE_TXT', 'Run on TXT Controller') ||
				'Run on TXT Controller';
			break;
		case 'ready':
		case 'success':
		case 'error':
			uploadState.isUploading = false;
			uploadState.txtRunning = false;
			uploadButton.disabled = false;
			uploadButton.classList.remove('spinning', 'txt-mode', 'txt-running', 'txt-uploading');
			break;
	}
	if (!uploadState.isUploading) {
		cyberBrickUploadPercent = null;
	}
	updateCyberBrickUploadButtonTitle();
}

/**
 * 把上傳進度訊息轉成提示用的短標籤與進度條數值（spec 076）
 * 第一次準備套件時顯示「正在下載／安裝 {板子} 工具 N%」或「即將完成」，其餘顯示「階段 N%」；不使用 message 原文。
 * @param {Object} message - uploadProgress 訊息
 * @param {Object<string, string>} stageMessages - 階段代號對應的本地化名稱
 * @param {string} boardName - 目前開發板的顯示名稱
 * @param {(key: string, fallback: string) => string} getMessage - 取得本地化字串
 * @returns {{ text: string, value: number|null }}
 */
function formatUploadProgress(message, stageMessages, boardName, getMessage) {
	const packages = message.packages;
	const packageLabels = {
		download: ['UPLOAD_PACKAGES_DOWNLOADING', 'Downloading {0} tools'],
		install: ['UPLOAD_PACKAGES_INSTALLING', 'Installing {0} tools'],
		// 預估量用完後的最後一段（小工具、pip）：不顯示停住的 95%，改成「即將完成」加來回移動的進度條
		finishing: ['UPLOAD_PACKAGES_FINISHING', 'Almost done setting up {0} tools'],
	};
	if (packages && packageLabels[packages.phase]) {
		const [key, fallback] = packageLabels[packages.phase];
		const label = getMessage(key, fallback).replace('{0}', boardName).replace(/\s+/g, ' ').trim();
		const percent = typeof packages.percent === 'number' ? packages.percent : null;
		return { text: percent === null ? label : `${label} ${percent}%`, value: percent };
	}
	const stageText = stageMessages[message.stage] || message.stage || '';
	const percent = typeof message.progress === 'number' && isFinite(message.progress) ? Math.round(message.progress) : null;
	return { text: percent === null ? stageText : `${stageText} ${percent}%`, value: percent };
}

/**
 * 處理上傳進度訊息
 * @param {Object} message - 進度訊息
 */
function handleUploadProgress(message) {
	log.info('[blockly] 上傳進度', { stage: message.stage, progress: message.progress, message: message.message, packages: message.packages });

	// T041: 階段訊息對應（支援 MicroPython 與 Arduino）
	const stageMessages = {
		// MicroPython (CyberBrick) 階段
		preparing: window.languageManager?.getMessage('UPLOAD_STAGE_PREPARING', '準備上傳'),
		checking_tool: window.languageManager?.getMessage('UPLOAD_STAGE_CHECKING', '檢查工具'),
		installing_tool: window.languageManager?.getMessage('UPLOAD_STAGE_INSTALLING', '安裝工具'),
		connecting: window.languageManager?.getMessage('UPLOAD_STAGE_CONNECTING', '連接裝置'),
		resetting: window.languageManager?.getMessage('UPLOAD_STAGE_RESETTING', '重置裝置'),
		backing_up: window.languageManager?.getMessage('UPLOAD_STAGE_BACKUP', '備份程式'),
		uploading: window.languageManager?.getMessage('UPLOAD_STAGE_UPLOADING', '上傳程式'),
		verifying: window.languageManager?.getMessage('UPLOAD_STAGE_VERIFYING', 'Board checking program'),
		restarting: window.languageManager?.getMessage('UPLOAD_STAGE_RESTARTING', '重啟裝置'),
		completed: window.languageManager?.getMessage('UPLOAD_STAGE_COMPLETED', '完成'),
		// T039: Arduino 階段
		syncing: window.languageManager?.getMessage('ARDUINO_STAGE_SYNCING', 'Syncing settings'),
		saving: window.languageManager?.getMessage('ARDUINO_STAGE_SAVING', 'Saving workspace'),
		checking_pio: window.languageManager?.getMessage('ARDUINO_STAGE_CHECKING', 'Checking build tools'),
		detecting: window.languageManager?.getMessage('ARDUINO_STAGE_DETECTING', 'Detecting board'),
		compiling: window.languageManager?.getMessage('ARDUINO_STAGE_COMPILING', 'Compiling'),
		// T012: OTA agent upgrade stages
		upgrading_agent: window.languageManager?.getMessage('OTA_AGENT_UPGRADING', 'Upgrading OTA agent...'),
		agent_upgraded: window.languageManager?.getMessage('OTA_AGENT_UPGRADED', 'OTA agent upgraded'),
		agent_upgrade_needed: window.languageManager?.getMessage('OTA_AGENT_UPGRADE_NEEDED', 'Agent upgrade needed'),
	};

	const boardKey = window.getCurrentBoard?.() || window.currentBoard;
	const boardName = window.BOARD_CONFIGS?.[boardKey]?.name || boardKey || '';
	const view = formatUploadProgress(message, stageMessages, boardName, (key, fallback) =>
		window.languageManager?.getMessage(key, fallback) || fallback
	);

	// 只顯示短標籤與進度條；工具原始輸出由 Extension 寫到輸出面板（spec 076）
	// 進度提示持續顯示到成功或失敗（handleUploadResult），經過時間由提示本身每秒更新
	toast.showProgress(view.text, uploadState.startTime || undefined, view.value);
	if (boardKey === 'cyberbrick') {
		cyberBrickUploadPercent = typeof view.value === 'number' ? view.value : cyberBrickUploadPercent;
		renderCyberBrickToolbarStatus();
	} else if (isBoardUsbStatusBoard(boardKey)) {
		boardUsbState.uploadPercent = typeof view.value === 'number' ? view.value : boardUsbState.uploadPercent;
		renderBoardUsbStatus();
	}
}

/**
 * 處理上傳結果訊息
 * @param {Object} message - 結果訊息
 */
function handleUploadResult(message) {
	// ESP32 經 Wi-Fi 上傳成功：板子正在用新程式重新開機，膠囊先顯示確認中，等背景確認回報（最多 40 秒）
	if (message.success && isEsp32OtaBoard(getCurrentBoardId()) && getEsp32OtaPrimaryDevice() && !(boardUsbState.ports || []).length) {
		esp32OtaLive.holdUntil = Date.now() + 40000;
		esp32OtaLive.state = 'checking';
	}
	log.info('[blockly] 上傳結果', { success: message.success, hasError: Boolean(message.error), mode: message.mode });

	// 重置按鈕狀態並結束進度提示
	setUploadButtonState(message.success ? 'success' : 'error');
	toast.endProgress();

	if (message.success) {
		// T040: 根據 mode 區分「編譯成功」與「上傳成功」
		let successMsg;
		if (message.mode === 'compile-only') {
			// Arduino 僅編譯模式
			successMsg = window.languageManager?.getMessage('ARDUINO_COMPILE_SUCCESS', 'Compile successful');
		} else if (message.mode === 'upload') {
			// Arduino 上傳模式
			successMsg = window.languageManager?.getMessage('ARDUINO_UPLOAD_SUCCESS', 'Upload successful');
		} else {
			// MicroPython (CyberBrick) 或舊格式相容
			successMsg = window.languageManager?.getMessage('UPLOAD_SUCCESS', '上傳成功！');
		}
		// 計算並顯示耗時
		if (uploadState.startTime > 0) {
			const elapsed = ((Date.now() - uploadState.startTime) / 1000).toFixed(1);
			successMsg += ` (${elapsed}s)`;
			uploadState.startTime = 0; // 重置
		}
		toast.show(successMsg, 'success');
	} else {
		// T022: 根據錯誤階段取得本地化錯誤訊息
		const errorMsg = getLocalizedUploadError(message.error?.stage, message.error?.message);
		const failedTemplate = window.languageManager?.getMessage('UPLOAD_FAILED', 'Upload failed: {0}') || 'Upload failed: {0}';
		let failedMsg = failedTemplate.replace('{0}', errorMsg);
		// 附加技術細節與耗時資訊（合併為同一組括號）
		const infoParts = [];
		const esp32WifiDetail = message.error?.wifiErrorCode ? getEsp32OtaErrorText(message.error.wifiErrorCode) : null;
		const otaDetail = esp32WifiDetail || (message.error?.errorCode ? getLocalizedOtaErrorDetail(message.error.errorCode) : null);
		if (otaDetail) {
			infoParts.push(otaDetail);
		} else if (message.error?.details && message.error.details.trim()) {
			infoParts.push(message.error.details.slice(0, 200));
		}
		if (uploadState.startTime > 0) {
			const elapsed = ((Date.now() - uploadState.startTime) / 1000).toFixed(1);
			infoParts.push(`${elapsed}s`);
			uploadState.startTime = 0; // 重置
		}
		if (infoParts.length > 0) {
			failedMsg += ` (${infoParts.join(' | ')})`;
		}
		const wifiHint = getCyberBrickWifiNotFoundHint(message.error?.errorCode) || getEsp32OtaWifiNotFoundHint(message.error?.wifiErrorCode);
		if (wifiHint) {
			failedMsg += ` ${wifiHint}`;
		}
		toast.show(failedMsg, 'error', wifiHint || esp32WifiDetail ? 9000 : 5000);
	}
}

// Wi-Fi 上傳找不到板子時，說出板子上次連在哪個 Wi-Fi，以及怎麼修（WCAG 2.2 SC 3.3.3 錯誤建議）。
const CYBERBRICK_WIFI_HINT_ERROR_CODES = new Set(['offline', 'timeout', 'upload-timeout', 'agent-unreachable', 'network-error']);

/** ESP32 Wi-Fi 上傳找不到板子時，和 CyberBrick 一樣說出它上次連的 Wi-Fi 與怎麼辦。 */
function getEsp32OtaWifiNotFoundHint(wifiErrorCode) {
	const device = getEsp32OtaPrimaryDevice();
	if (wifiErrorCode !== 'offline' || !device?.ssid) {
		return '';
	}
	return getCyberBrickMessage('CYBERBRICK_WIFI_NOT_FOUND_HINT', '{0} was last on Wi-Fi "{1}". Connect this computer to "{1}", or plug in USB and upload.')
		.replace('{0}', device.friendlyName || 'ESP32')
		.split('{1}')
		.join(device.ssid);
}

function getCyberBrickWifiNotFoundHint(errorCode) {
	if (!CYBERBRICK_WIFI_HINT_ERROR_CODES.has(errorCode)) {
		return '';
	}
	const primaryId = cyberBrickUploadSettingsState.settings?.primaryDeviceId;
	const device = (cyberBrickUploadSettingsState.settings?.pairedDevices || []).find(item => item.deviceId === primaryId);
	const wifi = primaryId ? cyberBrickUploadSettingsState.wifiStatus?.[primaryId] : null;
	if (!device || !wifi?.connected || !wifi.ssid) {
		return '';
	}
	return getCyberBrickMessage(
		'CYBERBRICK_WIFI_NOT_FOUND_HINT',
		'{0} was last on Wi-Fi "{1}". Connect this computer to "{1}", or plug in USB and upload.'
	)
		.replace('{0}', device.friendlyName || device.deviceId)
		.split('{1}')
		.join(wifi.ssid);
}

/**
 * 根據錯誤階段取得本地化的錯誤訊息
 * @param {string} stage - 錯誤發生的階段
 * @param {string} fallbackMessage - 預設訊息（來自 Extension Host）
 * @returns {string} 本地化的錯誤訊息
 */
function getLocalizedUploadError(stage, fallbackMessage) {
	// T023: 階段對應的錯誤訊息鍵名（支援 MicroPython 與 Arduino）
	const errorKeyMap = {
		// MicroPython (CyberBrick) 階段
		preparing: {
			'Only CyberBrick board is supported': 'ERROR_UPLOAD_BOARD_UNSUPPORTED',
			'Code cannot be empty': 'ERROR_UPLOAD_CODE_EMPTY',
		},
		checking_tool: {
			default: 'ERROR_UPLOAD_NO_PYTHON',
		},
		installing_tool: {
			default: 'ERROR_UPLOAD_MPREMOTE_FAILED',
		},
		connecting: {
			default: 'ERROR_UPLOAD_DEVICE_NOT_FOUND',
		},
		resetting: {
			default: 'ERROR_UPLOAD_RESET_FAILED',
		},
		uploading: {
			'Port is busy': 'ERROR_ARDUINO_PORT_BUSY',
			'Device disconnected': 'ERROR_ARDUINO_DEVICE_DISCONNECT',
			'Upload timed out': 'ERROR_ARDUINO_UPLOAD_TIMEOUT',
			'Connection failed': 'ERROR_ARDUINO_UPLOAD_CONNECTION',
			'No device detected': 'ERROR_ARDUINO_NO_DEVICE',
			'Upload failed': 'ERROR_ARDUINO_UPLOAD_FAILED',
			default: 'ERROR_UPLOAD_UPLOAD_FAILED',
		},
		restarting: {
			default: 'ERROR_UPLOAD_RESTART_FAILED',
		},
		// Arduino 階段（修改）
		syncing: {
			default: 'ERROR_ARDUINO_NO_WORKSPACE',
		},
		saving: {
			default: 'ERROR_ARDUINO_NO_WORKSPACE',
		},
		checking_pio: {
			default: 'ERROR_ARDUINO_PIO_NOT_FOUND',
		},
		compiling: {
			default: 'ERROR_ARDUINO_COMPILE_FAILED',
		},
	};

	// 預設的 fallback 訊息（使用英文以避免硬編碼中文）
	const defaultFallbacks = {
		// MicroPython
		ERROR_UPLOAD_BOARD_UNSUPPORTED: 'Only CyberBrick board is supported',
		ERROR_UPLOAD_CODE_EMPTY: 'Code cannot be empty',
		ERROR_UPLOAD_NO_PYTHON: 'PlatformIO Python environment not found',
		ERROR_UPLOAD_MPREMOTE_FAILED: 'Failed to install mpremote',
		ERROR_UPLOAD_DEVICE_NOT_FOUND: 'CyberBrick device not found',
		ERROR_UPLOAD_RESET_FAILED: 'Failed to reset device',
		ERROR_UPLOAD_UPLOAD_FAILED: 'Failed to upload program',
		ERROR_UPLOAD_RESTART_FAILED: 'Failed to restart device',
		// Arduino
		ERROR_ARDUINO_PIO_NOT_FOUND: 'PlatformIO CLI not found, please install PlatformIO first',
		ERROR_ARDUINO_COMPILE_FAILED: 'Compilation failed',
		ERROR_ARDUINO_UPLOAD_FAILED: 'Upload failed',
		ERROR_ARDUINO_NO_WORKSPACE: 'Please open a project folder first',
		ERROR_ARDUINO_TIMEOUT: 'Operation timed out',
		ERROR_ARDUINO_NO_DEVICE: 'No device detected. Please connect your board.',
		ERROR_ARDUINO_PORT_BUSY: 'Port is in use by another program. Close other serial monitors.',
		ERROR_ARDUINO_DEVICE_DISCONNECT: 'Device disconnected during upload.',
		ERROR_ARDUINO_UPLOAD_TIMEOUT: 'Upload timed out. Check your connection.',
		ERROR_ARDUINO_UPLOAD_CONNECTION: 'Upload failed. Check device connection.',
	};

	if (!stage || !errorKeyMap[stage]) {
		return fallbackMessage || 'Unknown error';
	}

	const stageErrors = errorKeyMap[stage];

	// 嘗試精確匹配錯誤訊息
	let errorKey = stageErrors[fallbackMessage];

	// 如果沒有精確匹配，使用該階段的預設錯誤
	if (!errorKey) {
		errorKey = stageErrors.default;
	}

	if (!errorKey) {
		return fallbackMessage || 'Unknown error';
	}

	// 取得本地化訊息
	return window.languageManager?.getMessage(errorKey, defaultFallbacks[errorKey]) || fallbackMessage || 'Unknown error';
}

/**
 * 根據 OTA 錯誤碼取得本地化的詳細錯誤說明
 * @param {string} errorCode - CyberBrick OTA 錯誤碼
 * @returns {string|null} 本地化錯誤說明，若無對應則回傳 null
 */
function getLocalizedOtaErrorDetail(errorCode) {
	const otaErrorKeyMap = {
		'agent-unreachable': 'CYBERBRICK_ERROR_AGENT_UNREACHABLE',
		'offline': 'CYBERBRICK_ERROR_OFFLINE',
		'agent-health-failed': 'CYBERBRICK_ERROR_AGENT_HEALTH',
		'missing-primary-device': 'CYBERBRICK_ERROR_MISSING_PRIMARY',
		'device-not-paired': 'CYBERBRICK_ERROR_NOT_PAIRED',
		'missing-address': 'CYBERBRICK_ERROR_MISSING_ADDRESS',
		'missing-ota-token': 'CYBERBRICK_ERROR_MISSING_TOKEN',
		'token-rejected': 'CYBERBRICK_ERROR_TOKEN_REJECTED',
		'identity-mismatch': 'CYBERBRICK_ERROR_IDENTITY_MISMATCH',
		'write-failed': 'CYBERBRICK_ERROR_WRITE_FAILED',
		'network-error': 'CYBERBRICK_ERROR_NETWORK',
		'timeout': 'CYBERBRICK_ERROR_TIMEOUT',
		'upload-timeout': 'CYBERBRICK_ERROR_TIMEOUT',
		'ota-upload-failed': 'CYBERBRICK_ERROR_OTA_FAILED',
		'rc-main-patch-failed': 'CYBERBRICK_ERROR_RC_MAIN_PATCH_FAILED',
		'agent-upgrade-failed': 'OTA_AGENT_UPGRADE_NEEDED',
		// Spec 074: Windows long-path failure from Singular Core (Arduino builds)
		'path-too-long': 'ARDUINO_PATH_TOO_LONG_DETAILS',
	};
	const key = otaErrorKeyMap[errorCode];
	if (!key) { return null; }
	return window.languageManager?.getMessage(key) || null;
}

/**
 * 處理 TXT 上傳進度訊息
 * @param {Object} message - 進度訊息
 */
function handleTxtUploadProgress(message) {
	log.info('[TXT] 上傳進度', { stage: message.stage, progress: message.progress, message: message.message });
	// 進入執行階段：切換為停止按鈕並顯示通知
	if (message.stage === 'executing') {
		setUploadButtonState('txt-running');
		toast.show(window.languageManager?.getMessage('TXT_UPLOAD_STAGE_EXECUTING', 'Executing program...') || 'Executing program...', 'info');
	}
}

/**
 * 處理 TXT 上傳結果訊息
 * @param {Object} message - 結果訊息
 */
function handleTxtUploadResult(message) {
	log.info('[TXT] 上傳結果', { success: message.success, hasError: Boolean(message.error) });
	// TXT 模式統一恢復為播放圖示（就緒狀態）
	const operationId = getTxtOperationId(message);
	setTxtVirtualControlsExecutionState('editing', null, operationId);
	setUploadButtonState('txt-ready');
	completeTxtOperation(operationId);
	if (message.success) {
		const elapsed = message.duration ? (message.duration / 1000).toFixed(1) : '';
		let msg = window.languageManager?.getMessage('TXT_RUN_SUCCESS', 'Program finished');
		if (elapsed) msg += ` (${elapsed}s)`;
		toast.show(msg, 'success');
	} else {
		const failedTemplate = window.languageManager?.getMessage('TXT_RUN_FAILED', 'Failed to run program: {0}') || 'Failed to run program: {0}';
		const errDetail = message.error || 'unknown error';
		toast.show(failedTemplate.replace('{0}', errDetail), 'error', 5000);
	}
}

/**
 * 處理 TXT 連線設定載入回應
 * @param {Object} message - 設定訊息
 */
/** 密碼欄位哨兵值：表示後端已有儲存密碼，使用者未修改 */
const TXT_PASSWORD_SENTINEL = '••••••••';

function handleTxtConfigLoaded(message) {
	txtSshSetupDone = false;
	if (message.host) {
		window.txtConnectionHost_ = message.host;
	}
	// 填入 UI 表單（如果存在）
	const hostInput = document.getElementById('txtHostInput');
	const usernameInput = document.getElementById('txtUsernameInput');
	const passwordInput = document.getElementById('txtPasswordInput');
	const remotePathInput = document.getElementById('txtRemotePathInput');
	if (hostInput && message.host) hostInput.value = message.host;
	if (usernameInput && message.username) usernameInput.value = message.username;
	// 若後端已有密碼，填入哨兵值讓使用者知道密碼已儲存（不傳回真實密碼）
	if (passwordInput) {
		if (message.customPasswordSet) {
			// 使用者已自訂密碼：顯示哨兵值，讓使用者知道密碼已儲存
			passwordInput.value = TXT_PASSWORD_SENTINEL;
		} else {
			// 尚未自訂，使用預設密碼（ftc）—— 密碼欄留空，placeholder 說明即可
			passwordInput.value = '';
			passwordInput.placeholder = getTxtPasswordPlaceholder();
		}
	}
	if (remotePathInput && message.remotePath) remotePathInput.value = message.remotePath;
	updateTxtConnectionPanelTexts();
}

/**
 * 處理 TXT 連線測試結果
 * @param {Object} message - 測試結果訊息
 */
function handleTxtConnectionTestResult(message) {
	const statusEl = document.getElementById('txtConnectionStatus');
	if (statusEl) {
		statusEl.textContent = message.message;
		statusEl.className = 'txt-connection-status';
		statusEl.classList.add(message.success ? 'txt-status-ok' : 'txt-status-error');
	}
	if (message.sshSetupDone) {
		txtSshSetupDone = true;
	}
	updateTxtConnectionPanelTexts();
	const toastType = message.success ? 'success' : 'error';
	toast.show(message.message, toastType);
}

/**
 * 初始化範例瀏覽器按鈕與模態事件（T006）
 */
function initSampleBrowser() {
	const sampleButton = document.getElementById('sampleButton');
	const sampleModal = document.getElementById('sampleModal');
	const sampleModalClose = document.getElementById('sampleModalClose');

	if (sampleButton && window.languageManager) {
		sampleButton.title = window.languageManager.getMessage('SAMPLE_BROWSER_BUTTON_TITLE', 'Browse CyberBrick Samples');
	}

	if (sampleButton && sampleModal) {
		sampleButton.addEventListener('click', () => {
			// 若 modal 已開啟則略過
			if (sampleModal.open) return;

			// 顯示模態並啟動 spinner
			const sampleSpinner = document.getElementById('sampleSpinner');
			const sampleCardContainer = document.getElementById('sampleCardContainer');
			const sampleEmptyNotice = document.getElementById('sampleEmptyNotice');
			const sampleOfflineNotice = document.getElementById('sampleOfflineNotice');
			const sampleModalTitle = document.getElementById('sampleModalTitle');
			const sampleLoadingText = document.getElementById('sampleLoadingText');

			if (sampleModalTitle && window.languageManager) {
				sampleModalTitle.textContent = window.languageManager.getMessage('SAMPLE_BROWSER_TITLE', 'CyberBrick Samples');
			}
			if (sampleLoadingText && window.languageManager) {
				sampleLoadingText.textContent = window.languageManager.getMessage('SAMPLE_BROWSER_LOADING', 'Loading samples...');
			}
			if (sampleSpinner) sampleSpinner.style.display = 'flex';
			if (sampleCardContainer) sampleCardContainer.replaceChildren();
			if (sampleEmptyNotice) sampleEmptyNotice.style.display = 'none';
			if (sampleOfflineNotice) sampleOfflineNotice.style.display = 'none';

			showModalDialog(sampleModal);

			const hasBlocks = window.getBlocklyWorkspace().getAllBlocks(false).length > 0;
			vscode.postMessage({
				command: 'openSampleBrowserRequest',
				hasBlocks: hasBlocks,
			});
		});
	}

	if (sampleModalClose && sampleModal) {
		sampleModalClose.addEventListener('click', () => {
			closeModalDialog(sampleModal);
		});
	}

	// 點擊模態背景關閉
	if (sampleModal) {
		sampleModal.addEventListener('click', event => {
			if (event.target === sampleModal) {
				closeModalDialog(sampleModal);
			}
		});
	}
}

/**
 * 處理連接埠清單回應
 * @param {Object} message - 連接埠清單訊息
 */
function handlePortListResponse(message) {
	log.info('[blockly] 連接埠清單', { portCount: Array.isArray(message.ports) ? message.ports.length : 0, autoDetected: message.autoDetected });

	if (message.autoDetected) {
		uploadState.selectedPort = message.autoDetected;
		log.info(`[blockly] 自動偵測到 CyberBrick: ${message.autoDetected}`);
	}

	// TODO: 未來可以顯示連接埠選擇 UI
}

/**
 * 更新工作區中 ESP32 專屬積木的警告
 * @param {Blockly.WorkspaceSvg} workspace - Blockly 工作區實例
 * @param {string} boardId - 目前開發板 ID
 */
function updateEsp32BlockWarnings(workspace, boardId) {
	const warningId = 'esp32-board';
	const isESP32Board = boardId === 'esp32' || boardId === 'supermini';
	const rcBlockTypes = [
		'esp32_rc_receiver_init',
		'esp32_rc_wait_connection',
		'esp32_rc_is_connected',
		'esp32_rc_get_joystick',
		'esp32_rc_get_joystick_mapped',
		'esp32_rc_is_button_pressed',
	];
	// ESP32 專屬積木類型列表
	const esp32BlockTypes = [
		'esp32_wifi_connect',
		'esp32_wifi_disconnect',
		'esp32_wifi_status',
		'esp32_wifi_get_ip',
		'esp32_wifi_scan',
		'esp32_wifi_get_ssid',
		'esp32_wifi_get_rssi',
		'esp32_mqtt_setup',
		'esp32_mqtt_connect',
		'esp32_mqtt_publish',
		'esp32_mqtt_subscribe',
		'esp32_mqtt_loop',
		'esp32_mqtt_get_topic',
		'esp32_mqtt_get_message',
		'esp32_mqtt_status',
		'esp32_pwm_setup',
		...rcBlockTypes,
	];

	const warningMessage = window.languageManager
		? window.languageManager.getMessage('ESP32_ONLY_BLOCK_WARNING', '此積木僅支援 ESP32 系列開發板')
		: '此積木僅支援 ESP32 系列開發板';
	const rcWarningMessage = window.languageManager
		? window.languageManager.getMessage('ESP32_RC_ONLY_WARNING', '此 RC 積木僅支援 ESP32 DevKit')
		: '此 RC 積木僅支援 ESP32 DevKit';

	const blocks = workspace.getAllBlocks();
	const wifiRcConflict = boardId === 'esp32' &&
		blocks.some(block => block.type === 'esp32_rc_receiver_init' && block.isEnabled()) &&
		blocks.some(block => block.type === 'esp32_wifi_connect' && block.isEnabled());
	const wifiRcWarningMessage = window.languageManager
		? window.languageManager.getMessage('ESP32_RC_WIFI_COEXIST_WARNING', 'RC 初始化會斷開 Wi-Fi。請先初始化 RC，再連線至相同頻道的 Wi-Fi 基地台；頻道不同會使 RC 失聯。')
		: 'RC 初始化會斷開 Wi-Fi。請先初始化 RC，再連線至相同頻道的 Wi-Fi 基地台；頻道不同會使 RC 失聯。';

	// 遍歷工作區中所有積木
	blocks.forEach(block => {
		if (esp32BlockTypes.includes(block.type)) {
			if (rcBlockTypes.includes(block.type) ? boardId !== 'esp32' : !isESP32Board) {
				// 非 ESP32 板子：顯示警告
				block.setWarningText(rcBlockTypes.includes(block.type) ? rcWarningMessage : warningMessage, warningId);
			} else if (wifiRcConflict && (block.type === 'esp32_rc_receiver_init' || block.type === 'esp32_wifi_connect')) {
				block.setWarningText(wifiRcWarningMessage, warningId);
			} else {
				// ESP32 板子：移除警告
				block.setWarningText(null, warningId);
			}
		}
	});
	updateBlockPackWarnings(blocks, boardId);
}

/**
 * 積木包積木：非 ESP32 DevKit 顯示板型警告；標記 exclusive 的腳位被同一積木包的
 * 不同輸入（例如超音波的 TRIG 與 ECHO）或不同積木包共用時顯示衝突警告。
 * 同一積木包的同名腳位輸入視為同一個感測器，可以重複使用。
 */
function updateBlockPackWarnings(blocks, boardId) {
	if (!window.blockPacks) return;
	const packBlocks = blocks.filter(block => window.blockPacks.isPackBlockType(block.type));
	const boardWarning = formatBlockPackMessage(
		'BLOCK_PACK_BOARD_WARNING',
		'Block pack blocks only work on ESP32 DevKit. On this board they only generate a comment.'
	);
	const pinUsers = new Map();
	for (const block of packBlocks) {
		const packBlock = window.blockPacks.getPackBlockForType(block.type);
		const pack = window.blockPacks.getPackForType(block.type);
		if (!packBlock || !pack || !block.isEnabled()) continue;
		for (const input of packBlock.inputs || []) {
			if (input.kind !== 'pin' || !input.exclusive) continue;
			const pin = String(block.getFieldValue(input.name));
			if (!pinUsers.has(pin)) pinUsers.set(pin, []);
			pinUsers.get(pin).push({ block, role: `${pack.id}.${input.name}` });
		}
	}
	const conflicts = new Map();
	for (const [pin, users] of pinUsers) {
		if (new Set(users.map(user => user.role)).size < 2) continue;
		for (const { block } of users) conflicts.set(block, pin);
	}
	const placeholderWarning = formatBlockPackMessage(
		'BLOCK_PACK_PLACEHOLDER_WARNING',
		'Import the block pack again to restore this block. It does not generate code.'
	);
	for (const block of blocks) {
		if (window.blockPacks.isPlaceholderType(block.type)) block.setWarningText(placeholderWarning, 'block-pack-placeholder');
	}
	for (const block of packBlocks) {
		block.setWarningText(boardId === window.blockPacks.SUPPORTED_BOARD ? null : boardWarning, 'block-pack-board');
		block.setWarningText(
			conflicts.has(block)
				? formatBlockPackMessage(
						'BLOCK_PACK_PIN_CONFLICT_WARNING',
						'GPIO{0} is also used by another block pack input that needs the pin by itself.',
						conflicts.get(block)
					)
				: null,
			'block-pack-pin'
		);
	}
}

// ===== 積木包（ESP32） =====

const BLOCK_PACK_ERROR_FALLBACKS = {
	INVALID_JSON: 'The file is not valid JSON or is larger than 256 KB.',
	UNSUPPORTED_FORMAT_VERSION: 'This block pack format version is not supported.',
	MISSING_FIELD: 'A required field is missing.',
	INVALID_VALUE: 'A value has the wrong type, format, or range.',
	UNKNOWN_FIELD: 'The file has a field that block packs do not use.',
	UNSUPPORTED_BOARD: 'Block packs only support ESP32 DevKit (targets.esp32).',
	DUPLICATE_NAME: 'Two blocks or inputs use the same name.',
	LABEL_INPUT_MISMATCH: 'The label must use each input exactly once as {NAME}.',
	MISSING_TEMPLATE: 'A block has no ESP32 code template.',
	UNKNOWN_TEMPLATE_INPUT: 'A code template uses an input that the block does not have.',
	INVALID_LIB_DEP: 'Libraries must be written as owner/name@version. Web addresses are not allowed.',
	UNTRUSTED_WORKSPACE: 'This block pack needs libraries. Trust this workspace in VS Code before importing it.',
	UNKNOWN_COMPONENT: 'A block uses a component that this block pack does not define.',
	INVALID_FUNCTION: 'A block function has an invalid name or parameter, or a menu whose values are not 0, 1, 2, and so on.',
};

/** 積木包清單上零件內容不同、函式庫主版本衝突的提示（088） */
function blockPackNoticeText(notice, packs) {
	const names = notice.packs
		.map(id => packs.find(pack => pack.id === id))
		.filter(Boolean)
		.map(pack => window.blockPacks.localize(pack.category?.name, pack) || pack.id)
		.join(', ');
	return notice.code === 'COMPONENT_DIVERGED'
		? formatBlockPackMessage(
				'BLOCK_PACK_NOTICE_COMPONENT_DIVERGED',
				'The component {0} is different in {1}, so each block pack gets its own copy.',
				notice.component,
				names
			)
		: formatBlockPackMessage(
				'BLOCK_PACK_NOTICE_LIB_DEP_CONFLICT',
				'{1} need different major versions of {0}. Use the same version in each block pack.',
				notice.library,
				names
			);
}

function formatBlockPackMessage(key, fallback, ...args) {
	const text = window.languageManager ? window.languageManager.getMessage(key, fallback) : fallback;
	return args.reduce((result, value, index) => result.split(`{${index}}`).join(String(value)), text);
}

const blockPackManager = {
	requestSequence: 0,
	pendingImportId: null,
	pendingChange: null,
	previewWorkspace: null,
	toolboxSignatures: new WeakMap(),
	toolboxSyncScheduled: false,

	init() {
		const button = document.getElementById('blockPackButton');
		const modal = document.getElementById('blockPackModal');
		if (!button || !modal || !window.blockPacks) return;
		button.addEventListener('click', () => this.open());
		document.getElementById('blockPackModalClose').addEventListener('click', () => this.close());
		modal.addEventListener('keydown', event => {
			if (event.key === 'Escape') this.close();
		});
		document.getElementById('blockPackImportButton').addEventListener('click', () => this.requestImport());
		document.getElementById('blockPackDesignButton')?.addEventListener('click', () => this.openDesigner(null));
		document.getElementById('blockPackConfirmButton').addEventListener('click', () => this.confirmPreview());
		document.getElementById('blockPackCancelButton').addEventListener('click', () => this.cancelPreview());
		window.addEventListener('blockPacksLoaded', event => this.onPacksLoaded(event.detail && event.detail.workspace));
		this.updateTexts();
	},

	workspace() {
		return window.blocklyRuntime.getWorkspace();
	},

	updateTexts() {
		const setText = (id, key, fallback) => {
			const element = document.getElementById(id);
			if (element) element.textContent = formatBlockPackMessage(key, fallback);
		};
		const button = document.getElementById('blockPackButton');
		if (button) button.title = formatBlockPackMessage('BLOCK_PACK_BUTTON_TITLE', 'Block packs');
		setText('blockPackModalTitle', 'BLOCK_PACK_TITLE', 'Block packs');
		setText(
			'blockPackIntro',
			'BLOCK_PACK_INTRO',
			'A block pack adds blocks for a sensor or module, made by a teacher or the community. It is saved in this project, so anyone who opens the project gets the same blocks. Block packs work on ESP32 DevKit.'
		);
		setText('blockPackImportButton', 'BLOCK_PACK_IMPORT', 'Import block pack…');
		setText('blockPackDesignButton', 'BLOCK_DESIGNER_NEW', 'Design new blocks');
		setText('blockPackInstalledTitle', 'BLOCK_PACK_INSTALLED', 'In this project');
		setText('blockPackEmpty', 'BLOCK_PACK_EMPTY', 'No block packs yet.');
		setText('blockPackPreviewCodeTitle', 'BLOCK_PACK_CODE_TITLE', 'Code it generates (with default values)');
		setText('blockPackCancelButton', 'BLOCK_PACK_CANCEL', 'Cancel');
	},

	/** 實驗性設定 singular-blockly.experimental.blockPacks 開啟時才顯示入口與工具箱分類 */
	isEnabled() {
		return document.getElementById('blockPackContainer')?.dataset.enabled === 'true';
	},

	updateVisibility(boardId) {
		const visible = this.isEnabled() && boardId === window.blockPacks?.SUPPORTED_BOARD;
		const container = document.getElementById('blockPackContainer');
		if (container) container.style.display = visible ? 'flex' : 'none';
		if (!visible) this.close();
	},

	open() {
		this.updateTexts();
		this.showListView();
		this.renderList();
		document.getElementById('blockPackModal').style.display = 'block';
		(document.getElementById('blockPackDesignButton') || document.getElementById('blockPackImportButton')).focus();
	},

	/** 關閉積木包清單並開啟圖形化設計器；pack 為 null 時建立新分類 */
	openDesigner(pack) {
		if (!window.blockDesigner) return;
		this.close();
		window.blockDesigner.open(pack);
	},

	close() {
		const modal = document.getElementById('blockPackModal');
		if (!modal || modal.style.display === 'none') return;
		this.disposePreview(true);
		this.pendingImportId = null;
		this.pendingChange = null;
		modal.style.display = 'none';
		document.getElementById('blockPackButton')?.focus();
	},

	showListView() {
		document.getElementById('blockPackListView').hidden = false;
		document.getElementById('blockPackPreviewView').hidden = true;
	},

	installedSummaries() {
		return window.blockPacks.getPacks(this.workspace()).map(pack => ({
			id: pack.id,
			version: pack.version,
			blocks: pack.blocks.map(block => block.name),
		}));
	},

	renderList() {
		const list = document.getElementById('blockPackList');
		const packs = window.blockPacks.getPacks(this.workspace());
		list.textContent = '';
		document.getElementById('blockPackEmpty').hidden = packs.length > 0;
		const notices = window.blockPacks.packNotices(packs);
		for (const pack of packs) {
			const item = document.createElement('li');
			item.className = 'block-pack-item';
			const colour = window.blockPacks.packColour(pack);
			item.style.borderLeftColor = typeof colour === 'string' ? colour : `hsl(${colour}, 45%, 55%)`;
			const info = document.createElement('div');
			info.className = 'block-pack-item-info';
			const name = document.createElement('div');
			name.className = 'block-pack-item-name';
			name.textContent = window.blockPacks.localize(pack.category?.name, pack) || pack.id;
			const meta = document.createElement('div');
			meta.className = 'block-pack-item-meta';
			meta.textContent = formatBlockPackMessage(
				'BLOCK_PACK_ITEM_META',
				'{0} · version {1} · blocks: {2} · in use: {3}',
				pack.id,
				pack.version,
				pack.blocks.length,
				window.blockPacks.countPackBlocks(this.workspace(), pack.id)
			);
			info.append(name, meta);
			for (const notice of notices.filter(entry => entry.packs.includes(pack.id))) {
				const line = document.createElement('div');
				line.className = 'block-pack-item-meta';
				line.textContent = blockPackNoticeText(notice, packs);
				info.append(line);
			}
			const remove = document.createElement('button');
			remove.type = 'button';
			remove.className = 'block-pack-remove';
			remove.textContent = formatBlockPackMessage('BLOCK_PACK_REMOVE', 'Remove');
			remove.addEventListener('click', () => this.requestRemove(pack));
			item.append(info);
			const editable = Boolean(window.blockDesigner?.canEdit(pack));
			if (!editable) {
				// 說明為什麼只有移除：設計器無法還原這個積木包（例如手寫的程式碼片段）
				const hint = document.createElement('div');
				hint.className = 'block-pack-item-meta';
				hint.textContent = formatBlockPackMessage(
					'BLOCK_PACK_NOT_EDITABLE',
					'Not made in the block designer and cannot be opened there. Edit its .sbpack.json file and import it again.'
				);
				info.append(hint);
			}
			if (editable) {
				const edit = document.createElement('button');
				edit.type = 'button';
				edit.className = 'block-pack-secondary';
				edit.textContent = formatBlockPackMessage('BLOCK_DESIGNER_EDIT', 'Edit');
				edit.addEventListener('click', () => this.openDesigner(pack));
				item.append(edit);
			}
			item.append(remove);
			list.appendChild(item);
		}
	},

	nextRequestId() {
		this.requestSequence += 1;
		return `blockpack-${Date.now()}-${this.requestSequence}`;
	},

	requestImport() {
		this.showErrors(null);
		this.pendingImportId = this.nextRequestId();
		vscode.postMessage({ command: 'importBlockPack', requestId: this.pendingImportId, installed: this.installedSummaries() });
	},

	showErrors(message) {
		const box = document.getElementById('blockPackErrors');
		box.textContent = '';
		if (!message || !Array.isArray(message.errors) || message.errors.length === 0) {
			box.hidden = true;
			return;
		}
		const title = document.createElement('div');
		title.textContent = formatBlockPackMessage('BLOCK_PACK_ERROR_TITLE', '{0} could not be imported:', message.sourceName || '');
		const list = document.createElement('ul');
		for (const error of message.errors.slice(0, 10)) {
			const item = document.createElement('li');
			const code = String(error.code || '');
			item.append(formatBlockPackMessage(`BLOCK_PACK_ERROR_${code}`, BLOCK_PACK_ERROR_FALLBACKS[code] || code));
			if (error.path) {
				const location = document.createElement('code');
				location.textContent = ` (${error.path})`;
				item.append(location);
			}
			list.appendChild(item);
		}
		box.append(title, list);
		box.hidden = false;
	},

	handleMessage(message) {
		if (message.command === 'blockPackReady' && message.requestId === this.pendingImportId) {
			this.pendingImportId = null;
			this.showPreview(message);
		} else if (message.command === 'blockPackRejected' && message.requestId === this.pendingImportId) {
			this.pendingImportId = null;
			if (!message.cancelled) this.showErrors(message);
		}
	},

	showPreview(message) {
		const pack = message.pack;
		if (!pack || !window.blockPacks.normalizeSnapshot({ packs: [pack] }).length) return;
		this.pendingChange = message;
		const name = window.blockPacks.localize(pack.category?.name, pack) || pack.id;
		document.getElementById('blockPackPreviewTitle').textContent = formatBlockPackMessage(
			'BLOCK_PACK_PREVIEW_TITLE',
			'Preview: {0} (version {1})',
			name,
			pack.version
		);
		const changeText =
			message.change === 'update'
				? formatBlockPackMessage('BLOCK_PACK_CHANGE_UPDATE', 'This replaces version {0} in the project.', message.previousVersion)
				: message.change === 'same'
					? formatBlockPackMessage(
							'BLOCK_PACK_CHANGE_SAME',
							'Version {0} is already in the project. Importing it again replaces the saved copy.',
							pack.version
						)
					: formatBlockPackMessage('BLOCK_PACK_CHANGE_NEW', 'This block pack will be added to the project.');
		document.getElementById('blockPackPreviewChange').textContent = changeText;
		document.getElementById('blockPackPreviewCode').textContent = window.blockPacks.previewCode(pack);
		const libDeps = pack.targets?.esp32?.libDeps || [];
		const deps = document.getElementById('blockPackPreviewDeps');
		deps.hidden = libDeps.length === 0;
		deps.textContent = formatBlockPackMessage('BLOCK_PACK_LIBDEPS', 'Libraries downloaded when you build: {0}', libDeps.join(', '));
		document.getElementById('blockPackConfirmButton').textContent =
			message.change === 'new'
				? formatBlockPackMessage('BLOCK_PACK_ADD', 'Add to project')
				: formatBlockPackMessage('BLOCK_PACK_UPDATE', 'Update');
		document.getElementById('blockPackListView').hidden = true;
		document.getElementById('blockPackPreviewView').hidden = false;
		this.renderPreviewBlocks(pack);
		document.getElementById('blockPackConfirmButton').focus();
	},

	renderPreviewBlocks(pack) {
		this.disposePreview(false);
		const others = window.blockPacks.getPacks(this.workspace()).filter(existing => existing.id !== pack.id);
		window.blockPacks.activatePacks([...others, pack]);
		const container = document.getElementById('blockPackPreviewBlocks');
		this.previewWorkspace = Blockly.inject(container, {
			readOnly: true,
			renderer: 'thrasos',
			media: window.BLOCKLY_MEDIA_URL,
			theme: currentTheme === 'dark' ? window.SingularBlocklyDarkTheme : window.SingularBlocklyTheme,
			move: { scrollbars: true, drag: true, wheel: true },
			zoom: { startScale: 0.85 },
		});
		// inject 會把預覽設成 Blockly 主工作區，改回編輯器的工作區
		Blockly.common.setMainWorkspace(this.workspace());
		let y = 16;
		const [category] = window.blockPacks.toolboxCategories([pack]);
		for (const item of category.contents) {
			const block = this.previewWorkspace.newBlock(item.type);
			for (const [field, value] of Object.entries(item.fields || {})) block.setFieldValue(value, field);
			block.initSvg();
			block.render();
			block.moveBy(16, y);
			y += block.getHeightWidth().height + 16;
		}
	},

	disposePreview(restoreRegistry) {
		if (this.previewWorkspace) {
			this.previewWorkspace.dispose();
			this.previewWorkspace = null;
			document.getElementById('blockPackPreviewBlocks').textContent = '';
		}
		if (restoreRegistry) window.blockPacks.activatePacks(window.blockPacks.getPacks(this.workspace()));
	},

	cancelPreview() {
		this.pendingChange = null;
		this.disposePreview(true);
		this.showListView();
		this.renderList();
	},

	/** 會讓專案裡的積木變成佔位積木時，先在頁面內確認，否則直接執行 */
	async confirmThen(kind, pack, affectedBlocks, onConfirmed) {
		if (affectedBlocks <= 0) {
			onConfirmed();
			return;
		}
		const packName = window.blockPacks.localize(pack.category?.name, pack) || pack.id;
		const isRemove = kind === 'remove';
		const confirmed = await showConfirmDialog({
			message: isRemove
				? formatBlockPackMessage(
						'BLOCK_PACK_REMOVE_CONFIRM',
						'Remove the block pack "{0}"? Blocks in this project that become placeholders: {1}. Import the block pack again to restore them.',
						packName,
						String(affectedBlocks)
					)
				: formatBlockPackMessage(
						'BLOCK_PACK_UPDATE_CONFIRM',
						'Update the block pack "{0}"? Blocks that the new version no longer has become placeholders: {1}.',
						packName,
						String(affectedBlocks)
					),
			confirmLabel: isRemove
				? formatBlockPackMessage('BLOCK_PACK_REMOVE', 'Remove')
				: formatBlockPackMessage('BLOCK_PACK_UPDATE', 'Update'),
			destructive: true,
		});
		if (confirmed) {
			onConfirmed();
		}
	},

	confirmPreview() {
		const message = this.pendingChange;
		if (!message) return;
		const pack = message.pack;
		const affected = message.removedBlocks?.length
			? window.blockPacks.countPackBlocks(this.workspace(), pack.id, message.removedBlocks)
			: 0;
		this.confirmThen('update', pack, affected, () => {
			const installed = { ...pack, importedAt: new Date().toISOString(), sourceName: message.sourceName };
			const others = window.blockPacks.getPacks(this.workspace()).filter(existing => existing.id !== pack.id);
			const packs = message.change === 'new' ? [...others, installed] : window.blockPacks.getPacks(this.workspace()).map(existing => (existing.id === pack.id ? installed : existing));
			this.pendingChange = null;
			this.disposePreview(false);
			// 更新、或專案中已有此積木包的佔位積木時，重新載入讓積木重建或還原
			this.applyPacks(packs, message.change !== 'new' || window.blockPacks.countPackBlocks(this.workspace(), pack.id) > 0);
			toast.show(formatBlockPackMessage('BLOCK_PACK_IMPORTED', 'Block pack "{0}" is ready in the toolbox.', window.blockPacks.localize(pack.category?.name, pack) || pack.id));
			this.showListView();
			this.renderList();
		});
	},

	requestRemove(pack) {
		const affected = window.blockPacks.countPackBlocks(this.workspace(), pack.id);
		this.confirmThen('remove', pack, affected, () => {
			const packs = window.blockPacks.getPacks(this.workspace()).filter(existing => existing.id !== pack.id);
			this.applyPacks(packs, affected > 0);
			toast.show(formatBlockPackMessage('BLOCK_PACK_REMOVED', 'Removed block pack "{0}".', window.blockPacks.localize(pack.category?.name, pack) || pack.id));
			this.renderList();
		});
	},

	/**
	 * 套用新的積木包清單；會影響既有積木（更新或移除）時重新載入工作區，
	 * 讓積木重新初始化並把缺定義的積木換成佔位積木。
	 */
	applyPacks(packs, reloadBlocks) {
		const workspace = this.workspace();
		if (!workspace) return;
		if (reloadBlocks) {
			const state = Blockly.serialization.workspaces.save(workspace);
			if (packs.length > 0) state.customBlocks = { formatVersion: 1, packs };
			else delete state.customBlocks;
			window.reloadBlocklyWorkspaceForBlockPacks(state);
		} else {
			window.blockPacks.setPacks(workspace, packs);
		}
		this.onPacksLoaded(workspace);
		updateEsp32BlockWarnings(workspace, window.getCurrentBoard());
		window.saveBlocklyWorkspaceState?.();
	},

	/** 主工作區的積木包清單或語系改變時重新整理工具箱 */
	onPacksLoaded(workspace) {
		if (!workspace || workspace !== this.workspace() || this.toolboxSyncScheduled) return;
		this.toolboxSyncScheduled = true;
		// 載入時 serializer 會先 clear 再 load，等這一輪完成後再比較
		setTimeout(() => {
			this.toolboxSyncScheduled = false;
			if (workspace !== this.workspace()) return;
			const signature = JSON.stringify([
				window.languageManager?.currentLanguage,
				window.blockPacks.getPacks(workspace).map(pack => [pack.id, pack.version, pack.importedAt]),
			]);
			if (this.toolboxSignatures.get(workspace) === signature) return;
			this.toolboxSignatures.set(workspace, signature);
			updateToolboxForBoard(workspace, window.getCurrentBoard());
		}, 0);
	},
};

// ===== Serial Monitor 功能 =====

/**
 * Serial Monitor 狀態
 */
const monitorState = {
	isRunning: false,
	isConnecting: false,
	currentPort: null,
	mode: /** @type {'usb'|'wifi'|null} */ (null),
};

/**
 * 初始化 Monitor 按鈕事件
 */
function initMonitorButton() {
	const monitorBtn = document.getElementById('monitorBtn');
	if (!monitorBtn) return;

	// 移除舊的事件監聽器（避免重複綁定）
	monitorBtn.replaceWith(monitorBtn.cloneNode(true));
	const newMonitorBtn = document.getElementById('monitorBtn');

	newMonitorBtn.addEventListener('click', toggleMonitor);
	updateMonitorButtonVisibility();
	updateMonitorButtonState();
}

/**
 * 根據板子類型顯示/隱藏 Monitor 按鈕
 * Monitor 對所有有效開發板（Arduino + MicroPython）都可用
 */
function updateMonitorButtonVisibility() {
	const monitorContainer = document.getElementById('monitorContainer');
	if (!monitorContainer) return;

	const currentBoard = window.currentBoard || 'none';

	// 對所有有效開發板顯示 Monitor 按鈕（不只是 CyberBrick）
	const shouldShow = currentBoard !== 'none';

	monitorContainer.style.display = shouldShow ? 'flex' : 'none';

	log.info('[Monitor] Button visibility updated:', {
		board: currentBoard,
		visible: shouldShow,
	});
}

/**
 * 切換 Monitor 狀態
 */
function toggleMonitor() {
	const currentBoard = window.currentBoard || 'none';
	if (monitorState.isConnecting) {
		return;
	}

	if (monitorState.isRunning) {
		vscode.postMessage({ command: 'stopMonitor' });
	} else {
		vscode.postMessage({ command: 'startMonitor', board: currentBoard });
	}
}

/**
 * 處理 Monitor 連線中訊息
 * @param {Object} message - 訊息物件
 */
function handleMonitorConnecting(message) {
	monitorState.isConnecting = true;
	monitorState.isRunning = false;
	monitorState.currentPort = message.port || null;
	monitorState.mode = null;
	updateMonitorButtonState();

	log.info('[blockly] Monitor 連線中', { port: message.port, mode: monitorState.mode });
}

/**
 * 處理 Monitor 已啟動訊息
 * @param {Object} message - 訊息物件
 */
function handleMonitorStarted(message) {
	monitorState.isConnecting = false;
	monitorState.isRunning = true;
	monitorState.currentPort = message.port;
	monitorState.mode = 'usb';
	updateMonitorButtonState();

	const connectedMsg = window.languageManager?.getMessage('MONITOR_CONNECTED', '已連接到 {0}');
	const displayMsg = connectedMsg ? connectedMsg.replace('{0}', message.port) : `Connected to ${message.port}`;
	toast.show(displayMsg, 'success');

	log.info('[blockly] Monitor 已啟動', { port: message.port, mode: monitorState.mode });
}

/**
 * 處理 Monitor 已停止訊息
 * @param {Object} message - 訊息物件
 */
function handleMonitorStopped(message) {
	monitorState.isConnecting = false;
	monitorState.isRunning = false;
	monitorState.currentPort = null;
	monitorState.mode = null;
	updateMonitorButtonState();
	if (message.reason !== 'upload_started') {
		toast.hide();
	}

	if (message.reason === 'device_disconnected') {
		const disconnectedMsg = window.languageManager?.getMessage('MONITOR_DEVICE_DISCONNECTED', 'CyberBrick 裝置已斷線');
		toast.show(disconnectedMsg, 'warning');
	}

	log.info('[blockly] Monitor 已停止', { reason: message.reason });
}

/**
 * 處理 Monitor 錯誤訊息
 * @param {Object} message - 訊息物件
 */
function handleMonitorError(message) {
	monitorState.isConnecting = false;
	monitorState.isRunning = false;
	monitorState.currentPort = null;
	monitorState.mode = null;
	updateMonitorButtonState();

	// 根據錯誤代碼取得本地化訊息
	let errorMsg;
	if (typeof message.error === 'string' && message.error.trim()) {
		errorMsg = message.error;
	} else if (message.error?.code === 'DEVICE_NOT_FOUND') {
		errorMsg = window.languageManager?.getMessage('MONITOR_DEVICE_NOT_FOUND', '找不到 CyberBrick 裝置');
	} else if (message.error?.code === 'MPREMOTE_NOT_INSTALLED') {
		errorMsg = message.error?.message || 'mpremote not installed';
	} else {
		errorMsg = window.languageManager?.getMessage('MONITOR_CONNECTION_FAILED', '無法連接到裝置');
	}

	toast.show(errorMsg, 'error');
	log.error('[blockly] Monitor 錯誤', message.error);
}

/**
 * 更新 Monitor 按鈕狀態
 */
function updateMonitorButtonState() {
	const monitorBtn = document.getElementById('monitorBtn');
	if (!monitorBtn) return;
	const setAccessibleLabel = label => {
		monitorBtn.title = label;
		monitorBtn.setAttribute('aria-label', label);
	};

	monitorBtn.classList.remove('active', 'connecting');
	monitorBtn.setAttribute('aria-busy', monitorState.isConnecting ? 'true' : 'false');
	monitorBtn.setAttribute('aria-disabled', monitorState.isConnecting ? 'true' : 'false');

	if (monitorState.isConnecting) {
		monitorBtn.classList.add('connecting');
		setAccessibleLabel(window.languageManager?.getMessage('MONITOR_STARTING', '正在連接裝置...') || 'Starting Monitor...');
		return;
	}

	if (monitorState.isRunning) {
		monitorBtn.classList.add('active');
		setAccessibleLabel(window.languageManager?.getMessage('MONITOR_BUTTON_STOP_TITLE', '關閉 Monitor') || 'Stop Monitor');
	} else {
		monitorBtn.classList.remove('active');
		setAccessibleLabel(window.languageManager?.getMessage('MONITOR_BUTTON_TITLE', '開啟 Monitor') || 'Open Monitor');
	}
}

// ── TXT I/O Test Panel Dialog ──────────────────────────────────────────────

/** 上一筆回應結束後等待這麼久再發下一筆 I/O 輪詢請求（ms）。設為 0 讓輪詢速率取決於網路來回時間 */
const TXT_POLL_INTERVAL_MS = 0;

const txtTestState = {
	pollTimer: null,
	reconnectTimer: null,
	polling: false,
	failureCount: 0,
	motorDir: [1, 1, 1, 1],   // 1=Forward, -1=Backward
	motorSpeed: [0, 0, 0, 0], // absolute 0-512
	outputOn: [false, false, false, false, false, false, false, false],
	sensorTypes: ['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'BUTTON'],
};

function initTxtTestDialog() {
	const dialog = document.getElementById('txtTestPanelDialog');
	if (!dialog) return;

	// Build Motors UI (M1–M4)
	const motorsEl = document.getElementById('txtTestMotors');
	if (motorsEl) {
		motorsEl.replaceChildren();
		for (let i = 1; i <= 4; i++) {
			const row = document.createElement('div');
			row.className = 'txt-motor-row';
			row.innerHTML = `<span class="txt-motor-label">M${i}</span>
<input type="range" class="txt-motor-slider" id="txtMotorSlider${i}" min="0" max="512" value="0">
<button class="txt-motor-dir" id="txtMotorDir${i}" data-motor="${i}"></button>
<span class="txt-motor-value" id="txtMotorVal${i}">0</span>`;
			motorsEl.appendChild(row);

			const slider = document.getElementById(`txtMotorSlider${i}`);
			const dirBtn = document.getElementById(`txtMotorDir${i}`);

			slider.addEventListener('change', () => {
				txtTestState.motorSpeed[i - 1] = parseInt(slider.value, 10);
				sendMotor(i);
				updateMotorDisplay(i);
			});
			slider.addEventListener('input', () => {
				document.getElementById(`txtMotorVal${i}`).textContent = slider.value;
			});
			dirBtn.addEventListener('click', () => {
				txtTestState.motorDir[i - 1] *= -1;
				sendMotor(i);
				updateMotorDisplay(i);
			});
			updateMotorDisplay(i);
		}
	}

	// Build Outputs UI (O1–O8)
	const outputsEl = document.getElementById('txtTestOutputs');
	if (outputsEl) {
		outputsEl.replaceChildren();
		for (let i = 1; i <= 8; i++) {
			const btn = document.createElement('button');
			btn.className = 'txt-output-btn';
			btn.id = `txtOutputBtn${i}`;
			btn.dataset.output = i;
			btn.textContent = `O${i}`;
			btn.addEventListener('click', () => {
				txtTestState.outputOn[i - 1] = !txtTestState.outputOn[i - 1];
				btn.classList.toggle('active', txtTestState.outputOn[i - 1]);
				vscode.postMessage({ command: 'txtTestSetOutput', output: i, level: txtTestState.outputOn[i - 1] ? 512 : 0 });
			});
			outputsEl.appendChild(btn);
		}
	}

	// Build Inputs UI (I1–I8)
	const inputsEl = document.getElementById('txtTestInputs');
	if (inputsEl) {
		inputsEl.replaceChildren();
		const sensorOptions = getTxtSensorOptions();
		const optionsHtml = sensorOptions.map(o => `<option value="${o.value}">${o.label}</option>`).join('');
		for (let i = 1; i <= 8; i++) {
			const box = document.createElement('div');
			box.className = 'txt-input-box';
			box.innerHTML = `<span>I${i}</span><select class="txt-input-sensor-select" id="txtInputSensorSelect${i}">${optionsHtml}</select><div class="txt-input-value" id="txtInputVal${i}">—</div>`;
			inputsEl.appendChild(box);
			const select = document.getElementById(`txtInputSensorSelect${i}`);
			select.value = txtTestState.sensorTypes[i - 1] || 'BUTTON';
			select.addEventListener('change', () => {
				txtTestState.sensorTypes[i - 1] = select.value;
				vscode.postMessage({ command: 'txtTestSetSensorConfig', sensorTypes: [...txtTestState.sensorTypes] });
			});
		}
	}

	// Stop All button
	const stopAllBtn = document.getElementById('txtTestStopAllBtn');
	if (stopAllBtn) {
		stopAllBtn.addEventListener('click', () => {
			txtTestState.motorSpeed = [0, 0, 0, 0];
			txtTestState.outputOn = [false, false, false, false, false, false, false, false];
			for (let i = 1; i <= 4; i++) {
				const slider = document.getElementById(`txtMotorSlider${i}`);
				if (slider) slider.value = 0;
				updateMotorDisplay(i);
			}
			for (let i = 1; i <= 8; i++) {
				const btn = document.getElementById(`txtOutputBtn${i}`);
				if (btn) btn.classList.remove('active');
			}
			vscode.postMessage({ command: 'txtTestStopAll' });
		});
	}

	// Close button
	const closeBtn = document.getElementById('txtTestCloseBtn');
	if (closeBtn) {
		closeBtn.addEventListener('click', closeTxtTestDialog);
	}


	// Close on backdrop click
	dialog.addEventListener('click', (e) => {
		if (e.target === dialog) closeTxtTestDialog();
	});

	// 套用目前語言到面板文字
	updateTxtTestPanelTexts();
}

function openTxtTestDialog() {
	const dialog = document.getElementById('txtTestPanelDialog');
	if (!dialog) return;
	if (dialog.open) { dialog.focus(); return; } // singleton guard
	// 若使用者程式正在 TXT 上執行，先停止它，讓 Test Panel 取得控制權
	if (uploadState.txtRunning) {
		log.info('[TXT] 開啟 Test Panel，停止執行中的程式');
		const operationId = uploadState.activeTxtOperationId;
		uploadState.stoppingTxtOperationId = operationId;
		vscode.postMessage({ command: 'txtStopExecution', operationId });
		setUploadButtonState('txt-ready');
	}
	txtTestState.failureCount = 0;
	txtTestState.motorSpeed = [0, 0, 0, 0];
	txtTestState.motorDir = [1, 1, 1, 1];
	txtTestState.outputOn = [false, false, false, false, false, false, false, false];
	// sensorTypes 不在此重置——Extension 重啟時 txtTestState 初始值即為全 BUTTON，
	// 同一 session 中重開 dialog 則保留使用者先前的選擇。
	updateTxtTestStatus('connecting');
	dialog.showModal();
	vscode.postMessage({ command: 'txtTestDialogOpen' });
	// 不在此處立即開始 polling；等 txtInstallRuntimeDone success 後再啟動，
	// 避免 io_server.py 尚未啟動時 poll 失敗導致 failureCount 耗盡。
}

function closeTxtTestDialog() {
	const dialog = document.getElementById('txtTestPanelDialog');
	if (!dialog || !dialog.open) return;
	stopTxtTestPolling();
	vscode.postMessage({ command: 'txtTestDialogClose' });
	dialog.close();
}

function sendMotor(motor) {
	const speed = txtTestState.motorSpeed[motor - 1] * txtTestState.motorDir[motor - 1];
	vscode.postMessage({ command: 'txtTestSetMotor', motor, speed });
}

function updateMotorDisplay(motor) {
	const dir = txtTestState.motorDir[motor - 1];
	const speed = txtTestState.motorSpeed[motor - 1];
	const dirBtn = document.getElementById(`txtMotorDir${motor}`);
	const valEl = document.getElementById(`txtMotorVal${motor}`);
	const slider = document.getElementById(`txtMotorSlider${motor}`);
	if (dirBtn) {
		dirBtn.textContent = dir > 0
			? (window.languageManager?.getMessage('TXT_TEST_MOTOR_FWD', '▶ Fwd') || '▶ Fwd')
			: (window.languageManager?.getMessage('TXT_TEST_MOTOR_BWD', '◀ Bwd') || '◀ Bwd');
		dirBtn.classList.toggle('backward', dir < 0);
	}
	if (valEl) valEl.textContent = speed;
	if (slider) slider.value = speed;
}

function startTxtTestPolling() {
	stopTxtTestPolling();
	txtTestState.polling = true;
	schedulePoll();
}

/**
 * 排程下一次 I/O 輪詢。只在上一筆回應（txtTestIoUpdate / txtTestPollFailed）
 * 收到後才呼叫，確保不會同時發出多筆請求。
 */
function schedulePoll() {
	if (!txtTestState.polling) return;
	txtTestState.pollTimer = setTimeout(() => {
		txtTestState.pollTimer = null;
		if (txtTestState.polling) {
			vscode.postMessage({ command: 'txtTestPollIo' });
		}
	}, TXT_POLL_INTERVAL_MS);
}

function stopTxtTestPolling() {
	txtTestState.polling = false;
	if (txtTestState.pollTimer !== null) {
		clearTimeout(txtTestState.pollTimer);
		txtTestState.pollTimer = null;
	}
	if (txtTestState.reconnectTimer !== null) {
		clearTimeout(txtTestState.reconnectTimer);
		txtTestState.reconnectTimer = null;
	}
}

function pauseTxtTestPolling() {
	stopTxtTestPolling();
	updateTxtTestStatus('paused');
}

function resumeTxtTestPolling() {
	const dialog = document.getElementById('txtTestPanelDialog');
	if (dialog && dialog.open) {
		txtTestState.failureCount = 0;
		updateTxtTestStatus('connected');
		startTxtTestPolling();
	}
}

function updateTxtTestStatus(status) {
	const dot = document.getElementById('txtTestStatusDot');
	const text = document.getElementById('txtTestStatusText');
	if (!dot || !text) return;
	dot.className = 'txt-test-status-dot';
	if (status === 'connected') {
		dot.classList.add('connected');
		text.textContent = window.languageManager?.getMessage('TXT_TEST_STATUS_CONNECTED', 'Connected') || 'Connected';
	} else if (status === 'disconnected') {
		dot.classList.add('disconnected');
		text.textContent = window.languageManager?.getMessage('TXT_TEST_STATUS_DISCONNECTED', 'Disconnected') || 'Disconnected';
	} else if (status === 'paused') {
		dot.classList.add('paused');
		text.textContent = window.languageManager?.getMessage('TXT_TEST_STATUS_PAUSED', 'Paused') || 'Paused';
	} else {
		text.textContent = window.languageManager?.getMessage('TXT_TEST_STATUS_CONNECTING', 'Connecting…') || 'Connecting…';
	}
}

function handleTxtTestIoUpdate(snapshot) {
	if (!snapshot) return;
	txtTestState.failureCount = 0;
	updateTxtTestStatus('connected');
	// 只更新輸入感測器（I1–I8）；馬達與輸出由使用者操作直接控制，
	// 不從伺服器快照覆蓋，避免因 poll 早於 command 回應而閃跳。
	if (Array.isArray(snapshot.inputs)) {
		snapshot.inputs.forEach((val, idx) => {
			const el = document.getElementById(`txtInputVal${idx + 1}`);
			if (el) {
				const sType = Array.isArray(txtTestState.sensorTypes) ? txtTestState.sensorTypes[idx] : 'BUTTON';
				el.textContent = sType === 'ULTRASONIC' ? val + ' cm' : String(val);
			}
		});
	}
	// 收到回應後才排程下一次輪詢（sequential polling）
	schedulePoll();
}

function handleTxtTestPollFailure() {
	txtTestState.failureCount++;
	if (txtTestState.failureCount >= 3) {
		// 連續失敗 3 次：停止輪詢，3 秒後自動重連
		stopTxtTestPolling();
		updateTxtTestStatus('disconnected');
		txtTestState.reconnectTimer = setTimeout(() => {
			txtTestState.reconnectTimer = null;
			const dialog = document.getElementById('txtTestPanelDialog');
			if (dialog && dialog.open) {
				txtTestState.failureCount = 0;
				updateTxtTestStatus('connecting');
				vscode.postMessage({ command: 'txtTestDialogOpen' });
			}
		}, 3000);
	} else {
		// 短暫失敗時仍繼續輪詢
		schedulePoll();
	}
}

/**
 * 感測器設定 POST 失敗時：在對應的值欄位顯示錯誤標記，不中斷連線。
 * @param {string} errorMsg
 */
function handleTxtTestSensorConfigFailed(errorMsg) {
	log.warn('[TXT] sensor_config failed:', errorMsg);
	// 找出所有切換成 ULTRASONIC 的 port，在值欄位顯示 '!' 提示設定未生效
	for (let i = 1; i <= 8; i++) {
		if (txtTestState.sensorTypes[i - 1] === 'ULTRASONIC') {
			const el = document.getElementById(`txtInputVal${i}`);
			if (el) el.textContent = '!';
		}
	}
}

// Bind txtTestPanelButton after DOM ready (may be called before initTxtConnectionPanel)
document.addEventListener('DOMContentLoaded', () => {
	initTxtTestDialog();
	const panelBtn = document.getElementById('txtTestPanelButton');
	if (panelBtn) panelBtn.addEventListener('click', openTxtTestDialog);
});
