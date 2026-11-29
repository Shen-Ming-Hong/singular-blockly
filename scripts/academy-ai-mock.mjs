#!/usr/bin/env node
/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * Local stand-in for the Singular Academy VS Code endpoints (interface v0.1), for F5 testing
 * before the real platform is live. Use with the "Run Extension (Academy AI mock)" launch config.
 *
 *   node scripts/academy-ai-mock.mjs [--port 8787]
 *
 * Switch the next suggestion responses with:
 *   curl "http://127.0.0.1:8787/mock/mode?set=ok|rate|quota|not-allowed|unsupported|unavailable|expired"
 */
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';

const portIndex = process.argv.indexOf('--port');
const port = portIndex > 0 ? Number(process.argv[portIndex + 1]) : 8787;
const ALLOWED_SCHEMES = new Set(['vscode', 'vscode-insiders', 'vscodium']);
const codes = new Map();
const tokens = new Set();
let mode = 'ok';

function json(res, status, body, headers = {}) {
	res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
	res.end(body === undefined ? '' : JSON.stringify(body));
}

function error(res, status, code, extra = {}, headers = {}) {
	json(res, status, { error: { code, message: code, ...extra } }, headers);
}

function validRedirect(value) {
	try {
		const url = new URL(value);
		return (
			ALLOWED_SCHEMES.has(url.protocol.slice(0, -1)) &&
			url.hostname.toLowerCase() === 'singular-ray.singular-blockly' &&
			url.pathname === '/academy-auth' &&
			!url.search &&
			!url.hash &&
			!url.port
		);
	} catch {
		return false;
	}
}

function suggestionFor(prefix) {
	const line = prefix.split('\n').at(-1) ?? '';
	if (/def \w+\(a, b\):\n\s*$/.test(prefix)) {return 'return a + b';}
	if (/^\s*for \w+ in $/.test(line)) {return 'range(10):';}
	if (/^\s*print\($/.test(line)) {return '"Hello, Singular!")';}
	if (/^\s*$/.test(line)) {return 'print("Hello, Singular!")';}
	return '';
}

function readBody(req) {
	return new Promise(resolve => {
		let body = '';
		req.on('data', chunk => (body += chunk));
		req.on('end', () => resolve(body));
	});
}

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
	const body = await readBody(req);
	const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
	console.log(`${new Date().toISOString()} ${req.method} ${url.pathname} client=${req.headers['x-singular-client'] ?? '-'}`);

	if (req.method === 'GET' && url.pathname === '/mock/mode') {
		mode = url.searchParams.get('set') ?? 'ok';
		return json(res, 200, { mode });
	}

	if (req.method === 'GET' && url.pathname === '/vscode/connect') {
		const state = url.searchParams.get('state') ?? '';
		const challenge = url.searchParams.get('code_challenge') ?? '';
		const redirect = url.searchParams.get('redirect_uri') ?? '';
		if (!state || !challenge || !validRedirect(redirect)) {
			res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			return res.end('Invalid connect request');
		}
		const code = randomBytes(16).toString('base64url');
		codes.set(code, { challenge, redirect, expires: Date.now() + 60_000 });
		const target = `${redirect}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`;
		res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
		return res.end(`<!doctype html><meta charset="utf-8"><title>模擬奇點學院授權</title>
<body style="font-family:system-ui;max-width:32rem;margin:4rem auto;line-height:1.6">
<h1>模擬奇點學院授權（Mock）</h1>
<p>這是本機測試用的假平台。按下按鈕後瀏覽器會開啟 VS Code；VS Code 詢問是否允許開啟時請按「開啟」。</p>
<p><a href="${target.replace(/"/g, '&quot;')}" style="display:inline-block;padding:.6rem 1.2rem;background:#0b62d6;color:#fff;border-radius:6px;text-decoration:none">授權並回到 VS Code</a></p>
</body>`);
	}

	if (url.pathname === '/api/vscode/token' && req.method === 'POST') {
		let payload;
		try {
			payload = JSON.parse(body);
		} catch {
			return error(res, 400, 'VSCODE_AUTH_INVALID');
		}
		const entry = codes.get(payload.code);
		codes.delete(payload.code);
		const challenge = createHash('sha256').update(String(payload.code_verifier ?? ''), 'ascii').digest('base64url');
		if (!entry || entry.expires < Date.now() || entry.challenge !== challenge || entry.redirect !== payload.redirect_uri) {
			return error(res, 400, 'VSCODE_AUTH_INVALID');
		}
		const token = randomBytes(24).toString('base64url');
		tokens.add(token);
		return json(res, 200, {
			token,
			expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
			display_name: '測試學生',
		});
	}

	if (url.pathname === '/api/vscode/token' && req.method === 'DELETE') {
		if (auth) {tokens.delete(auth);}
		res.writeHead(204);
		return res.end();
	}

	if (url.pathname === '/api/vscode/python-suggest' && req.method === 'POST') {
		if (!auth || !tokens.has(auth)) {return error(res, 401, 'VSCODE_TOKEN_INVALID');}
		switch (mode) {
			case 'expired':
				tokens.delete(auth);
				return error(res, 401, 'VSCODE_TOKEN_EXPIRED');
			case 'not-allowed':
				return error(res, 403, 'PYTHON_SUGGEST_NOT_ALLOWED');
			case 'unsupported':
				return error(res, 426, 'VSCODE_CLIENT_UNSUPPORTED');
			case 'rate':
				return error(res, 429, 'PYTHON_SUGGEST_RATE_LIMIT', {}, { 'Retry-After': '60' });
			case 'quota': {
				const now = new Date(Date.now() + 8 * 3600 * 1000);
				const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - 8 * 3600 * 1000);
				return error(res, 429, 'PYTHON_SUGGEST_DAILY_LIMIT', { reset_at: reset.toISOString() });
			}
			case 'unavailable':
				return error(res, 503, 'PYTHON_SUGGEST_UNAVAILABLE');
			default: {
				let payload = {};
				try {
					payload = JSON.parse(body);
				} catch {
					// fall through with empty payload
				}
				return json(res, 200, { text: suggestionFor(String(payload.prefix ?? '').slice(-6000)) });
			}
		}
	}

	error(res, 404, 'NOT_FOUND');
});

server.listen(port, '127.0.0.1', () => {
	console.log(`Singular Academy mock listening on http://127.0.0.1:${port}`);
});
