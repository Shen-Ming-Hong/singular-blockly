/**
 * TXT Multi-flow Code Generation Tests
 *
 * 檢查 TXT 產生器與積木定義的原始碼契約，以及實際執行產生器的輸出。
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

suite('TXT Multi-flow Code Generation Tests', () => {
	suite('多流程主程式骨架', () => {
		test('TXT generator 應提供 quote_ helper，供流程名稱與文字積木安全轉義', () => {
			const generatorIndexPath = path.join(
				__dirname,
				'..',
				'..',
				'..',
				'media',
				'blockly',
				'generators',
				'txt',
				'index.js'
			);
			const generatorTxtPath = path.join(
				__dirname,
				'..',
				'..',
				'..',
				'media',
				'blockly',
				'generators',
				'txt',
				'txt.js'
			);

			const generatorIndexSource = fs.readFileSync(generatorIndexPath, 'utf8');
			const generatorTxtSource = fs.readFileSync(generatorTxtPath, 'utf8');

			assert.match(
				generatorIndexSource,
				/window\.txtGenerator\.quote_\s*=\s*function\s*\(/,
				'TXT generator 應定義 quote_ helper，避免流程命名與文字積木 codegen 發生 TypeError'
			);
			assert.match(
				generatorTxtSource,
				/threadNameLiteral:\s*window\.txtGenerator\.quote_\(/,
				'txt_process 應透過 quote_ 轉義 thread name literal'
			);
		});

		test('txt_wait 應使用 wall-clock delay，而非 txt.updateWait', () => {
			const generatorTxtPath = path.join(
				__dirname,
				'..',
				'..',
				'..',
				'media',
				'blockly',
				'generators',
				'txt',
				'txt.js'
			);
			const generatorTxtSource = fs.readFileSync(generatorTxtPath, 'utf8');
			const txtWaitMatch = generatorTxtSource.match(
				/window\.txtGenerator\.forBlock\['txt_wait'\]\s*=\s*function\s*\(block\)\s*{[\s\S]*?};/
			);

			assert.ok(txtWaitMatch, 'TXT generator 應定義 txt_wait generator');

			const txtWaitSource = txtWaitMatch[0];
			const txtWaitExecutableSource = txtWaitSource
				.replace(/\/\*[\s\S]*?\*\//g, '')
				.replace(/^\s*\/\/.*$/gm, '');

			assert.match(
				txtWaitSource,
				/addImport\('import time'\)/,
				'txt_wait 應引入 time 模組'
			);
			assert.match(
				txtWaitSource,
				/time\.sleep\(/,
				'txt_wait 應使用 wall-clock delay 只暫停目前流程'
			);
			assert.doesNotMatch(
				txtWaitExecutableSource,
				/txt\.updateWait\(/,
				'txt_wait 不應再直接呼叫 txt.updateWait()，避免多流程延遲互相干擾'
			);
		});

		test('txt_motor_speed 應支援 MOTOR/LAMP/legacy component generator modes', () => {
			const generatorTxtPath = path.join(
				__dirname,
				'..',
				'..',
				'..',
				'media',
				'blockly',
				'generators',
				'txt',
				'txt.js'
			);
			const generatorTxtSource = fs.readFileSync(generatorTxtPath, 'utf8');
			const txtMotorSpeedMatch = generatorTxtSource.match(
				/window\.txtGenerator\.forBlock\['txt_motor_speed'\]\s*=\s*function\s*\(block\)\s*{[\s\S]*?};/
			);

			assert.ok(txtMotorSpeedMatch, 'TXT generator 應定義 txt_motor_speed generator');
			const txtMotorSpeedSource = `${txtMotorSpeedMatch[0]}\n${generatorTxtSource}`;

			assert.match(txtMotorSpeedSource, /normalizeTxtMOutputComponent|normalizeComponent/, 'generator 應對缺失、空字串或未知 COMPONENT 做 MOTOR fallback');
			assert.match(txtMotorSpeedSource, /generatorMode/, 'generator 分支應消費 component metadata');
			assert.match(txtMotorSpeedSource, /signed-speed/, 'MOTOR 應保留 signed speed mode');
			assert.match(txtMotorSpeedSource, /unsigned-level/, 'LAMP 應使用 unsigned 0..512 output level mode');
			assert.match(txtMotorSpeedSource, /DIRECTION/, 'MOTOR mode 應保留方向欄位');
			assert.match(txtMotorSpeedSource, /max\(0, min\(512, int\(/, 'LAMP mode 應限制為非負 0..512');
		});

		test('txt_motor_stop 與 txt_stop_all 應維持 M/O 停止語意', () => {
			const generatorTxtPath = path.join(
				__dirname,
				'..',
				'..',
				'..',
				'media',
				'blockly',
				'generators',
				'txt',
				'txt.js'
			);
			const generatorTxtSource = fs.readFileSync(generatorTxtPath, 'utf8');
			const stopSource = generatorTxtSource.match(
				/window\.txtGenerator\.forBlock\['txt_motor_stop'\]\s*=\s*function\s*\(block\)\s*{[\s\S]*?};/
			)?.[0] ?? '';
			const stopAllSource = generatorTxtSource.match(
				/window\.txtGenerator\.forBlock\['txt_stop_all'\]\s*=\s*function\s*\([^)]*\)\s*{[\s\S]*?};/
			)?.[0] ?? '';

			assert.match(stopSource, /setSpeed\(0\)/, 'txt_motor_stop 應只將選取 M 埠歸零');
			assert.doesNotMatch(stopSource, /COMPONENT|component/i, 'txt_motor_stop 不應推論 component');
			assert.match(stopAllSource, /for \(let i = 1; i <= 4; i\+\+\)/, 'txt_stop_all 應停止 M1-M4');
			// ftrobopy 的 setSpeed(0) 會把 O(2n-1) 和 O(2n) 都歸零；再呼叫 txt.output(1..8) 每次要多等一個資料交換週期
			assert.match(stopAllSource, /setSpeed\(0\)/, 'txt_stop_all 停止 M1-M4 時也會關閉 O1-O8');
			assert.doesNotMatch(stopAllSource, /txt\.output\(/, 'txt_stop_all 不應再逐一建立 O 輸出');
		});

		test('TXT generator 應記錄 M/O usage metadata 且保留 setup 前掃描流程', () => {
			const generatorIndexPath = path.join(
				__dirname,
				'..',
				'..',
				'..',
				'media',
				'blockly',
				'generators',
				'txt',
				'index.js'
			);
			const generatorTxtPath = path.join(
				__dirname,
				'..',
				'..',
				'..',
				'media',
				'blockly',
				'generators',
				'txt',
				'txt.js'
			);
			const generatorIndexSource = fs.readFileSync(generatorIndexPath, 'utf8');
			const generatorTxtSource = fs.readFileSync(generatorTxtPath, 'utf8');

			assert.match(generatorIndexSource, /mOutputUsages_\s*=\s*\[\]/, 'generator 應初始化 M usage metadata');
			assert.match(generatorIndexSource, /oOutputUsages_\s*=\s*\[\]/, 'generator 應初始化 O usage metadata');
			assert.match(generatorIndexSource, /addMOutputUsage/, 'generator 應提供 M output usage recorder');
			assert.match(generatorIndexSource, /addOOutputUsage/, 'generator 應提供 O output usage recorder');
			assert.match(generatorTxtSource, /addMOutputUsage\(motor, component, block\.id\)/, 'txt_motor_speed 應記錄 M/component usage');
			assert.match(generatorTxtSource, /addOOutputUsage\(output, block\.id\)/, 'txt_output 應記錄 O usage');
			assert.match(
				generatorIndexSource,
				/for \(const block of processBlocks\) \{\s*this\.blockToCode\(block\);\s*\}[\s\S]*if \(primarySetupBlock\)/,
				'process blocks 應仍在 txt_setup 前先掃描，確保 buildPreCreations 可取得硬體 usage'
			);
		});

		test('停用非必要頂層積木應被跳過，但啟用的 setup 與 process 仍會產生', () => {
			const generatorIndexPath = path.join(
				__dirname, '..', '..', '..', 'media', 'blockly', 'generators', 'txt', 'index.js'
			);
			const source = fs.readFileSync(generatorIndexPath, 'utf8');
			assert.match(source, /if \(!block\.isEnabled\(\) \|\| block\.getInheritedDisabled\(\)\)/);
			assert.match(source, /case 'txt_setup':[\s\S]*setupBlocks\.push\(block\)/);
			assert.match(source, /case 'txt_process':[\s\S]*processBlocks\.push\(block\)/);
			assert.match(source, /for \(const block of processBlocks\)[\s\S]*if \(primarySetupBlock\)/);
		});
	});
});
