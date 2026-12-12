/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { FEEDBACK_LIMITS } from '../../types/feedback';

const root = path.resolve(__dirname, '../../..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

suite('Feedback field length Webview contract', () => {
	const source = read('media/js/feedback.js');
	const html = read('media/html/feedback.html');
	const panel = read('src/webview/feedbackPanel.ts');
	const workerSchemas = read('workers/feedback/src/domain/schemas.ts');
	const migration = read('workers/feedback/migrations/0001_initial.sql');

	test('Webview, Extension Host, Worker, and D1 use the same summary and description limits', () => {
		const match = source.match(/const limits = \{([\s\S]*?)\};/);
		assert.ok(match, 'feedback.js declares its limits');
		const webviewLimits = Object.fromEntries(Array.from(match[1].matchAll(/(\w+):\s*(\d+)/g), ([, key, value]) => [key, Number(value)]));
		for (const key of ['titleMin', 'titleMax', 'descriptionMin', 'descriptionMax', 'stepsMax', 'expectedMax', 'messageMax'] as const) {
			assert.strictEqual(webviewLimits[key], FEEDBACK_LIMITS[key], `Webview ${key}`);
		}
		const { titleMin, titleMax, descriptionMin, descriptionMax } = FEEDBACK_LIMITS;
		assert.ok(workerSchemas.includes(`isBoundedString(value.title, ${titleMin}, ${titleMax})`));
		assert.ok(workerSchemas.includes(`isBoundedString(value.description, ${descriptionMin}, ${descriptionMax})`));
		assert.ok(migration.includes(`length(title) BETWEEN ${titleMin} AND ${titleMax}`));
		assert.ok(migration.includes(`length(description) BETWEEN ${descriptionMin} AND ${descriptionMax}`));
	});

	test('shows the allowed range under the summary and description before sending', () => {
		assert.ok(html.includes('aria-describedby="feedbackTitleHint feedbackTitleError"'));
		assert.ok(html.includes('aria-describedby="descriptionHint descriptionError"'));
		assert.ok(source.includes("setText('feedbackTitleHint', formatText(strings.lengthHint, limits.titleMin, limits.titleMax))"));
		assert.ok(source.includes("setText('descriptionHint', formatText(strings.lengthHint, limits.descriptionMin, limits.descriptionMax))"));
	});

	test('names the missed limit and current count instead of only a generic error', () => {
		for (const id of ['feedbackTitle', 'description', 'steps', 'expected']) {
			assert.ok(html.includes(`id="${id}Error"`), `${id} has an inline error`);
		}
		assert.ok(source.includes('strings.errorTooShort'));
		assert.ok(source.includes('strings.errorTooLong'));
		assert.ok(!/setCustomValidity\([^)]*errorValidation/.test(source), 'length errors do not fall back to the generic message');
		assert.ok(source.includes("element.setAttribute('aria-invalid', 'true')"));
		for (const key of ['FEEDBACK_LENGTH_HINT', 'FEEDBACK_ERROR_TOO_SHORT', 'FEEDBACK_ERROR_TOO_LONG']) {
			assert.ok(panel.includes(`'${key}'`), `${key} is sent to the Webview`);
		}
	});
});
