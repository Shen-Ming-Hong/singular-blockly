import * as net from 'net';
import assert = require('assert');
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { suite, test, beforeEach } from 'mocha';
import { CyberBrickOtaUploader, CyberBrickFetch, CYBERBRICK_OTA_AGENT_TARGET_VERSION } from '../../services/cyberbrickOtaUploader';
import { CyberBrickUploadSettingsService } from '../../services/cyberbrickUploadSettingsService';
import { MockSecretStorage, MockWorkspaceConfiguration, createCyberBrickMockContext } from '../helpers/cyberbrickUploadMocks';
import { CYBERBRICK_OTA_RC_MAIN_BOOTSTRAP_START } from '../../services/cyberbrickOtaAgentSource';
import { CYBERBRICK_OTA_REMOTE_PATH } from '../../types/cyberbrickUpload';
import { CYBERBRICK_TEST_DEVICE_ID, CYBERBRICK_TEST_TOKEN, createCyberBrickDevice, createCyberBrickUploadSettings } from '../fixtures/cyberbrickUploadFixtures';

suite('CyberBrickOtaUploader', () => {
	let secrets: MockSecretStorage;
	let configuration: MockWorkspaceConfiguration;
	let settingsService: CyberBrickUploadSettingsService;
	let fetchStub: sinon.SinonStub;

	beforeEach(async () => {
		secrets = new MockSecretStorage();
		configuration = new MockWorkspaceConfiguration();
		settingsService = new CyberBrickUploadSettingsService(createCyberBrickMockContext(secrets), vscode.Uri.file('/workspace'), {
			configuration,
			now: () => new Date('2026-01-20T12:00:00.000Z'),
		});
		fetchStub = sinon.stub();
	});

	function jsonResponse(status: number, body: unknown) {
		return {
			ok: status >= 200 && status < 300,
			status,
			json: async () => body,
			text: async () => JSON.stringify(body),
		};
	}

	async function seedReadyDevice() {
		const device = createCyberBrickDevice({ lastKnownIp: '192.168.1.50', otaPort: 8266 });
		configuration.values.set(CYBERBRICK_TEST_DEVICE_ID, 'unused');
		configuration.values.set('singular-blockly.cyberbrick.uploadSettings', createCyberBrickUploadSettings({
			pairedDevices: [device],
			primaryDeviceId: device.deviceId,
		}));
		await settingsService.storeDeviceSecret(device.deviceId, 'otaToken', CYBERBRICK_TEST_TOKEN);
		return device;
	}

	test('fails readiness before network calls when OTA token is missing', async () => {
		const device = createCyberBrickDevice({ lastKnownIp: '192.168.1.50' });
		configuration.values.set('singular-blockly.cyberbrick.uploadSettings', createCyberBrickUploadSettings({
			pairedDevices: [device],
			primaryDeviceId: device.deviceId,
		}));
		const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch });

		const readiness = await uploader.checkReadiness();

		assert.strictEqual(readiness.ready, false);
		assert(readiness.blockingReasons.includes('missing-ota-token'));
		assert.strictEqual(fetchStub.called, false);
	});

	test('remembers the Wi-Fi name the agent reports in health (spec 081 T034)', async () => {
		const device = await seedReadyDevice();
		fetchStub.resolves(jsonResponse(200, {
			deviceId: device.deviceId,
			agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
			protocolVersion: 2,
			appPath: CYBERBRICK_OTA_REMOTE_PATH,
			ssid: 'Home',
			rssi: -64,
		}));
		const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch });

		await uploader.checkReadiness();

		const { seenAt, ...wifi } = settingsService.getDeviceWifiStatuses([device.deviceId])[device.deviceId];
		assert.deepStrictEqual(wifi, { connected: true, ssid: 'Home', rssi: -64, ipAddress: '192.168.1.50', source: 'wifi' });
		assert.ok(!Number.isNaN(Date.parse(seenAt)));
	});

	test('does not record Wi-Fi details from a health answer for a different board', async () => {
		const device = await seedReadyDevice();
		fetchStub.resolves(jsonResponse(200, { deviceId: 'someone-else', protocolVersion: 2, appPath: CYBERBRICK_OTA_REMOTE_PATH, ssid: 'Other' }));
		const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch });

		await uploader.checkReadiness();

		assert.deepStrictEqual(settingsService.getDeviceWifiStatuses([device.deviceId]), {});
	});

	test('times out a health answer whose body never arrives and aborts the request (2026-12-05)', async () => {
		await seedReadyDevice();
		let signal: AbortSignal | undefined;
		fetchStub.callsFake(async (_url: string, init?: { signal?: AbortSignal }) => {
			signal = init?.signal;
			// 板子回應到一半斷線：標頭到了，內容永遠不來
			return { ok: true, status: 200, json: () => new Promise(() => undefined), text: () => new Promise(() => undefined) };
		});
		const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch });

		const startedAt = Date.now();
		const readiness = await uploader.checkReadiness(undefined, { healthTimeoutMs: 50 });

		assert.strictEqual(readiness.ready, false);
		assert(readiness.blockingReasons.includes('timeout'));
		assert(Date.now() - startedAt < 2000, 'the check ends at the health timeout instead of hanging');
		assert.strictEqual(signal?.aborted, true, 'the half-open request is aborted');
	});

	test('probes the saved OTA address and port without sending a token (Ray 2026-12-05)', async () => {
		const device = await seedReadyDevice();
		const probes: Array<[string, number, number]> = [];
		const uploader = new CyberBrickOtaUploader(settingsService, {
			fetch: fetchStub as unknown as CyberBrickFetch,
			portProbe: async (host, port, timeoutMs) => {
				probes.push([host, port, timeoutMs]);
				return true;
			},
		});

		assert.strictEqual(await uploader.isAgentPortOpen(device.deviceId, 1500), true);
		assert.strictEqual(await uploader.isAgentPortOpen('cyberbrick-not-paired', 1500), false);
		assert.deepStrictEqual(probes, [['192.168.1.50', 8266, 1500]]);
		assert.strictEqual(fetchStub.called, false);
	});

	test('the default port probe connects for real and reports a closed port', async () => {
		const server = net.createServer(socket => socket.destroy());
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
		const openPort = (server.address() as net.AddressInfo).port;
		const device = createCyberBrickDevice({ lastKnownIp: '127.0.0.1', otaPort: openPort });
		configuration.values.set('singular-blockly.cyberbrick.uploadSettings', createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId }));
		const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch });
		try {
			assert.strictEqual(await uploader.isAgentPortOpen(device.deviceId, 1000), true);
		} finally {
			await new Promise<void>(resolve => server.close(() => resolve()));
		}
		assert.strictEqual(await uploader.isAgentPortOpen(device.deviceId, 1000), false, 'nothing listens after close');
	});

	test('back-to-back requests survive an agent that closes each connection without saying so (Ray 2026-12-05)', async () => {
		// 跟板子上的 agent 一樣：HTTP/1.1 回應、沒有 Connection: close，送完稍後才關掉連線
		const server = net.createServer(socket => {
			socket.once('data', () => {
				const body = JSON.stringify({ deviceId: CYBERBRICK_TEST_DEVICE_ID, agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION, protocolVersion: 2, appPath: CYBERBRICK_OTA_REMOTE_PATH });
				socket.write(`HTTP/1.1 200 OK\r\nContent-Length:${Buffer.byteLength(body)}\r\n\r\n${body}`);
				setTimeout(() => socket.destroy(), 30);
			});
		});
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
		const device = createCyberBrickDevice({ lastKnownIp: '127.0.0.1', otaPort: (server.address() as net.AddressInfo).port });
		configuration.values.set('singular-blockly.cyberbrick.uploadSettings', createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId }));
		await settingsService.storeDeviceSecret(device.deviceId, 'otaToken', CYBERBRICK_TEST_TOKEN);
		const uploader = new CyberBrickOtaUploader(settingsService);
		try {
			for (let i = 0; i < 5; i++) {
				const readiness = await uploader.checkReadiness(device.deviceId, { healthTimeoutMs: 2000 });
				assert.strictEqual(readiness.ready, true, `request ${i + 1} must not reuse a connection the agent closed`);
			}
		} finally {
			await new Promise<void>(resolve => server.close(() => resolve()));
		}
	});

	test('detects identity mismatch during health validation', async () => {
		await seedReadyDevice();
		fetchStub.resolves(jsonResponse(200, {
			deviceId: 'different-device',
			agentVersion: '1.0.0',
			protocolVersion: 1,
			supportedProtocolVersions: [1],
			appPath: CYBERBRICK_OTA_REMOTE_PATH,
			status: 'ready',
		}));
		const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch });

		const readiness = await uploader.checkReadiness();

		assert.strictEqual(readiness.ready, false);
		assert(readiness.blockingReasons.includes('identity-mismatch'));
	});

	test('uploads /app/rc_main.py with v2 raw binary upload protocol', async () => {
		const device = await seedReadyDevice();
		fetchStub.onFirstCall().resolves(jsonResponse(200, {
			deviceId: device.deviceId,
			agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
			protocolVersion: 2,
			supportedProtocolVersions: [2],
			appPath: CYBERBRICK_OTA_REMOTE_PATH,
			status: 'ready',
		}));
		fetchStub.onSecondCall().callsFake(async (_url: string, init: any) => {
			const sha256 = init.headers['X-Singular-Content-Sha256'];
			const opId = init.headers['X-Singular-Operation-Id'];
			return jsonResponse(200, {
				operationId: opId,
				deviceId: device.deviceId,
				remotePath: CYBERBRICK_OTA_REMOTE_PATH,
				bytesWritten: init.body.length,
				contentSha256: sha256,
				restarted: false,
				status: 'written',
			});
		});
		const uploader = new CyberBrickOtaUploader(settingsService, {
			fetch: fetchStub as unknown as CyberBrickFetch,
			operationIdFactory: () => 'op-test',
		});

		const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

		assert.strictEqual(result.status, 'succeeded');
		assert.strictEqual(result.remotePath, CYBERBRICK_OTA_REMOTE_PATH);
		assert.strictEqual(fetchStub.callCount, 2, 'fast-path upload should reuse the successful readiness health check instead of resetting first');
		assert.strictEqual(fetchStub.secondCall.args[0], 'http://192.168.1.50:8266/api/v1/upload');
		assert.strictEqual(fetchStub.secondCall.args[1].headers.Authorization.includes(CYBERBRICK_TEST_TOKEN), true);
		assert.strictEqual(fetchStub.secondCall.args[1].headers['Content-Type'], 'application/octet-stream');
		assert.strictEqual(fetchStub.firstCall.args[1].headers.Connection, 'close', 'health must not leave a connection the agent already closed');
		assert.strictEqual(fetchStub.secondCall.args[1].headers.Connection, 'close', 'upload must open its own connection');
		const uploadedCode = Buffer.from(fetchStub.secondCall.args[1].body).toString('utf8');
		assert.ok(uploadedCode.startsWith(CYBERBRICK_OTA_RC_MAIN_BOOTSTRAP_START));
		assert.ok(uploadedCode.includes('_singular_blockly_ota_agent.start_background(False)'));
		assert.ok(uploadedCode.includes('try:\n    print(1)\n'));
		assert.ok(uploadedCode.includes('_singular_blockly_ota_sys.print_exception(_singular_blockly_ota_exc)'));
	});

	test('does not fall back to USB on token rejection', async () => {
		await seedReadyDevice();
		fetchStub.resolves(jsonResponse(401, { error: 'token-rejected' }));
		const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch });

		const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

		assert.strictEqual(result.status, 'failed');
		assert.strictEqual(result.errorCode, 'token-rejected');
	});

	test('recovers preflight health probing when the device is briefly too busy to answer the first readiness check', async () => {
		const device = await seedReadyDevice();
		fetchStub.onFirstCall().rejects(new Error('socket hang up'));
		fetchStub.onSecondCall().resolves(jsonResponse(200, {
			deviceId: device.deviceId,
			agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
			protocolVersion: 2,
			supportedProtocolVersions: [2],
			appPath: CYBERBRICK_OTA_REMOTE_PATH,
			status: 'ready',
		}));
		fetchStub.onThirdCall().callsFake(async (_url: string, init: any) => {
			const sha256 = init.headers['X-Singular-Content-Sha256'];
			const opId = init.headers['X-Singular-Operation-Id'];
			return jsonResponse(200, {
				operationId: opId,
				deviceId: device.deviceId,
				remotePath: CYBERBRICK_OTA_REMOTE_PATH,
				bytesWritten: init.body.length,
				contentSha256: sha256,
				restarted: false,
				status: 'written',
			});
		});
		const uploader = new CyberBrickOtaUploader(settingsService, {
			fetch: fetchStub as unknown as CyberBrickFetch,
			operationIdFactory: () => 'op-recover',
			retryIntervalMs: 0,
		});

		const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

		assert.strictEqual(result.status, 'succeeded');
		assert.strictEqual(fetchStub.callCount, 3, 'upload should retry readiness once before the final /upload call');
		assert.strictEqual(fetchStub.thirdCall.args[0], 'http://192.168.1.50:8266/api/v1/upload');
	});

	test('continues with the main upload when transient preflight health probing never catches the response window', async () => {
		const device = await seedReadyDevice();
		const requestedUrls: string[] = [];
		fetchStub.callsFake(async (url: string, init?: any) => {
			requestedUrls.push(url);
			if (url.endsWith('/health')) {
				throw Object.assign(new Error('socket hang up'), { code: 'network-error' });
			}
			const sha256 = init.headers['X-Singular-Content-Sha256'];
			const opId = init.headers['X-Singular-Operation-Id'];
			return jsonResponse(200, {
				operationId: opId,
				deviceId: device.deviceId,
				remotePath: CYBERBRICK_OTA_REMOTE_PATH,
				bytesWritten: init.body.length,
				contentSha256: sha256,
				restarted: false,
				status: 'written',
			});
		});
		const uploader = new CyberBrickOtaUploader(settingsService, {
			fetch: fetchStub as unknown as CyberBrickFetch,
			operationIdFactory: () => 'op-optimistic-window',
			healthTimeoutMs: 20,
			retryIntervalMs: 0,
		});

		const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

		assert.strictEqual(result.status, 'succeeded');
		assert.ok(requestedUrls.filter(url => url.endsWith('/health')).length >= 2, 'preflight should still probe health briefly before falling back to the optimistic upload path');
		assert.ok(requestedUrls.some(url => url.endsWith('/upload')), 'uploader should continue into the main /upload call even if health keeps missing the response window');
		assert.ok(!requestedUrls.some(url => url.endsWith('/reset')), 'optimistic preflight fallback should not pay a reset cost before the first direct upload attempt');
	});

	test('reuses the successful readiness window instead of requiring a second immediate health fetch before upload', async () => {
		const device = await seedReadyDevice();
		fetchStub.onFirstCall().resolves(jsonResponse(200, {
			deviceId: device.deviceId,
			agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
			protocolVersion: 2,
			supportedProtocolVersions: [2],
			appPath: CYBERBRICK_OTA_REMOTE_PATH,
			status: 'ready',
		}));
		fetchStub.onSecondCall().callsFake(async (_url: string, init: any) => {
			const sha256 = init.headers['X-Singular-Content-Sha256'];
			const opId = init.headers['X-Singular-Operation-Id'];
			return jsonResponse(200, {
				operationId: opId,
				deviceId: device.deviceId,
				remotePath: CYBERBRICK_OTA_REMOTE_PATH,
				bytesWritten: init.body.length,
				contentSha256: sha256,
				restarted: false,
				status: 'written',
			});
		});
		const uploader = new CyberBrickOtaUploader(settingsService, {
			fetch: fetchStub as unknown as CyberBrickFetch,
			operationIdFactory: () => 'op-single-window',
		});

		const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

		assert.strictEqual(result.status, 'succeeded');
		assert.strictEqual(fetchStub.callCount, 2, 'upload should proceed once the first readiness window succeeds');
	});

	test('retries after direct upload window times out by polling agent recovery', async () => {
		const device = await seedReadyDevice();
		fetchStub.onFirstCall().resolves(jsonResponse(200, {
			deviceId: device.deviceId,
			agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
			protocolVersion: 2,
			supportedProtocolVersions: [2],
			appPath: CYBERBRICK_OTA_REMOTE_PATH,
			status: 'ready',
		}));
		fetchStub.onSecondCall().returns(new Promise(() => undefined));
		fetchStub.onThirdCall().resolves(jsonResponse(200, { restarting: true }));
		fetchStub.onCall(3).resolves(jsonResponse(200, {
			deviceId: device.deviceId,
			agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
			protocolVersion: 2,
			supportedProtocolVersions: [2],
			appPath: CYBERBRICK_OTA_REMOTE_PATH,
			status: 'ready',
		}));
		fetchStub.onCall(4).callsFake(async (_url: string, init: any) => {
			const sha256 = init.headers['X-Singular-Content-Sha256'];
			const opId = init.headers['X-Singular-Operation-Id'];
			return jsonResponse(200, {
				operationId: opId,
				deviceId: device.deviceId,
				remotePath: CYBERBRICK_OTA_REMOTE_PATH,
				bytesWritten: init.body.length,
				contentSha256: sha256,
				restarted: false,
				status: 'written',
			});
		});
		const uploader = new CyberBrickOtaUploader(settingsService, {
			fetch: fetchStub as unknown as CyberBrickFetch,
			operationIdFactory: () => 'op-reset-retry',
			uploadTimeoutMs: 10,
		});

		const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

		assert.strictEqual(result.status, 'succeeded');
		assert.strictEqual(fetchStub.callCount, 5, 'upload should retry once after agent recovery polling when the direct attempt times out');
		// Agent recovery uses /reset endpoint to trigger device reboot, then polls /health for readiness
		assert.strictEqual(fetchStub.getCall(2).args[0], 'http://192.168.1.50:8266/api/v1/reset', 'should call reset to trigger recovery');
		assert.strictEqual(fetchStub.getCall(4).args[0], 'http://192.168.1.50:8266/api/v1/upload');
	});

	suite('LAN rediscovery after a network change (spec 081)', () => {
		const NEW_IP = '192.168.0.174';
		const liveHealth = (deviceId: string) => ({
			deviceId,
			agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
			protocolVersion: 2,
			supportedProtocolVersions: [2],
			appPath: CYBERBRICK_OTA_REMOTE_PATH,
			status: 'ready',
		});

		function hostDown() {
			return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'EHOSTDOWN' } }));
		}

		function createFinder(result: unknown, onLocalSubnet: boolean) {
			return {
				find: sinon.stub().resolves(result),
				isOnLocalSubnet: sinon.stub().returns(onLocalSubnet),
			};
		}

		function fakeAgentAt(ip: string, deviceId: string) {
			fetchStub.callsFake(async (url: string, init: any) => {
				if (!url.startsWith(`http://${ip}:`)) {
					return hostDown();
				}
				if (url.endsWith('/health')) {
					return jsonResponse(200, liveHealth(deviceId));
				}
				return jsonResponse(200, {
					operationId: init.headers['X-Singular-Operation-Id'],
					deviceId,
					remotePath: CYBERBRICK_OTA_REMOTE_PATH,
					bytesWritten: init.body.length,
					contentSha256: init.headers['X-Singular-Content-Sha256'],
					restarted: false,
					status: 'written',
				});
			});
		}

		test('uploads to the rediscovered address and remembers it when the old one is on another network', async () => {
			const device = await seedReadyDevice();
			fakeAgentAt(NEW_IP, device.deviceId);
			const finder = createFinder({ status: 'found', ipAddress: NEW_IP, health: liveHealth(device.deviceId) }, false);
			const uploader = new CyberBrickOtaUploader(settingsService, {
				fetch: fetchStub as unknown as CyberBrickFetch,
				lanDiscovery: finder,
				healthTimeoutMs: 50,
				retryIntervalMs: 10,
			});
			const stages: string[] = [];

			const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' }, run => stages.push(run.stageMessage));

			assert.strictEqual(result.status, 'succeeded');
			assert.strictEqual(finder.find.callCount, 1);
			assert.strictEqual(finder.find.firstCall.args[1], CYBERBRICK_TEST_TOKEN);
			assert.ok(stages.includes('Searching for CyberBrick on this network...'));
			assert.ok(!stages.some(stage => stage.includes('briefly checking')), 'an address on another network skips the busy-window wait');
			const uploadCall = fetchStub.getCalls().find(call => String(call.args[0]).endsWith('/upload'));
			assert.strictEqual(uploadCall?.args[0], `http://${NEW_IP}:8266/api/v1/upload`);
			const saved = await settingsService.loadSettings();
			assert.strictEqual(saved.pairedDevices[0].lastKnownIp, NEW_IP);
		});

		test('looks for its own board when another CyberBrick now answers at the old address', async () => {
			const device = await seedReadyDevice();
			fetchStub.callsFake(async (url: string, init: any) => {
				if (url.startsWith('http://192.168.1.50:')) {
					return jsonResponse(401, { error: 'auth' });
				}
				if (!url.startsWith(`http://${NEW_IP}:`)) {
					return hostDown();
				}
				if (url.endsWith('/health')) {
					return jsonResponse(200, liveHealth(device.deviceId));
				}
				return jsonResponse(200, {
					operationId: init.headers['X-Singular-Operation-Id'],
					deviceId: device.deviceId,
					remotePath: CYBERBRICK_OTA_REMOTE_PATH,
					contentSha256: init.headers['X-Singular-Content-Sha256'],
					status: 'written',
				});
			});
			const finder = createFinder({ status: 'found', ipAddress: NEW_IP, health: liveHealth(device.deviceId) }, true);
			const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch, lanDiscovery: finder });

			const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

			assert.strictEqual(result.status, 'succeeded');
			assert.ok(!fetchStub.getCalls().some(call => String(call.args[0]) === 'http://192.168.1.50:8266/api/v1/upload'), 'never upload to the other board');
		});

		test('ignores a rediscovered board whose identity does not match', async () => {
			const device = await seedReadyDevice();
			fakeAgentAt(NEW_IP, 'someone-else');
			const finder = createFinder({ status: 'found', ipAddress: NEW_IP, health: liveHealth('someone-else') }, false);
			const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch, lanDiscovery: finder });

			const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

			assert.strictEqual(result.status, 'failed');
			assert.strictEqual(result.errorCode, 'identity-mismatch');
			assert.ok(!fetchStub.getCalls().some(call => String(call.args[0]).endsWith('/upload')));
			const saved = await settingsService.loadSettings();
			assert.strictEqual(saved.pairedDevices[0].lastKnownIp, device.lastKnownIp);
		});

		test('explains the next step when the board is nowhere on this network', async () => {
			await seedReadyDevice();
			fetchStub.callsFake(() => hostDown());
			const finder = createFinder({ status: 'not-found', reason: 'no-candidates' }, false);
			const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch, lanDiscovery: finder });

			const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

			assert.strictEqual(result.status, 'failed');
			assert.strictEqual(result.errorCode, 'offline', 'the error code stays in its existing category');
			assert.ok(result.error?.nextActions.some(action => action.includes('USB') && action.includes('remember')));
			assert.ok(!fetchStub.getCalls().some(call => String(call.args[0]).endsWith('/upload')), 'no optimistic upload to an address on another network');
		});

		test('keeps the busy-window wait and optimistic upload for an address still on this network', async () => {
			const device = await seedReadyDevice();
			let healthCalls = 0;
			fetchStub.callsFake(async (url: string, init: any) => {
				if (url.endsWith('/health')) {
					healthCalls++;
					return Promise.reject(Object.assign(new Error('timeout'), { code: 'timeout' }));
				}
				return jsonResponse(200, {
					operationId: init.headers['X-Singular-Operation-Id'],
					deviceId: device.deviceId,
					remotePath: CYBERBRICK_OTA_REMOTE_PATH,
					contentSha256: init.headers['X-Singular-Content-Sha256'],
					status: 'written',
				});
			});
			const finder = createFinder({ status: 'not-found', reason: 'no-candidates' }, true);
			const uploader = new CyberBrickOtaUploader(settingsService, {
				fetch: fetchStub as unknown as CyberBrickFetch,
				lanDiscovery: finder,
				healthTimeoutMs: 20,
				retryIntervalMs: 10,
			});

			const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

			assert.strictEqual(finder.find.callCount, 1);
			assert.ok(healthCalls > 1, 'the busy-window wait still runs first');
			assert.strictEqual(result.status, 'succeeded');
			assert.strictEqual(fetchStub.getCalls().find(call => String(call.args[0]).endsWith('/upload'))?.args[0], 'http://192.168.1.50:8266/api/v1/upload');
		});

		test('keeps the rediscovery advice when the optimistic upload to a same-network address also fails', async () => {
			await seedReadyDevice();
			fetchStub.callsFake(() => hostDown());
			const finder = createFinder({ status: 'not-found', reason: 'no-candidates' }, true);
			const uploader = new CyberBrickOtaUploader(settingsService, {
				fetch: fetchStub as unknown as CyberBrickFetch,
				lanDiscovery: finder,
				healthTimeoutMs: 20,
				retryIntervalMs: 10,
			});

			const result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });

			assert.strictEqual(result.status, 'failed');
			assert.strictEqual(result.errorCode, 'offline');
			assert.ok(result.error?.nextActions.some(action => action.includes('USB') && action.includes('remember')));
		});

		test('does not rediscover when only checking readiness for the settings panel', async () => {
			await seedReadyDevice();
			fetchStub.callsFake(() => hostDown());
			const finder = createFinder({ status: 'not-found', reason: 'no-candidates' }, false);
			const uploader = new CyberBrickOtaUploader(settingsService, { fetch: fetchStub as unknown as CyberBrickFetch, lanDiscovery: finder });

			const readiness = await uploader.checkReadiness();

			assert.strictEqual(readiness.ready, false);
			assert.strictEqual(finder.find.called, false);
		});
	});

	suite('upload that times out twice (spec 079)', () => {
		async function runWithHealthHash(appSha256: (sentSha256: string) => string | undefined) {
			const device = await seedReadyDevice();
			let sentSha256 = '';
			fetchStub.callsFake(async (url: string, init: any) => {
				if (url.endsWith('/upload')) {
					sentSha256 = init.headers['X-Singular-Content-Sha256'];
					return new Promise(() => undefined);
				}
				if (url.endsWith('/reset')) {
					return jsonResponse(200, { restarting: true });
				}
				const hash = sentSha256 ? appSha256(sentSha256) : undefined;
				return jsonResponse(200, {
					deviceId: device.deviceId,
					agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
					protocolVersion: 2,
					supportedProtocolVersions: [2],
					appPath: CYBERBRICK_OTA_REMOTE_PATH,
					status: 'ready',
					...(hash ? { appSha256: hash } : {}),
				});
			});
			const uploader = new CyberBrickOtaUploader(settingsService, {
				fetch: fetchStub as unknown as CyberBrickFetch,
				operationIdFactory: () => 'op-double-timeout',
				uploadTimeoutMs: 10,
			});
			(uploader as any).delay = async () => undefined;
			return uploader.upload({ board: 'cyberbrick', code: 'print(1)' });
		}

		test('does not report success when the board answers health but still holds the old program', async () => {
			const result = await runWithHealthHash(() => 'a'.repeat(64));
			assert.notStrictEqual(result.status, 'succeeded', 'being online is not proof the new program landed (TLA+ SuccessMeansNewProgram)');
		});

		test('does not report success when the agent cannot report the program hash', async () => {
			const result = await runWithHealthHash(() => undefined);
			assert.notStrictEqual(result.status, 'succeeded');
		});

		test('reports success when health shows the new program landed after all', async () => {
			const result = await runWithHealthHash(sent => sent);
			assert.strictEqual(result.status, 'succeeded');
		});
	});
	suite('CyberBrick that is not on Wi-Fi at all (spec 079)', () => {
		for (const code of ['EHOSTDOWN', 'EHOSTUNREACH', 'ENETUNREACH']) {
			test(`reports offline instead of a generic failure on ${code}`, async () => {
				await seedReadyDevice();
				fetchStub.callsFake(async () => {
					throw new TypeError('fetch failed', { cause: Object.assign(new Error(`connect ${code}`), { code }) });
				});
				const uploader = new CyberBrickOtaUploader(settingsService, {
					fetch: fetchStub as unknown as CyberBrickFetch,
					operationIdFactory: () => 'op-host-down',
					uploadTimeoutMs: 10,
				});
				(uploader as any).delay = async () => undefined;
				// Recovery loops poll until a Date.now() deadline; advance a fake clock instead of
				// spinning for real seconds, which starved the extension host on macOS CI.
				let fakeNow = Date.now();
				const nowStub = sinon.stub(Date, 'now').callsFake(() => (fakeNow += 250));
				let result;
				try {
					result = await uploader.upload({ board: 'cyberbrick', code: 'print(1)' });
				} finally {
					nowStub.restore();
				}
				assert.strictEqual(result.status, 'failed');
				assert.strictEqual(result.errorCode, 'offline');
			});
		}
	});
});
