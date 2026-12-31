/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

/**
 * TXT 的虛擬按鈕與工作區檢查：一整批 Blockly 事件只做頭尾兩次，結果要和每個事件都做一次完全相同。
 * 用正式的 txt.js、loops.js 與 blocklyEdit.js 片段，左右各跑一份：一份照正式程式，一份還原成逐事件執行、每次重繪。
 */

const ROOT = path.join(__dirname, '..', '..', '..');
const EDITOR_SOURCE = fs.readFileSync(path.join(ROOT, 'media', 'js', 'blocklyEdit.js'), 'utf8');

function sliceSource(from: string, to: string): string {
	const start = EDITOR_SOURCE.indexOf(from);
	const end = EDITOR_SOURCE.indexOf(to, start);
	assert.ok(start >= 0 && end > start, `找不到 ${from}`);
	return EDITOR_SOURCE.slice(start, end);
}

function replaceOnce(source: string, pattern: RegExp, replacement: string): string {
	assert.match(source, pattern);
	return source.replace(pattern, () => replacement);
}

/** 每個事件都執行、每次都重繪 */
function everyEvent(source: string): string {
	const redraws = replaceOnce(source, /if \(matchedOption && field\.getText\?\.\(\) === matchedOption\[0\]\) \{\s*return null;\s*\}/, '');
	return replaceOnce(redraws, /function createEventBatchRunner\(run\) \{[\s\S]*?\n\}\n/, 'function createEventBatchRunner(run) { return { run: () => run(), isOpen: () => false }; }\n');
}

function createEditor(immediate = false) {
	const isBlockly = (id: string) => id.includes(`${path.sep}node_modules${path.sep}blockly${path.sep}`);
	const cached = Object.entries(require.cache).filter(([id]) => isBlockly(id));
	cached.forEach(([id]) => delete require.cache[id]);
	const Blockly = require('blockly');
	Blockly.setLocale(require('blockly/msg/en'));
	Object.keys(require.cache).filter(isBlockly).forEach(id => delete require.cache[id]);
	cached.forEach(([id, module]) => {require.cache[id] = module;});

	// 兩邊的影子積木要有相同的 id 才能逐字比較存檔內容
	let nextUid = 0;
	Blockly.utils.idGenerator.TEST_ONLY.genUid = () => `uid-${nextUid++}`;

	// 沒有畫面的 Block 不保存警告，這裡照 BlockSvg 的規則記下來
	const warnings = new Map<string, string>();
	Blockly.Block.prototype.setWarningText = function (text: string | null) {
		if (text === null) {warnings.delete(this.id);} else {warnings.set(this.id, text);}
	};

	const log = { info() {}, warn() {}, error() {}, debug() {} };
	const toasts: string[] = [];
	const counts = { refreshes: 0, validations: 0, redraws: 0 };
	const context: any = {
		Blockly, log, console, setTimeout, clearTimeout, queueMicrotask,
		boardSelect: null,
		currentBoard: 'txt',
		currentProgrammingLanguage: 'txt',
		languageManager: { getMessage: (key: string, fallback?: string) => fallback ?? key },
		blocklyRuntime: {
			createImeSafeFieldTextInput: (value: string) => new Blockly.FieldTextInput(value),
			installRequiredMainBlockDisableGuard() {},
			repairRequiredMainBlockDisabledReasons: () => false,
		},
		vscode: { postMessage: (message: any) => toasts.push(message.message) },
		txtVirtualControlsState: { document: { controls: [] }, invalidReferences: [] },
		shownInvalid: [],
		refreshTxtVirtualControlsUI: () => {
			counts.refreshes++;
			context.shownInvalid = context.txtVirtualControlsState.invalidReferences;
		},
		formatVirtualControlMessage: (_key: string, fallback: string, ...args: string[]) => args.reduce((text, arg, i) => text.replace(`{${i}}`, arg), fallback),
		updateEsp32BlockWarnings() {},
		getCurrentBoard: () => context.currentBoard,
	};
	context.window = context;
	context.getTxtVirtualControlByStableId = (id: string) => context.txtVirtualControlsState.document.controls.find((control: any) => control.stableId === id) || null;
	vm.createContext(context);
	for (const file of ['js/txtMOutputValidation.js', 'blockly/blocks/loops.js', 'blockly/blocks/txt.js']) {
		const source = path.join(ROOT, 'media', file);
		vm.runInContext(fs.readFileSync(source, 'utf8'), context, { filename: source });
	}
	const editorSource = [
		sliceSource('function setTxtVirtualButtonReferenceState(', 'function replaceTxtVirtualControlsDocument('),
		sliceSource('	window.getTxtVirtualButtonDropdownOptions = ', '	window.collectTxtVirtualControlPreflight ='),
		'let workspace = null;',
		sliceSource('	const isBlockChangeEvent = event =>', '	// 拖動狀態追蹤'),
		'this.attach = () => workspace.addChangeListener(event => { if (event.isUiEvent) { return; }',
		sliceSource('		if (\n			event.type === Blockly.Events.BLOCK_CREATE ||\n			event.type === Blockly.Events.BLOCK_DELETE ||\n			(event.type === Blockly.Events.BLOCK_CHANGE && event.element === \'disabled\')', '		// 工作區完全載入後修復'),
		sliceSource('		if (isBlockChangeEvent(event)) {\n', '		// 監聽函數定義變更'),
		'});',
		'this.setWorkspace = next => { workspace = next; }; this.protect = () => protectMainBlockState(workspace);',
		'this.refresh = refreshTxtVirtualButtonReferences; this.preflight = collectTxtVirtualControlPreflight;',
	].join('\n');
	vm.runInContext(immediate ? everyEvent(editorSource) : editorSource, context);

	const originalSummary = context.buildTxtMOutputPreflightSummary;
	context.buildTxtMOutputPreflightSummary = (target: any) => {
		counts.validations++;
		return originalSummary(target);
	};
	const forceRerender = Blockly.Field.prototype.forceRerender;
	Blockly.Field.prototype.forceRerender = function () {
		counts.redraws++;
		return forceRerender.call(this);
	};

	const editor: any = {
		Blockly, context, warnings, toasts, counts,
		workspace: null as any,
		open(state?: any) {
			editor.workspace?.dispose();
			editor.workspace = new Blockly.Workspace();
			context.getBlocklyWorkspace = () => editor.workspace;
			context.setWorkspace(editor.workspace);
			context.attach();
			if (state) {
				Blockly.Events.disable();
				try {
					Blockly.serialization.workspaces.load(state, editor.workspace);
				} finally {
					Blockly.Events.enable();
				}
			}
			context.protect();
		},
		add: (type: string, id: string, fields: object = {}, workspace = editor.workspace) =>
			Blockly.serialization.blocks.append({ type, id, fields }, workspace, { recordUndo: true }),
		/** 使用者看得到、會存進檔案的全部狀態 */
		snapshot: () => ({
			saved: JSON.stringify(Blockly.serialization.workspaces.save(editor.workspace)),
			warnings: [...warnings].filter(([id]) => editor.workspace.getBlockById(id)).sort(),
			references: editor.workspace.getBlocksByType('txt_virtual_button_state').map((block: any) => [block.id, block.getField('BUTTON_ID').getText(), JSON.stringify(block.txtVirtualButtonReference_)]).sort(),
			invalid: JSON.stringify(context.txtVirtualControlsState.invalidReferences),
			shownInvalid: JSON.stringify(context.shownInvalid),
			deletable: editor.workspace.getBlocksByType('txt_setup').map((block: any) => [block.id, block.isDeletable()]).sort(),
			toasts: [...toasts],
		}),
	};
	editor.open();
	return editor;
}

type Editor = ReturnType<typeof createEditor>;

const settle = async () => {
	for (let i = 0; i < 4; i++) {await new Promise(resolve => setTimeout(resolve, 0));}
};
const control = (stableId: string, displayName = stableId.toUpperCase()) => ({ stableId, displayName, identifier: stableId });
const STATEMENTS = ['txt_wait', 'txt_stop_all', 'txt_motor_speed', 'txt_motor_stop', 'txt_output', 'controls_if'];

suite('TXT event batching contract', () => {
	test('random edits end up exactly the same as handling every single event', async function () {
		this.timeout(60000);
		const seen = { orphan: 0, invalid: 0, conflict: 0, toasts: 0, rebuilds: 0, boards: 0, undos: 0 };
		for (const firstSeed of [7, 1234, 98765]) {
			const editors = [createEditor(true), createEditor()];
			let seed = firstSeed;
			const random = (max: number) => {
				seed = (seed * 1103515245 + 12345) % 2147483648;
				return Math.floor((seed / 2147483648) * max);
			};
			let nextId = 0;
			editors.forEach(editor => editor.context.txtVirtualControlsState.document.controls.push(control('a'), control('b')));
			for (let round = 0; round < 80; round++) {
				const actions: Array<(editor: Editor) => void> = [];
				for (let i = 0; i < 1 + random(5); i++) {
					const roll = random(24);
					const pick = random(1000);
					const other = random(1000);
					const id = `block-${nextId++}`;
					const at = (editor: Editor, index: number, filter: (block: any) => boolean = () => true) => {
						const blocks = editor.workspace.getAllBlocks(false).filter((block: any) => !block.isShadow() && filter(block)).sort((x: any, y: any) => (x.id < y.id ? -1 : 1));
						return blocks[index % (blocks.length || 1)];
					};
					if (roll < 5) {
						actions.push(editor => {
							const block = editor.add(STATEMENTS[pick % STATEMENTS.length], id);
							const parent = at(editor, other, candidate => candidate !== block && candidate.getInput('DO')?.connection);
							if (parent && other % 3) {parent.getInput('DO').connection.connect(block.previousConnection);}
						});
					} else if (roll < 7) {
						actions.push(editor => editor.add(pick % 3 ? 'txt_process' : 'txt_setup', id));
					} else if (roll < 10) {
						actions.push(editor => {
							const value = ['a', 'b', '__none__'][pick % 3];
							const known = editor.context.getTxtVirtualControlByStableId(value);
							const block = editor.add('txt_virtual_button_state', id, known ? { BUTTON_ID: value } : {});
							const parent = at(editor, other, candidate => candidate.getInput('MS') || candidate.getInput('IF0'));
							if (parent && other % 3) {(parent.getInput('MS') || parent.getInput('IF0')).connection.connect(block.outputConnection);}
						});
					} else if (roll < 12) {
						actions.push(editor => {
							const block = at(editor, pick, candidate => candidate.type === 'txt_virtual_button_state');
							const value = ['a', 'b', '__none__'][other % 3];
							if (block?.getField('BUTTON_ID').getOptions(false).some((option: any) => option[1] === value)) {block.setFieldValue(value, 'BUTTON_ID');}
						});
					} else if (roll < 13) {
						actions.push(editor => at(editor, pick, candidate => candidate.getField('MOTOR'))?.setFieldValue(String((other % 4) + 1), 'MOTOR'));
					} else if (roll < 15) {
						actions.push(editor => at(editor, pick)?.dispose(other % 2 === 0));
					} else if (roll < 16) {
						actions.push(editor => at(editor, pick, candidate => candidate.getParent())?.unplug(other % 2 === 0));
					} else if (roll < 17) {
						// 改按鈕名稱、刪除按鈕或新增按鈕：和介面一樣改完立刻整理
						actions.push(editor => {
							const list = editor.context.txtVirtualControlsState.document.controls;
							if (pick % 3 === 0 && list.length > 1) {list.splice(other % list.length, 1);}
							else if (pick % 3 === 1 && list.length) {list[other % list.length].displayName = `name ${other % 7}`;}
							else {['a', 'b'].filter(name => !list.some((item: any) => item.stableId === name)).forEach(name => list.push(control(name)));}
							editor.context.refresh();
						});
					} else if (roll < 21) {
						seen.undos++;
						actions.push(editor => editor.workspace.undo(pick % 3 === 0));
					} else if (roll < 22) {
						seen.boards++;
						actions.push(editor => {
							editor.context.currentBoard = pick % 2 ? 'uno' : 'txt';
							editor.context.protect();
						});
					} else if (roll < 23) {
						seen.rebuilds++;
						actions.push(editor => editor.open(editor.Blockly.serialization.workspaces.save(editor.workspace)));
					} else {
						actions.push(editor => editor.workspace.fireChangeListener(new editor.Blockly.Events.Selected()));
					}
				}
				const results = [];
				for (const editor of editors) {
					actions.forEach(action => action(editor));
					const preflight = JSON.stringify(editor.context.preflight());
					await settle();
					results.push({ ...editor.snapshot(), preflight });
				}
				assert.deepStrictEqual(results[1], results[0], `seed ${firstSeed}, round ${round}`);
				const text = results[0].warnings.map(([, warning]: string[]) => warning).join('\n');
				seen.orphan += Number(text.includes('must be placed inside'));
				seen.invalid += Number(text.includes('no longer exists'));
				seen.conflict += Number(/M\d/.test(text));
			}
			seen.toasts += editors[0].toasts.length;
			assert.ok(editors[1].counts.redraws < editors[0].counts.redraws / 2);
			editors.forEach(editor => editor.workspace.dispose());
		}
		for (const [name, count] of Object.entries(seen)) {assert.ok(count > 5, `the scenario must cover ${name} (${count})`);}
	});

	test('a big delete checks the workspace twice instead of once per block', async () => {
		for (const [immediate, expected] of [[true, 100], [false, 2]] as const) {
			const editor = createEditor(immediate);
			const blocks = Array.from({ length: 100 }, (_, i) => editor.add('txt_wait', `wait-${i}`));
			await settle();
			editor.counts.refreshes = 0;
			editor.counts.validations = 0;
			blocks.forEach(block => block.dispose(false));
			await settle();
			assert.deepStrictEqual([editor.counts.refreshes, editor.counts.validations], [expected, expected]);
			editor.workspace.dispose();
		}
	});

	test('scrolling does not redraw buttons whose name is already shown', async () => {
		const editor = createEditor();
		editor.context.txtVirtualControlsState.document.controls.push(control('a'));
		const block = editor.add('txt_virtual_button_state', 'button', { BUTTON_ID: 'a' });
		await settle();
		editor.counts.redraws = 0;
		editor.workspace.fireChangeListener(new editor.Blockly.Events.Selected());
		assert.strictEqual(editor.counts.redraws, 0);
		editor.context.txtVirtualControlsState.document.controls[0].displayName = 'Renamed';
		editor.context.refresh();
		assert.deepStrictEqual([editor.counts.redraws, block.getField('BUTTON_ID').getText()], [1, 'Renamed']);
		editor.workspace.dispose();
	});

	test('blocks in other workspaces refresh at once even while the editor is in a batch', async () => {
		const editor = createEditor();
		editor.context.txtVirtualControlsState.document.controls.push(control('a'));
		const preview = new editor.Blockly.Workspace();
		const block = editor.add('txt_virtual_button_state', 'preview', { BUTTON_ID: 'a' }, preview);
		await settle();
		const move = new editor.Blockly.Events.BlockMove(editor.add('txt_wait', 'wait'));
		editor.workspace.fireChangeListener(move);
		editor.context.txtVirtualControlsState.document.controls = [];
		preview.fireChangeListener(new editor.Blockly.Events.BlockMove(block));
		assert.match(editor.warnings.get('preview') || '', /no longer exists/);
		preview.dispose();
		editor.workspace.dispose();
	});
});
