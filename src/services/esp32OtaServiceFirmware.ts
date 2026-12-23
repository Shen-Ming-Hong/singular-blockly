/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { spawn } from 'child_process';
import * as path from 'path';
import { log } from './logging';
import { parseEsptoolMac } from './arduinoBuildCache';
import { ESP32_OTA_SERVICE_VERSION, Esp32OtaBoard, Esp32OtaError } from '../types/esp32Ota';

/**
 * PlatformIO settings for the setup firmware. They must match `platformConfig` of the same board in
 * media/blockly/blocks/board_configs.js (contract-tested) so the setup firmware and the student's
 * program use the same platform and partition table.
 */
export const ESP32_OTA_SERVICE_PLATFORMS: Record<Esp32OtaBoard, { env: string; platform: string; board: string }> = {
	esp32: { env: 'esp32', platform: 'platformio/espressif32@7.0.1', board: 'esp32dev' },
	supermini: { env: 'lolin_c3_mini', platform: 'platformio/espressif32@7.0.1', board: 'lolin_c3_mini' },
};

export function renderServicePlatformioIni(board: Esp32OtaBoard): string {
	const config = ESP32_OTA_SERVICE_PLATFORMS[board];
	return [
		'; Singular Blockly ESP32 Wi-Fi upload setup firmware (generated, spec 086)',
		`[env:${config.env}]`,
		`platform = ${config.platform}`,
		`board = ${config.board}`,
		'framework = arduino',
		`build_flags = -DSB_OTA_BOARD=\\"${board}\\"`,
		'',
	].join('\n');
}

/** One command for the setup firmware (contract: esp32-ota-protocol.md, "序列指令"). */
export type Esp32ServiceCommand =
	| { cmd: 'hello' }
	| { cmd: 'scan' }
	| { cmd: 'provision'; nets: Array<{ ssid: string; password: string }>; token: string; host: string; replace?: string; remembered?: true }
	| { cmd: 'clear' };

export interface Esp32ServiceReply {
	ok?: boolean;
	error?: string;
	deviceId?: string;
	board?: string;
	service?: string;
	hasConfig?: boolean;
	ip?: string;
	ssid?: string;
	rssi?: number;
	networks?: Array<{ ssid: string; rssi: number; secure: boolean }>;
	/** Remembered network names on the board (setup firmware 1.1.0+, spec 087). */
	nets?: string[];
}

/** Parse the session script's stdout: one `SBOTA-R <json>` per command, or one `SBOTA-E <json>`. */
export function parseServiceSessionOutput(stdout: string): { replies: Esp32ServiceReply[]; error?: string } {
	const replies: Esp32ServiceReply[] = [];
	for (const rawLine of stdout.split(/\r?\n/)) {
		const line = rawLine.trim();
		const match = line.match(/^SBOTA-([RE]) (.*)$/);
		if (!match) {continue;}
		let parsed: unknown;
		try {
			parsed = JSON.parse(match[2]);
		} catch {
			continue;
		}
		if (!parsed || typeof parsed !== 'object') {continue;}
		if (match[1] === 'E') {
			return { replies, error: String((parsed as { error?: unknown }).error ?? 'serial') };
		}
		replies.push(parsed as Esp32ServiceReply);
	}
	return { replies };
}

/** Log-safe view of a command: secrets replaced, network names kept. */
export function describeServiceCommand(command: Esp32ServiceCommand): Record<string, unknown> {
	if (command.cmd !== 'provision') {return { cmd: command.cmd };}
	return { cmd: 'provision', networks: command.nets.map(net => net.ssid), host: command.host, token: '<redacted>', ...(command.replace ? { replace: command.replace } : {}), ...(command.remembered ? { remembered: true } : {}) };
}

/** PlatformIO prints this once compiling is over. (`esptool` alone also shows up in the package list.) */
export function isServiceUploadStart(line: string): boolean {
	return /^\s*(Looking for upload port|Uploading |Serial port |Connecting\.\.\.)/m.test(line);
}

export interface Esp32PlatformioRunner {
	run(args: string[], options: { cwd: string; timeoutMs: number; onOutput?: (line: string) => void }): Promise<{ code: number; stdout: string; stderr: string }>;
	python(): Promise<string | undefined>;
}

/** Runs a child with JSON on stdin (so secrets stay out of the process list) and collects stdout. */
export type Esp32StdinSpawner = (command: string, args: string[], stdin: string, timeoutMs: number) => Promise<{ code: number; stdout: string }>;

export const nodeStdinSpawner: Esp32StdinSpawner = (command, args, stdin, timeoutMs) => new Promise((resolve, reject) => {
	const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
	let stdout = '';
	child.stdout.setEncoding('utf8');
	const timer = setTimeout(() => child.kill(), timeoutMs);
	child.stdout.on('data', chunk => (stdout += String(chunk)));
	child.on('error', error => {
		clearTimeout(timer);
		reject(error);
	});
	child.on('close', code => {
		clearTimeout(timer);
		resolve({ code: code ?? -1, stdout });
	});
	child.stdin.end(stdin);
});

export interface Esp32OtaServiceFirmwareOptions {
	/** Folder (in global storage) where the setup firmware projects are built. */
	workRoot: string;
	/** Folder holding the setup firmware, runtime, and serial script (dist/esp32-ota in the installed extension). */
	resourceRoot: string;
	fileSystem: {
		mkdir(dirPath: string, options: { recursive: true }): Promise<unknown>;
		readFile(filePath: string, encoding: 'utf8'): Promise<string>;
		writeFile(filePath: string, content: string): Promise<void>;
	};
	spawnWithStdin?: Esp32StdinSpawner;
}

const SERVICE_BUILD_TIMEOUT_MS = 10 * 60_000;
const SESSION_TIMEOUT_SECONDS = 45;

export class Esp32OtaServiceFirmware {
	private readonly spawnWithStdin: Esp32StdinSpawner;

	constructor(private readonly options: Esp32OtaServiceFirmwareOptions) {
		this.spawnWithStdin = options.spawnWithStdin ?? nodeStdinSpawner;
	}

	/**
	 * One folder per board, not per version: `prepare` rewrites only what changed, so a new setup
	 * program recompiles one file (seconds) instead of the whole Arduino core (a minute or two).
	 */
	projectDir(board: Esp32OtaBoard): string {
		return path.join(this.options.workRoot, `esp32-ota-setup-${board}`);
	}

	/** Write the setup firmware project (only when it changed, so PlatformIO can reuse its build). */
	async prepare(board: Esp32OtaBoard): Promise<string> {
		const dir = this.projectDir(board);
		const files: Array<[string, string]> = [
			[path.join(dir, 'platformio.ini'), renderServicePlatformioIni(board)],
			[path.join(dir, 'src', 'main.cpp'), await this.options.fileSystem.readFile(path.join(this.options.resourceRoot, 'service', 'main.cpp'), 'utf8')],
		];
		for (const [filePath, content] of files) {
			let current: string | undefined;
			try {
				current = await this.options.fileSystem.readFile(filePath, 'utf8');
			} catch {
				current = undefined;
			}
			if (current !== content) {
				await this.options.fileSystem.mkdir(path.dirname(filePath), { recursive: true });
				await this.options.fileSystem.writeFile(filePath, content);
			}
		}
		return dir;
	}

	/** Build and flash the setup firmware over USB. Returns the chip MAC esptool printed (12 hex). */
	async flash(pio: Esp32PlatformioRunner, board: Esp32OtaBoard, port: string, onWriting?: () => void): Promise<string | undefined> {
		const dir = await this.prepare(board);
		let mac: string | null = null;
		const started = Date.now();
		let buildMs: number | undefined;
		const tail: string[] = [];
		log('[esp32-ota] setup firmware build and flash started', 'info', { board, port });
		const result = await pio.run(['run', '--target', 'upload', '--upload-port', port, '--project-dir', dir], {
			cwd: dir,
			timeoutMs: SERVICE_BUILD_TIMEOUT_MS,
			onOutput: line => {
				mac = mac ?? parseEsptoolMac(line);
				if (buildMs === undefined && isServiceUploadStart(line)) {
					buildMs = Date.now() - started;
					onWriting?.();
				}
				const trimmed = line.trim();
				if (trimmed) {
					tail.push(trimmed.slice(0, 300));
					if (tail.length > 12) {tail.shift();}
				}
			},
		});
		const totalMs = Date.now() - started;
		if (result.code !== 0) {
			log('[esp32-ota] setup firmware flash failed', 'warn', { board, port, exitCode: result.code, buildMs, totalMs, tail });
			throw new Esp32OtaError('serial', 'Could not flash the Wi-Fi setup program over USB');
		}
		log('[esp32-ota] setup firmware flashed', 'info', { board, port, buildMs, flashMs: buildMs === undefined ? undefined : totalMs - buildMs, totalMs, macFound: Boolean(mac) });
		return mac ? (mac as string).replace(/:/g, '') : undefined;
	}

	/** Talk to the setup firmware; returns one reply per command, in order. */
	async session(pio: Esp32PlatformioRunner, port: string, commands: Esp32ServiceCommand[]): Promise<Esp32ServiceReply[]> {
		const python = await pio.python();
		if (!python) {throw new Esp32OtaError('serial', 'PlatformIO Python was not found');}
		log('[esp32-ota] setup session', 'info', { commands: commands.map(describeServiceCommand) });
		const script = path.join(this.options.resourceRoot, 'serial_session.py');
		const stdin = JSON.stringify({ port, timeoutSeconds: SESSION_TIMEOUT_SECONDS, commands });
		const started = Date.now();
		const { stdout } = await this.spawnWithStdin(python, ['-I', script], stdin, (SESSION_TIMEOUT_SECONDS + 15) * 1000);
		const parsed = parseServiceSessionOutput(stdout);
		const elapsedMs = Date.now() - started;
		if (parsed.error || parsed.replies.length !== commands.length) {
			log('[esp32-ota] setup session failed', 'warn', { error: parsed.error ?? 'incomplete', replies: parsed.replies.length, elapsedMs });
			throw new Esp32OtaError('serial');
		}
		log('[esp32-ota] setup session done', 'info', { elapsedMs, ok: parsed.replies.map(reply => reply.ok === true) });
		return parsed.replies;
	}
}
