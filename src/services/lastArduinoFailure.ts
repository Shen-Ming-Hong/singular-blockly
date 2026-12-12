/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The most recent failed Arduino build or upload in this window, kept in memory
 * only so PlatformIO feedback can say what actually failed. Never persisted, and
 * holds only stages and stable codes, no error text (PRIVACY.md).
 */
export interface LastArduinoFailure {
	at: string;
	board: string;
	mode: string;
	stage: string;
	errorCode: string | null;
	coreSource: string | null;
}

let lastFailure: LastArduinoFailure | null = null;

export function recordArduinoFailure(failure: LastArduinoFailure): void {
	lastFailure = { ...failure };
}

export function clearArduinoFailure(): void {
	lastFailure = null;
}

export function getLastArduinoFailure(): LastArduinoFailure | null {
	return lastFailure;
}
