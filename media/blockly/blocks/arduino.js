/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * Copyright 2012 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

// 建立腳位模式追蹤所需的全局變數
if (!window.pinModeTracker) {
	window.pinModeTracker = {
		modes: {}, // 存儲腳位模式
		lastBlockId: {}, // 存儲每個腳位最後設定的積木ID
		lastUpdateTime: {}, // 存儲每個腳位最後更新時間戳

		// 標準化腳位名稱，與 arduinoGenerator.normalizePin 保持一致
		normalizePin: function (pin) {
			// 先將 pin 轉為字串以確保一致性
			let pinStr = String(pin);

			// 處理腳位名稱格式，例如將 'D3' 中的數字部分提取出來
			if (pinStr.startsWith('D')) {
				return pinStr.substring(1); // 移除 'D' 前綴，保留數字部分
			}

			// 類比腳位保持原樣 (例如 "A0" 保持為 "A0")
			return pinStr;
		},

		// 設置腳位模式
		setMode: function (pin, mode, blockId) {
			// 標準化腳位名稱
			const normalizedPin = this.normalizePin(pin);

			// 記錄設定此腳位的積木 ID 和時間戳
			if (blockId) {
				this.lastBlockId[normalizedPin] = blockId;
				this.lastUpdateTime[normalizedPin] = Date.now();
			} else if (Blockly.selected) {
				this.lastBlockId[normalizedPin] = Blockly.selected.id;
				this.lastUpdateTime[normalizedPin] = Date.now();
			}

			// 更新內部狀態
			this.modes[normalizedPin] = mode;

			// 同步到 arduinoGenerator.pinModes_
			if (window.arduinoGenerator && window.arduinoGenerator.pinModes_) {
				window.arduinoGenerator.pinModes_[normalizedPin] = mode;
			}

			// 當腳位模式變化時，通知所有相關積木更新警告
			this.scheduleBlockWarnings(normalizedPin);
		},

		// 每個腳位積木都會收到工作區的每一個事件並呼叫 setMode。警告只取決於該腳位最後一次 setMode，
		// 所以同一批事件只在結束時掃一次工作區；每次都掃的話，3000 個積木的專案刪 100 個會卡住二十幾秒。
		// microtask 在這批事件之後、畫面更新之前執行，使用者看到的結果不變。
		pendingWarningPins: new Map(),

		scheduleBlockWarnings: function (normalizedPin) {
			if (this.pendingWarningPins.size === 0) {
				queueMicrotask(() => this.flushBlockWarnings());
			}
			// 值是「這次 setMode 之後，積木自己設的警告」；再次 setMode 時會被清掉，和逐次更新的結果相同。
			// 先刪再放，讓更新順序等於各腳位最後一次 setMode 的順序（超音波積木會用到兩個腳位）
			this.pendingWarningPins.delete(normalizedPin);
			this.pendingWarningPins.set(normalizedPin, []);
		},

		// 積木自己設定或清除警告（不改變腳位模式）；該腳位正等著更新時，要在更新之後再套用，否則會被蓋掉
		setOwnWarning: function (pin, block, text) {
			block.setWarningText(text);
			this.pendingWarningPins.get(this.normalizePin(pin))?.push({ block, text });
		},

		flushBlockWarnings: function () {
			const pending = [...this.pendingWarningPins];
			this.pendingWarningPins.clear();
			if (!window.getBlocklyWorkspace()) {
				return;
			}
			const blocksByPin = this.groupBlocksByPin();
			for (const [pin, ownWarnings] of pending) {
				this.updateBlockWarnings(pin, blocksByPin.get(pin) || []);
				for (const { block, text } of ownWarnings) {
					if (!block.isDeadOrDying()) {
						block.setWarningText(text);
					}
				}
			}
		},

		// 掃一次工作區，把使用腳位的積木依腳位分組（組內順序與 getAllBlocks 相同）
		groupBlocksByPin: function () {
			const groups = new Map();
			for (const block of window.getBlocklyWorkspace().getAllBlocks(false)) {
				const blockPin = this.isPinBlock(block) && block.getFieldValue('PIN');
				if (blockPin) {
					const pin = this.normalizePin(blockPin);
					if (!groups.has(pin)) {
						groups.set(pin, []);
					}
					groups.get(pin).push(block);
				}
			}
			return groups;
		},

		isPinBlock: function (block) {
			return [
				'arduino_digital_write',
				'arduino_digital_read',
				'arduino_analog_write',
				'arduino_analog_read',
				'arduino_pullup',
				'arduino_pin_mode',
			].includes(block.type);
		},

		// 獲取腳位模式
		getMode: function (pin) {
			// 標準化腳位名稱
			const normalizedPin = this.normalizePin(pin);

			// 優先從 generator 中獲取，確保與生成程式碼時的檢查一致
			if (window.arduinoGenerator && window.arduinoGenerator.pinModes_ && normalizedPin in window.arduinoGenerator.pinModes_) {
				this.modes[normalizedPin] = window.arduinoGenerator.pinModes_[normalizedPin]; // 同步回來
				return window.arduinoGenerator.pinModes_[normalizedPin];
			}
			return this.modes[normalizedPin] || null;
		},

		// 檢查腳位模式是否符合要求
		checkMode: function (pin, requiredMode) {
			const currentMode = this.getMode(pin);
			if (!currentMode) {
				return true;
			} // 如果沒有設定模式，返回 true (自動設定)
			if (currentMode === requiredMode) {
				return true;
			} // 如果模式符合，返回 true
			return false; // 模式不符合，返回 false (衝突)
		},

		// 取得某個腳位的最後設定積木
		getLastBlock: function (pin) {
			const normalizedPin = this.normalizePin(pin);
			const blockId = this.lastBlockId[normalizedPin];
			if (blockId && window.getBlocklyWorkspace()) {
				return window.getBlocklyWorkspace().getBlockById(blockId);
			}
			return null;
		},

		// 找到最近修改過的積木（基於時間戳）
		getMostRecentBlock: function (pin, blocks = this.getBlocksUsingPin(pin)) {
			const normalizedPin = this.normalizePin(pin);

			// 如果沒有積木使用此腳位，返回 null
			if (blocks.length === 0) {
				return null;
			}

			// 如果有時間戳記錄，使用它
			if (this.lastUpdateTime[normalizedPin]) {
				const lastBlockId = this.lastBlockId[normalizedPin];
				const lastBlock = window.getBlocklyWorkspace().getBlockById(lastBlockId);

				// 如果找到最後設定的積木且它在當前工作區中，返回它
				if (lastBlock) {
					return lastBlock;
				}
			}

			// 如果找不到最後設定的積木，返回列表中的最後一個（通常是最後放置的）
			return blocks[blocks.length - 1];
		},

		// 獲取所有使用特定腳位的積木
		getBlocksUsingPin: function (pin) {
			if (!window.getBlocklyWorkspace()) {
				return [];
			}

			const normalizedPin = this.normalizePin(pin);
			return window
				.getBlocklyWorkspace()
				.getAllBlocks(false)
				.filter(block => {
					const blockPin = this.isPinBlock(block) && block.getFieldValue('PIN');
					return blockPin && this.normalizePin(blockPin) === normalizedPin;
				});
		},

		// 更新所有使用特定腳位的積木警告
		updateBlockWarnings: function (pin, blocks = window.getBlocklyWorkspace() ? this.getBlocksUsingPin(pin) : []) {
			if (!window.getBlocklyWorkspace()) {
				return;
			}

			// 先清除所有使用此腳位的積木的警告
			blocks.forEach(block => block.setWarningText(null));

			// 獲取當前腳位的模式
			const currentMode = this.getMode(pin);
			if (!currentMode) {
				return;
			}

			// 獲取最後修改此腳位的積木
			const lastBlock = this.getMostRecentBlock(pin, blocks);
			if (!lastBlock) {
				return;
			}

			// 遍歷所有積木，找到與最後設置的積木模式不兼容的積木
			blocks.forEach(block => {
				// 跳過最後設定的積木
				if (block.id === lastBlock.id) {
					return;
				}

				// 根據積木類型確定需要的模式
				let requiredMode;
				switch (block.type) {
					case 'arduino_digital_write':
					case 'arduino_analog_write':
						requiredMode = 'OUTPUT';
						break;
					case 'arduino_pin_mode':
						if (block.getFieldValue('MODE') === 'OUTPUT') {
							requiredMode = 'OUTPUT';
						} else {
							requiredMode = ['INPUT', 'INPUT_PULLUP'];
						}
						break;
					case 'arduino_digital_read':
					case 'arduino_analog_read':
					case 'arduino_pullup':
						requiredMode = ['INPUT', 'INPUT_PULLUP'];
						break;
				}

				// 檢查模式是否兼容
				const isCompatible = Array.isArray(requiredMode) ? requiredMode.includes(currentMode) : requiredMode === currentMode;

				if (!isCompatible) {
					// 清除其他積木的警告，在最後設定的積木上顯示警告
					block.setWarningText(null);

					// 根據積木類型顯示適當的警告
					let warningText = '';
					const blockPin = block.getFieldValue('PIN');
					const conflict = (operation, requiredText) =>
						window.languageManager
							.getMessage('PIN_MODE_CONFLICT_WARNING', 'Pin {0} is set to {1} mode, but {2} requires {3} mode')
							.replace('{0}', blockPin)
							.replace('{1}', currentMode)
							.replace('{2}', operation)
							.replace('{3}', requiredText);
					switch (block.type) {
						case 'arduino_digital_write':
							warningText = conflict('digitalWrite', 'OUTPUT');
							break;
						case 'arduino_analog_write':
							warningText = conflict('analogWrite', 'OUTPUT');
							break;
						case 'arduino_digital_read':
							warningText = conflict('digitalRead', 'INPUT / INPUT_PULLUP');
							break;
						case 'arduino_analog_read':
							warningText = conflict('analogRead', 'INPUT / INPUT_PULLUP');
							break;
						case 'arduino_pullup':
							warningText = conflict('INPUT_PULLUP', 'INPUT');
							break;
						case 'arduino_pin_mode':
							warningText = window.languageManager
								.getMessage('PIN_MODE_CHANGE_WARNING', 'Pin {0} is set to {1} mode, but this block sets it to {2} mode')
								.replace('{0}', blockPin)
								.replace('{1}', currentMode)
								.replace('{2}', block.getFieldValue('MODE'));
							break;
					}

					// 在最後設定的積木上顯示警告
					lastBlock.setWarningText(warningText);
				}
			});
		},

		// 重置所有腳位模式
		reset: function () {
			this.modes = {};
			this.lastBlockId = {};
			this.lastUpdateTime = {};
			// 同步重置 generator 的腳位模式
			if (window.arduinoGenerator && window.arduinoGenerator.pinModes_) {
				window.arduinoGenerator.pinModes_ = {};
			}
		},

		// 與 generator 的腳位模式同步
		syncFromGenerator: function () {
			if (window.arduinoGenerator && window.arduinoGenerator.pinModes_) {
				// 將 generator 中的所有腳位模式同步到 pinModeTracker
				for (const pin in window.arduinoGenerator.pinModes_) {
					this.modes[pin] = window.arduinoGenerator.pinModes_[pin];
				}

				// 更新所有積木的警告
				this.updateAllBlockWarnings();
			}
		},

		// 重新掃描所有使用特定腳位的積木
		rescanPinUsages: function (pin) {
			const normalizedPin = this.normalizePin(pin);
			const blocks = this.getBlocksUsingPin(pin);

			if (blocks.length === 0) {
				// 如果沒有積木使用此腳位，清除記錄
				delete this.modes[normalizedPin];
				delete this.lastBlockId[normalizedPin];
				delete this.lastUpdateTime[normalizedPin];
				return;
			}

			// 找到最後一個積木（基於UI順序）
			const lastBlock = blocks[blocks.length - 1];

			// 更新時間戳和ID
			this.lastBlockId[normalizedPin] = lastBlock.id;
			this.lastUpdateTime[normalizedPin] = Date.now();

			// 根據最後一個積木的類型設置模式
			let mode;
			switch (lastBlock.type) {
				case 'arduino_digital_write':
				case 'arduino_analog_write':
					mode = 'OUTPUT';
					break;
				case 'arduino_digital_read':
				case 'arduino_analog_read':
					mode = 'INPUT';
					break;
				case 'arduino_pullup':
					mode = 'INPUT_PULLUP';
					break;
				case 'arduino_pin_mode':
					mode = lastBlock.getFieldValue('MODE');
					break;
			}

			// 設置模式並更新警告
			if (mode) {
				this.modes[normalizedPin] = mode;
				this.updateBlockWarnings(normalizedPin);
			}
		},

		// 監聽積木變化事件
		handleBlockEvent: function (event) {
			// 如果工作區被銷毀，直接返回
			if (!window.getBlocklyWorkspace()) {
				return;
			}

			// 處理積木移動事件
			if (event.type === Blockly.Events.BLOCK_MOVE) {
				// 區塊移動後需要重新掃描所有腳位使用情況
				setTimeout(() => {
					// 獲取所有與Arduino IO相關的積木
					const blocks = window.getBlocklyWorkspace()
						.getAllBlocks(false)
						.filter(block =>
							[
								'arduino_digital_write',
								'arduino_digital_read',
								'arduino_analog_write',
								'arduino_analog_read',
								'arduino_pullup',
								'arduino_pin_mode',
							].includes(block.type)
						);

					// 收集所有使用的腳位
					const usedPins = new Set();
					blocks.forEach(block => {
						const pin = block.getFieldValue('PIN');
						if (pin) {
							usedPins.add(this.normalizePin(pin));
						}
					});

					// 對每個腳位重新掃描並更新
					usedPins.forEach(pin => this.rescanPinUsages(pin));
				}, 10);
			}
			// 處理積木屬性變更或創建事件
			else if (event.type === Blockly.Events.BLOCK_CHANGE || event.type === Blockly.Events.BLOCK_CREATE) {
				const block = window.getBlocklyWorkspace().getBlockById(event.blockId);
				if (block) {
					if (
						[
							'arduino_digital_write',
							'arduino_digital_read',
							'arduino_analog_write',
							'arduino_analog_read',
							'arduino_pullup',
							'arduino_pin_mode',
						].includes(block.type)
					) {
						const pin = block.getFieldValue('PIN');
						if (pin) {
							// 更新當前積木的時間戳
							const normalizedPin = this.normalizePin(pin);
							this.lastUpdateTime[normalizedPin] = Date.now();
							this.lastBlockId[normalizedPin] = block.id;

							// 設置適當的模式
							let mode;
							switch (block.type) {
								case 'arduino_digital_write':
								case 'arduino_analog_write':
									mode = 'OUTPUT';
									break;
								case 'arduino_digital_read':
								case 'arduino_analog_read':
									mode = 'INPUT';
									break;
								case 'arduino_pullup':
									mode = 'INPUT_PULLUP';
									break;
								case 'arduino_pin_mode':
									mode = block.getFieldValue('MODE');
									break;
							}

							if (mode) {
								this.modes[normalizedPin] = mode;
							}

							// 延遲更新以確保UI已經完成更新
							setTimeout(() => {
								this.updateBlockWarnings(pin);
							}, 10);
						}
					}
				}
			}
		},

		// 更新所有積木警告
		updateAllBlockWarnings: function () {
			if (!window.getBlocklyWorkspace()) {
				return;
			}

			// 先清除所有腳位積木的警告，再依腳位更新；全部共用同一次掃描
			const blocksByPin = this.groupBlocksByPin();
			blocksByPin.forEach(blocks => blocks.forEach(block => block.setWarningText(null)));
			for (const pin in this.modes) {
				this.updateBlockWarnings(pin, blocksByPin.get(pin) || []);
			}
		},
	};

	// 在工作區變化時添加事件監聽
	if (window.getBlocklyWorkspace()) {
		// 添加工作區變化監聽器
		window.getBlocklyWorkspace().addChangeListener(function (event) {
			if (event.type === Blockly.Events.FINISHED_LOADING) {
				window.pinModeTracker.reset();
			}

			// 處理積木事件
			window.pinModeTracker.handleBlockEvent(event);
		});
	}
}

Blockly.Blocks['arduino_setup_loop'] = {
	init: function () {
		this.appendStatementInput('SETUP').setCheck(null).appendField(window.languageManager.getMessage('ARDUINO_SETUP'));
		this.appendStatementInput('LOOP').setCheck(null).appendField(window.languageManager.getMessage('ARDUINO_LOOP'));
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('ARDUINO_SETUP_LOOP_TOOLTIP', 'Basic structure of an Arduino program'));
		this.setHelpUrl('');
		this.setDeletable(false);
	},
};

Blockly.Blocks['arduino_digital_write'] = {
	init: function () {
		this.lastKnownBoard_ = window.currentBoard;

		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('ARDUINO_DIGITAL_WRITE'))
			.appendField(window.languageManager.getMessage('ARDUINO_PIN'))
			.appendField(
				new Blockly.FieldDropdown(function () {
					return window.getDigitalPinOptions();
				}),
				'PIN'
			);

		const valueInput = this.appendValueInput('VALUE')
			.setCheck(['Boolean', 'Number', 'String'])
			.appendField(window.languageManager.getMessage('ARDUINO_VALUE'));
		valueInput.connection.setShadowState({ type: 'arduino_level', fields: { LEVEL: 'LOW' } });

		this.setInputsInline(true);
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('ARDUINO_DIGITAL_WRITE_TOOLTIP', 'Write a digital output value to the selected pin'));
		this.setHelpUrl('');
	},

	onchange: function (e) {
		if (window.currentBoard !== this.lastKnownBoard_) {
			this.lastKnownBoard_ = window.currentBoard;
			const pinField = this.getField('PIN');
			if (pinField) {
				pinField.setValue(pinField.getValue());
				this.render();
			}
		}

		if (e.type === Blockly.Events.BLOCK_MOVE) {
			const valueInput = this.getInput('VALUE');
			if (valueInput && valueInput.connection && !valueInput.connection.targetConnection) {
				if (!valueInput.connection.getShadowState()) {
					valueInput.connection.setShadowState({ type: 'arduino_level', fields: { LEVEL: 'LOW' } });
				}
			}
		}

		// 當 digitalWrite 積木發生變化且在正常工作區中，設置腳位模式
		if (this.workspace && !this.workspace.isFlyout && !this.isInFlyout) {
			const pin = this.getFieldValue('PIN');
			if (pin) {
				// 設置腳位為 OUTPUT 模式，同時傳入積木 ID 以追踪最後修改的積木
				window.pinModeTracker.setMode(pin, 'OUTPUT', this.id);
			}
		}
	},
};

Blockly.Blocks['arduino_digital_read'] = {
	init: function () {
		this.lastKnownBoard_ = window.currentBoard;

		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('ARDUINO_DIGITAL_READ'))
			.appendField(window.languageManager.getMessage('ARDUINO_PIN'))
			.appendField(
				new Blockly.FieldDropdown(function () {
					return window.getDigitalPinOptions();
				}),
				'PIN'
			);
		this.setOutput(true, 'Boolean');
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('ARDUINO_DIGITAL_READ_TOOLTIP', 'Read the digital input value from the selected pin'));
		this.setHelpUrl('');
	},

	onchange: function (e) {
		if (window.currentBoard !== this.lastKnownBoard_) {
			this.lastKnownBoard_ = window.currentBoard;
			const pinField = this.getField('PIN');
			if (pinField) {
				pinField.setValue(pinField.getValue());
				this.render();
			}
		}

		// 當 digitalRead 積木發生變化且在正常工作區中，設置腳位模式
		if (this.workspace && !this.workspace.isFlyout && !this.isInFlyout) {
			const pin = this.getFieldValue('PIN');
			if (pin) {
				// 設置腳位為 INPUT 模式，同時傳入積木 ID 以追踪最後修改的積木
				window.pinModeTracker.setMode(pin, 'INPUT', this.id);
			}
		}
	},
};

Blockly.Blocks['arduino_analog_write'] = {
	init: function () {
		this.lastKnownBoard_ = window.currentBoard;
		const range = window.getAnalogOutputRange();
		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('ARDUINO_ANALOG_WRITE'))
			.appendField(window.languageManager.getMessage('ARDUINO_PIN'))
			.appendField(
				new Blockly.FieldDropdown(function () {
					// 使用支援PWM的引腳選項，因為類比寫入需要PWM信號
					return window.getPWMPinOptions();
				}),
				'PIN'
			);

		const valueInput = this.appendValueInput('VALUE')
			.setCheck(['Number', 'String'])
			.appendField(window.languageManager.getMessage('ARDUINO_VALUE'));
		valueInput.connection.setShadowState({ type: 'math_number', fields: { NUM: range.defaultValue } });

		this.setInputsInline(true);
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(
			window.languageManager.getMessage('ARDUINO_ANALOG_WRITE_TOOLTIP', 'Write an analog value ({0}-{1}) to the selected pin')
				.replace('{0}', range.min)
				.replace('{1}', range.max)
		);
		this.setHelpUrl('');
	},

	onchange: function (e) {
		if (window.currentBoard !== this.lastKnownBoard_) {
			this.lastKnownBoard_ = window.currentBoard;
			const range = window.getAnalogOutputRange();
			const pinField = this.getField('PIN');
			if (pinField) {
				pinField.setValue(pinField.getValue());
			}

			const valueBlock = this.getInput('VALUE').connection.targetBlock();
			if (valueBlock && valueBlock.type === 'math_number' && valueBlock.isShadow()) {
				const numField = valueBlock.getField('NUM');
				const currentValue = numField.getValue();
				if (currentValue < range.min) {
					numField.setValue(range.min);
				}
				if (currentValue > range.max) {
					numField.setValue(range.max);
				}
			}
			this.setTooltip(
				window.languageManager.getMessage('ARDUINO_ANALOG_WRITE_TOOLTIP', 'Write an analog value ({0}-{1}) to the selected pin')
					.replace('{0}', range.min)
					.replace('{1}', range.max)
			);
			this.render();
		}

		if (e.type === Blockly.Events.BLOCK_MOVE) {
			const valueInput = this.getInput('VALUE');
			if (valueInput && valueInput.connection && !valueInput.connection.targetConnection) {
				const range = window.getAnalogOutputRange();
				if (!valueInput.connection.getShadowState()) {
					valueInput.connection.setShadowState({ type: 'math_number', fields: { NUM: range.defaultValue } });
				}
			}
		}

		// 當 analogWrite 積木發生變化且在正常工作區中，設置腳位模式
		if (this.workspace && !this.workspace.isFlyout && !this.isInFlyout) {
			const pin = this.getFieldValue('PIN');
			if (pin) {
				// 設置腳位為 OUTPUT 模式，同時傳入積木 ID 以追踪最後修改的積木
				window.pinModeTracker.setMode(pin, 'OUTPUT', this.id);
			}
		}
	},
};

Blockly.Blocks['arduino_analog_read'] = {
	init: function () {
		this.lastKnownBoard_ = window.currentBoard;

		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('ARDUINO_ANALOG_READ'))
			.appendField(window.languageManager.getMessage('ARDUINO_PIN'))
			.appendField(
				new Blockly.FieldDropdown(function () {
					return window.getAnalogPinOptions();
				}),
				'PIN'
			);
		this.setOutput(true, 'Number');
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('ARDUINO_ANALOG_READ_TOOLTIP', 'Read the analog value from the selected pin'));
		this.setHelpUrl('');
	},

	onchange: function (e) {
		if (window.currentBoard !== this.lastKnownBoard_) {
			this.lastKnownBoard_ = window.currentBoard;
			const pinField = this.getField('PIN');
			if (pinField) {
				pinField.setValue(pinField.getValue());
				this.render();
			}
		}

		// 當 analogRead 積木發生變化且在正常工作區中，設置腳位模式
		if (this.workspace && !this.workspace.isFlyout && !this.isInFlyout) {
			const pin = this.getFieldValue('PIN');
			if (pin) {
				// 設置腳位為 INPUT 模式，同時傳入積木 ID 以追踪最後修改的積木
				window.pinModeTracker.setMode(pin, 'INPUT', this.id);
			}
		}
	},
};

Blockly.Blocks['arduino_delay'] = {
	init: function () {
		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('ARDUINO_DELAY'))
			.appendField(new Blockly.FieldNumber(1000, 0), 'TIME')
			.appendField(window.languageManager.getMessage('ARDUINO_DELAY_MS'));
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('loop_blocks');
		this.setTooltip(window.languageManager.getMessage('ARDUINO_DELAY_TOOLTIP', 'Pause the program for the specified number of milliseconds'));
		this.setHelpUrl('');
	},
};

Blockly.Blocks['arduino_level'] = {
	init: function () {
		this.appendDummyInput().appendField(
			new Blockly.FieldDropdown([
				['HIGH', 'HIGH'],
				['LOW', 'LOW'],
			]),
			'LEVEL'
		);
		this.setOutput(true, ['Boolean', 'Number']);
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('ARDUINO_LEVEL_TOOLTIP', 'Arduino HIGH (1) or LOW (0) constant'));
		this.setHelpUrl('https://www.arduino.cc/reference/en/language/variables/constants/constants/');
	},
};

Blockly.Blocks['arduino_pullup'] = {
	init: function () {
		this.lastKnownBoard_ = window.currentBoard;

		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('ARDUINO_PULLUP'))
			.appendField(window.languageManager.getMessage('ARDUINO_PIN'))
			.appendField(
				new Blockly.FieldDropdown(function () {
					return window.getPullupPinOptions();
				}),
				'PIN'
			);

		this.setInputsInline(true);
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('ARDUINO_PULLUP'));
		this.setHelpUrl('');
	},

	onchange: function (e) {
		if (window.currentBoard !== this.lastKnownBoard_) {
			this.lastKnownBoard_ = window.currentBoard;
			const pinField = this.getField('PIN');
			if (pinField) {
				pinField.setValue(pinField.getValue());
				this.render();
			}
		}

		// 當 pullup 積木發生變化時，更新腳位模式追蹤
		const pin = this.getFieldValue('PIN');
		if (pin) {
			// 檢查腳位模式是否與要求的模式衝突
			const currentMode = window.pinModeTracker.getMode(pin);
			// 只有當腳位模式已設定且不是輸入模式時顯示警告
			if (currentMode && currentMode !== 'INPUT' && currentMode !== 'INPUT_PULLUP') {
				window.pinModeTracker.setOwnWarning(pin, this, `腳位 ${pin} 被設為 ${currentMode} 模式，但 內部上拉電阻 需要 INPUT 模式`);
			} else {
				this.setWarningText(null);
				// 設置腳位模式為 INPUT_PULLUP
				window.pinModeTracker.setMode(pin, 'INPUT_PULLUP');
			}
		}
	},
};

// ESP32 PWM 設定積木
Blockly.Blocks['esp32_pwm_setup'] = {
	init: function () {
		const configurationIcon = new Blockly.FieldLabel('⚙️');
		configurationIcon.setAriaTypeName(
			window.languageManager.getMessage('BLOCKLY_ARIA_CONFIGURATION_ICON', 'Configuration')
		);
		this.appendDummyInput()
			.appendField(configurationIcon)
			.appendField(window.languageManager.getMessage('ESP32_PWM_SETUP', 'ESP32 PWM 設定'));

		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('ESP32_PWM_FREQUENCY', '頻率'))
			.appendField(new Blockly.FieldNumber(75000, 1, 80000, 1), 'FREQUENCY')
			.appendField('Hz');

		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('ESP32_PWM_RESOLUTION', '解析度'))
			.appendField(
				new Blockly.FieldDropdown([
					[window.languageManager.getMessage('ESP32_PWM_RESOLUTION_8BIT', '8 bit (0-255)'), '8'],
					[window.languageManager.getMessage('ESP32_PWM_RESOLUTION_10BIT', '10 bit (0-1023)'), '10'],
					[window.languageManager.getMessage('ESP32_PWM_RESOLUTION_12BIT', '12 bit (0-4095)'), '12'],
					[window.languageManager.getMessage('ESP32_PWM_RESOLUTION_13BIT', '13 bit (0-8191)'), '13'],
					[window.languageManager.getMessage('ESP32_PWM_RESOLUTION_14BIT', '14 bit (0-16383)'), '14'],
					[window.languageManager.getMessage('ESP32_PWM_RESOLUTION_15BIT', '15 bit (0-32767)'), '15'],
					[window.languageManager.getMessage('ESP32_PWM_RESOLUTION_16BIT', '16 bit (0-65535)'), '16'],
				]),
				'RESOLUTION'
			);

		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(
			window.languageManager.getMessage(
				'ESP32_PWM_RESOLUTION_TOOLTIP',
				'設定 ESP32 LEDC PWM 的頻率和解析度。限制: 頻率 × 2^解析度 ≤ 80,000,000'
			)
		);
		this.setHelpUrl('');
	},

	onchange: function (e) {
		// 即時更新全域 PWM 配置
		if (e.type === Blockly.Events.BLOCK_CHANGE && e.blockId === this.id) {
			const frequency = parseInt(this.getFieldValue('FREQUENCY')) || 75000;
			const resolution = parseInt(this.getFieldValue('RESOLUTION')) || 8;
			window.esp32PwmFrequency = frequency;
			window.esp32PwmResolution = resolution;
		}
	},
};

Blockly.Blocks['text_print'] = {
	init: function () {
		this.appendValueInput('TEXT').setCheck(null).appendField(window.languageManager.getMessage('TEXT_PRINT_SHOW'));
		this.appendDummyInput()
			.appendField(new Blockly.FieldCheckbox('TRUE'), 'NEW_LINE')
			.appendField(window.languageManager.getMessage('TEXT_PRINT_NEWLINE'));
		this.setInputsInline(true);
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('text_blocks');
		this.setTooltip(window.languageManager.getMessage('TEXT_PRINT_TOOLTIP', 'Show text in the serial monitor'));
		this.setHelpUrl('');
	},
};

Blockly.Blocks['arduino_pin_mode'] = {
	init: function () {
		this.lastKnownBoard_ = window.currentBoard;

		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('PIN_MODE_SET'))
			.appendField(window.languageManager.getMessage('ARDUINO_PIN'))
			.appendField(
				new Blockly.FieldDropdown(function () {
					return window.getDigitalPinOptions();
				}),
				'PIN'
			)
			.appendField(window.languageManager.getMessage('ARDUINO_MODE'))
			.appendField(
				new Blockly.FieldDropdown([
					[window.languageManager.getMessage('ARDUINO_MODE_INPUT'), 'INPUT'],
					[window.languageManager.getMessage('ARDUINO_MODE_OUTPUT'), 'OUTPUT'],
				]),
				'MODE'
			);

		this.setInputsInline(true);
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('ARDUINO_PIN_MODE_TOOLTIP', 'Set the selected pin to input or output mode'));
		this.setHelpUrl('');
	},

	onchange: function (e) {
		if (window.currentBoard !== this.lastKnownBoard_) {
			this.lastKnownBoard_ = window.currentBoard;
			const pinField = this.getField('PIN');
			if (pinField) {
				pinField.setValue(pinField.getValue());
				this.render();
			}
		}

		// 當 pinMode 積木發生變化時，更新腳位模式追蹤
		const pin = this.getFieldValue('PIN');
		const mode = this.getFieldValue('MODE');
		if (pin && mode) {
			// 這將觸發所有使用此腳位的積木更新其警告
			window.pinModeTracker.setMode(pin, mode);
		}
	},
};

Blockly.Blocks['math_map'] = {
	init: function () {
		this.appendValueInput('VALUE').setCheck('Number').appendField(window.languageManager.getMessage('MATH_MAP_VALUE'));
		this.appendValueInput('FROM_LOW').setCheck('Number').appendField('(');
		this.appendValueInput('FROM_HIGH').setCheck('Number').appendField(',');
		this.appendValueInput('TO_LOW').setCheck('Number').appendField('→');
		this.appendValueInput('TO_HIGH').setCheck('Number').appendField(',');
		this.appendDummyInput().appendField(')');
		this.setInputsInline(true);
		this.setOutput(true, 'Number');
		this.setStyle('math_blocks');
		this.setTooltip(window.languageManager.getMessage('MATH_MAP_TOOLTIP'));
		this.setHelpUrl('https://www.arduino.cc/reference/en/language/functions/math/map/');
	},
};

Blockly.Blocks['seven_segment_display'] = {
	init: function () {
		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('SEVEN_SEGMENT_DISPLAY'))
			.appendField(
				new Blockly.FieldDropdown([
					[window.languageManager.getMessage('SEVEN_SEGMENT_COMMON_CATHODE'), 'COMMON_CATHODE'],
					[window.languageManager.getMessage('SEVEN_SEGMENT_COMMON_ANODE'), 'COMMON_ANODE'],
				]),
				'TYPE'
			);
		const numberInput = this.appendValueInput('NUMBER')
			.setCheck('Number')
			.appendField(window.languageManager.getMessage('SEVEN_SEGMENT_NUMBER'));
		numberInput.connection.setShadowState({ type: 'math_number', fields: { NUM: 0 } });
		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('SEVEN_SEGMENT_DECIMAL_POINT'))
			.appendField(new Blockly.FieldCheckbox('FALSE'), 'DECIMAL_POINT');
		this.setInputsInline(true);
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('SEVEN_SEGMENT_TOOLTIP'));
		this.setHelpUrl('https://www.arduino.cc/reference/en/');
	},
};

Blockly.Blocks['seven_segment_pins'] = {
	init: function () {
		this.lastKnownBoard_ = window.currentBoard;

		this.appendDummyInput().appendField(window.languageManager.getMessage('SEVEN_SEGMENT_PINS_SET'));

		// 為七段顯示器的每個段位添加腳位設定
		const segments = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'];
		const positions = [
			[0, 0],
			[0, 1], // A, B
			[1, 0],
			[1, 1], // C, D
			[2, 0],
			[2, 1], // E, F
			[3, 0],
			[3, 1], // G, DP
		];

		for (let i = 0; i < segments.length; i++) {
			const segment = segments[i];
			const [row, col] = positions[i];

			this.appendDummyInput()
				.appendField(segment + ':')
				.appendField(
					new Blockly.FieldDropdown(function () {
						return window.getDigitalPinOptions();
					}),
					'PIN_' + segment
				)
				.setAlign(Blockly.ALIGN_RIGHT);
		}

		this.setInputsInline(false);
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('SEVEN_SEGMENT_PINS_TOOLTIP'));
		this.setHelpUrl('https://www.arduino.cc/reference/en/');
	},

	onchange: function () {
		if (window.currentBoard !== this.lastKnownBoard_) {
			this.lastKnownBoard_ = window.currentBoard;
			const segments = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'];

			for (const segment of segments) {
				const pinField = this.getField('PIN_' + segment);
				if (pinField) {
					pinField.setValue(pinField.getValue());
				}
			}
			this.render();
		}
	},
};

Blockly.Blocks['threshold_function_setup'] = {
	init: function () {
		this.appendDummyInput().appendField(window.blocklyRuntime.createImeSafeFieldTextInput('Func0'), 'NAME');
		this.appendDummyInput()
			.appendField(window.languageManager.getMessage('THRESHOLD_PIN'))
			.appendField(
				new Blockly.FieldDropdown(function () {
					return window.getAnalogPinOptions();
				}),
				'PIN'
			);
		const thresholdInput = this.appendValueInput('THRESHOLD')
			.setCheck('Number')
			.appendField(window.languageManager.getMessage('THRESHOLD_VALUE'));
		thresholdInput.connection.setShadowState({ type: 'math_number', fields: { NUM: 450 } });
		const highValueInput = this.appendValueInput('HIGH_VALUE').appendField(
			window.languageManager.getMessage('THRESHOLD_HIGH_VALUE')
		);
		highValueInput.connection.setShadowState({ type: 'math_number', fields: { NUM: 1 } });
		const lowValueInput = this.appendValueInput('LOW_VALUE').appendField(
			window.languageManager.getMessage('THRESHOLD_LOW_VALUE')
		);
		lowValueInput.connection.setShadowState({ type: 'math_number', fields: { NUM: 0 } });
		this.setInputsInline(true);
		this.setPreviousStatement(true, null);
		this.setNextStatement(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('THRESHOLD_TOOLTIP_SETUP'));
	},
};

Blockly.Blocks['threshold_function_read'] = {
	init: function () {
		// 初始化恢復函式名稱的屬性
		this.restoredFuncValue = 'Func0';

		this.appendDummyInput().appendField(
			new Blockly.FieldDropdown(() => {
				// 取得工作區 - 使用箭頭函數時 this 指向 Block 物件
				const workspace = this.workspace;
				if (!workspace) {
					log.info('無法取得工作區，返回預設選項 Func0');
					return [['Func0', 'Func0']];
				}

				// 優先使用從變異資料恢復的值，然後才是 getFieldValue
				// 這能解決初始化時序問題
				const currentValue = this.restoredFuncValue || this.getFieldValue('FUNC') || 'Func0';
				log.info(`threshold_function_read: 當前選擇的函式名稱: ${currentValue}`);

				// 先建立一個以當前值為首位的選項陣列
				const options = [[currentValue, currentValue]];

				// 找出所有 threshold_function_setup 積木
				const blocks = workspace.getAllBlocks(false);
				const setupBlocks = blocks.filter(block => block.type === 'threshold_function_setup');
				log.info(`threshold_function_read: 找到 ${setupBlocks.length} 個門檻值函式設定積木`);

				// 如果沒有找到設定積木，就只返回當前值
				if (setupBlocks.length === 0) {
					log.info('threshold_function_read: 未找到門檻值設定積木，僅返回當前選項');
					return options;
				}

				// 從設定積木中獲取所有函數名稱，排除當前值以避免重複
				setupBlocks.forEach(block => {
					const name = block.getFieldValue('NAME');
					if (name !== currentValue) {
						// 避免重複添加當前值
						options.push([name, name]);
						log.info(`threshold_function_read: 添加選項 ${name}`);
					}
				});

				log.info(`threshold_function_read: 返回選項清單: ${JSON.stringify(options)}`);
				return options;
			}),
			'FUNC'
		);
		this.setOutput(true, null);
		this.setStyle('arduino_blocks');
		this.setTooltip(window.languageManager.getMessage('THRESHOLD_TOOLTIP_READ'));
	},

	// 新增變異記錄方法，保存選擇的函式值
	mutationToDom: function () {
		const container = Blockly.utils.xml.createElement('mutation');
		const funcValue = this.getFieldValue('FUNC');
		// 同時更新恢復值屬性
		this.restoredFuncValue = funcValue;
		container.setAttribute('func', funcValue);
		log.info(`threshold_function_read: 儲存變異資料，函式名稱: ${funcValue}`);
		return container;
	},

	// 從變異記錄恢復選擇的函式值
	domToMutation: function (xmlElement) {
		const func = xmlElement.getAttribute('func');
		if (func) {
			log.info(`threshold_function_read: 從變異資料恢復函式名稱: ${func}`);
			// 在設置字段值的同時，也存儲到我們的備份屬性中
			this.restoredFuncValue = func;

			// 容錯處理：嘗試設定值，如果失敗則使用預設值
			try {
				this.getField('FUNC').setValue(func);
				log.info(`threshold_function_read: 已將函式名稱 ${func} 存入備份屬性`);
			} catch (error) {
				// 如果恢復的值無效（例如舊版本的 IR_LL, IR_M, IR_R），使用預設值
				const defaultValue = 'Func0';
				log.warn(`threshold_function_read: 無法設定函式名稱 "${func}"（可能是舊版本的值），改用預設值 "${defaultValue}"`);
				this.restoredFuncValue = defaultValue;
				this.getField('FUNC').setValue(defaultValue);
			}
		} else {
			log.warn('threshold_function_read: 變異資料中沒有找到函式名稱');
		}
	},

	// Blockly 13 JSON persistence path; XML mutation methods above are legacy import-only.
	saveExtraState: function () {
		return {
			func: this.getFieldValue('FUNC') || this.restoredFuncValue || 'Func0',
		};
	},

	loadExtraState: function (state) {
		const func = typeof state?.func === 'string' && state.func ? state.func : 'Func0';
		this.restoredFuncValue = func;
		const field = this.getField('FUNC');
		if (field) {
			try {
				field.setValue(func);
			} catch (error) {
				this.restoredFuncValue = 'Func0';
				field.setValue('Func0');
				log.warn(`threshold_function_read: JSON 狀態中的函式名稱 "${func}" 無效，改用預設值`, error);
			}
		}
	},

	// 新增變更處理函數，確保在運行時變更能被記錄
	onchange: function () {
		const currentValue = this.getFieldValue('FUNC');
		if (currentValue && currentValue !== this.restoredFuncValue) {
			log.info(`threshold_function_read: 函式名稱從 ${this.restoredFuncValue} 變更為 ${currentValue}`);
			this.restoredFuncValue = currentValue;
		}
	},
};

/**
 * 字串轉數字積木
 * 將字串轉換為整數或浮點數
 */
Blockly.Blocks['text_to_number'] = {
	init: function () {
		this.appendValueInput('TEXT').setCheck('String').appendField(window.languageManager.getMessage('TEXT_TO_NUMBER', '字串轉數字'));

		this.appendDummyInput().appendField(
			new Blockly.FieldDropdown([
				[window.languageManager.getMessage('TEXT_TO_NUMBER_INT', '整數'), 'INT'],
				[window.languageManager.getMessage('TEXT_TO_NUMBER_FLOAT', '浮點數'), 'FLOAT'],
			]),
			'TYPE'
		);

		this.setInputsInline(true);
		this.setOutput(true, 'Number');
		this.setColour(160); // Text 類別顏色
		this.setTooltip(window.languageManager.getMessage('TEXT_TO_NUMBER_TOOLTIP', '將字串轉換為數字（無效輸入回傳 0）'));
		this.setHelpUrl('');
	},
};

/**
 * 轉換為字串積木
 * 將數字、布林值等轉換為字串
 */
Blockly.Blocks['to_string'] = {
	init: function () {
		this.appendValueInput('VALUE')
			.setCheck(['Number', 'Boolean'])
			.appendField(window.languageManager.getMessage('TO_STRING', '轉為字串'));

		this.setInputsInline(true);
		this.setOutput(true, 'String');
		this.setColour(160); // Text 類別顏色
		this.setTooltip(window.languageManager.getMessage('TO_STRING_TOOLTIP', '將數字或布林值轉換為字串'));
		this.setHelpUrl('');
	},
};
