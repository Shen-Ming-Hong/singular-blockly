/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHash, randomUUID } from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { FileService } from './fileService';
import { log } from './logging';
import { validateBlockPackSnapshot } from './blockPackValidator';
import { ConflictRecord, WorkspaceConflictStore } from './workspaceConflictStore';
import { collectParts, countChanges, sameParts, WorkspaceEditHistory, WorkspaceParts } from './workspaceParts';
import {
	ValidateWorkspaceCandidateMessage,
	hasWorkspaceDocumentContent,
	isWorkspaceDocument,
	WorkspaceCandidateValidationResult,
	WorkspaceConflictChoice,
	WorkspaceConflictResolution,
	WorkspaceConflictView,
	WorkspaceDocument,
	WorkspaceLiveLoadResultMessage,
	WorkspaceRejectionOutcome,
	WorkspaceValidationIssue,
	WORKSPACE_VALIDATION_TIMEOUT_MS,
	isWorkspaceCandidateValidationResult,
	isWorkspaceLiveLoadResultMessage,
	normalizeWorkspaceDocumentBoard,
} from '../types/workspaceValidation';

const MAIN_PATH = 'blockly/main.json';
const BACKUP_PATH = 'blockly/main.json.bak';
const INVALID_PATH = 'blockly/main.invalid.json';
const VALIDATION_STATUS_PATH = 'blockly/.singular-blockly/workspace-validation-status.json';
const INVALID_HISTORY_PATTERN = /^main\.invalid\.\d{8}T\d{9}Z-\d+\.json$/;

type ValidationChannel = (message: ValidateWorkspaceCandidateMessage) => Promise<WorkspaceCandidateValidationResult>;
type LiveLoadChannel = (
	requestId: string,
	generation: number,
	deadlineAt: number,
	document: WorkspaceDocument,
	/** 不管畫面有沒有改過都載入（使用者已選擇，或要把畫面還原） */
	force?: boolean
) => Promise<WorkspaceLiveLoadResultMessage>;

export interface WorkspaceConflictChannel {
	show(conflict: WorkspaceConflictView): void;
	resolved(resolution: WorkspaceConflictResolution): void;
}

interface RejectedCandidateContext {
	generation: number;
	observationRevision: number;
	candidate: Buffer | undefined;
	issue: WorkspaceValidationIssue;
	deleted: boolean;
	allowRecovery?: boolean;
}

interface CandidateCommitPrecondition {
	generation: number;
	observationRevision: number;
	candidate: Buffer;
}

type ExpectedMainState =
	| { kind: 'present'; hash: string }
	| { kind: 'absent' };

/** 磁碟上有編輯器不知道的內容，所以沒寫進去的最新一次存檔；已另存成備份 */
interface HeldSave {
	document: WorkspaceDocument;
	editorBackup: string;
}

/** 使用者和外部程式同時改了積木，等使用者選一份 */
interface PendingConflict {
	id: string;
	editor: WorkspaceDocument;
	external: WorkspaceDocument;
	/** 磁碟上的外部內容；選定時要還是這一份才能寫入 */
	externalBytes: Buffer;
	record: Required<ConflictRecord>;
	/** 兩邊共同的基準；重新開啟後不知道 */
	base?: WorkspaceParts;
	/** 畫面目前顯示哪一份 */
	screen: WorkspaceConflictChoice | 'neither';
}

type CandidateDecision =
	| { kind: 'load' }
	| { kind: 'save-editor'; document: WorkspaceDocument }
	| { kind: 'conflict'; editor: WorkspaceDocument; base: WorkspaceParts };

/** 準備好新檔案後，發現原檔已經被別的程式換掉 */
class MainFileReplacedError extends Error {}

const STATUS_MESSAGES: Partial<Record<ValidationStatus, string>> = {
	conflict: 'The user changed blocks in the editor at the same time. Your version is saved. Do not write blockly/main.json; ask the user to choose a version in the Singular Blockly editor.',
	'user-kept-editor': 'The user kept the version in the editor. Read blockly/main.json again before making more changes.',
};

type ValidationStatus = 'accepted' | 'rejected' | 'conflict' | 'user-kept-editor';

/** 還沒開始寫入的編輯器存檔，舊到新；只寫最新一筆，寫不進去才往前找 */
interface QueuedSave {
	documents: WorkspaceDocument[];
	/** written 是磁碟上那一筆的位置，-1 是全部失敗；比它新的都算失敗 */
	completion: Promise<{ written: number; saved: boolean; failure?: unknown }>;
}

const services = new Map<string, WorkspaceCandidateService>();

export function getWorkspaceCandidateService(workspaceRoot: string): WorkspaceCandidateService | undefined {
	return services.get(path.resolve(workspaceRoot));
}

/** Owns the activation-lifetime main.json watcher and candidate recovery state machine. */
export class WorkspaceCandidateService implements vscode.Disposable {
	private watcher?: vscode.FileSystemWatcher;
	private debounceTimer?: NodeJS.Timeout;
	private validationChannel?: ValidationChannel;
	private liveLoadChannel?: LiveLoadChannel;
	/** True once the attached WebView finished its initial load and can answer validation requests. */
	private channelsReady = false;
	/** A watcher candidate seen while no ready editor could validate it; replayed when the editor is ready. */
	private hasDeferredCandidate = false;
	private generation = 0;
	private observationRevision = 0;
	private lastValidMemory?: Buffer;
	private expectedInternalMainState?: ExpectedMainState;
	private queuedSave?: QueuedSave;
	private conflictChannel?: WorkspaceConflictChannel;
	private readonly conflictStore: WorkspaceConflictStore;
	/** 編輯器和磁碟最後一次一致的程式 */
	private synced?: { document: WorkspaceDocument; parts: WorkspaceParts };
	private readonly editHistory = new WorkspaceEditHistory();
	private held?: HeldSave;
	private conflict?: PendingConflict;
	private activeCandidates = 0;
	private workspaceTransactionTail: Promise<void> = Promise.resolve();
	private disposed = false;

	constructor(
		private readonly workspaceRoot: string,
		private readonly fileService: FileService = new FileService(workspaceRoot),
		private readonly timeoutMs = WORKSPACE_VALIDATION_TIMEOUT_MS,
		private readonly now: () => Date = () => new Date(),
		private readonly onRejected?: (
			issue: WorkspaceValidationIssue,
			outcome: WorkspaceRejectionOutcome
		) => void | Promise<void>
	) {
		this.conflictStore = new WorkspaceConflictStore(fileService, now);
	}

	start(workspaceApi: Pick<typeof vscode.workspace, 'createFileSystemWatcher'> = vscode.workspace): this {
		if (this.watcher || this.disposed) {return this;}
		services.set(path.resolve(this.workspaceRoot), this);
		this.watcher = workspaceApi.createFileSystemWatcher(new vscode.RelativePattern(this.workspaceRoot, MAIN_PATH));
		this.watcher.onDidChange(() => this.scheduleCandidate(false));
		this.watcher.onDidCreate(() => this.scheduleCandidate(false));
		this.watcher.onDidDelete(() => this.scheduleCandidate(true));
		return this;
	}

	/**
	 * Attach the editor's validation channels. Pass `ready = false` when the WebView is still loading;
	 * candidates are then deferred until {@link markChannelsReady} instead of being rejected.
	 */
	attachChannels(validation: ValidationChannel, liveLoad: LiveLoadChannel, ready = true): void {
		this.validationChannel = validation;
		this.liveLoadChannel = liveLoad;
		this.markChannelsLoading();
		if (ready) {this.markChannelsReady();}
	}

	/** The editor finished its initial load; replay any candidate deferred while it was unavailable. */
	markChannelsReady(): void {
		if (this.disposed || !this.validationChannel || !this.liveLoadChannel || this.channelsReady) {return;}
		this.channelsReady = true;
		if (this.hasDeferredCandidate) {
			log('Replaying the workspace candidate deferred until the editor was ready', 'info');
			this.scheduleCandidate(false);
		}
		if (this.conflictStore.hasRecord()) {
			void this.runExclusiveWorkspaceTransaction(() => this.resumeConflict())
				.catch(() => log('Unresolved workspace conflict could not be resumed', 'warn'));
		}
	}

	attachConflictChannel(channel: WorkspaceConflictChannel): void {
		this.conflictChannel = channel;
	}

	/**
	 * The attached WebView is (re)loading; defer candidates until {@link markChannelsReady}.
	 * 還沒選的衝突已經寫成備份與記號，編輯器準備好之後由 {@link resumeConflict} 再問一次。
	 */
	markChannelsLoading(): void {
		this.channelsReady = false;
		this.held = undefined;
		this.conflict = undefined;
	}

	/** 使用者放開拖曳中的積木：處理剛才延後的外部內容 */
	markEditorIdle(): void {
		if (this.channelsReady && this.hasDeferredCandidate) {this.scheduleCandidate(false);}
	}

	/** 開啟的專案還沒有 main.json；之後出現的檔案若不是編輯器寫的，就是外部程式建立的 */
	markNewProject(): void {
		this.expectedInternalMainState = { kind: 'absent' };
		this.synced = undefined;
		this.editHistory.clear();
	}

	/** 使用者自己要求換掉 main.json（還原備份）：和存檔依序執行，而且不當成外部修改 */
	async replaceMainFile(write: () => Promise<void>): Promise<void> {
		await this.runExclusiveWorkspaceTransaction(async () => {
			await write();
			const bytes = await this.fileService.readBuffer(MAIN_PATH);
			this.expectMainBytes(bytes);
			this.setSynced(WorkspaceCandidateService.parseDocument(bytes));
			// 剛才沒寫進去的存檔已經在備份裡
			this.held = undefined;
			await this.conflictStore.deleteRecord();
		});
	}

	detachChannels(): void {
		this.validationChannel = undefined;
		this.liveLoadChannel = undefined;
		this.conflictChannel = undefined;
		this.markChannelsLoading();
	}

	/**
	 * Without a ready editor the candidate cannot be checked by the Blockly runtime. That says nothing
	 * about the file itself, so keep main.json untouched and check it once the editor is ready. Opening
	 * the editor also runs the initial load gate over the current file.
	 */
	private deferCandidate(generation: number, observationRevision: number): void {
		if (this.isSuperseded(generation, observationRevision)) {return;}
		this.hasDeferredCandidate = true;
		log('Workspace candidate deferred until the editor can validate it', 'info');
	}

	private static isChannelUnavailable(error: unknown): boolean {
		return error instanceof Error && error.message === 'CHANNEL_UNAVAILABLE';
	}

	/**
	 * Record a document already produced by the live editor runtime.
	 *
	 * 前一筆存檔還在寫入時，等待中的存檔併成一次，只寫最新一筆：每一筆都是整份文件，寫最新的就夠。
	 * 被取代的呼叫者要等更新的內容寫好才完成。最新一筆寫不進去時改寫前一筆，所以磁碟不會比每一筆都寫更舊。
	 * 只有排在最後的存檔能合併；中間排進其他交易後就另外排隊，和那筆交易的先後順序不變。
	 */
	async recordValidDocument(
		document: WorkspaceDocument,
		precondition?: CandidateCommitPrecondition
	): Promise<boolean> {
		if (precondition) {
			return await this.runExclusiveWorkspaceTransaction(
				() => this.commitValidDocument(document, precondition)
			);
		}
		const save = this.queuedSave ?? this.queueSave();
		const index = save.documents.push(document) - 1;
		const { written, saved, failure } = await save.completion;
		if (index > written) {throw failure;}
		return saved;
	}

	private queueSave(): QueuedSave {
		const documents: WorkspaceDocument[] = [];
		const completion = this.runExclusiveWorkspaceTransaction(async () => {
			// 開始寫入後就不能再換內容
			if (this.queuedSave === save) {this.queuedSave = undefined;}
			const newest = documents.length - 1;
			let written = -1;
			let saved = false;
			let failure: unknown;
			const write = async (index: number) => {
				try {
					saved = await this.commitValidDocument(documents[index]);
					written = index;
				} catch (error) {
					failure = error;
				}
			};
			for (let index = newest; index >= 0 && written < 0; index--) {await write(index);}
			// 前一筆寫得進去，檔案可能只是暫時被鎖住：最新一筆再試一次
			if (written >= 0 && written < newest) {await write(newest);}
			return { written, saved, failure };
		});
		const save: QueuedSave = { documents, completion };
		this.queuedSave = save;
		return save;
	}

	/**
	 * 一起寫入 main.json 與 .bak。
	 * 編輯器的存檔（沒有 precondition 也沒有 replaces）遇到磁碟上有不認得的內容時不覆寫：先留成備份，
	 * 交給外部內容的驗證流程決定，並回傳 false。
	 * @param replaces 已經處理過、可以被換掉的磁碟內容
	 */
	private async commitValidDocument(
		document: WorkspaceDocument,
		precondition?: CandidateCommitPrecondition,
		replaces?: { bytes: Buffer | undefined; byUser: boolean }
	): Promise<boolean> {
		if (this.disposed) {return false;}
		const bytes = Buffer.from(`${JSON.stringify(document, null, 2)}\n`);
		const previousMemory = this.lastValidMemory ? Buffer.from(this.lastValidMemory) : undefined;
		const previousMain = await this.readExistingBytes(MAIN_PATH);
		const previousBackup = await this.readExistingBytes(BACKUP_PATH);
		if (
			precondition && (
				this.isSuperseded(precondition.generation, precondition.observationRevision) ||
				!previousMain?.equals(precondition.candidate)
			)
		) {return false;}
		if (replaces && !WorkspaceCandidateService.sameBytes(previousMain, replaces.bytes)) {return false;}
		const isEditorSave = !precondition && !replaces;
		if (isEditorSave && (this.conflict || this.isUnknownMain(previousMain))) {
			await this.holdEditorSave(document, bytes);
			return false;
		}
		const previousExpected = this.expectedInternalMainState;
		try {
			this.expectMainBytes(bytes);
			await this.fileService.writeFileAtomic(MAIN_PATH, bytes, async () => {
				if (!WorkspaceCandidateService.sameBytes(await this.readExistingBytes(MAIN_PATH), previousMain)) {
					throw new MainFileReplacedError();
				}
			});
			await this.fileService.writeFileAtomic(BACKUP_PATH, bytes);
			this.lastValidMemory = bytes;
			this.setSynced(document, isEditorSave || replaces?.byUser);
			// 之前沒寫進去的存檔比這一筆舊，不能再拿來寫
			if (isEditorSave) {await this.releaseHeldSave();}
			return true;
		} catch (error) {
			this.lastValidMemory = previousMemory;
			if (error instanceof MainFileReplacedError) {
				this.expectedInternalMainState = previousExpected;
				if (isEditorSave) {await this.holdEditorSave(document, bytes);}
				return false;
			}
			// 失敗的同時外部又寫了新內容，就留著它，不拿舊內容蓋掉
			if (!await this.restoreSnapshotIfUnchanged(MAIN_PATH, previousMain, bytes)) {
				this.expectedInternalMainState = previousExpected;
			}
			await this.restoreBytes(BACKUP_PATH, previousBackup);
			throw error;
		}
	}

	/** 磁碟內容不是編輯器寫的，也不是它載入的 */
	private isUnknownMain(main: Buffer | undefined): boolean {
		const expected = this.expectedInternalMainState;
		return Boolean(main && expected && (
			expected.kind === 'absent' || expected.hash !== WorkspaceCandidateService.sha256(main)
		));
	}

	private setSynced(document: WorkspaceDocument | undefined, editedByUser = false): void {
		const parts = document && collectParts(document);
		if (editedByUser && parts) {
			this.editHistory.record(this.synced?.parts ?? new Map(), parts, this.now().getTime());
		} else {
			this.editHistory.clear();
		}
		this.synced = document && parts ? { document, parts } : undefined;
	}

	/** 先留備份，這樣還沒判斷完就關掉視窗也不會遺失 */
	private async holdEditorSave(document: WorkspaceDocument, bytes: Buffer): Promise<void> {
		if (this.conflict) {
			// 畫面不是使用者的版本時（重新開啟後還沒選），載入時的整理不算使用者的修改
			if (this.conflict.screen !== 'editor') {return;}
			this.conflict.editor = document;
			await this.conflictStore.writeBackup(this.conflict.record.editorBackup, bytes);
			return;
		}
		const editorBackup = this.held?.editorBackup ?? this.conflictStore.createName('editor');
		const isFirst = !this.held;
		this.held = { document, editorBackup };
		log('Editor save held: main.json was changed by another program', 'info');
		await this.conflictStore.writeBackup(editorBackup, bytes);
		if (isFirst) {await this.conflictStore.writeRecord({ editorBackup });}
		// 監看事件可能晚到或漏掉；沒有正在處理的外部內容時自己排一次
		if (!this.debounceTimer && this.activeCandidates === 0 && (this.channelsReady || !this.hasDeferredCandidate)) {
			this.scheduleCandidate(false);
		}
	}

	private async releaseHeldSave(): Promise<void> {
		const held = this.held;
		if (!held) {return;}
		this.held = undefined;
		await this.conflictStore.deleteRecord();
		await this.conflictStore.deleteBackup(held.editorBackup);
	}

	/** Seed recovery state after the existing project has loaded successfully in Blockly. */
	async seedInitialValidDocument(
		document: WorkspaceDocument,
		expectedMainBytes: Buffer,
		mainBlockStateRepaired = false
	): Promise<boolean> {
		return await this.runExclusiveWorkspaceTransaction(
			() => this.seedInitialValidDocumentTransaction(document, expectedMainBytes, mainBlockStateRepaired)
		);
	}

	private async seedInitialValidDocumentTransaction(
		document: WorkspaceDocument,
		expectedMainBytes: Buffer,
		mainBlockStateRepaired: boolean
	): Promise<boolean> {
		if (this.disposed || !isWorkspaceDocument(document) || !this.fileService.fileExists(MAIN_PATH)) {return false;}
		let currentMain: Buffer;
		try {
			currentMain = await this.fileService.readBuffer(MAIN_PATH);
		} catch {
			return false;
		}
		this.setSynced(document);
		this.editHistory.reset();
		if (!currentMain.equals(expectedMainBytes)) {
			// 載入期間檔案又被改了：編輯器只認得它載入的那一份
			this.expectMainBytes(expectedMainBytes);
			return false;
		}

		const bytes = Buffer.from(`${JSON.stringify(document, null, 2)}\n`);
		if (mainBlockStateRepaired !== true) {
			await this.fileService.writeFileAtomic(BACKUP_PATH, bytes);
			this.lastValidMemory = bytes;
			this.expectMainBytes(currentMain);
			return true;
		}

		const previousMemory = this.lastValidMemory ? Buffer.from(this.lastValidMemory) : undefined;
		const previousBackup = await this.readExistingBytes(BACKUP_PATH);
		try {
			this.expectMainBytes(bytes);
			await this.fileService.writeFileAtomic(MAIN_PATH, bytes);
			await this.fileService.writeFileAtomic(BACKUP_PATH, bytes);
			const committedMain = await this.readExistingBytes(MAIN_PATH);
			if (!committedMain?.equals(bytes)) {
				this.lastValidMemory = previousMemory;
				this.expectedInternalMainState = undefined;
				await this.restoreSnapshotIfUnchanged(BACKUP_PATH, previousBackup, bytes);
				return false;
			}
			this.lastValidMemory = bytes;
			return true;
		} catch (error) {
			this.lastValidMemory = previousMemory;
			const rollbackErrors: unknown[] = [];
			for (const [relativePath, snapshot] of [
				[MAIN_PATH, currentMain],
				[BACKUP_PATH, previousBackup],
			] as const) {
				try {
					await this.restoreSnapshotIfUnchanged(relativePath, snapshot, bytes);
				} catch (rollbackError) {
					rollbackErrors.push(rollbackError);
				}
			}
			if (rollbackErrors.length > 0) {
				throw new AggregateError([error, ...rollbackErrors], 'Initial workspace repair rollback failed');
			}
			throw error;
		}
	}

	/** Reject a startup document that parsed but failed the real Blockly runtime load. */
	async rejectInitialCandidate(
		expectedMainBytes: Buffer,
		issue: WorkspaceValidationIssue,
		allowRecovery = true
	): Promise<boolean> {
		if (this.disposed || !this.fileService.fileExists(MAIN_PATH)) {return false;}
		let currentMain: Buffer;
		try {
			currentMain = await this.fileService.readBuffer(MAIN_PATH);
		} catch {
			return false;
		}
		if (!currentMain.equals(expectedMainBytes)) {return false;}

		const generation = ++this.generation;
		await this.rejectCandidate({
			generation,
			observationRevision: this.observationRevision,
			candidate: expectedMainBytes,
			issue,
			deleted: false,
			allowRecovery,
		});
		return true;
	}

	/** Process a candidate immediately; exposed for integration tests and explicit initial gates. */
	async processCandidate(deleted = false, observationRevision = this.observationRevision): Promise<void> {
		this.activeCandidates++;
		try {
			await this.checkCandidate(deleted, observationRevision);
		} finally {
			this.activeCandidates--;
		}
	}

	private async checkCandidate(deleted: boolean, observationRevision: number): Promise<void> {
		if (this.disposed) {return;}
		const generation = ++this.generation;
		let bytes: Buffer | undefined;
		if (!deleted && this.fileService.fileExists(MAIN_PATH)) {
			try {
				bytes = await this.fileService.readBuffer(MAIN_PATH);
			} catch {
				if (this.isSuperseded(generation, observationRevision)) {return;}
				await this.rejectCandidate({
					generation,
					observationRevision,
					candidate: undefined,
					issue: { code: 'INVALID_JSON' },
					deleted: false,
				});
				return;
			}
		}
		if (this.isSuperseded(generation, observationRevision)) {return;}

		let document: WorkspaceDocument;
		try {
			if (deleted || !bytes) {throw new Error('MAIN_FILE_DELETED');}
			document = JSON.parse(bytes.toString('utf8')) as WorkspaceDocument;
		} catch (error) {
			await this.rejectCandidate({
				generation,
				observationRevision,
				candidate: bytes,
				issue: {
					code: error instanceof Error && error.message === 'MAIN_FILE_DELETED' ? 'MAIN_FILE_DELETED' : 'INVALID_JSON',
				},
				deleted,
			});
			return;
		}

		if (!isWorkspaceDocument(document) || !hasWorkspaceDocumentContent(document)) {
			await this.rejectCandidate({
				generation, observationRevision, candidate: bytes, issue: { code: 'EMPTY_WORKSPACE' }, deleted: false,
			});
			return;
		}
		document = normalizeWorkspaceDocumentBoard(document);
		// 積木包快照只在 Extension Host 驗證；WebView 只會收到通過驗證的快照
		const customBlocks = (document.workspace as { customBlocks?: unknown } | undefined)?.customBlocks;
		if (customBlocks !== undefined) {
			const packResult = validateBlockPackSnapshot(customBlocks);
			if (!packResult.ok) {
				await this.rejectCandidate({
					generation,
					observationRevision,
					candidate: bytes,
					issue: { code: 'INVALID_BLOCK_PACK', field: packResult.errors[0].path.slice(0, 128) },
					deleted: false,
				});
				return;
			}
		}
		if (!this.validationChannel || !this.liveLoadChannel || !this.channelsReady) {
			this.deferCandidate(generation, observationRevision);
			return;
		}

		const requestId = randomUUID();
		const deadlineAt = Date.now() + this.timeoutMs;
		const request: ValidateWorkspaceCandidateMessage = {
			command: 'validateWorkspaceCandidate',
			requestId,
			generation,
			deadlineAt,
			document,
		};
		let result: WorkspaceCandidateValidationResult;
		try {
			result = await this.withDeadline(this.validationChannel(request), deadlineAt);
		} catch (error) {
			if (this.isSuperseded(generation, observationRevision)) {return;}
			if (WorkspaceCandidateService.isChannelUnavailable(error)) {
				this.deferCandidate(generation, observationRevision);
				return;
			}
			await this.rejectCandidate({
				generation,
				observationRevision,
				candidate: bytes,
				issue: this.classifyChannelError(error, 'validation'),
				deleted: false,
			});
			return;
		}
		if (this.isSuperseded(generation, observationRevision)) {return;}
		if (!isWorkspaceCandidateValidationResult(result)) {
			await this.rejectCandidate({
				generation, observationRevision, candidate: bytes, issue: { code: 'ROUND_TRIP_FAILED' }, deleted: false,
			});
			return;
		}
		if (result.requestId !== requestId || result.generation !== generation) {return;}
		if (result.valid) {this.noteEditorDocument(result.editorDocument);}
		if (!result.valid) {
			await this.rejectCandidate({
				generation, observationRevision, candidate: bytes, issue: result.issue, deleted: false,
			});
			return;
		}

		await this.runExclusiveWorkspaceTransaction(() => this.processValidatedCandidate(
			generation,
			observationRevision,
			bytes,
			result.normalizedDocument,
			requestId,
			deadlineAt,
			result.editorDocument
		));
	}

	private async processValidatedCandidate(
		generation: number,
		observationRevision: number,
		candidate: Buffer,
		normalizedDocument: WorkspaceDocument,
		requestId: string,
		deadlineAt: number,
		editorDocument?: WorkspaceDocument
	): Promise<void> {
		if (!await this.isCandidateCurrent(generation, observationRevision, candidate)) {return;}
		if (this.conflict) {
			await this.updateConflict(this.conflict, generation, candidate, normalizedDocument);
			return;
		}
		const decision = this.decide(normalizedDocument, editorDocument);
		if (decision.kind === 'conflict') {
			await this.startConflict(generation, candidate, normalizedDocument, decision);
			return;
		}
		if (decision.kind === 'save-editor') {
			if (await this.commitValidDocument(decision.document, undefined, { bytes: candidate, byUser: true })) {
				await this.releaseHeldSave();
				await this.writeValidationStatus(generation, 'accepted');
			}
			return;
		}
		const liveLoadChannel = this.liveLoadChannel;
		if (!liveLoadChannel || !this.channelsReady) {
			this.deferCandidate(generation, observationRevision);
			return;
		}

		await this.backUpEditsBeforeLoad(normalizedDocument);

		let liveResult: WorkspaceLiveLoadResultMessage;
		try {
			liveResult = await this.withDeadline(
				liveLoadChannel(requestId, generation, deadlineAt, normalizedDocument),
				deadlineAt
			);
		} catch (error) {
			if (this.isSuperseded(generation, observationRevision)) {
				await this.restoreLiveWorkspace(generation);
				return;
			}
			if (WorkspaceCandidateService.isChannelUnavailable(error)) {
				this.deferCandidate(generation, observationRevision);
				return;
			}
			await this.rejectAfterLiveLoadFailure({
				generation,
				observationRevision,
				candidate,
				issue: this.classifyChannelError(error, 'live-load'),
				deleted: false,
			});
			return;
		}
		if (this.isSuperseded(generation, observationRevision)) {
			// 編輯器沒有載入：畫面還是使用者的，不用還原
			if (!liveResult?.success && (liveResult?.editorBusy || liveResult?.editorDocument)) {return;}
			await this.restoreLiveWorkspace(generation, !liveResult?.success);
			return;
		}
		if (!isWorkspaceLiveLoadResultMessage(liveResult)) {
			await this.rejectAfterLiveLoadFailure({
				generation, observationRevision, candidate, issue: { code: 'LIVE_LOAD_FAILED' }, deleted: false,
			});
			return;
		}
		if (liveResult.requestId !== requestId || liveResult.generation !== generation) {
			await this.rejectAfterLiveLoadFailure({
				generation, observationRevision, candidate, issue: { code: 'LIVE_LOAD_FAILED' }, deleted: false,
			});
			return;
		}
		if (!liveResult.success && liveResult.editorBusy) {
			this.deferCandidate(generation, observationRevision);
			return;
		}
		if (!liveResult.success && liveResult.editorDocument) {
			// 驗證之後畫面又改了：用最新的畫面重新判斷
			this.noteEditorDocument(liveResult.editorDocument);
			await this.processValidatedCandidate(
				generation, observationRevision, candidate, normalizedDocument, requestId, deadlineAt, liveResult.editorDocument
			);
			return;
		}
		if (!liveResult.success) {
			await this.rejectAfterLiveLoadFailure({
				generation,
				observationRevision,
				candidate,
				issue: liveResult.issue || { code: 'LIVE_LOAD_FAILED' },
				deleted: false,
			});
			return;
		}
		if (!await this.isCandidateCurrent(generation, observationRevision, candidate)) {
			await this.restoreLiveWorkspace(generation, false);
			return;
		}

		try {
			const committed = await this.commitValidDocument(liveResult.normalizedDocument!, {
				generation,
				observationRevision,
				candidate,
			});
			if (!committed) {
				await this.restoreLiveWorkspace(generation, false);
				return;
			}
		} catch {
			await this.restoreLiveWorkspace(generation, false);
			await this.quarantineAndRecover({
				generation,
				observationRevision,
				candidate,
				issue: { code: 'DISK_COMMIT_FAILED' },
				deleted: false,
			});
			return;
		}
		await this.releaseHeldSave();
		await this.writeValidationStatus(generation, 'accepted');
		log(`Workspace candidate generation ${generation} committed after runtime validation`, 'info');
	}

	/** 編輯器回報的畫面比還沒寫的存檔新；之後再有存檔會換成更新的 */
	private noteEditorDocument(document: WorkspaceDocument | undefined): void {
		if (this.held && document) {this.held.document = document;}
	}

	/** 外部內容通過驗證後怎麼處理。editorDocument 是驗證時的畫面；之後才擋下的存檔比它新。 */
	private decide(external: WorkspaceDocument, editorDocument?: WorkspaceDocument): CandidateDecision {
		const editor = this.held?.document ?? editorDocument;
		const editorParts = editor && collectParts(editor);
		const externalParts = collectParts(external);
		const synced = this.synced?.parts;
		if (editor && editorParts && (synced ? !sameParts(editorParts, synced) : this.held)) {
			const nothingToChoose = sameParts(editorParts, externalParts) || (synced && sameParts(externalParts, synced));
			return nothingToChoose
				? { kind: 'save-editor', document: editor }
				: { kind: 'conflict', editor, base: synced ?? new Map() };
		}
		if (this.synced && synced && !sameParts(externalParts, synced)) {
			const base = this.editHistory.findStaleBase(synced, externalParts, this.now().getTime());
			if (base) {return { kind: 'conflict', editor: editor ?? this.synced.document, base };}
		}
		return { kind: 'load' };
	}

	/** 看起來不是同時修改，但使用者（可能）改過的內容即將被換掉：留一份，判斷錯了也找得回來 */
	private async backUpEditsBeforeLoad(external: WorkspaceDocument): Promise<void> {
		if (!this.synced || !this.editHistory.hasEdits || sameParts(collectParts(external), this.synced.parts)) {return;}
		await this.conflictStore.writeBackup(
			this.conflictStore.createName('editor'),
			Buffer.from(`${JSON.stringify(this.synced.document, null, 2)}\n`)
		);
		this.editHistory.clear();
	}

	private async startConflict(
		generation: number,
		externalBytes: Buffer,
		external: WorkspaceDocument,
		{ editor, base }: { editor: WorkspaceDocument; base: WorkspaceParts }
	): Promise<void> {
		const record = {
			editorBackup: this.held?.editorBackup ?? this.conflictStore.createName('editor'),
			externalBackup: this.conflictStore.createName('external'),
		};
		await this.conflictStore.writeBackup(record.editorBackup, Buffer.from(`${JSON.stringify(editor, null, 2)}\n`));
		await this.conflictStore.writeBackup(record.externalBackup, externalBytes);
		await this.conflictStore.writeRecord(record);
		this.held = undefined;
		this.conflict = { id: randomUUID(), editor, external, externalBytes, record, base, screen: 'editor' };
		log('Workspace conflict: waiting for the user to choose a version', 'info');
		await this.writeValidationStatus(generation, 'conflict');
		this.showConflict();
	}

	/** 還沒選之前，外部又寫了新內容 */
	private async updateConflict(
		conflict: PendingConflict,
		generation: number,
		externalBytes: Buffer,
		external: WorkspaceDocument
	): Promise<void> {
		if (!externalBytes.equals(conflict.externalBytes)) {
			await this.conflictStore.writeBackup(conflict.record.externalBackup, externalBytes);
			conflict.external = external;
			conflict.externalBytes = externalBytes;
			if (conflict.screen === 'external') {conflict.screen = 'neither';}
			await this.writeValidationStatus(generation, 'conflict');
		}
		this.showConflict();
	}

	/** 上次還沒選就關掉編輯器：畫面已經載入磁碟上的外部版本，再問一次 */
	private async resumeConflict(): Promise<void> {
		if (this.disposed || this.conflict || this.held || !this.channelsReady) {return;}
		const record = await this.conflictStore.readRecord();
		const externalBytes = await this.readExistingBytes(MAIN_PATH);
		const external = externalBytes && WorkspaceCandidateService.parseDocument(externalBytes);
		if (!record || !externalBytes || !external) {return;}
		const packs = (record.editor.workspace as { customBlocks?: unknown }).customBlocks;
		const sameProgram = sameParts(collectParts(record.editor), this.synced?.parts ?? collectParts(external));
		if (sameProgram || (packs !== undefined && !validateBlockPackSnapshot(packs).ok)) {
			await this.conflictStore.deleteRecord();
			if (sameProgram) {
				await this.conflictStore.deleteBackup(record.editorBackup);
				await this.conflictStore.deleteBackup(record.externalBackup);
			}
			return;
		}
		const externalBackup = record.externalBackup ?? this.conflictStore.createName('external');
		await this.conflictStore.writeBackup(externalBackup, externalBytes);
		await this.conflictStore.writeRecord({ editorBackup: record.editorBackup, externalBackup });
		this.conflict = {
			id: randomUUID(),
			editor: record.editor,
			external,
			externalBytes,
			record: { editorBackup: record.editorBackup, externalBackup },
			screen: 'external',
		};
		this.showConflict();
	}

	private showConflict(): void {
		const conflict = this.conflict;
		if (!conflict) {return;}
		this.conflictChannel?.show({
			conflictId: conflict.id,
			...(conflict.base ? {
				editorChanges: countChanges(conflict.base, collectParts(conflict.editor)),
				externalChanges: countChanges(conflict.base, collectParts(conflict.external)),
			} : {}),
			...conflict.record,
		});
	}

	/** 使用者選了一份；另一份留在備份。做不到時維持衝突並重新詢問，不會只留下一份。 */
	async resolveConflict(conflictId: string, choice: WorkspaceConflictChoice): Promise<void> {
		await this.runExclusiveWorkspaceTransaction(async () => {
			const conflict = this.conflict;
			if (!conflict || conflict.id !== conflictId) {return;}
			try {
				if (await this.applyChoice(conflict, choice)) {
					this.conflict = undefined;
					await this.conflictStore.deleteRecord();
					const { editorBackup, externalBackup } = conflict.record;
					await this.conflictStore.deleteBackup(choice === 'editor' ? editorBackup : externalBackup);
					await this.writeValidationStatus(this.generation, choice === 'editor' ? 'user-kept-editor' : 'accepted');
					this.conflictChannel?.resolved({
						conflictId, choice, backupName: choice === 'editor' ? externalBackup : editorBackup,
					});
					return;
				}
			} catch {
				log('Workspace conflict choice could not be applied', 'warn');
			}
			this.showConflict();
		});
	}

	private async applyChoice(conflict: PendingConflict, choice: WorkspaceConflictChoice): Promise<boolean> {
		// 外部剛好又寫了新內容：先更新對話框，不能蓋掉使用者沒看過的版本
		if (!WorkspaceCandidateService.sameBytes(await this.readExistingBytes(MAIN_PATH), conflict.externalBytes)) {
			this.scheduleCandidate(!this.fileService.fileExists(MAIN_PATH));
			return false;
		}
		let document = conflict[choice];
		if (conflict.screen !== choice) {
			const loaded = await this.loadIntoEditor(document);
			if (!loaded) {
				conflict.screen = 'neither';
				if (await this.loadIntoEditor(conflict.editor)) {conflict.screen = 'editor';}
				return false;
			}
			conflict.screen = choice;
			document = loaded;
		}
		return await this.commitValidDocument(document, undefined, {
			bytes: conflict.externalBytes, byUser: choice === 'editor',
		});
	}

	private async loadIntoEditor(document: WorkspaceDocument): Promise<WorkspaceDocument | undefined> {
		if (!this.liveLoadChannel) {return undefined;}
		const deadlineAt = Date.now() + this.timeoutMs;
		const requestId = randomUUID();
		try {
			const result = await this.withDeadline(
				this.liveLoadChannel(requestId, this.generation, deadlineAt, document, true), deadlineAt
			);
			return isWorkspaceLiveLoadResultMessage(result) && result.requestId === requestId && result.success
				? result.normalizedDocument
				: undefined;
		} catch {
			return undefined;
		}
	}

	private runExclusiveWorkspaceTransaction<T>(operation: () => Promise<T>): Promise<T> {
		// 後面的存檔不能越過這筆交易去取代更早的存檔
		this.queuedSave = undefined;
		const current = this.workspaceTransactionTail.then(operation);
		this.workspaceTransactionTail = current.then(() => undefined, () => undefined);
		return current;
	}

	private async rejectCandidate(context: RejectedCandidateContext): Promise<void> {
		await this.runExclusiveWorkspaceTransaction(() => this.quarantineAndRecover(context));
	}

	private async rejectAfterLiveLoadFailure(context: RejectedCandidateContext): Promise<void> {
		await this.restoreLiveWorkspace(context.generation);
		await this.quarantineAndRecover(context);
	}

	private scheduleCandidate(deleted: boolean): void {
		if (this.disposed) {return;}
		this.hasDeferredCandidate = false;
		const observationRevision = ++this.observationRevision;
		if (this.debounceTimer) {clearTimeout(this.debounceTimer);}
		this.debounceTimer = setTimeout(() => {
			this.debounceTimer = undefined;
			void this.processObservedCandidate(deleted, observationRevision);
		}, 500);
	}

	private async processObservedCandidate(deleted: boolean, observationRevision = this.observationRevision): Promise<void> {
		if (observationRevision !== this.observationRevision) {return;}
		const expected = this.expectedInternalMainState;
		if (deleted && expected?.kind === 'absent' && !this.fileService.fileExists(MAIN_PATH)) {return;}
		if (!deleted && expected?.kind === 'present' && this.fileService.fileExists(MAIN_PATH)) {
			try {
				const currentHash = WorkspaceCandidateService.sha256(await this.fileService.readBuffer(MAIN_PATH));
				if (currentHash === expected.hash && !this.conflict) {
					// 外部又改回編輯器認得的內容：剛才沒寫的存檔可以寫了
					if (this.held) {
						await this.runExclusiveWorkspaceTransaction(async () => {
							if (this.held) {await this.commitValidDocument(this.held.document);}
						});
					}
					return;
				}
			} catch {
				// Process the event through the normal recovery path.
			}
		}
		await this.processCandidate(deleted, observationRevision);
	}

	private async quarantineAndRecover({
		generation,
		observationRevision,
		candidate,
		issue,
		deleted,
		allowRecovery = true,
	}: RejectedCandidateContext): Promise<void> {
		if (this.isSuperseded(generation, observationRevision)) {return;}
		const quarantine = candidate || Buffer.from(`${JSON.stringify({ code: issue.code }, null, 2)}\n`);
		const timestamp = WorkspaceCandidateService.timestamp(this.now());
		try {
			await this.fileService.writeFileAtomic(INVALID_PATH, quarantine);
			await this.fileService.writeFileAtomic(`blockly/main.invalid.${timestamp}-${generation}.json`, quarantine);
			await this.rotateHistory();
		} catch {
			log(`Workspace candidate quarantine failed: ${issue.code}`, 'warn');
		}
		if (!await this.isRejectedCandidateCurrent(generation, observationRevision, candidate, deleted)) {return;}

		let outcome: WorkspaceRejectionOutcome = 'quarantined';
		let recovery = this.conflict?.externalBytes ?? (allowRecovery ? await this.getRecoveryBytes(candidate) : undefined);
		if (!await this.isRejectedCandidateCurrent(generation, observationRevision, candidate, deleted)) {return;}
		if (this.held) {
			// 外部內容是壞的，沒有東西要選：直接存使用者的版本
			if (!await this.commitValidDocument(this.held.document, undefined, { bytes: candidate, byUser: true })) {return;}
			await this.releaseHeldSave();
			outcome = 'restored';
			recovery = undefined;
		}
		if (recovery) {
			try {
				this.expectMainBytes(recovery);
				await this.fileService.writeFileAtomic(MAIN_PATH, recovery);
				if (!this.conflict) {this.lastValidMemory = recovery;}
				outcome = 'restored';
			} catch {
				log(`Workspace candidate recovery write failed: ${issue.code}`, 'warn');
			}
		}
		log(`Workspace candidate rejected: ${issue.code}`, 'warn');
		await this.writeValidationStatus(generation, 'rejected', issue);
		try {
			const callback = this.onRejected?.(issue, outcome);
			if (callback) {
				void callback.catch(() => log(`Workspace candidate rejection callback failed: ${issue.code}`, 'warn'));
			}
		} catch {
			log(`Workspace candidate rejection callback failed: ${issue.code}`, 'warn');
		}
	}

	private async writeValidationStatus(
		generation: number,
		status: ValidationStatus,
		issue?: WorkspaceValidationIssue
	): Promise<void> {
		const document = {
			schemaVersion: 1,
			status,
			generation,
			...(issue ? { issue } : {}),
			...(STATUS_MESSAGES[status] ? { message: STATUS_MESSAGES[status] } : {}),
			updatedAt: this.now().toISOString(),
		};
		try {
			await this.fileService.writeFileAtomic(VALIDATION_STATUS_PATH, `${JSON.stringify(document, null, 2)}\n`);
		} catch {
			log(`Workspace validation status could not be written: ${status}`, 'warn');
		}
	}

	private async getRecoveryBytes(excluded?: Buffer): Promise<Buffer | undefined> {
		if (this.fileService.fileExists(BACKUP_PATH)) {
			try {
				const bytes = await this.fileService.readBuffer(BACKUP_PATH);
				if (bytes.length > 0 && (!excluded || !bytes.equals(excluded))) {return bytes;}
			} catch {
				// Fall through to the in-memory snapshot.
			}
		}
		return this.lastValidMemory && (!excluded || !this.lastValidMemory.equals(excluded))
			? Buffer.from(this.lastValidMemory)
			: undefined;
	}

	/** @param force false：載入成功後使用者又改了畫面就不還原，下一次驗證會把它當成使用者的修改 */
	private async restoreLiveWorkspace(generation: number, force = true): Promise<void> {
		const recovery = await this.getRecoveryBytes();
		if (!recovery || !this.liveLoadChannel) {return;}
		try {
			const document = JSON.parse(recovery.toString('utf8')) as WorkspaceDocument;
			if (!isWorkspaceDocument(document)) {return;}
			const deadlineAt = Date.now() + this.timeoutMs;
			const requestId = randomUUID();
			const result = await this.withDeadline(this.liveLoadChannel(requestId, generation, deadlineAt, document, force), deadlineAt);
			if (
				!isWorkspaceLiveLoadResultMessage(result) ||
				result.requestId !== requestId ||
				result.generation !== generation ||
				(!result.success && !(result.editorDocument || result.editorBusy))
			) {
				log('Workspace live rollback was not acknowledged', 'warn');
			}
		} catch {
			log('Workspace live rollback could not be acknowledged', 'warn');
		}
	}

	private async readExistingBytes(relativePath: string): Promise<Buffer | undefined> {
		if (!this.fileService.fileExists(relativePath)) {return undefined;}
		return await this.fileService.readBuffer(relativePath);
	}

	private async restoreBytes(relativePath: string, bytes: Buffer | undefined): Promise<void> {
		if (bytes !== undefined) {
			if (relativePath === MAIN_PATH) {this.expectMainBytes(bytes);}
			await this.fileService.writeFileAtomic(relativePath, bytes);
		} else {
			if (relativePath === MAIN_PATH) {this.expectedInternalMainState = { kind: 'absent' };}
			await this.fileService.deleteFile(relativePath);
		}
	}

	private async restoreSnapshotIfUnchanged(
		relativePath: string,
		snapshot: Buffer | undefined,
		transactionBytes: Buffer
	): Promise<boolean> {
		const current = await this.readExistingBytes(relativePath);
		const isUnchanged =
			(current === undefined && snapshot === undefined) ||
			Boolean(current?.equals(transactionBytes)) ||
			Boolean(current && snapshot && current.equals(snapshot));
		if (!isUnchanged) {
			if (relativePath === MAIN_PATH) {this.expectedInternalMainState = undefined;}
			return false;
		}
		await this.restoreBytes(relativePath, snapshot);
		return true;
	}

	private async rotateHistory(): Promise<void> {
		const files = (await this.fileService.listFiles('blockly')).filter(file => INVALID_HISTORY_PATTERN.test(file)).sort();
		for (const file of files.slice(0, Math.max(0, files.length - 5))) {
			await this.fileService.deleteFile(`blockly/${file}`);
		}
	}

	private async withDeadline<T>(promise: Promise<T>, deadlineAt: number): Promise<T> {
		return await new Promise<T>((resolve, reject) => {
			const remaining = Math.max(0, deadlineAt - Date.now());
			const timer = setTimeout(() => reject(new Error('VALIDATION_TIMEOUT')), remaining);
			promise.then(
				value => {
					clearTimeout(timer);
					resolve(value);
				},
				error => {
					clearTimeout(timer);
					reject(error);
				}
			);
		});
	}

	private isSuperseded(generation: number, observationRevision: number): boolean {
		return this.disposed || generation !== this.generation || observationRevision !== this.observationRevision;
	}

	private async isCandidateCurrent(generation: number, observationRevision: number, candidate: Buffer): Promise<boolean> {
		if (this.isSuperseded(generation, observationRevision) || !this.fileService.fileExists(MAIN_PATH)) {return false;}
		try {
			const matches = (await this.fileService.readBuffer(MAIN_PATH)).equals(candidate);
			return matches && !this.isSuperseded(generation, observationRevision);
		} catch {
			return false;
		}
	}

	private async isRejectedCandidateCurrent(
		generation: number,
		observationRevision: number,
		candidate: Buffer | undefined,
		deleted: boolean
	): Promise<boolean> {
		if (this.isSuperseded(generation, observationRevision)) {return false;}
		if (deleted) {return !this.fileService.fileExists(MAIN_PATH);}
		if (!candidate || !this.fileService.fileExists(MAIN_PATH)) {return false;}
		try {
			const matches = (await this.fileService.readBuffer(MAIN_PATH)).equals(candidate);
			return matches && !this.isSuperseded(generation, observationRevision);
		} catch {
			return false;
		}
	}

	private classifyChannelError(
		error: unknown,
		phase: 'validation' | 'live-load'
	): WorkspaceValidationIssue {
		if (error instanceof Error && error.message === 'VALIDATION_TIMEOUT') {return { code: 'VALIDATION_TIMEOUT' };}
		if (error instanceof Error && error.message === 'CHANNEL_UNAVAILABLE') {return { code: 'CHANNEL_UNAVAILABLE' };}
		return { code: phase === 'validation' ? 'CHANNEL_UNAVAILABLE' : 'LIVE_LOAD_FAILED' };
	}

	dispose(): void {
		if (this.disposed) {return;}
		this.disposed = true;
		this.generation++;
		this.observationRevision++;
		if (this.debounceTimer) {clearTimeout(this.debounceTimer);}
		this.watcher?.dispose();
		this.watcher = undefined;
		this.detachChannels();
		const key = path.resolve(this.workspaceRoot);
		if (services.get(key) === this) {services.delete(key);}
	}

	private static timestamp(date: Date): string {
		return date.toISOString().replace(/[-:.]/g, '');
	}

	private static sameBytes(a: Buffer | undefined, b: Buffer | undefined): boolean {
		return a && b ? a.equals(b) : a === b;
	}

	private static parseDocument(bytes: Buffer): WorkspaceDocument | undefined {
		try {
			const document = JSON.parse(bytes.toString('utf8')) as unknown;
			return isWorkspaceDocument(document) ? normalizeWorkspaceDocumentBoard(document) : undefined;
		} catch {
			return undefined;
		}
	}

	private static sha256(bytes: Uint8Array): string {
		return createHash('sha256').update(bytes).digest('hex');
	}

	private expectMainBytes(bytes: Uint8Array): void {
		this.expectedInternalMainState = {
			kind: 'present',
			hash: WorkspaceCandidateService.sha256(bytes),
		};
	}
}
