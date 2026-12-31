/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {
	ACADEMY_SUGGEST_PATH,
	ACADEMY_TOKEN_PATH,
	REVOKE_TIMEOUT_MS,
	SUGGEST_TIMEOUT_MS,
	SUGGESTION_TEXT_LIMIT,
	TOKEN_TIMEOUT_MS,
	WARM_TIMEOUT_MS,
	parseServerTimingTotal,
	type AcademyErrorInfo,
	type AcademySuggestOptions,
	type AcademySuggestReply,
} from './academyAiProtocol';

const MAX_RESPONSE_CHARS = 64 * 1024;

/** A platform or transport failure. Never carries the token or the code being edited. */
export class AcademyAiError extends Error {
	constructor(readonly info: AcademyErrorInfo) {
		super(`Singular Academy request failed (${info.status}${info.code ? ` ${info.code}` : ''})`);
		this.name = 'AcademyAiError';
	}
}

export interface AcademyTokenResult {
	token: string;
	expiresAt: number;
	displayName: string;
}

function isAbortError(error: unknown): boolean {
	return error instanceof Error && error.name === 'AbortError';
}

function linkSignals(timeoutMs: number, outer?: AbortSignal): { signal: AbortSignal; dispose: () => void } {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	const onAbort = () => controller.abort();
	if (outer) {
		if (outer.aborted) {controller.abort();}
		else {outer.addEventListener('abort', onAbort, { once: true });}
	}
	return {
		signal: controller.signal,
		dispose: () => {
			clearTimeout(timer);
			outer?.removeEventListener('abort', onAbort);
		},
	};
}

interface AcademyAnswer {
	response: Response;
	body: unknown;
}

function parseJson(text: string): unknown {
	if (!text || text.length > MAX_RESPONSE_CHARS) {return undefined;}
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
}

function toErrorInfo(response: Response, body: unknown): AcademyErrorInfo {
	const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined;
	const record = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
	return {
		status: response.status,
		code: typeof record.code === 'string' ? record.code.slice(0, 64) : undefined,
		resetAt: typeof record.reset_at === 'string' ? record.reset_at.slice(0, 64) : undefined,
		retryAfter: response.headers.get('retry-after'),
	};
}

export class AcademyAiClient {
	private inFlight = 0;
	private lastSettledAt = Number.NEGATIVE_INFINITY;

	constructor(
		private readonly origin: string,
		private readonly clientVersion: string,
		private readonly fetchImpl: typeof fetch = globalThis.fetch,
		private readonly now: () => number = Date.now
	) {}

	/** How long no request has been running; 0 while one is. Infinity before the first request. */
	idleMs(): number {
		return this.inFlight > 0 ? 0 : this.now() - this.lastSettledAt;
	}

	private headers(token?: string, options: AcademySuggestOptions = {}): Record<string, string> {
		const headers: Record<string, string> = {
			'Content-Type': 'application/json',
			Accept: 'application/json',
			'X-Singular-Client': `singular-blockly/${this.clientVersion || '0.0.0'}`,
		};
		if (token) {headers.Authorization = `Bearer ${token}`;}
		if (options.prefetch) {headers['X-Singular-Prefetch'] = '1';}
		// Built only by formatTimingHeader; the pattern keeps anything else (code, names) out.
		if (options.timing && /^v1( [A-Za-z]+=\w+)+$/.test(options.timing) && options.timing.length <= 200) {
			headers['X-Singular-Timing'] = options.timing;
		}
		return headers;
	}

	/** Reads the whole answer before returning, so the time limit and `outer` also cover a body that stalls. */
	private async request(path: string, init: RequestInit, timeoutMs: number, outer?: AbortSignal): Promise<AcademyAnswer> {
		const linked = linkSignals(timeoutMs, outer);
		this.inFlight += 1;
		try {
			const response = await this.fetchImpl(new URL(path, this.origin).toString(), {
				...init,
				redirect: 'error',
				signal: linked.signal,
			});
			return { response, body: parseJson(await response.text()) };
		} catch (error) {
			if (isAbortError(error) && outer?.aborted) {throw error;}
			throw new AcademyAiError({ status: 0, code: isAbortError(error) ? 'TIMEOUT' : 'NETWORK' });
		} finally {
			linked.dispose();
			this.inFlight -= 1;
			this.lastSettledAt = this.now();
		}
	}

	/**
	 * Opens or keeps open the connection to the platform: `GET` on the suggest path, which the
	 * platform answers at once with a short 405. Not `HEAD`: undici closes the connection after a
	 * HEAD request, which would defeat the purpose. No token and no code; failures are ignored.
	 */
	async warm(): Promise<void> {
		try {
			// request() reads the short body, which hands the connection back for the next suggestion.
			await this.request(
				ACADEMY_SUGGEST_PATH,
				{ method: 'GET', headers: { 'X-Singular-Client': `singular-blockly/${this.clientVersion || '0.0.0'}` } },
				WARM_TIMEOUT_MS
			);
		} catch {
			// Only a head start; the next suggestion opens its own connection if this one failed.
		}
	}

	async exchangeToken(code: string, codeVerifier: string, redirectUri: string): Promise<AcademyTokenResult> {
		const { response, body } = await this.request(
			ACADEMY_TOKEN_PATH,
			{
				method: 'POST',
				headers: this.headers(),
				body: JSON.stringify({ code, code_verifier: codeVerifier, redirect_uri: redirectUri }),
			},
			TOKEN_TIMEOUT_MS
		);
		if (!response.ok) {throw new AcademyAiError(toErrorInfo(response, body));}
		const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
		const token = record.token;
		const expiresAt = typeof record.expires_at === 'string' ? Date.parse(record.expires_at) : NaN;
		if (typeof token !== 'string' || token.length === 0 || token.length > 4096 || /\s/.test(token) || !Number.isFinite(expiresAt)) {
			throw new AcademyAiError({ status: response.status, code: 'INVALID_RESPONSE' });
		}
		const displayName = typeof record.display_name === 'string' ? record.display_name.trim().slice(0, 80) : '';
		return { token, expiresAt, displayName };
	}

	/** Returns the suggestion text ('' when there is none). Throws AbortError when `signal` is aborted. */
	async suggest(token: string, prefix: string, suffix: string, signal?: AbortSignal, options?: AcademySuggestOptions): Promise<string> {
		return (await this.suggestWithTiming(token, prefix, suffix, signal, options)).text;
	}

	/** Same as `suggest`, plus the platform's own `Server-Timing` total when it sends one. */
	async suggestWithTiming(
		token: string,
		prefix: string,
		suffix: string,
		signal?: AbortSignal,
		options: AcademySuggestOptions = {}
	): Promise<AcademySuggestReply> {
		const { response, body } = await this.request(
			ACADEMY_SUGGEST_PATH,
			{ method: 'POST', headers: this.headers(token, options), body: JSON.stringify({ prefix, suffix }) },
			SUGGEST_TIMEOUT_MS,
			signal
		);
		if (!response.ok) {throw new AcademyAiError(toErrorInfo(response, body));}
		const text = body && typeof body === 'object' ? (body as { text?: unknown }).text : undefined;
		return {
			text: typeof text === 'string' ? text.slice(0, SUGGESTION_TEXT_LIMIT) : '',
			serverMs: parseServerTimingTotal(response.headers.get('server-timing')),
		};
	}

	/** Best effort; the platform always answers 204. Errors are swallowed. */
	async revoke(token: string): Promise<void> {
		try {
			await this.request(ACADEMY_TOKEN_PATH, { method: 'DELETE', headers: this.headers(token) }, REVOKE_TIMEOUT_MS);
		} catch {
			// Local sign-out already happened; nothing else to do.
		}
	}
}
