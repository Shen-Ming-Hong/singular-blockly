/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 圖形化積木設計器（073）：用設計積木拼出積木外觀，自動產生 C++ 函式框架，
 * 使用者只填函式本體；結果存成專案內的積木包，沿用 072 的載入、產生器與佔位機制。
 *
 * 依賴 blocklyEdit.js 的全域：blockPackManager、formatBlockPackMessage、currentTheme、toast、showConfirmDialog。
 */
(function () {
	const Blockly = window.Blockly;
	if (!Blockly || !window.blockPacks) return;

	const DESIGN_FORMAT_VERSION = 1;
	const ROOT_TYPE = 'bd_block';
	const PIECE_CHECK = 'bd_piece';
	// 與 src/services/blockPackValidator.ts 的 LIB_DEP 相同：只接受 PlatformIO 函式庫庫存的 owner/name@版本
	const LIB_DEP = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.][A-Za-z0-9_. -]*@[~^]?\d+\.\d+\.\d+$/;
	const CPP_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
	const CPP_KEYWORDS = new Set(
		(
			'alignas alignof and asm auto bool break case catch char class const constexpr continue decltype default delete do double ' +
			'else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept not nullptr ' +
			'operator or private protected public register return short signed sizeof static struct switch template this throw true try ' +
			'typedef typeid typename union unsigned using virtual void volatile while xor setup loop main String byte word boolean'
		).split(' ')
	);
	const RETURN_TYPES = { statement: 'void', Number: 'float', Boolean: 'bool', String: 'String' };
	const DEFAULT_RETURNS = { Number: 'return 0;', Boolean: 'return false;', String: 'return "";' };
	const PIECE_COLOURS = { text: 160, pin: 20, number: 230, textfield: 290, dropdown: 330, value: 200, statement: 120 };

	function t(key, fallback, ...args) {
		return formatBlockPackMessage(key, fallback, ...args);
	}

	function nameValidator(value) {
		const trimmed = String(value || '').trim();
		return CPP_IDENTIFIER.test(trimmed) ? trimmed : null;
	}

	/**
	 * 形狀選擇器：外形取自編輯器實際使用的 Blockly thrasos 渲染器，
	 * 與工具箱中的積木一致（陳述積木上缺口下凸榫、值積木左側輸出接頭）。
	 */
	const SAMPLE_PREFIX = 'bd_shape_';
	const SHAPES = [
		{ value: 'statement', key: 'BLOCK_DESIGNER_SHAPE_STATEMENT', fallback: 'does something', sample: '▶ ▶ ▶' },
		{ value: 'Number', key: 'BLOCK_DESIGNER_SHAPE_NUMBER', fallback: 'returns a number', sample: '123' },
		{ value: 'Boolean', key: 'BLOCK_DESIGNER_SHAPE_BOOLEAN', fallback: 'returns true/false', sample: '✓ ✗' },
		{ value: 'String', key: 'BLOCK_DESIGNER_SHAPE_STRING', fallback: 'returns text', sample: '"abc"' },
	];

	// ===== 設計用積木 =====

	function defineDesignBlocks() {
		for (const shape of SHAPES) {
			Blockly.Blocks[SAMPLE_PREFIX + shape.value] = {
				init() {
					this.appendDummyInput().appendField(shape.sample);
					if (shape.value === 'statement') {
						this.setPreviousStatement(true);
						this.setNextStatement(true);
					} else {
						this.setOutput(true, shape.value);
					}
				},
			};
		}

		Blockly.Blocks[ROOT_TYPE] = {
			init() {
				// 形狀由設計器上方的圖形選擇器設定，欄位只負責保存
				this.appendDummyInput()
					.appendField(t('BLOCK_DESIGNER_ROOT_FUNCTION', 'function name'))
					.appendField(new Blockly.FieldTextInput('readSensor', nameValidator), 'FUNCTION')
					.appendField(new Blockly.FieldDropdown(SHAPES.map(shape => [shape.value, shape.value])), 'SHAPE');
				this.getField('SHAPE').setVisible(false);
				this.appendStatementInput('PIECES').setCheck(PIECE_CHECK).appendField(t('BLOCK_DESIGNER_ROOT_PIECES', 'pieces, left to right'));
				this.setColour(60);
				this.setDeletable(false);
				this.setTooltip(t('BLOCK_DESIGNER_ROOT_TOOLTIP', 'Stack pieces here. They appear on the block from left to right.'));
			},
		};

		const piece = (type, colourKey, build, tooltipKey, tooltip) => {
			Blockly.Blocks[type] = {
				init() {
					build(this);
					this.setPreviousStatement(true, PIECE_CHECK);
					this.setNextStatement(true, PIECE_CHECK);
					this.setColour(PIECE_COLOURS[colourKey]);
					this.setTooltip(t(tooltipKey, tooltip));
				},
			};
		};
		const nameField = (block, label, value) =>
			block.appendDummyInput().appendField(label).appendField(new Blockly.FieldTextInput(value, nameValidator), 'NAME');

		piece(
			'bd_text',
			'text',
			block => block.appendDummyInput().appendField(t('BLOCK_DESIGNER_PIECE_TEXT', 'text')).appendField(new Blockly.FieldTextInput(t('BLOCK_DESIGNER_DEFAULT_TEXT', 'read sensor')), 'TEXT'),
			'BLOCK_DESIGNER_PIECE_TEXT_TOOLTIP',
			'Words shown on the block.'
		);
		piece(
			'bd_pin',
			'pin',
			block => {
				nameField(block, t('BLOCK_DESIGNER_PIECE_PIN', 'pin'), 'pin');
				block.inputList[0]
					.appendField(
						new Blockly.FieldDropdown(() => [
							[t('BLOCK_DESIGNER_PIN_INPUT', 'input'), 'input'],
							[t('BLOCK_DESIGNER_PIN_OUTPUT', 'output'), 'output'],
						]),
						'DIRECTION'
					)
					.appendField(
						new Blockly.FieldDropdown(() => [
							[t('BLOCK_DESIGNER_PIN_DIGITAL', 'digital'), 'digital'],
							[t('BLOCK_DESIGNER_PIN_ANALOG', 'analog'), 'analog'],
						]),
						'MODE'
					);
			},
			'BLOCK_DESIGNER_PIECE_PIN_TOOLTIP',
			'A GPIO pin menu. The function receives the pin number.'
		);
		piece(
			'bd_number',
			'number',
			block => {
				nameField(block, t('BLOCK_DESIGNER_PIECE_NUMBER', 'number'), 'count');
				block.inputList[0]
					.appendField(t('BLOCK_DESIGNER_DEFAULT', 'default'))
					.appendField(new Blockly.FieldNumber(1), 'DEFAULT')
					.appendField(new Blockly.FieldCheckbox('FALSE'), 'DECIMAL')
					.appendField(t('BLOCK_DESIGNER_DECIMAL', 'decimals'));
			},
			'BLOCK_DESIGNER_PIECE_NUMBER_TOOLTIP',
			'A number the student types on the block.'
		);
		piece(
			'bd_textfield',
			'textfield',
			block => {
				nameField(block, t('BLOCK_DESIGNER_PIECE_TEXTFIELD', 'text box'), 'message');
				block.inputList[0].appendField(t('BLOCK_DESIGNER_DEFAULT', 'default')).appendField(new Blockly.FieldTextInput('hello'), 'DEFAULT');
			},
			'BLOCK_DESIGNER_PIECE_TEXTFIELD_TOOLTIP',
			'Text the student types on the block.'
		);
		piece(
			'bd_dropdown',
			'dropdown',
			block => {
				nameField(block, t('BLOCK_DESIGNER_PIECE_DROPDOWN', 'menu'), 'mode');
				block.inputList[0]
					.appendField(t('BLOCK_DESIGNER_OPTIONS', 'options'))
					.appendField(new Blockly.FieldTextInput(t('BLOCK_DESIGNER_DEFAULT_OPTIONS', 'low, medium, high')), 'OPTIONS');
			},
			'BLOCK_DESIGNER_PIECE_DROPDOWN_TOOLTIP',
			'A menu. Separate options with commas. The function receives 0 for the first option, 1 for the next, and so on.'
		);
		piece(
			'bd_value',
			'value',
			block => {
				nameField(block, t('BLOCK_DESIGNER_PIECE_VALUE', 'slot for a block'), 'value');
				const input = block.inputList[0];
				// 預設值欄位依資料型別切換：數字輸入框、真假選單、文字輸入框
				const setDefaultField = check => {
					const previous = block.getField('DEFAULT');
					const old = previous ? previous.getValue() : null;
					if (previous) input.removeField('DEFAULT');
					let field;
					if (check === 'Boolean') {
						field = new Blockly.FieldDropdown(() => [
							[t('BLOCK_DESIGNER_TRUE', 'true'), 'true'],
							[t('BLOCK_DESIGNER_FALSE', 'false'), 'false'],
						]);
						if (old === 'false') field.setValue('false');
					} else if (check === 'String') {
						field = new Blockly.FieldTextInput(typeof old === 'string' && !/^(true|false)$/.test(old) ? old : '');
					} else {
						field = new Blockly.FieldNumber(Number.isFinite(Number(old)) && old !== 'true' && old !== 'false' ? Number(old) : 0);
					}
					input.appendField(field, 'DEFAULT');
				};
				input.appendField(
					new Blockly.FieldDropdown(
						() => [
							[t('BLOCK_DESIGNER_TYPE_NUMBER', 'number'), 'Number'],
							[t('BLOCK_DESIGNER_TYPE_BOOLEAN', 'true/false'), 'Boolean'],
							[t('BLOCK_DESIGNER_TYPE_STRING', 'text'), 'String'],
						],
						check => {
							if (check !== block.getFieldValue('CHECK')) setDefaultField(check);
							return check;
						}
					),
					'CHECK'
				);
				input.appendField(t('BLOCK_DESIGNER_DEFAULT', 'default'));
				setDefaultField('Number');
			},
			'BLOCK_DESIGNER_PIECE_VALUE_TOOLTIP',
			'A slot where students plug in another block, such as a number or a variable.'
		);
		piece(
			'bd_statement',
			'statement',
			block => nameField(block, t('BLOCK_DESIGNER_PIECE_STATEMENT', 'blocks to run inside'), 'DO'),
			'BLOCK_DESIGNER_PIECE_STATEMENT_TOOLTIP',
			'A mouth for other blocks. They run when the function returns true.'
		);
	}

	const PALETTE = ['bd_text', 'bd_pin', 'bd_number', 'bd_dropdown', 'bd_textfield', 'bd_value', 'bd_statement'];

	function starterState(functionName, text) {
		return {
			blocks: {
				languageVersion: 0,
				blocks: [
					{
						type: ROOT_TYPE,
						x: 24,
						y: 24,
						fields: { SHAPE: 'Number', FUNCTION: functionName },
						inputs: {
							PIECES: {
								block: {
									type: 'bd_text',
									fields: { TEXT: text },
									next: { block: { type: 'bd_pin', fields: { NAME: 'pin', DIRECTION: 'input', MODE: 'analog' } } },
								},
							},
						},
					},
				],
			},
		};
	}

	// ===== 由設計推導積木與函式框架 =====

	function toInputName(name) {
		return String(name)
			.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
			.toUpperCase()
			.replace(/[^A-Z0-9_]/g, '_')
			.replace(/^[^A-Z]+/, '')
			.slice(0, 32) || 'INPUT';
	}

	function toBlockName(functionName) {
		return (
			String(functionName)
				.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
				.toLowerCase()
				.replace(/[^a-z0-9_]/g, '_')
				.replace(/^[^a-z]+/, '')
				.slice(0, 32) || 'block'
		);
	}

	function splitOptions(text) {
		return String(text || '')
			.split(/[,，、]/)
			.map(option => option.trim())
			.filter(Boolean);
	}

	/**
	 * 把設計工作區轉成積木包積木、模板與函式框架。
	 * @returns {{block: object, template: string, signature: string, notes: string[], params: string[], problems: string[]}}
	 */
	function compileDesign(root) {
		const problems = [];
		const shape = root.getFieldValue('SHAPE');
		const functionName = root.getFieldValue('FUNCTION');
		const labelParts = [];
		const inputs = [];
		const params = [];
		const notes = [];
		const args = [];
		const paramNames = {};
		const seen = new Set();
		let statementInput = null;
		let hasText = false;

		for (let piece = root.getInputTargetBlock('PIECES'); piece; piece = piece.getNextBlock()) {
			if (piece.type === 'bd_text') {
				const text = String(piece.getFieldValue('TEXT') || '').trim();
				if (text) {
					labelParts.push(text.replace(/[{}]/g, ''));
					hasText = true;
				}
				continue;
			}
			const paramName = piece.getFieldValue('NAME');
			const inputName = toInputName(paramName);
			if (seen.has(paramName) || inputs.some(input => input.name === inputName)) {
				problems.push(t('BLOCK_DESIGNER_PROBLEM_DUPLICATE', 'Two pieces are both named "{0}".', paramName));
				continue;
			}
			if (CPP_KEYWORDS.has(paramName) || paramName === functionName) {
				problems.push(t('BLOCK_DESIGNER_PROBLEM_RESERVED', '"{0}" cannot be used as a name.', paramName));
				continue;
			}
			seen.add(paramName);
			let input;
			let type = null;
			switch (piece.type) {
				case 'bd_pin':
					input = { name: inputName, kind: 'pin', mode: piece.getFieldValue('MODE'), direction: piece.getFieldValue('DIRECTION') };
					type = 'int';
					break;
				case 'bd_number': {
					const decimal = piece.getFieldValue('DECIMAL') === 'TRUE';
					input = { name: inputName, kind: 'number', default: Number(piece.getFieldValue('DEFAULT')) || 0, precision: decimal ? 0.01 : 1 };
					type = decimal ? 'float' : 'int';
					break;
				}
				case 'bd_textfield':
					input = { name: inputName, kind: 'text', default: String(piece.getFieldValue('DEFAULT') ?? '') };
					type = 'String';
					break;
				case 'bd_dropdown': {
					const options = splitOptions(piece.getFieldValue('OPTIONS'));
					if (options.length === 0) {
						problems.push(t('BLOCK_DESIGNER_PROBLEM_NO_OPTIONS', 'The menu "{0}" needs at least one option.', paramName));
						continue;
					}
					input = { name: inputName, kind: 'dropdown', options: options.map((label, index) => [label, String(index)]) };
					type = 'int';
					notes.push(`// ${paramName}: ${options.map((label, index) => `${index} = ${label}`).join(', ')}`);
					break;
				}
				case 'bd_value': {
					const check = piece.getFieldValue('CHECK');
					const value = piece.getFieldValue('DEFAULT');
					input = { name: inputName, kind: 'value', check };
					if (check === 'Number') input.default = Number(value) || 0;
					else if (check === 'Boolean') input.default = value === 'false' ? 'false' : 'true';
					else input.default = String(value ?? '');
					type = { Number: 'float', Boolean: 'bool', String: 'String' }[check];
					break;
				}
				case 'bd_statement':
					if (shape !== 'statement') {
						problems.push(t('BLOCK_DESIGNER_PROBLEM_STATEMENT_SHAPE', 'Only blocks that do something can hold other blocks inside.'));
						continue;
					}
					if (statementInput) {
						problems.push(t('BLOCK_DESIGNER_PROBLEM_TWO_STATEMENTS', 'A block can hold only one group of blocks inside.'));
						continue;
					}
					input = { name: inputName, kind: 'statement' };
					statementInput = inputName;
					break;
				default:
					continue;
			}
			inputs.push(input);
			paramNames[inputName] = paramName;
			labelParts.push(`{${inputName}}`);
			if (type) {
				params.push(`${type} ${paramName}`);
				args.push(`{{${inputName}}}`);
			}
		}

		if (!hasText) problems.push(t('BLOCK_DESIGNER_PROBLEM_NO_TEXT', 'Add at least one text piece so students know what the block does.'));
		if (!CPP_IDENTIFIER.test(functionName) || CPP_KEYWORDS.has(functionName)) {
			problems.push(t('BLOCK_DESIGNER_PROBLEM_FUNCTION', 'The function name must use English letters, digits, or _, and cannot be a C++ word.'));
		}

		const returnType = shape === 'statement' ? (statementInput ? 'bool' : 'void') : RETURN_TYPES[shape];
		const call = `${functionName}(${args.join(', ')})`;
		let template;
		if (shape !== 'statement') template = call;
		else if (statementInput) template = `if (${call}) {\n{{${statementInput}}}}`;
		else template = `${call};`;

		const block = {
			name: toBlockName(functionName),
			shape: shape === 'statement' ? 'statement' : 'value',
			label: labelParts.join(' '),
			inputs,
		};
		if (shape !== 'statement') block.output = shape;
		return { block, template, signature: `${returnType} ${functionName}(${params.join(', ')})`, returnType, notes, problems, paramNames };
	}

	/** 積木清單中顯示積木文字，輸入欄位以參數名稱的小標籤表示 */
	function fillLabel(element, compiled) {
		element.textContent = '';
		const parts = compiled.block.label.split(/(\{[A-Z0-9_]+\})/).filter(part => part.trim());
		for (const part of parts) {
			const match = /^\{([A-Z0-9_]+)\}$/.exec(part);
			if (match) {
				const chip = document.createElement('span');
				chip.className = 'block-designer-list-chip';
				chip.textContent = compiled.paramNames[match[1]] || match[1];
				element.append(chip);
			} else {
				element.append(document.createTextNode(part.trim()));
			}
			element.append(' ');
		}
		if (!parts.length) element.textContent = compiled.block.name;
	}

	function defaultBody(returnType) {
		const comment = `  // ${t('BLOCK_DESIGNER_BODY_HINT', 'Write what this block does here.')}`;
		const returns = { float: DEFAULT_RETURNS.Number, bool: DEFAULT_RETURNS.Boolean, String: DEFAULT_RETURNS.String };
		return returns[returnType] ? `${comment}\n  ${returns[returnType]}\n` : `${comment}\n`;
	}

	/** 去掉註解，字串與字元常值換成記號，避免誤判裡面的 return */
	function codeOnly(body) {
		return String(body || '')
			.replace(/\/\*[\s\S]*?\*\//g, ' ')
			.replace(/\/\/[^\n]*/g, ' ')
			.replace(/"(?:\\.|[^"\\\n])*"/g, ' __TEXT__ ')
			.replace(/'(?:\\.|[^'\\\n])*'/g, ' 0 ');
	}

	/** 基本回傳值檢查：有回傳型別時要有 return 與值，void 不能回傳值，明顯的型別錯誤 */
	function returnProblems(returnType, body) {
		const code = codeOnly(body);
		const values = [...code.matchAll(/\breturn\b([^;]*);/g)].map(match => match[1].trim());
		const typeName = {
			float: t('BLOCK_DESIGNER_TYPE_NUMBER', 'number'),
			int: t('BLOCK_DESIGNER_TYPE_NUMBER', 'number'),
			bool: t('BLOCK_DESIGNER_TYPE_BOOLEAN', 'true/false'),
			String: t('BLOCK_DESIGNER_TYPE_STRING', 'text'),
		}[returnType];
		if (returnType === 'void') {
			return values.some(Boolean)
				? [t('BLOCK_DESIGNER_PROBLEM_VOID_RETURN', 'This block only does something, so return cannot have a value. Use return; or remove it.')]
				: [];
		}
		// 空白本體會自動補上預設回傳值
		if (!code.trim()) return [];
		if (values.length === 0) {
			return [t('BLOCK_DESIGNER_PROBLEM_MISSING_RETURN', 'The function must return a {0}, but the code has no return.', typeName)];
		}
		const problems = [];
		if (values.some(value => !value)) {
			problems.push(t('BLOCK_DESIGNER_PROBLEM_EMPTY_RETURN', 'Every return needs a {0} value after it.', typeName));
		}
		const wrongType = values.some(value => {
			if (!value) return false;
			// 數字常值能編譯成 String，但幾乎都是改形狀後留下的舊回傳值
			if (returnType === 'String') return /^(true|false|-?\d+(\.\d+)?[fF]?)$/.test(value);
			return /^__TEXT__$/.test(value);
		});
		if (wrongType) problems.push(t('BLOCK_DESIGNER_PROBLEM_RETURN_TYPE', 'A return gives the wrong kind of value. This block returns a {0}.', typeName));
		return problems;
	}

	function functionSource(compiled, body) {
		const content = String(body || '').replace(/\s+$/, '');
		const fallback = { float: DEFAULT_RETURNS.Number, bool: DEFAULT_RETURNS.Boolean, String: DEFAULT_RETURNS.String }[compiled.returnType];
		const lines = [...compiled.notes, `${compiled.signature} {`];
		if (content.trim()) lines.push(content);
		else if (fallback) lines.push(`  ${fallback}`);
		lines.push('}');
		return lines.join('\n');
	}

	// ===== 把不是用設計器做的積木包轉成設計（例如 AI 或手寫的積木包） =====

	const PARAM_TYPES = { pin: () => 'int', text: () => 'String', dropdown: () => 'int' };
	const VALUE_TYPES = { Number: 'float', Boolean: 'bool', String: 'String' };

	/** INPUT_NAME → inputName，toInputName 轉回來要一樣，已放在工作區的積木才接得上 */
	function toParamName(inputName) {
		const name = String(inputName)
			.toLowerCase()
			.replace(/_+([a-z0-9])/g, (_match, char) => char.toUpperCase());
		return [name, String(inputName)].find(candidate => toInputName(candidate) === inputName && CPP_IDENTIFIER.test(candidate) && !CPP_KEYWORDS.has(candidate)) || null;
	}

	/** 去掉註解與字串後的程式碼，長度與原文相同，方便用位置對回原文 */
	function maskCode(code) {
		return String(code).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, match => match.replace(/[^\n]/g, ' '));
	}

	function countWord(maskedCode, word) {
		return (maskedCode.match(new RegExp(`(^|[^A-Za-z0-9_])${word}(?![A-Za-z0-9_])`, 'g')) || []).length;
	}

	/** 在 globals 找唯一一個 `型別 名稱(參數) { ... }` 定義，連同緊接在上方的註解 */
	function findFunction(globals, name) {
		const masked = maskCode(globals);
		const pattern = new RegExp(`^([A-Za-z_][A-Za-z0-9_]*)[ \\t]+${name}[ \\t]*\\(([^()]*)\\)\\s*\\{`, 'gm');
		const matches = [...masked.matchAll(pattern)];
		if (matches.length !== 1) return null;
		const match = matches[0];
		const open = match.index + match[0].length - 1;
		let depth = 0;
		let close = -1;
		for (let index = open; index < masked.length; index++) {
			if (masked[index] === '{') depth++;
			else if (masked[index] === '}' && --depth === 0) {
				close = index;
				break;
			}
		}
		if (close < 0) return null;
		let start = match.index;
		// 定義上方連續的 // 註解一起搬進函式本體
		const comments = [];
		for (;;) {
			const lineStart = globals.lastIndexOf('\n', start - 2) + 1;
			const line = globals.slice(lineStart, start).replace(/\n$/, '');
			if (start === 0 || !/^\s*\/\//.test(line)) break;
			comments.unshift(line.trim());
			start = lineStart;
		}
		let end = close + 1;
		if (globals[end] === '\n') end++;
		return {
			returnType: match[1],
			params: match[2]
				.split(',')
				.map(param => param.trim())
				.filter(Boolean)
				.map(param => {
					const parts = param.split(/\s+/);
					return { type: parts.slice(0, -1).join(' '), name: parts[parts.length - 1] };
				}),
			body: globals.slice(open + 1, close).replace(/^[ \t]*\n/, '').replace(/\s+$/, ''),
			comments,
			start,
			end,
			masked,
		};
	}

	/**
	 * 把積木包轉成設計器的設計；做不到時回傳 { ok: false, reason }。
	 * 每個積木的名稱、輸入名稱與產生的效果都維持不變，已放在工作區的積木照常可用。
	 */
	function designFromPack(pack, localize) {
		const fail = reason => ({ ok: false, reason });
		const target = (pack && pack.targets && pack.targets.esp32) || {};
		const templates = target.blocks || {};
		let globals = String(target.globals || '');
		const setup = String(target.setup || '');
		const entries = [];
		const extracted = [];
		const usedNames = new Set();
		for (const block of pack.blocks || []) {
			const template = templates[block.name];
			if (typeof template !== 'string') return fail(`no code for ${block.name}`);
			const shape = block.shape === 'statement' ? 'statement' : block.output;
			if (!SHAPES.some(item => item.value === shape)) return fail(`${block.name}: output type`);

			// 函式名稱要轉回原本的積木名稱，工作區裡的積木才不會變成別的積木
			const functionName = [toParamName(block.name.toUpperCase()), block.name].find(
				name => name && toBlockName(name) === block.name && !CPP_KEYWORDS.has(name) && !usedNames.has(name)
			);
			if (!functionName) return fail(`${block.name}: function name`);
			usedNames.add(functionName);

			// 標籤依序拆成文字與輸入零件
			const inputs = new Map((block.inputs || []).map(input => [input.name, input]));
			const label = localize(block.label);
			const pieces = [];
			const used = new Set();
			for (const part of label.split(/(\{[A-Z][A-Z0-9_]*\})/)) {
				const token = /^\{([A-Z][A-Z0-9_]*)\}$/.exec(part);
				const input = token && inputs.get(token[1]);
				if (!input) {
					if (part.trim()) pieces.push({ type: 'bd_text', fields: { TEXT: part.trim().replace(/[{}]/g, '') } });
					continue;
				}
				if (used.has(input.name)) return fail(`${block.name}: ${input.name} twice`);
				used.add(input.name);
				const name = toParamName(input.name);
				if (!name || name === functionName) return fail(`${block.name}: ${input.name} name`);
				switch (input.kind) {
					case 'pin':
						pieces.push({ type: 'bd_pin', fields: { NAME: name, DIRECTION: input.direction === 'output' ? 'output' : 'input', MODE: input.mode === 'analog' ? 'analog' : 'digital' } });
						break;
					case 'number':
						pieces.push({ type: 'bd_number', fields: { NAME: name, DEFAULT: Number(input.default) || 0, DECIMAL: typeof input.precision === 'number' && input.precision < 1 ? 'TRUE' : 'FALSE' } });
						break;
					case 'text':
						pieces.push({ type: 'bd_textfield', fields: { NAME: name, DEFAULT: String(input.default ?? '') } });
						break;
					case 'dropdown': {
						const labels = (input.options || []).map(([text, value]) => localize(text) || String(value));
						if (!labels.length || labels.some(text => /[,，、]/.test(text) || !text.trim())) return fail(`${block.name}: ${input.name} options`);
						pieces.push({ type: 'bd_dropdown', fields: { NAME: name, OPTIONS: labels.join(', ') } });
						break;
					}
					case 'value': {
						if (!VALUE_TYPES[input.check]) return fail(`${block.name}: ${input.name} type`);
						const fallback = input.check === 'Number' ? 0 : input.check === 'Boolean' ? 'true' : '';
						pieces.push({ type: 'bd_value', fields: { NAME: name, CHECK: input.check, DEFAULT: input.default ?? fallback } });
						break;
					}
					case 'statement':
						if (shape !== 'statement' || pieces.some(piece => piece.type === 'bd_statement')) return fail(`${block.name}: statement input`);
						pieces.push({ type: 'bd_statement', fields: { NAME: name } });
						break;
					default:
						return fail(`${block.name}: ${input.kind}`);
				}
			}
			if (used.size !== inputs.size) return fail(`${block.name}: input not in label`);

			const params = pieces.filter(piece => piece.type !== 'bd_text' && piece.type !== 'bd_statement');
			const paramInputs = params.map(piece => inputs.get(toInputName(piece.fields.NAME)));
			const statement = pieces.find(piece => piece.type === 'bd_statement');
			const statementToken = statement ? `{{${toInputName(statement.fields.NAME)}}}` : null;
			const paramType = input =>
				input.kind === 'number' ? (typeof input.precision === 'number' && input.precision < 1 ? 'float' : 'int') : input.kind === 'value' ? VALUE_TYPES[input.check] : PARAM_TYPES[input.kind]();
			const returnType = shape === 'statement' ? (statement ? 'bool' : 'void') : VALUE_TYPES[shape];

			// 模板中呼叫的運算式（有放入積木的陳述積木：if (運算式) { 放入的積木 }）
			let expression = template.trim();
			if (statement) {
				const parts = expression.split(statementToken);
				const head = /^if\s*\(([\s\S]*)\)\s*\{\s*$/.exec(parts[0] || '');
				if (parts.length !== 2 || !head || !/^\s*\}$/.test(parts[1])) return fail(`${block.name}: statement template`);
				expression = head[1].trim();
			} else if (shape === 'statement') {
				expression = expression.replace(/;\s*$/, '');
			}

			// 1) 模板只呼叫 globals 裡的一個函式：把那個函式的內容搬進設計器，之後可以直接改
			const call = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)$/.exec(expression);
			const callArgs = call ? call[2].split(',').map(arg => arg.trim()).filter(Boolean) : [];
			const found = call ? findFunction(globals, call[1]) : null;
			const indexOptions = paramInputs.every(
				input => input.kind !== 'dropdown' || input.options.every(([, value], index) => String(value) === String(index))
			);
			if (
				found &&
				indexOptions &&
				found.returnType === returnType &&
				callArgs.length === params.length &&
				callArgs.every((arg, index) => arg === `{{${paramInputs[index].name}}}`) &&
				found.params.length === params.length &&
				found.params.every((param, index) => param.type === paramType(paramInputs[index]) && param.name === params[index].fields.NAME) &&
				// 只有這個積木用到的函式才能搬走並改名
				countWord(found.masked, call[1]) === 1 &&
				countWord(maskCode(setup), call[1]) === 0 &&
				Object.entries(templates).every(([name, code]) => name === block.name || countWord(maskCode(code), call[1]) === 0) &&
				(call[1] === functionName || countWord(found.masked, functionName) === 0)
			) {
				const comments = found.comments.map(line => `  ${line}`);
				const body = [...comments, found.body].filter(Boolean).join('\n');
				extracted.push(found);
				entries.push({ pieces, shape, functionName, body: body ? `${body}\n` : '' });
				continue;
			}

			// 2) 其他情況：函式本體照原本的模板呼叫，globals 保持原樣
			if (countWord(maskCode(globals), functionName) || countWord(maskCode(setup), functionName)) return fail(`${block.name}: name in use`);
			let code = expression;
			for (const [index, input] of paramInputs.entries()) {
				const name = params[index].fields.NAME;
				let value = name;
				if (input.kind === 'text') value = `${name}.c_str()`;
				else if (input.kind === 'dropdown' && !input.options.every(([, option], position) => String(option) === String(position))) {
					const values = input.options.map(([, option]) => String(option));
					value = `(${values.slice(1).map((option, position) => `${name} == ${position + 1} ? ${option} : `).join('')}${values[0]})`;
				}
				code = code.split(`{{${input.name}}}`).join(value);
			}
			if (/\{\{[A-Z][A-Z0-9_]*\}\}/.test(code)) return fail(`${block.name}: template token`);
			const lines = code.split('\n').map(line => `  ${line}`.replace(/\s+$/, ''));
			let body;
			if (returnType === 'void') body = `${lines.join('\n').replace(/\s+$/, '')};`;
			else body = lines.length === 1 ? `  return ${code};` : null;
			if (!body) return fail(`${block.name}: multi-line expression`);
			entries.push({ pieces, shape, functionName, body: `${body}\n` });
		}
		// 從後往前刪，位置才不會跑掉
		for (const found of extracted.sort((a, b) => b.start - a.start)) {
			globals = globals.slice(0, found.start) + globals.slice(found.end);
		}
		globals = globals.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
		return {
			ok: true,
			globals,
			entries: entries.map(entry => ({
				body: entry.body,
				state: designState(entry.functionName, entry.shape, entry.pieces),
			})),
		};
	}

	function designState(functionName, shape, pieces) {
		let next = null;
		for (const piece of [...pieces].reverse()) next = { block: { type: piece.type, fields: piece.fields, ...(next ? { next } : {}) } };
		return {
			blocks: {
				languageVersion: 0,
				blocks: [{ type: ROOT_TYPE, x: 24, y: 24, fields: { SHAPE: shape, FUNCTION: functionName }, ...(next ? { inputs: { PIECES: next } } : {}) }],
			},
		};
	}

	/** 比較文字時不管空白，`讀取{PIN}` 與 `讀取 {PIN}` 視為相同 */
	function sameText(a, b) {
		return String(a || '').replace(/\s+/g, '') === String(b || '').replace(/\s+/g, '');
	}

	/**
	 * 編輯既有積木包時，設計器沒有編輯介面的內容（其他語言的文字、說明提示、數字範圍）在沒改到時保留下來。
	 */
	function keepBlockText(block, original, keep) {
		const before = (original.blocks || []).find(item => item.name === block.name);
		if (!before) return block;
		const result = { ...block, label: keep(before.label, block.label) };
		if (before.tooltip !== undefined) result.tooltip = before.tooltip;
		const oldInputs = new Map((before.inputs || []).map(input => [input.name, input]));
		result.inputs = block.inputs.map(input => {
			const old = oldInputs.get(input.name);
			if (!old || old.kind !== input.kind) return input;
			const merged = { ...input };
			if (input.kind === 'number') {
				if (typeof old.min === 'number') merged.min = old.min;
				if (typeof old.max === 'number') merged.max = old.max;
			}
			if (input.kind === 'dropdown' && old.options?.length === input.options.length) {
				merged.options = input.options.map(([label, value], index) => [keep(old.options[index][0], label), value]);
			}
			return merged;
		});
		return result;
	}

	function bumpVersion(version) {
		const parts = String(version || '1.0.0').split('.').map(part => Number(part) || 0);
		while (parts.length < 3) parts.push(0);
		parts[2] += 1;
		return parts.slice(0, 3).join('.');
	}

	// ===== 設計器視窗 =====

	const designer = {
		workspace: null,
		previewWorkspace: null,
		draft: null,
		selected: 0,
		dirty: false,
		renderTimer: null,
		loading: false,

		init() {
			if (!document.getElementById('blockDesignerModal')) return;
			defineDesignBlocks();
			const on = (id, event, handler) => document.getElementById(id).addEventListener(event, handler);
			on('blockDesignerClose', 'click', () => this.requestClose());
			on('blockDesignerCancel', 'click', () => this.requestClose());
			on('blockDesignerSave', 'click', () => this.save());
			on('blockDesignerExport', 'click', () => this.exportPack());
			on('blockDesignerAddBlock', 'click', () => this.addBlock());
			on('blockDesignerLibSearch', 'click', () => this.searchLibraries());
			on('blockDesignerLibQuery', 'keydown', event => {
				if (event.key === 'Enter') {
					event.preventDefault();
					this.searchLibraries();
				}
			});
			// 邊打邊搜尋：停下來 400 毫秒後才查，避免每個字都連一次網路
			on('blockDesignerLibQuery', 'input', () => {
				clearTimeout(this.libraryTimer);
				const query = document.getElementById('blockDesignerLibQuery').value.trim();
				if (query.length < 2 || LIB_DEP.test(query)) return;
				this.libraryTimer = setTimeout(() => this.searchLibraries(), 400);
			});
			on('blockDesignerPackSettings', 'click', () => this.showPackSettings());
			this.tabs().forEach((tab, index) => {
				tab.addEventListener('click', () => this.selectTab(index, true));
				tab.addEventListener('keydown', event => this.handleTabKey(event, index));
			});
			this.buildShapePicker();
			on('blockDesignerCategoryName', 'input', () => this.markDirty());
			on('blockDesignerColour', 'input', () => {
				this.updateColour();
				this.markDirty();
				this.scheduleRender();
			});
			on('blockDesignerBody', 'input', () => {
				this.currentEntry().body = document.getElementById('blockDesignerBody').value;
				this.markDirty();
				this.scheduleRender();
			});
			on('blockDesignerBody', 'keydown', event => this.handleTab(event));
			for (const id of ['blockDesignerIncludes', 'blockDesignerLibDeps', 'blockDesignerGlobals', 'blockDesignerSetup']) {
				on(id, 'input', () => this.markDirty());
			}
			document.getElementById('blockDesignerModal').addEventListener('keydown', event => {
				if (event.key !== 'Escape' || Blockly.WidgetDiv.isVisible() || Blockly.DropDownDiv.isVisible()) return;
				this.requestClose();
			});
			this.updateTexts();
		},

		updateTexts() {
			const setText = (id, key, fallback) => {
				const element = document.getElementById(id);
				if (element) element.textContent = t(key, fallback);
			};
			setText('blockDesignerTitle', 'BLOCK_DESIGNER_TITLE', 'Block designer');
			setText('blockDesignerCategoryLabel', 'BLOCK_DESIGNER_CATEGORY', 'Category');
			setText('blockDesignerColourLabel', 'BLOCK_DESIGNER_COLOUR', 'Colour');
			setText('blockDesignerBlocksTitle', 'BLOCK_DESIGNER_BLOCKS', 'Blocks');
			setText('blockDesignerPackTitle', 'BLOCK_DESIGNER_PACK_TITLE', 'Shared by the whole pack');
			setText('blockDesignerPackItemName', 'BLOCK_DESIGNER_PACK_ITEM', 'Libraries and setup');
			setText('blockDesignerPackItemHint', 'BLOCK_DESIGNER_PACK_ITEM_HINT', 'Every block uses these');
			setText('blockDesignerAddBlock', 'BLOCK_DESIGNER_ADD_BLOCK', '+ New block');
			setText('blockDesignerShapeTitle', 'BLOCK_DESIGNER_SHAPE_TITLE', '1. Build the block from pieces');
			setText('blockDesignerShapePickerTitle', 'BLOCK_DESIGNER_ROOT_SHAPE', 'Block shape');
			document.querySelectorAll('#blockDesignerShapes .block-designer-shape-label').forEach((label, index) => {
				label.textContent = t(SHAPES[index].key, SHAPES[index].fallback);
			});
			setText('blockDesignerPreviewTitle', 'BLOCK_DESIGNER_PREVIEW_TITLE', 'What students see');
			setText('blockDesignerCodeTitle', 'BLOCK_DESIGNER_CODE_TITLE', '2. Fill in the function');
			setText('blockDesignerAdvancedTitle', 'BLOCK_DESIGNER_TAB_LIBRARIES', 'Libraries');
			setText('blockDesignerSharedTitle', 'BLOCK_DESIGNER_TAB_SHARED', 'Shared code and setup');
			setText('blockDesignerIncludesLabel', 'BLOCK_DESIGNER_INCLUDES', 'Header files (comma separated)');
			setText('blockDesignerGlobalsLabel', 'BLOCK_DESIGNER_GLOBALS', 'Shared variables and objects');
			setText('blockDesignerSetupLabel', 'BLOCK_DESIGNER_SETUP', 'Run once in setup()');
			setText(
				'blockDesignerLibHelp',
				'BLOCK_DESIGNER_LIB_HELP_SEARCH',
				'Type a library name to search, then choose Add. You can also paste owner/name@version. PlatformIO downloads the library when you build, and its header file is added for you.'
			);
			setText(
				'blockDesignerSharedHelp',
				'BLOCK_DESIGNER_SHARED_HELP',
				'Code here is shared by every block in this category. Put objects such as DHT dht(4, DHT11); in Shared variables and objects, and start-up code such as dht.begin(); in Run once in setup().'
			);
			setText('blockDesignerLibAddedTitle', 'BLOCK_DESIGNER_LIB_LIST', 'Libraries this category uses');
			setText('blockDesignerLibEmpty', 'BLOCK_DESIGNER_LIB_EMPTY', 'No libraries yet.');
			setText('blockDesignerLibSearch', 'BLOCK_DESIGNER_LIB_SEARCH', 'Search libraries');
			document.getElementById('blockDesignerLibQuery').placeholder = t('BLOCK_DESIGNER_LIB_PLACEHOLDER_ANY', 'e.g. DHT, Servo, or owner/name@1.2.3');
			setText('blockDesignerExport', 'BLOCK_DESIGNER_EXPORT', 'Export block pack…');
			setText('blockDesignerCancel', 'BLOCK_PACK_CANCEL', 'Cancel');
			setText('blockDesignerSave', 'BLOCK_DESIGNER_SAVE', 'Save to project');
		},

		mainWorkspace() {
			return blockPackManager.workspace();
		},

		theme() {
			return currentTheme === 'dark' ? window.SingularBlocklyDarkTheme : window.SingularBlocklyTheme;
		},

		/** 開啟設計器；pack 為 null 時建立新分類 */
		open(pack) {
			const packs = window.blockPacks.getPacks(this.mainWorkspace());
			// 不是用設計器做的積木包（例如 AI 或手寫）先轉成設計
			const converted = pack && !pack.designer ? this.convert(pack) : null;
			if (pack && !pack.designer && !converted) return false;
			if (pack) {
				const design = pack.designer || converted;
				this.draft = {
					id: pack.id,
					version: pack.version,
					isNew: false,
					converted: Boolean(converted),
					original: pack,
					name: window.blockPacks.localize(pack.category?.name, pack) || pack.id,
					colour: this.hexColour(window.blockPacks.packColour(pack)),
					entries: design.entries ? design.entries : design.blocks.map(entry => ({ state: entry.state, body: entry.body })),
					target: pack.targets.esp32,
					designerGlobals: design.globals || '',
				};
			} else {
				let index = 1;
				while (packs.some(existing => existing.id === `custom_${index}`)) index++;
				this.draft = {
					id: `custom_${index}`,
					version: '1.0.0',
					isNew: true,
					name: t('BLOCK_DESIGNER_NEW_CATEGORY', 'My blocks'),
					colour: '#a5745b',
					entries: [{ state: starterState('readSensor', t('BLOCK_DESIGNER_DEFAULT_TEXT', 'read sensor')), body: null }],
					target: {},
					designerGlobals: '',
				};
			}
			document.getElementById('blockDesignerCategoryName').value = this.draft.name;
			document.getElementById('blockDesignerColour').value = this.draft.colour;
			document.getElementById('blockDesignerIncludes').value = (this.draft.target.includes || []).join(', ');
			document.getElementById('blockDesignerLibDeps').value = (this.draft.target.libDeps || []).join('\n');
			document.getElementById('blockDesignerGlobals').value = this.draft.designerGlobals;
			document.getElementById('blockDesignerSetup').value = this.draft.target.setup || '';
			document.getElementById('blockDesignerLibQuery').value = '';
			document.getElementById('blockDesignerLibStatus').textContent = '';
			document.getElementById('blockDesignerLibResults').textContent = '';
			this.renderLibraryList();
			// 每次開啟都從第一個積木的「積木外形」開始，Blockly 工作區要在看得見時建立才量得到大小
			this.setMode('block');
			this.selectTab(0);
			const notice = document.getElementById('blockDesignerNotice');
			notice.hidden = !this.draft.converted;
			notice.textContent = this.draft.converted
				? t(
						'BLOCK_DESIGNER_CONVERTED',
						'This pack was not made in the block designer, so it was turned into a design you can edit here. The blocks already in your project keep working. When you save, the pack is stored in the designer format.'
					)
				: '';
			document.getElementById('blockDesignerExport').disabled = this.draft.isNew;
			document.getElementById('blockDesignerModal').style.display = 'block';
			this.ensureWorkspaces();
			this.updateColour();
			this.selected = 0;
			this.loadEntry(0);
			this.dirty = false;
			return true;
		},

		/** 能不能把沒有設計資料的積木包轉成設計；回傳設計或 null */
		convert(pack) {
			const result = designFromPack(pack, text => window.blockPacks.localize(text, pack));
			if (!result.ok) log.info(`[blockDesigner] ${pack.id} cannot be opened in the designer: ${result.reason}`);
			return result.ok ? result : null;
		},

		canEdit(pack) {
			return Boolean(pack.designer) || designFromPack(pack, text => window.blockPacks.localize(text, pack)).ok;
		},

		tabs() {
			return [...document.querySelectorAll('#blockDesignerModal [role="tab"]')];
		},

		/** 目前這一組看得到的分頁：選積木時是外形與函式，選整包共用時是函式庫與共用程式 */
		visibleTabs() {
			return this.tabs().filter(tab => !tab.hidden);
		},

		/** 切換左側選的是「整包共用」還是某個積木，分頁跟著換成那一組 */
		setMode(mode) {
			this.mode = mode;
			const pack = mode === 'pack';
			this.tabs().forEach((tab, index) => {
				tab.hidden = pack ? index < 2 : index >= 2;
			});
			document.getElementById('blockDesignerPackSettings').setAttribute('aria-current', String(pack));
		},

		showPackSettings() {
			if (this.mode === 'pack') return;
			this.storeEntry();
			this.setMode('pack');
			this.selectTab(2);
			this.renderList();
		},

		/** 切換中間主區的分頁；focus 為 true 時焦點移到分頁按鈕（鍵盤切換） */
		selectTab(index, focus = false) {
			this.tabs().forEach((tab, position) => {
				const selected = position === index;
				tab.setAttribute('aria-selected', String(selected));
				tab.tabIndex = selected ? 0 : -1;
				document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
				if (selected && focus) tab.focus();
			});
			// 學生看到的積木只在拼積木的分頁顯示，其他分頁讓程式與設定用滿寬度
			document.querySelector('.block-designer-side').hidden = index !== 0;
			document.querySelector('.block-designer-body').classList.toggle('block-designer-body-wide', index !== 0);
			// 拼零件的工作區被藏起來時量不到大小；藏著時換過積木，回到這一頁要重新載入才排得正確
			if (index === 0 && this.workspace) {
				Blockly.svgResize(this.workspace);
				if (this.loadedHidden) this.loadEntry(this.selected);
			}
		},

		/** WAI-ARIA Tabs：左右鍵切換、Home／End 到第一個與最後一個 */
		handleTabKey(event, index) {
			const tabs = this.tabs();
			const visible = this.visibleTabs();
			const position = visible.indexOf(tabs[index]);
			const count = visible.length;
			const next = { ArrowRight: position + 1, ArrowLeft: position - 1, Home: 0, End: count - 1 }[event.key];
			if (next === undefined) return;
			event.preventDefault();
			this.selectTab(tabs.indexOf(visible[(next + count) % count]), true);
		},

		ensureWorkspaces() {
			if (this.workspace) return;
			this.workspace = Blockly.inject(document.getElementById('blockDesignerWorkspace'), {
				toolbox: { kind: 'flyoutToolbox', contents: PALETTE.map(type => ({ kind: 'block', type })) },
				renderer: 'thrasos',
				media: window.BLOCKLY_MEDIA_URL,
				theme: this.theme(),
				trashcan: true,
				// 與主編輯器一致：滾輪縮放，拖曳移動
				move: { scrollbars: true, drag: true, wheel: false },
				zoom: { controls: true, wheel: true, startScale: 0.85, maxScale: 3, minScale: 0.3, scaleSpeed: 1.2, pinch: true },
			});
			this.workspace.addChangeListener(event => {
				if (this.loading || event.isUiEvent) return;
				this.markDirty();
				this.scheduleRender();
			});
			this.previewWorkspace = Blockly.inject(document.getElementById('blockDesignerPreview'), {
				readOnly: true,
				renderer: 'thrasos',
				media: window.BLOCKLY_MEDIA_URL,
				theme: this.theme(),
				move: { scrollbars: false, drag: false, wheel: false },
				zoom: { startScale: 1 },
			});
			Blockly.common.setMainWorkspace(this.mainWorkspace());
			this.measureShapes();
		},

		/** 在預覽工作區實際渲染範例積木，取出外形路徑畫到形狀選擇器 */
		measureShapes() {
			for (const shape of SHAPES) {
				const block = this.previewWorkspace.newBlock(SAMPLE_PREFIX + shape.value);
				block.initSvg();
				block.render();
				const svgPath = block.getSvgRoot().querySelector('.blocklyPath');
				const box = svgPath.getBBox();
				const pad = 2;
				const button = document.querySelector(`#blockDesignerShapes [data-shape="${shape.value}"]`);
				const svg = button.querySelector('svg');
				svg.setAttribute('viewBox', `${box.x - pad} ${box.y - pad} ${box.width + pad * 2} ${box.height + pad * 2}`);
				button.querySelector('path').setAttribute('d', svgPath.getAttribute('d'));
				const text = button.querySelector('text');
				// 值積木的左側接頭不算在文字置中範圍內；陳述積木扣掉下方凸榫
				const tab = shape.value === 'statement' ? 0 : -box.x;
				const bodyHeight = shape.value === 'statement' ? block.height : box.height;
				text.setAttribute('x', String(box.x + tab + (box.width - tab) / 2));
				text.setAttribute('y', String(bodyHeight / 2));
				block.dispose();
			}
		},

		buildShapePicker() {
			const container = document.getElementById('blockDesignerShapes');
			const svgNs = 'http://www.w3.org/2000/svg';
			SHAPES.forEach(shape => {
				const button = document.createElement('button');
				button.type = 'button';
				button.className = 'block-designer-shape';
				button.setAttribute('role', 'radio');
				button.dataset.shape = shape.value;
				const svg = document.createElementNS(svgNs, 'svg');
				svg.setAttribute('aria-hidden', 'true');
				const path = document.createElementNS(svgNs, 'path');
				const text = document.createElementNS(svgNs, 'text');
				text.setAttribute('text-anchor', 'middle');
				text.setAttribute('dominant-baseline', 'middle');
				text.textContent = shape.sample;
				svg.append(path, text);
				const label = document.createElement('span');
				label.className = 'block-designer-shape-label';
				label.textContent = t(shape.key, shape.fallback);
				button.append(svg, label);
				button.addEventListener('click', () => {
					const root = this.rootBlock();
					if (!root || root.getFieldValue('SHAPE') === shape.value) return;
					// 函式本體還是預設內容時，跟著新的回傳型別換成對應的預設內容
					const body = document.getElementById('blockDesignerBody');
					const before = compileDesign(root).returnType;
					root.setFieldValue(shape.value, 'SHAPE');
					if (body.value === defaultBody(before)) {
						body.value = defaultBody(compileDesign(root).returnType);
						this.currentEntry().body = body.value;
					}
					clearTimeout(this.renderTimer);
					this.render();
				});
				container.append(button);
			});
			container.addEventListener('keydown', event => {
				if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
				event.preventDefault();
				const buttons = [...container.querySelectorAll('.block-designer-shape')];
				const current = buttons.findIndex(button => button.getAttribute('aria-checked') === 'true');
				const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
				const next = buttons[(current + step + buttons.length) % buttons.length];
				next.click();
				next.focus();
			});
		},

		syncShapePicker() {
			const root = this.rootBlock();
			const value = root ? root.getFieldValue('SHAPE') : 'Number';
			const colour = document.getElementById('blockDesignerColour').value;
			document.querySelectorAll('#blockDesignerShapes .block-designer-shape').forEach(button => {
				const checked = button.dataset.shape === value;
				button.setAttribute('aria-checked', checked ? 'true' : 'false');
				button.tabIndex = checked ? 0 : -1;
				button.querySelector('path').setAttribute('fill', colour);
			});
		},

		libraryRequest: 0,
		pendingLibrarySearch: null,
		pendingExport: null,
		pendingHeaders: new Map(),
		libraryHeaders: new Map(),

		nextLibraryRequestId() {
			this.libraryRequest += 1;
			return `blockdesigner-${Date.now()}-${this.libraryRequest}`;
		},

		searchLibraries() {
			clearTimeout(this.libraryTimer);
			const query = document.getElementById('blockDesignerLibQuery').value.trim();
			if (!query) return;
			// 直接貼上 owner/name@版本 時不用搜尋，直接加入
			if (LIB_DEP.test(query)) {
				const [owner, rest] = query.split('/');
				this.addLibrary({ owner, name: rest.split('@')[0], libDep: query });
				document.getElementById('blockDesignerLibQuery').value = '';
				document.getElementById('blockDesignerLibStatus').textContent = t('BLOCK_DESIGNER_LIB_ADDED_ONE', 'Added {0}.', query);
				return;
			}
			this.pendingLibrarySearch = this.nextLibraryRequestId();
			document.getElementById('blockDesignerLibStatus').textContent = t('BLOCK_DESIGNER_LIB_SEARCHING', 'Searching…');
			document.getElementById('blockDesignerLibResults').textContent = '';
			vscode.postMessage({ command: 'searchBlockPackLibraries', requestId: this.pendingLibrarySearch, query });
		},

		libDepLines() {
			return document
				.getElementById('blockDesignerLibDeps')
				.value.split('\n')
				.map(line => line.trim())
				.filter(Boolean);
		},

		hasLibrary(item) {
			return this.libDepLines().some(line => line.toLowerCase().startsWith(`${item.owner}/${item.name}@`.toLowerCase()));
		},

		handleMessage(message) {
			if (message.command === 'blockPackExported' && message.requestId === this.pendingExport) {
				this.pendingExport = null;
				if (message.fileName) toast.show(t('BLOCK_DESIGNER_EXPORTED', 'Exported to {0}.', message.fileName));
				else if (message.errors) this.showProblems([t('BLOCK_DESIGNER_EXPORT_FAILED', 'This category cannot be exported yet. Fix the problems and try again.')]);
			} else if (message.command === 'blockPackLibraryResults' && message.requestId === this.pendingLibrarySearch) {
				this.pendingLibrarySearch = null;
				this.renderLibraryResults(message);
			} else if (message.command === 'blockPackLibraryHeaders' && this.pendingHeaders.has(message.requestId)) {
				const item = this.pendingHeaders.get(message.requestId);
				this.pendingHeaders.delete(message.requestId);
				// 記住這個函式庫帶進來的標頭檔，移除函式庫時一起拿掉
				if (item && item.libDep) this.libraryHeaders.set(item.libDep, message.headers || []);
				const field = document.getElementById('blockDesignerIncludes');
				const includes = splitOptions(field.value);
				for (const header of message.headers || []) {
					if (!includes.includes(header)) includes.push(header);
				}
				field.value = includes.join(', ');
				this.markDirty();
			}
		},

		renderLibraryResults(message) {
			const status = document.getElementById('blockDesignerLibStatus');
			const list = document.getElementById('blockDesignerLibResults');
			list.textContent = '';
			const items = Array.isArray(message.items) ? message.items : [];
			if (message.failed) {
				status.textContent = t('BLOCK_DESIGNER_LIB_FAILED', 'Could not reach the PlatformIO library registry. Check the network and try again.');
				return;
			}
			status.textContent = items.length
				? t('BLOCK_DESIGNER_LIB_RESULTS', 'Libraries for ESP32, most popular first:')
				: t('BLOCK_DESIGNER_LIB_NONE', 'No libraries found. Try another word.');
			for (const item of items) {
				const row = document.createElement('li');
				const info = document.createElement('div');
				info.className = 'block-designer-lib-info';
				const name = document.createElement('div');
				name.className = 'block-designer-lib-name';
				name.textContent = `${item.name} · ${item.owner} · ${item.version}`;
				const description = document.createElement('div');
				description.className = 'block-designer-lib-description';
				description.textContent = item.description || '';
				info.append(name, description);
				const add = document.createElement('button');
				add.type = 'button';
				add.className = 'block-pack-secondary';
				const setAdded = () => {
					add.textContent = t('BLOCK_DESIGNER_LIB_ADDED', 'Added');
					add.disabled = true;
				};
				add.textContent = t('BLOCK_DESIGNER_LIB_ADD', 'Add');
				if (this.hasLibrary(item)) setAdded();
				add.addEventListener('click', () => {
					this.addLibrary(item);
					setAdded();
				});
				row.append(info, add);
				list.append(row);
			}
		},

		/** 加入一個函式庫，並向擴充功能要它的標頭檔 */
		addLibrary(item) {
			if (this.hasLibrary(item)) return;
			document.getElementById('blockDesignerLibDeps').value = [...this.libDepLines(), item.libDep].join('\n');
			const requestId = this.nextLibraryRequestId();
			this.pendingHeaders.set(requestId, item);
			vscode.postMessage({ command: 'getBlockPackLibraryHeaders', requestId, owner: item.owner, name: item.name });
			this.markDirty();
			this.renderLibraryList();
		},

		/** 已加入的函式庫清單，每一筆可以移除 */
		renderLibraryList() {
			const list = document.getElementById('blockDesignerLibList');
			list.textContent = '';
			const lines = this.libDepLines();
			document.getElementById('blockDesignerLibEmpty').hidden = lines.length > 0;
			for (const line of lines) {
				const row = document.createElement('li');
				const info = document.createElement('div');
				info.className = 'block-designer-lib-info';
				const name = document.createElement('div');
				name.className = 'block-designer-lib-name';
				name.textContent = line;
				info.append(name);
				const remove = document.createElement('button');
				remove.type = 'button';
				remove.className = 'block-pack-secondary';
				remove.textContent = t('BLOCK_PACK_REMOVE', 'Remove');
				remove.setAttribute('aria-label', `${t('BLOCK_PACK_REMOVE', 'Remove')} ${line}`);
				remove.addEventListener('click', () => {
					document.getElementById('blockDesignerLibDeps').value = this.libDepLines()
						.filter(item => item !== line)
						.join('\n');
					const headers = this.libraryHeaders.get(line) || [];
					if (headers.length) {
						const field = document.getElementById('blockDesignerIncludes');
						field.value = splitOptions(field.value)
							.filter(header => !headers.includes(header))
							.join(', ');
						this.libraryHeaders.delete(line);
					}
					this.markDirty();
					this.renderLibraryList();
					document.getElementById('blockDesignerLibQuery').focus();
				});
				row.append(info, remove);
				list.append(row);
			}
		},

		currentEntry() {
			return this.draft.entries[this.selected];
		},

		rootBlock() {
			return this.workspace.getTopBlocks(false).find(block => block.type === ROOT_TYPE) || null;
		},

		loadEntry(index) {
			this.selected = index;
			this.loadedHidden = document.getElementById('blockDesignerShapePanel').hidden;
			this.loading = true;
			Blockly.Events.disable();
			try {
				this.workspace.clear();
				try {
					Blockly.serialization.workspaces.load(this.currentEntry().state, this.workspace);
				} catch (error) {
					log.warn('[blockDesigner] design state could not be loaded', error);
				}
				// 設計狀態壞掉時換成起始設計，函式本體仍保留
				if (!this.workspace.getTopBlocks(false).some(block => block.type === ROOT_TYPE)) {
					this.workspace.clear();
					this.currentEntry().state = starterState(`block${index + 1}`, t('BLOCK_DESIGNER_DEFAULT_TEXT', 'read sensor'));
					Blockly.serialization.workspaces.load(this.currentEntry().state, this.workspace);
				}
			} finally {
				Blockly.Events.enable();
				this.loading = false;
			}
			Blockly.common.setMainWorkspace(this.mainWorkspace());
			Blockly.svgResize(this.workspace);
			Blockly.svgResize(this.previewWorkspace);
			const compiled = this.rootBlock() && compileDesign(this.rootBlock());
			if (this.currentEntry().body === null) this.currentEntry().body = defaultBody(compiled ? compiled.returnType : 'void');
			document.getElementById('blockDesignerBody').value = this.currentEntry().body;
			this.renderList();
			this.render();
		},

		storeEntry() {
			if (!this.workspace || !this.draft) return;
			this.currentEntry().state = Blockly.serialization.workspaces.save(this.workspace);
			this.currentEntry().body = document.getElementById('blockDesignerBody').value;
		},

		compiledEntries() {
			this.storeEntry();
			const scratch = new Blockly.Workspace();
			try {
				return this.draft.entries.map(entry => {
					scratch.clear();
					Blockly.serialization.workspaces.load(entry.state, scratch);
					const root = scratch.getTopBlocks(false).find(block => block.type === ROOT_TYPE);
					return root ? compileDesign(root) : null;
				});
			} finally {
				scratch.dispose();
			}
		},

		renderList() {
			const list = document.getElementById('blockDesignerBlockList');
			list.textContent = '';
			const compiled = this.compiledEntries();
			compiled.forEach((entry, index) => {
				const item = document.createElement('li');
				const button = document.createElement('button');
				button.type = 'button';
				button.className = 'block-designer-list-item';
				button.setAttribute('aria-current', this.mode !== 'pack' && index === this.selected ? 'true' : 'false');
				const name = document.createElement('span');
				name.className = 'block-designer-list-name';
				if (entry) fillLabel(name, entry);
				else name.textContent = '?';
				const fn = document.createElement('span');
				fn.className = 'block-designer-list-fn';
				fn.textContent = entry ? `${entry.signature.split('(')[0].split(' ').pop()}()` : '';
				button.append(name, fn);
				button.addEventListener('click', () => {
					if (this.mode === 'pack') {
						// 從整包共用回到積木：先回外形頁再載入，工作區才量得到大小
						this.setMode('block');
						this.selectTab(0);
						this.loadEntry(index);
						return;
					}
					if (index === this.selected) return;
					this.storeEntry();
					this.loadEntry(index);
				});
				item.append(button);
				if (this.draft.entries.length > 1) {
					const remove = document.createElement('button');
					remove.type = 'button';
					remove.className = 'block-designer-list-remove';
					remove.title = t('BLOCK_DESIGNER_DELETE_BLOCK', 'Delete this block');
					remove.setAttribute('aria-label', remove.title);
					remove.textContent = '×';
					remove.addEventListener('click', () => this.removeBlock(index));
					item.append(remove);
				}
				list.append(item);
			});
		},

		addBlock() {
			this.storeEntry();
			const used = new Set(this.compiledEntries().map(entry => entry && entry.signature.split('(')[0].split(' ').pop()));
			let index = this.draft.entries.length + 1;
			while (used.has(`block${index}`)) index++;
			this.draft.entries.push({ state: starterState(`block${index}`, t('BLOCK_DESIGNER_DEFAULT_TEXT', 'read sensor')), body: null });
			this.markDirty();
			// 新積木先從外形開始做
			this.setMode('block');
			this.selectTab(0);
			this.loadEntry(this.draft.entries.length - 1);
		},

		removeBlock(index) {
			this.storeEntry();
			this.draft.entries.splice(index, 1);
			this.markDirty();
			this.loadEntry(Math.min(this.selected >= index ? Math.max(this.selected - 1, 0) : this.selected, this.draft.entries.length - 1));
		},

		/** 舊積木包的色相轉成色碼，讓 RGB 調色盤能顯示 */
		hexColour(colour) {
			return typeof colour === 'string' ? colour.toLowerCase() : Blockly.utils.colour.hueToHex(colour);
		},

		updateColour() {
			this.syncShapePicker();
		},

		markDirty() {
			if (!this.loading) this.dirty = true;
		},

		scheduleRender() {
			clearTimeout(this.renderTimer);
			this.renderTimer = setTimeout(() => this.render(), 120);
		},

		draftPack(compiledList) {
			const name = document.getElementById('blockDesignerCategoryName').value.trim() || this.draft.id;
			const includes = splitOptions(document.getElementById('blockDesignerIncludes').value);
			const libDeps = document
				.getElementById('blockDesignerLibDeps')
				.value.split('\n')
				.map(line => line.trim())
				.filter(Boolean);
			const designerGlobals = document.getElementById('blockDesignerGlobals').value.replace(/\s+$/, '');
			const setup = document.getElementById('blockDesignerSetup').value.replace(/\s+$/, '');
			const functions = compiledList.map((compiled, index) => functionSource(compiled, this.draft.entries[index].body));
			const target = {
				globals: [designerGlobals, ...functions].filter(Boolean).join('\n\n') + '\n',
				blocks: Object.fromEntries(compiledList.map(compiled => [compiled.block.name, compiled.template])),
			};
			if (includes.length) target.includes = includes;
			if (libDeps.length) target.libDeps = libDeps;
			if (setup) target.setup = setup;
			const original = this.draft.original;
			const keep = (text, current) => (original && sameText(window.blockPacks.localize(text, original), current) && typeof text === 'object' ? text : current);
			return {
				formatVersion: 1,
				id: this.draft.id,
				version: this.draft.version,
				...(original && original.author ? { author: original.author } : {}),
				defaultLocale: original?.defaultLocale || window.languageManager?.currentLanguage || 'en',
				category: { name: original ? keep(original.category?.name, name) : name, colour: document.getElementById('blockDesignerColour').value },
				blocks: compiledList.map(compiled => (original ? keepBlockText(compiled.block, original, keep) : compiled.block)),
				targets: { esp32: target },
				designer: {
					formatVersion: DESIGN_FORMAT_VERSION,
					globals: designerGlobals,
					blocks: this.draft.entries.map((entry, index) => ({ name: compiledList[index].block.name, state: entry.state, body: entry.body })),
				},
			};
		},

		/** 檢查整個分類；回傳每個積木的推導結果與問題 */
		collect() {
			const compiledList = this.compiledEntries();
			const problems = [];
			const names = new Map();
			compiledList.forEach((compiled, index) => {
				if (!compiled) return;
				problems.push(...returnProblems(compiled.returnType, this.draft.entries[index].body));
				const fn = compiled.signature.split('(')[0].split(' ').pop();
				if (names.has(fn)) problems.push(t('BLOCK_DESIGNER_PROBLEM_SAME_FUNCTION', 'Two blocks use the function name "{0}".', fn));
				names.set(fn, index);
			});
			for (const pack of window.blockPacks.getPacks(this.mainWorkspace())) {
				if (pack.id === this.draft.id || !pack.designer) continue;
				for (const entry of pack.designer.blocks || []) {
					const state = entry.state?.blocks?.blocks?.[0];
					const fn = state?.fields?.FUNCTION;
					if (fn && names.has(fn)) {
						problems.push(t('BLOCK_DESIGNER_PROBLEM_OTHER_PACK', 'The function name "{0}" is already used in another category.', fn));
					}
				}
			}
			for (const line of document.getElementById('blockDesignerLibDeps').value.split('\n').map(item => item.trim()).filter(Boolean)) {
				if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.][A-Za-z0-9_. -]*@[~^]?\d+\.\d+\.\d+$/.test(line)) {
					problems.push(t('BLOCK_DESIGNER_PROBLEM_LIBDEP', 'Write libraries as owner/name@version: {0}', line));
				}
			}
			return { compiledList, problems };
		},

		render() {
			const root = this.rootBlock();
			if (!root) return;
			this.syncShapePicker();
			const compiled = compileDesign(root);
			const fnLines = [...compiled.notes, `${compiled.signature} {`];
			document.getElementById('blockDesignerCodeHead').textContent = fnLines.join('\n');
			const callText = compiled.template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, name) => {
				const input = compiled.block.inputs.find(item => item.name === name);
				return input && input.kind === 'statement' ? ' … ' : compiled.paramNames[name] || name;
			});
			document.getElementById('blockDesignerCall').textContent = t('BLOCK_DESIGNER_CALL', 'The block runs: {0}', callText.replace(/\s+/g, ' ').trim());

			const body = document.getElementById('blockDesignerBody').value;
			const params = compiled.signature.slice(compiled.signature.indexOf('(') + 1, -1).split(', ').filter(Boolean).map(param => param.split(' ').pop());
			// 記住這個積木曾經有過的參數，本體還在用已刪除的參數時提醒
			const entry = this.currentEntry();
			entry.knownParams = new Set([...(entry.knownParams || []), ...params]);
			const missing = [...entry.knownParams].filter(name => !params.includes(name) && new RegExp(`\\b${name}\\b`).test(body));
			this.showProblems([
				...compiled.problems,
				...returnProblems(compiled.returnType, body),
				...missing.map(name => t('BLOCK_DESIGNER_PROBLEM_REMOVED_PARAM', 'The function body still uses "{0}", which is no longer a piece.', name)),
			]);

			const { compiledList } = this.collect();
			if (compiledList.some(entry => !entry)) return;
			const pack = this.draftPack(compiledList);
			const others = window.blockPacks.getPacks(this.mainWorkspace()).filter(existing => existing.id !== pack.id);
			window.blockPacks.activatePacks([...others, pack]);
			this.previewWorkspace.clear();
			const [category] = window.blockPacks.toolboxCategories([pack]);
			const item = category.contents[this.selected];
			if (item && Blockly.Blocks[item.type]) {
				// 與工具箱相同：腳位預設值與插槽中的預設積木
				const { kind, ...state } = item;
				const block = Blockly.serialization.blocks.append(state, this.previewWorkspace);
				// 積木比預覽框寬時縮小到放得下
				const width = block.getHeightWidth().width;
				const available = this.previewWorkspace.getParentSvg().clientWidth - 32;
				this.previewWorkspace.setScale(width > available ? Math.max(0.5, available / width) : 1);
				block.moveBy(16, 16);
			}
			Blockly.common.setMainWorkspace(this.mainWorkspace());
			this.renderListLabels(compiledList);
		},

		renderListLabels(compiledList) {
			const names = document.querySelectorAll('#blockDesignerBlockList .block-designer-list-name');
			const fns = document.querySelectorAll('#blockDesignerBlockList .block-designer-list-fn');
			compiledList.forEach((compiled, index) => {
				if (!compiled || !names[index]) return;
				fillLabel(names[index], compiled);
				fns[index].textContent = `${compiled.signature.split('(')[0].split(' ').pop()}()`;
			});
		},

		showProblems(problems) {
			const box = document.getElementById('blockDesignerProblems');
			box.textContent = '';
			box.hidden = problems.length === 0;
			if (!problems.length) return;
			const list = document.createElement('ul');
			for (const problem of [...new Set(problems)]) {
				const item = document.createElement('li');
				item.textContent = problem;
				list.append(item);
			}
			box.append(list);
		},

		handleTab(event) {
			if (event.key !== 'Tab' || event.shiftKey) return;
			event.preventDefault();
			const area = event.target;
			const start = area.selectionStart;
			area.setRangeText('  ', start, area.selectionEnd, 'end');
			area.dispatchEvent(new Event('input'));
		},

		save() {
			const { compiledList, problems } = this.collect();
			const blockProblems = compiledList.flatMap(compiled => (compiled ? compiled.problems : []));
			if (blockProblems.length || problems.length) {
				this.showProblems([...blockProblems, ...problems]);
				return;
			}
			const workspace = this.mainWorkspace();
			const existing = window.blockPacks.getPacks(workspace).find(pack => pack.id === this.draft.id);
			if (existing) this.draft.version = bumpVersion(existing.version);
			const pack = this.draftPack(compiledList);
			const removed = existing ? existing.blocks.map(block => block.name).filter(name => !pack.blocks.some(block => block.name === name)) : [];
			const affected = removed.length ? window.blockPacks.countPackBlocks(workspace, pack.id, removed) : 0;
			blockPackManager.confirmThen('update', pack, affected, () => {
				const installed = { ...pack, importedAt: new Date().toISOString() };
				const packs = existing
					? window.blockPacks.getPacks(workspace).map(item => (item.id === pack.id ? installed : item))
					: [...window.blockPacks.getPacks(workspace), installed];
				blockPackManager.applyPacks(packs, Boolean(existing) || window.blockPacks.countPackBlocks(workspace, pack.id) > 0);
				this.dirty = false;
				this.draft.isNew = false;
				document.getElementById('blockDesignerExport').disabled = false;
				toast.show(t('BLOCK_DESIGNER_SAVED', 'Saved "{0}". The blocks are in the toolbox.', pack.category.name));
			});
		},

		exportPack() {
			const { compiledList, problems } = this.collect();
			if (problems.length || compiledList.some(compiled => !compiled || compiled.problems.length)) return;
			this.pendingExport = this.nextLibraryRequestId();
			vscode.postMessage({ command: 'exportBlockPack', requestId: this.pendingExport, pack: this.draftPack(compiledList) });
		},

		async requestClose() {
			if (this.dirty) {
				const leave = await showConfirmDialog({
					message: t('BLOCK_DESIGNER_DISCARD', 'Close the designer without saving your changes?'),
					confirmLabel: t('BLOCK_DESIGNER_DISCARD_CONFIRM', 'Discard changes'),
					destructive: true,
				});
				if (!leave) return;
			}
			this.close();
		},

		close() {
			clearTimeout(this.renderTimer);
			document.getElementById('blockDesignerModal').style.display = 'none';
			window.blockPacks.activatePacks(window.blockPacks.getPacks(this.mainWorkspace()));
			this.draft = null;
			this.dirty = false;
			blockPackManager.open();
		},
	};

	// 純邏輯部分給 Node 契約測試使用
	designer.internals = { defineDesignBlocks, starterState, compileDesign, returnProblems, functionSource, designFromPack };
	window.blockDesigner = designer;
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => designer.init());
	else designer.init();
})();
