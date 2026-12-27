/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import assert = require('assert');
import * as sinon from 'sinon';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it, beforeEach, afterEach } from 'mocha';
import { FileService } from '../services/fileService';
import { FSMock } from './helpers/mocks';

/** Test suite for FileService.getFileStats */
describe('File Service - getFileStats', () => {
	let fsServiceMock: any;
	let fsMock: FSMock;
	let fileService: FileService;
	const workspacePath = '/mock/workspace';
	const testFilePath = 'test/file.txt';

	beforeEach(() => {
		fsMock = new FSMock();
		fsServiceMock = {
			promises: {
				...fsMock.promises,
				stat: sinon.stub(),
			},
			existsSync: fsMock.existsSync,
			statSync: fsMock.statSync,
		};

		fileService = new FileService(workspacePath, fsServiceMock as any);
	});

	afterEach(() => {
		sinon.restore();
		fsMock.reset();
	});

	it('should return file stats for existing file', async () => {
		const fullPath = path.resolve(workspacePath, testFilePath);
		fsMock.addFile(fullPath, 'content');

		const fakeStats = {
			birthtime: new Date('2024-01-01T00:00:00Z'),
			mtime: new Date('2024-01-02T00:00:00Z'),
			size: 123,
		} as any;

		// 設置 stub 在被調用時返回 fakeStats
		(fsServiceMock.promises.stat as sinon.SinonStub).withArgs(fullPath).resolves(fakeStats);

		const stats = await fileService.getFileStats(testFilePath);

		assert(stats);
		assert(stats!.birthtime instanceof Date);
		assert.strictEqual(stats!.birthtime.toISOString(), fakeStats.birthtime.toISOString());
	});
	it('should return null for missing file', async () => {
		// 不添加檔案，使其不存在
		const stats = await fileService.getFileStats('missing.txt');

		// 驗證返回 null
		assert.strictEqual(stats, null);
	});
});

describe('File Service - listFileStats', () => {
	let root: string;

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-list-stats-'));
		fs.mkdirSync(path.join(root, 'blockly', 'backup', 'folder.json'), { recursive: true });
		fs.writeFileSync(path.join(root, 'blockly', 'backup', 'a.json'), '1');
		fs.writeFileSync(path.join(root, 'blockly', 'backup', 'b.json'), '123');
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('asks the disk once per file and never blocks on it file by file', async () => {
		const lstat = sinon.spy(fs.promises.lstat);
		const existsSync = sinon.spy(fs.existsSync);
		const service = new FileService(root, { ...fs, existsSync, promises: { ...fs.promises, lstat } } as any);

		const listed = await service.listFileStats('blockly/backup');

		assert.deepStrictEqual(listed.map(entry => [entry.name, entry.stats?.size]).sort(), [['a.json', 1], ['b.json', 3]]);
		assert.strictEqual(lstat.args.filter(([target]) => String(target).endsWith('.json')).length, 3);
		assert.strictEqual(lstat.callCount, 5, 'the two parent folders are checked once, not once per file');
		assert.strictEqual(existsSync.callCount, 1);
	});

	it('leaves out symbolic links and refuses a linked folder', async function () {
		try {
			fs.symlinkSync(path.join(root, 'blockly', 'backup', 'a.json'), path.join(root, 'blockly', 'backup', 'link.json'));
			fs.symlinkSync(path.join(root, 'blockly', 'backup'), path.join(root, 'linked'), 'dir');
		} catch {
			this.skip();
		}
		const service = new FileService(root);
		assert.deepStrictEqual((await service.listFileStats('blockly/backup')).map(entry => entry.name).sort(), ['a.json', 'b.json']);
		assert.deepStrictEqual(await service.listFileStats('linked'), []);
	});
});
