/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

const PROJECT_ROOT = path.join(__dirname, '..', '..', '..');

interface FakeElement {
	id: string;
	textContent: string;
	attributes: Record<string, string>;
	setAttribute(name: string, value: string): void;
	querySelector(selector: string): FakeElement | null;
	addEventListener(): void;
}

function fakeElement(id: string, label?: FakeElement): FakeElement {
	return {
		id,
		textContent: '',
		attributes: {},
		setAttribute(name, value) {
			this.attributes[name] = value;
		},
		querySelector: () => label ?? null,
		addEventListener: () => {},
	};
}

/** 在假的 window／document 裡載入 experimentalBlockMarker.js，回傳元素與記下的錯誤。 */
function loadMarker() {
	const label = fakeElement('label');
	const elements: Record<string, FakeElement> = {
		experimentalBlocksNotice: fakeElement('experimentalBlocksNotice'),
		experimentalNoticeTitle: fakeElement('experimentalNoticeTitle'),
		experimentalNoticeDesc: fakeElement('experimentalNoticeDesc'),
		experimentalBlocksIndicator: fakeElement('experimentalBlocksIndicator', label),
	};
	const errors: unknown[][] = [];
	const window: Record<string, unknown> = {
		log: { info: () => {}, warn: () => {}, error: (...args: unknown[]) => errors.push(args) },
		addEventListener: () => {},
		languageManager: { getMessage: (key: string) => `msg:${key}` },
	};
	const document = {
		getElementById: (id: string) => elements[id] ?? null,
		addEventListener: () => {},
	};
	const context = vm.createContext({ window, document, console: { log: () => {}, info: () => {} } });
	vm.runInContext(fs.readFileSync(path.join(PROJECT_ROOT, 'media/js/experimentalBlockMarker.js'), 'utf8'), context);
	return { notice: window.experimentalBlocksNotice as { updateTexts(): void; init(): void }, elements, label, errors };
}

suite('Experimental blocks notice texts', () => {
	test('updating texts before init() finds the notice elements instead of logging an error', () => {
		const { notice, elements, label, errors } = loadMarker();

		// 編輯器套用語言時會先呼叫 updateTexts()，之後才呼叫 init()。
		notice.updateTexts();

		assert.deepStrictEqual(errors, []);
		assert.strictEqual(elements.experimentalNoticeTitle.textContent, 'msg:EXPERIMENTAL_BLOCKS_TITLE');
		assert.strictEqual(elements.experimentalNoticeDesc.textContent, 'msg:EXPERIMENTAL_BLOCKS_DESC');
		assert.strictEqual(label.textContent, 'msg:EXPERIMENTAL_BLOCKS_LABEL');
		assert.strictEqual(elements.experimentalBlocksIndicator.attributes['aria-label'], 'msg:EXPERIMENTAL_BLOCKS_LABEL');
	});

	test('init() after an early text update still wires the same elements', () => {
		const { notice, elements, errors } = loadMarker();
		notice.updateTexts();
		notice.init();

		assert.deepStrictEqual(errors, []);
		assert.strictEqual(elements.experimentalNoticeTitle.textContent, 'msg:EXPERIMENTAL_BLOCKS_TITLE');
		assert.strictEqual(elements.experimentalBlocksIndicator.attributes.title, 'msg:EXPERIMENTAL_BLOCKS_DESC');
	});
});
