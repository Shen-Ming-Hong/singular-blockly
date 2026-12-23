/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { log } from './logging';
import { createExecFilePromise } from './platformioProcess';
import {
	PlatformioInvocation,
	parsePlatformioCustomPath,
	resolvePlatformioInvocation,
} from './platformioInvocationResolver';
import { ArduinoMonitorStopReason, MonitorStartResult, isEsp32Board } from '../types/arduino';
import { CoreEnvironmentManager } from './coreEnvironmentManager';

/**
 * 預設 Baud Rate
 * 與積木生成的 Serial.begin(9600) 保持一致
 */
const DEFAULT_BAUD_RATE = 9600;
const PROCESS_STOP_TIMEOUT_MS = 5000;
const MONITOR_TASK_TYPE = 'singular-blockly-monitor';

interface MonitorInvocation {
	command: string;
	prefixArgs: readonly string[];
	env?: Readonly<NodeJS.ProcessEnv>;
}

type MonitorTasksApi = Pick<typeof vscode.tasks, 'executeTask' | 'onDidEndTask' | 'onDidEndTaskProcess' | 'taskExecutions'>;

export interface ArduinoMonitorServiceOptions {
	resolvePlatformio?: () => Promise<PlatformioInvocation | null>;
	coreEnvironmentManager?: CoreEnvironmentManager;
	tasks?: MonitorTasksApi;
	isWorkspaceTrusted?: () => boolean;
}

/**
 * Arduino Serial Monitor 服務
 * 使用 PlatformIO CLI 的 pio device monitor 命令。
 *
 * 該命令需要真正的終端機（TTY）：macOS 與 Linux 的所有版本、Windows 的 PlatformIO 6.2.0 起，
 * 用管線啟動都會立刻結束。因此以 VS Code Task 執行；Task 直接啟動程序、不經過 shell，
 * 而且程序異常結束後終端機會留著，使用者看得到 PlatformIO 的錯誤原文。
 */
export class ArduinoMonitorService {
	private execution: vscode.TaskExecution | null = null;
	private currentPort: string | null = null;
	private wasRunningBeforeUpload = false;
	private onStoppedCallback: ((reason: ArduinoMonitorStopReason) => void) | null = null;
	private disposables: vscode.Disposable[] = [];
	private readonly resolvePlatformio: () => Promise<PlatformioInvocation | null>;
	private readonly coreEnvironmentManager?: CoreEnvironmentManager;
	private readonly tasks: MonitorTasksApi;
	private readonly isWorkspaceTrusted: () => boolean;

	/**
	 * 建立 ArduinoMonitorService 實例
	 * @param workspacePath 工作區路徑
	 */
	constructor(
		private workspacePath: string,
		optionsOrResolver: ArduinoMonitorServiceOptions | (() => Promise<PlatformioInvocation | null>) = {}
	) {
		const options = typeof optionsOrResolver === 'function'
			? { resolvePlatformio: optionsOrResolver }
			: optionsOrResolver;
		this.coreEnvironmentManager = options.coreEnvironmentManager;
		this.tasks = options.tasks ?? vscode.tasks;
		this.isWorkspaceTrusted = options.isWorkspaceTrusted ?? (() => vscode.workspace.isTrusted !== false);
		this.resolvePlatformio = options.resolvePlatformio ?? (async () => {
			const customPath = vscode.workspace.getConfiguration('platformio-ide').get<unknown>('customPATH');
			const resolution = await resolvePlatformioInvocation({
				existsSync: fs.existsSync,
				probe: createExecFilePromise,
				customPathEntries: parsePlatformioCustomPath(customPath),
			});
			return resolution.invocation;
		});

		this.disposables.push(
			this.tasks.onDidEndTaskProcess(event => this.handleTaskEnded(event.execution, event.exitCode)),
			// 執行檔無法啟動時不會有 process 結束事件，只會有 task 結束事件。
			this.tasks.onDidEndTask(event => this.handleTaskEnded(event.execution, undefined))
		);
	}

	/**
	 * 啟動 Serial Monitor
	 * @param board 開發板類型
	 * @param workspacePath 專案目錄路徑（可選，使用建構時的路徑）
	 * @returns 啟動結果
	 */
	async start(board: string, workspacePath?: string): Promise<MonitorStartResult> {
		const projectPath = workspacePath || this.workspacePath;
		if (!this.isWorkspaceTrusted()) {
			return { success: false, port: '', error: { code: 'WORKSPACE_UNTRUSTED', message: 'Trust this workspace before starting device processes.' } };
		}

		// 若已在運行，返回成功
		if (this.execution) {
			log('[arduino-monitor] Monitor 已在運行中', 'info', { port: this.currentPort });
			return { success: true, port: this.currentPort! };
		}

		try {
			const invocation = await this.resolveInvocation(projectPath);
			if (!invocation) {
				return {
					success: false,
					port: '',
					error: {
						code: 'PIO_NOT_FOUND',
						message: 'PlatformIO Core is unavailable.',
					},
				};
			}

			const args = ['device', 'monitor', '--project-dir', projectPath];
			const baudRate = this.getBaudRate(projectPath);
			if (baudRate !== undefined) {args.push('--baud', String(baudRate));}

			// ESP32 系列自動啟用 exception decoder
			if (isEsp32Board(board)) {
				args.push('--filter', 'esp32_exception_decoder');
				log('[arduino-monitor] ESP32 系列，啟用 exception decoder', 'info');
			}

			await this.terminateOrphanedTasks();
			this.execution = await this.tasks.executeTask(this.createTask(invocation, args, projectPath));
			this.currentPort = 'auto'; // PlatformIO 自動偵測

			log('[arduino-monitor] Serial Monitor 已啟動', 'info', { board, baudRate: baudRate ?? 'monitor_speed' });

			return { success: true, port: 'auto' };
		} catch (error) {
			log('[arduino-monitor] 啟動 Serial Monitor 失敗', 'error', { code: this.errorCode(error) });
			return {
				success: false,
				port: '',
				error: {
					code: 'CONNECTION_FAILED',
					message: 'Unable to start the serial monitor process.',
				},
			};
		}
	}

	/**
	 * 停止 Serial Monitor
	 */
	async stop(reason: ArduinoMonitorStopReason = 'manual_stop'): Promise<void> {
		const execution = this.execution;
		if (!execution) {return;}
		// 先清掉狀態，之後的結束事件就不會再被當成非預期結束。
		this.execution = null;
		this.currentPort = null;
		await this.terminateAndWait(execution);
		this.onStoppedCallback?.(reason);
		log('[arduino-monitor] Monitor 已停止', 'info');
	}

	/**
	 * 為上傳作業停止 Monitor
	 * 會記錄當前狀態並等待 COM 埠釋放
	 */
	async stopForUpload(): Promise<void> {
		this.wasRunningBeforeUpload = this.isRunning();

		if (this.isRunning()) {
			log('[arduino-monitor] 為上傳作業停止 Monitor', 'info');
			await this.stop('upload_started');
			// 等待 COM 埠釋放
			await new Promise(resolve => setTimeout(resolve, 500));
		}
	}

	/**
	 * 上傳成功後條件性重啟 Monitor
	 * @param board 開發板類型
	 * @param workspacePath 專案目錄路徑
	 */
	async restartAfterUpload(board: string, workspacePath: string): Promise<void> {
		if (this.wasRunningBeforeUpload) {
			log('[arduino-monitor] 上傳成功，重啟 Monitor', 'info');
			await this.start(board, workspacePath);
		}
		this.wasRunningBeforeUpload = false;
	}

	/**
	 * 檢查 Monitor 是否正在運行
	 * @returns 是否運行中
	 */
	isRunning(): boolean {
		return this.execution !== null;
	}

	/**
	 * 取得當前連接的埠
	 * @returns 埠名稱或 null
	 */
	getCurrentPort(): string | null {
		return this.currentPort;
	}

	/**
	 * 註冊 Monitor 停止回調
	 * @param callback 停止時的回調函數
	 */
	onStopped(callback: (reason: ArduinoMonitorStopReason) => void): void {
		this.onStoppedCallback = callback;
	}

	/**
	 * 處理不是由 stop() 觸發的結束。
	 * 使用者關閉終端機時沒有結束碼，在終端機按 Ctrl+C 時結束碼是 0，兩者都算使用者關閉。
	 */
	private handleTaskEnded(execution: vscode.TaskExecution, exitCode: number | undefined): void {
		if (this.execution !== execution) {return;}
		this.execution = null;
		this.currentPort = null;
		const failed = exitCode !== undefined && exitCode !== 0;
		if (failed) {
			log('[arduino-monitor] Monitor 程序非預期結束，錯誤原文在 Serial Monitor 終端機', 'warn', { exitCode });
		} else {
			log('[arduino-monitor] Monitor 終端機已關閉', 'info');
		}
		this.onStoppedCallback?.(failed ? 'process_failed' : 'user_closed');
	}

	private createTask(invocation: MonitorInvocation, args: readonly string[], projectPath: string): vscode.Task {
		const env: Record<string, string> = {};
		for (const [key, value] of Object.entries(invocation.env ?? {})) {
			if (value !== undefined) {env[key] = value;}
		}
		const task = new vscode.Task(
			{ type: MONITOR_TASK_TYPE },
			vscode.TaskScope.Workspace,
			'Serial Monitor',
			'Singular Blockly',
			new vscode.ProcessExecution(invocation.command, [...invocation.prefixArgs, ...args], { cwd: projectPath, env }),
			[]
		);
		task.presentationOptions = {
			reveal: vscode.TaskRevealKind.Always,
			panel: vscode.TaskPanelKind.Dedicated,
			focus: false,
			echo: false,
			clear: true,
			showReuseMessage: false,
			close: false,
		};
		return task;
	}

	private async resolveInvocation(projectPath: string): Promise<MonitorInvocation | null> {
		if (!this.coreEnvironmentManager) {return this.resolvePlatformio();}
		const selection = await this.coreEnvironmentManager.getEnvironment('arduino', projectPath);
		return selection.selected?.invocation ?? null;
	}

	/** 關掉編輯器分頁時監看會繼續執行，重開後是新的服務實例；先結束舊的才能再用同一個序列埠。 */
	private async terminateOrphanedTasks(): Promise<void> {
		const orphaned = this.tasks.taskExecutions.filter(execution => execution.task.definition.type === MONITOR_TASK_TYPE);
		await Promise.all(orphaned.map(execution => this.terminateAndWait(execution)));
	}

	private async terminateAndWait(execution: vscode.TaskExecution): Promise<void> {
		await new Promise<void>(resolve => {
			const finish = () => {
				clearTimeout(timeout);
				subscription.dispose();
				resolve();
			};
			const timeout = setTimeout(finish, PROCESS_STOP_TIMEOUT_MS);
			const subscription = this.tasks.onDidEndTask(event => {
				if (event.execution === execution) {finish();}
			});
			execution.terminate();
		});
	}

	private errorCode(error: unknown): string {
		return typeof error === 'object' && error !== null && 'code' in error
			? String((error as { code?: unknown }).code ?? 'unknown')
			: 'unknown';
	}

	/**
	 * 決定監看速度：platformio.ini 有 monitor_speed 時交給 PlatformIO 解析（回傳 undefined），
	 * 否則用 src/main.cpp 裡 Serial.begin() 的數值，再沒有才用預設值。
	 */
	private getBaudRate(workspacePath: string): number | undefined {
		const ini = this.readProjectFile(path.join(workspacePath, 'platformio.ini'));
		if (/^[ \t]*monitor_speed[ \t]*[=:]/m.test(ini)) {return undefined;}

		const source = this.readProjectFile(path.join(workspacePath, 'src', 'main.cpp'))
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/\/\/.*$/gm, '');
		const match = source.match(/\bSerial\s*\.\s*begin\s*\(\s*(\d+)/);
		return match ? parseInt(match[1], 10) : DEFAULT_BAUD_RATE;
	}

	private readProjectFile(filePath: string): string {
		try {
			return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';
		} catch (error) {
			log('[arduino-monitor] 讀取專案檔案失敗，使用預設監看速度', 'warn', { code: this.errorCode(error) });
			return '';
		}
	}

	/**
	 * 釋放資源
	 */
	dispose(): void {
		void this.stop('user_closed');
		this.disposables.forEach(d => d.dispose());
		this.disposables = [];
	}
}
