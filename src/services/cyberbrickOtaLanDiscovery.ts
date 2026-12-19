/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as dns from 'dns';
import * as net from 'net';
import * as os from 'os';
import { log } from './logging';
import { cyberBrickMdnsHostname } from './cyberbrickOtaAgentSource';
import { CYBERBRICK_OTA_PROTOCOL_VERSION } from '../types/cyberbrickUpload';
import type { PairedCyberBrickDevice } from '../types/cyberbrickUpload';

/**
 * CyberBrick 換網路後在區網重新尋找同一台板子（spec 081）。
 *
 * 兩階段探測，避免把 OTA token 送給區網上任意一台電腦：
 * 1. 不帶任何認證標頭打 `/api/v1/health`，只有回 401 且 JSON `error === 'auth'`（agent 的固定未授權回應）才列為候選。
 * 2. 對最多 `maxAuthenticatedProbes` 個候選帶 token 確認裝置 ID 與協定版本。
 */

export interface CyberBrickLanHttpResponse {
	ok: boolean;
	status: number;
	json(): Promise<unknown>;
}

export type CyberBrickLanFetch = (
	url: string,
	init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }
) => Promise<CyberBrickLanHttpResponse>;

export type CyberBrickNetworkInterfaces = () => NodeJS.Dict<os.NetworkInterfaceInfo[]>;

export interface CyberBrickOtaLanDiscoveryOptions {
	fetch?: CyberBrickLanFetch;
	networkInterfaces?: CyberBrickNetworkInterfaces;
	probeTimeoutMs?: number;
	concurrency?: number;
	maxAuthenticatedProbes?: number;
	overallTimeoutMs?: number;
	/** 解析 `<主機名稱>.local`（spec 081 第二步）；預設用系統解析器（macOS、Windows 10 以上內建 mDNS）。 */
	resolveHostname?: (hostname: string) => Promise<string | undefined>;
	mdnsTimeoutMs?: number;
	/** mDNS name (without `.local`) for a board; defaults to the CyberBrick agent's name. ESP32 passes its own (spec 086). */
	mdnsHostname?: (deviceId: string) => string;
	/** Headers for the authenticated health probe; defaults to the CyberBrick agent's. */
	authHeaders?: (deviceId: string, token: string) => Record<string, string>;
	/** Protocol version a matching board must report; defaults to the CyberBrick agent's. */
	protocolVersion?: number;
}

export interface CyberBrickLanHealth {
	deviceId?: string;
	agentVersion?: string;
	protocolVersion?: number;
	appPath?: string;
	ipAddress?: string;
	status?: string;
	ssid?: string;
	rssi?: number;
}

export type CyberBrickLanDiscoveryResult =
	| { status: 'found'; ipAddress: string; health: CyberBrickLanHealth; via: 'mdns' | 'scan' }
	| { status: 'not-found'; reason: 'no-local-network' | 'no-candidates' | 'no-match' | 'timed-out' };

/** What rediscovery needs from a paired board (CyberBrick or ESP32). */
export type LanDiscoverableDevice = Pick<PairedCyberBrickDevice, 'deviceId' | 'lastKnownIp'> & { otaPort?: number };

export interface CyberBrickOtaAddressFinder {
	find(device: LanDiscoverableDevice, token: string): Promise<CyberBrickLanDiscoveryResult>;
	isOnLocalSubnet(ipAddress: string): boolean;
}

interface LocalSubnet {
	hostIp: number;
	network: number;
	mask: number;
}

const DEFAULT_PROBE_TIMEOUT_MS = 700;
const DEFAULT_CONCURRENCY = 64;
const DEFAULT_MAX_AUTHENTICATED_PROBES = 3;
const DEFAULT_OVERALL_TIMEOUT_MS = 6000;
const DEFAULT_MDNS_TIMEOUT_MS = 1500;

function resolveWithSystemResolver(hostname: string): Promise<string | undefined> {
	return new Promise(resolve => {
		dns.lookup(hostname, { family: 4 }, (error, address) => resolve(error ? undefined : address));
	});
}
const SCAN_BLOCK_MASK = 0xffffff00; // /24

export function ipv4ToInt(ip: string): number | undefined {
	if (!net.isIPv4(ip)) {
		return undefined;
	}
	const parts = ip.split('.').map(part => Number(part));
	return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

export function intToIpv4(value: number): string {
	return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join('.');
}

/** RFC 1918 私有位址；只在這些網段掃描，避免對公網位址探測。 */
export function isPrivateIpv4(ip: string): boolean {
	const value = ipv4ToInt(ip);
	if (value === undefined) {
		return false;
	}
	return (value & 0xff000000) >>> 0 === 0x0a000000
		|| (value & 0xfff00000) >>> 0 === 0xac100000
		|| (value & 0xffff0000) >>> 0 === 0xc0a80000;
}

function listLocalSubnets(networkInterfaces: CyberBrickNetworkInterfaces): LocalSubnet[] {
	const subnets: LocalSubnet[] = [];
	const interfaces = networkInterfaces();
	for (const entries of Object.values(interfaces)) {
		for (const entry of entries ?? []) {
			const family = entry.family as unknown;
			if (entry.internal || (family !== 'IPv4' && family !== 4) || !isPrivateIpv4(entry.address)) {
				continue;
			}
			const hostIp = ipv4ToInt(entry.address);
			const mask = ipv4ToInt(entry.netmask);
			if (hostIp === undefined || mask === undefined || mask === 0) {
				continue;
			}
			subnets.push({ hostIp, network: (hostIp & mask) >>> 0, mask });
		}
	}
	return subnets;
}

/**
 * 列出要探測的位址：每個私有 IPv4 介面所在 /24 與介面網段的交集，
 * 去掉網路位址、廣播位址、電腦自己的 IP 與 `excludeIps`，多介面去重。
 */
export function listCyberBrickScanTargets(networkInterfaces: CyberBrickNetworkInterfaces, excludeIps: string[] = []): string[] {
	const subnets = listLocalSubnets(networkInterfaces);
	const excluded = new Set<number>(subnets.map(subnet => subnet.hostIp));
	for (const ip of excludeIps) {
		const value = ipv4ToInt(ip);
		if (value !== undefined) {
			excluded.add(value);
		}
	}
	const targets = new Set<number>();
	for (const subnet of subnets) {
		// 網段比 /24 大時只掃介面 IP 所在的 /24；比 /24 小時只掃網段本身
		const mask = (subnet.mask | SCAN_BLOCK_MASK) >>> 0;
		const start = (subnet.hostIp & mask) >>> 0;
		const broadcast = (start | (~mask >>> 0)) >>> 0;
		const subnetBroadcast = (subnet.network | (~subnet.mask >>> 0)) >>> 0;
		for (let value = start + 1; value < broadcast; value++) {
			if (value === subnet.network || value === subnetBroadcast || excluded.has(value)) {
				continue;
			}
			targets.add(value);
		}
	}
	return [...targets].sort((a, b) => a - b).map(intToIpv4);
}

export function isIpv4OnLocalSubnet(networkInterfaces: CyberBrickNetworkInterfaces, ipAddress: string): boolean {
	const value = ipv4ToInt(ipAddress);
	if (value === undefined) {
		return false;
	}
	return listLocalSubnets(networkInterfaces).some(subnet => ((value & subnet.mask) >>> 0) === subnet.network);
}

export class CyberBrickOtaLanDiscovery implements CyberBrickOtaAddressFinder {
	private readonly fetchImpl: CyberBrickLanFetch;
	private readonly networkInterfaces: CyberBrickNetworkInterfaces;
	private readonly probeTimeoutMs: number;
	private readonly concurrency: number;
	private readonly maxAuthenticatedProbes: number;
	private readonly overallTimeoutMs: number;
	private readonly resolveHostname: (hostname: string) => Promise<string | undefined>;
	private readonly mdnsTimeoutMs: number;
	private readonly mdnsHostname: (deviceId: string) => string;
	private readonly authHeaders: (deviceId: string, token: string) => Record<string, string>;
	private readonly protocolVersion: number;

	constructor(options: CyberBrickOtaLanDiscoveryOptions = {}) {
		this.fetchImpl = options.fetch ?? (globalThis.fetch.bind(globalThis) as unknown as CyberBrickLanFetch);
		this.networkInterfaces = options.networkInterfaces ?? os.networkInterfaces;
		this.probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
		this.concurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY);
		this.maxAuthenticatedProbes = Math.max(1, options.maxAuthenticatedProbes ?? DEFAULT_MAX_AUTHENTICATED_PROBES);
		this.overallTimeoutMs = options.overallTimeoutMs ?? DEFAULT_OVERALL_TIMEOUT_MS;
		this.resolveHostname = options.resolveHostname ?? resolveWithSystemResolver;
		this.mdnsTimeoutMs = options.mdnsTimeoutMs ?? DEFAULT_MDNS_TIMEOUT_MS;
		this.mdnsHostname = options.mdnsHostname ?? cyberBrickMdnsHostname;
		this.authHeaders = options.authHeaders ?? ((deviceId, token) => ({
			Authorization: `Bearer ${token}`,
			'X-CyberBrick-Device-Id': deviceId,
			'X-CyberBrick-Protocol-Version': String(CYBERBRICK_OTA_PROTOCOL_VERSION),
		}));
		this.protocolVersion = options.protocolVersion ?? CYBERBRICK_OTA_PROTOCOL_VERSION;
	}

	isOnLocalSubnet(ipAddress: string): boolean {
		return isIpv4OnLocalSubnet(this.networkInterfaces, ipAddress);
	}

	async find(device: LanDiscoverableDevice, token: string): Promise<CyberBrickLanDiscoveryResult> {
		const startedAt = Date.now();
		const port = device.otaPort || 8266;
		// 先問板子的 mDNS 名稱：不受 /24 限制，也不用掃描；名稱對到的位址一樣要通過兩階段確認
		const mdnsFound = await this.findByMdns(device, token, port);
		if (mdnsFound) {
			return mdnsFound;
		}
		const targets = listCyberBrickScanTargets(this.networkInterfaces, device.lastKnownIp ? [device.lastKnownIp] : []);
		if (targets.length === 0) {
			log('CyberBrick LAN rediscovery skipped: no private IPv4 network', 'info', { deviceId: device.deviceId });
			return { status: 'not-found', reason: 'no-local-network' };
		}
		const deadline = startedAt + this.overallTimeoutMs;
		const candidates = await this.findAgentCandidates(targets, port, deadline);
		const timedOut = Date.now() >= deadline;
		let checked = 0;
		for (const ipAddress of candidates.slice(0, this.maxAuthenticatedProbes)) {
			if (Date.now() >= deadline) {
				break;
			}
			checked++;
			const health = await this.probeAuthenticated(ipAddress, port, device.deviceId, token, deadline);
			if (health && health.deviceId === device.deviceId && health.protocolVersion === this.protocolVersion) {
				log('CyberBrick LAN rediscovery found the device', 'info', {
					deviceId: device.deviceId,
					targetCount: targets.length,
					candidateCount: candidates.length,
					checked,
					durationMs: Date.now() - startedAt,
				});
				return { status: 'found', ipAddress, health, via: 'scan' };
			}
		}
		const reason = candidates.length === 0 ? (timedOut ? 'timed-out' : 'no-candidates') : 'no-match';
		log('CyberBrick LAN rediscovery did not find the device', 'info', {
			deviceId: device.deviceId,
			targetCount: targets.length,
			candidateCount: candidates.length,
			checked,
			reason,
			durationMs: Date.now() - startedAt,
		});
		return { status: 'not-found', reason };
	}

	private async findByMdns(device: LanDiscoverableDevice, token: string, port: number): Promise<CyberBrickLanDiscoveryResult | undefined> {
		const hostname = `${this.mdnsHostname(device.deviceId)}.local`;
		let timer: NodeJS.Timeout | undefined;
		const ipAddress = await Promise.race([
			this.resolveHostname(hostname).catch(() => undefined),
			new Promise<undefined>(resolve => {
				timer = setTimeout(() => resolve(undefined), this.mdnsTimeoutMs);
			}),
		]);
		if (timer) {
			clearTimeout(timer);
		}
		// 只接受私有 IPv4，避免名稱被解析到公網位址時把 token 送出去
		if (!ipAddress || !isPrivateIpv4(ipAddress) || ipAddress === device.lastKnownIp) {
			log('CyberBrick mDNS lookup gave no usable address', 'info', { deviceId: device.deviceId, resolved: Boolean(ipAddress) });
			return undefined;
		}
		const deadline = Date.now() + this.probeTimeoutMs * 2;
		if (!(await this.looksLikeAgent(ipAddress, port, deadline))) {
			return undefined;
		}
		const health = await this.probeAuthenticated(ipAddress, port, device.deviceId, token, deadline);
		if (health && health.deviceId === device.deviceId && health.protocolVersion === this.protocolVersion) {
			log('CyberBrick found by mDNS name', 'info', { deviceId: device.deviceId });
			return { status: 'found', ipAddress, health, via: 'mdns' };
		}
		return undefined;
	}

	/** 第一階段：不帶任何認證標頭；只收回應符合 agent 未授權特徵的位址。 */
	private async findAgentCandidates(targets: string[], port: number, deadline: number): Promise<string[]> {
		const candidates: string[] = [];
		let next = 0;
		const worker = async () => {
			while (next < targets.length && Date.now() < deadline) {
				const ipAddress = targets[next++];
				if (await this.looksLikeAgent(ipAddress, port, deadline)) {
					candidates.push(ipAddress);
				}
			}
		};
		await Promise.all(Array.from({ length: Math.min(this.concurrency, targets.length) }, () => worker()));
		return candidates.sort((a, b) => (ipv4ToInt(a) ?? 0) - (ipv4ToInt(b) ?? 0));
	}

	private async looksLikeAgent(ipAddress: string, port: number, deadline: number): Promise<boolean> {
		const result = await this.probe(`http://${ipAddress}:${port}/api/v1/health`, {}, deadline, 401);
		const body = result?.body;
		return Boolean(body && typeof body === 'object' && (body as { error?: unknown }).error === 'auth');
	}

	private async probeAuthenticated(ipAddress: string, port: number, deviceId: string, token: string, deadline: number): Promise<CyberBrickLanHealth | undefined> {
		const result = await this.probe(`http://${ipAddress}:${port}/api/v1/health`, this.authHeaders(deviceId, token), deadline, 200);
		const body = result?.body;
		return body && typeof body === 'object' ? (body as CyberBrickLanHealth) : undefined;
	}

	/**
	 * 一次 GET：連線與讀 body 共用同一個逾時，逾時就 abort 釋放 socket。
	 * 狀態碼不是 `expectedStatus` 時不讀 body。
	 */
	private async probe(
		url: string,
		headers: Record<string, string>,
		deadline: number,
		expectedStatus: number,
	): Promise<{ status: number; body: unknown } | undefined> {
		const timeoutMs = Math.min(this.probeTimeoutMs, deadline - Date.now());
		if (timeoutMs <= 0) {
			return undefined;
		}
		const controller = new AbortController();
		let timer: NodeJS.Timeout | undefined;
		const timeout = new Promise<undefined>(resolve => {
			timer = setTimeout(() => {
				controller.abort();
				resolve(undefined);
			}, timeoutMs);
		});
		const attempt = (async () => {
			const response = await this.fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
			if (response.status !== expectedStatus) {
				return { status: response.status, body: undefined };
			}
			return { status: response.status, body: await response.json() };
		})().catch(() => undefined);
		try {
			return await Promise.race([attempt, timeout]);
		} finally {
			if (timer) {
				clearTimeout(timer);
			}
			controller.abort();
		}
	}
}
