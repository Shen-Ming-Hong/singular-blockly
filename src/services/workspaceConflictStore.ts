/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { isSafeBackupName } from './backupNames';
import { FileService } from './fileService';
import { log } from './logging';
import { isWorkspaceDocument, normalizeWorkspaceDocumentBoard, WorkspaceDocument } from '../types/workspaceValidation';

const BACKUP_DIR = 'blockly/backup';
const RECORD_PATH = 'blockly/.singular-blockly/workspace-conflict.json';
const PREFIX = { editor: 'auto_conflict_editor_', external: 'auto_conflict_external_' } as const;

export type ConflictSide = keyof typeof PREFIX;

export interface ConflictRecord {
	editorBackup: string;
	externalBackup?: string;
}

/** 衝突兩邊的備份，以及「還沒選」的記號。先寫備份再寫記號，所以記號指到的備份一定完整。 */
export class WorkspaceConflictStore {
	constructor(private readonly files: FileService, private readonly now: () => Date) {}

	createName(side: ConflictSide): string {
		const stamp = this.now().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
		let name = `${PREFIX[side]}${stamp}`;
		for (let n = 2; this.files.fileExists(this.pathOf(name)); n++) {name = `${PREFIX[side]}${stamp}_${n}`;}
		return name;
	}

	hasRecord(): boolean {
		return this.files.fileExists(RECORD_PATH);
	}

	async writeBackup(name: string, content: Uint8Array): Promise<void> {
		await this.files.writeFileAtomic(this.pathOf(name), content);
	}

	async writeRecord(record: ConflictRecord): Promise<void> {
		await this.files.writeFileAtomic(RECORD_PATH, `${JSON.stringify({ schemaVersion: 1, ...record }, null, 2)}\n`);
	}

	/** 記號檔在使用者的專案裡，內容不可信：名稱要是這裡產生的格式，備份也要讀得出來。 */
	async readRecord(): Promise<(ConflictRecord & { editor: WorkspaceDocument }) | undefined> {
		if (!this.hasRecord()) {return undefined;}
		try {
			const record = JSON.parse((await this.files.readBuffer(RECORD_PATH)).toString('utf8')) as Partial<ConflictRecord>;
			const { editorBackup, externalBackup } = record;
			if (!this.isOwnName('editor', editorBackup)) {throw new Error('Invalid conflict record');}
			const editor = JSON.parse((await this.files.readBuffer(this.pathOf(editorBackup))).toString('utf8')) as unknown;
			if (!isWorkspaceDocument(editor)) {throw new Error('Invalid conflict backup');}
			return {
				editorBackup,
				externalBackup: this.isOwnName('external', externalBackup) ? externalBackup : undefined,
				editor: normalizeWorkspaceDocumentBoard(editor),
			};
		} catch {
			log('Workspace conflict record could not be read; leaving the backups in place', 'warn');
			await this.deleteRecord();
			return undefined;
		}
	}

	async deleteRecord(): Promise<void> {
		await this.remove(RECORD_PATH);
	}

	async deleteBackup(name: string | undefined): Promise<void> {
		if (name) {await this.remove(this.pathOf(name));}
	}

	private isOwnName(side: ConflictSide, name: unknown): name is string {
		return isSafeBackupName(name) && name.startsWith(PREFIX[side]);
	}

	private pathOf(name: string): string {
		return `${BACKUP_DIR}/${name}.json`;
	}

	private async remove(relativePath: string): Promise<void> {
		try {
			if (this.files.fileExists(relativePath)) {await this.files.deleteFile(relativePath);}
		} catch {
			log('Workspace conflict cleanup failed', 'warn');
		}
	}
}
