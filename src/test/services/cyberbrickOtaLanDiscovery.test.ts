import assert = require('assert');
import * as os from 'os';
import { suite, test } from 'mocha';
import {
	CyberBrickLanFetch,
	CyberBrickOtaLanDiscovery,
	isIpv4OnLocalSubnet,
	isPrivateIpv4,
	listCyberBrickScanTargets,
} from '../../services/cyberbrickOtaLanDiscovery';
import { cyberBrickMdnsHostname } from '../../services/cyberbrickOtaAgentSource';
import { CYBERBRICK_OTA_PROTOCOL_VERSION, CYBERBRICK_OTA_REMOTE_PATH } from '../../types/cyberbrickUpload';
import { CYBERBRICK_TEST_DEVICE_ID, CYBERBRICK_TEST_TOKEN, createCyberBrickDevice } from '../fixtures/cyberbrickUploadFixtures';

type Iface = Partial<os.NetworkInterfaceInfo> & { address: string; netmask: string };

function interfaces(map: Record<string, Iface[]>): () => NodeJS.Dict<os.NetworkInterfaceInfo[]> {
	return () => {
		const result: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {};
		for (const [name, entries] of Object.entries(map)) {
			result[name] = entries.map(entry => ({
				family: 'IPv4',
				internal: false,
				mac: '00:00:00:00:00:00',
				cidr: null,
				...entry,
			}) as os.NetworkInterfaceInfo);
		}
		return result;
	};
}

function response(status: number, body: unknown) {
	return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function refused(): Promise<never> {
	return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
}

const AGENT_HEALTH = {
	deviceId: CYBERBRICK_TEST_DEVICE_ID,
	agentVersion: '1.5.0',
	protocolVersion: CYBERBRICK_OTA_PROTOCOL_VERSION,
	appPath: CYBERBRICK_OTA_REMOTE_PATH,
};

const noMdns = async () => undefined;

function hostOf(url: string): string {
	return new URL(url).hostname;
}

suite('CyberBrickOtaLanDiscovery', () => {
	suite('scan targets', () => {
		test('scans the /24 around a private interface, excluding the network, broadcast, own and stale addresses', () => {
			const targets = listCyberBrickScanTargets(interfaces({ en0: [{ address: '192.168.0.20', netmask: '255.255.255.0' }] }), ['192.168.0.174']);

			assert.strictEqual(targets.length, 252);
			assert.strictEqual(targets[0], '192.168.0.1');
			assert.strictEqual(targets[targets.length - 1], '192.168.0.254');
			assert.ok(!targets.includes('192.168.0.0'));
			assert.ok(!targets.includes('192.168.0.255'));
			assert.ok(!targets.includes('192.168.0.20'), 'never probe this computer');
			assert.ok(!targets.includes('192.168.0.174'), 'the stale address was already tried');
		});

		test('limits a larger subnet to the /24 the computer is in', () => {
			const targets = listCyberBrickScanTargets(interfaces({ en0: [{ address: '10.20.30.40', netmask: '255.255.0.0' }] }));

			assert.strictEqual(targets.length, 253);
			assert.strictEqual(targets[0], '10.20.30.1');
			assert.ok(targets.every(ip => ip.startsWith('10.20.30.')));
			assert.ok(!targets.includes('10.20.30.255'));
		});

		test('keeps a smaller subnet inside its own bounds', () => {
			const targets = listCyberBrickScanTargets(interfaces({ en0: [{ address: '192.168.5.70', netmask: '255.255.255.192' }] }));

			assert.deepStrictEqual(targets[0], '192.168.5.65');
			assert.deepStrictEqual(targets[targets.length - 1], '192.168.5.126');
			assert.strictEqual(targets.length, 61);
		});

		test('ignores loopback, IPv6 and public interfaces and merges duplicates', () => {
			const targets = listCyberBrickScanTargets(interfaces({
				lo0: [{ address: '127.0.0.1', netmask: '255.0.0.0', internal: true }],
				en0: [
					{ address: '172.16.1.10', netmask: '255.255.255.0' },
					{ address: 'fe80::1', netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6' },
				],
				en1: [{ address: '172.16.1.11', netmask: '255.255.255.0' }],
				utun: [{ address: '8.8.8.8', netmask: '255.255.255.0' }],
			}));

			assert.strictEqual(targets.length, 252);
			assert.ok(targets.every(ip => ip.startsWith('172.16.1.')));
			assert.strictEqual(new Set(targets).size, targets.length);
		});

		test('returns nothing without a private IPv4 network', () => {
			assert.deepStrictEqual(listCyberBrickScanTargets(interfaces({ utun: [{ address: '203.0.113.5', netmask: '255.255.255.0' }] })), []);
		});

		test('knows whether the stale address is still on a local subnet', () => {
			const ifaces = interfaces({ en0: [{ address: '192.168.0.20', netmask: '255.255.255.0' }] });

			assert.strictEqual(isIpv4OnLocalSubnet(ifaces, '192.168.0.174'), true);
			assert.strictEqual(isIpv4OnLocalSubnet(ifaces, '192.168.50.151'), false);
			assert.strictEqual(isIpv4OnLocalSubnet(ifaces, 'not-an-ip'), false);
		});

		test('recognises only RFC 1918 addresses as private', () => {
			assert.ok(isPrivateIpv4('10.1.2.3'));
			assert.ok(isPrivateIpv4('172.31.255.1'));
			assert.ok(isPrivateIpv4('192.168.1.1'));
			assert.ok(!isPrivateIpv4('172.32.0.1'));
			assert.ok(!isPrivateIpv4('8.8.8.8'));
			assert.ok(!isPrivateIpv4('169.254.1.1'));
		});
	});

	suite('find', () => {
		const ifaces = interfaces({ en0: [{ address: '192.168.0.20', netmask: '255.255.255.0' }] });
		const device = createCyberBrickDevice({ lastKnownIp: '192.168.50.151', otaPort: 8266 });

		test('finds the moved board and never sends the token in the first stage', async () => {
			const calls: Array<{ host: string; headers: Record<string, string> }> = [];
			const fetch: CyberBrickLanFetch = async (url, init) => {
				const host = hostOf(url);
				const headers = init?.headers ?? {};
				calls.push({ host, headers });
				if (host !== '192.168.0.174') {
					return refused();
				}
				return headers.Authorization === `Bearer ${CYBERBRICK_TEST_TOKEN}` ? response(200, AGENT_HEALTH) : response(401, { error: 'auth' });
			};
			const discovery = new CyberBrickOtaLanDiscovery({ fetch, networkInterfaces: ifaces, resolveHostname: noMdns });

			const result = await discovery.find(device, CYBERBRICK_TEST_TOKEN);

			assert.deepStrictEqual(result.status, 'found');
			assert.strictEqual(result.status === 'found' && result.ipAddress, '192.168.0.174');
			assert.strictEqual(result.status === 'found' && result.via, 'scan');
			const authenticated = calls.filter(call => call.headers.Authorization);
			assert.deepStrictEqual(authenticated.map(call => call.host), ['192.168.0.174'], 'only the agent-looking host gets the token');
			assert.strictEqual(calls.length, 254, 'one unauthenticated probe for each of the 253 hosts plus one confirmation');
		});

		test('never sends the token to a host that answers like something other than the agent', async () => {
			const authenticatedHosts: string[] = [];
			const fetch: CyberBrickLanFetch = async (url, init) => {
				const host = hostOf(url);
				if (init?.headers?.Authorization) {
					authenticatedHosts.push(host);
				}
				if (host === '192.168.0.2') { return response(200, { hello: 'printer' }); }
				if (host === '192.168.0.3') { return response(401, { error: 'unauthorized' }); }
				if (host === '192.168.0.4') { return response(404, { error: 'auth' }); }
				return refused();
			};
			const discovery = new CyberBrickOtaLanDiscovery({ fetch, networkInterfaces: ifaces, resolveHostname: noMdns });

			const result = await discovery.find(device, CYBERBRICK_TEST_TOKEN);

			assert.deepStrictEqual(result, { status: 'not-found', reason: 'no-candidates' });
			assert.deepStrictEqual(authenticatedHosts, []);
		});

		test('rejects another CyberBrick and confirms at most three candidates', async () => {
			const authenticatedHosts: string[] = [];
			const fetch: CyberBrickLanFetch = async (url, init) => {
				const host = hostOf(url);
				const last = Number(host.split('.')[3]);
				if (last < 2 || last > 6) {
					return refused();
				}
				if (init?.headers?.Authorization) {
					authenticatedHosts.push(host);
					return response(200, { ...AGENT_HEALTH, deviceId: `other-${last}` });
				}
				return response(401, { error: 'auth' });
			};
			const discovery = new CyberBrickOtaLanDiscovery({ fetch, networkInterfaces: ifaces, resolveHostname: noMdns });

			const result = await discovery.find(device, CYBERBRICK_TEST_TOKEN);

			assert.deepStrictEqual(result, { status: 'not-found', reason: 'no-match' });
			assert.deepStrictEqual(authenticatedHosts, ['192.168.0.2', '192.168.0.3', '192.168.0.4']);
		});

		test('gives up within the overall time limit when hosts never answer', async () => {
			const fetch: CyberBrickLanFetch = (_url, init) => new Promise((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
			});
			const discovery = new CyberBrickOtaLanDiscovery({ fetch, networkInterfaces: ifaces, resolveHostname: noMdns, probeTimeoutMs: 30, overallTimeoutMs: 120 });
			const startedAt = Date.now();

			const result = await discovery.find(device, CYBERBRICK_TEST_TOKEN);

			assert.strictEqual(result.status, 'not-found');
			assert.ok(Date.now() - startedAt < 1000, 'discovery must respect its overall timeout');
		});

		test('finds the board by its mDNS name first, even outside this /24, without scanning', async () => {
			const hosts: string[] = [];
			const resolved: string[] = [];
			const fetch: CyberBrickLanFetch = async (url, init) => {
				const host = hostOf(url);
				hosts.push(host);
				if (host !== '10.9.8.7') {
					return refused();
				}
				return init?.headers?.Authorization ? response(200, AGENT_HEALTH) : response(401, { error: 'auth' });
			};
			const discovery = new CyberBrickOtaLanDiscovery({
				fetch,
				networkInterfaces: ifaces,
				resolveHostname: async name => { resolved.push(name); return '10.9.8.7'; },
			});

			const result = await discovery.find(device, CYBERBRICK_TEST_TOKEN);

			assert.deepStrictEqual(resolved, [`${cyberBrickMdnsHostname(CYBERBRICK_TEST_DEVICE_ID)}.local`]);
			assert.strictEqual(result.status === 'found' && result.via, 'mdns');
			assert.strictEqual(result.status === 'found' && result.ipAddress, '10.9.8.7');
			assert.deepStrictEqual(hosts, ['10.9.8.7', '10.9.8.7'], 'one unauthenticated probe and one confirmation, no scan');
		});

		test('never sends the token to a public address an mDNS name resolves to, and falls back to the scan', async () => {
			const authenticatedHosts: string[] = [];
			const fetch: CyberBrickLanFetch = async (url, init) => {
				const host = hostOf(url);
				if (init?.headers?.Authorization) {
					authenticatedHosts.push(host);
				}
				if (host === '192.168.0.174') {
					return init?.headers?.Authorization ? response(200, AGENT_HEALTH) : response(401, { error: 'auth' });
				}
				return host === '203.0.113.9' ? response(401, { error: 'auth' }) : refused();
			};
			const discovery = new CyberBrickOtaLanDiscovery({ fetch, networkInterfaces: ifaces, resolveHostname: async () => '203.0.113.9' });

			const result = await discovery.find(device, CYBERBRICK_TEST_TOKEN);

			assert.strictEqual(result.status === 'found' && result.via, 'scan');
			assert.deepStrictEqual(authenticatedHosts, ['192.168.0.174']);
		});

		test('does not wait forever for a slow mDNS lookup', async () => {
			const discovery = new CyberBrickOtaLanDiscovery({
				fetch: async () => refused(),
				networkInterfaces: interfaces({}),
				resolveHostname: () => new Promise(() => undefined),
				mdnsTimeoutMs: 30,
			});
			const startedAt = Date.now();

			assert.deepStrictEqual(await discovery.find(device, CYBERBRICK_TEST_TOKEN), { status: 'not-found', reason: 'no-local-network' });
			assert.ok(Date.now() - startedAt < 1000);
		});

		test('derives the same mDNS name the board uses', () => {
			assert.strictEqual(cyberBrickMdnsHostname('cyberbrick-001122334455'), 'cyberbrick-22334455');
			assert.strictEqual(cyberBrickMdnsHostname('CyberBrick-Ab_Cd-EF12'), 'cyberbrick-abcdef12');
		});

		test('reports no local network without probing', async () => {
			let called = false;
			const discovery = new CyberBrickOtaLanDiscovery({
				resolveHostname: noMdns,
				fetch: async () => { called = true; return response(401, { error: 'auth' }); },
				networkInterfaces: interfaces({}),
			});

			assert.deepStrictEqual(await discovery.find(device, CYBERBRICK_TEST_TOKEN), { status: 'not-found', reason: 'no-local-network' });
			assert.strictEqual(called, false);
		});
	});
});
