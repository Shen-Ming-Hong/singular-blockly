/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'path';
import { log } from './logging';
import {
	ESP32_OTA_RUNTIME_FILENAME,
	ESP32_OTA_RUNTIME_MARKER,
	Esp32OtaBoard,
	isEsp32OtaBoard,
} from '../types/esp32Ota';

/** The file operations the injector needs (FileService-compatible; injectable for tests). */
export interface Esp32OtaInjectorFileSystem {
	readFile(filePath: string, encoding: 'utf8'): Promise<string>;
	writeFile(filePath: string, content: string): Promise<void>;
	unlink(filePath: string): Promise<void>;
	mkdir(dirPath: string, options: { recursive: true }): Promise<unknown>;
}

export type Esp32OtaInjection = { action: 'write'; content: string } | { action: 'remove' };

/**
 * Decide what src/singular_blockly_ota.cpp should hold for this build (spec 086 FR-004, FR-015).
 * Only a paired ESP32 project gets the runtime; every other build removes a managed copy so
 * switching boards or clearing Wi-Fi upload leaves the program exactly as before.
 */
export function planEsp32OtaInjection(board: string, paired: boolean, runtimeSource: string): Esp32OtaInjection {
	if (!isEsp32OtaBoard(board) || !paired) {
		return { action: 'remove' };
	}
	return { action: 'write', content: renderEsp32OtaRuntime(runtimeSource, board) };
}

/** Insert the board name the runtime reports in /health, right after the managed header. */
export function renderEsp32OtaRuntime(runtimeSource: string, board: Esp32OtaBoard): string {
	if (!runtimeSource.startsWith(ESP32_OTA_RUNTIME_MARKER)) {
		throw new Error('ESP32 OTA runtime source is missing its managed marker');
	}
	const includeAt = runtimeSource.indexOf('#include');
	const head = includeAt >= 0 ? runtimeSource.slice(0, includeAt) : runtimeSource;
	const tail = includeAt >= 0 ? runtimeSource.slice(includeAt) : '';
	return `${head}#define SB_OTA_BOARD "${board}"\n${tail}`;
}

export class Esp32OtaRuntimeInjector {
	constructor(
		private readonly fileSystem: Esp32OtaInjectorFileSystem,
		private readonly loadRuntimeSource: () => Promise<string>
	) {}

	/** Bring src/singular_blockly_ota.cpp in line with the plan; never touches a file we did not write. */
	async apply(workspacePath: string, board: string, paired: boolean): Promise<Esp32OtaInjection['action']> {
		const target = path.join(workspacePath, 'src', ESP32_OTA_RUNTIME_FILENAME);
		const plan = planEsp32OtaInjection(board, paired, paired && isEsp32OtaBoard(board) ? await this.loadRuntimeSource() : ESP32_OTA_RUNTIME_MARKER);
		const existing = await this.readIfPresent(target);
		if (plan.action === 'write') {
			if (existing !== undefined && !existing.startsWith(ESP32_OTA_RUNTIME_MARKER)) {
				throw new Error(`${ESP32_OTA_RUNTIME_FILENAME} exists and was not written by Singular Blockly`);
			}
			if (existing !== plan.content) {
				await this.fileSystem.mkdir(path.dirname(target), { recursive: true });
				await this.fileSystem.writeFile(target, plan.content);
				log('[esp32-ota] Wi-Fi upload runtime written for this build', 'info', { board });
			}
			return 'write';
		}
		if (existing !== undefined && existing.startsWith(ESP32_OTA_RUNTIME_MARKER)) {
			await this.fileSystem.unlink(target);
			log('[esp32-ota] Wi-Fi upload runtime removed from this build', 'info', { board });
		}
		return 'remove';
	}

	private async readIfPresent(filePath: string): Promise<string | undefined> {
		try {
			return await this.fileSystem.readFile(filePath, 'utf8');
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
				return undefined;
			}
			throw error;
		}
	}
}
