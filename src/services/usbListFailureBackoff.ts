/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

const FIRST_RETRY_MS = 2000;
const MAX_CHEAP_RETRY_MS = 30_000;
/** 失敗前花了很久（例如重裝執行環境）時，至少再等這麼多倍的時間 */
const COST_MULTIPLIER = 20;
const MAX_COSTLY_RETRY_MS = 5 * 60_000;

/**
 * 背景 USB 偵測連續失敗時的重試間隔：2、4、8、16、30 秒。
 * 序列埠名稱一變（插上或拔掉板子）就立刻重試；使用者自己按重新整理不受限制。
 */
export class UsbListFailureBackoff {
	private failures = 0;
	private retryAt = 0;
	private signature?: string;

	constructor(private readonly now: () => number) {}

	shouldWait(signature: string | undefined): boolean {
		return this.failures > 0 && signature === this.signature && this.now() < this.retryAt;
	}

	recordFailure(signature: string | undefined, startedAt: number): void {
		const endedAt = this.now();
		const cheapDelay = Math.min(FIRST_RETRY_MS * 2 ** this.failures, MAX_CHEAP_RETRY_MS);
		const costlyDelay = Math.min((endedAt - startedAt) * COST_MULTIPLIER, MAX_COSTLY_RETRY_MS);
		this.failures += 1;
		this.signature = signature;
		this.retryAt = endedAt + Math.max(cheapDelay, costlyDelay);
	}

	reset(): void {
		this.failures = 0;
	}
}
