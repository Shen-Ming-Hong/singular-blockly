/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHash } from 'crypto';
import * as vscode from 'vscode';
import {
	DEBOUNCE_MS,
	PREFIX_HEAD_LIMIT,
	PREFIX_LIMIT,
	SUFFIX_LIMIT,
	clipSuffix,
	isSuggestibleLineSuffix,
	joinHeadAndTail,
} from './academyAiProtocol';

export interface AcademySuggestionSource {
	/** Token to use, or undefined when suggestions must not be requested right now. */
	getTokenIfAllowed(): Promise<string | undefined>;
	suggest(token: string, prefix: string, suffix: string, signal: AbortSignal): Promise<string>;
	/** Called with any failure other than cancellation. */
	reportError(error: unknown): void;
}

export type AcademyDelay = (ms: number, token: vscode.CancellationToken) => Promise<void>;

const defaultDelay: AcademyDelay = (ms, token) =>
	new Promise(resolve => {
		const timer = setTimeout(done, ms);
		const subscription = token.onCancellationRequested(done);
		function done() {
			clearTimeout(timer);
			subscription.dispose();
			resolve();
		}
	});

function isAbortError(error: unknown): boolean {
	return error instanceof Error && error.name === 'AbortError';
}

function hashText(text: string): string {
	return createHash('sha256').update(text).digest('hex');
}

/** Where a suggestion was asked for: the document and the exact text before the cursor at that moment. */
interface SuggestionAnchor {
	uri: string;
	version: number;
	/** Offset of the cursor when the request was made; also the length of the text before it. */
	offset: number;
	/** SHA-256 of the text before the cursor, so only a hash is kept in memory. */
	prefixHash: string;
}

/** The last successful suggestion. One entry, memory only. */
interface CachedSuggestion extends SuggestionAnchor {
	text: string;
	/** Cursor offset the last time this entry was used; moving back from it means text was deleted. */
	lastOffset: number;
}

/**
 * Python grey-text suggestions: 300 ms debounce, one request at a time, newest wins.
 * Typing the start of the last suggestion reuses the rest of it at once, with no
 * debounce and no request, the way GitHub Copilot keeps ghost text while you type through it.
 */
export class AcademyAiInlineProvider implements vscode.InlineCompletionItemProvider {
	private sequence = 0;
	private inFlight?: AbortController;
	private cache?: CachedSuggestion;

	constructor(
		private readonly source: AcademySuggestionSource,
		private readonly delay: AcademyDelay = defaultDelay,
		private readonly debounceMs = DEBOUNCE_MS
	) {}

	async provideInlineCompletionItems(
		document: vscode.TextDocument,
		position: vscode.Position,
		context: vscode.InlineCompletionContext,
		token: vscode.CancellationToken
	): Promise<vscode.InlineCompletionItem[] | undefined> {
		const sequence = ++this.sequence;

		if (context.selectedCompletionInfo) {return undefined;}
		const lineSuffix = document.lineAt(position.line).text.slice(position.character);
		if (!isSuggestibleLineSuffix(lineSuffix)) {return undefined;}

		const cached = this.fromCache(document, position);
		if (cached) {return (await this.source.getTokenIfAllowed()) ? cached : undefined;}

		// A student asking on purpose (Alt+\ or a command) should not wait for the debounce.
		if (context.triggerKind !== vscode.InlineCompletionTriggerKind.Invoke) {
			await this.delay(this.debounceMs, token);
			if (token.isCancellationRequested || sequence !== this.sequence) {return undefined;}
			// A request that was still running may have answered while we waited.
			const late = this.fromCache(document, position);
			if (late) {return (await this.source.getTokenIfAllowed()) ? late : undefined;}
		}

		const bearer = await this.source.getTokenIfAllowed();
		if (!bearer || token.isCancellationRequested || sequence !== this.sequence) {return undefined;}

		// Only now is the older request superseded: until this point its answer could still be reused.
		this.inFlight?.abort();
		this.inFlight = undefined;

		const offset = document.offsetAt(position);
		const suffixEnd = document.positionAt(offset + SUFFIX_LIMIT + 1);
		const prefix = this.readPrefix(document, position, offset);
		const suffix = clipSuffix(document.getText(new vscode.Range(position, suffixEnd)));
		const anchor = this.anchorAt(document, position, offset);

		const controller = new AbortController();
		this.inFlight = controller;
		try {
			const text = await this.source.suggest(bearer, prefix, suffix, controller.signal);
			if (controller.signal.aborted || !text) {return undefined;}
			// Keep the answer even when VS Code has moved on; the next keystroke checks it against the document.
			this.cache = { ...anchor, text, lastOffset: anchor.offset };
			if (token.isCancellationRequested || sequence !== this.sequence) {return undefined;}
			return [new vscode.InlineCompletionItem(text, new vscode.Range(position, position))];
		} catch (error) {
			if (!isAbortError(error) && !controller.signal.aborted) {this.source.reportError(error);}
			return undefined;
		} finally {
			if (this.inFlight === controller) {this.inFlight = undefined;}
		}
	}

	private anchorAt(document: vscode.TextDocument, position: vscode.Position, offset: number): SuggestionAnchor {
		const before = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
		return { uri: document.uri.toString(), version: document.version, offset, prefixHash: hashText(before) };
	}

	/**
	 * Returns the rest of the cached suggestion when the text before the cursor is exactly the
	 * cached prefix plus the start of the suggestion. Anything else (deleting, moving the cursor,
	 * another file, the suggestion already typed out) clears the cache.
	 */
	private fromCache(document: vscode.TextDocument, position: vscode.Position): vscode.InlineCompletionItem[] | undefined {
		const cache = this.cache;
		if (!cache) {return undefined;}
		const offset = document.offsetAt(position);
		const typedLength = offset - cache.offset;
		if (
			document.uri.toString() !== cache.uri ||
			offset < cache.lastOffset ||
			typedLength < 0 ||
			typedLength >= cache.text.length
		) {
			this.cache = undefined;
			return undefined;
		}
		const anchorPosition = document.positionAt(cache.offset);
		const typed = document.getText(new vscode.Range(anchorPosition, position));
		// The same version means nothing was edited since the request, so the prefix needs no re-check.
		const prefixUnchanged =
			document.version === cache.version ||
			hashText(document.getText(new vscode.Range(new vscode.Position(0, 0), anchorPosition))) === cache.prefixHash;
		if (typed.length !== typedLength || !cache.text.startsWith(typed) || !prefixUnchanged) {
			this.cache = undefined;
			return undefined;
		}
		cache.lastOffset = offset;
		return [new vscode.InlineCompletionItem(cache.text.slice(typedLength), new vscode.Range(position, position))];
	}

	/** Reads only the slices that can be sent, so a long file is never copied whole. */
	private readPrefix(document: vscode.TextDocument, position: vscode.Position, offset: number): string {
		const start = new vscode.Position(0, 0);
		if (offset <= PREFIX_LIMIT) {return document.getText(new vscode.Range(start, position));}
		const head = document.getText(new vscode.Range(start, document.positionAt(PREFIX_HEAD_LIMIT)));
		const tailStart = document.positionAt(offset - PREFIX_LIMIT - 1);
		return joinHeadAndTail(head, document.getText(new vscode.Range(tailStart, position)));
	}

	dispose(): void {
		this.cache = undefined;
		this.inFlight?.abort();
		this.inFlight = undefined;
	}
}
