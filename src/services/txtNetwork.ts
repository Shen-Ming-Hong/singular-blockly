/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as net from 'net';

/** 區網內的 TXT 幾毫秒就接起連線；這段時間沒接起來就是不在線（關機、沒電、Wi-Fi 斷了）。 */
export const TXT_TCP_CONNECT_TIMEOUT_MS = 5000;
/** TXT 上的 HTTP 服務只回小 JSON；沒有期限時 fetch 會等 300 秒才放棄。 */
export const TXT_HTTP_TIMEOUT_MS = 5000;

const TXT_SSH_PORT = 22;

function openTcpSocket(host: string, port: number, timeoutMs: number): Promise<net.Socket> {
	return new Promise((resolve, reject) => {
		const socket = net.connect({ host, port });
		const cleanup = () => {
			clearTimeout(timer);
			socket.off('connect', onConnect);
			socket.off('error', onError);
		};
		const onConnect = () => {
			cleanup();
			resolve(socket);
		};
		const onError = (error: Error) => {
			cleanup();
			reject(error);
		};
		const timer = setTimeout(() => {
			cleanup();
			socket.destroy();
			reject(Object.assign(new Error(`TXT did not answer at ${host} within ${timeoutMs / 1000} seconds`), { code: 'ETIMEDOUT' }));
		}, timeoutMs);
		socket.once('connect', onConnect);
		socket.once('error', onError);
	});
}

/**
 * 連上 TXT 的 SSH：先用短期限建立 TCP 連線，再把同一條連線交給 SSH。
 * `readyTimeout`（30 秒）是留給 TXT 螢幕上的登入確認，板子不在線時不必等那麼久。
 */
export async function connectTxtSsh<T extends { host: string; readyTimeout?: number }>(
	connect: (config: T & { sock: net.Socket }) => Promise<unknown>,
	config: T,
	options: { port?: number; timeoutMs?: number } = {}
): Promise<void> {
	const sock = await openTcpSocket(config.host, options.port ?? TXT_SSH_PORT, options.timeoutMs ?? TXT_TCP_CONNECT_TIMEOUT_MS);
	try {
		await connect({ ...config, sock });
	} catch (error) {
		sock.destroy();
		throw error;
	}
}
