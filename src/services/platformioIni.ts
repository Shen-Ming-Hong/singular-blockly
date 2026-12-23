/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Edits platformio.ini without losing what the user wrote (spec 089).
 *
 * The extension records the values it wrote in one comment inside the environment. Only recorded
 * values are changed or removed later; everything else belongs to the user. Files are edited line
 * by line, so comments and layout stay as they are.
 */

const RECORD_PREFIX = '; Managed by Singular Blockly (your own settings are kept): ';
const KEPT_LINE = /^; Singular Blockly kept for ([\w-]+): (.*)$/;

const BOARD_KEYS = ['platform', 'board', 'framework'] as const;
type BoardKey = (typeof BOARD_KEYS)[number];
type ListKey = 'lib_deps' | 'build_flags';

/** What the extension wrote last time. A missing key means "not recorded yet". */
interface ManagedRecord {
	platform?: string;
	board?: string;
	framework?: string;
	lib_deps?: string[];
	build_flags?: string[];
	lib_ldf_mode?: string | null;
}

export interface ManagedSettings {
	libDeps: readonly string[];
	buildFlags: readonly string[];
	libLdfMode: string | null;
}

/**
 * Every fixed value written by versions up to 0.106.0, which kept no record. Used only for files
 * without a record; newer values never need to be added here.
 */
const VALUES_BEFORE_RECORDS = {
	platform: ['atmelavr', 'espressif32', 'platformio/atmelavr@5.3.0', 'platformio/espressif32@7.0.1'],
	board: ['uno', 'nanoatmega328', 'nanoatmega328new', 'megaatmega2560', 'esp32dev', 'lolin_c3_mini'],
	framework: ['arduino'],
	lib_deps: [
		'Dlloydev/QuickPID@^3.1.9',
		'arduino-libraries/Servo@^1.2.2',
		'https://github.com/HuskyLens/HUSKYLENSArduino/archive/refs/heads/master.zip',
		'knolleary/PubSubClient@^2.8',
		'madhephaestus/ESP32Encoder@^0.11.7',
		'madhephaestus/ESP32Servo@^3.0.6',
		'paulstoffregen/Encoder@^1.4.4',
		'pixetto/Pixetto@^1.6.6',
	],
	build_flags: ['-I"$PROJECT_PACKAGES_DIR/framework-arduino-avr/libraries/SoftwareSerial/src"'],
	lib_ldf_mode: ['deep+'],
};

/** Settings that only make sense on the chip they were written for. */
const CHIP_SPECIFIC_KEY = /^(board_|debug_|platform_packages$|monitor_filters$|upload_(speed|protocol|flags|command|resetmethod)$)/;

interface Section {
	name: string;
	/** Index of the `[name]` line. */
	start: number;
	/** Index after the last line of the section. */
	end: number;
}

interface Option {
	key: string;
	/** Text after `=` on the first line, without an inline comment. */
	inline: string;
	start: number;
	/** Index after the last continuation line. */
	end: number;
}

interface IniFile {
	lines: string[];
	eol: string;
}

function parse(content: string): IniFile {
	return { lines: content.split(/\r?\n/), eol: content.includes('\r\n') ? '\r\n' : '\n' };
}

function serialize(file: IniFile): string {
	return file.lines.join(file.eol);
}

function isComment(line: string): boolean {
	return /^\s*[;#]/.test(line);
}

function stripInlineComment(value: string): string {
	return value.replace(/(^|\s)[;#].*$/, '').trim();
}

function findSections(lines: readonly string[]): Section[] {
	const sections: Section[] = [];
	lines.forEach((line, index) => {
		const header = line.match(/^\[([^\]]+)\]/);
		if (!header) {return;}
		if (sections.length > 0) {sections[sections.length - 1].end = index;}
		sections.push({ name: header[1].trim(), start: index, end: lines.length });
	});
	return sections;
}

function findOptions(lines: readonly string[], section: Section): Option[] {
	const options: Option[] = [];
	for (let index = section.start + 1; index < section.end; index++) {
		const line = lines[index];
		if (!line.trim() || isComment(line)) {continue;}
		if (/^\s/.test(line)) {
			// Indented text continues the option above it, across blank lines and comments.
			if (options.length > 0) {options[options.length - 1].end = index + 1;}
			continue;
		}
		const match = line.match(/^([^=:]+?)\s*[=:](.*)$/);
		if (match) {options.push({ key: match[1].trim(), inline: stripInlineComment(match[2]), start: index, end: index + 1 });}
	}
	return options;
}

function findOption(lines: readonly string[], section: Section, key: string): Option | undefined {
	return findOptions(lines, section).find(option => option.key === key);
}

/** Where a new option goes: after the last option, so comments above the next section stay with it. */
function insertionPoint(lines: readonly string[], section: Section): number {
	return findOptions(lines, section).at(-1)?.end ?? section.start + 1;
}

function sectionNamed(lines: readonly string[], name: string): Section | undefined {
	return findSections(lines).find(section => section.name === name);
}

// ----- Record -----

function readRecord(lines: readonly string[], section: Section): ManagedRecord | null {
	for (let index = section.start + 1; index < section.end; index++) {
		if (!lines[index].startsWith(RECORD_PREFIX)) {continue;}
		try {
			const value: unknown = JSON.parse(lines[index].slice(RECORD_PREFIX.length));
			return value && typeof value === 'object' ? sanitizeRecord(value as Record<string, unknown>) : null;
		} catch {
			return null;
		}
	}
	return null;
}

/** The comment can be edited by hand, so take only values of the expected type. */
function sanitizeRecord(value: Record<string, unknown>): ManagedRecord {
	const record: ManagedRecord = {};
	for (const key of BOARD_KEYS) {
		const text = value[key];
		if (typeof text === 'string') {record[key] = text;}
	}
	for (const key of ['lib_deps', 'build_flags'] as const) {
		const list = value[key];
		if (Array.isArray(list)) {record[key] = list.filter((item): item is string => typeof item === 'string');}
	}
	if (value.lib_ldf_mode === null || typeof value.lib_ldf_mode === 'string') {record.lib_ldf_mode = value.lib_ldf_mode;}
	return record;
}

function writeRecord(lines: string[], section: Section, record: ManagedRecord): void {
	const text = RECORD_PREFIX + JSON.stringify(sanitizeRecord({ ...record }));
	for (let index = section.start + 1; index < section.end; index++) {
		if (lines[index].startsWith(RECORD_PREFIX)) {
			lines[index] = text;
			return;
		}
	}
	lines.splice(section.start + 1, 0, text);
}

// ----- Environment -----

/** The environment this extension manages: among the default ones (else all), the recorded one or the first. */
function managedEnvironment(lines: readonly string[]): Section | undefined {
	const all = findSections(lines).filter(section => section.name.startsWith('env:'));
	const defaults = defaultEnvironments(lines);
	const selected = all.filter(section => defaults.includes(section.name.slice('env:'.length)));
	const candidates = selected.length > 0 ? selected : all;
	return candidates.find(section => readRecord(lines, section) !== null) ?? candidates[0];
}

function defaultEnvironments(lines: readonly string[]): string[] {
	const platformio = sectionNamed(lines, 'platformio');
	const option = platformio && findOption(lines, platformio, 'default_envs');
	if (!option) {return [];}
	return lines
		.slice(option.start, option.end)
		.map((line, index) => (index === 0 ? option.inline : isComment(line) ? '' : stripInlineComment(line)))
		.join(' ')
		.split(/[\s,]+/)
		.filter(Boolean);
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renameEnvironment(lines: string[], from: string, to: string): void {
	const environment = sectionNamed(lines, `env:${from}`);
	if (environment) {lines[environment.start] = lines[environment.start].replace(/^\[[^\]]+\]/, `[env:${to}]`);}
	const platformio = sectionNamed(lines, 'platformio');
	const defaults = platformio && findOption(lines, platformio, 'default_envs');
	const name = new RegExp(`(^|[\\s,=])${escapeRegExp(from)}(?=$|[\\s,;#])`, 'g');
	for (let index = defaults?.start ?? 0; index < (defaults?.end ?? 0); index++) {
		if (!isComment(lines[index])) {lines[index] = lines[index].replace(name, (_match, before: string) => before + to);}
	}
	// Other sections may read this environment's values, e.g. ${env:esp32.build_flags}.
	for (let index = 0; index < lines.length; index++) {
		if (!isComment(lines[index])) {lines[index] = lines[index].split(`\${env:${from}.`).join(`\${env:${to}.`);}
	}
}

// ----- Board settings -----

function chipFamily(platform: string): string {
	return platform.match(/espressif32|atmelavr/i)?.[0].toLowerCase() ?? 'other';
}

/** Replace the value of a one-line option and keep an inline comment, or add the option. */
function setValue(lines: string[], environmentName: string, key: string, value: string): void {
	const section = sectionNamed(lines, environmentName);
	if (!section) {return;}
	const option = findOption(lines, section, key);
	if (!option) {
		lines.splice(insertionPoint(lines, section), 0, `${key} = ${value}`);
		return;
	}
	const comment = lines[option.start].slice(lines[option.start].search(/[=:]/) + 1).match(/\s+[;#].*$/)?.[0] ?? '';
	lines.splice(option.start, option.end - option.start, `${key} = ${value}${comment}`);
}

function keepAsComments(lines: string[], option: Option, family: string): void {
	for (let index = option.start; index < option.end; index++) {
		lines[index] = `; Singular Blockly kept for ${family}: ${lines[index]}`;
	}
}

function restoreKept(lines: string[], environmentName: string, family: string): void {
	const keptText = (line: string) => {
		const kept = line.match(KEPT_LINE);
		return kept?.[1] === family ? kept[2] : undefined;
	};
	let section = sectionNamed(lines, environmentName);
	if (!section) {return;}
	const keys = lines.slice(section.start, section.end).map(line => keptText(line)?.match(/^([^\s=:]+)\s*[=:]/)?.[1]);
	// PlatformIO rejects a key that appears twice, so a restored value replaces the current one.
	for (const option of findOptions(lines, section).reverse()) {
		if (keys.includes(option.key)) {lines.splice(option.start, option.end - option.start);}
	}
	section = sectionNamed(lines, environmentName);
	for (let index = section?.start ?? 0; index < (section?.end ?? 0); index++) {
		lines[index] = keptText(lines[index]) ?? lines[index];
	}
}

/** Build only `name` by default, for projects that keep one environment per board. */
function selectEnvironment(lines: string[], name: string): void {
	if (sectionNamed(lines, 'platformio')) {
		setValue(lines, 'platformio', 'default_envs', name);
	} else {
		const first = findSections(lines)[0].start;
		lines.splice(first, 0, '[platformio]', `default_envs = ${name}`, '');
	}
}

/**
 * Make the file target the board in `boardConfig` (a section with platform, board and framework).
 * `boardChanged` is false when the file was already for this board, as when the editor reopens.
 */
export function applyBoardConfig(content: string, boardConfig: string): { content: string; boardChanged: boolean } {
	const target = parse(boardConfig);
	const targetSection = findSections(target.lines)[0];
	if (!targetSection?.name.startsWith('env:')) {return { content, boardChanged: false };}
	const desired: Partial<Record<BoardKey, string>> = {};
	for (const key of BOARD_KEYS) {desired[key] = findOption(target.lines, targetSection, key)?.inline;}

	const file = parse(content);
	const { lines } = file;
	let environment = managedEnvironment(lines);
	if (!environment) {
		const separator = content.trim() ? file.eol.repeat(2) : '';
		return { content: `${content.trimEnd()}${separator}${boardConfig.trim().split(/\r?\n/).join(file.eol)}${file.eol}`, boardChanged: true };
	}

	let switched = false;
	const existingTarget = sectionNamed(lines, targetSection.name);
	if (existingTarget && existingTarget.name !== environment.name && findOption(lines, environment, 'board')?.inline !== desired.board) {
		// The project already has an environment for this board: use it instead of renaming another one.
		selectEnvironment(lines, targetSection.name.slice('env:'.length));
		environment = sectionNamed(lines, targetSection.name) ?? existingTarget;
		switched = true;
	}
	const active = environment;
	const record = readRecord(lines, active);
	const current = (key: BoardKey) => findOption(lines, active, key)?.inline;
	const isOurs = (key: BoardKey, value: string) =>
		record?.[key] !== undefined ? record[key] === value : VALUES_BEFORE_RECORDS[key].includes(value);
	const targetName = targetSection.name.slice('env:'.length);
	const currentName = active.name.slice('env:'.length);

	if (currentName === targetName || current('board') === desired.board) {
		// Same board: only move values the extension wrote to the version it uses now.
		let updated = switched;
		for (const key of BOARD_KEYS) {
			const value = current(key);
			const wanted = desired[key];
			if (value === undefined || wanted === undefined || value === wanted || !isOurs(key, value)) {continue;}
			setValue(lines, active.name, key, wanted);
			if (record) {record[key] = wanted;}
			updated = true;
		}
		if (updated && record) {writeRecord(lines, active, record);}
		return { content: updated ? serialize(file) : content, boardChanged: switched };
	}

	const oldFamily = chipFamily(current('platform') ?? '');
	const newFamily = chipFamily(desired.platform ?? '');
	const sameFamily = oldFamily === newFamily;
	const userOwned = (key: BoardKey) => {
		const value = current(key);
		return key !== 'board' && value !== undefined && !isOurs(key, value);
	};
	const kept = new Set<BoardKey>(BOARD_KEYS.filter(userOwned));
	if (!sameFamily) {
		for (const option of findOptions(lines, active)) {
			if (CHIP_SPECIFIC_KEY.test(option.key) || kept.has(option.key as BoardKey)) {keepAsComments(lines, option, oldFamily);}
		}
		restoreKept(lines, active.name, newFamily);
		kept.clear();
	}
	renameEnvironment(lines, currentName, targetName);
	const newName = `env:${targetName}`;
	const next: ManagedRecord = { ...record };
	for (const key of BOARD_KEYS) {
		const wanted = desired[key];
		if (wanted === undefined) {continue;}
		next[key] = wanted;
		const section = sectionNamed(lines, newName);
		// A value left here after the steps above is either the extension's own or one just restored for this chip.
		const value = section && findOption(lines, section, key)?.inline;
		const restored = !sameFamily && key !== 'board' && value !== undefined && !isOurs(key, value);
		if (!kept.has(key) && !restored) {setValue(lines, newName, key, wanted);}
	}
	const renamed = sectionNamed(lines, newName);
	if (renamed) {writeRecord(lines, renamed, next);}
	return { content: serialize(file), boardChanged: true };
}

// ----- lib_deps, build_flags, lib_ldf_mode -----

/** Library name without version, source or punctuation; `owner` is empty when not given. */
function libraryIdentity(spec: string): { owner: string; name: string } {
	const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
	const github = spec.match(/github\.com[/:]([^/\s]+)\/([^/\s#@]+)/i);
	if (github) {return { owner: plain(github[1]), name: plain(github[2].replace(/\.git$/i, '')) };}
	if (/:\/\//.test(spec)) {return { owner: '', name: spec };}
	const parts = spec.split(/[@=]/)[0].split('/');
	return { owner: parts.length > 1 ? plain(parts[0]) : '', name: plain(parts[parts.length - 1]) };
}

function isSameLibrary(a: string, b: string): boolean {
	const left = libraryIdentity(a);
	const right = libraryIdentity(b);
	return left.name === right.name && (!left.owner || !right.owner || left.owner === right.owner);
}

/** Split `a, b`, keeping version ranges such as `lib@>=1.0, <2.0` in one piece. */
function splitInlineLibraries(value: string): string[] {
	return value.split(/,\s+(?![<>=^~!\s])/).map(item => item.trim()).filter(Boolean);
}

interface ListPlan {
	entries: string[];
	/** Entries the extension owns after this update. */
	managed: string[];
}

function planList(key: ListKey, existing: readonly string[], desired: readonly string[], recorded: readonly string[] | undefined): ListPlan {
	const matches = key === 'lib_deps' ? isSameLibrary : (a: string, b: string) => a === b;
	const isManaged = (entry: string) =>
		recorded ? recorded.includes(entry) : VALUES_BEFORE_RECORDS[key].includes(entry) || desired.includes(entry);
	const own = existing.filter(entry => !isManaged(entry));
	// The user's version or source of a library wins; adding ours too would install it twice.
	const managed = [...new Set(desired)].filter(wanted => !own.some(entry => matches(entry, wanted)));
	const kept = existing.filter((entry, index) => existing.indexOf(entry) === index && (own.includes(entry) || managed.includes(entry)));
	return { entries: [...kept, ...managed.filter(entry => !kept.includes(entry))], managed };
}

/** Values shared through `[env]` or `extends` are hidden by a key in the environment, so refer to them first. */
function inheritedReference(lines: readonly string[], environment: Section, key: string): string | null {
	const parents = (findOption(lines, environment, 'extends')?.inline ?? '').split(',').map(name => name.trim()).filter(Boolean);
	const parent = [...parents, 'env'].find(name => {
		const section = sectionNamed(lines, name);
		return section !== undefined && findOption(lines, section, key) !== undefined;
	});
	return parent ? `\${${parent}.${key}}` : null;
}

function syncList(lines: string[], environmentName: string, key: ListKey, desired: readonly string[], recorded: readonly string[] | undefined): string[] {
	const section = sectionNamed(lines, environmentName);
	if (!section) {return [];}
	const option = findOption(lines, section, key);
	const split = (value: string) => (key === 'lib_deps' ? splitInlineLibraries(value) : [value].filter(Boolean));

	if (!option) {
		if (desired.length === 0) {return [];}
		const inherited = inheritedReference(lines, section, key);
		const entries = inherited ? [inherited, ...desired] : [...desired];
		const text = key === 'lib_deps' && !inherited && !entries.some(entry => entry.includes(', '))
			? [`${key} = ${entries.join(', ')}`]
			: [`${key} =`, ...entries.map(entry => `    ${entry}`)];
		lines.splice(insertionPoint(lines, section), 0, ...text);
		return [...desired];
	}

	const continuation: Array<{ index: number; entry: string }> = [];
	for (let index = option.start + 1; index < option.end; index++) {
		const entry = isComment(lines[index]) ? '' : stripInlineComment(lines[index]);
		if (entry) {continuation.push({ index, entry });}
	}
	const inlineEntries = split(option.inline);
	const existing = [...inlineEntries, ...continuation.map(item => item.entry)];
	const plan = planList(key, existing, desired, recorded);
	// Up to 0.106.0 the first line became `a, b` above the old lines, which PlatformIO reads as one library.
	const broken = continuation.length > 0 && inlineEntries.length > 1;
	const unchanged = plan.entries.length === existing.length && plan.entries.every((entry, index) => entry === existing[index]);
	if (unchanged && !broken) {return plan.managed;}

	const header = lines[option.start];
	const name = header.slice(0, header.search(/[=:]/) + 1);
	const comment = header.slice(name.length).match(/(^|\s)[;#].*$/)?.[0].trim();
	const hasComments = lines.slice(option.start + 1, option.end).some(isComment);
	if (plan.entries.length === 0 && !hasComments && !comment) {
		lines.splice(option.start, option.end - option.start);
		return plan.managed;
	}
	if (key === 'lib_deps' && continuation.length === 0 && !hasComments && !plan.entries.some(entry => entry.includes(', '))) {
		lines[option.start] = `${name} ${plan.entries.join(', ')}${comment ? ` ${comment}` : ''}`;
		return plan.managed;
	}

	const indent = lines[continuation[0]?.index]?.match(/^\s+/)?.[0] ?? '    ';
	const remaining = new Set(plan.entries);
	const body: string[] = [];
	const keepInline = inlineEntries.filter(entry => remaining.delete(entry));
	body.push(...keepInline.map(entry => indent + entry));
	for (let index = option.start + 1; index < option.end; index++) {
		const item = continuation.find(candidate => candidate.index === index);
		if (!item || remaining.delete(item.entry)) {body.push(lines[index]);}
	}
	body.push(...[...remaining].map(entry => indent + entry));
	lines.splice(option.start, option.end - option.start, `${name}${comment ? ` ${comment}` : ''}`, ...body);
	return plan.managed;
}

function syncLdfMode(lines: string[], environmentName: string, desired: string | null, record: ManagedRecord): string | null {
	const section = sectionNamed(lines, environmentName);
	if (!section) {return null;}
	const option = findOption(lines, section, 'lib_ldf_mode');
	if (option?.inline) {
		const ours = record.lib_ldf_mode !== undefined
			? record.lib_ldf_mode === option.inline
			: option.inline === desired || VALUES_BEFORE_RECORDS.lib_ldf_mode.includes(option.inline);
		if (!ours) {return null;}
	}
	if (desired) {
		if (option?.inline !== desired) {setValue(lines, environmentName, 'lib_ldf_mode', desired);}
	} else if (option) {
		lines.splice(option.start, option.end - option.start);
	}
	return desired;
}

/** Write the libraries and build options the blocks need; settings added by the user stay. */
export function syncManagedSettings(content: string, settings: ManagedSettings): string {
	const file = parse(content);
	const { lines } = file;
	const environment = managedEnvironment(lines);
	if (!environment) {return content;}
	const previous = readRecord(lines, environment);
	const record: ManagedRecord = { ...previous };
	record.lib_deps = syncList(lines, environment.name, 'lib_deps', settings.libDeps, previous?.lib_deps);
	record.build_flags = syncList(lines, environment.name, 'build_flags', settings.buildFlags, previous?.build_flags);
	record.lib_ldf_mode = syncLdfMode(lines, environment.name, settings.libLdfMode, record);

	// A file from before the record stays byte-identical until a setting really changes.
	if (!previous && serialize(file) === content) {return content;}

	const nothingManaged = record.lib_deps.length === 0 && record.build_flags.length === 0 && record.lib_ldf_mode === null;
	const section = sectionNamed(lines, environment.name);
	// A file that has never held managed settings needs no record.
	if (section && (previous || !nothingManaged)) {writeRecord(lines, section, record);}
	return serialize(file);
}
