/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

suite('Feedback screenshot Webview contract', () => {
	const source = fs.readFileSync(path.resolve(__dirname, '../../../media/js/feedback.js'), 'utf8');
	const html = fs.readFileSync(path.resolve(__dirname, '../../../media/html/feedback.html'), 'utf8');

	test('re-encodes through Canvas with fixed dimensions and size limits', () => {
		assert.ok(source.includes('SCREENSHOT_SOURCE_BYTES_MAX'));
		assert.ok(source.includes('sourceImageDimensions(file)'));
		assert.ok(source.includes('SCREENSHOT_SOURCE_PIXELS_MAX'));
		assert.ok(source.includes('createImageBitmap(file)'));
		assert.ok(source.includes('document.createElement(\'canvas\')'));
		assert.ok(source.includes('canvas.toBlob'));
		assert.ok(source.includes('1920'));
		assert.ok(source.includes('3 * 1024 * 1024'));
	});

	/** 執行正式的 sanitizeScreenshot；畫布換成只回報指定大小的假畫布 */
	async function encode(sizes: { png: number; jpeg: number[] }) {
		const code = source.slice(source.indexOf('function canvasBlob'), source.indexOf('function clearScreenshotState'));
		const requested: string[] = [];
		const jpeg = [...sizes.jpeg];
		const canvas = {
			getContext: () => ({ drawImage() {} }),
			toBlob: (done: (blob: Blob) => void, type: string, quality?: number) => {
				requested.push(quality ? `${type}@${quality}` : type);
				done(new Blob([new Uint8Array(type === 'image/png' ? sizes.png : jpeg.shift() ?? 0)], { type }));
			},
		};
		const context = vm.createContext({
			document: { createElement: () => canvas },
			createImageBitmap: async () => ({ width: 1280, height: 960, close() {} }),
			btoa,
			Uint8Array,
		});
		vm.runInContext(`${code}\nsourceImageDimensions = async () => {}; this.sanitize = sanitizeScreenshot;`, context);
		const { blob } = await (context as any).sanitize({ type: 'image/png' });
		return { type: blob.type, size: blob.size, requested };
	}

	test('keeps small screenshots as PNG and sends large ones as the smaller JPEG', async () => {
		const MB = 1024 * 1024;
		assert.deepStrictEqual(await encode({ png: MB, jpeg: [] }), { type: 'image/png', size: MB, requested: ['image/png'] });
		assert.deepStrictEqual(await encode({ png: 2 * MB, jpeg: [MB / 4] }), {
			type: 'image/jpeg',
			size: MB / 4,
			requested: ['image/png', 'image/jpeg@0.9'],
		});
		assert.strictEqual((await encode({ png: 1.5 * MB, jpeg: [2 * MB] })).type, 'image/png', 'JPEG 沒有比較小時留用 PNG');
		assert.deepStrictEqual((await encode({ png: 5 * MB, jpeg: [4 * MB, 2 * MB] })).requested, ['image/png', 'image/jpeg@0.9', 'image/jpeg@0.8']);
		await assert.rejects(encode({ png: 9 * MB, jpeg: [6 * MB, 5 * MB, 4 * MB] }), /too-large/);
	});

	test('discards screenshot work superseded by a new selection or removal', () => {
		assert.ok(source.includes('let screenshotGeneration = 0'));
		assert.ok(source.includes('const generation = ++screenshotGeneration'));
		assert.ok(source.includes('generation !== screenshotGeneration'));
	});

	test('provides explicit preview, privacy warning, and removal controls', () => {
		assert.ok(html.includes('id="screenshotPreview"'));
		assert.ok(html.includes('id="removeScreenshotButton"'));
		assert.ok(html.includes('id="screenshotPrivacyWarning"'));
		assert.ok(source.includes('URL.revokeObjectURL'));
	});

	test('does not send browser File metadata to the Extension Host', () => {
		assert.ok(!source.includes('file.name'));
		assert.ok(!source.includes('file.path'));
		assert.ok(!source.includes('file.lastModified'));
		assert.ok(source.includes('bytesBase64'));
	});
});
