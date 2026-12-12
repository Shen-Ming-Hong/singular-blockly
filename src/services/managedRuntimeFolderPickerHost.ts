/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import type * as vscode from 'vscode';
import { log } from './logging';
import { chooseManagedRuntimeFolder } from './managedRuntimeFolderPicker';

/** Wire the Singular Core folder picker to VS Code (spec 074 "Choose shorter folder"). */
export async function chooseManagedRuntimeFolderInVscode(
	api: typeof vscode,
	localizer: { getLocalizedMessage(key: string, fallback?: string, ...args: unknown[]): Promise<string> }
): Promise<void> {
	try {
		const folder = await chooseManagedRuntimeFolder({
			platform: process.platform,
			localizer,
			showOpenDialog: async ({ title, openLabel }) => {
				const picked = await api.window.showOpenDialog({
					title,
					openLabel,
					canSelectFiles: false,
					canSelectFolders: true,
					canSelectMany: false,
				});
				return picked?.[0]?.fsPath;
			},
			listFolder: async target => {
				try {
					return await fs.promises.readdir(target);
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code === 'ENOENT') {return null;}
					throw error;
				}
			},
			updateSetting: async value => {
				// machine scope：只能寫在使用者設定
				await api.workspace.getConfiguration('singularBlockly.managedRuntime')
					.update('path', value, api.ConfigurationTarget.Global);
			},
			showErrorMessage: async (message, ...actions) => api.window.showErrorMessage(message, ...actions),
		});
		log('[managed-runtime] folder picker finished', 'info', { saved: folder !== null, length: folder?.length ?? null });
	} catch (error) {
		log('[managed-runtime] folder picker failed', 'warn', { code: (error as NodeJS.ErrnoException)?.code ?? 'unknown' });
		await api.commands.executeCommand('workbench.action.openSettings', 'singularBlockly.managedRuntime.path');
	}
}
