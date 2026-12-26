import assert = require('assert');
import { suite, test } from 'mocha';
import { BoardUsbPortService, describeUsbChip, toBoardUsbPorts } from '../../services/boardUsbPortService';
import type { ComPortInfo } from '../../services/micropythonUploader';

const ch340: ComPortInfo = { path: 'COM5', vendorId: '1a86', productId: '7523', description: 'USB-SERIAL CH340' };
const bluetooth: ComPortInfo = { path: '/dev/cu.Bluetooth-Incoming-Port', vendorId: '', productId: '' };

suite('BoardUsbPortService', () => {
	test('keeps only USB ports and names common chips', () => {
		const ports = toBoardUsbPorts([bluetooth, { path: 'COM12', vendorId: '303A', productId: '1001' }, ch340]);
		assert.deepStrictEqual(
			ports.map(port => [port.path, port.chip]),
			[
				['COM5', 'CH340'],
				['COM12', 'ESP32 USB'],
			]
		);
		assert.strictEqual(ports[0].vendorId, '1A86');
	});

	test('describes boards and chips by VID:PID', () => {
		assert.strictEqual(describeUsbChip('2341', '0043'), 'Arduino');
		assert.strictEqual(describeUsbChip('10C4', 'EA60'), 'CP210x');
		assert.strictEqual(describeUsbChip('1A86', '55D4'), 'CH9102');
		assert.strictEqual(describeUsbChip('0403', '6001'), 'FTDI');
		assert.strictEqual(describeUsbChip('FFFF', '0001'), undefined);
	});

	test('quick checks reuse the last list while /dev names stay the same', async () => {
		let calls = 0;
		let names = ['ttyUSB0'];
		let now = 1000;
		const service = new BoardUsbPortService(
			async () => {
				calls += 1;
				return { ports: names.length ? [{ ...ch340, path: '/dev/ttyUSB0' }] : [] };
			},
			() => names,
			() => now
		);
		assert.strictEqual((await service.list({ quick: true })).ports.length, 1);
		now += 1000;
		await service.list({ quick: true });
		assert.strictEqual(calls, 1, 'same /dev names should not spawn Python again');

		names = [];
		now += 1000;
		assert.strictEqual((await service.list({ quick: true })).ports.length, 0, 'unplugging changes the names and refreshes');
		assert.strictEqual(calls, 2);

		await service.list();
		assert.strictEqual(calls, 3, 'a full check always lists again');
	});

	test('without a cheap change signal (Windows) lists at most every 2 seconds', async () => {
		let calls = 0;
		let now = 0;
		const service = new BoardUsbPortService(
			async () => {
				calls += 1;
				return { ports: [ch340] };
			},
			() => undefined,
			() => now
		);
		await service.list({ quick: true });
		now = 1500;
		await service.list({ quick: true });
		assert.strictEqual(calls, 1);
		now = 2500;
		await service.list({ quick: true });
		assert.strictEqual(calls, 2);
	});

	test('shares one in-flight listing and reports unavailable when listing fails', async () => {
		let calls = 0;
		let fail = true;
		let now = 0;
		const service = new BoardUsbPortService(
			async () => {
				calls += 1;
				if (fail) {
					throw new Error('python missing');
				}
				return { ports: [ch340] };
			},
			() => ['ttyUSB0'],
			() => now
		);
		const [a, b] = await Promise.all([service.list(), service.list()]);
		assert.strictEqual(calls, 1);
		assert.deepStrictEqual(a.ports, []);
		assert.strictEqual(a.available, false, 'a failed listing must not read as "no board"');
		assert.strictEqual(a, b);

		fail = false;
		now = 2000;
		const retried = await service.list({ quick: true });
		assert.strictEqual(calls, 2, 'a failure is retried after two seconds');
		assert.strictEqual(retried.available, true);
		assert.strictEqual(retried.ports.length, 1);
	});

	for (const platform of ['posix', 'windows']) {
		test(`one-second background checks back off while listing keeps failing (${platform})`, async () => {
			let calls = 0;
			let now = 0;
			let names: string[] | undefined = platform === 'posix' ? [] : undefined;
			let fail = true;
			const service = new BoardUsbPortService(
				async () => {
					calls += 1;
					if (fail) {throw new Error('python missing');}
					return { ports: [ch340] };
				},
				() => names,
				() => now
			);
			for (; now < 60_000; now += 1000) {
				assert.strictEqual((await service.list({ quick: true })).available, false);
			}
			assert.ok(calls <= 6, `expected at most 6 attempts in the first minute, got ${calls}`);

			const before = calls;
			await service.list();
			assert.strictEqual(calls, before + 1, 'an explicit check is never delayed');

			fail = false;
			if (names) {
				names = ['ttyUSB0'];
			} else {
				now += 30_000;
			}
			assert.strictEqual((await service.list({ quick: true })).ports.length, 1, 'a plugged board is noticed');
		});
	}
});
