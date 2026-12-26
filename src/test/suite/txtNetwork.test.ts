/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import { EventEmitter } from 'events';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { TxtConnectionService } from '../../services/txtConnectionService';
import { TxtTestService } from '../../services/txtTestService';
import { TxtUploader } from '../../services/txtUploader';
import { createTxtVirtualControlRuntimeService } from '../../services/txtVirtualControlRuntimeService';

const net = require('net') as typeof import('net');

suite('TXT network limits', () => {
	let sandbox: sinon.SinonSandbox;
	let service: TxtConnectionService;
	let configValues: Record<string, unknown>;

	setup(() => {
		sandbox = sinon.createSandbox();
		configValues = { 'txt.host': '127.0.0.1', 'txt.runtimePort': 8080 };
		sandbox.stub(vscode.workspace, 'getConfiguration').returns({
			get: (key: string, defaultValue?: unknown) => (key in configValues ? configValues[key] : defaultValue),
		} as unknown as vscode.WorkspaceConfiguration);
		service = new TxtConnectionService({ secrets: { get: async () => undefined } } as unknown as vscode.ExtensionContext);
	});

	teardown(() => sandbox.restore());

	test('a TXT that takes the request but never answers is given up on, not waited for 300 seconds', async function () {
		this.timeout(10000);
		const server = http.createServer(() => undefined);
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
		const port = (server.address() as AddressInfo).port;
		const originalTimeout = AbortSignal.timeout.bind(AbortSignal);
		const timeout = sandbox.stub(AbortSignal, 'timeout').callsFake(() => originalTimeout(100));
		try {
			const extensionUri = vscode.Uri.file('/fake');
			configValues['txt.runtimePort'] = port;
			const panel = new TxtTestService(service, extensionUri);
			await assert.rejects(panel.pollIo());
			await assert.rejects(panel.stopAll());
			configValues['txt.runtimePort'] = port - 1; // the virtual control runtime listens on the next port
			const controls = createTxtVirtualControlRuntimeService(service, extensionUri);
			await assert.rejects(controls.syncSnapshot('session', { controls: [] } as never, {}));
			assert.deepStrictEqual(timeout.args, [[5000], [5000], [5000]]);
		} finally {
			server.closeAllConnections();
			server.close();
		}
	});

	test('a TXT that is off is reported after 5 seconds, before the 30-second SSH login limit', async () => {
		const socket = Object.assign(new EventEmitter(), { destroy: sandbox.spy() });
		const connect = sandbox.stub(net, 'connect').returns(socket as never);
		const clock = sandbox.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		// The import of node-ssh runs on real time, so wait for the connection attempt first.
		const waitForConnect = async (count: number) => {
			while (connect.callCount < count) {
				await new Promise(resolve => setImmediate(resolve));
			}
		};

		const tested = service.testConnection();
		await waitForConnect(1);
		await clock.tickAsync(5000);
		const result = await tested;
		assert.strictEqual(result.success, false);
		assert.match(result.message, /did not answer/);
		assert.ok(socket.destroy.calledOnce);

		const opened = assert.rejects(new TxtTestService(service, vscode.Uri.file('/fake')).startServer(), /did not answer/);
		await waitForConnect(2);
		await clock.tickAsync(5000);
		await opened;
	});

	test('program output is shown live and not also kept in memory', async () => {
		const execCommand = sandbox.stub().resolves({ stdout: '', stderr: '', code: 0 });
		const uploader = new TxtUploader(
			service,
			{ append: () => undefined, appendLine: () => undefined, show: () => undefined } as unknown as vscode.OutputChannel,
			async () => ({ connect: async () => undefined, putFile: async () => undefined, execCommand, dispose: () => undefined })
		);
		await uploader.upload('print(1)');
		const run = execCommand.getCalls().find(call => String(call.args[0]).startsWith('python3'));
		assert.strictEqual(run?.args[1]?.noBuffer, true);
	});
});
