/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 自訂提示框：VS Code WebView 裡的原生 title 提示要停很久才出現，清單重畫時又會消失。
 * 掛上 attach(root) 後，root 裡帶 title 的元素改用這個提示：
 * 滑鼠停 400ms 或鍵盤聚焦時出現，Esc 關閉，滑鼠移到提示上不會消失（WCAG 2.2 1.4.13）。
 */
(function () {
	'use strict';

	const DELAY = 400;
	let tip = null;
	let owner = null;
	let timer = 0;

	function ensureTip() {
		if (tip) {
			return tip;
		}
		tip = document.createElement('div');
		tip.className = 'sb-tip';
		tip.setAttribute('role', 'tooltip');
		tip.id = 'sbTip';
		// popover 會放到最上層，才不會被開著的 <dialog>（例如備份管理）蓋住
		if (typeof tip.showPopover === 'function') {
			tip.popover = 'manual';
		}
		Object.assign(tip.style, {
			position: 'fixed',
			margin: '0',
			inset: 'auto',
			zIndex: '2147483647',
			maxWidth: '320px',
			padding: '4px 8px',
			borderRadius: '4px',
			font: '12px/1.4 var(--vscode-font-family, system-ui, sans-serif)',
			color: 'var(--vscode-editorHoverWidget-foreground, #f0f0f0)',
			background: 'var(--vscode-editorHoverWidget-background, #252526)',
			border: '1px solid var(--vscode-editorHoverWidget-border, #454545)',
			boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)',
			pointerEvents: 'auto',
			display: 'none',
			whiteSpace: 'pre-line',
		});
		tip.addEventListener('pointerleave', e => {
			if (!owner || !owner.contains(e.relatedTarget)) {
				hide();
			}
		});
		document.body.appendChild(tip);
		return tip;
	}

	/** 把原生 title 搬到 data-tip，避免兩個提示同時出現 */
	function textOf(el) {
		if (el.hasAttribute('title')) {
			const v = el.getAttribute('title');
			el.removeAttribute('title');
			if (v) {
				el.dataset.tip = v;
			} else {
				delete el.dataset.tip;
			}
		}
		return el.dataset.tip || '';
	}

	function show(el) {
		const text = textOf(el);
		if (!text || !el.isConnected) {
			return;
		}
		const t = ensureTip();
		t.textContent = text;
		t.style.display = 'block';
		if (t.popover && !t.matches(':popover-open')) {
			t.showPopover();
		}
		owner = el;
		el.setAttribute('aria-describedby', 'sbTip');
		const r = el.getBoundingClientRect();
		const w = t.offsetWidth;
		const h = t.offsetHeight;
		let left = r.left + r.width / 2 - w / 2;
		left = Math.max(4, Math.min(window.innerWidth - w - 4, left));
		let top = r.bottom + 6;
		if (top + h > window.innerHeight - 4) {
			top = r.top - h - 6;
		}
		t.style.left = `${left}px`;
		t.style.top = `${Math.max(4, top)}px`;
	}

	function hide() {
		clearTimeout(timer);
		if (owner) {
			owner.removeAttribute('aria-describedby');
		}
		owner = null;
		if (tip) {
			if (tip.popover && tip.matches(':popover-open')) {
				tip.hidePopover();
			}
			tip.style.display = 'none';
		}
	}

	const target = e => (e.target instanceof Element ? e.target.closest('[title], [data-tip]') : null);

	function attach(root) {
		if (!root || root.dataset.sbTip === '1') {
			return;
		}
		root.dataset.sbTip = '1';
		root.addEventListener('pointerover', e => {
			const el = target(e);
			if (!el || el === owner) {
				return;
			}
			textOf(el);
			clearTimeout(timer);
			timer = setTimeout(() => show(el), owner ? 0 : DELAY);
		});
		root.addEventListener('pointerout', e => {
			const el = target(e);
			if (!el) {
				return;
			}
			const to = e.relatedTarget;
			if (to && (el.contains(to) || (tip && tip.contains(to)))) {
				return;
			}
			clearTimeout(timer);
			if (owner === el) {
				hide();
			}
		});
		root.addEventListener('focusin', e => {
			const el = target(e);
			if (el && el.matches(':focus-visible')) {
				clearTimeout(timer);
				show(el);
			}
		});
		root.addEventListener('focusout', () => hide());
		root.addEventListener('pointerdown', () => hide());
	}

	document.addEventListener(
		'keydown',
		e => {
			if (e.key === 'Escape' && owner) {
				// 第一次 Esc 只關提示，不關對話框
				hide();
				e.preventDefault();
				e.stopPropagation();
			}
		},
		true
	);
	window.addEventListener('scroll', hide, true);
	window.addEventListener('blur', hide);

	window.sbTooltip = Object.freeze({ attach, hide });
})();
