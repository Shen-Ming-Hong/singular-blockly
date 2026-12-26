/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 積木比較的還原步驟（blockDiffCore.planRestore 算出來的 steps）怎麼套到一個 Blockly 工作區。
 * 主編輯器真的套用時、比較頁畫「套用後預覽」時都用這一份，預覽才會和實際結果一樣。
 */
(function () {
	'use strict';

	const warn = (msg, detail) => {
		if (typeof log !== 'undefined' && log.warn) {
			log.warn(msg, detail);
		}
	};

	/** 把積木接到 anchor 指的位置；接不上時放在原本的座標，回傳 false */
	function attach(ws, block, anchor, removing) {
		const conn = block.previousConnection || block.outputConnection;
		if (anchor.afterId) {
			const prev = ws.getBlockById(anchor.afterId);
			if (prev && prev.nextConnection && block.previousConnection) {
				prev.nextConnection.connect(block.previousConnection);
				return true;
			}
		}
		if (anchor.parentId) {
			const parent = ws.getBlockById(anchor.parentId);
			const input = parent && parent.getInput(anchor.input);
			const target = input && input.connection;
			if (target && conn) {
				const occupant = target.targetBlock();
				const isValue = target.type === Blockly.ConnectionType.INPUT_VALUE;
				// 值輸入已經接了別的積木時，不把它擠掉；那塊這次也要拿掉（例如「重複」的次數從變數換回數字），
				// 或等一下會搬到別處的話，先把它拔開
				if (isValue && occupant && !occupant.isShadow() && removing && removing.has(occupant.id)) {
					occupant.unplug(false);
				}
				const taken = target.targetBlock();
				if (!(isValue && taken && !taken.isShadow())) {
					target.connect(conn);
					return true;
				}
			}
		}
		const x = Number.isFinite(anchor.x) ? anchor.x : 40;
		const y = Number.isFinite(anchor.y) ? anchor.y : 40;
		const xy = block.getRelativeToSurfaceXY();
		block.moveBy(x - xy.x, y - xy.y);
		return !anchor.orphan && Boolean(anchor.topLevel);
	}

	/**
	 * 把積木單獨拔出來，下面接著的積木接回它原本的上一塊。Blockly 的 unplug(true) 在唯讀工作區
	 * （比較頁右邊）不會把上下接回去，後面整串會跟著被搬走或刪掉，所以自己接。
	 */
	function unplugHealing(block) {
		const above = block.previousConnection && block.previousConnection.targetConnection;
		const below = block.getNextBlock();
		if (below && !below.isShadow()) {
			below.unplug(false);
		}
		block.unplug(false);
		if (above && below && !below.isShadow() && below.previousConnection && !above.isConnected()) {
			try {
				above.connect(below.previousConnection);
			} catch (error) {
				warn('Block diff restore could not rejoin a stack', { error: String(error) });
			}
		}
	}

	function setField(block, key, raw, shadowLog) {
		if (key.startsWith('@shadow.')) {
			const input = block.getInput(key.slice('@shadow.'.length));
			if (!input || !input.connection || (raw !== null && typeof raw !== 'object')) {
				return false;
			}
			// Blockly 不把換預設積木記進復原記錄，所以記下原本的，復原時自己換回去
			if (shadowLog) {
				shadowLog.push({ id: block.id, input: input.name, prev: input.connection.getShadowState(true) });
			}
			// null：備份這一格沒有預設積木，把目前的拿掉（上面接著的真積木不動）
			input.connection.setShadowState(raw || null);
			return true;
		}
		if (key === '@extraState') {
			// 換回備份的變形設定（函式名稱、「否則如果」的數量、參數…）。積木形狀會重建，
			// 原本接在輸入裡的積木若新形狀還有同名輸入就接回去，沒有的留成獨立積木，之後的步驟會搬走或拿掉
			if (typeof block.loadExtraState !== 'function' || !raw || typeof raw !== 'object') {
				return false;
			}
			const children = [];
			for (const input of block.inputList) {
				const child = input.connection && input.connection.targetBlock();
				if (child && !child.isShadow()) {
					children.push([input.name, child]);
				}
			}
			block.loadExtraState(raw);
			for (const [name, child] of children) {
				const input = block.getInput(name);
				const conn = input && input.connection;
				const own = child.previousConnection || child.outputConnection;
				if (child.isDisposed() || child.getParent() || !conn || !own) {
					continue;
				}
				const taken = conn.targetBlock();
				if (taken && !taken.isShadow()) {
					continue;
				}
				try {
					conn.connect(own);
				} catch (error) {
					warn('Block diff restore could not plug a block back', { input: name, error: String(error) });
				}
			}
			if (block.rendered && typeof block.render === 'function') {
				block.render();
			}
			return true;
		}
		if (key === '@disabled') {
			block.setDisabledReason(Boolean(raw), Blockly.constants?.MANUALLY_DISABLED || 'MANUALLY_DISABLED');
			return true;
		}
		const parts = key.split('.');
		let target = block;
		for (let i = 0; i < parts.length - 1 && target; i++) {
			const input = target.getInput(parts[i]);
			target = input && input.connection ? input.connection.targetBlock() : null;
		}
		const field = target && target.getField(parts[parts.length - 1]);
		if (!field) {
			return false;
		}
		if (typeof field.loadState === 'function' && raw !== null && typeof raw === 'object') {
			field.loadState(raw);
		} else {
			field.setValue(raw);
		}
		return true;
	}

	/**
	 * Blockly 送出變更事件時會等下一個畫面更新（requestAnimationFrame）。比較頁和編輯器在同一個分頁群組，
	 * 比較時編輯器分頁是隱藏的，不會更新畫面，事件就一直排著，復原記錄（undo）也收不到這次的變更。
	 * 所以套用和撤銷時，暫時改用計時器排程，讓事件照常送出。
	 */
	function withTimerFrames(fn) {
		const native = window.requestAnimationFrame;
		window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 0);
		try {
			return fn();
		} finally {
			window.requestAnimationFrame = native;
		}
	}

	function applySteps(ws, steps) {
		const notes = new Set();
		const done = [];
		const shadows = [];
		// removing：這次要拿掉、或還沒搬到位置的積木。它們佔著的值輸入可以先讓出來
		const removing = new Set(steps.filter(s => s.op === 'remove' || s.op === 'move').map(s => s.id));
		for (const step of steps) {
			try {
				if (step.op === 'setFields') {
					const block = ws.getBlockById(step.id);
					if (!block) {
						continue;
					}
					let ok = false;
					for (const c of step.changes) {
						ok = setField(block, c.field, c.raw, shadows) || ok;
					}
					if (ok) {
						done.push(`mod:${step.id}`);
					}
				} else if (step.op === 'insert') {
					if (ws.getBlockById(step.id)) {
						continue;
					}
					const block = Blockly.serialization.blocks.append(step.state, ws, { recordUndo: true });
					if (!attach(ws, block, step.anchor, removing) && step.anchor.orphan) {
						notes.add('orphan');
					}
					done.push(step.key);
				} else if (step.op === 'move') {
					const block = ws.getBlockById(step.id);
					if (!block) {
						continue;
					}
					removing.delete(step.id);
					unplugHealing(block);
					if (!attach(ws, block, step.anchor, removing) && step.anchor.orphan) {
						notes.add('orphan');
					}
					done.push(`move:${step.id}`);
				} else if (step.op === 'remove') {
					const block = ws.getBlockById(step.id);
					if (!block) {
						continue;
					}
					// 裡面接著的、不是這次要拿掉的積木留下來，放成獨立積木
					for (const input of block.inputList) {
						const child = input.connection && input.connection.targetBlock();
						if (child && !child.isShadow() && !removing.has(child.id)) {
							child.unplug(false);
							notes.add('orphan');
						}
					}
					unplugHealing(block);
					block.dispose(false);
					done.push(`add:${step.id}`);
				}
			} catch (error) {
				warn('Block diff restore step failed', { op: step.op, error: String(error) });
			}
		}
		return { done, notes: [...notes], shadows };
	}

	/**
	 * 在已經載入目前程式的工作區上畫出套用後的樣子（比較頁右邊的預覽，不寫回任何檔案）。
	 * keepIds：要拿掉、但預覽時先留著並標示的積木（還能點它的標記取消）。
	 * 回傳 { touched: 被改到或放回的積木 id, kept: 留著標示「會拿掉」的積木 id }。
	 */
	function preview(ws, baseState, keys, keepIds) {
		const core = window.blockDiffCore;
		const plan = core.planRestore(baseState, Blockly.serialization.workspaces.save(ws), keys);
		const keep = keepIds || new Set();
		const touched = new Set();
		const kept = new Set();
		for (const v of plan.variables || []) {
			if (!ws.getVariableMap().getVariableById(v.id)) {
				ws.getVariableMap().createVariable(v.name, v.type, v.id);
			}
		}
		const steps = plan.steps.filter(step => {
			if (step.op === 'remove' && keep.has(step.id)) {
				kept.add(step.id);
				return false;
			}
			return true;
		});
		applySteps(ws, steps);
		for (const step of steps) {
			const id = step.op === 'insert' ? step.state && step.state.id : step.id;
			if (id && step.op !== 'remove' && ws.getBlockById(id)) {
				touched.add(id);
			}
		}
		return { touched, kept, skipped: plan.skipped.length };
	}

	/** 把 applySteps 換掉的預設積木換回原本的（復原時用，要在 workspace.undo 之後呼叫） */
	function revertShadows(ws, shadows) {
		for (const s of [...(shadows || [])].reverse()) {
			const block = ws.getBlockById(s.id);
			const input = block && block.getInput(s.input);
			if (input && input.connection) {
				try {
					input.connection.setShadowState(s.prev || null);
				} catch (error) {
					warn('Block diff undo could not put a default value back', { input: s.input, error: String(error) });
				}
			}
		}
	}

	window.blockDiffApply = Object.freeze({ applySteps, withTimerFrames, preview, revertShadows });
})();
