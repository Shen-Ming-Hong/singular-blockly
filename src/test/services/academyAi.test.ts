/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import * as logging from '../../services/logging';
import { AcademyAiAuth, ACADEMY_SESSION_SECRET_KEY } from '../../services/academyAi/academyAiAuth';
import { AcademyAiClient, AcademyAiError } from '../../services/academyAi/academyAiClient';
import { AcademyAiConnectionWarmer, WARM_IDLE_MS, WARM_WINDOW_MS } from '../../services/academyAi/academyAiWarmer';
import {
	ACADEMY_AI_COMMANDS,
	AcademyAiController,
	resolveAcademyOrigin,
} from '../../services/academyAi/academyAiController';
import {
	AcademyAiInlineProvider,
	RECENT_SUGGESTION_LIMIT,
	type AcademySuggestionSource,
} from '../../services/academyAi/academyAiInlineProvider';
import {
	ACADEMY_ORIGIN,
	type AcademySuggestOptions,
	buildConnectUrl,
	buildRedirectUri,
	classifyAcademyError,
	clipPrefix,
	joinHeadAndTail,
	PREFIX_HEAD_LIMIT,
	PREFIX_LIMIT,
	clipSuffix,
	createCodeChallenge,
	DEBOUNCE_MS,
	formatTimingHeader,
	parseServerTimingTotal,
	isSuggestibleLineSuffix,
	nextTaipeiMidnight,
} from '../../services/academyAi/academyAiProtocol';

class MemorySecretStorage {
	readonly values = new Map<string, string>();
	readonly operations: string[] = [];
	get(key: string): Promise<string | undefined> {
		return Promise.resolve(this.values.get(key));
	}
	store(key: string, value: string): Promise<void> {
		this.operations.push(`store:${key}`);
		this.values.set(key, value);
		return Promise.resolve();
	}
	delete(key: string): Promise<void> {
		this.operations.push(`delete:${key}`);
		this.values.delete(key);
		return Promise.resolve();
	}
}

interface RecordedRequest {
	method: string;
	url: string;
	headers: http.IncomingHttpHeaders;
	body: string;
}

type MockReply = { status: number; body?: unknown; headers?: Record<string, string>; stall?: boolean };

/** Local stand-in for the not-yet-deployed Singular Academy endpoints. */
class MockAcademy {
	readonly requests: RecordedRequest[] = [];
	private server?: http.Server;
	origin = '';
	replies: Record<string, MockReply> = {};
	operations?: string[];

	async start(): Promise<void> {
		this.server = http.createServer((req, res) => {
			let body = '';
			req.on('data', chunk => (body += chunk));
			req.on('end', () => {
				this.requests.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
				this.operations?.push(`http:${req.method} ${req.url}`);
				const key = `${req.method} ${req.url}`;
				const reply: MockReply = Object.hasOwn(this.replies, key) ? this.replies[key] : { status: 404 };
				res.writeHead(reply.status, { 'Content-Type': 'application/json', ...(reply.headers ?? {}) });
				if (reply.stall) {
					res.write('{');
					return;
				}
				res.end(reply.body === undefined ? '' : JSON.stringify(reply.body));
			});
		});
		await new Promise<void>(resolve => this.server!.listen(0, '127.0.0.1', resolve));
		this.origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
	}

	stop(): Promise<void> {
		this.server?.closeAllConnections();
		return new Promise(resolve => (this.server ? this.server.close(() => resolve()) : resolve()));
	}
}

const FUTURE = '2099-01-01T00:00:00+08:00';

suite('Academy AI protocol', () => {
	test('PKCE S256 matches RFC 7636 Appendix B', () => {
		assert.strictEqual(
			createCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
			'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
		);
	});

	test('redirect_uri follows the editor scheme and rejects unknown editors', () => {
		assert.strictEqual(buildRedirectUri('vscode'), 'vscode://Singular-Ray.singular-blockly/academy-auth');
		assert.strictEqual(buildRedirectUri('vscode-insiders'), 'vscode-insiders://Singular-Ray.singular-blockly/academy-auth');
		assert.strictEqual(buildRedirectUri('vscodium'), 'vscodium://Singular-Ray.singular-blockly/academy-auth');
		assert.strictEqual(buildRedirectUri('cursor'), undefined);
	});

	test('connect URL carries only state, code_challenge and redirect_uri', () => {
		const url = new URL(buildConnectUrl(ACADEMY_ORIGIN, 'st', 'ch', 'vscode://Singular-Ray.singular-blockly/academy-auth'));
		assert.strictEqual(url.origin + url.pathname, 'https://academy.singular-ai.org/vscode/connect');
		assert.deepStrictEqual([...url.searchParams.keys()], ['state', 'code_challenge', 'redirect_uri']);
		assert.strictEqual(url.searchParams.get('redirect_uri'), 'vscode://Singular-Ray.singular-blockly/academy-auth');
	});

	test('clipping keeps text near the cursor and never splits a surrogate pair', () => {
		assert.strictEqual(clipPrefix('abcdef', 3), 'def');
		assert.strictEqual(clipSuffix('abcdef', 3), 'abc');
		const emoji = '😀';
		assert.strictEqual(clipPrefix(`${emoji}xy`, 3), 'xy');
		assert.strictEqual(clipSuffix(`xy${emoji}`, 3), 'xy');
		assert.strictEqual(clipPrefix('x'.repeat(7000)).length, 7000);
		assert.strictEqual(clipPrefix('x'.repeat(13000)).length, 12000);
		assert.strictEqual(clipSuffix('x'.repeat(3000)).length, 2000);
	});

	test('a long prefix keeps whole lines from the top of the file and before the cursor', () => {
		const head = 'import pygame\nimport random\n\nclass Player:\n';
		const body = Array.from({ length: 2000 }, (_, i) => `    x${i} = ${i}\n`).join('');
		const text = `${head}${body}    def update(self):\n        `;
		assert.ok(text.length > PREFIX_LIMIT);
		const prefix = clipPrefix(text);
		assert.ok(prefix.length <= PREFIX_LIMIT);
		assert.ok(prefix.startsWith(head));
		assert.ok(prefix.endsWith('    def update(self):\n        '));
		const lines = prefix.split('\n');
		// Every kept line is a whole line of the original file (no line cut in half at either seam).
		for (const line of lines.slice(0, -1)) {assert.ok(text.includes(`${line}\n`), line);}
		assert.ok(lines.length < text.split('\n').length);
		// The top part stays within its share and ends on a line break.
		const top = prefix.slice(0, prefix.indexOf('    x'));
		assert.ok(top.length <= PREFIX_HEAD_LIMIT);
	});

	test('a file with no line break near the top falls back to the text before the cursor', () => {
		const text = 'x'.repeat(20000);
		assert.strictEqual(joinHeadAndTail(text.slice(0, PREFIX_HEAD_LIMIT), text.slice(-PREFIX_LIMIT - 1)), 'x'.repeat(PREFIX_LIMIT));
		const emoji = '😀';
		const withEmoji = `${emoji.repeat(4000)}\n${'y'.repeat(9000)}`;
		const clipped = clipPrefix(withEmoji);
		assert.ok(clipped.length <= PREFIX_LIMIT);
		assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(clipped));
	});

	test('only whitespace or closing brackets may follow the cursor', () => {
		assert.ok(isSuggestibleLineSuffix(''));
		assert.ok(isSuggestibleLineSuffix('  )]} '));
		assert.ok(!isSuggestibleLineSuffix('x)'));
		assert.ok(!isSuggestibleLineSuffix(', b)'));
	});

	test('next Taipei midnight', () => {
		assert.strictEqual(new Date(nextTaipeiMidnight(Date.parse('2026-11-29T15:59:00Z'))).toISOString(), '2026-11-29T16:00:00.000Z');
		assert.strictEqual(new Date(nextTaipeiMidnight(Date.parse('2026-11-29T16:00:00Z'))).toISOString(), '2026-11-30T16:00:00.000Z');
	});

	test('error classification follows interface v0.1', () => {
		const now = Date.parse('2026-11-29T05:00:00Z');
		assert.deepStrictEqual(classifyAcademyError({ status: 401, code: 'VSCODE_TOKEN_EXPIRED' }, now), { kind: 'sign-out' });
		assert.deepStrictEqual(classifyAcademyError({ status: 401, code: 'VSCODE_TOKEN_INVALID' }, now), { kind: 'sign-out' });
		assert.deepStrictEqual(classifyAcademyError({ status: 403, code: 'PYTHON_SUGGEST_NOT_ALLOWED' }, now), { kind: 'not-allowed' });
		assert.deepStrictEqual(classifyAcademyError({ status: 426, code: 'VSCODE_CLIENT_UNSUPPORTED' }, now), { kind: 'unsupported-client' });
		assert.deepStrictEqual(classifyAcademyError({ status: 429, code: 'PYTHON_SUGGEST_RATE_LIMIT', retryAfter: '12' }, now), { kind: 'pause', until: now + 12000 });
		assert.deepStrictEqual(classifyAcademyError({ status: 429, code: 'PYTHON_SUGGEST_RATE_LIMIT' }, now), { kind: 'pause', until: now + 60000 });
		assert.deepStrictEqual(
			classifyAcademyError({ status: 429, code: 'PYTHON_SUGGEST_DAILY_LIMIT', resetAt: '2026-11-30T00:00:00+08:00' }, now),
			{ kind: 'quota', until: Date.parse('2026-11-30T00:00:00+08:00') }
		);
		assert.deepStrictEqual(classifyAcademyError({ status: 429, code: 'PYTHON_SUGGEST_BUDGET' }, now), { kind: 'quota', until: nextTaipeiMidnight(now) });
		for (const info of [
			{ status: 503, code: 'PYTHON_SUGGEST_OFF' },
			{ status: 503, code: 'PYTHON_SUGGEST_UNAVAILABLE' },
			{ status: 413, code: 'PYTHON_SUGGEST_INPUT_TOO_LARGE' },
			{ status: 0, code: 'NETWORK' },
			{ status: 500 },
		]) {
			assert.deepStrictEqual(classifyAcademyError(info, now), { kind: 'skip' });
		}
	});

	test('timing header carries only clamped whole numbers and omits a missing srv', () => {
		assert.strictEqual(
			formatTimingHeader({ total: 412.6, wait: 100, net: 300, srv: 250, hits: 2, prefetchHits: 1 }),
			'v1 src=net total=413 wait=100 net=300 srv=250 hits=2 prefetchHits=1'
		);
		assert.strictEqual(
			formatTimingHeader({ total: 90000, wait: -5, net: Number.NaN, hits: 70000, prefetchHits: 0 }),
			'v1 src=net total=60000 wait=0 net=0 hits=60000 prefetchHits=0'
		);
	});

	test('Server-Timing total is read from the total metric only', () => {
		assert.strictEqual(parseServerTimingTotal('db;dur=12, total;dur=245.6'), 246);
		assert.strictEqual(parseServerTimingTotal('total;desc="all";dur=80'), 80);
		assert.strictEqual(parseServerTimingTotal('upstream;dur=200'), undefined);
		assert.strictEqual(parseServerTimingTotal('total;dur=999999'), 60000);
		assert.strictEqual(parseServerTimingTotal(null), undefined);
	});

	test('origin override only applies outside production and only to safe origins', () => {
		const env = { SINGULAR_ACADEMY_ORIGIN: 'http://127.0.0.1:4321' };
		assert.strictEqual(resolveAcademyOrigin(vscode.ExtensionMode.Production, env), ACADEMY_ORIGIN);
		assert.strictEqual(resolveAcademyOrigin(vscode.ExtensionMode.Test, env), 'http://127.0.0.1:4321');
		assert.strictEqual(resolveAcademyOrigin(vscode.ExtensionMode.Test, { SINGULAR_ACADEMY_ORIGIN: 'http://evil.example' }), ACADEMY_ORIGIN);
		assert.strictEqual(resolveAcademyOrigin(vscode.ExtensionMode.Test, {}), ACADEMY_ORIGIN);
	});
});

suite('Academy AI client against a mock platform', () => {
	let mock: MockAcademy;
	setup(async () => {
		mock = new MockAcademy();
		await mock.start();
	});
	teardown(() => mock.stop());

	test('warm sends a GET with no token or code, and ignores the 405', async () => {
		mock.replies['GET /api/vscode/python-suggest'] = { status: 405, body: { error: { code: 'VSCODE_METHOD_NOT_ALLOWED' } } };
		let clock = 1000;
		const client = new AcademyAiClient(mock.origin, '1.0.0', globalThis.fetch, () => clock);
		assert.strictEqual(client.idleMs(), Number.POSITIVE_INFINITY, 'idle until the first request');
		await client.warm();
		const request = mock.requests[0];
		assert.strictEqual(request.method, 'GET', 'not HEAD: undici closes the connection after a HEAD');
		assert.strictEqual(request.url, '/api/vscode/python-suggest');
		assert.strictEqual(request.headers.authorization, undefined);
		assert.strictEqual(request.headers['x-singular-client'], 'singular-blockly/1.0.0');
		assert.strictEqual(request.body, '');
		clock += 1234;
		assert.strictEqual(client.idleMs(), 1234, 'idle time counts from the last answer');
		await new AcademyAiClient('http://127.0.0.1:1', '1.0.0').warm();
	});

	test('token exchange sends code, code_verifier and redirect_uri with the client header', async () => {
		mock.replies['POST /api/vscode/token'] = { status: 200, body: { token: 'tok-1', expires_at: FUTURE, display_name: '小明' } };
		const client = new AcademyAiClient(mock.origin, '0.95.0');
		const result = await client.exchangeToken('c0de', 'verifier', 'vscode://Singular-Ray.singular-blockly/academy-auth');
		assert.deepStrictEqual(result, { token: 'tok-1', expiresAt: Date.parse(FUTURE), displayName: '小明' });
		const request = mock.requests[0];
		assert.deepStrictEqual(JSON.parse(request.body), {
			code: 'c0de',
			code_verifier: 'verifier',
			redirect_uri: 'vscode://Singular-Ray.singular-blockly/academy-auth',
		});
		assert.strictEqual(request.headers['x-singular-client'], 'singular-blockly/0.95.0');
		assert.strictEqual(request.headers.authorization, undefined);
	});

	test('token exchange maps 400 VSCODE_AUTH_INVALID', async () => {
		mock.replies['POST /api/vscode/token'] = { status: 400, body: { error: { code: 'VSCODE_AUTH_INVALID', message: 'bad' } } };
		const client = new AcademyAiClient(mock.origin, '1.0.0');
		await assert.rejects(client.exchangeToken('c', 'v', 'r'), (error: unknown) =>
			error instanceof AcademyAiError && error.info.status === 400 && error.info.code === 'VSCODE_AUTH_INVALID'
		);
	});

	test('suggest sends only prefix and suffix with a bearer token', async () => {
		mock.replies['POST /api/vscode/python-suggest'] = { status: 200, body: { text: 'print("hi")' } };
		const client = new AcademyAiClient(mock.origin, '1.0.0');
		assert.strictEqual(await client.suggest('tok', 'a = ', ')'), 'print("hi")');
		const request = mock.requests[0];
		assert.deepStrictEqual(Object.keys(JSON.parse(request.body)), ['prefix', 'suffix']);
		assert.strictEqual(request.headers.authorization, 'Bearer tok');
	});

	test('suggest adds the prefetch and timing headers and reads Server-Timing', async () => {
		mock.replies['POST /api/vscode/python-suggest'] = { status: 200, body: { text: 'x' }, headers: { 'Server-Timing': 'model;dur=200, total;dur=231.4' } };
		const client = new AcademyAiClient(mock.origin, '1.0.0');
		const timing = 'v1 src=net total=420 wait=100 net=320 srv=250 hits=2 prefetchHits=1';
		assert.deepStrictEqual(await client.suggestWithTiming('tok', 'a', 'b', undefined, { prefetch: true, timing }), { text: 'x', serverMs: 231 });
		const request = mock.requests[0];
		assert.strictEqual(request.headers['x-singular-prefetch'], '1');
		assert.strictEqual(request.headers['x-singular-timing'], timing);
		assert.deepStrictEqual(Object.keys(JSON.parse(request.body)), ['prefix', 'suffix']);

		// A platform that does not send Server-Timing yet still answers; the plain call sends neither header.
		mock.replies['POST /api/vscode/python-suggest'] = { status: 200, body: { text: 'y' } };
		assert.deepStrictEqual(await client.suggestWithTiming('tok', 'a', 'b'), { text: 'y', serverMs: undefined });
		assert.strictEqual(mock.requests[1].headers['x-singular-prefetch'], undefined);
		assert.strictEqual(mock.requests[1].headers['x-singular-timing'], undefined);
		// Anything that is not the numbers-only format is never sent.
		await client.suggest('tok', 'a', 'b', undefined, { timing: 'v1 src=net code="print(1)"' });
		assert.strictEqual(mock.requests[2].headers['x-singular-timing'], undefined);
	});

	test('suggest truncates long text and exposes reset_at and Retry-After on errors', async () => {
		mock.replies['POST /api/vscode/python-suggest'] = { status: 200, body: { text: 'x'.repeat(5000) } };
		const client = new AcademyAiClient(mock.origin, '1.0.0');
		assert.strictEqual((await client.suggest('tok', '', '')).length, 2000);

		mock.replies['POST /api/vscode/python-suggest'] = {
			status: 429,
			headers: { 'Retry-After': '30' },
			body: { error: { code: 'PYTHON_SUGGEST_DAILY_LIMIT', message: 'x', reset_at: '2026-11-30T00:00:00+08:00' } },
		};
		await assert.rejects(client.suggest('tok', '', ''), (error: unknown) => {
			assert.ok(error instanceof AcademyAiError);
			assert.deepStrictEqual(error.info, {
				status: 429,
				code: 'PYTHON_SUGGEST_DAILY_LIMIT',
				resetAt: '2026-11-30T00:00:00+08:00',
				retryAfter: '30',
			});
			assert.ok(!error.message.includes('tok'));
			return true;
		});
	});

	test('the time limit and cancelling also cover an answer that stalls halfway', async () => {
		mock.replies['POST /api/vscode/python-suggest'] = { status: 200, stall: true };
		const client = new AcademyAiClient(mock.origin, '1.0.0');
		const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			const timedOut = assert.rejects(client.suggest('tok', 'a', 'b'), (error: unknown) => error instanceof AcademyAiError && error.info.code === 'TIMEOUT');
			// Real time for the headers to arrive, then the limit passes while the body is still open.
			while (mock.requests.length < 1) {await new Promise(resolve => setImmediate(resolve));}
			for (let i = 0; i < 50; i++) {await new Promise(resolve => setImmediate(resolve));}
			await clock.tickAsync(60_000);
			await timedOut;
		} finally {
			clock.restore();
		}

		const controller = new AbortController();
		const cancelled = assert.rejects(client.suggest('tok', 'a', 'b', controller.signal), { name: 'AbortError' });
		while (mock.requests.length < 2) {await new Promise(resolve => setImmediate(resolve));}
		await new Promise(resolve => setTimeout(resolve, 50));
		controller.abort();
		await cancelled;
	});

	test('an aborted suggestion rejects with AbortError', async () => {
		mock.replies['POST /api/vscode/python-suggest'] = { status: 200, body: { text: 'x' } };
		const client = new AcademyAiClient(mock.origin, '1.0.0');
		const controller = new AbortController();
		controller.abort();
		await assert.rejects(client.suggest('tok', '', '', controller.signal), (error: unknown) => error instanceof Error && error.name === 'AbortError');
	});

	test('revoke sends DELETE with the bearer token and never throws', async () => {
		mock.replies['DELETE /api/vscode/token'] = { status: 204 };
		const client = new AcademyAiClient(mock.origin, '1.0.0');
		await client.revoke('tok');
		assert.strictEqual(mock.requests[0].method, 'DELETE');
		assert.strictEqual(mock.requests[0].headers.authorization, 'Bearer tok');
		await new AcademyAiClient('http://127.0.0.1:1', '1.0.0').revoke('tok');
	});
});

suite('Academy AI sign-in', () => {
	let mock: MockAcademy;
	setup(async () => {
		mock = new MockAcademy();
		await mock.start();
		mock.replies['POST /api/vscode/token'] = { status: 200, body: { token: 'tok-1', expires_at: FUTURE, display_name: 'Ming' } };
		mock.replies['DELETE /api/vscode/token'] = { status: 204 };
	});
	teardown(() => mock.stop());

	function begin(auth: AcademyAiAuth) {
		const result = auth.startSignIn('vscode');
		assert.ok(result.ok);
		return new URL(result.url);
	}

	test('completes with the matching state, stores the session and reuses the same redirect_uri', async () => {
		const storage = new MemorySecretStorage();
		const auth = new AcademyAiAuth(storage, new AcademyAiClient(mock.origin, '1.0.0'), mock.origin);
		const url = begin(auth);
		const state = url.searchParams.get('state')!;
		const result = await auth.completeSignIn({ path: '/academy-auth', query: `code=abc&state=${state}` });
		assert.ok(result.ok);
		const body = JSON.parse(mock.requests[0].body);
		assert.strictEqual(body.redirect_uri, url.searchParams.get('redirect_uri'));
		assert.strictEqual(createCodeChallenge(body.code_verifier), url.searchParams.get('code_challenge'));
		assert.deepStrictEqual(await auth.getSession(), { token: 'tok-1', expiresAt: Date.parse(FUTURE), displayName: 'Ming' });
		// One-time: replaying the same callback fails.
		const replay = await auth.completeSignIn({ path: '/academy-auth', query: `code=abc&state=${state}` });
		assert.deepStrictEqual(replay, { ok: false, reason: 'link-expired' });
	});

	test('rejects a wrong state and consumes the pending sign-in', async () => {
		const auth = new AcademyAiAuth(new MemorySecretStorage(), new AcademyAiClient(mock.origin, '1.0.0'), mock.origin);
		const state = begin(auth).searchParams.get('state')!;
		assert.deepStrictEqual(await auth.completeSignIn({ path: '/academy-auth', query: 'code=abc&state=forged' }), { ok: false, reason: 'link-expired' });
		assert.deepStrictEqual(await auth.completeSignIn({ path: '/academy-auth', query: `code=abc&state=${state}` }), { ok: false, reason: 'link-expired' });
		assert.strictEqual(mock.requests.length, 0);
	});

	test('rejects a callback after 10 minutes and ignores other paths', async () => {
		let now = Date.parse('2026-11-29T05:00:00Z');
		const auth = new AcademyAiAuth(new MemorySecretStorage(), new AcademyAiClient(mock.origin, '1.0.0'), mock.origin, () => now);
		const state = begin(auth).searchParams.get('state')!;
		assert.deepStrictEqual(await auth.completeSignIn({ path: '/other', query: `code=abc&state=${state}` }), { ok: false, reason: 'ignored' });
		now += 10 * 60 * 1000 + 1;
		assert.deepStrictEqual(await auth.completeSignIn({ path: '/academy-auth', query: `code=abc&state=${state}` }), { ok: false, reason: 'link-expired' });
	});

	test('unsupported editors never open a browser URL', () => {
		const auth = new AcademyAiAuth(new MemorySecretStorage(), new AcademyAiClient(mock.origin, '1.0.0'), mock.origin);
		assert.deepStrictEqual(auth.startSignIn('cursor'), { ok: false, reason: 'unsupported-editor' });
	});

	test('expired or malformed sessions are deleted', async () => {
		const storage = new MemorySecretStorage();
		const auth = new AcademyAiAuth(storage, new AcademyAiClient(mock.origin, '1.0.0'), mock.origin);
		storage.values.set(ACADEMY_SESSION_SECRET_KEY, JSON.stringify({ token: 't', expiresAt: Date.now() - 1, displayName: '' }));
		assert.strictEqual(await auth.getSession(), undefined);
		assert.ok(!storage.values.has(ACADEMY_SESSION_SECRET_KEY));
		storage.values.set(ACADEMY_SESSION_SECRET_KEY, '{not json');
		assert.strictEqual(await auth.getSession(), undefined);
	});

	test('sign-out deletes the local session before revoking', async () => {
		const storage = new MemorySecretStorage();
		const auth = new AcademyAiAuth(storage, new AcademyAiClient(mock.origin, '1.0.0'), mock.origin);
		storage.values.set(ACADEMY_SESSION_SECRET_KEY, JSON.stringify({ token: 'tok-9', expiresAt: Date.parse(FUTURE), displayName: '' }));
		mock.operations = storage.operations;
		await auth.signOut();
		assert.deepStrictEqual(storage.operations, [`delete:${ACADEMY_SESSION_SECRET_KEY}`, 'http:DELETE /api/vscode/token']);
		assert.strictEqual(mock.requests[0].headers.authorization, 'Bearer tok-9');
	});
});

suite('Academy AI inline provider', () => {
	const noCancel = new vscode.CancellationTokenSource().token;
	const automatic: vscode.InlineCompletionContext = {
		triggerKind: vscode.InlineCompletionTriggerKind.Automatic,
		selectedCompletionInfo: undefined,
		requestUuid: 'test',
		requestIssuedDateTime: Date.now(),
		earliestShownDateTime: Date.now(),
	} as unknown as vscode.InlineCompletionContext;

	function source(overrides: Partial<AcademySuggestionSource> = {}) {
		const calls: Array<{ prefix: string; suffix: string; signal: AbortSignal; options?: AcademySuggestOptions }> = [];
		const errors: unknown[] = [];
		const value: AcademySuggestionSource = {
			getTokenIfAllowed: () => Promise.resolve('tok'),
			suggest: (_token, prefix, suffix, signal, options) => {
				calls.push({ prefix, suffix, signal, options });
				return Promise.resolve('return a + b');
			},
			reportError: error => errors.push(error),
			...overrides,
		};
		return { value, calls, errors };
	}

	const netCalls = <T extends { options?: AcademySuggestOptions }>(calls: T[]) => calls.filter(call => !call.options?.prefetch);
	const prefetchCalls = <T extends { options?: AcademySuggestOptions }>(calls: T[]) => calls.filter(call => call.options?.prefetch);

	async function pythonDoc(content: string) {
		return vscode.workspace.openTextDocument({ language: 'python', content });
	}

	test('returns the platform text at the cursor after the debounce', async () => {
		const doc = await pythonDoc('def add(a, b):\n    \n\nprint(add(1, 2))\n');
		const s = source();
		let waited = 0;
		const provider = new AcademyAiInlineProvider(s.value, ms => {
			waited = ms;
			return Promise.resolve();
		});
		const position = new vscode.Position(1, 4);
		const items = await provider.provideInlineCompletionItems(doc, position, automatic, noCancel);
		assert.strictEqual(waited, 100);
		assert.strictEqual(DEBOUNCE_MS, 100);
		assert.strictEqual(items?.length, 1);
		assert.strictEqual(items?.[0].insertText, 'return a + b');
		assert.strictEqual(s.calls[0].prefix, 'def add(a, b):\n    ');
		assert.strictEqual(s.calls[0].suffix, '\n\nprint(add(1, 2))\n');
	});

	test('a long file sends the top of the file plus the code before the cursor', async () => {
		const head = 'import pygame\n\nclass Enemy:\n';
		const body = Array.from({ length: 1500 }, (_, i) => `    y${i} = ${i}\n`).join('');
		const doc = await pythonDoc(`${head}${body}    def move(self):\n        \n`);
		const s = source();
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		const position = new vscode.Position(doc.lineCount - 2, 8);
		await provider.provideInlineCompletionItems(doc, position, automatic, noCancel);
		const sent = s.calls[0].prefix;
		assert.ok(sent.length <= PREFIX_LIMIT);
		assert.ok(sent.startsWith(head));
		assert.ok(sent.endsWith('    def move(self):\n        '));
		assert.strictEqual(s.calls[0].suffix, '\n');
	});

	test('does not request when code follows the cursor, even with the suggest widget open', async () => {
		const doc = await pythonDoc('print(x, y)\n');
		const s = source();
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		assert.strictEqual(await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 7), automatic, noCancel), undefined);
		const withWidget = { ...automatic, selectedCompletionInfo: { range: new vscode.Range(0, 6, 0, 7), text: 'xs' } } as vscode.InlineCompletionContext;
		assert.strictEqual(await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 7), withWidget, noCancel), undefined);
		assert.strictEqual(s.calls.length, 0);
	});

	const widget = (range: vscode.Range, text: string) =>
		({ ...automatic, selectedCompletionInfo: { range, text } }) as vscode.InlineCompletionContext;

	test('typing a word shows grey text right away by continuing the suggest widget item', async () => {
		// Student feedback: typing `R` opened the suggest widget and no grey text came until space and backspace closed it.
		const doc = await pythonDoc('import random\nR\n');
		const s = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				s.calls.push({ prefix, suffix, signal, options });
				return Promise.resolve(' = 10');
			},
		});
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		const range = new vscode.Range(1, 0, 1, 1);
		const items = await provider.provideInlineCompletionItems(doc, new vscode.Position(1, 1), widget(range, 'RADIUS'), noCancel);
		assert.strictEqual(s.calls[0].prefix, 'import random\nRADIUS', 'asked as if the selected item were accepted');
		assert.strictEqual(s.calls[0].suffix, '\n');
		assert.strictEqual(items?.[0].insertText, 'RADIUS = 10', 'starts with the selected item, as VS Code requires');
		assert.ok((items?.[0].range as vscode.Range).isEqual(range), 'replaces the same range as the selected item');
		assert.strictEqual(prefetchCalls(s.calls).length, 0, 'no prefetch for text that is not in the document yet');

		// Selecting the same item again, or accepting it, reuses the answer instead of asking again.
		await provider.provideInlineCompletionItems(doc, new vscode.Position(1, 1), widget(range, 'RADIUS'), noCancel);
		assert.strictEqual(provider.lastTiming?.src, 'recent');
		const pos = await typeAt(doc, new vscode.Position(1, 1), 'ADIUS');
		const accepted = await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(accepted?.[0].insertText, ' = 10');
		assert.strictEqual(netCalls(s.calls).length, 1);
	});

	test('the suggest widget opening while typing through grey text keeps the rest of it', async () => {
		const doc = await pythonDoc('def add(a, b):\n    \n');
		const s = source();
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		await provider.provideInlineCompletionItems(doc, new vscode.Position(1, 4), automatic, noCancel);
		const pos = await typeAt(doc, new vscode.Position(1, 4), 're');
		const range = new vscode.Range(1, 4, 1, 6);
		const items = await provider.provideInlineCompletionItems(doc, pos, widget(range, 'return'), noCancel);
		assert.strictEqual(items?.[0].insertText, 'return a + b');
		assert.ok((items?.[0].range as vscode.Range).isEqual(range));
		assert.strictEqual(netCalls(s.calls).length, 1, 'no new request');
		assert.strictEqual(provider.lastTiming?.src, 'cache');
	});

	test('rapid typing sends one request and a newer request cancels the older one', async () => {
		const doc = await pythonDoc('x = \n');
		const pending: Array<() => void> = [];
		const s = source({
			suggest: (_t, prefix, suffix, signal) =>
				new Promise((resolve, reject) => {
					s.calls.push({ prefix, suffix, signal });
					signal.addEventListener('abort', () => {
						const error = new Error('aborted');
						error.name = 'AbortError';
						reject(error);
					});
					pending.push(() => resolve('1'));
				}),
		});
		const gates: Array<() => void> = [];
		const provider = new AcademyAiInlineProvider(s.value, () => new Promise<void>(resolve => gates.push(resolve)));
		const pos = new vscode.Position(0, 4);
		const typing = [0, 1, 2, 3, 4].map(() => provider.provideInlineCompletionItems(doc, pos, automatic, noCancel));
		gates.forEach(release => release());
		await new Promise(resolve => setTimeout(resolve, 10));
		assert.strictEqual(s.calls.length, 1, 'only the last of five quick keystrokes reaches the network');
		assert.deepStrictEqual(await Promise.all(typing.slice(0, 4)), [undefined, undefined, undefined, undefined]);

		const newer = provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.ok(!s.calls[0].signal.aborted, 'the older request keeps running while the newer one waits, so a late answer can be reused');
		gates.at(-1)!();
		await new Promise(resolve => setTimeout(resolve, 10));
		assert.ok(s.calls[0].signal.aborted, 'the older request is aborted once a newer one goes to the network');
		assert.strictEqual(await typing[4], undefined);
		assert.strictEqual(s.calls.length, 2);
		pending.at(-1)!();
		assert.strictEqual((await newer)?.[0].insertText, '1');
		assert.strictEqual(s.errors.length, 0, 'cancellation is not reported as an error');
	});

	const invoke = { ...automatic, triggerKind: vscode.InlineCompletionTriggerKind.Invoke } as vscode.InlineCompletionContext;

	async function typeAt(doc: vscode.TextDocument, position: vscode.Position, text: string) {
		const edit = new vscode.WorkspaceEdit();
		edit.insert(doc.uri, position, text);
		assert.ok(await vscode.workspace.applyEdit(edit));
		return doc.positionAt(doc.offsetAt(position) + text.length);
	}

	async function deleteBefore(doc: vscode.TextDocument, position: vscode.Position) {
		const edit = new vscode.WorkspaceEdit();
		edit.delete(doc.uri, new vscode.Range(position.translate(0, -1), position));
		assert.ok(await vscode.workspace.applyEdit(edit));
		return position.translate(0, -1);
	}

	test('typing the start of the suggestion reuses the rest without waiting or a request', async () => {
		const doc = await pythonDoc('def add(a, b):\n    \n');
		const s = source();
		let delays = 0;
		const provider = new AcademyAiInlineProvider(s.value, () => {
			delays += 1;
			return Promise.resolve();
		});
		const first = await provider.provideInlineCompletionItems(doc, new vscode.Position(1, 4), automatic, noCancel);
		assert.strictEqual(first?.[0].insertText, 'return a + b');

		let pos = await typeAt(doc, new vscode.Position(1, 4), 'r');
		const second = await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(second?.[0].insertText, 'eturn a + b');
		assert.ok((second?.[0].range as vscode.Range).start.isEqual(pos));
		assert.strictEqual(netCalls(s.calls).length, 1, 'no second request');
		assert.strictEqual(delays, 1, 'no second debounce');

		pos = await typeAt(doc, pos, 'eturn ');
		assert.strictEqual((await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel))?.[0].insertText, 'a + b');
		assert.strictEqual(netCalls(s.calls).length, 1);
	});

	test('a different character, a deletion or another file sends a new request', async () => {
		const doc = await pythonDoc('def add(a, b):\n    \n');
		const other = await pythonDoc('def sub(a, b):\n    \n');
		const s = source();
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		const start = new vscode.Position(1, 4);

		await provider.provideInlineCompletionItems(doc, start, automatic, noCancel);
		let pos = await typeAt(doc, start, 'x');
		assert.strictEqual((await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel))?.[0].insertText, 'return a + b');
		assert.strictEqual(netCalls(s.calls).length, 2, 'a character that differs from the suggestion asks again');

		pos = await typeAt(doc, pos, 'r');
		assert.strictEqual((await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel))?.[0].insertText, 'eturn a + b');
		assert.strictEqual(netCalls(s.calls).length, 2);
		pos = await typeAt(doc, pos, 'z');
		await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(netCalls(s.calls).length, 3, 'new text asks again');

		await provider.provideInlineCompletionItems(other, new vscode.Position(1, 4), automatic, noCancel);
		assert.strictEqual(netCalls(s.calls).length, 4, 'another document with different text asks again');
	});

	test('deleting back to earlier text shows the same suggestion again without asking', async () => {
		// Student feedback: the grey text kept changing for the same code.
		const doc = await pythonDoc('x = \n');
		let n = 0;
		const s = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				s.calls.push({ prefix, suffix, signal, options });
				return Promise.resolve(options?.prefetch ? '' : `answer${++n}`);
			},
		});
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		const start = new vscode.Position(0, 4);
		assert.strictEqual((await provider.provideInlineCompletionItems(doc, start, automatic, noCancel))?.[0].insertText, 'answer1');
		let pos = await typeAt(doc, start, '9');
		assert.strictEqual((await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel))?.[0].insertText, 'answer2');
		pos = await deleteBefore(doc, pos);
		const again = await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(again?.[0].insertText, 'answer1', 'the same text gets the same grey text');
		assert.strictEqual(provider.lastTiming?.src, 'recent');
		assert.strictEqual(netCalls(s.calls).length, 2);
		// The reused answer works like any other: typing through it needs no request.
		pos = await typeAt(doc, pos, 'ans');
		assert.strictEqual((await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel))?.[0].insertText, 'wer1');
		assert.strictEqual(netCalls(s.calls).length, 2);
	});

	test('remembers at most RECENT_SUGGESTION_LIMIT answers', async () => {
		const doc = await pythonDoc('\n');
		const s = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				s.calls.push({ prefix, suffix, signal, options });
				return Promise.resolve(options?.prefetch ? '' : 'ok');
			},
		});
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		const ask = (prefixText: string) =>
			provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), widget(new vscode.Range(0, 0, 0, 0), prefixText), noCancel);
		for (let i = 0; i <= RECENT_SUGGESTION_LIMIT; i++) {await ask(`v${i}`);}
		assert.strictEqual(netCalls(s.calls).length, RECENT_SUGGESTION_LIMIT + 1);
		await ask(`v${RECENT_SUGGESTION_LIMIT}`);
		assert.strictEqual(netCalls(s.calls).length, RECENT_SUGGESTION_LIMIT + 1, 'the newest is still remembered');
		await ask('v0');
		assert.strictEqual(netCalls(s.calls).length, RECENT_SUGGESTION_LIMIT + 2, 'the oldest was dropped');
	});

	test('a suggestion that has been typed out completely is not offered as empty grey text', async () => {
		const doc = await pythonDoc('x = \n');
		const s = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				s.calls.push({ prefix, suffix, signal, options });
				// The prefetch past `42` finds nothing, so the typed-out case falls back to asking.
				if (options?.prefetch) {return Promise.resolve('');}
				return Promise.resolve(netCalls(s.calls).length === 1 ? '42' : '  # done');
			},
		});
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 4), automatic, noCancel);
		await new Promise(resolve => setTimeout(resolve, 10));
		const pos = await typeAt(doc, new vscode.Position(0, 4), '42');
		const items = await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(netCalls(s.calls).length, 2, 'asks for the next suggestion instead');
		assert.strictEqual(items?.[0].insertText, '  # done');
	});

	test('an explicit request (Invoke) skips the debounce', async () => {
		const doc = await pythonDoc('x = \n');
		const s = source();
		let delays = 0;
		const provider = new AcademyAiInlineProvider(s.value, () => {
			delays += 1;
			return Promise.resolve();
		});
		const items = await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 4), invoke, noCancel);
		assert.strictEqual(items?.[0].insertText, 'return a + b');
		assert.strictEqual(delays, 0);
	});

	test('a late answer is kept when the newly typed text starts the suggestion, and only then', async () => {
		const doc = await pythonDoc('def add(a, b):\n    \n');
		let answer!: (text: string) => void;
		const s = source({
			suggest: (_t, prefix, suffix, signal) => {
				s.calls.push({ prefix, suffix, signal });
				return new Promise(resolve => (answer = resolve));
			},
		});
		const gates: Array<() => void> = [];
		const provider = new AcademyAiInlineProvider(s.value, () => new Promise<void>(resolve => gates.push(resolve)));
		const cancelled = new vscode.CancellationTokenSource();
		const older = provider.provideInlineCompletionItems(doc, new vscode.Position(1, 4), automatic, cancelled.token);
		gates[0]();
		await new Promise(resolve => setTimeout(resolve, 10));
		assert.strictEqual(s.calls.length, 1);

		// The student keeps typing while the answer is still on its way.
		const pos = await typeAt(doc, new vscode.Position(1, 4), 'ret');
		cancelled.cancel();
		const newer = provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		answer('return a + b');
		assert.strictEqual(await older, undefined, 'VS Code already moved on from the older call');
		gates[1]();
		assert.strictEqual((await newer)?.[0].insertText, 'urn a + b');
		assert.strictEqual(s.calls.length, 1, 'the late answer is used instead of a new request');

		// A late answer that no longer fits what was typed is not placed anywhere.
		const doc2 = await pythonDoc('y = \n');
		const older2 = provider.provideInlineCompletionItems(doc2, new vscode.Position(0, 4), automatic, noCancel);
		gates[2]();
		await new Promise(resolve => setTimeout(resolve, 10));
		const pos2 = await typeAt(doc2, new vscode.Position(0, 4), 'z');
		const newer2 = provider.provideInlineCompletionItems(doc2, pos2, automatic, noCancel);
		answer('10');
		await older2;
		gates[3]();
		await new Promise(resolve => setTimeout(resolve, 10));
		assert.strictEqual(s.calls.length, 3, 'a mismatching late answer leads to a new request');
		answer('0');
		assert.strictEqual((await newer2)?.[0].insertText, '0');
	});

	/** Lets background prefetches settle. */
	const settle = () => new Promise(resolve => setTimeout(resolve, 10));

	/** Answers `x = 1` first, then `\ny = 2` for a prefetch past it, then `\nz = 3`, and `0` for anything else. */
	function chainSource(overrides: Partial<AcademySuggestionSource> = {}) {
		const s = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				s.calls.push({ prefix, suffix, signal, options });
				if (prefix === '') {return Promise.resolve('x = 1');}
				if (prefix === 'x = 1') {return Promise.resolve('\ny = 2');}
				if (prefix === 'x = 1\ny = 2') {return Promise.resolve('\nz = 3');}
				return Promise.resolve('0');
			},
			...overrides,
		});
		return s;
	}

	test('a shown suggestion prefetches the next part with X-Singular-Prefetch', async () => {
		const doc = await pythonDoc('\n');
		const s = chainSource();
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		const items = await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), automatic, noCancel);
		assert.strictEqual(items?.[0].insertText, 'x = 1');
		assert.strictEqual(s.calls.length, 2);
		assert.deepStrictEqual(s.calls[1].options, { prefetch: true });
		assert.strictEqual(s.calls[1].prefix, 'x = 1', 'prefix is the text before the cursor plus the shown suggestion');
		assert.strictEqual(s.calls[1].suffix, '\n', 'suffix is unchanged');
	});

	test('accepting the suggestion shows the prefetched next part without a request, then prefetches again', async () => {
		const doc = await pythonDoc('\n');
		const s = chainSource();
		let delays = 0;
		const provider = new AcademyAiInlineProvider(s.value, () => {
			delays += 1;
			return Promise.resolve();
		});
		await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), automatic, noCancel);
		await settle();
		// Tab inserts the whole suggestion at once.
		let pos = await typeAt(doc, new vscode.Position(0, 0), 'x = 1');
		const next = await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(next?.[0].insertText, '\ny = 2');
		assert.strictEqual(netCalls(s.calls).length, 1, 'no network request for the accepted part');
		assert.strictEqual(delays, 1, 'no debounce either');
		assert.strictEqual(provider.lastTiming?.src, 'prefetch');
		assert.strictEqual(prefetchCalls(s.calls).length, 2);
		assert.strictEqual(prefetchCalls(s.calls)[1].prefix, 'x = 1\ny = 2', 'the next part is prefetched in turn');

		// The prefetched part works like any suggestion: typing through it reuses it.
		pos = await typeAt(doc, pos, '\ny');
		assert.strictEqual((await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel))?.[0].insertText, ' = 2');
		assert.strictEqual(provider.lastTiming?.src, 'cache');
		await settle();
		pos = await typeAt(doc, pos, ' = 2');
		assert.strictEqual((await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel))?.[0].insertText, '\nz = 3');
		assert.strictEqual(netCalls(s.calls).length, 1);
	});

	test('different text of the same length is not mistaken for the accepted suggestion', async () => {
		const doc = await pythonDoc('\n');
		const s = chainSource();
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), automatic, noCancel);
		await settle();
		// Pasted in one edit, so the cursor lands exactly where the prefetch expects it.
		const pos = await typeAt(doc, new vscode.Position(0, 0), 'q = 9');
		const items = await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(items?.[0].insertText, '0');
		assert.strictEqual(netCalls(s.calls).length, 2);
		assert.strictEqual(provider.lastTiming?.src, 'net');
	});

	test('an accepted suggestion waits for a prefetch that is still on its way instead of asking again', async () => {
		const doc = await pythonDoc('\n');
		let answerPrefetch!: (text: string) => void;
		const s = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				s.calls.push({ prefix, suffix, signal, options });
				return options?.prefetch ? new Promise(resolve => (answerPrefetch = resolve)) : Promise.resolve('x = 1');
			},
		});
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), automatic, noCancel);
		const pos = await typeAt(doc, new vscode.Position(0, 0), 'x = 1');
		const next = provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		await settle();
		answerPrefetch('\ny = 2');
		assert.strictEqual((await next)?.[0].insertText, '\ny = 2');
		assert.strictEqual(netCalls(s.calls).length, 1);
	});

	test('a different character, a deletion or another file cancels and clears the prefetch', async () => {
		const doc = await pythonDoc('\n');
		const never = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				never.calls.push({ prefix, suffix, signal, options });
				return options?.prefetch ? new Promise(() => undefined) : Promise.resolve('x = 1');
			},
		});
		const provider = new AcademyAiInlineProvider(never.value, () => Promise.resolve());
		await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), automatic, noCancel);
		const pending = prefetchCalls(never.calls)[0];
		let pos = await typeAt(doc, new vscode.Position(0, 0), 'x');
		await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.ok(!pending.signal.aborted, 'typing the suggestion keeps the prefetch');
		pos = await typeAt(doc, pos, '!');
		await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.ok(pending.signal.aborted, 'a different character cancels it');
		assert.strictEqual(netCalls(never.calls).length, 2, 'and asks the network as usual');
		const second = prefetchCalls(never.calls)[1];
		assert.ok(second && !second.signal.aborted);
		pos = await deleteBefore(doc, pos);
		await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.ok(second.signal.aborted, 'a deletion cancels it');
		const third = prefetchCalls(never.calls)[2];
		assert.ok(third && !third.signal.aborted);
		await provider.provideInlineCompletionItems(await pythonDoc('\n'), new vscode.Position(0, 0), automatic, noCancel);
		assert.ok(third.signal.aborted, 'another file cancels it');

		// A finished prefetch is dropped after a deletion; only the answer remembered for that exact text is reused.
		const doc2 = await pythonDoc('\n');
		const s = chainSource();
		const provider2 = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		await provider2.provideInlineCompletionItems(doc2, new vscode.Position(0, 0), automatic, noCancel);
		await settle();
		let pos2 = await typeAt(doc2, new vscode.Position(0, 0), 'x');
		await provider2.provideInlineCompletionItems(doc2, pos2, automatic, noCancel);
		pos2 = await deleteBefore(doc2, pos2);
		await provider2.provideInlineCompletionItems(doc2, pos2, automatic, noCancel);
		assert.strictEqual(netCalls(s.calls).length, 1, 'deleting back to the start reuses its answer');
		assert.strictEqual(provider2.lastTiming?.src, 'recent');
		// The new request prefetched again; switching files drops that one too.
		await settle();
		await provider2.provideInlineCompletionItems(await pythonDoc('\n'), new vscode.Position(0, 0), automatic, noCancel);
		await settle();
		await provider2.provideInlineCompletionItems(await pythonDoc('\n'), new vscode.Position(0, 0), automatic, noCancel);
		await settle();
		pos2 = await typeAt(doc2, new vscode.Position(0, 0), 'x = 1');
		const netBefore = netCalls(s.calls).length;
		const after = await provider2.provideInlineCompletionItems(doc2, pos2, automatic, noCancel);
		assert.strictEqual(netCalls(s.calls).length, netBefore, 'the same text needs no request');
		assert.strictEqual(after?.[0].insertText, '\ny = 2');
		assert.strictEqual(provider2.lastTiming?.src, 'recent', 'a cleared prefetch is not used as a prefetch hit');
	});

	test('a rate-limited prefetch stays quiet and pauses prefetching for 60 seconds', async () => {
		const doc = await pythonDoc('\n');
		let clock = 1_000_000;
		const s = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				s.calls.push({ prefix, suffix, signal, options });
				if (options?.prefetch) {return Promise.reject(new AcademyAiError({ status: 429, code: 'RATE_LIMITED', retryAfter: '5' }));}
				return Promise.resolve('x = 1');
			},
		});
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve(), DEBOUNCE_MS, () => clock);
		await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), automatic, noCancel);
		await settle();
		assert.strictEqual(prefetchCalls(s.calls).length, 1);
		assert.deepStrictEqual(s.errors, [], 'no error is reported for a prefetch');

		const other = await pythonDoc('\n');
		clock += 59_000;
		await provider.provideInlineCompletionItems(other, new vscode.Position(0, 0), automatic, noCancel);
		assert.strictEqual(prefetchCalls(s.calls).length, 1, 'no prefetch within 60 seconds');
		clock += 2_000;
		await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), automatic, noCancel);
		assert.strictEqual(prefetchCalls(s.calls).length, 2, 'prefetching resumes after 60 seconds');
		assert.deepStrictEqual(s.errors, []);
	});

	test('the next network request reports the last one with X-Singular-Timing, then counts restart', async () => {
		const doc = await pythonDoc('\n');
		let clock = 5_000;
		let netMs = 250;
		let serverMs: number | undefined = 180;
		const s = source({
			suggest: (_t, prefix, suffix, signal, options) => {
				s.calls.push({ prefix, suffix, signal, options });
				if (options?.prefetch) {return Promise.resolve(prefix === 'x = 1' ? '\ny = 2' : '');}
				clock += netMs;
				return Promise.resolve({ text: 'x = 1', serverMs });
			},
		});
		const provider = new AcademyAiInlineProvider(
			s.value,
			ms => {
				clock += ms;
				return Promise.resolve();
			},
			DEBOUNCE_MS,
			() => clock
		);
		await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 0), automatic, noCancel);
		assert.deepStrictEqual(provider.lastTiming, { src: 'net', total: 350, wait: 100, net: 250, srv: 180 });
		assert.strictEqual(s.calls[0].options?.timing, undefined, 'nothing to report on the first request');
		assert.strictEqual(prefetchCalls(s.calls)[0].options?.timing, undefined, 'prefetches carry no timing');
		await settle();

		let pos = await typeAt(doc, new vscode.Position(0, 0), 'x');
		await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		pos = await typeAt(doc, pos, ' = 1');
		await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(provider.lastTiming?.src, 'prefetch');
		await settle();

		netMs = 70_000;
		serverMs = undefined;
		pos = await typeAt(doc, pos, '#');
		await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		const second = netCalls(s.calls)[1].options?.timing;
		assert.strictEqual(second, 'v1 src=net total=350 wait=100 net=250 srv=180 hits=1 prefetchHits=1');
		assert.match(second!, /^v1 src=net( [a-zA-Z]+=\d+)+$/);

		pos = await typeAt(doc, pos, '!');
		await provider.provideInlineCompletionItems(doc, pos, automatic, noCancel);
		assert.strictEqual(
			netCalls(s.calls)[2].options?.timing,
			'v1 src=net total=60000 wait=100 net=60000 hits=0 prefetchHits=0',
			'clamped to 60000, srv omitted without Server-Timing, counts restarted'
		);
	});

	test('does nothing while the source has no usable token', async () => {
		const doc = await pythonDoc('x = \n');
		const s = source({ getTokenIfAllowed: () => Promise.resolve(undefined) });
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		assert.strictEqual(await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 4), automatic, noCancel), undefined);
		assert.strictEqual(s.calls.length, 0);
	});

	test('reports platform errors', async () => {
		const doc = await pythonDoc('x = \n');
		const failure = new AcademyAiError({ status: 503, code: 'PYTHON_SUGGEST_OFF' });
		const s = source({ suggest: () => Promise.reject(failure) });
		const provider = new AcademyAiInlineProvider(s.value, () => Promise.resolve());
		assert.strictEqual(await provider.provideInlineCompletionItems(doc, new vscode.Position(0, 4), automatic, noCancel), undefined);
		assert.deepStrictEqual(s.errors, [failure]);
	});
});

suite('Academy AI controller', () => {
	let mock: MockAcademy;
	let sandbox: sinon.SinonSandbox;

	setup(async () => {
		sandbox = sinon.createSandbox();
		mock = new MockAcademy();
		await mock.start();
		mock.replies['POST /api/vscode/token'] = { status: 200, body: { token: 'secret-token-123', expires_at: FUTURE, display_name: 'Ming' } };
		mock.replies['DELETE /api/vscode/token'] = { status: 204 };
	});
	teardown(async () => {
		sandbox.restore();
		await mock.stop();
	});

	function createFakeApi(enabled: boolean) {
		const state = {
			enabled,
			providers: 0,
			activeProviders: 0,
			statusItems: [] as Array<{
				text: string;
				tooltip?: string;
				command?: string | vscode.Command;
				backgroundColor?: unknown;
				visible: boolean;
				disposed: boolean;
			}>,
			languageId: 'python',
			editorListeners: [] as Array<() => void>,
			documentListeners: [] as Array<(e: vscode.TextDocumentChangeEvent) => void>,
			windowListeners: [] as Array<(e: vscode.WindowState) => void>,
			focused: true,
			activeDocument: undefined as unknown,
			commands: new Map<string, () => unknown>(),
			uriHandler: undefined as vscode.UriHandler | undefined,
			configListeners: [] as Array<(e: vscode.ConfigurationChangeEvent) => void>,
			opened: [] as string[],
			messages: [] as string[],
		};
		const disposable = (fn: () => void = () => undefined) => ({ dispose: fn });
		const api = {
			ExtensionMode: vscode.ExtensionMode,
			StatusBarAlignment: vscode.StatusBarAlignment,
			ConfigurationTarget: vscode.ConfigurationTarget,
			ThemeColor: vscode.ThemeColor,
			Uri: vscode.Uri,
			env: {
				uriScheme: 'vscode',
				language: 'en',
				openExternal: (uri: vscode.Uri) => {
					state.opened.push(uri.toString(true));
					return Promise.resolve(true);
				},
			},
			workspace: {
				getConfiguration: () => ({
					get: (key: string, fallback: unknown) => (key === 'enabled' ? state.enabled : fallback),
					update: (_key: string, value: boolean) => {
						state.enabled = value;
						state.configListeners.forEach(listener => listener({ affectsConfiguration: () => true }));
						return Promise.resolve();
					},
				}),
				onDidChangeConfiguration: (listener: (e: vscode.ConfigurationChangeEvent) => void) => {
					state.configListeners.push(listener);
					return disposable();
				},
				onDidChangeTextDocument: (listener: (e: vscode.TextDocumentChangeEvent) => void) => {
					state.documentListeners.push(listener);
					return disposable();
				},
			},
			languages: {
				match: (_selector: vscode.DocumentSelector, document: vscode.TextDocument) => (document.languageId === 'python' ? 10 : 0),
				registerInlineCompletionItemProvider: () => {
					state.providers += 1;
					state.activeProviders += 1;
					return disposable(() => (state.activeProviders -= 1));
				},
			},
			commands: {
				registerCommand: (id: string, handler: () => unknown) => {
					state.commands.set(id, handler);
					return disposable();
				},
				executeCommand: () => Promise.resolve(),
			},
			window: {
				get activeTextEditor() {
					state.activeDocument ??= { languageId: state.languageId, uri: vscode.Uri.file('/tmp/main.py') };
					(state.activeDocument as { languageId: string }).languageId = state.languageId;
					return { document: state.activeDocument };
				},
				get state() {
					return { focused: state.focused, active: state.focused };
				},
				onDidChangeWindowState: (listener: (e: vscode.WindowState) => void) => {
					state.windowListeners.push(listener);
					return disposable();
				},
				onDidChangeActiveTextEditor: (listener: () => void) => {
					state.editorListeners.push(listener);
					return disposable();
				},
				registerUriHandler: (handler: vscode.UriHandler) => {
					state.uriHandler = handler;
					return disposable();
				},
				createStatusBarItem: () => {
					const item = {
						text: '',
						tooltip: undefined as string | undefined,
						command: undefined as string | vscode.Command | undefined,
						backgroundColor: undefined as unknown,
						name: '',
						accessibilityInformation: undefined as unknown,
						visible: false,
						disposed: false,
						show() {
							item.visible = true;
						},
						hide() {
							item.visible = false;
						},
						dispose() {
							item.disposed = true;
							item.visible = false;
						},
					};
					state.statusItems.push(item);
					return item;
				},
				showInformationMessage: (message: string) => {
					state.messages.push(message);
					return Promise.resolve(undefined);
				},
				showWarningMessage: (message: string) => {
					state.messages.push(message);
					return Promise.resolve(undefined);
				},
				showErrorMessage: (message: string) => {
					state.messages.push(message);
					return Promise.resolve(undefined);
				},
				showQuickPick: () => Promise.resolve(undefined),
			},
		};
		return { api: api as unknown as typeof vscode, state };
	}

	const localizer = {
		getLocalizedMessage: (_key: string, fallback?: string, ...args: unknown[]) =>
			Promise.resolve(args.reduce<string>((text, arg, index) => text.replace(`{${index}}`, String(arg)), fallback ?? '')),
	};

	function create(enabled: boolean, now?: () => number) {
		const fake = createFakeApi(enabled);
		const storage = new MemorySecretStorage();
		let fetchCalls = 0;
		const fetchImpl: typeof fetch = (input, init) => {
			fetchCalls += 1;
			return fetch(input, init);
		};
		const controller = new AcademyAiController({
			vscodeApi: fake.api,
			secrets: storage as unknown as vscode.SecretStorage,
			localizer,
			clientVersion: '0.95.0',
			fetchImpl,
			origin: mock.origin,
			now,
		});
		return { controller, storage, fake, fetchCalls: () => fetchCalls };
	}

	async function signIn(controller: AcademyAiController, fake: ReturnType<typeof createFakeApi>) {
		await fake.state.commands.get(ACADEMY_AI_COMMANDS.signIn)!();
		const opened = new URL(fake.state.opened.at(-1)!);
		const state = opened.searchParams.get('state')!;
		await fake.state.uriHandler!.handleUri(vscode.Uri.parse(`vscode://Singular-Ray.singular-blockly/academy-auth?code=abc&state=${state}`));
	}

	test('turned off: no provider, no status bar item and no network requests', async () => {
		const { controller, fake, fetchCalls } = create(false);
		await controller.start();
		await fake.state.uriHandler!.handleUri(vscode.Uri.parse('vscode://Singular-Ray.singular-blockly/academy-auth?code=a&state=b'));
		assert.strictEqual(fake.state.providers, 0);
		assert.strictEqual(fake.state.statusItems.length, 0);
		assert.strictEqual(fetchCalls(), 0);
		assert.strictEqual(controller.getStatus(), 'off');
		controller.dispose();
	});

	test('signing in with a Python file open warms the connection with a GET; other files and an unfocused window do not', async () => {
		mock.replies['POST /api/vscode/token'] = { status: 200, body: { token: 'tok-w', expires_at: FUTURE, display_name: '' } };
		let clock = Date.now();
		const { controller, fake } = create(true, () => clock);
		await controller.start();
		const heads = () => mock.requests.filter(request => request.method === 'GET');
		const settle = () => new Promise(resolve => setTimeout(resolve, 50));
		assert.strictEqual(heads().length, 0, 'nothing before sign-in');
		await signIn(controller, fake);
		await settle();
		assert.strictEqual(heads().length, 0, 'the sign-in request just used the connection, so it is still open');
		clock += 5000;
		fake.state.editorListeners.forEach(listener => listener());
		await settle();
		assert.strictEqual(heads().length, 1, 'focusing a Python editor after a pause opens the connection');
		assert.strictEqual(heads()[0].url, '/api/vscode/python-suggest');
		assert.strictEqual(heads()[0].headers.authorization, undefined, 'the token is never sent with a warm-up');

		clock += 5000;
		fake.state.languageId = 'markdown';
		fake.state.editorListeners.forEach(listener => listener());
		fake.state.focused = false;
		fake.state.languageId = 'python';
		fake.state.windowListeners.forEach(listener => listener({ focused: false } as vscode.WindowState));
		fake.state.editorListeners.forEach(listener => listener());
		await settle();
		assert.strictEqual(heads().length, 1, 'no warm-up for other files or while the window is in the background');

		fake.state.focused = true;
		clock += 5000;
		const document = fake.api.window.activeTextEditor!.document;
		fake.state.documentListeners.forEach(listener =>
			listener({ document: { uri: document.uri } as vscode.TextDocument, contentChanges: [{}] } as unknown as vscode.TextDocumentChangeEvent)
		);
		await settle();
		assert.strictEqual(heads().length, 1, 'an edit in a file that is not the active editor does nothing');
		fake.state.documentListeners.forEach(listener =>
			listener({ document, contentChanges: [{}] } as unknown as vscode.TextDocumentChangeEvent)
		);
		await settle();
		assert.strictEqual(heads().length, 2, 'typing again after a pause opens the connection');
		controller.dispose();
	});

	test('signed out shows a sign-in status; signing in registers the Python provider', async () => {
		const { controller, fake } = create(true);
		const logStub = sandbox.stub(logging, 'log');
		await controller.start();
		assert.strictEqual(controller.getStatus(), 'signed-out');
		assert.strictEqual(fake.state.activeProviders, 0);
		assert.strictEqual(fake.state.statusItems[0].command, ACADEMY_AI_COMMANDS.signIn);
		assert.strictEqual(fake.state.statusItems[0].text, '$(sparkle) Sign in to Singular AI');

		await fake.state.commands.get(ACADEMY_AI_COMMANDS.signIn)!();
		assert.strictEqual(controller.getStatus(), 'signing-in');
		assert.strictEqual(fake.state.statusItems[0].text, '$(loading~spin) Signing in…');
		const pending = new URL(fake.state.opened.at(-1)!).searchParams.get('state')!;
		await fake.state.uriHandler!.handleUri(vscode.Uri.parse(`vscode://Singular-Ray.singular-blockly/academy-auth?code=abc&state=${pending}`));
		assert.strictEqual(controller.getStatus(), 'connected');
		assert.strictEqual(fake.state.activeProviders, 1);
		const item = fake.state.statusItems[0];
		assert.strictEqual(item.text, '$(sparkle) Singular AI');
		assert.strictEqual(item.backgroundColor, undefined);
		assert.strictEqual(item.command, ACADEMY_AI_COMMANDS.showMenu);
		assert.match(String(item.tooltip), /Ming/);
		const logged = JSON.stringify(logStub.args);
		assert.ok(!logged.includes('secret-token-123'), 'the token never reaches the log');
		controller.dispose();
	});

	test('turning the setting off at runtime removes the provider and status bar item', async () => {
		const { controller, fake } = create(true);
		await controller.start();
		await signIn(controller, fake);
		fake.state.enabled = false;
		fake.state.configListeners.forEach(listener => listener({ affectsConfiguration: () => true }));
		await controller.refresh();
		assert.strictEqual(fake.state.activeProviders, 0);
		assert.ok(fake.state.statusItems.every(item => item.disposed));
		controller.dispose();
	});

	test('401 clears the token and asks to sign in again once', async () => {
		const { controller, fake, storage } = create(true);
		await controller.start();
		await signIn(controller, fake);
		await controller.handleSuggestError(new AcademyAiError({ status: 401, code: 'VSCODE_TOKEN_EXPIRED' }));
		assert.strictEqual(controller.getStatus(), 'signed-out');
		assert.ok(!storage.values.has(ACADEMY_SESSION_SECRET_KEY));
		assert.strictEqual(fake.state.activeProviders, 0);
		assert.strictEqual(fake.state.messages.filter(message => /expired/.test(message)).length, 1);
		controller.dispose();
	});

	test('403 not allowed stops silently and shows Not available', async () => {
		const { controller, fake } = create(true);
		await controller.start();
		await signIn(controller, fake);
		const messages = fake.state.messages.length;
		await controller.handleSuggestError(new AcademyAiError({ status: 403, code: 'PYTHON_SUGGEST_NOT_ALLOWED' }));
		assert.strictEqual(controller.getStatus(), 'not-allowed');
		assert.strictEqual(controller.getTokenIfAllowed(), undefined);
		assert.strictEqual(fake.state.activeProviders, 0);
		assert.strictEqual(fake.state.messages.length, messages, 'no notification');
		assert.strictEqual(fake.state.statusItems[0].text, '$(circle-slash) Singular AI');
		assert.match(String(fake.state.statusItems[0].tooltip), /not available/);
		controller.dispose();
	});

	test('426 asks to update Singular Blockly and stops sending', async () => {
		const { controller, fake } = create(true);
		await controller.start();
		await signIn(controller, fake);
		await controller.handleSuggestError(new AcademyAiError({ status: 426, code: 'VSCODE_CLIENT_UNSUPPORTED' }));
		assert.strictEqual(controller.getStatus(), 'unsupported');
		assert.strictEqual(controller.getTokenIfAllowed(), undefined);
		assert.ok(fake.state.messages.some(message => /update Singular Blockly/.test(message)));
		const item = fake.state.statusItems[0];
		assert.match(item.text, /^\$\(warning\) /);
		assert.ok(item.backgroundColor instanceof vscode.ThemeColor, 'only update-needed uses the warning background');
		assert.deepStrictEqual((item.command as vscode.Command).arguments, ['Singular-Ray.singular-blockly']);
		controller.dispose();
	});

	test('429 rate limit pauses for Retry-After; quota waits until reset_at', async () => {
		let now = Date.parse('2026-11-29T05:00:00Z');
		const { controller, fake } = create(true, () => now);
		await controller.start();
		await signIn(controller, fake);
		await controller.handleSuggestError(new AcademyAiError({ status: 429, code: 'PYTHON_SUGGEST_RATE_LIMIT', retryAfter: '60' }));
		assert.strictEqual(controller.getStatus(), 'paused');
		assert.strictEqual(fake.state.statusItems[0].text, '$(clock) Singular AI');
		assert.strictEqual(controller.getTokenIfAllowed(), undefined);
		now += 60 * 1000;
		assert.strictEqual(controller.getTokenIfAllowed(), 'secret-token-123');

		await controller.handleSuggestError(
			new AcademyAiError({ status: 429, code: 'PYTHON_SUGGEST_DAILY_LIMIT', resetAt: '2026-11-30T00:00:00+08:00' })
		);
		assert.strictEqual(controller.getStatus(), 'quota');
		assert.match(fake.state.statusItems[0].text, /^\$\(clock\) Singular AI \S/);
		assert.strictEqual(fake.state.statusItems[0].backgroundColor, undefined, 'quota is not a warning');
		assert.strictEqual(fake.state.messages.filter(message => /limit is used up/.test(message)).length, 1);
		now = Date.parse('2026-11-30T00:00:00+08:00') - 1;
		assert.strictEqual(controller.getTokenIfAllowed(), undefined);
		now += 1;
		assert.strictEqual(controller.getTokenIfAllowed(), 'secret-token-123');
		assert.strictEqual(controller.getStatus(), 'connected');
		controller.dispose();
	});

	test('503 and network errors show a warning icon but keep retrying', async () => {
		const { controller, fake } = create(true);
		await controller.start();
		await signIn(controller, fake);
		await controller.handleSuggestError(new AcademyAiError({ status: 503, code: 'PYTHON_SUGGEST_UNAVAILABLE' }));
		await controller.handleSuggestError(new AcademyAiError({ status: 0, code: 'NETWORK' }));
		assert.strictEqual(controller.getStatus(), 'offline');
		assert.strictEqual(fake.state.statusItems[0].text, '$(warning) Singular AI');
		assert.strictEqual(fake.state.statusItems[0].backgroundColor, undefined);
		assert.strictEqual(controller.getTokenIfAllowed(), 'secret-token-123');
		await controller.handleSuggestError(new AcademyAiError({ status: 413, code: 'PYTHON_SUGGEST_INPUT_TOO_LARGE' }));
		assert.strictEqual(controller.getStatus(), 'connected', 'any platform answer means it is reachable again');
		controller.dispose();
	});

	test('the item shows only for Python editors', async () => {
		const { controller, fake } = create(true);
		await controller.start();
		await signIn(controller, fake);
		const item = fake.state.statusItems[0];
		assert.strictEqual(item.visible, true);
		fake.state.languageId = 'cpp';
		fake.state.editorListeners.forEach(listener => listener());
		assert.strictEqual(item.visible, false);
		fake.state.languageId = 'python';
		fake.state.editorListeners.forEach(listener => listener());
		assert.strictEqual(item.visible, true);
		controller.dispose();
	});

	test('snoozing for 15 minutes stops requests and can be resumed', async () => {
		const now = Date.parse('2026-11-29T05:00:00Z');
		const { controller, fake } = create(true, () => now);
		await controller.start();
		await signIn(controller, fake);
		const picks: string[] = [];
		(fake.api.window as { showQuickPick: unknown }).showQuickPick = (items: Array<vscode.QuickPickItem & { action: string }>) => {
			picks.push(items.map(item => item.action).join(','));
			return Promise.resolve(items[0]);
		};
		await fake.state.commands.get(ACADEMY_AI_COMMANDS.showMenu)!();
		assert.strictEqual(controller.getStatus(), 'snoozed');
		assert.strictEqual(fake.state.statusItems[0].text, '$(debug-pause) Singular AI');
		assert.strictEqual(controller.getTokenIfAllowed(), undefined);
		await fake.state.commands.get(ACADEMY_AI_COMMANDS.showMenu)!();
		assert.deepStrictEqual(picks, ['snooze,sign-out,turn-off,privacy', 'resume,sign-out,turn-off,privacy']);
		assert.strictEqual(controller.getStatus(), 'connected');
		assert.strictEqual(controller.getTokenIfAllowed(), 'secret-token-123');
		controller.dispose();
	});

	test('sign out revokes the token and returns to signed out', async () => {
		const { controller, fake, storage } = create(true);
		await controller.start();
		await signIn(controller, fake);
		await fake.state.commands.get(ACADEMY_AI_COMMANDS.signOut)!();
		assert.strictEqual(controller.getStatus(), 'signed-out');
		assert.ok(!storage.values.has(ACADEMY_SESSION_SECRET_KEY));
		assert.ok(mock.requests.some(request => request.method === 'DELETE' && request.headers.authorization === 'Bearer secret-token-123'));
		assert.strictEqual(fake.state.activeProviders, 0);
		controller.dispose();
	});

	test('a forged callback does not sign in', async () => {
		const { controller, fake } = create(true);
		await controller.start();
		await fake.state.commands.get(ACADEMY_AI_COMMANDS.signIn)!();
		await fake.state.uriHandler!.handleUri(vscode.Uri.parse('vscode://Singular-Ray.singular-blockly/academy-auth?code=abc&state=forged'));
		assert.strictEqual(controller.getStatus(), 'signed-out');
		assert.strictEqual(mock.requests.length, 0);
		assert.ok(fake.state.messages.some(message => /expired/.test(message)));
		controller.dispose();
	});
});

suite('Academy AI connection warmer', () => {
	function harness(options: { active?: boolean } = {}) {
		let clock = 0;
		let idleSince = Number.NEGATIVE_INFINITY;
		let pending = 0;
		let active = options.active ?? true;
		const warms: number[] = [];
		const timers: Array<{ at: number; fn: () => void; cancelled: boolean }> = [];
		const warmer = new AcademyAiConnectionWarmer(
			{
				isActive: () => active,
				idleMs: () => (pending > 0 ? 0 : clock - idleSince),
				warm: () => {
					warms.push(clock);
					pending += 1;
					return Promise.resolve().then(() => {
						pending -= 1;
						idleSince = clock;
					});
				},
			},
			() => clock,
			(fn, ms) => {
				const timer = { at: clock + ms, fn, cancelled: false };
				timers.push(timer);
				return timer as unknown as ReturnType<typeof setTimeout>;
			},
			timer => {
				(timer as unknown as { cancelled: boolean }).cancelled = true;
			}
		);
		/** Moves the clock forward, firing timers in order and letting warm() settle. */
		async function advance(ms: number) {
			const end = clock + ms;
			for (;;) {
				await new Promise(resolve => setImmediate(resolve));
				const next = timers.filter(t => !t.cancelled && t.at <= end).sort((a, b) => a.at - b.at)[0];
				if (!next) {break;}
				next.cancelled = true;
				clock = next.at;
				next.fn();
			}
			clock = end;
			await new Promise(resolve => setImmediate(resolve));
		}
		return {
			warmer,
			warms,
			advance,
			setActive: (value: boolean) => (active = value),
			request: () => (idleSince = clock),
			liveTimers: () => timers.filter(t => !t.cancelled).length,
		};
	}

	test('focusing a Python editor opens the connection at once', async () => {
		const h = harness();
		h.warmer.onEditorActivated();
		await h.advance(0);
		assert.deepStrictEqual(h.warms, [0]);
	});

	test('keeps the connection open below the 4 s idle limit, then stops a minute after the last edit', async () => {
		assert.ok(WARM_IDLE_MS < 4000, 'below undici\'s 4 s keep-alive timeout');
		const h = harness();
		h.warmer.onEdit();
		await h.advance(10_000);
		assert.deepStrictEqual(h.warms, [0, 3000, 6000, 9000]);
		await h.advance(WARM_WINDOW_MS);
		assert.strictEqual(h.warms.at(-1)! < WARM_WINDOW_MS, true);
		const count = h.warms.length;
		assert.strictEqual(count, Math.ceil(WARM_WINDOW_MS / WARM_IDLE_MS));
		await h.advance(60_000);
		assert.strictEqual(h.warms.length, count, 'no requests once the student stopped working');
		assert.strictEqual(h.liveTimers(), 0);
	});

	test('a real request resets the idle clock, so no extra request is sent while typing', async () => {
		const h = harness();
		h.warmer.onEdit();
		await h.advance(2000);
		h.request();
		h.warmer.onEdit();
		await h.advance(2500);
		assert.deepStrictEqual(h.warms, [0], 'the suggestion at 2 s kept the connection open');
		await h.advance(600);
		assert.deepStrictEqual(h.warms, [0, 5000]);
	});

	test('sends nothing while suggestions are not allowed, and nothing after dispose', async () => {
		const h = harness({ active: false });
		h.warmer.onEditorActivated();
		h.warmer.onEdit();
		await h.advance(10_000);
		assert.deepStrictEqual(h.warms, []);
		h.setActive(true);
		h.warmer.onEdit();
		await h.advance(1000);
		h.warmer.dispose();
		await h.advance(10_000);
		h.warmer.onEdit();
		await h.advance(10_000);
		assert.deepStrictEqual(h.warms, [10_000]);
	});
});
