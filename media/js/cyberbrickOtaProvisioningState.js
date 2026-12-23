/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * CyberBrick OTA provisioning state helper.
 *
 * This UMD boundary keeps message parsing and reducer behavior reusable by the
 * WebView and Node tests. The public API is populated by the OTA story tasks.
 */

(function (root, factory) {
	'use strict';

	const api = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.cyberbrickOtaProvisioningState = api;
	}
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
	'use strict';

	const COUNTED_STEPS = Object.freeze([
		'detect-usb',
		'read-device-id',
		'install-agent',
		'configure-wifi',
		'verify-agent',
		'store-secrets',
	]);
	const COUNTED_STEP_SET = new Set(COUNTED_STEPS);
	const KNOWN_ERROR_CODES = new Set([
		'ok', 'missing-primary-device', 'device-not-paired', 'missing-ota-token', 'missing-address', 'offline', 'identity-mismatch',
		'unsupported-agent', 'agent-outdated', 'agent-health-failed', 'timeout', 'token-rejected', 'invalid-settings', 'workspace-missing',
		'code-empty', 'device-not-found', 'multiple-devices', 'usb-port-missing', 'usb-device-not-cyberbrick', 'mpremote-unavailable',
		'device-id-read-failed', 'device-id-write-failed', 'wifi-scan-timeout', 'wifi-scan-failed', 'agent-install-failed',
		'agent-version-unsupported', 'wifi-connect-failed', 'wifi-auth-failed', 'wifi-timeout', 'agent-unreachable', 'secret-store-failed',
		'provisioning-in-progress', 'provisioning-failed', 'ota-upload-failed', 'ota-cleanup-failed', 'rc-main-patch-failed',
		'upload-timeout', 'write-failed', 'restart-failed', 'network-error', 'unknown', 'agent-upgrade-failed',
		// Add Wi-Fi to a listed board (spec 087)
		'usb-device-mismatch', 'wifi-list-full', 'wifi-not-remembered',
	]);
	const STEP_MESSAGE_KEYS = Object.freeze({
		'detect-usb': 'CYBERBRICK_PROVISION_STEP_DETECT_USB',
		'install-agent': 'CYBERBRICK_PROVISION_STEP_INSTALL_AGENT',
		'configure-wifi': 'CYBERBRICK_PROVISION_STEP_CONFIGURE_WIFI',
		'verify-agent': 'CYBERBRICK_PROVISION_STEP_VERIFY_AGENT',
		'store-secrets': 'CYBERBRICK_PROVISION_STEP_STORE_SECRETS',
	});
	// 主機只在步驟「完成」時回報；畫面要顯示「正在做」的那一步，所以另外準備進行式文字
	const ACTIVE_STEP_MESSAGE_KEYS = Object.freeze({
		'detect-usb': 'CYBERBRICK_PROVISION_STEP_ACTIVE_DETECT_USB',
		'read-device-id': 'CYBERBRICK_PROVISION_STEP_ACTIVE_READ_DEVICE_ID',
		'install-agent': 'CYBERBRICK_PROVISION_STEP_ACTIVE_INSTALL_AGENT',
		'configure-wifi': 'CYBERBRICK_PROVISION_STEP_ACTIVE_CONFIGURE_WIFI',
		'verify-agent': 'CYBERBRICK_PROVISION_STEP_ACTIVE_VERIFY_AGENT',
		'store-secrets': 'CYBERBRICK_PROVISION_STEP_ACTIVE_STORE_SECRETS',
	});
	const FAILED_STEP_MESSAGE_KEYS = Object.freeze({
		'detect-usb': 'CYBERBRICK_PROVISION_STEP_DETECT_USB_FAILED',
		'read-device-id': 'CYBERBRICK_PROVISION_STEP_READ_DEVICE_ID_FAILED',
		'install-agent': 'CYBERBRICK_PROVISION_STEP_INSTALL_AGENT_FAILED',
		'configure-wifi': 'CYBERBRICK_PROVISION_STEP_CONFIGURE_WIFI_FAILED',
		'verify-agent': 'CYBERBRICK_PROVISION_STEP_VERIFY_AGENT_FAILED',
		'store-secrets': 'CYBERBRICK_PROVISION_STEP_STORE_SECRETS_FAILED',
	});

	function isPlainObject(value) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) {
			return false;
		}
		const prototype = Object.getPrototypeOf(value);
		return prototype === Object.prototype || prototype === null;
	}

	function hasOnlyKeys(value, allowedKeys) {
		return Object.keys(value).every(key => allowedKeys.includes(key));
	}

	function sanitizeError(value) {
		if (
			!isPlainObject(value) ||
			!hasOnlyKeys(value, ['code', 'message', 'nextActions']) ||
			!KNOWN_ERROR_CODES.has(value.code) ||
			typeof value.message !== 'string' ||
			!Array.isArray(value.nextActions) ||
			!value.nextActions.every(item => typeof item === 'string')
		) {
			return null;
		}
		return Object.freeze({ code: value.code, message: value.message, nextActions: Object.freeze([...value.nextActions]) });
	}

	function sanitizePairedDevice(value) {
		const allowed = [
			'deviceId', 'friendlyName', 'createdAt', 'updatedAt', 'otaPort', 'protocolVersion', 'lastKnownIp', 'lastSeenAt',
			'lastSuccessfulUploadAt', 'statusSummary', 'agentVersion',
		];
		if (!isPlainObject(value) || !hasOnlyKeys(value, allowed)) {
			return null;
		}
		for (const required of ['deviceId', 'friendlyName', 'createdAt', 'updatedAt']) {
			if (typeof value[required] !== 'string') {
				return null;
			}
		}
		if (!Number.isInteger(value.otaPort) || ![1, 2].includes(value.protocolVersion)) {
			return null;
		}
		for (const optional of ['lastKnownIp', 'lastSeenAt', 'lastSuccessfulUploadAt', 'statusSummary', 'agentVersion']) {
			if (value[optional] !== undefined && typeof value[optional] !== 'string') {
				return null;
			}
		}
		return Object.freeze({ ...value });
	}

	// 板子最近一次的 Wi-Fi 狀態只用來顯示（spec 081 T034）：逐筆照欄位白名單清理，格式不對的那筆直接略過，
	// 不讓整個設定結果被丟掉（#319 讓 buildPanelState 多帶 wifiStatus 後，這裡沒跟上，設定完成會卡在第 6 步）。
	function sanitizeWifiStatus(value) {
		if (!isPlainObject(value)) {
			return null;
		}
		const result = {};
		for (const [deviceId, status] of Object.entries(value)) {
			if (
				!isPlainObject(status) ||
				!hasOnlyKeys(status, ['connected', 'ssid', 'rssi', 'ipAddress', 'source', 'seenAt', 'knownNetworks', 'knownNetworksSeenAt']) ||
				typeof status.connected !== 'boolean' ||
				(status.source !== 'wifi' && status.source !== 'usb') ||
				typeof status.seenAt !== 'string' ||
				(status.ssid !== undefined && typeof status.ssid !== 'string') ||
				(status.ipAddress !== undefined && typeof status.ipAddress !== 'string') ||
				(status.rssi !== undefined && (typeof status.rssi !== 'number' || !Number.isFinite(status.rssi))) ||
				// Remembered Wi-Fi names only (spec 087): at most five strings, never passwords
				(status.knownNetworks !== undefined &&
					(!Array.isArray(status.knownNetworks) ||
						status.knownNetworks.length > 5 ||
						!status.knownNetworks.every(name => typeof name === 'string'))) ||
				(status.knownNetworksSeenAt !== undefined && typeof status.knownNetworksSeenAt !== 'string')
			) {
				continue;
			}
			result[deviceId] = Object.freeze({
				...status,
				...(status.knownNetworks ? { knownNetworks: Object.freeze([...status.knownNetworks]) } : {}),
			});
		}
		return Object.freeze(result);
	}

	function sanitizePanelState(value) {
		if (!isPlainObject(value) || !hasOnlyKeys(value, ['settings', 'secretPresence', 'wifiStatus']) || !isPlainObject(value.settings)) {
			return null;
		}
		const wifiStatus = value.wifiStatus === undefined ? undefined : sanitizeWifiStatus(value.wifiStatus);
		if (value.wifiStatus !== undefined && !wifiStatus) {
			return null;
		}
		const settings = value.settings;
		if (
			!hasOnlyKeys(settings, ['schemaVersion', 'primaryDeviceId', 'pairedDevices']) ||
			settings.schemaVersion !== 2 ||
			(settings.primaryDeviceId !== undefined && typeof settings.primaryDeviceId !== 'string') ||
			!Array.isArray(settings.pairedDevices)
		) {
			return null;
		}
		const pairedDevices = settings.pairedDevices.map(sanitizePairedDevice);
		if (pairedDevices.some(device => device === null) || !isPlainObject(value.secretPresence)) {
			return null;
		}
		const secretPresence = {};
		for (const [deviceId, presence] of Object.entries(value.secretPresence)) {
			if (
				!isPlainObject(presence) ||
				!hasOnlyKeys(presence, ['deviceId', 'wifiPasswordSet', 'otaTokenSet', 'pairingSecretSet']) ||
				typeof presence.deviceId !== 'string' ||
				typeof presence.wifiPasswordSet !== 'boolean' ||
				typeof presence.otaTokenSet !== 'boolean' ||
				typeof presence.pairingSecretSet !== 'boolean'
			) {
				return null;
			}
			secretPresence[deviceId] = Object.freeze({ ...presence });
		}
		return Object.freeze({
			settings: Object.freeze({
				schemaVersion: 2,
				...(settings.primaryDeviceId !== undefined ? { primaryDeviceId: settings.primaryDeviceId } : {}),
				pairedDevices: Object.freeze(pairedDevices),
			}),
			secretPresence: Object.freeze(secretPresence),
			...(wifiStatus ? { wifiStatus } : {}),
		});
	}

	function sanitizeStep(value) {
		if (!isPlainObject(value) || !hasOnlyKeys(value, ['step', 'success', 'deviceId', 'ipAddress', 'error'])) {
			return null;
		}
		if (!COUNTED_STEP_SET.has(value.step) || typeof value.success !== 'boolean') {
			return null;
		}
		if (value.deviceId !== undefined && typeof value.deviceId !== 'string') {
			return null;
		}
		if (value.ipAddress !== undefined && typeof value.ipAddress !== 'string') {
			return null;
		}
		const error = value.error === undefined ? undefined : sanitizeError(value.error);
		if (value.error !== undefined && !error) {
			return null;
		}
		return Object.freeze({
			step: value.step,
			success: value.success,
			...(value.deviceId !== undefined ? { deviceId: value.deviceId } : {}),
			...(value.ipAddress !== undefined ? { ipAddress: value.ipAddress } : {}),
			...(error ? { error } : {}),
		});
	}

	function parseProgressMessage(message, activeRequestId) {
		if (
			!isPlainObject(message) ||
			!hasOnlyKeys(message, ['command', 'requestId', 'success', 'payload']) ||
			message.command !== 'cyberbrickOtaProvisionProgress' ||
			typeof activeRequestId !== 'string' ||
			!activeRequestId ||
			message.requestId !== activeRequestId ||
			message.success !== true
		) {
			return null;
		}
		const payload = sanitizeStep(message.payload);
		return payload ? Object.freeze({ type: 'progress', requestId: activeRequestId, payload }) : null;
	}

	function sanitizeResultPayload(value, success) {
		if (!isPlainObject(value)) {
			return null;
		}
		const allowedKeys = ['status', 'panelState', 'steps', 'device', 'nextUploadMode'];
		if (!hasOnlyKeys(value, allowedKeys) || value.status !== (success ? 'succeeded' : 'failed')) {
			return null;
		}
		const panelState = value.panelState === undefined ? undefined : sanitizePanelState(value.panelState);
		if ((success || value.panelState !== undefined) && !panelState) {
			return null;
		}
		const steps = value.steps === undefined ? undefined : Array.isArray(value.steps) ? value.steps.map(sanitizeStep) : null;
		if (steps === null || steps?.some(step => step === null)) {
			return null;
		}
		const device = value.device === undefined ? undefined : sanitizePairedDevice(value.device);
		if (value.device !== undefined && !device) {
			return null;
		}
		if (value.nextUploadMode !== undefined && value.nextUploadMode !== 'usb') {
			return null;
		}
		return Object.freeze({
			status: value.status,
			...(panelState ? { panelState } : {}),
			...(steps ? { steps: Object.freeze(steps) } : {}),
			...(device ? { device } : {}),
			...(value.nextUploadMode ? { nextUploadMode: 'usb' } : {}),
		});
	}

	function parseResultMessage(message, activeRequestId) {
		if (
			!isPlainObject(message) ||
			!hasOnlyKeys(message, ['command', 'requestId', 'success', 'payload', 'error']) ||
			message.command !== 'cyberbrickOtaProvisionResult' ||
			typeof activeRequestId !== 'string' ||
			!activeRequestId ||
			message.requestId !== activeRequestId ||
			typeof message.success !== 'boolean'
		) {
			return null;
		}
		if (message.success) {
			const payload = sanitizeResultPayload(message.payload, true);
			return payload ? Object.freeze({ type: 'result', requestId: activeRequestId, success: true, status: 'succeeded', payload }) : null;
		}
		const error = sanitizeError(message.error);
		if (!error) {
			return null;
		}
		const payload = message.payload === undefined ? undefined : sanitizeResultPayload(message.payload, false);
		if (message.payload !== undefined && !payload) {
			return null;
		}
		return Object.freeze({ type: 'result', requestId: activeRequestId, success: false, status: 'failed', error, ...(payload ? { payload } : {}) });
	}

	function createInitialState() {
		return {
			status: 'idle',
			activeRequestId: null,
			completedSteps: new Set(),
			steps: new Map(),
			failedStep: null,
			summaryKey: null,
		};
	}

	function getStepMessageKey(payload) {
		if (payload.step === 'read-device-id') {
			if (!payload.success && !payload.error) {
				return 'CYBERBRICK_PROVISION_STEP_READ_DEVICE_ID_CREATING';
			}
			return payload.deviceId
				? 'CYBERBRICK_PROVISION_STEP_READ_DEVICE_ID_CREATED'
				: 'CYBERBRICK_PROVISION_STEP_READ_DEVICE_ID_FOUND';
		}
		if (payload.step === 'configure-wifi' && payload.success && !payload.ipAddress) {
			return 'CYBERBRICK_PROVISION_STEP_CONFIGURE_WIFI_NO_IP';
		}
		return STEP_MESSAGE_KEYS[payload.step] || 'CYBERBRICK_PROVISION_STEP_UNKNOWN';
	}

	function getFailedStepMessageKey(step) {
		return FAILED_STEP_MESSAGE_KEYS[step] || 'CYBERBRICK_PROVISION_STEP_UNKNOWN';
	}

	function reduceState(state, event) {
		if (!state || !event || typeof event !== 'object') {
			return state;
		}
		if (event.type === 'start') {
			if (state.status === 'running' || typeof event.requestId !== 'string' || !event.requestId.trim()) {
				return state;
			}
			return { ...createInitialState(), status: 'running', activeRequestId: event.requestId };
		}
		if (state.status !== 'running' || event.requestId !== state.activeRequestId) {
			return state;
		}
		if (event.type === 'progress') {
			const payload = event.payload;
			if (!payload || !COUNTED_STEP_SET.has(payload.step) || typeof payload.success !== 'boolean') {
				return state;
			}
			const completedSteps = new Set(state.completedSteps);
			if (payload.success) {
				completedSteps.add(payload.step);
			}
			const isFailed = !payload.success && Boolean(payload.error);
			const steps = new Map(state.steps);
			steps.set(payload.step, {
				step: payload.step,
				status: payload.success ? 'succeeded' : isFailed ? 'failed' : 'running',
				messageKey: isFailed ? getFailedStepMessageKey(payload.step) : getStepMessageKey(payload),
				...(payload.deviceId ? { deviceId: payload.deviceId } : {}),
				...(payload.ipAddress ? { ipAddress: payload.ipAddress } : {}),
				...(payload.error?.code ? { errorCode: payload.error.code } : {}),
			});
			return { ...state, completedSteps, steps, failedStep: isFailed ? payload.step : state.failedStep };
		}
		if (event.type === 'result' && typeof event.success === 'boolean') {
			if (event.success && event.status === 'succeeded') {
				const completedSteps = new Set(COUNTED_STEPS);
				const steps = new Map(state.steps);
				COUNTED_STEPS.forEach(step => {
					if (!steps.has(step)) {
						steps.set(step, { step, status: 'succeeded', messageKey: getStepMessageKey({ step, success: true }) });
					}
				});
				return { ...state, status: 'succeeded', activeRequestId: null, completedSteps, steps, failedStep: null, summaryKey: 'CYBERBRICK_PROVISION_SUCCEEDED' };
			}
			if (!event.success && event.status === 'failed') {
				const failedStep = state.failedStep || COUNTED_STEPS.find(step => !state.completedSteps.has(step)) || 'store-secrets';
				const steps = new Map(state.steps);
				if (!steps.has(failedStep) || steps.get(failedStep).status !== 'failed') {
					steps.set(failedStep, {
						step: failedStep,
						status: 'failed',
						messageKey: getFailedStepMessageKey(failedStep),
					});
				}
				return { ...state, status: 'failed', activeRequestId: null, steps, failedStep, summaryKey: 'CYBERBRICK_PROVISION_FAILED' };
			}
		}
		return state;
	}

	/**
	 * 目前要給使用者看的那一步：執行中是第一個還沒完成的步驟，失敗時是失敗的步驟。
	 * 回傳 1 起算的位置與總步數，讓畫面顯示「第 N 步，共 M 步」。
	 */
	function getCurrentStep(state) {
		if (!state || state.status === 'idle') {
			return null;
		}
		const total = COUNTED_STEPS.length;
		if (state.status === 'succeeded') {
			return Object.freeze({ step: null, index: total, total, status: 'succeeded', messageKey: null });
		}
		const step = state.failedStep || COUNTED_STEPS.find(item => !state.completedSteps.has(item)) || COUNTED_STEPS[total - 1];
		const entry = state.steps.get(step);
		let status = 'running';
		let messageKey = ACTIVE_STEP_MESSAGE_KEYS[step];
		if (state.status === 'failed' || entry?.status === 'failed') {
			status = 'failed';
			messageKey = entry?.messageKey || getFailedStepMessageKey(step);
		} else if (entry?.status === 'running') {
			// 例如「正在建立裝置識別碼」：主機已經說明這一步正在做什麼
			messageKey = entry.messageKey;
		}
		return Object.freeze({ step, index: COUNTED_STEPS.indexOf(step) + 1, total, status, messageKey });
	}

	return Object.freeze({
		COUNTED_STEPS,
		ACTIVE_STEP_MESSAGE_KEYS,
		getCurrentStep,
		createInitialState,
		parseProgressMessage,
		parseResultMessage,
		reduceState,
	});
});
