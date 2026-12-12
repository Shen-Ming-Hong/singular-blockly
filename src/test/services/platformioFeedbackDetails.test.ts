/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import { buildPlatformioFeedbackDetails } from '../../services/platformioFeedbackDetails';
import { PlatformioDiagnosticService } from '../../services/platformioDiagnosticService';
import { createPrivacyRedactor } from '../../services/privacyRedactor';

const home = 'C:\\Users\\student01';

function session(): any {
	const item = (id: string, status: string, reason = 'ok') => ({
		id, kind: 'cli', status, resolvedPath: null, source: 'path', exists: status === 'ok', isFromDetectedPenv: null, reason,
	});
	return {
		requestedAt: '2026-12-12T00:00:00.000Z',
		workspacePath: `${home}\\Desktop\\robot`,
		overallStatus: 'degraded',
		items: [
			item('pio', 'ok'),
			item('mpremote', 'error', `mpremote not found under ${home}\\AppData\\Roaming\\Code\\User\\globalStorage`),
			item('python', 'ok'),
			item('penv', 'ok'),
			item('customPath', 'ok'),
		],
		scopeNotice: '',
		environment: { platform: 'win32', arch: 'x64', pathSeparator: ';' },
		coreDiagnostics: {
			environments: {
				provider: {
					id: 'provider', status: 'healthy', version: 'PlatformIO Core, version 6.1.18', storageSummary: null,
					storageUsageBytes: null, packageStatus: 'unknown', failureClass: null, reason: 'ok',
				},
				managed: {
					id: 'managed', status: 'unavailable', version: null, storageSummary: '<managed-storage:abc>',
					storageUsageBytes: null, packageStatus: 'unknown', failureClass: 'managed-provisioning',
					reason: 'Managed runtime provisioning failed at downloading-python (code download-failed).',
					provisioning: {
						status: 'failed', attempt: 2, trigger: 'activation', stage: 'downloading-python', percent: 5,
						startedAt: 'x', failedAt: 'y',
						failure: {
							failureDomain: 'managed-provisioning', stage: 'downloading-python', code: 'download-failed', started: false,
							message: `fetch failed writing ${home}\\singular\\downloads\\python.tar.gz`, stdout: '', stderr: '',
						},
					},
					workRootSummary: 'custom <pio-work-root:0123456789ab>',
					windowsLongPaths: 'disabled',
					folderSetting: { configured: 'custom', problem: null, configuredLength: 11, activeRootLength: 73, reloadPending: true, contents: 'other-files', entryCount: 20 },
				},
			},
			selection: {
				arduino: { workload: 'arduino', primary: 'provider', fallback: 'managed', selected: 'provider', fallbackUsed: false, stickyReason: null },
				python: { workload: 'python', primary: 'managed', fallback: 'provider', selected: null, fallbackUsed: true, stickyReason: 'managed-provisioning' },
			},
		},
	};
}

suite('PlatformIO feedback technical details', () => {
	test('names the Singular Core setup stage, code, folder setting, and route without user paths', () => {
		const details = buildPlatformioFeedbackDetails(session(), createPrivacyRedactor({ homeDir: home }));
		assert.match(details, /Singular Core setup: failed; attempt=2; trigger=activation; stage=downloading-python; code=download-failed/);
		assert.match(details, /Singular Core folder setting: custom; problem=none; configuredLength=11; activeLength=73; reloadPending=true; contents=other-files; entries=20\+/);
		assert.match(details, /PlatformIO work folder: custom; Windows long paths=disabled/);
		assert.match(details, /arduino route: provider -> managed; selected=provider/);
		assert.match(details, /Check mpremote: error/);
		assert.ok(!details.includes('fetch failed') && !details.includes('not found under'), 'raw messages stay out (PRIVACY.md)');
		assert.ok(!details.includes('student01'), details);
		assert.ok(!details.includes('pio-work-root:'), 'work-root digest is not needed in feedback');
		assert.ok(!details.includes('Last Arduino'), 'no build line without a recorded failure');
	});

	test('includes the last Arduino failure with its Core and redacted details', () => {
		const details = buildPlatformioFeedbackDetails(session(), createPrivacyRedactor({ homeDir: home }), {
			at: '2026-12-12T10:00:00.000Z', board: 'esp32', mode: 'upload', stage: 'compiling',
			errorCode: 'path-too-long', coreSource: 'provider',
		});
		assert.match(details, /Last Arduino failure: 2026-12-12T10:00:00.000Z; board=esp32; mode=upload; stage=compiling; errorCode=path-too-long; core=provider/);
		assert.ok(!details.includes('student01'), details);
	});

	test('reports an unusable folder setting and a pending reload by length only', async () => {
		const configured: Record<string, string> = { 'singularBlockly.managedRuntime.path': 'c/singular' };
		const folders: Record<string, string[]> = { 'c:\\singular': ['desktop.ini', 'homework.sb3', 'notes.txt'] };
		const make = (root: string | null) => new PlatformioDiagnosticService({
			platform: 'win32',
			configuration: { get: (section, key) => configured[`${section}.${key}`] },
			listFolder: async folder => folders[folder.toLowerCase()] ?? null,
			managedRuntime: root === null ? undefined : {
				getStatus: async () => ({ status: 'missing' }),
				getStorageSummary: () => '',
				getStorageUsageBytes: async () => null,
				getStorageRoot: () => root,
			},
		}) as any;
		assert.deepStrictEqual(await make(null).summarizeManagedFolderSetting(), {
			configured: 'custom', problem: 'path-not-absolute', configuredLength: 10, activeRootLength: null, reloadPending: false,
			contents: null, entryCount: null,
		});
		configured['singularBlockly.managedRuntime.path'] = 'C:\\singular';
		const old = `${home}\\AppData\\Roaming\\Code\\User\\globalStorage\\x\\runtime-v1`;
		const pending = await make(old).summarizeManagedFolderSetting();
		assert.strictEqual(pending.reloadPending, true);
		assert.strictEqual(pending.contents, 'missing');
		const current = await make('c:\\SINGULAR').summarizeManagedFolderSetting();
		assert.strictEqual(current.reloadPending, false);
		assert.strictEqual(current.contents, 'other-files');
		assert.strictEqual(current.entryCount, 3);
		delete configured['singularBlockly.managedRuntime.path'];
		assert.strictEqual((await make(old).summarizeManagedFolderSetting()).configured, 'default');
	});
});
