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
 * 下拉選單與 RC 衝突檢查在大型專案會被呼叫上百次，不可每次走訪整個工作區；
 * 同時選項順序與產生的程式碼必須和走訪整個工作區時完全相同。
 */

const ROOT = path.join(__dirname, '..', '..', '..');

const DROPDOWNS = [
	{ type: 'servo_move', field: 'VAR', setup: 'servo_setup', nameField: 'VAR' },
	{ type: 'servo_stop', field: 'VAR', setup: 'servo_setup', nameField: 'VAR' },
	{ type: 'encoder_read', field: 'VAR', setup: 'encoder_setup', nameField: 'VAR' },
	{ type: 'encoder_reset', field: 'VAR', setup: 'encoder_setup', nameField: 'VAR' },
	{ type: 'encoder_pid_setup', field: 'VAR', setup: 'encoder_setup', nameField: 'VAR' },
	{ type: 'encoder_pid_compute', field: 'PID_VAR', setup: 'encoder_pid_setup', nameField: 'PID_VAR' },
	{ type: 'encoder_pid_reset', field: 'PID_VAR', setup: 'encoder_pid_setup', nameField: 'PID_VAR' },
	{ type: 'threshold_function_read', field: 'FUNC', setup: 'threshold_function_setup', nameField: 'NAME' },
];

// 積木定義沿用 Skill contract 產生器的共用 runtime（Blockly 的積木註冊是全域的，只能載入一次）
function loadBlockly(): any {
	const shared = (global as any).Blockly;
	if (shared?.Blocks?.esp32_rc_receiver_init) {
		return shared;
	}
	return require(path.join(ROOT, 'scripts', 'generate-skill-contract.js')).loadRuntime().Blockly;
}

function loadMicropythonGenerator(Blockly: any): any {
	const quiet = { log() {}, info() {}, warn() {}, error() {}, debug() {} };
	const context: any = { Blockly, console: quiet, log: quiet, languageManager: { getMessage: (key: string) => key } };
	context.window = context;
	vm.createContext(context);
	for (const name of ['index.js', 'logic.js', 'rc.js']) {
		const filename = path.join(ROOT, 'media', 'blockly', 'generators', 'micropython', name);
		vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
	}
	return context.micropythonGenerator;
}

function countFullScans(workspace: any): () => number {
	const original = workspace.getAllBlocks.bind(workspace);
	let calls = 0;
	workspace.getAllBlocks = (ordered?: boolean) => {
		calls++;
		return original(ordered);
	};
	return () => calls;
}

suite('Workspace scan reduction contract', () => {
	let Blockly: any;
	let previousBoard: string;

	suiteSetup(function () {
		this.timeout(30000);
		Blockly = loadBlockly();
		previousBoard = (global as any).window.currentBoard;
	});

	suiteTeardown(() => {
		(global as any).window.currentBoard = previousBoard;
	});

	/** 建立順序與逐層走訪順序不同的工作區，並混入巢狀、換過父積木與已刪除的設定積木。 */
	function buildSetups(workspace: any, setup: string, nameField: string): void {
		const create = (name: string) => {
			const block = workspace.newBlock(setup);
			block.setFieldValue(name, nameField);
			return block;
		};
		const container = workspace.newBlock('controls_if');
		const nested = create('nested');
		container.getInput('DO0').connection.connect(nested.previousConnection);
		nested.nextConnection.connect(create('afterNested').previousConnection);
		const topFirst = create('topFirst');
		create('topSecond').nextConnection.connect(create('chained').previousConnection);
		create('removed').dispose(true);
		// 拆下再接回會改變頂層順序
		const moved = workspace.newBlock('controls_if');
		moved.getInput('DO0').connection.connect(topFirst.previousConnection);
		topFirst.unplug(false);
		create('last');
	}

	for (const { type, field, setup, nameField } of DROPDOWNS) {
		test(`${type}: options keep the full-scan order without scanning or logging per call`, () => {
			(global as any).window.currentBoard = 'uno';
			const workspace = new Blockly.Workspace();
			const messages: string[] = [];
			const log = (global as any).log;
			const originalInfo = log.info;
			try {
				buildSetups(workspace, setup, nameField);
				const reader = workspace.newBlock(type);
				const current = reader.getFieldValue(field);
				const names: string[] = workspace
					.getAllBlocks(false)
					.filter((block: any) => block.type === setup)
					.map((block: any) => block.getFieldValue(nameField))
					.filter((name: string) => name !== current);
				const creationOrder: string[] = workspace
					.getBlocksByType(setup, false)
					.map((block: any) => block.getFieldValue(nameField))
					.filter((name: string) => name !== current);
				assert.notDeepStrictEqual(creationOrder, names, 'the fixture must tell the two orders apart');

				const scans = countFullScans(workspace);
				log.info = (message: string) => messages.push(message);
				const options = reader.getField(field).getOptions(false);
				assert.deepStrictEqual(options, [current, ...names].map(name => [name, name]));
				assert.strictEqual(scans(), 0, 'building the options must not walk the whole workspace');
				assert.deepStrictEqual(messages, [], 'building the options must not post log messages');
			} finally {
				log.info = originalInfo;
				workspace.dispose();
			}
		});
	}

	test('RC conflict check is always current and does not scan the workspace for every RC block', () => {
		(global as any).window.currentBoard = 'cyberbrick';
		const generator = loadMicropythonGenerator(Blockly);
		const workspace = new Blockly.Workspace();
		const skipped = /cannot be used together/;
		try {
			const main = workspace.newBlock('micropython_main');
			const wrapper = workspace.newBlock('controls_if');
			const master = workspace.newBlock('rc_master_init');
			const slave = workspace.newBlock('rc_slave_init');
			main.inputList.find((input: any) => input.name && input.connection).connection.connect(master.previousConnection);
			master.nextConnection.connect(wrapper.previousConnection);
			wrapper.getInput('DO0').connection.connect(slave.previousConnection);

			const scans = countFullScans(workspace);
			// 不經過 workspaceToCode，直接要單一積木的程式碼
			generator.init(workspace);
			const baseline = scans();
			const direct = () => String(generator.blockToCode(master, true));
			assert.match(direct(), skipped);
			wrapper.setDisabledReason(true, 'test');
			assert.doesNotMatch(direct(), skipped, 'a receiver inside a disabled parent is not a conflict');
			wrapper.setDisabledReason(false, 'test');
			assert.match(direct(), skipped, 'the answer must not be kept from an earlier call');
			slave.setDisabledReason(true, 'test');
			assert.doesNotMatch(direct(), skipped);
			slave.setDisabledReason(false, 'test');
			slave.dispose(true);
			assert.doesNotMatch(direct(), skipped);
			assert.strictEqual(scans(), baseline, 'the conflict check must not walk the whole workspace');
		} finally {
			workspace.dispose();
		}
	});
});
