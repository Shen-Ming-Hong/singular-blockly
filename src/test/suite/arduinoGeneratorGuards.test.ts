/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as Blockly from 'blockly';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

// 執行正式的 Arduino／MicroPython 產生器檔案，只用假積木提供父層與欄位值。

const GENERATOR_ROOT = path.join(__dirname, '..', '..', '..', 'media', 'blockly', 'generators');

function loadGenerators(...files: string[]): any {
	const log = { info() {}, warn() {}, error() {}, debug() {} };
	const window: any = { Blockly, log, getCurrentBoard: () => 'esp32' };
	for (const file of files) {
		const source = path.join(GENERATOR_ROOT, file);
		// 各檔案都有自己的頂層 const，包成函式避免互相衝突
		vm.runInNewContext(`(function () {${fs.readFileSync(source, 'utf8')}\n})()`, { window, Blockly, log, console, Map, Set }, { filename: source });
	}
	return window;
}

/** 由內到外列出積木類型，回傳最內層的積木 */
function nested(...types: string[]): any {
	const [type, ...parents] = types;
	return { type, getSurroundParent: () => (parents.length > 0 ? nested(...parents) : null) };
}

suite('Arduino generator guards', () => {
	test('blocks outside setup, loop or a function are treated as orphans', () => {
		const arduino = loadGenerators('arduino/index.js').arduinoGenerator;
		assert.strictEqual(arduino.isInAllowedContext(nested('controls_if')), false);
		assert.strictEqual(arduino.isInAllowedContext(nested('controls_if', 'controls_repeat')), false);
		assert.strictEqual(arduino.isInAllowedContext(nested('controls_if', 'controls_repeat', 'arduino_setup_loop')), true);
		assert.strictEqual(arduino.isInAllowedContext(nested('controls_if', 'arduino_function')), true);

		const micropython = loadGenerators('micropython/index.js').micropythonGenerator;
		assert.strictEqual(micropython.isInAllowedContext(nested('controls_if')), false);
		assert.strictEqual(micropython.isInAllowedContext(nested('controls_if', 'micropython_main')), true);
	});

	test('an orphan control block generates nothing and is skipped at the top level', () => {
		const arduino = loadGenerators('arduino/index.js', 'arduino/logic.js').arduinoGenerator;
		assert.strictEqual(arduino.forBlock.controls_if(nested('controls_if')), '');

		arduino.init = () => undefined;
		arduino.finish = (code: string) => code;
		arduino.blockToCode = (block: any) => `code of ${block.type}\n`;
		const top = (type: string) => ({ type, isEnabled: () => true, getInheritedDisabled: () => false });
		const code = arduino.workspaceToCode({ getTopBlocks: () => [top('controls_if'), top('arduino_setup_loop')] });
		assert.match(code, /\[Skipped\] Orphan block: controls_if/);
		assert.doesNotMatch(code, /code of controls_if/);
		assert.match(code, /code of arduino_setup_loop/);
	});

	test('ESP32 PWM resolution is lowered when frequency × 2^resolution exceeds 80 MHz', () => {
		const validate = loadGenerators('arduino/index.js', 'arduino/io.js').validateAndAdjustPwmConfig;
		const result = (frequency: number, resolution: number) => {
			const { resolution: final, adjusted } = validate(frequency, resolution);
			return [final, adjusted];
		};
		assert.deepStrictEqual(result(75000, 8), [8, false]);
		assert.deepStrictEqual(result(5000, 13), [13, false]);
		assert.deepStrictEqual(result(75000, 12), [10, true]);
		assert.deepStrictEqual(result(80000, 16), [9, true]);
	});

	test('text_print uses println only when the new line option is checked', () => {
		const arduino = loadGenerators('arduino/index.js', 'arduino/text.js').arduinoGenerator;
		arduino.valueToCode = () => '"hi"';
		const print = (newLine: string) => arduino.forBlock.text_print({ getFieldValue: () => newLine });
		assert.strictEqual(print('TRUE'), 'Serial.println("hi");\n');
		assert.strictEqual(print('FALSE'), 'Serial.print("hi");\n');
	});

	test('any text_print block starts Serial once in setup', () => {
		const arduino = loadGenerators('arduino/index.js').arduinoGenerator;
		arduino.includes_ = {};
		arduino.setupCode_ = [];
		arduino.preCheckWorkspace({ getAllBlocks: () => [{ type: 'text_print' }, { type: 'text_print' }] });
		assert.deepStrictEqual(arduino.setupCode_, ['Serial.begin(9600);']);
	});
});
