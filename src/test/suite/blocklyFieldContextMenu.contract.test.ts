/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import assert = require('assert');
import { describe, it } from 'mocha';
import { readWorkspaceFile } from './editorThemeSurfaceContractUtils';

/**
 * 積木欄位輸入框的右鍵「複製／剪下／貼上」。
 * Blockly 13.5 在輸入框失焦且 relatedTarget 為 null 時會關閉欄位編輯器；VS Code 開右鍵選單正是這樣失焦，
 * 選單指令執行時編輯器已經關掉，所以複製不到數值。WebView 要在右鍵後的那一次失焦保留編輯器。
 */
describe('Blockly field editor context menu contract', () => {
	const editorSource = readWorkspaceFile('media/js/blocklyEdit.js');

	function sliceFunction(name: string): string {
		const start = editorSource.indexOf(`function ${name}(`);
		assert.ok(start >= 0, `${name} should exist`);
		const end = editorSource.indexOf('\n}\n', start);
		return editorSource.slice(start, end);
	}

	it('remembers a right-click on a Blockly field text input before VS Code opens its menu', () => {
		assert.match(
			editorSource,
			/window\.addEventListener\(\s*'contextmenu',\s*event => \{\s*blocklyFieldContextMenuAt = isBlocklyWidgetTextInput\(event\.target\) \? Date\.now\(\) : 0;\s*\},\s*true\s*\);/,
			'contextmenu must be observed in the capture phase so the field input is recognized before focus moves'
		);
	});

	it('keeps the editor open only for the focus loss right after that right-click', () => {
		const guard = sliceFunction('shouldKeepBlocklyFieldEditorOnFocusOut');
		assert.ok(guard.includes('isBlocklyWidgetTextInput(event.target)'), 'only Blockly field inputs are kept open');
		assert.ok(guard.includes('event.relatedTarget === null'), 'focus moving to another element must still close the editor');
		assert.ok(
			guard.includes('Date.now() - blocklyFieldContextMenuAt <= BLOCKLY_FIELD_CONTEXT_MENU_FOCUS_GRACE_MS'),
			'only the focus loss caused by the context menu is ignored'
		);
	});

	it('stops the focusout before Blockly hides the WidgetDiv and returns focus to the input afterwards', () => {
		const start = editorSource.indexOf("window.addEventListener(\n\t'focusout'");
		assert.ok(start >= 0, 'a window-level focusout listener should exist');
		const listener = editorSource.slice(start, editorSource.indexOf('\n);', start));
		assert.ok(listener.includes('shouldKeepBlocklyFieldEditorOnFocusOut(event)'), 'the listener should use the guard');
		assert.ok(listener.includes('blocklyFieldContextMenuAt = 0;'), 'the grace must be consumed once');
		assert.ok(listener.includes('event.stopImmediatePropagation();'), 'Blockly popover focus-loss handler must not run');
		assert.ok(
			/window\.addEventListener\(\s*'focusout',[\s\S]*?\},\s*true\s*\);/.test(editorSource.slice(start)),
			'the listener must run in the capture phase, before the WidgetDiv focusout handler'
		);
		assert.match(
			editorSource,
			/window\.addEventListener\('focus', \(\) => \{[\s\S]*?input\.focus\(\{ preventScroll: true \}\);/,
			'focus should return to the kept field input when the menu closes'
		);
	});

	it('runs Cmd/Ctrl+C, X and V inside text inputs instead of relying on the VS Code round trip', () => {
		const command = sliceFunction('getTextInputClipboardCommand');
		assert.match(editorSource, /const TEXT_INPUT_CLIPBOARD_COMMANDS = \{ 67: 'copy', 86: 'paste', 88: 'cut' \};/);
		assert.ok(command.includes('isTextEditableElement(event.target)'), 'only text inputs are handled; blocks keep Blockly copy and paste');
		assert.ok(command.includes('isBlocklyTextInputCompositionEvent(event)'), 'IME composition must not be interrupted');
		const start = editorSource.indexOf("window.addEventListener(\n\t'keydown'");
		assert.ok(start >= 0, 'a window-level keydown listener should exist');
		const listener = editorSource.slice(start, editorSource.indexOf('\n);', start) + 3);
		assert.ok(listener.includes('getTextInputClipboardCommand(event)'));
		assert.ok(listener.includes('event.stopPropagation();'), 'VS Code must not run the same command again (double paste)');
		assert.ok(listener.includes('document.execCommand(command);'));
		assert.ok(/\},\s*true\s*\);$/.test(listener), 'must run in the capture phase, before the VS Code webview keydown handler');
	});
});
