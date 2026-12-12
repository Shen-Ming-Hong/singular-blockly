/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as sinon from 'sinon';
import { checkPickedFolder, chooseManagedRuntimeFolder, MANAGED_RUNTIME_FOLDER_MAX_LENGTH } from '../../services/managedRuntimeFolderPicker';

function lister(folders: Record<string, string[]>) {
	return async (target: string) => folders[target.toLowerCase()] ?? null;
}

suite('Singular Core folder picker', () => {
	test('uses an empty or missing folder as chosen', async () => {
		assert.deepStrictEqual(
			await checkPickedFolder('C:\\singular', { platform: 'win32', listFolder: lister({ 'c:\\singular': [] }) }),
			{ ok: true, folder: 'C:\\singular' }
		);
		assert.deepStrictEqual(
			await checkPickedFolder('D:\\new', { platform: 'win32', listFolder: lister({}) }),
			{ ok: true, folder: 'D:\\new' }
		);
	});

	test('keeps a folder Singular Core already owns', async () => {
		assert.deepStrictEqual(
			await checkPickedFolder('C:\\singular', {
				platform: 'win32',
				listFolder: lister({ 'c:\\singular': ['.singular-managed-runtime-root.json', 'versions'] }),
			}),
			{ ok: true, folder: 'C:\\singular' }
		);
	});

	test('adds a SingularCore sub-folder for a drive root or a folder with other files', async () => {
		assert.deepStrictEqual(
			await checkPickedFolder('C:\\', { platform: 'win32', listFolder: lister({ 'c:\\': ['Windows'] }) }),
			{ ok: true, folder: 'C:\\SingularCore' }
		);
		assert.deepStrictEqual(
			await checkPickedFolder('D:\\Projects', { platform: 'win32', listFolder: lister({ 'd:\\projects': ['robot'] }) }),
			{ ok: true, folder: 'D:\\Projects\\SingularCore' }
		);
		assert.deepStrictEqual(
			await checkPickedFolder('D:\\Projects', {
				platform: 'win32',
				listFolder: lister({ 'd:\\projects': ['robot'], 'd:\\projects\\singularcore': ['notes.txt'] }),
			}),
			{ ok: false, reason: 'not-empty' }
		);
		assert.deepStrictEqual(
			await checkPickedFolder('C:\\Core', { platform: 'win32', listFolder: lister({ 'c:\\core': ['desktop.ini'] }) }),
			{ ok: true, folder: 'C:\\Core' }
		);
	});

	test('rejects long, non-ASCII, or network folders on Windows', async () => {
		const long = `C:\\${'a'.repeat(MANAGED_RUNTIME_FOLDER_MAX_LENGTH)}`;
		for (const picked of [long, 'C:\\Users\\學生\\core', '\\\\server\\share\\core']) {
			assert.deepStrictEqual(
				await checkPickedFolder(picked, { platform: 'win32', listFolder: lister({}) }),
				{ ok: false, reason: 'unsuitable' },
				picked
			);
		}
		assert.strictEqual((await checkPickedFolder(`C:\\${'a'.repeat(MANAGED_RUNTIME_FOLDER_MAX_LENGTH - 3)}`, {
			platform: 'win32', listFolder: lister({}),
		})).ok, true);
	});

	test('stores the picked folder, and lets the user choose again after a bad pick', async () => {
		const showOpenDialog = sinon.stub();
		showOpenDialog.onFirstCall().resolves('C:\\Users\\學生\\core');
		showOpenDialog.onSecondCall().resolves('C:\\singular');
		const updateSetting = sinon.stub().resolves();
		const showErrorMessage = sinon.stub().callsFake(async (_message: string, ...actions: string[]) => actions[0]);
		const folder = await chooseManagedRuntimeFolder({
			platform: 'win32',
			localizer: { getLocalizedMessage: async (_key: string, fallback = '', ...args: unknown[]) => fallback.replace('{0}', String(args[0])) },
			showOpenDialog,
			listFolder: lister({}),
			updateSetting,
			showErrorMessage,
		});
		assert.strictEqual(folder, 'C:\\singular');
		assert.ok(updateSetting.calledOnceWithExactly('C:\\singular'));
		assert.match(showErrorMessage.firstCall.args[0], new RegExp(`at most ${MANAGED_RUNTIME_FOLDER_MAX_LENGTH} characters`));
	});

	test('does nothing when the dialog is cancelled', async () => {
		const updateSetting = sinon.stub().resolves();
		const folder = await chooseManagedRuntimeFolder({
			platform: 'win32',
			localizer: { getLocalizedMessage: async (_key: string, fallback = '') => fallback },
			showOpenDialog: async () => undefined,
			listFolder: lister({}),
			updateSetting,
			showErrorMessage: sinon.stub(),
		});
		assert.strictEqual(folder, null);
		assert.strictEqual(updateSetting.called, false);
	});
});
