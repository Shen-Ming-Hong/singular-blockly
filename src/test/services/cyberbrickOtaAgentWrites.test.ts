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
import { buildCyberBrickOtaAgentSource } from '../../services/cyberbrickOtaAgentSource';

const PROJECT_ROOT = path.join(__dirname, '..', '..', '..');
const HARNESS = path.join(PROJECT_ROOT, 'src', 'test', 'fixtures', 'cyberbrickOtaAgentHarness.py');

function findPython(): string | null {
	for (const candidate of ['python3', 'python']) {
		const probe = spawnSync(candidate, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
		if (probe.status === 0 && probe.stdout.trim() === '3') {
			return candidate;
		}
	}
	return null;
}

interface Outcome {
	status: string;
	content: string;
	willRestart: boolean;
	leftovers: string[];
	healthSha256: string | null;
}

/**
 * Replays uploads against the real generated agent source under CPython (spec 079).
 * The counterexamples come from specs/tla/cyberbrick-ota-upload.
 */
suite('CyberBrick OTA agent file writes (spec 079)', () => {
	let work: string;
	let result: { full: Outcome; cut: Outcome; reset: Outcome; expectedSha256: string };

	suiteSetup(function () {
		const python = findPython();
		if (!python) {
			this.skip();
		}
		work = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ota-agent-'));
		const agentPath = path.join(work, 'agent.py');
		fs.writeFileSync(agentPath, buildCyberBrickOtaAgentSource({ deviceId: 'cyberbrick-test', otaToken: 'token-test', otaPort: 8266 }));
		const appDir = path.join(work, 'app');
		fs.mkdirSync(appDir);
		const run = spawnSync(python!, ['-I', HARNESS, agentPath, appDir], { encoding: 'utf8' });
		assert.strictEqual(run.status, 0, run.stderr);
		result = JSON.parse(run.stdout);
	});

	suiteTeardown(() => {
		if (work) {
			fs.rmSync(work, { recursive: true, force: true });
		}
	});

	test('a complete upload replaces the program and reports its hash in health', () => {
		assert.strictEqual(result.full.status, '200');
		assert.strictEqual(result.full.content, 'print("new program")\nwhile True:\n    pass\n');
		assert.strictEqual(result.full.willRestart, true);
		assert.deepStrictEqual(result.full.leftovers, []);
		assert.strictEqual(result.full.healthSha256, result.expectedSha256);
	});

	test('a body cut short by Wi-Fi leaves the old program whole and does not restart', () => {
		assert.strictEqual(result.cut.status, '400');
		assert.strictEqual(result.cut.content, 'OLD PROGRAM\n', 'rc_main.py must never be cut short (TLA+ NoTornFile)');
		assert.strictEqual(result.cut.willRestart, false);
		assert.deepStrictEqual(result.cut.leftovers, []);
		assert.notStrictEqual(result.cut.healthSha256, result.expectedSha256, 'health must not claim the new program landed');
	});

	test('a connection reset mid-upload leaves the old program whole', () => {
		assert.strictEqual(result.reset.content, 'OLD PROGRAM\n');
		assert.strictEqual(result.reset.willRestart, false);
	});
});
