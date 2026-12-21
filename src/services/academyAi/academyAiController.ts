/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as vscode from 'vscode';
import { log } from '../logging';
import { AcademyAiAuth, type AcademySession } from './academyAiAuth';
import { AcademyAiClient, AcademyAiError } from './academyAiClient';
import { AcademyAiInlineProvider } from './academyAiInlineProvider';
import { AcademyAiConnectionWarmer } from './academyAiWarmer';
import {
	ACADEMY_ORIGIN,
	ACADEMY_REDIRECT_PATH,
	PENDING_SIGN_IN_TTL_MS,
	classifyAcademyError,
	type AcademySuggestOptions,
	type AcademySuggestReply,
} from './academyAiProtocol';

export const ACADEMY_AI_SETTING_SECTION = 'singularBlockly.academyAi';
export const ACADEMY_AI_ENABLED_SETTING = `${ACADEMY_AI_SETTING_SECTION}.enabled`;
export const ACADEMY_AI_COMMANDS = {
	signIn: 'singular-blockly.academyAi.signIn',
	signOut: 'singular-blockly.academyAi.signOut',
	showMenu: 'singular-blockly.academyAi.showMenu',
} as const;
export const ACADEMY_AI_EXTENSION_ID = 'Singular-Ray.singular-blockly';
export const ACADEMY_AI_PRIVACY_URL = 'https://github.com/Shen-Ming-Hong/singular-blockly/blob/master/PRIVACY.md';
export const ACADEMY_AI_SELECTOR: vscode.DocumentSelector = [
	{ language: 'python', scheme: 'file' },
	{ language: 'python', scheme: 'untitled' },
];

export type AcademyAiStatus =
	| 'off'
	| 'signed-out'
	| 'signing-in'
	| 'connected'
	| 'quota'
	| 'snoozed'
	| 'paused'
	| 'offline'
	| 'not-allowed'
	| 'unsupported';

/** The spinner appears only when a request takes longer than this, so typing does not make it flicker. */
export const ACADEMY_AI_BUSY_DELAY_MS = 300;
export const ACADEMY_AI_SNOOZE_MS = 15 * 60 * 1000;

export interface AcademyAiLocalizer {
	getLocalizedMessage(key: string, fallback?: string, ...args: unknown[]): Promise<string>;
}

export interface AcademyAiControllerOptions {
	vscodeApi?: typeof vscode;
	secrets: vscode.SecretStorage;
	localizer: AcademyAiLocalizer;
	clientVersion: string;
	fetchImpl?: typeof fetch;
	origin?: string;
	now?: () => number;
	/**
	 * Registers the `/academy-auth` route with the extension's shared URI router. Without it (tests),
	 * the controller registers its own URI handler.
	 */
	registerUriRoute?: (path: string, handler: (uri: vscode.Uri) => Promise<void>) => vscode.Disposable;
}

/**
 * Returns the platform origin. Only non-production extension modes (tests, F5) may point at a mock
 * through SINGULAR_ACADEMY_ORIGIN; installed copies always use the fixed production origin.
 */
export function resolveAcademyOrigin(mode: vscode.ExtensionMode, env: NodeJS.ProcessEnv = process.env): string {
	const override = env.SINGULAR_ACADEMY_ORIGIN;
	if (mode === vscode.ExtensionMode.Production || !override) {return ACADEMY_ORIGIN;}
	try {
		const url = new URL(override);
		const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
		if ((url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) && url.pathname === '/' && !url.search && !url.hash) {
			return url.origin;
		}
	} catch {
		// fall through to production
	}
	return ACADEMY_ORIGIN;
}

/** Owns the setting, sign-in, status bar and Python provider. Does nothing while the setting is off. */
export class AcademyAiController implements vscode.Disposable {
	private readonly vscodeApi: typeof vscode;
	private readonly localizer: AcademyAiLocalizer;
	private readonly now: () => number;
	readonly client: AcademyAiClient;
	readonly auth: AcademyAiAuth;
	private readonly disposables: vscode.Disposable[] = [];
	private statusBarItem?: vscode.StatusBarItem;
	private provider?: AcademyAiInlineProvider;
	private providerRegistration?: vscode.Disposable;
	private warmer?: AcademyAiConnectionWarmer;
	private session?: AcademySession;
	private blocked?: 'not-allowed' | 'unsupported';
	private pausedUntil = 0;
	private quotaUntil = 0;
	private snoozedUntil = 0;
	private signingInUntil = 0;
	private offline = false;
	private busy = false;
	private pendingRequests = 0;
	private statusTimer?: ReturnType<typeof setTimeout>;
	private renderSequence = 0;
	private statusTooltip?: string;
	private sessionExpiredNotified = false;
	private refreshChain: Promise<void> = Promise.resolve();
	private readonly registerUriRoute?: AcademyAiControllerOptions['registerUriRoute'];

	constructor(options: AcademyAiControllerOptions) {
		this.vscodeApi = options.vscodeApi ?? vscode;
		this.localizer = options.localizer;
		this.now = options.now ?? Date.now;
		this.registerUriRoute = options.registerUriRoute;
		const origin = options.origin ?? ACADEMY_ORIGIN;
		this.client = new AcademyAiClient(origin, options.clientVersion, options.fetchImpl, this.now);
		this.auth = new AcademyAiAuth(options.secrets, this.client, origin, this.now);
	}

	/** Registers commands and the `/academy-auth` route, then applies the current setting. */
	start(): Promise<void> {
		const api = this.vscodeApi;
		this.disposables.push(
			api.commands.registerCommand(ACADEMY_AI_COMMANDS.signIn, () => this.signIn()),
			api.commands.registerCommand(ACADEMY_AI_COMMANDS.signOut, () => this.signOut()),
			api.commands.registerCommand(ACADEMY_AI_COMMANDS.showMenu, () => this.showMenu()),
			this.registerUriRoute
				? this.registerUriRoute(ACADEMY_REDIRECT_PATH, uri => this.handleUri(uri))
				: api.window.registerUriHandler({ handleUri: uri => this.handleUri(uri) }),
			api.workspace.onDidChangeConfiguration(event => {
				if (event.affectsConfiguration(ACADEMY_AI_ENABLED_SETTING)) {void this.refresh();}
			}),
			api.window.onDidChangeActiveTextEditor(() => {
				this.updateVisibility();
				this.warmIfPython();
			}),
			api.window.onDidChangeWindowState(state => {
				if (state.focused) {this.warmIfPython();}
			}),
			api.workspace.onDidChangeTextDocument(event => {
				if (event.contentChanges.length > 0 && event.document === api.window.activeTextEditor?.document && this.isPythonEditorActive()) {
					this.warmer?.onEdit();
				}
			})
		);
		return this.refresh();
	}

	isEnabled(): boolean {
		return this.vscodeApi.workspace.getConfiguration(ACADEMY_AI_SETTING_SECTION).get<boolean>('enabled', false) === true;
	}

	getStatus(): AcademyAiStatus {
		if (!this.isEnabled()) {return 'off';}
		const now = this.now();
		if (!this.session) {return this.signingInUntil > now ? 'signing-in' : 'signed-out';}
		if (this.blocked) {return this.blocked;}
		if (this.quotaUntil > now) {return 'quota';}
		if (this.snoozedUntil > now) {return 'snoozed';}
		if (this.pausedUntil > now) {return 'paused';}
		if (this.offline) {return 'offline';}
		return 'connected';
	}

	/** True while a suggestion request has been waiting longer than the busy delay. */
	isBusy(): boolean {
		return this.busy;
	}

	hasProvider(): boolean {
		return this.providerRegistration !== undefined;
	}

	hasStatusBarItem(): boolean {
		return this.statusBarItem !== undefined;
	}

	/** The item belongs to Python files only (VS Code UX: right-side items follow the active file). */
	private isPythonEditorActive(): boolean {
		const document = this.vscodeApi.window.activeTextEditor?.document;
		return document !== undefined && this.vscodeApi.languages.match(ACADEMY_AI_SELECTOR, document) > 0;
	}

	/** Opens the connection ahead of the first suggestion when a Python editor gets focus. */
	private warmIfPython(): void {
		if (this.isPythonEditorActive()) {this.warmer?.onEditorActivated();}
	}

	private updateVisibility(): void {
		const item = this.statusBarItem;
		if (!item) {return;}
		if (this.isPythonEditorActive()) {item.show();}
		else {item.hide();}
	}

	/** Serialized so rapid setting changes cannot register the provider twice. */
	refresh(): Promise<void> {
		this.refreshChain = this.refreshChain.then(() => this.applyState()).catch(error => {
			log('[academy-ai] refresh failed', 'warn', { name: error instanceof Error ? error.name : 'unknown' });
		});
		return this.refreshChain;
	}

	private async applyState(): Promise<void> {
		if (!this.isEnabled()) {
			this.teardown();
			return;
		}
		this.session = await this.auth.getSession();
		if (this.session && !this.blocked) {this.registerProvider();}
		else {this.unregisterProvider();}
		await this.renderStatus();
	}

	private teardown(): void {
		this.unregisterProvider();
		this.statusBarItem?.dispose();
		this.statusBarItem = undefined;
		this.session = undefined;
		this.blocked = undefined;
		this.signingInUntil = 0;
		this.resetTransientState();
	}

	/** Clears pauses, quota, snooze and connection trouble; used on sign-in, sign-out and turn-off. */
	private resetTransientState(): void {
		this.clearStatusTimer();
		this.pausedUntil = 0;
		this.quotaUntil = 0;
		this.snoozedUntil = 0;
		this.offline = false;
	}

	private registerProvider(): void {
		if (this.providerRegistration) {return;}
		const provider = new AcademyAiInlineProvider({
			getTokenIfAllowed: () => Promise.resolve(this.getTokenIfAllowed()),
			suggest: (token, prefix, suffix, signal, options) => this.suggestWithStatus(token, prefix, suffix, signal, options),
			reportError: error => void this.handleSuggestError(error),
		});
		this.provider = provider;
		this.providerRegistration = this.vscodeApi.languages.registerInlineCompletionItemProvider(ACADEMY_AI_SELECTOR, provider);
		this.warmer = new AcademyAiConnectionWarmer({
			isActive: () =>
				this.providerRegistration !== undefined &&
				this.vscodeApi.window.state.focused &&
				this.isPythonEditorActive() &&
				this.getTokenIfAllowed() !== undefined,
			idleMs: () => this.client.idleMs(),
			warm: () => this.client.warm(),
		});
		this.warmIfPython();
	}

	private unregisterProvider(): void {
		this.warmer?.dispose();
		this.warmer = undefined;
		this.providerRegistration?.dispose();
		this.providerRegistration = undefined;
		this.provider?.dispose();
		this.provider = undefined;
	}

	getTokenIfAllowed(): string | undefined {
		if (!this.isEnabled() || !this.session || this.blocked) {return undefined;}
		const now = this.now();
		if (this.session.expiresAt <= now) {
			void this.expireSession();
			return undefined;
		}
		if (now < this.pausedUntil || now < this.quotaUntil || now < this.snoozedUntil) {return undefined;}
		return this.session.token;
	}

	/** Wraps a request so the status bar can show a delayed spinner and recover from connection trouble. */
	private async suggestWithStatus(
		token: string,
		prefix: string,
		suffix: string,
		signal: AbortSignal,
		options: AcademySuggestOptions = {}
	): Promise<AcademySuggestReply> {
		// A background prefetch nobody is waiting for never shows the busy spinner.
		if (options.prefetch) {return this.client.suggestWithTiming(token, prefix, suffix, signal, options);}
		this.pendingRequests += 1;
		const busyTimer = setTimeout(() => {
			if (this.pendingRequests > 0 && !this.busy) {
				this.busy = true;
				void this.renderStatus();
			}
		}, ACADEMY_AI_BUSY_DELAY_MS);
		let changed = false;
		try {
			const reply = await this.client.suggestWithTiming(token, prefix, suffix, signal, options);
			if (this.offline) {
				this.offline = false;
				changed = true;
			}
			return reply;
		} finally {
			clearTimeout(busyTimer);
			this.pendingRequests -= 1;
			if (this.pendingRequests === 0 && this.busy) {
				this.busy = false;
				changed = true;
			}
			if (changed) {void this.renderStatus();}
		}
	}

	async handleSuggestError(error: unknown): Promise<void> {
		if (!(error instanceof AcademyAiError)) {
			log('[academy-ai] suggestion failed', 'debug', { name: error instanceof Error ? error.name : 'unknown' });
			return;
		}
		const { status, code } = error.info;
		log('[academy-ai] suggestion request failed', 'debug', { status, code });
		const action = classifyAcademyError(error.info, this.now());
		// Any real answer from the platform means it is reachable again.
		const unreachable = status === 0 || status >= 500;
		if (!unreachable) {this.offline = false;}
		switch (action.kind) {
			case 'sign-out':
				await this.expireSession();
				return;
			case 'not-allowed':
				this.blocked = 'not-allowed';
				this.unregisterProvider();
				await this.renderStatus();
				return;
			case 'unsupported-client':
				this.blocked = 'unsupported';
				this.unregisterProvider();
				await this.renderStatus();
				void this.vscodeApi.window.showWarningMessage(
					await this.text('ACADEMY_AI_UPDATE_REQUIRED', 'Please update Singular Blockly to keep using Python suggestions.')
				);
				return;
			case 'pause':
				this.pausedUntil = Math.max(this.pausedUntil, action.until);
				this.scheduleStatusTimer();
				await this.renderStatus();
				return;
			case 'quota': {
				const firstTime = this.quotaUntil <= this.now();
				this.quotaUntil = Math.max(this.quotaUntil, action.until);
				this.scheduleStatusTimer();
				await this.renderStatus();
				if (firstTime) {
					void this.vscodeApi.window.showInformationMessage(
						await this.text('ACADEMY_AI_TOOLTIP_QUOTA', 'Your suggestion limit is used up. Suggestions resume at {0}.', this.formatTime(this.quotaUntil))
					);
				}
				return;
			}
			default:
				// Network failures and server errors: keep trying, but say so instead of showing "connected".
				if (unreachable) {this.offline = true;}
				await this.renderStatus();
				return;
		}
	}

	private async expireSession(): Promise<void> {
		await this.auth.clearSession();
		this.session = undefined;
		this.unregisterProvider();
		await this.renderStatus();
		if (this.sessionExpiredNotified) {return;}
		this.sessionExpiredNotified = true;
		const signIn = await this.text('ACADEMY_AI_SIGN_IN', 'Sign in');
		const choice = await this.vscodeApi.window.showInformationMessage(
			await this.text('ACADEMY_AI_SESSION_EXPIRED', 'Your Singular Academy sign-in has expired. Please sign in again.'),
			signIn
		);
		if (choice === signIn) {await this.signIn();}
	}

	/** Re-renders when the earliest pause, quota, snooze or pending sign-in ends. */
	private scheduleStatusTimer(): void {
		this.clearStatusTimer();
		const now = this.now();
		const next = [this.pausedUntil, this.quotaUntil, this.snoozedUntil, this.signingInUntil]
			.filter(time => time > now)
			.reduce((earliest, time) => Math.min(earliest, time), Infinity);
		if (next === Infinity) {return;}
		const delay = Math.min(next - now, 2 ** 31 - 1);
		this.statusTimer = setTimeout(() => {
			this.statusTimer = undefined;
			this.scheduleStatusTimer();
			void this.renderStatus();
		}, delay);
	}

	private clearStatusTimer(): void {
		if (this.statusTimer) {clearTimeout(this.statusTimer);}
		this.statusTimer = undefined;
	}

	private text(key: string, fallback: string, ...args: unknown[]): Promise<string> {
		return this.localizer.getLocalizedMessage(key, fallback, ...args);
	}

	private formatTime(time: number): string {
		try {
			return new Date(time).toLocaleString(this.vscodeApi.env.language || undefined, {
				month: 'numeric',
				day: 'numeric',
				hour: '2-digit',
				minute: '2-digit',
			});
		} catch {
			return new Date(time).toISOString();
		}
	}

	/** Hours and minutes when the time is within a day, otherwise the full date and time. */
	private formatShortTime(time: number): string {
		if (time - this.now() >= 24 * 60 * 60 * 1000) {return this.formatTime(time);}
		try {
			return new Date(time).toLocaleTimeString(this.vscodeApi.env.language || undefined, { hour: '2-digit', minute: '2-digit' });
		} catch {
			return new Date(time).toISOString().slice(11, 16);
		}
	}

	/**
	 * One short item next to the language indicator, shown only for Python editors. The label stays
	 * "Singular AI" and the icon carries the state (VS Code Status Bar guidelines; WCAG 1.4.1, so the
	 * state never depends on colour). Only "update needed" uses the warning background, because only
	 * that state needs the student to act.
	 */
	private async renderStatus(): Promise<void> {
		const renderId = ++this.renderSequence;
		const status = this.getStatus();
		if (status === 'off') {
			this.statusBarItem?.dispose();
			this.statusBarItem = undefined;
			this.statusTooltip = undefined;
			return;
		}
		const name = await this.text('ACADEMY_AI_STATUS_NAME', 'Singular AI');
		let icon = 'sparkle';
		let label = name;
		let tooltip: string;
		let warning = false;
		let command: string | vscode.Command = ACADEMY_AI_COMMANDS.showMenu;
		switch (status) {
			case 'signed-out':
				label = await this.text('ACADEMY_AI_STATUS_SIGNED_OUT', 'Sign in to Singular AI');
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_SIGNED_OUT', 'Sign in to Singular Academy to get Python suggestions. Click to sign in.');
				command = ACADEMY_AI_COMMANDS.signIn;
				break;
			case 'signing-in':
				icon = 'loading~spin';
				label = await this.text('ACADEMY_AI_STATUS_SIGNING_IN', 'Signing in…');
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_SIGNING_IN', 'Finish signing in in your browser. Click to open the sign-in page again.');
				command = ACADEMY_AI_COMMANDS.signIn;
				break;
			case 'quota':
				icon = 'clock';
				label = `${name} ${this.formatShortTime(this.quotaUntil)}`;
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_QUOTA', 'Your suggestion limit is used up. Suggestions resume at {0}.', this.formatTime(this.quotaUntil));
				break;
			case 'snoozed':
				icon = 'debug-pause';
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_SNOOZED', 'Suggestions are paused until {0}.', this.formatShortTime(this.snoozedUntil));
				break;
			case 'paused':
				icon = 'clock';
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_PAUSED', 'Too many requests. Suggestions resume at {0}.', this.formatShortTime(this.pausedUntil));
				break;
			case 'offline':
				icon = this.busy ? 'loading~spin' : 'warning';
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_OFFLINE', 'Cannot reach Singular Academy right now. Suggestions will retry automatically.');
				break;
			case 'not-allowed':
				icon = 'circle-slash';
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_NOT_ALLOWED', 'Python suggestions are not available for your Singular Academy account.');
				break;
			case 'unsupported':
				icon = 'warning';
				label = await this.text('ACADEMY_AI_STATUS_UNSUPPORTED', 'Singular AI: Update needed');
				tooltip = await this.text('ACADEMY_AI_UPDATE_REQUIRED', 'Please update Singular Blockly to keep using Python suggestions.');
				warning = true;
				command = { title: label, command: 'extension.open', arguments: [ACADEMY_AI_EXTENSION_ID] };
				break;
			default: {
				if (this.busy) {icon = 'loading~spin';}
				const displayName = this.session?.displayName;
				tooltip = displayName
					? await this.text('ACADEMY_AI_TOOLTIP_CONNECTED', 'Python suggestions from Singular Academy. Signed in as {0}.', displayName)
					: await this.text('ACADEMY_AI_TOOLTIP_CONNECTED_ANONYMOUS', 'Python suggestions from Singular Academy.');
			}
		}
		// A newer render started while this one waited for translations; let it win.
		if (renderId !== this.renderSequence || this.getStatus() === 'off') {return;}
		if (!this.statusBarItem) {
			this.statusBarItem = this.vscodeApi.window.createStatusBarItem('singular-blockly.academyAi', this.vscodeApi.StatusBarAlignment.Right, 100);
			this.statusBarItem.name = name;
		}
		const item = this.statusBarItem;
		item.text = `$(${icon}) ${label}`;
		item.tooltip = tooltip;
		item.accessibilityInformation = { label: label === name ? `${name}. ${tooltip}` : `${label}. ${tooltip}`, role: 'button' };
		item.backgroundColor = warning ? new this.vscodeApi.ThemeColor('statusBarItem.warningBackground') : undefined;
		item.command = command;
		this.statusTooltip = tooltip;
		this.updateVisibility();
	}

	async signIn(): Promise<void> {
		const api = this.vscodeApi;
		if (!this.isEnabled()) {
			await api.commands.executeCommand('workbench.action.openSettings', ACADEMY_AI_ENABLED_SETTING);
			return;
		}
		const result = this.auth.startSignIn(api.env.uriScheme);
		if (!result.ok) {
			void api.window.showErrorMessage(
				await this.text('ACADEMY_AI_UNSUPPORTED_EDITOR', 'Singular Academy sign-in works only in VS Code, VS Code Insiders, and VSCodium.')
			);
			return;
		}
		const opened = await api.env.openExternal(api.Uri.parse(result.url));
		if (!opened) {return;}
		this.signingInUntil = this.now() + PENDING_SIGN_IN_TTL_MS;
		this.scheduleStatusTimer();
		await this.renderStatus();
	}

	async handleUri(uri: vscode.Uri): Promise<void> {
		if (uri.path !== ACADEMY_REDIRECT_PATH || !this.isEnabled()) {return;}
		const api = this.vscodeApi;
		const result = await this.auth.completeSignIn({ path: uri.path, query: uri.query });
		if (result.ok || result.reason !== 'ignored') {
			this.signingInUntil = 0;
			if (!result.ok) {await this.renderStatus();}
		}
		if (!result.ok) {
			if (result.reason === 'link-expired') {
				void api.window.showWarningMessage(
					await this.text('ACADEMY_AI_SIGN_IN_LINK_EXPIRED', 'This sign-in link has expired. Please sign in again.')
				);
			} else if (result.reason === 'exchange-failed') {
				void api.window.showErrorMessage(
					await this.text('ACADEMY_AI_SIGN_IN_FAILED', 'Could not sign in to Singular Academy. Please try again.')
				);
			}
			log('[academy-ai] sign-in did not complete', 'info', { reason: result.reason });
			return;
		}
		this.blocked = undefined;
		this.resetTransientState();
		this.sessionExpiredNotified = false;
		await this.refresh();
		log('[academy-ai] signed in', 'info');
		const name = result.session.displayName;
		void api.window.showInformationMessage(
			name
				? await this.text('ACADEMY_AI_SIGNED_IN', 'Connected to Singular Academy as {0}.', name)
				: await this.text('ACADEMY_AI_SIGNED_IN_ANONYMOUS', 'Connected to Singular Academy.')
		);
	}

	async signOut(): Promise<void> {
		this.unregisterProvider();
		await this.auth.signOut();
		this.session = undefined;
		this.blocked = undefined;
		this.signingInUntil = 0;
		this.resetTransientState();
		await this.refresh();
		log('[academy-ai] signed out', 'info');
		void this.vscodeApi.window.showInformationMessage(await this.text('ACADEMY_AI_SIGNED_OUT', 'Signed out of Singular Academy.'));
	}

	async showMenu(): Promise<void> {
		const api = this.vscodeApi;
		if (!this.isEnabled()) {
			await api.commands.executeCommand('workbench.action.openSettings', ACADEMY_AI_ENABLED_SETTING);
			return;
		}
		if (!this.session) {
			await this.signIn();
			return;
		}
		type Item = vscode.QuickPickItem & { action: 'snooze' | 'resume' | 'sign-out' | 'turn-off' | 'privacy' };
		const snoozed = this.snoozedUntil > this.now();
		const items: Item[] = [
			snoozed
				? { label: `$(debug-start) ${await this.text('ACADEMY_AI_MENU_RESUME', 'Resume suggestions')}`, action: 'resume' }
				: { label: `$(debug-pause) ${await this.text('ACADEMY_AI_MENU_SNOOZE', 'Pause suggestions for 15 minutes')}`, action: 'snooze' },
			{ label: `$(sign-out) ${await this.text('ACADEMY_AI_MENU_SIGN_OUT', 'Sign out')}`, action: 'sign-out' },
			{ label: `$(circle-slash) ${await this.text('ACADEMY_AI_MENU_TURN_OFF', 'Turn off Python suggestions')}`, action: 'turn-off' },
			{ label: `$(shield) ${await this.text('ACADEMY_AI_MENU_PRIVACY', 'What is sent (privacy)')}`, action: 'privacy' },
		];
		const choice = await api.window.showQuickPick(items, {
			title: this.statusTooltip ?? (await this.text('ACADEMY_AI_STATUS_NAME', 'Singular AI')),
			placeHolder: await this.text('ACADEMY_AI_MENU_PLACEHOLDER', 'Singular AI'),
		});
		if (!choice) {return;}
		if (choice.action === 'snooze' || choice.action === 'resume') {
			this.snoozedUntil = choice.action === 'snooze' ? this.now() + ACADEMY_AI_SNOOZE_MS : 0;
			this.scheduleStatusTimer();
			await this.renderStatus();
		} else if (choice.action === 'sign-out') {await this.signOut();}
		else if (choice.action === 'turn-off') {
			await api.workspace.getConfiguration(ACADEMY_AI_SETTING_SECTION).update('enabled', false, api.ConfigurationTarget.Global);
		} else {
			await api.env.openExternal(api.Uri.parse(ACADEMY_AI_PRIVACY_URL));
		}
	}

	dispose(): void {
		this.teardown();
		for (const disposable of this.disposables.splice(0)) {disposable.dispose();}
	}
}
