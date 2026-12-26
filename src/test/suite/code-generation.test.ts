/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

suite('Main block generation contract', () => {
	test('Arduino and CyberBrick generators emit enabled main roots and skip disabled top-level blocks', () => {
		const generatorRoot = path.join(__dirname, '..', '..', '..', 'media', 'blockly', 'generators');
		const arduino = fs.readFileSync(path.join(generatorRoot, 'arduino', 'index.js'), 'utf8');
		const micropython = fs.readFileSync(path.join(generatorRoot, 'micropython', 'index.js'), 'utf8');
		const cyberbrick = fs.readFileSync(path.join(generatorRoot, 'micropython', 'cyberbrick.js'), 'utf8');
		assert.match(arduino, /if \(!block\.isEnabled\(\) \|\| block\.getInheritedDisabled\(\)\)/);
		assert.match(arduino, /void setup\(\)/);
		assert.match(arduino, /void loop\(\)/);
		assert.match(micropython, /if \(!block\.isEnabled\(\) \|\| block\.getInheritedDisabled\(\)\)/);
		assert.match(cyberbrick, /forBlock\['micropython_main'\]/);
	});
});
