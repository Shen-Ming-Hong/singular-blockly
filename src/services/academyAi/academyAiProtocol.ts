/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHash, randomBytes, timingSafeEqual } from 'crypto';

/** Fixed production origin. Never read from user settings so a token cannot be redirected elsewhere. */
export const ACADEMY_ORIGIN = 'https://academy.singular-ai.org';
/** Must match the extension ID the platform allowlists (case-insensitive on the platform side). */
export const ACADEMY_REDIRECT_AUTHORITY = 'Singular-Ray.singular-blockly';
export const ACADEMY_REDIRECT_PATH = '/academy-auth';
export const ACADEMY_ALLOWED_URI_SCHEMES: readonly string[] = ['vscode', 'vscode-insiders', 'vscodium'];

export const ACADEMY_CONNECT_PATH = '/vscode/connect';
export const ACADEMY_TOKEN_PATH = '/api/vscode/token';
export const ACADEMY_SUGGEST_PATH = '/api/vscode/python-suggest';

/** Total prefix budget; the platform keeps up to 12000 (Ray, 2026-12-13). */
export const PREFIX_LIMIT = 12000;
/** Part of the budget reserved for the top of the file (imports, classes) when it does not all fit. */
export const PREFIX_HEAD_LIMIT = 3000;
export const SUFFIX_LIMIT = 2000;
export const SUGGESTION_TEXT_LIMIT = 2000;
export const DEBOUNCE_MS = 300;
export const SUGGEST_TIMEOUT_MS = 8000;
export const TOKEN_TIMEOUT_MS = 15000;
export const REVOKE_TIMEOUT_MS = 5000;
export const PENDING_SIGN_IN_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_RATE_LIMIT_PAUSE_MS = 60 * 1000;
const MAX_RATE_LIMIT_PAUSE_MS = 60 * 60 * 1000;
const MAX_QUOTA_PAUSE_MS = 32 * 24 * 60 * 60 * 1000;
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

export interface PkcePair {
	codeVerifier: string;
	codeChallenge: string;
}

export function createCodeChallenge(codeVerifier: string): string {
	return createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
}

export function createPkcePair(): PkcePair {
	const codeVerifier = randomBytes(32).toString('base64url');
	return { codeVerifier, codeChallenge: createCodeChallenge(codeVerifier) };
}

export function createState(): string {
	return randomBytes(16).toString('base64url');
}

export function safeEqual(a: string, b: string): boolean {
	const left = Buffer.from(a, 'utf8');
	const right = Buffer.from(b, 'utf8');
	return left.length === right.length && timingSafeEqual(left, right);
}

/** Returns undefined when this editor's URI scheme is not one the platform accepts. */
export function buildRedirectUri(uriScheme: string): string | undefined {
	if (!ACADEMY_ALLOWED_URI_SCHEMES.includes(uriScheme)) {return undefined;}
	return `${uriScheme}://${ACADEMY_REDIRECT_AUTHORITY}${ACADEMY_REDIRECT_PATH}`;
}

export function buildConnectUrl(origin: string, state: string, codeChallenge: string, redirectUri: string): string {
	const url = new URL(ACADEMY_CONNECT_PATH, origin);
	url.searchParams.set('state', state);
	url.searchParams.set('code_challenge', codeChallenge);
	url.searchParams.set('redirect_uri', redirectUri);
	return url.toString();
}

function isLowSurrogate(code: number): boolean {
	return code >= 0xdc00 && code <= 0xdfff;
}

function isHighSurrogate(code: number): boolean {
	return code >= 0xd800 && code <= 0xdbff;
}

/** Keeps the last `limit` UTF-16 code units without starting on half of a surrogate pair. */
export function clipTail(text: string, limit: number): string {
	if (text.length <= limit) {return text;}
	let start = text.length - limit;
	if (isLowSurrogate(text.charCodeAt(start))) {start += 1;}
	return text.slice(start);
}

/**
 * Joins the top of a file and the text just before the cursor when the whole prefix does not fit.
 * `head` is the start of the file and `tail` at least the last `limit` units of a prefix longer than `limit`,
 * so the kept top and the kept tail never overlap.
 * Both are cut at line boundaries so the model sees whole lines (imports and class headers first,
 * then the code around the cursor), like Copilot and Continue keep file-level context.
 */
export function joinHeadAndTail(head: string, tail: string, limit = PREFIX_LIMIT, headLimit = PREFIX_HEAD_LIMIT): string {
	const headEnd = headLimit < limit ? head.slice(0, headLimit).lastIndexOf('\n') : -1;
	if (headEnd < 0) {return clipTail(tail, limit);}
	const top = head.slice(0, headEnd + 1);
	const near = clipTail(tail, limit - top.length);
	const lineStart = near.indexOf('\n');
	// Drop the partial first line; keep it only when the tail is a single line (cursor line).
	return top + (lineStart >= 0 ? near.slice(lineStart + 1) : near);
}

/** Whole prefix when it fits, otherwise the top of the file plus the text just before the cursor. */
export function clipPrefix(text: string, limit = PREFIX_LIMIT, headLimit = PREFIX_HEAD_LIMIT): string {
	if (text.length <= limit) {return text;}
	if (headLimit >= limit) {return clipTail(text, limit);}
	return joinHeadAndTail(text.slice(0, headLimit), text.slice(-limit - 1), limit, headLimit);
}

/** Keeps the first `limit` UTF-16 code units without ending on half of a surrogate pair. */
export function clipSuffix(text: string, limit = SUFFIX_LIMIT): string {
	if (text.length <= limit) {return text;}
	let end = limit;
	if (isHighSurrogate(text.charCodeAt(end - 1))) {end -= 1;}
	return text.slice(0, end);
}

/** Same rule as the web editor: suggest only when the rest of the line is whitespace or closing brackets. */
export function isSuggestibleLineSuffix(lineSuffix: string): boolean {
	return /^[\s)\]}]*$/.test(lineSuffix);
}

/** Next 00:00 in Asia/Taipei (UTC+8, no DST). */
export function nextTaipeiMidnight(now: number): number {
	const taipeiNow = now + TAIPEI_OFFSET_MS;
	const dayMs = 24 * 60 * 60 * 1000;
	return Math.floor(taipeiNow / dayMs) * dayMs + dayMs - TAIPEI_OFFSET_MS;
}

export type AcademyErrorAction =
	| { kind: 'sign-out' }
	| { kind: 'not-allowed' }
	| { kind: 'unsupported-client' }
	| { kind: 'pause'; until: number }
	| { kind: 'quota'; until: number }
	| { kind: 'skip' };

export interface AcademyErrorInfo {
	status: number;
	code?: string;
	resetAt?: string;
	retryAfter?: string | null;
}

function parseRetryAfter(value: string | null | undefined, now: number): number | undefined {
	if (!value) {return undefined;}
	const trimmed = value.trim();
	if (/^\d+$/.test(trimmed)) {return now + Number(trimmed) * 1000;}
	const date = Date.parse(trimmed);
	return Number.isFinite(date) ? date : undefined;
}

function clampUntil(until: number | undefined, now: number, fallback: number, max: number): number {
	if (until === undefined || !Number.isFinite(until) || until <= now) {return fallback;}
	return Math.min(until, now + max);
}

/** Maps a platform error to what the extension should do next (interface v0.1). */
export function classifyAcademyError(info: AcademyErrorInfo, now: number): AcademyErrorAction {
	switch (info.status) {
		case 401:
			return { kind: 'sign-out' };
		case 403:
			return info.code === 'PYTHON_SUGGEST_NOT_ALLOWED' ? { kind: 'not-allowed' } : { kind: 'skip' };
		case 426:
			return { kind: 'unsupported-client' };
		case 429: {
			if (info.code === 'PYTHON_SUGGEST_BUDGET' || info.code === 'PYTHON_SUGGEST_DAILY_LIMIT') {
				const reset = info.resetAt ? Date.parse(info.resetAt) : undefined;
				return { kind: 'quota', until: clampUntil(reset, now, nextTaipeiMidnight(now), MAX_QUOTA_PAUSE_MS) };
			}
			const retry = parseRetryAfter(info.retryAfter, now);
			return { kind: 'pause', until: clampUntil(retry, now, now + DEFAULT_RATE_LIMIT_PAUSE_MS, MAX_RATE_LIMIT_PAUSE_MS) };
		}
		default:
			return { kind: 'skip' };
	}
}
