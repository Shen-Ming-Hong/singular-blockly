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
				groups.push({ group, shadows: result.shadows });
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
		if (!ws || !lastGroup || !top || top.group !== lastGroup.group) {
			groups.length = 0;
			post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'nothingToUndo' });
			return;
		}
		withTimerFrames(() => {
			ws.undo(false);
			revertShadows(ws, lastGroup.shadows);
		});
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
