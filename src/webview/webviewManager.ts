/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as vscode from 'vscode';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { log } from '../services/logging';
import { FileService } from '../services/fileService';
import { LocaleService } from '../services/localeService';
import { WorkspaceValidator } from '../services/workspaceValidator';
import { SettingsManager } from '../services/settingsManager';
import { WebViewMessageHandler } from './messageHandler';
import { BoardConfigKey, LoadWorkspaceStateMessage, PreviewWarning, SetBoardMessage } from '../types/previewMessages';
import { TxtPreviewPayload, buildTxtPreviewPayload } from './txtPreviewPayload';
import { BlockContractService } from '../services/blockContractService';
import {
	createDefaultDeps,
	isProviderInstalled,
	showInstallNotification,
	type PenvProviderServiceDeps,
} from '../services/penvProviderService';
import { getWorkspaceCandidateService, WorkspaceCandidateService } from '../services/workspaceCandidateService';
import { BLOCK_PACKS_SETTING_SECTION, isBlockPacksEnabled } from '../services/blockPackService';
import { BLOCK_DIFF_SETTING_SECTION, isBlockDiffEnabled } from '../services/blockDiffSettings';
import { BlockDiffController, BlockDiffFiles, BlockDiffPanel, ImportPreviewDecision, parseVersionRef } from './blockDiffController';
import {
	ValidateWorkspaceCandidateMessage,
	WorkspaceCandidateValidationResult,
	WorkspaceDocument,
	WorkspaceConflictView,
	WorkspaceLiveLoadResultMessage,
} from '../types/workspaceValidation';
import type { CoreEnvironmentManager } from '../services/coreEnvironmentManager';

/**
 * 開發板值映射表
 * 將備份檔案中的 board 值（如 'arduino_uno'）映射到 BOARD_CONFIGS 的 key（如 'uno'）
 */
const BOARD_MAPPING: Record<string, BoardConfigKey> = {
	// 標準格式（備份檔案使用）
	arduino_uno: 'uno',
	arduino_nano: 'nano',
	arduino_mega: 'mega',
	esp32: 'esp32',
	esp32_super_mini: 'supermini',
	cyberbrick: 'cyberbrick',
	txt: 'txt',
	// 相容簡短格式（直接使用 BOARD_CONFIGS key）
	// 注意：esp32, cyberbrick 已在標準格式區段定義，無需重複
	uno: 'uno',
	nano: 'nano',
	mega: 'mega',
	supermini: 'supermini',
};

function createWebviewNonce(): string {
	return randomBytes(18).toString('base64');
}

function serializeForInlineScript(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/&/g, '\\u0026')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => {
		const entities: Record<string, string> = {
			'&': '&amp;',
			'<': '&lt;',
			'>': '&gt;',
			'"': '&quot;',
			"'": '&#39;',
		};
		return entities[character];
	});
}

export type BlocklyEditorOpenResult = 'opened' | 'cancelled' | 'no-workspace';

/**
 * 映射備份檔案的 board 值到 BOARD_CONFIGS key
 * @param backupBoard 備份檔案中的 board 值
 * @returns 包含映射後的 board key 和可能的警告訊息
 */
function mapBoardValue(backupBoard: string | undefined): { board: BoardConfigKey; warning?: string; isDefault: boolean } {
	// 若無 board 值，使用預設值
	if (!backupBoard) {
		return { board: 'uno', isDefault: true };
	}

	// 嘗試映射
	const mappedBoard = BOARD_MAPPING[backupBoard];
	if (mappedBoard) {
		return { board: mappedBoard, isDefault: false };
	}

	// 無法識別的 board 值，使用預設值並回傳警告
	return {
		board: 'uno',
		isDefault: true,
		warning: backupBoard, // 回傳原始無效值，讓呼叫端生成翻譯後的警告訊息
	};
}

// VSCode API 引用（可在測試中注入）- T009
let vscodeApi: typeof vscode = vscode;
let currentPanel: vscode.WebviewPanel | undefined;

/**
 * 設置 VSCode API 引用（僅用於測試）- T009
 * @param api VSCode API 實例
 */
export function _setVSCodeApi(api: typeof vscode): void {
	vscodeApi = api;
	currentPanel = undefined; // 重置快取的 panel
}

/**
 * 重置為生產環境預設值（僅用於測試）- T009
 */
export function _reset(): void {
	vscodeApi = vscode;
	currentPanel = undefined;
}

/**
 * WebView 管理類別
 * 負責建立和管理擴充功能的 WebView 面板
 */
/** spec 085: how the editor and the compare tab hand block-import events to the import controller. */
export interface BlockImportHooks {
	onMessage(message: unknown): Promise<boolean>;
	onEditorClosed(): void;
	onPreviewDecision(requestId: string, decision: ImportPreviewDecision): void;
}

export class WebViewManager {
	private panel: vscode.WebviewPanel | undefined;
	/** True after the editor reported its first workspace load (spec 085 waits for it before importing). */
	private editorReady = false;
	private editorReadyWaiters: Array<(ready: boolean) => void> = [];
	private blockImportHooks?: BlockImportHooks;
	private messageHandler: WebViewMessageHandler | undefined;
	private fileService: FileService | undefined;
	private extensionFileService: FileService;
	private localeService: LocaleService;
	private previewPanels: Map<string, vscode.WebviewPanel> = new Map();
	private blockDiffPanel: vscode.WebviewPanel | undefined;
	private readonly blockDiff = new BlockDiffController({
		isEnabled: () => isBlockDiffEnabled(vscodeApi.workspace.getConfiguration(BLOCK_DIFF_SETTING_SECTION)),
		files: () => this.getBlockDiffFiles(),
		createPanel: () => this.createBlockDiffPanel(),
		postToMain: message => {
			if (!this.panel) {
				return false;
			}
			void this.panel.webview.postMessage(message);
			return true;
		},
		backupBeforeRestore: async () => {
			const files = this.getBlockDiffFiles();
			const fs = this.fileService;
			if (!files || !fs) {
				throw new Error('No workspace folder');
			}
			const mainJson = path.join('blockly', 'main.json');
			if (!fs.fileExists(mainJson)) {
				return undefined;
			}
			// 和整份還原一樣的命名，備份管理會把它列成「還原前」
			const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/T/, '_').slice(0, 15);
			let name = `auto_restore_${stamp}`;
			for (let n = 2; fs.fileExists(path.join('blockly', 'backup', `${name}.json`)); n++) {
				name = `auto_restore_${stamp}_${n}`;
			}
			await fs.createDirectory(path.join('blockly', 'backup'));
			await fs.copyFile(mainJson, path.join('blockly', 'backup', `${name}.json`));
			return name;
		},
		getTheme: async () => {
			const root = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
			return root ? new SettingsManager(root).getTheme() : 'light';
		},
		onImportPreviewDecision: (requestId, decision) => this.blockImportHooks?.onPreviewDecision(requestId, decision),
		onConflictChoice: (conflictId, choice) => {
			this.ensurePanelVisible();
			void this.handleWorkspaceConflictChoice(conflictId, choice);
		},
	});
	private currentTempToolboxFile: string | null = null;
	private currentCyberbrickTempToolboxFile: string | null = null;
	private penvProviderSetup?: Promise<void>;
	private workspaceCandidateService?: WorkspaceCandidateService;
	private workspaceConflict?: WorkspaceConflictView;
	private activeWorkspaceRoot?: string;
	private readonly workspaceFileServiceInjected: boolean;
	private pendingCandidateValidations = new Map<
		string,
		{ resolve: (result: WorkspaceCandidateValidationResult) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
	>();
	private pendingLiveLoads = new Map<
		string,
		{ resolve: (result: WorkspaceLiveLoadResultMessage) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
	>();
	/** TXT Controller I/O Test Panel — T034 */

	/**
	 * 建立 WebView 管理器實例
	 * @param context 擴充功能上下文
	 * @param localeService 語言服務（可選,用於測試）
	 * @param extensionFileService 擴充功能檔案服務（可選,用於測試）
	 * @param workspaceFileService 工作區檔案服務（可選,用於測試）
	 */
	constructor(
		private context: vscode.ExtensionContext,
		localeService?: LocaleService,
		extensionFileService?: FileService,
		workspaceFileService?: FileService,
		private readonly coreEnvironmentManager?: CoreEnvironmentManager
	) {
		this.localeService = localeService || new LocaleService(context.extensionPath);
		this.extensionFileService = extensionFileService || new FileService(context.extensionPath);
		this.fileService = workspaceFileService; // 在測試中可以預先注入
		this.workspaceFileServiceInjected = workspaceFileService !== undefined;
		if (typeof vscodeApi.workspace.onDidChangeWorkspaceFolders === 'function') {
			context.subscriptions.push(vscodeApi.workspace.onDidChangeWorkspaceFolders(() => this.handlePrimaryWorkspaceChanged()));
		}
	}

	private handlePrimaryWorkspaceChanged(): void {
		const nextRoot = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
		const resolvedNextRoot = nextRoot ? path.resolve(nextRoot) : undefined;
		if (!this.activeWorkspaceRoot || resolvedNextRoot === this.activeWorkspaceRoot) {return;}
		// The live editor, message handler, and validator channel are project-bound. Closing
		// avoids validating a new primary folder through the previous project's runtime state.
		this.closePanel();
		this.workspaceCandidateService = undefined;
		this.activeWorkspaceRoot = undefined;
		if (!this.workspaceFileServiceInjected) {this.fileService = undefined;}
	}

	private ensurePenvProviderSetup(deps: PenvProviderServiceDeps): void {
		if (this.penvProviderSetup || isProviderInstalled(deps)) {
			return;
		}

		this.penvProviderSetup = showInstallNotification(deps);
		void this.penvProviderSetup.then(
			() => {
				this.penvProviderSetup = undefined;
			},
			() => {
				this.penvProviderSetup = undefined;
				log('[WebViewManager] PlatformIO provider setup failed unexpectedly', 'warn');
			}
		);
	}

	/**
	 * 建立並顯示 WebView 面板
	 */
	async createAndShowWebView(): Promise<BlocklyEditorOpenResult> {
		// 【最優先】偵測 penv provider，不論工作區是否已開啟都立即檢查
		// 測試環境略過； fire-and-forget，不阻擋後續流程
		const isTestEnvironmentPenv = process.env.NODE_ENV === 'test';
		if (!isTestEnvironmentPenv) {
			const penvDeps = createDefaultDeps(this.localeService);
			this.ensurePenvProviderSetup(penvDeps);
		}

		// 檢查工作區
		const workspaceFolders = vscodeApi.workspace.workspaceFolders;
		if (!workspaceFolders) {
			const errorMsg = await this.localeService.getLocalizedMessage('VSCODE_PLEASE_OPEN_PROJECT');
			const openFolderBtn = await this.localeService.getLocalizedMessage('VSCODE_OPEN_FOLDER');

			vscodeApi.window.showErrorMessage(errorMsg, openFolderBtn).then(selection => {
				if (selection === openFolderBtn) {
					vscodeApi.commands.executeCommand('workbench.action.files.openFolder');
				}
			});
			return 'no-workspace';
		}

		// 初始化檔案服務 (如果還沒有建立的話,例如在測試中可能已注入)
		const workspaceRoot = workspaceFolders[0].uri.fsPath;
		const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
		if (this.panel && this.activeWorkspaceRoot && this.activeWorkspaceRoot !== resolvedWorkspaceRoot) {
			this.closePanel();
		}
		if (!this.fileService || (!this.workspaceFileServiceInjected && this.activeWorkspaceRoot !== resolvedWorkspaceRoot)) {
			this.fileService = new FileService(workspaceRoot);
		}
		this.activeWorkspaceRoot = resolvedWorkspaceRoot;

		// SettingsManager is created before validation for read-only preference lookup.
		// Workspace writes remain deferred until the user accepts initialization.
		const settingsManager = new SettingsManager(workspaceRoot);

		// ===== Phase 3: 專案安全防護機制 =====
		// 驗證工作區是否為 Blockly 專案,若不是則顯示警告
		// 測試環境跳過 (避免測試中觸發警告)
		const isTestEnvironment = process.env.NODE_ENV === 'test' || workspaceRoot.includes('/mock/') || workspaceRoot.includes('\\mock\\');

		if (!isTestEnvironment) {
			const validator = new WorkspaceValidator(workspaceRoot, settingsManager, this.localeService);
			const validationResult = await validator.validateWorkspace();

			// 若非 Blockly 專案且需要顯示警告
			if (!validationResult.isBlocklyProject && validationResult.shouldShowWarning) {
				log('Non-Blockly project detected, showing safety warning', 'info', {
					projectType: validationResult.projectType,
					workspacePath: workspaceRoot,
				});

				// 顯示安全警告對話框
				const userChoice = await validator.showSafetyWarning(validationResult.projectType);

				// 處理使用者選擇
				if (userChoice === 'cancel') {
					// 使用者取消操作
					log('User cancelled opening Blockly editor', 'info');
					const cancelMsg = await this.localeService.getLocalizedMessage('SAFETY_GUARD_CANCELLED', "No worries! We didn't make any changes.");
					vscodeApi.window.showInformationMessage(cancelMsg);
					return 'cancelled'; // 中止開啟編輯器且不得寫入工作區
				} else if (userChoice === 'suppress') {
					// 使用者選擇不再提醒
					log('User chose to suppress future warnings', 'info');
					await validator.saveUserPreference(true);
					const suppressMsg = await this.localeService.getLocalizedMessage(
						'SAFETY_GUARD_SUPPRESSED',
						"Got it! We won't ask you about this again."
					);
					vscodeApi.window.showInformationMessage(suppressMsg);
					// 繼續開啟編輯器
				} else {
					// userChoice === 'continue'
					log('User chose to continue opening editor', 'info');
					// 繼續開啟編輯器
				}
			}
		}
		// ===== End of Phase 3 =====

		// Existing Blockly projects and explicitly accepted new projects may now
		// receive workspace-local settings.
		await settingsManager.configurePlatformIOSettings();

		// 如果已有面板,則顯示已有的面板
		if (this.panel) {
			this.panel.reveal(vscode.ViewColumn.One, true);
			return 'opened';
		}

		// 建立新的 WebView 面板
		this.panel = vscodeApi.window.createWebviewPanel(
			'blocklyEdit',
			'Blockly Edit',
			{
				viewColumn: vscode.ViewColumn.One,
				preserveFocus: true, // 確保不會搶走焦點
			},
			{
				enableScripts: true,
				retainContextWhenHidden: true, // 保持 WebView 內容，避免重新載入
				localResourceRoots: [
					vscode.Uri.file(path.join(this.context.extensionPath, 'media')),
					vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules')),
				],
			}
		);

		// 設定 WebView 內容
		this.panel.webview.html = await this.getWebviewContent();

		// 建立訊息處理器
		this.messageHandler = new WebViewMessageHandler(
			this.context,
			this.panel,
			this.localeService,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			this.coreEnvironmentManager
		);
		this.workspaceCandidateService = getWorkspaceCandidateService(workspaceRoot);
		this.workspaceCandidateService?.attachChannels(
			message => this.validateWorkspaceCandidate(message),
			(requestId, generation, deadlineAt, document, force) => this.loadValidatedWorkspace(requestId, generation, deadlineAt, document, force),
			// 頁面還在載入：外部修改先延後，等初次載入完成（messageHandler 呼叫 markChannelsReady）再驗證
			false
		);
		this.workspaceCandidateService?.attachConflictChannel({
			show: conflict => this.showWorkspaceConflict(conflict),
			resolved: resolution => {
				this.workspaceConflict = undefined;
				this.blockDiff.closeConflict();
				this.postToEditor({ command: 'workspaceConflictResolved', ...resolution });
			},
		});

		// 監聽 WebView 訊息
		this.editorReady = false;
		this.panel.webview.onDidReceiveMessage(async message => {
			if (message?.command === 'workspaceInitialLoadResult' && !this.editorReady) {
				this.editorReady = true;
				const waiters = this.editorReadyWaiters.splice(0);
				queueMicrotask(() => waiters.forEach(resolve => resolve(true)));
			}
			if (typeof message?.command === 'string' && message.command.startsWith('blockImport') && this.blockImportHooks) {
				await this.blockImportHooks.onMessage(message);
				return;
			}
			if (message.command === 'workspaceCandidateValidationResult') {
				const pending = this.pendingCandidateValidations.get(message.requestId);
				if (pending) {
					this.pendingCandidateValidations.delete(message.requestId);
					clearTimeout(pending.timer);
					pending.resolve(message as WorkspaceCandidateValidationResult);
				}
				return;
			}
			if (message.command === 'workspaceLiveLoadResult') {
				const pending = this.pendingLiveLoads.get(message.requestId);
				if (pending) {
					this.pendingLiveLoads.delete(message.requestId);
					clearTimeout(pending.timer);
					pending.resolve(message as WorkspaceLiveLoadResultMessage);
				}
				return;
			}
			if (message.command === 'workspaceEditorIdle') {
				this.workspaceCandidateService?.markEditorIdle();
				return;
			}
			if (message.command === 'workspaceConflictChoice') {
				await this.handleWorkspaceConflictChoice(message.conflictId, message.choice);
				return;
			}
			if (await this.blockDiff.handleMainMessage(message)) {
				return;
			}
			await this.messageHandler?.handleMessage(message);

			if (message.command === 'updateTheme' && this.blockDiffPanel) {
				void this.blockDiffPanel.webview.postMessage({ command: 'updateTheme', theme: message.theme || 'light' });
			}
			if (message.command === 'saveWorkspace' && this.blockDiff.isOpen) {
				this.blockDiff.onMainSaved(message.state, message.board, message.txtVirtualControls);
			}
			if (message.command === 'updateLanguage') {
				await this.syncPreviewLanguage();
			}
		});

		// 當面板關閉時清理資源
		this.panel.onDidDispose(() => {
			this.workspaceCandidateService?.detachChannels();
			this.workspaceCandidateService = undefined;
			this.workspaceConflict = undefined;
			this.blockDiff.closeConflict();
			for (const pending of this.pendingCandidateValidations.values()) {
				clearTimeout(pending.timer);
				pending.reject(new Error('CHANNEL_UNAVAILABLE'));
			}
			for (const pending of this.pendingLiveLoads.values()) {
				clearTimeout(pending.timer);
				pending.reject(new Error('CHANNEL_UNAVAILABLE'));
			}
			this.pendingCandidateValidations.clear();
			this.pendingLiveLoads.clear();
			this.panel = undefined;
			this.messageHandler = undefined;
			this.editorReady = false;
			this.editorReadyWaiters.splice(0).forEach(resolve => resolve(false));
			this.blockImportHooks?.onEditorClosed();
			this.cleanupTempFile();
			log('WebView panel disposed', 'info');
		});

		log('WebView panel created and shown', 'info');
		return 'opened';
	}

	private async validateWorkspaceCandidate(
		message: ValidateWorkspaceCandidateMessage
	): Promise<WorkspaceCandidateValidationResult> {
		if (!this.panel) {throw new Error('CHANNEL_UNAVAILABLE');}
		return await new Promise<WorkspaceCandidateValidationResult>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pendingCandidateValidations.delete(message.requestId);
				reject(new Error('VALIDATION_TIMEOUT'));
			}, Math.max(0, message.deadlineAt - Date.now()));
			this.pendingCandidateValidations.set(message.requestId, { resolve, reject, timer });
			Promise.resolve(this.panel?.webview.postMessage(message)).then(sent => {
				if (sent === false) {
					this.pendingCandidateValidations.delete(message.requestId);
					clearTimeout(timer);
					reject(new Error('CHANNEL_UNAVAILABLE'));
				}
			}, error => {
				this.pendingCandidateValidations.delete(message.requestId);
				clearTimeout(timer);
				reject(error);
			});
		});
	}

	private async loadValidatedWorkspace(
		requestId: string,
		generation: number,
		deadlineAt: number,
		document: WorkspaceDocument,
		force = false
	): Promise<WorkspaceLiveLoadResultMessage> {
		if (!this.panel) {throw new Error('CHANNEL_UNAVAILABLE');}
		return await new Promise<WorkspaceLiveLoadResultMessage>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pendingLiveLoads.delete(requestId);
				reject(new Error('VALIDATION_TIMEOUT'));
			}, Math.max(0, deadlineAt - Date.now()));
			this.pendingLiveLoads.set(requestId, { resolve, reject, timer });
			Promise.resolve(
				this.panel?.webview.postMessage({
					command: 'loadWorkspace',
					requestId,
					generation,
					deadlineAt,
					state: document.workspace,
					document,
					board: document.board,
					txtVirtualControls: document.txtVirtualControls,
					source: 'validatedCandidate',
					force,
				})
			).then(sent => {
				if (sent === false) {
					this.pendingLiveLoads.delete(requestId);
					clearTimeout(timer);
					reject(new Error('CHANNEL_UNAVAILABLE'));
				}
			}, error => {
				this.pendingLiveLoads.delete(requestId);
				clearTimeout(timer);
				reject(error);
			});
		});
	}

	/** AI 或其他程式和使用者同時改了積木：在編輯器裡問使用者要用哪一份 */
	private showWorkspaceConflict(conflict: WorkspaceConflictView): void {
		const isNew = this.workspaceConflict?.conflictId !== conflict.conflictId;
		this.workspaceConflict = conflict;
		this.postToEditor({
			command: 'workspaceConflict',
			conflictId: conflict.conflictId,
			editorChanges: conflict.editorChanges,
			externalChanges: conflict.externalChanges,
			canCompare: isBlockDiffEnabled(vscodeApi.workspace.getConfiguration(BLOCK_DIFF_SETTING_SECTION)),
		});
		if (isNew) {this.ensurePanelVisible();}
		void this.blockDiff.refreshConflict(conflict.conflictId);
	}

	private async handleWorkspaceConflictChoice(conflictId: unknown, choice: unknown): Promise<void> {
		const conflict = this.workspaceConflict;
		if (!conflict || conflict.conflictId !== conflictId) {return;}
		if (choice === 'compare') {
			await this.blockDiff.openConflict(conflict.conflictId, conflict.editorBackup, conflict.externalBackup);
		} else if (choice === 'editor' || choice === 'external') {
			await this.workspaceCandidateService?.resolveConflict(conflict.conflictId, choice);
		}
	}

	/**
	 * 確保 WebView 面板在前景可見
	 */
	ensurePanelVisible(): void {
		if (this.panel) {
			this.panel.reveal(vscode.ViewColumn.One, true);
		}
	}

	/**
	 * 獲取 WebView 內容
	 * @returns WebView HTML 內容
	 */
	private async getWebviewContent(): Promise<string> {
		try {
			let htmlContent = await this.extensionFileService.readFile('media/html/blocklyEdit.html');

			// 取得當前語言和主題設定
			const localeService = new LocaleService(this.context.extensionPath);
			let blocklyLanguage = localeService.getCurrentLanguage();

			// 取得主題與語言設定 - 傳遞 fileService 確保在測試中使用 mock
			let theme = 'light';
			if (this.fileService) {
				try {
					const settingsManager = new SettingsManager(vscodeApi.workspace.workspaceFolders![0].uri.fsPath, this.fileService);
					theme = await settingsManager.getTheme();
					const languagePreference = await settingsManager.getLanguage();
					blocklyLanguage = settingsManager.resolveLanguage(languagePreference);
				} catch (error) {
					// 若讀取設定失敗,使用預設設定
					log('Failed to read theme or language setting, using default', 'warn', { error });
				}
			}

			// 準備各種資源 URI
			const cssPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/css/blocklyEdit.css'));
			const jsPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/blocklyEdit.js'));
			const blocklyRuntimePath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/blocklyRuntime.js'));
			const cyberbrickNameValidationPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/js/cyberbrickNameValidation.js')
			);
			const cyberbrickOtaProvisioningStatePath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/js/cyberbrickOtaProvisioningState.js')
			);
			const txtMOutputValidationPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/txtMOutputValidation.js'));
			const txtVirtualControlsContrastPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/js/txtVirtualControlsContrast.js')
			);
			const workspaceArrangePath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/workspaceArrange.js'));
			const boardConfigsPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/board_configs.js'));

			// 轉換為 WebView 可用的 URI
			const webview = this.panel!.webview;
			const nonce = createWebviewNonce();
			const cssUri = webview.asWebviewUri(cssPath);
			const jsUri = webview.asWebviewUri(jsPath);
			const blocklyRuntimeUri = webview.asWebviewUri(blocklyRuntimePath);
			const cyberbrickNameValidationUri = webview.asWebviewUri(cyberbrickNameValidationPath);
			const cyberbrickOtaProvisioningStateUri = webview.asWebviewUri(cyberbrickOtaProvisioningStatePath);
			const txtMOutputValidationUri = webview.asWebviewUri(txtMOutputValidationPath);
			const txtVirtualControlsContrastUri = webview.asWebviewUri(txtVirtualControlsContrastPath);
			const workspaceArrangeUri = webview.asWebviewUri(workspaceArrangePath);
			const boardConfigsUri = webview.asWebviewUri(boardConfigsPath);

			// Blockly 核心庫
			const blocklyCompressedJsUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/blockly/blockly_compressed.js'))
			);
			const blocksCompressedJsUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/blockly/blocks_compressed.js'))
			);
			const javascriptCompressedJsUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/blockly/javascript_compressed.js'))
			);
			const themeModernJsUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/@blockly/theme-modern/dist/index.js'))
			);

			// Arduino 生成器和區塊
			const arduinoGeneratorPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/blockly/generators/arduino/index.js')
			);
			const arduinoGeneratorUri = webview.asWebviewUri(arduinoGeneratorPath);
			const arduinoBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/arduino.js'));
			const arduinoBlocksUri = webview.asWebviewUri(arduinoBlocksPath);
			const functionBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/functions.js'));
			const functionBlocksUri = webview.asWebviewUri(functionBlocksPath);
			const sensorsBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/sensors.js'));
			const sensorsBlocksUri = webview.asWebviewUri(sensorsBlocksPath);
			// 伺服馬達積木定義
			const motorsBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/motors.js'));
			const motorsBlocksUri = webview.asWebviewUri(motorsBlocksPath);

			// 循環區塊定義
			const loopsBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/loops.js'));
			const loopsBlocksUri = webview.asWebviewUri(loopsBlocksPath);

			// Pixetto 智慧鏡頭積木定義
			const pixettoBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/pixetto.js'));
			const pixettoBlocksUri = webview.asWebviewUri(pixettoBlocksPath);

			// HUSKYLENS 智慧鏡頭積木定義
			const huskyLensBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/huskylens.js'));
			const huskyLensBlocksUri = webview.asWebviewUri(huskyLensBlocksPath);

			// ESP32 WiFi/MQTT 積木定義
			const esp32WifiMqttBlocksPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/blockly/blocks/esp32-wifi-mqtt.js')
			);
			const esp32WifiMqttBlocksUri = webview.asWebviewUri(esp32WifiMqttBlocksPath);
			const esp32RcBlocksUri = webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/esp32-rc.js')));
			const blockPacksUri = webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blockPacks.js')));
			const blockDesignerUri = webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/blockDesigner.js')));

			// MicroPython 生成器
			const micropythonGeneratorPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/blockly/generators/micropython/index.js')
			);
			const micropythonGeneratorUri = webview.asWebviewUri(micropythonGeneratorPath);

			// TXT Controller 生成器
			const txtGeneratorPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/blockly/generators/txt/index.js')
			);
			const txtGeneratorUri = webview.asWebviewUri(txtGeneratorPath);

			// CyberBrick 積木定義
			const cyberbrickBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/cyberbrick.js'));
			const cyberbrickBlocksUri = webview.asWebviewUri(cyberbrickBlocksPath);

			// TXT Controller 積木定義
			const txtBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/txt.js'));
			const txtBlocksUri = webview.asWebviewUri(txtBlocksPath);

			// X11 擴展板積木定義
			const x11BlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/x11.js'));
			const x11BlocksUri = webview.asWebviewUri(x11BlocksPath);

			// X12 發射端擴展板積木定義
			const x12BlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/x12.js'));
			const x12BlocksUri = webview.asWebviewUri(x12BlocksPath);

			// RC 遙控通訊積木定義
			const rcBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/rc.js'));
			const rcBlocksUri = webview.asWebviewUri(rcBlocksPath);

			// Arduino 生成器模組（動態發現）
			const discoveredModules = await this.discoverArduinoModules();
			const arduinoModules = discoveredModules
				.map(file => {
					const modulePath = vscode.Uri.file(path.join(this.context.extensionPath, `media/blockly/generators/arduino/${file}`));
					const moduleUri = webview.asWebviewUri(modulePath);
					return `<script src="${moduleUri}"></script>`;
				})
				.join('\n    ');

			// MicroPython 生成器模組（動態發現）
			const discoveredMicropythonModules = await this.discoverMicroPythonModules();
			const micropythonModules = discoveredMicropythonModules
				.map(file => {
					const modulePath = vscode.Uri.file(
						path.join(this.context.extensionPath, `media/blockly/generators/micropython/${file}`)
					);
					const moduleUri = webview.asWebviewUri(modulePath);
					return `<script src="${moduleUri}"></script>`;
				})
				.join('\n    ');

			// TXT Controller 生成器模組（動態發現）
			const discoveredTxtModules = await this.discoverTxtModules();
			const txtModules = discoveredTxtModules
				.map(file => {
					const modulePath = vscode.Uri.file(path.join(this.context.extensionPath, `media/blockly/generators/txt/${file}`));
					const moduleUri = webview.asWebviewUri(modulePath);
					return `<script src="${moduleUri}"></script>`;
				})
				.join('\n    ');

			// 多語言文件
			const localePath = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, `media/locales/${blocklyLanguage}/messages.js`))
			);

			const msgJsPath = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, `node_modules/blockly/msg/${blocklyLanguage}.js`))
			);

			// 載入所有支援的語言文件
			const localeScripts = await this.loadLocaleScripts(webview); // 主題文件
			const blocklyRuntimeBootstrap = await this.createBlocklyRuntimeBootstrap(webview, 'edit');
			const singularJsUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/themes/singular.js'))
			);

			const singularDarkJsUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/themes/singularDark.js'))
			);

			// 讀取並處理工具箱配置（Arduino 標準工具箱）
			const toolboxJson = await this.extensionFileService.readJsonFile('media/toolbox/index.json', {});
			const resolvedToolbox = await this.resolveToolboxIncludes(toolboxJson);

			// 寫入處理後的配置到唯一命名的臨時檔案
			this.currentTempToolboxFile = this.generateTempToolboxPath();
			await this.extensionFileService.writeJsonFile(this.currentTempToolboxFile, resolvedToolbox, true);
			const tempToolboxUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, this.currentTempToolboxFile))
			);

			// 讀取並處理 CyberBrick 工具箱配置（MicroPython）
			const cyberbrickToolboxJson = await this.extensionFileService.readJsonFile('media/toolbox/cyberbrick.json', {});
			const resolvedCyberbrickToolbox = await this.resolveToolboxIncludes(cyberbrickToolboxJson);

			// 寫入 CyberBrick 工具箱臨時檔案
			this.currentCyberbrickTempToolboxFile = this.generateTempToolboxPath();
			await this.extensionFileService.writeJsonFile(this.currentCyberbrickTempToolboxFile, resolvedCyberbrickToolbox, true);
			const tempCyberbrickToolboxUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, this.currentCyberbrickTempToolboxFile))
			);

			// 讀取並處理 TXT Controller 工具箱配置
			const txtToolboxJson = await this.extensionFileService.readJsonFile('media/toolbox/txt.json', {});
			const resolvedTxtToolbox = await this.resolveToolboxIncludes(txtToolboxJson);

			// 寫入 TXT 工具箱臨時檔案
			const currentTxtTempToolboxFile = this.generateTempToolboxPath();
			await this.extensionFileService.writeJsonFile(currentTxtTempToolboxFile, resolvedTxtToolbox, true);
			const tempTxtToolboxUri = webview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, currentTxtTempToolboxFile))
			);

			// 替換所有預留位置
			// currentLanguage 與 appliedLanguage 都要換成實際語言：HTML 載入的語言檔已是這個語言，
			// 否則第一次 setLanguage 會把它當成切換語言，重建整個工作區（開啟時載入兩次）。
			htmlContent = htmlContent.replaceAll("'{vscodeLanguage}'", `'${blocklyLanguage}'`);
			htmlContent = htmlContent.replace('{blocklyRuntimeBootstrap}', blocklyRuntimeBootstrap);
			htmlContent = htmlContent.replace(
				'<script src="{blocklyCompressedJsUri}"></script>',
				`<script src="${blocklyCompressedJsUri}"></script>
    ${localeScripts}` // 注入語言腳本
			);

			// 替換主題相關 URI
			htmlContent = htmlContent.replace('{themesUri}/singular.js', singularJsUri.toString());
			htmlContent = htmlContent.replace('{themesUri}/singularDark.js', singularDarkJsUri.toString());

			// 替換其他 URI
			htmlContent = htmlContent.replace('{cssUri}', cssUri.toString());
			htmlContent = htmlContent.replace(
				'{experimentalCssUri}',
				webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media/css/experimentalBlocks.css'))).toString()
			);
			htmlContent = htmlContent.replace('{txtMOutputValidationUri}', txtMOutputValidationUri.toString());
			htmlContent = htmlContent.replace('{txtVirtualControlsContrastUri}', txtVirtualControlsContrastUri.toString());
			htmlContent = htmlContent.replace('{cyberbrickNameValidationUri}', cyberbrickNameValidationUri.toString());
			htmlContent = htmlContent.replace('{workspaceArrangeUri}', workspaceArrangeUri.toString());
			htmlContent = htmlContent.replace('{cyberbrickOtaProvisioningStateUri}', cyberbrickOtaProvisioningStateUri.toString());
			htmlContent = htmlContent.replace('{jsUri}', jsUri.toString());
			for (const [placeholder, relative] of [
				['{blockDiffCoreUri}', 'media/js/blockDiffCore.js'],
				['{txtControlsDiffUri}', 'media/js/txtControlsDiff.js'],
				['{sbTooltipUri}', 'media/js/sbTooltip.js'],
				['{blockDiffApplyUri}', 'media/js/blockDiffApply.js'],
				['{blockDiffRestoreUri}', 'media/js/blockDiffRestore.js'],
				['{blockFragmentMergeUri}', 'media/js/blockFragmentMerge.js'],
				['{blockImportUri}', 'media/js/blockImport.js'],
				['{workspaceConflictUri}', 'media/js/workspaceConflict.js'],
				['{backupManagerV2Uri}', 'media/js/backupManagerV2.js'],
				['{backupManagerCssUri}', 'media/css/backupManager.css'],
			]) {
				htmlContent = htmlContent.replace(
					placeholder,
					webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, relative))).toString()
				);
			}
			htmlContent = htmlContent.replace(
				'{experimentalMarkerUri}',
				webview
					.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/experimentalBlockMarker.js')))
					.toString()
			);
			htmlContent = htmlContent.replace(
				'{guidedTourUri}',
				webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/guidedTour.js'))).toString()
			);
			htmlContent = htmlContent.replace('{blocklyCompressedJsUri}', blocklyCompressedJsUri.toString());
			htmlContent = htmlContent.replace('{blocksCompressedJsUri}', blocksCompressedJsUri.toString());
			htmlContent = htmlContent.replace('{javascriptCompressedJsUri}', javascriptCompressedJsUri.toString());
			htmlContent = htmlContent.replace('{langJsUri}', localePath.toString());
			htmlContent = htmlContent.replace('{msgJsUri}', msgJsPath.toString());
			htmlContent = htmlContent.replace('{themeModernJsUri}', themeModernJsUri.toString());
			htmlContent = htmlContent.replace('{blocklyRuntimeUri}', blocklyRuntimeUri.toString());
			htmlContent = htmlContent.replace('{arduinoGeneratorUri}', arduinoGeneratorUri.toString());
			htmlContent = htmlContent.replace('{arduinoBlocksUri}', arduinoBlocksUri.toString());
			htmlContent = htmlContent.replace('{boardConfigsUri}', boardConfigsUri.toString());
			htmlContent = htmlContent.replace('{functionBlocksUri}', functionBlocksUri.toString());
			// 載入感測器及馬達區塊定義
			htmlContent = htmlContent.replace('{sensorsBlocksUri}', sensorsBlocksUri.toString());
			htmlContent = htmlContent.replace('{motorsBlocksUri}', motorsBlocksUri.toString());
			htmlContent = htmlContent.replace('{loopsBlocksUri}', loopsBlocksUri.toString());
			htmlContent = htmlContent.replace('{pixettoBlocksUri}', pixettoBlocksUri.toString());
			htmlContent = htmlContent.replace('{huskyLensBlocksUri}', huskyLensBlocksUri.toString());
			htmlContent = htmlContent.replace('{esp32WifiMqttBlocksUri}', esp32WifiMqttBlocksUri.toString());
			htmlContent = htmlContent.replace('{esp32RcBlocksUri}', esp32RcBlocksUri.toString());
			htmlContent = htmlContent.replace('{blockPacksUri}', blockPacksUri.toString());
			htmlContent = htmlContent.replace('{blockDesignerUri}', blockDesignerUri.toString());
			htmlContent = htmlContent.replace(
				'{blockPacksEnabled}',
				isBlockPacksEnabled(vscode.workspace.getConfiguration(BLOCK_PACKS_SETTING_SECTION)) ? 'true' : 'false'
			);
			htmlContent = htmlContent.replace('{micropythonGeneratorUri}', micropythonGeneratorUri.toString());
			htmlContent = htmlContent.replace('{txtGeneratorUri}', txtGeneratorUri.toString());
			htmlContent = htmlContent.replace('{cyberbrickBlocksUri}', cyberbrickBlocksUri.toString());
			htmlContent = htmlContent.replace('{txtBlocksUri}', txtBlocksUri.toString());
			htmlContent = htmlContent.replace('{x11BlocksUri}', x11BlocksUri.toString());
			htmlContent = htmlContent.replace('{x12BlocksUri}', x12BlocksUri.toString());
			htmlContent = htmlContent.replace('{rcBlocksUri}', rcBlocksUri.toString());
			htmlContent = htmlContent.replace('{arduinoModules}', arduinoModules);
			htmlContent = htmlContent.replace('{micropythonModules}', micropythonModules);
			htmlContent = htmlContent.replace('{txtModules}', txtModules);
			htmlContent = htmlContent.replace('{toolboxUri}', tempToolboxUri.toString());
			htmlContent = htmlContent.replace('{cyberbrickToolboxUri}', tempCyberbrickToolboxUri.toString());
			htmlContent = htmlContent.replace('{txtToolboxUri}', tempTxtToolboxUri.toString());

			// 注入主題偏好
			htmlContent = htmlContent.replace(/\{theme\}/g, theme);
			htmlContent = htmlContent.replace(/\{nonce\}/g, nonce);
			htmlContent = htmlContent.replace(/\{cspSource\}/g, webview.cspSource);

			return htmlContent;
		} catch (error) {
			log('Error getting WebView content:', 'error', error);
			throw error;
		}
	}

	/**
	 * 遞迴處理 toolbox 引用
	 * @param json Toolbox JSON 物件
	 * @returns 處理後的 JSON 物件
	 */
	private async resolveToolboxIncludes(json: any): Promise<any> {
		if (typeof json !== 'object') {
			return json;
		}

		if (Array.isArray(json)) {
			const results = await Promise.all(json.map(item => this.resolveToolboxIncludes(item)));
			return results;
		}

		if (json.$include) {
			const includePath = `media/toolbox/${json.$include}`;
			const content = await this.extensionFileService.readJsonFile(includePath, {});
			return content;
		}

		const result: any = {};
		for (const key in json) {
			result[key] = await this.resolveToolboxIncludes(json[key]);
		}
		return result;
	}

	/**
	 * 載入所有語言文件（統一方法）
	 * @param webview WebView 實例
	 * @returns 語言腳本 HTML
	 */
	private async loadLocaleScripts(webview: vscode.Webview): Promise<string> {
		// 獲取支援語言列表
		const supportedLocales = await this.localeService.getSupportedLocales();
		log('Supported languages:', 'info', supportedLocales);

		// 載入語言檔案
		const localeFiles = supportedLocales.map(locale => {
			const localePath = vscode.Uri.file(path.join(this.context.extensionPath, `media/locales/${locale}/messages.js`));
			return {
				locale,
				uri: webview.asWebviewUri(localePath).toString(),
			};
		});

		// 生成腳本標籤
		const localeScripts = localeFiles.map(file => `<script src="${file.uri}"></script>`).join('\n    ');

		return localeScripts;
	}

	private async createBlocklyRuntimeBootstrap(webview: vscode.Webview, mode: 'edit' | 'preview'): Promise<string> {
		const supportedLocales = (await this.localeService.getSupportedLocales()).sort();
		const localeUris = Object.fromEntries(
			supportedLocales.map(locale => [
				locale,
				webview
					.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, `node_modules/blockly/msg/${locale}.js`)))
					.toString(),
			])
		);
		const mediaUri = `${webview
			.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/blockly/media')))
			.toString()
			.replace(/\/$/, '')}/`;
		const config = {
			mode,
			renderer: 'thrasos',
			mediaUri,
			localeUris,
		};
		let blockContract: unknown = null;
		if (mode === 'edit') {
			try {
				blockContract = new BlockContractService(this.context.extensionPath).load().contract;
			} catch (error) {
				log('Blockly candidate contract is unavailable', 'warn', error);
			}
		}
		return [
			`window.BLOCKLY_MEDIA_URL = ${serializeForInlineScript(mediaUri)};`,
			`window.BLOCKLY_CORE_LOCALE_URIS = ${serializeForInlineScript(localeUris)};`,
			`window.BLOCKLY_RUNTIME_CONFIG = ${serializeForInlineScript(config)};`,
			`window.SINGULAR_BLOCK_CONTRACT = ${serializeForInlineScript(blockContract)};`,
		].join('\n        ');
	}

	/**
	 * 生成唯一的臨時工具箱檔案路徑
	 * @returns 臨時檔案的相對路徑
	 */
	private generateTempToolboxPath(): string {
		const timestamp = Date.now();
		return `media/toolbox/temp_toolbox_${timestamp}.json`;
	}

	/**
	 * 自動發現 Arduino 生成器模組
	 * @returns 模組檔案名稱列表（已排序）
	 */
	private async discoverArduinoModules(): Promise<string[]> {
		try {
			const generatorsPath = 'media/blockly/generators/arduino';
			const files = await this.extensionFileService.listFiles(generatorsPath);

			// 過濾 .js 檔案，排除 index.js
			const modules = files.filter(f => f.endsWith('.js') && f !== 'index.js').sort(); // 字母排序確保載入順序一致

			log(`Discovered ${modules.length} Arduino generator modules`, 'info', modules);
			return modules;
		} catch (error) {
			// Fallback to hardcoded list with warning
			log('Warning: Failed to scan Arduino generators directory, using fallback list', 'warn', error);
			return [
				'functions.js',
				'huskylens.js',
				'io.js',
				'lists.js',
				'logic.js',
				'loops.js',
				'math.js',
				'motors.js',
				'pixetto.js',
				'sensors.js',
				'text.js',
				'variables.js',
			];
		}
	}

	/**
	 * 自動發現 MicroPython 生成器模組
	 * @returns 模組檔案名稱列表（已排序）
	 */
	private async discoverMicroPythonModules(): Promise<string[]> {
		try {
			const generatorsPath = 'media/blockly/generators/micropython';
			const files = await this.extensionFileService.listFiles(generatorsPath);

			// 過濾 .js 檔案，排除 index.js
			const modules = files.filter(f => f.endsWith('.js') && f !== 'index.js').sort();

			log(`Discovered ${modules.length} MicroPython generator modules`, 'info', modules);
			return modules;
		} catch (error) {
			// Fallback to hardcoded list with warning
			log('Warning: Failed to scan MicroPython generators directory, using fallback list', 'warn', error);
			return ['cyberbrick.js', 'functions.js', 'lists.js', 'logic.js', 'loops.js', 'math.js', 'text.js', 'variables.js'];
		}
	}

	/**
	 * 自動發現 TXT 生成器模組
	 * @returns 模組檔案名稱列表（已排序）
	 */
	private async discoverTxtModules(): Promise<string[]> {
		try {
			const generatorsPath = 'media/blockly/generators/txt';
			const files = await this.extensionFileService.listFiles(generatorsPath);

			// 過濾 .js 檔案，排除 index.js
			const modules = files.filter(f => f.endsWith('.js') && f !== 'index.js').sort();

			log(`Discovered ${modules.length} TXT generator modules`, 'info', modules);
			return modules;
		} catch (error) {
			log('Warning: Failed to scan TXT generators directory, using fallback list', 'warn', error);
			return ['txt.js'];
		}
	}

	/**
	 * 清理過期的臨時工具箱檔案（超過 1 小時）
	 * 在擴充套件啟動時執行，清理殘留的舊檔案
	 * @param extensionPath 擴充套件路徑
	 */
	static async cleanupStaleTempFiles(extensionPath: string): Promise<void> {
		const TEMP_FILE_MAX_AGE_MS = 60 * 60 * 1000; // 1 小時
		const TEMP_FILE_PREFIX = 'temp_toolbox_';
		const TOOLBOX_DIR = 'media/toolbox';

		try {
			const fileService = new FileService(extensionPath);
			const files = await fileService.listFiles(TOOLBOX_DIR);
			const tempFiles = files.filter(f => f.startsWith(TEMP_FILE_PREFIX) && f.endsWith('.json'));

			let deletedCount = 0;
			for (const file of tempFiles) {
				const filePath = `${TOOLBOX_DIR}/${file}`;
				const stats = await fileService.getFileStats(filePath);

				if (stats) {
					const ageMs = Date.now() - stats.mtime.getTime();
					if (ageMs > TEMP_FILE_MAX_AGE_MS) {
						await fileService.deleteFile(filePath);
						deletedCount++;
					}
				}
			}

			if (deletedCount > 0) {
				log(`Cleaned up ${deletedCount} stale temporary toolbox file(s)`, 'info');
			}
		} catch (error) {
			// Non-blocking cleanup - log warning but don't throw
			log('Warning: Failed to cleanup stale temporary files', 'warn', error);
		}
	}

	/**
	 * 清理臨時工具箱檔案（非阻塞，錯誤不拋出）
	 */
	private async cleanupTempFile(): Promise<void> {
		// 清理 Arduino 工具箱臨時檔案
		if (this.currentTempToolboxFile) {
			try {
				await this.extensionFileService.deleteFile(this.currentTempToolboxFile);
				log(`Cleaned up temp file: ${this.currentTempToolboxFile}`, 'info');
				this.currentTempToolboxFile = null;
			} catch (error) {
				// Non-blocking: log warning but don't throw
				log(`Warning: Failed to cleanup temp file ${this.currentTempToolboxFile}`, 'warn', error);
			}
		}

		// 清理 CyberBrick 工具箱臨時檔案
		if (this.currentCyberbrickTempToolboxFile) {
			try {
				await this.extensionFileService.deleteFile(this.currentCyberbrickTempToolboxFile);
				log(`Cleaned up CyberBrick temp file: ${this.currentCyberbrickTempToolboxFile}`, 'info');
				this.currentCyberbrickTempToolboxFile = null;
			} catch (error) {
				// Non-blocking: log warning but don't throw
				log(`Warning: Failed to cleanup CyberBrick temp file ${this.currentCyberbrickTempToolboxFile}`, 'warn', error);
			}
		}
	}

	/** spec 085: block import routes its editor messages here and learns when the editor closes. */
	setBlockImportHooks(hooks: BlockImportHooks): void {
		this.blockImportHooks = hooks;
	}

	/** Resolves true once the open editor finished its first load; false if it closes or times out. */
	waitForEditorReady(timeoutMs = 30_000): Promise<boolean> {
		if (!this.panel) {
			return Promise.resolve(false);
		}
		if (this.editorReady) {
			return Promise.resolve(true);
		}
		return new Promise(resolve => {
			const timer = setTimeout(() => {
				this.editorReadyWaiters = this.editorReadyWaiters.filter(waiter => waiter !== done);
				resolve(false);
			}, timeoutMs);
			const done = (ready: boolean) => {
				clearTimeout(timer);
				resolve(ready);
			};
			this.editorReadyWaiters.push(done);
		});
	}

	postToEditor(message: unknown): boolean {
		if (!this.panel) {
			return false;
		}
		void this.panel.webview.postMessage(message);
		return true;
	}

	/** The import preview reuses the compare tab, so it follows the block diff setting. */
	isImportPreviewAvailable(): boolean {
		return isBlockDiffEnabled(vscodeApi.workspace.getConfiguration(BLOCK_DIFF_SETTING_SECTION));
	}

	/** Opens the compare tab with the current program on the left and the import result on the right. */
	async openImportPreview(requestId: string, state: unknown, board?: string, current?: unknown): Promise<boolean> {
		return this.blockDiff.openImportPreview(requestId, { state, board }, current ? { state: current, board } : undefined);
	}

	/**
	 * 檢查面板是否建立
	 * @returns 面板是否已建立
	 */
	isPanelCreated(): boolean {
		return !!this.panel;
	}

	/**
	 * 關閉面板
	 */
	closePanel(): void {
		if (this.panel) {
			this.panel.dispose();
			this.panel = undefined;
		}
	}

	/**
	 * 獲取 WebView 面板實例
	 * @returns WebView 面板實例
	 */
	getPanel(): vscode.WebviewPanel | undefined {
		return this.panel;
	}

	async stopTxtExecutionFromExtension(): Promise<boolean> {
		if (!this.panel || !this.messageHandler) {
			return false;
		}

		await this.messageHandler.stopTxtExecutionFromExtension();
		return true;
	}

	async installTxtRuntimeFromExtension(): Promise<boolean> {
		if (!this.panel || !this.messageHandler) {
			return false;
		}

		await this.messageHandler.installTxtRuntimeFromExtension();
		return true;
	}

	/**
	 * 建立使用目前語系訊息的 Error，讓錯誤通知跟著介面語言
	 */
	private async localizedError(key: string, fallback: string, ...args: unknown[]): Promise<Error> {
		return new Error(await this.localeService.getLocalizedMessage(key, fallback, ...args));
	}

	/**
	 * 預覽備份內容
	 * @param backupPath 備份檔案的完整路徑
	 */
	async previewBackup(backupPath: string): Promise<void> {
		try {
			log(`預覽備份文件: ${backupPath}`, 'info');

			// 檢查檔案是否存在 (backupPath is absolute, need to make it relative to workspace)
			const workspaceFolders = vscodeApi.workspace.workspaceFolders;
			if (!workspaceFolders) {
				throw await this.localizedError('ERROR_ARDUINO_NO_WORKSPACE', 'Please open a project folder first');
			}
			const workspaceRoot = workspaceFolders[0].uri.fsPath;
			const relativeBackupPath = path.relative(workspaceRoot, backupPath);

			// Initialize workspace file service if needed
			if (!this.fileService) {
				this.fileService = new FileService(workspaceRoot);
			}

			if (!this.fileService.fileExists(relativeBackupPath)) {
				log(`備份檔案不存在: ${backupPath}`, 'error');
				throw await this.localizedError('BACKUP_ERROR_FILE_NOT_FOUND', 'Backup file not found: {0}', backupPath);
			}

			const fileName = path.basename(backupPath);

			// 如果已有該備份的預覽窗口，直接顯示
			if (this.previewPanels.has(backupPath)) {
				this.previewPanels.get(backupPath)?.reveal(this.compareColumn());
				return;
			}

			// 初始化檔案服務（如果尚未初始化）
			if (!this.fileService) {
				const workspaceFolders = vscodeApi.workspace.workspaceFolders;
				if (!workspaceFolders) {
					throw await this.localizedError('ERROR_ARDUINO_NO_WORKSPACE', 'Please open a project folder first');
				}
				const workspaceRoot = workspaceFolders[0].uri.fsPath;
				this.fileService = new FileService(workspaceRoot);
			} // 建立新的預覽視窗
			// 使用多語言文字作為標題
			const previewTitle = await this.localeService.getLocalizedMessage('PREVIEW_WINDOW_TITLE', 'Blockly Preview - {0}', fileName);
			const previewPanel = vscodeApi.window.createWebviewPanel(
				'blocklyPreview',
				previewTitle,
				{
					viewColumn: this.compareColumn(),
					preserveFocus: false,
				},
				{
					enableScripts: true,
					retainContextWhenHidden: true,
					localResourceRoots: [
						vscode.Uri.file(path.join(this.context.extensionPath, 'media')),
						vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules')),
					],
				}
			);

			// 設定預覽窗口內容
			previewPanel.webview.html = await this.getPreviewContent(fileName);

			// 監聽視窗關閉事件
			previewPanel.onDidDispose(() => {
				this.previewPanels.delete(backupPath);
				log(`預覽窗口已關閉: ${fileName}`, 'info');
			});

			// 將視窗添加到管理集合中
			this.previewPanels.set(backupPath, previewPanel);

			// 從備份檔案載入XML
			await this.loadBackupContent(backupPath, previewPanel);

			// 監聽來自預覽視窗的訊息
			previewPanel.webview.onDidReceiveMessage(async message => {
				await this.handlePreviewMessage(message, backupPath, previewPanel);
			});

			log(`預覽窗口已創建: ${fileName}`, 'info');
		} catch (error) {
			log('建立預覽窗口失敗', 'error', error);
			throw error;
		}
	}

	/**
	 * 處理來自預覽視窗的訊息
	 * @param message 訊息內容
	 * @param backupPath 備份檔案路徑
	 * @param panel 面板實例
	 */
	private async handlePreviewMessage(message: any, backupPath: string, panel: vscode.WebviewPanel): Promise<void> {
		try {
			switch (message.command) {
				case 'log':
					// 轉發日誌訊息
					log(message.message, message.level, ...(message.args || []));
					break;

				case 'themeChanged':
					// 同步主題變更
					const settingsManager = new SettingsManager(vscodeApi.workspace.workspaceFolders![0].uri.fsPath);
					await settingsManager.updateTheme(message.theme);

					// 如果主編輯窗口開啟，也一併更新
					if (this.panel) {
						this.panel.webview.postMessage({
							command: 'updateTheme',
							theme: message.theme,
						});
					}

					// 更新其他所有預覽窗口
					for (const [path, previewPanel] of this.previewPanels.entries()) {
						if (path !== backupPath && previewPanel) {
							previewPanel.webview.postMessage({
								command: 'updateTheme',
								theme: message.theme,
							});
						}
					}
					break;

				case 'loadBackupData':
					// 重新載入備份數據
					await this.loadBackupContent(backupPath, panel);
					break;

				case 'compareWithCurrent': {
					// 預覽頂部的「與目前比較」：備份 ↔ 目前的程式
					const name = path.basename(backupPath).replace(/\.json$/, '');
					await this.openBlockDiff({ kind: 'backup', name }, { kind: 'current' });
					break;
				}
			}
		} catch (error) {
			log('處理預覽窗口訊息時發生錯誤', 'error', error);
		}
	}

	/**
	 * 同步語言設定到所有預覽視窗
	 */
	private async syncPreviewLanguage(): Promise<void> {
		if (this.previewPanels.size === 0 && !this.blockDiffPanel) {
			return;
		}

		const workspaceFolders = vscodeApi.workspace.workspaceFolders;
		if (!workspaceFolders) {
			return;
		}

		const workspaceRoot = workspaceFolders[0].uri.fsPath;
		if (!this.fileService) {
			this.fileService = new FileService(workspaceRoot);
		}

		const settingsManager = new SettingsManager(workspaceRoot, this.fileService);
		let languagePreference = 'auto';
		try {
			languagePreference = await settingsManager.getLanguage();
		} catch (error) {
			log('Failed to read language preference for preview, fallback to auto', 'warn', { error });
		}

		const resolvedLanguage = settingsManager.resolveLanguage(languagePreference);
		const languagePanels = [...this.previewPanels.values(), ...(this.blockDiffPanel ? [this.blockDiffPanel] : [])];
		for (const previewPanel of languagePanels) {
			previewPanel.webview.postMessage({
				command: 'updateLanguage',
				languagePreference: languagePreference,
				resolvedLanguage: resolvedLanguage,
			});
		}
	}
	/**
	 * 載入備份檔案內容並傳送到預覽窗口
	 * @param backupPath 備份檔案路徑
	 * @param panel 預覽視窗實例
	 */
	private async loadBackupContent(backupPath: string, panel: vscode.WebviewPanel): Promise<void> {
		try {
			// 根據絕對路徑獲取相對路徑
			const workspaceFolders = vscodeApi.workspace.workspaceFolders;
			if (!workspaceFolders) {
				throw await this.localizedError('ERROR_ARDUINO_NO_WORKSPACE', 'Please open a project folder first');
			}

			const workspaceRoot = workspaceFolders[0].uri.fsPath;

			// 確保 FileService 已初始化
			if (!this.fileService) {
				this.fileService = new FileService(workspaceRoot);
			}

			// 將絕對路徑轉換為相對路徑
			let relativePath = backupPath;
			if (backupPath.startsWith(workspaceRoot)) {
				relativePath = backupPath.substring(workspaceRoot.length + 1); // +1 移除前導斜線
			}

			log(`嘗試讀取備份檔案 (相對路徑): ${relativePath}`, 'info');

			// 檢查檔案是否存在
			if (!this.fileService.fileExists(relativePath)) {
				throw await this.localizedError('BACKUP_ERROR_FILE_NOT_FOUND', 'Backup file not found: {0}', relativePath);
			}

			// 使用 FileService 讀取檔案
			const content = await this.fileService.readFile(relativePath);

			// 檢查內容是否為空
			if (!content || content.trim() === '') {
				throw await this.localizedError('BACKUP_ERROR_FILE_EMPTY', 'The backup file is empty');
			}

			log(`成功讀取備份檔案，準備解析JSON`, 'info');

			try {
				const backupData = JSON.parse(content);

				if (!backupData) {
					throw await this.localizedError('BACKUP_ERROR_INVALID_CONTENT', 'The backup file does not contain a valid workspace');
				}

				if (!backupData.workspace) {
					throw await this.localizedError('BACKUP_ERROR_INVALID_CONTENT', 'The backup file does not contain a valid workspace');
				}

				// 取得工作區狀態
				const blocklyState = backupData.workspace;

				// 檢查積木狀態是否有效
				if (!blocklyState || !blocklyState.blocks) {
					throw new Error('備份檔案中缺少有效的工作區資料');
				}

				// === T007-T009: 處理開發板設定 ===
				// 讀取並映射 board 值
				const boardResult = mapBoardValue(backupData.board);

				// 建立 setBoard 訊息
				const setBoardMessage: SetBoardMessage = {
					command: 'setBoard',
					board: boardResult.board,
					originalBoard: backupData.board,
					isDefault: boardResult.isDefault,
				};

				// 如果有無效的 board 值，建立警告訊息
				// 注意：此為邊緣情況，警告訊息直接使用中文（後續可擴展 i18n）
				if (boardResult.warning) {
					const warningMsg = `無法識別的開發板類型 '${boardResult.warning}'，已使用預設 Arduino Uno 配置`;
					setBoardMessage.warning = warningMsg;
					log(`Invalid board value in backup: ${boardResult.warning}, using default 'uno'`, 'warn');
				} else if (boardResult.isDefault && !backupData.board) {
					log(`No board value in backup, using default 'uno'`, 'info');
				} else {
					log(`Board value mapped: ${backupData.board} -> ${boardResult.board}`, 'info');
				}

				const txtPreviewPayload: TxtPreviewPayload =
					boardResult.board === 'txt' ? buildTxtPreviewPayload(backupData.txtVirtualControls, blocklyState) : { previewWarnings: [] };

				// T008: 先發送 setBoard 訊息，再發送 loadWorkspaceState
				panel.webview.postMessage(setBoardMessage);

				// 將 workspace 對象直接傳送到視窗，讓視窗端負責解析和顯示
				const loadWorkspaceMessage: LoadWorkspaceStateMessage = {
					command: 'loadWorkspaceState',
					workspaceState: blocklyState,
					...txtPreviewPayload,
					blockDiffEnabled: isBlockDiffEnabled(vscodeApi.workspace.getConfiguration(BLOCK_DIFF_SETTING_SECTION)),
				};
				panel.webview.postMessage(loadWorkspaceMessage);

				log('備份 workspace 狀態已成功載入到預覽窗口', 'info');
			} catch (parseError) {
				log('解析JSON內容失敗', 'error', parseError);
				throw new Error(`無法解析備份檔案內容: ${parseError}`);
			}
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : '未知錯誤';
			log(`載入備份內容失敗: ${errorMessage}`, 'error', error);

			// 顯示載入失敗訊息在預覽窗口
			panel.webview.postMessage({
				command: 'loadError',
				error: `載入備份內容失敗: ${errorMessage}`,
			});
		}
	}

	/**
	 * 開啟積木比較分頁（從備份預覽或指令開啟時使用；主編輯器會直接送 openBlockDiff）
	 */
	async openBlockDiff(left: unknown, right: unknown): Promise<void> {
		const l = parseVersionRef(left);
		const r = parseVersionRef(right);
		if (!l || !r) {
			log('Rejected block diff request with invalid versions', 'warn');
			return;
		}
		await this.blockDiff.open(l, r);
	}

	private getBlockDiffFiles(): BlockDiffFiles | undefined {
		const root = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
		if (!root) {
			return undefined;
		}
		if (!this.fileService) {
			this.fileService = new FileService(root);
		}
		const fs = this.fileService;
		return {
			fileExists: rel => fs.fileExists(rel),
			readFile: rel => fs.readFile(rel),
			listFiles: rel => fs.listFiles(rel),
			getFileStats: rel => fs.getFileStats(rel),
		};
	}

	/** 比較與備份預覽分頁和積木編輯器放在同一個分頁群組，不把畫面分成兩半；關掉就回到編輯器。 */
	private compareColumn(): vscode.ViewColumn {
		return this.panel?.viewColumn ?? vscode.ViewColumn.Active;
	}

	private async createBlockDiffPanel(): Promise<BlockDiffPanel> {
		const title = await this.localeService.getLocalizedMessage('BLOCK_DIFF_WINDOW_TITLE', 'Compare programs');
		const panel = vscodeApi.window.createWebviewPanel(
			'blocklyCompare',
			title,
			// 在編輯器同一個分頁群組打開，蓋住編輯畫面；關掉比較分頁就回到編輯器（Ray，2026-12-04）
			{ viewColumn: this.compareColumn(), preserveFocus: false },
			{
				enableScripts: true,
				retainContextWhenHidden: true,
				localResourceRoots: [
					vscode.Uri.file(path.join(this.context.extensionPath, 'media')),
					vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules')),
				],
			}
		);
		panel.webview.html = await this.getPreviewContent(title, 'compare');
		panel.webview.onDidReceiveMessage(async message => {
			if (message?.command === 'log') {
				log(message.message, message.level, ...(message.args || []));
				return;
			}
			if (message?.command === 'themeChanged' && this.panel) {
				// 比較分頁不改主題，只跟著主編輯器
				return;
			}
			await this.blockDiff.handleCompareMessage(message);
		});
		const configListener = vscodeApi.workspace.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration(`${BLOCK_DIFF_SETTING_SECTION}.experimental.blockDiff`)) {
				this.blockDiff.onSettingChanged();
			}
		});
		panel.onDidDispose(() => {
			configListener.dispose();
			this.blockDiffPanel = undefined;
			this.blockDiff.handlePanelDisposed();
		});
		this.blockDiffPanel = panel;
		return {
			webview: panel.webview,
			reveal: () => panel.reveal(this.compareColumn()),
			dispose: () => panel.dispose(),
		};
	}

	/**
	 * 獲取預覽窗口的 HTML 內容
	 * @param fileName 顯示在預覽標題中的檔案名稱
	 * @returns HTML 字符串
	 */
	private async getPreviewContent(fileName: string, page: 'preview' | 'compare' = 'preview'): Promise<string> {
		try {
			let htmlContent = await this.extensionFileService.readFile(
				page === 'compare' ? 'media/html/blocklyCompare.html' : 'media/html/blocklyPreview.html'
			);
			const nonce = createWebviewNonce();

			// 使用多語言模板更新 HTML <title> 標籤
			const localizedWindowTitle =
				page === 'compare'
					? await this.localeService.getLocalizedMessage('BLOCK_DIFF_WINDOW_TITLE', 'Compare programs')
					: await this.localeService.getLocalizedMessage('PREVIEW_WINDOW_TITLE', 'Blockly Preview - {0}', fileName);
			htmlContent = htmlContent.replace(
				/<title[^>]*>[\s\S]*?<\/title>/,
				`<title id="pageTitle">${escapeHtml(localizedWindowTitle)}</title>`
			);

			// 取得當前語言和主題設定
			const localeService = new LocaleService(this.context.extensionPath);
			let blocklyLanguage = localeService.getCurrentLanguage();

			let theme = 'light';
			try {
				const settingsManager = new SettingsManager(vscodeApi.workspace.workspaceFolders![0].uri.fsPath);
				theme = await settingsManager.getTheme();
				const languagePreference = await settingsManager.getLanguage();
				blocklyLanguage = settingsManager.resolveLanguage(languagePreference);
			} catch (error) {
				log('Failed to read theme or language setting for preview, using default', 'warn', { error });
			}

			// 建立預覽頁面時使用的 webview (因為此時還沒有 panel.webview)
			const tempWebview = this.getWebviewForPreview();

			// 準備各種資源 URI
			const cssPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/css/blocklyEdit.css'));
			const jsPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/blocklyPreview.js'));
			const blocklyRuntimePath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/blocklyRuntime.js'));
			const txtVirtualControlsContrastPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/js/txtVirtualControlsContrast.js')
			);
			const boardConfigsPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/board_configs.js'));

			// 實驗性 CSS 和標記器
			const experimentalCssPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/css/experimentalBlocks.css'));
			const experimentalMarkerPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/js/experimentalBlockMarker.js'));

			// 轉換為 WebView 可用的 URI
			const cssUri = tempWebview.asWebviewUri(cssPath);
			const jsUri = tempWebview.asWebviewUri(jsPath);
			const blocklyRuntimeUri = tempWebview.asWebviewUri(blocklyRuntimePath);
			const txtVirtualControlsContrastUri = tempWebview.asWebviewUri(txtVirtualControlsContrastPath);
			const boardConfigsUri = tempWebview.asWebviewUri(boardConfigsPath);
			const experimentalCssUri = tempWebview.asWebviewUri(experimentalCssPath);
			const experimentalMarkerUri = tempWebview.asWebviewUri(experimentalMarkerPath);

			// Blockly 核心庫
			const blocklyCompressedJsUri = tempWebview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/blockly/blockly_compressed.js'))
			);
			const blocksCompressedJsUri = tempWebview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/blockly/blocks_compressed.js'))
			);
			const javascriptCompressedJsUri = tempWebview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/blockly/javascript_compressed.js'))
			);
			const themeModernJsUri = tempWebview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules/@blockly/theme-modern/dist/index.js'))
			);

			// Arduino 生成器和區塊
			const arduinoGeneratorPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/blockly/generators/arduino/index.js')
			);
			const arduinoGeneratorUri = tempWebview.asWebviewUri(arduinoGeneratorPath);
			const arduinoBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/arduino.js'));
			const arduinoBlocksUri = tempWebview.asWebviewUri(arduinoBlocksPath);
			const functionBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/functions.js'));
			const functionBlocksUri = tempWebview.asWebviewUri(functionBlocksPath);
			const sensorsBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/sensors.js'));
			const sensorsBlocksUri = tempWebview.asWebviewUri(sensorsBlocksPath);
			// 伺服馬達積木定義
			const motorsBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/motors.js'));
			const motorsBlocksUri = tempWebview.asWebviewUri(motorsBlocksPath);

			// 循環區塊定義
			const loopsBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/loops.js'));
			const loopsBlocksUri = tempWebview.asWebviewUri(loopsBlocksPath);

			// Pixetto 智慧鏡頭積木定義
			const pixettoBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/pixetto.js'));
			const pixettoBlocksUri = tempWebview.asWebviewUri(pixettoBlocksPath);

			// HUSKYLENS 智慧鏡頭積木定義
			const huskyLensBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/huskylens.js'));
			const huskyLensBlocksUri = tempWebview.asWebviewUri(huskyLensBlocksPath);

			// ESP32 WiFi/MQTT 積木定義 (T015: 確保預覽模式載入)
			const esp32WifiMqttBlocksPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/blockly/blocks/esp32-wifi-mqtt.js')
			);
			const esp32WifiMqttBlocksUri = tempWebview.asWebviewUri(esp32WifiMqttBlocksPath);
			const esp32RcBlocksUri = tempWebview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/esp32-rc.js')));
			const blockPacksUri = tempWebview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blockPacks.js')));

			// MicroPython 生成器
			const micropythonGeneratorPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/blockly/generators/micropython/index.js')
			);
			const micropythonGeneratorUri = tempWebview.asWebviewUri(micropythonGeneratorPath);

			// TXT Controller 生成器
			const txtGeneratorPath = vscode.Uri.file(
				path.join(this.context.extensionPath, 'media/blockly/generators/txt/index.js')
			);
			const txtGeneratorUri = tempWebview.asWebviewUri(txtGeneratorPath);

			// CyberBrick 積木定義
			const cyberbrickBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/cyberbrick.js'));
			const cyberbrickBlocksUri = tempWebview.asWebviewUri(cyberbrickBlocksPath);

			// TXT Controller 積木定義
			const txtBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/txt.js'));
			const txtBlocksUri = tempWebview.asWebviewUri(txtBlocksPath);

			// X11 擴展板積木定義
			const x11BlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/x11.js'));
			const x11BlocksUri = tempWebview.asWebviewUri(x11BlocksPath);

			// X12 發射端擴展板積木定義
			const x12BlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/x12.js'));
			const x12BlocksUri = tempWebview.asWebviewUri(x12BlocksPath);

			// RC 遙控通訊積木定義
			const rcBlocksPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/blocks/rc.js'));
			const rcBlocksUri = tempWebview.asWebviewUri(rcBlocksPath);

			// Arduino 生成器模組（動態發現）
			const discoveredModules = await this.discoverArduinoModules();
			const arduinoModules = discoveredModules
				.map(file => {
					const modulePath = vscode.Uri.file(path.join(this.context.extensionPath, `media/blockly/generators/arduino/${file}`));
					const moduleUri = tempWebview.asWebviewUri(modulePath);
					return `<script src="${moduleUri}"></script>`;
				})
				.join('\n    ');

			// MicroPython 生成器模組（動態發現）
			const discoveredMicropythonModules = await this.discoverMicroPythonModules();
			const micropythonModules = discoveredMicropythonModules
				.map(file => {
					const modulePath = vscode.Uri.file(
						path.join(this.context.extensionPath, `media/blockly/generators/micropython/${file}`)
					);
					const moduleUri = tempWebview.asWebviewUri(modulePath);
					return `<script src="${moduleUri}"></script>`;
				})
				.join('\n    ');

			// TXT Controller 生成器模組（動態發現）
			const discoveredTxtModules = await this.discoverTxtModules();
			const txtModules = discoveredTxtModules
				.map(file => {
					const modulePath = vscode.Uri.file(path.join(this.context.extensionPath, `media/blockly/generators/txt/${file}`));
					const moduleUri = tempWebview.asWebviewUri(modulePath);
					return `<script src="${moduleUri}"></script>`;
				})
				.join('\n    ');

			// 多語言文件
			const localePath = tempWebview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, `media/locales/${blocklyLanguage}/messages.js`))
			);

			const msgJsPath = tempWebview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, `node_modules/blockly/msg/${blocklyLanguage}.js`))
			);

			// 載入所有支援的語言文件
			const localeScripts = await this.loadLocaleScripts(tempWebview); // 主題文件
			const blocklyRuntimeBootstrap = await this.createBlocklyRuntimeBootstrap(tempWebview, 'preview');
			const singularJsUri = tempWebview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/themes/singular.js'))
			);

			const singularDarkJsUri = tempWebview.asWebviewUri(
				vscode.Uri.file(path.join(this.context.extensionPath, 'media/blockly/themes/singularDark.js'))
			);

			// 替換所有預留位置
			// currentLanguage 與 appliedLanguage 都要換成實際語言：HTML 載入的語言檔已是這個語言，
			// 否則第一次 setLanguage 會把它當成切換語言，重建整個工作區（開啟時載入兩次）。
			htmlContent = htmlContent.replaceAll("'{vscodeLanguage}'", `'${blocklyLanguage}'`);
			htmlContent = htmlContent.replace('{blocklyRuntimeBootstrap}', blocklyRuntimeBootstrap);
			htmlContent = htmlContent.replace(
				'<script src="{blocklyCompressedJsUri}"></script>',
				`<script src="${blocklyCompressedJsUri}"></script>
    ${localeScripts}` // 注入語言腳本
			);

			// 檔名可能來自工作區；在 inline script 中必須使用 JSON 編碼。
			htmlContent = htmlContent.replace('{previewFileNameJson}', serializeForInlineScript(fileName));
			// 更新預覽頁面標題欄為多語言模板
			const localizedInPageTitle = await this.localeService.getLocalizedMessage(
				'PREVIEW_WINDOW_TITLE',
				'Blockly Preview - {0}',
				fileName
			);
			htmlContent = htmlContent.replace(
				/<div class="preview-title">[\s\S]*?<\/div>/,
				`<div class="preview-title">${escapeHtml(localizedInPageTitle)} <span class="preview-badge" id="previewBadge"></span></div>`
			);

			// 替換主題相關 URI
			htmlContent = htmlContent.replace('{themesUri}/singular.js', singularJsUri.toString());
			htmlContent = htmlContent.replace('{themesUri}/singularDark.js', singularDarkJsUri.toString());

			// 替換其他 URI
			htmlContent = htmlContent.replace('{cssUri}', cssUri.toString());
			htmlContent = htmlContent.replace('{experimentalCssUri}', experimentalCssUri.toString());
			htmlContent = htmlContent.replace('{experimentalMarkerUri}', experimentalMarkerUri.toString());
			htmlContent = htmlContent.replace('{txtVirtualControlsContrastUri}', txtVirtualControlsContrastUri.toString());
			htmlContent = htmlContent.replace('{previewJsUri}', jsUri.toString());
			const mediaUri = (relative: string) =>
				tempWebview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, relative))).toString();
			htmlContent = htmlContent.replace('{blockDiffCoreUri}', mediaUri('media/js/blockDiffCore.js'));
			htmlContent = htmlContent.replace('{txtControlsDiffUri}', mediaUri('media/js/txtControlsDiff.js'));
			htmlContent = htmlContent.replace('{blockDiffApplyUri}', mediaUri('media/js/blockDiffApply.js'));
			htmlContent = htmlContent.replace('{sbTooltipUri}', mediaUri('media/js/sbTooltip.js'));
			htmlContent = htmlContent.replace('{blockDiffCssUri}', mediaUri('media/css/blockDiff.css'));
			htmlContent = htmlContent.replace('{compareJsUri}', mediaUri('media/js/blocklyCompare.js'));
			htmlContent = htmlContent.replace('{txtControlsViewUri}', mediaUri('media/js/txtControlsView.js'));
			htmlContent = htmlContent.replace('{guidedTourUri}', mediaUri('media/js/guidedTour.js'));
			htmlContent = htmlContent.replace('{blocklyCompressedJsUri}', blocklyCompressedJsUri.toString());
			htmlContent = htmlContent.replace('{blocksCompressedJsUri}', blocksCompressedJsUri.toString());
			htmlContent = htmlContent.replace('{javascriptCompressedJsUri}', javascriptCompressedJsUri.toString());
			htmlContent = htmlContent.replace('{langJsUri}', localePath.toString());
			htmlContent = htmlContent.replace('{msgJsUri}', msgJsPath.toString());
			htmlContent = htmlContent.replace('{themeModernJsUri}', themeModernJsUri.toString());
			htmlContent = htmlContent.replace('{blocklyRuntimeUri}', blocklyRuntimeUri.toString());
			htmlContent = htmlContent.replace('{arduinoGeneratorUri}', arduinoGeneratorUri.toString());
			htmlContent = htmlContent.replace('{arduinoBlocksUri}', arduinoBlocksUri.toString());
			htmlContent = htmlContent.replace('{boardConfigsUri}', boardConfigsUri.toString());
			htmlContent = htmlContent.replace('{arduinoModules}', arduinoModules);
			htmlContent = htmlContent.replace('{functionBlocksUri}', functionBlocksUri.toString());
			// 載入感測器及馬達區塊定義
			htmlContent = htmlContent.replace('{sensorsBlocksUri}', sensorsBlocksUri.toString());
			htmlContent = htmlContent.replace('{motorsBlocksUri}', motorsBlocksUri.toString());
			htmlContent = htmlContent.replace('{loopsBlocksUri}', loopsBlocksUri.toString());
			htmlContent = htmlContent.replace('{pixettoBlocksUri}', pixettoBlocksUri.toString());
			htmlContent = htmlContent.replace('{huskyLensBlocksUri}', huskyLensBlocksUri.toString());
			htmlContent = htmlContent.replace('{esp32WifiMqttBlocksUri}', esp32WifiMqttBlocksUri.toString());
			htmlContent = htmlContent.replace('{esp32RcBlocksUri}', esp32RcBlocksUri.toString());
			htmlContent = htmlContent.replace('{blockPacksUri}', blockPacksUri.toString());
			htmlContent = htmlContent.replace('{micropythonGeneratorUri}', micropythonGeneratorUri.toString());
			htmlContent = htmlContent.replace('{txtGeneratorUri}', txtGeneratorUri.toString());
			htmlContent = htmlContent.replace('{cyberbrickBlocksUri}', cyberbrickBlocksUri.toString());
			htmlContent = htmlContent.replace('{txtBlocksUri}', txtBlocksUri.toString());
			htmlContent = htmlContent.replace('{x11BlocksUri}', x11BlocksUri.toString());
			htmlContent = htmlContent.replace('{x12BlocksUri}', x12BlocksUri.toString());
			htmlContent = htmlContent.replace('{rcBlocksUri}', rcBlocksUri.toString());
			htmlContent = htmlContent.replace('{micropythonModules}', micropythonModules);
			htmlContent = htmlContent.replace('{txtModules}', txtModules);

			// 注入主題偏好
			htmlContent = htmlContent.replace(/\{theme\}/g, theme);
			htmlContent = htmlContent.replace(/\{nonce\}/g, nonce);
			htmlContent = htmlContent.replace(/\{cspSource\}/g, tempWebview.cspSource);

			return htmlContent;
		} catch (error) {
			log('獲取預覽內容時發生錯誤:', 'error', error);
			throw error;
		}
	}

	/**
	 * 為預覽頁面準備臨時 webview 以生成 URI
	 * @returns 用於資源地址轉換的 webview
	 */
	private getWebviewForPreview(): vscode.Webview {
		// 如果有存在的面板，重用其 webview
		if (this.panel) {
			return this.panel.webview;
		}

		// 否則創建臨時的 webviewPanel 進行 URI 轉換
		const tempPanel = vscodeApi.window.createWebviewPanel('blocklyTemp', 'Temp', 1, {
			enableScripts: true,
			localResourceRoots: [
				vscode.Uri.file(path.join(this.context.extensionPath, 'media')),
				vscode.Uri.file(path.join(this.context.extensionPath, 'node_modules')),
			],
		});

		// 使用後立即處理
		const webview = tempPanel.webview;
		tempPanel.dispose();

		return webview;
	}

	/**
	 * 載入預覽頁面的語言文件
	 * @param webview WebView 實例
	 * @returns 語言腳本 HTML
	 */

	// ── T034: TXT Controller I/O Test Panel ──────────────────────────────────

}
