/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'path';
import { isSafeBackupName } from '../services/backupNames';
import { log } from '../services/logging';
import type { WorkspaceConflictChoice } from '../types/workspaceValidation';
import { TxtPreviewPayload, buildTxtPreviewPayload } from './txtPreviewPayload';

/** 要比較的一份程式：目前的程式或一份備份 */
export type VersionRef = { kind: 'current' } | { kind: 'backup'; name: string } | { kind: 'candidate' };

/** 積木匯入預覽的決定（spec 085）：加入或取消；關掉分頁算取消 */
export type ImportPreviewDecision = 'add' | 'cancel';

export interface ProgramSnapshot {
	state: unknown;
	board?: string;
	/** TXT 程式的虛擬控制面板（唯讀顯示用）；其他開發板沒有 */
	txt?: TxtPreviewPayload;
}

/** 比較面板需要的最小檔案介面（測試時可注入） */
export interface BlockDiffFiles {
	fileExists(relativePath: string): boolean;
	readFile(relativePath: string): Promise<string>;
	listFiles(relativePath: string): Promise<string[]>;
	getFileStats(relativePath: string): Promise<{ mtime?: Date; birthtime?: Date } | null | undefined>;
}

/** 比較面板（WebviewPanel 的最小介面） */
export interface BlockDiffPanel {
	webview: { postMessage(message: unknown): Thenable<boolean> | Promise<boolean> | boolean };
	reveal(): void;
	dispose(): void;
}

export interface BlockDiffHost {
	isEnabled(): boolean;
	files(): BlockDiffFiles | undefined;
	/** 建立面板並接上 onDidReceiveMessage → handleCompareMessage、onDidDispose → handlePanelDisposed */
	createPanel(): Promise<BlockDiffPanel>;
	/** 轉送給主編輯器；主編輯器沒開時回傳 false */
	postToMain(message: unknown): boolean;
	/** 走既有的整份還原流程（含還原前自動備份） */
	/** 局部還原寫入前，先把目前的 main.json 存成「還原前」備份；回傳備份名稱，沒有 main.json 時回傳 undefined，失敗就丟錯 */
	backupBeforeRestore(): Promise<string | undefined>;
	getTheme(): Promise<string>;
	/** 積木匯入預覽有了決定（按鈕或關掉分頁） */
	onImportPreviewDecision?(requestId: string, decision: ImportPreviewDecision): void;
	/** 外部修改衝突：在比較頁選了要用哪一份 */
	onConflictChoice?(conflictId: string, choice: WorkspaceConflictChoice): void;
}

const BACKUP_DIR = path.join('blockly', 'backup');
const MAIN_JSON = path.join('blockly', 'main.json');

export function parseVersionRef(value: unknown): VersionRef | null {
	if (!value || typeof value !== 'object') {
		return null;
	}
	const v = value as { kind?: unknown; name?: unknown };
	if (v.kind === 'current') {
		return { kind: 'current' };
	}
	if (v.kind === 'backup' && isSafeBackupName(v.name)) {
		return { kind: 'backup', name: v.name };
	}
	return null;
}

function refKey(ref: VersionRef): string {
	if (ref.kind === 'backup') {
		return `backup:${ref.name}`;
	}
	return ref.kind;
}

/**
 * 管理積木比較分頁：開啟、讀取兩份程式、把還原請求轉給主編輯器、把主編輯器的存檔轉回來。
 * 檔案只讀不寫；備份本身永遠不會被修改。
 */
export class BlockDiffController {
	private panel: BlockDiffPanel | undefined;
	private left: VersionRef = { kind: 'current' };
	private right: VersionRef = { kind: 'current' };
	private current: ProgramSnapshot | undefined;
	/** requestId → 這次局部還原前建立的備份名稱，回覆結果時一起告訴比較頁 */
	private readonly backupNames = new Map<string, string | undefined>();
	private ready = false;
	/** 積木匯入預覽：右邊是還沒寫入的合併結果，只在記憶體裡 */
	private importPreview: { requestId: string; candidate: ProgramSnapshot } | undefined;
	/** 外部修改衝突（spec 090）：左邊是使用者的版本，右邊是外部版本，兩份都是備份 */
	private conflictId: string | undefined;

	constructor(private readonly host: BlockDiffHost) {}

	get isOpen(): boolean {
		return Boolean(this.panel);
	}

	/** 開啟（或聚焦）比較分頁 */
	async open(left: VersionRef, right: VersionRef, current?: ProgramSnapshot): Promise<void> {
		if (!this.host.isEnabled()) {
			log('Block diff is disabled; ignoring open request', 'warn');
			return;
		}
		this.finishImportPreview('cancel');
		this.conflictId = undefined;
		this.left = left;
		this.right = right;
		// Saves only reach this controller while its tab is open, so an older snapshot may be stale:
		// use the editor's program when given, otherwise read main.json again.
		this.current = current && current.state ? current : undefined;
		if (this.panel) {
			this.panel.reveal();
			if (this.ready) {
				await this.sendLoad();
			}
			return;
		}
		this.ready = false;
		this.panel = await this.host.createPanel();
	}

	/**
	 * 開啟積木匯入預覽：左邊是目前的程式，右邊是加入後的樣子。
	 * 比較頁只顯示「加入」與「取消」，不能改選版本或還原；關掉分頁算取消。
	 */
	async openImportPreview(requestId: string, candidate: ProgramSnapshot, current?: ProgramSnapshot): Promise<boolean> {
		if (!this.host.isEnabled()) {
			return false;
		}
		this.finishImportPreview('cancel');
		this.conflictId = undefined;
		this.left = { kind: 'current' };
		this.right = { kind: 'candidate' };
		if (current && current.state) {
			this.current = current;
		}
		this.importPreview = { requestId, candidate };
		if (this.panel) {
			this.panel.reveal();
			if (this.ready) {
				await this.sendLoad();
			}
			return true;
		}
		this.ready = false;
		this.panel = await this.host.createPanel();
		return true;
	}

	/** 比較衝突的兩份；比較頁多了「用我的版本」「用外部版本」，關掉分頁就回到編輯器的對話框 */
	async openConflict(conflictId: string, editorBackup: string, externalBackup: string): Promise<void> {
		if (!this.host.isEnabled()) {
			return;
		}
		this.finishImportPreview('cancel');
		this.left = { kind: 'backup', name: editorBackup };
		this.right = { kind: 'backup', name: externalBackup };
		this.conflictId = conflictId;
		if (this.panel) {
			this.panel.reveal();
			if (this.ready) {
				await this.sendLoad();
			}
			return;
		}
		this.ready = false;
		this.panel = await this.host.createPanel();
	}

	/** 外部版本又更新了：比較頁開著就重新載入 */
	async refreshConflict(conflictId: string): Promise<void> {
		if (this.conflictId === conflictId && this.panel && this.ready) {
			await this.sendLoad();
		}
	}

	/** 衝突已經解決（或編輯器關了），比較頁上的兩份不再需要選 */
	closeConflict(): void {
		if (this.conflictId) {
			this.conflictId = undefined;
			this.panel?.dispose();
		}
	}

	/** 匯入預覽有了決定就通知一次，並把比較頁還原成一般模式 */
	private finishImportPreview(decision: ImportPreviewDecision): boolean {
		const preview = this.importPreview;
		if (!preview) {
			return false;
		}
		this.importPreview = undefined;
		if (this.right.kind === 'candidate') {
			this.right = { kind: 'current' };
		}
		this.host.onImportPreviewDecision?.(preview.requestId, decision);
		return true;
	}

	handlePanelDisposed(): void {
		this.panel = undefined;
		this.ready = false;
		this.conflictId = undefined;
		this.finishImportPreview('cancel');
	}

	/**
	 * 主編輯器存檔後呼叫：比較的是目前的程式時即時更新。
	 * TXT 程式的存檔會帶著虛擬按鈕（txtVirtualControls），一起送過去，畫布才不會停在舊的樣子。
	 */
	onMainSaved(state: unknown, board?: string, txtVirtualControls?: unknown): void {
		this.current = { state, board };
		if (this.panel && this.ready && (this.left.kind === 'current' || this.right.kind === 'current')) {
			const txt = board === 'txt' && txtVirtualControls !== undefined ? buildTxtPreviewPayload(txtVirtualControls, state) : undefined;
			void this.panel.webview.postMessage({ command: 'blockDiffCurrentChanged', state, board, ...(txt ? { txt } : {}) });
		}
	}

	/** 設定改變時呼叫 */
	onSettingChanged(): void {
		if (this.panel && !this.host.isEnabled()) {
			void this.panel.webview.postMessage({ command: 'blockDiffDisabled' });
		}
	}

	/** 主編輯器送來的訊息；處理了就回傳 true */
	async handleMainMessage(message: { command?: string; [key: string]: unknown }): Promise<boolean> {
		switch (message.command) {
			case 'openBlockDiff': {
				const left = parseVersionRef(message.left);
				const right = parseVersionRef(message.right);
				if (!left || !right) {
					log('Rejected block diff open request with invalid versions', 'warn');
					return true;
				}
				const current = message.currentState ? { state: message.currentState, board: typeof message.board === 'string' ? message.board : undefined } : undefined;
				await this.open(left, right, current);
				return true;
			}
			case 'blockDiffRestoreResult':
				if (this.panel) {
					const requestId = typeof message.requestId === 'string' ? message.requestId : '';
					const backupName = this.backupNames.get(requestId);
					this.backupNames.delete(requestId);
					void this.panel.webview.postMessage({ ...message, command: 'blockDiffRestoreResult', ...(backupName ? { backupName } : {}) });
				}
				return true;
			default:
				return false;
		}
	}

	/** 比較分頁送來的訊息 */
	async handleCompareMessage(message: { command?: string; [key: string]: unknown }): Promise<void> {
		switch (message.command) {
			case 'blockDiffReady':
				this.ready = true;
				await this.sendLoad();
				return;
			case 'blockImportPreviewDecision': {
				const requestId = typeof message.requestId === 'string' ? message.requestId : '';
				if (!this.importPreview || this.importPreview.requestId !== requestId) {
					return;
				}
				this.finishImportPreview(message.decision === 'add' ? 'add' : 'cancel');
				this.panel?.dispose();
				return;
			}
			case 'workspaceConflictChoice': {
				if (this.conflictId && message.conflictId === this.conflictId && (message.choice === 'editor' || message.choice === 'external')) {
					this.host.onConflictChoice?.(this.conflictId, message.choice);
				}
				return;
			}
			case 'blockDiffSelectVersions': {
				if (this.importPreview || this.conflictId) {
					return;
				}
				const left = parseVersionRef(message.left);
				const right = parseVersionRef(message.right);
				if (left && right) {
					this.left = left;
					this.right = right;
					await this.sendLoad();
				}
				return;
			}
			case 'blockDiffRestore':
			case 'blockDiffUndo': {
				if (!this.host.isEnabled()) {
					this.post({ command: 'blockDiffDisabled' });
					return;
				}
				if (this.right.kind !== 'current') {
					log('Rejected block diff restore: right side is not the current program', 'warn');
					return;
				}
				const requestId = typeof message.requestId === 'string' ? message.requestId : '';
				if (message.command === 'blockDiffUndo') {
					this.forwardToMain({ command: 'blockDiffUndo', requestId }, requestId);
					return;
				}
				const keys = Array.isArray(message.keys) ? message.keys.filter((k): k is string => typeof k === 'string').slice(0, 2000) : [];
				// 要套用的 TXT 虛擬按鈕（stableId）；按鈕的內容一律從左邊那份讀，不收比較頁送來的
				const txtIds = Array.isArray(message.txtIds) ? message.txtIds.filter((k): k is string => typeof k === 'string' && k.length > 0).slice(0, 500) : [];
				if (!keys.length && !txtIds.length) {
					return;
				}
				const base = await this.readVersion(this.left);
				if (!base) {
					this.post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'missing' });
					return;
				}
				// 局部還原也要能回得去：寫入前先備份目前的程式，備份失敗就不寫
				let backupName: string | undefined;
				try {
					backupName = await this.host.backupBeforeRestore();
				} catch (error) {
					log('Failed to back up before partial restore', 'error', error);
					this.post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'backupFailed' });
					return;
				}
				this.backupNames.set(requestId, backupName);
				const baseTxt = base.board === 'txt' && base.txt ? base.txt.txtVirtualControls : null;
				this.forwardToMain({ command: 'blockDiffApplyRestore', requestId, baseState: base.state, keys, txtIds: baseTxt ? txtIds : [], baseTxt }, requestId);
				return;
			}
			default:
				return;
		}
	}

	private forwardToMain(message: unknown, requestId: string): void {
		if (!this.host.postToMain(message)) {
			this.post({ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'noEditor' });
		}
	}

	private post(message: unknown): void {
		if (this.panel) {
			void this.panel.webview.postMessage(message);
		}
	}

	/** 讀一份程式；備份不存在或壞掉時回傳 null */
	async readVersion(ref: VersionRef): Promise<ProgramSnapshot | null> {
		if (ref.kind === 'candidate') {
			return this.importPreview ? this.importPreview.candidate : null;
		}
		if (ref.kind === 'current' && this.current) {
			// 主編輯器存檔只送積木；TXT 面板一律從 main.json 讀（面板改動會立刻存檔）
			return this.current.board === 'txt' ? { ...this.current, txt: await this.readCurrentTxt(this.current.state) } : this.current;
		}
		const files = this.host.files();
		if (!files) {
			return null;
		}
		const rel = ref.kind === 'current' ? MAIN_JSON : path.join(BACKUP_DIR, `${ref.name}.json`);
		if (!files.fileExists(rel)) {
			return null;
		}
		try {
			const data = JSON.parse(await files.readFile(rel));
			if (!data || typeof data !== 'object' || !data.workspace) {
				return null;
			}
			const snapshot = { state: data.workspace, board: typeof data.board === 'string' ? data.board : undefined };
			if (ref.kind === 'current') {
				this.current = snapshot;
			}
			return snapshot.board === 'txt' ? { ...snapshot, txt: buildTxtPreviewPayload(data.txtVirtualControls, data.workspace) } : snapshot;
		} catch (error) {
			log('Failed to read program for block diff', 'warn', error);
			return null;
		}
	}

	private async readCurrentTxt(state: unknown): Promise<TxtPreviewPayload | undefined> {
		const files = this.host.files();
		if (!files || !files.fileExists(MAIN_JSON)) {
			return undefined;
		}
		try {
			const data = JSON.parse(await files.readFile(MAIN_JSON));
			return buildTxtPreviewPayload(data && data.txtVirtualControls, state);
		} catch (error) {
			log('Failed to read TXT controls for block diff', 'warn', error);
			return undefined;
		}
	}

	/** 列出可選的版本（不含內容），新的在前 */
	async listVersions(): Promise<Array<{ ref: VersionRef; date: string | null }>> {
		const out: Array<{ ref: VersionRef; date: string | null }> = [{ ref: { kind: 'current' }, date: null }];
		const files = this.host.files();
		if (!files) {
			return out;
		}
		try {
			const names = (await files.listFiles(BACKUP_DIR)).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, ''));
			const rows = await Promise.all(
				names.filter(n => isSafeBackupName(n)).map(async name => {
					const stats = await files.getFileStats(path.join(BACKUP_DIR, `${name}.json`)).catch(() => undefined);
					const d = stats?.mtime ?? stats?.birthtime;
					return { ref: { kind: 'backup', name } as VersionRef, date: d ? new Date(d).toISOString() : null };
				})
			);
			rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
			out.push(...rows);
		} catch (error) {
			log('Failed to list backups for block diff', 'warn', error);
		}
		return out;
	}

	private async sendLoad(extra: Record<string, unknown> = {}): Promise<void> {
		if (!this.panel) {
			return;
		}
		const [versions, left, right, theme] = await Promise.all([
			this.listVersions(),
			this.readVersion(this.left),
			this.readVersion(this.right),
			this.host.getTheme().catch(() => 'light'),
		]);
		const missing = [this.left, this.right].filter((ref, i) => ![left, right][i]);
		if (missing.length) {
			this.post({ command: 'loadError', error: 'missing', refs: missing.map(refKey), versions, left: this.left, right: this.right });
			return;
		}
		this.post({
			command: 'blockDiffLoad',
			versions,
			left: { ref: this.left, ...left },
			right: { ref: this.right, ...right },
			canRestore: !this.importPreview && this.right.kind === 'current' && this.left.kind !== 'current',
			...(this.importPreview ? { importPreview: { requestId: this.importPreview.requestId } } : {}),
			...(this.conflictId ? { workspaceConflict: { conflictId: this.conflictId } } : {}),
			enabled: this.host.isEnabled(),
			theme,
			...extra,
		});
	}
}
