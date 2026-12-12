/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
	ManagedRuntimeInstallRecord,
	ManagedRuntimeInstallStage,
	ManagedRuntimeStatus,
} from '../types/managedRuntime';
import type {
	ManagedRuntimeInitializationResult,
	ManagedRuntimeInitializationTrigger,
} from './managedRuntimeInitializationCoordinator';
import type { ManagedRuntimeInstallProgress } from './managedRuntimeInstaller';

interface ManagedRuntimeProgressTarget {
	getStatus(): Promise<ManagedRuntimeStatus>;
	repair(options?: {
		signal?: AbortSignal;
		onProgress?: (progress: ManagedRuntimeInstallProgress) => void;
	}): Promise<ManagedRuntimeInstallRecord>;
}

interface ManagedRuntimeInitializationTarget {
	initialize(
		trigger: ManagedRuntimeInitializationTrigger,
		onProgress?: (progress: ManagedRuntimeInstallProgress) => void,
		signal?: AbortSignal
	): Promise<ManagedRuntimeInitializationResult>;
}

interface ProgressReporter {
	report(value: { message?: string; increment?: number }): void;
}

interface CancellationTokenLike {
	isCancellationRequested: boolean;
	onCancellationRequested(listener: () => void): { dispose(): void };
}

export interface ManagedRuntimeProgressUi {
	withProgress<T>(
		options: { title: string; cancellable: true },
		task: (progress: ProgressReporter, token: CancellationTokenLike) => Promise<T>
	): Promise<T>;
	showErrorMessage(message: string, ...actions: string[]): Promise<string | undefined>;
	openDiagnostics(): Promise<void>;
	chooseShorterFolder(): Promise<void>;
	/** Store `<current folder>\\SingularCore` so a non-empty folder still works. */
	useSubfolder(): Promise<void>;
	copyRepairPacket(): Promise<void>;
}

interface ManagedRuntimeProgressLocalizer {
	getLocalizedMessage(key: string, fallback?: string, ...args: unknown[]): Promise<string>;
}

export interface ManagedRuntimePathTooLongUi {
	showErrorMessage(message: string, ...actions: string[]): Promise<string | undefined>;
	openDiagnostics(): Promise<void>;
	chooseShorterFolder(): Promise<void>;
}

/**
 * Show the Windows path-too-long notice with diagnostics and shorter-folder
 * actions. Shared by first-run provisioning and Arduino builds (spec 074).
 */
export async function showManagedRuntimePathTooLong(
	localizer: ManagedRuntimeProgressLocalizer,
	ui: ManagedRuntimePathTooLongUi
): Promise<void> {
	const [message, openDiagnostics, chooseShorterFolder] = await Promise.all([
		localizer.getLocalizedMessage(
			'MANAGED_RUNTIME_PROGRESS_PATH_TOO_LONG',
			'Singular Core needs a shorter local folder on this Windows system. The provider Core was not changed.'
		),
		localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_OPEN_DIAGNOSTICS', 'Check environment'),
		localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_CHOOSE_SHORTER_FOLDER', 'Choose shorter folder'),
	]);
	const selection = await ui.showErrorMessage(message, openDiagnostics, chooseShorterFolder);
	if (selection === openDiagnostics) {await ui.openDiagnostics();}
	if (selection === chooseShorterFolder) {await ui.chooseShorterFolder();}
}

export interface ProviderPathTooLongUi {
	showErrorMessage(message: string, ...actions: string[]): Promise<string | undefined>;
	openDiagnostics(): Promise<void>;
}

/**
 * Windows path-too-long notice for a build that ran on the PlatformIO IDE Core.
 * The Singular Core folder setting does not move that Core's packages or the
 * project's build folder, so offering it here sent users in a circle.
 */
export async function showProviderPathTooLong(
	localizer: ManagedRuntimeProgressLocalizer,
	ui: ProviderPathTooLongUi
): Promise<void> {
	const [message, openDiagnostics] = await Promise.all([
		localizer.getLocalizedMessage(
			'MANAGED_RUNTIME_PROVIDER_PATH_TOO_LONG',
			'The PlatformIO IDE build hit the Windows path length limit. The Singular Core folder setting does not change PlatformIO IDE; move the project to a shorter folder, then build again.'
		),
		localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_OPEN_DIAGNOSTICS', 'Check environment'),
	]);
	const selection = await ui.showErrorMessage(message, openDiagnostics);
	if (selection === openDiagnostics) {await ui.openDiagnostics();}
}

export interface ManagedRuntimeReloadUi {
	showInformationMessage(message: string, ...actions: string[]): Promise<string | undefined>;
	reloadWindow(): Promise<void>;
}

/**
 * The managed runtime folder is read once when the extension starts, so a new
 * value only applies after the window reloads; say so and offer the reload.
 */
export async function promptReloadForManagedRuntimePath(
	localizer: ManagedRuntimeProgressLocalizer,
	ui: ManagedRuntimeReloadUi
): Promise<void> {
	const [message, reload] = await Promise.all([
		localizer.getLocalizedMessage(
			'MANAGED_RUNTIME_PATH_RELOAD_REQUIRED',
			'The new Singular Core folder takes effect after you reload the window.'
		),
		localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_RELOAD_WINDOW', 'Reload Window'),
	]);
	const selection = await ui.showInformationMessage(message, reload);
	if (selection === reload) {await ui.reloadWindow();}
}

export interface ManagedRuntimePathInvalidUi {
	showErrorMessage(message: string, ...actions: string[]): Promise<string | undefined>;
	openSettings(): Promise<void>;
}

const INVALID_PATH_COPY: Record<string, { key: string; fallback: string }> = {
	'path-not-absolute': {
		key: 'MANAGED_RUNTIME_PATH_INVALID_NOT_ABSOLUTE',
		fallback: 'The Singular Core folder setting must be a full local path, for example C:\\SingularCore. Singular Core is not used until it is fixed.',
	},
	'root-path-not-allowed': {
		key: 'MANAGED_RUNTIME_PATH_INVALID_DRIVE_ROOT',
		fallback: 'The Singular Core folder cannot be a whole drive such as C:\\. Use a folder on it, for example C:\\SingularCore. Singular Core is not used until it is fixed.',
	},
	'network-path-not-supported': {
		key: 'MANAGED_RUNTIME_PATH_INVALID_NETWORK',
		fallback: 'The Singular Core folder must be on this computer, not a network path. Singular Core is not used until it is fixed.',
	},
};

/** Codes from resolveManagedRuntimeRoot that mean the user's folder setting itself is unusable. */
export function isManagedRuntimePathSettingError(error: unknown): boolean {
	const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
	return Object.prototype.hasOwnProperty.call(INVALID_PATH_COPY, code);
}

/**
 * The folder setting is read when the extension starts. An unusable value used
 * to turn Singular Core off with only a log line, so the user saw no install
 * notice and kept getting the old error. Say what is wrong and open the setting.
 */
export async function showManagedRuntimePathInvalid(
	localizer: ManagedRuntimeProgressLocalizer,
	ui: ManagedRuntimePathInvalidUi,
	error: unknown
): Promise<void> {
	const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
	const copy = INVALID_PATH_COPY[code] ?? INVALID_PATH_COPY['path-not-absolute'];
	const [message, openSettings] = await Promise.all([
		localizer.getLocalizedMessage(copy.key, copy.fallback),
		localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_CHOOSE_FOLDER', 'Choose folder'),
	]);
	const selection = await ui.showErrorMessage(message, openSettings);
	if (selection === openSettings) {await ui.openSettings();}
}

const STAGE_COPY: Record<ManagedRuntimeInstallStage, { key: string; fallback: string }> = {
	'waiting-lock': {
		key: 'MANAGED_RUNTIME_PROGRESS_WAITING_LOCK',
		fallback: 'Waiting for another window that may be preparing Singular Core',
	},
	'downloading-python': {
		key: 'MANAGED_RUNTIME_PROGRESS_DOWNLOADING_PYTHON',
		fallback: 'Downloading the managed Python runtime',
	},
	'extracting-python': {
		key: 'MANAGED_RUNTIME_PROGRESS_EXTRACTING_PYTHON',
		fallback: 'Extracting the managed Python runtime',
	},
	'installing-platformio': {
		key: 'MANAGED_RUNTIME_PROGRESS_INSTALLING_PLATFORMIO',
		fallback: 'Installing PlatformIO Core',
	},
	'installing-mpremote': {
		key: 'MANAGED_RUNTIME_PROGRESS_INSTALLING_MPREMOTE',
		fallback: 'Installing the CyberBrick device helper',
	},
	verifying: {
		key: 'MANAGED_RUNTIME_PROGRESS_VERIFYING',
		fallback: 'Verifying the managed tools',
	},
	committing: {
		key: 'MANAGED_RUNTIME_PROGRESS_COMMITTING',
		fallback: 'Committing the verified Singular Core',
	},
};

export class ManagedRuntimeProgressPresenter {
	private initializationInFlight?: Promise<ManagedRuntimeInitializationResult>;
	private repairInFlight?: Promise<ManagedRuntimeInstallRecord>;

	constructor(
		private readonly runtime: ManagedRuntimeProgressTarget,
		private readonly coordinator: ManagedRuntimeInitializationTarget,
		private readonly localizer: ManagedRuntimeProgressLocalizer,
		private readonly ui: ManagedRuntimeProgressUi
	) {}

	initialize(trigger: ManagedRuntimeInitializationTrigger): Promise<ManagedRuntimeInitializationResult> {
		if (this.initializationInFlight) {return this.initializationInFlight;}
		this.initializationInFlight = this.initializeOnce(trigger).finally(() => {
			this.initializationInFlight = undefined;
		});
		return this.initializationInFlight;
	}

	repair(): Promise<ManagedRuntimeInstallRecord> {
		if (this.repairInFlight) {return this.repairInFlight;}
		this.repairInFlight = this.repairOnce().finally(() => {
			this.repairInFlight = undefined;
		});
		return this.repairInFlight;
	}

	private async repairOnce(): Promise<ManagedRuntimeInstallRecord> {
		if (this.initializationInFlight) {
			try {
				await this.initializationInFlight;
				const status = await this.runtime.getStatus();
				if (status.status === 'ready') {return status.record;}
			} catch {
				// Explicit repair may retry after background initialization failed.
			}
		}
		return this.runWithProgress(
			'MANAGED_RUNTIME_PROGRESS_REPAIR_TITLE',
			'Repairing Singular Core',
			(signal, onProgress) => this.runtime.repair({ signal, onProgress })
		);
	}

	private async initializeOnce(
		trigger: ManagedRuntimeInitializationTrigger
	): Promise<ManagedRuntimeInitializationResult> {
		if (this.repairInFlight) {
			await this.repairInFlight;
			return { trigger, status: 'installed' };
		}
		const status = await this.runtime.getStatus();
		if (status.status === 'ready') {return { trigger, status: 'already-ready' };}
		if (status.status === 'unsupported') {return { trigger, status: 'unsupported' };}
		return this.runWithProgress(
			'MANAGED_RUNTIME_PROGRESS_INITIALIZE_TITLE',
			'Preparing Singular Core',
			(signal, onProgress) => this.coordinator.initialize(trigger, onProgress, signal)
		);
	}

	private async runWithProgress<T>(
		titleKey: string,
		titleFallback: string,
		operation: (
			signal: AbortSignal,
			onProgress: (progress: ManagedRuntimeInstallProgress) => void
		) => Promise<T>
	): Promise<T> {
		const [title, stageCopy, stagePercentTemplate] = await Promise.all([
			this.localizer.getLocalizedMessage(titleKey, titleFallback),
			this.loadStageCopy(),
			this.localizer.getLocalizedMessage(
				'MANAGED_RUNTIME_PROGRESS_STAGE_PERCENT',
				'{0} ({1}%)'
			),
		]);

		let cancellationRequested = false;
		try {
			return await this.ui.withProgress({ title, cancellable: true }, async (progress, token) => {
				const controller = new AbortController();
				const cancel = (): void => {
					cancellationRequested = true;
					controller.abort();
				};
				if (token.isCancellationRequested) {cancel();}
				const cancellation = token.onCancellationRequested(cancel);
				let previousPercent = 0;
				try {
					return await operation(controller.signal, update => {
						const percent = Math.max(previousPercent, Math.min(100, update.percent));
						const increment = percent - previousPercent;
						previousPercent = percent;
						let message = stageCopy[update.stage];
						if (update.stage !== 'waiting-lock') {
							message = stagePercentTemplate
								.replace('{0}', stageCopy[update.stage])
								.replace('{1}', String(percent));
						}
						progress.report(increment > 0 ? { message, increment } : { message });
					});
				} finally {
					cancellation.dispose();
				}
			});
		} catch (error) {
			if (!cancellationRequested && this.errorCode(error) !== 'cancelled') {
				await this.presentFailure(error);
			}
			throw error;
		}
	}

	private async loadStageCopy(): Promise<Record<ManagedRuntimeInstallStage, string>> {
		const entries = await Promise.all(Object.entries(STAGE_COPY).map(async ([stage, copy]) => [
			stage,
			await this.localizer.getLocalizedMessage(copy.key, copy.fallback),
		] as const));
		return Object.fromEntries(entries) as Record<ManagedRuntimeInstallStage, string>;
	}

	private async presentFailure(error: unknown): Promise<void> {
		const code = this.errorCode(error);
		if (code === 'unowned-root-not-empty' || code === 'invalid-root-owner') {
			await this.presentFolderNotEmpty();
			return;
		}
		const copy = code === 'path-too-long'
			? {
				key: 'MANAGED_RUNTIME_PROGRESS_PATH_TOO_LONG',
				fallback: 'Singular Core needs a shorter local folder on this Windows system. The provider Core was not changed.',
			}
			: {
				key: 'MANAGED_RUNTIME_PROGRESS_FAILED',
				fallback: 'Singular Core setup did not complete. The provider Core was not changed.',
			};
		const [message, openDiagnostics, chooseShorterFolder, copyRepairPacket] = await Promise.all([
			this.localizer.getLocalizedMessage(copy.key, copy.fallback),
			this.localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_OPEN_DIAGNOSTICS', 'Check environment'),
			this.localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_CHOOSE_SHORTER_FOLDER', 'Choose shorter folder'),
			this.localizer.getLocalizedMessage('PLATFORMIO_REPAIR_ACTION_COPY_AI_PACKET', 'Copy AI repair summary'),
		]);
		const selection = await this.ui.showErrorMessage(
			message,
			openDiagnostics,
			chooseShorterFolder,
			copyRepairPacket
		);
		if (selection === openDiagnostics) {await this.ui.openDiagnostics();}
		if (selection === chooseShorterFolder) {await this.ui.chooseShorterFolder();}
		if (selection === copyRepairPacket) {await this.ui.copyRepairPacket();}
	}

	/**
	 * The custom folder already holds other files, so Singular Core will not
	 * claim it. The first action keeps the student's folder and uses a
	 * `SingularCore` folder inside it; the second opens the folder picker.
	 */
	private async presentFolderNotEmpty(): Promise<void> {
		const [message, useSubfolder, chooseFolder] = await Promise.all([
			this.localizer.getLocalizedMessage(
				'MANAGED_RUNTIME_PATH_NOT_EMPTY_IN_USE',
				'The Singular Core folder already contains other files, so Singular Core did not use it. Use a SingularCore folder inside it, or choose another empty folder. The provider Core was not changed.'
			),
			this.localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_USE_SUBFOLDER', 'Use a SingularCore folder inside it'),
			this.localizer.getLocalizedMessage('MANAGED_RUNTIME_ACTION_CHOOSE_FOLDER', 'Choose folder'),
		]);
		const selection = await this.ui.showErrorMessage(message, useSubfolder, chooseFolder);
		if (selection === useSubfolder) {await this.ui.useSubfolder();}
		if (selection === chooseFolder) {await this.ui.chooseShorterFolder();}
	}

	private errorCode(error: unknown): string {
		return typeof error === 'object' && error !== null && 'code' in error
			? String((error as { code?: unknown }).code ?? 'unknown').toLowerCase()
			: 'unknown';
	}
}
