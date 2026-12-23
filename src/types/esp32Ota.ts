/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/** ESP32 Wi-Fi (OTA) upload types (spec 086). Protocol: specs/086-esp32-ota/contracts/esp32-ota-protocol.md */

export const ESP32_OTA_BOARDS = ['esp32', 'supermini'] as const;
export type Esp32OtaBoard = (typeof ESP32_OTA_BOARDS)[number];

export const ESP32_OTA_PROTOCOL_VERSION = 1;
export const ESP32_OTA_RUNTIME_VERSION = '1.1.0';
export const ESP32_OTA_SERVICE_VERSION = '1.1.2';
export const ESP32_OTA_DEFAULT_PORT = 8266;
export const ESP32_OTA_MAX_NETWORKS = 5;
/** File the uploader writes into the project's src/ before each build of a paired project. */
export const ESP32_OTA_RUNTIME_FILENAME = 'singular_blockly_ota.cpp';
/** First line of the managed runtime file; the injector only deletes files that start with it. */
export const ESP32_OTA_RUNTIME_MARKER = '// Singular Blockly managed file: ESP32 Wi-Fi upload runtime.';

export function isEsp32OtaBoard(board: string | undefined): board is Esp32OtaBoard {
	return board !== undefined && (ESP32_OTA_BOARDS as readonly string[]).includes(board);
}

/** mDNS name the runtime announces: `sb-esp32-<last 6 hex of the MAC>`. */
export function esp32OtaMdnsHostname(deviceId: string): string {
	return `sb-esp32-${deviceId.toLowerCase().slice(-6)}`;
}

export interface PairedEsp32Device {
	/** Wi-Fi STA MAC, 12 lowercase hex characters. */
	deviceId: string;
	board: Esp32OtaBoard;
	friendlyName: string;
	lastKnownIp?: string;
	otaPort: number;
	runtimeVersion?: string;
	pairedAt: string;
	lastSeenAt?: string;
	ssid?: string;
	/** Network names the board last reported (spec 087). Never holds a password. */
	knownNetworks?: Esp32KnownNetworks;
}

/** What the board said it remembers, and when (spec 087). */
export interface Esp32KnownNetworks {
	/** Board order: the board tries them in this order. At most five. */
	ssids: string[];
	checkedAt: string;
	source: 'wifi' | 'usb';
}

export interface Esp32OtaSettings {
	schemaVersion: 1;
	/** Board that Wi-Fi uploads go to when no USB board is plugged in (same rule as CyberBrick). */
	primaryDeviceId?: string;
	devices: PairedEsp32Device[];
}

export interface Esp32WifiNetwork {
	ssid: string;
	password: string;
}

/** What the WebView may see: never a password or token. */
export interface Esp32OtaPanelState {
	board: Esp32OtaBoard;
	primaryDeviceId?: string;
	devices: Array<PairedEsp32Device & { hasToken: boolean }>;
}

export interface Esp32OtaHealth {
	deviceId?: string;
	runtime?: string;
	runtimeVersion?: string;
	protocolVersion?: number;
	board?: string;
	appSha256?: string;
	ipAddress?: string;
	ssid?: string;
	rssi?: number;
	/** Remembered network names (runtime 1.1.0+, spec 087). */
	nets?: string[];
}

export type Esp32OtaErrorCode =
	| 'not-paired'
	| 'missing-token'
	| 'offline'
	| 'auth'
	| 'device-mismatch'
	| 'protocol'
	| 'sha256'
	| 'firmware-too-large'
	| 'write'
	| 'timeout'
	| 'firmware-missing'
	| 'serial'
	| 'wifi'
	| 'usb-device-mismatch'
	/** The board already remembers five networks and none was chosen to replace (spec 087). */
	| 'wifi-full'
	/** Asked to join a remembered network the board no longer has (spec 087). */
	| 'wifi-not-remembered';

export class Esp32OtaError extends Error {
	constructor(
		public readonly code: Esp32OtaErrorCode,
		message?: string,
		/** For `wifi-full`: the names the board remembers, so the person can pick one to replace (spec 087). */
		public readonly nets?: string[]
	) {
		super(message ?? code);
		this.name = 'Esp32OtaError';
	}
}
