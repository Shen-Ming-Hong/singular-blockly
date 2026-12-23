/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import { applyBoardConfig, syncManagedSettings } from '../../services/platformioIni';

const ESP32 = '[env:esp32]\nplatform = platformio/espressif32@7.0.1\nboard = esp32dev\nframework = arduino';
const SUPER_MINI = '[env:lolin_c3_mini]\nplatform = platformio/espressif32@7.0.1\nboard = lolin_c3_mini\nframework = arduino';
const UNO = '[env:uno]\nplatform = platformio/atmelavr@5.3.0\nboard = uno\nframework = arduino';
const SERVO = 'madhephaestus/ESP32Servo@^3.0.6';
const MQTT = 'knolleary/PubSubClient@^2.8';
const NEOPIXEL = 'https://github.com/adafruit/Adafruit_NeoPixel.git';

/** The reported project: comments, own settings, own library, shared sections. */
const CUSTOM = `; course settings
[platformio]
default_envs = esp32

${ESP32}
monitor_speed = 115200  ; mine
board_build.partitions = huge_app.csv
lib_deps =
    ${SERVO}
    ; from git
    ${NEOPIXEL}
build_flags =
    -DCORE_DEBUG_LEVEL=5

; my notes
[my_notes]
owner = Ray
`;

/** Reads a list the way PlatformIO does: one item per line when there are lines, else split on ", ". */
function readList(ini: string, key: string): string[] {
	const lines = ini.split(/\r?\n/);
	const start = lines.findIndex(line => new RegExp(`^${key}\\s*=`).test(line));
	if (start < 0) {return [];}
	const strip = (line: string) => line.replace(/(^|\s)[;#].*$/, '').trim();
	const values = [strip(lines[start].slice(lines[start].indexOf('=') + 1))];
	for (let index = start + 1; index < lines.length && (/^\s/.test(lines[index]) || /^[;#]/.test(lines[index]) || !lines[index]); index++) {
		values.push(strip(lines[index]));
	}
	while (values.length > 1 && !values[values.length - 1]) {values.pop();}
	return values.length > 1 ? values.filter(Boolean) : values[0].split(', ').filter(Boolean);
}

const sync = (ini: string, libDeps: string[] = [], buildFlags: string[] = [], libLdfMode: string | null = null) =>
	syncManagedSettings(ini, { libDeps, buildFlags, libLdfMode });

suite('platformio.ini edits keep user settings (spec 089)', () => {
	suite('reopening the editor', () => {
		test('a customized file for the same board is not touched', () => {
			assert.deepStrictEqual(applyBoardConfig(CUSTOM, ESP32), { content: CUSTOM, boardChanged: false });
			const synced = sync(CUSTOM, [SERVO, MQTT]);
			assert.strictEqual(applyBoardConfig(synced, ESP32).content, synced);
		});

		test('values written by older versions move to the current pin, user pins stay', () => {
			const old = '[env:nano]\nplatform = atmelavr\nboard = nanoatmega328\nframework = arduino\nmonitor_speed = 57600\n';
			const nano = '[env:nano]\nplatform = platformio/atmelavr@5.3.0\nboard = nanoatmega328new\nframework = arduino';
			assert.strictEqual(applyBoardConfig(old, nano).content, `${nano}\nmonitor_speed = 57600\n`);
			const pinned = CUSTOM.replace('platformio/espressif32@7.0.1', 'espressif32@6.5.0 ; tested in class');
			assert.strictEqual(applyBoardConfig(pinned, ESP32).content, pinned);
		});

		test('a recorded value follows the version the extension uses now', () => {
			const recorded = applyBoardConfig(`${UNO}\n`, ESP32).content;
			const next = applyBoardConfig(recorded, ESP32.replace('7.0.1', '8.0.0')).content;
			assert.match(next, /^platform = platformio\/espressif32@8\.0\.0$/m);
			const later = applyBoardConfig(next, ESP32.replace('7.0.1', '9.0.0')).content;
			assert.match(later, /^platform = platformio\/espressif32@9\.0\.0$/m);
		});

		test('an environment with the user\'s own name counts as the same board', () => {
			const renamed = CUSTOM.replace('[env:esp32]', '[env:orbit]').replace('default_envs = esp32', 'default_envs = orbit');
			assert.strictEqual(applyBoardConfig(renamed, ESP32).content, renamed);
		});
	});

	suite('syncing what the blocks need', () => {
		test('a multi-line lib_deps stays one library per line', () => {
			const result = sync(CUSTOM, [SERVO, MQTT]);
			assert.deepStrictEqual(readList(result, 'lib_deps'), [SERVO, NEOPIXEL, MQTT]);
			assert.ok(result.includes('    ; from git\n'));
		});

		test('only libraries the extension added are removed', () => {
			const added = sync(CUSTOM, [SERVO, MQTT]);
			assert.deepStrictEqual(readList(sync(added), 'lib_deps'), [NEOPIXEL]);
			assert.deepStrictEqual(readList(sync(CUSTOM), 'lib_deps'), [NEOPIXEL]);
			assert.deepStrictEqual(readList(sync(CUSTOM), 'build_flags'), ['-DCORE_DEBUG_LEVEL=5']);
		});

		test('a list broken by 0.106.0 or older is repaired', () => {
			const broken = CUSTOM.replace('lib_deps =\n', `lib_deps = ${SERVO}, ${MQTT}\n`);
			assert.deepStrictEqual(readList(sync(broken, [SERVO, MQTT]), 'lib_deps'), [SERVO, MQTT, NEOPIXEL]);
		});

		test('one-line lists stay on one line', () => {
			const first = sync(`${ESP32}\n`, [SERVO]);
			assert.match(first, new RegExp(`^lib_deps = ${SERVO.replace(/[.^]/g, '\\$&')}$`, 'm'));
			const user = first.replace(`lib_deps = ${SERVO}`, `lib_deps = ${SERVO}, me/Mine@^1`);
			assert.deepStrictEqual(readList(sync(user, [MQTT]), 'lib_deps'), ['me/Mine@^1', MQTT]);
			assert.ok(!sync(first).includes('lib_deps ='));
		});

		test('the user\'s version or source of a library wins', () => {
			for (const own of ['madhephaestus/ESP32Servo@3.0.5', 'ESP32Servo', 'https://github.com/madhephaestus/ESP32Servo.git']) {
				const result = sync(`${ESP32}\nlib_deps =\n    ${own}\n`, [SERVO, MQTT]);
				assert.deepStrictEqual(readList(result, 'lib_deps'), [own, MQTT]);
				assert.deepStrictEqual(readList(sync(result), 'lib_deps'), [own]);
			}
		});

		test('version ranges are not split into two libraries', () => {
			const result = sync(`${ESP32}\nlib_deps = me/Mine@>=1.0, <2.0\n`, [SERVO]);
			assert.ok(result.includes('    me/Mine@>=1.0, <2.0\n'));
			assert.strictEqual(readList(result, 'lib_deps').length, 2);
		});

		test('own build flags and lib_ldf_mode stay', () => {
			const ini = `${ESP32}\nbuild_flags = -DMINE\nlib_ldf_mode = chain\n`;
			const result = sync(ini, [], ['-DBLOCK'], 'deep+');
			assert.deepStrictEqual(readList(result, 'build_flags'), ['-DMINE', '-DBLOCK']);
			assert.match(result, /^lib_ldf_mode = chain$/m);
			assert.deepStrictEqual(readList(sync(result), 'build_flags'), ['-DMINE']);
			const managed = sync(`${ESP32}\n`, [], [], 'deep+');
			assert.match(managed, /^lib_ldf_mode = deep\+$/m);
			assert.ok(!/^lib_ldf_mode/m.test(sync(managed)));
		});

		test('shared libraries from [env] or extends are referred to, not hidden', () => {
			const shared = `[env]\nlib_deps = me/Shared\n\n${ESP32}\n`;
			const added = sync(shared, [SERVO]);
			assert.ok(added.includes(`lib_deps =\n    \${env.lib_deps}\n    ${SERVO}`));
			assert.strictEqual(sync(added, [SERVO]), added);
			const extended = sync(`[common]\nlib_deps = me/Shared\n\n${ESP32}\nextends = common\n`, [SERVO]);
			assert.ok(extended.includes('${common.lib_deps}'));
		});

		test('repeating a sync changes nothing, and CRLF stays CRLF', () => {
			const once = sync(CUSTOM, [SERVO, MQTT], ['-DX'], 'deep+');
			assert.strictEqual(sync(once, [SERVO, MQTT], ['-DX'], 'deep+'), once);
			const crlf = sync(CUSTOM.replace(/\n/g, '\r\n'), [SERVO, MQTT], ['-DX'], 'deep+');
			assert.strictEqual(crlf, once.replace(/\n/g, '\r\n'));
			assert.strictEqual(sync(`${UNO}\n`), `${UNO}\n`);
			assert.strictEqual(sync(CUSTOM, [SERVO]), CUSTOM, 'no record is added when nothing changes');
		});

		test('new settings go before the comments of the next section', () => {
			const result = sync(`${UNO}\n\n; my notes\n[my_notes]\nowner = Ray\n`, [MQTT]);
			assert.ok(result.includes(`framework = arduino\nlib_deps = ${MQTT}\n\n; my notes\n[my_notes]`));
		});

		test('a damaged record is ignored', () => {
			const damaged = CUSTOM.replace('[env:esp32]\n', '[env:esp32]\n; Managed by Singular Blockly (your own settings are kept): {oops\n');
			assert.deepStrictEqual(readList(sync(damaged, [MQTT]), 'lib_deps'), [NEOPIXEL, MQTT]);
		});
	});

	suite('changing the board', () => {
		test('only board settings change; settings for the old chip become comments', () => {
			const { content, boardChanged } = applyBoardConfig(sync(CUSTOM, [SERVO]), UNO);
			const result = sync(content, ['arduino-libraries/Servo@^1.2.2']);
			assert.strictEqual(boardChanged, true);
			assert.match(result, /^default_envs = uno$/m);
			assert.match(result, /^\[env:uno\]$/m);
			assert.match(result, /^platform = platformio\/atmelavr@5\.3\.0$/m);
			assert.match(result, /^board = uno$/m);
			assert.match(result, /^monitor_speed = 115200 {2}; mine$/m);
			assert.match(result, /^; Singular Blockly kept for espressif32: board_build\.partitions = huge_app\.csv$/m);
			assert.deepStrictEqual(readList(result, 'lib_deps'), [NEOPIXEL, 'arduino-libraries/Servo@^1.2.2']);
			assert.deepStrictEqual(readList(result, 'build_flags'), ['-DCORE_DEBUG_LEVEL=5']);
			assert.ok(result.startsWith('; course settings\n') && result.endsWith('; my notes\n[my_notes]\nowner = Ray\n'));
		});

		test('switching back restores them, including a user-pinned platform', () => {
			const pinned = CUSTOM.replace('platformio/espressif32@7.0.1', 'espressif32@6.5.0');
			const back = applyBoardConfig(applyBoardConfig(pinned, UNO).content, ESP32).content;
			assert.deepStrictEqual(back.match(/^platform = .*$/gm), ['platform = espressif32@6.5.0']);
			assert.match(back, /^board_build\.partitions = huge_app\.csv$/m);
			assert.ok(!back.includes('kept for espressif32'));
			assert.strictEqual(back.match(/^\[env:/gm)?.length, 1);
		});

		test('boards with the same chip keep chip settings and a user-pinned platform', () => {
			const pinned = CUSTOM.replace('platformio/espressif32@7.0.1', 'espressif32@6.5.0');
			const result = applyBoardConfig(pinned, SUPER_MINI).content;
			assert.match(result, /^platform = espressif32@6\.5\.0$/m);
			assert.match(result, /^board = lolin_c3_mini$/m);
			assert.match(result, /^board_build\.partitions = huge_app\.csv$/m);
		});

		test('a project with one environment per board switches default_envs instead of renaming', () => {
			const both = `${ESP32}\nmonitor_speed = 115200\n\n${UNO}\n`;
			const toUno = applyBoardConfig(both, UNO);
			assert.strictEqual(toUno.boardChanged, true);
			assert.strictEqual(toUno.content, `[platformio]\ndefault_envs = uno\n\n${both}`);
			assert.strictEqual(applyBoardConfig(toUno.content, ESP32).content, `[platformio]\ndefault_envs = esp32\n\n${both}`);
		});

		test('references to the renamed environment follow', () => {
			const ini = `${ESP32}\nmonitor_speed = 115200\n\n[tools]\nspeed = \${env:esp32.monitor_speed}\n`;
			assert.ok(applyBoardConfig(ini, UNO).content.includes('${env:uno.monitor_speed}'));
		});

		test('a file without an environment gets one and keeps its text', () => {
			assert.strictEqual(applyBoardConfig('; notes\n', UNO).content, `; notes\n\n${UNO}\n`);
			assert.strictEqual(applyBoardConfig('', UNO).content, `${UNO}\n`);
		});
	});
});
