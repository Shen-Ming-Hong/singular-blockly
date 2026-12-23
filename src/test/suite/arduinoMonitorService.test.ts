/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { ArduinoMonitorService } from '../../services/arduinoMonitorService';
import { ArduinoMonitorStopReason, isEsp32Board, ESP32_BOARDS } from '../../types/arduino';

suite('ArduinoMonitorService Test Suite', () => {
	let service: ArduinoMonitorService;
	let sandbox: sinon.SinonSandbox;
	let projectPath: string;
	let executeTask: sinon.SinonStub;
	let executions: Array<{ task: vscode.Task; terminate: sinon.SinonStub }>;
	let endTask: vscode.EventEmitter<vscode.TaskEndEvent>;
	let endProcess: vscode.EventEmitter<vscode.TaskProcessEndEvent>;
	let reasons: ArduinoMonitorStopReason[];
	const pio = { command: 'pio', prefixArgs: [], mode: 'direct' as const, source: 'path-search' as const };

	function createExecution(task: vscode.Task): { task: vscode.Task; terminate: sinon.SinonStub } {
		const execution = {
			task,
			terminate: sandbox.stub().callsFake(() => endExecution(execution, undefined)),
		};
		return execution;
	}

	/** VS Code 依序送出 process 結束與 task 結束事件。 */
	function endExecution(execution: vscode.TaskExecution, exitCode: number | undefined): void {
		executions = executions.filter(item => item !== execution);
		endProcess.fire({ execution, exitCode });
		endTask.fire({ execution });
	}

	function createService(overrides: ConstructorParameters<typeof ArduinoMonitorService>[1] = {}): ArduinoMonitorService {
		return new ArduinoMonitorService(projectPath, {
			resolvePlatformio: async () => pio,
			tasks: {
				executeTask,
				onDidEndTask: endTask.event,
				onDidEndTaskProcess: endProcess.event,
				get taskExecutions() {return executions;},
			},
			isWorkspaceTrusted: () => true,
			...overrides,
		});
	}

	function lastTask(): vscode.Task {
		return executeTask.lastCall.args[0];
	}

	function lastProcess(): vscode.ProcessExecution {
		return lastTask().execution as vscode.ProcessExecution;
	}

	function writeProject(files: Record<string, string>): void {
		for (const [name, content] of Object.entries(files)) {
			const filePath = path.join(projectPath, name);
			fs.mkdirSync(path.dirname(filePath), { recursive: true });
			fs.writeFileSync(filePath, content);
		}
	}

	async function startedBaud(files: Record<string, string>): Promise<string | undefined> {
		writeProject(files);
		await service.start('uno', projectPath);
		const args = lastProcess().args;
		const index = args.indexOf('--baud');
		return index < 0 ? undefined : args[index + 1];
	}

	setup(() => {
		sandbox = sinon.createSandbox();
		projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-monitor-'));
		executions = [];
		endTask = new vscode.EventEmitter();
		endProcess = new vscode.EventEmitter();
		executeTask = sandbox.stub().callsFake(async (task: vscode.Task) => {
			const execution = createExecution(task);
			executions.push(execution);
			return execution;
		});
		reasons = [];
		service = createService();
		service.onStopped(reason => reasons.push(reason));
	});

	teardown(() => {
		service.dispose();
		sandbox.restore();
		fs.rmSync(projectPath, { recursive: true, force: true });
	});

	suite('isEsp32Board', () => {
		test('should return true for esp32 board', () => {
			assert.strictEqual(isEsp32Board('esp32'), true);
		});

		test('should return true for supermini board', () => {
			assert.strictEqual(isEsp32Board('supermini'), true);
		});

		test('should return false for uno board', () => {
			assert.strictEqual(isEsp32Board('uno'), false);
		});

		test('should return false for mega board', () => {
			assert.strictEqual(isEsp32Board('mega'), false);
		});

		test('should return false for nano board', () => {
			assert.strictEqual(isEsp32Board('nano'), false);
		});

		test('ESP32_BOARDS constant should contain expected boards', () => {
			assert.ok(ESP32_BOARDS.includes('esp32'));
			assert.ok(ESP32_BOARDS.includes('supermini'));
			assert.strictEqual(ESP32_BOARDS.length, 2);
		});
	});

	suite('start()', () => {
		test('runs PlatformIO in a real terminal through a VS Code task, without a shell', async () => {
			const result = await service.start('uno', projectPath);

			assert.deepStrictEqual(result, { success: true, port: 'auto' });
			assert.ok(service.isRunning());
			assert.strictEqual(service.getCurrentPort(), 'auto');
			assert.ok(executeTask.calledOnce);
			// PlatformIO 6.2.0 rejects piped stdio. CustomExecution (a Pseudoterminal) has no TTY either.
			assert.ok(lastTask().execution instanceof vscode.ProcessExecution);
			assert.strictEqual(lastProcess().process, 'pio');
			assert.strictEqual(lastProcess().options?.cwd, projectPath);
			assert.deepStrictEqual(lastProcess().args.slice(0, 2), ['device', 'monitor']);
		});

		test('keeps the terminal open after a failure so the PlatformIO error stays readable', async () => {
			await service.start('uno', projectPath);
			assert.strictEqual(lastTask().presentationOptions.close, false);
			assert.strictEqual(lastTask().presentationOptions.reveal, vscode.TaskRevealKind.Always);
		});

		test('uses the exception decoder only for ESP32 boards', async () => {
			await service.start('esp32', projectPath);
			const args = lastProcess().args;
			assert.strictEqual(args[args.indexOf('--filter') + 1], 'esp32_exception_decoder');
			await service.stop();

			await service.start('uno', projectPath);
			assert.ok(!lastProcess().args.includes('--filter'));
		});

		test('uses the resolved Python module fallback command and its environment', async () => {
			const fallbackService = createService({
				resolvePlatformio: async () => ({
					command: 'C:\\.platformio\\penv\\Scripts\\python.exe',
					prefixArgs: ['-m', 'platformio'],
					mode: 'python-module',
					source: 'system-drive-core-dir',
					env: { PLATFORMIO_CORE_DIR: 'C:\\core', UNSET: undefined },
				}),
			});

			await fallbackService.start('uno', projectPath);

			assert.strictEqual(lastProcess().process, 'C:\\.platformio\\penv\\Scripts\\python.exe');
			assert.deepStrictEqual(lastProcess().args.slice(0, 4), ['-m', 'platformio', 'device', 'monitor']);
			assert.deepStrictEqual(lastProcess().options?.env, { PLATFORMIO_CORE_DIR: 'C:\\core' });
			fallbackService.dispose();
		});

		test('passes special-character project paths as one argument', async () => {
			const special = 'e:\\中文 & project (test)';
			await service.start('uno', special);
			const args = lastProcess().args;
			assert.strictEqual(args[args.indexOf('--project-dir') + 1], special);
		});

		test('does not resolve or start in an untrusted workspace', async () => {
			const resolvePlatformio = sandbox.stub();
			const untrustedService = createService({ resolvePlatformio, isWorkspaceTrusted: () => false });
			const result = await untrustedService.start('uno');
			assert.strictEqual(result.error?.code, 'WORKSPACE_UNTRUSTED');
			assert.ok(resolvePlatformio.notCalled);
			assert.ok(executeTask.notCalled);
			untrustedService.dispose();
		});

		test('returns success without a second task if already running', async () => {
			await service.start('uno', projectPath);
			const result = await service.start('uno', projectPath);
			assert.strictEqual(result.success, true);
			assert.ok(executeTask.calledOnce);
		});

		test('reports a start failure when VS Code cannot run the task', async () => {
			executeTask.rejects(new Error('no task'));
			const result = await service.start('uno', projectPath);
			assert.strictEqual(result.error?.code, 'CONNECTION_FAILED');
			assert.strictEqual(service.isRunning(), false);
		});

		test('ends a monitor left running by a closed editor before starting a new one', async () => {
			const previousEditor = createService();
			await previousEditor.start('uno', projectPath);
			const [orphan] = executions;

			await service.start('uno', projectPath);

			assert.ok(orphan.terminate.calledOnce);
			assert.strictEqual(executions.length, 1);
			assert.ok(service.isRunning());
			assert.deepStrictEqual(reasons, []);
			previousEditor.dispose();
		});
	});

	suite('baud rate', () => {
		test('defaults to 9600 without project files', async () => {
			assert.strictEqual(await startedBaud({}), '9600');
		});

		test('follows Serial.begin() in the generated program', async () => {
			assert.strictEqual(await startedBaud({
				'platformio.ini': '[env:esp32dev]\nboard = esp32dev\n',
				'src/main.cpp': 'void setup() {\n  Serial.begin(115200);\n}\n',
			}), '115200');
		});

		test('lets PlatformIO apply monitor_speed when the project sets it', async () => {
			assert.strictEqual(await startedBaud({
				'platformio.ini': '[env:esp32dev]\nmonitor_speed = 57600\n',
				'src/main.cpp': 'void setup() { Serial.begin(115200); }',
			}), undefined);
		});

		test('ignores commented settings, commented code, and other serial ports', async () => {
			assert.strictEqual(await startedBaud({
				'platformio.ini': '[env:uno]\n; monitor_speed = 57600\n# monitor_speed = 57600\n',
				'src/main.cpp': '// Serial.begin(1200);\n/* Serial.begin(2400); */\nvoid setup() {\n  huskySerial.begin(4800);\n  Serial2.begin(19200);\n  Serial.begin(115200);\n}',
			}), '115200');
		});
	});

	suite('stopping', () => {
		test('stop() terminates the task and reports one manual stop', async () => {
			await service.start('uno', projectPath);
			const [execution] = executions;
			await service.stop();

			assert.ok(execution.terminate.calledOnce);
			assert.strictEqual(service.isRunning(), false);
			assert.strictEqual(service.getCurrentPort(), null);
			assert.deepStrictEqual(reasons, ['manual_stop']);
		});

		test('stop() is safe when not running', async () => {
			await service.stop();
			assert.deepStrictEqual(reasons, []);
		});

		test('closing the terminal or pressing Ctrl+C counts as a user close', async () => {
			for (const exitCode of [undefined, 0]) {
				await service.start('uno', projectPath);
				endExecution(executions[0], exitCode);
				assert.strictEqual(service.isRunning(), false);
			}
			assert.deepStrictEqual(reasons, ['user_closed', 'user_closed']);
		});

		test('a non-zero exit is reported once as a PlatformIO failure, not a disconnect', async () => {
			await service.start('uno', projectPath);
			endExecution(executions[0], 1);
			assert.deepStrictEqual(reasons, ['process_failed']);
			assert.strictEqual(service.isRunning(), false);
		});

		test('ignores the end of unrelated tasks', async () => {
			await service.start('uno', projectPath);
			endExecution(createExecution(lastTask()), 1);
			assert.ok(service.isRunning());
			assert.deepStrictEqual(reasons, []);
		});

		test('dispose() terminates the running task', async () => {
			await service.start('uno', projectPath);
			const [execution] = executions;
			service.dispose();
			assert.ok(execution.terminate.calledOnce);
			assert.strictEqual(service.isRunning(), false);
		});
	});

	suite('upload', () => {
		test('stops for the upload and restarts afterwards', async () => {
			await service.start('uno', projectPath);
			await service.stopForUpload();
			assert.strictEqual(service.isRunning(), false);
			assert.deepStrictEqual(reasons, ['upload_started']);

			await service.restartAfterUpload('uno', projectPath);
			assert.strictEqual(service.isRunning(), true);
			assert.ok(executeTask.calledTwice);
		});

		test('does not restart when it was not running before the upload', async () => {
			await service.stopForUpload();
			await service.restartAfterUpload('uno', projectPath);
			assert.strictEqual(service.isRunning(), false);
			assert.ok(executeTask.notCalled);
		});
	});
});
