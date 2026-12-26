/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// 產品 Skill 的「每塊板子一份積木表」。block-contract/ 的分檔又大又含所有板子，能力較弱的模型讀不完；
// 這裡把同一份 contract 壓成單一板子、可以直接複製的寫法，並補上用途與數值範圍。

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { buildContract } = require('./generate-skill-contract');

const ROOT = path.resolve(__dirname, '..');
const TOOLBOX_ROOT = path.join(ROOT, 'media', 'toolbox');
const OUTPUT_ROOT = path.join(ROOT, 'resources', 'project-skills', 'singular-blockly', 'canonical', 'references', 'boards');
// Copilot 的讀檔工具超過 20,480 bytes 就不直接回傳內容，預留行號的空間
const MAX_SHEET_BYTES = 18_000;
// 主表放常用類別；視覺感測器放 <board>-vision.md，其餘放 <board>-more.md，主表最後列出它們的積木名稱
const EVERYDAY_CATEGORIES = [
	'arduino', 'cyberbrick_core', 'cyberbrick_x11', 'cyberbrick_x12', 'txt',
	'variables', 'functions', 'logic', 'loops', 'motors', 'sensors', 'math', 'text',
];
// 常用類別裡較少用到的積木，也移到 <board>-more.md
const SELDOM_TYPES = new Set([
	'seven_segment_display', 'seven_segment_pins', 'threshold_function_setup', 'threshold_function_read',
	'encoder_setup', 'encoder_read', 'encoder_reset', 'encoder_pid_setup', 'encoder_pid_compute', 'encoder_pid_reset',
	'logic_null', 'math_on_list', 'math_atan2', 'math_trig', 'math_constant', 'math_number_property',
	'text_append', 'text_charAt', 'text_count', 'text_getSubstring', 'text_indexOf', 'text_isEmpty', 'text_length',
	'text_prompt_ext', 'text_reverse',
]);
const UNSTABLE_KEYS = new Set(['id', 'x', 'y', 'kind', 'gap']);

function byName(left, right) {
	return left.localeCompare(right, 'en', { numeric: true });
}

function useEnglishLabels(Blockly) {
	let messages = {};
	const context = { window: { languageManager: { loadMessages: (_locale, loaded) => { messages = loaded; } } } };
	const filePath = path.join(ROOT, 'media', 'locales', 'en', 'messages.js');
	vm.runInNewContext(fs.readFileSync(filePath, 'utf8'), context, { filename: filePath });
	if (Object.keys(messages).length === 0) throw new Error('English messages did not load');
	for (const [key, value] of Object.entries(messages)) {
		if (typeof value === 'string') Blockly.Msg[key] = value;
	}
	window.languageManager = { currentLanguage: 'en', getMessage: (key, fallback) => messages[key] ?? fallback ?? key };
}

/** 工具箱裡的積木帶有預設的 shadow，比 contract 的 minimalState 更適合當範本 */
function loadToolboxStates(toolbox) {
	const states = new Map();
	const visit = (node, directory) => {
		if (Array.isArray(node)) {
			node.forEach(child => visit(child, directory));
			return;
		}
		if (!node || typeof node !== 'object') return;
		if (node.$include) {
			const included = path.join(directory, node.$include);
			visit(JSON.parse(fs.readFileSync(included, 'utf8')), path.dirname(included));
			return;
		}
		if (node.kind === 'block' && node.type && !states.has(node.type)) states.set(node.type, node);
		Object.values(node).forEach(child => visit(child, directory));
	};
	visit(JSON.parse(fs.readFileSync(path.join(TOOLBOX_ROOT, `${toolbox}.json`), 'utf8')), TOOLBOX_ROOT);
	return states;
}

function stripUnstable(value) {
	if (Array.isArray(value)) return value.map(stripUnstable);
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value).filter(([key]) => !UNSTABLE_KEYS.has(key)).map(([key, child]) => [key, stripUnstable(child)])
	);
}

/** 變數欄位一律寫成 SKILL.md 教的寫法，避免範本裡的預設名稱被照抄成新變數 */
function referVariablesById(value) {
	if (Array.isArray(value)) return value.map(referVariablesById);
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(Object.entries(value).map(([key, child]) => {
		// servo_* 的 VAR 是伺服馬達名稱的下拉選單，不是變數
		const isVariable = key === 'fields' && 'VAR' in child && (typeof child.VAR === 'object' || value.type === 'variables_get');
		return [key, isVariable ? { ...child, VAR: { id: 'your-variable-id' } } : referVariablesById(child)];
	}));
}

function buildTemplate(type, variant, toolboxState) {
	const minimal = variant.minimalState;
	const starter = stripUnstable(toolboxState || {});
	const extraState = minimal.extraState || starter.extraState;
	const fields = { ...starter.fields, ...minimal.fields };
	const inputs = { ...minimal.inputs, ...starter.inputs };
	return referVariablesById({
		type,
		...(extraState ? { extraState } : {}),
		...(Object.keys(fields).length ? { fields } : {}),
		...(Object.keys(inputs).length ? { inputs } : {}),
	});
}

function describeShape({ connections }) {
	if (connections.output.enabled) return connections.output.check ? `value ${connections.output.check.join('|')}` : 'value';
	return connections.previous.enabled || connections.next.enabled ? 'statement' : 'root';
}

function describeFields(variant, block) {
	const namesByRule = new Map();
	const add = (rule, name) => namesByRule.set(rule, [...(namesByRule.get(rule) || []), name]);
	for (const field of variant.fields) {
		if (field.kind === 'variable') continue;
		// 選項來自設定積木取的名稱（伺服、編碼器、門檻函式），範本裡的名稱只是例子
		const source = Object.entries(variant.minimalState.extraState || {})
			.find(([, value]) => field.options?.length === 1 && value === field.options[0]);
		if (source) {
			add(`the name set in the setup block; write the same name in extraState.${source[0]}`, field.name);
		} else if (field.options) {
			add([...field.options].sort(byName).join(' | '), field.name);
		} else if (field.kind === 'number') {
			const runtimeField = block.getField(field.name);
			const [min, max] = [runtimeField.getMin(), runtimeField.getMax()];
			add(`number${Number.isFinite(min) ? ` from ${min}` : ''}${Number.isFinite(max) ? ` up to ${max}` : ''}`, field.name);
		}
	}
	return [...namesByRule].map(([rule, names]) => `${names.join(', ')} = ${rule}`).join('; ');
}

function describeBlock(Blockly, entry, board, toolboxState) {
	const variant = entry.variants[board];
	const workspace = new Blockly.Workspace();
	try {
		const block = workspace.newBlock(entry.type);
		const label = block.toString(200).replace(/\s+/g, ' ').trim();
		const tooltip = String(block.getTooltip() || '').split('\n')[0].trim();
		const inputs = variant.inputs.filter(input => input.name && input.connection.enabled).map(input =>
			input.kind === 'STATEMENT'
				? `${input.name} (statements)`
				: `${input.name} (value${input.connection.check ? ` ${input.connection.check.join('|')}` : ''})`
		);
		const fields = describeFields(variant, block);
		return [
			`### ${entry.type}`,
			`${describeShape(variant)}. ${label}${tooltip && tooltip !== label ? ` - ${tooltip}` : ''}`,
			...(inputs.length ? [`inputs: ${inputs.join(', ')}`] : []),
			...(fields ? [`fields: ${fields}`] : []),
			`\`${JSON.stringify(buildTemplate(entry.type, variant, toolboxState))}\``,
		].join('\n').replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
	} finally {
		workspace.dispose();
	}
}

function buildBoardSheets(contract = buildContract()) {
	const { Blockly } = global;
	useEnglishLabels(Blockly);
	const files = new Map();
	for (const board of contract.boards) {
		window.currentBoard = board.id;
		window.currentProgrammingLanguage = board.language;
		const toolboxStates = loadToolboxStates(board.toolbox);
		const entries = contract.blocks.filter(entry => entry.variants[board.id]);
		const rank = entry => entry.categories.length > 1 ? -1 : EVERYDAY_CATEGORIES.indexOf(entry.categories[0]);
		const isMain = entry => !SELDOM_TYPES.has(entry.type) && (entry.categories.length > 1 || rank(entry) >= 0);
		const describe = entry => describeBlock(Blockly, entry, board.id, toolboxStates.get(entry.type));
		const main = entries.filter(isMain).sort((left, right) => rank(left) - rank(right));
		const rest = entries.filter(entry => !isMain(entry));
		const isVision = entry => entry.categories[0] === 'vision-sensors';
		const extras = [
			{ name: `${board.id}-more.md`, title: 'More blocks', entries: rest.filter(entry => !isVision(entry)) },
			{ name: `${board.id}-vision.md`, title: 'Vision sensor blocks', entries: rest.filter(isVision) },
		].filter(extra => extra.entries.length > 0);
		files.set(`${board.id}.md`, [
			`# Blocks for board \`${board.id}\``,
			'Copy the JSON line of a block, then change only the listed fields and inputs.',
			...main.map(describe),
			...extras.map(extra =>
				`## ${extra.title}\n\nTheir JSON is in [${extra.name}](${extra.name}): ${extra.entries.map(entry => entry.type).join(', ')}`
			),
		].join('\n\n') + '\n');
		for (const extra of extras) {
			files.set(extra.name, [`# ${extra.title} for board \`${board.id}\``, ...extra.entries.map(describe)].join('\n\n') + '\n');
		}
	}
	for (const [name, contents] of files) {
		const size = Buffer.byteLength(contents);
		if (size > MAX_SHEET_BYTES) throw new Error(`${name} is ${size} bytes; keep each block sheet within ${MAX_SHEET_BYTES}`);
	}
	return files;
}

function main() {
	const files = buildBoardSheets();
	const existing = fs.existsSync(OUTPUT_ROOT) ? fs.readdirSync(OUTPUT_ROOT) : [];
	const obsolete = existing.filter(name => !files.has(name));
	if (process.argv.includes('--check')) {
		const stale = [...files].filter(([name, contents]) =>
			!existing.includes(name) || fs.readFileSync(path.join(OUTPUT_ROOT, name), 'utf8') !== contents
		);
		for (const name of [...stale.map(([staleName]) => staleName), ...obsolete]) console.error(`Generated Skill block sheet is stale: ${name}`);
		if (stale.length || obsolete.length) process.exitCode = 1;
		else console.log(`Skill block sheets are current (${files.size} files).`);
		return;
	}
	fs.mkdirSync(OUTPUT_ROOT, { recursive: true });
	for (const [name, contents] of files) fs.writeFileSync(path.join(OUTPUT_ROOT, name), contents);
	for (const name of obsolete) fs.unlinkSync(path.join(OUTPUT_ROOT, name));
	console.log(`Generated ${files.size} Skill block sheets.`);
}

if (require.main === module) main();

module.exports = { MAX_SHEET_BYTES, buildBoardSheets };
