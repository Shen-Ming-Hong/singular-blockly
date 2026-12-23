 /**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

export const CYBERBRICK_UPLOAD_SETTINGS_SCHEMA_VERSION = 2;
export const CYBERBRICK_UPLOAD_SETTINGS_SECTION = 'singular-blockly';
export const CYBERBRICK_UPLOAD_SETTINGS_PROPERTY = 'cyberbrick.uploadSettings';
export const CYBERBRICK_UPLOAD_SETTINGS_KEY = `${CYBERBRICK_UPLOAD_SETTINGS_SECTION}.${CYBERBRICK_UPLOAD_SETTINGS_PROPERTY}`;
export const CYBERBRICK_OTA_REMOTE_PATH = '/app/rc_main.py';
export const CYBERBRICK_OTA_PROTOCOL_VERSION = 2;
export const CYBERBRICK_OTA_DEFAULT_PORT = 8266;
export const CYBERBRICK_OTA_AGENT_TARGET_VERSION = '1.8.2';
export const CYBERBRICK_OTA_UPLOAD_AGENT_MIN_VERSION = '1.4.0';
export const CYBERBRICK_OTA_RESET_MIN_VERSION = '1.5.0';

export type CyberBrickSecretKind = 'wifiPassword' | 'otaToken' | 'pairingSecret';
export type CyberBrickProvisioningStep =
	| 'detect-usb'
	| 'read-device-id'
	| 'scan-wifi'
	| 'install-agent'
	| 'configure-wifi'
	| 'verify-agent'
	| 'store-secrets';
export type CyberBrickCountedProvisioningStep = Exclude<CyberBrickProvisioningStep, 'scan-wifi'>;
export type CyberBrickReadinessCode =
	| 'ok'
	| 'missing-primary-device'
	| 'device-not-paired'
	| 'missing-ota-token'
	| 'missing-address'
	| 'offline'
	| 'identity-mismatch'
	| 'unsupported-agent'
	| 'agent-outdated'
	| 'agent-health-failed'
	| 'timeout'
	| 'token-rejected'
	| 'invalid-settings';
export type CyberBrickUploadErrorCode =
	| CyberBrickReadinessCode
	| 'workspace-missing'
	| 'code-empty'
	| 'device-not-found'
	| 'multiple-devices'
	| 'usb-port-missing'
	| 'usb-device-not-cyberbrick'
	| 'mpremote-unavailable'
	| 'device-id-read-failed'
	| 'device-id-write-failed'
	| 'wifi-scan-timeout'
	| 'wifi-scan-failed'
	| 'agent-install-failed'
	| 'agent-version-unsupported'
	| 'wifi-connect-failed'
	| 'wifi-auth-failed'
	| 'wifi-timeout'
	| 'agent-unreachable'
	| 'secret-store-failed'
	| 'provisioning-in-progress'
	| 'provisioning-failed'
	| 'ota-upload-failed'
	| 'ota-cleanup-failed'
	| 'rc-main-patch-failed'
	| 'upload-timeout'
	| 'write-failed'
	| 'restart-failed'
	| 'network-error'
	| 'unknown'
	| 'agent-upgrade-failed'
	/** The USB CyberBrick is not the one "Add Wi-Fi" was opened for (spec 087). */
	| 'usb-device-mismatch'
	/** The CyberBrick already remembers five networks and none was chosen to replace (spec 087). */
	| 'wifi-list-full'
	/** Asked to join a remembered network the board no longer has (spec 087). */
	| 'wifi-not-remembered';
export type CyberBrickUploadProgressStage =
	| 'preparing'
	| 'checking_settings'
	| 'checking_readiness'
	| 'connecting'
	| 'uploading'
	| 'verifying'
	| 'completed'
	| 'failed'
	| 'upgrading_agent'
	| 'agent_upgraded'
	| 'agent_upgrade_needed';

export interface PairedCyberBrickDevice {
	deviceId: string;
	friendlyName: string;
	createdAt: string;
	updatedAt: string;
	otaPort: number;
	protocolVersion: 1 | 2;
	lastKnownIp?: string;
	lastSeenAt?: string;
	lastSuccessfulUploadAt?: string;
	statusSummary?: string;
	agentVersion?: string;
}

export interface CyberBrickUploadSettings {
	schemaVersion: 2;
	primaryDeviceId?: string;
	pairedDevices: PairedCyberBrickDevice[];
}

export interface CyberBrickSecretPresence {
	deviceId: string;
	wifiPasswordSet: boolean;
	otaTokenSet: boolean;
	pairingSecretSet: boolean;
}

/**
 * 板子最近一次被看到時連在哪個 Wi-Fi（spec 081 T034）。
 * 只存在這台電腦的 workspaceState，不寫進可能被分享的 `.vscode/settings.json`。
 */
export interface CyberBrickDeviceWifiStatus {
	/** 是否連上 Wi-Fi；USB 讀到「沒連上」時為 false。 */
	connected: boolean;
	ssid?: string;
	/** 訊號強度（dBm）。 */
	rssi?: number;
	ipAddress?: string;
	/** 從哪裡讀到：板子用 Wi-Fi 回報，或 USB 接著時讀取。 */
	source: 'wifi' | 'usb';
	seenAt: string;
	/** Remembered network names the board reported, board order (spec 087). No passwords. */
	knownNetworks?: string[];
	/** When `knownNetworks` was last read; kept when a newer report has no list (older agent). */
	knownNetworksSeenAt?: string;
}

export interface CyberBrickUploadPanelState {
	settings: CyberBrickUploadSettings;
	secretPresence: Record<string, CyberBrickSecretPresence>;
	readiness?: OtaReadinessStatus;
	wifiStatus?: Record<string, CyberBrickDeviceWifiStatus>;
}

export interface WifiNetworkSuggestion {
	ssid: string;
	rssi?: number;
	security?: string;
	channel?: number;
	hidden?: boolean;
}

export interface WifiScanSession {
	port?: string;
	startedAt: string;
	completedAt?: string;
	networks: WifiNetworkSuggestion[];
	error?: CyberBrickUploadUserError;
}

export interface OtaProvisioningRequest {
	usbPort?: string;
	port?: string;
	friendlyName?: string;
	ssid: string;
	wifiPassword?: string;
	reuseExistingWifiSecret?: boolean;
	targetDeviceId?: string;
	/** "Add Wi-Fi" for this CyberBrick (spec 087): the USB board must report this ID. */
	expectedDeviceId?: string;
	/** When the board already remembers five networks: the one the new network replaces. */
	replaceSsid?: string;
	/** Join `ssid` with the password the board already remembers (needs `expectedDeviceId`). */
	useRemembered?: boolean;
}

export interface OtaProvisioningStepResult {
	step: CyberBrickProvisioningStep;
	success: boolean;
	message?: string;
	deviceId?: string;
	ipAddress?: string;
	networks?: WifiNetworkSuggestion[];
	error?: CyberBrickUploadUserError;
}

export interface OtaProvisioningResult {
	requestId?: string;
	success: boolean;
	status?: 'succeeded' | 'failed' | 'partial' | 'cancelled';
	device?: PairedCyberBrickDevice;
	nextUploadMode: 'usb';
	steps: OtaProvisioningStepResult[];
	secretsStored?: Array<{ deviceId: string; kind: CyberBrickSecretKind; hasValue: boolean }>;
	userFacingSummary?: string;
	error?: CyberBrickUploadUserError;
}

export interface CyberBrickOtaCleanupRequest {
	usbPort?: string;
	port?: string;
	deviceId?: string;
}

export interface CyberBrickOtaCleanupResult {
	success: boolean;
	deviceId?: string;
	removedAgent: boolean;
	removedConfig: boolean;
	rcMainPatched: boolean;
	rcMainHadBootstrap: boolean;
	localPairingRemoved: boolean;
	userFacingSummary?: string;
	error?: CyberBrickUploadUserError;
}

export interface OtaReadinessCheck {
	code: CyberBrickReadinessCode;
	ok: boolean;
	message: string;
	nextActions: string[];
}

export interface OtaReadinessStatus {
	ready: boolean;
	device?: PairedCyberBrickDevice;
	checks: OtaReadinessCheck[];
	blockingReasons: CyberBrickReadinessCode[];
	nextActions: string[];
}

export interface OtaUploadRequest {
	code: string;
	board: 'cyberbrick';
	deviceId?: string;
}

export interface OtaUploadRun {
	operationId: string;
	deviceId?: string;
	friendlyName?: string;
	startedAt: string;
	finishedAt: string | null;
	status:
		| 'pending'
		| 'validating'
		| 'connecting'
		| 'upgrading_agent'
		| 'agent_upgraded'
		| 'agent_upgrade_needed'
		| 'transferring'
		| 'verifying'
		| 'restarting'
		| 'succeeded'
		| 'failed'
		| 'cancelled'
		| 'timed-out';
	progress: number;
	stageMessage: string;
	errorCode: CyberBrickUploadErrorCode | null;
	userFacingSummary: string;
	remotePath: typeof CYBERBRICK_OTA_REMOTE_PATH;
	duration?: number;
	sha256?: string;
	error?: CyberBrickUploadUserError;
}

export interface CyberBrickUploadProgress {
	stage: CyberBrickUploadProgressStage;
	progress: number;
	message: string;
	deviceId?: string;
}

export interface CyberBrickUploadUserError {
	code: CyberBrickUploadErrorCode;
	message: string;
	nextActions: string[];
	details?: string | Record<string, string | number | boolean | null>;
}

export interface CyberBrickUploadSettingsLoadRequestMessage {
	command: 'cyberbrickUploadSettingsLoad';
}

export interface CyberBrickUploadSettingsSaveRequestMessage {
	command: 'cyberbrickUploadSettingsSave';
	settings: Partial<CyberBrickUploadSettings>;
}

export interface CyberBrickUsbPortsRequestMessage {
	command: 'cyberbrickUsbPortsRequest';
}

export interface CyberBrickWifiScanRequestMessage {
	command: 'cyberbrickWifiScanRequest';
	port?: string;
}

export interface CyberBrickOtaProvisionRequestMessage {
	command: 'cyberbrickOtaProvisionRequest';
	requestId: string;
	payload: OtaProvisioningRequest;
}

export interface CyberBrickOtaProvisionProgressPayload {
	step: CyberBrickCountedProvisioningStep;
	success: boolean;
	deviceId?: string;
	ipAddress?: string;
	error?: CyberBrickUploadUserError;
}

export interface CyberBrickOtaProvisionProgressMessage {
	command: 'cyberbrickOtaProvisionProgress';
	requestId: string;
	success: true;
	payload: CyberBrickOtaProvisionProgressPayload;
}

export interface CyberBrickOtaProvisionResultPayload extends OtaProvisioningResult {
	panelState: CyberBrickUploadPanelState;
}

export interface CyberBrickOtaProvisionResultMessage {
	command: 'cyberbrickOtaProvisionResult';
	requestId: string;
	success: boolean;
	payload?: CyberBrickOtaProvisionResultPayload;
	error?: CyberBrickUploadUserError;
}

export interface CyberBrickOtaReadinessRequestMessage {
	command: 'cyberbrickOtaReadinessRequest';
	deviceId?: string;
}

export interface CyberBrickOtaUploadRequestMessage extends OtaUploadRequest {
	command: 'cyberbrickOtaUploadRequest';
}

export interface CyberBrickOtaCleanupRequestMessage extends CyberBrickOtaCleanupRequest {
	command: 'cyberbrickOtaCleanupRequest';
}
