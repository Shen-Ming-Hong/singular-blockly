/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { promises as fsp } from 'fs';
import * as path from 'path';
import { log } from '../services/logging';
import type { ArduinoUploader, Esp32OtaBuildHooks } from '../services/arduinoUploader';
import { Esp32OtaRuntimeInjector } from '../services/esp32OtaRuntimeInjector';
import { Esp32OtaSettingsService, type Esp32OtaSecretStore, type Esp32OtaStateStore } from '../services/esp32OtaSettingsService';
import { Esp32OtaServiceFirmware } from '../services/esp32OtaServiceFirmware';
import { Esp32OtaProvisioningService } from '../services/esp32OtaProvisioningService';
import { Esp32OtaUploader } from '../services/esp32OtaUploader';
import { Esp32OtaError, isEsp32OtaBoard, type Esp32OtaBoard } from '../types/esp32Ota';
import type { ArduinoUploadRequest } from '../types/arduino';

export interface Esp32OtaControllerDeps {
	workspaceRoot: string;
	workspaceUriText: string;
	workspaceState: Esp32OtaStateStore;
	secrets: Esp32OtaSecretStore;
	/** Installed extension's resources/esp32-ota folder. */
	resourceRoot: string;
	/** Global storage folder for the setup firmware builds. */
	workRoot: string;
	post(message: Record<string, unknown>): void;
	createArduinoUploader(): ArduinoUploader;
	/** True when a USB board is plugged in (or detection is unavailable): then uploads stay on USB. */
	usbBoardPresent(): Promise<boolean>;
}

/** Fields the WebView sends for the program to put back on the board after setup or clear. */
interface ProgramPayload {
	code?: unknown;
	lib_deps?: unknown;
	build_flags?: unknown;
	lib_ldf_mode?: unknown;
}

const asString = (value: unknown, max = 256): string => (typeof value === 'string' ? value.slice(0, max) : '');
const asStringArray = (value: unknown): string[] | undefined =>
	Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 64) : undefined;

/**
 * Extension Host side of ESP32 Wi-Fi upload (spec 086): builds the services, gives ArduinoUploader
 * its hooks, and answers the `esp32Ota*` WebView messages. Passwords and tokens never go back to
 * the WebView or into logs.
 */
export class Esp32OtaMessageController {
	readonly settings: Esp32OtaSettingsService;
	readonly uploader: Esp32OtaUploader;
	private readonly injector: Esp32OtaRuntimeInjector;
	private readonly provisioning: Esp32OtaProvisioningService;
	/** Program and request of the setup or clear that is running (the service runs one at a time). */
	private pending: { program?: ArduinoUploadRequest; requestId: unknown; verify: boolean } = { requestId: undefined, verify: false };
	private busy = false;

	constructor(private readonly deps: Esp32OtaControllerDeps) {
		this.settings = new Esp32OtaSettingsService(deps.workspaceState, deps.secrets, deps.workspaceUriText);
		this.uploader = new Esp32OtaUploader(this.settings, { readFile: filePath => fsp.readFile(filePath) });
		this.injector = new Esp32OtaRuntimeInjector(
			{
				readFile: (filePath, encoding) => fsp.readFile(filePath, encoding),
				writeFile: (filePath, content) => fsp.writeFile(filePath, content),
				unlink: filePath => fsp.unlink(filePath),
				mkdir: (dirPath, options) => fsp.mkdir(dirPath, options),
			},
			() => fsp.readFile(path.join(deps.resourceRoot, 'runtime', 'singular_blockly_ota.cpp'), 'utf8')
		);
		const firmware = new Esp32OtaServiceFirmware({
			workRoot: deps.workRoot,
			resourceRoot: deps.resourceRoot,
			fileSystem: {
				readFile: (filePath, encoding) => fsp.readFile(filePath, encoding),
				writeFile: (filePath, content) => fsp.writeFile(filePath, content),
				mkdir: (dirPath, options) => fsp.mkdir(dirPath, options),
			},
		});
		this.provisioning = new Esp32OtaProvisioningService({
			settings: this.settings,
			firmware,
			withPlatformio: operation => this.deps.createArduinoUploader().withPlatformio(operation),
			restoreProgram: () => this.restoreProgram(this.pending.program, this.pending.requestId),
			verifyOverWifi: async deviceId => {
				if (!this.pending.verify) {return undefined;}
				const health = await this.uploader.waitForBoard(30_000, deviceId, { sameNetworkOnly: true });
				return health ? { ipAddress: health.ipAddress, ssid: health.ssid } : undefined;
			},
		});
	}

	/** Hooks ArduinoUploader calls during every Arduino build and upload. */
	buildHooks(): Esp32OtaBuildHooks {
		return {
			beforeBuild: async board => {
				await this.injector.apply(this.deps.workspaceRoot, board, isEsp32OtaBoard(board) && (await this.settings.isPaired(board)));
			},
			wifiTarget: async board => isEsp32OtaBoard(board) && (await this.settings.isPaired(board)) && !(await this.deps.usbBoardPresent()),
			findBoard: async () => {
				try {
					return (await this.uploader.checkOnline({ timeoutMs: 1500, rediscover: true }))?.reachable === true;
				} catch {
					return false;
				}
			},
			afterUsbUpload: board => {
				void (async () => {
					if (!isEsp32OtaBoard(board) || this.busy || !(await this.settings.isPaired(board))) {return;}
					// 板子用 USB 燒完會重新開機連 Wi-Fi：先在記得的 IP 等一下，沒回應再在區網找，記下它現在的位址
					const health = await this.uploader.waitForBoard(12_000);
					log('[esp32-ota] address after USB upload', 'info', { found: Boolean(health) });
					await this.postState(undefined, board);
				})().catch(() => undefined);
			},
			push: async (firmwarePath, onProgress) => {
				const result = await this.uploader.upload(firmwarePath, onProgress);
				// 上傳已算完成；新程式有沒有正常開機在背景確認，有問題才另外提醒（比照 CyberBrick）
				void result.bootCheck?.then(status => {
					this.deps.post({ command: 'esp32OtaBootResult', success: status === 'ok', payload: { status } });
				}).catch(() => undefined);
			},
		};
	}

	/** Returns true when the message was an ESP32 OTA message. */
	async handle(message: { command?: string; requestId?: unknown; payload?: Record<string, unknown> }): Promise<boolean> {
		const payload = message.payload ?? {};
		const board = asString(payload.board, 16);
		switch (message.command) {
			case 'esp32OtaStateRequest':
				await this.postState(message.requestId, board);
				return true;
			case 'esp32OtaProvisionRequest':
				await this.runProvision(message.requestId, payload);
				return true;
			case 'esp32OtaClearRequest':
				await this.runClear(message.requestId, payload);
				return true;
			case 'esp32OtaScanRequest':
				await this.runScan(message.requestId, payload);
				return true;
			case 'esp32OtaReleaseRequest':
				await this.runRelease(message.requestId, payload);
				return true;
			case 'esp32OtaWifiCheckRequest':
				await this.runWifiCheck(message.requestId, board, payload.rediscover === true);
				return true;
			case 'esp32OtaSelectRequest':
				await this.settings.setPrimary(asString(payload.deviceId, 12));
				await this.postState(message.requestId, board);
				return true;
			case 'esp32OtaRenameRequest':
				await this.settings.rename(asString(payload.deviceId, 12), asString(payload.friendlyName, 80));
				await this.postState(message.requestId, board);
				return true;
			case 'esp32OtaForgetRequest':
				// Forget only on this computer; the board keeps its settings until cleared over USB.
				await this.settings.removeDevice(asString(payload.deviceId, 12));
				await this.postState(message.requestId, board);
				return true;
			default:
				return false;
		}
	}

	/** Toolbar status: is the paired board answering over Wi-Fi right now? Skipped while USB work runs. */
	private async runWifiCheck(requestId: unknown, board: string, rediscover: boolean): Promise<void> {
		if (!isEsp32OtaBoard(board) || this.busy) {
			this.deps.post({ command: 'esp32OtaWifiCheckResult', requestId, success: false, payload: { skipped: true } });
			return;
		}
		try {
			const result = await this.uploader.checkOnline({ timeoutMs: 1500, rediscover });
			this.deps.post({
				command: 'esp32OtaWifiCheckResult',
				requestId,
				success: true,
				payload: { board, deviceId: result?.deviceId, reachable: result?.reachable === true, busy: result?.busy === true, ssid: result?.ssid, rssi: result?.rssi },
			});
		} catch {
			this.deps.post({ command: 'esp32OtaWifiCheckResult', requestId, success: true, payload: { board, reachable: false } });
		}
	}

	private async postState(requestId: unknown, board: string): Promise<void> {
		if (!isEsp32OtaBoard(board)) {return;}
		this.deps.post({ command: 'esp32OtaState', requestId, payload: await this.settings.buildPanelState(board) });
	}

	private programRequest(board: Esp32OtaBoard, port: string, payload: ProgramPayload): ArduinoUploadRequest | undefined {
		const code = asString(payload.code, 2_000_000);
		if (!code) {return undefined;}
		return {
			code,
			board,
			port,
			lib_deps: asStringArray(payload.lib_deps),
			build_flags: asStringArray(payload.build_flags),
			lib_ldf_mode: asString(payload.lib_ldf_mode, 32) || undefined,
		};
	}

	/** USB-upload the student's program back after setup or clear (the setup firmware replaced it). */
	private async restoreProgram(request: ArduinoUploadRequest | undefined, requestId: unknown): Promise<boolean> {
		if (!request) {return false;}
		const uploader = this.deps.createArduinoUploader();
		const result = await uploader.upload(request, progress => {
			this.deps.post({ command: 'esp32OtaProgramProgress', requestId, payload: { progress: progress.progress } });
		});
		return result.success;
	}

	private async runProvision(requestId: unknown, payload: Record<string, unknown>): Promise<void> {
		const board = asString(payload.board, 16);
		const port = asString(payload.port, 256);
		if (!isEsp32OtaBoard(board) || !port) {
			this.postFailure('esp32OtaProvisionResult', requestId, new Esp32OtaError('serial', 'Choose the USB port first'));
			return;
		}
		if (this.busy) {
			this.postFailure('esp32OtaProvisionResult', requestId, new Esp32OtaError('serial', 'Another Wi-Fi setup is already running'));
			return;
		}
		this.busy = true;
		this.pending = { program: this.programRequest(board, port, payload), requestId, verify: true };
		try {
			const result = await this.provisioning.provision(
				{
					board,
					port,
					network: { ssid: asString(payload.ssid, 64), password: asString(payload.password, 128) },
					friendlyName: asString(payload.friendlyName, 80) || undefined,
					expectedDeviceId: asString(payload.deviceId, 12) || undefined,
					replaceSsid: asString(payload.replaceSsid, 64) || undefined,
					useRemembered: payload.useRemembered === true,
				},
				step => this.deps.post({ command: 'esp32OtaSetupProgress', requestId, payload: { step } })
			);
			this.deps.post({ command: 'esp32OtaProvisionResult', requestId, success: true, payload: result });
		} catch (error) {
			this.postFailure('esp32OtaProvisionResult', requestId, error);
		} finally {
			this.busy = false;
		}
		await this.postState(requestId, board);
	}

	private async runScan(requestId: unknown, payload: Record<string, unknown>): Promise<void> {
		const board = asString(payload.board, 16);
		const port = asString(payload.port, 256);
		if (!isEsp32OtaBoard(board) || !port) {
			this.postFailure('esp32OtaScanResult', requestId, new Esp32OtaError('serial', 'Choose the USB port first'));
			return;
		}
		if (this.busy) {
			this.postFailure('esp32OtaScanResult', requestId, new Esp32OtaError('serial', 'Another Wi-Fi setup is already running'));
			return;
		}
		this.busy = true;
		try {
			const result = await this.provisioning.scan(board, port, step => this.deps.post({ command: 'esp32OtaScanProgress', requestId, payload: { step } }));
			this.deps.post({ command: 'esp32OtaScanResult', requestId, success: true, payload: { port, networks: result.networks } });
		} catch (error) {
			this.postFailure('esp32OtaScanResult', requestId, error);
		} finally {
			this.busy = false;
		}
	}

	/** The dialog closed after a scan without finishing setup: put the program back over USB. */
	private async runRelease(requestId: unknown, payload: Record<string, unknown>): Promise<void> {
		const board = asString(payload.board, 16);
		const port = asString(payload.port, 256);
		if (!isEsp32OtaBoard(board) || this.busy || !this.provisioning.hasSetupFirmware(port || undefined)) {
			return;
		}
		this.busy = true;
		this.pending = { program: this.programRequest(board, port, payload), requestId, verify: false };
		try {
			const restored = await this.provisioning.release();
			this.deps.post({ command: 'esp32OtaReleaseResult', requestId, success: restored });
		} catch (error) {
			this.postFailure('esp32OtaReleaseResult', requestId, error);
		} finally {
			this.busy = false;
		}
	}

	private async runClear(requestId: unknown, payload: Record<string, unknown>): Promise<void> {
		const board = asString(payload.board, 16);
		const port = asString(payload.port, 256);
		if (!isEsp32OtaBoard(board) || !port) {
			this.postFailure('esp32OtaClearResult', requestId, new Esp32OtaError('serial', 'Choose the USB port first'));
			return;
		}
		if (this.busy) {
			this.postFailure('esp32OtaClearResult', requestId, new Esp32OtaError('serial', 'Another Wi-Fi setup is already running'));
			return;
		}
		this.busy = true;
		this.pending = { program: this.programRequest(board, port, payload), requestId, verify: false };
		try {
			const expected = asString(payload.deviceId, 12) || undefined;
			const result = await this.provisioning.clear(board, port, expected, step => this.deps.post({ command: 'esp32OtaClearProgress', requestId, payload: { step } }));
			this.deps.post({ command: 'esp32OtaClearResult', requestId, success: true, payload: result });
		} catch (error) {
			this.postFailure('esp32OtaClearResult', requestId, error);
		} finally {
			this.busy = false;
		}
		await this.postState(requestId, board);
	}

	private postFailure(command: string, requestId: unknown, error: unknown): void {
		const code = error instanceof Esp32OtaError ? error.code : 'serial';
		const message = error instanceof Esp32OtaError ? error.message : 'Wi-Fi setup failed';
		// A full board sends back its network names (never passwords) so a board this computer has
		// not listed yet can still show "choose one to replace" (spec 087).
		const nets = error instanceof Esp32OtaError && error.code === 'wifi-full' ? error.nets : undefined;
		log('[esp32-ota] request failed', 'warn', { command, code });
		this.deps.post({ command, requestId, success: false, error: { code, message, ...(nets ? { nets } : {}) } });
	}
}
