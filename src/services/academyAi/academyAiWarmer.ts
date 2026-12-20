/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Node's `fetch` (undici, also behind VS Code's proxy-aware wrapper) closes a connection that has
 * been idle for 4 s when the server sends no `Keep-Alive` hint, and Cloudflare sends none. The next
 * suggestion then pays a new TCP and TLS handshake (about 0.4 s for students, platform 2026-12-20).
 * A request is sent before the connection has been idle this long.
 */
export const WARM_IDLE_MS = 3000;
/** Keeps the connection open for this long after the last edit or after a Python editor is focused. */
export const WARM_WINDOW_MS = 60 * 1000;

export interface AcademyWarmerHost {
	/** Signed in, suggestions allowed now, a Python editor active and the window focused. */
	isActive(): boolean;
	/** How long the connection has been idle; 0 while a request is in flight. */
	idleMs(): number;
	/** Sends one request that carries no token and no code; never rejects. */
	warm(): Promise<void>;
}

/**
 * Opens the connection when a Python editor is focused and keeps it open while the student is
 * working, so a suggestion reuses it instead of opening a new one. Stops 60 s after the last edit.
 */
export class AcademyAiConnectionWarmer {
	private lastEditAt = Number.NEGATIVE_INFINITY;
	private timer?: ReturnType<typeof setTimeout>;
	private warming = false;
	private disposed = false;

	constructor(
		private readonly host: AcademyWarmerHost,
		private readonly now: () => number = Date.now,
		private readonly setTimer: (callback: () => void, ms: number) => ReturnType<typeof setTimeout> = (callback, ms) => {
			const timer = setTimeout(callback, ms);
			// Never keeps the extension host alive on its own.
			timer.unref?.();
			return timer;
		},
		private readonly clearTimer: (timer: ReturnType<typeof setTimeout>) => void = clearTimeout
	) {}

	/** A Python editor was opened or focused, or the window came back into focus on one. */
	onEditorActivated(): void {
		this.touch();
	}

	/** The student edited the active Python file. */
	onEdit(): void {
		this.touch();
	}

	private touch(): void {
		if (this.disposed) {return;}
		this.lastEditAt = this.now();
		this.tick();
	}

	private tick(): void {
		this.cancelTimer();
		if (this.disposed || this.warming || !this.host.isActive()) {return;}
		if (this.now() - this.lastEditAt >= WARM_WINDOW_MS) {return;}
		const idle = this.host.idleMs();
		if (idle < WARM_IDLE_MS) {
			this.timer = this.setTimer(() => this.tick(), WARM_IDLE_MS - idle);
			return;
		}
		this.warming = true;
		void this.host.warm().finally(() => {
			this.warming = false;
			this.tick();
		});
	}

	private cancelTimer(): void {
		if (this.timer !== undefined) {this.clearTimer(this.timer);}
		this.timer = undefined;
	}

	dispose(): void {
		this.disposed = true;
		this.cancelTimer();
	}
}
