/**
 * USB 開發板（Arduino Uno／Nano／Mega、ESP32、Super Mini）的即時連線狀態。
 * 只列出系統的 USB 序列埠清單（不開啟序列埠、不碰板子），給工具列的狀態膠囊顯示用。
 * 背景偵測每秒一次，所以 POSIX 上先看 /dev 的序列埠名稱有沒有變；沒變就沿用上次結果，
 * 不必每秒啟動 Python。Windows 沒有便宜的變化訊號，改成最多每 2 秒真的列一次。
 */

import { log } from './logging';
import type { ComPortInfo } from './micropythonUploader';
import { listPosixSerialDeviceNames } from './cyberbrickOtaProvisioningService';
import { UsbListFailureBackoff } from './usbListFailureBackoff';

export interface BoardUsbPort {
	path: string;
	vendorId: string;
	productId: string;
	/** 依 USB VID:PID 推得的晶片或板子名稱，例如 CH340、CP210x、Arduino */
	chip?: string;
	description?: string;
}

export interface BoardUsbPortList {
	ports: BoardUsbPort[];
	/** 偵測工具有沒有成功執行；false 時不能說「沒接上板子」（spec 082 FR-006） */
	available: boolean;
	checkedAt: string;
}

type PortLister = () => Promise<{ ports: ComPortInfo[] }>;

const SIGNATURE_CACHE_MAX_AGE_MS = 30000;
const NO_SIGNATURE_MIN_INTERVAL_MS = 2000;

/** 常見的 USB 轉序列晶片與板子（Arduino IDE 2、PlatformIO `pio device list` 也用 VID:PID 辨識）。 */
export function describeUsbChip(vendorId: string, productId: string): string | undefined {
	const vid = vendorId.toUpperCase();
	const pid = productId.toUpperCase();
	if (vid === '2341' || vid === '2A03') {
		return 'Arduino';
	}
	if (vid === '1A86') {
		return pid === '55D4' ? 'CH9102' : 'CH340';
	}
	if (vid === '10C4') {
		return 'CP210x';
	}
	if (vid === '0403') {
		return 'FTDI';
	}
	if (vid === '303A') {
		return 'ESP32 USB';
	}
	return undefined;
}

/** 只留有 USB VID 的連接埠：內建序列埠、藍牙序列埠不是開發板。 */
export function toBoardUsbPorts(ports: ComPortInfo[]): BoardUsbPort[] {
	return ports
		.filter(port => port.path && /^[0-9A-F]{4}$/i.test(port.vendorId || ''))
		.map(port => ({
			path: port.path,
			vendorId: port.vendorId.toUpperCase(),
			productId: (port.productId || '').toUpperCase(),
			chip: describeUsbChip(port.vendorId, port.productId || ''),
			description: port.description,
		}))
		.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
}

export class BoardUsbPortService {
	private cache?: { signature?: string; result: BoardUsbPortList; at: number };
	private inFlight?: Promise<BoardUsbPortList>;
	private readonly backoff: UsbListFailureBackoff;
	private lastFailure?: BoardUsbPortList;

	constructor(
		private readonly lister: PortLister,
		private readonly listSerialDeviceNames: () => string[] | undefined = listPosixSerialDeviceNames,
		private readonly now: () => number = Date.now
	) {
		this.backoff = new UsbListFailureBackoff(now);
	}

	async list(options: { quick?: boolean } = {}): Promise<BoardUsbPortList> {
		const nowMs = this.now();
		const cache = this.cache;
		if (options.quick && cache) {
			const names = this.listSerialDeviceNames();
			if (names !== undefined) {
				if (cache.signature === names.join('|') && nowMs - cache.at < SIGNATURE_CACHE_MAX_AGE_MS) {
					return cache.result;
				}
			} else if (nowMs - cache.at < NO_SIGNATURE_MIN_INTERVAL_MS) {
				return cache.result;
			}
		}
		if (options.quick && this.lastFailure && this.backoff.shouldWait(this.listSerialDeviceNames()?.join('|'))) {
			return this.lastFailure;
		}
		if (this.inFlight) {
			return this.inFlight;
		}
		this.inFlight = this.listNow().finally(() => {
			this.inFlight = undefined;
		});
		return this.inFlight;
	}

	private async listNow(): Promise<BoardUsbPortList> {
		const signatureBefore = this.listSerialDeviceNames();
		const startedAt = this.now();
		try {
			const ports = toBoardUsbPorts((await this.lister()).ports);
			const result: BoardUsbPortList = { ports, available: true, checkedAt: new Date(this.now()).toISOString() };
			this.cache = { signature: signatureBefore?.join('|'), result, at: this.now() };
			this.backoff.reset();
			this.lastFailure = undefined;
			return result;
		} catch (error) {
			log('[blockly] 列出 USB 開發板連接埠失敗', 'warn', { error: error instanceof Error ? error.message : String(error) });
			// 失敗不寫入快取，但背景偵測要逐漸拉長重試間隔，不必每秒啟動一次 Python
			this.cache = undefined;
			this.backoff.recordFailure(signatureBefore?.join('|'), startedAt);
			this.lastFailure = { ports: [], available: false, checkedAt: new Date(this.now()).toISOString() };
			return this.lastFailure;
		}
	}
}
