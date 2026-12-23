/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as crypto from 'crypto';
import { log } from './logging';
import {
	ESP32_OTA_DEFAULT_PORT,
	ESP32_OTA_MAX_NETWORKS,
	Esp32KnownNetworks,
	Esp32OtaBoard,
	Esp32OtaPanelState,
	Esp32OtaSettings,
	Esp32WifiNetwork,
	PairedEsp32Device,
	isEsp32OtaBoard,
} from '../types/esp32Ota';

/** VS Code storage the service needs (vscode.Memento / SecretStorage compatible). */
export interface Esp32OtaStateStore {
	get<T>(key: string, defaultValue?: T): T | undefined;
	update(key: string, value: unknown): Thenable<void> | Promise<void>;
}
export interface Esp32OtaSecretStore {
	get(key: string): Thenable<string | undefined> | Promise<string | undefined>;
	store(key: string, value: string): Thenable<void> | Promise<void>;
	delete(key: string): Thenable<void> | Promise<void>;
}

const STATE_KEY_PREFIX = 'singular-blockly.esp32Ota.settings';
const SECRET_KEY_PREFIX = 'singular-blockly.esp32Ota';
const DEVICE_ID_PATTERN = /^[0-9a-f]{12}$/;
const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const FRIENDLY_NAME_MAX_LENGTH = 40;
const SSID_MAX_BYTES = 32;
const PASSWORD_MAX_BYTES = 63;
/** Refresh the "last checked" time of an unchanged list at most once a minute. */
const KNOWN_NETWORKS_REFRESH_MS = 60_000;

/** Board-reported or user-typed MAC in any common shape → 12 lowercase hex, or undefined. */
export function normalizeEsp32DeviceId(value: unknown): string | undefined {
	if (typeof value !== 'string') {return undefined;}
	const compact = value.trim().toLowerCase().replace(/[:-]/g, '');
	return DEVICE_ID_PATTERN.test(compact) ? compact : undefined;
}

export function defaultEsp32FriendlyName(board: Esp32OtaBoard, deviceId: string): string {
	return `${board === 'supermini' ? 'Super Mini' : 'ESP32'} ${deviceId.slice(-4).toUpperCase()}`;
}

/** Wi-Fi limits from 802.11 / WPA2: SSID up to 32 bytes, passphrase empty (open) or 8–63 bytes. */
export function validateEsp32WifiNetwork(network: Esp32WifiNetwork): 'ssid' | 'password' | undefined {
	const ssidBytes = Buffer.byteLength(network.ssid, 'utf8');
	if (!network.ssid.trim() || ssidBytes > SSID_MAX_BYTES) {return 'ssid';}
	const passwordBytes = Buffer.byteLength(network.password, 'utf8');
	if (passwordBytes > PASSWORD_MAX_BYTES || (passwordBytes > 0 && passwordBytes < 8)) {return 'password';}
	return undefined;
}

/** Newest first, de-duplicated by SSID, at most five (same rule as CyberBrick, spec 081). */
export function mergeEsp32WifiNetworks(newest: Esp32WifiNetwork, remembered: Esp32WifiNetwork[]): Esp32WifiNetwork[] {
	return [newest, ...remembered.filter(network => network.ssid !== newest.ssid)].slice(0, ESP32_OTA_MAX_NETWORKS);
}

/**
 * Network names a board reported (spec 087): strip control characters, drop empty and repeated
 * names, keep board order, at most five. Returns undefined when the value is not a list.
 */
export function normalizeEsp32NetworkNames(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) {return undefined;}
	const names: string[] = [];
	for (const item of value) {
		if (typeof item !== 'string') {continue;}
		const name = item.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 64);
		if (name.trim() && !names.includes(name)) {names.push(name);}
		if (names.length >= ESP32_OTA_MAX_NETWORKS) {break;}
	}
	return names;
}

function normalizeKnownNetworks(value: unknown): Esp32KnownNetworks | undefined {
	if (!value || typeof value !== 'object') {return undefined;}
	const raw = value as Partial<Esp32KnownNetworks>;
	const ssids = normalizeEsp32NetworkNames(raw.ssids);
	if (!ssids || typeof raw.checkedAt !== 'string' || Number.isNaN(Date.parse(raw.checkedAt))) {return undefined;}
	return { ssids, checkedAt: new Date(Date.parse(raw.checkedAt)).toISOString(), source: raw.source === 'wifi' ? 'wifi' : 'usb' };
}

export class Esp32OtaSettingsService {
	constructor(
		private readonly workspaceState: Esp32OtaStateStore,
		private readonly secrets: Esp32OtaSecretStore,
		private readonly workspaceUriText: string,
		private readonly now: () => Date = () => new Date()
	) {}

	private get workspaceHash(): string {
		return crypto.createHash('sha256').update(this.workspaceUriText).digest('hex').slice(0, 16);
	}

	private secretKey(deviceId: string, kind: 'otaToken' | 'wifiNetworks'): string {
		return `${SECRET_KEY_PREFIX}.${this.workspaceHash}.${deviceId}.${kind}`;
	}

	async load(): Promise<Esp32OtaSettings> {
		return this.normalize(this.workspaceState.get<unknown>(`${STATE_KEY_PREFIX}.${this.workspaceHash}`));
	}

	private async save(settings: Esp32OtaSettings): Promise<Esp32OtaSettings> {
		const next = this.normalize(settings);
		await this.workspaceState.update(`${STATE_KEY_PREFIX}.${this.workspaceHash}`, next);
		log('[esp32-ota] settings saved', 'info', { deviceCount: next.devices.length });
		return next;
	}

	async primaryDevice(): Promise<PairedEsp32Device | undefined> {
		const settings = await this.load();
		return settings.devices.find(device => device.deviceId === settings.primaryDeviceId);
	}

	/** True when builds for this board should carry the OTA runtime. */
	async isPaired(board: string): Promise<boolean> {
		const device = await this.primaryDevice();
		return device !== undefined && device.board === board && (await this.getToken(device.deviceId)) !== undefined;
	}

	async upsertDevice(device: Pick<PairedEsp32Device, 'deviceId' | 'board'> & Partial<PairedEsp32Device>, options: { makePrimary?: boolean } = {}): Promise<Esp32OtaSettings> {
		const current = await this.load();
		const existing = current.devices.find(item => item.deviceId === device.deviceId);
		const merged: PairedEsp32Device = {
			otaPort: ESP32_OTA_DEFAULT_PORT,
			friendlyName: defaultEsp32FriendlyName(device.board, device.deviceId),
			pairedAt: this.now().toISOString(),
			...existing,
			...device,
		};
		const devices = [merged, ...current.devices.filter(item => item.deviceId !== device.deviceId)];
		const makePrimary = options.makePrimary !== false || !current.primaryDeviceId;
		return this.save({ ...current, devices, primaryDeviceId: makePrimary ? device.deviceId : current.primaryDeviceId });
	}

	async updateAddress(deviceId: string, update: { ipAddress?: string; ssid?: string; runtimeVersion?: string }): Promise<void> {
		const current = await this.load();
		const device = current.devices.find(item => item.deviceId === deviceId);
		if (!device) {return;}
		if (update.ipAddress && IPV4_PATTERN.test(update.ipAddress)) {device.lastKnownIp = update.ipAddress;}
		if (update.ssid !== undefined) {device.ssid = update.ssid.slice(0, 64);}
		if (update.runtimeVersion) {device.runtimeVersion = update.runtimeVersion.slice(0, 16);}
		device.lastSeenAt = this.now().toISOString();
		await this.save(current);
	}

	/**
	 * Remember the network names the board reported over Wi-Fi (health) or USB (setup firmware),
	 * spec 087. Only names and the time are kept; the board is the source of truth.
	 */
	async recordKnownNetworks(deviceId: string, names: unknown, source: 'wifi' | 'usb'): Promise<void> {
		const ssids = normalizeEsp32NetworkNames(names);
		if (!ssids) {return;}
		const current = await this.load();
		const device = current.devices.find(item => item.deviceId === deviceId);
		if (!device) {return;}
		const previous = device.knownNetworks;
		const checkedAt = this.now().toISOString();
		// Health runs every few seconds: rewrite settings only when the list changed or the time is stale.
		if (previous && previous.ssids.join('\n') === ssids.join('\n') && previous.source === source && Date.parse(checkedAt) - Date.parse(previous.checkedAt) < KNOWN_NETWORKS_REFRESH_MS) {
			return;
		}
		device.knownNetworks = { ssids, checkedAt, source };
		await this.save(current);
	}

	async rename(deviceId: string, friendlyName: string): Promise<void> {
		const current = await this.load();
		const device = current.devices.find(item => item.deviceId === deviceId);
		const trimmed = friendlyName.trim().slice(0, FRIENDLY_NAME_MAX_LENGTH);
		if (!device || !trimmed) {return;}
		device.friendlyName = trimmed;
		await this.save(current);
	}

	/** Make another paired board the Wi-Fi upload target (like CyberBrick's "Use for Wi-Fi upload"). */
	async setPrimary(deviceId: string): Promise<void> {
		const current = await this.load();
		if (!current.devices.some(device => device.deviceId === deviceId)) {return;}
		await this.save({ ...current, primaryDeviceId: deviceId });
	}

	/** Forget the board and its secrets. */
	async removeDevice(deviceId: string): Promise<Esp32OtaSettings> {
		const current = await this.load();
		await Promise.all([this.secrets.delete(this.secretKey(deviceId, 'otaToken')), this.secrets.delete(this.secretKey(deviceId, 'wifiNetworks'))]);
		const devices = current.devices.filter(item => item.deviceId !== deviceId);
		const wasPrimary = current.primaryDeviceId === deviceId;
		return this.save({
			...current,
			devices,
			primaryDeviceId: wasPrimary ? devices[0]?.deviceId : current.primaryDeviceId,
		});
	}

	async getToken(deviceId: string): Promise<string | undefined> {
		return (await this.secrets.get(this.secretKey(deviceId, 'otaToken'))) || undefined;
	}

	/** Reuse the board's token when it has one so a re-setup does not lock out other copies of the project. */
	async ensureToken(deviceId: string): Promise<string> {
		const existing = await this.getToken(deviceId);
		if (existing) {return existing;}
		const token = crypto.randomBytes(32).toString('hex');
		await this.secrets.store(this.secretKey(deviceId, 'otaToken'), token);
		return token;
	}

	async getNetworks(deviceId: string): Promise<Esp32WifiNetwork[]> {
		const raw = await this.secrets.get(this.secretKey(deviceId, 'wifiNetworks'));
		if (!raw) {return [];}
		try {
			const parsed = JSON.parse(raw);
			return Array.isArray(parsed)
				? parsed.filter((item): item is Esp32WifiNetwork => typeof item?.ssid === 'string' && typeof item?.password === 'string').slice(0, ESP32_OTA_MAX_NETWORKS)
				: [];
		} catch {
			return [];
		}
	}

	async storeNetworks(deviceId: string, networks: Esp32WifiNetwork[]): Promise<void> {
		await this.secrets.store(this.secretKey(deviceId, 'wifiNetworks'), JSON.stringify(networks.slice(0, ESP32_OTA_MAX_NETWORKS)));
	}

	async buildPanelState(board: Esp32OtaBoard): Promise<Esp32OtaPanelState> {
		const settings = await this.load();
		const devices = await Promise.all(settings.devices.map(async device => {
			// Boards set up before spec 087 have no reported list yet: show what this computer sent them,
			// dated when the board was last seen, until the board reports its own list.
			let knownNetworks = device.knownNetworks;
			if (!knownNetworks) {
				const legacy = (await this.getNetworks(device.deviceId)).map(network => network.ssid);
				if (legacy.length > 0) {
					knownNetworks = { ssids: legacy, checkedAt: device.lastSeenAt ?? device.pairedAt, source: 'usb' };
				}
			}
			return {
				...device,
				...(knownNetworks ? { knownNetworks } : {}),
				hasToken: (await this.getToken(device.deviceId)) !== undefined,
			};
		}));
		return { board, primaryDeviceId: settings.primaryDeviceId, devices };
	}

	private normalize(raw: unknown): Esp32OtaSettings {
		const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Esp32OtaSettings>;
		const devices: PairedEsp32Device[] = [];
		for (const item of Array.isArray(value.devices) ? value.devices : []) {
			const deviceId = normalizeEsp32DeviceId(item?.deviceId);
			if (!deviceId || !isEsp32OtaBoard(item?.board) || devices.some(device => device.deviceId === deviceId)) {continue;}
			devices.push({
				deviceId,
				board: item.board,
				friendlyName: typeof item.friendlyName === 'string' && item.friendlyName.trim()
					? item.friendlyName.trim().slice(0, FRIENDLY_NAME_MAX_LENGTH)
					: defaultEsp32FriendlyName(item.board, deviceId),
				lastKnownIp: typeof item.lastKnownIp === 'string' && IPV4_PATTERN.test(item.lastKnownIp) ? item.lastKnownIp : undefined,
				otaPort: Number.isInteger(item.otaPort) && item.otaPort > 0 && item.otaPort < 65536 ? item.otaPort : ESP32_OTA_DEFAULT_PORT,
				runtimeVersion: typeof item.runtimeVersion === 'string' ? item.runtimeVersion : undefined,
				pairedAt: typeof item.pairedAt === 'string' ? item.pairedAt : this.now().toISOString(),
				lastSeenAt: typeof item.lastSeenAt === 'string' ? item.lastSeenAt : undefined,
				ssid: typeof item.ssid === 'string' ? item.ssid : undefined,
				knownNetworks: normalizeKnownNetworks(item.knownNetworks),
			});
		}
		const primaryDeviceId = devices.some(device => device.deviceId === value.primaryDeviceId) ? value.primaryDeviceId : undefined;
		return {
			schemaVersion: 1,
			primaryDeviceId,
			devices,
		};
	}
}
