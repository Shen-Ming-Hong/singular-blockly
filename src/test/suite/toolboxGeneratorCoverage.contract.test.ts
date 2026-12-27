/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

/**
 * 每個工具箱積木放進主程式後都必須能產生程式碼。
 * 缺少 generator 或回傳格式錯誤時，Blockly 會讓整個 workspaceToCode 拋錯，
 * 使用者的程式碼預覽與上傳會一起失敗。
 */

const PROJECT_ROOT = path.join(__dirname, '..', '..', '..');

const TARGETS = [
	{ board: 'uno', toolbox: 'index.json', root: 'arduino_setup_loop', generator: 'arduinoGenerator' },
	{ board: 'esp32', toolbox: 'index.json', root: 'arduino_setup_loop', generator: 'arduinoGenerator' },
	{ board: 'cyberbrick', toolbox: 'cyberbrick.json', root: 'micropython_main', generator: 'micropythonGenerator' },
	{ board: 'txt', toolbox: 'txt.json', root: 'txt_setup', generator: 'txtGenerator' },
];

function listScripts(relativeDir: string): string[] {
	return fs
		.readdirSync(path.join(PROJECT_ROOT, relativeDir))
		.filter(file => file.endsWith('.js'))
		.sort()
		.map(file => `${relativeDir}/${file}`);
}

// 積木定義沿用 Skill contract 產生器的共用 runtime（Blockly 的積木與擴充註冊是全域的，只能載入一次）
function loadBlockRuntime(): any {
	const shared = (global as any).Blockly;
	if (shared?.Blocks?.esp32_rc_receiver_init) {
		return { Blockly: shared };
	}
	const { loadRuntime } = require(path.join(PROJECT_ROOT, 'scripts', 'generate-skill-contract.js'));
	return loadRuntime();
}

// Generator 實例彼此獨立，放在隔離的 context 載入，不影響其他測試
function loadGenerators(Blockly: any): any {
	const quiet = { log() {}, info() {}, warn() {}, error() {}, debug() {} };
	const context: any = {
		Blockly,
		console: quiet,
		log: quiet,
		languageManager: { currentLanguage: 'en', getMessage: (key: string, fallback?: string) => fallback || key },
		setTimeout,
		clearTimeout,
	};
	context.window = context;
	vm.createContext(context);
	vm.runInContext(fs.readFileSync(path.join(PROJECT_ROOT, 'media/blockly/blocks/board_configs.js'), 'utf8'), context);
	// board_configs.js 會換上讀取自己 context 的版本，改回跟著測試切換的板子
	context.getCurrentBoard = () => (global as any).window.currentBoard;
	for (const language of ['arduino', 'micropython', 'txt']) {
		const scripts = listScripts(`media/blockly/generators/${language}`);
		const ordered = [`media/blockly/generators/${language}/index.js`, ...scripts.filter(file => !file.endsWith('/index.js'))];
		for (const script of ordered) {
			const filename = path.join(PROJECT_ROOT, script);
			vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
		}
	}
	return context;
}

function toolboxBlocks(toolboxFile: string): any[] {
	const resolve = (file: string): unknown => {
		const expand = (node: any): any => {
			if (Array.isArray(node)) {return node.map(expand);}
			if (node && typeof node === 'object') {
				if (node.$include) {return resolve(path.join(path.dirname(file), node.$include));}
				return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, expand(value)]));
			}
			return node;
		};
		return expand(JSON.parse(fs.readFileSync(file, 'utf8')));
	};
	const blocks: any[] = [];
	const collect = (node: any): void => {
		if (Array.isArray(node)) {node.forEach(collect);}
		else if (node && typeof node === 'object') {
			if (node.kind === 'block' && node.type) {blocks.push(node);}
			Object.values(node).forEach(collect);
		}
	};
	collect(resolve(path.join(PROJECT_ROOT, 'media', 'toolbox', toolboxFile)));
	return blocks;
}

suite('Toolbox generator coverage contract', () => {
	let Blockly: any;
	let generators: any;

	suiteSetup(function () {
		this.timeout(30000);
		Blockly = loadBlockRuntime().Blockly;
		generators = loadGenerators(Blockly);
	});

	for (const target of TARGETS) {
		test(`${target.board}: every toolbox block generates code inside the main block`, function () {
			this.timeout(30000);
			(global as any).window.currentBoard = target.board;
			const generator = generators[target.generator];
			const workspace = new Blockly.Workspace();
			const failures: string[] = [];
			const blocks = toolboxBlocks(target.toolbox);
			assert.ok(blocks.length > 0, 'toolbox should contain blocks');

			for (const definition of blocks) {
				workspace.clear();
				try {
					const root = workspace.newBlock(target.root);
					const statements = root.inputList.filter((input: any) => input.type === Blockly.inputs.inputTypes.STATEMENT);
					const body = statements[statements.length - 1].connection;
					const { kind: _kind, ...state } = definition;
					const block = Blockly.serialization.blocks.append(state, workspace);
					if (block.previousConnection) {
						body.connect(block.previousConnection);
					} else if (block.outputConnection) {
						const holder = workspace.newBlock('variables_set');
						body.connect(holder.previousConnection);
						holder.getInput('VALUE').connection.connect(block.outputConnection);
					}
					generator.workspaceToCode(workspace);
				} catch (error) {
					failures.push(`${definition.type}: ${(error as Error).message}`);
				}
			}
			workspace.dispose();
			assert.deepStrictEqual(failures, []);
		});
	}

	test('arduino: a counter that starts at a small whole number is declared wide enough to keep counting', () => {
		(global as any).window.currentBoard = 'uno';
		const declare = (value: number): string => {
			const workspace = new Blockly.Workspace();
			try {
				Blockly.serialization.workspaces.load(
					{
						variables: [{ name: 'count', id: 'C' }],
						blocks: {
							languageVersion: 0,
							blocks: [{
								type: 'arduino_setup_loop',
								inputs: { SETUP: { block: {
									type: 'variables_set',
									fields: { VAR: { id: 'C' } },
									inputs: { VALUE: { block: { type: 'math_number', fields: { NUM: value } } } },
								} } },
							}],
						},
					},
					workspace
				);
				return generators.arduinoGenerator.workspaceToCode(workspace);
			} finally {
				workspace.dispose();
			}
		};
		for (const value of [0, 127, -128, 1000, 32767, -32768]) {
			assert.match(declare(value), /^int count;$/m, `${value} must not be declared as an 8-bit integer`);
		}
		assert.match(declare(32768), /^long count;$/m);
		assert.match(declare(1.5), /^float count;$/m);
	});

	test('arduino: list variables use the SBList runtime declared before globals', () => {
		(global as any).window.currentBoard = 'uno';
		const workspace = new Blockly.Workspace();
		const number = (value: number) => ({ block: { type: 'math_number', fields: { NUM: value } } });
		Blockly.serialization.workspaces.load(
			{
				variables: [{ name: 'list', id: 'L' }],
				blocks: {
					languageVersion: 0,
					blocks: [
						{
							type: 'arduino_setup_loop',
							inputs: {
								SETUP: {
									block: {
										type: 'variables_set',
										fields: { VAR: { id: 'L' } },
										inputs: {
											VALUE: {
												block: {
													type: 'lists_create_with',
													extraState: { itemCount: 2 },
													inputs: { ADD0: number(1), ADD1: number(2) },
												},
											},
										},
									},
								},
							},
						},
					],
				},
			},
			workspace
		);
		const code: string = generators.arduinoGenerator.workspaceToCode(workspace);
		workspace.dispose();
		assert.ok(!code.includes('int[]'), code);
		assert.ok(code.includes('list = sbListOf(2, (double)(1), (double)(2));'), code);
		const runtime = code.indexOf('struct SBList');
		const declaration = code.indexOf('SBList list;');
		assert.ok(runtime >= 0 && declaration > runtime, code);
	});

	const number = (value: number) => ({ block: { type: 'math_number', fields: { NUM: value } } });
	const variable = (id: string) => ({ block: { type: 'variables_get', fields: { VAR: { id } } } });

	/** 載入工作區並用該板子的產生器產生整份程式 */
	function generate(board: string, blocks: any[], variables: { name: string; id: string }[] = []): string {
		(global as any).window.currentBoard = board;
		const target = TARGETS.find(candidate => candidate.board === board)!;
		const workspace = new Blockly.Workspace();
		try {
			Blockly.serialization.workspaces.load({ variables, blocks: { languageVersion: 0, blocks } }, workspace);
			return generators[target.generator].workspaceToCode(workspace);
		} finally {
			workspace.dispose();
		}
	}

	const MAIN_INPUT: Record<string, [string, string]> = {
		uno: ['arduino_setup_loop', 'LOOP'],
		cyberbrick: ['micropython_main', 'MAIN'],
		txt: ['txt_setup', 'DO'],
	};

	function inMain(board: string, block: any): any {
		const [type, input] = MAIN_INPUT[board];
		return { type, inputs: { [input]: { block } } };
	}

	for (const board of ['uno', 'cyberbrick', 'txt']) {
		test(`${board}: negating keeps the grouping of what it negates`, () => {
			const variables = [{ name: 'a', id: 'A' }, { name: 'b', id: 'B' }, { name: 'result', id: 'R' }];
			const assigned = (value: any): string => {
				const block = { type: 'variables_set', fields: { VAR: { id: 'R' } }, inputs: { VALUE: { block: value } } };
				const code = generate(board, [inMain(board, block)], variables);
				const match = /^\s*result = (.*?);?$/m.exec(code.replace(/^result = None$/m, ''));
				assert.ok(match, code);
				return match[1];
			};
			const negate = (block: any) => ({ type: 'math_single', fields: { OP: 'NEG' }, inputs: { NUM: { block } } });
			const calculate = (OP: string, A: any, B: any) => ({ type: 'math_arithmetic', fields: { OP }, inputs: { A, B } });
			const a = variable('A');
			const b = variable('B');

			assert.strictEqual(assigned(negate(calculate('ADD', a, b))), '-(a + b)');
			assert.strictEqual(assigned(negate(calculate('MINUS', a, b))), '-(a - b)');
			assert.strictEqual(assigned(negate(a.block)), '-a');
			assert.strictEqual(assigned(negate(negate(a.block))), '-(-a)');
			assert.strictEqual(assigned(negate(number(-3).block)), '-(-3)');
			assert.strictEqual(assigned(calculate('MINUS', a, { block: negate(b.block) })), 'a - -b');
			if (board !== 'uno') {
				// Python 的 ** 比負號優先，(-a) 的平方不能寫成 -a ** 2
				assert.strictEqual(assigned(calculate('POWER', { block: negate(a.block) }, number(2))), '(-a) ** 2');
				const powerOfTen = { type: 'math_single', fields: { OP: 'POW10' }, inputs: { NUM: { block: calculate('ADD', a, b) } } };
				assert.strictEqual(assigned(powerOfTen), '10 ** (a + b)');
			}
		});
	}

	for (const board of ['uno', 'cyberbrick', 'txt']) {
		test(`${board}: math blocks keep the grouping of a calculation placed inside them`, () => {
			const sum = { block: { type: 'math_arithmetic', fields: { OP: 'ADD' }, inputs: { A: variable('A'), B: variable('B') } } };
			const produces = (block: any, expected: string): void => {
				const set = { type: 'variables_set', fields: { VAR: { id: 'R' } }, inputs: { VALUE: { block } } };
				const code = generate(board, [inMain(board, set)], [{ name: 'a', id: 'A' }, { name: 'b', id: 'B' }, { name: 'result', id: 'R' }]);
				assert.ok(code.includes(`result = ${expected}`), `expected ${expected} in:\n${code}`);
			};
			const property = (PROPERTY: string, extra: any = {}) => ({
				type: 'math_number_property',
				extraState: `<mutation divisor_input="${PROPERTY === 'DIVISIBLE_BY'}"></mutation>`,
				fields: { PROPERTY },
				inputs: { NUMBER_TO_CHECK: sum, ...extra },
			});

			produces({ type: 'math_modulo', inputs: { DIVIDEND: sum, DIVISOR: sum } }, board === 'uno' ? '((a + b) % (a + b))' : '(a + b) % (a + b)');
			if (board === 'uno') {
				produces(property('EVEN'), '((int)(a + b) % 2 == 0)');
				return;
			}
			produces(property('EVEN'), '(a + b) % 2 == 0');
			produces(property('ODD'), '(a + b) % 2 == 1');
			produces(property('WHOLE'), '(a + b) % 1 == 0');
			produces(property('DIVISIBLE_BY', { DIVISOR: sum }), '(a + b) % (a + b) == 0');
			produces({ type: 'math_trig', fields: { OP: 'SIN' }, inputs: { NUM: sum } }, 'math.sin((a + b) / 180 * math.pi)');
			const divideBy = (block: any) => ({ type: 'math_arithmetic', fields: { OP: 'DIVIDE' }, inputs: { A: variable('A'), B: { block } } });
			produces(divideBy({ type: 'math_trig', fields: { OP: 'ASIN' }, inputs: { NUM: variable('B') } }), 'a / (math.asin(b) / math.pi * 180)');
			produces(divideBy({ type: 'math_on_list', fields: { OP: 'AVERAGE' }, inputs: { LIST: variable('B') } }), 'a / (sum(b) / len(b))');
			if (board === 'cyberbrick') {
				produces(
					{ type: 'x12_get_joystick_mapped', fields: { CHANNEL: '0' }, inputs: { MIN: sum, MAX: number(100) } },
					'(_x12_adc[0].read() * (100 - (a + b)) // 4095 + (a + b))'
				);
			}
		});
	}

	test('cyberbrick: remote values go neutral once the remote stops sending', () => {
		const read = (type: string, extra: any = {}) => ({
			type: 'variables_set',
			fields: { VAR: { id: 'V' } },
			inputs: { VALUE: { block: { type, ...extra } } },
		});
		const mapped = read('rc_get_joystick_mapped', { inputs: { MIN: number(-100), MAX: number(100) } });
		const reads = { ...read('rc_get_joystick'), next: { block: { ...mapped, next: { block: read('rc_is_button_pressed') } } } };
		const code = generate(
			'cyberbrick',
			[inMain('cyberbrick', { type: 'rc_slave_init', next: { block: reads } })],
			[{ name: 'value', id: 'V' }]
		);
		const lines = code.split('\n').filter(line => /^\s+value = /.test(line));
		assert.strictEqual(lines.length, 3, code);
		// _rc_connected 收過一次資料後就一直是 True，不能單獨拿來判斷遙控器還在不在
		for (const line of lines) {
			assert.match(line, /if _rc_linked\(\) else/);
			assert.doesNotMatch(line, /_rc_connected/);
		}
		const helper = /def _rc_linked\(\):\n([\s\S]*?)\n\n/.exec(code);
		assert.ok(helper?.[1].includes('return _rc_connected and time.ticks_diff(time.ticks_ms(), _rc_last_recv) < 1500'), code);
	});

	for (const [board, readCount] of [['uno', 'read()'], ['esp32', 'getCount()']]) {
		test(`${board}: speed PID measures whole samples and restarts counting on reset`, () => {
			const pidSetup = { type: 'encoder_pid_setup', extraState: { encoder: 'wheel', mode: 'SPEED' }, fields: { PID_VAR: 'pid' } };
			const compute = { type: 'encoder_pid_compute', extraState: { pid: 'pid' }, inputs: { TARGET: number(10) } };
			const setPower = { type: 'variables_set', fields: { VAR: { id: 'V' } }, inputs: { VALUE: { block: compute } } };
			const pidReset = { type: 'encoder_pid_reset', extraState: { pid: 'pid' } };
			const encoderReset = { type: 'encoder_reset', extraState: { encoder: 'wheel' }, fields: { VAR: 'wheel' } };
			const code = generate(
				board,
				[{
					type: 'arduino_setup_loop',
					inputs: {
						SETUP: { block: { type: 'encoder_setup', fields: { VAR: 'wheel' }, next: { block: pidSetup } } },
						LOOP: { block: { ...setPower, next: { block: { ...pidReset, next: { block: encoderReset } } } } },
					},
				}],
				[{ name: 'power', id: 'V' }]
			);
			// 每圈都更新 lastCount 時，loop() 比 10 ms 快就永遠量到接近 0 的速度
			assert.match(code, /if \(pid\.Compute\(\)\) pid_lastCount = pid_currentCount;/);
			assert.strictEqual(code.match(/pid_lastCount = pid_currentCount;/g)?.length, 1);
			assert.ok(code.includes(`pid_lastCount = wheel.${readCount};`), code);
			assert.match(code, /wheel\.(?:write\(0\)|clearCount\(\));\s+pid_lastCount = 0;/);
		});
	}

	suite('txt: functions from the toolbox', () => {
		const definition = (name: string, args: string[], body?: any) => ({
			type: 'arduino_function',
			fields: { NAME: name },
			extraState: { version: 1, arguments: args, argumentTypes: args.map(() => 'int') },
			...(body ? { inputs: { STACK: { block: body } } } : {}),
		});
		const call = (name: string, args: Record<string, any> = {}) => ({
			type: 'arduino_function_call',
			extraState: { version: 1, name, arguments: Object.keys(args), argumentTypes: Object.keys(args).map(() => 'int') },
			inputs: Object.fromEntries(Object.values(args).map((value, index) => [`ARG${index}`, value])),
		});
		const setSpeed = (speed: any) => ({ type: 'txt_motor_speed', fields: { MOTOR: '1', DIRECTION: 'FORWARD' }, inputs: { SPEED: speed } });

		test('a function with a parameter is defined before the main program and called with its value', () => {
			const code = generate(
				'txt',
				[definition('drive', ['speed'], setSpeed(variable('S'))), inMain('txt', call('drive', { speed: number(300) }))],
				[{ name: 'speed', id: 'S' }]
			);
			const defined = code.indexOf('def drive(speed):\n    _m1.setSpeed(max(-512, min(512, int(speed))))');
			const motor = code.indexOf('_m1 = txt.motor(1)');
			const called = code.indexOf('\ndrive(300)');
			assert.ok(defined >= 0 && motor > defined && called > motor, code);
		});

		test('an empty function is still valid Python', () => {
			assert.match(generate('txt', [definition('idle', []), inMain('txt', call('idle'))]), /def idle\(\):\n {4}pass\n/);
		});

		test('names Python cannot use are renamed the same way in the definition, the body, and the call', () => {
			const code = generate(
				'txt',
				[
					definition('前進', ['速度'], setSpeed(variable('S'))),
					definition('time', []),
					inMain('txt', { ...call('前進', { 速度: number(300) }), next: { block: call('time') } }),
				],
				[{ name: '速度', id: 'S' }]
			);
			const match = /# Function: 前進\ndef (\w+)\((\w+)\):\n.*int\((\w+)\)/.exec(code);
			assert.ok(match, code);
			assert.strictEqual(match[2], match[3]);
			assert.ok(code.includes(`\n${match[1]}(300)\n`), code);
			assert.match(code, /def time2\(\):/);
			assert.match(code, /^time2\(\)$/m);
		});

		test('variables changed in a function are global, but parameters are not', () => {
			const set = (id: string) => ({ type: 'variables_set', fields: { VAR: { id } }, inputs: { VALUE: number(1) } });
			const code = generate(
				'txt',
				[definition('update', ['x'], { ...set('X'), next: { block: set('T') } }), inMain('txt', call('update', { x: number(0) }))],
				[{ name: 'x', id: 'X' }, { name: 'total', id: 'T' }]
			);
			assert.match(code, /def update\(x\):\n {4}global total\n/);
		});

		test('a loop that reaches hardware through functions is paced, and recursion does not hang', () => {
			const forever = (block: any) => inMain('txt', { type: 'controls_forever', inputs: { DO: { block } } });
			const driving = generate('txt', [
				definition('outer', [], call('inner')),
				definition('inner', [], setSpeed(number(1))),
				forever(call('outer')),
			]);
			assert.match(driving, /while True:\n {4}outer\(\)\n {4}txt\.updateWait\(0\.01\)/);
			const recursive = generate('txt', [definition('again', [], call('again')), forever(call('again'))]);
			assert.doesNotMatch(recursive, /updateWait/);
		});
	});
});
