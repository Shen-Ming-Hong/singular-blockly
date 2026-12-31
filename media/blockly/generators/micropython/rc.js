/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * CyberBrick RC 遙控通訊 MicroPython 程式碼生成器
 * 使用 ESP-NOW 協定與直接硬體存取（不依賴 rc_module）
 */

'use strict';

(function () {
	const generator = window.micropythonGenerator;
	if (!generator) {
		console.error('[blockly] MicroPython 生成器尚未載入 (rc.js)');
		return;
	}

	// === 衝突檢測 helper ===
	function _isEffectivelyEnabled(block) {
		// 檢查積木本身及所有祖先是否都啟用
		let b = block;
		while (b) {
			if (!b.isEnabled()) return false;
			b = b.getParent();
		}
		return true;
	}

	function _hasRcConflict(workspace) {
		const blocks = workspace.getAllBlocks(false).filter(b => !b.isInsertionMarker() && _isEffectivelyEnabled(b));
		const hasMaster = blocks.some(b => b.type === 'rc_master_init');
		const hasSlave = blocks.some(b => b.type === 'rc_slave_init');
		return hasMaster && hasSlave;
	}

	function _buildOtaWifiGuard() {
		return `def _rc_should_keep_wifi_for_ota():
    try:
        import cyberbrick_ota_config as _ota_cfg
        if not (getattr(_ota_cfg, 'SSID', '') and getattr(_ota_cfg, 'OTA_TOKEN', '')):
            return False
        import network as _ota_net
        return _ota_net.WLAN(_ota_net.STA_IF).isconnected()
    except Exception:
        return False`;
	}

	// === 發射端初始化 ===
	generator.forBlock['rc_master_init'] = function (block) {
		// 衝突檢測：如果接收端也啟用，跳過產生程式碼
		if (_hasRcConflict(block.workspace)) {
			return '# [Skipped] RC transmitter and receiver cannot be used together\n';
		}

		// 取得參數 (PAIR_ID 支援變數輸入，CHANNEL 僅支援數字字面量)
		const pairId = generator.valueToCode(block, 'PAIR_ID', generator.ORDER_NONE) || '1';
		const rawChannel = parseInt(block.getFieldValue('CHANNEL'), 10);
		const channel = String(Math.max(1, Math.min(11, isNaN(rawChannel) ? 1 : rawChannel)));

		// 添加 import
		generator.addImport('import network');
		generator.addImport('import espnow');
		generator.addImport('import struct');
		generator.addImport('import time');
		generator.addImport('from machine import Pin');
		generator.addImport('from neopixel import NeoPixel');

		// 添加硬體初始化 (使用廣播模式，配對 ID 內嵌於資料封包)
		// 關鍵：必須先 disconnect() 再設定 channel
		// 最佳實踐：增加 rxbuf 大小以避免 NO_MEM 錯誤
		// 注意：_rc_pair_id 預設為 1，若使用變數輸入則在 main() 中更新
		generator.addHardwareInit(
			'espnow_master',
			`_rc_channel = ${channel}
_rc_pair_id = 1
_rc_broadcast = b'\\xff\\xff\\xff\\xff\\xff\\xff'
_rc_led = NeoPixel(Pin(8), 1)
_rc_send_fail_count = 0
${_buildOtaWifiGuard()}
_rc_keep_wifi_for_ota = _rc_should_keep_wifi_for_ota()
_wlan = network.WLAN(network.WLAN.IF_STA)
_wlan.active(True)
if not _rc_keep_wifi_for_ota:
    _wlan.disconnect()
    _wlan.config(reconnects=0)  # Disable auto-reconnect so channel scans do not disturb ESP-NOW
    time.sleep_ms(100)
    _wlan.config(channel=${channel})
_espnow = espnow.ESPNow()
_espnow.active(True)
_espnow.config(rxbuf=1024)
_espnow.add_peer(_rc_broadcast)`.replace(/\t/g, '    ')
		);

		// 配對 ID 在 main() 中設定，確保變數已初始化
		return `global _rc_pair_id\n_rc_pair_id = max(1, min(255, int(${pairId})))\n`;
	};

	// === 發送資料 ===
	generator.forBlock['rc_send'] = function (block) {
		// 衝突檢測：發射端依賴積木
		if (_hasRcConflict(block.workspace)) {
			return '# [Skipped] RC conflict: transmitter and receiver cannot be used together\n';
		}
		// 使用 X12 直接硬體存取（不使用 rc_module，與 ESP-NOW 完全相容）
		generator.addImport('from machine import Pin, ADC');

		// 確保 X12 初始化 (使用與 x12.js 相同的 key 避免重複)
		generator.addHardwareInit(
			'x12_driver',
			`# X12 driver init (direct hardware access)
_x12_adc = {}
for _i, _p in enumerate([0, 1, 2, 3, 4, 5]):
    _x12_adc[_i] = ADC(Pin(_p))
    _x12_adc[_i].atten(ADC.ATTN_11DB)
_x12_btn = {6: Pin(6, Pin.IN, Pin.PULL_UP), 7: Pin(7, Pin.IN, Pin.PULL_UP), 8: Pin(21, Pin.IN, Pin.PULL_UP), 9: Pin(20, Pin.IN, Pin.PULL_UP)}
def _x12_read():
    return tuple(_x12_adc[i].read() for i in range(6)) + tuple(_x12_btn[i].value() for i in [6,7,8,9])`
		);

		// 生成程式碼：讀取 X12 資料、打包（含配對 ID）、廣播發送
		// 最佳實踐：
		// 1. 發送失敗時延遲重試（ESP-NOW 緩衝區可能暫時滿）
		// 2. 連續失敗多次時重新初始化 ESP-NOW
		// 3. LED 回饋：綠色=發送成功，紅色=發送失敗
		const code = `global _rc_send_fail_count
_data = _x12_read()
try:
    if _espnow.send(_rc_broadcast, struct.pack('<B10h', _rc_pair_id, *_data)):
        _rc_led[0] = (0, 20, 0)
        _rc_send_fail_count = 0
    else:
        _rc_led[0] = (50, 20, 0)
        _rc_send_fail_count += 1
except OSError:
    _rc_led[0] = (50, 0, 0)
    _rc_send_fail_count += 1
    if _rc_send_fail_count > 10:
        if _rc_keep_wifi_for_ota:
            try:
                import network as _send_chk
                if not _send_chk.WLAN(_send_chk.STA_IF).isconnected():
                    _wlan.disconnect()
                    _wlan.config(reconnects=0)
                    time.sleep_ms(100)
                    _wlan.config(channel=_rc_channel)
            except Exception:
                pass
        _espnow.active(False)
        time.sleep_ms(50)
        _espnow.active(True)
        _espnow.add_peer(_rc_broadcast)
        _rc_send_fail_count = 0
    time.sleep_ms(5)
_rc_led.write()
time.sleep_ms(20)
_rc_led[0] = (0, 0, 0)
_rc_led.write()
`;
		return code;
	};

	// === 接收端初始化 ===
	generator.forBlock['rc_slave_init'] = function (block) {
		// 衝突檢測：如果發射端也啟用，跳過產生程式碼
		if (_hasRcConflict(block.workspace)) {
			return '# [Skipped] RC receiver and transmitter cannot be used together\n';
		}

		// 取得參數 (PAIR_ID 支援變數輸入，CHANNEL 僅支援數字字面量)
		const pairId = generator.valueToCode(block, 'PAIR_ID', generator.ORDER_NONE) || '1';
		const rawChannel = parseInt(block.getFieldValue('CHANNEL'), 10);
		const channel = String(Math.max(1, Math.min(11, isNaN(rawChannel) ? 1 : rawChannel)));

		// 添加 import
		generator.addImport('import network');
		generator.addImport('import espnow');
		generator.addImport('import struct');
		generator.addImport('import time');
		generator.addImport('import gc');
		generator.addImport('from machine import Pin');
		generator.addImport('from neopixel import NeoPixel');

		// 添加硬體初始化 (使用廣播接收，過濾配對 ID)
		// 封包格式: 1 byte pair_id + 10 shorts (21 bytes total)
		// 關鍵：必須先 disconnect() 再設定 channel
		// 最佳實踐：
		// 1. 增加 rxbuf 大小以避免封包遺失
		// 2. irq callback 加入 try-except 防止異常導致系統卡死
		// 3. 定期垃圾回收避免記憶體耗盡
		// 4. 長時間斷線後自動重新初始化 ESP-NOW
		generator.addHardwareInit(
			'espnow_slave',
			`_rc_pair_id = 1
_rc_channel = ${channel}
_rc_data = (2048, 2048, 2048, 2048, 2048, 2048, 1, 1, 1, 1)
_rc_connected = False
_rc_last_recv = 0
_rc_recv_count = 0
_rc_last_gc = 0
_rc_last_reinit = 0
${_buildOtaWifiGuard()}
_rc_keep_wifi_for_ota = _rc_should_keep_wifi_for_ota()

def _rc_recv_cb(e):
    global _rc_data, _rc_connected, _rc_last_recv, _rc_recv_count
    try:
        while True:
            mac, msg = e.irecv(0)
            if mac is None:
                return
            # Check packet length (>= 21 bytes) and pairing ID
            if len(msg) >= 21 and msg[0] == _rc_pair_id:
                _rc_data = struct.unpack('<10h', msg[1:21])
                _rc_connected = True
                _rc_last_recv = time.ticks_ms()
                _rc_recv_count += 1
    except Exception:
        pass  # Keep IRQ errors from hanging the system

def _reinit_espnow():
	global _rc_connected
	try:
		_espnow.active(False)
		_should_reset_channel = not _rc_keep_wifi_for_ota
		if not _should_reset_channel:
			try:
				import network as _reinit_chk
				_should_reset_channel = not _reinit_chk.WLAN(_reinit_chk.STA_IF).isconnected()
			except Exception:
				_should_reset_channel = True
		if _should_reset_channel:
			_wlan.active(False)
			time.sleep_ms(300)
			_wlan.active(True)
			_wlan.disconnect()
			_wlan.config(reconnects=0)
			time.sleep_ms(100)
			_wlan.config(channel=_rc_channel)
		else:
			time.sleep_ms(50)
		_espnow.active(True)
		_espnow.config(rxbuf=1024)
		_espnow.irq(_rc_recv_cb)
		_rc_connected = False
	except Exception:
		pass

def _rc_linked():
    """True while remote data arrived within the last 1500 ms"""
    return _rc_connected and time.ticks_diff(time.ticks_ms(), _rc_last_recv) < 1500

def _rc_maintenance():
    """Periodic maintenance: GC + reconnect; returns connection state"""
    global _rc_last_gc, _rc_connected, _rc_last_reinit
    now = time.ticks_ms()
    # Run garbage collection every 30 seconds
    if time.ticks_diff(now, _rc_last_gc) > 30000:
        gc.collect()
        _rc_last_gc = now
    # A: was connected but no packet for 3 s; B: never connected and 10 s since last retry
    need_reinit = (
        (_rc_connected and time.ticks_diff(now, _rc_last_recv) > 3000) or
        (not _rc_connected and time.ticks_diff(now, _rc_last_reinit) > 10000)
    )
    if need_reinit and time.ticks_diff(now, _rc_last_reinit) > 5000:
        _reinit_espnow()
        _rc_last_reinit = time.ticks_ms()
    # Connected if data arrived within 1500 ms (tolerates occasional delays)
    return _rc_linked()

_wlan = network.WLAN(network.WLAN.IF_STA)
_wlan.active(True)
if not _rc_keep_wifi_for_ota:
    _wlan.disconnect()
    _wlan.config(reconnects=0)  # Disable auto-reconnect so channel scans do not disturb ESP-NOW
    time.sleep_ms(100)
    _wlan.config(channel=_rc_channel)
_espnow = espnow.ESPNow()
_espnow.active(True)
_espnow.config(rxbuf=1024)
_espnow.irq(_rc_recv_cb)
_rc_last_gc = time.ticks_ms()`.replace(/\t/g, '    ')
		);
		generator.addHardwareInit('onboard_led', 'onboard_led = NeoPixel(Pin(8), 1)');

		// 配對 ID 在 main() 中設定，確保變數已初始化
		return `global _rc_pair_id\n_rc_pair_id = max(1, min(255, int(${pairId})))\n`;
	};

	// === 等待配對 ===
	generator.forBlock['rc_wait_connection'] = function (block) {
		// 衝突檢測：接收端依賴積木
		if (_hasRcConflict(block.workspace)) {
			return '# [Skipped] RC conflict: transmitter and receiver cannot be used together\n';
		}
		// 取得參數
		const timeout = Math.max(1, Math.min(60, Number(block.getFieldValue('TIMEOUT')) || 30));
		const timeoutMs = timeout * 1000;

		// 生成程式碼：使用 onboard_led (Pin 8) 閃爍等待，在每輪觸發 maintenance 確保能自動重連
		const code = `_wait_start = time.ticks_ms()
while not _rc_connected and time.ticks_diff(time.ticks_ms(), _wait_start) < ${timeoutMs}:
    _rc_maintenance()
    onboard_led[0] = (0, 0, 50)
    onboard_led.write()
    time.sleep_ms(250)
    onboard_led[0] = (0, 0, 0)
    onboard_led.write()
    time.sleep_ms(250)
onboard_led[0] = (0, 0, 0)
onboard_led.write()
`;
		return code;
	};

	// === 是否已連線 ===
	generator.forBlock['rc_is_connected'] = function (block) {
		// 衝突檢測：接收端依賴積木
		if (_hasRcConflict(block.workspace)) {
			return ['False', generator.ORDER_ATOMIC];
		}
		// 生成程式碼：檢查連線狀態 (1500ms 超時)
		// _rc_maintenance() 會自動執行垃圾回收和斷線重連，並回傳連線狀態
		const code = '_rc_maintenance()';
		return [code, generator.ORDER_FUNCTION_CALL];
	};

	// === 讀取遠端搖桿值 ===
	generator.forBlock['rc_get_joystick'] = function (block) {
		// 衝突檢測：接收端依賴積木
		if (_hasRcConflict(block.workspace)) {
			return ['2048', generator.ORDER_ATOMIC];
		}
		// 取得參數
		const channel = block.getFieldValue('CHANNEL');

		// 遙控器關機後 _rc_connected 仍是 True，要看最後一次收到資料的時間，否則馬達會照最後的搖桿值一直轉
		// 超過 1500ms 沒收到資料就回傳搖桿中點 2048
		const code = `(_rc_data[${channel}] if _rc_linked() else 2048)`;
		return [code, generator.ORDER_MEMBER];
	};

	// === 讀取並映射遠端搖桿值 ===
	generator.forBlock['rc_get_joystick_mapped'] = function (block) {
		// 衝突檢測：接收端依賴積木
		if (_hasRcConflict(block.workspace)) {
			return ['0', generator.ORDER_ATOMIC];
		}
		// 取得參數
		const channel = block.getFieldValue('CHANNEL');
		const min = generator.valueToCode(block, 'MIN', generator.ORDER_NONE) || '-100';
		const max = generator.valueToCode(block, 'MAX', generator.ORDER_NONE) || '100';

		// 生成程式碼 (線性映射: 0-4095 → min-max)
		// 斷線時回傳映射後的中點值
		const code = `(int((${min}) + (_rc_data[${channel}] - 0) * ((${max}) - (${min})) / 4095) if _rc_linked() else int(((${min}) + (${max})) / 2))`;
		return [code, generator.ORDER_FUNCTION_CALL];
	};

	// === 檢查遠端按鈕是否按下 ===
	generator.forBlock['rc_is_button_pressed'] = function (block) {
		// 衝突檢測：接收端依賴積木
		if (_hasRcConflict(block.workspace)) {
			return ['False', generator.ORDER_ATOMIC];
		}
		// 取得參數 (按鈕 index: 0-3 對應 K1-K4，資料 index 為 6-9)
		const buttonIndex = Number(block.getFieldValue('BUTTON'));
		const dataIndex = 6 + buttonIndex;

		// 生成程式碼 (0=按下 轉換為 True)
		const code = `(_rc_data[${dataIndex}] == 0 if _rc_linked() else False)`;
		return [code, generator.ORDER_RELATIONAL];
	};

	// 記錄載入訊息
	console.log('[blockly] RC MicroPython 生成器已載入');
})();
