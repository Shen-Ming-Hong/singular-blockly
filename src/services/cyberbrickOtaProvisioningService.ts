/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import { log } from './logging';
import { CyberBrickUploadSettingsService, normalizeCyberBrickNetworkNames } from './cyberbrickUploadSettingsService';
import { CYBERBRICK_OTA_MAX_REMEMBERED_NETWORKS, MicropythonUploader, ComPortInfo } from './micropythonUploader';
import { buildCyberBrickOtaAgentSource } from './cyberbrickOtaAgentSource';
import { UsbListFailureBackoff } from './usbListFailureBackoff';
import { createCyberBrickUploadError, classifyCyberBrickUploadError } from './cyberbrickUploadErrors';
import {
	CYBERBRICK_OTA_DEFAULT_PORT,
	CYBERBRICK_OTA_PROTOCOL_VERSION,
	CyberBrickOtaCleanupRequest,
	CyberBrickOtaCleanupResult,
	CyberBrickUploadPanelState,
	OtaProvisioningRequest,
	OtaProvisioningResult,
	OtaProvisioningStepResult,
	PairedCyberBrickDevice,
	WifiScanSession,
} from '../types/cyberbrickUpload';

export type CyberBrickProvisioningProgressCallback = (step: OtaProvisioningStepResult) => void;

export interface CyberBrickUsbPortSummary {
	path: string;
	displayName: string;
	manufacturer?: string;
	serialNumber?: string;
}

export interface CyberBrickUsbPortList {
	ports: CyberBrickUsbPortSummary[];
	autoDetected?: string;
}

export interface CyberBrickOtaProvisioningServiceOptions {
	now?: () => Date;
	randomBytes?: (size: number) => Buffer;
	/** 列出 /dev 底下的序列埠名稱（macOS／Linux）；不支援的平台回傳 undefined。測試時注入。 */
	listSerialDeviceNames?: () => string[] | undefined;
}

/** 背景偵測：序列埠名稱沒變時直接沿用上次的清單，最多沿用這麼久。 */
const USB_PORT_CACHE_MAX_AGE_MS = 30000;
/** mpremote 可用性確認一次後，這段時間內不再重複確認（每次確認要啟動好幾個 Python 程序）。 */
const MPREMOTE_CHECK_TTL_MS = 5 * 60 * 1000;

export function listPosixSerialDeviceNames(): string[] | undefined {
	if (process.platform === 'win32') {
		return undefined;
	}
	try {
		return fs
			.readdirSync('/dev')
			.filter(name => /^(cu\.|tty\.usb|ttyACM|ttyUSB)/.test(name))
			.sort();
	} catch {
		return undefined;
	}
}

/** Board-side merge in TypeScript: newest first, same name once, `replaceSsid` dropped, at most five. */
export function mergeKnownNetworkNames(ssid: string, onBoard: string[], replaceSsid?: string): string[] {
	return [ssid, ...onBoard.filter(name => name !== ssid && name !== replaceSsid)].slice(0, CYBERBRICK_OTA_MAX_REMEMBERED_NETWORKS);
}

export class CyberBrickOtaProvisioningService {
	private readonly now: () => Date;
	private readonly randomBytes: (size: number) => Buffer;
	private provisioningInFlight = false;
	private readonly listSerialDeviceNames: () => string[] | undefined;
	private usbPortCache?: { signature: string; result: CyberBrickUsbPortList; at: number };
	private mpremoteCheckedAt = 0;
	private readonly usbListBackoff: UsbListFailureBackoff;
	private lastUsbListError: unknown;

	constructor(
		private readonly settingsService: CyberBrickUploadSettingsService,
		private readonly uploader: Pick<
			MicropythonUploader,
			| 'listPorts'
			| 'ensureMpremoteAvailable'
			| 'readCyberBrickDeviceId'
			| 'readCyberBrickBoardNetworks'
			| 'writeCyberBrickDeviceId'
			| 'scanCyberBrickWifi'
			| 'deployCyberBrickOtaAgent'
			| 'configureCyberBrickOtaAgent'
			| 'removeCyberBrickOtaArtifacts'
		>,
		options: CyberBrickOtaProvisioningServiceOptions = {}
	) {
		this.now = options.now ?? (() => new Date());
		this.randomBytes = options.randomBytes ?? crypto.randomBytes;
		this.usbListBackoff = new UsbListFailureBackoff(() => this.now().getTime());
		this.listSerialDeviceNames = options.listSerialDeviceNames ?? listPosixSerialDeviceNames;
	}

	/**
	 * 列出 CyberBrick USB 連接埠。quick（工具列與對話框的背景偵測，每秒一次）時，
	 * 先看 /dev 底下的序列埠名稱有沒有變；沒變就沿用上次結果，不必每秒啟動 mpremote。
	 */
	async listUsbPorts(options: { quick?: boolean } = {}): Promise<CyberBrickUsbPortList> {
		const nowMs = this.now().getTime();
		const signature = this.listSerialDeviceNames()?.join('|');
		const cache = this.usbPortCache;
		if (options.quick && signature !== undefined && cache && cache.signature === signature && nowMs - cache.at < USB_PORT_CACHE_MAX_AGE_MS) {
			return cache.result;
		}
		// 工具還沒準備好時，每次檢查都會重試安裝執行環境（解壓縮、跑 pip），背景偵測不能每秒做一次
		if (options.quick && this.usbListBackoff.shouldWait(signature)) {
			throw this.lastUsbListError;
		}

		try {
			const result = await this.listUsbPortsNow(options.quick === true, nowMs);
			this.usbListBackoff.reset();
			return result;
		} catch (error) {
			this.lastUsbListError = error;
			this.usbListBackoff.recordFailure(signature, nowMs);
			throw error;
		}
	}

	/** 工具在別的地方準備好時（例如上傳），下一次背景偵測立刻重試 */
	retryUsbListNow(): void {
		this.usbListBackoff.reset();
	}

	private async listUsbPortsNow(quick: boolean, nowMs: number): Promise<CyberBrickUsbPortList> {
		if (!quick || nowMs - this.mpremoteCheckedAt >= MPREMOTE_CHECK_TTL_MS) {
			const mpremoteReady = await this.uploader.ensureMpremoteAvailable();
			if (!mpremoteReady.success) {
				this.mpremoteCheckedAt = 0;
				throw createCyberBrickUploadError('mpremote-unavailable', mpremoteReady.message, { details: mpremoteReady.details });
			}
			this.mpremoteCheckedAt = nowMs;
		}

		const listed = await this.uploader.listPorts('cyberbrick');
		const result: CyberBrickUsbPortList = {
			ports: listed.ports.map(port => this.toPortSummary(port)),
			autoDetected: listed.autoDetected,
		};
		const latestNames = this.listSerialDeviceNames();
		this.usbPortCache = latestNames ? { signature: latestNames.join('|'), result, at: nowMs } : undefined;
		return result;
	}

	async scanWifi(port: string): Promise<WifiScanSession> {
		const startedAt = this.nowIso();
		try {
			const networks = await this.uploader.scanCyberBrickWifi(port);
			return { port, startedAt, completedAt: this.nowIso(), networks };
		} catch (error) {
			return {
				port,
				startedAt,
				completedAt: this.nowIso(),
				networks: [],
				error: classifyCyberBrickUploadError(error, 'wifi-scan-failed'),
			};
		}
	}

	async provision(
		request: OtaProvisioningRequest,
		onProgress?: CyberBrickProvisioningProgressCallback
	): Promise<{ result: OtaProvisioningResult; panelState: CyberBrickUploadPanelState }> {
		if (this.provisioningInFlight) {
			const error = createCyberBrickUploadError('provisioning-in-progress');
			return {
				result: {
					success: false,
					status: 'failed',
					nextUploadMode: 'usb',
					steps: [],
					userFacingSummary: error.message,
					error,
				},
				panelState: await this.settingsService.buildPanelState(),
			};
		}

		this.provisioningInFlight = true;
		try {
			return await this.provisionOnce(request, onProgress);
		} finally {
			this.provisioningInFlight = false;
		}
	}

	private async provisionOnce(
		request: OtaProvisioningRequest,
		onProgress?: CyberBrickProvisioningProgressCallback
	): Promise<{ result: OtaProvisioningResult; panelState: CyberBrickUploadPanelState }> {
		const steps: OtaProvisioningStepResult[] = [];
		const emit = (step: OtaProvisioningStepResult) => {
			steps.push(step);
			onProgress?.(step);
		};

		let provisionedDeviceId = '';
		let localSecretsStored = false;
		let settingsStored = false;
		const port = (request.usbPort || request.port || '').trim();
		if (!port) {
			const error = createCyberBrickUploadError('usb-port-missing');
			const result: OtaProvisioningResult = {
				success: false,
				status: 'failed',
				nextUploadMode: 'usb',
				steps,
				userFacingSummary: error.message,
				error,
			};
			return { result, panelState: await this.settingsService.buildPanelState() };
		}

		try {
			emit({ step: 'detect-usb', success: true, message: 'CyberBrick USB port selected.' });

			// "Add Wi-Fi" for a CyberBrick already in the list (spec 087): read the USB board first, refuse
			// another board, and stop before writing when it already remembers five networks.
			const expectedDeviceId = request.expectedDeviceId?.trim() || '';
			let boardNetworks: string[] | undefined;
			let deviceId: string | undefined;
			if (expectedDeviceId) {
				const onBoard = await this.uploader.readCyberBrickBoardNetworks(port);
				if (onBoard.deviceId !== expectedDeviceId) {
					const error = createCyberBrickUploadError('usb-device-mismatch');
					emit({ step: 'read-device-id', success: false, message: error.message, error });
					throw error;
				}
				deviceId = expectedDeviceId;
				boardNetworks = normalizeCyberBrickNetworkNames(onBoard.networks) ?? [];
				if (request.useRemembered && !boardNetworks.includes(request.ssid)) {
					await this.settingsService.rememberDeviceKnownNetworks(deviceId, boardNetworks, this.nowIso()).catch(() => undefined);
					const error = createCyberBrickUploadError('wifi-not-remembered');
					emit({ step: 'read-device-id', success: false, message: error.message, deviceId, error });
					throw error;
				}
				const kept = boardNetworks.filter(name => name !== request.ssid && name !== request.replaceSsid);
				if (kept.length + 1 > CYBERBRICK_OTA_MAX_REMEMBERED_NETWORKS) {
					await this.settingsService
						.rememberDeviceKnownNetworks(
							deviceId,
							boardNetworks,
							this.nowIso(),
							typeof onBoard.connected === 'boolean' ? { connected: onBoard.connected, ssid: onBoard.ssid } : undefined
						)
						.catch(() => undefined);
					// The panel state sent with the result carries the list for the form to choose from.
					const error = createCyberBrickUploadError('wifi-list-full');
					emit({ step: 'read-device-id', success: false, message: error.message, deviceId, error });
					throw error;
				}
			} else {
				deviceId = request.targetDeviceId?.trim() || (await this.uploader.readCyberBrickDeviceId(port));
			}
			emit({ step: 'read-device-id', success: Boolean(deviceId), message: deviceId ? 'Device identity found.' : 'Creating device identity.' });
			if (!deviceId) {
				deviceId = `cyberbrick-${this.randomToken(8)}`;
				await this.uploader.writeCyberBrickDeviceId(port, deviceId);
				emit({ step: 'read-device-id', success: true, message: 'Device identity created.', deviceId });
			}
			provisionedDeviceId = deviceId;

			const otaToken = this.randomToken(24);
			const pairingSecret = this.randomToken(24);
			const agentSource = buildCyberBrickOtaAgentSource({ deviceId, otaToken, otaPort: CYBERBRICK_OTA_DEFAULT_PORT });
			await this.uploader.deployCyberBrickOtaAgent(port, agentSource);
			emit({ step: 'install-agent', success: true, message: 'OTA agent installed.', deviceId });

			const configureResult = await this.uploader.configureCyberBrickOtaAgent(port, {
				deviceId,
				ssid: request.ssid,
				wifiPassword: request.useRemembered ? '' : request.wifiPassword,
				otaToken,
				pairingSecret,
				otaPort: CYBERBRICK_OTA_DEFAULT_PORT,
				...(request.replaceSsid ? { replaceSsid: request.replaceSsid } : {}),
				...(request.useRemembered ? { useRemembered: true } : {}),
				...(boardNetworks ? { expectedNetworks: mergeKnownNetworkNames(request.ssid, boardNetworks, request.replaceSsid).length } : {}),
			});
			emit({
				step: 'configure-wifi',
				success: true,
				message: configureResult.ipAddress ? 'Wi-Fi configured.' : 'Wi-Fi configuration saved; IP not reported yet.',
				deviceId,
				ipAddress: configureResult.ipAddress,
			});
			if (configureResult.agentStarted === false) {
				const agentDetail = configureResult.agentError ? `: ${configureResult.agentError}` : '';
				const error = createCyberBrickUploadError('agent-unreachable', `CyberBrick OTA agent did not start${agentDetail}`);
				emit({ step: 'verify-agent', success: false, message: error.message, deviceId, ipAddress: configureResult.ipAddress, error });
				throw error;
			}
			if (configureResult.rcMainPatched === false) {
				const error = createCyberBrickUploadError('agent-install-failed', 'CyberBrick rc_main.py could not be prepared for OTA startup.', {
					details: configureResult.rcMainError || undefined,
				});
				emit({ step: 'verify-agent', success: false, message: error.message, deviceId, ipAddress: configureResult.ipAddress, error });
				throw error;
			}
			emit({ step: 'verify-agent', success: true, message: 'OTA agent is running.', deviceId, ipAddress: configureResult.ipAddress });

			const secretWrites: Array<Promise<void>> = [
				this.settingsService.storeDeviceSecret(deviceId, 'otaToken', otaToken),
				this.settingsService.storeDeviceSecret(deviceId, 'pairingSecret', pairingSecret),
			];
			if (request.wifiPassword && !request.useRemembered) {
				secretWrites.push(this.settingsService.storeDeviceSecret(deviceId, 'wifiPassword', request.wifiPassword));
			}
			await Promise.all(secretWrites);
			localSecretsStored = true;

			const now = this.nowIso();
			const existingSettings = await this.settingsService.loadSettings();
			const existingDevice = existingSettings.pairedDevices.find(item => item.deviceId === deviceId);
			const device: PairedCyberBrickDevice = {
				deviceId,
				// 重新設定同一台、名稱欄留空時，保留之前在「我的 CyberBrick」改好的名稱
				friendlyName: request.friendlyName?.trim() || existingDevice?.friendlyName || `CyberBrick ${deviceId.slice(-4)}`,
				createdAt: existingDevice?.createdAt || now,
				updatedAt: now,
				otaPort: CYBERBRICK_OTA_DEFAULT_PORT,
				protocolVersion: CYBERBRICK_OTA_PROTOCOL_VERSION,
				...(configureResult.ipAddress ? { lastKnownIp: configureResult.ipAddress, lastSeenAt: now } : {}),
				statusSummary: configureResult.ipAddress ? 'ready' : 'needs setup',
				...(configureResult.agentVersion ? { agentVersion: configureResult.agentVersion } : {}),
			};

			await this.settingsService.upsertPairedDevice(device, { makePrimary: !existingSettings.primaryDeviceId });
			settingsStored = true;
			if (configureResult.ipAddress) {
				// 剛用 USB 設定好的 Wi-Fi 就是板子現在連的網路（spec 081 T034）
				try {
					await this.settingsService.rememberDeviceWifiStatus(deviceId, {
						connected: true,
						ssid: request.ssid,
						ipAddress: configureResult.ipAddress,
						// Same merge the board ran: new network first, the replaced one dropped (spec 087)
						...(boardNetworks ? { knownNetworks: mergeKnownNetworkNames(request.ssid, boardNetworks, request.replaceSsid) } : {}),
						source: 'usb',
						seenAt: now,
					});
				} catch {
					// 只影響清單上的 Wi-Fi 名稱顯示，不讓設定失敗
				}
			} else if (boardNetworks) {
				// 沒連上也已經寫進板子：清單照樣要看得到新的網路
				await this.settingsService
					.rememberDeviceKnownNetworks(deviceId, mergeKnownNetworkNames(request.ssid, boardNetworks, request.replaceSsid), now)
					.catch(() => undefined);
			}

			const panelState = await this.settingsService.buildPanelState();
			emit({ step: 'store-secrets', success: true, message: 'Secrets stored securely.', deviceId });
			const result: OtaProvisioningResult = {
				success: true,
				status: 'succeeded',
				device,
				nextUploadMode: 'usb',
				steps,
				secretsStored: [
					{ deviceId, kind: 'otaToken', hasValue: true },
					{ deviceId, kind: 'pairingSecret', hasValue: true },
					{ deviceId, kind: 'wifiPassword', hasValue: Boolean(request.wifiPassword) },
				],
				userFacingSummary: 'Wireless upload is ready. Unplug USB and click Upload to send over Wi-Fi.',
			};
			log('CyberBrick OTA provisioning completed', 'info', { deviceId, hasIp: Boolean(device.lastKnownIp) });
			return { result, panelState };
		} catch (error) {
			if (localSecretsStored && !settingsStored && provisionedDeviceId) {
				try {
					await this.settingsService.deleteDeviceSecrets(provisionedDeviceId);
				} catch (cleanupError) {
					log('CyberBrick OTA provisioning could not clean up local secrets after settings save failure', 'warn', {
						deviceId: provisionedDeviceId,
						error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
					});
				}
			}
			const userError = classifyCyberBrickUploadError(error, 'provisioning-failed');
			const result: OtaProvisioningResult = {
				success: false,
				status: 'failed',
				nextUploadMode: 'usb',
				steps,
				userFacingSummary: userError.message,
				error: userError,
			};
			log('CyberBrick OTA provisioning failed', 'warn', { code: userError.code });
			return { result, panelState: await this.settingsService.buildPanelState() };
		}
	}

	async removeOtaArtifacts(
		request: CyberBrickOtaCleanupRequest
	): Promise<{ result: CyberBrickOtaCleanupResult; panelState: CyberBrickUploadPanelState }> {
		const port = (request.usbPort || request.port || '').trim();
		if (!port) {
			const error = createCyberBrickUploadError('usb-port-missing');
			return { result: this.createCleanupFailure(error), panelState: await this.settingsService.buildPanelState() };
		}

		const expectedDeviceId = request.deviceId?.trim() || '';
		try {
			let actualDeviceId = '';
			try {
				actualDeviceId = (await this.uploader.readCyberBrickDeviceId(port))?.trim() || '';
			} catch (error) {
				if (!expectedDeviceId) {
					log('CyberBrick OTA cleanup could not read device identity; continuing USB-connected cleanup without local pairing removal', 'warn', {
						details: error instanceof Error ? error.message : String(error),
					});
				} else {
					throw createCyberBrickUploadError('device-id-read-failed', 'Could not verify the CyberBrick device identity before OTA cleanup.', {
						details: error instanceof Error ? error.message : String(error),
					});
				}
			}

			if (expectedDeviceId && !actualDeviceId) {
				throw createCyberBrickUploadError('device-id-read-failed', 'Could not verify the selected CyberBrick over USB before OTA cleanup.');
			}
			if (expectedDeviceId && actualDeviceId && expectedDeviceId !== actualDeviceId) {
				throw createCyberBrickUploadError('identity-mismatch', 'The USB-connected CyberBrick does not match the selected OTA device.', {
					details: { expectedDeviceId, actualDeviceId },
				});
			}

			const cleanup = await this.uploader.removeCyberBrickOtaArtifacts(port);
			if (cleanup.rcMainError) {
				throw createCyberBrickUploadError('rc-main-patch-failed', 'CyberBrick OTA removal could not patch rc_main.py.', {
					details: cleanup.rcMainError,
				});
			}
			if (cleanup.agentRemoveError || cleanup.configRemoveError) {
				throw createCyberBrickUploadError('ota-cleanup-failed', 'CyberBrick OTA files could not be removed from the USB-connected device.', {
					details: {
						agentRemoveError: cleanup.agentRemoveError || null,
						configRemoveError: cleanup.configRemoveError || null,
					},
				});
			}
			const cleanupDeviceId = actualDeviceId || expectedDeviceId || undefined;
			let localPairingRemoved = false;
			if (cleanupDeviceId) {
				const settingsBeforeLocalCleanup = await this.settingsService.loadSettings();
				const hadPairedDevice = settingsBeforeLocalCleanup.pairedDevices.some(device => device.deviceId === cleanupDeviceId);
				const secretPresence = await this.settingsService.getSecretPresence(cleanupDeviceId);
				await this.settingsService.deletePairedDevice(cleanupDeviceId);
				localPairingRemoved = hadPairedDevice || secretPresence.wifiPasswordSet || secretPresence.otaTokenSet || secretPresence.pairingSecretSet;
			}

			const result: CyberBrickOtaCleanupResult = {
				success: true,
				...(cleanupDeviceId ? { deviceId: cleanupDeviceId } : {}),
				removedAgent: cleanup.removedAgent,
				removedConfig: cleanup.removedConfig,
				rcMainPatched: cleanup.rcMainPatched,
				rcMainHadBootstrap: cleanup.rcMainHadBootstrap,
				localPairingRemoved,
				userFacingSummary: 'CyberBrick OTA files were removed. Matching local pairing was cleared if found.',
			};
			log('CyberBrick OTA artifacts removed', 'info', {
				deviceId: cleanupDeviceId,
				removedAgent: cleanup.removedAgent,
				removedConfig: cleanup.removedConfig,
				rcMainPatched: cleanup.rcMainPatched,
			});
			return { result, panelState: await this.settingsService.buildPanelState() };
		} catch (error) {
			const userError = classifyCyberBrickUploadError(error, 'ota-cleanup-failed');
			log('CyberBrick OTA cleanup failed', 'warn', { code: userError.code });
			return { result: this.createCleanupFailure(userError), panelState: await this.settingsService.buildPanelState() };
		}
	}

	private toPortSummary(port: ComPortInfo): CyberBrickUsbPortSummary {
		return {
			path: port.path,
			displayName: [port.path, port.manufacturer, port.description].filter(Boolean).join(' · '),
			manufacturer: port.manufacturer,
			serialNumber: undefined,
		};
	}

	private randomToken(bytes: number): string {
		return this.randomBytes(bytes).toString('hex');
	}

	private nowIso(): string {
		return this.now().toISOString();
	}

	private createCleanupFailure(error: ReturnType<typeof createCyberBrickUploadError>): CyberBrickOtaCleanupResult {
		return {
			success: false,
			removedAgent: false,
			removedConfig: false,
			rcMainPatched: false,
			rcMainHadBootstrap: false,
			localPairingRemoved: false,
			userFacingSummary: error.message,
			error,
		};
	}
}
