/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'path';
import { ROOT_OWNERSHIP_MARKER, resolveManagedRuntimeRoot } from './managedRuntimeStorage';
import { checkWorkRootBudget, isShortPathEligible, WORK_ROOT_MAX_LENGTH } from './managedRuntimeWorkRoot';

/** Sub-folder used when the chosen folder is a drive root or already holds other files. */
export const MANAGED_RUNTIME_SUBFOLDER = 'SingularCore';
/** Longest Singular Core folder whose `pio` work root still fits the Windows budget (spec 074). */
export const MANAGED_RUNTIME_FOLDER_MAX_LENGTH = WORK_ROOT_MAX_LENGTH - '\\pio'.length;

export type FolderCheck = { ok: true; folder: string } | { ok: false; reason: 'unsuitable' | 'not-empty' };

/**
 * Decide which folder to store for a folder the user picked. A drive root or a
 * folder that already holds other files gets a `SingularCore` sub-folder, so a
 * student who picks `C:\` or `D:\Projects` still ends up with a usable folder.
 */
export async function checkPickedFolder(
	picked: string,
	options: { platform: NodeJS.Platform; listFolder(target: string): Promise<string[] | null> }
): Promise<FolderCheck> {
	const api = options.platform === 'win32' ? path.win32 : path.posix;
	const usable = async (candidate: string): Promise<FolderCheck | null> => {
		let resolved: string;
		try {
			resolved = resolveManagedRuntimeRoot(options.platform === 'win32' ? 'C:\\unused' : '/unused', candidate, options.platform);
		} catch {
			return null;
		}
		if (options.platform === 'win32' && (!isShortPathEligible(resolved) || !checkWorkRootBudget(api.join(resolved, 'pio')).ok)) {
			return { ok: false, reason: 'unsuitable' };
		}
		const entries = await options.listFolder(resolved);
		if (entries === null || entries.length === 0 || entries.includes(ROOT_OWNERSHIP_MARKER)) {
			return { ok: true, folder: resolved };
		}
		return { ok: false, reason: 'not-empty' };
	};
	const direct = await usable(picked);
	if (direct?.ok) {return direct;}
	if (direct?.reason === 'unsuitable') {return direct;}
	const nested = await usable(api.join(picked, MANAGED_RUNTIME_SUBFOLDER));
	return nested ?? { ok: false, reason: 'unsuitable' };
}

export interface ManagedRuntimeFolderPickerUi {
	platform: NodeJS.Platform;
	localizer: { getLocalizedMessage(key: string, fallback?: string, ...args: unknown[]): Promise<string> };
	showOpenDialog(options: { title: string; openLabel: string }): Promise<string | undefined>;
	listFolder(target: string): Promise<string[] | null>;
	updateSetting(folder: string): Promise<void>;
	showErrorMessage(message: string, ...actions: string[]): Promise<string | undefined>;
}

/**
 * Open the system folder picker and store a usable Singular Core folder.
 * The configuration listener then offers the window reload.
 */
export async function chooseManagedRuntimeFolder(ui: ManagedRuntimeFolderPickerUi): Promise<string | null> {
	const [title, openLabel] = await Promise.all([
		ui.localizer.getLocalizedMessage('MANAGED_RUNTIME_PICKER_TITLE', 'Choose a short local folder for Singular Core'),
		ui.localizer.getLocalizedMessage('MANAGED_RUNTIME_PICKER_OPEN_LABEL', 'Use this folder'),
	]);
	for (let attempt = 0; attempt < 5; attempt++) {
		const picked = await ui.showOpenDialog({ title, openLabel });
		if (!picked) {return null;}
		const result = await checkPickedFolder(picked, { platform: ui.platform, listFolder: ui.listFolder });
		if (result.ok) {
			await ui.updateSetting(result.folder);
			return result.folder;
		}
		const [message, chooseAgain] = await Promise.all([
			result.reason === 'not-empty'
				? ui.localizer.getLocalizedMessage(
					'MANAGED_RUNTIME_PATH_NOT_EMPTY',
					'The Singular Core folder already contains other files. Choose an empty folder, for example C:\\SingularCore. The provider Core was not changed.'
				)
				: ui.localizer.getLocalizedMessage(
					'MANAGED_RUNTIME_PICKER_UNSUITABLE',
					'This folder cannot be used. Choose a folder on this computer whose path has at most {0} characters and only English letters, numbers, and symbols, for example C:\\SingularCore.',
					String(MANAGED_RUNTIME_FOLDER_MAX_LENGTH)
				),
			ui.localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_CHOOSE_AGAIN', 'Choose again'),
		]);
		if (await ui.showErrorMessage(message, chooseAgain) !== chooseAgain) {return null;}
	}
	return null;
}
