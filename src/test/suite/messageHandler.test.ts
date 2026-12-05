/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * T021 – messageHandler OTA upload routing tests
 *
 * Tests generic requestUpload OTA fallback panel refresh.
 */

import * as assert from 'assert';
import * as sinon from 'sinon';
import { WebViewMessageHandler, _setVSCodeApi, _reset } from '../../webview/messageHandler';
import { LocaleService } from '../../services/localeService';
import { FileService } from '../../services/fileService';
import { SettingsManager } from '../../services/settingsManager';
import { CyberBrickUploadSettingsService } from '../../services/cyberbrickUploadSettingsService';
import { CyberBrickOtaUploader } from '../../services/cyberbrickOtaUploader';
import { MicropythonUploader } from '../../services/micropythonUploader';
import {
	PairedCyberBrickDevice,
	CyberBrickUploadSettings,
	CyberBrickUploadPanelState,
} from '../../types/cyberbrickUpload';
import { CYBERBRICK_OTA_AGENT_TARGET_VERSION, CYBERBRICK_OTA_UPLOAD_AGENT_MIN_VERSION } from '../../services/cyberbrickOtaUploader';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDevice(overrides: Partial<PairedCyberBrickDevice> = {}): PairedCyberBrickDevice {
	return {
		deviceId: 'dev-01',
		friendlyName: 'Test CyberBrick',
		createdAt: '2025-01-01T00:00:00Z',
		updatedAt: '2025-01-01T00:00:00Z',
		otaPort: 8266,
		protocolVersion: 2,
		lastKnownIp: '192.168.1.55',
		agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION,
		...overrides,
	};
}

function makeSettings(overrides: Partial<CyberBrickUploadSettings> = {}): CyberBrickUploadSettings {
	return {
		schemaVersion: 2,
		primaryDeviceId: undefined,
		pairedDevices: [],
		...overrides,
	};
}

function makeSerialMonitor(
	sandbox: sinon.SinonSandbox,
	startResult: { success: boolean; port: string; error?: { code: string; message: string } }
) {
	return {
		start: sandbox.stub().resolves(startResult),
		stop: sandbox.stub().resolves(),
		stopForUpload: sandbox.stub().resolves(),
		isRunning: sandbox.stub().returns(false),
		onStopped: sandbox.stub(),
	};
}

// ---------------------------------------------------------------------------
// Suite helpers
// ---------------------------------------------------------------------------

function makeHandlerHarness(
	sandbox: sinon.SinonSandbox,
	vscodeMock: {
		window: { showWarningMessage: sinon.SinonStub; showErrorMessage?: sinon.SinonStub };
		workspace: { workspaceFolders: unknown[] };
		[key: string]: unknown;
	}
) {
	const webviewPostMessage = sandbox.stub().resolves();
	const panelMock = {
		webview: { postMessage: webviewPostMessage },
		reveal: sandbox.stub(),
	};

	const localeServiceStub = sandbox.createStubInstance(LocaleService);
	localeServiceStub.getLocalizedMessage.resolves('Mocked locale message');

	const fileServiceStub = sandbox.createStubInstance(FileService);
	const settingsManagerStub = sandbox.createStubInstance(SettingsManager);
	settingsManagerStub.getTheme.resolves('dark');
	settingsManagerStub.getLanguage.resolves('auto');
	settingsManagerStub.resolveLanguage.returns('en');
	settingsManagerStub.readSetting.resolves('__unset__');
	settingsManagerStub.getAutoBackupInterval.resolves(5);

	const settingsSvcStub = sandbox.createStubInstance(CyberBrickUploadSettingsService);

	const handler = new WebViewMessageHandler(
		{ extensionPath: '/mock/extension', secrets: {} } as any,
		panelMock as any,
		localeServiceStub as any,
		fileServiceStub as any,
		settingsManagerStub as any,
		settingsSvcStub as any,
		undefined,
		undefined
	);

	return { handler, webviewPostMessage, settingsSvcStub, vscodeMock };
}

// ---------------------------------------------------------------------------
// Suite: Monitor stop routing
// ---------------------------------------------------------------------------

suite('MessageHandler – Monitor stop routing', () => {
	let sandbox: sinon.SinonSandbox;

	setup(() => {
		sandbox = sinon.createSandbox();
	});

	teardown(() => {
		_reset();
		sandbox.restore();
	});

	test('delegates manual stop reason without posting a duplicate monitorStopped message', async () => {
		const vscodeMock = {
			window: { showWarningMessage: sandbox.stub().resolves(), showErrorMessage: sandbox.stub().resolves() },
			workspace: { workspaceFolders: [{ uri: { fsPath: '/mock/workspace' } }] },
		};
		_setVSCodeApi(vscodeMock as any);
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock as any);
		const serialMonitor = {
			isRunning: sandbox.stub().returns(true),
			stop: sandbox.stub().resolves(),
		};
		const arduinoMonitor = {
			isRunning: sandbox.stub().returns(true),
			stop: sandbox.stub().resolves(),
		};
		(handler as any).serialMonitorService = serialMonitor;
		(handler as any).arduinoMonitorService = arduinoMonitor;

		await (handler as any).handleStopMonitor();

		assert.ok(serialMonitor.stop.calledOnceWithExactly('manual_stop'));
		assert.ok(arduinoMonitor.stop.calledOnceWithExactly('manual_stop'));
		assert.strictEqual(webviewPostMessage.called, false);
	});
});

// ---------------------------------------------------------------------------
// Suite: generic requestUpload OTA fallback
// ---------------------------------------------------------------------------

suite('MessageHandler – generic requestUpload OTA fallback', () => {
	let sandbox: sinon.SinonSandbox;
	let vscodeMock: { window: { showWarningMessage: sinon.SinonStub; showErrorMessage: sinon.SinonStub }; workspace: { workspaceFolders: unknown[] }; [key: string]: unknown };

	setup(() => {
		sandbox = sinon.createSandbox();
		vscodeMock = {
			window: {
				showWarningMessage: sandbox.stub().resolves(),
				showErrorMessage: sandbox.stub().resolves(),
			},
			workspace: {
				workspaceFolders: [{ uri: { fsPath: '/mock/workspace' } }],
			},
		} as any;
		_setVSCodeApi(vscodeMock as any);
	});

	teardown(() => {
		_reset();
		sandbox.restore();
	});

	test('requestUpload OTA fallback refreshes CyberBrick panel state after upload completes', async () => {
		const { handler, webviewPostMessage, settingsSvcStub } = makeHandlerHarness(sandbox, vscodeMock);
		const previousAgentVersion = '1.5.2';
		const device = makeDevice({ agentVersion: previousAgentVersion });
		const refreshedDevice = makeDevice({ agentVersion: CYBERBRICK_OTA_AGENT_TARGET_VERSION });
		const refreshedPanelState: CyberBrickUploadPanelState = {
			settings: makeSettings({ primaryDeviceId: refreshedDevice.deviceId, pairedDevices: [refreshedDevice] }),
			secretPresence: {},
			readiness: undefined,
		};

		settingsSvcStub.loadSettings.resolves(makeSettings({ primaryDeviceId: device.deviceId, pairedDevices: [device] }));
		settingsSvcStub.buildPanelState.resolves(refreshedPanelState);
		settingsSvcStub.buildOtaReadinessStatus.resolves({
			ready: true,
			device: refreshedDevice,
			checks: [{ code: 'ok', ok: true, message: 'Ready', nextActions: [] }],
			blockingReasons: [],
			nextActions: [],
		});

		sandbox.stub(MicropythonUploader.prototype, 'ensureMpremoteAvailable').resolves({ success: true });
		sandbox.stub(MicropythonUploader.prototype, 'listPorts').resolves({ ports: [], autoDetected: undefined });

		(handler as any).cyberBrickOtaUploader = {
				checkReadiness: sandbox.stub().resolves({
					ready: true,
					device: refreshedDevice,
					checks: [{ code: 'ok', ok: true, message: 'Ready', nextActions: [] }],
					blockingReasons: [],
					nextActions: [],
				}),
			upload: sandbox.stub().callsFake(async (_payload: unknown, onProgress: (progress: { status: string; progress: number; stageMessage: string }) => void) => {
				onProgress({ status: 'upgrading_agent', progress: 30, stageMessage: `Upgrading CyberBrick OTA agent ${previousAgentVersion} \u2192 ${CYBERBRICK_OTA_AGENT_TARGET_VERSION}...` });
				onProgress({ status: 'agent_upgraded', progress: 45, stageMessage: `CyberBrick OTA agent upgraded to ${CYBERBRICK_OTA_AGENT_TARGET_VERSION}.` });
				return {
					status: 'succeeded',
					errorCode: null,
					stageMessage: 'Done',
					progress: 100,
					stage: 'done',
					startedAt: '2025-01-01T00:00:00Z',
					finishedAt: '2025-01-01T00:00:01Z',
					userFacingSummary: 'Upload complete',
				};
			}),
		};

		await handler.handleMessage({
			command: 'requestUpload',
			board: 'cyberbrick',
			code: 'print(1)',
		});

		const progressMessages = webviewPostMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0]).filter((message: { command?: string }) => message.command === 'uploadProgress');
		assert.ok(progressMessages.some((message: { stage?: string; message?: string }) => message.stage === 'preparing' && (message.message ?? '').includes(`${previousAgentVersion} \u2192 ${CYBERBRICK_OTA_AGENT_TARGET_VERSION}`)),
			'generic OTA fallback should surface the version upgrade message as preparing progress');

		const panelRefresh = webviewPostMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0]).find((message: { command?: string }) => message.command === 'cyberbrickUploadSettingsLoaded');
		assert.ok(panelRefresh, 'generic OTA fallback should refresh CyberBrick panel state after upload');
		assert.strictEqual(panelRefresh.payload.settings.pairedDevices[0].agentVersion, CYBERBRICK_OTA_AGENT_TARGET_VERSION);
			assert.ok((handler as any).cyberBrickOtaUploader.checkReadiness.calledOnce, 'generic OTA fallback should refresh panel state from live readiness');
	});

	test('requestUpload prepares mpremote before CyberBrick USB pre-detect', async () => {
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock);
		const ensureMpremote = sandbox.stub(MicropythonUploader.prototype, 'ensureMpremoteAvailable').callsFake(async onProgress => {
			onProgress?.({ stage: 'installing_tool', progress: 20, message: 'Installing mpremote...' });
			return { success: true };
		});
		const listPorts = sandbox.stub(MicropythonUploader.prototype, 'listPorts').resolves({
			ports: [{ path: 'COM7', vendorId: '303A', productId: '1001' }],
			autoDetected: 'COM7',
		});
		const upload = sandbox.stub(MicropythonUploader.prototype, 'upload').resolves({
			success: true,
			timestamp: '2026-06-04T00:00:00.000Z',
			port: 'COM7',
			duration: 1,
		});

		await handler.handleMessage({
			command: 'requestUpload',
			board: 'cyberbrick',
			code: 'print(1)',
		});

		sinon.assert.callOrder(ensureMpremote, listPorts, upload);
		assert.deepStrictEqual(upload.firstCall.args[0], { code: 'print(1)', board: 'cyberbrick', port: 'COM7' });
		const messages = webviewPostMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0]);
		assert.ok(messages.some((message: { command?: string; stage?: string }) => message.command === 'uploadProgress' && message.stage === 'installing_tool'));
		assert.ok(messages.some((message: { command?: string; success?: boolean; port?: string }) => message.command === 'uploadResult' && message.success === true && message.port === 'COM7'));
	});

	test('requestUpload forwards Arduino package progress to the webview (spec 076)', async () => {
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock);
		(handler as any).arduinoMonitorService = undefined;
		(handler as any).createArduinoUploader = () => ({
			upload: async (_request: unknown, onProgress: (progress: unknown) => void) => {
				onProgress({ stage: 'checking_pio', progress: 18, message: 'Preparing project packages...', packages: { phase: 'install', percent: 42 } });
				return { success: true, timestamp: '2026-11-27T00:00:00.000Z', port: 'auto', duration: 1, mode: 'upload' };
			},
		});

		await (handler as any).handleArduinoUpload('/mock/workspace', { command: 'requestUpload', board: 'esp32', code: 'void setup() {}' });

		const progress = webviewPostMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0]).find((message: { command?: string }) => message.command === 'uploadProgress');
		assert.deepStrictEqual(progress?.packages, { phase: 'install', percent: 42 });
	});

	test('requestUpload reports mpremote setup failure before falling back to OTA', async () => {
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock);
		sandbox.stub(MicropythonUploader.prototype, 'ensureMpremoteAvailable').resolves({
			success: false,
			stage: 'installing_tool',
			message: 'mpremote installation failed',
			details: 'Please run manually: pip install mpremote',
		});
		const listPorts = sandbox.stub(MicropythonUploader.prototype, 'listPorts').resolves({ ports: [], autoDetected: undefined });
		const otaUpload = sandbox.stub().resolves({ status: 'succeeded' });
		(handler as any).cyberBrickOtaUploader = { upload: otaUpload };

		await handler.handleMessage({
			command: 'requestUpload',
			board: 'cyberbrick',
			code: 'print(1)',
		});

		assert.strictEqual(listPorts.called, false);
		assert.strictEqual(otaUpload.called, false);
		const result = webviewPostMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0]).find((message: { command?: string }) => message.command === 'uploadResult');
		assert.strictEqual(result.success, false);
		assert.strictEqual(result.error.stage, 'installing_tool');
		assert.strictEqual(result.error.message, 'mpremote installation failed');
		assert.strictEqual(result.error.details, 'Please run manually: pip install mpremote');
	});
});

// ---------------------------------------------------------------------------
// Suite: Block packs experimental setting
// ---------------------------------------------------------------------------

suite('MessageHandler – Block pack import setting', () => {
	let sandbox: sinon.SinonSandbox;

	setup(() => {
		sandbox = sinon.createSandbox();
	});

	teardown(() => {
		sandbox.restore();
		_reset();
	});

	test('rejects importBlockPack without opening a file dialog while block packs are disabled', async () => {
		const showOpenDialog = sandbox.stub().resolves(undefined);
		const get = sandbox.stub().callsFake((_key: string, defaultValue: unknown) => defaultValue);
		const vscodeMock = {
			window: { showWarningMessage: sandbox.stub(), showOpenDialog },
			workspace: { workspaceFolders: [], isTrusted: true, getConfiguration: sandbox.stub().returns({ get }) },
		};
		_setVSCodeApi(vscodeMock as any);
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock);

		await handler.handleMessage({ command: 'importBlockPack', requestId: 'pack-1', installed: [] });

		assert.ok(showOpenDialog.notCalled);
		assert.ok(get.calledWith('experimental.blockPacks', false));
		assert.ok(webviewPostMessage.calledWith({ command: 'blockPackRejected', requestId: 'pack-1', cancelled: true }));
	});

	test('opens the file dialog when the experimental setting is on', async () => {
		const showOpenDialog = sandbox.stub().resolves(undefined);
		const vscodeMock = {
			window: { showWarningMessage: sandbox.stub(), showOpenDialog },
			workspace: { workspaceFolders: [], isTrusted: true, getConfiguration: sandbox.stub().returns({ get: () => true }) },
		};
		_setVSCodeApi(vscodeMock as any);
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock);

		await handler.handleMessage({ command: 'importBlockPack', requestId: 'pack-2', installed: [] });

		assert.ok(showOpenDialog.calledOnce);
		assert.ok(webviewPostMessage.calledWith({ command: 'blockPackRejected', requestId: 'pack-2', cancelled: true }));
	});

	test('exports a designed pack through the save dialog only while block packs are enabled', async () => {
		const pack = JSON.parse(
			require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'resources', 'block-pack-examples', 'hc-sr04.sbpack.json'), 'utf8')
		);
		const showSaveDialog = sandbox.stub().resolves(undefined);
		let enabled = false;
		const vscodeMock = {
			window: { showWarningMessage: sandbox.stub(), showSaveDialog },
			workspace: { workspaceFolders: [], isTrusted: true, getConfiguration: sandbox.stub().returns({ get: () => enabled }) },
		};
		_setVSCodeApi(vscodeMock as any);
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock);

		await handler.handleMessage({ command: 'exportBlockPack', requestId: 'export-1', pack });
		assert.ok(showSaveDialog.notCalled);
		assert.ok(webviewPostMessage.calledWith({ command: 'blockPackExported', requestId: 'export-1', cancelled: true }));

		enabled = true;
		await handler.handleMessage({ command: 'exportBlockPack', requestId: 'export-2', pack: { ...pack, id: 'Bad-Id' } });
		assert.ok(showSaveDialog.notCalled);
		assert.ok(
			webviewPostMessage.calledWith({ command: 'blockPackExported', requestId: 'export-2', errors: [{ code: 'INVALID_VALUE', path: 'id' }] })
		);

		await handler.handleMessage({ command: 'exportBlockPack', requestId: 'export-3', pack });
		assert.ok(showSaveDialog.calledOnce);
		assert.ok(webviewPostMessage.calledWith({ command: 'blockPackExported', requestId: 'export-3', cancelled: true }));

		const before = webviewPostMessage.callCount;
		await handler.handleMessage({ command: 'exportBlockPack', requestId: 'export-4', pack, extra: true });
		await handler.handleMessage({ command: 'exportBlockPack', requestId: '../bad', pack });
		assert.strictEqual(webviewPostMessage.callCount, before);
	});

	test('library search reaches the registry only while block packs are enabled', async () => {
		let enabled = false;
		const vscodeMock = {
			window: { showWarningMessage: sandbox.stub() },
			workspace: { workspaceFolders: [], isTrusted: true, getConfiguration: sandbox.stub().returns({ get: () => enabled }) },
		};
		_setVSCodeApi(vscodeMock as any);
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock);
		const fetchJson = sandbox.stub().callsFake(async (url: string) =>
			url.includes('/search?')
				? { items: [{ name: 'Servo', owner: { username: 'arduino-libraries' }, version: { name: '1.2.2' }, description: 'Servo' }] }
				: { headers: ['Servo.h'] }
		);
		handler.blockPackLibraryFetch = fetchJson;

		await handler.handleMessage({ command: 'searchBlockPackLibraries', requestId: 'lib-1', query: 'servo' });
		assert.ok(fetchJson.notCalled);
		assert.ok(webviewPostMessage.calledWith({ command: 'blockPackLibraryResults', requestId: 'lib-1', items: [], failed: true }));

		enabled = true;
		await handler.handleMessage({ command: 'searchBlockPackLibraries', requestId: 'lib-2', query: 'servo' });
		assert.ok(
			webviewPostMessage.calledWith({
				command: 'blockPackLibraryResults',
				requestId: 'lib-2',
				items: [
					{
						owner: 'arduino-libraries',
						name: 'Servo',
						version: '1.2.2',
						description: 'Servo',
						libDep: 'arduino-libraries/Servo@^1.2.2',
					},
				],
			})
		);

		await handler.handleMessage({ command: 'getBlockPackLibraryHeaders', requestId: 'lib-3', owner: 'arduino-libraries', name: 'Servo' });
		assert.ok(webviewPostMessage.calledWith({ command: 'blockPackLibraryHeaders', requestId: 'lib-3', headers: ['Servo.h'] }));

		fetchJson.rejects(new Error('offline'));
		await handler.handleMessage({ command: 'searchBlockPackLibraries', requestId: 'lib-4', query: 'servo' });
		assert.ok(webviewPostMessage.calledWith({ command: 'blockPackLibraryResults', requestId: 'lib-4', items: [], failed: true }));
	});
});

// ---------------------------------------------------------------------------
// Suite: CyberBrick OTA uploader wiring (spec 081)
// ---------------------------------------------------------------------------

suite('MessageHandler – CyberBrick OTA uploader wiring', () => {
	let sandbox: sinon.SinonSandbox;

	setup(() => {
		sandbox = sinon.createSandbox();
	});

	teardown(() => {
		_reset();
		sandbox.restore();
	});

	test('every OTA uploader the handler creates can rediscover a board on a new network', () => {
		const vscodeMock = {
			window: { showWarningMessage: sandbox.stub() },
			workspace: { workspaceFolders: [] as unknown[] },
		};
		_setVSCodeApi(vscodeMock as any);
		const { handler } = makeHandlerHarness(sandbox, vscodeMock);

		const created = (handler as any).createCyberBrickOtaUploader(sandbox.createStubInstance(CyberBrickUploadSettingsService));
		assert.ok(created instanceof CyberBrickOtaUploader);
		assert.ok((created as any).lanDiscovery, 'factory must attach LAN discovery');

		const existing = (handler as any).cyberBrickOtaUploader;
		if (existing) {
			assert.ok(existing.lanDiscovery, 'uploader created during initialization must attach LAN discovery');
		}
		(handler as any).cyberBrickOtaUploader = undefined;
		assert.ok((handler as any).getCyberBrickOtaUploader().lanDiscovery, 'lazily created uploader must attach LAN discovery');
	});

	test('messageHandler builds OTA uploaders only through the factory that attaches LAN discovery', () => {
		const fs = require('fs') as typeof import('fs');
		const path = require('path') as typeof import('path');
		const source = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'webview', 'messageHandler.ts'), 'utf8');
		const constructions = source.match(/new CyberBrickOtaUploader\(/g) ?? [];
		assert.strictEqual(constructions.length, 1, 'only createCyberBrickOtaUploader() may construct CyberBrickOtaUploader');
		assert.match(source, /new CyberBrickOtaUploader\(settingsService, \{ lanDiscovery: new CyberBrickOtaLanDiscovery\(\) \}\)/);
	});
});

// ---------------------------------------------------------------------------
// Suite: CyberBrick Wi-Fi status over USB (spec 081 T034)
// ---------------------------------------------------------------------------

suite('MessageHandler – CyberBrick Wi-Fi status over USB', () => {
	let sandbox: sinon.SinonSandbox;
	let vscodeMock: any;

	setup(() => {
		sandbox = sinon.createSandbox();
		vscodeMock = {
			window: { showWarningMessage: sandbox.stub().resolves(), showErrorMessage: sandbox.stub().resolves() },
			workspace: { workspaceFolders: [{ uri: { fsPath: '/mock/workspace' } }] },
		};
		_setVSCodeApi(vscodeMock);
	});

	teardown(() => {
		_reset();
		sandbox.restore();
	});

	test('reads the paired board over USB, remembers its Wi-Fi and returns the refreshed list', async () => {
		const { handler, webviewPostMessage, settingsSvcStub } = makeHandlerHarness(sandbox, vscodeMock);
		const device = makeDevice();
		settingsSvcStub.loadSettings.resolves(makeSettings({ primaryDeviceId: device.deviceId, pairedDevices: [device] }));
		settingsSvcStub.buildPanelState.resolves({ settings: makeSettings({ pairedDevices: [device] }), secretPresence: {} });
		const read = sandbox.stub(MicropythonUploader.prototype, 'readCyberBrickWifiStatus').resolves({
			hasOtaConfig: true,
			wifi: { deviceId: device.deviceId, connected: true, ssid: 'Home', rssi: -58, ipAddress: '192.168.0.174' },
		});

		await handler.handleMessage({ command: 'cyberbrickUsbWifiReadRequest', requestId: 'usb-wifi-1', payload: { usbPort: '/dev/cu.usbmodem1' } } as any);

		assert.ok(read.calledOnceWith('/dev/cu.usbmodem1'));
		const saved = settingsSvcStub.rememberDeviceWifiStatus.firstCall.args;
		assert.strictEqual(saved[0], device.deviceId);
		assert.strictEqual(saved[1].source, 'usb');
		assert.strictEqual(saved[1].ssid, 'Home');
		const reply = webviewPostMessage.getCalls().map(call => call.args[0]).find(msg => msg.command === 'cyberbrickUsbWifiReadResult');
		assert.strictEqual(reply.success, true);
		assert.strictEqual(reply.requestId, 'usb-wifi-1');
		assert.ok(reply.payload.panelState.settings);
	});

	test('does not interrupt the board while an upload is running', async () => {
		const { handler, webviewPostMessage } = makeHandlerHarness(sandbox, vscodeMock);
		const read = sandbox.stub(MicropythonUploader.prototype, 'readCyberBrickWifiStatus');
		(handler as any).uploadInProgress = true;

		await handler.handleMessage({ command: 'cyberbrickUsbWifiReadRequest', requestId: 'usb-wifi-2', payload: { usbPort: '/dev/cu.usbmodem1' } } as any);

		assert.strictEqual(read.called, false);
		const reply = webviewPostMessage.getCalls().map(call => call.args[0]).find(msg => msg.command === 'cyberbrickUsbWifiReadResult');
		assert.strictEqual(reply.success, false);
		assert.strictEqual(reply.payload.skipped, 'busy');
	});

	test('checks a board over Wi-Fi after USB is unplugged and returns the refreshed list', async () => {
		const { handler, webviewPostMessage, settingsSvcStub } = makeHandlerHarness(sandbox, vscodeMock);
		const device = makeDevice();
		settingsSvcStub.buildPanelState.resolves({ settings: makeSettings({ pairedDevices: [device] }), secretPresence: {} });
		const checkReadiness = sandbox.stub().resolves({ ready: true, device, checks: [], blockingReasons: [], nextActions: [] });
		(handler as any).cyberBrickOtaUploader = { checkReadiness };

		await handler.handleMessage({ command: 'cyberbrickWifiStatusCheckRequest', requestId: 'wifi-check-1', payload: { deviceId: device.deviceId } } as any);

		assert.ok(checkReadiness.calledOnceWith(device.deviceId, { healthTimeoutMs: 1500 }));
		const reply = webviewPostMessage.getCalls().map(call => call.args[0]).find(msg => msg.command === 'cyberbrickWifiStatusCheckResult');
		assert.strictEqual(reply.success, true);
		assert.strictEqual(reply.payload.reachable, true);
		assert.strictEqual(reply.payload.deviceId, device.deviceId);
	});

	test('treats a board whose health times out but whose OTA port answers as online and busy (Ray 2026-12-05)', async () => {
		const { handler, webviewPostMessage, settingsSvcStub } = makeHandlerHarness(sandbox, vscodeMock);
		const device = makeDevice();
		settingsSvcStub.buildPanelState.resolves({ settings: makeSettings({ pairedDevices: [device] }), secretPresence: {} });
		const timedOut = { ready: false, device, checks: [{ code: 'timeout', ok: false, message: '', nextActions: [] }], blockingReasons: ['timeout'], nextActions: [] };
		const checkReadiness = sandbox.stub().resolves(timedOut);
		const isAgentPortOpen = sandbox.stub().resolves(true);
		(handler as any).cyberBrickOtaUploader = { checkReadiness, isAgentPortOpen };

		await handler.handleMessage({ command: 'cyberbrickWifiStatusCheckRequest', requestId: 'wifi-check-busy', payload: { deviceId: device.deviceId } } as any);

		assert.ok(isAgentPortOpen.calledOnceWith(device.deviceId, 1500));
		const reply = webviewPostMessage.getCalls().map(call => call.args[0]).find(msg => msg.command === 'cyberbrickWifiStatusCheckResult');
		assert.strictEqual(reply.payload.reachable, true);
	});

	test('does not probe the port when the board refused instantly or the port is closed', async () => {
		const { handler, webviewPostMessage, settingsSvcStub } = makeHandlerHarness(sandbox, vscodeMock);
		const device = makeDevice();
		settingsSvcStub.buildPanelState.resolves({ settings: makeSettings({ pairedDevices: [device] }), secretPresence: {} });
		const failed = (code: string) => ({ ready: false, device, checks: [{ code, ok: false, message: '', nextActions: [] }], blockingReasons: [code], nextActions: [] });
		const checkReadiness = sandbox.stub();
		checkReadiness.onFirstCall().resolves(failed('offline'));
		checkReadiness.onSecondCall().resolves(failed('timeout'));
		const isAgentPortOpen = sandbox.stub().resolves(false);
		(handler as any).cyberBrickOtaUploader = { checkReadiness, isAgentPortOpen };

		await handler.handleMessage({ command: 'cyberbrickWifiStatusCheckRequest', requestId: 'wifi-check-off', payload: { deviceId: device.deviceId } } as any);
		await handler.handleMessage({ command: 'cyberbrickWifiStatusCheckRequest', requestId: 'wifi-check-closed', payload: { deviceId: device.deviceId } } as any);

		assert.strictEqual(isAgentPortOpen.callCount, 1, 'only a timeout is worth a port probe');
		const replies = webviewPostMessage.getCalls().map(call => call.args[0]).filter(msg => msg.command === 'cyberbrickWifiStatusCheckResult');
		assert.deepStrictEqual(replies.map(reply => reply.payload.reachable), [false, false]);
	});
});


// ---------------------------------------------------------------------------
// Suite: USB board connection status (spec 082)
// ---------------------------------------------------------------------------

suite('MessageHandler – USB board connection status', () => {
	let sandbox: sinon.SinonSandbox;

	setup(() => {
		sandbox = sinon.createSandbox();
	});

	teardown(() => {
		sandbox.restore();
		_reset();
	});

	function harness(workspaceFolders: unknown[]) {
		const vscodeMock = { window: { showWarningMessage: sandbox.stub() }, workspace: { workspaceFolders } };
		_setVSCodeApi(vscodeMock as any);
		return makeHandlerHarness(sandbox, vscodeMock);
	}

	test('answers boardUsbPortsRequest with USB ports only, read in strict mode', async () => {
		const list = sandbox.stub(MicropythonUploader.prototype, 'listSerialPorts').resolves({
			ports: [
				{ path: '/dev/cu.Bluetooth-Incoming-Port', vendorId: '', productId: '' },
				{ path: 'COM5', vendorId: '1A86', productId: '7523' },
			],
		});
		const { handler, webviewPostMessage } = harness([{ uri: { fsPath: '/mock/workspace' } }]);

		await handler.handleMessage({ command: 'boardUsbPortsRequest', requestId: 'board-usb-1', payload: { quick: false } });

		assert.ok(list.calledOnceWith('all', { strict: true }));
		const reply = webviewPostMessage.args.map(args => args[0]).find(m => m.command === 'boardUsbPortsResult');
		assert.ok(reply, 'expected a boardUsbPortsResult message');
		assert.strictEqual(reply.requestId, 'board-usb-1');
		assert.strictEqual(reply.success, true);
		assert.strictEqual(reply.payload.available, true);
		assert.deepStrictEqual(
			reply.payload.ports.map((port: { path: string; chip?: string }) => [port.path, port.chip]),
			[['COM5', 'CH340']]
		);
	});

	test('reports unavailable instead of "no board" when the listing tool fails', async () => {
		sandbox.stub(MicropythonUploader.prototype, 'listSerialPorts').rejects(new Error('python missing'));
		const { handler, webviewPostMessage } = harness([{ uri: { fsPath: '/mock/workspace' } }]);

		await handler.handleMessage({ command: 'boardUsbPortsRequest', requestId: 'board-usb-2', payload: { quick: true } });

		const reply = webviewPostMessage.args.map(args => args[0]).find(m => m.command === 'boardUsbPortsResult');
		assert.strictEqual(reply.payload.available, false);
		assert.deepStrictEqual(reply.payload.ports, []);
	});

	test('reports unavailable without a workspace and does not list ports', async () => {
		const list = sandbox.stub(MicropythonUploader.prototype, 'listSerialPorts').resolves({ ports: [] });
		const { handler, webviewPostMessage } = harness([]);

		await handler.handleMessage({ command: 'boardUsbPortsRequest', requestId: 'board-usb-3', payload: { quick: true } });

		assert.ok(list.notCalled);
		const reply = webviewPostMessage.args.map(args => args[0]).find(m => m.command === 'boardUsbPortsResult');
		assert.strictEqual(reply.requestId, 'board-usb-3');
		assert.strictEqual(reply.payload.available, false);
	});
});
