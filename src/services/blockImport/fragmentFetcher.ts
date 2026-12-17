/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { FragmentError, MAX_FRAGMENT_BYTES } from './fragmentProtocol';

export const MAX_FRAGMENT_URL_LENGTH = 2048;
export const FRAGMENT_FETCH_TIMEOUT_MS = 10_000;
export const MAX_FRAGMENT_REDIRECTS = 3;
const ACCEPTED_CONTENT_TYPES = new Set(['application/json', 'text/plain']);

export interface FetchedFragment {
	text: string;
	/** Host name of the final URL; shown in the confirmation as the source. */
	host: string;
}

/**
 * Checks the `src` of an import link (contract §2): https only, no user info, default port, no
 * fragment, at most 2,048 characters. Throws FRAGMENT_BAD_LINK.
 */
export function parseFragmentUrl(src: string | null | undefined): URL {
	if (typeof src !== 'string' || src.length === 0 || src.length > MAX_FRAGMENT_URL_LENGTH || src.includes('#')) {
		throw new FragmentError('FRAGMENT_BAD_LINK');
	}
	let url: URL;
	try {
		url = new URL(src);
	} catch {
		throw new FragmentError('FRAGMENT_BAD_LINK');
	}
	if (url.protocol !== 'https:' || url.username || url.password || url.port !== '' || url.hash || !url.hostname) {
		throw new FragmentError('FRAGMENT_BAD_LINK');
	}
	return url;
}

/** Reads `src` from an import link query; other parameters are ignored. */
export function readImportSource(query: string): string | null {
	return new URLSearchParams(query).get('src');
}

async function readCapped(response: Response, abort: () => void): Promise<string> {
	const declared = Number(response.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > MAX_FRAGMENT_BYTES) {
		abort();
		throw new FragmentError('FRAGMENT_TOO_LARGE');
	}
	if (!response.body) {
		return '';
	}
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) {
			break;
		}
		total += value.byteLength;
		if (total > MAX_FRAGMENT_BYTES) {
			abort();
			await reader.cancel().catch(() => undefined);
			throw new FragmentError('FRAGMENT_TOO_LARGE');
		}
		chunks.push(value);
	}
	return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks.map(chunk => Buffer.from(chunk))));
}

/**
 * Downloads a fragment (contract §2): GET without credentials, `Accept: application/json`, 10 s
 * timeout, up to three redirects that stay on the same host, `application/json` or `text/plain`,
 * stop as soon as the body passes 256 KiB.
 */
export async function fetchFragment(
	src: string,
	fetchImpl: typeof fetch,
	timeoutMs = FRAGMENT_FETCH_TIMEOUT_MS
): Promise<FetchedFragment> {
	let url = parseFragmentUrl(src);
	const originalHost = url.hostname;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		for (let redirects = 0; ; redirects++) {
			let response: Response;
			try {
				response = await fetchImpl(url.toString(), {
					method: 'GET',
					redirect: 'manual',
					credentials: 'omit',
					headers: { Accept: 'application/json' },
					signal: controller.signal,
				});
			} catch {
				throw new FragmentError('FRAGMENT_FETCH_FAILED', controller.signal.aborted ? 'timeout' : 'network');
			}
			if (response.status >= 300 && response.status < 400) {
				const location = response.headers.get('location');
				if (!location || redirects >= MAX_FRAGMENT_REDIRECTS) {
					throw new FragmentError('FRAGMENT_FETCH_FAILED', 'redirect');
				}
				let next: URL;
				try {
					next = parseFragmentUrl(new URL(location, url).toString());
				} catch {
					throw new FragmentError('FRAGMENT_FETCH_FAILED', 'redirect');
				}
				if (next.hostname !== originalHost) {
					throw new FragmentError('FRAGMENT_FETCH_FAILED', 'cross-host redirect');
				}
				url = next;
				continue;
			}
			if (!response.ok) {
				throw new FragmentError('FRAGMENT_FETCH_FAILED', `status ${response.status}`);
			}
			const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
			if (!ACCEPTED_CONTENT_TYPES.has(contentType)) {
				throw new FragmentError('FRAGMENT_FETCH_FAILED', 'content-type');
			}
			let text: string;
			try {
				text = await readCapped(response, () => controller.abort());
			} catch (error) {
				if (error instanceof FragmentError) {
					throw error;
				}
				throw new FragmentError('FRAGMENT_FETCH_FAILED', controller.signal.aborted ? 'timeout' : 'body');
			}
			return { text, host: url.hostname };
		}
	} finally {
		clearTimeout(timer);
	}
}
