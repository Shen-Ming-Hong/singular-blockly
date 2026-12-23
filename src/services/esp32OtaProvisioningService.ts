/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { log } from './logging';
import { Esp32OtaServiceFirmware, Esp32PlatformioRunner } from './esp32OtaServiceFirmware';
import { Esp32OtaSettingsService, normalizeEsp32DeviceId, normalizeEsp32NetworkNames, validateEsp32WifiNetwork } from './esp32OtaSettingsService';
import { ESP32_OTA_MAX_NETWORKS, Esp32OtaBoard, Esp32OtaError, Esp32WifiNetwork, esp32OtaMdnsHostname } from '../types/esp32Ota';

/** Setup milestones, in order (shown as the six-step progress card, like CyberBrick spec 064). */
/** Second half of `setup-flashed`: compiling is over, esptool is writing to the board. Not counted as a step. */
export type Esp32OtaFlashPhase = 'setup-writing';

export const ESP32_OTA_SETUP_STEPS = ['usb-selected', 'setup-flashed', 'identity-read', 'wifi-configured', 'program-restored', 'wifi-verified'] as const;
export type Esp32OtaSetupStep = (typeof ESP32_OTA_SETUP_STEPS)[number] | Esp32OtaFlashPhase;

export const ESP32_OTA_CLEAR_STEPS = ['setup-flashed', 'identity-read', 'board-cleared', 'program-restored'] as const;
export type Esp32OtaClearStep = (typeof ESP32_OTA_CLEAR_STEPS)[number] | Esp32OtaFlashPhase;

export interface Esp32OtaProvisionRequest {
	board: Esp32OtaBoard;
	port: string;
	network: Esp32WifiNetwork;
	friendlyName?: string;
	/** "Add Wi-Fi" for a board already set up (spec 087): the USB board must be this one. */
	expectedDeviceId?: string;
	/** When the board already remembers five networks: the one the new network replaces. */
	replaceSsid?: string;
	/** Join `network.ssid` with the password the board already remembers; `network.password` is ignored. */
	useRemembered?: boolean;
}

/**
 * Would adding `ssid` (and dropping `replaceSsid`) go past the board's five networks? Mirrors the
 * setup firmware's merge so the extension can stop before writing (spec 087 FR-008).
 */
export function esp32NetworksWouldOverflow(current: string[], ssid: string, replaceSsid?: string): boolean {
	const kept = current.filter(name => name !== ssid && name !== replaceSsid);
	return kept.length + 1 > ESP32_OTA_MAX_NETWORKS;
}

export interface Esp32OtaProvisionResult {
	deviceId: string;
	ipAddress?: string;
	ssid?: string;
	/** False when the board stored the network but could not join it right now. */
	wifiConnected: boolean;
	/** The board joined the network of this request while on USB (false: it only answered on an older one, or on none). */
	joinedRequested: boolean;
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

/** One network the board saw while scanning (strongest first, one entry per name). */
export interface Esp32ScannedNetwork {
	ssid: string;
	rssi: number;
	secure: boolean;
}

/** Keep the strongest entry per Wi-Fi name and sort strongest first. */
export function summarizeEsp32Scan(networks: Esp32ScannedNetwork[] | undefined): Esp32ScannedNetwork[] {
	const best = new Map<string, Esp32ScannedNetwork>();
	for (const net of networks ?? []) {
		if (typeof net?.ssid !== 'string' || !net.ssid) {continue;}
		const rssi = Number.isFinite(net.rssi) ? net.rssi : -127;
		const current = best.get(net.ssid);
		if (!current || rssi > current.rssi) {best.set(net.ssid, { ssid: net.ssid, rssi, secure: net.secure !== false });}
	}
	return [...best.values()].sort((a, b) => b.rssi - a.rssi);
}

export class Esp32OtaProvisioningService {
	private running = false;
	/** The setup firmware is on this board after a scan, until setup, clear or release puts a program back. */
	private loaded: { board: Esp32OtaBoard; port: string; deviceId: string } | undefined;

	constructor(private readonly deps: Esp32OtaProvisioningDeps) {}

	/** USB-first setup (FR-002). Afterwards uploads go over Wi-Fi whenever no USB board is plugged in. */
	async provision(request: Esp32OtaProvisionRequest, onStep?: (step: Esp32OtaSetupStep) => void): Promise<Esp32OtaProvisionResult> {
		// A remembered network is joined with the password the board already has.
		const network = request.useRemembered ? { ssid: request.network.ssid, password: '' } : request.network;
		const invalid = validateEsp32WifiNetwork(network);
		if (invalid) {
			throw new Esp32OtaError('wifi', invalid === 'ssid' ? 'Wi-Fi name is empty or too long' : 'Wi-Fi password must be 8 to 63 characters, or empty for an open network');
		}
		if (request.useRemembered && !request.expectedDeviceId) {
			throw new Esp32OtaError('usb-device-mismatch');
		}
		return this.exclusive(async () => {
			onStep?.('usb-selected');
			const { deviceId, ip, ssid, connected, joinedRequested, nets } = await this.deps.withPlatformio(async pio => {
				const id = await this.loadSetupFirmware(pio, request.board, request.port, () => onStep?.('setup-writing'));
				if (request.expectedDeviceId && id !== request.expectedDeviceId) {
					throw new Esp32OtaError('usb-device-mismatch');
				}
				onStep?.('setup-flashed');
				// The board is the source of truth for its networks (spec 087): read them first so a
				// network another computer added is kept, and stop before writing when it is full.
				const [hello] = await this.deps.firmware.session(pio, request.port, [{ cmd: 'hello' }]);
				const onBoard = normalizeEsp32NetworkNames(hello?.nets);
				if (onBoard) {
					await this.deps.settings.recordKnownNetworks(id, onBoard, 'usb');
					if (request.useRemembered && !onBoard.includes(network.ssid)) {
						throw new Esp32OtaError('wifi-not-remembered', 'The board no longer remembers this Wi-Fi.');
					}
					if (esp32NetworksWouldOverflow(onBoard, network.ssid, request.replaceSsid)) {
						throw new Esp32OtaError('wifi-full', 'The board already remembers five Wi-Fi networks. Choose one to replace.', onBoard);
					}
				}
				onStep?.('identity-read');
				const token = await this.deps.settings.ensureToken(id);
				const [reply] = await this.deps.firmware.session(pio, request.port, [
					{ cmd: 'hello' },
					{ cmd: 'provision', nets: [network], token, host: esp32OtaMdnsHostname(id), ...(request.replaceSsid ? { replace: request.replaceSsid } : {}), ...(request.useRemembered ? { remembered: true as const } : {}) },
				]).then(replies => replies.slice(1));
				if (reply?.error === 'full') {
					await this.deps.settings.recordKnownNetworks(id, reply.nets, 'usb');
					throw new Esp32OtaError('wifi-full', 'The board already remembers five Wi-Fi networks. Choose one to replace.', normalizeEsp32NetworkNames(reply.nets));
				}
				if (reply?.error === 'unknown') {
					throw new Esp32OtaError('wifi-not-remembered', 'The board no longer remembers this Wi-Fi.');
				}
				if (!reply?.ok && reply?.error !== 'wifi') {
					throw new Esp32OtaError('serial', `Board could not save the Wi-Fi settings (${reply?.error ?? 'unknown'})`);
				}
				return { deviceId: id, ip: reply.ip, ssid: reply.ssid, connected: reply.ok === true, joinedRequested: reply.ok === true && reply.ssid === request.network.ssid, nets: reply.nets };
			});
			this.loaded = undefined;
			// Adding a network to a board keeps the Wi-Fi upload target as it was (spec 087).
			await this.deps.settings.upsertDevice(
				{ deviceId, board: request.board, ...(request.friendlyName ? { friendlyName: request.friendlyName } : {}) },
				{ makePrimary: !request.expectedDeviceId }
			);
			await this.deps.settings.recordKnownNetworks(deviceId, nets, 'usb');
			if (ip) {await this.deps.settings.updateAddress(deviceId, { ipAddress: ip, ssid });}
			onStep?.('wifi-configured');

			const programRestored = await this.deps.restoreProgram(request.port);
			if (!programRestored) {
				log('[esp32-ota] setup saved, but the program could not be uploaded back over USB', 'warn', { deviceId });
				return { deviceId, ipAddress: ip, ssid, wifiConnected: connected, joinedRequested, programRestored };
			}
			onStep?.('program-restored');

			const verified = connected ? await this.deps.verifyOverWifi(deviceId) : undefined;
			if (verified?.ipAddress) {
				await this.deps.settings.updateAddress(deviceId, { ipAddress: verified.ipAddress, ssid: verified.ssid });
				onStep?.('wifi-verified');
			}
			log('[esp32-ota] Wi-Fi upload set up', 'info', { deviceId, wifiConnected: Boolean(verified), joinedRequested });
			return { deviceId, ipAddress: verified?.ipAddress ?? ip, ssid: verified?.ssid ?? ssid, wifiConnected: Boolean(verified), joinedRequested, programRestored };
		});
	}

	/**
	 * Clear Wi-Fi upload over USB (FR-012): wipe the board's NVS settings, forget the pairing and
	 * secrets, then upload the program back without the runtime. Refuses another student's board.
	 */
	async clear(board: Esp32OtaBoard, port: string, expectedDeviceId: string | undefined, onStep?: (step: Esp32OtaClearStep) => void): Promise<{ deviceId: string; programRestored: boolean }> {
		return this.exclusive(async () => {
			const deviceId = await this.deps.withPlatformio(async pio => {
				await this.deps.firmware.flash(pio, board, port, () => onStep?.('setup-writing'));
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
			this.loaded = undefined;
			await this.deps.settings.removeDevice(deviceId);
			onStep?.('board-cleared');
			const programRestored = await this.deps.restoreProgram(port);
			if (programRestored) {onStep?.('program-restored');}
			log('[esp32-ota] Wi-Fi upload cleared', 'info', { deviceId, programRestored });
			return { deviceId, programRestored };
		});
	}

	/**
	 * Scan nearby Wi-Fi from the board (like CyberBrick). An Arduino board runs the student's program,
	 * so the setup firmware goes on first; setup then reuses it instead of flashing again.
	 */
	async scan(board: Esp32OtaBoard, port: string, onStep?: (step: Esp32OtaFlashPhase | 'setup-flashed') => void): Promise<{ deviceId: string; networks: Esp32ScannedNetwork[] }> {
		return this.exclusive(() =>
			this.deps.withPlatformio(async pio => {
				const deviceId = await this.loadSetupFirmware(pio, board, port, () => onStep?.('setup-writing'));
				onStep?.('setup-flashed');
				const replies = await this.deps.firmware.session(pio, port, [{ cmd: 'hello' }, { cmd: 'scan' }]);
				const reply = replies[1];
				if (!reply?.ok) {throw new Esp32OtaError('serial', 'The board could not scan Wi-Fi');}
				return { deviceId, networks: summarizeEsp32Scan(reply.networks) };
			})
		);
	}

	/** True when a scan left the setup firmware on the board at this port. */
	hasSetupFirmware(port?: string): boolean {
		return Boolean(this.loaded && (port === undefined || this.loaded.port === port));
	}

	/** The dialog closed after a scan without setup: put the student's program back over USB. */
	async release(): Promise<boolean> {
		const loaded = this.loaded;
		if (!loaded) {return true;}
		return this.exclusive(async () => {
			const restored = await this.deps.restoreProgram(loaded.port);
			this.loaded = undefined;
			log('[esp32-ota] setup firmware released', 'info', { deviceId: loaded.deviceId, programRestored: restored });
			return restored;
		});
	}

	/** Make sure the setup firmware runs on the board at `port` and return its ID. */
	private async loadSetupFirmware(pio: Esp32PlatformioRunner, board: Esp32OtaBoard, port: string, onWriting: () => void): Promise<string> {
		const reuse = this.loaded && this.loaded.board === board && this.loaded.port === port ? this.loaded : undefined;
		if (reuse) {
			try {
				const [hello] = await this.deps.firmware.session(pio, port, [{ cmd: 'hello' }]);
				const id = normalizeEsp32DeviceId(hello.deviceId);
				if (id) {
					this.loaded = { board, port, deviceId: id };
					return id;
				}
			} catch {
				// The board was swapped or reset into another program: flash the setup firmware again.
			}
		}
		const flashedMac = await this.deps.firmware.flash(pio, board, port, onWriting);
		const [hello] = await this.deps.firmware.session(pio, port, [{ cmd: 'hello' }]);
		const id = normalizeEsp32DeviceId(hello.deviceId);
		if (!id || (flashedMac && id !== flashedMac)) {
			throw new Esp32OtaError('usb-device-mismatch');
		}
		this.loaded = { board, port, deviceId: id };
		return id;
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
