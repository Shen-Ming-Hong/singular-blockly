/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import { fetchFragment, parseFragmentUrl, readImportSource } from '../../../services/blockImport/fragmentFetcher';
import { FragmentError, MAX_FRAGMENT_BYTES } from '../../../services/blockImport/fragmentProtocol';

type Call = { url: string; init?: RequestInit };

function fakeFetch(responses: Array<Response | (() => Promise<Response>)>): { fetchImpl: typeof fetch; calls: Call[] } {
	const calls: Call[] = [];
	const fetchImpl = (async (url: string, init?: RequestInit) => {
		calls.push({ url, init });
		const next = responses.shift();
		if (!next) {
			throw new Error('no more responses');
		}
		return typeof next === 'function' ? next() : next;
	}) as unknown as typeof fetch;
	return { fetchImpl, calls };
}

function json(body: string, headers: Record<string, string> = { 'content-type': 'application/json' }, status = 200): Response {
	return new Response(body, { status, headers });
}

function redirect(location: string, status = 302): Response {
	return new Response(null, { status, headers: { location } });
}

async function expectCode(promise: Promise<unknown>, code: string, detail?: RegExp): Promise<void> {
	try {
		await promise;
	} catch (error) {
		assert.ok(error instanceof FragmentError, `expected FragmentError, got ${String(error)}`);
		assert.strictEqual(error.code, code);
		if (detail) {
			assert.match(error.detail ?? '', detail);
		}
		return;
	}
	assert.fail(`expected ${code}`);
}

suite('Block fragment fetcher (spec 085)', () => {
	test('link rules', () => {
		assert.strictEqual(parseFragmentUrl('https://academy.singular-ai.org/api/blockly-fragments/abc').hostname, 'academy.singular-ai.org');
		assert.strictEqual(parseFragmentUrl('https://example.com:443/a').hostname, 'example.com');
		for (const bad of [
			'http://example.com/a',
			'https://user:pw@example.com/a',
			'https://example.com:8443/a',
			'https://example.com/a#x',
			`https://example.com/${'a'.repeat(2048)}`,
			'file:///etc/passwd',
			'not a url',
			'',
		]) {
			assert.throws(() => parseFragmentUrl(bad), (error: unknown) => error instanceof FragmentError && error.code === 'FRAGMENT_BAD_LINK', bad);
		}
		assert.throws(() => parseFragmentUrl(null), FragmentError);
	});

	test('reads only src from the query', () => {
		assert.strictEqual(readImportSource('src=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&other=x'), 'https://example.com/a?b=1');
		assert.strictEqual(readImportSource('other=x'), null);
	});

	test('downloads with GET, no credentials, JSON accept and manual redirects', async () => {
		const { fetchImpl, calls } = fakeFetch([json('{"a":1}', { 'content-type': 'application/json; charset=utf-8' })]);
		const result = await fetchFragment('https://example.com/f', fetchImpl);
		assert.deepStrictEqual(result, { text: '{"a":1}', host: 'example.com' });
		assert.strictEqual(calls[0].init?.method, 'GET');
		assert.strictEqual(calls[0].init?.redirect, 'manual');
		assert.strictEqual(calls[0].init?.credentials, 'omit');
		assert.deepStrictEqual(calls[0].init?.headers, { Accept: 'application/json' });
	});

	test('rejects a bad link before any request', async () => {
		const { fetchImpl, calls } = fakeFetch([]);
		await expectCode(fetchFragment('http://example.com/f', fetchImpl), 'FRAGMENT_BAD_LINK');
		assert.strictEqual(calls.length, 0);
	});

	test('follows up to three same-host redirects and reports the final host', async () => {
		const { fetchImpl, calls } = fakeFetch([
			redirect('/b'),
			redirect('https://example.com/c'),
			redirect('/d', 307),
			json('{}', { 'content-type': 'text/plain' }),
		]);
		const result = await fetchFragment('https://example.com/a', fetchImpl);
		assert.strictEqual(result.host, 'example.com');
		assert.deepStrictEqual(calls.map(call => call.url), ['https://example.com/a', 'https://example.com/b', 'https://example.com/c', 'https://example.com/d']);
	});

	test('rejects a fourth redirect, cross-host redirects and http redirects', async () => {
		await expectCode(fetchFragment('https://example.com/a', fakeFetch([redirect('/b'), redirect('/c'), redirect('/d'), redirect('/e')]).fetchImpl), 'FRAGMENT_FETCH_FAILED', /redirect/);
		await expectCode(fetchFragment('https://example.com/a', fakeFetch([redirect('https://evil.example/b')]).fetchImpl), 'FRAGMENT_FETCH_FAILED', /cross-host/);
		await expectCode(fetchFragment('https://example.com/a', fakeFetch([redirect('http://example.com/b')]).fetchImpl), 'FRAGMENT_FETCH_FAILED', /redirect/);
	});

	test('checks status and content type', async () => {
		await expectCode(fetchFragment('https://example.com/a', fakeFetch([json('{}', {}, 404)]).fetchImpl), 'FRAGMENT_FETCH_FAILED', /404/);
		await expectCode(fetchFragment('https://example.com/a', fakeFetch([json('<html>', { 'content-type': 'text/html' })]).fetchImpl), 'FRAGMENT_FETCH_FAILED', /content-type/);
	});

	test('stops reading past 256 KiB', async () => {
		const big = 'x'.repeat(MAX_FRAGMENT_BYTES + 1);
		await expectCode(fetchFragment('https://example.com/a', fakeFetch([json(big)]).fetchImpl), 'FRAGMENT_TOO_LARGE');
		await expectCode(
			fetchFragment('https://example.com/a', fakeFetch([json('{}', { 'content-type': 'application/json', 'content-length': String(MAX_FRAGMENT_BYTES + 1) })]).fetchImpl),
			'FRAGMENT_TOO_LARGE'
		);
	});

	test('times out', async () => {
		const hanging = (async (_url: string, init?: RequestInit) =>
			new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
			})) as unknown as typeof fetch;
		await expectCode(fetchFragment('https://example.com/a', hanging, 20), 'FRAGMENT_FETCH_FAILED', /timeout/);
	});

	test('network errors', async () => {
		const failing = (async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch;
		await expectCode(fetchFragment('https://example.com/a', failing), 'FRAGMENT_FETCH_FAILED', /network/);
	});
});
