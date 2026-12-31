import assert = require('assert');
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { suite, test, beforeEach } from 'mocha';
import { CyberBrickOtaProvisioningService, mergeKnownNetworkNames } from '../../services/cyberbrickOtaProvisioningService';
import { CyberBrickUploadSettingsService } from '../../services/cyberbrickUploadSettingsService';
import { MockMemento, MockSecretStorage, MockWorkspaceConfiguration, createCyberBrickMockContext } from '../helpers/cyberbrickUploadMocks';
import { CYBERBRICK_UPLOAD_SETTINGS_PROPERTY } from '../../types/cyberbrickUpload';
import {
	CYBERBRICK_TEST_DEVICE_ID,
	CYBERBRICK_TEST_WIFI_PASSWORD,
	createCyberBrickDevice,
	createCyberBrickUploadSettings,
} from '../fixtures/cyberbrickUploadFixtures';

suite('CyberBrickOtaProvisioningService', () => {
	let secrets: MockSecretStorage;
	let configuration: MockWorkspaceConfiguration;
	let workspaceState: MockMemento;
	let settingsService: CyberBrickUploadSettingsService;
	let uploader: any;

	function createDeferred<T>() {
		let resolve!: (value: T | PromiseLike<T>) => void;
		let reject!: (reason?: unknown) => void;
		const promise = new Promise<T>((resolvePromise, rejectPromise) => {
			resolve = resolvePromise;
			reject = rejectPromise;
		});
		return { promise, resolve, reject };
	}

	beforeEach(() => {
		secrets = new MockSecretStorage();
		configuration = new MockWorkspaceConfiguration();
		workspaceState = new MockMemento();
		settingsService = new CyberBrickUploadSettingsService(createCyberBrickMockContext(secrets, workspaceState), vscode.Uri.file('/workspace'), {
			configuration,
			now: () => new Date('2026-01-20T12:00:00.000Z'),
		});
		uploader = {
			ensureMpremoteAvailable: sinon.stub().resolves({ success: true }),
			listPorts: sinon.stub().resolves({ ports: [] }),
			readCyberBrickDeviceId: sinon.stub().resolves(CYBERBRICK_TEST_DEVICE_ID),
			readCyberBrickBoardNetworks: sinon.stub().resolves({ deviceId: CYBERBRICK_TEST_DEVICE_ID, networks: ['Home', 'School'] }),
			writeCyberBrickDeviceId: sinon.stub().resolves(),
			scanCyberBrickWifi: sinon.stub().resolves([{ ssid: 'Classroom', rssi: -42 }]),
			deployCyberBrickOtaAgent: sinon.stub().resolves(),
			configureCyberBrickOtaAgent: sinon.stub().resolves({ ipAddress: '192.168.1.50', agentVersion: '1.0.0', agentStarted: true, rcMainPatched: true }),
			removeCyberBrickOtaArtifacts: sinon.stub().resolves({ removedAgent: true, removedConfig: true, rcMainPatched: true, rcMainHadBootstrap: true }),
		};
	});

	test('lists CyberBrick USB ports for explicit user selection', async () => {
		uploader.listPorts.resolves({
			ports: [
				{ path: '/dev/cu.usbmodem1', vendorId: '303A', productId: '1001', manufacturer: 'CyberBrick' },
				{ path: '/dev/cu.usbmodem2', vendorId: '303A', productId: '1001', manufacturer: 'CyberBrick' },
			],
		});
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const ports = await service.listUsbPorts();

		assert.strictEqual(ports.ports.length, 2);
		assert.strictEqual(ports.ports[0].path, '/dev/cu.usbmodem1');
		assert.strictEqual(ports.autoDetected, undefined);
		assert.strictEqual(uploader.ensureMpremoteAvailable.calledOnce, true);
	});

	test('quick USB checks reuse the last list until the serial device names change', async () => {
		uploader.listPorts.resolves({ ports: [{ path: '/dev/cu.usbmodem1', vendorId: '303A', productId: '1001', manufacturer: 'CyberBrick' }] });
		let names = ['cu.usbmodem1'];
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader, { listSerialDeviceNames: () => names });

		await service.listUsbPorts({ quick: true });
		await service.listUsbPorts({ quick: true });
		assert.strictEqual(uploader.listPorts.callCount, 1, 'same device names: no new mpremote run');
		assert.strictEqual(uploader.ensureMpremoteAvailable.callCount, 1, 'mpremote availability is not re-checked every second');

		names = [];
		uploader.listPorts.resolves({ ports: [] });
		const afterUnplug = await service.listUsbPorts({ quick: true });
		assert.strictEqual(uploader.listPorts.callCount, 2, 'unplugging changes the names and lists again');
		assert.strictEqual(afterUnplug.ports.length, 0);

		await service.listUsbPorts();
		assert.strictEqual(uploader.listPorts.callCount, 3, 'the refresh button always lists again');
	});

	test('quick USB checks back off while the tools cannot be prepared', async () => {
		const start = Date.parse('2026-01-01T00:00:00Z');
		let now = start;
		let names: string[] = [];
		uploader.ensureMpremoteAvailable.resetBehavior();
		uploader.ensureMpremoteAvailable.callsFake(async () => {
			now += 25_000; // a failed runtime install: unpack Python, then pip times out
			return { success: false, stage: 'installing_tool', message: 'no tools' };
		});
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader, {
			now: () => new Date(now),
			listSerialDeviceNames: () => names,
		});
		for (; now < start + 600_000; now += 1000) {
			await assert.rejects(() => service.listUsbPorts({ quick: true }), { code: 'mpremote-unavailable' });
		}
		assert.ok(uploader.ensureMpremoteAvailable.callCount <= 2, `installs in 10 minutes: ${uploader.ensureMpremoteAvailable.callCount}`);

		const before = uploader.ensureMpremoteAvailable.callCount;
		service.retryUsbListNow();
		await assert.rejects(() => service.listUsbPorts({ quick: true }));
		assert.strictEqual(uploader.ensureMpremoteAvailable.callCount, before + 1, 'an upload that prepared the tools ends the wait');

		uploader.ensureMpremoteAvailable.resetBehavior();
		uploader.ensureMpremoteAvailable.resolves({ success: true });
		uploader.listPorts.resolves({ ports: [{ path: '/dev/ttyACM0', vendorId: '303A', productId: '1001', manufacturer: 'CyberBrick' }] });
		names = ['ttyACM0'];
		assert.strictEqual((await service.listUsbPorts({ quick: true })).ports.length, 1, 'plugging a board in retries at once');
	});

	test('returns auto-detected CyberBrick USB port for settings dropdown preselection', async () => {
		uploader.listPorts.resolves({
			ports: [{ path: '/dev/cu.usbmodem1', vendorId: '303A', productId: '1001', manufacturer: 'CyberBrick' }],
			autoDetected: '/dev/cu.usbmodem1',
		});
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const result = await service.listUsbPorts();

		assert.strictEqual(result.autoDetected, '/dev/cu.usbmodem1');
		assert.strictEqual(result.ports[0].displayName.includes('/dev/cu.usbmodem1'), true);
	});

	test('reports mpremote setup failures before listing CyberBrick USB ports', async () => {
		uploader.ensureMpremoteAvailable.resolves({
			success: false,
			stage: 'installing_tool',
			message: 'mpremote installation failed',
			details: 'Please run manually: pip install mpremote',
		});
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		await assert.rejects(
			() => service.listUsbPorts(),
			error => {
				const candidate = error as { code?: string; message?: string; details?: string };
				assert.strictEqual(candidate.code, 'mpremote-unavailable');
				assert.strictEqual(candidate.message, 'mpremote installation failed');
				assert.strictEqual(candidate.details, 'Please run manually: pip install mpremote');
				return true;
			}
		);
		assert.strictEqual(uploader.listPorts.called, false);
	});

	test('returns device-side Wi-Fi scan results and supports empty lists', async () => {
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);
		const scan = await service.scanWifi('/dev/cu.usbmodem1');

		assert.strictEqual(scan.networks[0].ssid, 'Classroom');
		uploader.scanCyberBrickWifi.resolves([]);
		const emptyScan = await service.scanWifi('/dev/cu.usbmodem1');
		assert.deepStrictEqual(emptyScan.networks, []);
	});

	test('returns empty Wi-Fi scan results with an error when scanning fails', async () => {
		uploader.scanCyberBrickWifi.rejects(new Error('scan failed'));
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const scan = await service.scanWifi('/dev/cu.usbmodem1');

		assert.strictEqual(scan.networks.length, 0);
		assert.strictEqual(scan.error?.code, 'wifi-scan-failed');
	});

	test('provisions deviceId, stores secrets only in SecretStorage, and leaves upload mode USB', async () => {
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader, { randomBytes: size => Buffer.alloc(size, 1) });

		const { result, panelState } = await service.provision({
			usbPort: '/dev/cu.usbmodem1',
			friendlyName: 'Classroom Brick',
			ssid: 'Classroom',
			wifiPassword: CYBERBRICK_TEST_WIFI_PASSWORD,
		});

		assert.strictEqual(result.success, true);
		assert.strictEqual(result.nextUploadMode, 'usb');
		assert.strictEqual(panelState.settings.pairedDevices[0].friendlyName, 'Classroom Brick');
		assert.strictEqual(JSON.stringify(configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_PROPERTY)).includes(CYBERBRICK_TEST_WIFI_PASSWORD), false);
		assert.strictEqual(JSON.stringify(result).includes(CYBERBRICK_TEST_WIFI_PASSWORD), false);
		assert(secrets.values.size >= 3);
	});

	test('keeps a name the user gave in My CyberBrick when the same board is set up again with the name left empty', async () => {
		await settingsService.upsertPairedDevice(createCyberBrickDevice({ deviceId: CYBERBRICK_TEST_DEVICE_ID, friendlyName: '小明的車' }));
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader, { randomBytes: size => Buffer.alloc(size, 2) });

		const { result, panelState } = await service.provision({ usbPort: '/dev/cu.usbmodem1', friendlyName: '', ssid: 'Classroom' });

		assert.strictEqual(result.success, true);
		assert.strictEqual(panelState.settings.pairedDevices.length, 1);
		assert.strictEqual(panelState.settings.pairedDevices[0].friendlyName, '小明的車');
	});

	test('succeeds provisioning through workspaceState fallback when VS Code rejects the CyberBrick workspace setting', async () => {
		configuration.update.rejects(new Error('因為 singular-blockly.cyberbrick.uploadSettings 非已註冊的組態，所以無法寫入至 工作區設定。'));
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader, { randomBytes: size => Buffer.alloc(size, 3) });

		const { result, panelState } = await service.provision({
			usbPort: '/dev/cu.usbmodem1',
			friendlyName: 'Windows Brick',
			ssid: 'Classroom',
			wifiPassword: CYBERBRICK_TEST_WIFI_PASSWORD,
		});
		const serializedFallback = JSON.stringify([...workspaceState.values.values()]);

		assert.strictEqual(result.success, true);
		assert.strictEqual(panelState.settings.pairedDevices[0].friendlyName, 'Windows Brick');
		assert.strictEqual(serializedFallback.includes(CYBERBRICK_TEST_WIFI_PASSWORD), false);
		assert.strictEqual(JSON.stringify(result).includes(CYBERBRICK_TEST_WIFI_PASSWORD), false);
		assert(secrets.values.size >= 3);
	});

	test('cleans local secrets if both workspace settings and fallback storage fail after USB provisioning', async () => {
		configuration.update.rejects(new Error('unregistered configuration'));
		workspaceState.update.rejects(new Error('workspaceState unavailable'));
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const { result } = await service.provision({
			usbPort: '/dev/cu.usbmodem1',
			friendlyName: 'Windows Brick',
			ssid: 'Classroom',
			wifiPassword: CYBERBRICK_TEST_WIFI_PASSWORD,
		});

		assert.strictEqual(result.success, false);
		assert.strictEqual(result.error?.code, 'provisioning-failed');
		assert.strictEqual(secrets.values.size, 0, 'local secrets should be removed when no local pairing can be saved');
	});

	test('creates and writes a deviceId when the board has none', async () => {
		uploader.readCyberBrickDeviceId.resolves(undefined);
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader, { randomBytes: size => Buffer.alloc(size, 2) });

		const { result } = await service.provision({ usbPort: '/dev/cu.usbmodem1', friendlyName: 'New Brick', ssid: 'Classroom' });

		assert.strictEqual(result.success, true);
		assert.strictEqual(uploader.writeCyberBrickDeviceId.calledOnce, true);
		assert(result.device?.deviceId.startsWith('cyberbrick-'));
	});

	test('fails provisioning when the OTA agent cannot start after Wi-Fi setup', async () => {
		uploader.configureCyberBrickOtaAgent.resolves({ ipAddress: '192.168.1.50', agentVersion: '1.0.0', agentStarted: false, agentError: 'bind failed' });
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);
		const progress: Array<{ step: string; success: boolean }> = [];

		const { result } = await service.provision(
			{ usbPort: '/dev/cu.usbmodem1', friendlyName: 'Classroom Brick', ssid: 'Classroom' },
			step => progress.push({ step: step.step, success: step.success })
		);

		assert.strictEqual(result.success, false);
		assert.strictEqual(result.error?.code, 'agent-unreachable');
		assert.deepStrictEqual(progress[progress.length - 1], { step: 'verify-agent', success: false });
		assert.strictEqual(secrets.values.size, 0, 'secrets should not be stored when the agent did not start');
	});

	test('fails provisioning when rc_main.py cannot be prepared for OTA startup', async () => {
		uploader.configureCyberBrickOtaAgent.resolves({
			ipAddress: '192.168.1.50',
			agentVersion: '1.0.0',
			agentStarted: true,
			rcMainPatched: false,
			rcMainError: 'write failed',
		});
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);
		const progress: Array<{ step: string; success: boolean }> = [];

		const { result } = await service.provision(
			{ usbPort: '/dev/cu.usbmodem1', friendlyName: 'Classroom Brick', ssid: 'Classroom' },
			step => progress.push({ step: step.step, success: step.success })
		);

		assert.strictEqual(result.success, false);
		assert.strictEqual(result.error?.code, 'agent-install-failed');
		assert.strictEqual(result.error?.details, 'write failed');
		assert.deepStrictEqual(progress[progress.length - 1], { step: 'verify-agent', success: false });
		assert.strictEqual(secrets.values.size, 0, 'secrets should not be stored when rc_main.py was not prepared');
	});

	test('rejects a concurrent provisioning request before any second device operation', async () => {
		const identity = createDeferred<string>();
		uploader.readCyberBrickDeviceId.returns(identity.promise);
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);
		const request = { usbPort: '/dev/cu.usbmodem1', friendlyName: 'Classroom Brick', ssid: 'Classroom' };

		const first = service.provision(request);
		await Promise.resolve();
		const second = await service.provision(request);

		assert.strictEqual(second.result.success, false);
		assert.strictEqual(second.result.error?.code, 'provisioning-in-progress');
		assert.strictEqual(uploader.readCyberBrickDeviceId.callCount, 1);
		assert.strictEqual(uploader.deployCyberBrickOtaAgent.called, false);

		identity.resolve(CYBERBRICK_TEST_DEVICE_ID);
		assert.strictEqual((await first).result.success, true);
	});

	test('releases the in-flight guard after success and classified failure', async () => {
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);
		const request = { usbPort: '/dev/cu.usbmodem1', friendlyName: 'Classroom Brick', ssid: 'Classroom' };

		assert.strictEqual((await service.provision(request)).result.success, true);
		uploader.configureCyberBrickOtaAgent.resolves({ agentStarted: false, agentError: 'bind failed', rcMainPatched: true });
		assert.strictEqual((await service.provision(request)).result.error?.code, 'agent-unreachable');
		uploader.configureCyberBrickOtaAgent.resolves({ ipAddress: '192.168.1.50', agentVersion: '1.0.0', agentStarted: true, rcMainPatched: true });
		assert.strictEqual((await service.provision(request)).result.success, true);
		assert.strictEqual(uploader.readCyberBrickDeviceId.callCount, 3);
	});

	test('releases the in-flight guard when panel-state construction throws out of the provisioning method', async () => {
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);
		const request = { usbPort: '/dev/cu.usbmodem1', friendlyName: 'Classroom Brick', ssid: 'Classroom' };
		const panelStateStub = sinon.stub(settingsService, 'buildPanelState').rejects(new Error('panel unavailable'));

		await assert.rejects(() => service.provision(request), /panel unavailable/);
		panelStateStub.restore();

		assert.strictEqual((await service.provision(request)).result.success, true);
	});

	test('emits store-secrets only after secrets, paired device, and response panel state are persisted', async () => {
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);
		const secretSpy = sinon.spy(settingsService, 'storeDeviceSecret');
		const upsertSpy = sinon.spy(settingsService, 'upsertPairedDevice');
		const panelStateSpy = sinon.spy(settingsService, 'buildPanelState');
		const storeSecretsProgress = sinon.spy();

		const { result } = await service.provision(
			{ usbPort: '/dev/cu.usbmodem1', friendlyName: 'Classroom Brick', ssid: 'Classroom', wifiPassword: CYBERBRICK_TEST_WIFI_PASSWORD },
			step => {
				if (step.step === 'store-secrets') {
					storeSecretsProgress();
				}
			}
		);

		assert.strictEqual(result.success, true);
		assert.strictEqual(secretSpy.callCount, 3);
		sinon.assert.callOrder(secretSpy, upsertSpy, panelStateSpy, storeSecretsProgress);
	});

	test('does not emit store-secrets when paired-device persistence fails', async () => {
		sinon.stub(settingsService, 'upsertPairedDevice').rejects(new Error('settings unavailable'));
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);
		const progress: string[] = [];

		const { result } = await service.provision(
			{ usbPort: '/dev/cu.usbmodem1', friendlyName: 'Classroom Brick', ssid: 'Classroom', wifiPassword: CYBERBRICK_TEST_WIFI_PASSWORD },
			step => progress.push(step.step)
		);

		assert.strictEqual(result.success, false);
		assert.strictEqual(progress.includes('store-secrets'), false);
	});

	test('removes OTA artifacts over USB, deletes local pairing secrets, and returns to USB mode', async () => {
		const device = createCyberBrickDevice({ lastKnownIp: '192.168.1.50' });
		configuration.values.set(
			CYBERBRICK_UPLOAD_SETTINGS_PROPERTY,
			createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId })
		);
		await settingsService.storeDeviceSecret(device.deviceId, 'wifiPassword', CYBERBRICK_TEST_WIFI_PASSWORD);
		await settingsService.storeDeviceSecret(device.deviceId, 'otaToken', 'token-test');
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const { result, panelState } = await service.removeOtaArtifacts({ usbPort: '/dev/cu.usbmodem1', deviceId: device.deviceId });

		assert.strictEqual(result.success, true);
		assert.strictEqual(result.removedAgent, true);
		assert.strictEqual(result.removedConfig, true);
		assert.strictEqual(result.rcMainPatched, true);
		assert.strictEqual(result.localPairingRemoved, true);
		assert.strictEqual(uploader.removeCyberBrickOtaArtifacts.calledOnceWith('/dev/cu.usbmodem1'), true);
		assert.deepStrictEqual(panelState.settings.pairedDevices, []);
		const presence = await settingsService.getSecretPresence(device.deviceId);
		assert.strictEqual(presence.wifiPasswordSet, false);
		assert.strictEqual(presence.otaTokenSet, false);
	});

	test('removes OTA artifacts from the USB-connected CyberBrick even when it is not paired locally', async () => {
		const pairedDevice = createCyberBrickDevice({ deviceId: 'cyberbrick-paired-local', lastKnownIp: '192.168.1.50' });
		configuration.values.set(
			CYBERBRICK_UPLOAD_SETTINGS_PROPERTY,
			createCyberBrickUploadSettings({ pairedDevices: [pairedDevice], primaryDeviceId: pairedDevice.deviceId })
		);
		uploader.readCyberBrickDeviceId.resolves('cyberbrick-unpaired-usb');
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const { result, panelState } = await service.removeOtaArtifacts({ usbPort: '/dev/cu.usbmodem1' });

		assert.strictEqual(result.success, true);
		assert.strictEqual(result.deviceId, 'cyberbrick-unpaired-usb');
		assert.strictEqual(result.localPairingRemoved, false);
		assert.strictEqual(uploader.removeCyberBrickOtaArtifacts.calledOnceWith('/dev/cu.usbmodem1'), true);
		assert.deepStrictEqual(panelState.settings.pairedDevices.map(device => device.deviceId), [pairedDevice.deviceId]);
	});

	test('continues USB-connected OTA cleanup without local pairing removal when identity cannot be read and no paired target was selected', async () => {
		uploader.readCyberBrickDeviceId.rejects(new Error('config missing'));
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const { result } = await service.removeOtaArtifacts({ usbPort: '/dev/cu.usbmodem1' });

		assert.strictEqual(result.success, true);
		assert.strictEqual(result.deviceId, undefined);
		assert.strictEqual(result.localPairingRemoved, false);
		assert.strictEqual(uploader.removeCyberBrickOtaArtifacts.calledOnceWith('/dev/cu.usbmodem1'), true);
	});

	test('fails cleanup with remove-error details when device-side OTA files cannot be removed', async () => {
		uploader.removeCyberBrickOtaArtifacts.resolves({
			removedAgent: false,
			removedConfig: false,
			rcMainPatched: false,
			rcMainHadBootstrap: false,
			agentRemoveError: 'busy',
			configRemoveError: 'permission denied',
		});
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const { result } = await service.removeOtaArtifacts({ usbPort: '/dev/cu.usbmodem1' });

		assert.strictEqual(result.success, false);
		assert.strictEqual(result.error?.code, 'ota-cleanup-failed');
		assert.deepStrictEqual(result.error?.details, { agentRemoveError: 'busy', configRemoveError: 'permission denied' });
	});

	test('refuses OTA cleanup when the USB-connected device identity does not match', async () => {
		const device = createCyberBrickDevice({ lastKnownIp: '192.168.1.50' });
		configuration.values.set(
			CYBERBRICK_UPLOAD_SETTINGS_PROPERTY,
			createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId })
		);
		uploader.readCyberBrickDeviceId.resolves('cyberbrick-other');
		const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

		const { result, panelState } = await service.removeOtaArtifacts({ usbPort: '/dev/cu.usbmodem1', deviceId: device.deviceId });

		assert.strictEqual(result.success, false);
		assert.strictEqual(result.error?.code, 'identity-mismatch');
		assert.strictEqual(uploader.removeCyberBrickOtaArtifacts.called, false);
		assert.strictEqual(panelState.settings.pairedDevices.length, 1);
	});

	suite('add Wi-Fi to a listed CyberBrick (spec 087)', () => {
		beforeEach(async () => {
			await settingsService.upsertPairedDevice(createCyberBrickDevice({ deviceId: CYBERBRICK_TEST_DEVICE_ID, friendlyName: 'Car' }));
		});

		test('keeps the networks the board remembers and lists the new one first', async () => {
			const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

			const { result, panelState } = await service.provision({
				usbPort: '/dev/cu.usbmodem1',
				ssid: 'Classroom',
				wifiPassword: CYBERBRICK_TEST_WIFI_PASSWORD,
				expectedDeviceId: CYBERBRICK_TEST_DEVICE_ID,
			});

			assert.strictEqual(result.success, true);
			assert.strictEqual(uploader.readCyberBrickDeviceId.called, false, 'the board list read already gave its ID');
			assert.strictEqual(uploader.configureCyberBrickOtaAgent.firstCall.args[1].replaceSsid, undefined);
			const status = panelState.wifiStatus?.[CYBERBRICK_TEST_DEVICE_ID];
			assert.deepStrictEqual(status?.knownNetworks, ['Classroom', 'Home', 'School']);
			assert.strictEqual(JSON.stringify(panelState).includes(CYBERBRICK_TEST_WIFI_PASSWORD), false);
		});

		test('refuses another CyberBrick on USB before writing anything', async () => {
			uploader.readCyberBrickBoardNetworks.resolves({ deviceId: 'cyberbrick-other', networks: [] });
			const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

			const { result } = await service.provision({ usbPort: '/dev/cu.usbmodem1', ssid: 'Classroom', expectedDeviceId: CYBERBRICK_TEST_DEVICE_ID });

			assert.strictEqual(result.success, false);
			assert.strictEqual(result.error?.code, 'usb-device-mismatch');
			assert.strictEqual(uploader.deployCyberBrickOtaAgent.called, false);
			assert.strictEqual(uploader.configureCyberBrickOtaAgent.called, false);
		});

		test('a full board asks which network to replace, and the chosen one is dropped', async () => {
			uploader.readCyberBrickBoardNetworks.resolves({ deviceId: CYBERBRICK_TEST_DEVICE_ID, networks: ['A', 'B', 'C', 'D', 'E'], connected: true, ssid: 'C' });
			const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

			const refused = await service.provision({ usbPort: '/dev/cu.usbmodem1', ssid: 'F', expectedDeviceId: CYBERBRICK_TEST_DEVICE_ID });
			assert.strictEqual(refused.result.error?.code, 'wifi-list-full');
			const seen = refused.panelState.wifiStatus?.[CYBERBRICK_TEST_DEVICE_ID];
			assert.deepStrictEqual(seen?.knownNetworks, ['A', 'B', 'C', 'D', 'E'], 'the list to choose from reaches the form even without an earlier report');
			assert.strictEqual(seen?.ssid, 'C');
			assert.strictEqual(uploader.deployCyberBrickOtaAgent.called, false, 'nothing is written to a full board');

			const replaced = await service.provision({ usbPort: '/dev/cu.usbmodem1', ssid: 'F', expectedDeviceId: CYBERBRICK_TEST_DEVICE_ID, replaceSsid: 'B' });
			assert.strictEqual(replaced.result.success, true);
			assert.strictEqual(uploader.configureCyberBrickOtaAgent.firstCall.args[1].replaceSsid, 'B');
			assert.deepStrictEqual(replaced.panelState.wifiStatus?.[CYBERBRICK_TEST_DEVICE_ID]?.knownNetworks, ['F', 'A', 'C', 'D', 'E']);
		});

		test('switching to a remembered Wi-Fi (FR-013) keeps the password on the board', async () => {
			const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

			const { result, panelState } = await service.provision({ usbPort: '/dev/cu.usbmodem1', ssid: 'School', wifiPassword: '', useRemembered: true, expectedDeviceId: CYBERBRICK_TEST_DEVICE_ID });

			assert.strictEqual(result.success, true);
			const config = uploader.configureCyberBrickOtaAgent.firstCall.args[1];
			assert.strictEqual(config.useRemembered, true);
			assert.strictEqual(config.wifiPassword, '');
			assert.deepStrictEqual(panelState.wifiStatus?.[CYBERBRICK_TEST_DEVICE_ID]?.knownNetworks, ['School', 'Home']);
		});

		test('switching to a Wi-Fi the board forgot writes nothing', async () => {
			const service = new CyberBrickOtaProvisioningService(settingsService, uploader);

			const { result } = await service.provision({ usbPort: '/dev/cu.usbmodem1', ssid: 'Gone', useRemembered: true, expectedDeviceId: CYBERBRICK_TEST_DEVICE_ID });

			assert.strictEqual(result.error?.code, 'wifi-not-remembered');
			assert.strictEqual(uploader.deployCyberBrickOtaAgent.called, false);
			assert.strictEqual(uploader.configureCyberBrickOtaAgent.called, false);
		});

		test('merges like the board: new first, same name updated in place, at most five', () => {
			assert.deepStrictEqual(mergeKnownNetworkNames('B', ['A', 'B', 'C']), ['B', 'A', 'C']);
			assert.deepStrictEqual(mergeKnownNetworkNames('F', ['A', 'B', 'C', 'D', 'E'], 'C'), ['F', 'A', 'B', 'D', 'E']);
		});
	});
});
