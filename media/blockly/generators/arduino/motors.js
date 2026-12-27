/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

// 模組載入時自動註冊需要強制掃描的積木類型
(function () {
	// 確保 arduinoGenerator 已初始化
	if (window.arduinoGenerator && typeof window.arduinoGenerator.registerAlwaysGenerateBlock === 'function') {
		// 註冊 servo_setup 積木
		window.arduinoGenerator.registerAlwaysGenerateBlock('servo_setup');
		// 註冊 encoder_setup 和 encoder_pid_setup 積木
		window.arduinoGenerator.registerAlwaysGenerateBlock('encoder_setup');
		window.arduinoGenerator.registerAlwaysGenerateBlock('encoder_pid_setup');
	} else {
		// 如果 arduinoGenerator 尚未初始化，則設置一個載入完成後執行的回調
		window.addEventListener('load', function () {
			if (window.arduinoGenerator && typeof window.arduinoGenerator.registerAlwaysGenerateBlock === 'function') {
				window.arduinoGenerator.registerAlwaysGenerateBlock('servo_setup');
				window.arduinoGenerator.registerAlwaysGenerateBlock('encoder_setup');
				window.arduinoGenerator.registerAlwaysGenerateBlock('encoder_pid_setup');
			}
		});
	}
})();

window.arduinoGenerator.forBlock['servo_setup'] = function (block) {
	try {
		const varName = block.getFieldValue('VAR');
		const pin = block.getFieldValue('PIN');
		const currentBoard = window.getCurrentBoard();

		// 添加對伺服馬達引腳的註釋說明
		window.arduinoGenerator.comments_['servo_pin'] = '// Note: servos need a PWM (pulse-width modulation) capable pin\n';

		// 根據開發板選擇適當的伺服馬達庫
		if (currentBoard === 'esp32') {
			// 使用 ESP32 專用的伺服馬達庫
			window.arduinoGenerator.includes_['servo'] = '#include <ESP32Servo.h>';

			// 需要為 ESP32 設置定時器
			window.arduinoGenerator.setupCode_.unshift('// Allow allocation of all timers');
			window.arduinoGenerator.setupCode_.unshift('ESP32PWM::allocateTimer(0);');
			window.arduinoGenerator.setupCode_.unshift('ESP32PWM::allocateTimer(1);');
			window.arduinoGenerator.setupCode_.unshift('ESP32PWM::allocateTimer(2);');
			window.arduinoGenerator.setupCode_.unshift('ESP32PWM::allocateTimer(3);');

			// 在 lib_deps 中添加 ESP32Servo 庫
			if (!window.arduinoGenerator.lib_deps_) {
				window.arduinoGenerator.lib_deps_ = [];
			}
			if (!window.arduinoGenerator.lib_deps_.includes('madhephaestus/ESP32Servo@^3.0.6')) {
				window.arduinoGenerator.lib_deps_.push('madhephaestus/ESP32Servo@^3.0.6');
			}
		} else {
			// 標準 Arduino 開發板的伺服馬達庫
			window.arduinoGenerator.includes_['servo'] = '#include <Servo.h>';

			// 在 lib_deps 中添加標準 Servo 庫
			if (!window.arduinoGenerator.lib_deps_) {
				window.arduinoGenerator.lib_deps_ = [];
			}
			if (!window.arduinoGenerator.lib_deps_.includes('arduino-libraries/Servo@^1.2.2')) {
				window.arduinoGenerator.lib_deps_.push('arduino-libraries/Servo@^1.2.2');
			}
		}

		// Declare servo variable (相同適用於所有開發板)
		window.arduinoGenerator.variables_['servo_' + varName] = `Servo ${varName};`;

		// 根據開發板設置伺服馬達
		if (currentBoard === 'esp32') {
			// ESP32 需要設置 PWM 頻率
			window.arduinoGenerator.setupCode_.push(`${varName}.setPeriodHertz(50);  // Standard 50 Hz servo`);
			window.arduinoGenerator.setupCode_.push(
				`${varName}.attach(${pin}, 500, 2400);  // SG90 servo min/max pulse: 500us and 2400us`
			);
		} else {
			// 標準 Arduino 設置
			window.arduinoGenerator.setupCode_.push(`${varName}.attach(${pin});`);
		}

		return '';
	} catch (e) {
		log.error('Servo setup code generation error:', e);
		return '';
	}
};

window.arduinoGenerator.forBlock['servo_move'] = function (block) {
	try {
		const varName = block.getFieldValue('VAR');
		const angle = window.arduinoGenerator.valueToCode(block, 'ANGLE', window.arduinoGenerator.ORDER_NONE) || '90';
		const currentBoard = window.getCurrentBoard();

		// 根據開發板選擇適當的伺服馬達庫
		if (currentBoard === 'esp32') {
			window.arduinoGenerator.includes_['servo'] = '#include <ESP32Servo.h>';
		} else {
			window.arduinoGenerator.includes_['servo'] = '#include <Servo.h>';
		}

		// 使用 constrain() 確保角度值在 0~180 範圍內
		return `${varName}.write(constrain(${angle}, 0, 180));\n`;
	} catch (e) {
		log.error('Servo move code generation error:', e);
		return '';
	}
};

// 新增伺服馬達停止積木的程式碼生成器
window.arduinoGenerator.forBlock['servo_stop'] = function (block) {
	try {
		const varName = block.getFieldValue('VAR');
		const currentBoard = window.getCurrentBoard();

		// 根據開發板選擇適當的伺服馬達庫
		if (currentBoard === 'esp32') {
			window.arduinoGenerator.includes_['servo'] = '#include <ESP32Servo.h>';
		} else {
			window.arduinoGenerator.includes_['servo'] = '#include <Servo.h>';
		}

		// 停止伺服馬達輸出的程式碼對所有開發板都相同
		return `${varName}.detach();\n`;
	} catch (e) {
		log.error('Servo stop code generation error:', e);
		return '';
	}
};

// 編碼馬達設定積木的程式碼生成器
window.arduinoGenerator.forBlock['encoder_setup'] = function (block) {
	try {
		const varName = block.getFieldValue('VAR');
		const pinA = block.getFieldValue('PIN_A');
		const pinB = block.getFieldValue('PIN_B');
		const useInterrupt = block.getFieldValue('USE_INTERRUPT') === 'TRUE';
		const currentBoard = window.getCurrentBoard();
		// 添加對編碼馬達引腳的註釋說明
		if (useInterrupt) {
			window.arduinoGenerator.comments_['encoder_pin'] = '// Note: encoder motor uses hardware-interrupt capable pins\n';
		} else {
			window.arduinoGenerator.comments_['encoder_pin'] = '// Note: connect the encoder motor to hardware-interrupt capable pins for better performance\n';
		}

		// 根據開發板選擇適當的編碼馬達庫
		if (currentBoard === 'esp32') {
			// 使用 ESP32 專用的編碼馬達庫
			window.arduinoGenerator.includes_['encoder'] = '#include <ESP32Encoder.h>';

			// 在 lib_deps 中添加 ESP32Encoder 庫
			if (!window.arduinoGenerator.lib_deps_) {
				window.arduinoGenerator.lib_deps_ = [];
			}
			if (!window.arduinoGenerator.lib_deps_.includes('madhephaestus/ESP32Encoder@^0.11.7')) {
				window.arduinoGenerator.lib_deps_.push('madhephaestus/ESP32Encoder@^0.11.7');
			}

			// 宣告編碼馬達變數
			window.arduinoGenerator.variables_['encoder_' + varName] = `ESP32Encoder ${varName};`; // 設置 ESP32 編碼馬達
			window.arduinoGenerator.setupCode_.push(`// Set up encoder motor ${varName}`);
			window.arduinoGenerator.setupCode_.push(`ESP32Encoder::useInternalWeakPullResistors=puType::up;`);
			window.arduinoGenerator.setupCode_.push(`${varName}.attachHalfQuad(${pinA}, ${pinB});`);
			window.arduinoGenerator.setupCode_.push(`${varName}.clearCount();`);
		} else {
			// 標準 Arduino 開發板的編碼馬達庫
			window.arduinoGenerator.includes_['encoder'] = '#include <Encoder.h>';

			// 在 lib_deps 中添加標準 Encoder 庫
			if (!window.arduinoGenerator.lib_deps_) {
				window.arduinoGenerator.lib_deps_ = [];
			}
			if (!window.arduinoGenerator.lib_deps_.includes('paulstoffregen/Encoder@^1.4.4')) {
				window.arduinoGenerator.lib_deps_.push('paulstoffregen/Encoder@^1.4.4');
			}

			// 宣告編碼馬達變數
			window.arduinoGenerator.variables_['encoder_' + varName] = `Encoder ${varName}(${pinA}, ${pinB});`;
		}

		return '';
	} catch (e) {
		log.error('Encoder setup code generation error:', e);
		return '';
	}
};

// 讀取編碼馬達位置積木的程式碼生成器
window.arduinoGenerator.forBlock['encoder_read'] = function (block) {
	try {
		const varName = block.getFieldValue('VAR');
		const currentBoard = window.getCurrentBoard();

		// 根據開發板選擇適當的編碼馬達庫
		if (currentBoard === 'esp32') {
			window.arduinoGenerator.includes_['encoder'] = '#include <ESP32Encoder.h>';
			return [`${varName}.getCount()`, window.arduinoGenerator.ORDER_FUNCTION_CALL];
		} else {
			window.arduinoGenerator.includes_['encoder'] = '#include <Encoder.h>';
			return [`${varName}.read()`, window.arduinoGenerator.ORDER_FUNCTION_CALL];
		}
	} catch (e) {
		log.error('Encoder read code generation error:', e);
		return ['0', window.arduinoGenerator.ORDER_ATOMIC];
	}
};

/**
 * 計數器歸零時，同一顆馬達的速度模式 PID 也要從 0 重新計數，
 * 否則下一次取樣會把整段歸零量當成速度，馬達瞬間全速。
 * @param {Blockly.Block} block encoder_reset 積木
 * @returns {string} 重設 lastCount 的程式碼，沒有速度模式 PID 時為空字串
 */
function resetSpeedPidCounts(block) {
	const names = block.workspace
		.getBlocksByType('encoder_pid_setup', false)
		.filter(setup => setup.isEnabled() && setup.getFieldValue('MODE') === 'SPEED' && setup.getFieldValue('VAR') === block.getFieldValue('VAR'))
		.map(setup => setup.getFieldValue('PID_VAR'));
	return [...new Set(names)].map(name => `${name}_lastCount = 0;\n`).join('');
}

// 重設編碼馬達積木的程式碼生成器
window.arduinoGenerator.forBlock['encoder_reset'] = function (block) {
	try {
		const varName = block.getFieldValue('VAR');
		const currentBoard = window.getCurrentBoard();

		// 根據開發板選擇適當的編碼馬達庫
		if (currentBoard === 'esp32') {
			window.arduinoGenerator.includes_['encoder'] = '#include <ESP32Encoder.h>';
			return `${varName}.clearCount();\n${resetSpeedPidCounts(block)}`;
		} else {
			window.arduinoGenerator.includes_['encoder'] = '#include <Encoder.h>';
			return `${varName}.write(0);\n${resetSpeedPidCounts(block)}`;
		}
	} catch (e) {
		log.error('Encoder reset code generation error:', e);
		return '';
	}
};

// PID控制器設定積木的程式碼生成器
window.arduinoGenerator.forBlock['encoder_pid_setup'] = function (block) {
	try {
		const pidVarName = block.getFieldValue('PID_VAR');
		const encoderVarName = block.getFieldValue('VAR');
		const mode = block.getFieldValue('MODE') || 'POSITION';
		const kp = block.getFieldValue('KP');
		const ki = block.getFieldValue('KI');
		const kd = block.getFieldValue('KD');
		const currentBoard = window.getCurrentBoard();

		// 儲存 PID 名稱對應的編碼器名稱和模式（供 encoder_pid_compute 使用）
		if (!window.arduinoGenerator.pidEncoderMap_) {
			window.arduinoGenerator.pidEncoderMap_ = {};
		}
		window.arduinoGenerator.pidEncoderMap_[pidVarName] = {
			encoder: encoderVarName,
			mode: mode,
		};

		// 添加 QuickPID 庫
		window.arduinoGenerator.includes_['quickpid'] = '#include <QuickPID.h>';
		// 在 lib_deps 中添加 QuickPID 庫
		if (!window.arduinoGenerator.lib_deps_) {
			window.arduinoGenerator.lib_deps_ = [];
		}
		if (!window.arduinoGenerator.lib_deps_.includes('Dlloydev/QuickPID@^3.1.9')) {
			window.arduinoGenerator.lib_deps_.push('Dlloydev/QuickPID@^3.1.9');
		}

		// 宣告 PID 控制器變數和所需的輸入輸出變數
		window.arduinoGenerator.variables_[`pid_input_${pidVarName}`] = `float ${pidVarName}_input = 0;`;
		window.arduinoGenerator.variables_[`pid_setpoint_${pidVarName}`] = `float ${pidVarName}_setpoint = 0;`;
		window.arduinoGenerator.variables_[`pid_output_${pidVarName}`] = `float ${pidVarName}_output = 0;`;
		window.arduinoGenerator.variables_[`pid_${pidVarName}`] =
			`QuickPID ${pidVarName}(&${pidVarName}_input, &${pidVarName}_output, &${pidVarName}_setpoint, ${kp}, ${ki}, ${kd}, QuickPID::Action::direct);`;

		// 速度模式需要額外的 lastCount 變數來計算速度
		if (mode === 'SPEED') {
			window.arduinoGenerator.variables_[`pid_lastCount_${pidVarName}`] = `long ${pidVarName}_lastCount = 0;`;
		}

		// 設置 PID 控制器
		const modeComment = mode === 'SPEED' ? 'speed control' : 'position control';
		window.arduinoGenerator.setupCode_.push(`// Set up PID controller ${pidVarName} for encoder motor ${encoderVarName} (${modeComment})`);
		window.arduinoGenerator.setupCode_.push(`${pidVarName}.SetMode(QuickPID::Control::automatic);`);
		window.arduinoGenerator.setupCode_.push(`${pidVarName}.SetOutputLimits(-255, 255);`);
		window.arduinoGenerator.setupCode_.push(`${pidVarName}.SetSampleTimeUs(10000);  // 10 ms update interval`);

		return '';
	} catch (e) {
		log.error('Encoder PID setup code generation error:', e);
		return '';
	}
};

// 計算PID積木的程式碼生成器
window.arduinoGenerator.forBlock['encoder_pid_compute'] = function (block) {
	try {
		const pidVarName = block.getFieldValue('PID_VAR');
		const targetValue = window.arduinoGenerator.valueToCode(block, 'TARGET', window.arduinoGenerator.ORDER_NONE) || '0';
		const currentBoard = window.getCurrentBoard();

		// 從映射中取得對應的編碼器名稱和模式
		const pidConfig = window.arduinoGenerator.pidEncoderMap_?.[pidVarName];
		const encoderVarName = pidConfig?.encoder || 'encoder';
		const mode = pidConfig?.mode || 'POSITION';

		// 根據板卡選擇正確的編碼器讀取方法
		const encoderReadMethod = currentBoard === 'esp32' ? 'getCount()' : 'read()';

		// 建立 PID 計算輔助函數 - 確保計算邏輯在需要時被執行
		const funcName = `${pidVarName}_compute`;
		if (mode === 'SPEED') {
			// 速度模式：計算編碼器讀數的變化量作為輸入
			window.arduinoGenerator.functions_[funcName] = `
// PID speed control computation - ${pidVarName}
float ${funcName}(float targetSpeed) {
  long ${pidVarName}_currentCount = ${encoderVarName}.${encoderReadMethod};
  ${pidVarName}_input = ${pidVarName}_currentCount - ${pidVarName}_lastCount;
  ${pidVarName}_setpoint = targetSpeed;
  // Restart counting only when the 10 ms sample was used; otherwise a fast loop() always measures a speed near 0
  if (${pidVarName}.Compute()) ${pidVarName}_lastCount = ${pidVarName}_currentCount;
  return ${pidVarName}_output;
}
`;
		} else {
			// 位置模式：直接使用編碼器讀數作為輸入
			window.arduinoGenerator.functions_[funcName] = `
// PID position control computation - ${pidVarName}
float ${funcName}(float targetPosition) {
  ${pidVarName}_input = ${encoderVarName}.${encoderReadMethod};
  ${pidVarName}_setpoint = targetPosition;
  ${pidVarName}.Compute();
  return ${pidVarName}_output;
}
`;
		}

		// 返回函數呼叫，確保計算邏輯在表達式求值時執行
		return [`${funcName}(${targetValue})`, window.arduinoGenerator.ORDER_FUNCTION_CALL];
	} catch (e) {
		log.error('Encoder PID compute code generation error:', e);
		return ['0', window.arduinoGenerator.ORDER_ATOMIC];
	}
};

// 重設PID積木的程式碼生成器
window.arduinoGenerator.forBlock['encoder_pid_reset'] = function (block) {
	try {
		const pidVarName = block.getFieldValue('PID_VAR');

		// 從映射中取得對應的模式
		const pidConfig = window.arduinoGenerator.pidEncoderMap_?.[pidVarName];
		const mode = pidConfig?.mode || 'POSITION';

		let code = `// Reset PID controller - ${pidVarName}\n`;

		// 重設 PID 控制器的積分項和輸出
		code += `${pidVarName}_input = 0;\n`;
		code += `${pidVarName}_setpoint = 0;\n`;
		code += `${pidVarName}_output = 0;\n`;
		code += `${pidVarName}.SetMode(QuickPID::Control::manual);\n`;
		code += `${pidVarName}.SetMode(QuickPID::Control::automatic);\n`;

		// 速度模式從目前位置重新計數；編碼器本身沒有歸零，寫 0 會讓下一次取樣量到整段累積值而瞬間全速
		if (mode === 'SPEED') {
			const encoderReadMethod = window.getCurrentBoard() === 'esp32' ? 'getCount()' : 'read()';
			code += `${pidVarName}_lastCount = ${pidConfig.encoder}.${encoderReadMethod};\n`;
		}

		return code;
	} catch (e) {
		log.error('Encoder PID reset code generation error:', e);
		return '';
	}
};
