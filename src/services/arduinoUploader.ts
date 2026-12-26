/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import * as vscode from 'vscode';
import { execFile } from 'child_process';
import { log } from './logging';
import { SettingsManager } from './settingsManager';
import { isProviderInstalled } from './penvProviderService';
import {
	PlatformioInvocation,
	PlatformioInvocationResolution,
	parsePlatformioCustomPath,
	resolvePlatformioInvocation,
} from './platformioInvocationResolver';
import { ArduinoUploadStage, ArduinoUploadResult, ArduinoUploadRequest, ArduinoPortInfo, ArduinoProgressCallback } from '../types/arduino';
import type { CoreEnvironment, CoreFailureClass } from '../types/coreEnvironment';
import type { CoreEnvironmentManager } from './coreEnvironmentManager';
import {
	classifyCoreFailure,
	didCoreProcessStart,
	isCoreFallbackAllowed,
	isWindowsPathLengthFailure,
} from './coreFailureClassifier';
import { PlatformioProcessError, runPlatformioProcess } from './platformioProcess';
import {
	PACKAGE_INSTALL_ESTIMATED_BYTES,
	PackageInstallProgressTracker,
	nodeProgressFileSystem,
	resolvePlatformioDirectories,
	type PackageProgress,
	type ProgressFileSystem,
} from './packageInstallProgress';
import { ArduinoBuildCache, parseEsptoolMac, resolveBuildRoot, resolveDefaultEnvironment, resolveObjectCacheDir, trimObjectCache, reuseModeFor, type BuildInputs, type CoreIdentity } from './arduinoBuildCache';
import { Esp32OtaError, type Esp32OtaErrorCode } from '../types/esp32Ota';

/**
 * 預設的編譯逾時時間（毫秒）。ESP32 第一次編譯在較慢的電腦上可能超過兩分鐘，
 * 而且 `pio run` 也會安裝 lib_deps，所以保留足夠餘裕。
 */
const DEFAULT_COMPILE_TIMEOUT = 10 * 60 * 1000;

/**
 * 準備專案套件（`pio pkg install`）的逾時。第一次下載 ESP32 平台與工具鏈有數百 MB，
 * 原本沿用兩分鐘的編譯逾時會在下載或解壓縮途中中止，留下不完整的套件。
 */
const DEFAULT_PREPARE_TIMEOUT = 30 * 60 * 1000;

/** English fallback; the WebView localizes the `path-too-long` error code (spec 074). */
const PATH_TOO_LONG_MESSAGE = 'Singular Core needs a shorter local folder on this Windows system. The provider Core was not changed.';

/**
 * 預設的上傳逾時時間（毫秒）
 */
const DEFAULT_UPLOAD_TIMEOUT = 60000;

/**
 * 指令執行介面（用於依賴注入）
 */
export interface CommandExecutor {
	exec?(command: string, options?: { timeout?: number; cwd?: string; env?: NodeJS.ProcessEnv }): Promise<{ stdout: string; stderr: string }>;
	execFile?(
		filePath: string,
		args: string[],
		options?: { timeout?: number; cwd?: string; env?: NodeJS.ProcessEnv }
	): Promise<{ stdout: string; stderr: string }>;
}

/**
 * 支援即時輸出的指令執行介面
 */
export interface StreamingCommandExecutor {
	spawn(
		command: string,
		args: string[],
		options: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv },
		onStdout?: (data: string) => void,
		onStderr?: (data: string) => void
	): Promise<{ code: number; stdout: string; stderr: string }>;
}

/**
 * 檔案系統介面（用於依賴注入）
 */
export interface FileSystemInterface {
	existsSync(path: string): boolean;
	writeFileSync(path: string, data: string): void;
	mkdirSync(path: string, options?: { recursive: boolean }): void;
	readFileSync?(path: string, encoding: BufferEncoding): string;
}

export function findUnpinnedPlatformPackages(source: string): string[] {
	const packages = new Set<string>();
	for (const line of source.split(/\r?\n/)) {
		const match = line.match(/^\s*platform\s*=\s*(atmelavr|espressif32)\s*(?:[;#].*)?$/i);
		if (match) {packages.add(match[1].toLowerCase());}
	}
	return [...packages];
}

/** ESP32 Wi-Fi upload hooks (spec 086); wired by the composition root, absent in plain USB setups. */
export interface Esp32OtaBuildHooks {
	/** Write or remove src/singular_blockly_ota.cpp for this build. */
	beforeBuild(board: string): Promise<void>;
	/** True when this upload should go over Wi-Fi instead of USB. */
	wifiTarget(board: string): Promise<boolean>;
	/**
	 * Before building, check the paired board answers on Wi-Fi (searching the LAN if its IP changed),
	 * so a board that is off fails in seconds instead of after the build (like CyberBrick's connect step).
	 */
	findBoard?(): Promise<boolean>;
	/**
	 * After a USB upload to a paired board: read its current Wi-Fi address in the background, so it
	 * is found right away once the cable is unplugged (CyberBrick reads it over USB the same way).
	 */
	afterUsbUpload?(board: string): void;
	/** Send the built firmware over Wi-Fi; throws Esp32OtaError. */
	push(firmwarePath: string, onProgress: (percent: number, message: string, stage?: 'connecting' | 'uploading' | 'verifying' | 'restarting' | 'completed') => void): Promise<void>;
}

/**
 * Arduino 上傳服務
 * 負責 Arduino C++ 程式碼的編譯與上傳
 */
export class ArduinoUploader {
	private pioInvocation: PlatformioInvocation | null = null;
	private pioEnvironment: NodeJS.ProcessEnv | undefined;
	private lastPioResolution: PlatformioInvocationResolution | null = null;
	private executor: CommandExecutor;
	private streamingExecutor: StreamingCommandExecutor;
	private fileSystem: FileSystemInterface;
	private compileTimeout: number;
	private uploadTimeout: number;
	private prepareTimeout: number;
	private settingsManager: SettingsManager;
	private readonly providerInstalled: () => boolean;
	private startTime: number = 0;
	private managedStorageRoot: string | null = null;
	private managedWorkRoot: string | null = null;
	private lastCoreSelectionFailure: CoreFailureClass | null = null;
	/** Read-only file system and interval for package install progress (spec 076; injectable for tests). */
	progressFileSystem: ProgressFileSystem = nodeProgressFileSystem;
	packageProgressIntervalMs = 1000;
	/** Skips unchanged package preparation and rebuilds (spec 077; replaceable in tests). */
	buildCache: ArduinoBuildCache;
	private coreId: string | null = null;
	private esp32OtaHooks: Esp32OtaBuildHooks | null = null;

	/**
	 * 建立 ArduinoUploader 實例
	 * @param workspacePath 工作區路徑
	 * @param executor 指令執行器（可選，用於測試）
	 * @param fileSystem 檔案系統（可選，用於測試）
	 * @param settingsManager 設定管理器（可選，用於測試）
	 * @param streamingExecutor 串流執行器（可選，用於測試）
	 * @param providerInstalled provider 偵測函式（可選，用於測試）
	 * @param coreEnvironmentManager 雙 Core 選擇器（可選，用於測試與依賴注入）
	 * @param workspaceTrusted Workspace Trust 探測（可選，用於測試）
	 * @param warnUnpinnedPlatform 既有未鎖版 platform 警告（可選，由 composition root 提供 i18n）
	 */
	constructor(
		private workspacePath: string,
		executor?: CommandExecutor,
		fileSystem?: FileSystemInterface,
		settingsManager?: SettingsManager,
		streamingExecutor?: StreamingCommandExecutor,
		providerInstalled?: () => boolean,
		private readonly coreEnvironmentManager?: CoreEnvironmentManager,
		private readonly workspaceTrusted: () => boolean = () => vscode.workspace.isTrusted,
		private readonly warnUnpinnedPlatform?: (packages: readonly string[]) => Promise<void>
	) {
		this.settingsManager = settingsManager || new SettingsManager(workspacePath);
		this.fileSystem = fileSystem || fs;
		this.providerInstalled = providerInstalled ?? (() => isProviderInstalled({
			getExtension: id => vscode.extensions.getExtension(id),
		}));
		this.compileTimeout = DEFAULT_COMPILE_TIMEOUT;
		this.uploadTimeout = DEFAULT_UPLOAD_TIMEOUT;
		this.prepareTimeout = DEFAULT_PREPARE_TIMEOUT;
		this.buildCache = new ArduinoBuildCache(workspacePath);

		// 使用預設的 child_process 執行器或注入的執行器
		this.executor = executor || {
			execFile: (
				filePath: string,
				args: string[],
				options?: { timeout?: number; cwd?: string; env?: NodeJS.ProcessEnv }
			) => {
				return new Promise((resolve, reject) => {
					execFile(
						filePath,
						args,
						{
							encoding: 'utf8',
							timeout: options?.timeout || 0,
							cwd: options?.cwd || this.workspacePath,
							env: options?.env,
							maxBuffer: 10 * 1024 * 1024,
						},
						(error, stdout, stderr) => {
							if (error) {
								reject({ error, stdout, stderr });
							} else {
								resolve({ stdout, stderr });
							}
						}
					);
				});
			},
		};

		// 預設串流執行器使用 spawn
		this.streamingExecutor = streamingExecutor || {
			spawn: (
				command: string,
				args: string[],
				options: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv },
				onStdout?: (data: string) => void,
				onStderr?: (data: string) => void
			): Promise<{ code: number; stdout: string; stderr: string }> => {
				return runPlatformioProcess(command, args, {
					cwd: options.cwd || this.workspacePath,
					env: options.env,
					timeout: options.timeout,
					onStdout,
					onStderr,
				}).then(result => ({ code: result.exitCode ?? 0, stdout: result.stdout, stderr: result.stderr }));
			},
		};
	}

	setEsp32OtaHooks(hooks: Esp32OtaBuildHooks | null): void {
		this.esp32OtaHooks = hooks;
	}

	/**
	 * Run PlatformIO for a project outside the workspace (the ESP32 Wi-Fi setup firmware, spec 086)
	 * with the same Core the workspace uses. `python()` is the interpreter that runs PlatformIO,
	 * which ships pyserial for the serial setup session.
	 */
	async withPlatformio<T>(operation: (pio: {
		run(args: string[], options: { cwd: string; timeoutMs: number; onOutput?: (line: string) => void }): Promise<{ code: number; stdout: string; stderr: string }>;
		python(): Promise<string | undefined>;
		/** Environment PlatformIO runs with (managed Cores redirect build and package folders). */
		env(): NodeJS.ProcessEnv | undefined;
	}) => Promise<T>): Promise<T> {
		if (!this.workspaceTrusted()) {throw new Error('WORKSPACE_UNTRUSTED');}
		if (!(await this.checkPioInstalled())) {throw new Error('PIO_NOT_FOUND');}
		const api = {
			run: (args: string[], options: { cwd: string; timeoutMs: number; onOutput?: (line: string) => void }) => {
				const platformio = this.getPlatformioSpawnCommand(args);
				const forward = (data: string) => data.split('\n').filter(line => line.trim()).forEach(line => options.onOutput?.(line));
				return this.streamingExecutor.spawn(platformio.command, platformio.args, { cwd: options.cwd, timeout: options.timeoutMs, env: api.env() }, forward, forward);
			},
			python: async () => {
				const invocation = this.pioInvocation;
				if (invocation?.mode === 'python-module') {return invocation.command;}
				try {
					const { stdout } = await this.executePlatformio(['system', 'info', '--json-output'], { timeout: 30_000 });
					const value = (JSON.parse(stdout) as { python_exe?: { value?: unknown } }).python_exe?.value;
					return typeof value === 'string' && value ? value : undefined;
				} catch {
					return undefined;
				}
			},
			// The object cache belongs to the workspace project only.
			env: () => this.pioEnvironment && { ...this.pioEnvironment, PLATFORMIO_BUILD_CACHE_DIR: undefined },
		};
		if (!this.coreEnvironmentManager) {
			return operation(api);
		}
		return this.coreEnvironmentManager.run({
			workload: 'arduino',
			workspaceUri: this.workspacePath,
			phase: 'project-process',
			operation: environment => {
				this.useCoreEnvironment(environment);
				return operation(api);
			},
		});
	}

	private quoteInjectedExecutorArg(value: string): string {
		if (/[\r\n]/.test(value)) {
			throw new Error('Command argument contains unsupported newline characters');
		}
		return `"${value.replace(/(["\\$`])/g, '\\$1')}"`;
	}

	private executeFile(
		filePath: string,
		args: string[],
		options?: { timeout?: number; cwd?: string; env?: NodeJS.ProcessEnv }
	): Promise<{ stdout: string; stderr: string }> {
		if (this.executor.execFile) {
			return this.executor.execFile(filePath, args, options);
		}
		if (!this.executor.exec) {
			throw new Error('No command executor is available');
		}

		// 向後相容測試注入的舊 executor；生產環境固定使用 shell-free execFile。
		const command = [filePath, ...args].map(value => this.quoteInjectedExecutorArg(value)).join(' ');
		return this.executor.exec(command, options);
	}

	private getPlatformioCustomPathEntries(): string[] {
		const customPath = vscode.workspace.getConfiguration('platformio-ide').get<unknown>('customPATH');
		return parsePlatformioCustomPath(customPath);
	}

	private async resolveWorkingPlatformioInvocation(): Promise<PlatformioInvocationResolution> {
		const resolution = await resolvePlatformioInvocation({
			existsSync: filePath => this.fileSystem.existsSync(filePath),
			probe: (filePath, args, options) => this.executeFile(filePath, args, options),
			customPathEntries: this.getPlatformioCustomPathEntries(),
		});
		this.lastPioResolution = resolution;
		this.pioInvocation = resolution.invocation;
		return resolution;
	}

	private async ensurePlatformioInvocation(): Promise<PlatformioInvocation | null> {
		return this.pioInvocation ?? (await this.resolveWorkingPlatformioInvocation()).invocation;
	}

	private getPlatformioUnavailableMessage(): string {
		if ((this.lastPioResolution?.foundCandidates.length ?? 0) > 0) {
			return 'PlatformIO Core was found but could not be started. Check the PlatformIO diagnostic panel for details.';
		}
		if (this.providerInstalled()) {
			return 'PlatformIO provider is installed, but Core is not ready yet. Wait for initialization to finish, then try again.';
		}
		return 'PlatformIO environment not found. Open the Blockly editor to trigger automatic setup.';
	}

	private async executePlatformio(
		args: string[],
		options?: { timeout?: number; cwd?: string }
	): Promise<{ stdout: string; stderr: string }> {
		const invocation = await this.ensurePlatformioInvocation();
		if (!invocation) {
			throw new Error('PlatformIO Core is unavailable');
		}
		return this.executeFile(invocation.command, [...invocation.prefixArgs, ...args], {
			...options,
			env: this.pioEnvironment,
		});
	}

	private getPlatformioSpawnCommand(args: string[]): { command: string; args: string[]; env?: NodeJS.ProcessEnv } {
		if (!this.pioInvocation) {
			throw new Error('PlatformIO Core is unavailable');
		}
		return {
			command: this.pioInvocation.command,
			args: [...this.pioInvocation.prefixArgs, ...args],
			env: this.pioEnvironment,
		};
	}

	private useCoreEnvironment(environment: CoreEnvironment): void {
		this.pioInvocation = {
			command: environment.invocation.command,
			prefixArgs: [...environment.invocation.prefixArgs],
			mode: environment.invocation.prefixArgs.includes('platformio') ? 'python-module' : 'direct',
			source: 'path-search',
		};
		this.pioEnvironment = { ...environment.invocation.env };
		// Adding or removing a library makes PlatformIO clear the build folder; this keeps the
		// unchanged Arduino framework objects so only the changed files compile again.
		this.pioEnvironment.PLATFORMIO_BUILD_CACHE_DIR ||= resolveObjectCacheDir(this.workspacePath, this.pioEnvironment);
		this.coreId = environment.id;
		this.managedStorageRoot = environment.id === 'managed' ? environment.storageRoot : null;
		this.managedWorkRoot = environment.id === 'managed' ? environment.workRoot ?? null : null;
	}

	private redactManagedStorage(value: string): string {
		const flags = process.platform === 'win32' ? 'gi' : 'g';
		let redacted = value;
		for (const [root, label] of [
			[this.managedWorkRoot, '<pio-work-root>'],
			[this.managedStorageRoot, '<managed-runtime>'],
		] as const) {
			if (!root) {continue;}
			const escaped = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			redacted = redacted.replace(new RegExp(escaped, flags), label);
		}
		return redacted;
	}

	private commandErrorCode(error: unknown): string {
		const candidate = error && typeof error === 'object' ? error as { code?: unknown; error?: unknown } : null;
		const nested = candidate?.error && typeof candidate.error === 'object'
			? candidate.error as { code?: unknown }
			: null;
		return String(candidate?.code ?? nested?.code ?? 'unknown');
	}

	/**
	 * 取得 PlatformIO CLI 路徑
	 * @returns PlatformIO CLI 執行檔路徑
	 */
	getPioPath(): string {
		const homeDir = os.homedir();
		const isWindows = process.platform === 'win32';

		if (isWindows) {
			return path.join(homeDir, '.platformio', 'penv', 'Scripts', 'pio.exe');
		} else {
			return path.join(homeDir, '.platformio', 'penv', 'bin', 'pio');
		}
	}

	/**
	 * 檢查 PlatformIO CLI 是否已安裝
	 * @returns 是否已安裝
	 */
	async checkPioInstalled(): Promise<boolean> {
		if (this.coreEnvironmentManager) {
			const selection = await this.coreEnvironmentManager.getEnvironment('arduino', this.workspacePath);
			this.lastCoreSelectionFailure = selection.selected ? null : selection.failureClass ?? null;
			if (!selection.selected) {return false;}
			this.useCoreEnvironment(selection.selected);
			log('[arduino] PlatformIO Core 選擇完成', 'info', {
				source: selection.selected.id,
				fallbackUsed: selection.fallbackUsed,
			});
			return true;
		}
		const resolution = await this.resolveWorkingPlatformioInvocation();
		if (!resolution.invocation) {
			const level = resolution.foundCandidates.length > 0 ? 'error' : 'warn';
			log('[arduino] PlatformIO Core 無可用啟動方式', level, {
				foundCandidates: resolution.foundCandidates.map(candidate => ({
					path: candidate.command,
					mode: candidate.mode,
					source: candidate.source,
				})),
			});
			return false;
		}

		log('[arduino] PlatformIO Core 檢查成功', 'info', {
			path: resolution.invocation.command,
			mode: resolution.invocation.mode,
			source: resolution.invocation.source,
			fallbackCount: resolution.failures.length,
		});
		return true;
	}

	private async prepareProjectPackages(board: string, onPackages?: (progress: PackageProgress) => void): Promise<void> {
		const platformio = this.getPlatformioSpawnCommand(['pkg', 'install', '--project-dir', this.workspacePath]);
		// Spec 076: measure what PlatformIO writes (download, unpack, copy) so the editor
		// can show one short label and a progress bar; raw lines go to the output panel only.
		const tracker = new PackageInstallProgressTracker(
			resolvePlatformioDirectories(platformio.env ?? process.env),
			PACKAGE_INSTALL_ESTIMATED_BYTES[board],
			this.progressFileSystem
		);
		await tracker.start();
		let lastSent = '';
		// A sample still running when PlatformIO exits must not report after the compile stage started.
		let finished = false;
		const report = (): void => {
			const snapshot = finished ? null : tracker.snapshot();
			if (!snapshot || !onPackages) {return;}
			const key = `${snapshot.phase}:${snapshot.percent}`;
			if (key !== lastSent) {
				lastSent = key;
				onPackages(snapshot);
			}
		};
		const forward = (data: string): void => {
			for (const raw of data.split(/\r?\n|\r/)) {
				const line = raw.trim();
				if (/^(?:.*Manager:\s*)?(Installing|Resolving)\b|has been installed/i.test(line)) {
					log('[arduino] PlatformIO 套件', 'info', { line: this.redactManagedStorage(line).slice(0, 200) });
				}
			}
			if (tracker.observeOutput(data)) {
				report();
			}
		};
		const timer = setInterval(() => {
			void tracker.sample().then(report, () => undefined);
		}, this.packageProgressIntervalMs);
		let result: { code: number; stdout: string; stderr: string };
		try {
			result = await this.streamingExecutor.spawn(
				platformio.command,
				platformio.args,
				{ timeout: this.prepareTimeout, cwd: this.workspacePath, env: platformio.env },
				forward,
				forward
			);
		} finally {
			finished = true;
			clearInterval(timer);
		}
		if (tracker.snapshot()) {
			const measured = await tracker.sample();
			log('[arduino] 專案套件準備完成', 'info', { board, measuredBytes: measured, estimatedBytes: PACKAGE_INSTALL_ESTIMATED_BYTES[board] ?? null });
		}
		if (result.code !== 0) {
			const tail = `${result.stdout}\n${result.stderr}`.split(/\r?\n/).filter(line => line.trim()).slice(-12).join('\n');
			log('[arduino] PlatformIO 套件準備失敗', 'warn', { code: result.code, output: this.redactManagedStorage(tail) });
			throw new PlatformioProcessError('PlatformIO package preparation failed', true, result.code, result.stdout, result.stderr);
		}
	}

	private async warnForUnpinnedPlatform(): Promise<void> {
		if (!this.warnUnpinnedPlatform || !this.fileSystem.readFileSync) {return;}
		const iniPath = path.join(this.workspacePath, 'platformio.ini');
		if (!this.fileSystem.existsSync(iniPath)) {return;}
		const packages = findUnpinnedPlatformPackages(this.fileSystem.readFileSync(iniPath, 'utf8'));
		if (packages.length > 0) {await this.warnUnpinnedPlatform(packages);}
	}

	/**
	 * 偵測連接的 Arduino 裝置
	 * @returns 偵測結果，包含是否有裝置、連接埠資訊及指令是否失敗
	 */
	async detectDevices(): Promise<{ hasDevice: boolean; port?: string; devices: ArduinoPortInfo[]; commandFailed: boolean }> {
		try {
			const result = await this.executePlatformio(['device', 'list', '--json-output']);
			const deviceList = JSON.parse(result.stdout);

			// 過濾有效的 Arduino 裝置（排除藍牙裝置）
			const validDevices: ArduinoPortInfo[] = [];
			for (const device of deviceList) {
				// 跳過藍牙裝置
				if (device.description && device.description.toLowerCase().includes('bluetooth')) {
					continue;
				}
				// 跳過沒有描述的虛擬裝置
				if (!device.description || device.description === 'n/a') {
					continue;
				}
				validDevices.push({
					port: device.port,
					description: device.description,
					hwid: device.hwid,
				});
			}

			log('[arduino] 偵測到裝置', 'info', { count: validDevices.length, devices: validDevices });

			if (validDevices.length > 0) {
				return {
					hasDevice: true,
					port: validDevices[0].port, // 預設使用第一個裝置
					devices: validDevices,
					commandFailed: false,
				};
			}

			return { hasDevice: false, devices: [], commandFailed: false };
		} catch (error) {
			log('[arduino] 裝置偵測失敗', 'error', { code: this.commandErrorCode(error) });
			return { hasDevice: false, devices: [], commandFailed: true };
		}
	}

	/**
	 * 同步 PlatformIO 設定
	 * @param request 上傳請求
	 */
	private async syncSettings(request: ArduinoUploadRequest): Promise<void> {
		const libDeps = request.lib_deps || [];
		const buildFlags = request.build_flags || [];
		const libLdfMode = request.lib_ldf_mode || null;

		log('[arduino] 同步 PlatformIO 設定', 'info', {
			libDeps: libDeps.length,
			buildFlags: buildFlags.length,
			libLdfMode,
		});

		await this.settingsManager.syncPlatformIOSettings(libDeps, buildFlags, libLdfMode);
	}

	private coreIdentity(): CoreIdentity | null {
		if (!this.pioInvocation) {return null;}
		return {
			id: this.coreId ?? `local:${this.pioInvocation.source}`,
			command: [this.pioInvocation.command, ...this.pioInvocation.prefixArgs].join('\0'),
			env: this.pioEnvironment,
		};
	}

	/** Fingerprint the project; any failure only turns the shortcut off (spec 077). */
	private async computeBuildInputs(): Promise<{ inputs: BuildInputs; core: CoreIdentity } | null> {
		const core = this.coreIdentity();
		if (!core) {return null;}
		try {
			const inputs = await this.buildCache.computeInputs(core);
			return inputs ? { inputs, core } : null;
		} catch (error) {
			log('[arduino] 無法計算建置快取鍵，改走完整流程', 'warn', { code: this.commandErrorCode(error) });
			return null;
		}
	}

	/** True when src/, platformio.ini, and the Core still hash to what the build started with (spec 078). */
	private async isUnchangedSince(fingerprint: { inputs: BuildInputs; core: CoreIdentity }): Promise<boolean> {
		const after = await this.computeBuildInputs();
		const unchanged = after !== null
			&& after.inputs.buildKey === fingerprint.inputs.buildKey
			&& after.inputs.prepareKey === fingerprint.inputs.prepareKey;
		if (!unchanged) {
			log('[arduino] 編譯期間專案檔案有變更，不記錄這次的韌體', 'info');
		}
		return unchanged;
	}

	/**
	 * 可以跳過編譯時回傳要燒錄的連接埠，否則回傳 null（spec 077）。
	 * AVR 的 nobuild 上傳和平常一樣寫入整個程式；ESP32 只寫 firmware.bin，
	 * 所以只用在上次完整燒錄過的連接埠，並在燒錄後比對晶片 MAC。
	 */
	private async findReuse(inputs: BuildInputs, core: CoreIdentity): Promise<{ port: string; mac: string | null } | null> {
		try {
			if (!(await this.buildCache.canReuseBuild(inputs, core))) {return null;}
			const mode = reuseModeFor(inputs.platforms);
			if (mode === 'whole') {return { port: 'auto', mac: null };}
			if (mode !== 'app-only') {return null;}
			const flashed = await this.buildCache.flashedDevice(core);
			// 快取檔在工作區裡，只接受像 COM35、/dev/ttyUSB0 這樣的連接埠名稱
			if (!flashed || !/^(?!-)[\w./:\\-]+$/.test(flashed.port)) {return null;}
			return { port: flashed.port, mac: flashed.mac };
		} catch (error) {
			log('[arduino] 無法判斷能否沿用上次的韌體，改走完整流程', 'warn', { code: this.commandErrorCode(error) });
			return null;
		}
	}

	/**
	 * 儲存程式碼到 src/main.cpp
	 * @param code 程式碼內容
	 */
	private async saveCode(code: string): Promise<void> {
		const srcDir = path.join(this.workspacePath, 'src');
		const mainCppPath = path.join(srcDir, 'main.cpp');

		// 確保 src 目錄存在
		if (!this.fileSystem.existsSync(srcDir)) {
			this.fileSystem.mkdirSync(srcDir, { recursive: true });
		}

		// 內容相同就不重寫，保留檔案時間，避免 PlatformIO 以為程式改了（spec 077）
		if (this.fileSystem.readFileSync && this.fileSystem.existsSync(mainCppPath)) {
			try {
				if (this.fileSystem.readFileSync(mainCppPath, 'utf8') === code) {
					log('[arduino] 程式碼沒有變更，保留 main.cpp', 'info', { path: mainCppPath });
					return;
				}
			} catch {
				// 讀不到就照常覆寫
			}
		}

		this.fileSystem.writeFileSync(mainCppPath, code);
		log('[arduino] 程式碼已儲存', 'info', { path: mainCppPath });
	}

	/**
	 * 取得已耗時（毫秒）
	 */
	private getElapsed(): number {
		return this.startTime > 0 ? Date.now() - this.startTime : 0;
	}

	/**
	 * 解析 PlatformIO 編譯輸出以取得進度
	 * @param output 輸出文字
	 * @returns 解析的進度百分比 (0-100) 或 undefined
	 */
	private parseCompileProgress(output: string): number | undefined {
		// PlatformIO 輸出格式範例：
		// Compiling .pio/build/esp32dev/src/main.cpp.o
		// Linking .pio/build/esp32dev/firmware.elf
		// Building .pio/build/esp32dev/firmware.bin

		// 根據編譯階段估算進度
		if (output.includes('Installing') || output.includes('Resolving')) {
			return 5; // 安裝依賴
		}
		if (output.includes('Compiling') && output.includes('FrameworkArduino')) {
			return 15; // 編譯框架（首次編譯較慢）
		}
		if (output.includes('Compiling') && output.includes('.cpp.o')) {
			return 40; // 編譯使用者程式碼
		}
		if (output.includes('Compiling') && output.includes('.c.o')) {
			return 50; // 編譯 C 檔案
		}
		if (output.includes('Archiving')) {
			return 60; // 打包
		}
		if (output.includes('Indexing')) {
			return 65; // 索引
		}
		if (output.includes('Linking')) {
			return 75; // 連結
		}
		if (output.includes('Building') && output.includes('.bin')) {
			return 90; // 產生 binary
		}
		if (output.includes('Checking size') || output.includes('RAM:') || output.includes('Flash:')) {
			return 95; // 檢查大小
		}
		if (output.includes('SUCCESS') || output.includes('successfully')) {
			return 100;
		}

		return undefined;
	}

	/**
	 * 從編譯輸出中提取有意義的訊息
	 * @param line 輸出行
	 * @returns 格式化的訊息
	 */
	private extractCompileMessage(line: string): string {
		// 提取正在編譯的檔案名稱
		if (line.includes('Compiling')) {
			// 匹配路徑中的檔案名稱
			const match = line.match(/Compiling\s+(?:\.pio\/build\/[^/]+\/)?(?:src\/)?(.+?\.(?:cpp|c|S))/i);
			if (match) {
				const fileName = match[1].replace(/\.o$/, '');
				// 截斷過長的檔案名
				return fileName.length > 30 ? `Compiling ...${fileName.slice(-27)}` : `Compiling ${fileName}`;
			}
			return 'Compiling...';
		}
		if (line.includes('Linking')) {
			return 'Linking firmware...';
		}
		if (line.includes('Building') && line.includes('.bin')) {
			return 'Building firmware.bin...';
		}
		if (line.includes('Checking size')) {
			return 'Checking memory usage...';
		}
		// 提取記憶體使用資訊 - 格式: RAM:   [=         ]  13.8% (used 45380 bytes from 327680 bytes)
		const ramMatch = line.match(/RAM:\s*\[[=\s]*\]\s*(\d+\.?\d*)%\s*\(used\s+(\d+)\s*bytes\s+from\s+(\d+)/i);
		if (ramMatch) {
			return `RAM: ${ramMatch[1]}% (${this.formatBytes(parseInt(ramMatch[2]))}/${this.formatBytes(parseInt(ramMatch[3]))})`;
		}
		const flashMatch = line.match(/Flash:\s*\[[=\s]*\]\s*(\d+\.?\d*)%\s*\(used\s+(\d+)\s*bytes\s+from\s+(\d+)/i);
		if (flashMatch) {
			return `Flash: ${flashMatch[1]}% (${this.formatBytes(parseInt(flashMatch[2]))}/${this.formatBytes(parseInt(flashMatch[3]))})`;
		}
		if (line.includes('SUCCESS')) {
			return 'Compilation successful!';
		}
		if (line.includes('Archiving')) {
			return 'Archiving libraries...';
		}
		if (line.includes('Installing') || line.includes('Resolving')) {
			return 'Installing dependencies...';
		}
		return '';
	}

	/**
	 * 格式化位元組數為可讀格式
	 * @param bytes 位元組數
	 * @returns 格式化字串 (如 "745KB")
	 */
	private formatBytes(bytes: number): string {
		if (bytes < 1024) {
			return `${bytes}B`;
		}
		if (bytes < 1024 * 1024) {
			return `${(bytes / 1024).toFixed(0)}KB`;
		}
		return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
	}

	/**
	 * 從上傳輸出中提取有意義的訊息
	 * @param line 輸出行
	 * @param progress 當前進度
	 * @returns 格式化的訊息
	 */
	private extractUploadMessage(line: string, progress: number): string {
		// 上傳協議配置
		if (line.includes('Configuring upload protocol')) {
			return 'Configuring upload...';
		}
		if (line.includes('Looking for upload port')) {
			return 'Detecting port...';
		}
		// 自動偵測埠 - 格式: Auto-detected: COM9
		const portMatch = line.match(/Auto-detected:\s*(\S+)/i);
		if (portMatch) {
			return `Port: ${portMatch[1]}`;
		}
		if (line.includes('Uploading') && line.includes('.bin')) {
			return 'Uploading firmware...';
		}
		if (line.includes('Connecting')) {
			return 'Connecting to device...';
		}
		// 晶片偵測 - 格式: Chip is ESP32-D0WD-V3 (revision v3.1)
		const chipMatch = line.match(/Chip is ([^(]+)/i);
		if (chipMatch) {
			return `Chip: ${chipMatch[1].trim()}`;
		}
		// 功能列表
		if (line.includes('Features:')) {
			const featMatch = line.match(/Features:\s*(.+)/i);
			if (featMatch) {
				// 截取前幾個功能
				const features = featMatch[1].split(',').slice(0, 3).join(', ');
				return `Features: ${features}`;
			}
		}
		if (line.includes('Uploading stub')) {
			return 'Uploading stub...';
		}
		if (line.includes('Running stub')) {
			return 'Running stub...';
		}
		if (line.includes('Changing baud rate')) {
			const baudMatch = line.match(/to\s+(\d+)/i);
			if (baudMatch) {
				return `Baud: ${parseInt(baudMatch[1]) / 1000}k`;
			}
		}
		if (line.includes('Flash will be erased')) {
			return 'Erasing flash...';
		}
		// 壓縮資訊 - 格式: Compressed 769728 bytes to 497592...
		const compressMatch = line.match(/Compressed\s+(\d+)\s*bytes to\s+(\d+)/i);
		if (compressMatch) {
			const original = parseInt(compressMatch[1]);
			const compressed = parseInt(compressMatch[2]);
			const ratio = ((1 - compressed / original) * 100).toFixed(0);
			return `Compressed: ${this.formatBytes(original)} → ${this.formatBytes(compressed)} (${ratio}% saved)`;
		}
		// 寫入進度 - 格式: Writing at 0x00010000... (3 %)
		if (line.includes('Writing at')) {
			return `Writing flash: ${progress}%`;
		}
		// 寫入完成 - 格式: Wrote 769728 bytes (497592 compressed) at 0x00010000 in 11.6 seconds
		const wroteMatch = line.match(/Wrote\s+(\d+)\s*bytes.*in\s+([\d.]+)\s*seconds.*\((\d+\.?\d*)\s*kbit/i);
		if (wroteMatch) {
			return `Wrote ${this.formatBytes(parseInt(wroteMatch[1]))} @ ${wroteMatch[3]} kbit/s`;
		}
		if (line.includes('Hash of data verified')) {
			return 'Verified ✓';
		}
		if (line.includes('Hard resetting')) {
			return 'Resetting device...';
		}
		if (line.includes('Leaving')) {
			return 'Finishing...';
		}
		// SUCCESS 訊息 - 格式: [SUCCESS] Took 24.81 seconds
		const successMatch = line.match(/\[SUCCESS\]\s*Took\s+([\d.]+)\s*seconds/i);
		if (successMatch) {
			return `Done in ${successMatch[1]}s ✓`;
		}
		// 預設訊息（只在有進度時顯示）
		if (progress > 0) {
			return `Uploading: ${progress}%`;
		}
		return '';
	}

	/**
	 * 解析 PlatformIO 上傳輸出以取得進度
	 * @param output 輸出文字
	 * @returns 解析的進度百分比 (0-100) 或 undefined
	 */
	private parseUploadProgress(output: string): number | undefined {
		// ESP32 esptool 輸出格式：
		// Writing at 0x00010000... (3 %)
		// Writing at 0x00020000... (50 %)
		const espMatch = output.match(/Writing at 0x[0-9a-f]+\.\.\.\s*\((\d+)\s*%\)/i);
		if (espMatch) {
			return parseInt(espMatch[1], 10);
		}

		// AVR avrdude 輸出格式：
		// Writing | ################################################## | 100% 2.44s
		// Reading | ################################################## | 100% 1.12s
		const avrMatch = output.match(/(?:Writing|Reading)\s*\|\s*#+\s*\|\s*(\d+)%/i);
		if (avrMatch) {
			return parseInt(avrMatch[1], 10);
		}

		// 另一種 avrdude 格式：
		// avrdude: writing flash (5678 bytes)
		// avrdude: 5678 bytes of flash written
		if (output.includes('bytes of flash written') || output.includes('bytes of flash verified')) {
			return 100;
		}

		// 連接階段
		if (output.includes('Connecting') || output.includes('Serial port')) {
			return 5;
		}
		if (output.includes('Chip is') || output.includes('Detected')) {
			return 10;
		}
		if (output.includes('Erasing flash') || output.includes('erasing')) {
			return 15;
		}
		if (output.includes('Compressed') || output.includes('compressed')) {
			return 20;
		}
		if (output.includes('Leaving') || output.includes('Hard resetting')) {
			return 100;
		}

		return undefined;
	}

	/**
	 * 執行編譯（含即時進度）
	 * @param onProgress 進度回調
	 * @returns 編譯結果
	 */
	private async compileWithProgress(
		onProgress?: (subProgress: number, message: string) => void
	): Promise<{ success: boolean; error?: string; details?: string }> {
		try {
			log('[arduino] 開始編譯（串流模式）', 'info');

			let lastProgress = 0;
			let lastMessage = 'Starting compilation...';
			let stderrOutput = '';
			const platformio = this.getPlatformioSpawnCommand([
				'run',
				'--project-dir',
				this.workspacePath,
			]);

			const result = await this.streamingExecutor.spawn(
				platformio.command,
				platformio.args,
				{
					timeout: this.compileTimeout,
					cwd: this.workspacePath,
					env: platformio.env,
				},
				// stdout 回調
				(data: string) => {
					const lines = data.split('\n').filter(l => l.trim());
					for (const line of lines) {
						const progress = this.parseCompileProgress(line);
						if (progress !== undefined && progress > lastProgress) {
							lastProgress = progress;
							const message = this.extractCompileMessage(line);
							if (message) {
								lastMessage = message;
							}
							onProgress?.(lastProgress, lastMessage);
						} else {
							// 即使沒有進度變化，也更新訊息（如記憶體使用資訊）
							const message = this.extractCompileMessage(line);
							if (message && message !== lastMessage) {
								lastMessage = message;
								onProgress?.(lastProgress, lastMessage);
							}
						}
					}
				},
				// stderr 回調（PlatformIO 把部分資訊寫到 stderr）
				(data: string) => {
					stderrOutput += data;
					const lines = data.split('\n').filter(l => l.trim());
					for (const line of lines) {
						const progress = this.parseCompileProgress(line);
						if (progress !== undefined && progress > lastProgress) {
							lastProgress = progress;
							const message = this.extractCompileMessage(line);
							if (message) {
								lastMessage = message;
							}
							onProgress?.(lastProgress, lastMessage);
						} else {
							const message = this.extractCompileMessage(line);
							if (message && message !== lastMessage) {
								lastMessage = message;
								onProgress?.(lastProgress, lastMessage);
							}
						}
					}
				}
			);

			// 檢查返回碼
			if (result.code !== 0) {
				const errorMessage = this.parseCompileError(stderrOutput || result.stderr || 'Compilation failed');
				log('[arduino] 編譯失敗 (code=' + result.code + ')', 'error', { error: errorMessage });
				return {
					success: false,
					error: 'Compilation failed',
					details: errorMessage,
				};
			}

			log('[arduino] 編譯成功', 'info');
			return { success: true };
		} catch (error: any) {
			const errorMessage = this.parseCompileError(error.stderr || error.message || String(error));
			log('[arduino] 編譯失敗', 'error', { error: errorMessage });
			return {
				success: false,
				error: 'Compilation failed',
				details: errorMessage,
			};
		}
	}

	/**
	 * ESP32 Wi-Fi upload (spec 086): build only (or reuse an unchanged build, spec 077), then push
	 * firmware.bin to the paired board. Never falls back to USB (FR-011).
	 */
	private async compileAndPushOverWifi(
		sendProgress: (stage: ArduinoUploadStage, progress: number, message: string, subProgress?: number) => void
	): Promise<{ success: boolean; error?: string; details?: string; stage?: 'compiling' | 'uploading'; wifiErrorCode?: Esp32OtaErrorCode; errorCode?: 'path-too-long'; reachedUpload?: boolean; uploadPort?: string; chipMac?: string }> {
		const hooks = this.esp32OtaHooks;
		if (!hooks) {
			return { success: false, stage: 'uploading', error: 'Wi-Fi upload is not available', wifiErrorCode: 'not-paired' };
		}
		// 先找板子再編譯（比照 CyberBrick 先連線）：板子沒開時幾秒內就說找不到，不用等編譯完
		if (hooks.findBoard) {
			sendProgress('connecting', 15, 'Looking for the board on Wi-Fi...');
			if (!(await hooks.findBoard())) {
				log('[arduino] Wi-Fi 上傳前找不到板子', 'info');
				return { success: false, stage: 'uploading', error: 'Wi-Fi upload failed', details: 'offline', wifiErrorCode: 'offline' };
			}
		}
		const fingerprint = await this.computeBuildInputs();
		const reusable = fingerprint ? await this.buildCache.canReuseBuild(fingerprint.inputs, fingerprint.core) : false;
		if (!reusable) {
			sendProgress('compiling', 20, 'Building...', 0);
			if (fingerprint) {await this.buildCache.invalidateBuild(fingerprint.core);}
			const built = await this.compileWithProgress((subProgress, message) => {
				sendProgress('compiling', 20 + Math.round(subProgress * 0.35), message, subProgress);
			});
			if (!built.success) {
				return { success: false, stage: 'compiling', error: built.error, details: built.details };
			}
			if (fingerprint && await this.isUnchangedSince(fingerprint)) {
				await this.buildCache.markBuilt(fingerprint.inputs, fingerprint.core);
			}
		} else {
			log('[arduino] 程式沒有變更，經 Wi-Fi 上傳上次的韌體', 'info');
		}
		let env = fingerprint?.inputs.env ?? null;
		if (!env) {
			try {
				env = resolveDefaultEnvironment(String(await fs.promises.readFile(path.join(this.workspacePath, 'platformio.ini'), 'utf8')));
			} catch {
				env = null;
			}
		}
		if (!env) {
			return { success: false, stage: 'uploading', error: 'Wi-Fi upload failed', wifiErrorCode: 'firmware-missing' };
		}
		const firmwarePath = path.join(resolveBuildRoot(this.workspacePath, this.pioEnvironment ?? process.env), env, 'firmware.bin');
		try {
			// 和 CyberBrick 一樣分段顯示：連接裝置 → 上傳程式 → 驗證（板子比對並寫入）→ 重啟裝置，進度一路往上
			await hooks.push(firmwarePath, (percent, message, stage) => {
				switch (stage) {
					case 'connecting':
						sendProgress('connecting', 60, message);
						break;
					case 'verifying':
						sendProgress('verifying', 88, message);
						break;
					case 'restarting':
						sendProgress('restarting', 93, message);
						break;
					case 'completed':
						sendProgress('restarting', 98, message);
						break;
					default:
						sendProgress('uploading', 63 + Math.round(percent * 0.25), message, percent);
				}
			});
			return { success: true };
		} catch (error) {
			const code: Esp32OtaErrorCode = error instanceof Esp32OtaError ? error.code : 'offline';
			log('[arduino] Wi-Fi 上傳失敗', 'warn', { code });
			return { success: false, stage: 'uploading', error: 'Wi-Fi upload failed', details: code, wifiErrorCode: code };
		}
	}

	/**
	 * 執行編譯並上傳到裝置（含即時進度）
	 * PlatformIO 的 --target upload 會自動檢查是否需要重新編譯
	 * @param port 連接埠，使用 'auto' 讓 PlatformIO 自動偵測
	 * @param onCompileProgress 編譯進度回調
	 * @param onUploadProgress 上傳進度回調
	 * @returns 上傳結果
	 */
	private async compileAndUploadWithProgress(
		port: string,
		onCompileProgress?: (subProgress: number, message: string) => void,
		onUploadProgress?: (subProgress: number, message: string) => void,
		reuseBuild = false
	): Promise<{
		success: boolean;
		error?: string;
		details?: string;
		stage?: 'compiling' | 'uploading';
		errorCode?: 'path-too-long';
		/** PlatformIO got as far as flashing, so the firmware was built (spec 077). */
		reachedUpload?: boolean;
		/** Serial port PlatformIO flashed, read from its output (spec 077). */
		uploadPort?: string;
		/** Chip MAC esptool printed while flashing (ESP32, spec 077). */
		chipMac?: string;
	}> {
		try {
			log(reuseBuild ? '[arduino] 程式沒有變更，直接上傳上次的韌體' : '[arduino] 開始編譯並上傳（串流模式）', 'info', { port });

			let lastCompileProgress = 0;
			let lastUploadProgress = 0;
			let stderrOutput = '';
			let isInUploadPhase = false;

			// 合併的逾時（編譯 + 上傳）
			const combinedTimeout = this.compileTimeout + this.uploadTimeout;

			// 建構命令參數
			// 如果 port 是 'auto'，不指定 --upload-port，讓 PlatformIO 自動偵測
			// reuseBuild：`-t nobuild` 讓 PlatformIO 跳過相依掃描與編譯，直接燒錄上次的韌體（spec 077）
			const args = ['run', ...(reuseBuild ? ['--target', 'nobuild'] : []), '--target', 'upload'];
			if (port !== 'auto') {
				args.push('--upload-port', port);
			}
			args.push('--project-dir', this.workspacePath);
			const platformio = this.getPlatformioSpawnCommand(args);

			const result = await this.streamingExecutor.spawn(
				platformio.command,
				platformio.args,
				{
					timeout: combinedTimeout,
					cwd: this.workspacePath,
					env: platformio.env,
				},
				// stdout 回調
				(data: string) => {
					const lines = data.split('\n').filter(l => l.trim());
					for (const line of lines) {
						// 檢測是否進入上傳階段
						if (line.includes('Uploading') || line.includes('upload protocol') || line.includes('Looking for upload port')) {
							isInUploadPhase = true;
						}

						if (!isInUploadPhase) {
							// 編譯階段
							const progress = this.parseCompileProgress(line);
							if (progress !== undefined && progress > lastCompileProgress) {
								lastCompileProgress = progress;
								const message = this.extractCompileMessage(line);
								if (message) {
									onCompileProgress?.(lastCompileProgress, message);
								}
							} else {
								const message = this.extractCompileMessage(line);
								if (message) {
									onCompileProgress?.(lastCompileProgress, message);
								}
							}
						} else {
							// 上傳階段
							const progress = this.parseUploadProgress(line);
							if (progress !== undefined && progress > lastUploadProgress) {
								lastUploadProgress = progress;
								const message = this.extractUploadMessage(line, progress);
								onUploadProgress?.(lastUploadProgress, message);
							} else {
								const message = this.extractUploadMessage(line, lastUploadProgress);
								if (message && !message.includes('%')) {
									onUploadProgress?.(lastUploadProgress, message);
								}
							}
						}
					}
				},
				// stderr 回調
				(data: string) => {
					stderrOutput += data;
					const lines = data.split('\n').filter(l => l.trim());
					for (const line of lines) {
						// 檢測是否進入上傳階段
						if (line.includes('Uploading') || line.includes('upload protocol') || line.includes('Looking for upload port')) {
							isInUploadPhase = true;
						}

						if (!isInUploadPhase) {
							// 編譯階段
							const progress = this.parseCompileProgress(line);
							if (progress !== undefined && progress > lastCompileProgress) {
								lastCompileProgress = progress;
								const message = this.extractCompileMessage(line);
								if (message) {
									onCompileProgress?.(lastCompileProgress, message);
								}
							} else {
								const message = this.extractCompileMessage(line);
								if (message) {
									onCompileProgress?.(lastCompileProgress, message);
								}
							}
						} else {
							// 上傳階段
							const progress = this.parseUploadProgress(line);
							if (progress !== undefined && progress > lastUploadProgress) {
								lastUploadProgress = progress;
								const message = this.extractUploadMessage(line, progress);
								onUploadProgress?.(lastUploadProgress, message);
							} else {
								const message = this.extractUploadMessage(line, lastUploadProgress);
								if (message && !message.includes('%')) {
									onUploadProgress?.(lastUploadProgress, message);
								}
							}
						}
					}
				}
			);

			// 檢查返回碼
			if (result.code !== 0) {
				// 判斷是編譯錯誤還是上傳錯誤
				// 檢查 stdout 內容來補充判斷（在測試環境中 streaming 回調可能不會觸發）
				const stdoutContent = result.stdout || '';
				const reachedUploadPhase =
					isInUploadPhase ||
					stdoutContent.includes('Uploading') ||
					stdoutContent.includes('upload protocol') ||
					stdoutContent.includes('Looking for upload port');
				const isCompileError = !reachedUploadPhase || stderrOutput.includes('error:') || stderrOutput.includes('Error:');
				const stage = isCompileError ? 'compiling' : 'uploading';
				const stderrForParsing = stderrOutput || result.stderr || '';
				if (isWindowsPathLengthFailure(`${stdoutContent}\n${stderrForParsing}`)) {
					log(`[arduino] ${stage === 'compiling' ? '編譯' : '上傳'}失敗：Windows 路徑過長`, 'error', {
						code: result.code,
						core: this.coreId ?? 'path-search',
						workRoot: this.managedWorkRoot ? 'short' : 'none',
					});
					return {
						success: false,
						error: 'Path too long',
						details: this.redactManagedStorage(this.parseCompileError(stderrForParsing || 'Path too long')).slice(0, 200),
						stage,
						errorCode: 'path-too-long',
						reachedUpload: reachedUploadPhase,
					};
				}
				const errorMessage = isCompileError
					? this.parseCompileError(stderrForParsing || 'Compilation failed')
					: this.parseUploadError(stderrForParsing || 'Upload failed');
				const classifiedError = isCompileError ? 'Compilation failed' : this.classifyUploadError(stderrForParsing);
				log(`[arduino] ${stage === 'compiling' ? '編譯' : '上傳'}失敗 (code=${result.code})`, 'error', { error: errorMessage });
				return {
					success: false,
					error: classifiedError,
					details: errorMessage.slice(0, 200),
					stage,
					reachedUpload: reachedUploadPhase,
				};
			}

			// 從完整輸出讀燒錄的連接埠與晶片 MAC（串流片段可能把一行切斷）
			let uploadPort: string | undefined;
			let chipMac: string | undefined;
			for (const line of (result.stdout || '').split(/\r?\n/)) {
				uploadPort = uploadPort ?? line.match(/^(?:Auto-detected:|Using manually specified:|Serial port)\s+(\S+)/)?.[1];
				chipMac = chipMac ?? parseEsptoolMac(line) ?? undefined;
			}
			log('[arduino] 編譯並上傳成功', 'info');
			return { success: true, uploadPort, chipMac };
		} catch (error: any) {
			const failureClass = classifyCoreFailure(error, 'project-process');
			if (
				this.coreEnvironmentManager &&
				isCoreFallbackAllowed(failureClass, 'project-process', didCoreProcessStart(error))
			) {
				throw error;
			}
			const stdoutContent = error.stdout || '';
			const stderrContent = error.stderr || error.message || String(error);
			const reachedUploadPhase =
				stdoutContent.includes('Uploading') ||
				stdoutContent.includes('upload protocol') ||
				stdoutContent.includes('Looking for upload port');
			const isCompileError = !reachedUploadPhase;
			const stage = isCompileError ? 'compiling' : 'uploading';
			const errorMessage = isCompileError
				? this.parseCompileError(stderrContent || 'Compilation failed')
				: this.parseUploadError(stderrContent);
			const classifiedError = isCompileError ? 'Compilation failed' : this.classifyUploadError(stderrContent);
			log(`[arduino] ${stage === 'compiling' ? '編譯' : '上傳'}失敗`, 'error', { error: errorMessage });
			return {
				success: false,
				error: classifiedError,
				details: errorMessage.slice(0, 200),
				stage,
				reachedUpload: reachedUploadPhase,
			};
		}
	}

	/**
	 * 執行編譯（舊版，無即時進度，保留供測試用）
	 * @returns 編譯結果
	 */
	private async compile(): Promise<{ success: boolean; error?: string; details?: string }> {
		try {
			log('[arduino] 開始編譯', 'info');

			await this.executePlatformio(['run', '--project-dir', this.workspacePath], {
				timeout: this.compileTimeout,
				cwd: this.workspacePath,
			});

			log('[arduino] 編譯成功', 'info');
			return { success: true };
		} catch (error: any) {
			const errorMessage = this.parseCompileError(error.stderr || error.message || String(error));
			log('[arduino] 編譯失敗', 'error', { error: errorMessage });
			return {
				success: false,
				error: 'Compilation failed',
				details: errorMessage,
			};
		}
	}

	/**
	 * 執行上傳到裝置
	 * @param port 連接埠
	 * @returns 上傳結果
	 */
	private async uploadToDevice(port: string): Promise<{ success: boolean; error?: string; details?: string }> {
		try {
			log('[arduino] 開始上傳到裝置', 'info', { port });

			await this.executePlatformio([
				'run',
				'--target',
				'upload',
				'--upload-port',
				port,
				'--project-dir',
				this.workspacePath,
			], {
				timeout: this.uploadTimeout,
				cwd: this.workspacePath,
			});

			log('[arduino] 上傳成功', 'info');
			return { success: true };
		} catch (error: any) {
			const errorMessage = this.parseUploadError(error.stderr || error.message || String(error));
			log('[arduino] 上傳失敗', 'error', { error: errorMessage });
			return {
				success: false,
				error: 'Upload failed',
				details: errorMessage,
			};
		}
	}

	/**
	 * 解析編譯錯誤訊息
	 * @param stderr 錯誤輸出
	 * @returns 簡化的錯誤訊息
	 */
	parseCompileError(stderr: string): string {
		if (!stderr) {
			return 'Unknown compilation error';
		}

		// 嘗試提取 PlatformIO 錯誤摘要
		const errorPatterns = [
			// GCC 錯誤格式: file.cpp:line:col: error: message
			/\.cpp:\d+:\d+: error: (.+)/i,
			// PlatformIO 錯誤格式
			/Error: (.+)/i,
			// 一般錯誤
			/error: (.+)/i,
			// 找不到標頭檔
			/fatal error: (.+): No such file or directory/i,
		];

		for (const pattern of errorPatterns) {
			const match = stderr.match(pattern);
			if (match) {
				// 截取前 200 字元避免訊息過長
				return match[1].slice(0, 200);
			}
		}

		// 如果找不到特定錯誤，回傳截斷的 stderr
		const lines = stderr.split('\n').filter(line => line.trim().length > 0);
		const errorLines = lines.filter(line => line.toLowerCase().includes('error'));
		if (errorLines.length > 0) {
			return errorLines[0].slice(0, 200);
		}

		return stderr.slice(0, 200);
	}

	/**
	 * 根據 stderr 內容分類上傳錯誤
	 * @param stderr PlatformIO 的錯誤輸出
	 * @returns 語義化的錯誤分類字串（用於 WebView i18n 映射）
	 */
	classifyUploadError(stderr: string): string {
		if (!stderr) {
			return 'Upload failed';
		}
		const lower = stderr.toLowerCase();
		if (lower.includes('could not open port') || lower.includes('access denied') || lower.includes('device or resource busy')) {
			return 'Port is busy';
		}
		if (lower.includes('device disconnected')) {
			return 'Device disconnected';
		}
		if (lower.includes('timed out')) {
			return 'Upload timed out';
		}
		if (lower.includes('failed to connect') || lower.includes('chip sync')) {
			return 'Connection failed';
		}
		if (
			lower.includes('upload_port') ||
			lower.includes('no serial port') ||
			lower.includes('no boards found') ||
			lower.includes('looking for upload port')
		) {
			return 'No device detected';
		}
		return 'Upload failed';
	}

	/**
	 * 解析上傳錯誤訊息
	 * @param stderr 錯誤輸出
	 * @returns 簡化的錯誤訊息
	 */
	private parseUploadError(stderr: string): string {
		if (!stderr) {
			return 'Unknown upload error';
		}

		// 常見的上傳錯誤
		const errorPatterns = [
			// 連接埠錯誤
			/could not open port/i,
			/access denied/i,
			/device or resource busy/i,
			// 裝置斷線
			/device disconnected/i,
			/timed out/i,
			// ESP32 特有錯誤
			/failed to connect/i,
			/chip sync/i,
		];

		for (const pattern of errorPatterns) {
			if (pattern.test(stderr)) {
				const match = stderr.match(pattern);
				return match ? match[0] : 'Connection error';
			}
		}

		return stderr.slice(0, 200);
	}

	/**
	 * 建立失敗結果
	 */
	private createFailureResult(
		startTime: number,
		port: string,
		stage: ArduinoUploadStage,
		message: string,
		details?: string,
		errorCode?: 'path-too-long',
		coreSource: 'provider' | 'managed' = this.coreId === 'managed' ? 'managed' : 'provider'
	): ArduinoUploadResult {
		return {
			success: false,
			timestamp: new Date().toISOString(),
			port,
			duration: Date.now() - startTime,
			error: {
				stage,
				message: this.redactManagedStorage(message),
				details: details === undefined ? undefined : this.redactManagedStorage(details),
				...(errorCode ? { errorCode, coreSource } : {}),
			},
		};
	}

	/**
	 * 執行編譯/上傳
	 * @param request 上傳請求
	 * @param onProgress 進度回調
	 * @returns 上傳結果
	 */
	async upload(request: ArduinoUploadRequest, onProgress?: ArduinoProgressCallback): Promise<ArduinoUploadResult> {
		this.startTime = Date.now();

		// 輔助函式：發送帶耗時的進度
		const sendProgress = (
			stage: ArduinoUploadStage, progress: number, message: string, subProgress?: number, error?: string, packages?: PackageProgress
		) => {
			onProgress?.({
				stage,
				progress,
				message: this.redactManagedStorage(message),
				subProgress,
				elapsed: this.getElapsed(),
				error: error === undefined ? undefined : this.redactManagedStorage(error),
				...(packages ? { packages } : {}),
			});
		};

		try {
			if (!this.workspaceTrusted()) {
				const trustMessage = 'Trust this workspace before preparing packages, building, uploading, or monitoring a device.';
				sendProgress('failed', 0, trustMessage, undefined, 'WORKSPACE_UNTRUSTED');
				return this.createFailureResult(this.startTime, 'none', 'checking_pio', 'Workspace is not trusted', trustMessage);
			}

			// 階段 1: 同步設定 (5%)
			sendProgress('syncing', 5, 'Syncing settings...');
			await this.syncSettings(request);

			// 階段 2: 儲存工作區 (10%)
			sendProgress('saving', 10, 'Saving workspace...');
			await this.saveCode(request.code);
			await this.esp32OtaHooks?.beforeBuild(request.board);
			await this.warnForUnpinnedPlatform();

			// 階段 3: 檢查 PlatformIO (15%)
			sendProgress('checking_pio', 15, 'Checking compiler...');
			const hasPio = await this.checkPioInstalled();
			if (!hasPio) {
				if (this.lastCoreSelectionFailure === 'path-too-long') {
					sendProgress('failed', 15, PATH_TOO_LONG_MESSAGE, undefined, 'PATH_TOO_LONG');
					return this.createFailureResult(
						// Core 選擇失敗時路徑過長只會來自 Singular Core 的短工作位置（spec 074）
						this.startTime, 'none', 'checking_pio', 'Path too long', PATH_TOO_LONG_MESSAGE, 'path-too-long', 'managed'
					);
				}
				const notReady = this.getPlatformioUnavailableMessage();
				sendProgress('failed', 15, notReady, undefined, 'PIO_NOT_FOUND');
				return this.createFailureResult(this.startTime, 'none', 'checking_pio', 'PlatformIO CLI not found', notReady);
			}

			if (this.coreEnvironmentManager) {
				sendProgress('checking_pio', 18, 'Preparing project packages...');
				await this.coreEnvironmentManager.run({
					workload: 'arduino',
					workspaceUri: this.workspacePath,
					phase: 'prepare',
					operation: async environment => {
						this.useCoreEnvironment(environment);
						// 同一份 platformio.ini 與 Core 已準備過、平台也還在，就不再跑 pio pkg install（spec 077）
						const fingerprint = await this.computeBuildInputs();
						const platformsDir = resolvePlatformioDirectories(this.pioEnvironment ?? process.env).platforms;
						if (fingerprint && await this.buildCache.isPrepared(fingerprint.inputs, fingerprint.core, platformsDir)) {
							log('[arduino] 專案套件已就緒，略過套件準備', 'info');
							return;
						}
						await this.prepareProjectPackages(
							request.board,
							packages => sendProgress('checking_pio', 18, 'Preparing project packages...', undefined, undefined, packages)
						);
						if (fingerprint) {await this.buildCache.markPrepared(fingerprint.inputs, fingerprint.core);}
					},
				});
			}

			// 階段 4: 編譯並上傳 (20-95%)
			// 使用 --target upload，PlatformIO 會自動：
			// 1. 檢查是否需要重新編譯
			// 2. 編譯（如有需要）
			// 3. 嘗試上傳到連接的裝置
			// 若無板子，至少能確認編譯是否有語法錯誤
			const viaWifi = (await this.esp32OtaHooks?.wifiTarget(request.board)) === true;
			const runCompileAndUpload = async (): Promise<Awaited<ReturnType<typeof runPlatformio>> & { wifiErrorCode?: Esp32OtaErrorCode }> => {
				if (viaWifi) {
					return this.compileAndPushOverWifi(sendProgress);
				}
				// 程式、設定與 Core 都沒變、上次的韌體也還在：跳過約半分鐘的相依掃描，直接燒錄（spec 077）
				const fingerprint = await this.computeBuildInputs();
				const reuse = fingerprint ? await this.findReuse(fingerprint.inputs, fingerprint.core) : null;
				if (fingerprint && reuse) {
					sendProgress('uploading', 60, 'Uploading previous build (no changes)...', 0);
					const reused = await runPlatformio(true, reuse.port);
					const otherBoard = reused.success && reuse.mac !== null && reused.chipMac !== reuse.mac;
					if (otherBoard) {
						// ESP32 的 nobuild 只寫主程式；換了板子就馬上完整燒錄一次，補上 bootloader 與分割表
						log('[arduino] 連接的是另一塊板子，改為完整燒錄', 'info');
					} else if (reused.success || (reused.reachedUpload && reuse.port === 'auto')) {
						return reused;
					} else {
						// 還沒進入燒錄就失敗（例如韌體被刪掉），或 ESP32 在上次的固定連接埠燒錄失敗
						// （板子可能換到別的埠）：改走完整流程並自動偵測連接埠
						log('[arduino] 直接上傳上次的韌體失敗，改為完整流程', 'warn', { reachedUpload: Boolean(reused.reachedUpload) });
					}
				}
				sendProgress('compiling', 20, 'Building & uploading...', 0);
				if (fingerprint) {await this.buildCache.invalidateBuild(fingerprint.core);}
				await trimObjectCache(resolveObjectCacheDir(this.workspacePath, this.pioEnvironment ?? process.env)).catch(() => false);
				const built = await runPlatformio(false, 'auto');
				// 編譯成功（即使燒錄失敗）就記下這次的韌體，下次沒改程式可以直接燒錄。
				// 編譯期間 src/ 或 platformio.ini 被改過（指紋不同）就不記，避免把別份程式的韌體記在這個指紋下（spec 078）
				const unchanged = fingerprint ? await this.isUnchangedSince(fingerprint) : false;
				if (fingerprint && unchanged && (built.success || built.reachedUpload)) {
					const recorded = await this.buildCache.markBuilt(fingerprint.inputs, fingerprint.core);
					if (recorded && built.success && built.uploadPort && built.chipMac && reuseModeFor(fingerprint.inputs.platforms) === 'app-only') {
						await this.buildCache.recordDevice(fingerprint.inputs, fingerprint.core, { port: built.uploadPort, mac: built.chipMac });
					}
				}
				return built;
			};
			const runPlatformio = (reuseBuild: boolean, port: string) => this.compileAndUploadWithProgress(
				port,
				// 編譯進度回調（映射到 20-55%）
				(subProgress, subMessage) => {
					const mappedProgress = 20 + Math.round(subProgress * 0.35);
					sendProgress('compiling', mappedProgress, subMessage, subProgress);
				},
				// 上傳進度回調（映射到 60-95%）
				(subProgress, subMessage) => {
					const mappedProgress = 60 + Math.round(subProgress * 0.35);
					sendProgress('uploading', mappedProgress, subMessage, subProgress);
				},
				reuseBuild
			);
			const result = this.coreEnvironmentManager
				? await this.coreEnvironmentManager.run({
					workload: 'arduino',
					workspaceUri: this.workspacePath,
					phase: 'project-process',
					operation: environment => {
						this.useCoreEnvironment(environment);
						return runCompileAndUpload();
					},
				})
				: await runCompileAndUpload();

			if (!result.success) {
				const failStage = result.stage || 'uploading';
				const isCompileError = failStage === 'compiling';
				const failProgress = isCompileError ? 45 : 80;

				// 清楚區分錯誤類型，幫助用戶判斷問題
				const errorMessage = isCompileError
					? 'Compilation failed - check your code' // 程式碼問題
					: result.wifiErrorCode
						? 'Wi-Fi upload failed' // 原因與下一步由 wifiErrorCode 決定（spec 086）
						: 'Upload failed - check device connection'; // 硬體連接問題

				sendProgress('failed', failProgress, errorMessage, undefined, result.details);
				const failure = this.createFailureResult(
					this.startTime, 'auto', failStage, result.error || errorMessage, result.details, result.errorCode
				);
				if (result.wifiErrorCode && failure.error) {failure.error.wifiErrorCode = result.wifiErrorCode;}
				return failure;
			}

			if (!viaWifi) {
				this.esp32OtaHooks?.afterUsbUpload?.(request.board);
			}
			// 完成
			sendProgress('completed', 100, 'Upload successful!');
			return {
				success: true,
				timestamp: new Date().toISOString(),
				port: 'auto',
				duration: Date.now() - this.startTime,
				mode: 'upload',
			};
		} catch (error: any) {
			if (classifyCoreFailure(error, 'prepare') === 'path-too-long') {
				log('[arduino] PlatformIO 套件或編譯路徑過長', 'error', {
					code: this.commandErrorCode(error),
					core: this.coreId ?? 'path-search',
				});
				sendProgress('failed', 0, PATH_TOO_LONG_MESSAGE, undefined, 'PATH_TOO_LONG');
				return this.createFailureResult(
					this.startTime, 'auto', 'failed', 'Path too long', PATH_TOO_LONG_MESSAGE, 'path-too-long'
				);
			}
			const errorMessage = this.redactManagedStorage(error instanceof Error ? error.message : String(error));
			log('[arduino] 上傳過程發生未預期錯誤', 'error', { code: this.commandErrorCode(error) });
			sendProgress('failed', 0, errorMessage, undefined, errorMessage);
			return this.createFailureResult(this.startTime, 'auto', 'failed', errorMessage);
		}
	}
}
