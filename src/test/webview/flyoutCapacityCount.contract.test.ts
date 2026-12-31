/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

const Blockly = require('blockly');
const RUNTIME_PATH = path.join(__dirname, '..', '..', '..', 'media', 'js', 'blocklyRuntime.js');

/** 用正式的 blocklyRuntime.js 建立工作區；inject 換成沒有畫面的 Workspace，選項解析仍走 Blockly。 */
function createWorkspace(options: Record<string, unknown>): any {
	const window: Record<string, any> = { addEventListener() {}, dispatchEvent() {} };
	const headless = Object.create(Blockly, {
		inject: { value: (_container: unknown, injected: Record<string, unknown>) => new Blockly.Workspace(new Blockly.Options(injected)) },
	});
	window.Blockly = headless;
	vm.runInContext(
		fs.readFileSync(RUNTIME_PATH, 'utf8'),
		vm.createContext({ window, Blockly: headless, console, CustomEvent: class {} }),
		{ filename: RUNTIME_PATH }
	);
	return window.blocklyRuntime.createWorkspace({}, options);
}

suite('Flyout capacity count', () => {
	const original = Blockly.Workspace.prototype;
	const LIMITS = { maxInstances: { math_number: 2 } };

	test('an unlimited workspace answers capacity checks without counting every block', () => {
		const workspace = createWorkspace(LIMITS);
		workspace.newBlock('math_number');
		workspace.newBlock('text');
		let fullCounts = 0;
		workspace.getAllBlocks = function (...args: unknown[]) {
			fullCounts++;
			return original.getAllBlocks.apply(this, args);
		};

		for (let i = 0; i < 50; i++) {workspace.isCapacityAvailable({ text: 1 });}

		assert.strictEqual(fullCounts, 0);
		workspace.dispose();
	});

	test('capacity answers stay the same as Blockly while blocks come and go', () => {
		const workspace = createWorkspace(LIMITS);
		const requests = [{ math_number: 1 }, { math_number: 2 }, { math_number: 3 }, { text: 1 }, { text: 500 }, { math_number: 1, text: 4 }];
		const compare = () => {
			assert.strictEqual(workspace.remainingCapacity(), original.remainingCapacity.call(workspace));
			for (const request of requests) {
				const expected = original.isCapacityAvailable.call(
					Object.create(workspace, { remainingCapacity: { value: original.remainingCapacity } }),
					request
				);
				assert.strictEqual(workspace.isCapacityAvailable(request), expected, JSON.stringify(request));
			}
		};

		compare();
		const first = workspace.newBlock('math_number');
		compare();
		workspace.newBlock('math_number');
		compare();
		assert.strictEqual(workspace.isCapacityAvailable({ math_number: 1 }), false, 'the per-type limit still applies');
		first.dispose();
		compare();
		assert.strictEqual(workspace.isCapacityAvailable({ math_number: 1 }), true);
		workspace.dispose();
	});

	test('a real total limit keeps Blockly\'s own count', () => {
		const workspace = createWorkspace({ maxBlocks: 2 });
		workspace.newBlock('text');
		assert.strictEqual(workspace.remainingCapacity(), 1);
		assert.strictEqual(workspace.isCapacityAvailable({ text: 2 }), false);
		workspace.dispose();
	});
});
