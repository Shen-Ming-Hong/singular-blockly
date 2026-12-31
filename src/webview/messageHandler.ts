/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as vscode from 'vscode';
import * as path from 'path';
import { createHash, randomUUID } from 'crypto';
import { log, handleWebViewLog } from '../services/logging';
import { FileService } from '../services/fileService';
import { SettingsManager } from '../services/settingsManager';
import { BLOCK_DIFF_SETTING_SECTION, isBlockDiffEnabled } from '../services/blockDiffSettings';
import { LocaleService } from '../services/localeService';
import { clearArduinoFailure, recordArduinoFailure } from '../services/lastArduinoFailure';
import { chooseManagedRuntimeFolderInVscode } from '../services/managedRuntimeFolderPickerHost';
import { showManagedRuntimePathTooLong, showProviderPathTooLong } from '../services/managedRuntimeProgressPresenter';
import { MicropythonUploader, UploadProgress, UploadResult, UploadStage, ComPortInfo, CyberBrickObservedNetwork, CyberBrickObservedWifi } from '../services/micropythonUploader';
import { ArduinoUploader } from '../services/arduinoUploader';
import {
	BLOCK_PACKS_SETTING_SECTION,
	BlockPackService,
	exportBlockPack,
	isBlockPacksEnabled,
	parseInstalledSummaries,
	readBlockPackFile,
	writeBlockPackFile,
} from '../services/blockPackService';
import {
	FetchJson,
	defaultFetchJson,
	getBlockPackLibraryHeaders,
	isValidLibraryName,
	isValidLibraryQuery,
	searchBlockPackLibraries,
} from '../services/blockPackLibrarySearch';
import { ArduinoUploadProgress, ArduinoUploadRequest, getBoardLanguage, MonitorStartResult } from '../types/arduino';
import { SerialMonitorService } from '../services/serialMonitorService';
import { ArduinoMonitorService } from '../services/arduinoMonitorService';
import { getWorkspaceCandidateService } from '../services/workspaceCandidateService';
import {
	isWorkspaceDocument,
	isWorkspaceInitialLoadResultMessage,
	isWorkspaceValidationIssue,
	normalizeWorkspaceDocumentBoard,
	WorkspaceDocument,
	WorkspaceInitialLoadResultMessage,
} from '../types/workspaceValidation';
import { fetchSampleIndex, readBundledSampleIndex, fetchSampleWorkspace, validateSampleWorkspace, applyNameTranslations, type SampleIndex } from '../services/sampleBrowserService';
import { applyBoardConfig } from '../services/platformioIni';
import { TxtConnectionService } from '../services/txtConnectionService';
import { TxtUploader } from '../services/txtUploader';
import { TxtTestService } from '../services/txtTestService';
import { CyberBrickUploadSettingsService, normalizeCyberBrickFriendlyName } from '../services/cyberbrickUploadSettingsService';
import { CyberBrickOtaProvisioningService } from '../services/cyberbrickOtaProvisioningService';
import { BoardUsbPortService } from '../services/boardUsbPortService';
import { Esp32OtaMessageController } from './esp32OtaMessageController';
import { CyberBrickOtaUploader } from '../services/cyberbrickOtaUploader';
import { CyberBrickOtaLanDiscovery } from '../services/cyberbrickOtaLanDiscovery';
import { createCyberBrickUploadError, classifyCyberBrickUploadError } from '../services/cyberbrickUploadErrors';
import {
	CYBERBRICK_NAME_FALLBACK_MESSAGES,
	CYBERBRICK_NAME_MESSAGE_KEYS,
	CyberBrickNameValidationCode,
	validateCyberBrickName,
} from '../services/cyberbrickNameValidation';
import { isSafeBackupName } from '../services/backupNames';
import {
	CyberBrickCountedProvisioningStep,
	CyberBrickUploadPanelState,
	CyberBrickUploadUserError,
	OtaProvisioningRequest,
	OtaProvisioningResult,
	OtaProvisioningStepResult,
	PairedCyberBrickDevice,
} from '../types/cyberbrickUpload';
import {
	createTxtVirtualControlRuntimeService,
	TxtVirtualControlRuntimeService,
} from '../services/txtVirtualControlRuntimeService';
import {
	createEmptyTxtVirtualControlsDocument,
	InvalidVirtualControlReference,
	normalizeTxtVirtualControlsForSave,
	TxtVirtualControlPreflight,
	TxtVirtualControlsDocument,
	VirtualControlRuntimeSession,
} from '../types/txtVirtualControls';
import type { CoreEnvironmentManager } from '../services/coreEnvironmentManager';

// Timing constants
const UI_MESSAGE_DELAY_MS = 100;
const UI_REVEAL_DELAY_MS = 200;
const BOARD_CONFIG_REQUEST_TIMEOUT_MS = 10000;
// 一次刪除備份的上限，避免一則訊息帶進過多檔名。
const MAX_BULK_BACKUP_DELETE = 5000;
const CYBERBRICK_COUNTED_PROVISIONING_STEPS = new Set<CyberBrickCountedProvisioningStep>([
	'detect-usb',
	'read-device-id',
	'install-agent',
	'configure-wifi',
	'verify-agent',
	'store-secrets',
]);
const CYBERBRICK_UPLOAD_ERROR_CODES = new Set([
	'ok', 'missing-primary-device', 'device-not-paired', 'missing-ota-token', 'missing-address', 'offline', 'identity-mismatch',
	'unsupported-agent', 'agent-outdated', 'agent-health-failed', 'timeout', 'token-rejected', 'invalid-settings', 'workspace-missing',
	'code-empty', 'device-not-found', 'multiple-devices', 'usb-port-missing', 'usb-device-not-cyberbrick', 'mpremote-unavailable',
	'usb-device-mismatch', 'wifi-list-full', 'wifi-not-remembered', 'device-id-read-failed', 'device-id-write-failed', 'wifi-scan-timeout', 'wifi-scan-failed', 'agent-install-failed',
	'agent-version-unsupported', 'wifi-connect-failed', 'wifi-auth-failed', 'wifi-timeout', 'agent-unreachable', 'secret-store-failed',
	'provisioning-in-progress', 'provisioning-failed', 'ota-upload-failed', 'ota-cleanup-failed', 'rc-main-patch-failed',
	'upload-timeout', 'write-failed', 'restart-failed', 'network-error', 'unknown', 'agent-upgrade-failed',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return false;
	}
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
	return Object.keys(value).every(key => allowedKeys.includes(key));
}

const BLOCKLY_DIALOG_REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const BLOCKLY_DIALOG_MESSAGE_MAX_LENGTH = 10000;
const BLOCKLY_DIALOG_VALUE_MAX_LENGTH = 1000;
const BLOCKLY_BOARD_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const TOOLBAR_ACTIONS_EXPANDED_WORKSPACE_STATE_KEY = 'blocklyEditor.toolbarActionsExpanded';

type BlocklyDialogPromptRequest = {
	requestId: string;
	message: string;
	defaultValue: string;
	board: string;
};

function parseBlocklyDialogPromptRequest(message: unknown): BlocklyDialogPromptRequest | null {
	if (
		!isPlainRecord(message) ||
		!hasOnlyKeys(message, ['command', 'requestId', 'message', 'defaultValue', 'board']) ||
		message.command !== 'blocklyDialogPrompt' ||
		typeof message.requestId !== 'string' ||
		!BLOCKLY_DIALOG_REQUEST_ID_PATTERN.test(message.requestId) ||
		typeof message.message !== 'string' ||
		!message.message.trim() ||
		message.message.length > BLOCKLY_DIALOG_MESSAGE_MAX_LENGTH ||
		typeof message.defaultValue !== 'string' ||
		message.defaultValue.length > BLOCKLY_DIALOG_VALUE_MAX_LENGTH ||
		typeof message.board !== 'string' ||
		!BLOCKLY_BOARD_ID_PATTERN.test(message.board)
	) {
		return null;
	}
	return {
		requestId: message.requestId,
		message: message.message,
		defaultValue: message.defaultValue,
		board: message.board,
	};
}

type BlocklyDialogConfirmRequest = {
	requestId: string;
	message: string;
};

function parseBlocklyDialogConfirmRequest(message: unknown): BlocklyDialogConfirmRequest | null {
	if (
		!isPlainRecord(message) ||
		!hasOnlyKeys(message, ['command', 'requestId', 'message']) ||
		message.command !== 'blocklyDialogConfirm' ||
		typeof message.requestId !== 'string' ||
		!BLOCKLY_DIALOG_REQUEST_ID_PATTERN.test(message.requestId) ||
		typeof message.message !== 'string' ||
		!message.message.trim() ||
		message.message.length > BLOCKLY_DIALOG_MESSAGE_MAX_LENGTH
	) {
		return null;
	}
	return { requestId: message.requestId, message: message.message };
}

function parseCyberBrickOtaProvisioningRequest(message: unknown): { requestId: string; payload: OtaProvisioningRequest } | null {
	if (
		!isPlainRecord(message) ||
		!hasOnlyKeys(message, ['command', 'requestId', 'payload']) ||
		message.command !== 'cyberbrickOtaProvisionRequest' ||
		typeof message.requestId !== 'string' ||
		!message.requestId.trim() ||
		!isPlainRecord(message.payload) ||
		!hasOnlyKeys(message.payload, ['usbPort', 'friendlyName', 'ssid', 'wifiPassword', 'expectedDeviceId', 'replaceSsid', 'useRemembered'])
	) {
		return null;
	}
	const { usbPort, friendlyName, ssid, wifiPassword, expectedDeviceId, replaceSsid, useRemembered } = message.payload;
	if (
		typeof usbPort !== 'string' ||
		!usbPort.trim() ||
		typeof friendlyName !== 'string' ||
		typeof ssid !== 'string' ||
		!ssid.trim() ||
		typeof wifiPassword !== 'string' ||
		(expectedDeviceId !== undefined && (typeof expectedDeviceId !== 'string' || !expectedDeviceId.trim() || expectedDeviceId.length > 64)) ||
		(replaceSsid !== undefined && (typeof replaceSsid !== 'string' || replaceSsid.length > 64)) ||
		// Joining a remembered network is always bound to one listed board and never carries a password
		(useRemembered !== undefined && (useRemembered !== true || expectedDeviceId === undefined || wifiPassword !== ''))
	) {
		return null;
	}
	return {
		requestId: message.requestId,
		payload: {
			usbPort: usbPort.trim(),
			friendlyName: friendlyName.trim(),
			ssid: ssid.trim(),
			wifiPassword,
			// "Add Wi-Fi" for a CyberBrick in the list (spec 087): bound to that board, keep its name
			...(typeof expectedDeviceId === 'string' ? { expectedDeviceId: expectedDeviceId.trim() } : {}),
			...(typeof replaceSsid === 'string' && replaceSsid ? { replaceSsid } : {}),
			...(useRemembered === true ? { useRemembered } : {}),
		},
	};
}

function sanitizeCyberBrickUploadError(error: unknown): CyberBrickUploadUserError {
	const candidate = classifyCyberBrickUploadError(error);
	const code = CYBERBRICK_UPLOAD_ERROR_CODES.has(candidate.code) ? candidate.code : 'unknown';
	const safeError = createCyberBrickUploadError(code);
	return { code: safeError.code, message: safeError.message, nextActions: safeError.nextActions };
}

function sanitizeCyberBrickProvisioningStep(step: OtaProvisioningStepResult): Omit<OtaProvisioningStepResult, 'message' | 'networks'> | null {
	if (!CYBERBRICK_COUNTED_PROVISIONING_STEPS.has(step.step as CyberBrickCountedProvisioningStep) || typeof step.success !== 'boolean') {
		return null;
	}
	return {
		step: step.step,
		success: step.success,
		...(typeof step.deviceId === 'string' ? { deviceId: step.deviceId } : {}),
		...(typeof step.ipAddress === 'string' ? { ipAddress: step.ipAddress } : {}),
		...(step.error ? { error: sanitizeCyberBrickUploadError(step.error) } : {}),
	};
}

function sanitizeCyberBrickPairedDevice(device: PairedCyberBrickDevice): PairedCyberBrickDevice {
	return {
		deviceId: device.deviceId,
		friendlyName: device.friendlyName,
		createdAt: device.createdAt,
		updatedAt: device.updatedAt,
		otaPort: device.otaPort,
		protocolVersion: device.protocolVersion,
		...(device.lastKnownIp ? { lastKnownIp: device.lastKnownIp } : {}),
		...(device.lastSeenAt ? { lastSeenAt: device.lastSeenAt } : {}),
		...(device.lastSuccessfulUploadAt ? { lastSuccessfulUploadAt: device.lastSuccessfulUploadAt } : {}),
		...(device.statusSummary ? { statusSummary: device.statusSummary } : {}),
		...(device.agentVersion ? { agentVersion: device.agentVersion } : {}),
	};
}

function sanitizeCyberBrickProvisioningPanelState(panelState: CyberBrickUploadPanelState): Omit<CyberBrickUploadPanelState, 'readiness'> {
	const secretPresence = Object.fromEntries(
		Object.entries(panelState.secretPresence).map(([deviceId, presence]) => [
			deviceId,
			{
				deviceId: presence.deviceId,
				wifiPasswordSet: presence.wifiPasswordSet,
				otaTokenSet: presence.otaTokenSet,
				pairingSecretSet: presence.pairingSecretSet,
			},
		])
	);
	return {
		settings: {
			schemaVersion: 2,
			...(panelState.settings.primaryDeviceId ? { primaryDeviceId: panelState.settings.primaryDeviceId } : {}),
			pairedDevices: panelState.settings.pairedDevices.map(sanitizeCyberBrickPairedDevice),
		},
		secretPresence,
		...(panelState.wifiStatus ? { wifiStatus: panelState.wifiStatus } : {}),
	};
}

function sanitizeCyberBrickProvisioningResult(result: OtaProvisioningResult, panelState: CyberBrickUploadPanelState) {
	return {
		status: result.success ? 'succeeded' as const : 'failed' as const,
		panelState: sanitizeCyberBrickProvisioningPanelState(panelState),
		steps: result.steps.map(sanitizeCyberBrickProvisioningStep).filter(step => step !== null),
		...(result.device ? { device: sanitizeCyberBrickPairedDevice(result.device) } : {}),
		nextUploadMode: 'usb' as const,
	};
}

// VSCode API 引用（可在測試中注入）
let vscodeApi: typeof vscode = vscode;

/**
 * 設置 VSCode API 引用（僅用於測試）
 * @param api VSCode API 實例
 */
export function _setVSCodeApi(api: typeof vscode): void {
	vscodeApi = api;
}

/**
 * 重置為生產環境預設值（僅用於測試）
 */
export function _reset(): void {
	vscodeApi = vscode;
}

/**
 * 上傳請求介面（擴展支援 Arduino）
 */
interface UploadRequestMessage {
	code: string;
	board: string;
	port?: string;
	lib_deps?: string[];
	build_flags?: string[];
	lib_ldf_mode?: string;
}

/**
 * WebView 訊息處理器類別
 * 負責處理 WebView 與擴充功能間的訊息傳遞
 */
export class WebViewMessageHandler {
	private fileService: FileService;
	private settingsManager: SettingsManager;
	private serialMonitorService: SerialMonitorService | null = null;
	private arduinoMonitorService: ArduinoMonitorService | null = null;
	private txtConnectionService: TxtConnectionService | null = null;
	private txtUploader: TxtUploader | null = null;
	private txtTestService: TxtTestService | null = null;
	private txtVirtualControlRuntimeService: TxtVirtualControlRuntimeService | null = null;
	private txtVirtualControlsDocument: TxtVirtualControlsDocument = createEmptyTxtVirtualControlsDocument();
	private txtVirtualControlSession: VirtualControlRuntimeSession | null = null;
	private txtVirtualControlPressedStates: Record<string, boolean> = {};
	private txtExecutionOperationSeq = 0;
	private cyberBrickUploadSettingsService: CyberBrickUploadSettingsService | null = null;
	private cyberBrickOtaProvisioningService: CyberBrickOtaProvisioningService | null = null;
	private boardUsbPortService: BoardUsbPortService | null = null;
	private esp32OtaController: Esp32OtaMessageController | null = null;
	private cyberBrickOtaUploader: CyberBrickOtaUploader | null = null;
	private activeTxtExecutionOperationId: string | null = null;
	private stoppingTxtExecutionOperationIds = new Set<string>();
	private activeBlocklyDialogRequestIds = new Set<string>();
	private pendingInitialWorkspaceLoad?: { requestId: string; sourceBytes: Buffer; recoveryAttempted: boolean };
	private pendingBoardConfigRequests = new Map<
		string,
		{
			resolve: (config: string) => void;
			reject: (error: Error) => void;
			timeout: ReturnType<typeof setTimeout>;
		}
	>();
	private readonly unpinnedPlatformWarnings = new Set<string>();
	/** True from requestUpload until its result; editor code writes wait meanwhile (spec 078). */
	/** 這次開啟編輯器後取得的雲端範例清單，再次打開範例瀏覽器時先用它 */
	private cloudSampleIndex?: SampleIndex;
	private uploadInProgress = false;
	/** The latest updateCode received during an upload, written when the upload ends. */
	private deferredCodeUpdate: any;
	/** Every editor code write runs after the previous one, so an upload can wait for them. */
	private codeWriteTail: Promise<void> = Promise.resolve();
	/** 積木設計器函式庫搜尋的 HTTP 讀取；測試時替換 */
	blockPackLibraryFetch: FetchJson = defaultFetchJson;

	/**
	 * 建立 WebView 訊息處理器
	 * @param context 擴充功能上下文
	 * @param panel WebView 面板
	 * @param localeService 多語言服務
	 * @param fileService 檔案服務（可選，用於測試）
	 * @param settingsManager 設定管理器（可選，用於測試）
	 */
	constructor(
		private context: vscode.ExtensionContext,
		private panel: vscode.WebviewPanel,
		private localeService: LocaleService,
		fileService?: FileService,
		settingsManager?: SettingsManager,
		cyberBrickUploadSettingsService?: CyberBrickUploadSettingsService,
		cyberBrickOtaProvisioningService?: CyberBrickOtaProvisioningService,
		cyberBrickOtaUploader?: CyberBrickOtaUploader,
		private readonly coreEnvironmentManager?: CoreEnvironmentManager
	) {
		this.cyberBrickUploadSettingsService = cyberBrickUploadSettingsService ?? null;
		this.cyberBrickOtaProvisioningService = cyberBrickOtaProvisioningService ?? null;
		this.cyberBrickOtaUploader = cyberBrickOtaUploader ?? null;

		if (fileService && settingsManager) {
			// 測試環境：使用注入的 services
			this.fileService = fileService;
			this.settingsManager = settingsManager;
		} else {
			// 生產環境：創建 services
			const workspaceFolders = vscodeApi.workspace.workspaceFolders;
			if (!workspaceFolders) {
				throw new Error('No workspace folder open');
			}

			const workspaceRoot = workspaceFolders[0].uri.fsPath;
			this.fileService = new FileService(workspaceRoot);
			this.settingsManager = new SettingsManager(workspaceRoot);
			this.cyberBrickUploadSettingsService = new CyberBrickUploadSettingsService(this.context, workspaceFolders[0].uri);
			const micropythonUploader = this.createMicropythonUploader(workspaceRoot);
			this.cyberBrickOtaProvisioningService = new CyberBrickOtaProvisioningService(
				this.cyberBrickUploadSettingsService,
				micropythonUploader
			);
			this.cyberBrickOtaUploader = this.createCyberBrickOtaUploader(this.cyberBrickUploadSettingsService);

			// 初始化 Serial Monitor 服務
			this.serialMonitorService = new SerialMonitorService(workspaceRoot, this.coreEnvironmentManager);
			this.serialMonitorService.onStopped(reason => {
				this.panel.webview.postMessage({
					command: 'monitorStopped',
					reason,
				});
			});

			// 初始化 Arduino Monitor 服務
			this.arduinoMonitorService = new ArduinoMonitorService(workspaceRoot, {
				coreEnvironmentManager: this.coreEnvironmentManager,
			});
			this.arduinoMonitorService.onStopped(reason => {
				if (reason === 'process_failed') {
					this.panel.webview.postMessage({
						command: 'monitorError',
						error: { code: 'CONNECTION_FAILED', message: 'PlatformIO device monitor exited with an error.' },
					});
					return;
				}
				this.panel.webview.postMessage({
					command: 'monitorStopped',
					reason,
				});
			});

			// 初始化 TXT Controller 連線服務
			this.txtConnectionService = new TxtConnectionService(this.context);
			this.txtUploader = new TxtUploader(this.txtConnectionService);
			this.txtTestService = new TxtTestService(this.txtConnectionService, this.context.extensionUri);
			this.txtVirtualControlRuntimeService = createTxtVirtualControlRuntimeService(
				this.txtConnectionService,
				this.context.extensionUri
			);
		}

		if (!this.cyberBrickUploadSettingsService && this.context?.secrets && vscodeApi.workspace.workspaceFolders?.[0]) {
			this.cyberBrickUploadSettingsService = new CyberBrickUploadSettingsService(
				this.context,
				vscodeApi.workspace.workspaceFolders[0].uri
			);
		}
		if (this.cyberBrickUploadSettingsService && !this.cyberBrickOtaProvisioningService && vscodeApi.workspace.workspaceFolders?.[0]) {
			this.cyberBrickOtaProvisioningService = new CyberBrickOtaProvisioningService(
				this.cyberBrickUploadSettingsService,
				this.createMicropythonUploader(vscodeApi.workspace.workspaceFolders[0].uri.fsPath)
			);
		}
		if (this.cyberBrickUploadSettingsService && !this.cyberBrickOtaUploader) {
			this.cyberBrickOtaUploader = this.createCyberBrickOtaUploader(this.cyberBrickUploadSettingsService);
		}
	}

	private createMicropythonUploader(workspaceRoot: string): MicropythonUploader {
		return new MicropythonUploader(workspaceRoot, undefined, undefined, this.coreEnvironmentManager);
	}

	private createArduinoUploader(workspaceRoot: string): ArduinoUploader {
		const uploader = this.createPlainArduinoUploader(workspaceRoot);
		uploader.setEsp32OtaHooks(this.getEsp32OtaController(workspaceRoot)?.buildHooks() ?? null);
		return uploader;
	}

	/** ESP32 Wi-Fi upload (spec 086); null in tests that build the handler without secrets or storage. */
	private getEsp32OtaController(workspaceRoot: string): Esp32OtaMessageController | null {
		if (this.esp32OtaController) {return this.esp32OtaController;}
		const workspaceUri = vscodeApi.workspace.workspaceFolders?.[0]?.uri;
		if (!this.context?.secrets || !this.context.workspaceState || !this.context.globalStorageUri || !this.context.extensionUri || !workspaceUri) {
			return null;
		}
		this.esp32OtaController = new Esp32OtaMessageController({
			workspaceRoot,
			workspaceUriText: workspaceUri.toString(),
			workspaceState: this.context.workspaceState,
			secrets: this.context.secrets,
			// The VSIX leaves out resources/; webpack copies this folder into dist/.
			resourceRoot: vscodeApi.Uri.joinPath(this.context.extensionUri, 'dist', 'esp32-ota').fsPath,
			workRoot: vscodeApi.Uri.joinPath(this.context.globalStorageUri, 'esp32-ota').fsPath,
			post: message => {
				void this.panel.webview.postMessage(message);
			},
			createArduinoUploader: () => this.createArduinoUploader(workspaceRoot),
			usbBoardPresent: async () => {
				if (!this.boardUsbPortService) {
					const micropython = this.createMicropythonUploader(workspaceRoot);
					this.boardUsbPortService = new BoardUsbPortService(() => micropython.listSerialPorts('all', { strict: true }));
				}
				const list = await this.boardUsbPortService.list();
				// Detection failed: stay on USB, the safe default before this feature.
				return !list.available || list.ports.length > 0;
			},
		});
		return this.esp32OtaController;
	}

	private createPlainArduinoUploader(workspaceRoot: string): ArduinoUploader {
		return new ArduinoUploader(
			workspaceRoot,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			this.coreEnvironmentManager,
			undefined,
			packages => this.showUnpinnedPlatformWarning(workspaceRoot, packages)
		);
	}

	private async showUnpinnedPlatformWarning(workspaceRoot: string, packages: readonly string[]): Promise<void> {
		const workspaceKey = createHash('sha256').update(path.resolve(workspaceRoot)).digest('hex');
		const stateKey = `managedRuntime.unpinnedPlatformWarning.${workspaceKey}`;
		if (this.unpinnedPlatformWarnings.has(workspaceKey) || this.context.workspaceState?.get<boolean>(stateKey)) {return;}
		this.unpinnedPlatformWarnings.add(workspaceKey);
		await this.context.workspaceState?.update(stateKey, true);
		const message = await this.localeService.getLocalizedMessage(
			'PLATFORMIO_UNPINNED_PLATFORM_WARNING',
			'This existing project uses an unpinned PlatformIO platform ({0}). It was not changed. Pin the platform version before a reproducible release.',
			packages.join(', ')
		);
		await vscodeApi.window.showWarningMessage(message);
	}

	/**
	 * 處理從 WebView 接收到的訊息
	 * @param message WebView 傳送的訊息
	 */
	async handleMessage(message: any): Promise<void> {
		try {
			switch (message.command) {
			case 'provideFeedback':
					if (isPlainRecord(message) && hasOnlyKeys(message, ['command'])) {
						await vscodeApi.commands.executeCommand('singular-blockly.provideFeedback');
					} else {
						log('Rejected malformed provideFeedback message', 'warn');
				}
				break;
			case 'toolbarActionsStateChanged':
				if (
					isPlainRecord(message)
					&& hasOnlyKeys(message, ['command', 'expanded'])
					&& typeof message.expanded === 'boolean'
				) {
					await this.context.workspaceState?.update(TOOLBAR_ACTIONS_EXPANDED_WORKSPACE_STATE_KEY, message.expanded);
				} else {
					log('Rejected malformed toolbarActionsStateChanged message', 'warn');
				}
				break;
			case 'log':
					this.handleLogMessage(message);
					break;
				case 'updateCode':
					await this.handleUpdateCode(message);
					break;
				case 'updateBoard':
					await this.handleUpdateBoard(message);
					break;
				case 'saveWorkspace':
					await this.handleSaveWorkspace(message);
					break;
				case 'requestInitialState':
					await this.handleRequestInitialState();
					break;
				case 'workspaceInitialLoadResult':
					if (isWorkspaceInitialLoadResultMessage(message)) {
						await this.handleWorkspaceInitialLoadResult(message);
					}
					break;
				case 'blocklyDialogPrompt':
					await this.handleBlocklyDialogPrompt(message);
					break;
				case 'blocklyDialogConfirm':
					await this.handleBlocklyDialogConfirm(message);
					break;
				case 'updateTheme':
					await this.handleUpdateTheme(message);
					break;
				case 'updateLanguage':
					await this.handleUpdateLanguage(message);
					break;
				case 'createBackup':
					await this.handleCreateBackup(message);
					break;
				case 'getBackupList':
					await this.handleGetBackupList();
					break;
				case 'deleteBackup':
					await this.handleDeleteBackup(message);
					break;
				case 'deleteBackups':
					await this.handleDeleteBackups(message);
					break;
				case 'restoreBackup':
					await this.handleRestoreBackup(message);
					break;
				case 'previewBackup':
					await this.handlePreviewBackup(message);
					break;
				case 'showToast':
					this.handleShowToast(message);
					break;
				case 'getAutoBackupSettings':
					await this.handleGetAutoBackupSettings();
					break;
				case 'updateAutoBackupSettings':
					await this.handleUpdateAutoBackupSettings(message);
					break;
				case 'renameBackup':
					await this.handleRenameBackup(message);
					break;
				case 'getBackupStates':
					await this.handleGetBackupStates(message);
					break;
				case 'boardConfigResult':
					this.handleBoardConfigResult(message);
					break;
				// CyberBrick MicroPython 上傳功能
				case 'requestUpload':
					await this.handleRequestUpload(message);
					break;
				case 'requestPortList':
					await this.handleRequestPortList(message);
					break;
				case 'cyberbrickUploadSettingsLoad':
					await this.handleCyberBrickUploadSettingsLoad(message);
					break;
				case 'cyberbrickUploadSettingsSave':
					await this.handleCyberBrickUploadSettingsSave(message);
					break;
				case 'cyberbrickUsbPortsRequest':
					await this.handleCyberBrickUsbPortsRequest(message);
					break;
				case 'boardUsbPortsRequest':
					await this.handleBoardUsbPortsRequest(message);
					break;
				case 'esp32OtaStateRequest':
				case 'esp32OtaProvisionRequest':
				case 'esp32OtaClearRequest':
				case 'esp32OtaScanRequest':
				case 'esp32OtaReleaseRequest':
				case 'esp32OtaWifiCheckRequest':
				case 'esp32OtaSelectRequest':
				case 'esp32OtaRenameRequest':
				case 'esp32OtaForgetRequest': {
					const root = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
					const controller = root ? this.getEsp32OtaController(root) : null;
					if (controller) {await controller.handle(message);}
					break;
				}
				case 'cyberbrickWifiScanRequest':
					await this.handleCyberBrickWifiScanRequest(message);
					break;
				case 'cyberbrickOtaProvisionRequest':
					await this.handleCyberBrickOtaProvisionRequest(message);
					break;
				case 'cyberbrickOtaReadinessRequest':
					await this.handleCyberBrickOtaReadinessRequest(message);
					break;
				case 'cyberbrickOtaUploadRequest':
					await this.handleCyberBrickOtaUploadRequest(message);
					break;
				case 'cyberbrickOtaCleanupRequest':
					await this.handleCyberBrickOtaCleanupRequest(message);
					break;
				case 'cyberbrickPairedDeviceDeleteRequest':
					await this.handleCyberBrickPairedDeviceDeleteRequest(message);
					break;
				case 'cyberbrickUsbWifiReadRequest':
					await this.handleCyberBrickUsbWifiReadRequest(message);
					break;
				case 'cyberbrickWifiStatusCheckRequest':
					await this.handleCyberBrickWifiStatusCheckRequest(message);
					break;
				// Serial Monitor 功能
				case 'startMonitor':
					await this.handleStartMonitor(message);
					break;
				case 'stopMonitor':
					await this.handleStopMonitor();
					break;
				case 'deletePlatformioIni':
					await this.handleDeletePlatformioIni();
					break;
				// T010: 範例瀏覽器
				case 'openSampleBrowserRequest':
					await this.handleOpenSampleBrowser();
					break;
				// T012: 載入選定範例
				case 'loadSelectedSampleRequest':
					await this.handleLoadSelectedSample(message);
					break;
				// TXT Controller 連線功能
				case 'txtSaveConfig':
					await this.handleTxtSaveConfig(message);
					break;
				case 'txtLoadConfig':
					await this.handleTxtLoadConfig();
					break;
				case 'txtTestConnection':
					await this.handleTxtTestConnection(message);
					break;
				// TXT Controller 上傳功能
				case 'txtUpload':
					await this.handleTxtUpload(message);
					break;
				case 'txtVirtualControlStateChanged':
					await this.handleTxtVirtualControlStateChanged(message);
					break;
				case 'txtStopExecution':
					await this.handleTxtStopExecution(message);
					break;
				// TXT Controller Test Panel (dialog)
				case 'txtTestDialogOpen':
					await this.handleTxtTestDialogOpen();
					break;
				case 'txtTestDialogClose':
					await this.handleTxtTestDialogClose();
					break;
				case 'txtTestPollIo':
					await this.handleTxtTestPollIo();
					break;
				case 'txtTestSetMotor':
					await this.txtTestService?.setMotor(message.motor as number, message.speed as number);
					break;
				case 'txtTestSetOutput':
					await this.txtTestService?.setOutput(message.output as number, message.level as number);
					break;
				case 'txtTestStopAll':
					await this.txtTestService?.stopAll();
					break;
				case 'txtTestSetSensorConfig':
					try {
						await this.txtTestService?.configureSensors(message.sensorTypes as string[]);
					} catch (sensorErr) {
						// 感測器設定失敗：記錄錯誤但不中斷 polling，讓使用者知道設定未生效
						log(`configureSensors failed: ${sensorErr}`, 'warn');
						this.panel.webview.postMessage({
							command: 'txtTestSensorConfigFailed',
							error: String(sensorErr),
						});
					}
					break;
				case 'importBlockPack':
					await this.handleImportBlockPack(message);
					break;
				case 'exportBlockPack':
					await this.handleExportBlockPack(message);
					break;
				case 'searchBlockPackLibraries':
					await this.handleSearchBlockPackLibraries(message);
					break;
				case 'getBlockPackLibraryHeaders':
					await this.handleGetBlockPackLibraryHeaders(message);
					break;
				default:
					log(`Unhandled message command: ${message.command}`, 'warn');
					break;
			}
		} catch (error) {
			log(`Error handling message: ${message.command}`, 'error', error);
			const errorMsg = await this.localeService.getLocalizedMessage(
				'ERROR_PROCESSING_MESSAGE',
				'Error processing message: {0}',
				String(error)
			);
			this.showErrorMessage(errorMsg);
		}
	}

	async stopTxtExecutionFromExtension(): Promise<void> {
		if (!this.txtUploader) {
			log('TxtUploader not initialized', 'warn');
			throw new Error('TxtUploader not initialized');
		}

		await this.handleTxtStopExecution({ operationId: this.activeTxtExecutionOperationId });
	}

	async installTxtRuntimeFromExtension(): Promise<void> {
		if (!this.txtTestService) {
			log('TxtTestService not initialized', 'warn');
			throw new Error('TxtTestService not initialized');
		}

		await this.txtTestService.installRuntime();
	}

	/**
	 * 匯入積木包：選檔與驗證在 Extension Host 完成，WebView 收到結果後顯示預覽
	 */
	private async handleImportBlockPack(message: unknown): Promise<void> {
		const requestId = isPlainRecord(message) ? message.requestId : undefined;
		const installed = isPlainRecord(message) ? parseInstalledSummaries(message.installed) : null;
		if (typeof requestId !== 'string' || !BLOCKLY_DIALOG_REQUEST_ID_PATTERN.test(requestId) || !installed) {
			log('Rejected malformed importBlockPack message', 'warn');
			return;
		}
		if (!isBlockPacksEnabled(vscodeApi.workspace.getConfiguration(BLOCK_PACKS_SETTING_SECTION))) {
			log('Rejected importBlockPack because block packs are disabled', 'warn');
			await this.panel.webview.postMessage({ command: 'blockPackRejected', requestId, cancelled: true });
			return;
		}
		const service = new BlockPackService({
			pickFile: async () => {
				const title = await this.localeService.getLocalizedMessage('BLOCK_PACK_SELECT_FILE', 'Select a block pack');
				const filterName = await this.localeService.getLocalizedMessage('BLOCK_PACK_FILE_FILTER', 'Block pack');
				const uris = await vscodeApi.window.showOpenDialog({
					canSelectFiles: true,
					canSelectFolders: false,
					canSelectMany: false,
					title,
					filters: { [filterName]: ['json'] },
				});
				return uris?.[0]?.fsPath;
			},
			readFile: readBlockPackFile,
			isWorkspaceTrusted: () => vscodeApi.workspace.isTrusted !== false,
			confirmLibDeps: async (_pack, libDeps) => {
				const prompt = await this.localeService.getLocalizedMessage(
					'BLOCK_PACK_LIBDEPS_CONFIRM',
					'This block pack downloads these PlatformIO libraries when you build: {0}. Only import block packs you trust. Continue?',
					libDeps.join(', ')
				);
				const continueLabel = await this.localeService.getLocalizedMessage('BLOCK_PACK_CONTINUE', 'Continue');
				const selection = await vscodeApi.window.showWarningMessage(prompt, { modal: true }, continueLabel);
				return selection === continueLabel;
			},
		});
		const outcome = await service.importPack(installed);
		if (outcome.kind === 'ready') {
			await this.panel.webview.postMessage({
				command: 'blockPackReady',
				requestId,
				pack: outcome.pack,
				sourceName: outcome.sourceName,
				change: outcome.change,
				previousVersion: outcome.previousVersion,
				removedBlocks: outcome.removedBlocks,
			});
			return;
		}
		await this.panel.webview.postMessage({
			command: 'blockPackRejected',
			requestId,
			...(outcome.kind === 'cancelled'
				? { cancelled: true }
				: { errors: outcome.errors, sourceName: outcome.sourceName }),
		});
	}

	/**
	 * 匯出積木設計器的分類：驗證後以存檔對話框寫成積木包檔
	 */
	private async handleExportBlockPack(message: unknown): Promise<void> {
		if (
			!isPlainRecord(message) ||
			!hasOnlyKeys(message, ['command', 'requestId', 'pack']) ||
			typeof message.requestId !== 'string' ||
			!BLOCKLY_DIALOG_REQUEST_ID_PATTERN.test(message.requestId)
		) {
			log('Rejected malformed exportBlockPack message', 'warn');
			return;
		}
		const requestId = message.requestId;
		if (!isBlockPacksEnabled(vscodeApi.workspace.getConfiguration(BLOCK_PACKS_SETTING_SECTION))) {
			await this.panel.webview.postMessage({ command: 'blockPackExported', requestId, cancelled: true });
			return;
		}
		const outcome = await exportBlockPack(message.pack, {
			pickSaveFile: async defaultName => {
				const title = await this.localeService.getLocalizedMessage('BLOCK_PACK_EXPORT_TITLE', 'Export block pack');
				const filterName = await this.localeService.getLocalizedMessage('BLOCK_PACK_FILE_FILTER', 'Block pack');
				const folder = vscodeApi.workspace.workspaceFolders?.[0]?.uri;
				const uri = await vscodeApi.window.showSaveDialog({
					title,
					filters: { [filterName]: ['json'] },
					...(folder ? { defaultUri: vscodeApi.Uri.joinPath(folder, defaultName) } : {}),
				});
				return uri?.fsPath;
			},
			writeFile: writeBlockPackFile,
		});
		await this.panel.webview.postMessage({
			command: 'blockPackExported',
			requestId,
			...(outcome.kind === 'saved'
				? { fileName: outcome.fileName }
				: outcome.kind === 'rejected'
					? { errors: outcome.errors }
					: { cancelled: true }),
		});
	}

	/**
	 * 積木設計器搜尋 PlatformIO 函式庫；只在實驗設定開啟時連線
	 */
	private async handleSearchBlockPackLibraries(message: unknown): Promise<void> {
		if (
			!isPlainRecord(message) ||
			!hasOnlyKeys(message, ['command', 'requestId', 'query']) ||
			typeof message.requestId !== 'string' ||
			!BLOCKLY_DIALOG_REQUEST_ID_PATTERN.test(message.requestId) ||
			!isValidLibraryQuery(message.query)
		) {
			log('Rejected malformed searchBlockPackLibraries message', 'warn');
			return;
		}
		if (!isBlockPacksEnabled(vscodeApi.workspace.getConfiguration(BLOCK_PACKS_SETTING_SECTION))) {
			await this.panel.webview.postMessage({ command: 'blockPackLibraryResults', requestId: message.requestId, items: [], failed: true });
			return;
		}
		try {
			const items = await searchBlockPackLibraries(message.query, this.blockPackLibraryFetch);
			await this.panel.webview.postMessage({ command: 'blockPackLibraryResults', requestId: message.requestId, items });
		} catch (error) {
			log('Block pack library search failed', 'warn', { error: String(error) });
			await this.panel.webview.postMessage({ command: 'blockPackLibraryResults', requestId: message.requestId, items: [], failed: true });
		}
	}

	/**
	 * 取得函式庫的標頭檔，讓設計器自動填入 #include
	 */
	private async handleGetBlockPackLibraryHeaders(message: unknown): Promise<void> {
		if (
			!isPlainRecord(message) ||
			!hasOnlyKeys(message, ['command', 'requestId', 'owner', 'name']) ||
			typeof message.requestId !== 'string' ||
			!BLOCKLY_DIALOG_REQUEST_ID_PATTERN.test(message.requestId) ||
			!isValidLibraryName(message.owner, message.name)
		) {
			log('Rejected malformed getBlockPackLibraryHeaders message', 'warn');
			return;
		}
		let headers: string[] = [];
		if (isBlockPacksEnabled(vscodeApi.workspace.getConfiguration(BLOCK_PACKS_SETTING_SECTION))) {
			try {
				headers = await getBlockPackLibraryHeaders(message.owner as string, message.name as string, this.blockPackLibraryFetch);
			} catch (error) {
				log('Block pack library headers request failed', 'warn', { error: String(error) });
			}
		}
		await this.panel.webview.postMessage({ command: 'blockPackLibraryHeaders', requestId: message.requestId, headers });
	}

	/**
	 * 處理日誌訊息
	 * @param message 日誌訊息物件
	 */
	private handleLogMessage(message: any): void {
		handleWebViewLog(message.source || 'blocklyEdit', message.level || 'info', message.message, ...(message.args || []));
	}

	/**
	 * 顯示 WebView 傳入的提示訊息
	 * @param message Toast 訊息物件
	 */
	private handleShowToast(message: any): void {
		const toastMessage = typeof message?.message === 'string' ? message.message.trim() : '';
		if (!toastMessage) {
			return;
		}

		switch (message?.type) {
			case 'error':
				vscodeApi.window.showErrorMessage(toastMessage);
				break;
			case 'warning':
				vscodeApi.window.showWarningMessage(toastMessage);
				break;
			default:
				vscodeApi.window.showInformationMessage(toastMessage);
				break;
		}
	}

	/**
	 * 從 WebView 取得開發板設定內容
	 * @param board 開發板代號
	 * @returns platformio.ini 內容
	 */
	private async getBoardConfig(board: string): Promise<string> {
		return new Promise((resolve, reject) => {
			const messageId = `boardConfig_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
			const timeout = setTimeout(() => {
				this.pendingBoardConfigRequests.delete(messageId);
				reject(new Error('Board config request timeout'));
			}, BOARD_CONFIG_REQUEST_TIMEOUT_MS);

			this.pendingBoardConfigRequests.set(messageId, { resolve, reject, timeout });
			this.panel.webview.postMessage({
				command: 'getBoardConfig',
				board: board,
				messageId: messageId,
			});
		});
	}

	/**
	 * 處理 WebView 回傳的開發板設定
	 * @param message 回傳訊息
	 */
	private handleBoardConfigResult(message: any): void {
		const messageId = message?.messageId;
		if (!messageId) {
			log('Board config response missing messageId', 'warn');
			return;
		}

		const pending = this.pendingBoardConfigRequests.get(messageId);
		if (!pending) {
			log(`No pending board config request for messageId: ${messageId}`, 'warn');
			return;
		}

		clearTimeout(pending.timeout);
		this.pendingBoardConfigRequests.delete(messageId);
		pending.resolve(typeof message.config === 'string' ? message.config : '');
	}

	/**
	 * 處理更新程式碼訊息
	 * @param message 更新程式碼訊息物件
	 */
	private async handleUpdateCode(message: any): Promise<void> {
		// 上傳期間不改 src/ 與 platformio.ini：先留著最新一份，上傳結束再寫（spec 078）
		if (this.uploadInProgress) {
			this.deferredCodeUpdate = message;
			log('[blockly] 上傳中，程式碼更新延到上傳結束後寫入', 'info');
			return;
		}
		const write = this.codeWriteTail.then(() => this.writeCodeUpdate(message));
		this.codeWriteTail = write.catch(() => undefined);
		await write;
	}

	private async writeCodeUpdate(message: any): Promise<void> {
		try {
			const workspaceFolders = vscodeApi.workspace.workspaceFolders;
			if (!workspaceFolders) {
				const errorMsg = await this.localeService.getLocalizedMessage('VSCODE_PLEASE_OPEN_PROJECT');
				const openFolderBtn = await this.localeService.getLocalizedMessage('VSCODE_OPEN_FOLDER');

				vscodeApi.window.showErrorMessage(errorMsg, openFolderBtn).then(selection => {
					if (selection === openFolderBtn) {
						vscodeApi.commands.executeCommand('workbench.action.files.openFolder');
					}
				});
				return;
			}

			// 確保 src 目錄存在
			await this.fileService.createDirectory('src');

			// 根據語言類型決定檔案名稱
			const isMicroPython = message.language === 'micropython';
			const isTxt = message.language === 'txt';
			const mOutputValidation = message.mOutputValidation;
			if (isTxt && mOutputValidation && mOutputValidation.canExport === false) {
				log('TXT M output validation blocked code output update', 'warn', { mOutputValidation });
				return;
			}
			let fileName: string;
			if (isMicroPython) {
				fileName = 'src/rc_main.py';
			} else if (isTxt) {
				fileName = 'src/main.py';
			} else {
				fileName = 'src/main.cpp';
			}

			// 寫入程式碼
			await this.fileService.writeFile(fileName, message.code);
			log(`[blockly] 已寫入程式碼到 ${fileName}`, 'info');

			// MicroPython / TXT 模式不需要處理 PlatformIO 設定
			if (isMicroPython || isTxt) {
				return;
			}

			// Arduino 模式：處理函式庫依賴
			const libDeps = message.lib_deps && Array.isArray(message.lib_deps) ? message.lib_deps : [];
			const buildFlags = message.build_flags && Array.isArray(message.build_flags) ? message.build_flags : [];
			const libLdfMode = message.lib_ldf_mode || null;

			log(`收到函式庫依賴列表: ${libDeps.length > 0 ? libDeps.join(', ') : '(無依賴)'}`, 'info');
			if (buildFlags.length > 0) {
				log(`收到編譯標誌: ${buildFlags.join(', ')}`, 'info');
			}
			if (libLdfMode) {
				log(`收到庫連結模式: ${libLdfMode}`, 'info');
			}

			// 訊息沒有帶函式庫清單時不能當成「都不需要」，否則會把積木要用的函式庫移除（spec 089）
			if (!Array.isArray(message.lib_deps)) {
				log('程式碼更新沒有帶函式庫清單，不同步 platformio.ini', 'warn');
				return;
			}
			await this.settingsManager.syncPlatformIOSettings(libDeps, buildFlags, libLdfMode);
		} catch (error) {
			const errText = (error as Error).message;
			const errorMsg = await this.localeService.getLocalizedMessage(
				'VSCODE_FAILED_SAVE_FILE',
				`Failed to save file: ${errText}`,
				errText
			);

			vscodeApi.window.showErrorMessage(errorMsg);
			log(errorMsg, 'error', error);
		}
	}

	/**
	 * 處理更新板子配置訊息
	 * @param message 更新板子訊息物件
	 */
	private async handleUpdateBoard(message: any): Promise<void> {
		try {
			const workspaceFolders = vscodeApi.workspace.workspaceFolders;
			if (!workspaceFolders) {
				const errorMsg = await this.localeService.getLocalizedMessage('VSCODE_PLEASE_OPEN_PROJECT');
				const openFolderBtn = await this.localeService.getLocalizedMessage('VSCODE_OPEN_FOLDER');

				vscodeApi.window.showErrorMessage(errorMsg, openFolderBtn).then(selection => {
					if (selection === openFolderBtn) {
						vscodeApi.commands.executeCommand('workbench.action.files.openFolder');
					}
				});
				return;
			}
			const workspaceRoot = workspaceFolders[0].uri.fsPath;
			const platformioIni = 'platformio.ini';

			// CyberBrick、TXT 和 none 都不需要 platformio.ini
			const isNonArduinoBoard = message.board === 'cyberbrick' || message.board === 'txt';

			if (message.board === 'none' || isNonArduinoBoard) {
				// 刪除 platformio.ini（如果存在）
				if (this.fileService.fileExists(platformioIni)) {
					await this.fileService.deleteFile(platformioIni);
					log(`[blockly] 已刪除 platformio.ini (board: ${message.board})`, 'info');
				}
			} else {
				const boardConfig = await this.getBoardConfig(message.board);
				// 檢查是否收到了額外的 platformio.ini 設定
				const libDeps = message.lib_deps && Array.isArray(message.lib_deps) ? message.lib_deps : [];
				const buildFlags = message.build_flags && Array.isArray(message.build_flags) ? message.build_flags : [];
				const libLdfMode = message.lib_ldf_mode || null;

				log(`更新開發板時的函式庫依賴列表: ${libDeps.length > 0 ? libDeps.join(', ') : '(無依賴)'}`, 'info');

				// 只換板子的設定，使用者自己寫的留著（spec 089）；和程式碼更新排隊，避免同時讀寫同一個檔案
				let isFirstTime = false;
				let boardChanged = false;
				const update = this.codeWriteTail.then(async () => {
					isFirstTime = !this.fileService.fileExists(platformioIni);
					if (isFirstTime) {
						await this.fileService.writeFile(platformioIni, boardConfig);
						boardChanged = true;
					} else {
						// readFile() 讀取失敗會回傳空字串，會被當成空檔案而覆寫；readBuffer() 會丟出錯誤
						const existing = (await this.fileService.readBuffer(platformioIni)).toString('utf8');
						const result = applyBoardConfig(existing, boardConfig);
						boardChanged = result.boardChanged;
						if (result.content !== existing) {
							await this.fileService.writeFile(platformioIni, result.content);
						}
					}
					// 開啟編輯器時的訊息沒有帶函式庫清單，不能當成「都不需要」
					if (Array.isArray(message.lib_deps)) {
						await this.settingsManager.syncPlatformIOSettings(libDeps, buildFlags, libLdfMode);
					}
				});
				this.codeWriteTail = update.catch(() => undefined);
				await update;
				log(`platformio.ini 板子設定: ${boardChanged ? '已更新' : '未變更'}`, 'info', { board: message.board });

				// 只有在首次建立或真的換板子時才顯示訊息
				if (boardChanged) {
					// 使用 setTimeout 延遲訊息顯示，避免干擾面板顯示
					setTimeout(async () => {
						const boardUpdatedMsg = await this.localeService.getLocalizedMessage(
							'VSCODE_BOARD_UPDATED',
							'Board configuration updated to: {0}',
							message.board
						);
						const reloadMsg = isFirstTime ? await this.localeService.getLocalizedMessage('VSCODE_RELOAD_REQUIRED') : '';
						const reloadBtn = await this.localeService.getLocalizedMessage('VSCODE_RELOAD');

						vscodeApi.window
							.showInformationMessage(boardUpdatedMsg + reloadMsg, ...(isFirstTime ? [reloadBtn] : []))
							.then(selection => {
								if (selection === reloadBtn) {
									vscodeApi.commands.executeCommand('workbench.action.reloadWindow');
								}
							});
					}, UI_MESSAGE_DELAY_MS); // 確保 Blockly 編輯器保持在前景
				}
				setTimeout(() => this.panel.reveal(vscode.ViewColumn.One, true), UI_REVEAL_DELAY_MS);
			}
		} catch (error) {
			const errorMsg = await this.localeService.getLocalizedMessage(
				'VSCODE_FAILED_UPDATE_INI',
				'Failed to update platformio.ini: {0}',
				(error as Error).message
			);

			vscodeApi.window.showErrorMessage(errorMsg);
			log(errorMsg, 'error', error);
		}
	}

	/**
	 * 處理儲存工作區訊息
	 * @param message 儲存工作區訊息物件
	 */
	private async handleSaveWorkspace(message: any): Promise<void> {
		try {
			const board = message.board || 'none';
			const txtVirtualControls = this.getNormalizedTxtVirtualControlsDocument(board, message.txtVirtualControls);

			// 空狀態驗證 - 防止意外覆寫有效資料
			if (!message.forceSave && !this.hasSaveDataContent(message.state, txtVirtualControls)) {
				log('Rejected empty workspace save request', 'warn');
				return;
			}

			const blocklyDir = 'blockly';
			const mainJsonPath = path.join(blocklyDir, 'main.json');

			// 建立 blockly 目錄
			await this.fileService.createDirectory(blocklyDir);

			// 驗證並清理資料
			const cleanState = message.state ? JSON.parse(JSON.stringify(message.state)) : {};
			const saveData = {
				workspace: cleanState,
				board,
				...(board === 'txt' ? { txtVirtualControls } : {}),
			};
			this.txtVirtualControlsDocument = board === 'txt' ? txtVirtualControls : createEmptyTxtVirtualControlsDocument();

			// 驗證 JSON 是否可序列化
			JSON.parse(JSON.stringify(saveData));

			// The live Blockly runtime produced this document, so commit main and .bak together.
			const workspaceRoot = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
			const candidateService = workspaceRoot ? getWorkspaceCandidateService(workspaceRoot) : undefined;
			if (candidateService) {
				await candidateService.recordValidDocument(saveData);
			} else {
				const contents = `${JSON.stringify(saveData, null, 2)}\n`;
				await this.fileService.writeFileAtomic(mainJsonPath, contents);
				try {
					await this.fileService.writeFileAtomic(`${mainJsonPath}.bak`, contents);
				} catch {
					log('Workspace backup update failed after a valid editor save', 'warn');
				}
			}
		} catch (error) {
			log('Failed to save workspace state:', 'error', error);
			const errText = (error as Error).message;
			const errorMsg = await this.localeService.getLocalizedMessage(
				'VSCODE_UNABLE_SAVE_WORKSPACE',
				`Unable to save workspace state: ${errText}`,
				errText
			);

			vscodeApi.window.showErrorMessage(errorMsg);
		}
	}

	/**
	 * 判斷 workspace 狀態是否為空
	 * @param state Blockly 序列化狀態
	 * @returns true 表示狀態為空，應拒絕儲存
	 */
	private isEmptyWorkspaceState(state: any): boolean {
		// 狀態不存在
		if (!state) {
			return true;
		}

		// blocks 屬性不存在
		if (!state.blocks) {
			return true;
		}

		// blocks.blocks 陣列不存在
		if (!state.blocks.blocks) {
			return true;
		}

		// 方塊陣列為空
		if (state.blocks.blocks.length === 0) {
			return true;
		}

		return false;
	}

	private hasSaveDataContent(state: any, txtVirtualControls?: TxtVirtualControlsDocument): boolean {
		return !this.isEmptyWorkspaceState(state) || Boolean(txtVirtualControls && txtVirtualControls.controls.length > 0);
	}

	private getNormalizedTxtVirtualControlsDocument(board: string, value: unknown): TxtVirtualControlsDocument {
		if (board !== 'txt') {
			return createEmptyTxtVirtualControlsDocument();
		}

		return normalizeTxtVirtualControlsForSave(value);
	}

	private normalizeTxtExecutionOperationId(value: unknown): string | undefined {
		if (typeof value !== 'string') {
			return undefined;
		}
		const operationId = value.trim();
		return operationId || undefined;
	}

	private createTxtExecutionOperationId(): string {
		this.txtExecutionOperationSeq += 1;
		return `txt-${Date.now()}-${this.txtExecutionOperationSeq}`;
	}

	private beginTxtExecutionOperation(incomingOperationId: unknown): string {
		const operationId = this.normalizeTxtExecutionOperationId(incomingOperationId) ?? this.createTxtExecutionOperationId();
		this.activeTxtExecutionOperationId = operationId;
		this.stoppingTxtExecutionOperationIds.delete(operationId);
		return operationId;
	}

	private isActiveTxtExecutionOperation(operationId: string): boolean {
		return this.activeTxtExecutionOperationId === operationId;
	}

	private isStoppingTxtExecutionOperation(operationId: string): boolean {
		return this.stoppingTxtExecutionOperationIds.has(operationId);
	}

	private completeTxtExecutionOperation(operationId: string): boolean {
		if (!this.isActiveTxtExecutionOperation(operationId)) {
			return false;
		}
		this.activeTxtExecutionOperationId = null;
		this.stoppingTxtExecutionOperationIds.delete(operationId);
		return true;
	}

	private postTxtVirtualControlsExecutionState(mode: 'editing' | 'running', sessionId?: string, operationId?: string): void {
		this.panel.webview.postMessage({
			command: 'txtVirtualControlsExecutionStateChanged',
			mode,
			...(operationId ? { operationId } : {}),
			...(sessionId ? { sessionId } : {}),
		});
	}

	private async cleanupTxtVirtualControlSession(options?: { notifyWebview?: boolean; operationId?: string }): Promise<boolean> {
		if (options?.operationId && this.activeTxtExecutionOperationId && !this.isActiveTxtExecutionOperation(options.operationId)) {
			log('Skipping stale TXT virtual control session cleanup', 'info', {
				operationId: options.operationId,
				activeOperationId: this.activeTxtExecutionOperationId,
			});
			return false;
		}

		const hadSession = Boolean(this.txtVirtualControlSession);
		this.txtVirtualControlSession = null;
		this.txtVirtualControlPressedStates = {};

		if (hadSession && this.txtVirtualControlRuntimeService) {
			await this.txtVirtualControlRuntimeService.clearSession();
		}

		if (options?.notifyWebview) {
			this.postTxtVirtualControlsExecutionState('editing', undefined, options.operationId);
		}

		return true;
	}

	private async prepareTxtVirtualControlSession(
		document: TxtVirtualControlsDocument,
		options?: { requiresRuntime?: boolean }
	): Promise<void> {
		this.txtVirtualControlsDocument = document;
		await this.cleanupTxtVirtualControlSession();

		if (document.controls.length === 0 || options?.requiresRuntime === false) {
			return;
		}

		if (!this.txtVirtualControlRuntimeService) {
			throw new Error('TXT virtual control runtime service not initialized');
		}

		this.txtVirtualControlPressedStates = Object.fromEntries(document.controls.map(control => [control.stableId, false]));
		this.txtVirtualControlSession = await this.txtVirtualControlRuntimeService.createSession(document);
		await this.txtVirtualControlRuntimeService.syncSnapshot(
			this.txtVirtualControlSession.sessionId,
			document,
			this.txtVirtualControlPressedStates
		);
	}

	private buildTxtVirtualControlPreflight(message: any, document: TxtVirtualControlsDocument): TxtVirtualControlPreflight {
		const incomingInvalidReferences = Array.isArray(message?.virtualControlPreflight?.invalidReferences)
			? (message.virtualControlPreflight.invalidReferences as InvalidVirtualControlReference[])
			: [];
		const invalidReferences = new Map<string, InvalidVirtualControlReference>();
		for (const reference of incomingInvalidReferences) {
			if (!reference || typeof reference.stableId !== 'string' || !reference.stableId.trim()) {
				continue;
			}
			const blockId = typeof reference.blockId === 'string' ? reference.blockId : '';
			invalidReferences.set(`${blockId}::${reference.stableId}`, {
				blockId,
				stableId: reference.stableId,
				lastKnownDisplayName:
					typeof reference.lastKnownDisplayName === 'string' ? reference.lastKnownDisplayName : undefined,
				reason: 'missing-control',
			});
		}

		const availableControlIds = new Set(document.controls.map(control => control.stableId));
		for (const stableId of TxtVirtualControlRuntimeService.extractReferencedStableIds(message?.code ?? '')) {
			if (!availableControlIds.has(stableId)) {
				invalidReferences.set(`::${stableId}`, {
					blockId: '',
					stableId,
					lastKnownDisplayName: incomingInvalidReferences.find(reference => reference?.stableId === stableId)?.lastKnownDisplayName,
					reason: 'missing-control',
				});
			}
		}

		const resolvedInvalidReferences = [...invalidReferences.values()];
		return {
			valid: message?.virtualControlPreflight?.valid !== false && resolvedInvalidReferences.length === 0,
			invalidReferences: resolvedInvalidReferences,
		};
	}

	/**
	 * 覆寫前備份 main.json 到 main.json.bak
	 * @param mainJsonPath main.json 的路徑
	 */
	private async createBackupBeforeSave(mainJsonPath: string): Promise<void> {
		try {
			// 檔案不存在，跳過備份（新專案首次儲存）
			if (!this.fileService.fileExists(mainJsonPath)) {
				return;
			}

			// 讀取現有檔案內容，檢查是否為空
			const existingData = await this.fileService.readJsonFile<any>(mainJsonPath, null);
			if (!existingData || !this.hasSaveDataContent(existingData.workspace, this.getNormalizedTxtVirtualControlsDocument(existingData.board, existingData.txtVirtualControls))) {
				return; // 現有檔案為空，跳過備份
			}

			// 建立備份
			const bakPath = mainJsonPath + '.bak';
			await this.fileService.copyFile(mainJsonPath, bakPath);
			log('Created backup: main.json.bak', 'debug');
		} catch (error) {
			// 備份失敗不阻止儲存
			log('Failed to create backup', 'warn', error);
		}
	}

	private async handleBlocklyDialogPrompt(message: unknown): Promise<void> {
		const request = parseBlocklyDialogPromptRequest(message);
		if (!request) {
			log('Rejected malformed Blockly prompt request', 'warn');
			return;
		}
		if (this.activeBlocklyDialogRequestIds.has(request.requestId)) {
			log('Ignored duplicate Blockly prompt request', 'warn', { requestId: request.requestId });
			return;
		}

		this.activeBlocklyDialogRequestIds.add(request.requestId);
		try {
			const isCyberBrick = request.board === 'cyberbrick';
			const isMicroPython = getBoardLanguage(request.board) === 'micropython';
			const emptyError = await this.localeService.getLocalizedMessage(
				'VSCODE_VARIABLE_NAME_EMPTY',
				'Variable name cannot be empty'
			);
			const invalidError = isMicroPython
				? await this.localeService.getLocalizedMessage(
						'VSCODE_VARIABLE_NAME_INVALID_MICROPYTHON',
						'Variable name can only contain Chinese characters, letters, numbers, and underscores, and cannot start with a number'
					)
				: await this.localeService.getLocalizedMessage(
						'VSCODE_VARIABLE_NAME_INVALID',
						'Variable name can only contain letters, numbers, and underscores, and cannot start with a number'
					);
			const variableNamePattern = isMicroPython
				? /^[A-Za-z_\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff][A-Za-z0-9_\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]*$/
				: /^[A-Za-z_][A-Za-z0-9_]*$/;
			const cyberBrickValidationMessages = new Map<CyberBrickNameValidationCode, string>();
			if (isCyberBrick) {
				await Promise.all(
					(Object.keys(CYBERBRICK_NAME_MESSAGE_KEYS) as CyberBrickNameValidationCode[])
						.filter(code => code !== 'valid')
						.map(async code => {
							cyberBrickValidationMessages.set(
								code,
								await this.localeService.getLocalizedMessage(
									CYBERBRICK_NAME_MESSAGE_KEYS[code],
									CYBERBRICK_NAME_FALLBACK_MESSAGES[code]
								)
							);
						})
				);
			}

			const value = await vscodeApi.window.showInputBox({
				prompt: request.message,
				value: request.defaultValue,
				ignoreFocusOut: true,
				validateInput: (candidate: string) => {
					if (candidate.length > BLOCKLY_DIALOG_VALUE_MAX_LENGTH) {
						return invalidError;
					}
					if (isCyberBrick) {
						const result = validateCyberBrickName({ name: candidate, kind: 'variable' });
						if (result.severity === 'valid') {
							return null;
						}
						return {
							message:
								cyberBrickValidationMessages.get(result.code) || CYBERBRICK_NAME_FALLBACK_MESSAGES[result.code],
							severity:
								result.severity === 'warning'
									? vscodeApi.InputBoxValidationSeverity.Warning
									: vscodeApi.InputBoxValidationSeverity.Error,
						};
					}
					const trimmed = candidate.trim();
					if (!trimmed) {
						return emptyError;
					}
					return variableNamePattern.test(trimmed) ? null : invalidError;
				},
			});

			await this.panel.webview.postMessage({
				command: 'blocklyDialogPromptResult',
				requestId: request.requestId,
				value: value === undefined ? null : value.trim(),
			});
		} catch (error) {
			log('Failed to handle Blockly prompt dialog', 'error', error);
			await this.panel.webview.postMessage({
				command: 'blocklyDialogPromptResult',
				requestId: request.requestId,
				value: null,
			});
		} finally {
			this.activeBlocklyDialogRequestIds.delete(request.requestId);
		}
	}

	private async handleBlocklyDialogConfirm(message: unknown): Promise<void> {
		const request = parseBlocklyDialogConfirmRequest(message);
		if (!request) {
			log('Rejected malformed Blockly confirm request', 'warn');
			return;
		}
		if (this.activeBlocklyDialogRequestIds.has(request.requestId)) {
			log('Ignored duplicate Blockly confirm request', 'warn', { requestId: request.requestId });
			return;
		}

		this.activeBlocklyDialogRequestIds.add(request.requestId);
		try {
			const okLabel = await this.localeService.getLocalizedMessage('VSCODE_OK', 'OK');
			const cancelLabel = await this.localeService.getLocalizedMessage('VSCODE_CANCEL', 'Cancel');
			const selection = await vscodeApi.window.showWarningMessage(request.message, { modal: true }, okLabel, cancelLabel);
			await this.panel.webview.postMessage({
				command: 'blocklyDialogConfirmResult',
				requestId: request.requestId,
				confirmed: selection === okLabel,
			});
		} catch (error) {
			log('Failed to handle Blockly confirm dialog', 'error', error);
			await this.panel.webview.postMessage({
				command: 'blocklyDialogConfirmResult',
				requestId: request.requestId,
				confirmed: false,
			});
		} finally {
			this.activeBlocklyDialogRequestIds.delete(request.requestId);
		}
	}

	/**
	 * 處理更新主題訊息
	 * @param message 更新主題訊息物件
	 */
	private async handleUpdateTheme(message: any): Promise<void> {
		try {
			await this.settingsManager.updateTheme(message.theme || 'light');
		} catch (error) {
			log('Failed to save theme preference:', 'error', error);
		}
	}

	/**
	 * 處理語言偏好更新訊息
	 * @param message 語言更新訊息物件
	 */
	private async handleUpdateLanguage(message: any): Promise<void> {
		const requestedLanguage = typeof message.language === 'string' ? message.language : 'auto';
		let languagePreference = requestedLanguage;

		try {
			await this.settingsManager.updateLanguage(languagePreference);
		} catch (error) {
			log(`Invalid language code received: ${requestedLanguage}, fallback to auto`, 'warn', error);
			languagePreference = 'auto';
			try {
				await this.settingsManager.updateLanguage(languagePreference);
			} catch (updateError) {
				log('Failed to update language preference:', 'error', updateError);
			}
		}

		const resolvedLanguage = this.settingsManager.resolveLanguage(languagePreference);

		this.panel.webview.postMessage({
			command: 'languageUpdated',
			languagePreference: languagePreference,
			resolvedLanguage: resolvedLanguage,
		});
	}

	/**
	 * 處理請求初始狀態訊息
	 */
	private async handleRequestInitialState(recoveryAttempted = false): Promise<void> {
		// 頁面（重新）載入中：外部修改先延後，初次載入完成後才交給編輯器驗證
		this.getPrimaryCandidateService()?.markChannelsLoading();
		try {
			const mainJsonPath = path.join('blockly', 'main.json');
			let saveData: WorkspaceDocument = {
				workspace: {},
				board: 'none',
				txtVirtualControls: createEmptyTxtVirtualControlsDocument(),
			};
			let sourceBytes: Buffer | undefined;

			await this.migrateThemeFromMainJson(mainJsonPath);

			let theme = 'light';
			try {
				theme = await this.settingsManager.getTheme();
			} catch (error) {
				log('Failed to read theme setting, using default', 'warn', error);
			}

			// 還沒有 main.json 就是新專案，編輯器會放一個主程式積木；檔案存在但讀不到時不算。
			const newProject = !this.fileService.fileExists(mainJsonPath);
			if (!newProject) {
				try {
					sourceBytes = await this.fileService.readBuffer(mainJsonPath);
					const existingData = JSON.parse(sourceBytes.toString('utf8')) as unknown;
					if (!isWorkspaceDocument(existingData)) {throw new Error('Invalid workspace state format');}
					const normalizedExistingData = normalizeWorkspaceDocumentBoard(existingData);
					const board = normalizedExistingData.board || 'none';
					saveData = {
						...normalizedExistingData,
						board,
						workspace: normalizedExistingData.workspace,
						...(board === 'txt'
							? { txtVirtualControls: this.getNormalizedTxtVirtualControlsDocument(board, normalizedExistingData.txtVirtualControls) }
							: {}),
					};
				} catch (parseError) {
					log('JSON parsing error:', 'error', parseError);
					this.pendingInitialWorkspaceLoad = undefined;
					sourceBytes = undefined;
					const workspaceRoot = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
					const candidateService = workspaceRoot ? getWorkspaceCandidateService(workspaceRoot) : undefined;
					if (candidateService) {
						await candidateService.processCandidate();
						if (this.fileService.fileExists(mainJsonPath)) {
							try {
								sourceBytes = await this.fileService.readBuffer(mainJsonPath);
								const recovered = JSON.parse(sourceBytes.toString('utf8')) as unknown;
								if (isWorkspaceDocument(recovered)) {saveData = normalizeWorkspaceDocumentBoard(recovered);}
								else {sourceBytes = undefined;}
							} catch {
								sourceBytes = undefined;
							}
						}
					}
				}
			}

			this.txtVirtualControlsDocument =
				saveData.board === 'txt'
					? this.getNormalizedTxtVirtualControlsDocument(saveData.board, saveData.txtVirtualControls)
					: createEmptyTxtVirtualControlsDocument();

			// 如果是 MicroPython 專案，提前刪除 platformio.ini 避免 PlatformIO 擴充功能鎖定檔案
			if (saveData.board === 'cyberbrick') {
				log('[blockly] 偵測到 CyberBrick 專案，提前刪除 platformio.ini', 'info');
				await this.deletePlatformioIniIfExists();
			}

			let languagePreference = 'auto';
			try {
				languagePreference = await this.settingsManager.getLanguage();
			} catch (error) {
				log('Failed to read language preference, fallback to auto', 'warn', error);
			}

			const resolvedLanguage = this.settingsManager.resolveLanguage(languagePreference);

			const initialLoadRequestId = sourceBytes ? randomUUID() : undefined;
			this.pendingInitialWorkspaceLoad = initialLoadRequestId && sourceBytes
				? { requestId: initialLoadRequestId, sourceBytes: Buffer.from(sourceBytes), recoveryAttempted }
				: undefined;
			this.panel.webview.postMessage({
				command: 'init',
				...(initialLoadRequestId ? { initialLoadRequestId, document: saveData } : {}),
				theme: theme,
				board: saveData.board || 'none',
				workspace: saveData.workspace || {},
				txtVirtualControls: this.txtVirtualControlsDocument,
				languagePreference: languagePreference,
				resolvedLanguage: resolvedLanguage,
				toolbarActionsExpanded:
					this.context.workspaceState?.get<boolean>(TOOLBAR_ACTIONS_EXPANDED_WORKSPACE_STATE_KEY) ?? false,
				...(newProject ? { newProject: true } : {}),
			});
			// 沒有要等的初次載入結果（新專案或讀不到的檔案）：編輯器已能處理驗證請求
			if (!this.pendingInitialWorkspaceLoad) {this.getPrimaryCandidateService()?.markChannelsReady();}

			// 發送自動備份設定
			try {
				const interval = await this.settingsManager.getAutoBackupInterval();
				this.panel.webview.postMessage({
					command: 'autoBackupSettingsResponse',
					interval: interval,
					enabled: await this.settingsManager.getAutoBackupEnabled(),
				});
			} catch (error) {
				log('Failed to get auto backup settings:', 'error', error);
			}
		} catch (error) {
			log('Failed to read workspace state:', 'error', error);
		}
	}

	private async handleWorkspaceInitialLoadResult(message: WorkspaceInitialLoadResultMessage): Promise<void> {
		const pending = this.pendingInitialWorkspaceLoad;
		if (!pending || message.requestId !== pending.requestId) {return;}
		this.pendingInitialWorkspaceLoad = undefined;

		const workspaceRoot = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
		const candidateService = workspaceRoot ? getWorkspaceCandidateService(workspaceRoot) : undefined;
		if (!candidateService) {return;}
		if (!message.success || !isWorkspaceDocument(message.normalizedDocument)) {
			const issue = isWorkspaceValidationIssue(message.issue) ? message.issue : { code: 'ROUND_TRIP_FAILED' as const };
			try {
				const rejected = await candidateService.rejectInitialCandidate(
					pending.sourceBytes,
					issue,
					!pending.recoveryAttempted
				);
				// 只有換回備份後才重新載入（完成時會標記就緒）；檔案沒變時再載入也會失敗，會無限重複
				if (rejected && !pending.recoveryAttempted && await this.hasMainJsonChanged(pending.sourceBytes)) {
					await this.handleRequestInitialState(true);
					return;
				}
			} catch (error) {
				log('Failed to reject initial workspace candidate', 'warn', error);
			}
			candidateService.markChannelsReady();
			return;
		}
		try {
			await candidateService.seedInitialValidDocument(
				message.normalizedDocument,
				pending.sourceBytes,
				message.mainBlockStateRepaired === true
			);
		} catch (error) {
			log('Failed to seed initial workspace recovery state', 'warn', error);
		}
		// 初次載入已完成：開啟編輯器之前或載入期間的外部修改，現在才交給編輯器驗證
		candidateService.markChannelsReady();
	}

	private async hasMainJsonChanged(previousBytes: Buffer): Promise<boolean> {
		const mainJsonPath = path.join('blockly', 'main.json');
		if (!this.fileService.fileExists(mainJsonPath)) {return true;}
		return !(await this.fileService.readBuffer(mainJsonPath)).equals(previousBytes);
	}

	private getPrimaryCandidateService() {
		const workspaceRoot = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
		return workspaceRoot ? getWorkspaceCandidateService(workspaceRoot) : undefined;
	}

	/**
	 * 刪除 platformio.ini（如果存在）
	 * 用於 MicroPython 專案避免與 PlatformIO 衝突
	 */
	private async deletePlatformioIniIfExists(): Promise<void> {
		try {
			if (this.fileService.fileExists('platformio.ini')) {
				await this.fileService.deleteFile('platformio.ini');
				log('[blockly] 已刪除 platformio.ini', 'info');
			} else {
				log('[blockly] platformio.ini 不存在，跳過刪除', 'debug');
			}
		} catch (error) {
			log('[blockly] 刪除 platformio.ini 失敗', 'error', error);
		}
	}

	/**
	 * 從舊版 main.json 遷移 theme 到 settings.json
	 * @param mainJsonPath main.json 檔案路徑
	 */
	private async migrateThemeFromMainJson(mainJsonPath: string): Promise<void> {
		try {
			if (!this.fileService.fileExists(mainJsonPath)) {
				return;
			}

			const saveData = await this.fileService.readJsonFile<any>(mainJsonPath, null);
			if (!saveData || typeof saveData !== 'object' || saveData.theme === undefined) {
				return;
			}

			const storedTheme = saveData.theme;
			const themeSentinel = '__unset__';
			const currentTheme = await this.settingsManager.readSetting<string>('singular-blockly.theme', themeSentinel);

			if (currentTheme === themeSentinel && (storedTheme === 'light' || storedTheme === 'dark')) {
				await this.settingsManager.updateTheme(storedTheme);
				log(`Migrated theme from main.json to settings: ${storedTheme}`, 'info');
			}

			// Do not rewrite main.json while opening an existing project. A startup
			// rewrite is indistinguishable from an external candidate to the watcher.
			// The legacy field is omitted naturally on the next editor save.
		} catch (error) {
			log('Failed to migrate theme from main.json:', 'warn', error);
		}
	}

	/**
	 * WebView 傳來的備份名稱要在 Extension Host 重新驗證，避免路徑穿越到 blockly/backup 以外
	 * @returns 名稱不安全且已回報錯誤時為 true
	 */
	private async rejectUnsafeBackupName(name: unknown, responseCommand?: string): Promise<boolean> {
		if (isSafeBackupName(name)) {
			return false;
		}
		log('Rejected unsafe backup name from WebView', 'warn');
		const errorMsg = await this.localeService.getLocalizedMessage(
			'BACKUP_ERROR_NAME_INVALID',
			'The backup name contains invalid characters. Avoid \\ / : * ? " < > |'
		);
		if (responseCommand) {
			this.panel.webview.postMessage({ command: responseCommand, success: false, error: errorMsg });
		} else {
			this.showErrorMessage(errorMsg);
		}
		return true;
	}

	/**
	 * 建立備份檔案
	 * @param message 建立備份訊息物件
	 */
	private async handleCreateBackup(message: any): Promise<void> {
		const backupDir = path.join('blockly', 'backup');
		const mainJsonPath = path.join('blockly', 'main.json');
		const backupName = message?.name;

		if (!backupName) {
			const errorMsg = await this.localeService.getLocalizedMessage('BACKUP_ERROR_NAME_NOT_SPECIFIED', 'Backup name not specified');
			this.panel.webview.postMessage({
				command: 'backupCreated',
				name: backupName,
				success: false,
				error: errorMsg,
			});
			return;
		}

		if (await this.rejectUnsafeBackupName(backupName, 'backupCreated')) {
			return;
		}

		try {
			await this.fileService.createDirectory(backupDir);
			const backupPath = path.join(backupDir, `${backupName}.json`);

			if (message?.state) {
				const board = message.board || 'none';
				const saveData = {
					workspace: message.state,
					board,
					...(board === 'txt'
						? { txtVirtualControls: this.getNormalizedTxtVirtualControlsDocument(board, message.txtVirtualControls) }
						: {}),
				};
				await this.fileService.writeJsonFile(backupPath, saveData);
			} else {
				if (!this.fileService.fileExists(mainJsonPath)) {
					const errorMsg = await this.localeService.getLocalizedMessage(
						'BACKUP_ERROR_MAIN_NOT_FOUND',
						'main.json does not exist'
					);
					this.panel.webview.postMessage({
						command: 'backupCreated',
						name: backupName,
						success: false,
						error: errorMsg,
					});
					return;
				}
				await this.fileService.copyFile(mainJsonPath, backupPath);
			}

			this.panel.webview.postMessage({
				command: 'backupCreated',
				name: backupName,
				success: true,
				isQuickBackup: Boolean(message?.isQuickBackup),
			});
		} catch (error) {
			const rawErrorMessage = error instanceof Error ? error.message : String(error);
			let errorMsg = await this.localeService.getLocalizedMessage(
				'BACKUP_ERROR_CREATE_FAILED',
				'Failed to create backup: {0}',
				rawErrorMessage
			);
			if (errorMsg.includes('{0}')) {
				errorMsg = errorMsg.replace('{0}', rawErrorMessage);
			} else if (!errorMsg.includes(rawErrorMessage)) {
				errorMsg = `${errorMsg} ${rawErrorMessage}`;
			}
			this.panel.webview.postMessage({
				command: 'backupCreated',
				name: backupName,
				success: false,
				error: errorMsg,
			});
		}
	}

	/**
	 * 取得備份清單
	 */
	private async handleGetBackupList(): Promise<void> {
		const backupDir = path.join('blockly', 'backup');

		try {
			await this.fileService.createDirectory(backupDir);
			const files = await this.fileService.listFiles(backupDir);
			const jsonFiles = files.filter(file => file.endsWith('.json'));

			const backups = await Promise.all(
				jsonFiles.map(async file => {
					const backupPath = path.join(backupDir, file);
					const name = file.replace(/\.json$/, '');
					let date: Date | string | number | null = null;
					let size: number | undefined;

					try {
						const data = await this.fileService.readJsonFile<any>(backupPath, null);
						if (data && data.date) {
							date = data.date;
						}
					} catch (error) {
						log('Failed to read backup metadata:', 'warn', error);
					}

					try {
						const stats = await this.fileService.getFileStats(backupPath);
						// 取代同名備份後要顯示取代的時間，所以先用修改時間；建立時間只當備援。
						const fileDate = stats?.mtime ?? stats?.birthtime;
						if (!date && fileDate) {
							date = fileDate;
						}
						if (stats?.size !== undefined) {
							size = stats.size;
						}
					} catch (error) {
						log('Failed to get backup file stats:', 'warn', error);
					}

					if (!date) {
						date = new Date();
					}

					return {
						name,
						date,
						size,
					};
				})
			);

			backups.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

			this.panel.webview.postMessage({
				command: 'backupListResponse',
				backups,
				...(await this.getBackupManagerFlags()),
			});
		} catch (error) {
			log('Failed to get backup list:', 'error', error);
			this.panel.webview.postMessage({
				command: 'backupListResponse',
				backups: [],
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	/**
	 * 刪除備份
	 * @param message 刪除備份訊息物件
	 */
	private async handleDeleteBackup(message: any): Promise<void> {
		const backupName = message?.name;
		if (!backupName) {
			const errorMsg = await this.localeService.getLocalizedMessage('BACKUP_ERROR_NAME_NOT_SPECIFIED', 'Backup name not specified');
			this.panel.webview.postMessage({
				command: 'backupDeleted',
				name: backupName,
				success: false,
				error: errorMsg,
			});
			return;
		}

		if (await this.rejectUnsafeBackupName(backupName, 'backupDeleted')) {
			return;
		}

		const backupPath = path.join('blockly', 'backup', `${backupName}.json`);
		if (!this.fileService.fileExists(backupPath)) {
			const errorMsg = await this.localeService.getLocalizedMessage(
				'BACKUP_ERROR_NOT_FOUND',
				'Backup "{0}" does not exist',
				backupName
			);
			this.panel.webview.postMessage({
				command: 'backupDeleted',
				name: backupName,
				success: false,
				error: errorMsg,
			});
			return;
		}

		try {
			// 編輯器已在頁面內確認過才會帶 confirmed: true；沒帶的請求不處理，也不再跳 VS Code 通知。
			if (message?.confirmed !== true) {
				this.panel.webview.postMessage({
					command: 'backupDeleted',
					name: backupName,
					success: false,
					cancelled: true,
				});
				return;
			}

			await this.fileService.deleteFile(backupPath);
			this.panel.webview.postMessage({
				command: 'backupDeleted',
				name: backupName,
				success: true,
			});
		} catch (error) {
			const errorMsg = await this.localeService.getLocalizedMessage(
				'BACKUP_ERROR_DELETE_FAILED',
				'Failed to delete backup: {0}',
				error instanceof Error ? error.message : String(error)
			);
			this.panel.webview.postMessage({
				command: 'backupDeleted',
				name: backupName,
				success: false,
				error: errorMsg,
			});
		}
	}

	/**
	 * 一次刪除多個備份（備份清單勾選後「刪除所選」）。編輯器已在頁面內確認過，
	 * 沒帶 confirmed: true 的請求一律不處理；每個名稱都照單筆刪除的規則檢查。
	 * @param message 含 names 陣列的訊息
	 */
	private async handleDeleteBackups(message: any): Promise<void> {
		const names: unknown[] = Array.isArray(message?.names) ? message.names.slice(0, MAX_BULK_BACKUP_DELETE) : [];
		const deleted: string[] = [];
		const failed: { name: string; error: string }[] = [];
		if (message?.confirmed !== true || names.length === 0) {
			this.panel.webview.postMessage({ command: 'backupsDeleted', deleted, failed, success: false });
			return;
		}
		for (const name of names) {
			if (!isSafeBackupName(name)) {
				log('Rejected unsafe backup name from WebView', 'warn');
				failed.push({ name: String(name), error: 'invalid name' });
				continue;
			}
			const backupPath = path.join('blockly', 'backup', `${name}.json`);
			try {
				if (!this.fileService.fileExists(backupPath)) {
					failed.push({ name, error: 'not found' });
					continue;
				}
				await this.fileService.deleteFile(backupPath);
				deleted.push(name);
			} catch (error) {
				failed.push({ name, error: error instanceof Error ? error.message : String(error) });
			}
		}
		log(`Bulk backup delete: ${deleted.length} deleted, ${failed.length} failed`, 'info');
		this.panel.webview.postMessage({ command: 'backupsDeleted', deleted, failed, success: failed.length === 0 });
	}

	/**
	 * 還原備份
	 * @param message 還原備份訊息物件
	 */
	private async handleRestoreBackup(message: any): Promise<void> {
		const backupName = message?.name;
		if (!backupName) {
			const errorMsg = await this.localeService.getLocalizedMessage('BACKUP_ERROR_NAME_NOT_SPECIFIED', 'Backup name not specified');
			this.panel.webview.postMessage({
				command: 'backupRestored',
				name: backupName,
				success: false,
				error: errorMsg,
			});
			return;
		}

		if (await this.rejectUnsafeBackupName(backupName, 'backupRestored')) {
			return;
		}

		const backupPath = path.join('blockly', 'backup', `${backupName}.json`);
		const mainJsonPath = path.join('blockly', 'main.json');

		if (!this.fileService.fileExists(backupPath)) {
			const errorMsg = await this.localeService.getLocalizedMessage(
				'BACKUP_ERROR_NOT_FOUND',
				'Backup "{0}" does not exist',
				backupName
			);
			this.panel.webview.postMessage({
				command: 'backupRestored',
				name: backupName,
				success: false,
				error: errorMsg,
			});
			return;
		}

		try {
			// 編輯器已在頁面內確認過才會帶 confirmed: true；沒帶的請求不處理，也不再跳 VS Code 通知。
			if (message?.confirmed !== true) {
				this.panel.webview.postMessage({
					command: 'backupRestored',
					name: backupName,
					success: false,
					cancelled: true,
				});
				return;
			}

			let autoBackupName: string | undefined;
			if (this.fileService.fileExists(mainJsonPath)) {
				const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/T/, '_').slice(0, 15);
				autoBackupName = `auto_restore_${timestamp}`;
				const autoBackupPath = path.join('blockly', 'backup', `${autoBackupName}.json`);
				await this.fileService.copyFile(mainJsonPath, autoBackupPath);
			}

			await this.fileService.copyFile(backupPath, mainJsonPath);
			const saveData = await this.fileService.readJsonFile<any>(mainJsonPath, null);

			if (saveData) {
				const normalizedTxtVirtualControls = this.getNormalizedTxtVirtualControlsDocument(saveData.board, saveData.txtVirtualControls);
				this.txtVirtualControlsDocument =
					saveData.board === 'txt' ? normalizedTxtVirtualControls : createEmptyTxtVirtualControlsDocument();
				this.panel.webview.postMessage({
					command: 'loadWorkspace',
					state: saveData.workspace || {},
					board: saveData.board,
					txtVirtualControls: normalizedTxtVirtualControls,
				});
			}

			this.panel.webview.postMessage({
				command: 'backupRestored',
				name: backupName,
				success: true,
				autoBackupName,
			});
		} catch (error) {
			const errorMsg = await this.localeService.getLocalizedMessage(
				'BACKUP_ERROR_RESTORE_FAILED',
				'Failed to restore backup: {0}',
				error instanceof Error ? error.message : String(error)
			);
			this.panel.webview.postMessage({
				command: 'backupRestored',
				name: backupName,
				success: false,
				error: errorMsg,
			});
		}
	}

	/**
	 * 預覽備份
	 * @param message 預覽備份訊息物件
	 */
	private async handlePreviewBackup(message: any): Promise<void> {
		const backupName = message?.name;
		if (!backupName) {
			const errorMsg = await this.localeService.getLocalizedMessage('BACKUP_ERROR_NAME_NOT_SPECIFIED', 'Backup name not specified');
			this.showErrorMessage(errorMsg);
			return;
		}

		if (await this.rejectUnsafeBackupName(backupName)) {
			return;
		}

		const backupPath = path.join('blockly', 'backup', `${backupName}.json`);
		if (!this.fileService.fileExists(backupPath)) {
			const errorMsg = await this.localeService.getLocalizedMessage(
				'BACKUP_ERROR_NOT_FOUND',
				'Backup "{0}" does not exist',
				backupName
			);
			this.showErrorMessage(errorMsg);
			return;
		}

		const workspaceFolders = vscodeApi.workspace.workspaceFolders;
		if (!workspaceFolders) {
			const errorMsg = await this.localeService.getLocalizedMessage('VSCODE_PLEASE_OPEN_PROJECT');
			this.showErrorMessage(errorMsg);
			return;
		}

		const workspaceRoot = workspaceFolders[0].uri.fsPath;
		const fullPath = path.join(workspaceRoot, backupPath);
		try {
			await vscodeApi.commands.executeCommand('singular-blockly.previewBackup', fullPath);
		} catch (error) {
			const errorMsg = await this.localeService.getLocalizedMessage(
				'BACKUP_ERROR_PREVIEW_FAILED',
				'Failed to preview backup: {0}',
				error instanceof Error ? error.message : String(error)
			);
			this.showErrorMessage(errorMsg);
		}
	}

	/**
	 * 處理獲取自動備份設定訊息
	 */
	private async handleGetAutoBackupSettings(): Promise<void> {
		try {
			const interval = await this.settingsManager.getAutoBackupInterval();
			this.panel.webview.postMessage({
				command: 'autoBackupSettingsResponse',
				interval: interval,
				enabled: await this.settingsManager.getAutoBackupEnabled(),
			});
		} catch (error) {
			log('獲取自動備份設定失敗:', 'error', error);
		}
	}

	/** 新版備份管理要不要顯示，以及自動備份是否開啟 */
	private async getBackupManagerFlags(): Promise<{ blockDiffEnabled: boolean; autoBackupEnabled: boolean }> {
		let autoBackupEnabled = true;
		try {
			autoBackupEnabled = await this.settingsManager.getAutoBackupEnabled();
		} catch (error) {
			log('Failed to read auto backup enabled setting', 'warn', error);
		}
		return {
			blockDiffEnabled: isBlockDiffEnabled(vscodeApi.workspace.getConfiguration(BLOCK_DIFF_SETTING_SECTION)),
			autoBackupEnabled,
		};
	}

	/**
	 * 重新命名備份（新版備份管理）。不覆蓋同名備份；名稱一律檢查。
	 */
	private async handleRenameBackup(message: any): Promise<void> {
		const name = message?.name;
		const newName = typeof message?.newName === 'string' ? message.newName.trim() : message?.newName;
		const reply = (extra: Record<string, unknown>) =>
			this.panel.webview.postMessage({ command: 'backupRenamed', name, newName, ...extra });
		if (!isBlockDiffEnabled(vscodeApi.workspace.getConfiguration(BLOCK_DIFF_SETTING_SECTION))) {
			log('Ignored renameBackup: block diff is disabled', 'warn');
			return;
		}
		if (!isSafeBackupName(name) || !isSafeBackupName(newName)) {
			log('Rejected unsafe backup name from WebView', 'warn');
			await reply({ success: false, error: 'invalid' });
			return;
		}
		const backupDir = path.join('blockly', 'backup');
		const from = path.join(backupDir, `${name}.json`);
		const to = path.join(backupDir, `${newName}.json`);
		if (!this.fileService.fileExists(from)) {
			await reply({ success: false, error: 'missing' });
			return;
		}
		const sameFile = name.toLowerCase() === newName.toLowerCase();
		if (!sameFile && this.fileService.fileExists(to)) {
			await reply({ success: false, error: 'exists', exists: true });
			return;
		}
		try {
			await this.fileService.renameFile(from, to);
			await reply({ success: true });
		} catch (error) {
			log('Failed to rename backup', 'error', error);
			await reply({ success: false, error: 'failed' });
		}
	}

	/**
	 * 讀多份備份的工作區狀態，讓新版備份管理算出每列和目前差幾塊積木。最多 20 份。
	 */
	private async handleGetBackupStates(message: any): Promise<void> {
		const requestId = typeof message?.requestId === 'string' ? message.requestId : '';
		if (!isBlockDiffEnabled(vscodeApi.workspace.getConfiguration(BLOCK_DIFF_SETTING_SECTION))) {
			log('Ignored getBackupStates: block diff is disabled', 'warn');
			return;
		}
		const names: string[] = Array.isArray(message?.names) ? message.names.filter((n: unknown) => isSafeBackupName(n)).slice(0, 20) : [];
		const states: Record<string, { state: unknown; board?: string } | { error: string }> = {};
		await Promise.all(
			names.map(async name => {
				const rel = path.join('blockly', 'backup', `${name}.json`);
				try {
					const data = this.fileService.fileExists(rel) ? await this.fileService.readJsonFile<any>(rel, null) : null;
					states[name] = data && data.workspace ? { state: data.workspace, board: data.board } : { error: 'missing' };
				} catch (error) {
					log('Failed to read backup state', 'warn', error);
					states[name] = { error: 'unreadable' };
				}
			})
		);
		await this.panel.webview.postMessage({ command: 'backupStatesResponse', requestId, states });
	}

	/**
	 * 處理更新自動備份設定訊息
	 * @param message 更新自動備份設定訊息物件
	 */
	private async handleUpdateAutoBackupSettings(message: any): Promise<void> {
		try {
			const interval = Number(message?.interval);
			if (Number.isFinite(interval) && interval >= 1) {
				await this.settingsManager.updateAutoBackupInterval(interval);
				log(`自動備份間隔已更新為 ${interval} 分鐘`, 'info');
			}
			if (typeof message?.enabled === 'boolean') {
				await this.settingsManager.updateAutoBackupEnabled(message.enabled);
			}
		} catch (error) {
			log('更新自動備份設定失敗:', 'error', error);
			const errorMsg = await this.localeService.getLocalizedMessage(
				'BACKUP_ERROR_UPDATE_SETTINGS_FAILED',
				'Failed to update auto backup settings'
			);
			this.showErrorMessage(errorMsg);
		}
	}

	// ===== 統一上傳功能 - CyberBrick MicroPython & Arduino C++ =====

	private getCyberBrickUploadSettingsService(): CyberBrickUploadSettingsService {
		if (!this.cyberBrickUploadSettingsService) {
			const workspaceFolders = vscodeApi.workspace.workspaceFolders;
			if (!workspaceFolders?.[0] || !this.context?.secrets) {
				throw createCyberBrickUploadError('workspace-missing');
			}
			this.cyberBrickUploadSettingsService = new CyberBrickUploadSettingsService(this.context, workspaceFolders[0].uri);
		}
		return this.cyberBrickUploadSettingsService;
	}

	private getCyberBrickOtaProvisioningService(): CyberBrickOtaProvisioningService {
		if (!this.cyberBrickOtaProvisioningService) {
			const workspaceFolders = vscodeApi.workspace.workspaceFolders;
			if (!workspaceFolders?.[0]) {
				throw createCyberBrickUploadError('workspace-missing');
			}
			this.cyberBrickOtaProvisioningService = new CyberBrickOtaProvisioningService(
				this.getCyberBrickUploadSettingsService(),
				this.createMicropythonUploader(workspaceFolders[0].uri.fsPath)
			);
		}
		return this.cyberBrickOtaProvisioningService;
	}

	/**
	 * 每個建立 OTA 上傳器的地方都要帶 LAN 探索（spec 081）：少了它，換網路後不會用 mDNS 或掃描找回板子，
	 * 只會一直對舊 IP 上傳到逾時。
	 */
	private createCyberBrickOtaUploader(settingsService: CyberBrickUploadSettingsService): CyberBrickOtaUploader {
		return new CyberBrickOtaUploader(settingsService, { lanDiscovery: new CyberBrickOtaLanDiscovery() });
	}

	private getCyberBrickOtaUploader(): CyberBrickOtaUploader {
		if (!this.cyberBrickOtaUploader) {
			this.cyberBrickOtaUploader = this.createCyberBrickOtaUploader(this.getCyberBrickUploadSettingsService());
		}
		return this.cyberBrickOtaUploader;
	}

	/**
	 * USB 上傳讀到的裝置 ID 對得上已配對板子時，更新它記住的 IP（spec 081）。
	 * 不新增配對、不改主要裝置；IP 沒變就不寫設定。這個值不送給 WebView。
	 */
	async rememberObservedCyberBrickNetwork(network: CyberBrickObservedNetwork): Promise<void> {
		let service: CyberBrickUploadSettingsService;
		try {
			service = this.getCyberBrickUploadSettingsService();
		} catch {
			return;
		}
		const settings = await service.loadSettings();
		const paired = settings.pairedDevices.find(device => device.deviceId === network.deviceId.trim());
		if (!paired || paired.lastKnownIp === network.ipAddress) {
			return;
		}
		await service.updateDeviceMetadata(paired.deviceId, { lastKnownIp: network.ipAddress, lastSeenAt: new Date().toISOString() });
		log('[blockly] 已從 USB 更新 CyberBrick 的 Wi-Fi 位址', 'info', { deviceId: paired.deviceId });
	}

	/** USB 讀到已配對板子的 Wi-Fi 狀態時記下來，清單就能顯示板子連在哪個 Wi-Fi（spec 081 T034）。 */
	async rememberObservedCyberBrickWifi(wifi: CyberBrickObservedWifi): Promise<void> {
		let service: CyberBrickUploadSettingsService;
		try {
			service = this.getCyberBrickUploadSettingsService();
		} catch {
			return;
		}
		const settings = await service.loadSettings();
		const paired = settings.pairedDevices.find(device => device.deviceId === wifi.deviceId.trim());
		if (!paired) {
			return;
		}
		await service.rememberDeviceWifiStatus(paired.deviceId, {
			connected: wifi.connected,
			...(wifi.ssid ? { ssid: wifi.ssid } : {}),
			...(wifi.rssi !== undefined ? { rssi: wifi.rssi } : {}),
			...(wifi.ipAddress ? { ipAddress: wifi.ipAddress } : {}),
			...(wifi.knownNetworks ? { knownNetworks: wifi.knownNetworks } : {}),
			source: 'usb',
			seenAt: new Date().toISOString(),
		});
	}

	/**
	 * 設定對話框開著、偵測到 USB 板子時讀一次它連在哪個 Wi-Fi（spec 081 T034）。
	 * 讀取會中斷板上程式並重新啟動板子，所以上傳或序列埠監看進行中時不讀。
	 */
	private async handleCyberBrickUsbWifiReadRequest(message: any): Promise<void> {
		const payload = message?.payload || {};
		const usbPort = typeof payload.usbPort === 'string' ? payload.usbPort.trim() : '';
		if (!usbPort) {
			this.postCyberBrickResponse('cyberbrickUsbWifiReadResult', message, false, undefined, createCyberBrickUploadError('usb-port-missing'));
			return;
		}
		if (this.uploadInProgress || this.serialMonitorService?.isRunning()) {
			this.postCyberBrickResponse('cyberbrickUsbWifiReadResult', message, false, { usbPort, skipped: 'busy' });
			return;
		}
		const workspaceFolders = vscodeApi.workspace.workspaceFolders;
		if (!workspaceFolders?.length) {
			this.postCyberBrickResponse('cyberbrickUsbWifiReadResult', message, false, undefined, createCyberBrickUploadError('invalid-settings'));
			return;
		}
		try {
			const uploader = this.createMicropythonUploader(workspaceFolders[0].uri.fsPath);
			const check = await uploader.readCyberBrickWifiStatus(usbPort);
			if (check.network) {
				await this.rememberObservedCyberBrickNetwork(check.network);
			}
			if (check.wifi) {
				await this.rememberObservedCyberBrickWifi(check.wifi);
			}
			const panelState = await this.getCyberBrickUploadSettingsService().buildPanelState();
			this.postCyberBrickResponse('cyberbrickUsbWifiReadResult', message, true, {
				usbPort,
				...(check.wifi ? { deviceId: check.wifi.deviceId } : {}),
				hasOtaConfig: check.hasOtaConfig,
				panelState: sanitizeCyberBrickProvisioningPanelState(panelState),
			});
		} catch (error) {
			log('[blockly] 用 USB 讀取 CyberBrick Wi-Fi 狀態失敗', 'warn', { message: error instanceof Error ? error.message : String(error) });
			this.postCyberBrickResponse('cyberbrickUsbWifiReadResult', message, false, { usbPort }, classifyCyberBrickUploadError(error));
		}
	}

	/**
	 * USB 拔掉後改用 Wi-Fi 問一次板子的狀態（spec 081 T034）：health 成功時會記下板子目前連的 Wi-Fi，
	 * 回傳更新後的清單。不重新尋找、不上傳，所以不會打擾板子。
	 */
	private async handleCyberBrickWifiStatusCheckRequest(message: any): Promise<void> {
		const payload = message?.payload || {};
		const deviceId = typeof payload.deviceId === 'string' ? payload.deviceId.trim() : '';
		if (!deviceId) {
			this.postCyberBrickResponse('cyberbrickWifiStatusCheckResult', message, false, undefined, createCyberBrickUploadError('device-not-paired'));
			return;
		}
		try {
			// 區網裡 health 通常幾十毫秒就回；1.5 秒沒回就當這次沒找到，由畫面再重試
			const uploader = this.getCyberBrickOtaUploader();
			const readiness = await uploader.checkReadiness(deviceId, { healthTimeoutMs: 1500 });
			let reachable = readiness.ready;
			if (!readiness.ready) {
				const failed = readiness.checks.filter(check => !check.ok).map(check => check.code);
				// 只有逾時時才看連接埠：板子跑程式時 health 會慢，但連得上就是在線、只是在忙
				const busy = failed.length === 1 && failed[0] === 'timeout' && (await uploader.isAgentPortOpen(deviceId, 1500));
				reachable = busy;
				log(busy ? 'CyberBrick answered slowly but its OTA port is open; treating it as online' : 'CyberBrick Wi-Fi status check could not reach the board', 'info', {
					deviceId,
					codes: failed,
				});
			}
			const panelState = await this.getCyberBrickUploadSettingsService().buildPanelState();
			this.postCyberBrickResponse('cyberbrickWifiStatusCheckResult', message, true, {
				deviceId,
				reachable,
				panelState: sanitizeCyberBrickProvisioningPanelState(panelState),
			});
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickWifiStatusCheckResult', message, false, { deviceId, reachable: false }, classifyCyberBrickUploadError(error));
		}
	}

	private async handleCyberBrickUploadSettingsLoad(message: any): Promise<void> {
		try {
			const payload = message?.payload || {};
			if (payload.board && payload.board !== 'cyberbrick') {
				this.postCyberBrickResponse('cyberbrickUploadSettingsLoaded', message, false, undefined, createCyberBrickUploadError('invalid-settings'));
				return;
			}

			const service = this.getCyberBrickUploadSettingsService();
			const panelState = await service.buildPanelState();
			panelState.readiness = await service.buildOtaReadinessStatus();
			this.postCyberBrickResponse('cyberbrickUploadSettingsLoaded', message, true, panelState);
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickUploadSettingsLoaded', message, false, undefined, classifyCyberBrickUploadError(error));
		}
	}

	private async handleCyberBrickUploadSettingsSave(message: any): Promise<void> {
		try {
			const payload = message?.payload || message || {};
			const service = this.getCyberBrickUploadSettingsService();
			const current = await service.loadSettings();
			// 只改名稱時不帶 primaryDeviceId：保留原本的 Wi-Fi 上傳目標，不要因為沒帶就清掉
			const primaryDeviceId = typeof payload.primaryDeviceId === 'string' && payload.primaryDeviceId.trim()
				? payload.primaryDeviceId.trim()
				: current.primaryDeviceId;
			const friendlyNameUpdates = new Map<string, string>();
			if (Array.isArray(payload.pairedDeviceUpdates)) {
				for (const update of payload.pairedDeviceUpdates) {
					if (!update || typeof update !== 'object') {
						continue;
					}
					const deviceId = typeof update.deviceId === 'string' ? update.deviceId.trim() : '';
					// 名稱只存在這台電腦的設定裡（不寫回板子）；空字串代表清除名稱、回到預設「CyberBrick xxxx」
					if (deviceId && typeof update.friendlyName === 'string') {
						friendlyNameUpdates.set(deviceId, normalizeCyberBrickFriendlyName(update.friendlyName, deviceId));
					}
				}
			}

			const pairedDevices: PairedCyberBrickDevice[] = current.pairedDevices.map(device => ({
				...device,
				...(friendlyNameUpdates.has(device.deviceId) ? { friendlyName: friendlyNameUpdates.get(device.deviceId)! } : {}),
			}));

			await service.saveSettings({
				primaryDeviceId,
				pairedDevices,
			});
			const panelState = await service.buildPanelState();
			panelState.readiness = await service.buildOtaReadinessStatus();
			this.postCyberBrickResponse('cyberbrickUploadSettingsSaved', message, true, panelState);
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickUploadSettingsSaved', message, false, undefined, classifyCyberBrickUploadError(error));
		}
	}

	private async handleCyberBrickUsbPortsRequest(message: any): Promise<void> {
		try {
			const service = this.getCyberBrickOtaProvisioningService();
			const result = await service.listUsbPorts({ quick: message?.payload?.quick === true });
			this.postCyberBrickResponse('cyberbrickUsbPortsResult', message, true, result);
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickUsbPortsResult', message, false, undefined, classifyCyberBrickUploadError(error));
		}
	}

	/** 工具列的 USB 連線狀態（Arduino、ESP32 等非 CyberBrick 板子）：只列系統的 USB 序列埠，不開啟它們。 */
	private async handleBoardUsbPortsRequest(message: any): Promise<void> {
		const requestId = typeof message?.requestId === 'string' ? message.requestId : '';
		const workspaceFolders = vscodeApi.workspace.workspaceFolders;
		if (!workspaceFolders?.length) {
			this.panel.webview.postMessage({
				command: 'boardUsbPortsResult',
				requestId,
				success: true,
				payload: { ports: [], available: false, checkedAt: new Date().toISOString() },
			});
			return;
		}
		if (!this.boardUsbPortService) {
			const uploader = this.createMicropythonUploader(workspaceFolders[0].uri.fsPath);
			this.boardUsbPortService = new BoardUsbPortService(() => uploader.listSerialPorts('all', { strict: true }));
		}
		const payload = await this.boardUsbPortService.list({ quick: message?.payload?.quick === true });
		this.panel.webview.postMessage({ command: 'boardUsbPortsResult', requestId, success: true, payload });
	}

	private async handleCyberBrickWifiScanRequest(message: any): Promise<void> {
		try {
			const payload = message?.payload || message || {};
			const usbPort = typeof payload.usbPort === 'string' ? payload.usbPort : typeof payload.port === 'string' ? payload.port : '';
			if (!usbPort.trim()) {
				this.postCyberBrickResponse('cyberbrickWifiScanResult', message, false, undefined, createCyberBrickUploadError('usb-port-missing'));
				return;
			}
			this.postCyberBrickResponse('cyberbrickWifiScanProgress', message, true, {
				port: usbPort,
				startedAt: new Date().toISOString(),
				networks: [],
			});
			const session = await this.getCyberBrickOtaProvisioningService().scanWifi(usbPort);
			this.postCyberBrickResponse('cyberbrickWifiScanResult', message, !session.error, session, session.error);
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickWifiScanResult', message, false, undefined, classifyCyberBrickUploadError(error, 'wifi-scan-failed'));
		}
	}

	private async handleCyberBrickOtaProvisionRequest(message: any): Promise<void> {
		const parsedRequest = parseCyberBrickOtaProvisioningRequest(message);
		if (!parsedRequest) {
			this.panel.webview.postMessage({
				command: 'cyberbrickOtaProvisionResult',
				...(typeof message?.requestId === 'string' ? { requestId: message.requestId } : {}),
				success: false,
				error: sanitizeCyberBrickUploadError(createCyberBrickUploadError('invalid-settings')),
			});
			return;
		}
		try {
			const { result, panelState } = await this.getCyberBrickOtaProvisioningService().provision(parsedRequest.payload, step => {
				const sanitizedStep = sanitizeCyberBrickProvisioningStep(step);
				if (sanitizedStep) {
					this.panel.webview.postMessage({
						command: 'cyberbrickOtaProvisionProgress',
						requestId: parsedRequest.requestId,
						success: true,
						payload: sanitizedStep,
					});
				}
			});
			this.panel.webview.postMessage({
				command: 'cyberbrickOtaProvisionResult',
				requestId: parsedRequest.requestId,
				success: result.success,
				payload: sanitizeCyberBrickProvisioningResult(result, panelState),
				...(result.error ? { error: sanitizeCyberBrickUploadError(result.error) } : {}),
			});
		} catch (error) {
			this.panel.webview.postMessage({
				command: 'cyberbrickOtaProvisionResult',
				requestId: parsedRequest.requestId,
				success: false,
				error: sanitizeCyberBrickUploadError(classifyCyberBrickUploadError(error, 'provisioning-failed')),
			});
		}
	}

	private async handleCyberBrickOtaReadinessRequest(message: any): Promise<void> {
		try {
			const payload = message?.payload || message || {};
			const deviceId = typeof payload.deviceId === 'string' ? payload.deviceId : undefined;
			const readiness = await this.getCyberBrickOtaUploader().checkReadiness(deviceId);
			this.postCyberBrickResponse('cyberbrickOtaReadinessResult', message, true, readiness);
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickOtaReadinessResult', message, false, undefined, classifyCyberBrickUploadError(error));
		}
	}

	private async handleCyberBrickOtaUploadRequest(message: any): Promise<void> {
		try {
			const payload = message?.payload || message || {};
			const run = await this.getCyberBrickOtaUploader().upload(payload, progress => {
				this.postCyberBrickResponse('cyberbrickOtaUploadProgress', message, true, progress);
			});
			this.postCyberBrickResponse('cyberbrickOtaUploadResult', message, run.status === 'succeeded', run, run.error);
			await this.pushLatestCyberBrickPanelState();
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickOtaUploadResult', message, false, undefined, classifyCyberBrickUploadError(error, 'ota-upload-failed'));
		}
	}

	private async pushLatestCyberBrickPanelState(): Promise<void> {
		// 上傳完成後（無論成功或失敗）主動推送最新裝置狀態，確保 agentVersion 顯示不過時
		try {
			const service = this.getCyberBrickUploadSettingsService();
			const settings = await service.loadSettings();
			const selectedDeviceId = settings.primaryDeviceId;
			let readiness;
			try {
				readiness = await this.getCyberBrickOtaUploader().checkReadiness(selectedDeviceId);
			} catch (error) {
				log('[blockly] 無法刷新最新 CyberBrick live readiness，改用本地快取', 'warn', error);
				readiness = await service.buildOtaReadinessStatus(selectedDeviceId);
			}
			const panelState = await service.buildPanelState();
			panelState.readiness = readiness;
			this.panel.webview.postMessage({ command: 'cyberbrickUploadSettingsLoaded', success: true, payload: panelState });
		} catch {
			// 非致命錯誤：上傳結果已送出，UI 刷新失敗不影響上傳
		}
	}

	private async handleCyberBrickOtaCleanupRequest(message: any): Promise<void> {
		try {
			const payload = message?.payload || message || {};
			const { result, panelState } = await this.getCyberBrickOtaProvisioningService().removeOtaArtifacts(payload);
			panelState.readiness = await this.getCyberBrickUploadSettingsService().buildOtaReadinessStatus();
			this.postCyberBrickResponse('cyberbrickOtaCleanupResult', message, result.success, { ...result, panelState }, result.error);
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickOtaCleanupResult', message, false, undefined, classifyCyberBrickUploadError(error, 'ota-cleanup-failed'));
		}
	}

	private async handleCyberBrickPairedDeviceDeleteRequest(message: any): Promise<void> {
		try {
			const payload = message?.payload || message || {};
			const deviceId = typeof payload.deviceId === 'string' ? payload.deviceId.trim() : '';
			if (!deviceId) {
				this.postCyberBrickResponse('cyberbrickPairedDeviceDeleteResult', message, false, undefined, createCyberBrickUploadError('device-not-paired'));
				return;
			}
			const service = this.getCyberBrickUploadSettingsService();
			await service.deletePairedDevice(deviceId);
			const panelState = await service.buildPanelState();
			panelState.readiness = await service.buildOtaReadinessStatus();
			this.postCyberBrickResponse('cyberbrickPairedDeviceDeleteResult', message, true, panelState);
		} catch (error) {
			this.postCyberBrickResponse('cyberbrickPairedDeviceDeleteResult', message, false, undefined, classifyCyberBrickUploadError(error));
		}
	}

	private postCyberBrickResponse(command: string, originalMessage: any, success: boolean, payload?: unknown, error?: unknown): void {
		this.panel.webview.postMessage({
			command,
			requestId: originalMessage?.requestId,
			success,
			...(payload !== undefined ? { payload } : {}),
			...(error ? { error } : {}),
		});
	}

	/**
	 * 處理上傳請求
	 * 根據板子類型路由到對應的上傳服務
	 * @param message 上傳請求訊息
	 */
	private async handleRequestUpload(message: UploadRequestMessage): Promise<void> {
		// 上傳期間 src/ 保持不變：先等已開始的寫入完成，之後的更新延到結束再寫（spec 078）
		this.uploadInProgress = true;
		try {
			await this.codeWriteTail;
			await this.runRequestedUpload(message);
		} finally {
			this.uploadInProgress = false;
			const deferred = this.deferredCodeUpdate;
			this.deferredCodeUpdate = undefined;
			if (deferred) {
				await this.handleUpdateCode(deferred);
			}
		}
	}

	private async runRequestedUpload(message: UploadRequestMessage): Promise<void> {
		log('[blockly] 收到上傳請求', 'info', { board: message.board, hasPort: !!message.port });

		const workspaceFolders = vscodeApi.workspace.workspaceFolders;
		if (!workspaceFolders) {
			this.sendUploadResult({
				success: false,
				timestamp: new Date().toISOString(),
				port: message.port || 'unknown',
				duration: 0,
				error: {
					stage: 'preparing',
					message: 'No workspace folder open',
				},
			});
			return;
		}

		const workspaceRoot = workspaceFolders[0].uri.fsPath;
		const boardLanguage = getBoardLanguage(message.board);

		// 上傳前關閉 Monitor（釋放連線資源）
		if (this.serialMonitorService?.isRunning()) {
			await this.serialMonitorService.stopForUpload();
		}
		if (this.arduinoMonitorService?.isRunning()) {
			await this.arduinoMonitorService.stopForUpload();
		}
		// 根據板子語言類型路由到對應的上傳服務
		if (boardLanguage === 'micropython') {
			// MicroPython 上傳流程（CyberBrick）
			await this.handleMicropythonUpload(workspaceRoot, message);
		} else if (boardLanguage === 'arduino') {
			// Arduino C++ 上傳流程
			await this.handleArduinoUpload(workspaceRoot, message);
		} else {
			// 未知板子類型
			log('[blockly] 未知的板子類型', 'warn', { board: message.board });
			this.sendUploadResult({
				success: false,
				timestamp: new Date().toISOString(),
				port: 'none',
				duration: 0,
				error: {
					stage: 'preparing',
					message: 'Please select a board first',
				},
			});
		}
	}

	/**
	 * 處理 MicroPython 上傳（CyberBrick）
	 * 先偵測 USB，若無 USB 裝置則嘗試 OTA（需有配對主要裝置），否則回報找不到裝置。
	 * @param workspaceRoot 工作區根目錄
	 * @param message 上傳請求訊息
	 */
	private async handleMicropythonUpload(workspaceRoot: string, message: UploadRequestMessage): Promise<void> {
		const uploader = this.createMicropythonUploader(workspaceRoot);
		// USB 上傳時順便記住已配對板子現在的 Wi-Fi IP，之後拔掉 USB 也找得到（spec 081）
		uploader.onCyberBrickNetworkObserved = network => this.rememberObservedCyberBrickNetwork(network);
		uploader.onCyberBrickWifiObserved = wifi => this.rememberObservedCyberBrickWifi(wifi);

		try {
			// 先偵測 USB 連線（若已明確指定 port 則直接使用）
			let usbPort: string | undefined = message.port;
			if (!usbPort) {
				const mpremoteReady = await uploader.ensureMpremoteAvailable((progress: UploadProgress) => {
					this.sendUploadProgress(progress);
				});
				if (!mpremoteReady.success) {
					this.sendUploadResult({
						success: false,
						timestamp: new Date().toISOString(),
						port: 'unknown',
						duration: 0,
						error: {
							stage: mpremoteReady.stage,
							message: mpremoteReady.message,
							details: mpremoteReady.details,
						},
					});
					return;
				}

				const { autoDetected } = await uploader.listPorts('cyberbrick');
				usbPort = autoDetected;
			}

			if (usbPort) {
				// USB 路徑：直接上傳
				const result = await uploader.upload(
					{ code: message.code, board: message.board, port: usbPort },
					(progress: UploadProgress) => { this.sendUploadProgress(progress); }
				);
				this.sendUploadResult(result);
				return;
			}

			// 無 USB — 若有配對的主要 OTA 裝置，自動切換到 OTA 上傳
			if (this.cyberBrickUploadSettingsService) {
				const settings = await this.cyberBrickUploadSettingsService.loadSettings();
				const primaryDeviceId = settings.primaryDeviceId;
				const hasPrimary = !!(primaryDeviceId && settings.pairedDevices.some(d => d.deviceId === primaryDeviceId));

				if (hasPrimary && primaryDeviceId) {
					log('[blockly] USB 未找到，自動切換到 OTA 上傳（主要裝置）', 'info', { deviceId: primaryDeviceId });
					const otaStageMap = (status: string): UploadStage => {
						if (status === 'connecting') { return 'connecting'; }
						if (status === 'upgrading_agent' || status === 'agent_upgraded' || status === 'agent_upgrade_needed') { return 'preparing'; }
						if (status === 'transferring' || status === 'verifying') { return 'uploading'; }
						if (status === 'restarting') { return 'restarting'; }
						if (status === 'succeeded') { return 'completed'; }
						if (status === 'pending' || status === 'validating') { return 'preparing'; }
						return 'failed';
					};
					const run = await this.getCyberBrickOtaUploader().upload(
						{ code: message.code, board: 'cyberbrick', deviceId: primaryDeviceId },
						(progress) => {
							this.sendUploadProgress({
								stage: otaStageMap(progress.status),
								progress: progress.progress,
								message: progress.stageMessage,
							});
						},
					);
					this.sendUploadResult({
						success: run.status === 'succeeded',
						timestamp: run.startedAt,
						port: `ota:${primaryDeviceId}`,
						duration: run.duration ?? 0,
						...(run.error ? { error: { stage: 'failed' as UploadStage, message: run.error.message, errorCode: run.errorCode } } : {}),
					});
					await this.pushLatestCyberBrickPanelState();
					return;
				}
			}

			// 無 USB 且無配對 OTA 裝置
			this.sendUploadResult({
				success: false,
				timestamp: new Date().toISOString(),
				port: 'unknown',
				duration: 0,
				error: {
					stage: 'connecting',
					message: 'CyberBrick device not found. Please connect via USB or set up OTA pairing.',
				},
			});
		} catch (error) {
			log('[blockly] MicroPython 上傳過程發生未預期錯誤', 'error', error);
			this.sendUploadResult({
				success: false,
				timestamp: new Date().toISOString(),
				port: message.port || 'unknown',
				duration: 0,
				error: {
					stage: 'failed',
					message: error instanceof Error ? error.message : String(error),
				},
			});
		}
	}

	/**
	 * 處理 Arduino C++ 上傳
	 * @param workspaceRoot 工作區根目錄
	 * @param message 上傳請求訊息
	 */
	private async handleArduinoUpload(workspaceRoot: string, message: UploadRequestMessage): Promise<void> {
		const uploader = this.createArduinoUploader(workspaceRoot);

		try {
			const request: ArduinoUploadRequest = {
				code: message.code,
				board: message.board,
				port: message.port,
				lib_deps: message.lib_deps,
				build_flags: message.build_flags,
				lib_ldf_mode: message.lib_ldf_mode,
			};

			const result = await uploader.upload(request, (progress: ArduinoUploadProgress) => {
				// 轉換 Arduino 進度格式為通用格式
				this.sendUploadProgress({
					stage: progress.stage as any, // Arduino stages are compatible
					progress: progress.progress,
					message: progress.message,
					error: progress.error,
					packages: progress.packages,
				});
			});

			// 上傳成功後，根據先前狀態重啟 Arduino Monitor
			if (result.success && this.arduinoMonitorService) {
				await this.arduinoMonitorService.restartAfterUpload(message.board, workspaceRoot);
			}

			// 轉換 Arduino 結果格式為通用格式
			this.sendUploadResult({
				success: result.success,
				timestamp: result.timestamp,
				port: result.port,
				duration: result.duration,
				mode: result.mode, // 包含 'compile-only' | 'upload'
				error: result.error
					? {
							stage: result.error.stage as any,
							message: result.error.message,
							details: result.error.details,
							...(result.error.errorCode ? { errorCode: result.error.errorCode } : {}),
							...(result.error.wifiErrorCode ? { wifiErrorCode: result.error.wifiErrorCode } : {}),
						}
					: undefined,
			});
			if (result.error) {
				// 只存在記憶體，給 PlatformIO 診斷的回饋附上「最後一次失敗」
				recordArduinoFailure({
					at: result.timestamp,
					board: String(message.board ?? 'unknown'),
					mode: result.mode ?? 'upload',
					stage: String(result.error.stage),
					errorCode: result.error.errorCode ?? null,
					coreSource: result.error.coreSource ?? null,
				});
			} else if (result.success) {
				clearArduinoFailure();
			}
			if (result.error?.errorCode === 'path-too-long') {
				void this.showManagedRuntimePathTooLong(result.error.coreSource ?? 'managed');
			}
		} catch (error) {
			log('[blockly] Arduino 上傳過程發生未預期錯誤', 'error', error);
			this.sendUploadResult({
				success: false,
				timestamp: new Date().toISOString(),
				port: message.port || 'unknown',
				duration: 0,
				error: {
					stage: 'failed',
					message: error instanceof Error ? error.message : String(error),
				},
			});
		}
	}

	/** Offer diagnostics and the shorter-folder setting after a Windows long-path build failure (spec 074). */
	private async showManagedRuntimePathTooLong(coreSource: 'provider' | 'managed'): Promise<void> {
		try {
			if (coreSource === 'provider') {
				// PlatformIO IDE 的 Core 不受 Singular Core 資料夾設定影響，不提供「選擇較短的資料夾」
				await showProviderPathTooLong(this.localeService, {
					showErrorMessage: async (message, ...actions) => vscodeApi.window.showErrorMessage(message, ...actions),
					openDiagnostics: async () => {
						await vscodeApi.commands.executeCommand('singular-blockly.checkPlatformioStatus');
					},
				});
				return;
			}
			await showManagedRuntimePathTooLong(this.localeService, {
				showErrorMessage: async (message, ...actions) => vscodeApi.window.showErrorMessage(message, ...actions),
				openDiagnostics: async () => {
					await vscodeApi.commands.executeCommand('singular-blockly.checkPlatformioStatus');
				},
				chooseShorterFolder: async () => {
					await chooseManagedRuntimeFolderInVscode(vscodeApi, this.localeService);
				},
			});
		} catch (error) {
			log('[blockly] 無法顯示路徑過長提示', 'warn', { code: error instanceof Error ? error.name : 'unknown' });
		}
	}

	/**
	 * 發送上傳進度到 WebView
	 * @param progress 上傳進度
	 */
	private sendUploadProgress(progress: UploadProgress): void {
		this.panel.webview.postMessage({
			command: 'uploadProgress',
			...progress,
		});
	}

	/**
	 * 發送上傳結果到 WebView
	 * @param result 上傳結果（支援 Arduino mode 欄位）
	 */
	private sendUploadResult(result: UploadResult & { mode?: 'compile-only' | 'upload' }): void {
		this.panel.webview.postMessage({
			command: 'uploadResult',
			...result,
		});
	}

	/**
	 * 處理連接埠清單請求
	 * @param message 請求訊息
	 */
	private async handleRequestPortList(message: { filter?: 'all' | 'cyberbrick' }): Promise<void> {
		log('[blockly] 收到連接埠清單請求', 'info', { filter: message.filter });

		const workspaceFolders = vscodeApi.workspace.workspaceFolders;
		if (!workspaceFolders) {
			this.panel.webview.postMessage({
				command: 'portListResponse',
				ports: [],
				error: '沒有開啟的工作區',
			});
			return;
		}

		const workspaceRoot = workspaceFolders[0].uri.fsPath;
		const uploader = this.createMicropythonUploader(workspaceRoot);

		try {
			const { ports, autoDetected } = await uploader.listPorts(message.filter);

			this.panel.webview.postMessage({
				command: 'portListResponse',
				ports,
				autoDetected,
			});
		} catch (error) {
			log('[blockly] 取得連接埠清單失敗', 'error', error);
			this.panel.webview.postMessage({
				command: 'portListResponse',
				ports: [],
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	/**
	 * 處理刪除 platformio.ini 請求
	 * 當切換到 CyberBrick 時觸發
	 */
	private async handleDeletePlatformioIni(): Promise<void> {
		log('[blockly] 收到刪除 platformio.ini 請求', 'info');
		await this.deletePlatformioIniIfExists();
	}

	// ===== Serial Monitor 功能 =====

	/**
	 * 處理啟動 Monitor 請求
	 * 根據開發板語言路由到對應的 Monitor 服務
	 * @param message 啟動訊息
	 */
	private async handleStartMonitor(message: { board: string }): Promise<void> {
		const board = message.board;
		const language = getBoardLanguage(board);

		if (language === 'micropython') {
			await this.startUsbSerialMonitor();
		} else if (language === 'arduino') {
			// Arduino C++ Monitor
			if (!this.arduinoMonitorService) {
				log('[blockly] ArduinoMonitorService 未初始化', 'error');
				return;
			}

			const workspaceFolders = vscodeApi.workspace.workspaceFolders;
			if (!workspaceFolders) {
				log('[blockly] 沒有開啟的工作區', 'error');
				return;
			}
			const workspaceRoot = workspaceFolders[0].uri.fsPath;

			const result = await this.arduinoMonitorService.start(board, workspaceRoot);

			if (result.success) {
				this.panel.webview.postMessage({
					command: 'monitorStarted',
					port: result.port,
				});
			} else {
				this.panel.webview.postMessage({
					command: 'monitorError',
					error: result.error,
				});
			}
		} else {
			log('[blockly] Monitor 不支援此開發板', 'warn', { board });
		}
	}

	/** USB serial monitor fallback for CyberBrick */
	private async startUsbSerialMonitor(
		options: { suppressErrorCodes?: Array<NonNullable<MonitorStartResult['error']>['code']> } = {}
	): Promise<MonitorStartResult | null> {
		if (!this.serialMonitorService) {
			log('[blockly] SerialMonitorService 未初始化', 'error');
			return null;
		}
		const result = await this.serialMonitorService.start();
		if (result.success) {
			this.panel.webview.postMessage({ command: 'monitorStarted', port: result.port });
		} else {
			const shouldSuppress = Boolean(result.error?.code && options.suppressErrorCodes?.includes(result.error.code));
			if (!shouldSuppress) {
				this.panel.webview.postMessage({ command: 'monitorError', error: result.error });
			}
		}
		return result;
	}

	/**
	 * 處理停止 Monitor 請求
	 * 會停止所有正在運行的 Monitor 服務
	 */
	private async handleStopMonitor(): Promise<void> {
		// 停止 Serial Monitor（如果正在運行）
		if (this.serialMonitorService?.isRunning()) {
			await this.serialMonitorService.stop('manual_stop');
		}

		// 停止 Arduino Monitor（如果正在運行）
		if (this.arduinoMonitorService?.isRunning()) {
			await this.arduinoMonitorService.stop('manual_stop');
		}
	}

	private showErrorMessage(message: string): void {
		try {
			vscodeApi.window.showErrorMessage(message);
		} catch (error) {
			log('Failed to show error message:', 'error', error);
		}
	}

	// ===== 範例瀏覽器（T011 / T013） =====

	/** T011: 先顯示手邊的範例清單，再用雲端清單更新，網路慢時不必等 */
	private async handleOpenSampleBrowser(): Promise<void> {
		const extensionPath = this.context.extensionPath;
		const language = this.settingsManager.resolveLanguage(await this.settingsManager.getLanguage());
		const show = (data: SampleIndex | undefined, isOffline: boolean) => {
			this.panel.webview.postMessage({
				command: 'showSampleBrowser',
				samples: data?.samples ?? [],
				categories: data?.categories ?? [],
				language,
				isOffline,
			});
		};

		const available = this.cloudSampleIndex ?? readBundledSampleIndex(extensionPath);
		if (available) {
			show(available, false);
		}

		const result = await fetchSampleIndex(extensionPath);
		if (!result.isOffline) {
			this.cloudSampleIndex = result.data;
		}
		show(result.data, result.isOffline);
	}

	/** T013: 取得並驗證選定範例，回傳 WebView 以載入工作區 */
	private async handleLoadSelectedSample(message: any): Promise<void> {
		const extensionPath = this.context.extensionPath;

		// 工作區已有積木時，編輯器會先在頁面內確認並帶 confirmed: true；沒確認的請求不處理。
		if (message.hasBlocks) {
			if (message.confirmed !== true) {
				log('Ignored sample load that was not confirmed in the editor', 'warn');
				return;
			}

			// 使用者確認後，自動備份目前工作區再覆蓋
			const mainJsonPath = path.join('blockly', 'main.json');
			await this.createBackupBeforeSave(mainJsonPath);
		}

		let result;
		try {
			result = await fetchSampleWorkspace(message.filename, extensionPath);
		} catch (err) {
			const errMsg = await this.localeService.getLocalizedMessage(
				'SAMPLE_BROWSER_ERROR_INVALID',
				'Failed to load sample: {0}',
				message.filename
			);
			this.showErrorMessage(errMsg);
			log(`fetchSampleWorkspace failed for '${String(message.filename)}': ${String(err)}`, 'error');
			return;
		}

		if (!result.data || !validateSampleWorkspace(result.data)) {
			const errMsg = await this.localeService.getLocalizedMessage(
				'SAMPLE_BROWSER_ERROR_INVALID',
				'Failed to load sample: {0}',
				message.filename
			);
			this.showErrorMessage(errMsg);
			return;
		}

		// 套用名稱翻譯（FR-002 / FR-003）：在工作區傳送至 WebView 前翻譯識別字
		// 優先使用 WebView 傳來的已解析語言（使用者在編輯器中選定）；fallback 到 settingsManager
		const resolvedLanguage =
			typeof message.language === 'string' && message.language
				? message.language
				: this.settingsManager.resolveLanguage(await this.settingsManager.getLanguage());
		const workspace =
			result.data.nameTranslations || result.data.stringTranslations
				? applyNameTranslations(
						result.data.workspace,
						result.data.nameTranslations ?? {},
						resolvedLanguage,
						result.data.stringTranslations
					)
				: result.data.workspace;

		this.panel.webview.postMessage({
			command: 'loadSampleWorkspace',
			state: workspace,
			board: result.data.board,
			txtVirtualControls: createEmptyTxtVirtualControlsDocument(),
		});
	}

	/**
	 * 處理 TXT 儲存設定指令
	 */
	private async handleTxtSaveConfig(message: any): Promise<void> {
		if (!this.txtConnectionService) {
			log('TxtConnectionService not initialized', 'warn');
			return;
		}
		const { host, username, remotePath, runtimePort, password } = message;
		await this.txtConnectionService.saveConfig({ host, username, remotePath, runtimePort });
		if (typeof password === 'string' && password.length > 0) {
			await this.txtConnectionService.storePassword(password);
		}
		this.panel.webview.postMessage({ command: 'txtConfigSaved' });
	}

	/**
	 * 處理 TXT 載入設定指令
	 */
	private async handleTxtLoadConfig(): Promise<void> {
		if (!this.txtConnectionService) {
			log('TxtConnectionService not initialized', 'warn');
			return;
		}
		const config = this.txtConnectionService.loadConfig();
		const storedPassword = await this.txtConnectionService.getPassword();
		this.panel.webview.postMessage({
			command: 'txtConfigLoaded',
			host: config.host,
			username: config.username,
			remotePath: config.remotePath,
			runtimePort: config.runtimePort,
			// 永遠為 true：未儲存時 fallback 預設密碼，使用者不需輸入即可連線
			hasPassword: true,
			// 若使用者已自訂密碼才顯示哨兵值；尚未設定則留空讓 placeholder 說明
			customPasswordSet: typeof storedPassword === 'string' && storedPassword.length > 0,
		});
	}

	/**
	 * 處理 TXT 測試連線指令
	 */
	private async handleTxtTestConnection(message: any): Promise<void> {
		if (!this.txtConnectionService) {
			log('TxtConnectionService not initialized', 'warn');
			return;
		}
		const { host, username, remotePath, runtimePort, password, passwordMode } = message ?? {};
		const result = await this.txtConnectionService.testConnection({
			host,
			username,
			remotePath,
			runtimePort,
			password,
			passwordMode,
		});
		this.panel.webview.postMessage({
			command: 'txtConnectionTestResult',
			success: result.success,
			message: result.message,
			sshSetupDone: result.sshSetupDone ?? false,
		});
	}

	/**
	 * 處理 TXT 上傳程式指令（T035：上傳前暫停 Test Panel，完成後恢復）
	 */
	private async handleTxtUpload(message: any): Promise<void> {
		if (!this.txtUploader) {
			log('TxtUploader not initialized', 'warn');
			return;
		}
		const operationId = this.beginTxtExecutionOperation(message?.operationId);
		const mOutputValidation = message?.mOutputValidation;
		if (mOutputValidation && mOutputValidation.canUpload === false) {
			const warningText = Array.isArray(mOutputValidation.warnings)
				? mOutputValidation.warnings.filter((warning: unknown) => typeof warning === 'string' && warning.trim()).join('\n')
				: '';
			const errorMessage = warningText || await this.localeService.getLocalizedMessage(
				'TXT_M_OUTPUT_UPLOAD_BLOCKED',
				'M output conflict detected. Fix the highlighted M/O output blocks before running.'
			);
			log('TXT M output validation blocked TXT upload', 'warn', { mOutputValidation });
			this.panel.webview.postMessage({
				command: 'txtUploadResult',
				operationId,
				success: false,
				error: errorMessage,
				duration: 0,
			});
			this.completeTxtExecutionOperation(operationId);
			return;
		}
		// T035: 上傳前暫停 Test Panel polling
		this.panel.webview.postMessage({ command: 'txtTestPause', operationId });
		const code: string = message.code ?? '';
		const document = this.getNormalizedTxtVirtualControlsDocument('txt', message.txtVirtualControls);
		const preflight = this.buildTxtVirtualControlPreflight(message, document);
		const referencedStableIds = TxtVirtualControlRuntimeService.extractReferencedStableIds(code);
		const shouldStartVirtualControlRuntime = referencedStableIds.length > 0;
		const shouldEnterVirtualControlRunningMode = document.controls.length > 0;
		let executionStatePosted = false;
		let shouldResumeTxtTestPanel = false;
		try {
			if (!preflight.valid) {
				this.panel.webview.postMessage({
					command: 'txtVirtualControlsExecutionBlocked',
					operationId,
					invalidReferences: preflight.invalidReferences,
				});
				this.panel.webview.postMessage({
					command: 'txtUploadResult',
					operationId,
					success: false,
					error: 'TXT virtual controls contain invalid references.',
					duration: 0,
				});
				this.completeTxtExecutionOperation(operationId);
				shouldResumeTxtTestPanel = true;
				return;
			}

			try {
				await this.prepareTxtVirtualControlSession(document, { requiresRuntime: shouldStartVirtualControlRuntime });
			} catch (runtimeError) {
				await this.cleanupTxtVirtualControlSession({ notifyWebview: true, operationId });
				this.completeTxtExecutionOperation(operationId);
				this.panel.webview.postMessage({
					command: 'txtVirtualControlsRuntimeError',
					operationId,
					error: runtimeError instanceof Error ? runtimeError.message : String(runtimeError),
				});
				this.panel.webview.postMessage({
					command: 'txtUploadResult',
					operationId,
					success: false,
					error: runtimeError instanceof Error ? runtimeError.message : String(runtimeError),
					duration: 0,
				});
				shouldResumeTxtTestPanel = true;
				return;
			}

			if (shouldEnterVirtualControlRunningMode && !executionStatePosted) {
				executionStatePosted = true;
				this.postTxtVirtualControlsExecutionState('running', this.txtVirtualControlSession?.sessionId, operationId);
			}

			const result = await this.txtUploader.upload(code, progress => {
				if (!this.isActiveTxtExecutionOperation(operationId) || this.isStoppingTxtExecutionOperation(operationId)) {
					return;
				}
				this.panel.webview.postMessage({
					command: 'txtUploadProgress',
					operationId,
					stage: progress.stage,
					progress: progress.progress,
					message: progress.message,
				});
				if (progress.stage === 'executing' && shouldEnterVirtualControlRunningMode && !executionStatePosted) {
					executionStatePosted = true;
					this.postTxtVirtualControlsExecutionState('running', this.txtVirtualControlSession?.sessionId, operationId);
				}
			});
			if (this.isStoppingTxtExecutionOperation(operationId)) {
				log('TXT upload result ignored because stop is still completing', 'info', { operationId });
				return;
			}
			if (!this.isActiveTxtExecutionOperation(operationId)) {
				log('TXT upload result ignored for stale operation', 'info', { operationId, activeOperationId: this.activeTxtExecutionOperationId });
				return;
			}

			const cleanedUp = await this.cleanupTxtVirtualControlSession({
				notifyWebview: executionStatePosted || document.controls.length > 0,
				operationId,
			});
			if (!cleanedUp) {
				return;
			}
			this.completeTxtExecutionOperation(operationId);
			shouldResumeTxtTestPanel = true;
			this.panel.webview.postMessage({
				command: 'txtUploadResult',
				operationId,
				success: result.success,
				error: result.error,
				duration: result.duration,
			});
		} catch (error) {
			if (this.isStoppingTxtExecutionOperation(operationId)) {
				log('TXT upload error ignored because stop is still completing', 'info', { operationId, error });
				return;
			}
			if (!this.isActiveTxtExecutionOperation(operationId)) {
				log('TXT upload error ignored for stale operation', 'info', { operationId, activeOperationId: this.activeTxtExecutionOperationId, error });
				return;
			}

			await this.cleanupTxtVirtualControlSession({ notifyWebview: executionStatePosted || document.controls.length > 0, operationId });
			this.completeTxtExecutionOperation(operationId);
			shouldResumeTxtTestPanel = true;
			const errorMessage = error instanceof Error ? error.message : String(error);
			log('TXT upload failed', 'error', error);
			this.panel.webview.postMessage({
				command: 'txtUploadResult',
				operationId,
				success: false,
				error: errorMessage,
				duration: 0,
			});
		} finally {
			// T035: 上傳結束後恢復 Test Panel polling
			if (shouldResumeTxtTestPanel) {
				this.panel.webview.postMessage({ command: 'txtTestResume', operationId });
			}
		}
	}

	/**
	 * 處理 WebView 送出的虛擬控制狀態變更
	 */
	private async handleTxtVirtualControlStateChanged(message: any): Promise<void> {
		if (!this.txtVirtualControlRuntimeService || !this.txtVirtualControlSession) {
			return;
		}

		const stableId = typeof message?.stableId === 'string' ? message.stableId.trim() : '';
		if (message?.sessionId && message.sessionId !== this.txtVirtualControlSession.sessionId) {
			return;
		}
		if (!stableId || !(stableId in this.txtVirtualControlPressedStates)) {
			return;
		}

		this.txtVirtualControlPressedStates[stableId] = Boolean(message?.pressed);

		try {
			await this.txtVirtualControlRuntimeService.syncSnapshot(
				this.txtVirtualControlSession.sessionId,
				this.txtVirtualControlsDocument,
				this.txtVirtualControlPressedStates
			);
		} catch (error) {
			await this.cleanupTxtVirtualControlSession({ notifyWebview: true });
			this.panel.webview.postMessage({
				command: 'txtVirtualControlsRuntimeError',
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	/**
	 * 處理 TXT 停止執行指令
	 */
	private async handleTxtStopExecution(message?: any): Promise<void> {
		if (!this.txtUploader) {
			log('TxtUploader not initialized', 'warn');
			return;
		}
		const operationId =
			this.normalizeTxtExecutionOperationId(message?.operationId) ??
			this.activeTxtExecutionOperationId ??
			this.createTxtExecutionOperationId();

		if (this.activeTxtExecutionOperationId && !this.isActiveTxtExecutionOperation(operationId)) {
			log('Ignoring stale TXT stop request', 'info', {
				operationId,
				activeOperationId: this.activeTxtExecutionOperationId,
			});
			return;
		}

		this.stoppingTxtExecutionOperationIds.add(operationId);
		let shouldResumeTxtTestPanel = false;
		try {
			try {
				await this.txtUploader.stopExecution();
			} catch (error) {
				log('TXT stop execution failed; continuing UI cleanup', 'warn', { operationId, error });
			}

			const cleanedUp = await this.cleanupTxtVirtualControlSession({ notifyWebview: true, operationId });
			if (!cleanedUp) {
				log('Skipping TXT stopped notification for stale operation', 'info', {
					operationId,
					activeOperationId: this.activeTxtExecutionOperationId,
				});
				return;
			}

			this.completeTxtExecutionOperation(operationId);
			shouldResumeTxtTestPanel = true;
			this.panel.webview.postMessage({ command: 'txtExecutionStopped', operationId });
		} finally {
			this.stoppingTxtExecutionOperationIds.delete(operationId);
			if (shouldResumeTxtTestPanel) {
				this.panel.webview.postMessage({ command: 'txtTestResume', operationId });
			}
		}
	}

	/**
	 * 處理 TXT Test Panel dialog 開啟：安裝 runtime 並啟動 HTTP server
	 */
	private async handleTxtTestDialogOpen(): Promise<void> {
		if (!this.txtTestService) {
			log('TxtTestService not initialized', 'warn');
			return;
		}

		try {
			this.panel.webview.postMessage({ command: 'txtInstallRuntimeStart' });
			await this.txtTestService.installAndStartServer();
			this.panel.webview.postMessage({ command: 'txtInstallRuntimeDone', success: true });
		} catch (error) {
			log('Failed to open TXT test dialog', 'error', error);
			this.panel.webview.postMessage({ command: 'txtInstallRuntimeDone', success: false, error: (error as Error).message });
		}
	}

	/**
	 * 處理 TXT Test Panel dialog 關閉：停止所有輸出並停止 HTTP server
	 */
	private async handleTxtTestDialogClose(): Promise<void> {
		if (!this.txtTestService) {
			return;
		}

		try {
			await this.txtTestService.stopAll();
			await this.txtTestService.stopServer();
		} catch (error) {
			log('Error closing TXT test dialog', 'error', error);
		}
	}

	/**
	 * 處理 TXT I/O 輪詢：取得快照並回傳給 WebView
	 */
	private async handleTxtTestPollIo(): Promise<void> {
		if (!this.txtTestService) {
			return;
		}

		try {
			const snapshot = await this.txtTestService.pollIo();
			this.panel.webview.postMessage({ command: 'txtTestIoUpdate', snapshot });
		} catch {
			this.panel.webview.postMessage({ command: 'txtTestPollFailed' });
		}
	}
}
