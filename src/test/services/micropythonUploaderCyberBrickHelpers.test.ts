import assert = require('assert');
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { suite, test } from 'mocha';
import {
	buildCyberBrickOtaAgentSource,
	CYBERBRICK_OTA_KEEP_ALIVE_MARKER,
	CYBERBRICK_OTA_RC_MAIN_BOOTSTRAP_START,
	CYBERBRICK_OTA_RC_MAIN_KEEP_ALIVE_END,
	CYBERBRICK_OTA_RC_MAIN_KEEP_ALIVE_START,
	stripCyberBrickRcMainOtaBootstrap,
	withCyberBrickRcMainOtaBootstrap,
} from '../../services/cyberbrickOtaAgentSource';
import { MicropythonUploader, CommandExecutor, CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT, parseCyberBrickOtaConfigCheck } from '../../services/micropythonUploader';
import { CYBERBRICK_OTA_AGENT_TARGET_VERSION, CYBERBRICK_OTA_REMOTE_PATH } from '../../types/cyberbrickUpload';

suite('MicropythonUploader CyberBrick helper commands', () => {
	function createUploader(executor: CommandExecutor): MicropythonUploader {
		const uploader = new MicropythonUploader('/workspace', executor);
		(uploader as unknown as { pythonPath: string }).pythonPath = '/mock/python';
		(uploader as unknown as { mpremotePath: string }).mpremotePath = '/mock/mpremote';
		return uploader;
	}

	function withPlatform<T>(platform: NodeJS.Platform, callback: () => T): T {
		const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
		Object.defineProperty(process, 'platform', { value: platform });
		try {
			return callback();
		} finally {
			if (originalPlatform) {
				Object.defineProperty(process, 'platform', originalPlatform);
			}
		}
	}

	async function withPlatformAsync<T>(platform: NodeJS.Platform, callback: () => Promise<T>): Promise<T> {
		const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
		Object.defineProperty(process, 'platform', { value: platform });
		try {
			return await callback();
		} finally {
			if (originalPlatform) {
				Object.defineProperty(process, 'platform', originalPlatform);
			}
		}
	}

	test('builds Windows fallback shell commands without corrupting backslash paths', () => {
		const uploader = createUploader({
			exec: async () => ({ stdout: '', stderr: '' }),
		});
		const buildWindowsMpremoteCommand = (uploader as unknown as { buildWindowsMpremoteCommand(executable: string, args: string[]): string }).buildWindowsMpremoteCommand.bind(uploader);
		const quoteShellArg = (uploader as unknown as { quoteShellArg(value: string): string }).quoteShellArg.bind(uploader);

		withPlatform('win32', () => {
			assert.strictEqual(
				buildWindowsMpremoteCommand(
					'C:\\Users\\Alice Test\\.platformio\\penv\\Scripts\\mpremote.exe',
					['connect', 'com3', 'resume', '+', 'run', 'C:\\Users\\Alice Test\\AppData\\Local\\Temp\\helper.py']
				),
				'"C:\\Users\\Alice Test\\.platformio\\penv\\Scripts\\mpremote.exe" connect "com3" resume + run "C:\\Users\\Alice Test\\AppData\\Local\\Temp\\helper.py"'
			);
			assert.throws(() => quoteShellArg('C:\\Temp\\a"b.py'), /unsupported characters/);
		});
	});

	test('uses Windows shell execution for mpremote helper commands', async () => {
		const commands: string[] = [];
		const execFileCalls: Array<{ file: string; args: string[] }> = [];
		const uploader = createUploader({
			exec: async command => {
				commands.push(command);
				return { stdout: 'OK\n', stderr: '' };
			},
			execFile: async (file, args) => {
				execFileCalls.push({ file, args });
				return { stdout: 'execFile\n', stderr: '' };
			},
		});
		const execMpremote = (uploader as unknown as { execMpremote(args: string[], timeoutMs?: number): Promise<{ stdout: string; stderr: string }> }).execMpremote.bind(uploader);

		await withPlatform('win32', () =>
			execMpremote(['connect', 'COM3', 'resume', '+', 'run', 'C:\\Users\\Alice Test\\AppData\\Local\\Temp\\helper.py'], 10000)
		);

		assert.strictEqual(execFileCalls.length, 0, 'Windows mpremote commands should avoid execFile for compatibility with resume + run parsing');
		assert.strictEqual(commands.length, 1);
		assert.ok(commands[0].includes('connect "COM3" resume + run'));
		assert.ok(commands[0].includes('"C:\\Users\\Alice Test\\AppData\\Local\\Temp\\helper.py"'));
	});

	test('uses Windows argv execution for mpremote fs cp commands', async () => {
		const commands: string[] = [];
		const execFileCalls: Array<{ file: string; args: string[] }> = [];
		const uploader = createUploader({
			exec: async command => {
				commands.push(command);
				return { stdout: 'shell\n', stderr: '' };
			},
			execFile: async (file, args) => {
				execFileCalls.push({ file, args });
				return { stdout: 'argv\n', stderr: '' };
			},
		});
		const execMpremote = (uploader as unknown as {
			execMpremote(args: string[], timeoutMs?: number, windowsExecution?: 'shell' | 'argv'): Promise<{ stdout: string; stderr: string }>;
		}).execMpremote.bind(uploader);
		const args = [
			'connect',
			'COM7',
			'resume',
			'+',
			'fs',
			'cp',
			'C:\\Users\\Alice Test\\AppData\\Local\\Temp\\blockly_upload.py',
			':/app/rc_main.py',
		];

		const result = await withPlatformAsync('win32', () => execMpremote(args, undefined, 'argv'));

		assert.strictEqual(result.stdout, 'argv\n');
		assert.strictEqual(commands.length, 0, 'Windows fs cp uploads should avoid shell parsing of local paths');
		assert.deepStrictEqual(execFileCalls, [{ file: '/mock/mpremote', args }]);
	});

	test('falls back when Windows short path output is malformed', () => {
		const uploader = createUploader({
			exec: async () => ({ stdout: '', stderr: '' }),
		});
		const getWindowsShortPath = (uploader as unknown as { getWindowsShortPath(filePath: string): string }).getWindowsShortPath.bind(uploader);
		const childProcess = require('child_process') as { execFileSync: (...args: unknown[]) => string };
		const originalExecFileSync = childProcess.execFileSync;
		const originalPath = 'C:\\Users\\Alice Test\\AppData\\Local\\Temp\\blockly_interrupt.py';

		childProcess.execFileSync = () => 'C:\\"C:\\Users\\ALICE~1\\AppData\\Local\\Temp\\blockly_interrupt.py\\""';
		try {
			withPlatform('win32', () => {
				assert.strictEqual(getWindowsShortPath(originalPath), originalPath);
			});
		} finally {
			childProcess.execFileSync = originalExecFileSync;
		}
	});

	test('lists CyberBrick USB ports via PlatformIO Python without depending on mpremote', async () => {
		let helperScript = '';
		const execFileCalls: Array<{ file: string; args: string[] }> = [];
		const uploader = createUploader({
			exec: async command => {
				throw new Error(`serial port probe should use execFile when available: ${command}`);
			},
			execFile: async (file, args) => {
				execFileCalls.push({ file, args });
				const scriptPath = args[0];
				assert.ok(scriptPath, 'serial port probe should run a temporary Python helper script');
				helperScript = fs.readFileSync(scriptPath, 'utf8');
				return {
					stdout: '{"ports":[{"path":"/dev/cu.usbmodem1201","vendorId":"303A","productId":"1001","manufacturer":"CyberBrick","description":"USB Serial","serialNumber":"ABC123"}]}\n',
					stderr: '',
				};
			},
		});

		const result = await uploader.listSerialPorts('cyberbrick');

		assert.strictEqual(result.autoDetected, '/dev/cu.usbmodem1201');
		assert.strictEqual(result.ports.length, 1);
		assert.strictEqual(result.ports[0].serialNumber, 'ABC123');
		assert.deepStrictEqual(execFileCalls.map(call => call.file), ['/mock/python']);
		assert.ok(helperScript.includes('from serial.tools import list_ports'));
		assert.ok(helperScript.includes("getattr(info, 'serial_number', None)"));
	});

	test('writes helper scripts into a private per-call temp directory and removes it afterwards', async () => {
		const seenPaths: string[] = [];
		const uploader = createUploader({
			exec: async () => ({ stdout: '', stderr: '' }),
			execFile: async (_file, args) => {
				const scriptPath = args[0];
				seenPaths.push(scriptPath);
				const dir = path.dirname(scriptPath);
				assert.notStrictEqual(dir, os.tmpdir(), 'helper scripts must not be written directly into the shared temp directory');
				assert.ok(path.basename(dir).startsWith('singular-blockly-'));
				if (process.platform !== 'win32') {
					assert.strictEqual(fs.statSync(dir).mode & 0o077, 0, 'temp directory must be private to the current user');
					assert.strictEqual(fs.statSync(scriptPath).mode & 0o077, 0, 'temp file must be private to the current user');
				}
				return { stdout: 'OK\n', stderr: '' };
			},
		});
		const interruptApi = uploader as unknown as { interruptDevice(port: string): Promise<void>; delay(ms: number): Promise<void> };
		interruptApi.delay = async () => undefined;

		await interruptApi.interruptDevice('/dev/ttyACM0');
		await interruptApi.interruptDevice('/dev/ttyACM0');

		assert.strictEqual(seenPaths.length, 2);
		assert.notStrictEqual(path.dirname(seenPaths[0]), path.dirname(seenPaths[1]), 'each call should get its own directory');
		for (const scriptPath of seenPaths) {
			assert.strictEqual(fs.existsSync(path.dirname(scriptPath)), false, 'temp directory should be removed after use');
		}
	});

	test('runs Windows pyserial interrupt helper through execFile argv', async () => {
		const commands: string[] = [];
		const execFileCalls: Array<{ file: string; args: string[] }> = [];
		const uploader = createUploader({
			exec: async command => {
				commands.push(command);
				return { stdout: '', stderr: '' };
			},
			execFile: async (file, args) => {
				execFileCalls.push({ file, args });
				const scriptPath = args[0];
				assert.ok(scriptPath.endsWith('blockly_interrupt.py'), 'interrupt helper should pass the script path as argv');
				assert.strictEqual(scriptPath.includes('"'), false);
				assert.strictEqual(scriptPath.includes('C:\\"'), false);
				const script = fs.readFileSync(scriptPath, 'utf8');
				assert.ok(script.includes('serial.Serial("COM48", 115200, timeout=2)'));
				return { stdout: 'OK\n', stderr: '' };
			},
		});
		const interruptApi = uploader as unknown as { interruptDevice(port: string): Promise<void>; delay(ms: number): Promise<void> };
		interruptApi.delay = async () => undefined;

		await withPlatform('win32', () => interruptApi.interruptDevice('com48'));

		assert.strictEqual(commands.length, 0, 'pyserial interrupt should not use shell commands when execFile is available');
		assert.deepStrictEqual(execFileCalls.map(call => call.file), ['/mock/python']);
	});

	test('interrupts the running program and runs temporary helper scripts with mpremote resume + run', async () => {
		const commands: string[] = [];
		const uploader = createUploader({
			exec: async command => {
				commands.push(command);
				if (command.includes('blockly_interrupt.py')) {
					const scriptPath = command.match(/["']([^"']*blockly_interrupt\.py)["']/)?.[1];
					assert.ok(scriptPath, 'interrupt command should include the temporary script path');
					const script = fs.readFileSync(scriptPath, 'utf8');
					assert.ok(script.includes('try:\n    s = serial.Serial("/dev/cu.usbmodem1201", 115200, timeout=2)'));
					assert.strictEqual(script.includes('\t'), false, 'interrupt script should use spaces only');
					return { stdout: 'OK\n', stderr: '' };
				}
				return { stdout: '{"networks":[{"ssid":"Classroom","rssi":-42}]}\n', stderr: '' };
			},
		});

		const networks = await withPlatformAsync('darwin', () =>
			uploader.scanCyberBrickWifi('/dev/cu.usbmodem1201')
		);

		assert.strictEqual(networks[0].ssid, 'Classroom');
		assert.strictEqual(commands.length, 2);
		assert.ok(commands[1].includes('cyberbrick_exec_'), 'Wi-Fi scan should run through a temporary helper script');
		assert.ok(commands[0].includes('blockly_interrupt.py'));
		assert.ok(commands[1].includes("'connect' '/dev/cu.usbmodem1201' 'resume' '+' 'run' "));
		assert.strictEqual(commands[1].includes(' exec '), false);
	});

	test('scans Wi-Fi without fighting the background OTA agent on boards already on Wi-Fi', async () => {
		let helperScript = '';
		const uploader = createUploader({
			exec: async command => {
				if (command.includes('blockly_interrupt.py')) {
					return { stdout: 'OK\n', stderr: '' };
				}
				const scriptPath = command.match(/'([^']*cyberbrick_exec_[^']*\.py)'/)?.[1] || command.match(/"([^"]*cyberbrick_exec_[^"]*\.py)"/)?.[1];
				assert.ok(scriptPath, 'scan command should run a temporary helper script');
				helperScript = fs.readFileSync(scriptPath, 'utf8');
				return { stdout: '{"networks":[{"ssid":"Classroom","rssi":-42}]}\n', stderr: '' };
			},
		});

		await uploader.scanCyberBrickWifi('/dev/cu.usbmodem1201');

		assert.strictEqual(helperScript.includes('\t'), false, 'scan helper script should use spaces only');
		assert.ok(helperScript.includes('time.sleep(1.5)'), 'scan helper should wait before wlan.scan() (Windows USB-Serial compatibility)');
		assert.ok(helperScript.indexOf("agent.C = lambda: ''") < helperScript.indexOf('wlan.scan()'), 'pause the agent reconnect before scanning');
		assert.ok(helperScript.indexOf('agent.C = reconnect') > helperScript.indexOf('finally:'), 'always restore the agent reconnect');

		// 用 CPython 加上假的 network／agent 模組實際跑一次掃描腳本（MicroPython 語法是 Python 子集）
		const python = ['python3', 'python'].find(cmd => spawnSync(cmd, ['--version']).status === 0);
		if (!python) {
			return;
		}
		const harness = (scenario: string) => `
import sys, types, json
calls = []
class WLAN:
    def __init__(self, _): pass
    def isconnected(self): return SCENARIO == 'connected'
    def active(self, value=None):
        if value is not None: calls.append('active:' + str(value))
        return True
    def disconnect(self): calls.append('disconnect')
    def scan(self):
        calls.append('scan')
        if SCENARIO == 'reconnecting' and calls.count('scan') == 1:
            raise OSError('Wi-Fi Internal State Error')
        return [(b'Classroom', b'', 6, -42, 3, False)]
network = types.ModuleType('network'); network.STA_IF = 0; network.WLAN = WLAN
sys.modules['network'] = network
time_mod = types.ModuleType('time'); time_mod.sleep = lambda s: None
sys.modules['time'] = time_mod
SCENARIO = ${JSON.stringify(scenario)}
if SCENARIO != 'fresh':
    agent = types.ModuleType('cyberbrick_ota_agent')
    def C(): return 'reconnected'
    agent.C = C
    sys.modules['cyberbrick_ota_agent'] = agent
exec(compile(open(sys.argv[1], encoding='utf-8').read(), 'helper', 'exec'), {'__name__': '__main__'})
restored = SCENARIO == 'fresh' or sys.modules['cyberbrick_ota_agent'].C() == 'reconnected'
print('CALLS ' + json.dumps({'calls': calls, 'restored': restored}))
`;
		const scriptFile = path.join(os.tmpdir(), `sb-scan-helper-${process.pid}.py`);
		const harnessFile = path.join(os.tmpdir(), `sb-scan-harness-${process.pid}.py`);
		fs.writeFileSync(scriptFile, helperScript);
		try {
			const run = (scenario: string) => {
				fs.writeFileSync(harnessFile, harness(scenario));
				const result = spawnSync(python, [harnessFile, scriptFile], { encoding: 'utf8' });
				const lines = (result.stdout || '').trim().split(/\r?\n/);
				assert.ok(lines.some(line => line.startsWith('{')), `${scenario} run printed no result: ${result.stderr || result.error}`);
				return {
					output: JSON.parse(lines.find(line => line.startsWith('{')) || '{}'),
					trace: JSON.parse((lines.find(line => line.startsWith('CALLS ')) || 'CALLS {}').slice(6)),
				};
			};
			const connected = run('connected');
			assert.deepStrictEqual(connected.output.networks.map((n: { ssid: string }) => n.ssid), ['Classroom']);
			assert.ok(!connected.trace.calls.includes('active:False'), 'a board on Wi-Fi keeps its interface up while scanning');
			assert.ok(connected.trace.restored, 'agent reconnect is restored');

			const reconnecting = run('reconnecting');
			assert.deepStrictEqual(reconnecting.output.networks.map((n: { ssid: string }) => n.ssid), ['Classroom'], 'retries after a busy-radio error');
			assert.ok(reconnecting.trace.calls.includes('disconnect'), 'stops a half-finished connect before retrying');

			const fresh = run('fresh');
			assert.deepStrictEqual(fresh.output.networks.map((n: { ssid: string }) => n.ssid), ['Classroom']);
			assert.ok(fresh.trace.calls.includes('active:False'), 'a fresh board still resets stale STA state first');
		} finally {
			fs.rmSync(scriptFile, { force: true });
			fs.rmSync(harnessFile, { force: true });
		}
	});

	test('surfaces mpremote stderr when helper execution fails', async () => {
		let commandIndex = 0;
		const uploader = createUploader({
			exec: async () => {
				commandIndex++;
				if (commandIndex === 1) {
					return { stdout: 'OK\n', stderr: '' };
				}
				return Promise.reject({
					error: new Error('Command failed'),
					stdout: '',
					stderr: 'Traceback (most recent call last): SyntaxError: invalid syntax',
				});
			},
		});

		await assert.rejects(
			() => uploader.scanCyberBrickWifi('/dev/cu.usbmodem1201'),
			/CyberBrick helper failed: Command failed \| stderr: .*SyntaxError/
		);
	});

	test('deploys OTA agent after interrupt using mpremote resume + fs cp', async () => {
		const commands: string[] = [];
		const uploader = createUploader({
			exec: async command => {
				commands.push(command);
				if (command.includes('blockly_interrupt.py')) {
					return { stdout: 'OK\n', stderr: '' };
				}
				return { stdout: '', stderr: '' };
			},
		});

		await withPlatformAsync('darwin', () =>
			uploader.deployCyberBrickOtaAgent('/dev/cu.usbmodem1201', 'print("agent")\n')
		);

		assert.strictEqual(commands.length, 2);
		assert.ok(commands[0].includes('blockly_interrupt.py'));
		assert.ok(commands[1].includes("'connect' '/dev/cu.usbmodem1201' 'resume' '+' 'fs' 'cp' "));
		assert.ok(commands[1].includes(':/cyberbrick_ota_agent.py'));
		assert.deepStrictEqual(commands[1].match(/:\/[^\s']+/g), [':/cyberbrick_ota_agent.py']);
	});

	test('builds OTA agent source without patch artifacts and with background startup', () => {
		const source = buildCyberBrickOtaAgentSource({ deviceId: 'cyberbrick-test', otaToken: 'token-test', otaPort: 8266 });

		assert.strictEqual(source.includes('\n+'), false, 'generated MicroPython source must not contain patch artifact lines');
		assert.ok(source.includes('def start_background(wait_for_wifi=True):'), 'OTA agent should expose background startup for USB provisioning');
		assert.ok(source.includes("import _thread"), 'OTA agent should start its HTTP server without blocking student code');
		assert.ok(source.includes("X=[0];Y=[0]"), 'OTA agent should track background startup state and avoid duplicate launches');
		assert.ok(source.includes("Z=lambda ip:{'started':True,'ipAddress':ip or I(),'mode':'thread'}"), 'OTA agent should centralize the background-start success payload to stay compact on low-memory devices');
		assert.ok(source.includes("if Y[0]:return Z(ip)"), 'OTA agent should avoid launching duplicate background servers');
		assert.ok(source.includes("z.listen(1);Y[0]=2"), 'OTA agent should mark the background HTTP thread as ready after binding the socket');
		assert.ok(source.includes("W=_cfg('WIFI_PASSWORD','')"), 'OTA agent should read device-side Wi-Fi credentials');
		assert.ok(source.includes(`R=${JSON.stringify(CYBERBRICK_OTA_REMOTE_PATH)}`), 'OTA agent must only write the CyberBrick app entrypoint');
		assert.strictEqual(source.includes('/boot.py'), false, 'OTA agent must not modify CyberBrick boot files');
		assert.ok(source.includes('def H(c):'), 'OTA agent should stream-read HTTP headers before binary upload');
		assert.ok(source.includes('def U(c,d,l):'), 'OTA agent should use streaming binary upload');
		assert.ok(source.includes('def F(c,l,n,p,e):'), 'OTA agent should share a streaming file writer for OTA uploads');
		assert.ok(source.includes("t=p+'.part';f=open(t,'wb')"), 'OTA agent must stream into a temporary file, never straight into the live file (spec 079)');
		assert.ok(source.includes('if m==n and s==e:'), 'OTA agent must replace the live file only after the whole body arrived with the expected hash (spec 079)');
		assert.ok(source.includes("'appSha256':G(R)"), 'OTA health must report the hash of the app file on the board (spec 079)');
		assert.strictEqual(source.includes('data += chunk'), false, 'OTA agent upgrade route must not buffer the whole agent in memory');
		assert.ok(source.includes("content-length"), 'OTA agent should honor Content-Length for streaming upload');
		assert.ok(
			source.includes("('HTTP/1.1 %s\\r\\nContent-Length:%d\\r\\n\\r\\n'%(n,len(p))).encode()+p"),
			'OTA agent should encode HTTP responses as bytes and compute Content-Length from byte length',
		);
		assert.ok(source.includes('def T(c,b):'), 'OTA agent should centralize socket response writes through a full-buffer send helper');
		assert.ok(source.includes('while o<len(b):'), 'OTA agent should retry socket.send until the whole response body is written');
		assert.ok(source.includes("if not n:raise OSError('short-send')"), 'OTA agent should fail loudly if the socket stops sending bytes mid-response');
		assert.ok(
			source.includes("while b'\\r\\n\\r\\n' not in r:"),
			'OTA agent should keep header parsing delimiters escaped in generated Python source',
		);
		assert.ok(source.includes('z.settimeout(5)'), 'OTA agent should wake up from accept() so it can notice a dropped Wi-Fi');
		assert.ok(source.includes('except OSError:\n\t\t\tif not I():C()'), 'OTA agent should reconnect to its remembered Wi-Fi after the connection drops instead of staying offline until reboot');
		assert.strictEqual(source.includes('uzlib'), false, 'OTA agent must not depend on uzlib because the target MicroPython build does not provide it');
		assert.ok(source.length < 4500, `OTA agent source should stay compact enough for low-memory devices (got ${source.length} bytes)`);
		const longSource = buildCyberBrickOtaAgentSource({
			deviceId: `cyberbrick-${'d'.repeat(48)}`,
			otaToken: 't'.repeat(96),
			otaPort: 8266,
		});
		assert.strictEqual(longSource.includes('uzlib'), false, 'OTA agent must not reintroduce uzlib for longer credentials either');
		assert.ok(longSource.length < 4500, `OTA agent source should stay compact even with longer credentials (got ${longSource.length} bytes)`);
		assert.ok(source.includes("if __name__ == '__main__':"), 'OTA agent should still support direct foreground execution for diagnostics');
	});

	test('wraps rc_main.py with a single OTA startup call without secrets', () => {
		const wrapped = withCyberBrickRcMainOtaBootstrap('print("hello")\n');
		const wrappedAgain = withCyberBrickRcMainOtaBootstrap(wrapped);

		assert.ok(wrapped.startsWith(CYBERBRICK_OTA_RC_MAIN_BOOTSTRAP_START));
		assert.ok(wrapped.includes('import cyberbrick_ota_agent as _singular_blockly_ota_agent'));
		assert.ok(wrapped.includes('_singular_blockly_ota_agent.start_background(False)'));
		assert.ok(wrapped.includes('def _singular_blockly_ota_yield(ms=1):'), 'bootstrap should provide a tiny yield helper for OTA thread fairness');
		assert.ok(wrapped.includes('for _singular_blockly_ota_wait_idx in range(50):'), 'bootstrap should wait briefly for the OTA background thread to bind before user code begins');
		assert.ok(wrapped.includes('getattr(_singular_blockly_ota_agent, "Y", [0])[0] > 1'), 'bootstrap should detect when the OTA background thread has reached the socket-listening state');
		assert.ok(wrapped.includes('_singular_blockly_ota_yield(10)'), 'bootstrap should poll for OTA thread readiness in short 10ms steps');
		assert.ok(wrapped.includes('_singular_blockly_ota_yield(500)'), 'bootstrap should retain a conservative fallback wait if the readiness probe itself fails');
		assert.ok(wrapped.includes('_singular_blockly_ota_yield(300)'), 'bootstrap should keep a short OTA-only head start after the background thread is ready');
		assert.ok(wrapped.includes('try:\n    print("hello")\n'));
		assert.ok(wrapped.includes('except Exception as _singular_blockly_ota_exc:'));
		assert.ok(wrapped.includes('_singular_blockly_ota_sys.print_exception(_singular_blockly_ota_exc)'));
		assert.strictEqual(wrappedAgain.split(CYBERBRICK_OTA_RC_MAIN_BOOTSTRAP_START).length - 1, 1);
		assert.strictEqual(wrapped.includes('WIFI_PASSWORD'), false);
		assert.strictEqual(wrapped.includes('OTA_TOKEN'), false);
	});

	test('keeps the OTA agent reachable after the student program finishes', () => {
		const wrapped = withCyberBrickRcMainOtaBootstrap('def main():\n    print("hello")\n');
		const keepAliveIndex = wrapped.indexOf(CYBERBRICK_OTA_RC_MAIN_KEEP_ALIVE_START);
		const userCodeIndex = wrapped.indexOf('print("hello")');

		assert.ok(keepAliveIndex > userCodeIndex, 'keep-alive must be defined after the student main() so it can wrap it');
		assert.ok(wrapped.trimEnd().endsWith(CYBERBRICK_OTA_RC_MAIN_KEEP_ALIVE_END));
		assert.ok(wrapped.includes('_singular_blockly_ota_user_main = globals().get("main")'), 'boot.py calls rc_main.main(), so the wrapper must replace main()');
		assert.ok(wrapped.includes('\ndef main():\n    if callable(_singular_blockly_ota_user_main):'));
		assert.ok(wrapped.includes('        except KeyboardInterrupt:\n            raise'), 'Ctrl+C must still stop the program for USB tools');
		assert.ok(wrapped.includes('_singular_blockly_ota_main_sys.print_exception(_singular_blockly_ota_main_exc)'), 'runtime errors are printed before idling');
		assert.ok(wrapped.includes('    while True:\n        _singular_blockly_ota_idle_time.sleep_ms(200)'), 'idle loop must sleep so the OTA thread gets CPU time');
		assert.ok(wrapped.includes(CYBERBRICK_OTA_KEEP_ALIVE_MARKER));

		const wrappedAgain = withCyberBrickRcMainOtaBootstrap(wrapped);
		assert.strictEqual(wrappedAgain.split(CYBERBRICK_OTA_RC_MAIN_KEEP_ALIVE_START).length - 1, 1, 're-wrapping must not stack keep-alive blocks');
		assert.strictEqual(stripCyberBrickRcMainOtaBootstrap(wrapped).includes(CYBERBRICK_OTA_RC_MAIN_KEEP_ALIVE_START), false);
	});

	test('configures Wi-Fi and starts OTA agent in the same USB setup run', async () => {
		const commands: string[] = [];
		let helperScript = '';
		const uploader = createUploader({
			exec: async command => {
				commands.push(command);
				if (command.includes('blockly_interrupt.py')) {
					return { stdout: 'OK\n', stderr: '' };
				}
				const scriptPath = command.match(/'([^']*cyberbrick_exec_[^']*\.py)'/)?.[1] || command.match(/"([^"]*cyberbrick_exec_[^"]*\.py)"/)?.[1];
				assert.ok(scriptPath, 'configure command should run a temporary helper script');
				helperScript = fs.readFileSync(scriptPath, 'utf8');
				return { stdout: '{"ipAddress":"192.168.1.50","agentVersion":"1.0.0","agentStarted":true,"agentMode":"thread","agentError":"","rcMainPatched":true,"rcMainError":""}\n', stderr: '' };
			},
		});

		const result = await uploader.configureCyberBrickOtaAgent('/dev/cu.usbmodem1201', {
			deviceId: 'cyberbrick-test',
			ssid: 'Classroom',
			wifiPassword: 'secret-wifi-password',
			otaToken: 'token-test',
			pairingSecret: 'pairing-test',
			otaPort: 8266,
		});

		assert.strictEqual(result.agentStarted, true);
		assert.strictEqual(result.agentMode, 'thread');
		assert.strictEqual(result.rcMainPatched, true);
		assert.ok(helperScript.includes(CYBERBRICK_OTA_AGENT_TARGET_VERSION), 'configure helper should report the OTA target version it just installed');
		assert.strictEqual(helperScript.includes('\t'), false, 'configure helper script should use spaces only');
		assert.ok(helperScript.includes('import os'), 'configure helper should be able to create /app before writing rc_main.py');
		assert.ok(helperScript.includes('os.mkdir(path)'), 'configure helper should create missing directories for /app/rc_main.py');
		assert.ok(
			helperScript.includes("try:\n            with open('/app/rc_main.py', 'r') as f:\n                rc_main_source = f.read()"),
			'configure helper rc_main.py read block should use valid space indentation'
		);
		const writePaths = [...helperScript.matchAll(/with open\('([^']+)'\s*,\s*'w'\)/g)].map(match => match[1]);
		assert.deepStrictEqual(writePaths, ['/cyberbrick_ota_config.tmp', '/app/rc_main.tmp']);
		assert.ok(helperScript.includes("_replace('/cyberbrick_ota_config.tmp', '/cyberbrick_ota_config.py')"), 'files are swapped in only once complete');
		assert.ok(helperScript.includes("f.write('WIFI_PASSWORD = ' + repr(config.get('wifiPassword') or '')"));
		assert.ok(helperScript.includes("_replace('/app/rc_main.tmp', '/app/rc_main.py')"));
		assert.ok(helperScript.includes('Singular Blockly CyberBrick OTA bootstrap START'));
		assert.ok(helperScript.includes('_singular_blockly_ota_agent.start_background(False)'));
		assert.strictEqual(helperScript.includes('/boot.py'), false);
		assert.ok(helperScript.includes('import cyberbrick_ota_agent as ota_agent'));
		assert.ok(helperScript.includes('start_result = ota_agent.start_background()'));
		assert.ok(
			helperScript.includes("sys.modules['cyberbrick_ota_agent'].OTA_TOKEN = _ota_token"),
			'configure helper should update cached agent OTA_TOKEN to prevent token mismatch after re-provisioning'
		);
		assert.strictEqual(commands.length, 2);
	});

	test('keeps Windows helper run on shell but uploads rc_main.py through argv fs cp', async () => {
		const commands: string[] = [];
		const mpremoteExecFileCalls: string[][] = [];
		let uploadedCode = '';
		const uploader = createUploader({
			exec: async command => {
				commands.push(command);
				if (command.includes('cyberbrick_exec_')) {
					return { stdout: 'NO\n', stderr: '' };
				}
				return { stdout: '', stderr: '' };
			},
			execFile: async (file, args) => {
				if (file === '/mock/python') {
					const scriptPath = args[0];
					assert.ok(scriptPath.endsWith('blockly_interrupt.py'), 'interrupt helper should still run through Python argv');
					return { stdout: 'OK\n', stderr: '' };
				}
				if (file === '/mock/mpremote') {
					mpremoteExecFileCalls.push(args);
					if (args.includes('fs') && args.includes('cp')) {
						const scriptPath = args[6];
						assert.strictEqual(scriptPath.includes('"'), false, 'fs cp local path should be passed as a raw argv value');
						uploadedCode = fs.readFileSync(scriptPath, 'utf8');
					}
					return { stdout: '', stderr: '' };
				}
				throw new Error(`unexpected execFile: ${file}`);
			},
		});
		const uploadApi = uploader as unknown as { uploadCode(code: string, port: string): Promise<void>; delay(ms: number): Promise<void> };
		uploadApi.delay = async () => undefined;

		await withPlatformAsync('win32', () => uploadApi.uploadCode('print("student")\n', 'com7'));

		assert.ok(commands.some(command => command.includes('connect "COM7" resume + run')), 'OTA check helper should keep the Windows shell resume + run path');
		assert.strictEqual(commands.some(command => command.includes(' fs cp ')), false, 'USB fs cp upload should not be executed through a shell command on Windows');
		assert.deepStrictEqual(mpremoteExecFileCalls, [[
			'connect',
			'COM7',
			'resume',
			'+',
			'fs',
			'cp',
			mpremoteExecFileCalls[0][6],
			':/app/rc_main.py',
		]]);
		assert.ok(uploadedCode.includes('print("student")'), 'should preserve user code in the uploaded file');
		assert.strictEqual(uploadedCode.includes('_singular_blockly_ota_agent.start_background'), false, 'NO OTA config should keep the upload clean');
	});

	for (const { name, stopped, failFirst, expected } of [
		{ name: 'does not stop the program twice when reset already stopped it', stopped: true, failFirst: false, expected: ['read'] },
		{ name: 'stops the program first when reset had to restart the board', stopped: false, failFirst: false, expected: ['stop', 'read'] },
		{ name: 'stops the program and reads again when the quick read fails', stopped: true, failFirst: true, expected: ['read', 'stop', 'read'] },
	]) {
		test(`USB upload ${name}`, async () => {
			const steps: string[] = [];
			let uploadedCode = '';
			const uploader = createUploader({
				exec: async command => {
					if (command.includes('blockly_interrupt.py')) {
						steps.push('stop');
						return { stdout: 'OK\n', stderr: '' };
					}
					if (command.includes('blockly_upload')) {
						uploadedCode = fs.readFileSync(command.match(/[^'"\s]*blockly_upload[^'"\s]*\.py/)![0], 'utf8');
						return { stdout: '', stderr: '' };
					}
					steps.push('read');
					if (failFirst && steps.length === 1) {throw new Error('could not enter raw repl');}
					return { stdout: 'NO', stderr: '' };
				},
			});
			const uploadApi = uploader as unknown as { uploadCode(code: string, port: string, programStopped: boolean): Promise<void>; delay(ms: number): Promise<void> };
			uploadApi.delay = async () => undefined;
			await withPlatformAsync('linux', () => uploadApi.uploadCode('print("student")\n', '/dev/ttyACM0', stopped));
			assert.deepStrictEqual(steps, expected);
			assert.ok(uploadedCode.includes('print("student")'));
			assert.strictEqual(uploadedCode.includes('_singular_blockly_ota_agent.start_background'), false);
		});
	}

	test('redacts secret-bearing OTA configuration helper failures', async () => {
		let commandIndex = 0;
		const uploader = createUploader({
			exec: async () => {
				commandIndex++;
				if (commandIndex === 1) {
					return { stdout: 'OK\n', stderr: '' };
				}
				return Promise.reject({
					error: new Error('Command failed'),
					stdout: 'config = {"wifiPassword":"secret-wifi-password","otaToken":"token-test"}',
					stderr: 'Traceback: secret-wifi-password token-test',
				});
			},
		});

		await assert.rejects(
			() =>
				uploader.configureCyberBrickOtaAgent('/dev/cu.usbmodem1201', {
					deviceId: 'cyberbrick-test',
					ssid: 'Classroom',
					wifiPassword: 'secret-wifi-password',
					otaToken: 'token-test',
					pairingSecret: 'pairing-test',
					otaPort: 8266,
				}),
			error => {
				const message = error instanceof Error ? error.message : String(error);
				assert.strictEqual(message, 'CyberBrick OTA configuration failed.');
				assert.strictEqual(message.includes('secret-wifi-password'), false);
				assert.strictEqual(message.includes('token-test'), false);
				return true;
			}
		);
	});

	test('removes only Singular Blockly OTA artifacts and strips rc_main.py bootstrap', async () => {
		let helperScript = '';
		const uploader = createUploader({
			exec: async command => {
				if (command.includes('blockly_interrupt.py')) {
					return { stdout: 'OK\n', stderr: '' };
				}
				const scriptPath = command.match(/'([^']*cyberbrick_exec_[^']*\.py)'/)?.[1] || command.match(/"([^"]*cyberbrick_exec_[^"]*\.py)"/)?.[1];
				assert.ok(scriptPath, 'cleanup command should run a temporary helper script');
				helperScript = fs.readFileSync(scriptPath, 'utf8');
				return { stdout: '{"removedAgent":true,"removedConfig":true,"rcMainPatched":true,"rcMainHadBootstrap":true}\n', stderr: '' };
			},
		});

		const result = await uploader.removeCyberBrickOtaArtifacts('/dev/cu.usbmodem1201');

		assert.strictEqual(result.removedAgent, true);
		assert.strictEqual(result.removedConfig, true);
		assert.strictEqual(result.rcMainPatched, true);
		assert.strictEqual(helperScript.includes('\t'), false, 'cleanup helper script should use spaces only');
		assert.ok(helperScript.includes("with open('/app/rc_main.py', 'w') as f:"));
		assert.ok(helperScript.includes('Singular Blockly CyberBrick OTA bootstrap START'));
		assert.ok(helperScript.includes('Singular Blockly CyberBrick OTA bootstrap END'));
		assert.ok(helperScript.includes("getattr(os, 'remove', None) or getattr(os, 'unlink', None)"));
		assert.ok(helperScript.includes('os.stat(path)'), 'cleanup helper should distinguish missing files from remove failures');
		assert.ok(helperScript.includes("result[error_key] = str(exc)"), 'cleanup helper should report device-side remove errors');
		const writePaths = [...helperScript.matchAll(/with open\('([^']+)'\s*,\s*'w'\)/g)].map(match => match[1]);
		assert.deepStrictEqual(writePaths, ['/app/rc_main.py']);
		const deletePaths = [...helperScript.matchAll(/_remove\('([^']+)'/g)].map(match => match[1]);
		assert.deepStrictEqual(deletePaths, ['/cyberbrick_ota_agent.py', '/cyberbrick_ota_config.py']);
		assert.strictEqual(helperScript.includes('/boot.py'), false);
	});

	test('surfaces OTA cleanup helper stderr when cleanup execution fails', async () => {
		let commandIndex = 0;
		const uploader = createUploader({
			exec: async () => {
				commandIndex++;
				if (commandIndex === 1) {
					return { stdout: 'OK\n', stderr: '' };
				}
				return Promise.reject({
					error: new Error('Command failed'),
					stdout: '',
					stderr: 'Traceback (most recent call last): AttributeError: module os has no attribute remove',
				});
			},
		});

		await assert.rejects(
			() => uploader.removeCyberBrickOtaArtifacts('/dev/cu.usbmodem1201'),
			/CyberBrick OTA cleanup failed: CyberBrick helper failed: Command failed \| stderr: .*AttributeError/
		);
	});

	test('uploads rc_main.py with OTA startup bootstrap over USB when OTA is configured', async () => {
		let uploadedCode = '';
		const uploader = createUploader({
			exec: async command => {
				if (command.includes('blockly_upload.py')) {
					const scriptPath = command.match(/'([^']*blockly_upload\.py)'/)?.[1] || command.match(/"([^"]*blockly_upload\.py)"/)?.[ 1];
					assert.ok(scriptPath, 'upload command should include the temporary rc_main.py path');
					uploadedCode = fs.readFileSync(scriptPath, 'utf8');
					return { stdout: '', stderr: '' };
				}
				if (command.includes('blockly_interrupt.py')) {
					return { stdout: 'OK\n', stderr: '' };
				}
				// OTA config check (cyberbrick_exec_*.py): simulate device has OTA configured
				if (command.includes('cyberbrick_exec_')) {
					return { stdout: 'YES\n', stderr: '' };
				}
				return { stdout: '', stderr: '' };
			},
		});

		await (uploader as unknown as { uploadCode(code: string, port: string): Promise<void> }).uploadCode('print("student")\n', '/dev/cu.usbmodem1201');

		// OTA configured → bootstrap should be injected
		assert.ok(uploadedCode.includes('_singular_blockly_ota_agent.start_background(False)'), 'should inject OTA agent startup call when OTA is configured');
		assert.ok(uploadedCode.includes('print("student")'), 'should preserve user code');
	});

	test('uploads rc_main.py without OTA bootstrap when OTA is not configured', async () => {
		let uploadedCode = '';
		const uploader = createUploader({
			exec: async command => {
				if (command.includes('blockly_upload.py')) {
					const scriptPath = command.match(/'([^']*blockly_upload\.py)'/)?.[1] || command.match(/"([^"]*blockly_upload\.py)"/)?.[ 1];
					assert.ok(scriptPath, 'upload command should include the temporary rc_main.py path');
					uploadedCode = fs.readFileSync(scriptPath, 'utf8');
					return { stdout: '', stderr: '' };
				}
				if (command.includes('blockly_interrupt.py')) {
					return { stdout: 'OK\n', stderr: '' };
				}
				// OTA config check (cyberbrick_exec_*.py): simulate device has NO OTA
				if (command.includes('cyberbrick_exec_')) {
					return { stdout: 'NO\n', stderr: '' };
				}
				return { stdout: '', stderr: '' };
			},
		});

		await (uploader as unknown as { uploadCode(code: string, port: string): Promise<void> }).uploadCode('print("student")\n', '/dev/cu.usbmodem1201');

		// OTA not configured → clean code, no bootstrap
		assert.ok(!uploadedCode.includes('_singular_blockly_ota_agent.start_background'), 'should NOT inject OTA bootstrap when OTA is not configured');
		assert.ok(uploadedCode.includes('print("student")'), 'should preserve user code');
	});

	test('uploads rc_main.py with OTA bootstrap when OTA check fails (conservative fallback)', async () => {
		let uploadedCode = '';
		const uploader = createUploader({
			exec: async command => {
				if (command.includes('blockly_upload.py')) {
					const scriptPath = command.match(/'([^']*blockly_upload\.py)'/)?.[1] || command.match(/"([^"]*blockly_upload\.py)"/)?.[ 1];
					assert.ok(scriptPath, 'upload command should include the temporary rc_main.py path');
					uploadedCode = fs.readFileSync(scriptPath, 'utf8');
					return { stdout: '', stderr: '' };
				}
				if (command.includes('blockly_interrupt.py')) {
					return { stdout: 'OK\n', stderr: '' };
				}
				// OTA config check (cyberbrick_exec_*.py): simulate check failure (e.g. port busy / timeout)
				if (command.includes('cyberbrick_exec_')) {
					return Promise.reject(new Error('PermissionError: [Errno 13] Access is denied'));
				}
				return { stdout: '', stderr: '' };
			},
		});

		await (uploader as unknown as { uploadCode(code: string, port: string): Promise<void> }).uploadCode('print("student")\n', '/dev/cu.usbmodem1201');

		// Check failed → conservative: inject bootstrap to preserve OTA on already-configured devices
		assert.ok(uploadedCode.includes('_singular_blockly_ota_agent.start_background(False)'), 'should inject OTA bootstrap as conservative fallback when check fails');
		assert.ok(uploadedCode.includes('print("student")'), 'should preserve user code');
	});

	test('reports the paired board network from the existing OTA check without an extra USB command (spec 081)', async () => {
		let uploadedCode = '';
		const commands: string[] = [];
		let checkScript = '';
		const uploader = createUploader({
			exec: async command => {
				commands.push(command);
				if (command.includes('blockly_upload.py')) {
					const scriptPath = command.match(/'([^']*blockly_upload\.py)'/)?.[1] || command.match(/"([^"]*blockly_upload\.py)"/)?.[1];
					uploadedCode = fs.readFileSync(scriptPath!, 'utf8');
					return { stdout: '', stderr: '' };
				}
				if (command.includes('blockly_interrupt.py')) {
					return { stdout: 'OK\n', stderr: '' };
				}
				if (command.includes('cyberbrick_exec_')) {
					const scriptPath = command.match(/'([^']*cyberbrick_exec_[^']*\.py)'/)?.[1] || command.match(/"([^"]*cyberbrick_exec_[^"]*\.py)"/)?.[1];
					if (scriptPath && fs.existsSync(scriptPath)) {
						checkScript = fs.readFileSync(scriptPath, 'utf8');
					}
					return { stdout: '{"ota": true, "deviceId": "cb-1", "ip": "192.168.0.174"}\nYES\n', stderr: '' };
				}
				return { stdout: '', stderr: '' };
			},
		});
		const observed: unknown[] = [];
		uploader.onCyberBrickNetworkObserved = network => { observed.push(network); };

		await (uploader as unknown as { uploadCode(code: string, port: string): Promise<void> }).uploadCode('print("student")\n', '/dev/cu.usbmodem1201');
		await new Promise(resolve => setImmediate(resolve));

		assert.deepStrictEqual(observed, [{ deviceId: 'cb-1', ipAddress: '192.168.0.174' }]);
		assert.strictEqual(commands.filter(command => command.includes('cyberbrick_exec_')).length, 1, 'still exactly one OTA check command');
		assert.ok(uploadedCode.includes('_singular_blockly_ota_agent.start_background(False)'));
		assert.strictEqual(checkScript, CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT);
	});

	test('the OTA check script only reads the board state', () => {
		assert.ok(!CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT.includes('.connect('), 'must not change Wi-Fi');
		assert.ok(!CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT.includes('.active('), 'must not toggle Wi-Fi');
		assert.ok(!CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT.includes('open('), 'must not touch files');
		assert.ok(CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT.includes('isconnected()'));
	});

	test('parses the OTA check output and falls back to the old YES/NO answer', () => {
		assert.deepStrictEqual(parseCyberBrickOtaConfigCheck('{"ota": true, "deviceId": "cb-1", "ip": "10.0.0.8"}\nYES\n'), {
			hasOtaConfig: true,
			network: { deviceId: 'cb-1', ipAddress: '10.0.0.8' },
		});
		assert.deepStrictEqual(parseCyberBrickOtaConfigCheck('{"ota": true, "deviceId": "cb-1", "ip": ""}\nYES\n'), { hasOtaConfig: true }, 'Wi-Fi not connected yet: keep the old address');
		assert.deepStrictEqual(parseCyberBrickOtaConfigCheck('{"ota": false, "deviceId": "", "ip": ""}\nNO\n'), { hasOtaConfig: false });
		assert.deepStrictEqual(parseCyberBrickOtaConfigCheck('{"ota": true, "deviceId": "cb-1", "ip": "evil.example/x"}\n'), { hasOtaConfig: true }, 'only IPv4 addresses are accepted');
		assert.deepStrictEqual(parseCyberBrickOtaConfigCheck('YES\n'), { hasOtaConfig: true });
		assert.deepStrictEqual(parseCyberBrickOtaConfigCheck('MPY: soft reboot\n{broken\nNO\n'), { hasOtaConfig: false });
	});

	test('parseCyberBrickOtaConfigCheck reports which Wi-Fi the board is on (spec 081 T034)', () => {
		assert.ok(CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT.includes("config('essid')"), 'config check reads the SSID');
		assert.ok(!/\.connect\(|\.active\(/.test(CYBERBRICK_OTA_CONFIG_CHECK_SCRIPT), 'config check stays read-only');
		assert.deepStrictEqual(
			parseCyberBrickOtaConfigCheck('{"ota": true, "deviceId": "cb-1", "ip": "10.0.0.8", "connected": true, "ssid": "Home", "rssi": -58}\nYES\n'),
			{
				hasOtaConfig: true,
				network: { deviceId: 'cb-1', ipAddress: '10.0.0.8' },
				wifi: { deviceId: 'cb-1', connected: true, ssid: 'Home', rssi: -58, ipAddress: '10.0.0.8' },
			}
		);
		assert.deepStrictEqual(
			parseCyberBrickOtaConfigCheck('{"ota": true, "deviceId": "cb-1", "ip": "", "connected": false, "ssid": "", "rssi": 0}\nYES\n'),
			{ hasOtaConfig: true, wifi: { deviceId: 'cb-1', connected: false } },
			'a board that is not on any Wi-Fi is reported as disconnected'
		);
		assert.deepStrictEqual(
			parseCyberBrickOtaConfigCheck('{"ota": false, "deviceId": "", "ip": "", "connected": false}\nNO\n'),
			{ hasOtaConfig: false },
			'boards without Wi-Fi upload set up report nothing'
		);
	});

	test('parsePortList correctly parses Windows CRLF output when CyberBrick is not the last line', () => {
		const uploader = createUploader({ exec: async () => ({ stdout: '', stderr: '' }) });
		const parsePortList = (uploader as unknown as { parsePortList(output: string): unknown[] }).parsePortList.bind(uploader);

		// Simulate mpremote output on Windows with CRLF line endings; CyberBrick device is in the middle
		const windowsOutput =
			'COM3 None 0000:0000 Microsoft None\r\n' +
			'COM4 None 0000:0000 Microsoft None\r\n' +
			'COM9 58:E6:C5:A7:76:54 303a:1001 Microsoft None\r\n' +
			'COM14 None 0000:0000 Microsoft None\r\n' +
			'COM15 None 0000:0000 Microsoft None\r\n';

		const ports = parsePortList(windowsOutput) as Array<{ path: string; vendorId: string; productId: string }>;
		const cyberbrick = ports.find(p => p.vendorId === '303A' && p.productId === '1001');

		assert.ok(cyberbrick, 'CyberBrick device should be detected even when it is not the last line in CRLF output');
		assert.strictEqual(cyberbrick.path, 'COM9');
	});

	test('parsePortList correctly parses LF-only output (non-Windows)', () => {
		const uploader = createUploader({ exec: async () => ({ stdout: '', stderr: '' }) });
		const parsePortList = (uploader as unknown as { parsePortList(output: string): unknown[] }).parsePortList.bind(uploader);

		const lfOutput =
			'/dev/ttyUSB0 None 0000:0000 None None\n' +
			'/dev/ttyACM0 58:E6:C5:A7:76:54 303a:1001 CyberBrick None\n' +
			'/dev/ttyUSB1 None 0000:0000 None None\n';

		const ports = parsePortList(lfOutput) as Array<{ path: string; vendorId: string; productId: string }>;
		const cyberbrick = ports.find(p => p.vendorId === '303A' && p.productId === '1001');

		assert.ok(cyberbrick, 'CyberBrick device should be detected from LF-only output');
		assert.strictEqual(cyberbrick.path, '/dev/ttyACM0');
	});
});
