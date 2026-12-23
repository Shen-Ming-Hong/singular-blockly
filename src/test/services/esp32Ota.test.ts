/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Esp32OtaRuntimeInjector, planEsp32OtaInjection } from '../../services/esp32OtaRuntimeInjector';
import {
	Esp32OtaSettingsService,
	mergeEsp32WifiNetworks,
	normalizeEsp32DeviceId,
	normalizeEsp32NetworkNames,
	validateEsp32WifiNetwork,
} from '../../services/esp32OtaSettingsService';
import { Esp32OtaUploader, Esp32OtaTransport, classifyEsp32OtaResponse } from '../../services/esp32OtaUploader';
import {
	Esp32OtaServiceFirmware,
	describeServiceCommand,
	parseServiceSessionOutput,
	renderServicePlatformioIni,
} from '../../services/esp32OtaServiceFirmware';
import { Esp32OtaProvisioningService, esp32NetworksWouldOverflow, summarizeEsp32Scan } from '../../services/esp32OtaProvisioningService';
import { ESP32_OTA_RUNTIME_MARKER, ESP32_OTA_SERVICE_VERSION, Esp32OtaError } from '../../types/esp32Ota';
import type { CyberBrickOtaAddressFinder } from '../../services/cyberbrickOtaLanDiscovery';

const ROOT = path.join(__dirname, '..', '..', '..');
const RUNTIME = fs.readFileSync(path.join(ROOT, 'resources', 'esp32-ota', 'runtime', 'singular_blockly_ota.cpp'), 'utf8');
const SERVICE = fs.readFileSync(path.join(ROOT, 'resources', 'esp32-ota', 'service', 'main.cpp'), 'utf8');
const DEVICE = 'a0b1c2d3e4f5';
const TOKEN = 'f'.repeat(64);

function memoryStores() {
	const state = new Map<string, unknown>();
	const secrets = new Map<string, string>();
	return {
		state: { get: <T>(key: string) => state.get(key) as T | undefined, update: async (key: string, value: unknown) => void state.set(key, value) },
		secrets: {
			get: async (key: string) => secrets.get(key),
			store: async (key: string, value: string) => void secrets.set(key, value),
			delete: async (key: string) => void secrets.delete(key),
		},
		secretMap: secrets,
		stateMap: state,
	};
}

async function pairedSettings(ip = '192.168.0.20') {
	const stores = memoryStores();
	const settings = new Esp32OtaSettingsService(stores.state, stores.secrets, 'file:///work/car');
	await settings.upsertDevice({ deviceId: DEVICE, board: 'esp32' });
	await settings.ensureToken(DEVICE);
	await settings.updateAddress(DEVICE, { ipAddress: ip });
	return { settings, stores, token: (await settings.getToken(DEVICE))! };
}

function memoryFiles(initial: Record<string, string> = {}) {
	const files = new Map(Object.entries(initial));
	return {
		files,
		fileSystem: {
			readFile: async (filePath: string) => {
				if (!files.has(filePath)) {throw Object.assign(new Error('missing'), { code: 'ENOENT' });}
				return files.get(filePath)!;
			},
			writeFile: async (filePath: string, content: string) => void files.set(filePath, content),
			unlink: async (filePath: string) => void files.delete(filePath),
			mkdir: async () => undefined,
		},
	};
}

suite('ESP32 Wi-Fi upload (spec 086)', () => {
	suite('runtime injector', () => {
		test('only a paired ESP32 or Super Mini project gets the runtime, with its board name', () => {
			assert.deepStrictEqual(planEsp32OtaInjection('uno', true, RUNTIME), { action: 'remove' });
			assert.deepStrictEqual(planEsp32OtaInjection('esp32', false, RUNTIME), { action: 'remove' });
			const plan = planEsp32OtaInjection('supermini', true, RUNTIME);
			assert.strictEqual(plan.action, 'write');
			assert.ok(plan.action === 'write' && plan.content.startsWith(ESP32_OTA_RUNTIME_MARKER));
			assert.ok(plan.action === 'write' && plan.content.includes('#define SB_OTA_BOARD "supermini"\n#include <Arduino.h>'));
		});

		test('writes when paired, removes its own file otherwise, and never deletes a student file', async () => {
			const target = path.join('/work', 'src', 'singular_blockly_ota.cpp');
			const memory = memoryFiles();
			const injector = new Esp32OtaRuntimeInjector(memory.fileSystem, async () => RUNTIME);
			assert.strictEqual(await injector.apply('/work', 'esp32', true), 'write');
			assert.ok(memory.files.get(target)?.startsWith(ESP32_OTA_RUNTIME_MARKER));
			assert.strictEqual(await injector.apply('/work', 'uno', true), 'remove');
			assert.strictEqual(memory.files.has(target), false, 'switching to Uno removes the runtime');

			memory.files.set(target, '// my own code\n');
			await injector.apply('/work', 'esp32', false);
			assert.strictEqual(memory.files.get(target), '// my own code\n');
			await assert.rejects(() => injector.apply('/work', 'esp32', true), /not written by Singular Blockly/);
		});
	});

	suite('settings', () => {
		test('validates Wi-Fi limits, merges networks newest-first, and normalizes MACs', () => {
			assert.strictEqual(validateEsp32WifiNetwork({ ssid: '', password: '' }), 'ssid');
			assert.strictEqual(validateEsp32WifiNetwork({ ssid: 'School', password: 'short' }), 'password');
			assert.strictEqual(validateEsp32WifiNetwork({ ssid: 'Open', password: '' }), undefined);
			const merged = mergeEsp32WifiNetworks({ ssid: 'B', password: '22222222' }, [
				{ ssid: 'A', password: '11111111' }, { ssid: 'B', password: 'old-old-old' }, { ssid: 'C', password: '' },
				{ ssid: 'D', password: '' }, { ssid: 'E', password: '' }, { ssid: 'F', password: '' },
			]);
			assert.deepStrictEqual(merged.map(net => net.ssid), ['B', 'A', 'C', 'D', 'E']);
			assert.strictEqual(merged[0].password, '22222222');
			assert.strictEqual(normalizeEsp32DeviceId('A0:B1:C2:D3:E4:F5'), DEVICE);
			assert.strictEqual(normalizeEsp32DeviceId('not-a-mac'), undefined);
		});

		test('the panel state carries no password or token', async () => {
			const { settings } = await pairedSettings();
			await settings.storeNetworks(DEVICE, [{ ssid: 'School', password: 'supersecret1' }]);
			const state = JSON.stringify(await settings.buildPanelState('esp32'));
			assert.ok(state.includes('School'));
			assert.ok(!state.includes('supersecret1'));
			assert.ok(!state.includes((await settings.getToken(DEVICE))!));
		});

		test('isPaired needs the same board and a stored token; forgetting deletes the secrets', async () => {
			const { settings, stores } = await pairedSettings();
			await settings.storeNetworks(DEVICE, [{ ssid: 'School', password: 'supersecret1' }]);
			assert.strictEqual(await settings.isPaired('esp32'), true);
			assert.strictEqual(await settings.isPaired('supermini'), false);
			await settings.removeDevice(DEVICE);
			assert.strictEqual(await settings.isPaired('esp32'), false);
			assert.strictEqual([...stores.secretMap.values()].filter(Boolean).length, 0);
		});

		test('a second board becomes the target; the first stays listed and can be chosen again', async () => {
			const { settings } = await pairedSettings();
			await settings.upsertDevice({ deviceId: 'a1b2c3d4e5f6', board: 'esp32' });
			assert.strictEqual((await settings.primaryDevice())?.deviceId, 'a1b2c3d4e5f6');
			await settings.setPrimary(DEVICE);
			assert.strictEqual((await settings.primaryDevice())?.deviceId, DEVICE);
			await settings.setPrimary('000000000000');
			assert.strictEqual((await settings.primaryDevice())?.deviceId, DEVICE, 'an unknown board is ignored');
			assert.strictEqual((await settings.load()).devices.length, 2);
		});

		test('remembered Wi-Fi names (spec 087) are cleaned, capped at five, and reach the panel without passwords', async () => {
			assert.deepStrictEqual(normalizeEsp32NetworkNames(['Home', ' Home', 'Home', 'Lab\u0007', '', 42, 'A', 'B', 'C', 'D']), ['Home', ' Home', 'Lab', 'A', 'B']);
			assert.strictEqual(normalizeEsp32NetworkNames('Home'), undefined);
			const { settings, token } = await pairedSettings();
			await settings.recordKnownNetworks(DEVICE, ['School', 'Home'], 'wifi');
			const device = (await settings.buildPanelState('esp32')).devices[0];
			assert.deepStrictEqual(device.knownNetworks?.ssids, ['School', 'Home']);
			assert.strictEqual(device.knownNetworks?.source, 'wifi');
			assert.ok(Number.isFinite(Date.parse(device.knownNetworks!.checkedAt)));
			assert.ok(!JSON.stringify(device).includes(token));
		});

		test('the same list seen again within a minute does not rewrite settings; a change does', async () => {
			const { settings, stores } = await pairedSettings();
			await settings.recordKnownNetworks(DEVICE, ['School'], 'wifi');
			let writes = 0;
			const update = stores.state.update;
			stores.state.update = async (key: string, value: unknown) => (++writes, update(key, value));
			await settings.recordKnownNetworks(DEVICE, ['School'], 'wifi');
			assert.strictEqual(writes, 0);
			await settings.recordKnownNetworks(DEVICE, ['School', 'Home'], 'usb');
			assert.strictEqual(writes, 1);
			await settings.recordKnownNetworks('000000000009', ['Other'], 'usb');
			assert.strictEqual(writes, 1, 'an unknown board is not added by a health reply');
		});

		test('adding Wi-Fi to a listed board keeps the upload target where it was', async () => {
			const { settings } = await pairedSettings();
			await settings.upsertDevice({ deviceId: 'a1b2c3d4e5f6', board: 'esp32' }, { makePrimary: false });
			assert.strictEqual((await settings.primaryDevice())?.deviceId, DEVICE);
		});
	});

	suite('Wi-Fi uploader', () => {
		const firmware = Buffer.from('firmware-image');
		const sha = crypto.createHash('sha256').update(firmware).digest('hex');
		const notFound: CyberBrickOtaAddressFinder = { find: async () => ({ status: 'not-found', reason: 'no-match' }), isOnLocalSubnet: () => true };

		function fakeBoard(options: { uploadStatus?: number; uploadBody?: unknown; ip?: string } = {}) {
			const calls: string[] = [];
			let booted = '';
			const transport: Esp32OtaTransport = async (url, request) => {
				calls.push(`${request.method} ${url}`);
				assert.strictEqual(request.headers.Authorization?.startsWith('Bearer '), true);
				if (!url.includes(options.ip ?? '192.168.0.20')) {throw Object.assign(new Error('down'), { code: 'EHOSTDOWN' });}
				if (url.endsWith('/health')) {
					return { status: 200, body: { deviceId: DEVICE, protocolVersion: 1, appSha256: booted, ipAddress: options.ip ?? '192.168.0.20', runtimeVersion: '1.0.0' } };
				}
				assert.strictEqual(request.headers['X-Singular-Content-Sha256'], sha);
				request.onSent?.(request.body!.length);
				if ((options.uploadStatus ?? 200) === 200) {booted = sha;}
				return { status: options.uploadStatus ?? 200, body: options.uploadBody ?? { ok: true } };
			};
			return { transport, calls };
		}

		test('pushes the firmware, finishes when the board accepts it, and confirms the boot in the background', async () => {
			const { settings } = await pairedSettings();
			const board = fakeBoard();
			const progress: number[] = [];
			const uploader = new Esp32OtaUploader(settings, { transport: board.transport, finder: notFound, readFile: async () => firmware, sleep: async () => undefined });
			const result = await uploader.upload('/build/firmware.bin', percent => progress.push(percent));
			assert.strictEqual(result.sha256, sha);
			assert.ok(board.calls.some(call => call.startsWith('POST http://192.168.0.20:8266/api/v1/upload')));
			assert.strictEqual(progress[progress.length - 1], 100);
			assert.strictEqual(await result.bootCheck, 'ok');

			// 板子收下了但新程式起不來、回到舊程式：上傳照樣算完成，背景確認回報 rolled-back
			let clock = 0;
			const rollback: Esp32OtaTransport = async (url, request) => {
				if (url.endsWith('/health')) {return { status: 200, body: { deviceId: DEVICE, protocolVersion: 1, appSha256: 'old' } };}
				request.onSent?.(request.body!.length);
				return { status: 200, body: { ok: true } };
			};
			const rolled = new Esp32OtaUploader(settings, { transport: rollback, finder: notFound, readFile: async () => firmware, sleep: async () => void (clock += 1000), now: () => clock });
			const accepted = await rolled.upload('/x');
			assert.strictEqual(await accepted.bootCheck, 'rolled-back');
		});

		test('maps board errors and never reports success for a wrong hash', async () => {
			const { settings } = await pairedSettings();
			const uploader = new Esp32OtaUploader(settings, {
				transport: fakeBoard({ uploadStatus: 422, uploadBody: { error: 'sha256' } }).transport,
				finder: notFound, readFile: async () => firmware, sleep: async () => undefined,
			});
			await assert.rejects(() => uploader.upload('/x'), (error: Esp32OtaError) => error.code === 'sha256');
			assert.strictEqual(classifyEsp32OtaResponse(401, { error: 'auth' }).code, 'auth');
			assert.strictEqual(classifyEsp32OtaResponse(413, { error: 'size' }).code, 'firmware-too-large');
			assert.strictEqual(classifyEsp32OtaResponse(409, {}).code, 'device-mismatch');
		});

		test('rediscovers the board when the remembered IP is gone, and says offline when it is not found', async () => {
			const { settings } = await pairedSettings('192.168.0.20');
			const board = fakeBoard({ ip: '192.168.0.77' });
			const finder: CyberBrickOtaAddressFinder = {
				find: async () => ({ status: 'found', ipAddress: '192.168.0.77', via: 'scan', health: { deviceId: DEVICE, protocolVersion: 1 } as never }),
				isOnLocalSubnet: () => true,
			};
			const uploader = new Esp32OtaUploader(settings, { transport: board.transport, finder, readFile: async () => firmware, sleep: async () => undefined });
			await uploader.upload('/x');
			assert.strictEqual((await settings.primaryDevice())?.lastKnownIp, '192.168.0.77');

			const lost = new Esp32OtaUploader(settings, { transport: fakeBoard({ ip: '10.0.0.1' }).transport, finder: notFound, readFile: async () => firmware, sleep: async () => undefined });
			await assert.rejects(() => lost.upload('/x'), (error: Esp32OtaError) => error.code === 'offline');
		});

		test('online check asks health once at the remembered IP and searches the LAN only when asked', async () => {
			const { settings } = await pairedSettings('192.168.0.20');
			const timeouts: number[] = [];
			const board = fakeBoard();
			const transport: Esp32OtaTransport = async (url, request) => {
				timeouts.push(request.timeoutMs ?? 0);
				return board.transport(url, request);
			};
			const online = new Esp32OtaUploader(settings, { transport, finder: notFound, readFile: async () => firmware });
			assert.strictEqual((await online.checkOnline())?.reachable, true);
			assert.deepStrictEqual(timeouts, [1500]);

			let searched = 0;
			const finder: CyberBrickOtaAddressFinder = {
				find: async () => {
					searched += 1;
					return { status: 'found', ipAddress: '192.168.0.77', via: 'scan', health: { deviceId: DEVICE, protocolVersion: 1 } as never };
				},
				isOnLocalSubnet: () => true,
			};
			const powerOff: Esp32OtaTransport = async () => {
				throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
			};
			const off = new Esp32OtaUploader(settings, { transport: powerOff, finder, readFile: async () => firmware, portProbe: async () => false });
			assert.deepStrictEqual(await off.checkOnline(), { deviceId: DEVICE, reachable: false });
			assert.strictEqual(searched, 0, 'the regular check must not sweep the network');
			assert.strictEqual((await off.checkOnline({ rediscover: true }))?.reachable, true);
			assert.strictEqual(searched, 1);
			assert.strictEqual((await settings.primaryDevice())?.lastKnownIp, '192.168.0.77');
		});

		test('online check treats a slow but open board as online and skips an address from another network', async () => {
			const { settings } = await pairedSettings('192.168.0.20');
			const slow: Esp32OtaTransport = async () => {
				throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
			};
			const busy = new Esp32OtaUploader(settings, { transport: slow, finder: notFound, readFile: async () => firmware, portProbe: async () => true });
			assert.deepStrictEqual(await busy.checkOnline(), { deviceId: DEVICE, reachable: true, busy: true });
			const closed = new Esp32OtaUploader(settings, { transport: slow, finder: notFound, readFile: async () => firmware, portProbe: async () => false });
			assert.strictEqual((await closed.checkOnline())?.reachable, false);

			let asked = 0;
			const counting: Esp32OtaTransport = async () => {
				asked += 1;
				throw Object.assign(new Error('down'), { code: 'EHOSTDOWN' });
			};
			const otherNetwork: CyberBrickOtaAddressFinder = { find: async () => ({ status: 'not-found', reason: 'no-match' }), isOnLocalSubnet: () => false };
			const moved = new Esp32OtaUploader(settings, { transport: counting, finder: otherNetwork, readFile: async () => firmware });
			assert.strictEqual((await moved.checkOnline())?.reachable, false);
			assert.strictEqual(asked, 0, 'an address outside every local network is not asked');
			assert.strictEqual(await moved.waitForBoard(30_000, DEVICE, { sameNetworkOnly: true }), undefined);
			assert.strictEqual(asked, 0, 'after adding a network this computer is not on, setup does not wait for the board');
		});

		test('refuses another board and reports not-paired without a pairing', async () => {
			const { settings } = await pairedSettings();
			const other: Esp32OtaTransport = async () => ({ status: 200, body: { deviceId: '000000000001', protocolVersion: 1 } });
			const uploader = new Esp32OtaUploader(settings, { transport: other, finder: notFound, readFile: async () => firmware, sleep: async () => undefined });
			await assert.rejects(() => uploader.upload('/x'), (error: Esp32OtaError) => error.code === 'device-mismatch');

			const stores = memoryStores();
			const empty = new Esp32OtaUploader(new Esp32OtaSettingsService(stores.state, stores.secrets, 'file:///w'), { readFile: async () => firmware });
			await assert.rejects(() => empty.upload('/x'), (error: Esp32OtaError) => error.code === 'not-paired');
		});

		test('a reset after the whole body went out counts only when the board boots the new image', async () => {
			const { settings } = await pairedSettings();
			let booted = '';
			let clock = 0;
			const transport: Esp32OtaTransport = async (url, request) => {
				if (url.endsWith('/health')) {return { status: 200, body: { deviceId: DEVICE, protocolVersion: 1, appSha256: booted } };}
				request.onSent?.(request.body!.length);
				booted = sha;
				throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
			};
			const uploader = new Esp32OtaUploader(settings, { transport, finder: notFound, readFile: async () => firmware, sleep: async () => void (clock += 1000), now: () => clock });
			assert.strictEqual((await uploader.upload('/x')).sha256, sha);
			booted = 'other';
			const never: Esp32OtaTransport = async (url, request) => {
				if (url.endsWith('/health')) {return { status: 200, body: { deviceId: DEVICE, protocolVersion: 1, appSha256: 'old' } };}
				request.onSent?.(request.body!.length);
				throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
			};
			const rolledBack = new Esp32OtaUploader(settings, { transport: never, finder: notFound, readFile: async () => firmware, sleep: async () => void (clock += 1000), now: () => clock });
			await assert.rejects(() => rolledBack.upload('/x'), (error: Esp32OtaError) => error.code === 'timeout');
		});
	});

	suite('setup firmware', () => {
		test('parses only reply lines and keeps secrets out of logs', () => {
			const parsed = parseServiceSessionOutput('noise\nSBOTA-R {"ok":true,"deviceId":"a0b1c2d3e4f5"}\r\nSBOTA-R {"ok":false,"error":"wifi"}\n');
			assert.strictEqual(parsed.replies.length, 2);
			assert.strictEqual(parsed.replies[1].error, 'wifi');
			assert.strictEqual(parseServiceSessionOutput('SBOTA-E {"error":"port"}').error, 'port');
			const described = JSON.stringify(describeServiceCommand({ cmd: 'provision', nets: [{ ssid: 'School', password: 'supersecret1' }], token: TOKEN, host: 'h' }));
			assert.ok(described.includes('School') && !described.includes('supersecret1') && !described.includes(TOKEN));
		});

		test('sends the session request on stdin, not on the command line', async () => {
			let seen: { args: string[]; stdin: string } | undefined;
			const firmware = new Esp32OtaServiceFirmware({
				workRoot: '/g', resourceRoot: '/r', fileSystem: memoryFiles().fileSystem,
				spawnWithStdin: async (_command, args, stdin) => {
					seen = { args, stdin };
					return { code: 0, stdout: 'SBOTA-R {"ok":true}\n' };
				},
			});
			await firmware.session({ run: async () => ({ code: 0, stdout: '', stderr: '' }), python: async () => '/py' }, '/dev/ttyUSB0', [
				{ cmd: 'provision', nets: [{ ssid: 'School', password: 'supersecret1' }], token: TOKEN, host: 'h' },
			]);
			assert.ok(seen && !seen.args.join(' ').includes('supersecret1') && seen.stdin.includes('supersecret1'));
		});

		test('tells compiling from writing, and one build folder serves every setup program version', async () => {
			const files = memoryFiles();
			const firmware = new Esp32OtaServiceFirmware({ workRoot: '/g', resourceRoot: path.join(ROOT, 'resources', 'esp32-ota'), fileSystem: { ...files.fileSystem, readFile: async () => 'source' } });
			assert.ok(!firmware.projectDir('supermini').includes(ESP32_OTA_SERVICE_VERSION), 'a new version recompiles only the changed file');
			const seen: string[] = [];
			await firmware.flash({
				run: async (_args, options) => {
					for (const line of [' - tool-esptoolpy @ 2.41100.0 (4.11.0)', 'Compiling .pio/build/src/main.cpp.o', 'esptool.py v4.11.0', 'Looking for upload port...', 'Uploading .pio/build/firmware.bin', 'MAC: a0:b1:c2:d3:e4:f5']) {
						options.onOutput?.(line);
						seen.push(line.trim().split(' ')[0]);
					}
					return { code: 0, stdout: '', stderr: '' };
				},
				python: async () => '/py',
			}, 'supermini', '/dev/ttyUSB0', () => seen.push('writing'));
			assert.deepStrictEqual(seen, ['-', 'Compiling', 'esptool.py', 'writing', 'Looking', 'Uploading', 'MAC:'], 'reported once, only after compiling');
		});

		test('non-English Wi-Fi names travel as raw UTF-8, which is all the board firmware can read', () => {
			const script = fs.readFileSync(path.join(ROOT, 'resources', 'esp32-ota', 'serial_session.py'), 'utf8');
			assert.match(script, /json\.dumps\(command, ensure_ascii=False/);
			assert.match(script, /sys\.stdin\.reconfigure\(encoding="utf-8"\)/);
			assert.match(script, /sys\.stdout\.reconfigure\(encoding="utf-8"\)/);
		});

		test('setup firmware platform matches the board configs the student program uses', () => {
			const boardConfigs = fs.readFileSync(path.join(ROOT, 'media', 'blockly', 'blocks', 'board_configs.js'), 'utf8');
			for (const board of ['esp32', 'supermini'] as const) {
				const ini = renderServicePlatformioIni(board);
				const [envLine, platformLine, boardLine] = ini.split('\n').slice(1, 4);
				assert.ok(boardConfigs.includes(`${envLine}\n${platformLine}\n${boardLine}\nframework = arduino`), `${board} platform drifted from board_configs.js`);
			}
		});
	});

	suite('provisioning', () => {
		function deps(helloId = DEVICE, provisionReply: Record<string, unknown> = { ok: true, ip: '192.168.0.33', ssid: 'School' }, helloNets?: string[]) {
			const stores = memoryStores();
			const settings = new Esp32OtaSettingsService(stores.state, stores.secrets, 'file:///w');
			const sessions: string[][] = [];
			const sent: Array<Record<string, unknown>> = [];
			let flashes = 0;
			const firmware = {
				flash: async () => (++flashes, DEVICE),
				session: async (_pio: unknown, _port: string, commands: Array<{ cmd: string }>) => {
					sessions.push(commands.map(command => command.cmd));
					sent.push(...commands);
					return commands.map(command =>
						command.cmd === 'hello'
							? { ok: true, deviceId: helloId, ...(helloNets ? { nets: helloNets } : {}) }
							: command.cmd === 'provision'
								? provisionReply
								: command.cmd === 'scan'
									? { ok: true, networks: [{ ssid: 'School', rssi: -70, secure: true }, { ssid: 'Cafe', rssi: -50, secure: false }, { ssid: 'School', rssi: -55, secure: true }, { ssid: '', rssi: -40, secure: true }] }
									: { ok: true }
					);
				},
			};
			let restored = 0;
			const service = new Esp32OtaProvisioningService({
				settings,
				firmware: firmware as never,
				withPlatformio: operation => operation({} as never),
				restoreProgram: async () => (++restored, true),
				verifyOverWifi: async () => ({ ipAddress: '192.168.0.34', ssid: 'School' }),
			});
			return { service, settings, sessions, sent, restoredCount: () => restored, flashCount: () => flashes, stores };
		}

		test('setup stores the pairing, restores the program, and reports all six steps', async () => {
			const { service, settings, restoredCount } = deps();
			const steps: string[] = [];
			const result = await service.provision({ board: 'esp32', port: '/dev/ttyUSB0', network: { ssid: 'School', password: 'supersecret1' } }, step => steps.push(step));
			assert.deepStrictEqual(steps, ['usb-selected', 'setup-flashed', 'identity-read', 'wifi-configured', 'program-restored', 'wifi-verified']);
			assert.strictEqual(result.wifiConnected, true);
			assert.strictEqual(restoredCount(), 1);
			assert.strictEqual(await settings.isPaired('esp32'), true);
			assert.strictEqual((await settings.primaryDevice())?.lastKnownIp, '192.168.0.34');
		});

		test('a board that reports another MAC than esptool flashed is refused', async () => {
			const { service, settings } = deps('000000000001');
			await assert.rejects(
				() => service.provision({ board: 'esp32', port: 'p', network: { ssid: 'School', password: 'supersecret1' } }),
				(error: Esp32OtaError) => error.code === 'usb-device-mismatch'
			);
			assert.strictEqual(await settings.isPaired('esp32'), false);
		});

		test('clear refuses a different paired board and forgets secrets for the right one', async () => {
			const { service, settings } = deps();
			await service.provision({ board: 'esp32', port: 'p', network: { ssid: 'School', password: 'supersecret1' } });
			await assert.rejects(() => service.clear('esp32', 'p', '000000000001'), (error: Esp32OtaError) => error.code === 'usb-device-mismatch');
			assert.strictEqual(await settings.isPaired('esp32'), true);
			const result = await service.clear('esp32', 'p', DEVICE);
			assert.strictEqual(result.deviceId, DEVICE);
			assert.strictEqual(await settings.isPaired('esp32'), false);
		});

		test('adding Wi-Fi (spec 087) sends only the new network, keeps the board list, and stores no password here', async () => {
			const { service, settings, sent, stores } = deps(DEVICE, { ok: true, ip: '192.168.0.33', ssid: 'Home', nets: ['Home', 'School', 'Lab'] }, ['School', 'Lab']);
			await service.provision({ board: 'esp32', port: 'p', network: { ssid: 'Home', password: 'supersecret1' } });
			const provision = sent.find(command => command.cmd === 'provision')!;
			assert.deepStrictEqual(provision.nets, [{ ssid: 'Home', password: 'supersecret1' }]);
			assert.strictEqual(provision.replace, undefined);
			const device = (await settings.buildPanelState('esp32')).devices[0];
			assert.deepStrictEqual(device.knownNetworks?.ssids, ['Home', 'School', 'Lab']);
			assert.strictEqual(device.knownNetworks?.source, 'usb');
			assert.ok(![...stores.secretMap.values()].some(value => value.includes('supersecret1')), 'the password stays on the board only');
			assert.ok(!JSON.stringify([...stores.stateMap.values()]).includes('supersecret1'));
		});

		test('adding Wi-Fi reports whether the board joined the new network or only an older one', async () => {
			const network = { ssid: '教室 Wi-Fi', password: 'supersecret1' };
			const joined = deps(DEVICE, { ok: true, ip: '192.168.0.33', ssid: '教室 Wi-Fi', nets: ['教室 Wi-Fi', 'School'] }, ['School']);
			assert.strictEqual((await joined.service.provision({ board: 'esp32', port: 'p', network })).joinedRequested, true);
			const older = deps(DEVICE, { ok: true, ip: '192.168.0.33', ssid: 'School', nets: ['教室 Wi-Fi', 'School'] }, ['School']);
			assert.strictEqual((await older.service.provision({ board: 'esp32', port: 'p', network })).joinedRequested, false);
			const none = deps(DEVICE, { ok: false, error: 'wifi', nets: ['教室 Wi-Fi', 'School'] }, ['School']);
			assert.strictEqual((await none.service.provision({ board: 'esp32', port: 'p', network })).joinedRequested, false);
		});

		test('switching to a remembered Wi-Fi (FR-013) sends no password and keeps the list', async () => {
			const list = ['Lab', 'School', 'A', 'B', 'C'];
			const { service, settings, sent } = deps(DEVICE, { ok: true, ip: '192.168.0.33', ssid: 'School', nets: ['School', 'Lab', 'A', 'B', 'C'] }, list);
			const request = { board: 'esp32' as const, port: 'p', network: { ssid: 'School', password: 'ignored-secret' }, useRemembered: true, expectedDeviceId: DEVICE };
			assert.strictEqual((await service.provision(request)).joinedRequested, true);
			const provision = sent.find(command => command.cmd === 'provision')!;
			assert.strictEqual(provision.remembered, true);
			assert.ok(!JSON.stringify(sent).includes('ignored-secret'), 'the board uses its own copy of the password');
			assert.deepStrictEqual((await settings.load()).devices[0].knownNetworks?.ssids, ['School', 'Lab', 'A', 'B', 'C']);
		});

		test('switching is refused, with nothing written, when the board forgot the network or no board was named', async () => {
			const forgot = deps(DEVICE, undefined, ['Lab']);
			const request = { board: 'esp32' as const, port: 'p', network: { ssid: 'School', password: '' }, useRemembered: true };
			await assert.rejects(() => forgot.service.provision({ ...request, expectedDeviceId: DEVICE }), (error: Esp32OtaError) => error.code === 'wifi-not-remembered');
			await assert.rejects(() => forgot.service.provision(request), (error: Esp32OtaError) => error.code === 'usb-device-mismatch');
			assert.ok(!forgot.sent.some(command => command.cmd === 'provision'));
			// Setup firmware that could not list its networks still answers for itself
			const answered = deps(DEVICE, { ok: false, error: 'unknown', nets: ['Lab'] });
			await assert.rejects(() => answered.service.provision({ ...request, expectedDeviceId: DEVICE }), (error: Esp32OtaError) => error.code === 'wifi-not-remembered');
		});

		test('a full board is not written until a network to replace is chosen', async () => {
			const full = ['A', 'B', 'C', 'D', 'E'];
			assert.strictEqual(esp32NetworksWouldOverflow(full, 'F'), true);
			assert.strictEqual(esp32NetworksWouldOverflow(full, 'C'), false, 'a remembered name is updated in place');
			assert.strictEqual(esp32NetworksWouldOverflow(full, 'F', 'B'), false);
			assert.strictEqual(esp32NetworksWouldOverflow(full, 'F', 'Z'), true, 'replacing a name the board does not have frees nothing');

			const refused = deps(DEVICE, undefined, full);
			await assert.rejects(
				() => refused.service.provision({ board: 'esp32', port: 'p', network: { ssid: 'F', password: '' } }),
				(error: Esp32OtaError) => error.code === 'wifi-full' && JSON.stringify(error.nets) === JSON.stringify(full)
			);
			assert.ok(!refused.sent.some(command => command.cmd === 'provision'));
			assert.deepStrictEqual((await refused.settings.load()).devices, [], 'nothing is paired by a refused add');

			const replaced = deps(DEVICE, { ok: true, ip: '192.168.0.33', ssid: 'F', nets: ['F', 'A', 'C', 'D', 'E'] }, full);
			await replaced.service.provision({ board: 'esp32', port: 'p', network: { ssid: 'F', password: '' }, replaceSsid: 'B' });
			assert.strictEqual(replaced.sent.find(command => command.cmd === 'provision')!.replace, 'B');
		});

		test('the board answering full is reported as wifi-full with its list', async () => {
			const { service, settings } = deps(DEVICE, { ok: false, error: 'full', nets: ['A', 'B', 'C', 'D', 'E'] });
			await settings.upsertDevice({ deviceId: DEVICE, board: 'esp32' });
			await assert.rejects(
				() => service.provision({ board: 'esp32', port: 'p', network: { ssid: 'F', password: '' } }),
				(error: Esp32OtaError) => error.code === 'wifi-full'
			);
			assert.deepStrictEqual((await settings.load()).devices[0].knownNetworks?.ssids, ['A', 'B', 'C', 'D', 'E']);
		});

		test('adding Wi-Fi to a chosen board refuses another board on USB and keeps the upload target', async () => {
			const other = 'a1b2c3d4e5f6';
			const wrong = deps(DEVICE);
			await assert.rejects(
				() => wrong.service.provision({ board: 'esp32', port: 'p', network: { ssid: 'Home', password: '' }, expectedDeviceId: other }),
				(error: Esp32OtaError) => error.code === 'usb-device-mismatch'
			);
			assert.ok(!wrong.sent.some(command => command.cmd === 'provision'), 'nothing is written to the wrong board');

			const { service, settings } = deps(DEVICE, { ok: true, ip: '192.168.0.33', ssid: 'Home', nets: ['Home'] });
			await settings.upsertDevice({ deviceId: other, board: 'esp32' });
			await settings.upsertDevice({ deviceId: DEVICE, board: 'esp32' }, { makePrimary: false });
			await settings.setPrimary(other);
			await service.provision({ board: 'esp32', port: 'p', network: { ssid: 'Home', password: '' }, expectedDeviceId: DEVICE });
			assert.strictEqual((await settings.primaryDevice())?.deviceId, other);
		});
	});

	suite('Wi-Fi scan', () => {
		function scanDeps() {
			const sessions: string[][] = [];
			let flashes = 0;
			let restored = 0;
			const stores = memoryStores();
			const settings = new Esp32OtaSettingsService(stores.state, stores.secrets, 'file:///w');
			const service = new Esp32OtaProvisioningService({
				settings,
				firmware: {
					flash: async () => (++flashes, DEVICE),
					session: async (_pio: unknown, _port: string, commands: Array<{ cmd: string }>) => {
						sessions.push(commands.map(command => command.cmd));
						return commands.map(command =>
							command.cmd === 'hello'
								? { ok: true, deviceId: DEVICE }
								: command.cmd === 'scan'
									? { ok: true, networks: [{ ssid: 'School', rssi: -70, secure: true }, { ssid: 'Cafe', rssi: -50, secure: false }, { ssid: 'School', rssi: -55, secure: true }] }
									: { ok: true, ip: '192.168.0.33', ssid: 'School' }
						);
					},
				} as never,
				withPlatformio: operation => operation({} as never),
				restoreProgram: async () => (++restored, true),
				verifyOverWifi: async () => ({ ipAddress: '192.168.0.34', ssid: 'School' }),
			});
			return { service, settings, sessions, flashCount: () => flashes, restoredCount: () => restored };
		}

		test('keeps the strongest entry per name, strongest first, and drops hidden names', () => {
			assert.deepStrictEqual(
				summarizeEsp32Scan([{ ssid: 'A', rssi: -80, secure: true }, { ssid: 'B', rssi: -40, secure: false }, { ssid: 'A', rssi: -60, secure: true }, { ssid: '', rssi: -30, secure: true }]),
				[{ ssid: 'B', rssi: -40, secure: false }, { ssid: 'A', rssi: -60, secure: true }]
			);
		});

		test('scanning flashes the setup firmware once and setup reuses it', async () => {
			const { service, flashCount, restoredCount, settings } = scanDeps();
			const steps: string[] = [];
			const scan = await service.scan('esp32', 'p', step => steps.push(step));
			assert.deepStrictEqual(scan.networks.map(net => net.ssid), ['Cafe', 'School']);
			assert.deepStrictEqual(steps, ['setup-flashed']);
			assert.strictEqual(service.hasSetupFirmware('p'), true);
			await service.scan('esp32', 'p');
			assert.strictEqual(flashCount(), 1, 'a second scan reuses the setup firmware');
			await service.provision({ board: 'esp32', port: 'p', network: { ssid: 'School', password: 'supersecret1' } });
			assert.strictEqual(flashCount(), 1, 'setup after a scan does not flash again');
			assert.strictEqual(restoredCount(), 1);
			assert.strictEqual(service.hasSetupFirmware(), false);
			assert.strictEqual(await settings.isPaired('esp32'), true);
			assert.strictEqual(await service.release(), true);
			assert.strictEqual(restoredCount(), 1, 'nothing to put back after setup restored the program');
		});

		test('closing after a scan puts the program back; another port flashes again', async () => {
			const { service, flashCount, restoredCount } = scanDeps();
			await service.scan('esp32', 'p');
			await service.scan('esp32', 'q');
			assert.strictEqual(flashCount(), 2);
			assert.strictEqual(await service.release(), true);
			assert.strictEqual(restoredCount(), 1);
			assert.strictEqual(service.hasSetupFirmware(), false);
		});
	});

	suite('WebView message contract', () => {
		test('every esp32Ota message the extension posts reaches the WebView handler', () => {
			const controller = fs.readFileSync(path.join(ROOT, 'src', 'webview', 'esp32OtaMessageController.ts'), 'utf8');
			const webview = fs.readFileSync(path.join(ROOT, 'media', 'js', 'blocklyEdit.js'), 'utf8');
			const posted = new Set(controller.match(/'esp32Ota[A-Za-z]*(?:Result|Progress|State)'/g)?.map(name => name.slice(1, -1)));
			assert.ok(posted.size >= 9, `expected the controller's posted messages, found ${[...posted].join(', ')}`);
			// The case labels right before the main switch's handleEsp32OtaMessage(message) call
			const routed = webview.match(/((?:\s*case '[A-Za-z0-9]+':)+)\s*handleEsp32OtaMessage\(message\);/);
			assert.ok(routed, 'the WebView message switch must route esp32Ota messages to handleEsp32OtaMessage');
			for (const name of posted) {
				assert.ok(routed[1].includes(`case '${name}':`), `${name} is posted by the extension but the WebView message switch drops it`);
			}
		});
	});

	suite('remembered Wi-Fi contract (spec 087)', () => {
		function body(source: string, signature: string): string {
			const start = source.indexOf(signature);
			assert.ok(start >= 0, `${signature} exists`);
			return source.slice(start, source.indexOf('\n}\n', start));
		}

		test('setup firmware merges into the board list, refuses when full, and reports names only', () => {
			const provision = body(SERVICE, 'static void sbProvision');
			assert.match(provision, /sbLoadNets\(/, 'the board list is read before writing');
			assert.match(provision, /\\"error\\":\\"full\\"/);
			assert.ok(provision.indexOf('error\\":\\"full') < provision.indexOf('prefs.clear()'), 'full is answered before anything is cleared');
			assert.ok(!/password/i.test(body(SERVICE, 'static String sbNetsJson')));
			assert.match(body(SERVICE, 'static void sbHello'), /\\"nets\\":/);
		});

		test('the network that answered during setup is the one the runtime joins next', () => {
			const provision = body(SERVICE, 'static void sbProvision');
			const connected = provision.indexOf('WiFi.status() == WL_CONNECTED) {');
			const saved = provision.indexOf('prefs.putString("last", ssids[i])');
			assert.ok(connected > 0 && saved > connected, 'only a network that answered becomes the preferred one');
			assert.ok(saved < provision.indexOf('\\"ok\\":true', saved), 'saved before the reply');
			assert.match(body(RUNTIME, 'bool sbConnectWifi'), /if \(sbNetSsid\[i\] == sbLastSsid\) first = i;/);
			assert.ok(SERVICE.includes(`#define SB_SERVICE_VERSION "${ESP32_OTA_SERVICE_VERSION}"`), 'the cached setup firmware is keyed by this version');
		});

		test('switching uses the stored password and prefers the chosen network even when it is out of range', () => {
			const provision = body(SERVICE, 'static void sbProvision');
			assert.match(provision, /passwords\[0\] = oldPasswords\[stored\];/);
			assert.ok(provision.indexOf('error\\":\\"unknown') < provision.indexOf('prefs.clear()'), 'an unknown name is answered before anything is cleared');
			assert.match(provision, /const String last = remembered \? ssids\[0\] : prefs\.getString\("last", ""\);/);
		});

		test('runtime health reports the remembered names, never the passwords', () => {
			const health = body(RUNTIME, 'void sbHandleHealth');
			assert.match(health, /sbNetSsid/);
			assert.ok(!/sbNetPassword/.test(health));
		});
	});

	suite('packaging contract', () => {
		test('the installed extension reads the board programs from dist, where webpack copies them', () => {
			const handler = fs.readFileSync(path.join(ROOT, 'src', 'webview', 'messageHandler.ts'), 'utf8');
			assert.match(handler, /resourceRoot: vscodeApi\.Uri\.joinPath\(this\.context\.extensionUri, 'dist', 'esp32-ota'\)/);
			const webpackConfig = fs.readFileSync(path.join(ROOT, 'webpack.config.js'), 'utf8');
			assert.match(webpackConfig, /from: 'resources\/esp32-ota', to: 'esp32-ota'/);
			const vsixSmoke = fs.readFileSync(path.join(ROOT, 'scripts', 'managed-runtime', 'smoke-vsix.js'), 'utf8');
			for (const file of ['runtime/singular_blockly_ota.cpp', 'service/main.cpp', 'serial_session.py']) {
				assert.ok(fs.existsSync(path.join(ROOT, 'resources', 'esp32-ota', file)), file);
				assert.ok(vsixSmoke.includes(`extension/dist/esp32-ota/${file}`), file);
			}
		});
	});

	suite('runtime and generator contracts', () => {
		test('runtime starts before setup(), defers rollback, checks the token, and never drops Wi-Fi', () => {
			assert.ok(RUNTIME.startsWith(ESP32_OTA_RUNTIME_MARKER));
			assert.match(RUNTIME, /extern "C" void initVariant\(\)/);
			assert.match(RUNTIME, /extern "C" bool verifyRollbackLater\(\) \{ return true; \}/);
			assert.match(RUNTIME, /esp_ota_mark_app_valid_cancel_rollback\(\)/);
			assert.match(RUNTIME, /sbSafeEquals\(sbServer->header\("Authorization"\)/);
			assert.match(RUNTIME, /sbSendError\(401, "auth"\)/);
			assert.ok(!/WiFi\.disconnect\(/.test(RUNTIME), 'the runtime must not disconnect the student\'s Wi-Fi');
		});

		test('RC generator asks the runtime before dropping Wi-Fi, with a weak default that keeps the old behaviour', () => {
			const generator = fs.readFileSync(path.join(ROOT, 'media', 'blockly', 'generators', 'arduino', 'esp32-rc.js'), 'utf8');
			assert.match(generator, /extern "C" bool __attribute__\(\(weak\)\) _sbOtaKeepWifiForRc\(uint8_t channel\) \{ \(void\)channel; return false; \}/);
			assert.match(generator, /if \(!_sbOtaKeepWifiForRc\(channel\)\) \{\n\s+if \(!WiFi\.mode\(WIFI_STA\)\) return false;\n\s+WiFi\.setAutoReconnect\(false\);\n\s+WiFi\.disconnect\(\);/);
			assert.match(RUNTIME, /extern "C" bool _sbOtaKeepWifiForRc\(uint8_t channel\)/);
		});
	});
});
