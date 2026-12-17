/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Block fragment format v1 (spec 085, contracts/fragment-format-v1.md). The fragment comes from any
 * website, file or clipboard, so everything here treats it as untrusted: unknown fields are rejected
 * instead of ignored, sizes are capped before deep work, and the returned copy carries no ids,
 * positions, `data` or lock flags. Block types against the board contract and the real Blockly
 * round-trip are checked again in the WebView.
 */

export const FRAGMENT_FORMAT = 'singular-blockly-fragment';
export const SUPPORTED_FRAGMENT_VERSION = 1;
export const MAX_FRAGMENT_BYTES = 256 * 1024;
export const MAX_FRAGMENT_BLOCKS = 5000;
export const MAX_FRAGMENT_DEPTH = 200;
export const MAX_FRAGMENT_TEXT_LENGTH = 2000;
export const MAX_FRAGMENT_DEFINITIONS = 50;
export const MAX_FRAGMENT_VARIABLES = 100;
export const DEFAULT_MAIN_FUNCTION_NAME = '執行動作';

export const SOURCE_KEY_PATTERN = /^[a-z0-9][a-z0-9:._-]{0,63}$/;
export const ITEM_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const BLOCK_TYPE_PATTERN = /^[A-Za-z0-9_]{1,100}$/;
const VERSION_PATTERN = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;
const FORBIDDEN_TYPES = new Set(['micropython_main', 'arduino_setup_loop', 'txt_setup']);
/** Properties the extension always resets; a fragment may include them but they are dropped. */
const RESET_BLOCK_PROPERTIES = ['id', 'x', 'y', 'collapsed', 'deletable', 'movable', 'editable', 'data'];

export type FragmentErrorCode =
	| 'FRAGMENT_NO_PROJECT'
	| 'FRAGMENT_UNTRUSTED_WORKSPACE'
	| 'FRAGMENT_BAD_LINK'
	| 'FRAGMENT_FETCH_FAILED'
	| 'FRAGMENT_TOO_LARGE'
	| 'FRAGMENT_INVALID_FORMAT'
	| 'FRAGMENT_UNSUPPORTED_VERSION'
	| 'FRAGMENT_EXTENSION_TOO_OLD'
	| 'FRAGMENT_BOARD_MISMATCH'
	| 'FRAGMENT_UNKNOWN_BLOCK'
	| 'FRAGMENT_LIMIT_EXCEEDED';

export class FragmentError extends Error {
	constructor(readonly code: FragmentErrorCode, readonly detail?: string) {
		super(detail ? `${code}: ${detail}` : code);
		this.name = 'FragmentError';
	}
}

export type BlockState = Record<string, unknown> & { type: string };

export interface FragmentVariable {
	name: string;
	type: string;
}

export interface FragmentDefinition {
	key: string;
	block: BlockState;
}

export interface FragmentMain {
	key: string;
	functionName: string;
	blocks: BlockState;
}

export interface BlockFragment {
	format: typeof FRAGMENT_FORMAT;
	formatVersion: number;
	minExtensionVersion?: string;
	board: string;
	source: { title: string; key: string };
	variables: FragmentVariable[];
	definitions: FragmentDefinition[];
	main?: FragmentMain;
}

export interface FragmentParseContext {
	/** The running extension version, `x.y.z`. */
	extensionVersion: string;
	/** Board ids from the block contract. */
	boards: readonly string[];
	/**
	 * Skips the `minExtensionVersion` check. Only for an extension development host, whose
	 * version is still the last released one while it already carries the next release's code.
	 */
	skipMinExtensionVersion?: boolean;
}

/** Blockly variable ids are 20 characters; site-made ids are readable slugs. */
const MAX_VARIABLE_ID_LENGTH = 100;
const TOP_LEVEL_KEYS = new Set(['format', 'formatVersion', 'minExtensionVersion', 'board', 'source', 'variables', 'definitions', 'main']);

function invalid(detail: string): never {
	throw new FragmentError('FRAGMENT_INVALID_FORMAT', detail);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], where: string): void {
	for (const key of Object.keys(value)) {
		if (!allowed.includes(key)) {invalid(`${where}.${key.slice(0, 40)}`);}
	}
}

/** Counts user-visible characters so a 40-character Chinese title is 40, not 120 bytes. */
function charLength(value: string): number {
	return Array.from(value).length;
}

function shortText(value: unknown, where: string, max = 40): string {
	if (typeof value !== 'string' || value.trim().length === 0 || charLength(value) > max) {
		invalid(where);
	}
	return value;
}

export function compareVersions(a: string, b: string): number {
	const pa = VERSION_PATTERN.exec(a);
	const pb = VERSION_PATTERN.exec(b);
	if (!pa || !pb) {
		return 0;
	}
	for (let i = 1; i <= 3; i++) {
		const diff = Number(pa[i]) - Number(pb[i]);
		if (diff !== 0) {
			return diff;
		}
	}
	return 0;
}

interface WalkStats {
	blocks: number;
}

/**
 * Walks one block tree iteratively (long `next` chains must not blow the stack), checks types,
 * limits and shape, and returns a copy without reset properties.
 */
function sanitizeBlockTree(
	root: unknown,
	where: string,
	stats: WalkStats,
	variablesById: ReadonlyMap<string, FragmentVariable> = new Map(),
): BlockState {
	type Frame = { source: unknown; depth: number; assign: (value: BlockState) => void };
	let result: BlockState | undefined;
	const stack: Frame[] = [{ source: root, depth: 1, assign: value => { result = value; } }];
	while (stack.length > 0) {
		const frame = stack.pop()!;
		const state = frame.source;
		if (!isPlainObject(state)) {invalid(`${where}: block`);}
		if (frame.depth > MAX_FRAGMENT_DEPTH) {
			throw new FragmentError('FRAGMENT_LIMIT_EXCEEDED', 'depth');
		}
		stats.blocks += 1;
		if (stats.blocks > MAX_FRAGMENT_BLOCKS) {
			throw new FragmentError('FRAGMENT_LIMIT_EXCEEDED', 'blocks');
		}
		const type = state.type;
		if (typeof type !== 'string' || !BLOCK_TYPE_PATTERN.test(type)) {invalid(`${where}: block type`);}
		if (FORBIDDEN_TYPES.has(type) || type.startsWith('pack_')) {
			throw new FragmentError('FRAGMENT_INVALID_FORMAT', `forbidden block ${type}`);
		}
		const copy: BlockState = { type };
		for (const [key, value] of Object.entries(state)) {
			if (key === 'type' || RESET_BLOCK_PROPERTIES.includes(key)) {
				continue;
			}
			switch (key) {
				case 'fields': {
					if (!isPlainObject(value)) {invalid(`${where}: fields`);}
					const fields: Record<string, unknown> = {};
					for (const [name, fieldValue] of Object.entries(value)) {
						if (typeof fieldValue === 'string' && charLength(fieldValue) > MAX_FRAGMENT_TEXT_LENGTH) {
							throw new FragmentError('FRAGMENT_LIMIT_EXCEEDED', 'text');
						}
						if (isPlainObject(fieldValue)) {
							// Variable fields are matched by name and type. An id is only used to look up a
							// variable declared in `variables[]` (Blockly saves fields as `{ id }`), then dropped.
							const variable: Record<string, unknown> = {};
							const declared = typeof fieldValue.id === 'string' ? variablesById.get(fieldValue.id) : undefined;
							if (typeof fieldValue.name === 'string') {
								variable.name = shortText(fieldValue.name, `${where}: variable`);
							} else if (declared) {
								variable.name = declared.name;
							}
							if (typeof fieldValue.type === 'string') {
								variable.type = fieldValue.type;
							} else if (declared) {
								variable.type = declared.type;
							}
							if (variable.name === undefined) {invalid(`${where}: variable`);}
							fields[name] = variable;
						} else if (['string', 'number', 'boolean'].includes(typeof fieldValue)) {
							fields[name] = fieldValue;
						} else {
							invalid(`${where}: field ${name.slice(0, 40)}`);
						}
					}
					copy.fields = fields;
					break;
				}
				case 'extraState':
					if (typeof value === 'string') {
						if (value.length > MAX_FRAGMENT_TEXT_LENGTH * 4) {
							throw new FragmentError('FRAGMENT_LIMIT_EXCEEDED', 'text');
						}
						copy.extraState = value;
					} else if (isPlainObject(value)) {
						copy.extraState = JSON.parse(JSON.stringify(value));
					} else {
						invalid(`${where}: extraState`);
					}
					break;
				case 'inline':
				case 'enabled':
					if (typeof value !== 'boolean') {invalid(`${where}: ${key}`);}
					copy[key] = value;
					break;
				case 'inputs': {
					if (!isPlainObject(value)) {invalid(`${where}: inputs`);}
					const inputs: Record<string, Record<string, unknown>> = {};
					for (const [name, input] of Object.entries(value)) {
						if (!isPlainObject(input)) {invalid(`${where}: input ${name.slice(0, 40)}`);}
						onlyKeys(input, ['block', 'shadow'], `${where}.inputs`);
						const target: Record<string, unknown> = {};
						inputs[name] = target;
						for (const slot of ['block', 'shadow'] as const) {
							if (input[slot] !== undefined) {
								stack.push({ source: input[slot], depth: frame.depth + 1, assign: child => { target[slot] = child; } });
							}
						}
					}
					copy.inputs = inputs;
					break;
				}
				case 'next': {
					if (!isPlainObject(value)) {invalid(`${where}: next`);}
					onlyKeys(value, ['block'], `${where}.next`);
					const next: Record<string, unknown> = {};
					copy.next = next;
					if (value.block !== undefined) {
						stack.push({ source: value.block, depth: frame.depth, assign: child => { next.block = child; } });
					}
					break;
				}
				default:
					invalid(`${where}: ${key.slice(0, 40)}`);
			}
		}
		frame.assign(copy);
	}
	return result!;
}

/** Collects every block type in a sanitized tree (for the WebView contract check and tests). */
export function collectBlockTypes(root: BlockState, into: Set<string> = new Set()): Set<string> {
	const stack: unknown[] = [root];
	while (stack.length > 0) {
		const state = stack.pop();
		if (!isPlainObject(state)) {
			continue;
		}
		if (typeof state.type === 'string') {
			into.add(state.type);
		}
		if (isPlainObject(state.inputs)) {
			for (const input of Object.values(state.inputs)) {
				if (isPlainObject(input)) {
					stack.push(input.block, input.shadow);
				}
			}
		}
		if (isPlainObject(state.next)) {
			stack.push(state.next.block);
		}
	}
	return into;
}

/** Parses and checks a fragment. Throws {@link FragmentError}; returns a sanitized copy. */
export function parseFragmentText(text: string, context: FragmentParseContext): BlockFragment {
	if (Buffer.byteLength(text, 'utf8') > MAX_FRAGMENT_BYTES) {
		throw new FragmentError('FRAGMENT_TOO_LARGE');
	}
	let raw: unknown;
	try {
		raw = JSON.parse(text.replace(/^﻿/, ''));
	} catch {
		invalid('json');
	}
	return validateFragment(raw, context);
}

export function validateFragment(raw: unknown, context: FragmentParseContext): BlockFragment {
	if (!isPlainObject(raw)) {
		invalid('document');
	}
	for (const key of Object.keys(raw)) {
		if (!TOP_LEVEL_KEYS.has(key)) {invalid(`unsupported field ${key.slice(0, 40)}`);}
	}
	if (raw.format !== FRAGMENT_FORMAT) {
		invalid('format');
	}
	const formatVersion = raw.formatVersion;
	if (typeof formatVersion !== 'number' || !Number.isInteger(formatVersion) || formatVersion < 1) {
		invalid('formatVersion');
	}
	if (formatVersion > SUPPORTED_FRAGMENT_VERSION) {
		throw new FragmentError('FRAGMENT_UNSUPPORTED_VERSION', String(formatVersion));
	}

	let minExtensionVersion: string | undefined;
	if (raw.minExtensionVersion !== undefined) {
		if (typeof raw.minExtensionVersion !== 'string' || !VERSION_PATTERN.test(raw.minExtensionVersion)) {
			invalid('minExtensionVersion');
		}
		minExtensionVersion = raw.minExtensionVersion;
		if (!context.skipMinExtensionVersion && VERSION_PATTERN.test(context.extensionVersion) && compareVersions(minExtensionVersion, context.extensionVersion) > 0) {
			throw new FragmentError('FRAGMENT_EXTENSION_TOO_OLD', minExtensionVersion);
		}
	}

	if (typeof raw.board !== 'string' || !context.boards.includes(raw.board)) {
		invalid('board');
	}
	const board = raw.board;

	if (!isPlainObject(raw.source)) {
		invalid('source');
	}
	onlyKeys(raw.source, ['title', 'key'], 'source');
	const title = shortText(raw.source.title, 'source.title');
	if (typeof raw.source.key !== 'string' || !SOURCE_KEY_PATTERN.test(raw.source.key)) {
		invalid('source.key');
	}
	const sourceKey = raw.source.key;

	const variables: FragmentVariable[] = [];
	const variablesById = new Map<string, FragmentVariable>();
	if (raw.variables !== undefined) {
		if (!Array.isArray(raw.variables)) {
			invalid('variables');
		}
		if (raw.variables.length > MAX_FRAGMENT_VARIABLES) {
			throw new FragmentError('FRAGMENT_LIMIT_EXCEEDED', 'variables');
		}
		for (const variable of raw.variables) {
			if (!isPlainObject(variable)) {
				invalid('variables[]');
			}
			// `id` is what Blockly's own serializer writes; it is accepted so block fields can refer
			// to the variable, and never kept: the import matches variables by name and type.
			onlyKeys(variable, ['name', 'type', 'id'], 'variables[]');
			const name = shortText(variable.name, 'variables[].name');
			const type = variable.type ?? '';
			if (typeof type !== 'string' || type.length > 40) {
				invalid('variables[].type');
			}
			if (variable.id !== undefined && (typeof variable.id !== 'string' || variable.id.length === 0 || variable.id.length > MAX_VARIABLE_ID_LENGTH)) {
				invalid('variables[].id');
			}
			const entry = { name, type };
			variables.push(entry);
			if (typeof variable.id === 'string' && !variablesById.has(variable.id)) {
				variablesById.set(variable.id, entry);
			}
		}
	}

	const stats: WalkStats = { blocks: 0 };
	const usedKeys = new Set<string>();
	if (!Array.isArray(raw.definitions) || raw.definitions.length === 0) {
		invalid('definitions');
	}
	if (raw.definitions.length > MAX_FRAGMENT_DEFINITIONS) {
		throw new FragmentError('FRAGMENT_LIMIT_EXCEEDED', 'definitions');
	}
	const definitions: FragmentDefinition[] = raw.definitions.map((definition, index) => {
		if (!isPlainObject(definition)) {invalid(`definitions[${index}]`);}
		onlyKeys(definition, ['key', 'block'], `definitions[${index}]`);
		if (typeof definition.key !== 'string' || !ITEM_KEY_PATTERN.test(definition.key)) {invalid(`definitions[${index}].key`);}
		if (usedKeys.has(definition.key)) {invalid(`definitions[${index}].key duplicate`);}
		usedKeys.add(definition.key);
		const block = sanitizeBlockTree(definition.block, `definitions[${index}]`, stats, variablesById);
		if (block.type !== 'arduino_function') {invalid(`definitions[${index}].block.type`);}
		return { key: definition.key, block };
	});

	let main: FragmentMain | undefined;
	if (raw.main !== undefined) {
		if (!isPlainObject(raw.main)) {
			invalid('main');
		}
		onlyKeys(raw.main, ['key', 'functionName', 'blocks'], 'main');
		if (typeof raw.main.key !== 'string' || !ITEM_KEY_PATTERN.test(raw.main.key)) {
			invalid('main.key');
		}
		if (usedKeys.has(raw.main.key)) {
			invalid('main.key duplicate');
		}
		const functionName = raw.main.functionName === undefined
			? DEFAULT_MAIN_FUNCTION_NAME
			: shortText(raw.main.functionName, 'main.functionName');
		const blocks = sanitizeBlockTree(raw.main.blocks, 'main', stats, variablesById);
		if (blocks.type === 'arduino_function') {
			invalid('main.blocks.type');
		}
		main = { key: raw.main.key, functionName, blocks };
	}

	return {
		format: FRAGMENT_FORMAT,
		formatVersion,
		...(minExtensionVersion ? { minExtensionVersion } : {}),
		board,
		source: { title, key: sourceKey },
		variables,
		definitions,
		...(main ? { main } : {}),
	};
}

/** Counts the blocks in a sanitized fragment (definitions plus main). */
export function countFragmentBlocks(fragment: BlockFragment): number {
	const stats: WalkStats = { blocks: 0 };
	const roots: BlockState[] = [...fragment.definitions.map(definition => definition.block), ...(fragment.main ? [fragment.main.blocks] : [])];
	for (const root of roots) {
		sanitizeBlockTree(root, 'count', stats);
	}
	return stats.blocks;
}
