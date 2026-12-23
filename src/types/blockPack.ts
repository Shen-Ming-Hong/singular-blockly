/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/** 第一版只支援的板子；日後擴充時加入其他板子 ID */
export const BLOCK_PACK_BOARDS = ['esp32'] as const;
export type BlockPackBoard = (typeof BLOCK_PACK_BOARDS)[number];

export const BLOCK_PACK_LOCALES = [
	'bg',
	'cs',
	'de',
	'en',
	'es',
	'fr',
	'hu',
	'it',
	'ja',
	'ko',
	'pl',
	'pt-br',
	'ru',
	'tr',
	'zh-hant',
] as const;

/** 字串，或以語系為鍵的對照表 */
export type LocalizedText = string | Record<string, string>;

export type PackInputKind = 'value' | 'number' | 'text' | 'dropdown' | 'pin' | 'statement';

export interface PackInput {
	name: string;
	kind: PackInputKind;
	check?: 'Number' | 'Boolean' | 'String';
	default?: string | number;
	min?: number;
	max?: number;
	precision?: number;
	options?: Array<[LocalizedText, string]>;
	mode?: 'digital' | 'analog';
	direction?: 'input' | 'output';
	exclusive?: boolean;
}

export interface PackBlock {
	name: string;
	shape: 'statement' | 'value';
	output?: 'Number' | 'Boolean' | 'String';
	label: LocalizedText;
	tooltip?: LocalizedText;
	inputs?: PackInput[];
	/** formatVersion 2：這個積木使用的零件 id（088） */
	components?: string[];
}

/** formatVersion 2：積木以函式描述，回傳型別與參數由積木形狀與輸入推得（088） */
export interface PackFunction {
	name: string;
	body: string;
	/** 輸入名稱 → C++ 參數名稱；省略時由輸入名稱轉成 camelCase */
	params?: Record<string, string>;
}

export interface PackTarget {
	includes?: string[];
	libDeps?: string[];
	globals?: string;
	setup?: string;
	/** v1 必填；v2 只放沒有改成函式的積木模板 */
	blocks?: Record<string, string>;
	/** formatVersion 2 */
	helpers?: string;
	functions?: Record<string, PackFunction>;
}

/** 零件的設定項目：腳位、數字或下拉選單，在「設定〈零件〉」積木上設定（088） */
export type ComponentSetting = PackInput & { kind: 'pin' | 'number' | 'dropdown'; default?: string | number; label?: LocalizedText };

export interface ComponentTarget {
	includes?: string[];
	libDeps?: string[];
	declarations?: string;
	helpers?: string;
	setup?: string;
}

/** 零件：一個硬體模組的共用程式，標頭檔、函式庫、宣告、共用小函式與 setup 只寫一次（088） */
export interface BlockPackComponent {
	id: string;
	name: LocalizedText;
	instanceName?: string;
	settings?: ComponentSetting[];
	targets: Partial<Record<BlockPackBoard, ComponentTarget>>;
}

/** 圖形化積木設計器（073）保存的設計資訊，重新開啟設計器時用來還原 */
export interface BlockPackDesign {
	formatVersion: 1;
	globals?: string;
	blocks: Array<{ name: string; state: Record<string, unknown>; body: string | null }>;
}

export interface BlockPack {
	formatVersion: 1 | 2;
	id: string;
	version: string;
	author?: string;
	defaultLocale: string;
	/** 色相 0–360，或設計器使用的 #rrggbb */
	category: { name: LocalizedText; colour: number | string };
	blocks: PackBlock[];
	targets: Partial<Record<BlockPackBoard, PackTarget>>;
	designer?: BlockPackDesign;
	/** formatVersion 2 */
	components?: BlockPackComponent[];
}

/** 存進專案工作區的積木包，多了匯入資訊 */
export interface InstalledBlockPack extends BlockPack {
	importedAt?: string;
	sourceName?: string;
}

export interface BlockPackSnapshot {
	formatVersion: 1;
	packs: InstalledBlockPack[];
}

export type BlockPackErrorCode =
	| 'INVALID_JSON'
	| 'UNSUPPORTED_FORMAT_VERSION'
	| 'MISSING_FIELD'
	| 'INVALID_VALUE'
	| 'UNKNOWN_FIELD'
	| 'UNSUPPORTED_BOARD'
	| 'DUPLICATE_NAME'
	| 'LABEL_INPUT_MISMATCH'
	| 'MISSING_TEMPLATE'
	| 'UNKNOWN_TEMPLATE_INPUT'
	| 'INVALID_LIB_DEP'
	| 'UNKNOWN_COMPONENT'
	| 'INVALID_FUNCTION'
	| 'UNTRUSTED_WORKSPACE';

export interface BlockPackError {
	code: BlockPackErrorCode;
	path: string;
}

export type BlockPackValidationResult = { ok: true; pack: BlockPack } | { ok: false; errors: BlockPackError[] };
