/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PlatformioDiagnosticSession } from '../types/platformioDiagnostic';
import type { LastArduinoFailure } from './lastArduinoFailure';
import type { PrivacyRedactor } from './privacyRedactor';

const MAX_TEXT_LENGTH = 80;

function clip(value: string, limit: number): string {
	const singleLine = value.replace(/\s+/g, ' ').trim();
	return singleLine.length <= limit ? singleLine : `${singleLine.slice(0, limit - 1)}…`;
}

/**
 * Technical details appended to the PlatformIO feedback description.
 *
 * Feedback for Windows Singular Core failures arrived with only the overall
 * status and the failing check ids, which could not tell an unusable folder
 * setting from a download or path-length failure. The user still reviews the
 * whole description before sending. PRIVACY.md promises no raw error messages,
 * logs, or paths, so only stages, stable codes, statuses, routes, tool versions,
 * and folder lengths are added; tool versions are still redacted and clipped.
 */
export function buildPlatformioFeedbackDetails(
	session: PlatformioDiagnosticSession,
	redactor: Pick<PrivacyRedactor, 'redact'>,
	lastArduinoFailure: LastArduinoFailure | null = null
): string {
	const text = (value: string | null | undefined, limit = MAX_TEXT_LENGTH): string =>
		value ? clip(redactor.redact(value), limit) : '—';
	const lines: string[] = ['--- Technical details (added automatically; review before sending) ---'];

	const environment = session.environment;
	if (environment) {
		lines.push(`Platform: ${environment.platform}; arch=${environment.arch ?? 'unknown'}`);
	}

	const core = session.coreDiagnostics;
	if (core) {
		const { provider, managed } = core.environments;
		lines.push(`PlatformIO IDE Core: ${provider.status}; version=${text(provider.version)}; failure=${provider.failureClass ?? 'none'}`);
		lines.push(`Singular Core: ${managed.status}; version=${text(managed.version)}; failure=${managed.failureClass ?? 'none'}`);
		const folder = managed.folderSetting;
		if (folder) {
			lines.push(
				`Singular Core folder setting: ${folder.configured}; problem=${folder.problem ?? 'none'}; `
				+ `configuredLength=${folder.configuredLength ?? '—'}; activeLength=${folder.activeRootLength ?? 'none'}; `
				+ `reloadPending=${folder.reloadPending}; contents=${folder.contents ?? 'unknown'}; `
				+ `entries=${folder.entryCount === 20 ? '20+' : folder.entryCount ?? '—'}`
			);
		}
		const provisioning = managed.provisioning;
		if (provisioning?.status === 'failed') {
			const failure = provisioning.failure;
			lines.push(
				`Singular Core setup: failed; attempt=${provisioning.attempt}; trigger=${provisioning.trigger}; `
				+ `stage=${failure.stage}; code=${failure.code}; started=${failure.started}`
			);
		} else if (provisioning?.status === 'running') {
			lines.push(`Singular Core setup: running; attempt=${provisioning.attempt}; stage=${provisioning.stage}; percent=${provisioning.percent}`);
		} else if (provisioning) {
			lines.push(`Singular Core setup: ${provisioning.status}; attempt=${provisioning.attempt}`);
		}
		if (managed.windowsLongPaths !== undefined) {
			const workRootKind = managed.workRootSummary?.split(' ')[0] ?? 'not created';
			lines.push(`PlatformIO work folder: ${workRootKind}; Windows long paths=${managed.windowsLongPaths}`);
		}
		for (const workload of ['arduino', 'python'] as const) {
			const selection = core.selection[workload];
			lines.push(
				`${workload} route: ${selection.primary} -> ${selection.fallback}; selected=${selection.selected ?? 'none'}; `
				+ `fallbackUsed=${selection.fallbackUsed}; reason=${selection.stickyReason ?? 'none'}`
			);
		}
	}

	if (lastArduinoFailure) {
		const failure = lastArduinoFailure;
		lines.push(
			`Last Arduino failure: ${failure.at}; board=${text(failure.board, 40)}; mode=${failure.mode}; stage=${failure.stage}; `
			+ `errorCode=${failure.errorCode ?? 'none'}; core=${failure.coreSource ?? 'unknown'}`
		);
	}

	for (const item of session.items) {
		lines.push(`Check ${item.id}: ${item.status}; source=${item.source}`);
	}
	return lines.join('\n');
}
