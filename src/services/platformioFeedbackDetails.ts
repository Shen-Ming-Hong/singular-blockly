/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PlatformioDiagnosticSession } from '../types/platformioDiagnostic';
import type { LastArduinoFailure } from './lastArduinoFailure';
import type { PrivacyRedactor } from './privacyRedactor';

const MAX_REASON_LENGTH = 300;
const MAX_OUTPUT_LENGTH = 600;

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
 * whole description before sending. Every free-text value is redacted (home,
 * workspace, managed folder) and clipped; folder paths are reduced to lengths.
 */
export function buildPlatformioFeedbackDetails(
	session: PlatformioDiagnosticSession,
	redactor: Pick<PrivacyRedactor, 'redact'>,
	lastArduinoFailure: LastArduinoFailure | null = null
): string {
	const text = (value: string | null | undefined, limit = MAX_REASON_LENGTH): string =>
		value ? clip(redactor.redact(value), limit) : '—';
	const lines: string[] = ['--- Technical details (added automatically; review before sending) ---'];

	const environment = session.environment;
	if (environment) {
		lines.push(`Platform: ${environment.platform}; arch=${environment.arch ?? 'unknown'}`);
	}

	const core = session.coreDiagnostics;
	if (core) {
		const { provider, managed } = core.environments;
		lines.push(`PlatformIO IDE Core: ${provider.status}; version=${text(provider.version, 80)}; failure=${provider.failureClass ?? 'none'}`);
		lines.push(`Singular Core: ${managed.status}; version=${text(managed.version, 80)}; failure=${managed.failureClass ?? 'none'}; reason=${text(managed.reason)}`);
		const folder = managed.folderSetting;
		if (folder) {
			lines.push(
				`Singular Core folder setting: ${folder.configured}; problem=${folder.problem ?? 'none'}; `
				+ `configuredLength=${folder.configuredLength ?? '—'}; activeLength=${folder.activeRootLength ?? 'none'}; `
				+ `reloadPending=${folder.reloadPending}`
			);
		}
		const provisioning = managed.provisioning;
		if (provisioning?.status === 'failed') {
			const failure = provisioning.failure;
			lines.push(
				`Singular Core setup: failed; attempt=${provisioning.attempt}; trigger=${provisioning.trigger}; `
				+ `stage=${failure.stage}; code=${failure.code}; started=${failure.started}`
			);
			lines.push(`Setup error: ${text(failure.message)}`);
			if (failure.stderr) {lines.push(`Setup stderr (end): ${text(failure.stderr.slice(-MAX_OUTPUT_LENGTH * 2), MAX_OUTPUT_LENGTH)}`);}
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
		lines.push(`Last Arduino error: ${text(failure.message)}`);
		if (failure.details) {lines.push(`Last Arduino details: ${text(failure.details, MAX_OUTPUT_LENGTH)}`);}
	}

	for (const item of session.items) {
		const detail = item.status === 'ok' ? '' : `; reason=${text(item.reason)}`;
		lines.push(`Check ${item.id}: ${item.status}; source=${item.source}${detail}`);
	}
	return lines.join('\n');
}
