/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'path';
import * as vscode from 'vscode';
import { isSafeBackupName } from '../backupNames';
import { log } from '../logging';
import { fetchFragment, readImportSource } from './fragmentFetcher';
import { BlockFragment, FragmentError, FragmentErrorCode, MAX_FRAGMENT_BYTES, parseFragmentText } from './fragmentProtocol';

export const BLOCK_IMPORT_SETTING_SECTION = 'singular-blockly';
export const BLOCK_IMPORT_ENABLED_KEY = 'blockImport.enabled';
export const BLOCK_IMPORT_COMMAND = 'singular-blockly.importFragment';
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const BOARD_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAIN_JSON = path.join('blockly', 'main.json');
const BACKUP_DIR = path.join('blockly', 'backup');
/** Detail text from the editor (board names, block types) is shown in an error message; keep it short. */
const MAX_DETAIL_LENGTH = 200;

export type ImportOrigin = { kind: 'link' | 'file' | 'clipboard'; label: string };

export interface BlockImportLocalizer {
	getLocalizedMessage(key: string, fallback?: string, ...args: unknown[]): Promise<string>;
}

/** What the controller needs from the Blockly editor. */
export interface BlockImportEditorPort {
	/** Opens (or reveals) the editor and resolves true once its first load has finished. */
	ensureEditorReady(): Promise<boolean>;
	postToEditor(message: unknown): boolean;
	/** Opens the compare tab in import-preview mode; false when block diff is off. */
	/** `current` is the editor's program the merge was planned from, shown on the left. */
	openPreview(requestId: string, state: unknown, board: string, current?: unknown): Promise<boolean>;
	isPreviewAvailable(): boolean;
}

/** Workspace files the controller writes (the import backup) through FileService. */
export interface BlockImportFiles {
	fileExists(relativePath: string): boolean;
	createDirectory(relativePath: string): Promise<void>;
	writeJsonFile<T>(relativePath: string, data: T): Promise<void>;
}

export interface BlockImportControllerOptions {
	vscodeApi?: typeof vscode;
	localizer: BlockImportLocalizer;
	editor: BlockImportEditorPort;
	files: (workspaceRoot: string) => BlockImportFiles;
	fetchImpl: typeof fetch;
	extensionVersion: string;
	/** True in an extension development host: the version check would block code that is not released yet. */
	developmentMode?: boolean;
	boards: () => readonly string[];
	now?: () => Date;
}

interface ActiveImport {
	requestId: string;
	fragment: BlockFragment;
	origin: ImportOrigin;
	workspaceRoot: string;
	backupName?: string;
}

/** Messages and fallbacks for each rejection; the editor's own validation codes use INVALID_BLOCKS. */
const ERROR_MESSAGES: Record<FragmentErrorCode | 'INVALID_BLOCKS', [string, string]> = {
	FRAGMENT_NO_PROJECT: ['BLOCK_IMPORT_ERROR_NO_PROJECT', 'Open a Singular Blockly project folder first, then add the blocks again.'],
	FRAGMENT_UNTRUSTED_WORKSPACE: ['BLOCK_IMPORT_ERROR_UNTRUSTED', 'This folder is in Restricted Mode. Trust the folder first, then add the blocks again.'],
	FRAGMENT_BAD_LINK: ['BLOCK_IMPORT_ERROR_BAD_LINK', 'This link cannot be used to add blocks. Only https links are accepted.'],
	FRAGMENT_FETCH_FAILED: ['BLOCK_IMPORT_ERROR_FETCH_FAILED', 'Could not download the blocks. The link may have expired; send them from the website again.'],
	FRAGMENT_TOO_LARGE: ['BLOCK_IMPORT_ERROR_TOO_LARGE', 'These blocks are too large to add (limit 256 KiB).'],
	FRAGMENT_INVALID_FORMAT: ['BLOCK_IMPORT_ERROR_INVALID_FORMAT', 'This is not a valid block fragment.'],
	FRAGMENT_UNSUPPORTED_VERSION: ['BLOCK_IMPORT_ERROR_UNSUPPORTED_VERSION', 'These blocks need a newer Singular Blockly. Update the extension, then try again.'],
	FRAGMENT_EXTENSION_TOO_OLD: ['BLOCK_IMPORT_ERROR_EXTENSION_TOO_OLD', 'These blocks need Singular Blockly {0} or later. Update the extension, then try again.'],
	FRAGMENT_BOARD_MISMATCH: ['BLOCK_IMPORT_ERROR_BOARD_MISMATCH', 'These blocks are for {0}, but this project uses {1}.'],
	FRAGMENT_UNKNOWN_BLOCK: ['BLOCK_IMPORT_ERROR_UNKNOWN_BLOCK', 'These blocks use block types this board does not have: {0}'],
	FRAGMENT_LIMIT_EXCEEDED: ['BLOCK_IMPORT_ERROR_LIMIT', 'These blocks are too large to add.'],
	INVALID_BLOCKS: ['BLOCK_IMPORT_ERROR_INVALID_BLOCKS', 'These blocks did not pass the editor check ({0}).'],
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 匯入前-<title, first 20 characters>-<YYYYMMDD-HHmmss>; before-import-<stamp> when unusable. */
export function importBackupName(title: string, date: Date): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
	const cleaned = Array.from(title.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()).slice(0, 20).join('').trim();
	const name = `匯入前-${cleaned}-${stamp}`;
	return cleaned && isSafeBackupName(name) ? name : `before-import-${stamp}`;
}

/**
 * Runs one import at a time: checks the setting, project and trust, gets the fragment text (link,
 * file or clipboard), checks the format, opens the editor and hands the fragment over. The editor
 * plans the merge, asks the user and applies it; this side writes the backup first and reports
 * failures. Logs carry the result code, origin kind, host and block count only.
 */
export class BlockImportController {
	private readonly api: typeof vscode;
	private readonly now: () => Date;
	private active?: ActiveImport;
	private sequence = 0;

	constructor(private readonly options: BlockImportControllerOptions) {
		this.api = options.vscodeApi ?? vscode;
		this.now = options.now ?? (() => new Date());
	}

	get busy(): boolean {
		return this.active !== undefined;
	}

	isEnabled(): boolean {
		return this.api.workspace.getConfiguration(BLOCK_IMPORT_SETTING_SECTION).get<boolean>(BLOCK_IMPORT_ENABLED_KEY, true) !== false;
	}

	/** `/import?src=…` */
	async handleUri(uri: vscode.Uri): Promise<void> {
		await this.run('link', async () => {
			const fetched = await fetchFragment(readImportSource(uri.query) ?? '', this.options.fetchImpl);
			return { text: fetched.text, origin: { kind: 'link', label: fetched.host } };
		});
	}

	/** Command「匯入積木片段…」: from a file or the clipboard. */
	async importFromPicker(): Promise<void> {
		if (!(await this.checkEnabled())) {
			return;
		}
		const fromFile = await this.text('BLOCK_IMPORT_PICK_FILE', 'From file…');
		const fromClipboard = await this.text('BLOCK_IMPORT_PICK_CLIPBOARD', 'From clipboard');
		const choice = await this.api.window.showQuickPick([fromFile, fromClipboard], {
			placeHolder: await this.text('BLOCK_IMPORT_PICK_PLACEHOLDER', 'Where are the blocks?'),
		});
		if (choice === fromFile) {
			await this.importFromFile();
		} else if (choice === fromClipboard) {
			await this.importFromClipboard();
		}
	}

	async importFromFile(): Promise<void> {
		await this.run('file', async () => {
			const picked = await this.api.window.showOpenDialog({
				canSelectMany: false,
				openLabel: await this.text('BLOCK_IMPORT_OPEN_LABEL', 'Add blocks'),
				filters: { [await this.text('BLOCK_IMPORT_FILE_FILTER', 'Block fragment')]: ['sbf.json', 'json'] },
			});
			const file = picked?.[0];
			if (!file) {
				return undefined;
			}
			const stat = await this.api.workspace.fs.stat(file);
			if (stat.size > MAX_FRAGMENT_BYTES) {
				throw new FragmentError('FRAGMENT_TOO_LARGE');
			}
			const bytes = await this.api.workspace.fs.readFile(file);
			let text: string;
			try {
				text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
			} catch {
				throw new FragmentError('FRAGMENT_INVALID_FORMAT', 'encoding');
			}
			return { text, origin: { kind: 'file', label: path.basename(file.fsPath) } };
		});
	}

	async importFromClipboard(): Promise<void> {
		await this.run('clipboard', async () => {
			const text = await this.api.env.clipboard.readText();
			return { text, origin: { kind: 'clipboard', label: '' } };
		});
	}

	private async checkEnabled(): Promise<boolean> {
		if (this.isEnabled()) {
			return true;
		}
		const open = await this.text('BLOCK_IMPORT_OPEN_SETTING', 'Open Setting');
		void this.api.window
			.showInformationMessage(await this.text('BLOCK_IMPORT_DISABLED', 'Adding blocks from websites, files or the clipboard is turned off.'), open)
			.then(selection => {
				if (selection === open) {
					void this.api.commands.executeCommand('workbench.action.openSettings', `${BLOCK_IMPORT_SETTING_SECTION}.${BLOCK_IMPORT_ENABLED_KEY}`);
				}
			});
		return false;
	}

	/** Project and trust checks; no network or file access happens before these pass. */
	private checkProject(): string {
		const folder = this.api.workspace.workspaceFolders?.[0];
		if (!folder) {
			throw new FragmentError('FRAGMENT_NO_PROJECT');
		}
		if (this.api.workspace.isTrusted === false) {
			throw new FragmentError('FRAGMENT_UNTRUSTED_WORKSPACE');
		}
		if (!this.options.files(folder.uri.fsPath).fileExists(MAIN_JSON)) {
			throw new FragmentError('FRAGMENT_NO_PROJECT');
		}
		return folder.uri.fsPath;
	}

	private async run(kind: ImportOrigin['kind'], acquire: () => Promise<{ text: string; origin: ImportOrigin } | undefined>): Promise<void> {
		if (kind === 'link' && !(await this.checkEnabled())) {
			return;
		}
		if (this.active) {
			void this.api.window.showWarningMessage(
				await this.text('BLOCK_IMPORT_BUSY', 'The previous import is still waiting for you to confirm it in the Blockly editor.')
			);
			return;
		}
		const requestId = `import-${Date.now().toString(36)}-${++this.sequence}`;
		// Hold the slot while downloading so a second link cannot start in parallel.
		const slot: ActiveImport = { requestId, fragment: undefined as unknown as BlockFragment, origin: { kind, label: '' }, workspaceRoot: '' };
		this.active = slot;
		let host: string | undefined;
		try {
			const workspaceRoot = this.checkProject();
			const acquired = await acquire();
			if (!acquired) {
				this.active = undefined;
				return;
			}
			host = acquired.origin.kind === 'link' ? acquired.origin.label : undefined;
			const fragment = parseFragmentText(acquired.text, {
				extensionVersion: this.options.extensionVersion,
				boards: this.options.boards(),
				skipMinExtensionVersion: this.options.developmentMode === true,
			});
			if (!(await this.options.editor.ensureEditorReady())) {
				this.active = undefined;
				this.logResult('cancelled', kind, host, undefined, 'EDITOR_NOT_OPEN');
				return;
			}
			Object.assign(slot, { fragment, origin: acquired.origin, workspaceRoot });
			const projectName = path.basename(workspaceRoot);
			const posted = this.options.editor.postToEditor({
				command: 'blockImportStart',
				requestId,
				fragment,
				origin: acquired.origin,
				projectName,
				previewAvailable: this.options.editor.isPreviewAvailable(),
			});
			if (!posted) {
				this.active = undefined;
				this.logResult('cancelled', kind, host, undefined, 'EDITOR_NOT_OPEN');
			}
		} catch (error) {
			this.active = undefined;
			const code = error instanceof FragmentError ? error.code : 'FRAGMENT_INVALID_FORMAT';
			const detail = error instanceof FragmentError ? error.detail : undefined;
			this.logResult('rejected', kind, host, undefined, code);
			await this.showError(code, code === 'FRAGMENT_EXTENSION_TOO_OLD' ? detail : undefined);
		}
	}

	/** Messages from the Blockly editor. Returns true when handled. */
	async handleEditorMessage(message: unknown): Promise<boolean> {
		if (!isPlainRecord(message) || typeof message.command !== 'string' || !message.command.startsWith('blockImport')) {
			return false;
		}
		if (message.command === 'blockImportRequest') {
			// The toolbar's "Import block fragment…" button runs the same command.
			void this.importFromPicker();
			return true;
		}
		const active = this.active;
		if (
			!active ||
			typeof message.requestId !== 'string' ||
			!REQUEST_ID_PATTERN.test(message.requestId) ||
			message.requestId !== active.requestId ||
			!active.workspaceRoot
		) {
			log('[block-import] Ignored an editor message for no active import', 'warn', { command: message.command });
			return true;
		}
		switch (message.command) {
			case 'blockImportBackup':
				await this.createBackup(active, message);
				return true;
			case 'blockImportPreview': {
				const board = typeof message.board === 'string' && BOARD_PATTERN.test(message.board) ? message.board : active.fragment.board;
				const opened = isPlainRecord(message.state) && (await this.options.editor.openPreview(active.requestId, message.state, board, isPlainRecord(message.current) ? message.current : undefined));
				if (!opened) {
					this.options.editor.postToEditor({ command: 'blockImportPreviewDecision', requestId: active.requestId, decision: 'unavailable' });
				}
				return true;
			}
			case 'blockImportDone':
				await this.finish(active, message);
				return true;
			default:
				return true;
		}
	}

	/** The compare tab answered the preview, or was closed (cancel). */
	handlePreviewDecision(requestId: string, decision: 'add' | 'cancel'): void {
		if (!this.active || this.active.requestId !== requestId) {
			return;
		}
		this.options.editor.postToEditor({ command: 'blockImportPreviewDecision', requestId, decision });
	}

	/** The editor panel went away while an import was waiting. */
	onEditorClosed(): void {
		if (this.active) {
			this.logResult('cancelled', this.active.origin.kind, this.hostOf(this.active), undefined, 'EDITOR_CLOSED');
			this.active = undefined;
		}
	}

	private hostOf(active: ActiveImport): string | undefined {
		return active.origin.kind === 'link' ? active.origin.label : undefined;
	}

	/** Writes the pre-import backup; the editor applies nothing until this succeeds. */
	private async createBackup(active: ActiveImport, message: Record<string, unknown>): Promise<void> {
		const reply = (ok: boolean, extra: Record<string, unknown> = {}) =>
			this.options.editor.postToEditor({ command: 'blockImportBackupResult', requestId: active.requestId, ok, ...extra });
		const state = message.state;
		const board = message.board;
		if (!isPlainRecord(state) || typeof board !== 'string' || !BOARD_PATTERN.test(board)) {
			reply(false, { error: await this.text('BLOCK_IMPORT_BACKUP_FAILED', 'Could not back up the project, so nothing was added.') });
			return;
		}
		try {
			const files = this.options.files(active.workspaceRoot);
			let name = importBackupName(active.fragment.source.title, this.now());
			const base = name;
			for (let n = 2; files.fileExists(path.join(BACKUP_DIR, `${name}.json`)); n++) {name = `${base}-${n}`;}
			await files.createDirectory(BACKUP_DIR);
			const document: Record<string, unknown> = { workspace: state, board };
			if (isPlainRecord(message.txtVirtualControls)) {
				document.txtVirtualControls = message.txtVirtualControls;
			}
			await files.writeJsonFile(path.join(BACKUP_DIR, `${name}.json`), document);
			active.backupName = name;
			reply(true, { name });
		} catch (error) {
			log('[block-import] Backup before import failed', 'warn', { name: error instanceof Error ? error.name : 'unknown' });
			reply(false, { error: await this.text('BLOCK_IMPORT_BACKUP_FAILED', 'Could not back up the project, so nothing was added.') });
		}
	}

	private async finish(active: ActiveImport, message: Record<string, unknown>): Promise<void> {
		this.active = undefined;
		const outcome = message.outcome === 'applied' || message.outcome === 'cancelled' ? message.outcome : 'rejected';
		const summary = isPlainRecord(message.summary) ? message.summary : undefined;
		const blockCount = typeof summary?.blockCount === 'number' && Number.isFinite(summary.blockCount) ? summary.blockCount : undefined;
		const code = typeof message.code === 'string' ? message.code.slice(0, 64) : undefined;
		this.logResult(outcome, active.origin.kind, this.hostOf(active), blockCount, code);
		if (outcome !== 'rejected') {
			return;
		}
		const detail = typeof message.detail === 'string' ? message.detail.slice(0, MAX_DETAIL_LENGTH) : '';
		if (code === 'FRAGMENT_BOARD_MISMATCH') {
			const projectBoard = typeof message.projectBoard === 'string' ? message.projectBoard.slice(0, MAX_DETAIL_LENGTH) : '';
			await this.showError(code, detail, projectBoard);
		} else if (code === 'FRAGMENT_UNKNOWN_BLOCK') {
			await this.showError(code, detail);
		} else if (code === 'BACKUP_FAILED') {
			void this.api.window.showErrorMessage(await this.text('BLOCK_IMPORT_BACKUP_FAILED', 'Could not back up the project, so nothing was added.'));
		} else {
			await this.showError('INVALID_BLOCKS', code ?? 'ROUND_TRIP_FAILED');
		}
	}

	private async showError(code: FragmentErrorCode | 'INVALID_BLOCKS', ...args: Array<string | undefined>): Promise<void> {
		const [key, fallback] = ERROR_MESSAGES[code] ?? ERROR_MESSAGES.FRAGMENT_INVALID_FORMAT;
		let text = await this.text(key, fallback, ...args.map(arg => arg ?? ''));
		args.forEach((arg, index) => {
			text = text.split(`{${index}}`).join(arg ?? '');
		});
		const unchanged = await this.text('BLOCK_IMPORT_UNCHANGED', 'Your project was not changed.');
		if (code === 'FRAGMENT_NO_PROJECT') {
			const openFolder = await this.text('VSCODE_OPEN_FOLDER', 'Open Folder');
			void this.api.window.showErrorMessage(`${text} ${unchanged}`, openFolder).then(selection => {
				if (selection === openFolder) {
					void this.api.commands.executeCommand('workbench.action.files.openFolder');
				}
			});
			return;
		}
		void this.api.window.showErrorMessage(`${text} ${unchanged}`);
	}

	private logResult(outcome: string, originKind: string, host: string | undefined, blockCount: number | undefined, code?: string): void {
		log('[block-import] Import finished', 'info', {
			outcome,
			origin: originKind,
			...(host ? { host } : {}),
			...(blockCount !== undefined ? { blockCount } : {}),
			...(code ? { code } : {}),
		});
	}

	private text(key: string, fallback: string, ...args: unknown[]): Promise<string> {
		return this.options.localizer.getLocalizedMessage(key, fallback, ...args);
	}
}
