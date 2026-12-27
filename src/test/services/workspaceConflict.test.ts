/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileService } from '../../services/fileService';
import { WorkspaceCandidateService } from '../../services/workspaceCandidateService';
import { WorkspaceConflictResolution, WorkspaceConflictView, WorkspaceDocument } from '../../types/workspaceValidation';

/** 使用者在編輯器、AI 在 main.json 同時改積木（spec 090）：不管怎麼交錯，兩邊的修改都要留得下來。 */

const program = (delays: Record<string, number>, extra: Record<string, unknown> = {}): WorkspaceDocument => ({
	board: 'uno',
	...extra,
	workspace: {
		blocks: {
			languageVersion: 0,
			blocks: Object.entries(delays).map(([id, ms], index) => ({
				type: 'arduino_delay', id, x: 10, y: 60 * index, fields: { TIME: ms },
			})),
		},
	},
});
const delaysOf = (document: any): Record<string, number> =>
	Object.fromEntries(document.workspace.blocks.blocks.map((block: any) => [block.id, block.fields.TIME]));

suite('Workspace edit conflicts', () => {
	let root: string;
	let clock: number;
	let service: WorkspaceCandidateService;
	let screen: WorkspaceDocument;
	let dragging: boolean;
	let loads: number;
	/** 驗證回覆之後、載入之前，使用者做的事 */
	let afterValidation: (() => void) | undefined;
	/** 編輯器載入之後、擴充主機寫檔之前發生的事 */
	let afterLoad: (() => void) | undefined;
	let failNextLoad: boolean;
	let shown: WorkspaceConflictView[];
	let resolved: WorkspaceConflictResolution[];
	const services: WorkspaceCandidateService[] = [];

	const at = (...parts: string[]) => path.join(root, 'blockly', ...parts);
	const readJson = (...parts: string[]) => JSON.parse(fs.readFileSync(at(...parts), 'utf8'));
	const onDisk = () => delaysOf(readJson('main.json'));
	const status = () => readJson('.singular-blockly', 'workspace-validation-status.json').status;
	const hasRecord = () => fs.existsSync(at('.singular-blockly', 'workspace-conflict.json'));
	const backups = () => fs.existsSync(at('backup'))
		? fs.readdirSync(at('backup')).sort().map(name => ({ name, delays: delaysOf(readJson('backup', name)) }))
		: [];
	const externalWrite = (content: WorkspaceDocument | string) =>
		fs.writeFileSync(at('main.json'), typeof content === 'string' ? content : JSON.stringify(content));
	const save = () => service.recordValidDocument(screen);
	const edit = async (delays: Record<string, number>) => {
		screen = program(delays);
		return await save();
	};

	async function openEditor(files?: FileService): Promise<void> {
		service = new WorkspaceCandidateService(root, files, 1000, () => new Date(clock));
		services.push(service);
		let reported: string | undefined;
		service.attachChannels(
			async request => {
				const editorDocument = screen;
				reported = JSON.stringify(screen);
				setImmediate(() => afterValidation?.());
				await new Promise(resolve => setImmediate(resolve));
				return {
					command: 'workspaceCandidateValidationResult', requestId: request.requestId, generation: request.generation,
					valid: true, normalizedDocument: request.document, editorDocument,
				};
			},
			async (requestId, generation, _deadline, document, force) => {
				const reply = { command: 'workspaceLiveLoadResult' as const, requestId, generation };
				if (!force && dragging) {return { ...reply, success: false, editorBusy: true };}
				if (!force && JSON.stringify(screen) !== reported) {
					reported = JSON.stringify(screen);
					return { ...reply, success: false, editorDocument: screen };
				}
				if (failNextLoad) {
					failNextLoad = false;
					return { ...reply, success: false, issue: { code: 'LIVE_LOAD_FAILED' } };
				}
				loads++;
				screen = document;
				reported = JSON.stringify(screen);
				afterLoad?.();
				return { ...reply, success: true, normalizedDocument: document };
			},
			false
		);
		service.attachConflictChannel({ show: view => shown.push(view), resolved: result => resolved.push(result) });
		const bytes = fs.readFileSync(at('main.json'));
		screen = JSON.parse(bytes.toString());
		await service.seedInitialValidDocument(screen, bytes);
		service.markChannelsReady();
	}

	/** 等排隊中的工作（例如重新開啟後的詢問）做完 */
	const settle = () => service.replaceMainFile(async () => { throw new Error('only waiting'); }).catch(() => undefined);

	/** 讓下一筆交易等著，前面的事件先全部發生 */
	function holdNextTransaction(): () => void {
		let release!: () => void;
		const wait = new Promise<void>(resolve => {release = resolve;});
		void service.replaceMainFile(async () => {
			await wait;
			throw new Error('only waiting');
		}).catch(() => undefined);
		return release;
	}

	setup(async () => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-conflict-'));
		fs.mkdirSync(at());
		clock = Date.UTC(2026, 11, 27, 3);
		dragging = false;
		loads = 0;
		afterValidation = undefined;
		afterLoad = undefined;
		failNextLoad = false;
		shown = [];
		resolved = [];
		externalWrite(program({ a: 1, b: 1 }));
		await openEditor();
	});

	teardown(() => {
		services.splice(0).forEach(item => item.dispose());
		fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
	});

	test('external edits alone are loaded without asking; only the first one after opening leaves a copy', async () => {
		externalWrite(program({ a: 1, b: 2 }));
		await service.processCandidate();
		externalWrite(program({ a: 1, b: 3 }));
		await service.processCandidate();
		assert.deepStrictEqual(delaysOf(screen), { a: 1, b: 3 });
		assert.deepStrictEqual([shown.length, status()], [0, 'accepted']);
		// 開啟之前存的修改也可能被 AI 的舊版本蓋掉，所以留一份開啟時的程式
		assert.deepStrictEqual(backups().map(item => item.delays), [{ a: 1, b: 1 }]);
	});

	test('a save held after the report is newer than the report', async () => {
		externalWrite(program({ a: 1, b: 2 }));
		screen = program({ a: 8, b: 1 });
		afterValidation = () => {
			afterValidation = undefined;
			void edit({ a: 9, b: 1 });
		};
		const lock = holdNextTransaction();
		const candidate = service.processCandidate();
		await new Promise(resolve => setTimeout(resolve, 30));
		lock();
		await candidate;
		await service.resolveConflict(shown[0].conflictId, 'editor');
		assert.strictEqual(onDisk().a, 9);
	});

	test('a save that meets an external edit is held, then the user is asked', async () => {
		externalWrite(program({ a: 1, b: 2 }));
		assert.strictEqual(await edit({ a: 9, b: 1 }), false);
		assert.deepStrictEqual(onDisk(), { a: 1, b: 2 }, 'the external edit stays on disk');
		assert.deepStrictEqual(backups().map(item => item.delays), [{ a: 9, b: 1 }], 'the user edit is already safe');
		await service.processCandidate();
		assert.deepStrictEqual(delaysOf(screen), { a: 9, b: 1 }, 'the screen does not change before the choice');
		assert.deepStrictEqual(backups().map(item => item.delays), [{ a: 9, b: 1 }, { a: 1, b: 2 }]);
		assert.deepStrictEqual([shown.length, shown[0].editorChanges, shown[0].externalChanges, status()], [1, 1, 1, 'conflict']);
	});

	test('an edit that is still only on the screen also counts', async () => {
		externalWrite(program({ a: 1, b: 2 }));
		screen = program({ a: 9, b: 1 });
		await service.processCandidate();
		assert.deepStrictEqual([shown.length, loads], [1, 0]);
	});

	test('an edit made between validation and loading is not replaced', async () => {
		externalWrite(program({ a: 1, b: 2 }));
		afterValidation = () => {screen = program({ a: 9, b: 1 });};
		await service.processCandidate();
		assert.deepStrictEqual([shown.length, loads, delaysOf(screen).a], [1, 0, 9]);
	});

	for (const edited of [false, true]) {
		test(`a second external write during the load ${edited ? 'keeps an edit the user just made' : 'puts the screen back'}`, async () => {
			externalWrite(program({ a: 1, b: 2 }));
			afterLoad = () => {
				afterLoad = undefined;
				externalWrite(program({ a: 1, b: 3 }));
				if (edited) {screen = program({ a: 9, b: 2 });}
			};
			await service.processCandidate();
			assert.deepStrictEqual([delaysOf(screen), onDisk().b], [edited ? { a: 9, b: 2 } : { a: 1, b: 1 }, 3]);
			await service.processCandidate();
			assert.strictEqual(shown.length, edited ? 1 : 0);
			assert.strictEqual(delaysOf(screen).a, edited ? 9 : 1);
		});
	}

	test('an external edit based on the version before a saved user edit asks the user', async () => {
		assert.strictEqual(await edit({ a: 9, b: 1 }), true);
		clock += 60_000;
		externalWrite(program({ a: 1, b: 2 }));
		await service.processCandidate();
		assert.deepStrictEqual([shown.length, loads], [1, 0]);
		assert.deepStrictEqual(backups().map(item => item.delays), [{ a: 9, b: 1 }, { a: 1, b: 2 }]);
	});

	test('an external edit that includes the user edit is loaded without asking, with a silent backup', async () => {
		await edit({ a: 9, b: 1 });
		clock += 60_000;
		externalWrite(program({ a: 9, b: 2 }));
		await service.processCandidate();
		assert.deepStrictEqual([shown.length, delaysOf(screen)], [0, { a: 9, b: 2 }]);
		assert.deepStrictEqual(backups().map(item => item.delays), [{ a: 9, b: 1 }]);
		externalWrite(program({ a: 9, b: 3 }));
		await service.processCandidate();
		assert.strictEqual(backups().length, 1, 'later external edits do not add backups');
	});

	test('the same change on both sides, or only a moved block, never asks', async () => {
		externalWrite(program({ a: 9, b: 1 }));
		await edit({ a: 9, b: 1 });
		await service.processCandidate();
		assert.deepStrictEqual([shown.length, backups().length, hasRecord()], [0, 0, false]);

		const moved = program({ a: 9, b: 1 });
		(moved.workspace as any).blocks.blocks[0].x = 500;
		externalWrite(moved);
		await edit({ a: 9, b: 7 });
		await service.processCandidate();
		assert.deepStrictEqual([shown.length, onDisk(), backups().length], [0, { a: 9, b: 7 }, 0]);
	});

	test('a broken or deleted external file is replaced by the held user edit', async () => {
		externalWrite('{ broken');
		assert.strictEqual(await edit({ a: 9, b: 1 }), false);
		await service.processCandidate();
		assert.deepStrictEqual([shown.length, onDisk(), hasRecord(), backups().length], [0, { a: 9, b: 1 }, false, 0]);
	});

	test('nothing changes while a block is being dragged; the edit is handled after the drop', async () => {
		externalWrite(program({ a: 1, b: 2 }));
		dragging = true;
		await service.processCandidate();
		assert.deepStrictEqual([loads, shown.length, onDisk().b], [0, 0, 2]);
		dragging = false;
		await service.processCandidate();
		assert.strictEqual(delaysOf(screen).b, 2);
	});

	async function startConflict(): Promise<string> {
		externalWrite(program({ a: 1, b: 2 }));
		await edit({ a: 9, b: 1 });
		await service.processCandidate();
		return shown[0].conflictId;
	}

	for (const choice of ['editor', 'external'] as const) {
		test(`choosing the ${choice} version keeps the other one as a backup`, async () => {
			const id = await startConflict();
			await service.resolveConflict('another-conflict', choice);
			assert.strictEqual(resolved.length, 0, 'an unknown id is ignored');
			await service.resolveConflict(id, choice);
			const [kept, other] = choice === 'editor' ? [{ a: 9, b: 1 }, { a: 1, b: 2 }] : [{ a: 1, b: 2 }, { a: 9, b: 1 }];
			assert.deepStrictEqual([onDisk(), delaysOf(screen)], [kept, kept]);
			assert.deepStrictEqual(backups(), [{ name: `${resolved[0].backupName}.json`, delays: other }]);
			assert.deepStrictEqual([hasRecord(), status()], [false, choice === 'editor' ? 'user-kept-editor' : 'accepted']);
			assert.strictEqual(await edit({ a: 5, b: 5 }), true, 'saving works again');
			assert.deepStrictEqual(onDisk(), { a: 5, b: 5 });
		});
	}

	test('edits made while waiting for the choice update the saved copy', async () => {
		const id = await startConflict();
		assert.strictEqual(await edit({ a: 10, b: 1 }), false);
		await service.resolveConflict(id, 'external');
		assert.deepStrictEqual(backups().map(item => item.delays), [{ a: 10, b: 1 }]);
	});

	test('a newer external version is never overwritten by a choice made before the user saw it', async () => {
		const id = await startConflict();
		externalWrite(program({ a: 1, b: 3 }));
		await service.resolveConflict(id, 'editor');
		assert.deepStrictEqual([resolved.length, onDisk()], [0, { a: 1, b: 3 }]);
		await service.resolveConflict(id, 'external');
		assert.deepStrictEqual([resolved.length, delaysOf(screen)], [0, { a: 9, b: 1 }], 'the version the user has not seen is not loaded either');
		await service.processCandidate();
		await service.resolveConflict(id, 'editor');
		assert.deepStrictEqual([onDisk(), backups().map(item => item.delays)], [{ a: 9, b: 1 }, [{ a: 1, b: 3 }]]);
	});

	test('a broken external write during a conflict restores the external version, not an older one', async () => {
		const id = await startConflict();
		externalWrite('{ broken');
		await service.processCandidate();
		assert.deepStrictEqual(onDisk(), { a: 1, b: 2 });
		await service.resolveConflict(id, 'external');
		assert.deepStrictEqual(delaysOf(screen), { a: 1, b: 2 });
	});

	test('when the chosen version cannot be loaded the conflict stays open and both copies remain', async () => {
		const id = await startConflict();
		failNextLoad = true;
		await service.resolveConflict(id, 'external');
		assert.deepStrictEqual([resolved.length, shown.length, delaysOf(screen).a, backups().length], [0, 2, 9, 2]);
		await service.resolveConflict(id, 'external');
		assert.strictEqual(resolved.length, 1);
	});

	for (const when of ['before validation', 'while waiting for the choice'] as const) {
		test(`closing the editor ${when} asks again after reopening`, async () => {
			externalWrite(program({ a: 1, b: 2 }));
			await edit({ a: 9, b: 1 });
			if (when !== 'before validation') {await service.processCandidate();}
			service.dispose();
			shown = [];
			await openEditor();
			await settle();
			assert.strictEqual(shown.length, 1);
			assert.strictEqual(shown[0].editorChanges, undefined, 'the common base is unknown after reopening');
			// 載入時的自動存檔不能蓋掉使用者的那一份
			await save();
			await service.resolveConflict(shown[0].conflictId, 'editor');
			assert.deepStrictEqual([onDisk(), delaysOf(screen)], [{ a: 9, b: 1 }, { a: 9, b: 1 }]);
			assert.deepStrictEqual(backups().map(item => item.delays), [{ a: 1, b: 2 }]);
		});
	}

	test('a conflict record that points outside the backups is ignored', async () => {
		service.dispose();
		fs.mkdirSync(at('.singular-blockly'), { recursive: true });
		fs.writeFileSync(at('.singular-blockly', 'workspace-conflict.json'), JSON.stringify({ editorBackup: '../main' }));
		await openEditor();
		await settle();
		assert.deepStrictEqual([shown.length, hasRecord(), onDisk()], [0, false, { a: 1, b: 1 }]);
	});

	test('restoring a backup is not treated as an external edit', async () => {
		await edit({ a: 9, b: 1 });
		await service.replaceMainFile(async () => externalWrite(program({ a: 1, b: 1 })));
		screen = program({ a: 1, b: 1 });
		assert.strictEqual(await edit({ a: 2, b: 1 }), true);
		assert.deepStrictEqual([onDisk(), backups().length, shown.length], [{ a: 2, b: 1 }, 0, 0]);
	});

	test('a file another program creates in a new project is not overwritten', async () => {
		service.dispose();
		fs.rmSync(at('main.json'));
		service = new WorkspaceCandidateService(root, undefined, 1000, () => new Date(clock));
		services.push(service);
		service.markNewProject();
		externalWrite(program({ b: 2 }));
		assert.strictEqual(await edit({ a: 9 }), false);
		assert.deepStrictEqual([onDisk(), backups()[0].delays], [{ b: 2 }, { a: 9 }]);
	});

	test('an external write between the last check and the rename is kept', async () => {
		service.dispose();
		const files = new FileService(root);
		const write = files.writeFileAtomic.bind(files);
		let interfere = false;
		files.writeFileAtomic = async (relativePath, content, beforeReplace) => {
			if (interfere && relativePath === 'blockly/main.json') {
				interfere = false;
				externalWrite(program({ a: 1, b: 2 }));
			}
			await write(relativePath, content, beforeReplace);
		};
		await openEditor(files);
		interfere = true;
		assert.strictEqual(await edit({ a: 9, b: 1 }), false);
		assert.deepStrictEqual([onDisk(), backups()[0].delays], [{ a: 1, b: 2 }, { a: 9, b: 1 }]);
	});

	test('an older held save never replaces a newer one after the external edit is undone', async () => {
		const known = fs.readFileSync(at('main.json'));
		externalWrite(program({ a: 1, b: 2 }));
		await edit({ a: 8, b: 1 });
		fs.writeFileSync(at('main.json'), known);
		assert.strictEqual(await edit({ a: 9, b: 1 }), true);
		await (service as any).processObservedCandidate(false);
		assert.deepStrictEqual([onDisk(), backups().length, hasRecord()], [{ a: 9, b: 1 }, 0, false]);
	});
});
