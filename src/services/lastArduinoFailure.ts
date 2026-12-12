/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The most recent failed Arduino build or upload in this window, kept in memory
 * only so PlatformIO feedback can say what actually failed. Never persisted.
 */
export interface LastArduinoFailure {
	at: string;
	board: string;
	mode: string;
	stage: string;
	message: string;
	details: string;
	errorCode: string | null;
	coreSource: string | null;
}

let lastFailure: LastArduinoFailure | null = null;

export function recordArduinoFailure(failure: LastArduinoFailure): void {
	lastFailure = {
		...failure,
		message: failure.message.slice(0, 500),
		details: failure.details.slice(0, 1000),
	};
}

export function clearArduinoFailure(): void {
	lastFailure = null;
}

export function getLastArduinoFailure(): LastArduinoFailure | null {
	return lastFailure;
}
