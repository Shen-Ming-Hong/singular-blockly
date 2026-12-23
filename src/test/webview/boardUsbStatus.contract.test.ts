import assert = require('assert');
import { describe, it } from 'mocha';
import { assertContainsAll, extractFunctionBody, readWorkspaceFile } from './cyberbrickUploadTestUtils';

// spec 082：ESP32 與 Arduino 工具列的 USB 連線狀態膠囊
const html = () => readWorkspaceFile('media/html/blocklyEdit.html');
const script = () => readWorkspaceFile('media/js/blocklyEdit.js');
const css = () => readWorkspaceFile('media/css/blocklyEdit.css');

describe('USB board connection status WebView contract', () => {
	it('renders a chip that opens a native popover and announces status changes', () => {
		assertContainsAll(
			html(),
			[
				'id="boardUsbStatusButton"',
				'popovertarget="boardUsbStatusPopover"',
				'id="boardUsbStatusPopover"',
				'popover="auto"',
				'id="boardUsbStatusLive"',
				'role="status" aria-live="polite"',
				'id="boardUsbPortList"',
				'id="boardUsbTipCable"',
				'id="boardUsbTipDriver"',
				'id="boardUsbTipReplug"',
			],
			'USB status markup'
		);
		const button = html().slice(html().indexOf('id="boardUsbStatusButton"'));
		assert(!button.slice(0, button.indexOf('>')).includes('aria-haspopup'), 'a popover of text is not a menu, so no aria-haspopup');
	});

	it('shows the chip only for USB-upload boards', () => {
		const js = script();
		assert.match(js, /BOARD_USB_STATUS_BOARDS = new Set\(\['uno', 'nano', 'mega', 'esp32', 'supermini'\]\)/);
		const visibility = extractFunctionBody(js, 'updateBoardUsbStatusVisibility');
		assert.ok(visibility.includes('hidePopover'), 'switching away closes an open popover');
		assert.ok(js.includes('updateBoardUsbStatusVisibility(boardId);'), 'board changes update the chip');
	});

	it('opens Wi-Fi upload settings in one click on ESP32 boards and keeps the port details there (spec 087 FR-014)', () => {
		const target = extractFunctionBody(script(), 'applyBoardUsbStatusTarget');
		assertContainsAll(
			target,
			["removeAttribute('popovertarget')", "setAttribute('aria-haspopup', 'dialog')", 'modalSection.append(info)', "setAttribute('popovertarget', 'boardUsbStatusPopover')", 'popover.append(info)'],
			'chip target per board'
		);
		assert.ok(extractFunctionBody(script(), 'updateBoardUsbStatusVisibility').includes('applyBoardUsbStatusTarget(boardId)'));
		assert.ok(html().includes('id="esp32OtaUsbSection"'));
		assert.ok(!html().includes('boardUsbWifiButton'), 'no second click through the popover');
	});

	it('orders states so a failed listing never reads as "no board"', () => {
		const body = extractFunctionBody(script(), 'getBoardUsbStatusKey');
		const order = ["'uploading'", "'checking'", "'unavailable'", "'usb'"].map(token => body.indexOf(token));
		order.forEach(index => assert.ok(index >= 0));
		assert.deepStrictEqual([...order].sort((a, b) => a - b), order, 'uploading > checking > unavailable > usb/none');
	});

	it('polls through the extension, pauses while uploading or monitoring, and writes port names as text', () => {
		const js = script();
		const tick = extractFunctionBody(js, 'tickBoardUsbStatus');
		assert.ok(tick.includes("command: 'boardUsbPortsRequest'"));
		assert.ok(tick.includes('uploadState.isUploading || monitorState.isRunning'));
		assert.ok(tick.includes("document.visibilityState !== 'visible'"));
		assert.ok(js.includes("case 'boardUsbPortsResult':"));
		const popover = extractFunctionBody(js, 'renderBoardUsbPopover');
		assert.ok(popover.includes('path.textContent = port.path'));
		assert.ok(!popover.includes('innerHTML'), 'port names come from the OS and must not be parsed as HTML');
	});

	it('anchors the popover only where anchor positioning is supported', () => {
		const styles = css();
		assert.ok(styles.includes('anchor-name: --board-usb-status'));
		const gated = styles.slice(styles.indexOf('@supports (position-area: block-end)'));
		assert.ok(gated.indexOf('position-anchor: --board-usb-status') < gated.indexOf('}'), 'inset reset stays inside @supports');
	});
});
