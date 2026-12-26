/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

// 積木上的無限動畫會讓畫布不停重畫：10 個實驗積木就讓閒置中的編輯器一直占用處理器。
suite('Experimental block outline', () => {
	const css = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'media', 'css', 'experimentalBlocks.css'), 'utf8');
	const rules = [...css.matchAll(/([^{}]*\.singular-experimental-block[^{}]*)\{([^{}]*)\}/g)].map(match => match[2]);

	test('keeps the dashed outline without animating blocks on the canvas', () => {
		assert.ok(rules.some(rule => rule.includes('stroke-dasharray')));
		assert.deepStrictEqual(rules.filter(rule => /\banimation/.test(rule)), []);
	});
});
