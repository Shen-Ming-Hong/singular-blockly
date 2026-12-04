/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 積木比較（實驗功能）在主編輯器這一側的工作：
 * - window.blockDiff.open(left, right)：請 Host 開比較分頁，附上目前的程式
 * - 收到 blockDiffApplyRestore 時，用 blockDiffCore.planRestore 算出步驟，在同一個事件群組裡套用，
 *   所以 Ctrl+Z 一次就能整批復原
 * - 收到 blockDiffUndo 時，只有最近一次還原還在復原堆疊最上層才撤回
 * 這個檔案依賴 blocklyEdit.js 的全域 vscode。
 */
(function () {
	'use strict';

	const core = window.blockDiffCore;
	const groups = []; // 由比較分頁發起、還能撤回的事件群組，最新的在最後
	const warn = (msg, detail) => {
		if (typeof log !== 'undefined' && log.warn) {
			log.warn(msg, detail);
		}
	};

	const post = message => vscode.postMessage(message);
	const mainWorkspace = () => (typeof window.getBlocklyWorkspace === 'function' ? window.getBlocklyWorkspace() : null);

	function currentState() {
		const ws = mainWorkspace();
		return ws ? Blockly.serialization.workspaces.save(ws) : null;
	}

	function currentBoard() {
		return (typeof window.getCurrentBoard === 'function' ? window.getCurrentBoard() : undefined) || document.getElementById('boardSelect')?.value || undefined;
	}

	/** 開啟比較分頁。left/right 是 { kind: 'current' } 或 { kind: 'backup', name } */
	function open(left, right) {
		post({ command: 'openBlockDiff', left, right, currentState: currentState(), board: currentBoard() });
	}

	/** 把積木接到 anchor 指的位置；接不上時放在原本的座標，回傳 false */
	function attach(ws, block, anchor) {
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
				// 值輸入已經接了別的積木時，不把它擠掉
				if (!(isValue && occupant && !occupant.isShadow())) {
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

	function setField(block, key, raw) {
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
		const removing = new Set(steps.filter(s => s.op === 'remove').map(s => s.id));
		for (const step of steps) {
			try {
				if (step.op === 'setFields') {
					const block = ws.getBlockById(step.id);
					if (!block) {
						continue;
					}
					let ok = false;
					for (const c of step.changes) {
						ok = setField(block, c.field, c.raw) || ok;
					}
					if (ok) {
						done.push(`mod:${step.id}`);
					}
				} else if (step.op === 'insert') {
					if (ws.getBlockById(step.id)) {
						continue;
					}
					const block = Blockly.serialization.blocks.append(step.state, ws, { recordUndo: true });
					if (!attach(ws, block, step.anchor) && step.anchor.orphan) {
						notes.add('orphan');
					}
					done.push(step.key);
				} else if (step.op === 'move') {
					const block = ws.getBlockById(step.id);
					if (!block) {
						continue;
					}
					block.unplug(true);
					if (!attach(ws, block, step.anchor) && step.anchor.orphan) {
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
					block.dispose(true);
					done.push(`add:${step.id}`);
				}
			} catch (error) {
				warn('Block diff restore step failed', { op: step.op, error: String(error) });
			}
		}
		return { done, notes: [...notes] };
	}

	function applyRestore(message) {
		const { requestId } = message;
		const ws = mainWorkspace();
		if (!ws || !core || !message.baseState || !Array.isArray(message.keys)) {
			post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'noEditor' });
			return;
		}
		try {
			const plan = core.planRestore(message.baseState, Blockly.serialization.workspaces.save(ws), message.keys);
			if (!plan.steps.length) {
				post({ command: 'blockDiffRestoreResult', requestId, ok: true, restoredKeys: [], skipped: plan.skipped, notes: [] });
				return;
			}
			Blockly.Events.setGroup(true);
			const group = Blockly.Events.getGroup();
			let result;
			try {
				result = withTimerFrames(() => {
					// 還原的積木用到目前程式已經沒有的變數時，先照備份的名稱建回來
					for (const v of plan.variables || []) {
						if (!ws.getVariableMap().getVariableById(v.id)) {
							ws.getVariableMap().createVariable(v.name, v.type, v.id);
						}
					}
					return applySteps(ws, plan.steps);
				});
			} finally {
				Blockly.Events.setGroup(false);
			}
			if (result.done.length) {
				groups.push(group);
			}
			window.saveBlocklyWorkspaceState?.();
			post({ command: 'blockDiffRestoreResult', requestId, ok: true, restoredKeys: result.done, skipped: plan.skipped, notes: result.notes });
		} catch (error) {
			warn('Block diff restore failed', String(error));
			post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'failed' });
		}
	}

	function undoRestore(message) {
		const { requestId } = message;
		const ws = mainWorkspace();
		const stack = ws && (typeof ws.getUndoStack === 'function' ? ws.getUndoStack() : null);
		const top = stack && stack[stack.length - 1];
		const lastGroup = groups[groups.length - 1];
		if (!ws || !lastGroup || !top || top.group !== lastGroup) {
			groups.length = 0;
			post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'nothingToUndo' });
			return;
		}
		withTimerFrames(() => ws.undo(false));
		groups.pop();
		window.saveBlocklyWorkspaceState?.();
		post({ command: 'blockDiffRestoreResult', requestId, ok: true, restoredKeys: [] });
	}

	window.addEventListener('message', event => {
		const message = event.data || {};
		if (message.command === 'blockDiffApplyRestore') {
			applyRestore(message);
		} else if (message.command === 'blockDiffUndo') {
			undoRestore(message);
		}
	});

	window.blockDiff = Object.freeze({ open });
})();
