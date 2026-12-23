/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as crypto from 'crypto';
import * as http from 'http';
import * as net from 'net';
import { log } from './logging';
import { CyberBrickOtaAddressFinder, CyberBrickOtaLanDiscovery } from './cyberbrickOtaLanDiscovery';
import { Esp32OtaSettingsService } from './esp32OtaSettingsService';
import {
	ESP32_OTA_PROTOCOL_VERSION,
	Esp32OtaError,
	Esp32OtaHealth,
	PairedEsp32Device,
	esp32OtaMdnsHostname,
} from '../types/esp32Ota';

export interface Esp32OtaResponse {
	status: number;
	body: unknown;
}

export interface Esp32OtaRequest {
	method: 'GET' | 'POST';
	headers: Record<string, string>;
	body?: Buffer;
	timeoutMs: number;
	/** Called as body bytes go out, so the progress bar can follow the transfer. */
	onSent?: (bytes: number) => void;
}

export type Esp32OtaTransport = (url: string, request: Esp32OtaRequest) => Promise<Esp32OtaResponse>;

const HEALTH_TIMEOUT_MS = 2500;
const UPLOAD_TIMEOUT_MS = 120_000;
const REBOOT_WAIT_MS = 25_000;
const REBOOT_POLL_MS = 1000;
const CHUNK_BYTES = 16 * 1024;

/** Default transport: node http with a chunked body write so we can report bytes sent. */
export const nodeEsp32OtaTransport: Esp32OtaTransport = (url, request) => new Promise((resolve, reject) => {
	const req = http.request(url, {
		method: request.method,
		headers: { ...request.headers, ...(request.body ? { 'Content-Length': String(request.body.length) } : {}) },
		timeout: request.timeoutMs,
	}, res => {
		const chunks: Buffer[] = [];
		res.on('data', chunk => chunks.push(Buffer.from(chunk)));
		res.on('end', () => {
			const text = Buffer.concat(chunks).toString('utf8');
			let body: unknown = undefined;
			try {
				body = text ? JSON.parse(text) : undefined;
			} catch {
				body = undefined;
			}
			resolve({ status: res.statusCode ?? 0, body });
		});
	});
	req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
	req.on('error', reject);
	if (!request.body) {
		req.end();
		return;
	}
	const body = request.body;
	let offset = 0;
	const writeNext = () => {
		while (offset < body.length) {
			const end = Math.min(offset + CHUNK_BYTES, body.length);
			const ok = req.write(body.subarray(offset, end));
			offset = end;
			request.onSent?.(offset);
			if (!ok) {
				req.once('drain', writeNext);
				return;
			}
		}
		req.end();
	};
	writeNext();
});

export interface Esp32OtaUploadResult {
	deviceId: string;
	ipAddress: string;
	bytes: number;
	sha256: string;
	durationMs: number;
	/**
	 * When the board answered 200 (it received everything, the SHA-256 matched and the image is
	 * written), the upload counts as done right away like CyberBrick; this then confirms in the
	 * background that the board restarted into the same image ('ok'), went back to the old one
	 * ('rolled-back'), or did not answer in time ('timeout').
	 */
	bootCheck?: Promise<'ok' | 'rolled-back' | 'timeout'>;
}

export interface Esp32OtaUploaderOptions {
	transport?: Esp32OtaTransport;
	finder?: CyberBrickOtaAddressFinder;
	readFile: (filePath: string) => Promise<Buffer>;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
	rebootWaitMs?: number;
	/** TCP connect test for a board whose health answer is slow (injected in tests). */
	portProbe?: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
}

/** Result of the quick toolbar check: online, and when known the Wi-Fi it is on and its signal. */
export interface Esp32OtaOnlineStatus {
	deviceId: string;
	reachable: boolean;
	/** Health was slow but the upload port accepted a connection (the student's program is busy). */
	busy?: boolean;
	ssid?: string;
	rssi?: number;
}

function probeTcpPort(host: string, port: number, timeoutMs: number): Promise<boolean> {
	return new Promise(resolve => {
		const socket = net.connect({ host, port });
		let settled = false;
		const finish = (open: boolean) => {
			if (settled) {return;}
			settled = true;
			clearTimeout(timer);
			socket.destroy();
			resolve(open);
		};
		const timer = setTimeout(() => finish(false), timeoutMs);
		socket.once('connect', () => finish(true));
		socket.once('error', () => finish(false));
	});
}

export function esp32OtaHeaders(deviceId: string, token: string): Record<string, string> {
	return {
		Connection: 'close',
		Authorization: `Bearer ${token}`,
		'X-Singular-Device-Id': deviceId,
		'X-Singular-Protocol-Version': String(ESP32_OTA_PROTOCOL_VERSION),
	};
}

/** Map the board's HTTP answer to one error code (contract: esp32-ota-protocol.md). */
export function classifyEsp32OtaResponse(status: number, body: unknown): Esp32OtaError {
	const code = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined;
	if (status === 401 || code === 'auth') {return new Esp32OtaError('auth');}
	if (status === 409 || code === 'device') {return new Esp32OtaError('device-mismatch');}
	if (status === 422 || code === 'sha256') {return new Esp32OtaError('sha256');}
	if (status === 413 || code === 'size') {return new Esp32OtaError('firmware-too-large');}
	return new Esp32OtaError('write', `HTTP ${status}${typeof code === 'string' ? ` ${code}` : ''}`);
}

/** Steps of one Wi-Fi upload, shown like CyberBrick's: connect, send, board checks, restart. */
export type Esp32OtaPushStage = 'connecting' | 'uploading' | 'verifying' | 'restarting' | 'completed';

export class Esp32OtaUploader {
	private readonly transport: Esp32OtaTransport;
	private readonly finder: CyberBrickOtaAddressFinder;
	private readonly sleep: (ms: number) => Promise<void>;
	private readonly now: () => number;
	private readonly rebootWaitMs: number;
	private readonly portProbe: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
	/** appSha256 the board last reported while waiting for the new image (tells a rollback from no answer). */
	private lastSeenSha: string | undefined;

	constructor(private readonly settings: Esp32OtaSettingsService, private readonly options: Esp32OtaUploaderOptions) {
		this.transport = options.transport ?? nodeEsp32OtaTransport;
		this.finder = options.finder ?? new CyberBrickOtaLanDiscovery({
			mdnsHostname: esp32OtaMdnsHostname,
			authHeaders: esp32OtaHeaders,
			protocolVersion: ESP32_OTA_PROTOCOL_VERSION,
		});
		this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
		this.now = options.now ?? Date.now;
		this.rebootWaitMs = options.rebootWaitMs ?? REBOOT_WAIT_MS;
		this.portProbe = options.portProbe ?? probeTcpPort;
	}

	/** Push firmware.bin to the paired board, then confirm it booted the same image (FR-007, FR-009). */
	async upload(firmwarePath: string, onProgress?: (percent: number, message: string, stage?: Esp32OtaPushStage) => void): Promise<Esp32OtaUploadResult> {
		const startedAt = this.now();
		const device = await this.settings.primaryDevice();
		if (!device) {throw new Esp32OtaError('not-paired');}
		const token = await this.settings.getToken(device.deviceId);
		if (!token) {throw new Esp32OtaError('missing-token');}

		let firmware: Buffer;
		try {
			firmware = await this.options.readFile(firmwarePath);
		} catch {
			throw new Esp32OtaError('firmware-missing');
		}
		const sha256 = crypto.createHash('sha256').update(firmware).digest('hex');

		onProgress?.(0, 'Looking for the board on Wi-Fi...', 'connecting');
		const ipAddress = await this.locate(device, token);
		const base = `http://${ipAddress}:${device.otaPort}/api/v1`;
		log('[esp32-ota] uploading over Wi-Fi', 'info', { deviceId: device.deviceId, bytes: firmware.length });

		let response: Esp32OtaResponse | undefined;
		let sentAll = false;
		try {
			response = await this.transport(`${base}/upload`, {
				method: 'POST',
				headers: { ...esp32OtaHeaders(device.deviceId, token), 'Content-Type': 'application/octet-stream', 'X-Singular-Content-Sha256': sha256 },
				body: firmware,
				timeoutMs: UPLOAD_TIMEOUT_MS,
				onSent: bytes => {
					sentAll = bytes >= firmware.length;
					if (sentAll) {
						// 全部送出後板子還要幾秒比對 SHA-256 並寫入，這段要有自己的說明，不要停在 100%
						onProgress?.(100, 'The board is checking and saving the program...', 'verifying');
					} else {
						onProgress?.(Math.round((bytes / firmware.length) * 100), `Sending over Wi-Fi... ${Math.round((bytes / firmware.length) * 100)}%`, 'uploading');
					}
				},
			});
		} catch (error) {
			// The board restarts right after it answers; a reset after the whole body went out may still be a success.
			if (!sentAll) {
				log('[esp32-ota] Wi-Fi upload interrupted', 'warn', { code: (error as NodeJS.ErrnoException)?.code ?? 'unknown' });
				throw new Esp32OtaError('offline');
			}
		}
		if (response && response.status !== 200) {
			throw classifyEsp32OtaResponse(response.status, response.body);
		}

		if (response?.status === 200) {
			// 板子已回覆收到、比對 SHA-256 並寫入：和 CyberBrick 一樣馬上算完成，重新開機的確認放到背景
			const bootCheck = this.waitForImage(base, device.deviceId, token, sha256).then(async health => {
				if (health) {
					await this.settings.updateAddress(device.deviceId, { ipAddress: health.ipAddress, ssid: health.ssid, runtimeVersion: health.runtimeVersion });
		await this.settings.recordKnownNetworks(device.deviceId, health.nets, 'wifi');
					return 'ok' as const;
				}
				log('[esp32-ota] the new program did not come back on Wi-Fi with the uploaded image', 'warn', { deviceId: device.deviceId });
				return this.lastSeenSha && this.lastSeenSha !== sha256 ? ('rolled-back' as const) : ('timeout' as const);
			});
			onProgress?.(100, 'Upload successful!', 'completed');
			return { deviceId: device.deviceId, ipAddress, bytes: firmware.length, sha256, durationMs: this.now() - startedAt, bootCheck };
		}

		// 送完之後連線就斷了、沒收到回覆：不知道有沒有寫進去，要等板子用新程式回來才算成功
		onProgress?.(100, 'Waiting for the board to restart with the new program...', 'restarting');
		const health = await this.waitForImage(base, device.deviceId, token, sha256);
		if (!health) {
			throw new Esp32OtaError('timeout');
		}
		await this.settings.updateAddress(device.deviceId, { ipAddress: health.ipAddress, ssid: health.ssid, runtimeVersion: health.runtimeVersion });
		await this.settings.recordKnownNetworks(device.deviceId, health.nets, 'wifi');
		onProgress?.(100, 'Upload successful!', 'completed');
		return { deviceId: device.deviceId, ipAddress, bytes: firmware.length, sha256, durationMs: this.now() - startedAt };
	}

	/**
	 * After a USB upload restarts the board: wait until the paired board answers over Wi-Fi.
	 * `sameNetworkOnly`: do not wait when the board just joined a network this computer is not on.
	 */
	async waitForBoard(timeoutMs = 30_000, deviceId?: string, options: { sameNetworkOnly?: boolean } = {}): Promise<Esp32OtaHealth | undefined> {
		const device = deviceId ? (await this.settings.load()).devices.find(item => item.deviceId === deviceId) : await this.settings.primaryDevice();
		const token = device ? await this.settings.getToken(device.deviceId) : undefined;
		if (!device || !token) {return undefined;}
		if (options.sameNetworkOnly && device.lastKnownIp && !this.finder.isOnLocalSubnet(device.lastKnownIp)) {
			log('[esp32-ota] the board is on another network than this computer; not waiting for it', 'info', { deviceId: device.deviceId });
			return undefined;
		}
		const deadline = this.now() + timeoutMs;
		while (this.now() < deadline) {
			if (device.lastKnownIp) {
				const result = await this.tryHealth(`http://${device.lastKnownIp}:${device.otaPort}/api/v1`, device.deviceId, token);
				if (result.kind === 'ok' && result.health.deviceId?.toLowerCase() === device.deviceId) {
					await this.settings.updateAddress(device.deviceId, { ipAddress: result.health.ipAddress, ssid: result.health.ssid, runtimeVersion: result.health.runtimeVersion });
					await this.settings.recordKnownNetworks(device.deviceId, result.health.nets, 'wifi');
					return result.health;
				}
			}
			await this.sleep(1500);
		}
		try {
			const ipAddress = await this.locate(device, token);
			const result = await this.tryHealth(`http://${ipAddress}:${device.otaPort}/api/v1`, device.deviceId, token);
			if (result.kind === 'ok') {
				await this.settings.recordKnownNetworks(device.deviceId, result.health.nets, 'wifi');
			}
			return result.kind === 'ok' ? result.health : undefined;
		} catch {
			return undefined;
		}
	}

	/**
	 * Quick "is the paired board on Wi-Fi right now" check for the toolbar status (like CyberBrick's
	 * status check): one health call at the remembered IP. With `rediscover`, also look for the board
	 * on the LAN when it does not answer there (the WebView asks for that once per lost episode, so
	 * the network is not swept every few seconds).
	 */
	async checkOnline(options: { timeoutMs?: number; rediscover?: boolean } = {}): Promise<Esp32OtaOnlineStatus | undefined> {
		const device = await this.settings.primaryDevice();
		const token = device ? await this.settings.getToken(device.deviceId) : undefined;
		if (!device || !token) {return undefined;}
		const offline: Esp32OtaOnlineStatus = { deviceId: device.deviceId, reachable: false };
		// 電腦已經不在板子上次那個網段（換了網路）：問舊 IP 不會有回應，直接看要不要重新尋找（比照 CyberBrick）
		const leftLocalNetwork = Boolean(device.lastKnownIp && !this.finder.isOnLocalSubnet(device.lastKnownIp));
		if (device.lastKnownIp && !leftLocalNetwork) {
			const timeoutMs = options.timeoutMs ?? 1500;
			const result = await this.tryHealth(`http://${device.lastKnownIp}:${device.otaPort}/api/v1`, device.deviceId, token, timeoutMs);
			if (result.kind === 'ok' && result.health.deviceId?.toLowerCase() === device.deviceId) {
				if (result.health.ssid && result.health.ssid !== device.ssid) {
					await this.settings.updateAddress(device.deviceId, { ipAddress: result.health.ipAddress ?? device.lastKnownIp, ssid: result.health.ssid, runtimeVersion: result.health.runtimeVersion });
				}
				await this.settings.recordKnownNetworks(device.deviceId, result.health.nets, 'wifi');
				return { deviceId: device.deviceId, reachable: true, ssid: result.health.ssid, rssi: typeof result.health.rssi === 'number' ? result.health.rssi : undefined };
			}
			// 學生的程式很忙時 health 會慢：只在逾時時看上傳連接埠，連得上就是在線、只是在忙（比照 CyberBrick）
			if (result.kind === 'timeout' && (await this.portProbe(device.lastKnownIp, device.otaPort, timeoutMs))) {
				log('[esp32-ota] board answered slowly but its upload port is open; treating it as online', 'info', { deviceId: device.deviceId });
				return { deviceId: device.deviceId, reachable: true, busy: true };
			}
		}
		if (!options.rediscover) {
			return offline;
		}
		const found = await this.finder.find(device, token);
		if (found.status !== 'found' || (found.health as Esp32OtaHealth | undefined)?.deviceId?.toLowerCase() !== device.deviceId) {
			return offline;
		}
		log('[esp32-ota] board found again on the local network', 'info', { deviceId: device.deviceId, via: found.via });
		await this.settings.updateAddress(device.deviceId, { ipAddress: found.ipAddress });
		return { deviceId: device.deviceId, reachable: true };
	}

	/** Board's health at the remembered IP, or rediscovered on the LAN like spec 081. */
	private async locate(device: PairedEsp32Device, token: string): Promise<string> {
		if (device.lastKnownIp) {
			const health = await this.tryHealth(`http://${device.lastKnownIp}:${device.otaPort}/api/v1`, device.deviceId, token);
			if (health.kind === 'ok') {
				this.assertSameBoard(device, health.health);
				return device.lastKnownIp;
			}
			if (health.kind === 'device') {
				// Someone else's board took the old IP (it rejected our device ID): look for ours.
				log('[esp32-ota] remembered IP answers as another board; rediscovering', 'info', { deviceId: device.deviceId });
			}
		}
		const found = await this.finder.find(device, token);
		if (found.status !== 'found') {
			log('[esp32-ota] board not found on the local network', 'info', { deviceId: device.deviceId, reason: found.reason });
			throw new Esp32OtaError('offline');
		}
		this.assertSameBoard(device, found.health as Esp32OtaHealth);
		await this.settings.updateAddress(device.deviceId, { ipAddress: found.ipAddress });
		return found.ipAddress;
	}

	private assertSameBoard(device: PairedEsp32Device, health: Esp32OtaHealth): void {
		if (health.deviceId?.toLowerCase() !== device.deviceId) {throw new Esp32OtaError('device-mismatch');}
		if (health.protocolVersion !== ESP32_OTA_PROTOCOL_VERSION) {throw new Esp32OtaError('protocol');}
	}

	private async tryHealth(base: string, deviceId: string, token: string, timeoutMs = HEALTH_TIMEOUT_MS): Promise<{ kind: 'ok'; health: Esp32OtaHealth } | { kind: 'auth' | 'device' | 'offline' | 'timeout' }> {
		try {
			const response = await this.transport(`${base}/health`, { method: 'GET', headers: esp32OtaHeaders(deviceId, token), timeoutMs });
			if (response.status === 200 && response.body && typeof response.body === 'object') {
				return { kind: 'ok', health: response.body as Esp32OtaHealth };
			}
			if (response.status === 401) {return { kind: 'auth' };}
			if (response.status === 409) {return { kind: 'device' };}
			return { kind: 'offline' };
		} catch (error) {
			return { kind: (error as NodeJS.ErrnoException)?.code === 'ETIMEDOUT' ? 'timeout' : 'offline' };
		}
	}

	private async waitForImage(base: string, deviceId: string, token: string, sha256: string): Promise<Esp32OtaHealth | undefined> {
		const deadline = this.now() + this.rebootWaitMs;
		this.lastSeenSha = undefined;
		while (this.now() < deadline) {
			await this.sleep(REBOOT_POLL_MS);
			const result = await this.tryHealth(base, deviceId, token);
			if (result.kind === 'ok') {
				this.lastSeenSha = result.health.appSha256;
				if (result.health.appSha256 === sha256) {
					return result.health;
				}
			}
		}
		return undefined;
	}
}
