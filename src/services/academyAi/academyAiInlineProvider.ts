/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHash } from 'crypto';
import * as vscode from 'vscode';
import { AcademyAiError } from './academyAiClient';
import {
	DEBOUNCE_MS,
	PREFETCH_PAUSE_MS,
	PREFIX_HEAD_LIMIT,
	PREFIX_LIMIT,
	SUFFIX_LIMIT,
	clipSuffix,
	formatTimingHeader,
	isSuggestibleLineSuffix,
	joinHeadAndTail,
	type AcademySuggestOptions,
	type AcademySuggestReply,
	type AcademyTimingReport,
} from './academyAiProtocol';

export interface AcademySuggestionSource {
	/** Token to use, or undefined when suggestions must not be requested right now. */
	getTokenIfAllowed(): Promise<string | undefined>;
	suggest(
		token: string,
		prefix: string,
		suffix: string,
		signal: AbortSignal,
		options?: AcademySuggestOptions
	): Promise<string | AcademySuggestReply>;
	/** Called with any failure other than cancellation. */
	reportError(error: unknown): void;
}

export type AcademyDelay = (ms: number, token: vscode.CancellationToken) => Promise<void>;

/**
 * Where shown grey text came from: the network, typing through it, a prefetch hit, a late answer,
 * or an earlier answer for exactly the same text (after deleting back, or reselecting in the suggest widget).
 */
export type AcademyTimingSource = 'net' | 'cache' | 'prefetch' | 'late' | 'recent';

/** Earlier answers kept per exact request, so the same text always gets the same grey text. Memory only. */
export const RECENT_SUGGESTION_LIMIT = 32;

/** From the provider being called to grey text being returned. Memory only. */
export interface AcademyTimingSample {
	src: AcademyTimingSource;
	total: number;
	/** `net` only: time spent before the request went out, time on the network, and the platform's own total. */
	wait?: number;
	net?: number;
	srv?: number;
}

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

/** The suggestion for the text after the shown one, asked for in the background. One entry, memory only. */
interface PrefetchEntry {
	uri: string;
	/** Length of the text before the cursor once the shown suggestion is accepted. */
	offset: number;
	/** SHA-256 of that text. */
	prefixHash: string;
	controller: AbortController;
	/** Set once the answer is in ('' when there was none). */
	text?: string;
	/** Never rejects; resolves to the text, or undefined when there is none. */
	promise: Promise<string | undefined>;
}

/** One key per exact request body: the same prefix and suffix always map to the same entry. */
function requestKey(prefix: string, suffix: string): string {
	return hashText(`${prefix.length}:${prefix}${suffix}`);
}

function replyOf(reply: string | AcademySuggestReply): AcademySuggestReply {
	return typeof reply === 'string' ? { text: reply } : reply;
}

/**
 * Python grey-text suggestions: 100 ms debounce, one request at a time, newest wins.
 * Typing the start of the last suggestion reuses the rest of it at once, with no
 * debounce and no request, the way GitHub Copilot keeps ghost text while you type through it.
 * While a suggestion is shown, the one after it is fetched in the background, so accepting
 * it with Tab shows the next part at once. Answers are remembered per exact request, so deleting
 * back to earlier text shows the same suggestion again without asking.
 * While the suggest widget is open (typing a word opens it), the grey text continues the selected
 * item, the way VS Code requires and GitHub Copilot does, instead of waiting for the widget to close.
 */
export class AcademyAiInlineProvider implements vscode.InlineCompletionItemProvider {
	private sequence = 0;
	private inFlight?: AbortController;
	private cache?: CachedSuggestion;
	private prefetch?: PrefetchEntry;
	private prefetchPausedUntil = 0;
	/** Answers by `requestKey`, oldest first. */
	private readonly recent = new Map<string, string>();
	/** Last network suggestion that was shown and not yet reported, with reuse counts since the last report. */
	private pendingNet?: Omit<AcademyTimingReport, 'hits' | 'prefetchHits'>;
	private hits = 0;
	private prefetchHits = 0;
	/** Most recent shown suggestion's timing; memory only, for diagnostics and tests. */
	lastTiming?: AcademyTimingSample;

	constructor(
		private readonly source: AcademySuggestionSource,
		private readonly delay: AcademyDelay = defaultDelay,
		private readonly debounceMs = DEBOUNCE_MS,
		private readonly now: () => number = Date.now
	) {}

	async provideInlineCompletionItems(
		document: vscode.TextDocument,
		position: vscode.Position,
		context: vscode.InlineCompletionContext,
		token: vscode.CancellationToken
	): Promise<vscode.InlineCompletionItem[] | undefined> {
		const started = this.now();
		const sequence = ++this.sequence;

		const selected = context.selectedCompletionInfo;
		if (selected) {return this.provideBesideWidget(document, position, selected, context, token, started, sequence);}
		const lineSuffix = document.lineAt(position.line).text.slice(position.character);
		if (!isSuggestibleLineSuffix(lineSuffix)) {return undefined;}

		const offset = document.offsetAt(position);
		const prefetched = this.matchingPrefetch(document, position, offset);
		if (prefetched) {
			// Accepted with Tab (or typed out): the next part is ready, or already on its way.
			const text = prefetched.text ?? (await prefetched.promise);
			if (token.isCancellationRequested || sequence !== this.sequence) {return undefined;}
			if (this.prefetch === prefetched) {this.prefetch = undefined;}
			if (text) {
				if (!(await this.source.getTokenIfAllowed())) {return undefined;}
				this.cache = { ...this.anchorAt(document, position, offset), text, lastOffset: offset };
				this.prefetchHits += 1;
				this.record({ src: 'prefetch', total: this.now() - started });
				this.startPrefetch(document, position, offset, text, this.readSuffix(document, position, offset));
				return [new vscode.InlineCompletionItem(text, new vscode.Range(position, position))];
			}
		}

		const cached = this.fromCache(document, position);
		if (cached) {
			if (!(await this.source.getTokenIfAllowed())) {return undefined;}
			this.hits += 1;
			this.record({ src: 'cache', total: this.now() - started });
			return cached;
		}
		// Typed something other than the suggestion, deleted, or switched files: the prefetch no longer fits.
		this.clearPrefetch();

		const prefix = this.readPrefix(document, position, offset);
		const suffix = this.readSuffix(document, position, offset);
		const key = requestKey(prefix, suffix);
		const anchor = this.anchorAt(document, position, offset);
		const show = (text: string): vscode.InlineCompletionItem[] => {
			this.cache = { ...anchor, text, lastOffset: offset };
			this.startPrefetch(document, position, offset, text, suffix);
			return [new vscode.InlineCompletionItem(text, new vscode.Range(position, position))];
		};

		if (this.recent.has(key)) {
			const remembered = await this.fromRecent(key, started, 'recent');
			// A newer keystroke may have come in while the token was checked; its call owns the cache and prefetch now.
			if (!remembered || token.isCancellationRequested || sequence !== this.sequence) {return undefined;}
			return show(remembered);
		}

		if (!(await this.debounce(context, token, sequence))) {return undefined;}
		// A request that was still running may have answered while we waited.
		const late = this.fromCache(document, position);
		if (late) {
			if (!(await this.source.getTokenIfAllowed())) {return undefined;}
			this.record({ src: 'late', total: this.now() - started });
			return late;
		}
		const lateSame = await this.fromRecent(key, started, 'late');
		if (lateSame) {return show(lateSame);}

		const text = await this.request(prefix, suffix, key, token, sequence, started, anchor);
		return text ? show(text) : undefined;
	}

	/**
	 * The suggest widget is open, so VS Code shows grey text only when it starts with the selected
	 * item's text and replaces the same range. The suggestion is asked for as if that item were
	 * already accepted, the same way GitHub Copilot handles `selectedCompletionInfo`.
	 */
	private async provideBesideWidget(
		document: vscode.TextDocument,
		position: vscode.Position,
		selected: vscode.SelectedCompletionInfo,
		context: vscode.InlineCompletionContext,
		token: vscode.CancellationToken,
		started: number,
		sequence: number
	): Promise<vscode.InlineCompletionItem[] | undefined> {
		const { range } = selected;
		if (range.start.line !== position.line || range.end.line !== position.line || range.end.isBefore(position)) {return undefined;}
		if (!isSuggestibleLineSuffix(document.lineAt(position.line).text.slice(range.end.character))) {return undefined;}
		const show = (rest: string) => [new vscode.InlineCompletionItem(selected.text + rest, range)];

		// Typing through grey text can open the widget; keep the rest of that suggestion when it still fits.
		const through = this.restAfterSelected(document, range.start, selected.text);
		if (through) {
			if (!(await this.source.getTokenIfAllowed())) {return undefined;}
			this.hits += 1;
			this.record({ src: 'cache', total: this.now() - started });
			return show(through);
		}

		const startOffset = document.offsetAt(range.start);
		const prefix = this.readPrefix(document, range.start, startOffset, selected.text);
		const suffix = this.readSuffix(document, range.end, document.offsetAt(range.end));
		const key = requestKey(prefix, suffix);

		if (this.recent.has(key)) {
			const remembered = await this.fromRecent(key, started, 'recent');
			// A newer keystroke may have come in while the token was checked; its call owns the cache and prefetch now.
			if (!remembered || token.isCancellationRequested || sequence !== this.sequence) {return undefined;}
			return show(remembered);
		}
		if (!(await this.debounce(context, token, sequence))) {return undefined;}
		const lateSame = await this.fromRecent(key, started, 'late');
		if (lateSame) {return show(lateSame);}
		const text = await this.request(prefix, suffix, key, token, sequence, started);
		return text ? show(text) : undefined;
	}

	/** Waits out the debounce unless the student asked on purpose (Alt+\ or a command); false when superseded. */
	private async debounce(context: vscode.InlineCompletionContext, token: vscode.CancellationToken, sequence: number): Promise<boolean> {
		if (context.triggerKind === vscode.InlineCompletionTriggerKind.Invoke) {return true;}
		await this.delay(this.debounceMs, token);
		return !token.isCancellationRequested && sequence === this.sequence;
	}

	/** The earlier answer for exactly this request, counted as a reuse; undefined when there is none or suggestions are off. */
	private async fromRecent(key: string, started: number, src: AcademyTimingSource): Promise<string | undefined> {
		const text = this.recent.get(key);
		if (!text) {return undefined;}
		if (!(await this.source.getTokenIfAllowed())) {return undefined;}
		this.remember(key, text);
		this.hits += 1;
		this.record({ src, total: this.now() - started });
		return text;
	}

	private remember(key: string, text: string): void {
		this.recent.delete(key);
		this.recent.set(key, text);
		while (this.recent.size > RECENT_SUGGESTION_LIMIT) {
			const oldest = this.recent.keys().next().value;
			if (oldest === undefined) {break;}
			this.recent.delete(oldest);
		}
	}

	/**
	 * The rest of the type-through suggestion when the text before the widget's range plus the
	 * selected item is a start of it. Leaves the entry as it is, since the item is not typed yet.
	 */
	private restAfterSelected(document: vscode.TextDocument, rangeStart: vscode.Position, selectedText: string): string | undefined {
		const cache = this.cache;
		if (!cache || document.uri.toString() !== cache.uri) {return undefined;}
		const startOffset = document.offsetAt(rangeStart);
		if (startOffset < cache.offset) {return undefined;}
		const anchorPosition = document.positionAt(cache.offset);
		const typed = document.getText(new vscode.Range(anchorPosition, rangeStart)) + selectedText;
		if (typed.length >= cache.text.length || !cache.text.startsWith(typed)) {return undefined;}
		const prefixUnchanged =
			document.version === cache.version ||
			hashText(document.getText(new vscode.Range(new vscode.Position(0, 0), anchorPosition))) === cache.prefixHash;
		return prefixUnchanged ? cache.text.slice(typed.length) : undefined;
	}

	/** Sends one request; only now is an older one superseded, since until here its answer could still be reused. */
	private async request(
		prefix: string,
		suffix: string,
		key: string,
		token: vscode.CancellationToken,
		sequence: number,
		started: number,
		/** Where typing through the answer starts; none beside the suggest widget, whose text is not in the document yet. */
		anchor?: SuggestionAnchor
	): Promise<string | undefined> {
		const bearer = await this.source.getTokenIfAllowed();
		if (!bearer || token.isCancellationRequested || sequence !== this.sequence) {return undefined;}

		this.inFlight?.abort();
		this.inFlight = undefined;

		const controller = new AbortController();
		this.inFlight = controller;
		const timing = this.takeTimingReport();
		const sentAt = this.now();
		try {
			const reply = replyOf(await this.source.suggest(bearer, prefix, suffix, controller.signal, timing ? { timing } : {}));
			const answeredAt = this.now();
			const text = reply.text;
			if (controller.signal.aborted || !text) {return undefined;}
			// Keep the answer even when VS Code has moved on; the next keystroke checks it against the document.
			this.remember(key, text);
			if (anchor) {this.cache = { ...anchor, text, lastOffset: anchor.offset };}
			if (token.isCancellationRequested || sequence !== this.sequence) {return undefined;}
			const sample: AcademyTimingSample = {
				src: 'net',
				total: answeredAt - started,
				wait: sentAt - started,
				net: answeredAt - sentAt,
				...(reply.serverMs === undefined ? {} : { srv: reply.serverMs }),
			};
			this.record(sample);
			this.pendingNet = { total: sample.total, wait: sample.wait ?? 0, net: sample.net ?? 0, srv: sample.srv };
			return text;
		} catch (error) {
			if (!isAbortError(error) && !controller.signal.aborted) {this.source.reportError(error);}
			return undefined;
		} finally {
			if (this.inFlight === controller) {this.inFlight = undefined;}
		}
	}

	private record(sample: AcademyTimingSample): void {
		this.lastTiming = sample;
	}

	/** The `X-Singular-Timing` value for the next network request, or undefined; counts restart once taken. */
	private takeTimingReport(): string | undefined {
		const net = this.pendingNet;
		if (!net) {return undefined;}
		const header = formatTimingHeader({ ...net, hits: this.hits, prefetchHits: this.prefetchHits });
		this.pendingNet = undefined;
		this.hits = 0;
		this.prefetchHits = 0;
		return header;
	}

	/** The prefetch made for exactly this text before the cursor, if there is one. */
	private matchingPrefetch(document: vscode.TextDocument, position: vscode.Position, offset: number): PrefetchEntry | undefined {
		const entry = this.prefetch;
		if (!entry || entry.uri !== document.uri.toString() || entry.offset !== offset) {return undefined;}
		const before = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
		return hashText(before) === entry.prefixHash ? entry : undefined;
	}

	/** Asks, in the background, what comes after `shown` once it is accepted. At most one at a time. */
	private startPrefetch(document: vscode.TextDocument, position: vscode.Position, offset: number, shown: string, suffix: string): void {
		this.clearPrefetch();
		if (this.now() < this.prefetchPausedUntil) {return;}
		const before = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
		const entry: PrefetchEntry = {
			uri: document.uri.toString(),
			offset: offset + shown.length,
			prefixHash: hashText(before + shown),
			controller: new AbortController(),
			promise: Promise.resolve(undefined),
		};
		const prefix = this.readPrefix(document, position, offset, shown);
		this.prefetch = entry;
		entry.promise = this.runPrefetch(entry, prefix, suffix);
	}

	/** Failures, rate limits and empty answers stay quiet: no message and no error status. */
	private async runPrefetch(entry: PrefetchEntry, prefix: string, suffix: string): Promise<string | undefined> {
		const { signal } = entry.controller;
		try {
			const bearer = await this.source.getTokenIfAllowed();
			if (!bearer || signal.aborted) {return this.dropPrefetch(entry);}
			const { text } = replyOf(await this.source.suggest(bearer, prefix, suffix, signal, { prefetch: true }));
			if (signal.aborted) {return undefined;}
			entry.text = text;
			if (text) {this.remember(requestKey(prefix, suffix), text);}
			return text ? text : this.dropPrefetch(entry);
		} catch (error) {
			if (error instanceof AcademyAiError && error.info.status === 429) {
				this.prefetchPausedUntil = this.now() + PREFETCH_PAUSE_MS;
			}
			return this.dropPrefetch(entry);
		}
	}

	private dropPrefetch(entry: PrefetchEntry): undefined {
		entry.text = '';
		if (this.prefetch === entry) {this.prefetch = undefined;}
		return undefined;
	}

	private clearPrefetch(): void {
		this.prefetch?.controller.abort();
		this.prefetch = undefined;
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

	/**
	 * Reads only the slices that can be sent, so a long file is never copied whole.
	 * `extra` is text treated as already typed at the cursor (the suggestion being prefetched past).
	 */
	private readPrefix(document: vscode.TextDocument, position: vscode.Position, offset: number, extra = ''): string {
		const start = new vscode.Position(0, 0);
		const total = offset + extra.length;
		if (total <= PREFIX_LIMIT) {return document.getText(new vscode.Range(start, position)) + extra;}
		// extra is at most SUGGESTION_TEXT_LIMIT, so the cursor is well past the head and the tail starts before it.
		const head = document.getText(new vscode.Range(start, document.positionAt(PREFIX_HEAD_LIMIT)));
		const tailStart = document.positionAt(Math.max(0, total - PREFIX_LIMIT - 1));
		return joinHeadAndTail(head, document.getText(new vscode.Range(tailStart, position)) + extra);
	}

	private readSuffix(document: vscode.TextDocument, position: vscode.Position, offset: number): string {
		const suffixEnd = document.positionAt(offset + SUFFIX_LIMIT + 1);
		return clipSuffix(document.getText(new vscode.Range(position, suffixEnd)));
	}

	dispose(): void {
		this.cache = undefined;
		this.recent.clear();
		this.clearPrefetch();
		this.inFlight?.abort();
		this.inFlight = undefined;
	}
}
