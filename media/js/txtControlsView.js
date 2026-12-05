/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * TXT 虛擬控制面板的唯讀畫法，預覽頁和比較頁共用。
 * 只負責把存檔裡的按鈕資料整理好、畫成不能按也不能改的按鈕；面板的開關、寬度由各頁自己管。
 */
(function () {
	const MIN_BUTTON_WIDTH = 72;
	const MIN_BUTTON_HEIGHT = 40;
	const DEFAULT_BUTTON_STYLES = {
		light: { backgroundColor: '#005a9e', textColor: '#ffffff' },
		dark: { backgroundColor: '#ffca28', textColor: '#1f1f1f' },
	};

	const styleApi = () => window.txtVirtualControlsContrast || null;
	const num = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
	const str = (value, fallback = '') => (typeof value === 'string' ? value : fallback);

	function themeMode(theme) {
		const api = styleApi();
		if (api && typeof api.normalizeThemeMode === 'function') {
			return api.normalizeThemeMode(theme);
		}
		return theme === 'dark' ? 'dark' : 'light';
	}

	function defaultButtonStyle(theme) {
		const api = styleApi();
		if (api && typeof api.getDefaultButtonStyle === 'function') {
			return api.getDefaultButtonStyle(theme);
		}
		return { ...(DEFAULT_BUTTON_STYLES[themeMode(theme)] || DEFAULT_BUTTON_STYLES.light) };
	}

	function color(value, fallback) {
		const api = styleApi();
		if (api && typeof api.normalizeHexColor === 'function') {
			return api.normalizeHexColor(value, fallback);
		}
		const c = str(value, fallback).trim();
		return /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) ? c : fallback;
	}

	function themeStyle(value, theme) {
		if (!value || typeof value !== 'object') {
			return null;
		}
		const fallback = defaultButtonStyle(theme);
		return {
			backgroundColor: color(value.backgroundColor, fallback.backgroundColor),
			textColor: color(value.textColor, fallback.textColor),
			customized: value.customized !== false,
		};
	}

	function themeStyles(style, legacyStyle, theme) {
		const raw = style && typeof style === 'object' && style.themeStyles && typeof style.themeStyles === 'object' ? style.themeStyles : null;
		const out = {};
		if (raw) {
			['light', 'dark'].forEach(mode => {
				const normalized = themeStyle(raw[mode], mode);
				if (normalized) {
					out[mode] = normalized;
				}
			});
			return out;
		}
		const lightDefault = defaultButtonStyle('light');
		if (legacyStyle.backgroundColor !== lightDefault.backgroundColor || legacyStyle.textColor !== lightDefault.textColor) {
			out[themeMode(theme)] = { ...legacyStyle, customized: true };
		}
		return out;
	}

	/** 這個主題下按鈕實際的顏色 */
	function effectiveStyle(style, theme) {
		const api = styleApi();
		if (api && typeof api.getEffectiveButtonStyle === 'function') {
			return api.getEffectiveButtonStyle(style, theme);
		}
		const mode = themeMode(theme);
		return themeStyle(style && style.themeStyles && style.themeStyles[mode], mode) || defaultButtonStyle(mode);
	}

	function buttonStyle(style, theme) {
		const raw = style && typeof style === 'object' ? style : {};
		const lightDefault = defaultButtonStyle('light');
		const legacy = {
			backgroundColor: color(raw.backgroundColor, lightDefault.backgroundColor),
			textColor: color(raw.textColor, lightDefault.textColor),
		};
		const styles = themeStyles(raw, legacy, theme);
		return { ...effectiveStyle({ ...legacy, themeStyles: styles }, theme), themeStyles: styles };
	}

	function emptyDocument() {
		return { schemaVersion: 1, canvas: { mode: 'editing' }, controls: [] };
	}

	/** 整理存檔裡的面板資料：缺的值補安全的預設，沒有 id 的按鈕不畫 */
	function normalizeDocument(doc, theme) {
		if (!doc || typeof doc !== 'object') {
			return emptyDocument();
		}
		const controls = Array.isArray(doc.controls) ? doc.controls : [];
		return {
			schemaVersion: 1,
			canvas: { mode: 'editing' },
			controls: controls
				.map(control => {
					if (!control || typeof control !== 'object') {
						return null;
					}
					const stableId = str(control.stableId).trim();
					if (!stableId) {
						return null;
					}
					const position = control.position || {};
					const size = control.size || {};
					return {
						stableId,
						displayName: str(control.displayName, stableId).trim() || stableId,
						identifier: str(control.identifier, stableId).trim() || stableId,
						kind: 'button',
						position: { x: Math.max(0, num(position.x, 24)), y: Math.max(0, num(position.y, 24)) },
						size: {
							width: Math.max(MIN_BUTTON_WIDTH, num(size.width, 120)),
							height: Math.max(MIN_BUTTON_HEIGHT, num(size.height, 48)),
						},
						style: buttonStyle(control.style || {}, theme),
					};
				})
				.filter(Boolean),
		};
	}

	function warningText(warning, fmt) {
		const extra = warning && warning.fallbackText ? ` (${warning.fallbackText})` : '';
		switch (warning && warning.code) {
			case 'legacy-missing-document':
				return fmt('TXT_PREVIEW_WARNING_LEGACY_MISSING_DOCUMENT', 'This older backup has no TXT virtual controls data yet.');
			case 'empty-controls':
				return fmt('TXT_PREVIEW_WARNING_EMPTY_CONTROLS', 'This backup has no TXT virtual buttons.');
			case 'invalid-control-shape':
				return (
					fmt('TXT_PREVIEW_WARNING_INVALID_CONTROL_SHAPE', 'Some virtual button data was incomplete; recoverable values are shown with safe defaults.') + extra
				);
			case 'missing-control-reference':
				return fmt('TXT_PREVIEW_WARNING_MISSING_CONTROL_REFERENCE', 'A Blockly block references a virtual button that is missing from this backup.') + extra;
			default:
				return fmt('TXT_PREVIEW_WARNING_GENERIC', 'TXT preview data was partially recovered.') + extra;
		}
	}

	function renderWarnings(list, warnings, fmt) {
		if (!list) {
			return;
		}
		list.replaceChildren();
		const items = Array.isArray(warnings) ? warnings : [];
		list.classList.toggle('hidden', items.length === 0);
		items.forEach(warning => {
			const li = document.createElement('li');
			li.className = `txt-preview-warning-item ${warning && warning.severity === 'info' ? 'info' : 'warning'}`;
			li.textContent = warningText(warning, fmt);
			list.appendChild(li);
		});
	}

	/**
	 * 把按鈕畫進 canvas。opts：doc（已整理）、warnings、theme、fmt(key, fallback, ...args)、
	 * emptyState、warningList、marks（stableId → 'add' | 'del' | 'mod'，比較頁標出差異用）。
	 */
	function render(canvas, opts) {
		if (!canvas) {
			return;
		}
		const fmt = opts.fmt;
		const warnings = Array.isArray(opts.warnings) ? opts.warnings : [];
		const recovered = new Set(warnings.filter(w => w && w.code === 'invalid-control-shape' && w.stableId).map(w => w.stableId));
		const controls = (opts.doc && opts.doc.controls) || [];
		const surface = document.createElement('div');
		surface.className = 'txt-preview-canvas-surface';
		let maxRight = canvas.clientWidth || 0;
		let maxBottom = canvas.clientHeight || 0;
		controls.forEach(control => {
			const style = effectiveStyle(control.style, opts.theme);
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'txt-virtual-control-button';
			button.dataset.stableId = control.stableId;
			button.dataset.identifier = control.identifier;
			button.textContent = control.displayName;
			button.setAttribute('aria-disabled', 'true');
			button.setAttribute(
				'aria-label',
				fmt('TXT_PREVIEW_BUTTON_ARIA_LABEL', '{0}. Identifier {1}. Preview only, cannot be edited or pressed.', control.displayName, control.identifier)
			);
			button.setAttribute('title', fmt('TXT_PREVIEW_BUTTON_READONLY_TITLE', 'Preview only: this virtual button cannot be edited or pressed here.'));
			button.tabIndex = -1;
			button.style.left = `${control.position.x}px`;
			button.style.top = `${control.position.y}px`;
			button.style.width = `${control.size.width}px`;
			button.style.height = `${control.size.height}px`;
			button.style.backgroundColor = style.backgroundColor;
			button.style.color = style.textColor;
			button.classList.toggle('recovered', recovered.has(control.stableId));
			const mark = opts.marks && opts.marks.get(control.stableId);
			if (mark) {
				button.classList.add(`txt-diff-${mark}`);
			}
			surface.appendChild(button);
			maxRight = Math.max(maxRight, control.position.x + control.size.width + 32);
			maxBottom = Math.max(maxBottom, control.position.y + control.size.height + 32);
		});
		surface.style.width = `${maxRight}px`;
		surface.style.height = `${maxBottom}px`;
		canvas.replaceChildren(surface);
		canvas.scrollTo({ left: 0, top: 0 });
		if (opts.emptyState) {
			opts.emptyState.classList.toggle('hidden', controls.length > 0);
		}
		renderWarnings(opts.warningList, warnings, fmt);
	}

	/** 按鈕只能看：擋掉點擊、拖曳、鍵盤等會改到或按到按鈕的操作 */
	function guardReadonly(canvas) {
		if (!canvas || canvas.dataset.txtReadonly === '1') {
			return;
		}
		const stop = event => {
			const target = event.target;
			if (target && typeof target.closest === 'function' && target.closest('.txt-virtual-control-button')) {
				event.preventDefault();
				event.stopPropagation();
			}
		};
		['pointerdown', 'click', 'dblclick', 'contextmenu', 'keydown', 'dragstart'].forEach(name => canvas.addEventListener(name, stop, true));
		canvas.dataset.txtReadonly = '1';
	}

	/** 兩份面板資料的差異：每顆按鈕是新增、刪除或改了（位置、大小、名稱、識別名稱、顏色） */
	function diffControls(leftDoc, rightDoc, theme) {
		const key = c =>
			JSON.stringify([c.displayName, c.identifier, c.position.x, c.position.y, c.size.width, c.size.height, effectiveStyle(c.style, theme)]);
		const left = new Map(((leftDoc && leftDoc.controls) || []).map(c => [c.stableId, c]));
		const right = new Map(((rightDoc && rightDoc.controls) || []).map(c => [c.stableId, c]));
		const leftMarks = new Map();
		const rightMarks = new Map();
		for (const [id, c] of left) {
			const r = right.get(id);
			if (!r) {
				leftMarks.set(id, 'del');
			} else if (key(c) !== key(r)) {
				leftMarks.set(id, 'mod');
				rightMarks.set(id, 'mod');
			}
		}
		for (const id of right.keys()) {
			if (!left.has(id)) {
				rightMarks.set(id, 'add');
			}
		}
		return { left: leftMarks, right: rightMarks, count: leftMarks.size + [...rightMarks.values()].filter(m => m === 'add').length };
	}

	window.txtControlsView = { emptyDocument, normalizeDocument, effectiveStyle, warningText, renderWarnings, render, guardReadonly, diffControls };
})();
