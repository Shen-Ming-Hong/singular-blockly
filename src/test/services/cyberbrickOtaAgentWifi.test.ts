/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import assert = require('assert');
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { suite, test, suiteSetup, suiteTeardown } from 'mocha';
import { buildCyberBrickOtaAgentSource, cyberBrickMdnsHostname } from '../../services/cyberbrickOtaAgentSource';
import { buildCyberBrickRememberedNetworksScript, CYBERBRICK_OTA_MAX_REMEMBERED_NETWORKS } from '../../services/micropythonUploader';

const PROJECT_ROOT = path.join(__dirname, '..', '..', '..');
const HARNESS = path.join(PROJECT_ROOT, 'src', 'test', 'fixtures', 'cyberbrickOtaAgentWifiHarness.py');
const DEVICE_ID = 'cyberbrick-001122334455';

function findPython(): string | null {
	for (const candidate of ['python3', 'python']) {
		const probe = spawnSync(candidate, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
		if (probe.status === 0 && probe.stdout.trim() === '3') {
			return candidate;
		}
	}
	return null;
}

interface WifiOutcome {
	ip: string;
	tried: string[];
	hostname: string | null;
	connected: string | null;
	wifiBefore: [string, number];
	wifiAfter: [string, number];
}

/**
 * Runs the real generated agent's `C()` under CPython with a fake `network` module (spec 081, step 2):
 * the board remembers several Wi-Fi networks and announces an mDNS hostname.
 */
suite('CyberBrick OTA agent Wi-Fi networks and mDNS name (spec 081)', () => {
	let python: string | null;
	let work: string;
	let agentPath: string;

	suiteSetup(function () {
		python = findPython();
		if (!python) {
			this.skip();
		}
		work = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ota-wifi-'));
		agentPath = path.join(work, 'agent.py');
		fs.writeFileSync(agentPath, buildCyberBrickOtaAgentSource({ deviceId: DEVICE_ID, otaToken: 'token-test', otaPort: 8266 }));
	});

	suiteTeardown(() => {
		if (work) {
			fs.rmSync(work, { recursive: true, force: true });
		}
	});

	function connect(scenario: { config: Record<string, unknown>; visible: string[]; accepts: Record<string, string>; scanFails?: boolean }): WifiOutcome {
		const scenarioPath = path.join(work, `scenario-${Date.now()}-${Math.random()}.json`);
		fs.writeFileSync(scenarioPath, JSON.stringify(scenario));
		const run = spawnSync(python!, ['-I', HARNESS, agentPath, scenarioPath], { encoding: 'utf8' });
		assert.strictEqual(run.status, 0, run.stderr);
		return JSON.parse(run.stdout);
	}

	const config = {
		DEVICE_ID,
		SSID: 'Home',
		WIFI_PASSWORD: 'home-pass',
		NETS: [['Home', 'home-pass'], ['School', 'school-pass']],
	};

	test('health reports the Wi-Fi name and signal only while connected (spec 081 T034)', () => {
		const outcome = connect({ config, visible: ['School'], accepts: { School: 'school-pass' } });

		assert.deepStrictEqual(outcome.wifiBefore, ['', 0]);
		assert.deepStrictEqual(outcome.wifiAfter, ['School', -57]);
		const source = buildCyberBrickOtaAgentSource({ deviceId: DEVICE_ID, otaToken: 'token-test', otaPort: 8266 });
		assert.match(source, /'ssid':q\[0\],'rssi':q\[1\]/, 'the health answer carries the Wi-Fi fields');
	});

	test('connects to the remembered school network when only it is in range', () => {
		const outcome = connect({ config, visible: ['School', 'Cafe'], accepts: { Home: 'home-pass', School: 'school-pass' } });

		assert.strictEqual(outcome.connected, 'School');
		assert.deepStrictEqual(outcome.tried, ['School'], 'networks out of range are skipped');
		assert.strictEqual(outcome.ip, '192.168.0.174');
	});

	test('prefers the most recently set up network when both are in range', () => {
		const outcome = connect({ config, visible: ['School', 'Home'], accepts: { Home: 'home-pass', School: 'school-pass' } });

		assert.deepStrictEqual(outcome.tried, ['Home']);
	});

	test('tries every remembered network in order when scanning fails', () => {
		const outcome = connect({ config, visible: ['School'], accepts: { School: 'school-pass' }, scanFails: true });

		assert.deepStrictEqual(outcome.tried, ['Home', 'School']);
		assert.strictEqual(outcome.connected, 'School');
	});

	test('still works with a config written before NETS existed', () => {
		const outcome = connect({ config: { DEVICE_ID, SSID: 'Home', WIFI_PASSWORD: 'home-pass' }, visible: ['Home'], accepts: { Home: 'home-pass' } });

		assert.strictEqual(outcome.connected, 'Home');
	});

	test('announces the same mDNS hostname the extension looks up', () => {
		const outcome = connect({ config, visible: ['Home'], accepts: { Home: 'home-pass' } });

		assert.strictEqual(outcome.hostname, cyberBrickMdnsHostname(DEVICE_ID));
		assert.strictEqual(outcome.hostname, 'cyberbrick-22334455');
	});

	test('Wi-Fi setup keeps earlier networks, newest first, without duplicates', () => {
		const configPath = path.join(work, 'cyberbrick_ota_config.py');
		fs.writeFileSync(configPath, "DEVICE_ID = 'x'\nSSID = 'School'\nWIFI_PASSWORD = 'school-pass'\nNETS = [('School', 'school-pass'), ('Cafe', 'c'), ('A', '1'), ('B', '2'), ('C', '3')]\n");
		const scriptPath = path.join(work, 'merge.py');
		fs.writeFileSync(scriptPath, [
			'import json',
			"config = {'ssid': 'Home', 'wifiPassword': 'home-pass'}",
			...buildCyberBrickRememberedNetworksScript(configPath),
			'print(json.dumps(_nets))',
		].join('\n'));
		const run = spawnSync(python!, ['-I', scriptPath], { encoding: 'utf8' });
		assert.strictEqual(run.status, 0, run.stderr);

		const nets = JSON.parse(run.stdout) as Array<[string, string]>;
		assert.deepStrictEqual(nets.map(item => item[0]), ['Home', 'School', 'Cafe', 'A', 'B']);
		assert.strictEqual(nets.length, CYBERBRICK_OTA_MAX_REMEMBERED_NETWORKS);
	});

	test('switching to a remembered Wi-Fi reuses its stored password, and stops when the board forgot it', () => {
		const configPath = path.join(work, 'switch-config.py');
		fs.writeFileSync(configPath, "SSID = 'Home'\nWIFI_PASSWORD = 'pw-home'\nNETS = [('Home', 'pw-home'), ('教室', 'pw-class')]\n");
		const run = (ssid: string) => {
			const scriptPath = path.join(work, 'switch.py');
			fs.writeFileSync(scriptPath, [
				'import json',
				`config = json.loads(${JSON.stringify(JSON.stringify({ ssid, wifiPassword: '', useRemembered: true }))})`,
				...buildCyberBrickRememberedNetworksScript(configPath),
				"print(json.dumps([config['wifiPassword'], _nets]))",
			].join('\n'));
			// MicroPython always reads files as UTF-8; CPython on Windows would use the system code page
			return spawnSync(python!, ['-I', '-X', 'utf8', scriptPath], { encoding: 'utf8' });
		};
		const switched = run('教室');
		assert.strictEqual(switched.status, 0, switched.stderr);
		assert.deepStrictEqual(JSON.parse(switched.stdout), ['pw-class', [['教室', 'pw-class'], ['Home', 'pw-home']]]);
		assert.notStrictEqual(run('Gone').status, 0, 'nothing after this script runs, so the config is not written');
	});

	test('Wi-Fi setup on a board with no earlier config remembers just the new network', () => {
		const scriptPath = path.join(work, 'merge-new.py');
		fs.writeFileSync(scriptPath, [
			'import json',
			"config = {'ssid': 'Home', 'wifiPassword': ''}",
			...buildCyberBrickRememberedNetworksScript(path.join(work, 'missing.py')),
			'print(json.dumps(_nets))',
		].join('\n'));
		const run = spawnSync(python!, ['-I', scriptPath], { encoding: 'utf8' });
		assert.strictEqual(run.status, 0, run.stderr);
		assert.deepStrictEqual(JSON.parse(run.stdout), [['Home', '']]);
	});
});
