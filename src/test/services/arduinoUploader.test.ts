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
import { ArduinoUploader, CommandExecutor, FileSystemInterface, StreamingCommandExecutor, findUnpinnedPlatformPackages } from '../../services/arduinoUploader';
import { SettingsManager } from '../../services/settingsManager';
import { ArduinoUploadRequest, ArduinoUploadProgress } from '../../types/arduino';
import { CoreEnvironmentManager, CoreEnvironmentProvider } from '../../services/coreEnvironmentManager';
import { CoreEnvironment, CoreEnvironmentId } from '../../types/coreEnvironment';
import { PlatformioProcessError } from '../../services/platformioProcess';

function coreEnvironment(id: CoreEnvironmentId): CoreEnvironment {
	return {
		id,
		displaySource: id,
		invocation: { command: `${id}-pio`, prefixArgs: [], env: { CORE_SOURCE: id }, source: id },
		pythonPath: null,
		mpremotePath: null,
		storageRoot: id === 'managed' ? '/private/managed core' : null,
		health: { status: 'healthy', checkedAt: null, packageStatus: 'unknown', failureClass: null },
	};
}

function coreProvider(id: CoreEnvironmentId): CoreEnvironmentProvider {
	return { id, resolve: async () => coreEnvironment(id) };
}

/**
 * 測試套件: ArduinoUploader
 *
 * 涵蓋範圍:
 * 1. getPioPath() - 跨平台路徑測試
 * 2. checkPioInstalled() - PlatformIO CLI 檢查
 * 3. detectDevices() - 裝置偵測
 * 4. parseCompileError() - 編譯錯誤解析
 * 5. upload() - 完整上傳流程（編譯+上傳模式、僅編譯模式）
 * 6. 錯誤處理 - 異常情境
 */

suite('ArduinoUploader Tests', () => {
	let sandbox: sinon.SinonSandbox;
	let mockExecutor: CommandExecutor;
	let mockStreamingExecutor: StreamingCommandExecutor;
	let mockFileSystem: FileSystemInterface;
	let mockSettingsManager: sinon.SinonStubbedInstance<SettingsManager>;

	const testWorkspacePath = '/test/workspace';

	setup(() => {
		sandbox = sinon.createSandbox();

		// Mock CommandExecutor
		mockExecutor = {
			exec: sandbox.stub().resolves({ stdout: '', stderr: '' }),
		};

		// Mock StreamingCommandExecutor
		mockStreamingExecutor = {
			spawn: sandbox.stub().resolves({ code: 0, stdout: 'success', stderr: '' }),
		};

		// Mock FileSystem
		mockFileSystem = {
			existsSync: sandbox.stub().returns(true),
			writeFileSync: sandbox.stub(),
			mkdirSync: sandbox.stub(),
		};

		// Mock SettingsManager
		mockSettingsManager = sandbox.createStubInstance(SettingsManager);
		mockSettingsManager.syncPlatformIOSettings.resolves();
	});

	teardown(() => {
		sandbox.restore();
	});

	suite('getPioPath()', () => {
		test('Should return Windows path on Windows platform', () => {
			const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
			Object.defineProperty(process, 'platform', { value: 'win32' });

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const pioPath = uploader.getPioPath();

			assert.ok(pioPath.includes('.platformio'), 'Should include .platformio directory');
			assert.ok(pioPath.includes('Scripts'), 'Should include Scripts directory for Windows');
			assert.ok(pioPath.endsWith('pio.exe'), 'Should end with pio.exe');

			// Restore original platform
			if (originalPlatform) {
				Object.defineProperty(process, 'platform', originalPlatform);
			}
		});

		test('Should return Unix path on non-Windows platform', () => {
			const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
			Object.defineProperty(process, 'platform', { value: 'darwin' });

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const pioPath = uploader.getPioPath();

			assert.ok(pioPath.includes('.platformio'), 'Should include .platformio directory');
			assert.ok(pioPath.includes('bin'), 'Should include bin directory for Unix');
			assert.ok(pioPath.endsWith('pio'), 'Should end with pio');

			// Restore original platform
			if (originalPlatform) {
				Object.defineProperty(process, 'platform', originalPlatform);
			}
		});
	});

	suite('Platform package policy', () => {
		test('detects only known unpinned platform declarations', () => {
			assert.deepStrictEqual(
				findUnpinnedPlatformPackages('[env:one]\nplatform = atmelavr\n[env:two]\nplatform=espressif32 ; old'),
				['atmelavr', 'espressif32']
			);
			assert.deepStrictEqual(
				findUnpinnedPlatformPackages('platform = platformio/atmelavr@5.3.0\nplatform = https://example.invalid/custom.git'),
				[]
			);
		});
	});

	suite('checkPioInstalled()', () => {
		test('Should return true when PlatformIO is installed', async () => {
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub).resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = await uploader.checkPioInstalled();

			assert.strictEqual(result, true, 'Should return true');
		});

		test('Should return false when PlatformIO CLI path does not exist', async () => {
			(mockFileSystem.existsSync as sinon.SinonStub).returns(false);

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = await uploader.checkPioInstalled();

			assert.strictEqual(result, false, 'Should return false');
		});

		test('Should return false when PlatformIO version check fails', async () => {
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub).rejects(new Error('Command failed'));

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = await uploader.checkPioInstalled();

			assert.strictEqual(result, false, 'Should return false');
		});

		test('Should fall back to PATH when default PlatformIO path is missing', async () => {
			const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
			const originalPath = process.env.PATH;
			Object.defineProperty(process, 'platform', { value: 'darwin' });
			process.env.PATH = '/custom/bin';

			const pathPio = path.posix.join('/custom/bin', 'pio');
			(mockFileSystem.existsSync as sinon.SinonStub).callsFake(filePath => filePath === pathPio);
			(mockExecutor.exec as sinon.SinonStub).resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });

			try {
				const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
				const result = await uploader.checkPioInstalled();

				assert.strictEqual(result, true, 'Should return true when PATH fallback exists');
				sinon.assert.calledWithMatch(mockExecutor.exec as sinon.SinonStub, sinon.match(pathPio).and(sinon.match('--version')));
			} finally {
				process.env.PATH = originalPath;
				if (originalPlatform) {
					Object.defineProperty(process, 'platform', originalPlatform);
				}
			}
		});

		test('Should use python -m platformio after a blocked Windows pio.exe', async () => {
			const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
			const originalCoreDir = process.env.PLATFORMIO_CORE_DIR;
			Object.defineProperty(process, 'platform', { value: 'win32' });
			process.env.PLATFORMIO_CORE_DIR = 'C:\\.platformio';

			const scriptsDir = path.win32.join('C:\\.platformio', 'penv', 'Scripts');
			const pioPath = path.win32.join(scriptsDir, 'pio.exe');
			const pythonPath = path.win32.join(scriptsDir, 'python.exe');
			(mockFileSystem.existsSync as sinon.SinonStub).callsFake(
				filePath => filePath === pioPath || filePath === pythonPath
			);
			(mockExecutor.exec as sinon.SinonStub).callsFake((command: string) => {
				if (command.includes('pio.exe')) {
					return Promise.reject(new Error('Access denied'));
				}
				return Promise.resolve({ stdout: 'PlatformIO Core, version 6.1.19', stderr: '' });
			});

			try {
				const uploader = new ArduinoUploader(
					testWorkspacePath,
					mockExecutor,
					mockFileSystem,
					mockSettingsManager,
					mockStreamingExecutor
				);

				assert.strictEqual(await uploader.checkPioInstalled(), true);
				assert.strictEqual((await (uploader as any).compileWithProgress()).success, true);
				sinon.assert.calledWith(
					mockStreamingExecutor.spawn as sinon.SinonStub,
					pythonPath,
					sinon.match(array => array[0] === '-m' && array[1] === 'platformio' && array[2] === 'run')
				);
			} finally {
				if (originalCoreDir === undefined) {
					delete process.env.PLATFORMIO_CORE_DIR;
				} else {
					process.env.PLATFORMIO_CORE_DIR = originalCoreDir;
				}
				if (originalPlatform) {
					Object.defineProperty(process, 'platform', originalPlatform);
				}
			}
		});
	});

	suite('detectDevices()', () => {
		test('Should detect valid Arduino devices', async () => {
			const deviceList = [
				{ port: 'COM3', description: 'USB-SERIAL CH340 (COM3)', hwid: 'USB VID:PID=1A86:7523' },
				{ port: 'COM4', description: 'Silicon Labs CP210x (COM4)', hwid: 'USB VID:PID=10C4:EA60' },
			];
			(mockExecutor.exec as sinon.SinonStub).resolves({ stdout: JSON.stringify(deviceList), stderr: '' });

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = await uploader.detectDevices();

			assert.strictEqual(result.hasDevice, true, 'Should detect devices');
			assert.strictEqual(result.port, 'COM3', 'Should return first device port');
			assert.strictEqual(result.devices.length, 2, 'Should return all devices');
			assert.strictEqual(result.commandFailed, false, 'Should not have command failure');
		});

		test('Should exclude Bluetooth devices', async () => {
			const deviceList = [
				{ port: 'COM3', description: 'Standard Serial over Bluetooth link (COM3)', hwid: 'BTHENUM' },
				{ port: 'COM4', description: 'USB-SERIAL CH340 (COM4)', hwid: 'USB VID:PID=1A86:7523' },
			];
			(mockExecutor.exec as sinon.SinonStub).resolves({ stdout: JSON.stringify(deviceList), stderr: '' });

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = await uploader.detectDevices();

			assert.strictEqual(result.hasDevice, true, 'Should detect devices');
			assert.strictEqual(result.devices.length, 1, 'Should exclude Bluetooth device');
			assert.strictEqual(result.devices[0].port, 'COM4', 'Should return non-Bluetooth device');
			assert.strictEqual(result.commandFailed, false, 'Should not have command failure');
		});

		test('Should return empty when no devices found', async () => {
			(mockExecutor.exec as sinon.SinonStub).resolves({ stdout: '[]', stderr: '' });

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = await uploader.detectDevices();

			assert.strictEqual(result.hasDevice, false, 'Should not detect devices');
			assert.strictEqual(result.devices.length, 0, 'Should return empty array');
			assert.strictEqual(result.commandFailed, false, 'Command succeeded but no devices');
		});

		test('Should handle detection errors gracefully with commandFailed flag', async () => {
			(mockExecutor.exec as sinon.SinonStub).rejects(new Error('Detection failed'));

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = await uploader.detectDevices();

			assert.strictEqual(result.hasDevice, false, 'Should return false on error');
			assert.strictEqual(result.devices.length, 0, 'Should return empty array');
			assert.strictEqual(result.commandFailed, true, 'Should indicate command failure');
		});
	});

	suite('parseCompileError()', () => {
		test('Should parse GCC error format', () => {
			const stderr = 'src/main.cpp:10:5: error: undefined reference to ledPin';

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = uploader.parseCompileError(stderr);

			assert.ok(result.includes('undefined reference'), 'Should extract error message');
		});

		test('Should parse missing header error', () => {
			const stderr = 'fatal error: SomeLibrary.h: No such file or directory';

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = uploader.parseCompileError(stderr);

			assert.ok(result.includes('SomeLibrary.h'), 'Should extract missing header name');
		});

		test('Should handle empty stderr', () => {
			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = uploader.parseCompileError('');

			assert.strictEqual(result, 'Unknown compilation error', 'Should return default message');
		});

		test('Should truncate long error messages', () => {
			const longError = 'error: ' + 'a'.repeat(500);

			const uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
			const result = uploader.parseCompileError(longError);

			assert.ok(result.length <= 200, 'Should truncate to 200 characters');
		});
	});

	suite('upload() - Complete Flow', () => {
		test('Does not spawn or write project files when the workspace is untrusted', async () => {
			const manager = new CoreEnvironmentManager(coreProvider('provider'), coreProvider('managed'));
			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor,
				undefined,
				manager,
				() => false
			);

			const result = await uploader.upload({ code: 'void setup() {}', board: 'uno' });

			assert.strictEqual(result.success, false);
			assert.strictEqual(result.error?.message, 'Workspace is not trusted');
			sinon.assert.notCalled(mockStreamingExecutor.spawn as sinon.SinonStub);
			sinon.assert.notCalled(mockFileSystem.writeFileSync as sinon.SinonStub);
			sinon.assert.notCalled(mockSettingsManager.syncPlatformIOSettings);
		});

		test('Prepares packages and falls back once when the provider process cannot start', async () => {
			const manager = new CoreEnvironmentManager(coreProvider('provider'), coreProvider('managed'));
			const commands: string[] = [];
			(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (command: string, args: string[]) => {
				commands.push(`${command}:${args[0]}`);
				if (command === 'provider-pio') {
					throw new PlatformioProcessError('provider executable disappeared', false, 'ENOENT');
				}
				return { code: 0, stdout: 'success', stderr: '' };
			});
			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor,
				undefined,
				manager,
				() => true
			);

			const result = await uploader.upload({ code: 'void setup() {}', board: 'uno' });

			assert.strictEqual(result.success, true);
			assert.deepStrictEqual(commands, ['provider-pio:pkg', 'managed-pio:pkg', 'managed-pio:run']);
			assert.strictEqual(manager.getSelection('arduino', testWorkspacePath).selected, 'managed');
		});

		test('Falls back during package preparation when a started provider reports a local import failure', async () => {
			const manager = new CoreEnvironmentManager(coreProvider('provider'), coreProvider('managed'));
			const commands: string[] = [];
			(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (command: string, args: string[]) => {
				commands.push(`${command}:${args[0]}`);
				if (command === 'provider-pio' && args[0] === 'pkg') {
					throw new PlatformioProcessError("No module named 'platformio'", true, 1);
				}
				return { code: 0, stdout: 'success', stderr: '' };
			});
			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor,
				undefined,
				manager,
				() => true
			);

			const result = await uploader.upload({ code: 'void setup() {}', board: 'uno' });

			assert.strictEqual(result.success, true);
			assert.deepStrictEqual(commands, ['provider-pio:pkg', 'managed-pio:pkg', 'managed-pio:run']);
		});

		test('Gives first-time package downloads and ESP32 builds enough time (spec 074)', async () => {
			const manager = new CoreEnvironmentManager(coreProvider('provider'), coreProvider('managed'));
			const timeouts: Record<string, number | undefined> = {};
			(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(
				async (_command: string, args: string[], options: { timeout?: number }) => {
					timeouts[args[0]] = options.timeout;
					return { code: 0, stdout: 'success', stderr: '' };
				}
			);
			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor,
				undefined,
				manager,
				() => true
			);

			const result = await uploader.upload({ code: 'void setup() {}', board: 'esp32' });

			assert.strictEqual(result.success, true);
			assert.strictEqual(timeouts.pkg, 30 * 60 * 1000);
			assert.ok((timeouts.run ?? 0) >= 10 * 60 * 1000);
		});

		test('Reports package download and install progress without raw PlatformIO lines (spec 076)', async () => {
			const manager = new CoreEnvironmentManager(coreProvider('provider'), coreProvider('managed'));
			let downloaded = 0;
			const files: Record<string, number> = {};
			const fakeFs = {
				readdir: async (dir: string) => {
					const prefix = dir.endsWith(path.sep) ? dir : dir + path.sep;
					const names = Object.keys(files).filter(file => file.startsWith(prefix)).map(file => file.slice(prefix.length).split(path.sep)[0]);
					if (names.length === 0) {throw new Error('ENOENT');}
					return [...new Set(names)];
				},
				lstat: async (target: string) => ({
					size: files[target] ?? 0,
					isDirectory: () => !(target in files),
					isSymbolicLink: () => false,
				}),
			};
			const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
			(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(
				async (_command: string, args: string[], options: { env?: NodeJS.ProcessEnv }, onStdout?: (data: string) => void) => {
					if (args[0] === 'pkg') {
						const core = options.env?.PLATFORMIO_CORE_DIR ?? path.join(os.homedir(), '.platformio');
						onStdout?.('Resolving esp32 dependencies...\nTool Manager: Installing platformio/toolchain-xtensa-esp32 @ 8.4.0\nDownloading 0% 10%');
						downloaded = 1_000_000_000;
						files[path.join(core, '.cache', 'downloads', 'archive')] = downloaded;
						await wait(40);
						onStdout?.('Unpacking 0% 10% 20%\n');
						files[path.join(core, '.cache', 'tmp', 'pkg-installing-a', 'f')] = 900_000_000;
						await wait(40);
					}
					return { code: 0, stdout: 'success', stderr: '' };
				}
			);
			const uploader = new ArduinoUploader(
				testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager, mockStreamingExecutor,
				undefined, manager, () => true
			);
			uploader.progressFileSystem = fakeFs;
			uploader.packageProgressIntervalMs = 5;
			const progress: ArduinoUploadProgress[] = [];

			await uploader.upload({ code: 'void setup() {}', board: 'esp32' }, update => progress.push(update));

			const prepare = progress.filter(update => update.stage === 'checking_pio' && update.progress === 18);
			assert.ok(prepare.every(update => update.message === 'Preparing project packages...'), 'Raw PlatformIO lines stay out of the progress message');
			const packages = prepare.map(update => update.packages).filter(Boolean);
			assert.ok(packages.length >= 2, 'Package progress is reported');
			assert.strictEqual(packages[0]?.phase, 'download');
			const percents = packages.map(item => item?.percent).filter((value): value is number => typeof value === 'number');
			assert.ok(percents.length > 0, 'Measured bytes become a percent');
			assert.deepStrictEqual(percents, [...percents].sort((a, b) => a - b), 'Percent never goes backwards');
			assert.ok(percents.every(value => value < 95), 'Percent stays below the cap; the cap becomes the finishing phase');
			assert.ok(downloaded > 0);
			await new Promise(resolve => setTimeout(resolve, 30));
			const lastPackages = progress.map((update, index) => (update.packages ? index : -1)).reduce((a, b) => Math.max(a, b), -1);
			const firstCompile = progress.findIndex(update => update.stage === 'compiling');
			assert.ok(firstCompile < 0 || lastPackages < firstCompile, 'No package progress after the compile stage starts');
		});

		test('Never retries another Core after the upload command has spawned', async () => {
			const manager = new CoreEnvironmentManager(coreProvider('provider'), coreProvider('managed'));
			const commands: string[] = [];
			(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (command: string, args: string[]) => {
				commands.push(`${command}:${args[0]}`);
				if (args[0] === 'run') {
					throw new PlatformioProcessError('serial upload failed', true, 1, '', 'Could not open port COM7');
				}
				return { code: 0, stdout: 'success', stderr: '' };
			});
			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor,
				undefined,
				manager,
				() => true
			);

			const result = await uploader.upload({ code: 'void setup() {}', board: 'uno' });

			assert.strictEqual(result.success, false);
			assert.deepStrictEqual(commands, ['provider-pio:pkg', 'provider-pio:run']);
		});

		test('redacts the managed runtime root from upload results and progress errors', async () => {
			const unavailableProvider: CoreEnvironmentProvider = { id: 'provider', resolve: async () => null };
			const manager = new CoreEnvironmentManager(unavailableProvider, coreProvider('managed'));
			(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (_command: string, args: string[]) => {
				if (args[0] === 'pkg') {return { code: 0, stdout: '', stderr: '' };}
				throw new Error('spawn /private/managed core/bin/pio ENOENT');
			});
			const progress: ArduinoUploadProgress[] = [];
			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor,
				undefined,
				manager,
				() => true
			);

			const result = await uploader.upload(
				{ code: 'void setup() {}', board: 'uno' },
				update => progress.push(update)
			);

			assert.strictEqual(result.success, false);
			assert.ok(JSON.stringify(result).includes('<managed-runtime>'));
			assert.ok(!JSON.stringify(result).includes('/private/managed core'));
			assert.ok(!JSON.stringify(progress).includes('/private/managed core'));
		});

		suite('Unchanged re-upload (spec 077)', () => {
			let root: string;
			let workspace: string;
			let coreDir: string;
			let commands: string[][];
			let realFileSystem: FileSystemInterface;
			let failNobuildBeforeUpload: boolean;
			let boardMac: string;
			let defaultSpawn: (command: string, args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;

			const ini = '[env:esp32dev]\nplatform = platformio/espressif32@7.0.1\nboard = esp32dev\nframework = arduino\n';
			const flashOutput = () => `Auto-detected: COM35\nUploading .pio/build/esp32dev/firmware.bin\nesptool.py v4.5.1\nSerial port COM35\nMAC: ${boardMac}\nWriting at 0x00010000... (100 %)`;

			setup(() => {
				root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-reupload-'));
				workspace = path.join(root, 'project');
				coreDir = path.join(root, 'core');
				fs.mkdirSync(workspace, { recursive: true });
				fs.writeFileSync(path.join(workspace, 'platformio.ini'), ini);
				commands = [];
				failNobuildBeforeUpload = false;
				boardMac = '24:6f:28:aa:bb:01';
				realFileSystem = {
					existsSync: target => fs.existsSync(target),
					writeFileSync: sandbox.spy((target: string, data: string) => fs.writeFileSync(target, data)),
					mkdirSync: (target, options) => { fs.mkdirSync(target, options); },
					readFileSync: (target, encoding) => fs.readFileSync(target, encoding),
				};
				defaultSpawn = async (_command: string, args: string[]) => {
					commands.push(args);
					if (args[0] === 'pkg') {
						fs.mkdirSync(path.join(coreDir, 'platforms', 'espressif32'), { recursive: true });
						return { code: 0, stdout: '', stderr: '' };
					}
					if (args.includes('nobuild')) {
						if (failNobuildBeforeUpload) {
							return { code: 1, stdout: '', stderr: 'Error: firmware.bin not found' };
						}
						return { code: 0, stdout: `Configuring upload protocol...\n${flashOutput()}`, stderr: '' };
					}
					const build = path.join(workspace, '.pio', 'build', 'esp32dev');
					fs.mkdirSync(build, { recursive: true });
					fs.writeFileSync(path.join(build, 'firmware.bin'), `firmware ${commands.length}`);
					return { code: 0, stdout: `Linking .pio/build/esp32dev/firmware.elf\nConfiguring upload protocol...\n${flashOutput()}`, stderr: '' };
				};
				(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(defaultSpawn);
			});

			teardown(() => {
				fs.rmSync(root, { recursive: true, force: true });
			});

			function createUploader(): ArduinoUploader {
				const managed: CoreEnvironment = {
					...coreEnvironment('managed'),
					invocation: { command: 'managed-pio', prefixArgs: [], env: { PLATFORMIO_CORE_DIR: coreDir }, source: 'managed' },
				};
				const manager = new CoreEnvironmentManager(
					{ id: 'provider', resolve: async () => null },
					{ id: 'managed', resolve: async () => managed }
				);
				return new ArduinoUploader(
					workspace, mockExecutor, realFileSystem, mockSettingsManager, mockStreamingExecutor, undefined, manager, () => true
				);
			}

			const kinds = () => commands.map(args => (args[0] === 'pkg' ? 'pkg' : args.includes('nobuild') ? 'nobuild-upload' : 'build-upload'));

			test('skips package preparation and the build when nothing changed', async () => {
				const code = 'void setup() {}\nvoid loop() {}\n';
				const first = await createUploader().upload({ code, board: 'esp32' });
				assert.strictEqual(first.success, true);
				assert.deepStrictEqual(kinds(), ['pkg', 'build-upload']);

				commands = [];
				const progress: ArduinoUploadProgress[] = [];
				const second = await createUploader().upload({ code, board: 'esp32' }, p => progress.push(p));
				assert.strictEqual(second.success, true);
				assert.deepStrictEqual(kinds(), ['nobuild-upload']);
				assert.deepStrictEqual(commands[0].slice(0, 7), ['run', '--target', 'nobuild', '--target', 'upload', '--upload-port', 'COM35']);
				assert.ok(!progress.some(p => p.stage === 'compiling'), 'no compile stage when reusing the build');
				assert.strictEqual((realFileSystem.writeFileSync as sinon.SinonSpy).callCount, 1, 'main.cpp written only once');
			});

			test('does not record a build when src/ changes while it compiles (spec 078)', async () => {
				const code = 'void setup() {}\nvoid loop() {}\n';
				const mainCpp = path.join(workspace, 'src', 'main.cpp');
				// Someone edits main.cpp outside the Blockly editor while PlatformIO builds.
				(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (command: string, args: string[]) => {
					if (args[0] === 'run' && !args.includes('nobuild')) {
						fs.writeFileSync(mainCpp, 'void setup() { delay(5); }\nvoid loop() {}\n');
					}
					return defaultSpawn(command, args);
				});
				await createUploader().upload({ code, board: 'esp32' });
				(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(defaultSpawn);

				commands = [];
				const result = await createUploader().upload({ code, board: 'esp32' });
				assert.strictEqual(result.success, true);
				assert.deepStrictEqual(kinds(), ['build-upload'], 'the firmware built from the edited file is not reused');
			});

			test('rebuilds after the code changes, without re-preparing packages', async () => {
				await createUploader().upload({ code: 'void setup() {}\nvoid loop() {}\n', board: 'esp32' });
				commands = [];
				const result = await createUploader().upload({ code: 'void setup() { delay(1); }\nvoid loop() {}\n', board: 'esp32' });
				assert.strictEqual(result.success, true);
				assert.deepStrictEqual(kinds(), ['build-upload']);
			});

			test('prepares packages again when platformio.ini changes', async () => {
				const code = 'void setup() {}\nvoid loop() {}\n';
				await createUploader().upload({ code, board: 'esp32' });
				fs.appendFileSync(path.join(workspace, 'platformio.ini'), 'monitor_speed = 115200\n');
				commands = [];
				await createUploader().upload({ code, board: 'esp32' });
				assert.deepStrictEqual(kinds(), ['pkg', 'build-upload']);
			});

			test('falls back to a full build when reusing the firmware fails before flashing', async () => {
				const code = 'void setup() {}\nvoid loop() {}\n';
				await createUploader().upload({ code, board: 'esp32' });
				commands = [];
				failNobuildBeforeUpload = true;
				const result = await createUploader().upload({ code, board: 'esp32' });
				assert.strictEqual(result.success, true);
				assert.deepStrictEqual(kinds(), ['nobuild-upload', 'build-upload']);
			});

			test('flashes everything right away when the same port has another ESP32', async () => {
				const code = 'void setup() {}\nvoid loop() {}\n';
				await createUploader().upload({ code, board: 'esp32' });
				boardMac = '24:6f:28:aa:bb:02';
				commands = [];
				const swapped = await createUploader().upload({ code, board: 'esp32' });
				assert.strictEqual(swapped.success, true);
				assert.deepStrictEqual(kinds(), ['nobuild-upload', 'build-upload']);
				commands = [];
				await createUploader().upload({ code, board: 'esp32' });
				assert.deepStrictEqual(kinds(), ['nobuild-upload'], 'the new board is remembered');
			});

			test('goes back to automatic port detection when the remembered ESP32 port fails', async () => {
				const code = 'void setup() {}\nvoid loop() {}\n';
				await createUploader().upload({ code, board: 'esp32' });
				commands = [];
				(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (command: string, args: string[]) => {
					if (args.includes('nobuild')) {
						commands.push(args);
						return { code: 1, stdout: 'Uploading .pio/build/esp32dev/firmware.bin\nSerial port COM35', stderr: 'could not open port COM35' };
					}
					return defaultSpawn(command, args);
				});
				const result = await createUploader().upload({ code, board: 'esp32' });
				assert.strictEqual(result.success, true);
				assert.deepStrictEqual(kinds(), ['nobuild-upload', 'build-upload']);
				assert.ok(!commands[1].includes('--upload-port'), 'full upload detects the port again');
			});

			test('never skips the ESP32 build without a chip MAC from the last full upload', async () => {
				const code = 'void setup() {}\nvoid loop() {}\n';
				(mockStreamingExecutor.spawn as sinon.SinonStub).onCall(1).callsFake(async (_command: string, args: string[]) => {
					commands.push(args);
					const build = path.join(workspace, '.pio', 'build', 'esp32dev');
					fs.mkdirSync(build, { recursive: true });
					fs.writeFileSync(path.join(build, 'firmware.bin'), 'firmware');
					return { code: 0, stdout: 'Configuring upload protocol...\nUploading .pio/build/esp32dev/firmware.bin', stderr: '' };
				});
				await createUploader().upload({ code, board: 'esp32' });
				commands = [];
				await createUploader().upload({ code, board: 'esp32' });
				assert.deepStrictEqual(kinds(), ['build-upload']);
			});

			test('reuses an AVR build on any port, since its upload writes the whole program', async () => {
				fs.writeFileSync(path.join(workspace, 'platformio.ini'), '[env:uno]\nplatform = platformio/atmelavr@5.3.0\nboard = uno\nframework = arduino\n');
				(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (_command: string, args: string[]) => {
					commands.push(args);
					if (args[0] === 'pkg') {
						fs.mkdirSync(path.join(coreDir, 'platforms', 'atmelavr'), { recursive: true });
						return { code: 0, stdout: '', stderr: '' };
					}
					if (!args.includes('nobuild')) {
						const build = path.join(workspace, '.pio', 'build', 'uno');
						fs.mkdirSync(build, { recursive: true });
						fs.writeFileSync(path.join(build, 'firmware.hex'), ':00000001FF');
					}
					return { code: 0, stdout: 'Configuring upload protocol...\nLooking for upload port...\nAuto-detected: /dev/ttyACM0', stderr: '' };
				});
				const code = 'void setup() {}\nvoid loop() {}\n';
				await createUploader().upload({ code, board: 'uno' });
				commands = [];
				await createUploader().upload({ code, board: 'uno' });
				assert.deepStrictEqual(kinds(), ['nobuild-upload']);
				assert.ok(!commands[0].includes('--upload-port'), 'AVR keeps automatic port detection');
			});

			test('keeps the build record when flashing fails, so the retry skips the build', async () => {
				fs.writeFileSync(path.join(workspace, 'platformio.ini'), '[env:uno]\nplatform = atmelavr\nboard = uno\nframework = arduino\n');
				fs.mkdirSync(path.join(coreDir, 'platforms', 'atmelavr'), { recursive: true });
				const code = 'void setup() {}\nvoid loop() {}\n';
				(mockStreamingExecutor.spawn as sinon.SinonStub).onCall(1).callsFake(async () => {
					const build = path.join(workspace, '.pio', 'build', 'uno');
					fs.mkdirSync(build, { recursive: true });
					fs.writeFileSync(path.join(build, 'firmware.hex'), ':00000001FF');
					commands.push(['run', '--target', 'upload']);
					return { code: 1, stdout: 'Looking for upload port...', stderr: 'Error: Please specify `upload_port`' };
				});
				const failed = await createUploader().upload({ code, board: 'uno' });
				assert.strictEqual(failed.success, false);
				commands = [];
				(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (_command: string, args: string[]) => {
					commands.push(args);
					return { code: 0, stdout: 'Configuring upload protocol...\nLooking for upload port...', stderr: '' };
				});
				const retry = await createUploader().upload({ code, board: 'uno' });
				assert.strictEqual(retry.success, true);
				assert.deepStrictEqual(kinds(), ['nobuild-upload']);
			});
		});

		test('Should complete upload flow with device (upload mode)', async () => {
			const request: ArduinoUploadRequest = {
				code: '#include <Arduino.h>\nvoid setup() {}\nvoid loop() {}',
				board: 'esp32',
				lib_deps: ['ESP32Servo@^3.0.6'],
			};

			const progressUpdates: ArduinoUploadProgress[] = [];
			const onProgress = (progress: ArduinoUploadProgress) => {
				progressUpdates.push(progress);
			};

			// Setup mocks
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			// Mock spawn for compile and upload (single command with --target upload)
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({ code: 0, stdout: 'success', stderr: '' });

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request, onProgress);

			assert.strictEqual(result.success, true, 'Should succeed');
			assert.strictEqual(result.mode, 'upload', 'Should be upload mode');
			assert.strictEqual(result.port, 'auto', 'Should use auto port detection');
			assert.ok(
				progressUpdates.some(p => p.stage === 'completed'),
				'Should have completed stage'
			);
		});

		test('Should fail on upload error when no device connected', async () => {
			const request: ArduinoUploadRequest = {
				code: '#include <Arduino.h>\nvoid setup() {}\nvoid loop() {}',
				board: 'uno',
			};

			const progressUpdates: ArduinoUploadProgress[] = [];
			const onProgress = (progress: ArduinoUploadProgress) => {
				progressUpdates.push(progress);
			};

			// Setup mocks
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			// Mock spawn - compile succeeds but upload fails (no device)
			// stdout shows we reached upload phase, stderr has upload error
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({
				code: 1,
				stdout: 'Compiling...\nLinking...\nBuilding .pio/build/uno/firmware.hex\nUploading .pio/build/uno/firmware.hex',
				stderr: 'could not open port COM3: No such file or directory',
			});

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request, onProgress);

			// 編譯成功但上傳失敗 = 硬體連接問題
			assert.strictEqual(result.success, false, 'Should fail');
			assert.strictEqual(result.error?.stage, 'uploading', 'Should fail at uploading stage (hardware issue)');
		});

		test('Should report path-too-long when a Windows package path exceeds MAX_PATH (spec 074)', async () => {
			const request: ArduinoUploadRequest = {
				code: '#include <Arduino.h>\nvoid setup() {}\nvoid loop() {}',
				board: 'esp32',
			};
			const deepHeader = `C:\\Users\\ray\\AppData\\Roaming\\Code\\User\\globalStorage\\singular-ray.singular-blockly\\runtime-v1\\versions\\${'a'.repeat(36)}\\core\\packages\\framework-arduinoespressif32\\tools\\sdk\\esp32\\include\\libsodium\\libsodium\\src\\libsodium\\include\\sodium\\crypto_box_curve25519xchacha20poly1305.h`;
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({
				code: 1,
				stdout: 'Compiling .pio/build/esp32/src/main.cpp.o',
				stderr: `fatal error: ${deepHeader}: No such file or directory`,
			});

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.success, false);
			assert.strictEqual(result.error?.stage, 'compiling');
			assert.strictEqual(result.error?.errorCode, 'path-too-long');
			// 沒有走 Singular Core：通知不能叫使用者去改 Singular Core 資料夾設定
			assert.strictEqual(result.error?.coreSource, 'provider');
		});

		test('Should mark a Singular Core path-too-long build as managed', async () => {
			const managed: CoreEnvironment = {
				...coreEnvironment('managed'),
				invocation: { command: 'managed-pio', prefixArgs: [], env: {}, source: 'managed' },
			};
			const manager = new CoreEnvironmentManager(
				{ id: 'provider', resolve: async () => null },
				{ id: 'managed', resolve: async () => managed }
			);
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockStreamingExecutor.spawn as sinon.SinonStub).callsFake(async (_command: string, args: string[]) => (
				args[0] === 'pkg'
					? { code: 0, stdout: '', stderr: '' }
					: { code: 1, stdout: 'Compiling .pio/build/esp32/src/main.cpp.o', stderr: 'The filename or extension is too long.' }
			));
			const uploader = new ArduinoUploader(
				testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager, mockStreamingExecutor, undefined, manager, () => true
			);
			const result = await uploader.upload({ code: 'void setup() {}\nvoid loop() {}\n', board: 'esp32' });
			assert.strictEqual(result.error?.errorCode, 'path-too-long');
			assert.strictEqual(result.error?.coreSource, 'managed');
		});

		test('Should keep an ordinary missing include as a compile error', async () => {
			const request: ArduinoUploadRequest = { code: 'void setup() {}', board: 'uno' };
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({
				code: 1,
				stdout: 'Compiling .pio/build/uno/src/main.cpp.o',
				stderr: 'src/main.cpp:1:10: fatal error: Servo.h: No such file or directory',
			});

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.error?.stage, 'compiling');
			assert.strictEqual(result.error?.errorCode, undefined);
		});

		test('Should fail when PlatformIO is not installed', async () => {
			const request: ArduinoUploadRequest = {
				code: 'void setup() {}',
				board: 'uno',
			};

			// PlatformIO not installed
			(mockFileSystem.existsSync as sinon.SinonStub).returns(false);

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor,
				() => false
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.success, false, 'Should fail');
			assert.strictEqual(result.error?.stage, 'checking_pio', 'Should fail at checking_pio stage');
			assert.ok(result.error?.details?.includes('Open the Blockly editor'));
		});

		test('Should report initialization when a provider exists without Core', async () => {
			const request: ArduinoUploadRequest = {
				code: 'void setup() {}',
				board: 'uno',
			};
			(mockFileSystem.existsSync as sinon.SinonStub).returns(false);

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor,
				() => true
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.success, false);
			assert.ok(result.error?.details?.includes('Core is not ready yet'));
			assert.ok(!result.error?.details?.includes('Open the Blockly editor'));
		});

		test('Should fail on compilation error', async () => {
			const request: ArduinoUploadRequest = {
				code: 'invalid code',
				board: 'uno',
			};

			// Setup mocks
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			// Mock spawn for compile failure
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({
				code: 1,
				stdout: '',
				stderr: 'error: expected declaration',
			});

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.success, false, 'Should fail');
			assert.strictEqual(result.error?.stage, 'compiling', 'Should fail at compiling stage');
		});

		test('Should classify no-device upload error correctly', async () => {
			const request: ArduinoUploadRequest = {
				code: 'void setup() {}',
				board: 'uno',
			};

			// Setup mocks
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			// Compile succeeds, upload fails because no board
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({
				code: 1,
				stdout: 'Compiling...\nLinking...\nBuilding .pio/build/uno/firmware.hex\nLooking for upload port...',
				stderr: 'Error: Please specify upload_port',
			});

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.success, false, 'Should fail');
			assert.strictEqual(result.error?.stage, 'uploading', 'Should fail at uploading stage');
			assert.strictEqual(result.error?.message, 'No device detected', 'Should classify as no device');
		});

		test('Should fail on upload error', async () => {
			const request: ArduinoUploadRequest = {
				code: 'void setup() {}',
				board: 'esp32',
			};

			// Setup mocks
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			// Mock spawn - compile+upload in single call, fails during upload phase
			// Simulate output that shows compile success but upload failure
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({
				code: 1,
				stdout: 'Compiling...\nLinking...\nBuilding .pio/build/esp32/firmware.bin\nUploading .pio/build/esp32/firmware.bin',
				stderr: 'could not open port COM3',
			});

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.success, false, 'Should fail');
			assert.strictEqual(result.error?.stage, 'uploading', 'Should fail at uploading stage');
		});
	});

	suite('classifyUploadError() (US3)', () => {
		let uploader: ArduinoUploader;

		setup(() => {
			uploader = new ArduinoUploader(testWorkspacePath, mockExecutor, mockFileSystem, mockSettingsManager);
		});

		test('T016: Should classify port busy errors', () => {
			assert.strictEqual(uploader.classifyUploadError('could not open port COM3'), 'Port is busy');
			assert.strictEqual(uploader.classifyUploadError('Error: access denied on port'), 'Port is busy');
			assert.strictEqual(uploader.classifyUploadError('device or resource busy'), 'Port is busy');
		});

		test('T016: Should classify device disconnected errors', () => {
			assert.strictEqual(uploader.classifyUploadError('device disconnected during transfer'), 'Device disconnected');
		});

		test('T016: Should classify timeout errors', () => {
			assert.strictEqual(uploader.classifyUploadError('connection timed out waiting for response'), 'Upload timed out');
		});

		test('T016: Should classify connection failed errors', () => {
			assert.strictEqual(uploader.classifyUploadError('failed to connect to ESP32'), 'Connection failed');
			assert.strictEqual(uploader.classifyUploadError('A fatal error occurred: Could not chip sync'), 'Connection failed');
		});

		test('Should classify no device detected errors', () => {
			assert.strictEqual(uploader.classifyUploadError('Error: Please specify upload_port'), 'No device detected');
			assert.strictEqual(uploader.classifyUploadError('no serial port found'), 'No device detected');
			assert.strictEqual(uploader.classifyUploadError('Looking for upload port...'), 'No device detected');
		});

		test('T017: Should return Upload failed for unrecognized errors', () => {
			assert.strictEqual(uploader.classifyUploadError('some unknown error occurred'), 'Upload failed');
			assert.strictEqual(uploader.classifyUploadError(''), 'Upload failed');
		});
	});

	suite('Error Details Truncation (US5)', () => {
		test('T023: Should truncate error.details to 200 characters', async () => {
			const request: ArduinoUploadRequest = {
				code: 'invalid code',
				board: 'uno',
			};

			// Setup mocks
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			// Very long error in stderr
			const longError = 'error: ' + 'a'.repeat(500);
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({
				code: 1,
				stdout: '',
				stderr: longError,
			});

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.success, false, 'Should fail');
			assert.ok(result.error?.details, 'Should have details');
			assert.ok((result.error?.details?.length || 0) <= 200, `Details should be ≤200 chars, got ${result.error?.details?.length}`);
		});

		test('T024: Should have details from PlatformIO when upload fails', async () => {
			const request: ArduinoUploadRequest = {
				code: '#include <Arduino.h>\nvoid setup() {}\nvoid loop() {}',
				board: 'uno',
			};

			// Setup mocks
			(mockFileSystem.existsSync as sinon.SinonStub).returns(true);
			(mockExecutor.exec as sinon.SinonStub)
				.withArgs(sinon.match(/--version/))
				.resolves({ stdout: 'PlatformIO Core, version 6.1.11', stderr: '' });
			// Compile succeeds, upload fails with details
			(mockStreamingExecutor.spawn as sinon.SinonStub).resolves({
				code: 1,
				stdout: 'Compiling...\nLinking...\nBuilding .pio/build/uno/firmware.hex\nLooking for upload port...',
				stderr: 'Error: Please specify upload_port',
			});

			const uploader = new ArduinoUploader(
				testWorkspacePath,
				mockExecutor,
				mockFileSystem,
				mockSettingsManager,
				mockStreamingExecutor
			);
			const result = await uploader.upload(request);

			assert.strictEqual(result.success, false, 'Should fail');
			assert.strictEqual(result.error?.stage, 'uploading', 'Should fail at uploading stage');
			assert.ok(result.error?.details, 'Should have details from PlatformIO output');
			assert.ok((result.error?.details?.length || 0) <= 200, 'Details should be truncated to 200 chars');
		});
	});
});
