/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 使用者和 AI（或其他程式）同時改了積木時的處理（spec 090）。
 * 載入外部內容之前，先告訴擴充主機畫面此刻的程式，避免把還沒存檔的修改換掉；
 * 真的有衝突時開對話框讓使用者選，沒被選的那份由擴充主機留在備份。
 */
(function () {
	'use strict';

	let deps = null;
	/** 上次告訴擴充主機的畫面內容；之後不一樣就代表使用者又改了 */
	let reported = null;
	/** 正在等使用者選的衝突 */
	let conflict = null;
	let opener = null;

	const $ = id => document.getElementById(id);
	const t = (key, fallback, value) =>
		((window.languageManager && window.languageManager.getMessage(key, fallback)) || fallback).split('{0}').join(String(value));

	/** 回傳畫面此刻的程式並記下來；空白的工作區沒有東西會遺失，回傳 undefined */
	function reportEditor() {
		reported = deps.serialize();
		return deps.currentDocument();
	}

	function changedSinceReport() {
		return reported !== null && deps.serialize() !== reported;
	}

	/** 外部內容載入完成：之後不一樣就是使用者改的 */
	function noteLoaded() {
		reported = deps.serialize();
	}

	function setBusy(busy) {
		for (const id of ['workspaceConflictCompare', 'workspaceConflictExternal', 'workspaceConflictEditor']) {
			$(id).disabled = busy;
		}
	}

	function choose(choice) {
		if (!conflict || $('workspaceConflictEditor').disabled) {
			return;
		}
		// 比較只是看，對話框留著；其他選擇要等擴充主機寫好檔案
		if (choice !== 'compare') {
			setBusy(true);
		}
		deps.postMessage({ command: 'workspaceConflictChoice', conflictId: conflict.conflictId, choice });
	}

	function render() {
		// 拖曳中不蓋住畫面，放開後 onEditorIdle 會再呼叫
		if (!conflict || deps.isDragging()) {
			return;
		}
		$('workspaceConflictTitle').textContent = t('WORKSPACE_CONFLICT_TITLE', 'You and AI (or another program) changed the blocks at the same time');
		$('workspaceConflictMessage').textContent = t('WORKSPACE_CONFLICT_MESSAGE', 'Choose which version to keep using. The other one stays in your backups, so you can still take parts from it later.');
		const hasCounts = Number.isInteger(conflict.editorChanges) && Number.isInteger(conflict.externalChanges);
		$('workspaceConflictList').hidden = !hasCounts;
		if (hasCounts) {
			$('workspaceConflictEditorChanges').textContent = t('WORKSPACE_CONFLICT_EDITOR_CHANGES', 'Your version, changes: {0}', conflict.editorChanges);
			$('workspaceConflictExternalChanges').textContent = t('WORKSPACE_CONFLICT_EXTERNAL_CHANGES', 'External version (AI or another program), changes: {0}', conflict.externalChanges);
		}
		const compare = $('workspaceConflictCompare');
		compare.textContent = t('WORKSPACE_CONFLICT_COMPARE', 'Compare first');
		compare.hidden = !conflict.canCompare;
		$('workspaceConflictExternal').textContent = t('WORKSPACE_CONFLICT_USE_EXTERNAL', 'Use external version');
		$('workspaceConflictEditor').textContent = t('WORKSPACE_CONFLICT_USE_EDITOR', 'Use my version');
		setBusy(false);

		const dialog = $('workspaceConflictDialog');
		if (!dialog.open) {
			// 先收起還開著的欄位輸入框與選單，讓正在輸入的值算進使用者的版本
			window.Blockly?.hideChaff?.();
			opener = document.activeElement;
			dialog.showModal();
			(compare.hidden ? $('workspaceConflictEditor') : compare).focus();
		}
	}

	function handleMessage(message) {
		if (message.command === 'workspaceConflict') {
			conflict = message;
			render();
			return;
		}
		if (message.command === 'workspaceConflictResolved') {
			conflict = null;
			$('workspaceConflictDialog').close();
			if (opener?.isConnected && opener !== document.body) {
				opener.focus?.();
			}
			deps.toast(
				message.choice === 'editor'
					? t('WORKSPACE_CONFLICT_KEPT_EDITOR', 'Kept your version. The external version is in your backups.')
					: t('WORKSPACE_CONFLICT_KEPT_EXTERNAL', 'Switched to the external version. Your version is in your backups.')
			);
		}
	}

	function init(options) {
		deps = options;
		$('workspaceConflictCompare').addEventListener('click', () => choose('compare'));
		$('workspaceConflictExternal').addEventListener('click', () => choose('external'));
		$('workspaceConflictEditor').addEventListener('click', () => choose('editor'));
		// Esc 選變動最小的：保留畫面上的版本
		$('workspaceConflictDialog').addEventListener('cancel', event => {
			event.preventDefault();
			choose('editor');
		});
	}

	window.workspaceConflict = { init, handleMessage, reportEditor, noteLoaded, changedSinceReport, onEditorIdle: render };
})();
