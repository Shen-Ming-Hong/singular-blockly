/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { WorkspaceDocument } from '../types/workspaceValidation';

/** 程式拆成一筆一筆的內容（每塊積木、變數、開發板…），不含座標與縮放，用來比較兩份程式改了哪裡。 */
export type WorkspaceParts = ReadonlyMap<string, string>;

const BLOCK_PREFIX = 'block:';
/** AI 從讀檔到寫檔的常見上限；外部內容帶著這段時間內被改掉的舊積木，就是根據舊版本寫的 */
export const STALE_BASE_WINDOW_MS = 5 * 60_000;
/** 同一塊兩邊都改、又沒有其他線索時，只有幾乎同時才當成衝突 */
export const SAME_BLOCK_WINDOW_MS = 30_000;

/** 鍵的順序不影響結果的 JSON */
function stable(value: unknown): string {
	return JSON.stringify(value, (_key, item) =>
		item && typeof item === 'object' && !Array.isArray(item)
			? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
			: item
	) ?? '';
}

function shadowValue(shadow: any): unknown {
	return shadow && typeof shadow === 'object'
		? [shadow.type, shadow.fields, shadow.extraState, Object.entries(shadow.inputs || {}).map(([name, input]: [string, any]) => [name, shadowValue(input?.shadow)])]
		: null;
}

export function collectParts(document: WorkspaceDocument): WorkspaceParts {
	const parts = new Map<string, string>();
	const workspace = document.workspace as any;
	parts.set('board', document.board);

	const stack: Array<{ block: any; at: string }> = [];
	const topBlocks = Array.isArray(workspace?.blocks?.blocks) ? workspace.blocks.blocks : [];
	topBlocks.forEach((block: any) => stack.push({ block, at: '' }));
	while (stack.length) {
		const { block, at } = stack.pop()!;
		if (!block || typeof block !== 'object') {continue;}
		let id = typeof block.id === 'string' ? block.id : `${at || 'top'}?${block.type}`;
		while (parts.has(BLOCK_PREFIX + id)) {id += '+';}
		const shadows: unknown[] = [];
		for (const [name, input] of Object.entries<any>(block.inputs || {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
			if (input?.block) {stack.push({ block: input.block, at: `${id}/${name}` });}
			else if (input?.shadow) {shadows.push([name, shadowValue(input.shadow)]);}
		}
		if (block.next?.block) {stack.push({ block: block.next.block, at: `${id}/next` });}
		parts.set(BLOCK_PREFIX + id, stable([
			block.type, at, block.fields, block.extraState, shadows, block.data, block.enabled, block.disabledReasons, block.icons,
		]));
	}

	for (const variable of Array.isArray(workspace?.variables) ? workspace.variables : []) {
		parts.set(`variable:${variable?.id}`, stable([variable?.name, variable?.type]));
	}
	if (workspace?.customBlocks !== undefined) {parts.set('blockPacks', stable(workspace.customBlocks));}
	const controls = (document.txtVirtualControls as any)?.controls;
	for (const control of document.board === 'txt' && Array.isArray(controls) ? controls : []) {
		parts.set(`control:${control?.stableId}`, stable(control));
	}
	return parts;
}

function changedKeys(before: WorkspaceParts, after: WorkspaceParts): string[] {
	const keys = [...after].filter(([key, value]) => before.get(key) !== value).map(([key]) => key);
	for (const key of before.keys()) {
		if (!after.has(key)) {keys.push(key);}
	}
	return keys;
}

export function sameParts(a: WorkspaceParts, b: WorkspaceParts): boolean {
	return a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);
}

/** 給使用者看的數字：新增、刪除或改過的積木有幾塊；不是積木的改動（變數、開發板）至少算 1 */
export function countChanges(before: WorkspaceParts, after: WorkspaceParts): number {
	const keys = changedKeys(before, after);
	return keys.filter(key => key.startsWith(BLOCK_PREFIX)).length || keys.length;
}

/** 編輯器最近存過的修改，用來判斷外部寫入的內容是不是根據使用者修改之前的版本。 */
export class WorkspaceEditHistory {
	private edits: Array<{ at: number; before: Map<string, string | undefined> }> = [];
	/** 上次載入外部內容之後，使用者有沒有（或可能）改過程式，不受時間限制 */
	private edited = false;

	get hasEdits(): boolean {
		return this.edited;
	}

	record(before: WorkspaceParts, after: WorkspaceParts, at: number): void {
		const keys = changedKeys(before, after);
		if (!keys.length) {return;}
		this.edited = true;
		this.edits = this.edits.filter(edit => at - edit.at <= STALE_BASE_WINDOW_MS);
		this.edits.push({ at, before: new Map(keys.map(key => [key, before.get(key)])) });
	}

	/** 剛開啟：不知道開啟之前使用者改過什麼 */
	reset(): void {
		this.edits = [];
		this.edited = true;
	}

	clear(): void {
		this.edits = [];
		this.edited = false;
	}

	/**
	 * 外部內容若是根據較早的版本，回傳那個版本（當作兩邊的共同基準）；看不出來就回傳 undefined。
	 * 從最新的修改往回倒推，每退一步就看使用者改過的地方，外部內容像舊的還是像新的。
	 */
	findStaleBase(current: WorkspaceParts, external: WorkspaceParts, now: number): WorkspaceParts | undefined {
		const base = new Map(current);
		const touched = new Set<string>();
		let found: WorkspaceParts | undefined;
		let foundScore = 0;
		for (let index = this.edits.length - 1; index >= 0; index--) {
			const edit = this.edits[index];
			if (now - edit.at > STALE_BASE_WINDOW_MS) {break;}
			for (const [key, value] of edit.before) {
				touched.add(key);
				if (value === undefined) {base.delete(key);} else {base.set(key, value);}
			}
			// 和那個版本完全一樣：是刻意改回去（例如 git 還原），不是同時修改
			if (sameParts(base, external)) {return undefined;}
			let old = 0;
			let fresh = 0;
			let other = 0;
			for (const key of touched) {
				const value = external.get(key);
				const [before, after] = [base.get(key), current.get(key)];
				if (before === after) {continue;}
				if (value === before) {old++;} else if (value === after) {fresh++;} else {other++;}
			}
			// 退得越準，像舊版本的地方越多：留下最像的那一個
			if (old - fresh > foundScore && this.keepsMostBlocks(base, external)) {
				found = new Map(base);
				foundScore = old - fresh;
			} else if (!found && fresh === 0 && old + other > 0 && now - edit.at <= SAME_BLOCK_WINDOW_MS) {
				found = new Map(base);
			}
		}
		return found;
	}

	/** 整份重寫（連積木 id 都換掉）時，少了哪一塊不代表它讀的是舊版本 */
	private keepsMostBlocks(base: WorkspaceParts, external: WorkspaceParts): boolean {
		const blocks = [...base.keys()].filter(key => key.startsWith(BLOCK_PREFIX));
		return blocks.filter(key => external.has(key)).length * 2 >= blocks.length;
	}
}
