/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { log } from './logging';
import { createCyberBrickUploadError } from './cyberbrickUploadErrors';
import {
	CYBERBRICK_OTA_DEFAULT_PORT,
	CYBERBRICK_OTA_PROTOCOL_VERSION,
	CYBERBRICK_UPLOAD_SETTINGS_KEY,
	CYBERBRICK_UPLOAD_SETTINGS_PROPERTY,
	CYBERBRICK_UPLOAD_SETTINGS_SCHEMA_VERSION,
	CYBERBRICK_UPLOAD_SETTINGS_SECTION,
	CyberBrickDeviceWifiStatus,
	CyberBrickSecretKind,
	CyberBrickSecretPresence,
	CyberBrickUploadPanelState,
	CyberBrickUploadSettings,
	OtaReadinessCheck,
	OtaReadinessStatus,
	PairedCyberBrickDevice,
} from '../types/cyberbrickUpload';

export interface CyberBrickUploadSettingsServiceOptions {
	now?: () => Date;
	configuration?: Pick<vscode.WorkspaceConfiguration, 'get' | 'update'>;
}

type WorkspaceIdentity = vscode.WorkspaceFolder | vscode.Uri | string | { uri?: { fsPath?: string; toString?: () => string }; fsPath?: string };
type WorkspaceStateStore = Pick<vscode.Memento, 'get' | 'update'>;

const CYBERBRICK_UPLOAD_SETTINGS_FALLBACK_STATE_KEY_PREFIX = 'singular-blockly.cyberbrick.uploadSettings.fallback';
const CYBERBRICK_WIFI_STATUS_STATE_KEY_PREFIX = 'singular-blockly.cyberbrick.wifiStatus';
const CYBERBRICK_WIFI_SSID_MAX_LENGTH = 64;
/** Same limit as the board's NETS list (`CYBERBRICK_OTA_MAX_REMEMBERED_NETWORKS`). */
const CYBERBRICK_OTA_MAX_KNOWN_NETWORKS = 5;
const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/**
 * 檢查並整理板子回報的 Wi-Fi 狀態。SSID 來自板子（可能被改過），只留可顯示的字元並限制長度；
 * 其他欄位型別不對就丟掉，整筆不合法時回傳 undefined。
 */
export function normalizeCyberBrickDeviceWifiStatus(value: unknown): CyberBrickDeviceWifiStatus | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}
	const raw = value as Record<string, unknown>;
	if (raw.source !== 'wifi' && raw.source !== 'usb') {
		return undefined;
	}
	if (typeof raw.seenAt !== 'string' || Number.isNaN(Date.parse(raw.seenAt))) {
		return undefined;
	}
	const ssid = typeof raw.ssid === 'string'
		? raw.ssid.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, CYBERBRICK_WIFI_SSID_MAX_LENGTH)
		: '';
	const rssi = typeof raw.rssi === 'number' && Number.isFinite(raw.rssi) && raw.rssi < 0 && raw.rssi >= -120 ? Math.round(raw.rssi) : undefined;
	const ipAddress = typeof raw.ipAddress === 'string' && IPV4_PATTERN.test(raw.ipAddress) && raw.ipAddress !== '0.0.0.0' ? raw.ipAddress : undefined;
	const connected = raw.connected === true && Boolean(ssid || ipAddress);
	const seenAt = new Date(Date.parse(raw.seenAt)).toISOString();
	const knownNetworks = normalizeCyberBrickNetworkNames(raw.knownNetworks);
	const knownNetworksSeenAt = typeof raw.knownNetworksSeenAt === 'string' && !Number.isNaN(Date.parse(raw.knownNetworksSeenAt))
		? new Date(Date.parse(raw.knownNetworksSeenAt)).toISOString()
		: seenAt;
	return {
		connected,
		...(connected && ssid ? { ssid } : {}),
		...(connected && rssi !== undefined ? { rssi } : {}),
		...(connected && ipAddress ? { ipAddress } : {}),
		source: raw.source,
		seenAt,
		...(knownNetworks ? { knownNetworks, knownNetworksSeenAt } : {}),
	};
}

/**
 * Network names a CyberBrick reported (spec 087): drop control characters, empty and repeated names,
 * keep board order, at most five. Undefined when the value is not a list (older agent or script).
 */
export function normalizeCyberBrickNetworkNames(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}
	const names: string[] = [];
	for (const item of value) {
		if (typeof item !== 'string') {
			continue;
		}
		const name = item.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, CYBERBRICK_WIFI_SSID_MAX_LENGTH);
		if (name.trim() && !names.includes(name)) {
			names.push(name);
		}
		if (names.length >= CYBERBRICK_OTA_MAX_KNOWN_NETWORKS) {
			break;
		}
	}
	return names;
}

interface LegacySettingsShape {
	schemaVersion?: unknown;
	primaryDeviceId?: unknown;
	pairedDevices?: unknown;
	devices?: unknown;
}

/** 只有「上次看到」時間變了時，最多每 10 分鐘寫一次設定檔。 */
const CYBERBRICK_SEEN_AT_SAVE_INTERVAL_MS = 10 * 60 * 1000;

/** 板子名稱最多幾個字（只存在這台電腦的設定裡，不寫回板子）。 */
export const CYBERBRICK_FRIENDLY_NAME_MAX_LENGTH = 40;

/** 預設名稱：「CyberBrick」加上裝置 id 後四碼，跟設定時沒取名的板子一樣。 */
export function getDefaultCyberBrickFriendlyName(deviceId: string): string {
	return `CyberBrick ${deviceId.slice(-4) || 'device'}`;
}

/**
 * 整理使用者取的板子名稱：去掉控制字元、把連續空白合成一個、超過上限就截斷；
 * 整理後是空的就回到預設名稱（「清除名稱」就是送空字串）。
 */
export function normalizeCyberBrickFriendlyName(value: unknown, deviceId: string): string {
	if (typeof value !== 'string') {
		return getDefaultCyberBrickFriendlyName(deviceId);
	}
	const cleaned = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
	const limited = Array.from(cleaned).slice(0, CYBERBRICK_FRIENDLY_NAME_MAX_LENGTH).join('').trim();
	return limited || getDefaultCyberBrickFriendlyName(deviceId);
}

export class CyberBrickUploadSettingsService {
	private readonly now: () => Date;
	private readonly configuration?: Pick<vscode.WorkspaceConfiguration, 'get' | 'update'>;

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly workspaceIdentity: WorkspaceIdentity,
		options: CyberBrickUploadSettingsServiceOptions = {}
	) {
		this.now = options.now ?? (() => new Date());
		this.configuration = options.configuration;
	}

	getWorkspaceHash(): string {
		return crypto.createHash('sha256').update(this.getWorkspaceUriText()).digest('hex').slice(0, 16);
	}

	getSecretKey(deviceId: string, kind: CyberBrickSecretKind): string {
		return `singular-blockly.cyberbrick.${this.getWorkspaceHash()}.${this.normalizeDeviceId(deviceId)}.${kind}`;
	}

	getDefaultSettings(): CyberBrickUploadSettings {
		return {
			schemaVersion: CYBERBRICK_UPLOAD_SETTINGS_SCHEMA_VERSION,
			pairedDevices: [],
		};
	}

	async loadSettings(): Promise<CyberBrickUploadSettings> {
		const configuration = this.getConfiguration();
		const raw = configuration.get<unknown>(CYBERBRICK_UPLOAD_SETTINGS_PROPERTY, undefined) ??
			configuration.get<unknown>(CYBERBRICK_UPLOAD_SETTINGS_KEY, undefined);
		const settings = this.normalizeSettings(raw);
		const fallbackSettings = this.loadFallbackSettings();
		if (fallbackSettings) {
			return fallbackSettings;
		}
		return settings;
	}

	async saveSettings(update: Partial<CyberBrickUploadSettings>): Promise<CyberBrickUploadSettings> {
		const current = await this.loadSettings();
		const next = this.normalizeSettings({ ...current, ...update });
		try {
			await this.getConfiguration().update(CYBERBRICK_UPLOAD_SETTINGS_PROPERTY, next, vscode.ConfigurationTarget.Workspace);
		} catch (error) {
			log('CyberBrick workspace settings save failed; using workspaceState fallback', 'warn', {
				message: error instanceof Error ? error.message : String(error),
			});
			await this.saveFallbackSettings(next);
			log('CyberBrick upload settings saved', 'info', {
				pairedDeviceCount: next.pairedDevices.length,
				primaryDeviceId: next.primaryDeviceId,
			});
			return next;
		}
		try {
			await this.clearFallbackSettings();
		} catch (error) {
			log('CyberBrick upload settings fallback cleanup failed after workspace save', 'warn', {
				message: error instanceof Error ? error.message : String(error),
			});
		}
		log('CyberBrick upload settings saved', 'info', {
			pairedDeviceCount: next.pairedDevices.length,
			primaryDeviceId: next.primaryDeviceId,
		});
		return next;
	}

	async upsertPairedDevice(device: Partial<PairedCyberBrickDevice> & { deviceId: string }, options?: { makePrimary?: boolean }): Promise<CyberBrickUploadSettings> {
		const current = await this.loadSettings();
		const normalizedDevice = this.normalizeDevice(device);
		const pairedDevices = current.pairedDevices.filter(existing => existing.deviceId !== normalizedDevice.deviceId);
		pairedDevices.push(normalizedDevice);
		return this.saveSettings({
			pairedDevices,
			primaryDeviceId: options?.makePrimary || !current.primaryDeviceId ? normalizedDevice.deviceId : current.primaryDeviceId,
		});
	}

	async deletePairedDevice(deviceId: string): Promise<CyberBrickUploadSettings> {
		const normalizedDeviceId = this.normalizeDeviceId(deviceId);
		const current = await this.loadSettings();
		const pairedDevices = current.pairedDevices.filter(device => device.deviceId !== normalizedDeviceId);
		await this.deleteDeviceSecrets(normalizedDeviceId);
		await this.forgetDeviceWifiStatus(normalizedDeviceId);
		return this.saveSettings({
			pairedDevices,
			primaryDeviceId: current.primaryDeviceId === normalizedDeviceId ? pairedDevices[0]?.deviceId : current.primaryDeviceId,
		});
	}

	async updateDeviceMetadata(
		deviceId: string,
		metadata: Partial<Pick<PairedCyberBrickDevice, 'lastKnownIp' | 'lastSeenAt' | 'lastSuccessfulUploadAt' | 'statusSummary' | 'agentVersion'>>
	): Promise<CyberBrickUploadSettings> {
		const normalizedDeviceId = this.normalizeDeviceId(deviceId);
		const current = await this.loadSettings();
		// 設定視窗每幾秒確認一次板子：只有時間變了就不寫 .vscode/settings.json，免得工作區和 git 一直變動
		const existing = current.pairedDevices.find(device => device.deviceId === normalizedDeviceId);
		if (existing && this.isOnlyFreshSeenTime(existing, metadata)) {
			return current;
		}
		const pairedDevices = current.pairedDevices.map(device => {
			if (device.deviceId !== normalizedDeviceId) {
				return device;
			}
			return this.normalizeDevice({
				...device,
				...metadata,
				updatedAt: this.nowIso(),
			});
		});
		return this.saveSettings({ pairedDevices });
	}

	private isOnlyFreshSeenTime(
		device: PairedCyberBrickDevice,
		metadata: Partial<Pick<PairedCyberBrickDevice, 'lastKnownIp' | 'lastSeenAt' | 'lastSuccessfulUploadAt' | 'statusSummary' | 'agentVersion'>>
	): boolean {
		for (const [key, value] of Object.entries(metadata)) {
			if (key !== 'lastSeenAt' && value !== undefined && value !== device[key as keyof PairedCyberBrickDevice]) {
				return false;
			}
		}
		if (!metadata.lastSeenAt) {
			return true;
		}
		const previous = Date.parse(device.lastSeenAt || '');
		const next = Date.parse(metadata.lastSeenAt);
		return !Number.isNaN(previous) && !Number.isNaN(next) && next - previous < CYBERBRICK_SEEN_AT_SAVE_INTERVAL_MS;
	}

	async storeDeviceSecret(deviceId: string, kind: CyberBrickSecretKind, value: string): Promise<void> {
		const trimmedValue = value.trim();
		if (!trimmedValue) {
			await this.deleteDeviceSecret(deviceId, kind);
			return;
		}
		await this.context.secrets.store(this.getSecretKey(deviceId, kind), trimmedValue);
		log('CyberBrick secret stored', 'info', { deviceId: this.normalizeDeviceId(deviceId), kind });
	}

	async getDeviceSecret(deviceId: string, kind: CyberBrickSecretKind): Promise<string | undefined> {
		return this.context.secrets.get(this.getSecretKey(deviceId, kind));
	}

	async deleteDeviceSecret(deviceId: string, kind: CyberBrickSecretKind): Promise<void> {
		await this.context.secrets.delete(this.getSecretKey(deviceId, kind));
		log('CyberBrick secret deleted', 'info', { deviceId: this.normalizeDeviceId(deviceId), kind });
	}

	async deleteDeviceSecrets(deviceId: string): Promise<void> {
		await Promise.all([
			this.deleteDeviceSecret(deviceId, 'wifiPassword'),
			this.deleteDeviceSecret(deviceId, 'otaToken'),
			this.deleteDeviceSecret(deviceId, 'pairingSecret'),
		]);
	}

	async buildPanelState(): Promise<CyberBrickUploadPanelState> {
		const settings = await this.loadSettings();
		const secretPresenceEntries = await Promise.all(
			settings.pairedDevices.map(async device => {
				const presence = await this.getSecretPresence(device.deviceId);
				return [device.deviceId, presence] as const;
			})
		);
		const wifiStatus = this.getDeviceWifiStatuses(settings.pairedDevices.map(device => device.deviceId));
		return {
			settings,
			secretPresence: Object.fromEntries(secretPresenceEntries),
			...(Object.keys(wifiStatus).length > 0 ? { wifiStatus } : {}),
		};
	}

	/** 讀取已配對板子最近一次的 Wi-Fi 狀態（只在這台電腦的 workspaceState）。 */
	getDeviceWifiStatuses(deviceIds: string[]): Record<string, CyberBrickDeviceWifiStatus> {
		const stored = this.loadWifiStatusStore();
		const result: Record<string, CyberBrickDeviceWifiStatus> = {};
		for (const deviceId of deviceIds) {
			const status = stored[this.normalizeDeviceId(deviceId)];
			if (status) {
				result[this.normalizeDeviceId(deviceId)] = status;
			}
		}
		return result;
	}

	/** 記住板子目前連在哪個 Wi-Fi；值不合法就忽略，不影響上傳。 */
	async rememberDeviceWifiStatus(deviceId: string, status: CyberBrickDeviceWifiStatus): Promise<void> {
		const workspaceState = this.getWorkspaceState();
		const normalizedDeviceId = this.normalizeDeviceId(deviceId);
		const normalized = normalizeCyberBrickDeviceWifiStatus(status);
		if (!workspaceState || !normalizedDeviceId || !normalized) {
			return;
		}
		const stored = this.loadWifiStatusStore();
		// An older agent's health has no list: keep the last list and when it was read (spec 087).
		const previous = stored[normalizedDeviceId];
		if (!normalized.knownNetworks && previous?.knownNetworks) {
			normalized.knownNetworks = previous.knownNetworks;
			normalized.knownNetworksSeenAt = previous.knownNetworksSeenAt;
		}
		stored[normalizedDeviceId] = normalized;
		await workspaceState.update(this.getWifiStatusKey(), stored);
	}

	/**
	 * Update only the remembered network names of a board that already has a Wi-Fi status (spec 087),
	 * e.g. read over USB when "Add Wi-Fi" found the list full. Without a status nothing is stored, so
	 * the card does not start saying "not on Wi-Fi".
	 */
	async rememberDeviceKnownNetworks(
		deviceId: string,
		names: string[],
		seenAt: string,
		observedOverUsb?: { connected: boolean; ssid?: string }
	): Promise<void> {
		const workspaceState = this.getWorkspaceState();
		const normalizedDeviceId = this.normalizeDeviceId(deviceId);
		const knownNetworks = normalizeCyberBrickNetworkNames(names);
		const stored = this.loadWifiStatusStore();
		const previous = stored[normalizedDeviceId];
		if (!workspaceState || !knownNetworks) {
			return;
		}
		if (!previous) {
			// No earlier report: keep the list together with what USB just saw, so the
			// "choose one to replace" step has names to show (spec 087).
			if (observedOverUsb) {
				await this.rememberDeviceWifiStatus(normalizedDeviceId, {
					connected: observedOverUsb.connected,
					...(observedOverUsb.connected && observedOverUsb.ssid ? { ssid: observedOverUsb.ssid } : {}),
					source: 'usb',
					seenAt,
					knownNetworks,
				});
			}
			return;
		}
		stored[normalizedDeviceId] = { ...previous, knownNetworks, knownNetworksSeenAt: seenAt };
		await workspaceState.update(this.getWifiStatusKey(), stored);
	}

	private async forgetDeviceWifiStatus(deviceId: string): Promise<void> {
		const workspaceState = this.getWorkspaceState();
		const stored = this.loadWifiStatusStore();
		if (!workspaceState || !(deviceId in stored)) {
			return;
		}
		delete stored[deviceId];
		await workspaceState.update(this.getWifiStatusKey(), stored);
	}

	private loadWifiStatusStore(): Record<string, CyberBrickDeviceWifiStatus> {
		const raw = this.getWorkspaceState()?.get<unknown>(this.getWifiStatusKey(), undefined);
		const result: Record<string, CyberBrickDeviceWifiStatus> = {};
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
			return result;
		}
		for (const [deviceId, value] of Object.entries(raw as Record<string, unknown>)) {
			const normalized = normalizeCyberBrickDeviceWifiStatus(value);
			if (normalized) {
				result[deviceId] = normalized;
			}
		}
		return result;
	}

	private getWifiStatusKey(): string {
		return `${CYBERBRICK_WIFI_STATUS_STATE_KEY_PREFIX}.${this.getWorkspaceHash()}`;
	}

	async getSecretPresence(deviceId: string): Promise<CyberBrickSecretPresence> {
		const normalizedDeviceId = this.normalizeDeviceId(deviceId);
		const [wifiPassword, otaToken, pairingSecret] = await Promise.all([
			this.getDeviceSecret(normalizedDeviceId, 'wifiPassword'),
			this.getDeviceSecret(normalizedDeviceId, 'otaToken'),
			this.getDeviceSecret(normalizedDeviceId, 'pairingSecret'),
		]);
		return {
			deviceId: normalizedDeviceId,
			wifiPasswordSet: Boolean(wifiPassword),
			otaTokenSet: Boolean(otaToken),
			pairingSecretSet: Boolean(pairingSecret),
		};
	}

	async buildOtaReadinessStatus(deviceId?: string): Promise<OtaReadinessStatus> {
		const settings = await this.loadSettings();
		const checks: OtaReadinessCheck[] = [];
		const addCheck = (check: OtaReadinessCheck) => checks.push(check);

		const selectedDeviceId = this.normalizeDeviceId(deviceId || settings.primaryDeviceId || '');
		if (!selectedDeviceId) {
			addCheck({
				code: 'missing-primary-device',
				ok: false,
				message: 'No primary CyberBrick OTA target is selected.',
				nextActions: ['Pair a CyberBrick over USB, then select it as the primary OTA target.'],
			});
			return this.toReadinessStatus(undefined, checks);
		}

		const device = settings.pairedDevices.find(item => item.deviceId === selectedDeviceId);
		if (!device) {
			addCheck({
				code: 'missing-primary-device',
				ok: false,
				message: 'The selected CyberBrick is no longer paired.',
				nextActions: ['Select another paired device or run USB-first OTA setup again.'],
			});
			return this.toReadinessStatus(undefined, checks);
		}

		const otaToken = await this.getDeviceSecret(device.deviceId, 'otaToken');
		if (!otaToken) {
			addCheck({
				code: 'missing-ota-token',
				ok: false,
				message: 'The selected CyberBrick is missing its OTA token.',
				nextActions: ['Run USB-first OTA setup again for this CyberBrick.'],
			});
		}

		if (!device.lastKnownIp) {
			addCheck({
				code: 'missing-address',
				ok: false,
				message: 'The selected CyberBrick does not have a last-known IP address.',
				nextActions: ['Complete OTA setup while the CyberBrick is connected to Wi-Fi.'],
			});
		}

		if (checks.length === 0) {
			addCheck({ code: 'ok', ok: true, message: 'CyberBrick is ready for OTA upload.', nextActions: [] });
		}

		return this.toReadinessStatus(device, checks);
	}

	async getSelectedOtaDevice(deviceId?: string): Promise<PairedCyberBrickDevice | undefined> {
		const settings = await this.loadSettings();
		const selectedDeviceId = this.normalizeDeviceId(deviceId || settings.primaryDeviceId || '');
		return settings.pairedDevices.find(device => device.deviceId === selectedDeviceId);
	}

	normalizeSettings(raw: unknown): CyberBrickUploadSettings {
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
			return this.getDefaultSettings();
		}

		const shape = raw as LegacySettingsShape;
		const rawDevices = Array.isArray(shape.pairedDevices) ? shape.pairedDevices : Array.isArray(shape.devices) ? shape.devices : [];
		const pairedDevices = this.normalizeDevices(rawDevices);
		const primaryDeviceId = this.normalizeDeviceId(typeof shape.primaryDeviceId === 'string' ? shape.primaryDeviceId : '');
		const primaryExists = pairedDevices.some(device => device.deviceId === primaryDeviceId);

		// Schema v2 only; older data is reset but devices & primaryDeviceId are preserved when valid
		if (shape.schemaVersion !== CYBERBRICK_UPLOAD_SETTINGS_SCHEMA_VERSION) {
			return {
				...this.getDefaultSettings(),
				pairedDevices,
				...(primaryExists ? { primaryDeviceId } : {}),
			};
		}

		return {
			schemaVersion: CYBERBRICK_UPLOAD_SETTINGS_SCHEMA_VERSION,
			pairedDevices,
			...(primaryExists ? { primaryDeviceId } : {}),
		};
	}

	private getConfiguration(): Pick<vscode.WorkspaceConfiguration, 'get' | 'update'> {
		return this.configuration ?? vscode.workspace.getConfiguration(CYBERBRICK_UPLOAD_SETTINGS_SECTION, this.getWorkspaceUri());
	}

	private getWorkspaceState(): WorkspaceStateStore | undefined {
		return this.context.workspaceState as WorkspaceStateStore | undefined;
	}

	private loadFallbackSettings(): CyberBrickUploadSettings | undefined {
		const raw = this.getWorkspaceState()?.get<unknown>(this.getFallbackSettingsKey(), undefined);
		if (raw === undefined) {
			return undefined;
		}
		return this.normalizeSettings(raw);
	}

	private async saveFallbackSettings(settings: CyberBrickUploadSettings): Promise<void> {
		const workspaceState = this.getWorkspaceState();
		if (!workspaceState) {
			throw new Error('CyberBrick upload settings fallback storage is unavailable.');
		}
		await workspaceState.update(this.getFallbackSettingsKey(), settings);
		log('CyberBrick upload settings saved to workspaceState fallback', 'info', {
			pairedDeviceCount: settings.pairedDevices.length,
			primaryDeviceId: settings.primaryDeviceId,
		});
	}

	private async clearFallbackSettings(): Promise<void> {
		const workspaceState = this.getWorkspaceState();
		if (!workspaceState) {
			return;
		}
		await workspaceState.update(this.getFallbackSettingsKey(), undefined);
	}

	private getFallbackSettingsKey(): string {
		return `${CYBERBRICK_UPLOAD_SETTINGS_FALLBACK_STATE_KEY_PREFIX}.${this.getWorkspaceHash()}`;
	}

	private normalizeDevices(rawDevices: unknown[]): PairedCyberBrickDevice[] {
		const devices = new Map<string, PairedCyberBrickDevice>();
		for (const rawDevice of rawDevices) {
			if (!rawDevice || typeof rawDevice !== 'object' || Array.isArray(rawDevice)) {
				continue;
			}
			const device = this.normalizeDevice(rawDevice as Partial<PairedCyberBrickDevice>);
			if (device.deviceId) {
				devices.set(device.deviceId, device);
			}
		}
		return [...devices.values()];
	}

	private normalizeDevice(rawDevice: Partial<PairedCyberBrickDevice>): PairedCyberBrickDevice {
		const deviceId = this.normalizeDeviceId(rawDevice.deviceId || '');
		const now = this.nowIso();
		const friendlyName = normalizeCyberBrickFriendlyName(rawDevice.friendlyName, deviceId);
		const otaPort = this.normalizePort(rawDevice.otaPort);
		return {
			deviceId,
			friendlyName,
			createdAt: this.normalizeIsoDate(rawDevice.createdAt) || now,
			updatedAt: this.normalizeIsoDate(rawDevice.updatedAt) || now,
			otaPort,
			protocolVersion: CYBERBRICK_OTA_PROTOCOL_VERSION,
			...(this.normalizeOptionalString(rawDevice.lastKnownIp) ? { lastKnownIp: this.normalizeOptionalString(rawDevice.lastKnownIp) } : {}),
			...(this.normalizeIsoDate(rawDevice.lastSeenAt) ? { lastSeenAt: this.normalizeIsoDate(rawDevice.lastSeenAt) } : {}),
			...(this.normalizeIsoDate(rawDevice.lastSuccessfulUploadAt)
				? { lastSuccessfulUploadAt: this.normalizeIsoDate(rawDevice.lastSuccessfulUploadAt) }
				: {}),
			...(this.normalizeOptionalString(rawDevice.statusSummary)
				? { statusSummary: this.normalizeOptionalString(rawDevice.statusSummary) }
				: {}),
			...(this.normalizeOptionalString(rawDevice.agentVersion) ? { agentVersion: this.normalizeOptionalString(rawDevice.agentVersion) } : {}),
		};
	}

	private normalizePort(value: unknown): number {
		if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65535) {
			return CYBERBRICK_OTA_DEFAULT_PORT;
		}
		return value;
	}

	private normalizeIsoDate(value: unknown): string | undefined {
		if (typeof value !== 'string' || !value.trim()) {
			return undefined;
		}
		const date = new Date(value);
		return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
	}

	private normalizeOptionalString(value: unknown): string | undefined {
		return typeof value === 'string' && value.trim() ? value.trim() : undefined;
	}

	private normalizeDeviceId(deviceId: string): string {
		return deviceId.trim();
	}

	private nowIso(): string {
		return this.now().toISOString();
	}

	private getWorkspaceUriText(): string {
		if (typeof this.workspaceIdentity === 'string') {
			return this.workspaceIdentity;
		}

		const candidate = 'uri' in this.workspaceIdentity && this.workspaceIdentity.uri ? this.workspaceIdentity.uri : this.workspaceIdentity;
		const candidateToString = candidate.toString;
		if (typeof candidateToString === 'function' && candidateToString !== Object.prototype.toString) {
			return candidateToString.call(candidate);
		}
		if ('fsPath' in candidate && typeof candidate.fsPath === 'string') {
			return `file://${candidate.fsPath}`;
		}
		return String(candidate);
	}

	private getWorkspaceUri(): vscode.Uri | undefined {
		if (typeof this.workspaceIdentity === 'string') {
			return undefined;
		}
		if ('uri' in this.workspaceIdentity && this.workspaceIdentity.uri) {
			return this.workspaceIdentity.uri as vscode.Uri;
		}
		if ('fsPath' in this.workspaceIdentity && typeof this.workspaceIdentity.fsPath === 'string') {
			return this.workspaceIdentity as vscode.Uri;
		}
		return undefined;
	}

	private toReadinessStatus(device: PairedCyberBrickDevice | undefined, checks: OtaReadinessCheck[]): OtaReadinessStatus {
		const blockingChecks = checks.filter(check => !check.ok);
		return {
			ready: blockingChecks.length === 0,
			...(device ? { device } : {}),
			checks,
			blockingReasons: blockingChecks.map(check => check.code),
			nextActions: [...new Set(blockingChecks.flatMap(check => check.nextActions))],
		};
	}

	createUserError(code: Parameters<typeof createCyberBrickUploadError>[0], details?: string) {
		return createCyberBrickUploadError(code, undefined, { details });
	}
}
