import assert = require('assert');
import { describe, it } from 'mocha';
import { CYBERBRICK_UPLOAD_SETTINGS_KEY } from '../../types/cyberbrickUpload';
import { assertContainsAll, assertDoesNotContainAny, extractFunctionBody, readWorkspaceFile } from './cyberbrickUploadTestUtils';

const htmlPath = 'media/html/blocklyEdit.html';
const scriptPath = 'media/js/blocklyEdit.js';
const cssPath = 'media/css/blocklyEdit.css';
const manifestPath = 'package.json';

describe('CyberBrick upload settings WebView contract', () => {
	it('renders one theme-aware progress surface for determinate setup and indeterminate cleanup', () => {
		const html = readWorkspaceFile(htmlPath);
		const css = readWorkspaceFile(cssPath);
		assertContainsAll(
			html,
			[
				'id="cyberbrickProvisioningStatus"',
				'id="cyberbrickProvisioningProgressLabel"',
				'id="cyberbrickProvisioningIcon"',
				'id="cyberbrickProvisioningProgressbar"',
				'role="progressbar"',
				'aria-valuemin="0"',
				'aria-valuemax="6"',
				'aria-valuenow="0"',
				'aria-labelledby="cyberbrickProvisioningProgressLabel"',
				'id="cyberbrickProvisioningSegments"',
				'id="cyberbrickProvisioningStage"',
				'id="cyberbrickProvisioningStepCount"',
				'id="cyberbrickProvisioningStepText"',
				'id="cyberbrickProvisioningElapsed"',
				'id="cyberbrickProvisioningKeepConnected"',
			],
			'CyberBrick child-friendly progress markup'
		);
		const card = html.slice(html.indexOf('id="cyberbrickProvisioningStatus"'), html.indexOf('id="cyberbrickProvisioningToggle"'));
		const cardOpenTag = card.slice(0, card.indexOf('>'));
		assert(!cardOpenTag.includes('aria-live'), 'the whole card must not be a live region, or the ticking timer is re-read every second');
		const stage = card.slice(card.indexOf('id="cyberbrickProvisioningStage"'));
		assert(/^[^>]*role="status"[^>]*aria-live="polite"/.test(stage), 'only the step text announces changes (WCAG 4.1.3)');
		assert(/id="cyberbrickProvisioningElapsed"[^>]*aria-hidden="true"/.test(card), 'the elapsed timer must not be announced every second');
		assertContainsAll(
			css,
			[
				'.cyberbrick-provisioning-progress-card',
				'.cyberbrick-provisioning-segment',
				".cyberbrick-provisioning-segment[data-state='done']",
				".cyberbrick-provisioning-segment[data-state='active']::after",
				".cyberbrick-provisioning-segment[data-state='failed']",
				'animation: cyberbrick-progress-indeterminate',
				'animation: cyberbrick-provisioning-spin',
				'.cyberbrick-provisioning-progress-card.running',
				'.cyberbrick-provisioning-progress-card.succeeded',
				'.cyberbrick-provisioning-progress-card.failed',
				'.cyberbrick-provisioning-elapsed',
				'@media (prefers-reduced-motion: reduce)',
				'@media (forced-colors: active)',
				'var(--editor-focus-ring)',
			],
			'CyberBrick progress styling'
		);
		const reducedMotion = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)', css.indexOf('.cyberbrick-provisioning-progress-card')));
		assert(
			/\.cyberbrick-provisioning-segment\[data-state='active'\]::after\s*\{[^}]*animation: none/.test(reducedMotion),
			'reduced motion must stop the flowing segment but keep it visible'
		);
		assert(
			html.indexOf('id="cyberbrickProvisioningStatus"') < html.indexOf('id="cyberbrickProvisioningToggle"') &&
				html.indexOf('id="cyberbrickProvisioningStatus"') < html.indexOf('id="cyberbrickAdvancedToggle"'),
			'shared progress should sit outside and before both operation accordions'
		);
		assert(!css.includes('var(--button-primary-bg)'), 'progress fill must not rely on an undefined theme token');
		assert(!card.includes('%'), 'student-facing progress must not show a percentage');
	});

	it('starts and preserves reducer state while disabling every conflicting provisioning control', () => {
		const script = readWorkspaceFile(scriptPath);
		assertContainsAll(
			script,
			[
				'otaProvisioningState',
				'createInitialState()',
				"type: 'start'",
				'setCyberBrickProvisioningControlsDisabled',
				'cyberbrickUsbPortSelect',
				'cyberbrickRefreshUsbPorts',
				'cyberbrickFriendlyNameInput',
				'cyberbrickWifiSsidSelect',
				'cyberbrickWifiScanButton',
				'cyberbrickWifiPasswordInput',
				'cyberbrickWifiPasswordToggle',
				'cyberbrickProvisionButton',
				'cyberbrickOtaCleanupButton',
				'.cyberbrick-paired-device-actions button',
				"CYBERBRICK_PROVISION_RUNNING",
				"CYBERBRICK_PROVISION_KEEP_CONNECTED",
			],
			'CyberBrick running state and control lock'
		);
		const requestBody = extractFunctionBody(script, 'sendCyberBrickProvisionRequest');
		assert(extractFunctionBody(script, 'requestCyberBrickOtaProvisioning').includes('sendCyberBrickProvisionRequest('), 'the form goes through the shared sender');
		assert(requestBody.indexOf("type: 'start'") < requestBody.indexOf("command: 'cyberbrickOtaProvisionRequest'"), 'empty progress must render before postMessage');
		assertContainsAll(
			extractFunctionBody(script, 'renderCyberBrickProvisioningProgress'),
			[
				'activeProgressOperation',
				'cleanupProgressStatus',
				"progressbar.removeAttribute('aria-valuenow')",
				"progressbar.setAttribute('aria-busy', 'true')",
				"progressbar.setAttribute('aria-valuemax', String(steps.length))",
				'getCurrentStep(state)',
				'CYBERBRICK_PROVISION_STEP_COUNT',
				'syncCyberBrickProvisioningElapsedTimer',
			],
			'shared determinate and indeterminate progress behavior'
		);
		const pairedDevicesBody = extractFunctionBody(script, 'renderCyberBrickPairedDevices');
		assertContainsAll(
			pairedDevicesBody,
			["applyCyberBrickProvisioningAutoView('empty')", "provisioningStatus === 'running' || provisioningStatus === 'failed' ? 'provisioning' : 'list'"],
			'CyberBrick terminal progress visibility'
		);
		assert(pairedDevicesBody.includes('if (cyberBrickLastProvisionRequest?.switching)'), 'switching to a remembered Wi-Fi stays on the list (spec 087 FR-013)');
		assertContainsAll(
			extractFunctionBody(script, 'switchCyberBrickWifi'),
			["wifiPassword: ''", 'expectedDeviceId: deviceId', 'useRemembered: true'],
			'switching sends no password and is bound to one CyberBrick'
		);
		assertDoesNotContainAny(
			pairedDevicesBody,
			['closeCyberBrickProvisioningAccordion();', 'openCyberBrickProvisioningAccordion();'],
			're-rendering the list must not force the add form open or closed'
		);
	});

	it('marks the board that will actually receive the next upload: USB first, then the Wi-Fi target', () => {
		const script = readWorkspaceFile(scriptPath);
		const routeOf = (state: Record<string, unknown>, usbMap: Map<string, string>) =>
			new Function(
				'cyberBrickUploadSettingsState',
				'cyberBrickUsbDeviceByPort',
				`${extractFunctionBody(script, 'getCyberBrickUploadRoute')}\nreturn getCyberBrickUploadRoute();`
			)(state, usbMap) as { via: string; deviceId: string };
		const settings = { primaryDeviceId: 'd519', pairedDevices: [{ deviceId: 'd519' }, { deviceId: 'b700' }] };
		assert.deepStrictEqual(routeOf({ settings, usbPorts: [] }, new Map()), { via: 'wifi', deviceId: 'd519' }, 'no USB: Wi-Fi target');
		assert.deepStrictEqual(
			routeOf({ settings, usbPorts: [{ path: '/dev/a' }], autoDetectedUsbPort: '/dev/a' }, new Map([['/dev/a', 'b700']])),
			{ via: 'usb', deviceId: 'b700' },
			'USB plugged in: the USB board, not the remembered Wi-Fi target'
		);
		assert.deepStrictEqual(
			routeOf({ settings, usbPorts: [{ path: '/dev/a' }], autoDetectedUsbPort: '/dev/a' }, new Map([['/dev/a', 'unknown']])),
			{ via: 'usb', deviceId: '' },
			'an unknown USB board still wins over Wi-Fi, but no card is marked'
		);

		const render = extractFunctionBody(script, 'renderCyberBrickPairedDevices');
		assertContainsAll(
			render,
			['getCyberBrickUploadRoute()', "'CYBERBRICK_USB_TARGET'", "'CYBERBRICK_SELECTED_TARGET'", "'CYBERBRICK_WIFI_TARGET_USB_HINT'", "route.via === 'usb' ? isUsbTarget : isSelected"],
			'cards label the USB board and the Wi-Fi target separately'
		);
		assert(
			extractFunctionBody(script, 'getCyberBrickToolbarStatus').includes('getCyberBrickUploadRoute().deviceId'),
			'the toolbar tooltip names the USB board while USB is plugged in'
		);
	});

	it('runs one Wi-Fi scan at a time and shows a translated failure', () => {
		const script = readWorkspaceFile(scriptPath);
		const request = extractFunctionBody(script, 'requestCyberBrickWifiScan');
		assertContainsAll(
			request,
			['cyberBrickWifiScanRequestId && Date.now() - cyberBrickWifiScanStartedAt < CYBERBRICK_WIFI_SCAN_STALE_MS', 'setCyberBrickWifiScanBusy(true)'],
			'a second scan is not sent while one is running'
		);
		const result = extractFunctionBody(script, 'handleCyberBrickWifiScanResult');
		assertContainsAll(result, ["cyberBrickWifiScanRequestId = ''", 'setCyberBrickWifiScanBusy(false)', "'CYBERBRICK_WIFI_SCAN_FAILED'"], 'scan result releases the lock');
		assert(!result.includes('toast.show(message.error.message'), 'the untranslated Host error text is not shown');
	});

	it('keeps the add form open while live status polling re-renders the paired list', () => {
		const script = readWorkspaceFile(scriptPath);
		assert(
			extractFunctionBody(script, 'openCyberBrickUploadSettingsModal').includes('resetCyberBrickProvisioningAutoView();'),
			'opening the dialog decides the default view again'
		);
		const calls: string[] = [];
		const harness = new Function(
			'closeCyberBrickProvisioningAccordion',
			'openCyberBrickProvisioningAccordion',
			[
				"let cyberBrickProvisioningAutoView = '';",
				extractFunctionBody(script, 'resetCyberBrickProvisioningAutoView'),
				extractFunctionBody(script, 'applyCyberBrickProvisioningAutoView'),
				'return { reset: resetCyberBrickProvisioningAutoView, apply: applyCyberBrickProvisioningAutoView };',
			].join('\n')
		)(
			() => calls.push('close'),
			() => calls.push('open')
		) as { reset: () => void; apply: (view: string) => void };

		harness.reset();
		harness.apply('list');
		assert.deepStrictEqual(calls, ['close'], 'a dialog with saved boards starts on the list');
		// 使用者按「新增 CyberBrick 無線上傳」後，即時狀態輪詢每幾秒重畫一次清單
		for (let tick = 0; tick < 5; tick++) {
			harness.apply('list');
		}
		assert.deepStrictEqual(calls, ['close'], 'polling must not send the user back to the list');
		harness.apply('provisioning');
		harness.apply('provisioning');
		assert.deepStrictEqual(calls, ['close', 'open'], 'starting setup shows the form once');
		harness.apply('list');
		harness.reset();
		harness.apply('list');
		assert.deepStrictEqual(calls, ['close', 'open', 'close', 'close'], 'reopening the dialog starts on the list again');
	});

	it('switches the Wi-Fi target only when exactly one other board is online (Ray 2026-12-02, option A)', () => {
		const script = readWorkspaceFile(scriptPath);
		assert(extractFunctionBody(script, 'setCyberBrickLiveConnection').includes('maybeAutoSwitchCyberBrickWifiTarget();'));
		const switchBody = extractFunctionBody(script, 'maybeAutoSwitchCyberBrickWifiTarget');
		assertContainsAll(
			switchBody,
			['saveCyberBrickPrimaryDevice(next.deviceId, cyberBrickAutoSwitchSave.requestId)', "'CYBERBRICK_AUTO_SWITCHED_TARGET'", 'uploadState.isUploading'],
			'auto switch saves and tells the user'
		);
		const savedBody = extractFunctionBody(script, 'handleCyberBrickUploadSettingsSaved');
		const autoBranch = savedBody.indexOf('message.requestId === cyberBrickAutoSwitchSave.requestId');
		assert(
			autoBranch >= 0 && savedBody.indexOf('return;', autoBranch) < savedBody.indexOf('closeCyberBrickUploadSettingsModal();'),
			'an automatic switch shows its own notice and keeps the dialog open'
		);
		assert(extractFunctionBody(script, 'tickCyberBrickToolbarStatus').includes("if (status.key === 'lost')"), 'a lost target makes the toolbar check the other boards');
		const pick = new Function(
			'CYBERBRICK_AUTO_SWITCH_FRESH_MS',
			`${extractFunctionBody(script, 'pickCyberBrickAutoSwitchTarget')}\nreturn pickCyberBrickAutoSwitchTarget;`
		)(15000) as (settings: unknown, usbPorts: unknown[], live: Map<string, string>, checkedAt: Map<string, number>, now: number) => { deviceId: string } | null;
		const settings = {
			primaryDeviceId: 'd519',
			pairedDevices: [
				{ deviceId: 'd519', lastKnownIp: '192.0.2.1' },
				{ deviceId: 'b700', lastKnownIp: '192.0.2.2' },
				{ deviceId: 'c300', lastKnownIp: '192.0.2.3' },
			],
		};
		const now = 100000;
		const fresh = new Map([['d519', now - 1000], ['b700', now - 1000], ['c300', now - 1000]]);
		const live = (b700: string, c300: string, d519 = 'not-found') => new Map([['d519', d519], ['b700', b700], ['c300', c300]]);
		assert.strictEqual(pick(settings, [], live('wifi', 'not-found'), fresh, now)?.deviceId, 'b700', 'the one online board becomes the target');
		assert.strictEqual(pick(settings, [], live('wifi', 'wifi'), fresh, now), null, 'two online boards: do not guess');
		assert.strictEqual(pick(settings, [], live('wifi', 'checking'), fresh, now), null, 'wait until every board is checked');
		assert.strictEqual(pick(settings, [], live('wifi', ''), fresh, now), null, 'an unchecked board could also be online');
		assert.strictEqual(pick(settings, [], live('wifi', 'not-found', 'checking'), fresh, now), null, 'the target is not confirmed lost yet');
		assert.strictEqual(pick(settings, [], live('wifi', 'not-found', 'wifi'), fresh, now), null, 'an online target stays');
		assert.strictEqual(pick(settings, [{ path: '/dev/cu.usbmodem1' }], live('wifi', 'not-found'), fresh, now), null, 'USB uploads ignore the Wi-Fi target');
		const stale = new Map(fresh);
		stale.set('c300', now - 60000);
		assert.strictEqual(pick(settings, [], live('wifi', 'not-found'), stale, now), null, 'an old answer from another board does not count');
		assert.strictEqual(
			pick({ ...settings, pairedDevices: settings.pairedDevices.slice(0, 1) }, [], live('wifi', 'not-found'), fresh, now),
			null,
			'a single board has nothing to switch to'
		);
	});

	it('drops a Wi-Fi check that never answered so the toolbar keeps asking after a reconnect (Ray 2026-12-05)', () => {
		const script = readWorkspaceFile(scriptPath);
		const requests = new Map<string, { deviceId: string; attempt: number; requestedAt: number }>();
		const hasPending = new Function(
			'cyberBrickWifiCheckRequests',
			'CYBERBRICK_WIFI_CHECK_STALE_MS',
			`${extractFunctionBody(script, 'hasPendingCyberBrickWifiCheck')}\nreturn hasPendingCyberBrickWifiCheck;`
		)(requests, 8000) as (deviceId: string, now: number) => boolean;
		requests.set('r1', { deviceId: 'd519', attempt: 2, requestedAt: 1000 });
		assert.strictEqual(hasPending('d519', 5000), true, 'a fresh check is still waiting');
		assert.strictEqual(hasPending('b700', 5000), false, 'other boards are not blocked');
		assert.strictEqual(hasPending('d519', 9000), false, 'a check with no answer for 8 seconds no longer blocks the next one');
		assert.strictEqual(requests.size, 0, 'the lost check is forgotten, so a late answer is ignored');
		assert(
			extractFunctionBody(script, 'requestCyberBrickWifiStatusCheck').includes('requestedAt: Date.now()'),
			'every check records when it was sent'
		);
	});

	it('retries soon after the OS refuses a lost board instantly instead of waiting the slow interval (Ray 2026-12-05)', () => {
		const script = readWorkspaceFile(scriptPath);
		const interval = new Function(
			'CYBERBRICK_TOOLBAR_WIFI_LOST_FAST_MS',
			'CYBERBRICK_TOOLBAR_WIFI_LOST_SLOW_MS',
			'CYBERBRICK_TOOLBAR_LOST_FAST_WINDOW_MS',
			`${extractFunctionBody(script, 'getCyberBrickLostCheckInterval')}\nreturn getCyberBrickLostCheckInterval;`
		)(2000, 10000, 60000) as (lostForMs: number, refusedInstantly: boolean) => number;
		assert.strictEqual(interval(10000, false), 2000, 'first minute: every 2 seconds');
		assert.strictEqual(interval(120000, false), 10000, 'a real probe that timed out: slow interval');
		assert.strictEqual(interval(120000, true), 2000, 'an instant refusal sent nothing, so ask again soon');
		const instant = new Function(
			'CYBERBRICK_WIFI_INSTANT_REFUSAL_MS',
			`${extractFunctionBody(script, 'isCyberBrickWifiInstantRefusal')}\nreturn isCyberBrickWifiInstantRefusal;`
		)(300) as (reachable: boolean, requestedAt: number | undefined, now: number) => boolean;
		assert.strictEqual(instant(false, 1000, 1010), true, 'macOS host-down refusal comes back in milliseconds');
		assert.strictEqual(instant(false, 1000, 2600), false, 'a 1.5 second timeout was a real probe');
		assert.strictEqual(instant(true, 1000, 1010), false, 'success is not a refusal');
		assert(extractFunctionBody(script, 'tickCyberBrickToolbarStatus').includes('getCyberBrickLostCheckInterval('));
		assert(extractFunctionBody(script, 'handleCyberBrickWifiStatusCheckResult').includes('cyberBrickWifiRefusedInstantly.set('));
	});

	it('returns to the board list when the dialog reopens after a successful setup (Ray 2026-12-02)', () => {
		const script = readWorkspaceFile(scriptPath);
		const openBody = extractFunctionBody(script, 'openCyberBrickUploadSettingsModal');
		assert(
			openBody.indexOf('clearFinishedCyberBrickProvisioning();') >= 0 &&
				openBody.indexOf('clearFinishedCyberBrickProvisioning();') < openBody.indexOf('renderCyberBrickUploadSettings();'),
			'opening the dialog clears a finished setup before rendering'
		);
		assert(extractFunctionBody(script, 'backToCyberBrickListFromDone').includes('clearFinishedCyberBrickProvisioning();'));
		assert(extractFunctionBody(script, 'finishCyberBrickProvisioningAndUpload').includes('clearFinishedCyberBrickProvisioning();'));
		const state = { otaProvisioningState: { status: 'succeeded' } as { status: string } };
		let renders = 0;
		const clear = new Function(
			'cyberBrickUploadSettingsState',
			'window',
			'renderCyberBrickProvisioningProgress',
			`${extractFunctionBody(script, 'clearFinishedCyberBrickProvisioning')}\nreturn clearFinishedCyberBrickProvisioning;`
		)(state, { cyberbrickOtaProvisioningState: { createInitialState: () => ({ status: 'idle' }) } }, () => renders++) as () => void;
		clear();
		assert.strictEqual(state.otaProvisioningState.status, 'idle', 'a finished setup goes back to idle');
		assert.strictEqual(renders, 1, 'the old success progress card is cleared');
		for (const status of ['running', 'failed']) {
			state.otaProvisioningState = { status };
			clear();
			assert.strictEqual(state.otaProvisioningState.status, status, `${status} setup is kept`);
		}
	});

	it('parses Host messages before reducing and clears the Wi-Fi password only after valid success', () => {
		const script = readWorkspaceFile(scriptPath);
		assertContainsAll(
			extractFunctionBody(script, 'handleCyberBrickOtaProvisionProgress'),
			['parseProgressMessage', 'reduceState', 'renderCyberBrickProvisioningProgress'],
			'validated provisioning progress'
		);
		const resultBody = extractFunctionBody(script, 'handleCyberBrickOtaProvisionResult');
		assertContainsAll(
			resultBody,
			['parseResultMessage', 'reduceState', 'clearCyberBrickWifiPasswordInput', 'setCyberBrickProvisioningControlsDisabled(false)'],
			'validated provisioning result'
		);
		const successIndex = resultBody.indexOf('if (parsed.success)');
		const clearIndex = resultBody.indexOf('clearCyberBrickWifiPasswordInput');
		const failureIndex = resultBody.indexOf('CYBERBRICK_PROVISION_FAILED');
		assert(successIndex >= 0 && clearIndex > successIndex && clearIndex < failureIndex, 'password clearing must stay in the valid success branch');
	});

	it('declares a CyberBrick-only gear button and upload mode modal', () => {
		const html = readWorkspaceFile(htmlPath);

		assertContainsAll(
			html,
			[
				'id="cyberbrickUploadSettingsContainer"',
				'id="cyberbrickUploadSettingsButton"',
				'aria-controls="cyberbrickUploadSettingsModal"',
				'id="cyberbrickUploadSettingsModal"',
				'id="cyberbrickProvisioningToggle"',
				'id="cyberbrickAdvancedToggle"',
			],
			'CyberBrick upload settings markup'
		);
	});

	it('loads and saves settings through explicit WebView messages only', () => {
		const script = readWorkspaceFile(scriptPath);

		assertContainsAll(
			script,
			[
				'const cyberBrickUploadSettingsState',
				"command: 'cyberbrickUploadSettingsLoad'",
				"command: 'cyberbrickUploadSettingsSave'",
				"case 'cyberbrickUploadSettingsLoaded'",
				"case 'cyberbrickUploadSettingsSaved'",
			],
			'CyberBrick upload settings WebView messages'
		);

		assertDoesNotContainAny(
			extractFunctionBody(script, 'applyCyberBrickUploadPanelState'),
			['wifiPassword', 'otaToken', 'pairingSecret'],
			'sanitized CyberBrick panel state renderer'
		);
	});

	it('keeps USB upload flow intact as the single automatic route', () => {
		const script = readWorkspaceFile(scriptPath);
		const uploadBody = extractFunctionBody(script, 'handleUploadClick');

		assert(uploadBody.includes("command: 'requestUpload'"), 'USB/default branch should preserve existing requestUpload flow');
	});

	it('uses CyberBrick-specific styles instead of TXT modal classes', () => {
		const css = readWorkspaceFile(cssPath);

		assertContainsAll(
			css,
			['.cyberbrick-upload-settings-switch', '#cyberbrickUploadSettingsButton', '.cyberbrick-upload-modal-content'],
			'CyberBrick upload settings CSS'
		);
		assert(!css.includes('.cyberbrick-upload-modal-content.txt-'), 'CyberBrick modal styles must not depend on TXT classes');
	});

	it('declares provisioning and paired-device controls without password re-rendering', () => {
		const html = readWorkspaceFile(htmlPath);
		const script = readWorkspaceFile(scriptPath);

		assertContainsAll(
			html,
			[
				'id="cyberbrickPairedDevicesList"',
				'id="cyberbrickUsbPortSelect"',
				'id="cyberbrickWifiSsidSelect"',
				'id="cyberbrickWifiPasswordInput"',
				'id="cyberbrickWifiPasswordToggle"',
				'aria-pressed="false"',
				'cyberbrick-password-eye-open',
				'cyberbrick-password-eye-closed',
				'id="cyberbrickProvisionButton"',
				'id="cyberbrickOtaCleanupButton"',
				'id="cyberbrickProvisioningBody"',
				'id="cyberbrickAdvancedBody"',
			],
			'CyberBrick provisioning markup'
		);
		assertDoesNotContainAny(
			html,
			['Start USB Setup', 'list="cyberbrickWifiSsidOptions"', '<datalist id="cyberbrickWifiSsidOptions"', 'id="cyberbrickWifiSsidInput"'],
			'CyberBrick provisioning fallback text'
		);
		assertContainsAll(script, ['Set Up Wireless Upload', 'CYBERBRICK_PROVISION_BUTTON'], 'CyberBrick provisioning fallback labels');
		assertDoesNotContainAny(
			script,
			[
				'Start USB Setup',
				'Use USB setup below',
				'after USB setup',
				'CYBERBRICK_WIFI_MANUAL_VALUE',
				'CYBERBRICK_WIFI_SSID_MANUAL_OPTION',
				'cyberbrickWifiSsidInput',
				'getCyberBrickManualWifiSsidText',
				'syncCyberBrickWifiSsidManualInput',
			],
			'CyberBrick provisioning runtime fallback text'
		);
		assertContainsAll(
			script,
			[
				"command: 'cyberbrickWifiScanRequest'",
				"command: 'cyberbrickOtaProvisionRequest'",
				"command: 'cyberbrickPairedDeviceDeleteRequest'",
				"command: 'cyberbrickOtaCleanupRequest'",
				"case 'cyberbrickOtaCleanupResult'",
				'cyberbrickWifiSsidSelect',
				'CYBERBRICK_WIFI_SSID_EMPTY_PLACEHOLDER',
				'getSelectedCyberBrickWifiSsid',
				'toggleCyberBrickWifiPasswordVisibility',
				'updateCyberBrickWifiPasswordToggleState',
				'clearCyberBrickWifiPasswordInput',
				'CYBERBRICK_WIFI_PASSWORD_SHOW',
				'CYBERBRICK_WIFI_PASSWORD_HIDE',
				'selectFirstCyberBrickWifiSsidFromScan',
				'getCyberBrickShortDeviceLabel',
				'primaryDeviceId',
			],
			'CyberBrick provisioning/paired-device behavior'
		);
		assertContainsAll(
			extractFunctionBody(script, 'handleCyberBrickWifiScanResult'),
			['selectFirstCyberBrickWifiSsidFromScan', 'message.success'],
			'Wi-Fi scan result should preselect the first scanned SSID after successful scans'
		);
		assertContainsAll(
			extractFunctionBody(script, 'renderCyberBrickWifiNetworks'),
			['getCyberBrickWifiEmptyPlaceholderText()', 'placeholder.disabled = true', "placeholder.value = ''"],
			'Wi-Fi SSID dropdown should show a disabled empty-scan placeholder instead of manual fallback'
		);
		const provisionProgressBody = extractFunctionBody(script, 'renderCyberBrickProvisioningProgress');
		assertContainsAll(
			provisionProgressBody,
			['getCyberBrickProvisioningStepText(current.messageKey)', "status === 'running'"],
			'OTA setup progress should use reducer-provided localized step keys'
		);
		assertDoesNotContainAny(
			provisionProgressBody,
			['step.message || step.step'],
			'OTA setup progress should not render backend English messages directly'
		);
		assertContainsAll(
			script.slice(script.indexOf('const CYBERBRICK_PROVISION_STEP_FALLBACKS'), script.indexOf('function getCyberBrickProvisioningStepText')),
			[
				'CYBERBRICK_PROVISION_STEP_ACTIVE_DETECT_USB',
				'CYBERBRICK_PROVISION_STEP_ACTIVE_READ_DEVICE_ID',
				'CYBERBRICK_PROVISION_STEP_READ_DEVICE_ID_CREATING',
				'CYBERBRICK_PROVISION_STEP_ACTIVE_INSTALL_AGENT',
				'CYBERBRICK_PROVISION_STEP_ACTIVE_CONFIGURE_WIFI',
				'CYBERBRICK_PROVISION_STEP_ACTIVE_VERIFY_AGENT',
				'CYBERBRICK_PROVISION_STEP_ACTIVE_STORE_SECRETS',
				'CYBERBRICK_PROVISION_STEP_DETECT_USB_FAILED',
				'CYBERBRICK_PROVISION_STEP_READ_DEVICE_ID_FAILED',
				'CYBERBRICK_PROVISION_STEP_INSTALL_AGENT_FAILED',
				'CYBERBRICK_PROVISION_STEP_CONFIGURE_WIFI_FAILED',
				'CYBERBRICK_PROVISION_STEP_VERIFY_AGENT_FAILED',
				'CYBERBRICK_PROVISION_STEP_STORE_SECRETS_FAILED',
			],
			'OTA setup progress step messages should be localized by step code'
		);
		const provisionResultBody = extractFunctionBody(script, 'handleCyberBrickOtaProvisionResult');
		assertContainsAll(
			provisionResultBody,
			['CYBERBRICK_PROVISION_SUCCEEDED', 'CYBERBRICK_PROVISION_FAILED', 'toast.show(successMessage', 'toast.show(errorMessage'],
			'OTA setup result toasts should use localized messages'
		);
		const clearPasswordIndex = provisionResultBody.indexOf('clearCyberBrickWifiPasswordInput();');
		const successBranchIndex = provisionResultBody.indexOf('if (parsed.success)');
		const failureBranchIndex = provisionResultBody.indexOf('} else {', successBranchIndex);
		assert.ok(
			clearPasswordIndex > successBranchIndex && clearPasswordIndex < failureBranchIndex,
			'Wi-Fi password should be cleared only after successful OTA setup'
		);
		assertDoesNotContainAny(
			extractFunctionBody(script, 'requestCyberBrickOtaProvisioning'),
			["passwordInput.value = ''", "passwordInput.type = 'password'", 'clearCyberBrickWifiPasswordInput'],
			'OTA setup submit should keep the Wi-Fi password available until the result succeeds'
		);
		assertContainsAll(
			extractFunctionBody(script, 'clearCyberBrickWifiPasswordInput'),
			["passwordInput.value = ''", "passwordInput.type = 'password'", 'updateCyberBrickWifiPasswordToggleState()'],
			'successful OTA setup should clear the password and hide the password field again'
		);
		assertDoesNotContainAny(
			provisionResultBody,
			['userFacingSummary || window.languageManager', "message.error?.message || window.languageManager"],
			'OTA setup result toasts should not prefer backend English summaries over localized messages'
		);
		assert(!extractFunctionBody(script, 'applyCyberBrickUploadPanelState').includes('cyberbrickWifiPasswordInput'), 'saved panel state must not re-render a Wi-Fi password');
		assertContainsAll(
			extractFunctionBody(script, 'renderCyberBrickPairedDevices'),
			['event.preventDefault();', 'event.stopPropagation();', 'void confirmCyberBrickDeviceDelete(device);'],
			'paired-device action buttons should not bubble into the Blockly workspace'
		);
		assertContainsAll(
			extractFunctionBody(script, 'confirmCyberBrickDeviceDelete'),
			['await showConfirmDialog', "command: 'cyberbrickPairedDeviceDeleteRequest'"],
			'paired-device deletion should use a non-Blockly confirmation flow'
		);
		assertDoesNotContainAny(
			extractFunctionBody(script, 'confirmCyberBrickDeviceDelete'),
			['window.confirm', "purpose: 'blocklyDelete'"],
			'paired-device deletion must not reuse Blockly workspace deletion confirmation'
		);
		const cleanupRequestBody = extractFunctionBody(script, 'requestCyberBrickOtaCleanup');
		assertContainsAll(
			cleanupRequestBody,
			['await showConfirmDialog', "command: 'cyberbrickOtaCleanupRequest'", 'payload: { usbPort }'],
			'OTA cleanup should require confirmation and send only the USB port (USB physical connection is the trust anchor, not settings primary device)'
		);
		assertContainsAll(
			cleanupRequestBody,
			[
				"activeProgressOperation = 'cleanup'",
				"cleanupProgressStatus = 'running'",
				'cleanupRequestId = requestId',
				'renderCyberBrickProvisioningProgress()',
			],
			'OTA cleanup should render through the shared progress surface'
		);
		assert(
			cleanupRequestBody.indexOf('renderCyberBrickProvisioningProgress()') < cleanupRequestBody.indexOf("command: 'cyberbrickOtaCleanupRequest'"),
			'cleanup progress should become visible before the Host request starts'
		);
		assertDoesNotContainAny(
			extractFunctionBody(script, 'requestCyberBrickOtaCleanup'),
			['deviceId: device.deviceId', 'device?.deviceId'],
			'OTA cleanup must not pass primary device ID — cleanup targets whatever is physically connected via USB'
		);
		assertDoesNotContainAny(
			extractFunctionBody(script, 'requestCyberBrickOtaCleanup'),
			['CYBERBRICK_OTA_CLEANUP_DEVICE_REQUIRED'],
			'OTA cleanup should be allowed for any USB-connected CyberBrick, not only paired devices'
		);
		assertDoesNotContainAny(
			extractFunctionBody(script, 'requestCyberBrickOtaCleanup'),
			['window.confirm', "purpose: 'blocklyDelete'"],
			'OTA cleanup must not reuse Blockly workspace deletion confirmation'
		);
		assertContainsAll(
			extractFunctionBody(script, 'handleCyberBrickOtaCleanupResult'),
			['message.requestId !== cyberBrickUploadSettingsState.cleanupRequestId', 'cleanupRequestId = null'],
			'stale cleanup results must not replace a newer shared-progress operation'
		);
	});

	it('renders OTA progress/result UI and no automatic USB fallback hook', () => {
		const script = readWorkspaceFile(scriptPath);

		assertContainsAll(
			script,
			[
				"case 'cyberbrickOtaUploadProgress'",
				"case 'cyberbrickOtaUploadResult'",
				'USB fallback is manual only',
			],
			'CyberBrick OTA progress/result UI'
		);
	});

	it('registers CyberBrick upload settings so VS Code allows workspace writes', () => {
		const manifest = JSON.parse(readWorkspaceFile(manifestPath));
		const property = manifest.contributes?.configuration?.properties?.[CYBERBRICK_UPLOAD_SETTINGS_KEY];

		assert.ok(property, `${CYBERBRICK_UPLOAD_SETTINGS_KEY} should be declared in contributes.configuration.properties`);
		assert.strictEqual(property.type, 'object');
		assert.strictEqual(property.scope, 'resource');
		assert.strictEqual(property.default.schemaVersion, 2);
		assert.deepStrictEqual(property.default.pairedDevices, []);
	});

	it('shows which Wi-Fi each board is on without trusting the SSID as HTML (spec 081 T034)', () => {
		const script = readWorkspaceFile(scriptPath);
		const html = readWorkspaceFile(htmlPath);
		const wifiLine = extractFunctionBody(script, 'createCyberBrickWifiLine');
		assertContainsAll(wifiLine, ['text.textContent = mainText', 'CYBERBRICK_WIFI_NOT_CONNECTED', 'CYBERBRICK_WIFI_UNKNOWN', 'formatCyberBrickRelativeTime'], 'Wi-Fi line');
		assert(!/innerHTML\s*=\s*[^;]*ssid/i.test(wifiLine), 'the SSID comes from the board and must never be written as HTML');
		assert(extractFunctionBody(script, 'renderCyberBrickPairedDevices').includes('createCyberBrickWifiLine('), 'every card shows its Wi-Fi line');
		assertContainsAll(html, ['id="cyberbrickUsbWifiReadStatus"', 'role="status"'], 'USB Wi-Fi read status');
	});

	it('reads Wi-Fi over USB once per plug-in, only from the list view of an open dialog (spec 081 T034)', () => {
		const script = readWorkspaceFile(scriptPath);
		const read = extractFunctionBody(script, 'maybeReadCyberBrickUsbWifi');
		assertContainsAll(
			read,
			[
				'!dialog?.open',
				'usbPort === cyberBrickUsbWifiReadPort',
				'isCyberBrickProvisioningFormVisible()',
				"otaProvisioningState.status === 'running'",
				"command: 'cyberbrickUsbWifiReadRequest'",
				"cyberBrickUsbWifiReadPort = ''",
			],
			'USB Wi-Fi read guard'
		);
		assert(extractFunctionBody(script, 'handleCyberBrickUsbPortsResult').includes('maybeReadCyberBrickUsbWifi()'), 'a detected USB board triggers the read');
		assert(extractFunctionBody(script, 'requestCyberBrickWifiScan').includes('cyberBrickUsbWifiReadPort = usbPort'), 'the add form does not restart the board a second time');
		assert(extractFunctionBody(script, 'getCyberBrickWifiNotFoundHint').includes('CYBERBRICK_WIFI_NOT_FOUND_HINT'), 'Wi-Fi upload failures name the last known Wi-Fi');
	});

	it('keeps watching USB while the dialog is open so an unplugged board disappears from the list', () => {
		const script = readWorkspaceFile(scriptPath);
		const watch = extractFunctionBody(script, 'startCyberBrickUsbPortWatch');
		assert(!/usbPorts\.length\s*>\s*0/.test(watch), 'finding a board must not stop the watch, or unplugging is never noticed');
		assertContainsAll(watch, ["cleanupProgressStatus === 'running'", 'cyberBrickUsbWifiReadRequestId', 'requestCyberBrickUsbPorts({ silent: true })'], 'USB watch pauses only while the board is busy');
		const result = extractFunctionBody(script, 'handleCyberBrickUsbPortsResult');
		assertContainsAll(result, ['if (silent && !changed)', "cyberBrickUsbWifiReadPort = ''", 'renderCyberBrickUsbPorts()'], 'USB ports result');
		assert(extractFunctionBody(script, 'maybeReadCyberBrickUsbWifi').includes('wasCyberBrickUsbRecentlyTouched(usbPort)'), 'a board that just restarted is not read again in a loop');
	});

	it('shows the CyberBrick connection on the main toolbar with dot, icon and text (Ray 2026-11-30, option A)', () => {
		const html = readWorkspaceFile(htmlPath);
		const primary = html.slice(html.indexOf('id="toolbarPrimaryActions"'), html.indexOf('id="toolbarActionsToggle"'));
		assertContainsAll(
			primary,
			['id="cyberbrickUploadSettingsButton"', 'class="cyberbrick-status-chip-dot"', 'id="cyberbrickToolbarStatusText"', 'aria-live="polite"'],
			'status chip stays visible when the toolbar is collapsed'
		);
		const script = readWorkspaceFile(scriptPath);
		const status = extractFunctionBody(script, 'getCyberBrickToolbarStatus');
		assertContainsAll(status, ["key = 'uploading'", "key = 'usb'", "key = 'none'", "'wifi'", "'lost'", "'checking'"], 'all toolbar states');
		const render = extractFunctionBody(script, 'renderCyberBrickToolbarStatus');
		assertContainsAll(render, ['textEl.textContent = text', "button.setAttribute('aria-label'", 'cyberBrickToolbarLastKey !== status.key'], 'text via textContent, announced only on state change');
		const tick = extractFunctionBody(script, 'tickCyberBrickToolbarStatus');
		assertContainsAll(
			tick,
			['isCyberBrickToolbarWatchActive()', 'uploadState.isUploading', 'monitorState.isRunning', "status.key === 'usb'", 'hasPendingCyberBrickWifiCheck', 'getCyberBrickLostCheckInterval('],
			'background checks pause during upload/monitor and back off when the board is lost'
		);
		assertContainsAll(
			extractFunctionBody(script, 'isCyberBrickToolbarWatchActive'),
			["board === 'cyberbrick'", "document.visibilityState === 'visible'", '?.open'],
			'only checks while CyberBrick is selected and the editor is visible, and leaves the dialog to its own faster watch'
		);
		assert(
			!/document\.hasFocus\(\)\s*&&/.test(extractFunctionBody(script, 'isCyberBrickToolbarWatchActive')),
			'plugging in USB is noticed even when focus is in the terminal or explorer, not only inside the editor'
		);
		assert(!/maybeReadCyberBrickUsbWifi/.test(extractFunctionBody(script, 'tickCyberBrickToolbarStatus')), 'the toolbar never reads Wi-Fi over USB because that restarts the board');
	});

	it('shows how each board is connected right now, separate from the last seen Wi-Fi (spec 081 T034)', () => {
		const script = readWorkspaceFile(scriptPath);
		const gone = extractFunctionBody(script, 'handleCyberBrickUsbPortsGone');
		assertContainsAll(
			gone,
			['vanishedUnknown', "setCyberBrickLiveConnection(targetId, 'checking')", 'scheduleCyberBrickWifiRecheck(targetId, 0)'],
			'unplugging an unknown USB port on the main screen stops trusting the old Wi-Fi state of the upload target'
		);
		assertContainsAll(gone, ["setCyberBrickLiveConnection(deviceId, 'usb')", "setCyberBrickLiveConnection(deviceId, 'checking')", 'scheduleCyberBrickWifiRecheck(deviceId, 0)', 'CYBERBRICK_USB_RESTART_GRACE_MS'], 'unplug switches to a Wi-Fi check');
		const result = extractFunctionBody(script, 'handleCyberBrickWifiStatusCheckResult');
		assertContainsAll(result, ["setCyberBrickLiveConnection(deviceId, 'wifi')", "setCyberBrickLiveConnection(deviceId, 'not-found')", 'scheduleCyberBrickWifiRecheck(deviceId, attempt + 1)'], 'Wi-Fi check retries before saying not found');
		assert(extractFunctionBody(script, 'handleCyberBrickUsbPortsResult').indexOf('handleCyberBrickUsbPortsGone(ports)') < extractFunctionBody(script, 'handleCyberBrickUsbPortsResult').indexOf('if (silent && !changed)'), 'unplug is handled even when the port list did not change this tick');
		assertContainsAll(extractFunctionBody(script, 'startCyberBrickLiveRefresh'), ['pollCyberBrickLiveConnections()', 'CYBERBRICK_LIVE_REFRESH_MS'], 'relative times and live state refresh while open');
		assertContainsAll(extractFunctionBody(script, 'pollCyberBrickLiveConnections'), ['hasPendingCyberBrickWifiCheck(device.deviceId)', 'renderCyberBrickPairedDevices()'], 'polling never stacks requests for the same board');
		assert(/const CYBERBRICK_LIVE_REFRESH_MS = 4000;/.test(script), 'boards are asked over Wi-Fi every 4 seconds while the dialog is open');
		const wifiLine = extractFunctionBody(script, 'createCyberBrickWifiLine');
		assertContainsAll(wifiLine, ["live === 'not-found'", "'is-stale'", 'CYBERBRICK_WIFI_LAST_SEEN'], 'a board that cannot be found shows its Wi-Fi only as last seen');
		assert(wifiLine.indexOf("'is-stale'") < wifiLine.indexOf('getCyberBrickWifiSignalText'), 'last-seen line drops the signal strength');
	});

	it('renames a paired CyberBrick in place without a USB cable (Ray 2026-12-17)', () => {
		const script = readWorkspaceFile(scriptPath);
		const css = readWorkspaceFile(cssPath);
		const titleRow = extractFunctionBody(script, 'createCyberBrickDeviceTitleRow');
		assertContainsAll(
			titleRow,
			["'CYBERBRICK_RENAME_DEVICE_BUTTON'", "setAttribute('aria-label', label)", 'renameButton.title = label', 'aria-hidden="true"'],
			'icon-only rename button has the same accessible name and tooltip'
		);
		const form = extractFunctionBody(script, 'createCyberBrickRenameForm');
		assertContainsAll(
			form,
			[
				'input.maxLength = CYBERBRICK_FRIENDLY_NAME_MAX_LENGTH',
				'input.placeholder = defaultName',
				"setAttribute('aria-describedby', hintId)",
				"event.key === 'Escape' && !event.isComposing",
				'event.stopPropagation()',
				"saveButton.type = 'submit'",
				"'CYBERBRICK_RENAME_HINT'",
			],
			'rename form: labelled input, Enter saves, Esc cancels only the rename'
		);
		const submit = extractFunctionBody(script, 'submitCyberBrickRename');
		assertContainsAll(submit, ["command: 'cyberbrickUploadSettingsSave'", 'pairedDeviceUpdates: [{ deviceId: device.deviceId, friendlyName: nextName }]'], 'rename sends only the name');
		assert(!submit.includes('primaryDeviceId'), 'renaming must not send a Wi-Fi target');
		const render = extractFunctionBody(script, 'renderCyberBrickPairedDevices');
		assert(
			render.indexOf(".cyberbrick-rename-form')?.isConnected") < render.indexOf("list.textContent = '';"),
			'the live-status re-render waits while the user is typing a name'
		);
		const saved = extractFunctionBody(script, 'handleCyberBrickUploadSettingsSaved');
		assert(
			saved.indexOf('handleCyberBrickRenameSaved(message)') < saved.indexOf('closeCyberBrickUploadSettingsModal();'),
			'saving a name keeps the dialog open'
		);
		assert(extractFunctionBody(script, 'openCyberBrickUploadSettingsModal').includes('cyberBrickRenameState = null;'));
		assert(/#cyberbrickUploadSettingsModal \.cyberbrick-rename-btn \{[^}]*width: 28px;[^}]*height: 28px;/s.test(css), 'rename button is at least 24px (WCAG 2.2 SC 2.5.8)');
		assert(css.includes('#cyberbrickUploadSettingsModal .cyberbrick-rename-btn:focus-visible'), 'rename button shows keyboard focus');
	});

	it('explains renaming with a tip card, once more for people who already saw the connection tips', () => {
		const tour = readWorkspaceFile('media/js/guidedTour.js');
		const step = extractFunctionBody(tour, 'buildCyberBrickRenameStep');
		assertContainsAll(step, ["key: 'CYBERBRICK_RENAME'", "'#cyberbrickPairedDevicesList .cyberbrick-rename-btn'"], 'rename tip points at the pencil');
		const steps = extractFunctionBody(tour, 'buildCyberBrickSteps');
		assert(steps.indexOf("key: 'CYBERBRICK_PAIRED'") < steps.indexOf('buildCyberBrickRenameStep()'), 'rename tip follows the paired list');
		assert(steps.indexOf('buildCyberBrickRenameStep()') < steps.indexOf("key: 'CYBERBRICK_ADD'"));
		const starter = tour.slice(tour.indexOf('function maybeStartCyberBrickConnectionTour('), tour.indexOf('function maybeStartBackupTour('));
		assertContainsAll(
			starter,
			['hasSeenTour(CYBERBRICK_RENAME_SEEN_KEY)', 'steps: [buildCyberBrickRenameStep()]', 'seenKey: [CYBERBRICK_SEEN_KEY, CYBERBRICK_RENAME_SEEN_KEY]'],
			'people who saw the connection tips get only the rename card once; the full tour marks both'
		);
		for (const locale of ['en', 'zh-hant', 'ja', 'ko', 'de', 'fr', 'es', 'it', 'pt-br', 'ru', 'pl', 'cs', 'hu', 'tr', 'bg']) {
			const messages = readWorkspaceFile(`media/locales/${locale}/messages.js`);
			assert(messages.includes('GUIDED_TOUR_CYBERBRICK_RENAME_TITLE') && messages.includes('GUIDED_TOUR_CYBERBRICK_RENAME_BODY'), `${locale} has the rename tip`);
		}
	});
});
