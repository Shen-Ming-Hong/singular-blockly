/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { AcademyAiClient } from './academyAiClient';
import {
	ACADEMY_REDIRECT_PATH,
	PENDING_SIGN_IN_TTL_MS,
	buildConnectUrl,
	buildRedirectUri,
	createPkcePair,
	createState,
	safeEqual,
} from './academyAiProtocol';

export const ACADEMY_SESSION_SECRET_KEY = 'singular-blockly.academyAi.session';

export interface AcademySecretStorage {
	get(key: string): Thenable<string | undefined>;
	store(key: string, value: string): Thenable<void>;
	delete(key: string): Thenable<void>;
}

export interface AcademySession {
	token: string;
	expiresAt: number;
	displayName: string;
}

interface PendingSignIn {
	state: string;
	codeVerifier: string;
	redirectUri: string;
	createdAt: number;
}

export type StartSignInResult = { ok: true; url: string } | { ok: false; reason: 'unsupported-editor' };

export type CompleteSignInResult =
	| { ok: true; session: AcademySession }
	| { ok: false; reason: 'ignored' | 'link-expired' | 'exchange-failed' };

/** Callback query parameters the extension accepts; anything else is rejected. */
export interface AcademyCallback {
	path: string;
	query: string;
}

export class AcademyAiAuth {
	private pending?: PendingSignIn;

	constructor(
		private readonly storage: AcademySecretStorage,
		private readonly client: AcademyAiClient,
		private readonly origin: string,
		private readonly now: () => number = Date.now
	) {}

	/** Prepares a PKCE sign-in and returns the browser URL. Replaces any earlier pending sign-in. */
	startSignIn(uriScheme: string): StartSignInResult {
		const redirectUri = buildRedirectUri(uriScheme);
		if (!redirectUri) {return { ok: false, reason: 'unsupported-editor' };}
		const pkce = createPkcePair();
		const state = createState();
		this.pending = { state, codeVerifier: pkce.codeVerifier, redirectUri, createdAt: this.now() };
		return { ok: true, url: buildConnectUrl(this.origin, state, pkce.codeChallenge, redirectUri) };
	}

	hasPendingSignIn(): boolean {
		return this.pending !== undefined && this.now() - this.pending.createdAt <= PENDING_SIGN_IN_TTL_MS;
	}

	async completeSignIn(callback: AcademyCallback): Promise<CompleteSignInResult> {
		if (callback.path !== ACADEMY_REDIRECT_PATH) {return { ok: false, reason: 'ignored' };}
		const params = new URLSearchParams(callback.query);
		const code = params.get('code') ?? '';
		const state = params.get('state') ?? '';
		const pending = this.pending;
		// One-time: any callback consumes the pending sign-in, matching or not.
		this.pending = undefined;
		if (
			!pending ||
			this.now() - pending.createdAt > PENDING_SIGN_IN_TTL_MS ||
			!state ||
			!safeEqual(state, pending.state) ||
			!code ||
			code.length > 2048
		) {
			return { ok: false, reason: 'link-expired' };
		}
		try {
			const result = await this.client.exchangeToken(code, pending.codeVerifier, pending.redirectUri);
			if (result.expiresAt <= this.now()) {return { ok: false, reason: 'exchange-failed' };}
			const session: AcademySession = { token: result.token, expiresAt: result.expiresAt, displayName: result.displayName };
			await this.storage.store(ACADEMY_SESSION_SECRET_KEY, JSON.stringify(session));
			return { ok: true, session };
		} catch {
			return { ok: false, reason: 'exchange-failed' };
		}
	}

	/** Returns the stored session, deleting it when it is malformed or expired. */
	async getSession(): Promise<AcademySession | undefined> {
		const raw = await this.storage.get(ACADEMY_SESSION_SECRET_KEY);
		if (!raw) {return undefined;}
		let parsed: Partial<AcademySession> | undefined;
		try {
			parsed = JSON.parse(raw) as Partial<AcademySession>;
		} catch {
			parsed = undefined;
		}
		if (
			!parsed ||
			typeof parsed.token !== 'string' ||
			parsed.token.length === 0 ||
			typeof parsed.expiresAt !== 'number' ||
			parsed.expiresAt <= this.now()
		) {
			await this.storage.delete(ACADEMY_SESSION_SECRET_KEY);
			return undefined;
		}
		return { token: parsed.token, expiresAt: parsed.expiresAt, displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '' };
	}

	async clearSession(): Promise<void> {
		await this.storage.delete(ACADEMY_SESSION_SECRET_KEY);
	}

	/** Deletes the local session first, then asks the platform to revoke the token. */
	async signOut(): Promise<void> {
		const session = await this.getSession();
		await this.clearSession();
		if (session) {await this.client.revoke(session.token);}
	}
}
