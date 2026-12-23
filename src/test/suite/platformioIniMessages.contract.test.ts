/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

suite('Messages that change platformio.ini carry complete settings (spec 089)', () => {
	const source = fs.readFileSync(path.resolve(__dirname, '../../../media/js/blocklyEdit.js'), 'utf8');

	test('every code update carries the libraries the blocks need', () => {
		const messages = source.split("command: 'updateCode',").slice(1).map(text => text.slice(0, text.indexOf('});')));
		assert.ok(messages.length >= 4);
		for (const message of messages) {assert.match(message, /\.\.\.getGeneratedBuildSettings\(\)/);}
	});

	test('changing the board generates code for the new board before sending its libraries', () => {
		const start = source.indexOf('switchBoardTo = async selectedBoard => {');
		const generate = source.indexOf('generateCode(workspace);', start);
		const send = source.indexOf("command: 'updateBoard'", start);
		assert.ok(start > 0 && generate > start && generate < send);
	});
});
