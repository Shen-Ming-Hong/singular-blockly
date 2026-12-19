/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { log } from './logging';
import { Esp32OtaServiceFirmware, Esp32PlatformioRunner } from './esp32OtaServiceFirmware';
import { Esp32OtaSettingsService, mergeEsp32WifiNetworks, normalizeEsp32DeviceId, validateEsp32WifiNetwork } from './esp32OtaSettingsService';
import { Esp32OtaBoard, Esp32OtaError, Esp32WifiNetwork, esp32OtaMdnsHostname } from '../types/esp32Ota';

/** Setup milestones, in order (shown as the six-step progress card, like CyberBrick spec 064). */
export const ESP32_OTA_SETUP_STEPS = ['usb-selected', 'setup-flashed', 'identity-read', 'wifi-configured', 'program-restored', 'wifi-verified'] as const;
export type Esp32OtaSetupStep = (typeof ESP32_OTA_SETUP_STEPS)[number];

export const ESP32_OTA_CLEAR_STEPS = ['setup-flashed', 'identity-read', 'board-cleared', 'program-restored'] as const;
export type Esp32OtaClearStep = (typeof ESP32_OTA_CLEAR_STEPS)[number];

export interface Esp32OtaProvisionRequest {
	board: Esp32OtaBoard;
	port: string;
	network: Esp32WifiNetwork;
	friendlyName?: string;
}

export interface Esp32OtaProvisionResult {
	deviceId: string;
	ipAddress?: string;
	ssid?: string;
	/** False when the board stored the network but could not join it right now. */
	wifiConnected: boolean;
	programRestored: boolean;
}

export interface Esp32OtaProvisioningDeps {
	settings: Esp32OtaSettingsService;
	firmware: Esp32OtaServiceFirmware;
	/** Runs PlatformIO with the workspace's Core (ArduinoUploader.withPlatformio). */
	withPlatformio<T>(operation: (pio: Esp32PlatformioRunner) => Promise<T>): Promise<T>;
	/** USB-upload the current project (the runtime is injected when the project is paired). */
	restoreProgram(port: string): Promise<boolean>;
	/** Wait until the board answers health over Wi-Fi (after the program restarts). */
	verifyOverWifi(deviceId: string): Promise<{ ipAddress?: string; ssid?: string } | undefined>;
}

export class Esp32OtaProvisioningService {
	private running = false;

	constructor(private readonly deps: Esp32OtaProvisioningDeps) {}

	/** USB-first setup (FR-002). Afterwards uploads go over Wi-Fi whenever no USB board is plugged in. */
	async provision(request: Esp32OtaProvisionRequest, onStep?: (step: Esp32OtaSetupStep) => void): Promise<Esp32OtaProvisionResult> {
		const invalid = validateEsp32WifiNetwork(request.network);
		if (invalid) {
			throw new Esp32OtaError('wifi', invalid === 'ssid' ? 'Wi-Fi name is empty or too long' : 'Wi-Fi password must be 8 to 63 characters, or empty for an open network');
		}
		return this.exclusive(async () => {
			onStep?.('usb-selected');
			const { deviceId, ip, ssid, connected } = await this.deps.withPlatformio(async pio => {
				const flashedMac = await this.deps.firmware.flash(pio, request.board, request.port);
				onStep?.('setup-flashed');
				const [hello] = await this.deps.firmware.session(pio, request.port, [{ cmd: 'hello' }]);
				const id = normalizeEsp32DeviceId(hello.deviceId);
				if (!id || (flashedMac && id !== flashedMac)) {
					throw new Esp32OtaError('usb-device-mismatch');
				}
				onStep?.('identity-read');
				const token = await this.deps.settings.ensureToken(id);
				const networks = mergeEsp32WifiNetworks(request.network, await this.deps.settings.getNetworks(id));
				const [reply] = await this.deps.firmware.session(pio, request.port, [
					{ cmd: 'hello' },
					{ cmd: 'provision', nets: networks, token, host: esp32OtaMdnsHostname(id) },
				]).then(replies => replies.slice(1));
				if (!reply.ok && reply.error !== 'wifi') {
					throw new Esp32OtaError('serial', `Board could not save the Wi-Fi settings (${reply.error ?? 'unknown'})`);
				}
				await this.deps.settings.storeNetworks(id, networks);
				return { deviceId: id, ip: reply.ip, ssid: reply.ssid, connected: reply.ok === true };
			});
			await this.deps.settings.upsertDevice({ deviceId, board: request.board, ...(request.friendlyName ? { friendlyName: request.friendlyName } : {}) });
			if (ip) {await this.deps.settings.updateAddress(deviceId, { ipAddress: ip, ssid });}
			onStep?.('wifi-configured');

			const programRestored = await this.deps.restoreProgram(request.port);
			if (!programRestored) {
				log('[esp32-ota] setup saved, but the program could not be uploaded back over USB', 'warn', { deviceId });
				return { deviceId, ipAddress: ip, ssid, wifiConnected: connected, programRestored };
			}
			onStep?.('program-restored');

			const verified = connected ? await this.deps.verifyOverWifi(deviceId) : undefined;
			if (verified?.ipAddress) {
				await this.deps.settings.updateAddress(deviceId, { ipAddress: verified.ipAddress, ssid: verified.ssid });
				onStep?.('wifi-verified');
			}
			log('[esp32-ota] Wi-Fi upload set up', 'info', { deviceId, wifiConnected: Boolean(verified) });
			return { deviceId, ipAddress: verified?.ipAddress ?? ip, ssid: verified?.ssid ?? ssid, wifiConnected: Boolean(verified), programRestored };
		});
	}

	/**
	 * Clear Wi-Fi upload over USB (FR-012): wipe the board's NVS settings, forget the pairing and
	 * secrets, then upload the program back without the runtime. Refuses another student's board.
	 */
	async clear(board: Esp32OtaBoard, port: string, expectedDeviceId: string | undefined, onStep?: (step: Esp32OtaClearStep) => void): Promise<{ deviceId: string; programRestored: boolean }> {
		return this.exclusive(async () => {
			const deviceId = await this.deps.withPlatformio(async pio => {
				await this.deps.firmware.flash(pio, board, port);
				onStep?.('setup-flashed');
				const [hello] = await this.deps.firmware.session(pio, port, [{ cmd: 'hello' }]);
				const id = normalizeEsp32DeviceId(hello.deviceId);
				if (!id || (expectedDeviceId && id !== expectedDeviceId)) {
					throw new Esp32OtaError('usb-device-mismatch');
				}
				onStep?.('identity-read');
				const replies = await this.deps.firmware.session(pio, port, [{ cmd: 'hello' }, { cmd: 'clear' }]);
				if (!replies[1]?.ok) {throw new Esp32OtaError('serial');}
				return id;
			});
			await this.deps.settings.removeDevice(deviceId);
			onStep?.('board-cleared');
			const programRestored = await this.deps.restoreProgram(port);
			if (programRestored) {onStep?.('program-restored');}
			log('[esp32-ota] Wi-Fi upload cleared', 'info', { deviceId, programRestored });
			return { deviceId, programRestored };
		});
	}

	private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
		if (this.running) {throw new Esp32OtaError('serial', 'Another Wi-Fi setup is already running');}
		this.running = true;
		try {
			return await operation();
		} finally {
			this.running = false;
		}
	}
}
