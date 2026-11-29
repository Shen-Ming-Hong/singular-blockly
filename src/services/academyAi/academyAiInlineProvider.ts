/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as vscode from 'vscode';
import { DEBOUNCE_MS, PREFIX_LIMIT, SUFFIX_LIMIT, clipPrefix, clipSuffix, isSuggestibleLineSuffix } from './academyAiProtocol';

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

/** Python grey-text suggestions: 300 ms debounce, one request at a time, newest wins. */
export class AcademyAiInlineProvider implements vscode.InlineCompletionItemProvider {
	private sequence = 0;
	private inFlight?: AbortController;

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
		// A newer keystroke supersedes any request still waiting on the network.
		this.inFlight?.abort();
		this.inFlight = undefined;

		if (context.selectedCompletionInfo) {return undefined;}
		const lineSuffix = document.lineAt(position.line).text.slice(position.character);
		if (!isSuggestibleLineSuffix(lineSuffix)) {return undefined;}

		await this.delay(this.debounceMs, token);
		if (token.isCancellationRequested || sequence !== this.sequence) {return undefined;}

		const bearer = await this.source.getTokenIfAllowed();
		if (!bearer || token.isCancellationRequested || sequence !== this.sequence) {return undefined;}

		const offset = document.offsetAt(position);
		const prefixStart = document.positionAt(Math.max(0, offset - PREFIX_LIMIT - 1));
		const suffixEnd = document.positionAt(offset + SUFFIX_LIMIT + 1);
		const prefix = clipPrefix(document.getText(new vscode.Range(prefixStart, position)));
		const suffix = clipSuffix(document.getText(new vscode.Range(position, suffixEnd)));

		const controller = new AbortController();
		this.inFlight = controller;
		const cancel = token.onCancellationRequested(() => controller.abort());
		try {
			const text = await this.source.suggest(bearer, prefix, suffix, controller.signal);
			if (controller.signal.aborted || sequence !== this.sequence || !text) {return undefined;}
			return [new vscode.InlineCompletionItem(text, new vscode.Range(position, position))];
		} catch (error) {
			if (!isAbortError(error) && !controller.signal.aborted) {this.source.reportError(error);}
			return undefined;
		} finally {
			cancel.dispose();
			if (this.inFlight === controller) {this.inFlight = undefined;}
		}
	}

	dispose(): void {
		this.inFlight?.abort();
		this.inFlight = undefined;
	}
}
