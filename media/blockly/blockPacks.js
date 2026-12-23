/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

/**
 * 積木包（ESP32 第一版）：快照存在 Blockly 工作區序列化狀態的 customBlocks 區段，
 * 載入時動態註冊積木與 Arduino 產生器。模板只做字串替換，不執行作者程式。
 * 格式與驗證規則見 docs/specifications/06-features/block-packs.md。
 */
(function () {
	const SUPPORTED_BOARD = 'esp32';
	const SERIALIZER_NAME = 'customBlocks';
	const SERIALIZER_PRIORITY = 200; // 高於 blocks（50），積木型別先註冊再反序列化
	const TYPE_PREFIX = 'pack_';
	const PLACEHOLDER_STATEMENT = 'block_pack_placeholder_statement';
	const PLACEHOLDER_VALUE = 'block_pack_placeholder_value';
	const INPUT_ONLY_PINS = new Set(['34', '35', '36', '39']);
	const PACK_ID = /^[a-z][a-z0-9_]{1,31}$/;
	const BLOCK_NAME = /^[a-z][a-z0-9_]{0,31}$/;
	const INPUT_NAME = /^[A-Z][A-Z0-9_]{0,31}$/;
	const LABEL_TOKEN = /\{([A-Z][A-Z0-9_]{0,31})\}/g;
	const TEMPLATE_TOKEN = /\{\{([A-Z][A-Z0-9_]{0,31})\}\}/g;
	const FALLBACK_VALUES = { Number: '0', Boolean: 'false', String: '""' };
	// 088 共用零件：設定積木型別前綴、使用零件積木的實例下拉選單欄位前綴
	const COMPONENT_TYPE_PREFIX = 'packcomp_';
	const INSTANCE_FIELD_PREFIX = 'INSTANCE_';
	const COMPONENT_ID = /^[a-z][a-z0-9_]{1,31}$/;
	const ASCII_INSTANCE = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
	const MAX_INSTANCE_NAME = 32;
	const VALUE_TYPES = { Number: 'float', Boolean: 'bool', String: 'String' };
	const DEFAULT_RETURNS = { float: 'return 0;', bool: 'return false;', String: 'return "";' };
	const CPP_KEYWORDS = new Set(
		(
			'alignas alignof and asm auto bool break case catch char class const constexpr continue decltype default delete do double ' +
			'else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept not nullptr ' +
			'operator or private protected public register return short signed sizeof static struct switch template this throw true try ' +
			'typedef typeid typename union unsigned using virtual void volatile while xor setup loop main String byte word boolean'
		).split(' ')
	);

	const Blockly = window.Blockly;
	const workspaceStates = new WeakMap();
	/** @type {Map<string, {pack: object, block: object}>} 目前註冊中的積木包型別 */
	const registeredTypes = new Map();

	function message(key, fallback) {
		return window.languageManager && typeof window.languageManager.getMessage === 'function'
			? window.languageManager.getMessage(key, fallback)
			: fallback;
	}

	function currentLanguage() {
		return (window.languageManager && window.languageManager.currentLanguage) || 'en';
	}

	/** 依目前語系 → en → defaultLocale 取文字 */
	function localize(text, pack) {
		if (typeof text === 'string') return text;
		if (!text || typeof text !== 'object') return '';
		const language = currentLanguage();
		for (const locale of [language, 'en', pack && pack.defaultLocale]) {
			if (locale && typeof text[locale] === 'string') return text[locale];
		}
		const first = Object.values(text).find(value => typeof value === 'string');
		return first || '';
	}

	function blockType(packId, blockName) {
		return `${TYPE_PREFIX}${packId}_${blockName}`;
	}

	function isPackBlockType(type) {
		return typeof type === 'string' && (type.startsWith(TYPE_PREFIX) || type.startsWith(COMPONENT_TYPE_PREFIX));
	}

	/** 分類顏色：色相（0–360）或設計器的 #rrggbb 色碼 */
	function packColour(pack) {
		const colour = pack && pack.category && pack.category.colour;
		if (typeof colour === 'string' && /^#[0-9a-fA-F]{6}$/.test(colour)) return colour;
		return Number(colour) || 0;
	}

	function packTarget(pack) {
		return pack && pack.targets && pack.targets[SUPPORTED_BOARD];
	}

	/**
	 * WebView 端只做防禦性檢查（完整規則由 Extension Host 驗證）：
	 * 結構不完整的積木包略過，不讓整個工作區載入失敗。
	 */
	function isUsablePack(pack) {
		const target = packTarget(pack);
		return Boolean(
			pack &&
				typeof pack === 'object' &&
				PACK_ID.test(String(pack.id)) &&
				Array.isArray(pack.blocks) &&
				target &&
				(target.blocks || target.functions) &&
				typeof (target.blocks || target.functions) === 'object' &&
				pack.blocks.every(
					block =>
						block &&
						BLOCK_NAME.test(String(block.name)) &&
						(typeof (target.blocks || {})[block.name] === 'string' || isUsableFunction((target.functions || {})[block.name])) &&
						(block.inputs || []).every(input => input && INPUT_NAME.test(String(input.name))) &&
						(block.components || []).every(id => packComponents(pack).some(component => component.id === id))
				) &&
				packComponents(pack).every(component => component && COMPONENT_ID.test(String(component.id)))
		);
	}

	function isUsableFunction(fn) {
		return Boolean(fn && typeof fn === 'object' && /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(String(fn.name)) && typeof fn.body === 'string');
	}

	function packComponents(pack) {
		return pack && pack.formatVersion === 2 && Array.isArray(pack.components) ? pack.components : [];
	}

	function normalizeSnapshot(state) {
		if (!state || typeof state !== 'object' || !Array.isArray(state.packs)) return [];
		const seen = new Set();
		return state.packs.filter(pack => {
			if (!isUsablePack(pack) || seen.has(pack.id)) {
				if (typeof log !== 'undefined') log.warn(`[blockPacks] 略過無法使用的積木包：${pack && pack.id}`);
				return false;
			}
			seen.add(pack.id);
			return true;
		});
	}

	// ===== 積木定義 =====

	function pinOptions(input) {
		const config = (window.BOARD_CONFIGS && window.BOARD_CONFIGS[SUPPORTED_BOARD]) || {};
		const pins = (input.mode === 'analog' ? config.analogPins : config.digitalPins) || [];
		const filtered = pins.filter(([, value]) => input.direction !== 'output' || !INPUT_ONLY_PINS.has(String(value)));
		return filtered.length > 0 ? filtered.map(([label, value]) => [label, String(value)]) : [['GPIO2', '2']];
	}

	function inputArg(input, pack) {
		switch (input.kind) {
			case 'value':
				return { type: 'input_value', name: input.name, check: input.check || null };
			case 'statement':
				return { type: 'input_statement', name: input.name };
			case 'number': {
				const arg = { type: 'field_number', name: input.name, value: Number(input.default) || 0 };
				if (typeof input.min === 'number') arg.min = input.min;
				if (typeof input.max === 'number') arg.max = input.max;
				if (typeof input.precision === 'number') arg.precision = input.precision;
				return arg;
			}
			case 'text':
				return { type: 'field_input', name: input.name, text: String(input.default ?? '') };
			case 'dropdown':
				return {
					type: 'field_dropdown',
					name: input.name,
					options: (input.options || []).map(([label, value]) => [localize(label, pack) || String(value), String(value)]),
				};
			case 'pin':
				return { type: 'field_dropdown', name: input.name, options: pinOptions(input) };
			default:
				return { type: 'input_dummy' };
		}
	}

	/** 把 `{NAME}` 標籤轉成 Blockly jsonInit 的 message0／args0 */
	function blockJson(pack, block) {
		const label = localize(block.label, pack);
		const inputs = new Map((block.inputs || []).map(input => [input.name, input]));
		const args = [];
		let lastIndex = 0;
		let message0 = '';
		LABEL_TOKEN.lastIndex = 0;
		for (let match = LABEL_TOKEN.exec(label); match; match = LABEL_TOKEN.exec(label)) {
			const input = inputs.get(match[1]);
			message0 += label.slice(lastIndex, match.index).replace(/%/g, '%%');
			lastIndex = match.index + match[0].length;
			if (!input) {
				message0 += match[0];
				continue;
			}
			args.push(inputArg(input, pack));
			message0 += `%${args.length}`;
		}
		message0 += label.slice(lastIndex).replace(/%/g, '%%');

		const json = {
			type: blockType(pack.id, block.name),
			message0: message0.trim() || block.name,
			args0: args,
			colour: packColour(pack),
			tooltip: localize(block.tooltip, pack),
			inputsInline: !(block.inputs || []).some(input => input.kind === 'statement'),
		};
		if (block.shape === 'value') {
			json.output = block.output || null;
		} else {
			json.previousStatement = null;
			json.nextStatement = null;
		}
		return json;
	}

	function updateOrphanWarning(event) {
		// 工具箱與積木包預覽（唯讀）不顯示孤立警告
		if (!this.workspace || this.workspace.isFlyout || (this.workspace.options && this.workspace.options.readOnly)) return;
		if (
			event &&
			event.type !== Blockly.Events.BLOCK_MOVE &&
			event.type !== Blockly.Events.BLOCK_CREATE &&
			event.type !== Blockly.Events.FINISHED_LOADING
		) {
			return;
		}
		const orphan = typeof window.isInAllowedContext === 'function' && !window.isInAllowedContext(this);
		this.setWarningText(
			orphan
				? message('ORPHAN_BLOCK_WARNING_ARDUINO', 'This block must be placed inside setup(), loop(), or a function to generate code.')
				: null,
			'block-pack-orphan'
		);
	}

	// ===== 產生器 =====

	function cppString(value) {
		return `"${String(value)
			.replace(/\\/g, '\\\\')
			.replace(/"/g, '\\"')
			.replace(/\r/g, '\\r')
			.replace(/\n/g, '\\n')
			.replace(/\t/g, '\\t')}"`;
	}

	function fallbackValue(input) {
		if (input.default === undefined) return FALLBACK_VALUES[input.check] || '0';
		if (input.check === 'Boolean') return input.default === 'false' ? 'false' : 'true';
		return typeof input.default === 'number' ? String(input.default) : cppString(input.default);
	}

	function pickOption(value, options) {
		const values = options.map(([, optionValue]) => String(optionValue));
		return values.includes(String(value)) ? String(value) : values[0] || '0';
	}

	function inputCode(generator, block, input, pack) {
		switch (input.kind) {
			case 'value': {
				const code = generator.valueToCode(block, input.name, generator.ORDER_NONE);
				return `(${code || fallbackValue(input)})`;
			}
			case 'statement':
				return generator.statementToCode(block, input.name);
			case 'number': {
				let value = Number(block.getFieldValue(input.name));
				if (!Number.isFinite(value)) value = Number(input.default) || 0;
				if (typeof input.min === 'number') value = Math.max(input.min, value);
				if (typeof input.max === 'number') value = Math.min(input.max, value);
				return String(value);
			}
			case 'text':
				return cppString(block.getFieldValue(input.name) ?? '');
			case 'dropdown':
				return pickOption(block.getFieldValue(input.name), input.options || []);
			case 'pin':
				return pickOption(block.getFieldValue(input.name), pinOptions(input));
			default:
				return '';
		}
	}

	/** 識別字後接一組完整括號（例如 `f(a, b)`）視為原子運算式，不再外加括號 */
	function isCallExpression(code) {
		const open = code.indexOf('(');
		if (open <= 0 || !/^[A-Za-z_][A-Za-z0-9_:.>-]*$/.test(code.slice(0, open)) || !code.endsWith(')')) return false;
		let depth = 0;
		let quote = '';
		for (let index = open; index < code.length; index++) {
			const char = code[index];
			// 跳過字串與字元常值內的括號
			if (quote) {
				if (char === '\\') index++;
				else if (char === quote) quote = '';
				continue;
			}
			if (char === '"' || char === "'") {
				quote = char;
				continue;
			}
			if (char === '(') depth++;
			if (char === ')' && --depth === 0) return index === code.length - 1;
		}
		return false;
	}

	/** 積木包層級的 include、全域宣告、setup 與函式庫，每次產生只輸出一次 */
	function addPackSupport(generator, pack) {
		const target = packTarget(pack);
		if (!target) return;
		for (const header of target.includes || []) {
			generator.includes_[`blockpack_include_${header}`] = `#include <${header}>`;
		}
		if (target.globals && generator.definitions_) {
			const globals = target.globals.endsWith('\n') ? target.globals : `${target.globals}\n`;
			generator.definitions_[`blockpack_${pack.id}`] = `// Block pack: ${pack.id} ${pack.version || ''}\n${globals}\n`;
		}
		if (target.setup && Array.isArray(generator.setupCode_)) {
			const lines = target.setup.replace(/\s+$/, '').split('\n');
			const entry = [`// Block pack: ${pack.id}`, ...lines].join('\n  ');
			if (!generator.setupCode_.includes(entry)) generator.setupCode_.push(entry);
		}
		if (Array.isArray(target.libDeps) && target.libDeps.length > 0) {
			if (!Array.isArray(generator.lib_deps_)) generator.lib_deps_ = [];
			for (const dependency of target.libDeps) {
				if (!generator.lib_deps_.includes(dependency)) generator.lib_deps_.push(dependency);
			}
		}
	}

	function unsupportedCode(generator, block, type) {
		const note = `[block pack] ${type} is not supported on this board`;
		if (block.shape === 'value') {
			return [`${FALLBACK_VALUES[block.output] || '0'} /* ${note} */`, generator.ORDER_ATOMIC];
		}
		return `// ${note}\n`;
	}

	function makeGenerator(pack, packBlock) {
		const type = blockType(pack.id, packBlock.name);
		const functionGenerator = pack.formatVersion === 2 ? makeFunctionGenerator(pack, packBlock) : null;
		return function (block) {
			const generator = window.arduinoGenerator;
			if (window.getCurrentBoard() !== SUPPORTED_BOARD) return unsupportedCode(generator, packBlock, type);
			if (!generator.isInAllowedContext(block)) {
				return packBlock.shape === 'value'
					? [FALLBACK_VALUES[packBlock.output] || '0', generator.ORDER_ATOMIC]
					: `// [Skipped] ${type} must be inside setup(), loop(), or a function\n`;
			}
			if (pack.formatVersion === 2) return functionGenerator.call(this, block);
			addPackSupport(generator, pack);
			const values = Object.create(null);
			for (const input of packBlock.inputs || []) {
				values[input.name] = inputCode(generator, block, input, pack);
			}
			const template = packTarget(pack).blocks[packBlock.name];
			const code = template.replace(TEMPLATE_TOKEN, (token, name) => (name in values ? values[name] : token));
			if (packBlock.shape === 'value') {
				const expression = code.trim();
				return [isCallExpression(expression) ? expression : `(${expression})`, generator.ORDER_ATOMIC];
			}
			return code.endsWith('\n') ? code : `${code}\n`;
		};
	}

	// ===== 共用零件（088） =====
	// 零件的宣告與共用小函式放在 namespace sbc_<零件>::i_<實例>，積木包的函式放在 namespace sbp_<積木包>，
	// 每個用到的實例各輸出一份，作者照單一實例的寫法寫程式。格式見 specs/088-block-pack-components/。

	/** 目前註冊的零件：設定積木型別 → { pack, component, ns } */
	const registeredComponents = new Map();
	/** `${packId}/${componentId}` → 命名空間名稱 */
	let componentNamespaces = new Map();
	/** 命名空間 → { component, packs: Set<pack> }，同一份內容的零件共用一個命名空間 */
	let namespaceComponents = new Map();

	function componentBlockType(packId, componentId) {
		return `${COMPONENT_TYPE_PREFIX}${packId}__${componentId}`;
	}

	function instanceFieldName(componentId) {
		return `${INSTANCE_FIELD_PREFIX}${componentId.toUpperCase()}`;
	}

	function componentTarget(component) {
		return (component && component.targets && component.targets[SUPPORTED_BOARD]) || {};
	}

	/** 比較兩份零件是否相同：只看產生程式碼會用到的內容，名稱翻譯不算 */
	function componentFingerprint(component) {
		const target = componentTarget(component);
		return JSON.stringify([
			component.instanceName || '',
			(component.settings || []).map(setting => [setting.name, setting.kind, setting.default, setting.min, setting.max, setting.precision, setting.mode, setting.direction, (setting.options || []).map(option => option[1])]),
			target.includes || [],
			target.libDeps || [],
			target.declarations || '',
			target.helpers || '',
			target.setup || '',
		]);
	}

	/**
	 * 依整份快照決定每個零件的命名空間：所有積木包中同 id 的零件內容都相同時共用 sbc_<id>，
	 * 有任何不同時每一份都改用 sbc_<積木包>__<id>，不隨學生用了哪些積木而改變。
	 */
	function resolveComponentNamespaces(packs) {
		const byId = new Map();
		for (const pack of packs) {
			for (const component of packComponents(pack)) {
				if (!byId.has(component.id)) byId.set(component.id, []);
				byId.get(component.id).push({ pack, component, fingerprint: componentFingerprint(component) });
			}
		}
		const namespaces = new Map();
		const components = new Map();
		const diverged = [];
		for (const [id, entries] of byId) {
			const same = entries.every(entry => entry.fingerprint === entries[0].fingerprint);
			if (!same) diverged.push({ id, packs: entries.map(entry => entry.pack.id) });
			for (const entry of entries) {
				const ns = same ? `sbc_${id}` : `sbc_${entry.pack.id}__${id}`;
				namespaces.set(`${entry.pack.id}/${id}`, ns);
				if (!components.has(ns)) components.set(ns, { component: entry.component, packs: new Set() });
				components.get(ns).packs.add(entry.pack);
			}
		}
		return { namespaces, components, diverged };
	}

	function componentNamespace(packId, componentId) {
		return componentNamespaces.get(`${packId}/${componentId}`) || `sbc_${packId}__${componentId}`;
	}

	/** FNV-1a 32 位元，讓非英文的實例名稱也有固定的 C++ 名稱 */
	function fnv1a(text) {
		let hash = 0x811c9dc5;
		for (const char of String(text)) {
			const code = char.codePointAt(0);
			for (let shift = 0; shift < 32; shift += 8) {
				hash ^= (code >>> shift) & 0xff;
				hash = Math.imul(hash, 0x01000193) >>> 0;
				if (code >>> (shift + 8) === 0) break;
			}
		}
		return hash.toString(16).padStart(8, '0');
	}

	function instanceCppName(name) {
		return ASCII_INSTANCE.test(name) ? `i_${name}` : `i_${fnv1a(name)}`;
	}

	/** 放在 // 註解裡的名稱：行尾的反斜線會把下一行也變成註解 */
	function commentText(name) {
		return name.replace(/\\/g, '/');
	}

	function normalizeInstanceName(value) {
		const name = String(value ?? '')
			.replace(/[\u0000-\u001f\u007f]/g, '')
			.trim();
		return name ? Array.from(name).slice(0, MAX_INSTANCE_NAME).join('') : null;
	}

	function defaultInstanceName(component) {
		return component.instanceName || `${component.id}1`;
	}

	/** 設定值：腳位與下拉選單只接受允許的值，數字限制在範圍內 */
	function settingValue(setting, raw) {
		switch (setting.kind) {
			case 'number': {
				let value = Number(raw);
				if (!Number.isFinite(value)) value = Number(setting.default) || 0;
				if (typeof setting.min === 'number') value = Math.max(setting.min, value);
				if (typeof setting.max === 'number') value = Math.min(setting.max, value);
				return String(value);
			}
			case 'dropdown':
				return pickOption(raw === undefined ? setting.default : raw, setting.options || []);
			case 'pin': {
				const options = pinOptions(setting);
				const values = options.map(([, value]) => value);
				const wanted = raw === undefined ? String(setting.default ?? '') : String(raw);
				return values.includes(wanted) ? wanted : values[0] || '2';
			}
			default:
				return '0';
		}
	}

	function defaultSettings(component) {
		const values = Object.create(null);
		for (const setting of component.settings || []) values[setting.name] = settingValue(setting, undefined);
		return values;
	}

	function substitute(code, values) {
		return String(code || '').replace(TEMPLATE_TOKEN, (token, name) => (name in values ? values[name] : token));
	}

	/** 在 setup() 裡（不是 loop 或函式） */
	function isInSetup(block) {
		let current = block;
		while (current && current.getParent()) {
			const parent = current.getParent();
			if (parent.type === 'arduino_setup_loop') {
				const input = parent.getInputWithBlock(current);
				return Boolean(input && input.name === 'SETUP');
			}
			current = parent;
		}
		return false;
	}

	function isActive(block) {
		return block.isEnabled() && !block.getInheritedDisabled();
	}

	/**
	 * 工作區中每個零件命名空間的實例：設定積木依位置排序，同名的只算第一個。
	 * @returns {Map<string, Map<string, {name: string, cpp: string, values: object}>>}
	 */
	function collectInstances(workspace) {
		const result = new Map();
		const blocks = workspace ? workspace.getAllBlocks(true) : [];
		for (const block of blocks) {
			const entry = registeredComponents.get(block.type);
			if (!entry || !isActive(block) || !isInSetup(block)) continue;
			const name = normalizeInstanceName(block.getFieldValue('NAME'));
			if (!name) continue;
			if (!result.has(entry.ns)) result.set(entry.ns, new Map());
			const instances = result.get(entry.ns);
			if (instances.has(name)) continue;
			const values = Object.create(null);
			for (const setting of entry.component.settings || []) values[setting.name] = settingValue(setting, block.getFieldValue(setting.name));
			instances.set(name, { name, cpp: instanceCppName(name), values });
		}
		return result;
	}

	/** 沒有放設定積木時用預設值的實例 */
	function implicitInstance(component) {
		return { name: defaultInstanceName(component), cpp: 'i_default', values: defaultSettings(component) };
	}

	/** 積木選到的實例；選到不存在的名稱時回傳 null（積木略過不產生） */
	function selectedInstance(block, pack, componentId, instances) {
		const ns = componentNamespace(pack.id, componentId);
		const available = instances.get(ns);
		const component = packComponents(pack).find(candidate => candidate.id === componentId);
		if (!available || available.size === 0) return { ns, instance: implicitInstance(component) };
		const name = normalizeInstanceName(block.getFieldValue(instanceFieldName(componentId)));
		const instance = (name && available.get(name)) || null;
		return instance ? { ns, instance } : null;
	}

	// ----- 函式積木 -----

	function paramType(input) {
		switch (input.kind) {
			case 'pin':
			case 'dropdown':
				return 'int';
			case 'number':
				return Number.isInteger(input.precision) && input.precision >= 1 ? 'int' : 'float';
			case 'text':
				return 'String';
			case 'value':
				return VALUE_TYPES[input.check] || 'float';
			default:
				return null;
		}
	}

	/** INPUT_NAME → inputName（與設計器 toParamName 相同的規則），撞到 C++ 關鍵字時加底線 */
	function paramName(fn, input) {
		if (fn.params && typeof fn.params[input.name] === 'string') return fn.params[input.name];
		const name = String(input.name)
			.toLowerCase()
			.replace(/_+([a-z0-9])/g, (_match, char) => char.toUpperCase());
		return CPP_KEYWORDS.has(name) ? `${name}_` : name;
	}

	function returnType(packBlock) {
		if (packBlock.shape === 'value') return VALUE_TYPES[packBlock.output] || 'float';
		return (packBlock.inputs || []).some(input => input.kind === 'statement') ? 'bool' : 'void';
	}

	function functionSource(packBlock, fn) {
		const params = (packBlock.inputs || [])
			.filter(input => paramType(input))
			.map(input => `${paramType(input)} ${paramName(fn, input)}`);
		const type = returnType(packBlock);
		const body = String(fn.body || '').replace(/\s+$/, '');
		const lines = [`${type} ${fn.name}(${params.join(', ')}) {`];
		if (body.trim()) lines.push(body);
		else if (DEFAULT_RETURNS[type]) lines.push(`  ${DEFAULT_RETURNS[type]}`);
		lines.push('}');
		return lines.join('\n');
	}

	function packFunction(pack, packBlock) {
		const target = packTarget(pack);
		return target && target.functions ? target.functions[packBlock.name] : undefined;
	}

	/**
	 * 這個積木的函式，加上它（間接）呼叫到的同包其他積木函式。
	 * 只看得到沒用零件、或用同一組零件的函式；用別組零件的函式無法決定要用哪一個實例。
	 */
	function functionClosure(pack, packBlock) {
		const key = block => (block.components || []).join(',');
		const visible = pack.blocks.filter(block => packFunction(pack, block) && (!key(block) || key(block) === key(packBlock)));
		const found = new Map([[packBlock.name, { block: packBlock, fn: packFunction(pack, packBlock) }]]);
		for (const entry of found.values()) {
			for (const block of visible) {
				const fn = packFunction(pack, block);
				if (!found.has(block.name) && new RegExp(`(?<![\\w.]|->)${fn.name}\\s*\\(`).test(String(entry.fn.body || ''))) found.set(block.name, { block, fn });
			}
		}
		return [...found.values()];
	}

	/** 積木使用的零件實例組合名稱，例如 i_left 或 i_left__i_reader；沒有零件時為空字串 */
	function comboName(selections) {
		return selections.map(selection => selection.instance.cpp).join('__');
	}

	function indent(code, spaces) {
		const pad = ' '.repeat(spaces);
		return String(code)
			.replace(/\s+$/, '')
			.split('\n')
			.map(line => (line ? pad + line : line))
			.join('\n');
	}

	// ----- 函式庫版本合併 -----

	function parseLibDep(dependency) {
		const match = /^(.+)@([~^]?)(\d+)\.(\d+)\.(\d+)$/.exec(dependency);
		return match ? { name: match[1], prefix: match[2], version: [Number(match[3]), Number(match[4]), Number(match[5])] } : null;
	}

	function compareVersions(a, b) {
		for (let index = 0; index < 3; index++) {
			if (a[index] !== b[index]) return a[index] - b[index];
		}
		return 0;
	}

	/**
	 * 同一個函式庫同主版本只留版本號最大的一筆；主版本不同全部保留並回報衝突。
	 * @returns {{libDeps: string[], conflicts: string[]}}
	 */
	function mergeLibDeps(dependencies) {
		const groups = new Map();
		const order = [];
		for (const dependency of dependencies) {
			const parsed = parseLibDep(dependency);
			const key = parsed ? parsed.name : dependency;
			if (!groups.has(key)) {
				groups.set(key, []);
				order.push(key);
			}
			const group = groups.get(key);
			if (!group.some(entry => entry.text === dependency)) group.push({ text: dependency, parsed });
		}
		const libDeps = [];
		const conflicts = [];
		for (const key of order) {
			const group = groups.get(key);
			const majors = new Set(group.map(entry => (entry.parsed ? entry.parsed.version[0] : entry.text)));
			if (majors.size > 1) {
				conflicts.push(key);
				libDeps.push(...group.map(entry => entry.text));
				continue;
			}
			const best = group.reduce((a, b) => (a.parsed && b.parsed && compareVersions(b.parsed.version, a.parsed.version) > 0 ? b : a));
			libDeps.push(best.text);
		}
		return { libDeps, conflicts };
	}

	/** 積木包清單用的提示：零件內容不同（各自建立）、函式庫主版本衝突 */
	function packNotices(packs) {
		const usable = normalizeSnapshot({ packs });
		const { diverged } = resolveComponentNamespaces(usable);
		const notices = [];
		for (const entry of diverged) notices.push({ code: 'COMPONENT_DIVERGED', component: entry.id, packs: entry.packs });
		const owners = new Map();
		for (const pack of usable) {
			const deps = [...(packTarget(pack).libDeps || []), ...packComponents(pack).flatMap(component => componentTarget(component).libDeps || [])];
			for (const dependency of deps) {
				const parsed = parseLibDep(dependency);
				const key = parsed ? parsed.name : dependency;
				if (!owners.has(key)) owners.set(key, new Set());
				owners.get(key).add(pack.id);
			}
		}
		const all = usable.flatMap(pack => [...(packTarget(pack).libDeps || []), ...packComponents(pack).flatMap(component => componentTarget(component).libDeps || [])]);
		for (const name of mergeLibDeps(all).conflicts) notices.push({ code: 'LIB_DEP_CONFLICT', library: name, packs: [...owners.get(name)] });
		return notices;
	}

	// ----- 設定積木與實例下拉選單 -----

	/** 實例下拉選單：選項來自工作區的設定積木；保留目前的值，名稱暫時不存在也不會被清掉 */
	class InstanceDropdown extends Blockly.FieldDropdown {
		constructor(pack, component) {
			super(function () {
				return instanceOptions(this, pack, component);
			});
		}

		doClassValidation_(value) {
			return normalizeInstanceName(value);
		}
	}

	function instanceOptions(field, pack, component) {
		const block = field && field.getSourceBlock && field.getSourceBlock();
		const workspace = block && block.workspace;
		const ns = componentNamespace(pack.id, component.id);
		const names = [];
		if (workspace && !workspace.isFlyout) {
			for (const candidate of workspace.getAllBlocks(true)) {
				const entry = registeredComponents.get(candidate.type);
				if (!entry || entry.ns !== ns) continue;
				const name = normalizeInstanceName(candidate.getFieldValue('NAME'));
				if (name && !names.includes(name)) names.push(name);
			}
		}
		const current = field && normalizeInstanceName(field.getValue());
		if (current && !names.includes(current)) names.unshift(current);
		if (names.length === 0) names.push(defaultInstanceName(component));
		return names.map(name => [name, name]);
	}

	function settingArg(setting, pack) {
		if (setting.kind === 'pin') {
			return { type: 'field_dropdown', name: setting.name, options: pinOptions(setting) };
		}
		return inputArg(setting, pack);
	}

	function componentBlockJson(pack, component) {
		const args = [];
		let message0 = `${message('BLOCK_PACK_COMPONENT_SETUP', 'set up')} ${localize(component.name, pack).replace(/%/g, '%%')} %1`;
		args.push({ type: 'input_dummy' });
		for (const setting of component.settings || []) {
			args.push(settingArg(setting, pack));
			message0 += ` ${(localize(setting.label, pack) || setting.name).replace(/%/g, '%%')} %${args.length}`;
		}
		return {
			type: componentBlockType(pack.id, component.id),
			message0,
			args0: args,
			colour: packColour(pack),
			tooltip: message('BLOCK_PACK_COMPONENT_SETUP_TOOLTIP', 'Put this block in setup(). Give each one its own name to use more than one.'),
			previousStatement: null,
			nextStatement: null,
			inputsInline: true,
		};
	}

	function textField(value, validator) {
		return window.blocklyRuntime && typeof window.blocklyRuntime.createImeSafeFieldTextInput === 'function'
			? window.blocklyRuntime.createImeSafeFieldTextInput(value, validator)
			: new Blockly.FieldTextInput(value, validator);
	}

	function updateComponentWarning(event) {
		if (!this.workspace || this.workspace.isFlyout || (this.workspace.options && this.workspace.options.readOnly)) return;
		if (event && event.type === Blockly.Events.UI) return;
		const entry = registeredComponents.get(this.type);
		let warning = null;
		if (!isInSetup(this)) {
			warning = message('BLOCK_PACK_COMPONENT_NOT_IN_SETUP', 'Put this block inside setup().');
		} else if (entry) {
			const name = normalizeInstanceName(this.getFieldValue('NAME'));
			const first = this.workspace
				.getAllBlocks(true)
				.find(candidate => {
					const other = registeredComponents.get(candidate.type);
					return other && other.ns === entry.ns && isActive(candidate) && isInSetup(candidate) && normalizeInstanceName(candidate.getFieldValue('NAME')) === name;
				});
			if (first && first !== this) warning = message('BLOCK_PACK_COMPONENT_DUPLICATE', 'Another block already uses this name. Give this one a different name.');
		}
		this.setWarningText(warning, 'block-pack-component');
	}

	function defineComponentBlock(pack, component, ns) {
		const type = componentBlockType(pack.id, component.id);
		Blockly.Blocks[type] = {
			init() {
				this.jsonInit(componentBlockJson(pack, component));
				this.inputList[0].appendField(textField(defaultInstanceName(component), normalizeInstanceName), 'NAME');
				// 腳位選單預設是第一個選項；有作者指定的預設腳位時換成它，和沒放設定積木時的預設值一致
				for (const setting of component.settings || []) {
					if (setting.kind !== 'pin' || setting.default === undefined) continue;
					const field = this.getField(setting.name);
					if (field && pinOptions(setting).some(([, value]) => value === String(setting.default))) field.setValue(String(setting.default));
				}
			},
			onchange: updateComponentWarning,
		};
		if (window.arduinoGenerator && window.arduinoGenerator.forBlock) {
			// 實例的宣告與初始化在 generator.init 統一輸出；積木本身不產生程式碼
			window.arduinoGenerator.forBlock[type] = function (block) {
				return isInSetup(block) ? '' : `// [Skipped] ${type} must be inside setup()\n`;
			};
		}
		registeredComponents.set(type, { pack, component, ns });
	}

	// ----- 產生程式碼 -----

	/** 這個積木要呼叫的 C++ 名稱；選到不存在的實例時為 null */
	function functionCallName(block, pack, packBlock, instances) {
		const fn = packFunction(pack, packBlock);
		if (!fn) return null;
		const selections = [];
		for (const componentId of packBlock.components || []) {
			const selection = selectedInstance(block, pack, componentId, instances);
			if (!selection) return null;
			selections.push(selection);
		}
		const combo = comboName(selections);
		return { name: `sbp_${pack.id}::${combo ? `${combo}::` : ''}${fn.name}`, selections, combo, fn };
	}

	/**
	 * v2 積木包：輸出零件實例、積木包共用程式與函式。v1 積木包仍由 addPackSupport 處理，結果不變。
	 * 每次產生程式碼前由 generator.init 呼叫一次。
	 */
	function addComponentSupport(generator, workspace, usedBlocks) {
		const instances = collectInstances(workspace);
		/** ns → Map(cpp → instance) */
		const usedInstances = new Map();
		/** packId → { pack, combos: Map(combo → { selections, functions: Map(name → source) }) } */
		const usedPacks = new Map();
		for (const block of usedBlocks) {
			const pack = getPackForType(block.type);
			const packBlock = getPackBlockForType(block.type);
			if (!pack || pack.formatVersion !== 2 || !packBlock) continue;
			if (!usedPacks.has(pack.id)) usedPacks.set(pack.id, { pack, combos: new Map() });
			const call = functionCallName(block, pack, packBlock, instances);
			if (!call) continue;
			const packEntry = usedPacks.get(pack.id);
			if (!packEntry.combos.has(call.combo)) packEntry.combos.set(call.combo, { selections: call.selections, functions: new Map() });
			for (const { block: needed, fn } of functionClosure(pack, packBlock)) {
				// 沒用零件的函式放在積木包層級，其他積木都呼叫得到
				const combo = (needed.components || []).length > 0 ? call.combo : '';
				if (!packEntry.combos.has(combo)) packEntry.combos.set(combo, { selections: [], functions: new Map() });
				packEntry.combos.get(combo).functions.set(needed.name, { block: needed, fn });
			}
			for (const selection of call.selections) {
				if (!usedInstances.has(selection.ns)) usedInstances.set(selection.ns, new Map());
				usedInstances.get(selection.ns).set(selection.instance.cpp, selection.instance);
			}
		}
		// 放了設定積木但沒有積木使用的實例仍要初始化（例如只想讓燈條先熄滅）
		for (const [ns, named] of instances) {
			if (!namespaceComponents.has(ns)) continue;
			if (!usedInstances.has(ns)) usedInstances.set(ns, new Map());
			for (const instance of named.values()) usedInstances.get(ns).set(instance.cpp, instance);
		}

		const libDeps = [];
		const setupEntries = [];
		for (const [ns, used] of usedInstances) {
			const { component } = namespaceComponents.get(ns);
			const target = componentTarget(component);
			for (const header of target.includes || []) generator.includes_[`blockpack_include_${header}`] = `#include <${header}>`;
			libDeps.push(...(target.libDeps || []));
			const parts = [];
			for (const instance of used.values()) {
				const body = [substitute(target.declarations, instance.values), substitute(target.helpers, instance.values)]
					.map(code => code.replace(/\s+$/, ''))
					.filter(Boolean)
					.join('\n\n');
				parts.push(`namespace ${instance.cpp} {\n${body}\n}`);
				const setup = substitute(target.setup, instance.values).replace(/\s+$/, '');
				if (setup) setupEntries.push(`{ // ${commentText(instance.name)}\n  using namespace ${ns}::${instance.cpp};\n${indent(setup, 2)}\n}`);
			}
			generator.definitions_[`blockpack_component_${ns}`] = `// Block pack component: ${ns}\nnamespace ${ns} {\n${parts.join('\n')}\n}\n\n`;
		}
		for (const { pack, combos } of usedPacks.values()) {
			const target = packTarget(pack);
			for (const header of target.includes || []) generator.includes_[`blockpack_include_${header}`] = `#include <${header}>`;
			libDeps.push(...(target.libDeps || []));
			const sections = [target.globals, target.helpers].map(code => String(code || '').replace(/\s+$/, '')).filter(Boolean);
			// 積木包層級的函式先輸出，用零件的函式才呼叫得到
			const ordered = [...combos].sort(([a], [b]) => (a ? 1 : 0) - (b ? 1 : 0));
			for (const [combo, entry] of ordered) {
				// 依積木包裡的順序輸出，和 v1 的共用程式相同：後面的函式可以呼叫前面的
				const functions = pack.blocks
					.filter(packBlock => entry.functions.has(packBlock.name))
					.map(packBlock => functionSource(packBlock, entry.functions.get(packBlock.name).fn))
					.join('\n\n');
				if (!combo) {
					sections.push(functions);
					continue;
				}
				const usings = entry.selections.map(selection => `using namespace ${selection.ns}::${selection.instance.cpp};`).join('\n');
				sections.push(`namespace ${combo} {\n${usings}\n${functions}\n}`);
			}
			generator.definitions_[`blockpack_${pack.id}`] = `// Block pack: ${pack.id} ${pack.version || ''}\nnamespace sbp_${pack.id} {\n${sections.join('\n\n')}\n}\n\n`;
			const setup = String(target.setup || '').replace(/\s+$/, '');
			if (setup) setupEntries.push(`{ // Block pack: ${pack.id}\n  using namespace sbp_${pack.id};\n${indent(setup, 2)}\n}`);
		}
		if (Array.isArray(generator.setupCode_)) {
			for (const entry of setupEntries) {
				const code = entry.split('\n').join('\n  ');
				if (!generator.setupCode_.includes(code)) generator.setupCode_.push(code);
			}
		}
		if (libDeps.length > 0) {
			if (!Array.isArray(generator.lib_deps_)) generator.lib_deps_ = [];
			generator.lib_deps_ = mergeLibDeps([...generator.lib_deps_, ...libDeps]).libDeps;
		}
		generator.blockPackInstances_ = instances;
	}

	function makeFunctionGenerator(pack, packBlock) {
		const type = blockType(pack.id, packBlock.name);
		return function (block) {
			const generator = window.arduinoGenerator;
			const instances = generator.blockPackInstances_ || collectInstances(block.workspace);
			const call = functionCallName(block, pack, packBlock, instances);
			if (!call) {
				return packBlock.shape === 'value'
					? [`${FALLBACK_VALUES[packBlock.output] || '0'} /* [block pack] ${type}: missing component */`, generator.ORDER_ATOMIC]
					: `// [Skipped] ${type}: the selected component name is not set up in setup()\n`;
			}
			const args = [];
			let statement = null;
			for (const input of packBlock.inputs || []) {
				if (input.kind === 'statement') statement = generator.statementToCode(block, input.name);
				else args.push(inputCode(generator, block, input, pack));
			}
			const invocation = `${call.name}(${args.join(', ')})`;
			if (packBlock.shape === 'value') return [invocation, generator.ORDER_ATOMIC];
			if (statement !== null) return `if (${invocation}) {\n${statement}}\n`;
			return `${invocation};\n`;
		};
	}

	function componentWarning(event) {
		updateOrphanWarning.call(this, event);
		if (!this.workspace || this.workspace.isFlyout || (this.workspace.options && this.workspace.options.readOnly)) return;
		const pack = getPackForType(this.type);
		const packBlock = getPackBlockForType(this.type);
		if (!pack || !packBlock || !(packBlock.components || []).length) return;
		const instances = collectInstances(this.workspace);
		const missing = (packBlock.components || []).some(componentId => !selectedInstance(this, pack, componentId, instances));
		this.setWarningText(
			missing ? message('BLOCK_PACK_COMPONENT_MISSING', 'No set-up block in setup() uses this name. Pick another name or add the set-up block.') : null,
			'block-pack-instance'
		);
	}

	// ===== 註冊 =====

	function unregisterType(type) {
		delete Blockly.Blocks[type];
		if (window.arduinoGenerator && window.arduinoGenerator.forBlock) delete window.arduinoGenerator.forBlock[type];
		registeredTypes.delete(type);
		registeredComponents.delete(type);
	}

	/**
	 * 讓 Blockly 的積木型別與傳入的積木包完全一致：
	 * 註冊新型別、覆寫同名型別、移除不在清單中的積木包型別。
	 */
	function activatePacks(packs) {
		const usable = normalizeSnapshot({ packs });
		const resolved = resolveComponentNamespaces(usable);
		componentNamespaces = resolved.namespaces;
		namespaceComponents = resolved.components;
		const nextTypes = new Map();
		const nextComponents = new Map();
		for (const pack of usable) {
			for (const packBlock of pack.blocks) {
				nextTypes.set(blockType(pack.id, packBlock.name), { pack, block: packBlock });
			}
			for (const component of packComponents(pack)) {
				nextComponents.set(componentBlockType(pack.id, component.id), { pack, component });
			}
		}
		for (const type of [...registeredTypes.keys(), ...registeredComponents.keys()]) {
			if (!nextTypes.has(type) && !nextComponents.has(type)) unregisterType(type);
		}
		for (const [type, entry] of nextComponents) {
			defineComponentBlock(entry.pack, entry.component, componentNamespace(entry.pack.id, entry.component.id));
			registeredTypes.delete(type);
		}
		for (const [type, entry] of nextTypes) {
			const json = () => blockJson(entry.pack, entry.block);
			const components = (entry.block.components || [])
				.map(id => packComponents(entry.pack).find(component => component.id === id))
				.filter(Boolean);
			Blockly.Blocks[type] = {
				init() {
					this.jsonInit(json());
					// 使用零件的積木在最前面放一個選實例的下拉選單（像 MakeCode 的「strip 顯示」）
					components
						.slice()
						.reverse()
						.forEach(component => {
							this.inputList[0].insertFieldAt(0, new InstanceDropdown(entry.pack, component), instanceFieldName(component.id));
						});
				},
				onchange: components.length > 0 ? componentWarning : updateOrphanWarning,
			};
			if (window.arduinoGenerator && window.arduinoGenerator.forBlock) {
				window.arduinoGenerator.forBlock[type] = makeGenerator(entry.pack, entry.block);
			}
			registeredTypes.set(type, entry);
		}
		return usable;
	}

	function getPacks(workspace) {
		return (workspace && workspaceStates.get(workspace)) || [];
	}

	function setPacks(workspace, packs) {
		const usable = activatePacks(packs || []);
		if (workspace) workspaceStates.set(workspace, usable);
		return usable;
	}

	function getPackForType(type) {
		const entry = registeredTypes.get(type);
		return entry ? entry.pack : null;
	}

	function getPackBlockForType(type) {
		const entry = registeredTypes.get(type);
		return entry ? entry.block : null;
	}

	// 產生程式前預先登記被使用的積木包，避免函式定義在 setup/loop 之後時 setup 程式遺失
	if (window.arduinoGenerator && !window.arduinoGenerator.blockPackInitWrapped_) {
		const generator = window.arduinoGenerator;
		const originalInit = generator.init;
		generator.init = function (workspace) {
			originalInit.call(this, workspace);
			if (!workspace || typeof window.getCurrentBoard !== 'function' || window.getCurrentBoard() !== SUPPORTED_BOARD) return;
			const packs = new Set();
			const usedBlocks = [];
			for (const block of workspace.getAllBlocks(false)) {
				const pack = getPackForType(block.type);
				if (pack && block.isEnabled() && !block.getInheritedDisabled() && generator.isInAllowedContext(block)) {
					packs.add(pack);
					usedBlocks.push(block);
				}
			}
			packs.forEach(pack => {
				if (pack.formatVersion !== 2) addPackSupport(generator, pack);
			});
			addComponentSupport(generator, workspace, usedBlocks);
		};
		generator.blockPackInitWrapped_ = true;
	}

	// ===== 佔位積木 =====

	function placeholderLabel(block) {
		const original = block.original_ && typeof block.original_.type === 'string' ? block.original_.type : '?';
		return `${message('BLOCK_PACK_PLACEHOLDER_LABEL', 'Missing block pack block')}: ${original}`;
	}

	function definePlaceholder(type, isValue) {
		Blockly.Blocks[type] = {
			init() {
				this.original_ = null;
				this.appendDummyInput('LABEL').appendField(new Blockly.FieldLabel(''), 'TEXT');
				if (isValue) {
					this.setOutput(true, null);
				} else {
					this.setPreviousStatement(true, null);
					this.setNextStatement(true, null);
				}
				this.setColour('#9e9e9e');
				this.setTooltip(
					message(
						'BLOCK_PACK_PLACEHOLDER_TOOLTIP',
						'This block comes from a block pack that is not in this project. Import the block pack again to restore it.'
					)
				);
			},
			saveExtraState() {
				return { original: this.original_ };
			},
			loadExtraState(state) {
				this.original_ = state && state.original && typeof state.original === 'object' ? state.original : null;
				this.setFieldValue(placeholderLabel(this), 'TEXT');
			},
			onchange(event) {
				if (!this.workspace || this.workspace.isFlyout) return;
				if (event && event.type !== Blockly.Events.FINISHED_LOADING && event.type !== Blockly.Events.BLOCK_CREATE) return;
				this.setWarningText(
					message('BLOCK_PACK_PLACEHOLDER_WARNING', 'Import the block pack again to restore this block. It does not generate code.'),
					'block-pack-placeholder'
				);
			},
		};
		if (window.arduinoGenerator && window.arduinoGenerator.forBlock) {
			window.arduinoGenerator.forBlock[type] = function (block) {
				const original = block.original_ && block.original_.type ? block.original_.type : 'unknown';
				return isValue
					? [`0 /* [block pack] missing ${original} */`, window.arduinoGenerator.ORDER_ATOMIC]
					: `// [block pack] missing ${original}\n`;
			};
		}
	}

	definePlaceholder(PLACEHOLDER_STATEMENT, false);
	definePlaceholder(PLACEHOLDER_VALUE, true);

	function isPlaceholderType(type) {
		return type === PLACEHOLDER_STATEMENT || type === PLACEHOLDER_VALUE;
	}

	/** 判斷 parentType 的 inputName 是否為語句輸入；無法判斷時回傳 null */
	function isStatementInput(parentType, inputName, packsByType) {
		const packEntry = packsByType.get(parentType);
		if (packEntry) {
			const input = (packEntry.block.inputs || []).find(candidate => candidate.name === inputName);
			return input ? input.kind === 'statement' : null;
		}
		if (!Blockly.Blocks[parentType] || isPackBlockType(parentType)) return null;
		const probe = new Blockly.Workspace();
		try {
			const input = probe.newBlock(parentType).getInput(inputName);
			return input ? input.type === Blockly.inputs.inputTypes.STATEMENT : null;
		} catch {
			return null;
		} finally {
			probe.dispose();
		}
	}

	function cloneJson(value) {
		return JSON.parse(JSON.stringify(value));
	}

	/**
	 * Blockly 遇到未知型別會整個載入失敗，所以在載入前把專案中找不到定義的 pack_ 積木換成
	 * 形狀相同的佔位積木（完整原始狀態放在 extraState.original），積木包回來時再還原。
	 */
	function prepareState(state) {
		if (!state || typeof state !== 'object' || !state.blocks || !Array.isArray(state.blocks.blocks)) return state;
		const packsByType = new Map();
		for (const pack of normalizeSnapshot(state[SERIALIZER_NAME])) {
			for (const packBlock of pack.blocks) packsByType.set(blockType(pack.id, packBlock.name), { pack, block: packBlock });
			for (const component of packComponents(pack)) {
				packsByType.set(componentBlockType(pack.id, component.id), { pack, block: { shape: 'statement', inputs: [] } });
			}
		}

		const transform = (blockState, connection) => {
			if (!blockState || typeof blockState !== 'object') return blockState;
			let current = blockState;
			if (isPackBlockType(current.type) && !packsByType.has(current.type)) {
				const original = cloneJson(current);
				delete original.next;
				delete original.x;
				delete original.y;
				// 頂層積木無法從位置判斷形狀；移除或更新積木包時舊定義仍在註冊表中，可作為依據
				const knownShape = registeredTypes.has(current.type)
					? registeredTypes.get(current.type).block.shape
					: registeredComponents.has(current.type)
						? 'statement'
						: null;
				const isValue = connection === 'value' || (connection === 'top' && knownShape === 'value');
				current = {
					type: isValue ? PLACEHOLDER_VALUE : PLACEHOLDER_STATEMENT,
					...(current.id !== undefined ? { id: current.id } : {}),
					...(current.x !== undefined ? { x: current.x, y: current.y } : {}),
					extraState: { original },
					...(current.next ? { next: current.next } : {}),
				};
			} else if (
				isPlaceholderType(current.type) &&
				current.extraState &&
				current.extraState.original &&
				packsByType.has(current.extraState.original.type)
			) {
				const restored = cloneJson(current.extraState.original);
				if (current.id !== undefined) restored.id = current.id;
				if (current.x !== undefined) {
					restored.x = current.x;
					restored.y = current.y;
				}
				if (current.next) restored.next = current.next;
				else delete restored.next;
				current = restored;
			}
			// 設計器刪除或改變輸入種類後，舊實例接在該輸入上的積木改放到頂層，避免載入失敗與遺失
			const definition = packsByType.get(current.type);
			if (definition && current.inputs) {
				for (const inputName of Object.keys(current.inputs)) {
					const input = (definition.block.inputs || []).find(candidate => candidate.name === inputName);
					if (input && (input.kind === 'value' || input.kind === 'statement')) continue;
					const detached = current.inputs[inputName] && current.inputs[inputName].block;
					delete current.inputs[inputName];
					if (detached && typeof detached === 'object') {
						detached.x = (rootPosition.x || 0) + 40;
						detached.y = (rootPosition.y || 0) + 80 + orphans.length * 40;
						orphans.push(detached);
					}
				}
			}
			for (const [inputName, input] of Object.entries(current.inputs || {})) {
				if (!input || typeof input !== 'object') continue;
				const statement = isStatementInput(current.type, inputName, packsByType);
				const kind = statement === null ? (input.block && input.block.next ? 'statement' : 'value') : statement ? 'statement' : 'value';
				if (input.block) input.block = transform(input.block, kind);
				if (input.shadow) input.shadow = transform(input.shadow, kind);
			}
			if (current.next && current.next.block) current.next.block = transform(current.next.block, 'statement');
			return current;
		};

		const orphans = [];
		let rootPosition = {};
		state.blocks.blocks = state.blocks.blocks.map(block => {
			rootPosition = block && typeof block === 'object' ? block : {};
			return transform(block, 'top');
		});
		// 移到頂層的積木也可能含已失效的積木包積木，逐一轉換（轉換中可能再產生新的頂層積木）
		for (let index = 0; index < orphans.length; index++) {
			rootPosition = orphans[index];
			state.blocks.blocks.push(transform(orphans[index], 'top'));
		}
		return state;
	}

	/** 工作區中屬於某積木包的積木數（含佔位積木） */
	function countPackBlocks(workspace, packId, blockNames, componentIds = []) {
		const prefixes = [`${TYPE_PREFIX}${packId}_`, `${COMPONENT_TYPE_PREFIX}${packId}__`];
		const names = blockNames ? new Set([...blockNames.map(name => blockType(packId, name)), ...componentIds.map(id => componentBlockType(packId, id))]) : null;
		return workspace.getAllBlocks(false).filter(block => {
			const type = isPlaceholderType(block.type) ? block.original_ && block.original_.type : block.type;
			return typeof type === 'string' && prefixes.some(prefix => type.startsWith(prefix)) && (!names || names.has(type));
		}).length;
	}

	// ===== 工具箱、contract 與預覽 =====

	const PREFERRED_PINS = {
		digital: ['4', '5', '13', '14', '16', '17', '18', '19', '25', '26', '27', '32', '33', '23', '22', '21'],
		analog: ['34', '35', '32', '33', '36', '39'],
	};

	/** 工具箱中每個積木的腳位欄位預設用不同的常用腳位，避開開機用的 GPIO0 */
	function defaultPins(packBlock) {
		const used = new Set();
		const fields = {};
		for (const input of packBlock.inputs || []) {
			if (input.kind !== 'pin') continue;
			const allowed = pinOptions(input).map(([, value]) => value);
			const preferred = PREFERRED_PINS[input.mode === 'analog' ? 'analog' : 'digital'];
			const pin = preferred.find(value => allowed.includes(value) && !used.has(value)) || allowed[0];
			used.add(pin);
			fields[input.name] = pin;
		}
		return fields;
	}

	function toolboxBlock(pack, packBlock) {
		const item = { kind: 'block', type: blockType(pack.id, packBlock.name) };
		const fields = defaultPins(packBlock);
		if (Object.keys(fields).length > 0) item.fields = fields;
		const inputs = {};
		for (const input of packBlock.inputs || []) {
			if (input.kind !== 'value' || input.default === undefined) continue;
			if (input.check === 'Boolean') {
				inputs[input.name] = { shadow: { type: 'logic_boolean', fields: { BOOL: input.default === 'false' ? 'FALSE' : 'TRUE' } } };
			} else {
				inputs[input.name] =
					typeof input.default === 'number'
						? { shadow: { type: 'math_number', fields: { NUM: input.default } } }
						: { shadow: { type: 'text', fields: { TEXT: String(input.default) } } };
			}
		}
		if (Object.keys(inputs).length > 0) item.inputs = inputs;
		return item;
	}

	function toolboxCategories(packs) {
		return (packs || []).map(pack => ({
			kind: 'category',
			name: localize(pack.category && pack.category.name, pack) || pack.id,
			colour: String(packColour(pack)),
			contents: [
				...packComponents(pack).map(component => ({ kind: 'block', type: componentBlockType(pack.id, component.id) })),
				...pack.blocks.map(packBlock => toolboxBlock(pack, packBlock)),
			],
		}));
	}

	/** 外部候選驗證用的 contract 條目；積木包積木在所有 Arduino 板子都可載入（非 ESP32 顯示警告） */
	function contractEntries(packs, boards) {
		const boardIds = (boards || []).filter(board => board.language === 'arduino').map(board => board.id);
		const entry = (type, fields) => {
			const variants = {};
			for (const board of boardIds) variants[board] = { fields };
			return { type, categories: ['block_packs'], boards: boardIds, variants };
		};
		const entries = [entry(PLACEHOLDER_STATEMENT, []), entry(PLACEHOLDER_VALUE, [])];
		for (const pack of normalizeSnapshot({ packs })) {
			for (const packBlock of pack.blocks) {
				const fields = [];
				for (const input of packBlock.inputs || []) {
					if (input.kind === 'number') fields.push({ name: input.name, kind: 'number' });
					else if (input.kind === 'text') fields.push({ name: input.name, kind: 'text' });
					else if (input.kind === 'dropdown' || input.kind === 'pin') {
						const options = input.kind === 'pin' ? pinOptions(input) : input.options || [];
						fields.push({ name: input.name, kind: 'dropdown', optionsMode: 'static', options: options.map(([, value]) => String(value)) });
					}
				}
				for (const componentId of packBlock.components || []) {
					fields.unshift({ name: instanceFieldName(componentId), kind: 'dropdown', optionsMode: 'dynamic', options: [] });
				}
				entries.push(entry(blockType(pack.id, packBlock.name), fields));
			}
			for (const component of packComponents(pack)) {
				const fields = [{ name: 'NAME', kind: 'text' }];
				for (const setting of component.settings || []) {
					if (setting.kind === 'number') fields.push({ name: setting.name, kind: 'number' });
					else {
						const options = setting.kind === 'pin' ? pinOptions(setting) : setting.options || [];
						fields.push({ name: setting.name, kind: 'dropdown', optionsMode: 'static', options: options.map(([, value]) => String(value)) });
					}
				}
				entries.push(entry(componentBlockType(pack.id, component.id), fields));
			}
		}
		return entries;
	}

	/** 以預設值產生每個積木的 C++ 預覽（不需要工作區） */
	function previewCode(pack) {
		if (pack && pack.formatVersion === 2) return previewComponentCode(pack);
		const target = packTarget(pack) || { blocks: {} };
		const lines = [];
		for (const header of target.includes || []) lines.push(`#include <${header}>`);
		if (lines.length > 0) lines.push('');
		if (target.globals) lines.push(target.globals.replace(/\s+$/, ''), '');
		if (target.setup) lines.push('void setup() {', ...target.setup.replace(/\s+$/, '').split('\n').map(line => `  ${line}`), '}', '');
		for (const packBlock of pack.blocks || []) {
			const pins = defaultPins(packBlock);
			const values = Object.create(null);
			for (const input of packBlock.inputs || []) {
				if (input.kind === 'pin') values[input.name] = pins[input.name];
				else if (input.kind === 'number') values[input.name] = String(Number(input.default) || 0);
				else if (input.kind === 'text') values[input.name] = cppString(input.default ?? '');
				else if (input.kind === 'dropdown') values[input.name] = String(((input.options || [])[0] || [])[1] ?? '');
				else if (input.kind === 'value') values[input.name] = `(${fallbackValue(input)})`;
				else if (input.kind === 'statement') values[input.name] = '  // ...\n';
			}
			const template = target.blocks[packBlock.name] || '';
			const code = template.replace(TEMPLATE_TOKEN, (token, name) => (name in values ? values[name] : token)).replace(/\s+$/, '');
			lines.push(`// ${localize(packBlock.label, pack).replace(LABEL_TOKEN, '[$1]')}`, packBlock.shape === 'value' ? `${code};` : code, '');
		}
		return lines.join('\n').replace(/\n+$/, '\n');
	}

	/** v2 積木包的預覽：每個零件用預設值建立一個實例，列出函式與積木呼叫 */
	function previewComponentCode(pack) {
		const target = packTarget(pack) || {};
		const lines = [];
		const headers = [...new Set([...packComponents(pack).flatMap(component => componentTarget(component).includes || []), ...(target.includes || [])])];
		for (const header of headers) lines.push(`#include <${header}>`);
		if (lines.length > 0) lines.push('');
		for (const component of packComponents(pack)) {
			const componentCode = componentTarget(component);
			const values = defaultSettings(component);
			const body = [substitute(componentCode.declarations, values), substitute(componentCode.helpers, values)]
				.map(code => code.replace(/\s+$/, ''))
				.filter(Boolean)
				.join('\n\n');
			lines.push(`// ${localize(component.name, pack)}`, body, '');
		}
		for (const code of [target.globals, target.helpers]) if (code) lines.push(code.replace(/\s+$/, ''), '');
		const setup = [...packComponents(pack).map(component => substitute(componentTarget(component).setup, defaultSettings(component))), target.setup || '']
			.map(code => code.replace(/\s+$/, ''))
			.filter(Boolean);
		if (setup.length > 0) lines.push('void setup() {', ...setup.join('\n').split('\n').map(line => `  ${line}`), '}', '');
		for (const packBlock of pack.blocks || []) {
			const fn = packFunction(pack, packBlock);
			if (!fn) continue;
			lines.push(`// ${localize(packBlock.label, pack).replace(LABEL_TOKEN, '[$1]')}`, functionSource(packBlock, fn), '');
		}
		return lines.join('\n').replace(/\n+$/, '\n');
	}

	/** 讓編輯器在主工作區的積木包改變時重新整理工具箱 */
	function notifyLoaded(workspace) {
		if (typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
		window.dispatchEvent(new CustomEvent('blockPacksLoaded', { detail: { workspace } }));
	}

	Blockly.serialization.registry.register(SERIALIZER_NAME, {
		priority: SERIALIZER_PRIORITY,
		save(workspace) {
			const packs = getPacks(workspace);
			return packs.length > 0 ? { formatVersion: 1, packs: JSON.parse(JSON.stringify(packs)) } : null;
		},
		load(state, workspace) {
			setPacks(workspace, normalizeSnapshot(state));
			notifyLoaded(workspace);
		},
		clear(workspace) {
			const hadPacks = getPacks(workspace).length > 0;
			workspaceStates.delete(workspace);
			if (hadPacks) notifyLoaded(workspace);
		},
	});

	window.blockPacks = {
		SUPPORTED_BOARD,
		PLACEHOLDER_STATEMENT,
		PLACEHOLDER_VALUE,
		activatePacks,
		blockJson,
		blockType,
		contractEntries,
		countPackBlocks,
		getPackBlockForType,
		getPackForType,
		getPacks,
		isPackBlockType,
		isPlaceholderType,
		localize,
		normalizeSnapshot,
		packNotices,
		packColour,
		componentBlockType,
		mergeLibDeps,
		functionSource,
		pinOptions,
		prepareState,
		previewCode,
		setPacks,
		toolboxCategories,
	};
})();
