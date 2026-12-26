/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileService } from '../../services/fileService';
import {
	ManagedRuntimeDownloadError,
	ManagedRuntimeDownloader,
} from '../../services/managedRuntimeDownloader';
import { RuntimeDownload } from '../../types/managedRuntime';
import { sha256 } from '../../services/managedRuntimeManifest';
import { classifyCoreFailure } from '../../services/coreFailureClassifier';

suite('ManagedRuntime Downloader', () => {
	let root: string;
	const bytes = Buffer.from('verified runtime bytes');
	let download: RuntimeDownload;

	setup(() => {
		root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'managed-download-'));
		download = {
			url: 'https://github.com/example/runtime.tar.gz',
			sha256: sha256(bytes),
			size: bytes.length,
			license: 'MIT',
			source: 'https://github.com/example/runtime',
		};
	});

	teardown(() => fs.rmSync(root, { recursive: true, force: true }));

	test('writes exact bytes only after length and checksum verification', async () => {
		const fetcher: typeof fetch = async () => ({
			ok: true,
			status: 200,
			url: download.url,
			headers: new Headers({ 'content-length': String(bytes.length) }),
			arrayBuffer: async () => bytes,
		}) as unknown as Response;
		const downloader = new ManagedRuntimeDownloader(new FileService(root), { fetcher });

		const result = await downloader.download(download, 'downloads/runtime.tar.gz');

		assert.strictEqual(result.sha256, download.sha256);
		assert.deepStrictEqual(fs.readFileSync(path.join(root, 'downloads', 'runtime.tar.gz')), bytes);
	});

	test('does not commit bytes when the checksum is wrong', async () => {
		const fetcher: typeof fetch = async () => ({
			ok: true,
			status: 200,
			url: download.url,
			headers: new Headers({ 'content-length': String(bytes.length) }),
			arrayBuffer: async () => bytes,
		}) as unknown as Response;
		const downloader = new ManagedRuntimeDownloader(new FileService(root), { fetcher });

		await assert.rejects(
			() => downloader.download({ ...download, sha256: '0'.repeat(64) }, 'downloads/runtime.tar.gz'),
			(error: unknown) => error instanceof ManagedRuntimeDownloadError && error.code === 'checksum-mismatch'
		);
		assert.ok(!fs.existsSync(path.join(root, 'downloads', 'runtime.tar.gz')));
	});

	test('accepts a compressed transfer length while still verifying decoded bytes', async () => {
		const decodedBytes = Buffer.from('decoded-runtime-bytes');
		const compressedDownload = { ...download, sha256: sha256(decodedBytes), size: decodedBytes.length };
		const fetcher: typeof fetch = async () => ({
			ok: true,
			status: 200,
			url: compressedDownload.url,
			headers: new Headers({ 'content-length': '7', 'content-encoding': 'gzip' }),
			arrayBuffer: async () => decodedBytes,
		}) as unknown as Response;
		const result = await new ManagedRuntimeDownloader(new FileService(root), { fetcher })
			.download(compressedDownload, 'downloads/runtime.tar.gz');
		assert.strictEqual(result.size, decodedBytes.length);
		assert.deepStrictEqual(fs.readFileSync(path.join(root, 'downloads', 'runtime.tar.gz')), decodedBytes);
	});

	test('rejects an untrusted final redirect and oversized response', async () => {
		const redirected: typeof fetch = async () => ({
			ok: true,
			status: 200,
			url: 'https://attacker.invalid/runtime.tar.gz',
			headers: new Headers(),
			arrayBuffer: async () => bytes,
		}) as unknown as Response;
		await assert.rejects(
			() => new ManagedRuntimeDownloader(new FileService(root), { fetcher: redirected }).download(download, 'runtime'),
			(error: unknown) => error instanceof ManagedRuntimeDownloadError && error.code === 'untrusted-redirect'
		);

		const oversized: typeof fetch = async () => ({
			ok: true,
			status: 200,
			url: download.url,
			headers: new Headers({ 'content-length': String(bytes.length + 1) }),
			arrayBuffer: async () => bytes,
		}) as unknown as Response;
		await assert.rejects(
			() => new ManagedRuntimeDownloader(new FileService(root), { fetcher: oversized }).download(download, 'runtime'),
			(error: unknown) => error instanceof ManagedRuntimeDownloadError && error.code === 'unexpected-size'
		);
	});

	test('validates every redirect hop before requesting it', async () => {
		const requested: string[] = [];
		const fetcher: typeof fetch = async input => {
			requested.push(String(input));
			return {
				ok: false,
				status: 302,
				url: download.url,
				headers: new Headers({ location: 'https://attacker.invalid/runtime.tar.gz' }),
				arrayBuffer: async () => new ArrayBuffer(0),
			} as unknown as Response;
		};

		await assert.rejects(
			() => new ManagedRuntimeDownloader(new FileService(root), { fetcher }).download(download, 'runtime'),
			(error: unknown) => error instanceof ManagedRuntimeDownloadError && error.code === 'untrusted-redirect'
		);
		assert.deepStrictEqual(requested, [download.url]);
	});

	test('follows an allowed redirect with manual redirect handling', async () => {
		const redirectedUrl = 'https://objects.githubusercontent.com/example/runtime.tar.gz';
		const fetcher: typeof fetch = async input => String(input) === download.url
			? ({
				ok: false,
				status: 302,
				url: download.url,
				headers: new Headers({ location: redirectedUrl }),
				arrayBuffer: async () => new ArrayBuffer(0),
			} as unknown as Response)
			: ({
				ok: true,
				status: 200,
				url: redirectedUrl,
				headers: new Headers({ 'content-length': String(bytes.length) }),
				arrayBuffer: async () => bytes,
			} as unknown as Response);

		const result = await new ManagedRuntimeDownloader(new FileService(root), { fetcher })
			.download(download, 'runtime');

		assert.strictEqual(result.sha256, download.sha256);
	});

	test('honors cancellation before making a request', async () => {
		let called = false;
		const fetcher: typeof fetch = async () => {
			called = true;
			throw new Error('should not run');
		};
		const controller = new AbortController();
		controller.abort();
		await assert.rejects(
			() => new ManagedRuntimeDownloader(new FileService(root), { fetcher }).download(download, 'runtime', { signal: controller.signal }),
			(error: unknown) => error instanceof ManagedRuntimeDownloadError && error.code === 'cancelled'
		);
		assert.strictEqual(called, false);
	});

	suite('slow connections', () => {
		/** Sends the chunks with a pause before each one; after the last chunk the connection stays open but silent. */
		function serve(chunks: Buffer[], pauseMs: number, close = true): typeof fetch {
			return async (_input, init) => {
				const signal = init!.signal!;
				const body = new ReadableStream<Uint8Array>({
					async start(controller) {
						signal.addEventListener('abort', () => controller.error(new DOMException('This operation was aborted', 'AbortError')));
						for (const chunk of chunks) {
							await new Promise(resolve => setTimeout(resolve, pauseMs));
							if (signal.aborted) {return;}
							controller.enqueue(chunk);
						}
						if (close) {controller.close();}
					},
				});
				const response = new Response(body);
				Object.defineProperty(response, 'url', { value: download.url });
				return response;
			};
		}
		const byteByByte = [...bytes].map(value => Buffer.from([value]));
		const run = (fetcher: typeof fetch, options = {}) => new ManagedRuntimeDownloader(new FileService(root), { fetcher })
			.download(download, 'runtime', { noProgressTimeoutMs: 400, ...options });
		const hasCode = (code: string) => (error: unknown) => error instanceof ManagedRuntimeDownloadError && error.code === code;

		test('finishes a slow download that keeps moving past the no-progress limit', async () => {
			const received: number[] = [];
			const startedAt = Date.now();
			await run(serve(byteByByte, 30), { onProgress: (count: number) => received.push(count) });
			assert.ok(Date.now() - startedAt > 400, 'the download must take longer than the limit');
			assert.deepStrictEqual(fs.readFileSync(path.join(root, 'runtime')), bytes);
			assert.deepStrictEqual(received, byteByByte.map((_, index) => index + 1));
		});

		test('stops a download that goes silent, as a timeout and not a cancellation', async () => {
			await assert.rejects(run(serve([bytes.subarray(0, 7)], 1, false), { noProgressTimeoutMs: 50 }), (error: unknown) => {
				assert.ok(hasCode('timeout')(error));
				// A cancellation would also stop the fallback to an installed PlatformIO Core.
				assert.notStrictEqual(classifyCoreFailure(error, 'probe'), 'cancelled');
				return true;
			});
			assert.ok(!fs.existsSync(path.join(root, 'runtime')));
		});

		test('stops at the total limit even when bytes keep arriving', async () => {
			await assert.rejects(run(serve(byteByByte, 30), { totalTimeoutMs: 200 }), hasCode('timeout'));
		});

		test('reports a cancellation in the middle of the download', async () => {
			const controller = new AbortController();
			await assert.rejects(
				run(serve(byteByByte, 30), { signal: controller.signal, onProgress: () => controller.abort() }),
				hasCode('cancelled')
			);
		});

		test('rejects extra bytes as soon as they arrive', async () => {
			await assert.rejects(run(serve([bytes, Buffer.from('x')], 1, false)), hasCode('unexpected-size'));
			assert.ok(!fs.existsSync(path.join(root, 'runtime')));
		});
	});
});
