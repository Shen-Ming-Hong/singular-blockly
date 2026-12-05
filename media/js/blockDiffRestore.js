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

	const { applySteps, withTimerFrames, revertShadows } = window.blockDiffApply;

	const txtLib = () => window.txtControlsDiff;
	const txtBridge = () => window.txtVirtualControlsBridge;
	// 只比按鈕本身；畫布捲動位置（canvas.lastViewport）會隨畫面更新，不算修改
	const sameDoc = (a, b) => JSON.stringify(a && a.controls) === JSON.stringify(b && b.controls);

	/**
	 * TXT 虛擬按鈕（規格 specs/084-txt-controls-diff）：在放回積木之前先寫好按鈕，
	 * 積木的「讀取虛擬按鈕」下拉選單才選得到它。要寫的按鈕 = 比較頁選的 + 待放回的積木用到、目前沒有的。
	 * 回傳 { before, after, plan } 或 null（沒有要寫的）。
	 */
	function applyTxt(message, keys) {
		const lib = txtLib();
		const bridge = txtBridge();
		if (!lib || !bridge || !message.baseTxt || !bridge.isTxtBoard()) {
			return null;
		}
		const before = bridge.getDocument();
		const chosen = Array.isArray(message.txtIds) ? message.txtIds.filter(id => typeof id === 'string') : [];
		const needed = lib.related(message.baseState, message.baseTxt, before, keys).map(r => r.id);
		const ids = [...new Set([...chosen, ...needed])];
		if (!ids.length) {
			return null;
		}
		const plan = lib.plan(message.baseTxt, before, ids);
		if (!plan.applied.length) {
			return null;
		}
		bridge.replaceDocument(plan.document);
		return { before, after: bridge.getDocument(), plan };
	}

	function applyRestore(message) {
		const { requestId } = message;
		const ws = mainWorkspace();
		if (!ws || !core || !message.baseState || !Array.isArray(message.keys)) {
			post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'noEditor' });
			return;
		}
		const bridge = txtBridge();
		// 虛擬按鈕正在執行（和 TXT 連線、可以按）時不改程式，避免畫面和正在跑的程式不一致
		if (message.baseTxt && bridge && bridge.isTxtBoard() && bridge.isRunning()) {
			post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'txtRunning' });
			return;
		}
		let txt = null;
		try {
			const plan = message.keys.length ? core.planRestore(message.baseState, Blockly.serialization.workspaces.save(ws), message.keys) : { steps: [], skipped: [], variables: [] };
			txt = applyTxt(message, message.keys);
			if (!plan.steps.length && !txt) {
				post({ command: 'blockDiffRestoreResult', requestId, ok: true, restoredKeys: [], skipped: plan.skipped, notes: [] });
				return;
			}
			let result = { done: [], notes: [], shadows: [] };
			let group = null;
			if (plan.steps.length) {
				Blockly.Events.setGroup(true);
				group = Blockly.Events.getGroup();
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
			}
			if (result.done.length || txt) {
				groups.push({ group: result.done.length ? group : null, shadows: result.shadows, txt: txt ? { before: txt.before, after: txt.after } : null });
			}
			window.saveBlocklyWorkspaceState?.();
			post({
				command: 'blockDiffRestoreResult',
				requestId,
				ok: true,
				restoredKeys: result.done,
				skipped: plan.skipped,
				notes: result.notes,
				restoredTxt: txt ? txt.plan.applied : [],
				adjustedTxt: txt ? txt.plan.adjusted : [],
			});
		} catch (error) {
			// 積木沒放成功時，按鈕也退回去，這次什麼都不留
			if (txt && bridge) {
				bridge.replaceDocument(txt.before);
			}
			warn('Block diff restore failed', String(error));
			post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'failed' });
		}
	}

	function undoRestore(message) {
		const { requestId } = message;
		const ws = mainWorkspace();
		const stack = ws && (typeof ws.getUndoStack === 'function' ? ws.getUndoStack() : null);
		const top = stack && stack[stack.length - 1];
		const last = groups[groups.length - 1];
		const bridge = txtBridge();
		const blocksOk = last && (!last.group || (top && top.group === last.group));
		// 按鈕在套用後又被改過，就不撤回，免得蓋掉之後的修改
		const txtOk = last && (!last.txt || (bridge && sameDoc(bridge.getDocument(), last.txt.after)));
		if (!ws || !last || !blocksOk || !txtOk) {
			groups.length = 0;
			post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'nothingToUndo' });
			return;
		}
		if (last.group) {
			withTimerFrames(() => {
				ws.undo(false);
				revertShadows(ws, last.shadows);
			});
		}
		if (last.txt) {
			bridge.replaceDocument(last.txt.before);
		}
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
