/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as path from 'path';
import { BlockContractService } from '../../services/blockContractService';

type TxtMOutputValidationApi = {
	M_COMPONENTS: Record<string, {
		key: string;
		requiresDirection: boolean;
		valueLabelMessageKey: string;
		generatorMode: string;
		sharedPinPolicy: string;
	}>;
};

const validation = require(path.join(
	__dirname,
	'..',
	'..',
	'..',
	'media',
	'js',
	'txtMOutputValidation.js'
)) as TxtMOutputValidationApi;

suite('TXT M Output Metadata Tests', () => {
	test('component metadata 應明確描述方向需求、數值文案、generator mode 與 shared-pin policy', () => {
		assert.strictEqual(validation.M_COMPONENTS.MOTOR.requiresDirection, true);
		assert.strictEqual(validation.M_COMPONENTS.MOTOR.generatorMode, 'signed-speed');
		assert.strictEqual(validation.M_COMPONENTS.MOTOR.valueLabelMessageKey, 'TXT_MOTOR_SPEED_SET');

		assert.strictEqual(validation.M_COMPONENTS.LAMP.requiresDirection, false);
		assert.strictEqual(validation.M_COMPONENTS.LAMP.generatorMode, 'unsigned-level');
		assert.strictEqual(validation.M_COMPONENTS.LAMP.valueLabelMessageKey, 'TXT_LAMP_BRIGHTNESS');

		for (const component of Object.values(validation.M_COMPONENTS)) {
			assert.strictEqual(component.sharedPinPolicy, 'm-port-exclusive');
		}
	});

	test('正式積木契約應為 txt_motor_speed SPEED 放入預設數字', () => {
		const projectRoot = path.join(__dirname, '..', '..', '..');
		const block = new BlockContractService(projectRoot).getBlock('txt_motor_speed');
		assert.ok(block, 'txt_motor_speed should exist in the runtime contract');
		const variant = block?.variants.txt;
		assert.ok(variant, 'txt_motor_speed should expose a TXT-specific runtime variant');

		const speedInput = variant?.inputs.find(input => input.name === 'SPEED');
		assert.strictEqual(speedInput?.connection.enabled, true);
		assert.deepStrictEqual(speedInput?.connection.check, ['Number']);

		const minimalState = variant?.minimalState as any;
		assert.strictEqual(minimalState.inputs?.SPEED?.shadow?.type, 'math_number', 'SPEED should use a math_number shadow');
		assert.strictEqual(minimalState.inputs?.SPEED?.shadow?.fields?.NUM, 512, 'SPEED should default to 512');
	});
});
