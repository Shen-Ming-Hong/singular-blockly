/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import type * as vscode from 'vscode';
import { log } from './logging';
import { checkPickedFolder, chooseManagedRuntimeFolder } from './managedRuntimeFolderPicker';

type Localizer = { getLocalizedMessage(key: string, fallback?: string, ...args: unknown[]): Promise<string> };

async function listFolder(target: string): Promise<string[] | null> {
	try {
		return await fs.promises.readdir(target);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {return null;}
		throw error;
	}
}

async function saveFolderSetting(api: typeof vscode, value: string): Promise<void> {
	// machine scope：只能寫在使用者設定
	await api.workspace.getConfiguration('singularBlockly.managedRuntime')
		.update('path', value, api.ConfigurationTarget.Global);
}

/**
 * Keep the student's non-empty folder and store a `SingularCore` folder inside
 * it instead. Falls back to the picker when that sub-folder is not usable.
 * The configuration listener then offers the window reload.
 */
export async function useManagedRuntimeSubfolderInVscode(
	api: typeof vscode,
	localizer: Localizer,
	currentRoot: string | undefined
): Promise<void> {
	try {
		if (currentRoot) {
			const result = await checkPickedFolder(currentRoot, { platform: process.platform, listFolder });
			if (result.ok && result.folder !== currentRoot) {
				await saveFolderSetting(api, result.folder);
				log('[managed-runtime] switched to sub-folder', 'info', { length: result.folder.length });
				return;
			}
		}
	} catch (error) {
		log('[managed-runtime] sub-folder check failed', 'warn', { code: (error as NodeJS.ErrnoException)?.code ?? 'unknown' });
	}
	await chooseManagedRuntimeFolderInVscode(api, localizer);
}

/** Wire the Singular Core folder picker to VS Code (spec 074 "Choose shorter folder"). */
export async function chooseManagedRuntimeFolderInVscode(
	api: typeof vscode,
	localizer: Localizer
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
			listFolder,
			updateSetting: async value => saveFolderSetting(api, value),
			showErrorMessage: async (message, ...actions) => api.window.showErrorMessage(message, ...actions),
		});
		log('[managed-runtime] folder picker finished', 'info', { saved: folder !== null, length: folder?.length ?? null });
	} catch (error) {
		log('[managed-runtime] folder picker failed', 'warn', { code: (error as NodeJS.ErrnoException)?.code ?? 'unknown' });
		await api.commands.executeCommand('workbench.action.openSettings', 'singularBlockly.managedRuntime.path');
	}
}
