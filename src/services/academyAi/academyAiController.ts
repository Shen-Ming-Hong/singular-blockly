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
import { ACADEMY_ORIGIN, ACADEMY_REDIRECT_PATH, classifyAcademyError } from './academyAiProtocol';

export const ACADEMY_AI_SETTING_SECTION = 'singularBlockly.academyAi';
export const ACADEMY_AI_ENABLED_SETTING = `${ACADEMY_AI_SETTING_SECTION}.enabled`;
export const ACADEMY_AI_COMMANDS = {
	signIn: 'singular-blockly.academyAi.signIn',
	signOut: 'singular-blockly.academyAi.signOut',
	showMenu: 'singular-blockly.academyAi.showMenu',
} as const;
export const ACADEMY_AI_PRIVACY_URL = 'https://github.com/Shen-Ming-Hong/singular-blockly/blob/master/PRIVACY.md';
export const ACADEMY_AI_SELECTOR: vscode.DocumentSelector = [
	{ language: 'python', scheme: 'file' },
	{ language: 'python', scheme: 'untitled' },
];

export type AcademyAiStatus = 'off' | 'signed-out' | 'connected' | 'quota' | 'not-allowed' | 'unsupported';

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
	private session?: AcademySession;
	private blocked?: 'not-allowed' | 'unsupported';
	private pausedUntil = 0;
	private quotaUntil = 0;
	private quotaTimer?: ReturnType<typeof setTimeout>;
	private sessionExpiredNotified = false;
	private refreshChain: Promise<void> = Promise.resolve();

	constructor(options: AcademyAiControllerOptions) {
		this.vscodeApi = options.vscodeApi ?? vscode;
		this.localizer = options.localizer;
		this.now = options.now ?? Date.now;
		const origin = options.origin ?? ACADEMY_ORIGIN;
		this.client = new AcademyAiClient(origin, options.clientVersion, options.fetchImpl);
		this.auth = new AcademyAiAuth(options.secrets, this.client, origin, this.now);
	}

	/** Registers commands and the URI handler, then applies the current setting. */
	start(): Promise<void> {
		const api = this.vscodeApi;
		this.disposables.push(
			api.commands.registerCommand(ACADEMY_AI_COMMANDS.signIn, () => this.signIn()),
			api.commands.registerCommand(ACADEMY_AI_COMMANDS.signOut, () => this.signOut()),
			api.commands.registerCommand(ACADEMY_AI_COMMANDS.showMenu, () => this.showMenu()),
			api.window.registerUriHandler({ handleUri: uri => this.handleUri(uri) }),
			api.workspace.onDidChangeConfiguration(event => {
				if (event.affectsConfiguration(ACADEMY_AI_ENABLED_SETTING)) {void this.refresh();}
			})
		);
		return this.refresh();
	}

	isEnabled(): boolean {
		return this.vscodeApi.workspace.getConfiguration(ACADEMY_AI_SETTING_SECTION).get<boolean>('enabled', false) === true;
	}

	getStatus(): AcademyAiStatus {
		if (!this.isEnabled()) {return 'off';}
		if (!this.session) {return 'signed-out';}
		if (this.blocked) {return this.blocked;}
		if (this.quotaUntil > this.now()) {return 'quota';}
		return 'connected';
	}

	hasProvider(): boolean {
		return this.providerRegistration !== undefined;
	}

	hasStatusBarItem(): boolean {
		return this.statusBarItem !== undefined;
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
		this.clearQuotaTimer();
		this.session = undefined;
		this.blocked = undefined;
		this.pausedUntil = 0;
		this.quotaUntil = 0;
	}

	private registerProvider(): void {
		if (this.providerRegistration) {return;}
		const provider = new AcademyAiInlineProvider({
			getTokenIfAllowed: () => Promise.resolve(this.getTokenIfAllowed()),
			suggest: (token, prefix, suffix, signal) => this.client.suggest(token, prefix, suffix, signal),
			reportError: error => void this.handleSuggestError(error),
		});
		this.provider = provider;
		this.providerRegistration = this.vscodeApi.languages.registerInlineCompletionItemProvider(ACADEMY_AI_SELECTOR, provider);
	}

	private unregisterProvider(): void {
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
		if (now < this.pausedUntil || now < this.quotaUntil) {return undefined;}
		return this.session.token;
	}

	async handleSuggestError(error: unknown): Promise<void> {
		if (!(error instanceof AcademyAiError)) {
			log('[academy-ai] suggestion failed', 'debug', { name: error instanceof Error ? error.name : 'unknown' });
			return;
		}
		const { status, code } = error.info;
		log('[academy-ai] suggestion request failed', 'debug', { status, code });
		const action = classifyAcademyError(error.info, this.now());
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
				return;
			case 'quota':
				this.quotaUntil = Math.max(this.quotaUntil, action.until);
				this.scheduleQuotaReset();
				await this.renderStatus();
				return;
			default:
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

	private scheduleQuotaReset(): void {
		this.clearQuotaTimer();
		const delay = Math.max(0, Math.min(this.quotaUntil - this.now(), 2 ** 31 - 1));
		this.quotaTimer = setTimeout(() => {
			this.quotaTimer = undefined;
			void this.renderStatus();
		}, delay);
	}

	private clearQuotaTimer(): void {
		if (this.quotaTimer) {clearTimeout(this.quotaTimer);}
		this.quotaTimer = undefined;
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

	private async renderStatus(): Promise<void> {
		const status = this.getStatus();
		if (status === 'off') {
			this.statusBarItem?.dispose();
			this.statusBarItem = undefined;
			return;
		}
		if (!this.statusBarItem) {
			this.statusBarItem = this.vscodeApi.window.createStatusBarItem('singular-blockly.academyAi', this.vscodeApi.StatusBarAlignment.Right, 100);
			this.statusBarItem.name = await this.text('ACADEMY_AI_STATUS_NAME', 'Singular AI');
		}
		const item = this.statusBarItem;
		let label: string;
		let tooltip: string;
		let warning = false;
		switch (status) {
			case 'signed-out':
				label = await this.text('ACADEMY_AI_STATUS_SIGNED_OUT', 'Singular AI: Signed out');
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_SIGNED_OUT', 'Sign in to Singular Academy to get Python suggestions. Click to sign in.');
				break;
			case 'quota':
				label = await this.text('ACADEMY_AI_STATUS_QUOTA', 'Singular AI: Limit reached');
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_QUOTA', 'Your suggestion limit is used up. Suggestions resume at {0}.', this.formatTime(this.quotaUntil));
				warning = true;
				break;
			case 'not-allowed':
				label = await this.text('ACADEMY_AI_STATUS_NOT_ALLOWED', 'Singular AI: Not available');
				tooltip = await this.text('ACADEMY_AI_TOOLTIP_NOT_ALLOWED', 'Python suggestions are not available for your Singular Academy account.');
				break;
			case 'unsupported':
				label = await this.text('ACADEMY_AI_STATUS_UNSUPPORTED', 'Singular AI: Update needed');
				tooltip = await this.text('ACADEMY_AI_UPDATE_REQUIRED', 'Please update Singular Blockly to keep using Python suggestions.');
				warning = true;
				break;
			default: {
				label = await this.text('ACADEMY_AI_STATUS_CONNECTED', 'Singular AI: Connected');
				const name = this.session?.displayName;
				tooltip = name
					? await this.text('ACADEMY_AI_TOOLTIP_CONNECTED', 'Python suggestions from Singular Academy. Signed in as {0}.', name)
					: await this.text('ACADEMY_AI_TOOLTIP_CONNECTED_ANONYMOUS', 'Python suggestions from Singular Academy.');
			}
		}
		item.text = `$(sparkle) ${label}`;
		item.tooltip = tooltip;
		item.accessibilityInformation = { label: `${label}. ${tooltip}`, role: 'button' };
		item.backgroundColor = warning ? new this.vscodeApi.ThemeColor('statusBarItem.warningBackground') : undefined;
		item.command = status === 'signed-out' ? ACADEMY_AI_COMMANDS.signIn : ACADEMY_AI_COMMANDS.showMenu;
		item.show();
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
		await api.env.openExternal(api.Uri.parse(result.url));
	}

	async handleUri(uri: vscode.Uri): Promise<void> {
		if (uri.path !== ACADEMY_REDIRECT_PATH || !this.isEnabled()) {return;}
		const api = this.vscodeApi;
		const result = await this.auth.completeSignIn({ path: uri.path, query: uri.query });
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
		this.pausedUntil = 0;
		this.quotaUntil = 0;
		this.clearQuotaTimer();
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
		this.pausedUntil = 0;
		this.quotaUntil = 0;
		this.clearQuotaTimer();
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
		type Item = vscode.QuickPickItem & { action: 'sign-out' | 'turn-off' | 'privacy' };
		const items: Item[] = [
			{ label: `$(sign-out) ${await this.text('ACADEMY_AI_MENU_SIGN_OUT', 'Sign out')}`, action: 'sign-out' },
			{ label: `$(circle-slash) ${await this.text('ACADEMY_AI_MENU_TURN_OFF', 'Turn off Python suggestions')}`, action: 'turn-off' },
			{ label: `$(shield) ${await this.text('ACADEMY_AI_MENU_PRIVACY', 'What is sent (privacy)')}`, action: 'privacy' },
		];
		const choice = await api.window.showQuickPick(items, {
			title: this.statusBarItem?.tooltip?.toString() ?? (await this.text('ACADEMY_AI_STATUS_NAME', 'Singular AI')),
			placeHolder: await this.text('ACADEMY_AI_MENU_PLACEHOLDER', 'Singular AI'),
		});
		if (!choice) {return;}
		if (choice.action === 'sign-out') {await this.signOut();}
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
