/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as path from 'path';
import * as sinon from 'sinon';
import { FileService, FileSystem } from '../../services/fileService';
import { WorkspaceCandidateService } from '../../services/workspaceCandidateService';
import { WorkspaceDocument } from '../../types/workspaceValidation';

/**
 * 等待中的存檔合併成最新一筆，結果要和「每一筆都寫」相同。
 * 同一串隨機的存檔、外部修改與寫入失敗，在虛擬時鐘與慢速檔案系統上各跑一次，再比對磁碟內容與回覆。
 */

const ROOT = path.resolve('/slow-disk');
const MAIN = path.join(ROOT, 'blockly', 'main.json');
const BACKUP = `${MAIN}.bak`;

type Step =
	| { kind: 'save'; revision: number; wait: number }
	| { kind: 'external'; content: string | undefined; wait: number }
	| { kind: 'own-old-content'; wait: number }
	| { kind: 'dispose'; wait: number }
	| { kind: 'settle' };

interface Fault {
	/** 沒有指定就是任何內容都會失敗 */
	revision?: number;
	file: string;
	/** 可以失敗幾次；Infinity 是一直失敗 */
	times: number;
	/** 從開始算起，只在這段時間內失敗（毫秒） */
	during?: [from: number, to: number];
}

const document = (revision: number): WorkspaceDocument => ({
	board: 'uno',
	revision,
	workspace: { blocks: { languageVersion: 0, blocks: [{ type: 'arduino_setup_loop' }] } },
});
const revisionOf = (bytes: Buffer | undefined) => {
	try {
		return JSON.parse(bytes!.toString()).revision as number;
	} catch {
		return undefined;
	}
};

async function run(steps: Step[], latency: number, faults: Fault[], everySave: boolean) {
	const clock = sinon.useFakeTimers({ now: Date.UTC(2026, 0, 1) });
	try {
		const files = new Map<string, Buffer>([[MAIN, Buffer.from(`${JSON.stringify(document(0), null, 2)}\n`)]]);
		files.set(BACKUP, files.get(MAIN)!);
		const watchers: Record<'change' | 'delete', () => void> = { change() {}, delete() {} };
		const delay = () => new Promise<void>(resolve => setTimeout(resolve, latency));
		const remaining = faults.map(fault => ({ ...fault }));
		const start = Date.now();
		let mainWrites = 0;
		const put = (file: string, bytes: Buffer | undefined) => {
			if (bytes) {files.set(file, bytes);} else {files.delete(file);}
			if (file === MAIN) {setTimeout(bytes ? watchers.change : watchers.delete, 20);}
		};
		const slowDisk: FileSystem = {
			existsSync: file => files.has(file) || !path.extname(file),
			promises: {
				mkdir: async () => undefined,
				writeFile: async (file, content) => {
					await delay();
					files.set(file, Buffer.from(content));
				},
				readFile: async (file: string) => {
					await delay();
					const bytes = files.get(file);
					if (!bytes) {throw new Error('ENOENT');}
					return bytes;
				},
				rename: async (from, to) => {
					await delay();
					const bytes = files.get(from)!;
					const elapsed = Date.now() - start;
					const fault = remaining.find(item =>
						item.file === to && item.times > 0 &&
						(item.revision === undefined || item.revision === revisionOf(bytes)) &&
						(!item.during || (elapsed >= item.during[0] && elapsed < item.during[1]))
					);
					if (fault) {
						fault.times--;
						throw new Error('EBUSY');
					}
					files.delete(from);
					if (to === MAIN) {mainWrites++;}
					put(to, bytes);
				},
				copyFile: async () => undefined,
				unlink: async file => put(file, undefined),
				readdir: async directory => [...files.keys()].filter(file => path.dirname(file) === directory).map(file => path.basename(file)),
				stat: async () => ({}) as any,
			},
		};
		const rejected: string[] = [];
		const liveLoads: unknown[] = [];
		const service = new WorkspaceCandidateService(ROOT, new FileService(ROOT, slowDisk), undefined, undefined, (issue, outcome) => {
			rejected.push(`${issue.code}:${outcome}`);
		});
		if (everySave) {
			// 對照組：合併之前的做法，每一筆存檔都排隊各寫一次
			service.recordValidDocument = (value, precondition) =>
				(service as any).runExclusiveWorkspaceTransaction(() => (service as any).commitValidDocument(value, precondition));
		}
		service.start({
			createFileSystemWatcher: () => ({
				onDidChange: (fn: () => void) => {watchers.change = fn;},
				onDidCreate() {},
				onDidDelete: (fn: () => void) => {watchers.delete = fn;},
				dispose() {},
			}),
		} as any);
		service.attachChannels(
			async request => ({
				command: 'workspaceCandidateValidationResult', requestId: request.requestId, generation: request.generation,
				valid: true, normalizedDocument: request.document,
			}),
			async (requestId, generation, _deadline, value) => {
				liveLoads.push(value.revision);
				return { command: 'workspaceLiveLoadResult', requestId, generation, success: true, normalizedDocument: value };
			}
		);

		const answers = new Map<number, string>();
		const wrongAnswers: string[] = [];
		const settled: object[] = [];
		for (const step of steps) {
			if (step.kind === 'save') {
				service.recordValidDocument(document(step.revision)).then(
					saved => {
						answers.set(step.revision, String(saved));
						// 回傳 false 是磁碟上有外部寫的內容、還不能覆寫：這一筆（或更新的）要在衝突備份裡
						const kept = [...files].filter(([file]) => file === BACKUP || (!saved && file.includes('auto_conflict_editor_')));
						const newest = Math.max(...kept.map(([, bytes]) => revisionOf(bytes) ?? -1));
						if (newest < step.revision) {wrongAnswers.push(`${step.revision} answered while ${newest} was kept`);}
					},
					() => answers.set(step.revision, 'failed')
				);
			} else if (step.kind === 'external') {
				put(MAIN, step.content === undefined ? undefined : Buffer.from(step.content));
			} else if (step.kind === 'own-old-content') {
				put(MAIN, Buffer.from(`${JSON.stringify(document(1), null, 2)}\n`));
			} else if (step.kind === 'dispose') {
				service.dispose();
			}
			await clock.tickAsync(step.kind === 'settle' ? 600_000 : step.wait);
			if (step.kind === 'settle') {
				settled.push({
					main: files.get(MAIN)?.toString(),
					backup: files.get(BACKUP)?.toString(),
					recovery: (service as any).lastValidMemory?.toString(),
					liveLoads: [...liveLoads],
					rejected: [...rejected],
				});
			}
		}
		// 只看這個服務：假時鐘是全域的，VS Code 擴充主機自己的計時器也會算進 clock.countTimers()
		if (!(service as any).disposed) {assert.strictEqual((service as any).debounceTimer, undefined);}
		assert.strictEqual((service as any).queuedSave, undefined);
		service.dispose();
		return { settled, answers, wrongAnswers, mainWrites };
	} finally {
		clock.restore();
	}
}

function createRandom(seed: number) {
	return (max: number) => {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		return Math.floor((seed / 2147483648) * max);
	};
}

suite('Workspace save coalescing', function () {
	this.timeout(60_000);

	test('random saves and external edits leave the same files and answers as writing every save', async () => {
		let skipped = 0;
		let external = 0;
		for (let seed = 1; seed <= 60; seed++) {
			const random = createRandom(seed * 7919);
			const latency = [1, 40, 250, 900][random(4)];
			const steps: Step[] = [];
			let revision = 0;
			const saves = () => {
				for (let i = 0; i < 1 + random(8); i++) {steps.push({ kind: 'save', revision: ++revision, wait: random(4) * latency + random(700) });}
			};
			for (let burst = 0; burst < 4; burst++) {
				saves();
				const edit = random(6);
				if (edit < 4) {
					external++;
					// 有些外部修改落在存檔還在寫的時候，之後再存一次；其他的等寫完才改
					const settledFirst = random(3) > 0;
					if (settledFirst) {steps.push({ kind: 'settle' });}
					const wait = random(1200);
					steps.push([
						{ kind: 'external', content: JSON.stringify({ ...document(1000 + burst) }), wait },
						{ kind: 'external', content: '{ broken', wait },
						{ kind: 'external', content: undefined, wait },
						{ kind: 'own-old-content', wait },
					][edit] as Step);
					if (!settledFirst) {saves();}
				}
				steps.push({ kind: 'settle' });
			}
			const expected = await run(steps, latency, [], true);
			const actual = await run(steps, latency, [], false);
			// 外部修改和存檔撞在一起時，兩邊寫完的時間不同：外部內容會不會先被載入一次、
			// 讀檔途中被刪掉而回報失敗的是哪一筆，取決於快慢；最後的磁碟內容仍要相同
			const overlapping = steps.some((step, i) => step.kind !== 'save' && step.kind !== 'settle' && steps[i - 1].kind !== 'settle');
			const comparable = (result: typeof expected) => result.settled.map((item: any) => overlapping ? [item.main, item.backup, item.recovery] : item);
			assert.deepStrictEqual(comparable(actual), comparable(expected), `seed ${seed}`);
			assert.strictEqual(actual.answers.size, revision, `seed ${seed}`);
			if (!overlapping) {assert.deepStrictEqual([...actual.answers].sort(), [...expected.answers].sort(), `seed ${seed}`);}
			assert.deepStrictEqual(actual.wrongAnswers, [], `seed ${seed}`);
			assert.ok(actual.mainWrites <= expected.mainWrites);
			skipped += expected.mainWrites - actual.mainWrites;
		}
		assert.ok(skipped > 100, `the scenario must merge saves (${skipped})`);
		assert.ok(external > 100, `the scenario must include external edits (${external})`);
	});

	test('a short write failure never leaves older content than writing every save', async () => {
		let failures = 0;
		for (let seed = 1; seed <= 60; seed++) {
			const random = createRandom(seed * 104729);
			const latency = [1, 40, 250][random(3)];
			const count = 2 + random(8);
			const steps: Step[] = Array.from({ length: count }, (_, i) => ({ kind: 'save', revision: i + 1, wait: random(3) * latency + random(300) }));
			steps.push({ kind: 'settle' });
			const faults = [{ revision: 1 + random(count), file: random(2) ? MAIN : BACKUP, times: 1 }];
			const expected = await run(steps, latency, faults, true);
			const actual = await run(steps, latency, faults, false);
			const [before, after] = [expected, actual].map(result => result.settled[0] as any);
			assert.ok(revisionOf(after.main)! >= revisionOf(before.main)!, `seed ${seed}`);
			assert.strictEqual(after.main, after.backup, `seed ${seed}`);
			assert.strictEqual(actual.answers.size, count, `seed ${seed}`);
			assert.deepStrictEqual(actual.wrongAnswers, [], `seed ${seed}`);
			for (const [revision, answer] of expected.answers) {
				if (answer === 'true') {assert.strictEqual(actual.answers.get(revision), 'true', `seed ${seed}, save ${revision}`);}
				else {failures++;}
			}
		}
		assert.ok(failures > 20, `the scenario must fail some writes (${failures})`);
	});

	test('content that can never be written leaves the same files and answers as writing every save', async () => {
		let fallbacks = 0;
		for (let seed = 1; seed <= 80; seed++) {
			const random = createRandom(seed * 15485863);
			const latency = [1, 40, 250][random(3)];
			const count = 2 + random(8);
			const steps: Step[] = Array.from({ length: count }, (_, i) => ({ kind: 'save', revision: i + 1, wait: random(3) * latency + random(300) }));
			steps.push({ kind: 'settle' });
			// 一半是從某一筆開始都太大（磁碟快滿），一半是零星幾筆；有時全部都寫不進去
			const file = random(2) ? MAIN : BACKUP;
			const from = 1 + random(count);
			const tooLarge = random(2) === 0;
			const faults: Fault[] = steps.flatMap(step => step.kind === 'save' && (tooLarge ? step.revision >= from : random(2) === 0)
				? [{ revision: step.revision, file, times: Infinity }] : []);
			const expected = await run(steps, latency, faults, true);
			const actual = await run(steps, latency, faults, false);
			assert.deepStrictEqual(actual.settled, expected.settled, `seed ${seed}`);
			assert.strictEqual(actual.answers.size, count, `seed ${seed}`);
			assert.deepStrictEqual(actual.wrongAnswers, [], `seed ${seed}`);
			for (const [revision, answer] of expected.answers) {
				if (answer === 'true') {assert.strictEqual(actual.answers.get(revision), 'true', `seed ${seed}, save ${revision}`);}
			}
			assert.strictEqual(actual.answers.get(count), expected.answers.get(count), `seed ${seed}`);
			if (expected.answers.get(count) === 'failed' && actual.mainWrites < expected.mainWrites) {fallbacks++;}
		}
		assert.ok(fallbacks > 10, `the scenario must fall back to replaced saves (${fallbacks})`);
	});

	test('a file locked for a while never leaves older content than writing every save', async () => {
		let failures = 0;
		for (let seed = 1; seed <= 80; seed++) {
			const random = createRandom(seed * 32452843);
			const latency = [1, 40, 250][random(3)];
			const count = 2 + random(8);
			const steps: Step[] = Array.from({ length: count }, (_, i) => ({ kind: 'save', revision: i + 1, wait: random(3) * latency + random(300) }));
			steps.push({ kind: 'settle' });
			const from = random(2000);
			const faults: Fault[] = [{ file: random(2) ? MAIN : BACKUP, times: Infinity, during: [from, from + 100 + random(4000)] }];
			const expected = await run(steps, latency, faults, true);
			const actual = await run(steps, latency, faults, false);
			const [before, after] = [expected, actual].map(result => result.settled[0] as any);
			assert.ok(revisionOf(after.main)! >= revisionOf(before.main)!, `seed ${seed}: ${revisionOf(after.main)} < ${revisionOf(before.main)}`);
			assert.strictEqual(actual.answers.size, count, `seed ${seed}`);
			assert.deepStrictEqual(actual.wrongAnswers, [], `seed ${seed}`);
			failures += [...expected.answers.values()].filter(answer => answer === 'failed').length;
		}
		assert.ok(failures > 20, `the scenario must fail some writes (${failures})`);
	});

	test('closing the project while saves wait never leaves older content than writing every save', async () => {
		let lost = 0;
		for (let seed = 1; seed <= 60; seed++) {
			const random = createRandom(seed * 49979687);
			const latency = [40, 250, 900][random(3)];
			const count = 2 + random(8);
			const steps: Step[] = Array.from({ length: count }, (_, i) => ({ kind: 'save', revision: i + 1, wait: random(2) * latency + random(300) }));
			steps.push({ kind: 'dispose', wait: 0 }, { kind: 'settle' });
			const expected = await run(steps, latency, [], true);
			const actual = await run(steps, latency, [], false);
			const [before, after] = [expected, actual].map(result => revisionOf((result.settled[0] as any).main)!);
			assert.ok(after >= before, `seed ${seed}: ${after} < ${before}`);
			assert.strictEqual(actual.answers.size, count, `seed ${seed}`);
			if (before < count) {lost++;}
		}
		assert.ok(lost > 10, `the scenario must close with saves waiting (${lost})`);
	});

	test('when the newest content can never be written, the save it replaced is written instead', async () => {
		for (const file of [MAIN, BACKUP]) {
			const steps: Step[] = [1, 2, 3, 4].map(revision => ({ kind: 'save', revision, wait: 10 }));
			steps.push({ kind: 'settle' });
			for (const everySave of [true, false]) {
				const result = await run(steps, 100, [{ revision: 4, file, times: Infinity }], everySave);
				assert.deepStrictEqual([...result.answers].sort(), [[1, 'true'], [2, 'true'], [3, 'true'], [4, 'failed']]);
				const [settled] = result.settled as any[];
				assert.deepStrictEqual([revisionOf(settled.main), revisionOf(settled.backup)], [3, 3]);
			}
		}
	});
});
