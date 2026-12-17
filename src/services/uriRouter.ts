/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as vscode from 'vscode';
import { log } from './logging';

/** Handles one URI path such as `/academy-auth` or `/import`. */
export type UriRouteHandler = (uri: vscode.Uri) => void | Promise<void>;

/**
 * VS Code allows one URI handler per extension, so every `vscode://Singular-Ray.singular-blockly/<path>`
 * link goes through this router. Each feature owns its own path and its own on/off checks; turning one
 * feature off (for example Academy AI) never blocks another path.
 */
export class UriRouter implements vscode.UriHandler {
	private readonly routes = new Map<string, UriRouteHandler>();

	/** Registers a handler for an exact path (case-insensitive). Returns a disposable that removes it. */
	register(path: string, handler: UriRouteHandler): vscode.Disposable {
		const key = UriRouter.normalize(path);
		if (this.routes.has(key)) {
			throw new Error(`URI route already registered: ${key}`);
		}
		this.routes.set(key, handler);
		return { dispose: () => { if (this.routes.get(key) === handler) {this.routes.delete(key);} } };
	}

	async handleUri(uri: vscode.Uri): Promise<void> {
		const key = UriRouter.normalize(uri.path);
		const handler = this.routes.get(key);
		if (!handler) {
			// The query may carry codes or URLs; log the path only.
			log('[uri] Ignored link with an unknown path', 'info', { path: key.slice(0, 64) });
			return;
		}
		try {
			await handler(uri);
		} catch (error) {
			log('[uri] Link handler failed', 'warn', { path: key, name: error instanceof Error ? error.name : 'unknown' });
		}
	}

	private static normalize(path: string): string {
		const trimmed = path.replace(/\/+$/, '');
		return (trimmed.startsWith('/') ? trimmed : `/${trimmed}`).toLowerCase();
	}
}
