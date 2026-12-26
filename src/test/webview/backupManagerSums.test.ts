/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

// 備份管理每列的差異數：備份多時一次全部比較要一秒左右。
// 對話框關著時不能比較，打開後分批算，而且數字永遠要和目前的程式一致。

const mediaRoot = path.join(__dirname, '..', '..', '..', 'media');
const source = fs.readFileSync(path.join(mediaRoot, 'js', 'backupManagerV2.js'), 'utf8');
const core = require(path.join(mediaRoot, 'js', 'blockDiffCore.js'));

/** 三個積木的程式；改過的數字越多，差異數越大 */
const program = (...values: number[]) => ({
	blocks: { blocks: values.map((value, i) => ({ id: `b${i}`, type: 'math_number', x: 0, y: i * 50, fields: { NUM: value } })) },
});
/** 每次比較假裝花 5 ms，所以一批（8 ms）最多比較 2 份 */
const DIFF_MS = 5;

function fakeElement(): any {
	const children = new Map<string, any>();
	return {
		style: {},
		dataset: {},
		innerHTML: '',
		textContent: '',
		classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
		setAttribute() {},
		addEventListener() {},
		appendChild() {},
		contains: () => false,
		querySelectorAll: () => [],
		querySelector(selector: string) {
			if (!children.has(selector)) {
				children.set(selector, fakeElement());
			}
			return children.get(selector);
		},
	};
}

/** 只取畫面上看得到的文字：略過給螢幕閱讀器的那段，再取標籤之間的內容 */
function visibleText(row: any): string {
	const visible = row.querySelector('.bm-sum').innerHTML.split(/<span class="bm-sr">[^<]*<\/span>/).join('');
	return [...visible.matchAll(/(?:^|>)([^<]*)/g)].map(match => match[1]).join('');
}

function createHarness(script = source) {
	let now = 0;
	let timers: { id: number; at: number; fn: () => void }[] = [];
	let nextTimer = 1;
	let live: any = program(1, 1, 1);
	const diffs: { name: string; against: unknown }[] = [];
	const posted: any[] = [];
	const listeners: Record<string, ((event: any) => void)[]> = {};
	const workspaceListeners: ((event: any) => void)[] = [];
	const saves = { count: 0 };
	const modal = fakeElement();
	modal.open = false;

	const createRoot = () => {
		const root = fakeElement();
		const list = root.querySelector('#bmList');
		let html = '';
		let rows: any[] = [];
		Object.defineProperty(list, 'innerHTML', {
			get: () => html,
			set: (value: string) => {
				html = value;
				rows = [...value.matchAll(/class="bm-row[^"]*" data-name="([^"]*)"[\s\S]*?class="bm-sum"[^>]*>([\s\S]*?)<\/span>\n/g)].map(match => {
					const cell = { innerHTML: match[2] };
					return { dataset: { name: match[1] }, querySelector: () => cell };
				});
			},
		});
		root.querySelectorAll = (selector: string) => (selector === '.bm-row[data-name]' ? rows : []);
		return root;
	};
	let root: any = null;

	const workspace = { addChangeListener: (fn: (event: any) => void) => workspaceListeners.push(fn) };
	const window: any = {
		blockDiffCore: {
			...core,
			diff: (base: any, against: any) => {
				now += DIFF_MS;
				diffs.push({ name: base.name, against: JSON.stringify(against) });
				return core.diff(base, against);
			},
		},
		blockDiff: {},
		localStorage: { getItem: () => null, setItem() {} },
		getBlocklyWorkspace: () => workspace,
		addEventListener: (type: string, fn: (event: any) => void) => (listeners[type] ||= []).push(fn),
	};
	vm.runInNewContext(script, {
		window,
		document: { activeElement: null, getElementById: (id: string) => (id === 'backupModal' ? modal : null), createElement: () => (root = createRoot()) },
		vscode: { postMessage: (message: any) => posted.push(JSON.parse(JSON.stringify(message))) },
		Blockly: {
			serialization: {
				workspaces: {
					save: () => {
						saves.count++;
						return JSON.parse(JSON.stringify(live));
					},
				},
			},
		},
		performance: { now: () => now },
		toast: { show() {} },
		backupManager: { refreshBackupList() {} },
		setTimeout: (fn: () => void, ms = 0) => {
			timers.push({ id: nextTimer, at: now + ms, fn });
			return nextTimer++;
		},
		clearTimeout: (id: number) => {
			timers = timers.filter(timer => timer.id !== id);
		},
		CSS: { escape: (value: string) => value },
	});

	const settle = async () => {
		for (let i = 0; i < 5; i++) {
			await Promise.resolve();
		}
	};
	/** 跑一個計時器（＝讓出一次主執行緒），回傳這一段比較了哪些備份 */
	const step = async () => {
		timers.sort((a, b) => a.at - b.at || a.id - b.id);
		const timer = timers.shift();
		const before = diffs.length;
		if (timer) {
			now = Math.max(now, timer.at);
			timer.fn();
			await settle();
		}
		return diffs.slice(before).map(diff => diff.name);
	};
	const send = (message: any) => listeners.message.forEach(fn => fn({ data: message }));

	return {
		modal,
		diffs,
		posted,
		saves,
		settle,
		step,
		send,
		async runAll() {
			for (let guard = 0; timers.length; guard++) {
				assert.ok(guard < 1000, 'the counting never settles');
				await step();
			}
		},
		list: (items: { name: string; date: string }[]) => window.backupManagerV2.handleList({ blockDiffEnabled: true, backups: items }),
		/** 回覆目前為止所有讀取要求 */
		answer(states: Record<string, any>) {
			for (const request of posted.splice(0).filter(message => message.command === 'getBackupStates')) {
				send({
					command: 'backupStatesResponse',
					requestId: request.requestId,
					states: Object.fromEntries(request.names.map((name: string) => [name, states[name] ? { state: { ...states[name], name } } : { error: 'missing' }])),
				});
			}
		},
		/** 每一列看得到的文字 */
		rows: () => Object.fromEntries(root.querySelectorAll('.bm-row[data-name]').map((row: any) => [row.dataset.name, visibleText(row)])) as Record<string, string>,
		changeSilently(next: any) {
			live = next;
		},
		edit(next: any) {
			live = next;
			workspaceListeners.forEach(fn => fn({ isUiEvent: false }));
		},
		sum: (name: string) => visibleText(root.querySelectorAll('.bm-row[data-name]').find((item: any) => item.dataset.name === name)),
	};
}

const at = (minutesAgo: number) => new Date(Date.UTC(2020, 0, 1, 12) - minutesAgo * 60000).toISOString();

suite('Backup manager change counts', () => {
	const manual = Array.from({ length: 6 }, (_, i) => ({ name: `lesson ${i}`, date: at(i) }));
	const states = Object.fromEntries(manual.map((item, i) => [item.name, program(i ? 2 : 1, 1, 1)]));

	test('does no comparing, reading or serializing while the dialog is closed', async () => {
		const h = createHarness();
		h.list(manual);
		h.edit(program(5, 1, 1));
		h.edit(program(6, 1, 1));
		await h.runAll();
		assert.strictEqual(h.posted.filter(message => message.command === 'getBackupStates').length, 0);
		assert.strictEqual(h.saves.count, 0);

		// 開過一次、內容都讀進來之後再關掉，編輯也一樣不能比較
		h.modal.open = true;
		h.list(manual);
		h.answer(states);
		await h.runAll();
		assert.strictEqual(h.sum('lesson 1'), '~1');
		h.modal.open = false;
		h.diffs.length = 0;
		h.saves.count = 0;
		h.edit(program(7, 1, 1));
		await h.runAll();
		assert.strictEqual(h.diffs.length, 0);
		assert.strictEqual(h.saves.count, 0);
		assert.strictEqual(h.sum('lesson 1'), '', 'numbers from before the edit must not stay on screen');
	});

	test('counts in short slices and compares each backup once', async () => {
		const h = createHarness();
		h.modal.open = true;
		h.list(manual);
		h.answer(states);
		await h.settle();
		assert.ok(h.diffs.length <= 2, `first slice compared ${h.diffs.length}`);
		for (let i = 0; i < 20; i++) {
			assert.ok((await h.step()).length <= 2);
		}
		assert.deepStrictEqual(h.diffs.map(diff => diff.name), manual.map(item => item.name));
		assert.strictEqual(h.sum('lesson 0'), 'Same as now');
		assert.strictEqual(h.sum('lesson 5'), '~1');
	});

	test('rows on screen come before auto backups folded into a group', async () => {
		const h = createHarness();
		const items = [
			...Array.from({ length: 30 }, (_, i) => ({ name: `auto_${i}`, date: at(i) })),
			{ name: 'lesson', date: at(40) },
		];
		h.modal.open = true;
		h.list(items);
		assert.deepStrictEqual(h.posted[0].names.slice(0, 3), ['auto_0', 'lesson', 'auto_1']);
		assert.strictEqual(h.posted.length, 1, 'the next batch waits for the first one');
		const all = Object.fromEntries(items.map(item => [item.name, program(1, 1, 1)]));
		h.answer(all);
		assert.strictEqual(h.posted.length, 1);
		h.answer(all);
		assert.strictEqual(h.posted.length, 0);
		await h.runAll();
		assert.deepStrictEqual(h.diffs.slice(0, 2).map(diff => diff.name), ['auto_0', 'lesson']);
		assert.strictEqual(h.diffs.length, 31);
	});

	test('a change halfway stops the old comparison and every row ends up matching the new program', async () => {
		const h = createHarness();
		h.modal.open = true;
		h.list(manual);
		h.answer(states);
		await h.step();
		assert.ok(h.diffs.length < manual.length, 'the change must land before counting ends');
		h.diffs.length = 0;
		const latest = program(2, 9, 9);
		h.edit(latest);
		await h.runAll();
		assert.deepStrictEqual([...new Set(h.diffs.map(diff => diff.against))], [JSON.stringify(latest)]);
		assert.deepStrictEqual(manual.map(item => h.sum(item.name)), ['~3', '~2', '~2', '~2', '~2', '~2']);
	});

	test('closing stops the work; reopening finishes it, keeping numbers that are still right', async () => {
		const h = createHarness();
		h.modal.open = true;
		h.list(manual);
		h.answer(states);
		await h.settle();
		h.modal.open = false;
		const before = h.diffs.length;
		await h.runAll();
		assert.strictEqual(h.diffs.length, before, 'no comparing after the dialog closed');

		h.modal.open = true;
		h.list(manual);
		await h.runAll();
		assert.strictEqual(h.diffs.length, manual.length, 'only the missing rows are compared');
		assert.ok(manual.every(item => h.sum(item.name) !== ''));
		h.modal.open = false;

		// 關著時沒收到通知的變動（例如關掉事件載入的內容），打開時也要發現
		h.changeSilently(program(1, 8, 8));
		h.modal.open = true;
		h.list(manual);
		await h.runAll();
		assert.strictEqual(h.sum('lesson 0'), '~2');
	});

	test('closing stops reading, and an unreadable backup shows a dash without blocking the rest', async () => {
		const h = createHarness();
		const items = Array.from({ length: 25 }, (_, i) => ({ name: `lesson ${i}`, date: at(i) }));
		const all = Object.fromEntries(items.slice(1).map(item => [item.name, program(1, 1, 1)]));
		h.modal.open = true;
		h.list(items);
		h.modal.open = false;
		h.answer(all);
		assert.strictEqual(h.posted.length, 0, 'no reading after the dialog closed');
		h.modal.open = true;
		h.list(items);
		h.answer(all);
		await h.runAll();
		assert.strictEqual(h.sum('lesson 0'), '—');
		assert.ok(items.slice(1).every(item => h.sum(item.name) === 'Same as now'));
	});

	test('the first list is used even when it arrives before the editor is listening', () => {
		const h = createHarness();
		h.send({ command: 'backupListResponse', blockDiffEnabled: true, backups: manual });
		assert.strictEqual(h.sum('lesson 0'), '');
	});

	test('a replaced backup is read and compared again', async () => {
		const h = createHarness();
		h.modal.open = true;
		h.list(manual);
		h.answer(states);
		await h.runAll();
		h.list([{ name: 'lesson 5', date: at(-5) }, ...manual.slice(0, 5)]);
		assert.deepStrictEqual(h.posted.flatMap(message => message.names), ['lesson 5']);
		h.answer({ 'lesson 5': program(1, 1, 1) });
		await h.runAll();
		assert.strictEqual(h.sum('lesson 5'), 'Same as now');
	});

	test('a read that never gets an answer does not block reading after the list refreshes', async () => {
		const h = createHarness();
		h.modal.open = true;
		h.list(manual);
		h.posted.splice(0); // 送出時設定剛好關閉，擴充套件不回覆
		h.list(manual);
		h.answer(states);
		await h.runAll();
		assert.ok(manual.every(item => h.sum(item.name) !== ''));
	});

	test('a new backup reusing the old name of a renamed one starts without the old count', async () => {
		const h = createHarness();
		h.modal.open = true;
		h.list(manual);
		h.answer(states);
		await h.runAll();
		assert.strictEqual(h.sum('lesson 1'), '~1');
		h.send({ command: 'backupRenamed', success: true, name: 'lesson 1', newName: 'kept' });
		h.list([{ name: 'kept', date: at(1) }, ...manual]);
		assert.strictEqual(h.sum('lesson 1'), '');
	});

	test('after random edits, renames, deletes and open/close, every row shows what comparing everything at once gives', async function () {
		this.timeout(60000);
		/** 原本的算法：每一份都直接和目前的程式比 */
		const compareNow = (saved: any, live: any) => {
			if (!saved) {return '—';}
			const c = core.summarize(core.groupItems(core.diff(saved, live)));
			const parts = [['add', '+'], ['mod', '~'], ['del', '−'], ['move', '↔']].filter(([key]) => c[key]).map(([key, sign]) => `${sign}${c[key]}`);
			return parts.join('') || 'Same as now';
		};
		const seen = { checks: 0, dashes: 0, same: 0, partial: 0 };
		for (let seed = 1; seed <= 25; seed++) {
			let value = seed * 7919;
			const random = (max: number) => {
				value = (value * 1103515245 + 12345) % 2147483648;
				return Math.floor((value / 2147483648) * max);
			};
			const h = createHarness();
			const randomProgram = () => {
				const next = program(...Array.from({ length: 1 + random(5) }, () => random(3)));
				next.blocks.blocks.forEach(block => {block.x = random(4) ? 0 : 200;});
				return next;
			};
			let live: any = program(1, 1, 1);
			let clock = 5000;
			let nextId = 0;
			/** 磁碟上的備份；state 為 undefined 表示檔案壞掉 */
			const files = new Map<string, { date: string; state: any }>();
			const create = () => files.set(random(3) ? `auto_${nextId++}` : `lesson ${nextId++}`, { date: at(clock -= 1 + random(90)), state: random(8) ? randomProgram() : undefined });
			for (let i = 0; i < 10 + random(40); i++) {create();}
			const pick = () => [...files.keys()][random(files.size)];
			const sendList = () => h.list([...files].map(([name, file]) => ({ name, date: file.date })));
			const answer = (locked?: string) => h.answer(Object.fromEntries([...files].map(([name, file]) => [name, name === locked ? undefined : file.state])));
			sendList();
			for (let round = 0; round < 40; round++) {
				for (let i = 0; i < 1 + random(4); i++) {
					const action = random(9);
					if (action < 3) {
						live = random(4) ? randomProgram() : files.get(pick())?.state ?? live;
						h.edit(live);
					} else if (action < 4) {
						create();
						sendList();
					} else if (action < 5 && files.size > 3) {
						files.delete(pick());
						sendList();
					} else if (action < 6) {
						const name = pick();
						const newName = random(3) ? `kept ${nextId++}` : name;
						const file = files.get(name)!;
						files.delete(name);
						files.set(newName, file);
						h.send({ command: 'backupRenamed', success: true, name, newName });
						sendList();
					} else if (action < 7) {
						// 取代同名備份，或把壞掉的檔案修好
						files.set(pick(), { date: at(clock -= 1 + random(5)), state: random(6) ? randomProgram() : undefined });
						sendList();
					} else if (action < 8) {
						h.modal.open = !h.modal.open;
						if (h.modal.open) {sendList();}
					} else {
						h.posted.length = 0; // 這一批讀取的回覆不見了，下一次清單要能重來
						sendList();
					}
					if (random(2)) {answer(pick());}
					for (let steps = random(4); steps > 0; steps--) {await h.step();}
				}
				if (!h.modal.open) {continue;}
				if (Object.values(h.rows()).includes('')) {seen.partial++;}
				sendList(); // 剛才暫時讀不到的，更新清單後要能恢復
				do {
					answer();
					await h.runAll();
				} while (h.posted.length);
				for (const [name, text] of Object.entries(h.rows())) {
					assert.strictEqual(text, compareNow(files.get(name)!.state, live), `seed ${seed}, round ${round}, ${name}`);
					seen.checks++;
					seen.dashes += Number(text === '—');
					seen.same += Number(text === 'Same as now');
				}
			}
		}
		for (const [name, count] of Object.entries(seen)) {assert.ok(count > 50, `the scenario must cover ${name} (${count})`);}
	});
});
