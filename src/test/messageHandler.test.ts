/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import assert = require('assert');
import * as sinon from 'sinon';
import * as path from 'path';
import * as vscode from 'vscode';
import { describe, it, before, beforeEach, after, afterEach } from 'mocha';
import { WebViewMessageHandler, _setVSCodeApi, _reset } from '../webview/messageHandler';
import { LocaleService } from '../services/localeService';
import { FileService } from '../services/fileService';
import { SettingsManager } from '../services/settingsManager';
import { VSCodeMock, FSMock } from './helpers/mocks';
import { CyberBrickUploadSettingsService } from '../services/cyberbrickUploadSettingsService';
import { MockSecretStorage, MockWorkspaceConfiguration, createCyberBrickMockContext } from './helpers/cyberbrickUploadMocks';
import { CYBERBRICK_UPLOAD_SETTINGS_KEY, CYBERBRICK_UPLOAD_SETTINGS_PROPERTY } from '../types/cyberbrickUpload';
import { createCyberBrickDevice, createCyberBrickUploadSettings, createReadyOtaStatus } from './fixtures/cyberbrickUploadFixtures';

describe('WebView Message Handler', () => {
	let fsServiceMock: any;
	let fsMock: FSMock;
	let vscodeMock: VSCodeMock;
	let messageHandler: WebViewMessageHandler;
	let panelMock: any;
	let webviewMock: any;
	let localeServiceStub: sinon.SinonStubbedInstance<LocaleService>;
	let fileServiceStub: sinon.SinonStubbedInstance<FileService>;
	let settingsManagerStub: sinon.SinonStubbedInstance<SettingsManager>;
	let workspaceStateGetStub: sinon.SinonStub;
	let workspaceStateUpdateStub: sinon.SinonStub;
	let originalFsExports: any; // 儲存原始的 fs 模組
	const extensionPath = '/mock/extension';
	const workspacePath = '/mock/workspace';

	function createDeferred<T>() {
		let resolve!: (value: T | PromiseLike<T>) => void;
		let reject!: (reason?: unknown) => void;
		const promise = new Promise<T>((res, rej) => {
			resolve = res;
			reject = rej;
		});
		return { promise, resolve, reject };
	}

	// 在測試套件開始前保存原始的 fs 模組
	before(() => {
		const fsModule = require.cache[require.resolve('fs')];
		if (fsModule) {
			originalFsExports = fsModule.exports;
		}
	});

	// 在測試套件結束後確保恢復原始的 fs 模組
	after(() => {
		const fsModule = require.cache[require.resolve('fs')];
		if (fsModule && originalFsExports) {
			fsModule.exports = originalFsExports;
		}
	});

	// 在每個測試之前設置環境
	beforeEach(() => {
		// 準備 vscode 模擬物件
		vscodeMock = new VSCodeMock();
		vscodeMock.workspace.workspaceFolders = [{ uri: { fsPath: workspacePath } }];

		// 注入 VSCode mock
		_setVSCodeApi(vscodeMock as any);

		// 建立檔案系統模擬
		fsMock = new FSMock();
		// 替換原始的 fs 模組
		fsServiceMock = {
			promises: fsMock.promises,
			existsSync: fsMock.existsSync,
			statSync: fsMock.statSync,
			readFileSync: fsMock.readFileSync,
		};

		// 直接將 fs 模組設為模擬物件
		const fsModule = require.cache[require.resolve('fs')];
		if (fsModule) {
			// 只在第一次時儲存原始的 fs 模組 (before hook 中已保存)
			fsModule.exports = fsServiceMock;
		}

		// 創建 WebView mock
		webviewMock = {
			postMessage: sinon.stub().resolves(),
		};

		// 創建面板 mock
		panelMock = {
			webview: webviewMock,
			reveal: sinon.stub(),
		};

		// 建立 LocaleService stub
		localeServiceStub = sinon.createStubInstance(LocaleService);
		// 配置按鈕文字的回傳值，使用英文 fallback
		localeServiceStub.getLocalizedMessage.callsFake(async (key: string, fallback?: string) => {
			// 若有提供 fallback，則回傳 fallback 值（模擬 LocaleService 的 fallback 行為）
			if (fallback !== undefined) {
				return fallback;
			}
			return 'Localized Message';
		});

		// 建立 FileService stub
		fileServiceStub = sinon.createStubInstance(FileService);

		// 建立 SettingsManager stub
		settingsManagerStub = sinon.createStubInstance(SettingsManager);
		settingsManagerStub.getTheme.resolves('light');
		settingsManagerStub.getLanguage.resolves('auto');
		settingsManagerStub.resolveLanguage.returns('en');
		settingsManagerStub.readSetting.resolves('__unset__');
		settingsManagerStub.updateTheme.resolves();
		settingsManagerStub.updateLanguage.resolves();
		workspaceStateGetStub = sinon.stub().returns(undefined);
		workspaceStateUpdateStub = sinon.stub().resolves();

		// 初始化訊息處理器，注入所有 stubs
		messageHandler = new WebViewMessageHandler(
			{
				extensionPath,
				workspaceState: {
					get: workspaceStateGetStub,
					update: workspaceStateUpdateStub,
				},
			} as any,
			panelMock,
			localeServiceStub as any,
			fileServiceStub as any,
			settingsManagerStub as any
		);
	});

	// 在每個測試之後還原環境
	afterEach(() => {
		// 還原預設值
		_reset();

		// 還原原始的 fs 模組
		const fsModule = require.cache[require.resolve('fs')];
		if (fsModule && originalFsExports) {
			fsModule.exports = originalFsExports;
		}

		// 清理
		sinon.restore();
		fsMock.reset();
	});

	it('should handle log messages', async () => {
		// 建立日誌訊息
		const logMessage = {
			command: 'log',
			source: 'test',
			level: 'info',
			message: 'Test log message',
		};

		// 執行測試
		await messageHandler.handleMessage(logMessage);

		// 無法直接測試 log 函數的呼叫，但可以確保沒有拋出錯誤
	});

	it('should handle update code message', async () => {
		// 準備測試
		fileServiceStub.createDirectory.resolves();
		fileServiceStub.writeFile.resolves();

		// 建立更新程式碼訊息
		const updateCodeMessage = {
			command: 'updateCode',
			code: '// Test Arduino Code',
		};

		// 執行測試
		await messageHandler.handleMessage(updateCodeMessage);

		// 驗證檔案操作
		assert(fileServiceStub.createDirectory.calledWith('src'));
		assert(fileServiceStub.writeFile.calledWith('src/main.cpp', '// Test Arduino Code'));
	});

	it('should handle update board message', async () => {
		// 準備測試
		fileServiceStub.fileExists.returns(false);
		fileServiceStub.writeFile.resolves();

		// 建立更新板子訊息
		const updateBoardMessage = {
			command: 'updateBoard',
			board: 'arduino:avr:uno',
		};

		// 重置並重新配置 postMessage stub
		webviewMock.postMessage.reset();
		webviewMock.postMessage.callsFake((message: any) => {
			if (message.command === 'getBoardConfig') {
				// 模擬 WebView 的回應
				setTimeout(() => {
					messageHandler.handleMessage({
						command: 'boardConfigResult',
						messageId: message.messageId,
						config: '[env:arduino_uno]\nplatform = atmelavr\nboard = uno\nframework = arduino',
					});
				}, 10);
			}
			return Promise.resolve();
		});

		// 執行測試
		await messageHandler.handleMessage(updateBoardMessage);

		// 驗證檔案寫入
		assert(fileServiceStub.writeFile.called);
		const writeArgs = fileServiceStub.writeFile.getCall(0).args;
		assert.strictEqual(writeArgs[0], 'platformio.ini');
	});

	it('should handle save workspace message', async () => {
		// 準備測試
		fileServiceStub.createDirectory.resolves();
		fileServiceStub.writeFileAtomic.resolves();
		fileServiceStub.fileExists.returns(false); // 首次儲存，main.json 不存在

		// 建立儲存工作區訊息（使用有效的方塊資料）
		const saveWorkspaceMessage = {
			command: 'saveWorkspace',
			state: { blocks: { languageVersion: 0, blocks: [{ type: 'controls_if', id: 'test1' }] } },
			board: 'arduino:avr:uno',
		};

		// 執行測試
		await messageHandler.handleMessage(saveWorkspaceMessage);

		// 驗證檔案操作
		assert(fileServiceStub.createDirectory.calledWith('blockly'));
		assert.strictEqual(fileServiceStub.writeFileAtomic.callCount, 2);

		const writeArgs = fileServiceStub.writeFileAtomic.getCall(0).args;
		assert.strictEqual(writeArgs[0], path.join('blockly', 'main.json'));
		assert.deepStrictEqual(JSON.parse(writeArgs[1] as string), {
			workspace: { blocks: { languageVersion: 0, blocks: [{ type: 'controls_if', id: 'test1' }] } },
			board: 'arduino:avr:uno',
		});
		assert.strictEqual(fileServiceStub.writeFileAtomic.getCall(1).args[0], path.join('blockly', 'main.json.bak'));
	});

	it('should save TXT virtual controls even when the Blockly workspace is otherwise empty', async () => {
		fileServiceStub.createDirectory.resolves();
		fileServiceStub.writeFileAtomic.resolves();
		fileServiceStub.fileExists.returns(false);

		const saveWorkspaceMessage = {
			command: 'saveWorkspace',
			state: { blocks: { languageVersion: 0, blocks: [] } },
			board: 'txt',
			txtVirtualControls: {
				schemaVersion: 1,
				canvas: { mode: 'running' },
				controls: [
					{
						stableId: 'btn-1',
						displayName: 'Start',
						identifier: 'start',
						kind: 'button',
						position: { x: 24, y: 36 },
						size: { width: 120, height: 48 },
						style: { backgroundColor: '#0288d1', textColor: '#ffffff' },
					},
				],
			},
		};

		await messageHandler.handleMessage(saveWorkspaceMessage);

		assert.strictEqual(fileServiceStub.writeFileAtomic.callCount, 2);
		const saveData = JSON.parse(fileServiceStub.writeFileAtomic.getCall(0).args[1] as string) as {
			board: string;
			txtVirtualControls: unknown;
		};
		assert.strictEqual(saveData.board, 'txt');
		assert.deepStrictEqual(saveData.txtVirtualControls, {
			schemaVersion: 1,
			canvas: { mode: 'editing' },
			controls: [
				{
					stableId: 'btn-1',
					displayName: 'Start',
					identifier: 'start',
					kind: 'button',
					position: { x: 24, y: 36 },
					size: { width: 120, height: 48 },
					style: { backgroundColor: '#0288d1', textColor: '#ffffff' },
				},
			],
		});
	});

	it('should handle request initial state message', async () => {
		// 準備測試
		const savedState = {
			workspace: { blocks: [] },
			board: 'arduino:avr:uno',
		};

		fileServiceStub.fileExists.returns(true);
		fileServiceStub.readJsonFile.resolves(savedState);
		fileServiceStub.readBuffer.resolves(Buffer.from(JSON.stringify(savedState)));
		settingsManagerStub.getAutoBackupInterval.resolves(5);
		settingsManagerStub.getTheme.resolves('dark');
		settingsManagerStub.getLanguage.resolves('auto');
		settingsManagerStub.resolveLanguage.returns('en');

		// 建立請求初始狀態訊息
		const requestMessage = {
			command: 'requestInitialState',
		};

		// 執行測試
		await messageHandler.handleMessage(requestMessage);

		// 驗證回應 - 應該被調用兩次(init + autoBackupSettingsResponse)
		assert(webviewMock.postMessage.called);

		// 找到 init 消息
		const initCall = webviewMock.postMessage.getCalls().find((call: any) => call.args[0].command === 'init');
		assert(initCall, 'init message should be sent');

		const messageArg = initCall.args[0];
		assert.strictEqual(messageArg.command, 'init');
		assert.deepStrictEqual(messageArg.workspace, savedState.workspace);
		assert.strictEqual(messageArg.board, savedState.board);
		assert.strictEqual(messageArg.theme, 'dark');
		assert.strictEqual(messageArg.languagePreference, 'auto');
		assert.strictEqual(messageArg.resolvedLanguage, 'en');
		assert.strictEqual(messageArg.toolbarActionsExpanded, false);
	});

	it('should restore and strictly persist the project-scoped toolbar state', async () => {
		workspaceStateGetStub.withArgs('blocklyEditor.toolbarActionsExpanded').returns(true);
		fileServiceStub.fileExists.returns(false);
		settingsManagerStub.getAutoBackupInterval.resolves(5);

		await messageHandler.handleMessage({ command: 'requestInitialState' });

		const initCall = webviewMock.postMessage.getCalls().find((call: any) => call.args[0].command === 'init');
		assert(initCall, 'init message should be sent');
		assert.strictEqual(initCall.args[0].toolbarActionsExpanded, true);

		await messageHandler.handleMessage({ command: 'toolbarActionsStateChanged', expanded: false });
		assert.deepStrictEqual(
			workspaceStateUpdateStub.lastCall.args,
			['blocklyEditor.toolbarActionsExpanded', false]
		);

		workspaceStateUpdateStub.resetHistory();
		await messageHandler.handleMessage({ command: 'toolbarActionsStateChanged', expanded: true, extra: 'rejected' });
		await messageHandler.handleMessage({ command: 'toolbarActionsStateChanged', expanded: 'true' });
		assert.strictEqual(workspaceStateUpdateStub.callCount, 0);
	});

	it('should include TXT virtual controls in the init payload for TXT workspaces', async () => {
		const savedState = {
			workspace: { blocks: [] },
			board: 'txt',
			txtVirtualControls: {
				schemaVersion: 1,
				canvas: { mode: 'editing' },
				controls: [
					{
						stableId: 'btn-1',
						displayName: 'Kick',
						identifier: 'kick',
						kind: 'button',
						position: { x: 12, y: 16 },
						size: { width: 108, height: 48 },
						style: { backgroundColor: '#ff8f00', textColor: '#ffffff' },
					},
				],
			},
		};

		fileServiceStub.fileExists.returns(true);
		fileServiceStub.readJsonFile.resolves(savedState);
		fileServiceStub.readBuffer.resolves(Buffer.from(JSON.stringify(savedState)));
		settingsManagerStub.getAutoBackupInterval.resolves(5);
		settingsManagerStub.getTheme.resolves('dark');
		settingsManagerStub.getLanguage.resolves('auto');
		settingsManagerStub.resolveLanguage.returns('en');

		await messageHandler.handleMessage({ command: 'requestInitialState' });

		const initCall = webviewMock.postMessage.getCalls().find((call: any) => call.args[0].command === 'init');
		assert(initCall, 'init message should be sent');
		assert.deepStrictEqual(initCall.args[0].txtVirtualControls, savedState.txtVirtualControls);
	});

	it('should switch TXT virtual controls to running as soon as a session is prepared', async () => {
		const runtimeServiceStub = {
			createSession: sinon.stub().resolves({ sessionId: 'session-1', mode: 'running', runtimeUrl: 'http://127.0.0.1:8081' }),
			syncSnapshot: sinon.stub().resolves(),
			clearSession: sinon.stub().resolves(),
		};
		const txtUploaderStub = {
			upload: sinon.stub().callsFake(async (_code: string, onProgress?: (progress: any) => void) => {
				onProgress?.({ stage: 'uploading', progress: 40, message: 'Uploading program...' });
				return { success: true, duration: 25 };
			}),
			stopExecution: sinon.stub().resolves(),
		};

		(messageHandler as any).txtVirtualControlRuntimeService = runtimeServiceStub;
		(messageHandler as any).txtUploader = txtUploaderStub;

		const txtUploadMessage = {
			command: 'txtUpload',
			code: 'if _txt_virtual_button_state("btn-1"):\n    print("hello")',
			board: 'txt',
			txtVirtualControls: {
				schemaVersion: 1,
				canvas: { mode: 'editing' },
				controls: [
					{
						stableId: 'btn-1',
						displayName: 'Start',
						identifier: 'start',
						kind: 'button',
						position: { x: 24, y: 36 },
						size: { width: 120, height: 48 },
						style: { backgroundColor: '#0288d1', textColor: '#ffffff' },
					},
				],
			},
			virtualControlPreflight: {
				valid: true,
				invalidReferences: [],
			},
		};

		await messageHandler.handleMessage(txtUploadMessage);

		const runningStateCall = webviewMock.postMessage
			.getCalls()
			.find((call: any) => call.args[0].command === 'txtVirtualControlsExecutionStateChanged' && call.args[0].mode === 'running');

		assert(runningStateCall, 'running state should be posted before execution completes');
		assert.strictEqual(runningStateCall.args[0].sessionId, 'session-1');
		assert(runtimeServiceStub.createSession.calledOnce);
		assert(runtimeServiceStub.syncSnapshot.calledOnce);
		assert(txtUploaderStub.upload.calledOnce);
	});

	it('should not start TXT virtual control runtime when code does not reference any virtual buttons', async () => {
		const runtimeServiceStub = {
			createSession: sinon.stub().rejects(new Error('runtime should not start')),
			syncSnapshot: sinon.stub().resolves(),
			clearSession: sinon.stub().resolves(),
		};
		const txtUploaderStub = {
			upload: sinon.stub().callsFake(async (_code: string, onProgress?: (progress: any) => void) => {
				onProgress?.({ stage: 'executing', progress: 60, message: 'Starting program execution...' });
				return { success: true, duration: 25 };
			}),
			stopExecution: sinon.stub().resolves(),
		};

		(messageHandler as any).txtVirtualControlRuntimeService = runtimeServiceStub;
		(messageHandler as any).txtUploader = txtUploaderStub;

		const txtUploadMessage = {
			command: 'txtUpload',
			code: 'print("hello")',
			board: 'txt',
			txtVirtualControls: {
				schemaVersion: 1,
				canvas: { mode: 'editing' },
				controls: [
					{
						stableId: 'btn-1',
						displayName: 'Start',
						identifier: 'start',
						kind: 'button',
						position: { x: 24, y: 36 },
						size: { width: 120, height: 48 },
						style: { backgroundColor: '#0288d1', textColor: '#ffffff' },
					},
				],
			},
			virtualControlPreflight: {
				valid: true,
				invalidReferences: [],
			},
		};

		await messageHandler.handleMessage(txtUploadMessage);

		assert.strictEqual(runtimeServiceStub.createSession.called, false, 'runtime should not start when code has no virtual button helper calls');
		assert.strictEqual(runtimeServiceStub.syncSnapshot.called, false, 'no runtime snapshot should be sent when runtime is unused');
		assert(txtUploaderStub.upload.calledOnce);

		const runningStateCall = webviewMock.postMessage
			.getCalls()
			.find((call: any) => call.args[0].command === 'txtVirtualControlsExecutionStateChanged' && call.args[0].mode === 'running');
		assert(runningStateCall, 'virtual controls panel should still leave editing mode while the TXT program runs');
		assert.strictEqual('sessionId' in runningStateCall.args[0], false, 'running state should not carry a session id when runtime is not needed');

		const runtimeErrorCall = webviewMock.postMessage
			.getCalls()
			.find((call: any) => call.args[0].command === 'txtVirtualControlsRuntimeError');
		assert.strictEqual(runtimeErrorCall, undefined, 'runtime error should not be posted when runtime is unused');
	});

	it('should ignore stale TXT stop completion after a new upload operation starts', async () => {
		const firstUpload = createDeferred<{ success: boolean; duration: number }>();
		const secondUpload = createDeferred<{ success: boolean; duration: number }>();
		const firstUploadStarted = createDeferred<void>();
		const secondUploadStarted = createDeferred<void>();
		const stopExecution = createDeferred<void>();
		const runtimeServiceStub = {
			createSession: sinon.stub(),
			syncSnapshot: sinon.stub().resolves(),
			clearSession: sinon.stub().resolves(),
		};
		runtimeServiceStub.createSession
			.onFirstCall().resolves({ sessionId: 'session-old', mode: 'running', runtimeUrl: 'http://127.0.0.1:8081' })
			.onSecondCall().resolves({ sessionId: 'session-new', mode: 'running', runtimeUrl: 'http://127.0.0.1:8081' });

		const txtUploaderStub = {
			upload: sinon.stub(),
			stopExecution: sinon.stub().callsFake(async () => stopExecution.promise),
		};
		txtUploaderStub.upload
			.onFirstCall()
			.callsFake(async (_code: string, onProgress?: (progress: any) => void) => {
				onProgress?.({ stage: 'executing', progress: 60, message: 'Starting old program execution...' });
				firstUploadStarted.resolve();
				return firstUpload.promise;
			})
			.onSecondCall()
			.callsFake(async (_code: string, onProgress?: (progress: any) => void) => {
				onProgress?.({ stage: 'executing', progress: 60, message: 'Starting new program execution...' });
				secondUploadStarted.resolve();
				return secondUpload.promise;
			});

		(messageHandler as any).txtVirtualControlRuntimeService = runtimeServiceStub;
		(messageHandler as any).txtUploader = txtUploaderStub;

		const createUploadMessage = (operationId: string) => ({
			command: 'txtUpload',
			operationId,
			code: 'if _txt_virtual_button_state("btn-1"):\n    print("hello")',
			board: 'txt',
			txtVirtualControls: {
				schemaVersion: 1,
				canvas: { mode: 'editing' },
				controls: [
					{
						stableId: 'btn-1',
						displayName: 'Start',
						identifier: 'start',
						kind: 'button',
						position: { x: 24, y: 36 },
						size: { width: 120, height: 48 },
						style: { backgroundColor: '#0288d1', textColor: '#ffffff' },
					},
				],
			},
			virtualControlPreflight: {
				valid: true,
				invalidReferences: [],
			},
		});

		const firstUploadPromise = messageHandler.handleMessage(createUploadMessage('op-old'));
		await firstUploadStarted.promise;

		const stopPromise = messageHandler.handleMessage({ command: 'txtStopExecution', operationId: 'op-old' });
		assert(txtUploaderStub.stopExecution.calledOnce, 'stop request should be in flight before the old upload resolves');

		firstUpload.resolve({ success: true, duration: 12 });
		await firstUploadPromise;

		const oldUploadResult = webviewMock.postMessage
			.getCalls()
			.find((call: any) => call.args[0].command === 'txtUploadResult' && call.args[0].operationId === 'op-old');
		assert.strictEqual(oldUploadResult, undefined, 'old upload completion should wait for the stop flow instead of resetting the UI');

		const secondUploadPromise = messageHandler.handleMessage(createUploadMessage('op-new'));
		await secondUploadStarted.promise;

		const newRunningIndex = webviewMock.postMessage
			.getCalls()
			.findIndex((call: any) =>
				call.args[0].command === 'txtVirtualControlsExecutionStateChanged' &&
				call.args[0].mode === 'running' &&
				call.args[0].operationId === 'op-new'
			);
		assert(newRunningIndex >= 0, 'new upload should enter running mode');

		stopExecution.resolve();
		await stopPromise;

		const messagesAfterNewRun = webviewMock.postMessage.getCalls().slice(newRunningIndex + 1).map((call: any) => call.args[0]);
		assert.strictEqual(
			messagesAfterNewRun.some((message: any) =>
				message.command === 'txtVirtualControlsExecutionStateChanged' &&
				message.mode === 'editing' &&
				message.operationId === 'op-old'
			),
			false,
			'old stop completion must not switch virtual controls back to editing after a new run starts'
		);
		assert.strictEqual(
			messagesAfterNewRun.some((message: any) => message.command === 'txtExecutionStopped' && message.operationId === 'op-old'),
			false,
			'old stop completion must not publish a stopped event after a new run starts'
		);

		secondUpload.resolve({ success: true, duration: 34 });
		await secondUploadPromise;

		const newUploadResult = webviewMock.postMessage
			.getCalls()
			.find((call: any) => call.args[0].command === 'txtUploadResult' && call.args[0].operationId === 'op-new');
		assert(newUploadResult, 'new upload result should still be delivered normally');
	});

	it('should clear TXT stopping operation when stopExecution rejects', async () => {
		const upload = createDeferred<{ success: boolean; duration: number }>();
		const uploadStarted = createDeferred<void>();
		const txtUploaderStub = {
			upload: sinon.stub().callsFake(async (_code: string, onProgress?: (progress: any) => void) => {
				onProgress?.({ stage: 'executing', progress: 60, message: 'Starting program execution...' });
				uploadStarted.resolve();
				return upload.promise;
			}),
			stopExecution: sinon.stub().rejects(new Error('password lookup failed')),
		};
		(messageHandler as any).txtUploader = txtUploaderStub;

		const uploadPromise = messageHandler.handleMessage({
			command: 'txtUpload',
			operationId: 'op-stop-fails',
			code: 'print("hello")',
			board: 'txt',
			txtVirtualControls: {
				schemaVersion: 1,
				canvas: { mode: 'editing' },
				controls: [],
			},
			virtualControlPreflight: {
				valid: true,
				invalidReferences: [],
			},
		});
		await uploadStarted.promise;

		await messageHandler.handleMessage({ command: 'txtStopExecution', operationId: 'op-stop-fails' });

		assert.strictEqual(
			(messageHandler as any).stoppingTxtExecutionOperationIds.has('op-stop-fails'),
			false,
			'stopping operation id should be cleared even when stopExecution rejects'
		);
		assert(
			webviewMock.postMessage
				.getCalls()
				.some((call: any) => call.args[0].command === 'txtExecutionStopped' && call.args[0].operationId === 'op-stop-fails'),
			'WebView should still receive a stopped notification so the TXT UI can reset'
		);
		assert(
			webviewMock.postMessage
				.getCalls()
				.some((call: any) => call.args[0].command === 'txtTestResume' && call.args[0].operationId === 'op-stop-fails'),
			'Test Panel polling should resume after a failed stop attempt'
		);

		upload.resolve({ success: true, duration: 12 });
		await uploadPromise;

		const staleUploadResult = webviewMock.postMessage
			.getCalls()
			.find((call: any) => call.args[0].command === 'txtUploadResult' && call.args[0].operationId === 'op-stop-fails');
		assert.strictEqual(staleUploadResult, undefined, 'stopped upload completion should remain ignored after stop failure cleanup');
	});

	it('handles Blockly prompt request IDs and cancellation', async () => {
		vscodeMock.window.showInputBox.resolves(undefined);

		await messageHandler.handleMessage({
			command: 'blocklyDialogPrompt',
			requestId: 'dlg-prompt-1',
			message: 'Variable name',
			defaultValue: 'speed',
			board: 'arduino_uno',
		});

		assert(vscodeMock.window.showInputBox.calledOnce);
		assert.deepStrictEqual(webviewMock.postMessage.lastCall.args[0], {
			command: 'blocklyDialogPromptResult',
			requestId: 'dlg-prompt-1',
			value: null,
		});
	});

	it('applies board-aware validation to Blockly prompts', async () => {
		(vscodeMock as any).InputBoxValidationSeverity = { Info: 1, Warning: 2, Error: 3 };
		vscodeMock.window.showInputBox.callsFake(async (options: any) => {
			const invalid = await options.validateInput('1motor');
			assert.strictEqual(invalid.severity, 3);
			return '  馬達  ';
		});

		await messageHandler.handleMessage({
			command: 'blocklyDialogPrompt',
			requestId: 'dlg-cyberbrick-1',
			message: 'Variable name',
			defaultValue: '',
			board: 'cyberbrick',
		});

		assert.strictEqual(webviewMock.postMessage.lastCall.args[0].value, '馬達');
	});

	it('rejects malformed Blockly dialog payloads without opening host UI', async () => {
		await messageHandler.handleMessage({
			command: 'blocklyDialogPrompt',
			requestId: '<script>',
			message: 'Name',
			defaultValue: '',
			board: 'arduino_uno',
			extra: true,
		});
		await messageHandler.handleMessage({
			command: 'blocklyDialogConfirm',
			requestId: 'dlg-confirm-invalid',
			message: '',
		});

		assert.strictEqual(vscodeMock.window.showInputBox.called, false);
		assert.strictEqual(vscodeMock.window.showWarningMessage.called, false);
		assert.strictEqual(webviewMock.postMessage.called, false);
	});

	it('handles Blockly confirm cancellation with the matching request ID', async () => {
		vscodeMock.window.showWarningMessage.resolves('Cancel');

		await messageHandler.handleMessage({
			command: 'blocklyDialogConfirm',
			requestId: 'dlg-confirm-1',
			message: 'Delete?',
		});

		assert.deepStrictEqual(webviewMock.postMessage.lastCall.args[0], {
			command: 'blocklyDialogConfirmResult',
			requestId: 'dlg-confirm-1',
			confirmed: false,
		});
	});

	it('no longer opens VS Code prompts for retired confirmation messages', async () => {
		for (const command of ['confirmDialog', 'confirmDeleteVariable', 'confirmBlockPackChange']) {
			await messageHandler.handleMessage({ command, message: 'Delete?', variableName: 'v', requestId: 'r1', kind: 'remove', packName: 'p', affectedBlocks: 1 });
		}
		assert(vscodeMock.window.showWarningMessage.notCalled);
	});

	it('ignores a sample load over existing blocks that the editor did not confirm', async () => {
		await messageHandler.handleMessage({ command: 'loadSelectedSampleRequest', filename: 'missing.json', hasBlocks: true });
		assert(vscodeMock.window.showWarningMessage.notCalled);
		assert(webviewMock.postMessage.notCalled);
	});

	it('loads a sample without a VS Code prompt once the editor confirmed in the page', async () => {
		await messageHandler.handleMessage({ command: 'loadSelectedSampleRequest', filename: 'missing.json', hasBlocks: true, confirmed: true });
		assert(!vscodeMock.window.showWarningMessage.calledWithMatch(sinon.match.string, sinon.match.any, sinon.match.any));
	});

	it('should handle update theme message', async () => {
		// 建立更新主題訊息
		const themeMessage = {
			command: 'updateTheme',
			theme: 'dark',
		};

		// 執行測試
		await messageHandler.handleMessage(themeMessage);

		// 驗證主題設定更新
		assert(settingsManagerStub.updateTheme.calledOnce);
		assert(settingsManagerStub.updateTheme.calledWith('dark'));
	});

	it('should handle update language message', async () => {
		settingsManagerStub.resolveLanguage.withArgs('ja').returns('ja');

		const languageMessage = {
			command: 'updateLanguage',
			language: 'ja',
		};

		await messageHandler.handleMessage(languageMessage);

		assert(settingsManagerStub.updateLanguage.calledOnce);
		assert(settingsManagerStub.updateLanguage.calledWith('ja'));

		const response = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(response.command, 'languageUpdated');
		assert.strictEqual(response.languagePreference, 'ja');
		assert.strictEqual(response.resolvedLanguage, 'ja');
	});

	it('should fall back to auto when updateLanguage fails', async () => {
		settingsManagerStub.updateLanguage.onFirstCall().rejects(new Error('Invalid language'));
		settingsManagerStub.updateLanguage.onSecondCall().resolves();

		const languageMessage = {
			command: 'updateLanguage',
			language: 'invalid-lang',
		};

		await messageHandler.handleMessage(languageMessage);

		assert.strictEqual(settingsManagerStub.updateLanguage.callCount, 2);
		assert(settingsManagerStub.updateLanguage.firstCall.calledWith('invalid-lang'));
		assert(settingsManagerStub.updateLanguage.secondCall.calledWith('auto'));
		assert(settingsManagerStub.resolveLanguage.calledWith('auto'));

		const response = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(response.command, 'languageUpdated');
		assert.strictEqual(response.languagePreference, 'auto');
		assert.strictEqual(response.resolvedLanguage, 'en');
	});

	it('should handle showToast message types', async () => {
		const baseMessage = { command: 'showToast', message: 'Hello' };

		await messageHandler.handleMessage({ ...baseMessage, type: 'error' });
		assert(vscodeMock.window.showErrorMessage.calledOnceWith('Hello'));
		vscodeMock.window.showErrorMessage.resetHistory();

		await messageHandler.handleMessage({ ...baseMessage, type: 'warning' });
		assert(vscodeMock.window.showWarningMessage.calledOnceWith('Hello'));
		vscodeMock.window.showWarningMessage.resetHistory();

		await messageHandler.handleMessage({ ...baseMessage });
		assert(vscodeMock.window.showInformationMessage.calledOnceWith('Hello'));
	});

	describe('CyberBrick upload settings messages', () => {
		function createCyberBrickMessageHandler(initialSettings?: unknown, extras?: { provisioningService?: any; otaUploader?: any }) {
			const secrets = new MockSecretStorage();
			const configuration = new MockWorkspaceConfiguration();
			if (initialSettings !== undefined) {
				configuration.values.set(CYBERBRICK_UPLOAD_SETTINGS_KEY, initialSettings);
			}
			const context = createCyberBrickMockContext(secrets);
			const service = new CyberBrickUploadSettingsService(context, vscode.Uri.file(workspacePath), {
				configuration,
				now: () => new Date('2026-01-20T12:00:00.000Z'),
			});
			messageHandler = new WebViewMessageHandler(
				context,
				panelMock,
				localeServiceStub as any,
				fileServiceStub as any,
				settingsManagerStub as any,
				service,
				extras?.provisioningService,
				extras?.otaUploader
			);
			webviewMock.postMessage.resetHistory();
			return { configuration, secrets };
		}

		it('loads default USB mode for a new CyberBrick project', async () => {
			createCyberBrickMessageHandler();

			await messageHandler.handleMessage({
				command: 'cyberbrickUploadSettingsLoad',
				requestId: 'settings-load-1',
				payload: { board: 'cyberbrick' },
			});

			const response = webviewMock.postMessage.firstCall.args[0];
			assert.strictEqual(response.command, 'cyberbrickUploadSettingsLoaded');
			assert.strictEqual(response.requestId, 'settings-load-1');
			assert.strictEqual(response.success, true);
			assert.strictEqual(response.payload.settings.schemaVersion, 2);
			assert.deepStrictEqual(response.payload.settings.pairedDevices, []);
		});

		it('remembers the Wi-Fi address a USB upload saw for a paired CyberBrick (spec 081)', async () => {
			const device = createCyberBrickDevice({ lastKnownIp: '192.168.50.151' });
			const { configuration } = createCyberBrickMessageHandler(
				createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId })
			);

			await messageHandler.rememberObservedCyberBrickNetwork({ deviceId: device.deviceId, ipAddress: '192.168.0.174' });

			const saved = (configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_PROPERTY) ?? configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_KEY)) as any;
			assert.strictEqual(saved.pairedDevices[0].lastKnownIp, '192.168.0.174');
			assert.strictEqual(saved.primaryDeviceId, device.deviceId);
			assert.strictEqual(webviewMock.postMessage.called, false, 'the observed address is not sent to the webview');
		});

		it('ignores a USB-observed address from a board that is not paired', async () => {
			const device = createCyberBrickDevice({ lastKnownIp: '192.168.50.151' });
			const initial = createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId });
			const { configuration } = createCyberBrickMessageHandler(initial);

			await messageHandler.rememberObservedCyberBrickNetwork({ deviceId: 'someone-else', ipAddress: '192.168.0.174' });

			const saved = (configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_PROPERTY) ?? configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_KEY)) as any;
			assert.strictEqual(saved.pairedDevices.length, 1);
			assert.strictEqual(saved.pairedDevices[0].lastKnownIp, '192.168.50.151');
		});

		it('saves upload mode without exposing secrets in the response', async () => {
			const device = createCyberBrickDevice();
			const { secrets } = createCyberBrickMessageHandler(
				createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId })
			);
			await secrets.store('unrelated-secret-key', 'super-secret-token');

			await messageHandler.handleMessage({
				command: 'cyberbrickUploadSettingsSave',
				requestId: 'settings-save-1',
				payload: { primaryDeviceId: device.deviceId },
			});

			const response = webviewMock.postMessage.firstCall.args[0];
			assert.strictEqual(response.command, 'cyberbrickUploadSettingsSaved');
			assert.strictEqual(response.success, true);
			assert.strictEqual(JSON.stringify(response).includes('super-secret-token'), false);
		});

		it('renames a paired CyberBrick on this computer without changing the Wi-Fi upload target', async () => {
			const deviceA = createCyberBrickDevice({ deviceId: 'cyberbrick-aaaa1111', friendlyName: 'CyberBrick 1111' });
			const deviceB = createCyberBrickDevice({ deviceId: 'cyberbrick-bbbb2222', friendlyName: 'CyberBrick 2222' });
			const { configuration } = createCyberBrickMessageHandler(
				createCyberBrickUploadSettings({ pairedDevices: [deviceA, deviceB], primaryDeviceId: deviceB.deviceId })
			);

			await messageHandler.handleMessage({
				command: 'cyberbrickUploadSettingsSave',
				requestId: 'rename-1',
				payload: { pairedDeviceUpdates: [{ deviceId: deviceA.deviceId, friendlyName: '  小明的\u0007車\n  ' }] },
			});

			const response = webviewMock.postMessage.firstCall.args[0];
			assert.strictEqual(response.command, 'cyberbrickUploadSettingsSaved');
			assert.strictEqual(response.success, true);
			const saved = (configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_PROPERTY) ?? configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_KEY)) as any;
			assert.strictEqual(saved.primaryDeviceId, deviceB.deviceId, 'renaming keeps the current Wi-Fi upload target');
			assert.strictEqual(saved.pairedDevices.find((d: any) => d.deviceId === deviceA.deviceId).friendlyName, '小明的 車');
			assert.strictEqual(saved.pairedDevices.find((d: any) => d.deviceId === deviceB.deviceId).friendlyName, 'CyberBrick 2222');
		});

		it('clears a CyberBrick name back to the default and caps long names', async () => {
			const deviceA = createCyberBrickDevice({ deviceId: 'cyberbrick-aaaa1111', friendlyName: 'Robot' });
			const deviceB = createCyberBrickDevice({ deviceId: 'cyberbrick-bbbb2222', friendlyName: 'Car' });
			const { configuration } = createCyberBrickMessageHandler(
				createCyberBrickUploadSettings({ pairedDevices: [deviceA, deviceB], primaryDeviceId: deviceA.deviceId })
			);

			await messageHandler.handleMessage({
				command: 'cyberbrickUploadSettingsSave',
				requestId: 'rename-2',
				payload: {
					pairedDeviceUpdates: [
						{ deviceId: deviceA.deviceId, friendlyName: '   ' },
						{ deviceId: deviceB.deviceId, friendlyName: 'x'.repeat(100) },
					],
				},
			});

			const saved = (configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_PROPERTY) ?? configuration.values.get(CYBERBRICK_UPLOAD_SETTINGS_KEY)) as any;
			assert.strictEqual(saved.pairedDevices.find((d: any) => d.deviceId === deviceA.deviceId).friendlyName, 'CyberBrick 1111');
			assert.strictEqual(saved.pairedDevices.find((d: any) => d.deviceId === deviceB.deviceId).friendlyName, 'x'.repeat(40));
			assert.strictEqual(saved.primaryDeviceId, deviceA.deviceId);
		});

		it('preserves USB mode as the default branch for existing requestUpload flow', async () => {
			const { configuration } = createCyberBrickMessageHandler();

			await messageHandler.handleMessage({ command: 'cyberbrickUploadSettingsLoad', payload: { board: 'cyberbrick' } });

			assert.strictEqual(configuration.update.called, false);
			const response = webviewMock.postMessage.firstCall.args[0];
			assert.strictEqual(response.payload.settings.schemaVersion, 2);
		});

		it('lists USB ports and scans Wi-Fi without returning password fields', async () => {
			const provisioningService = {
				listUsbPorts: sinon.stub().resolves({
					ports: [{ path: '/dev/cu.usbmodem1', displayName: 'CyberBrick USB' }],
					autoDetected: '/dev/cu.usbmodem1',
				}),
				scanWifi: sinon.stub().resolves({
					port: '/dev/cu.usbmodem1',
					startedAt: '2026-01-20T12:00:00.000Z',
					completedAt: '2026-01-20T12:00:01.000Z',
					networks: [{ ssid: 'Classroom', rssi: -40 }],
				}),
			};
			createCyberBrickMessageHandler(undefined, { provisioningService });

			await messageHandler.handleMessage({ command: 'cyberbrickUsbPortsRequest', requestId: 'ports-1', payload: { filter: 'cyberbrick' } });
			await messageHandler.handleMessage({
				command: 'cyberbrickWifiScanRequest',
				requestId: 'scan-1',
				payload: { usbPort: '/dev/cu.usbmodem1' },
			});

			const messages = webviewMock.postMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0] as { command?: string });
			const portsResult = messages.find((message: { command?: string }) => message.command === 'cyberbrickUsbPortsResult') as any;
			assert.ok(portsResult);
			assert.strictEqual(portsResult.payload.autoDetected, '/dev/cu.usbmodem1');
			assert.ok(messages.some((message: { command?: string }) => message.command === 'cyberbrickWifiScanResult'));
			assert.strictEqual(JSON.stringify(messages).includes('wifiPassword'), false);
		});

		it('forwards all six provisioning milestones with request correlation and sanitized result', async () => {
			const device = createCyberBrickDevice();
			const steps = ['detect-usb', 'read-device-id', 'install-agent', 'configure-wifi', 'verify-agent', 'store-secrets'];
			const provisioningService = {
				provision: sinon.stub().callsFake(async (_payload: unknown, onProgress: Function) => {
					for (const step of steps) {
						onProgress({ step, success: true, message: 'Host-only text', deviceId: device.deviceId, wifiPassword: 'do-not-return' });
					}
					return {
						result: {
							success: true,
							status: 'succeeded',
							device,
							nextUploadMode: 'usb',
							steps: [],
							userFacingSummary: 'do-not-return',
							otaToken: 'do-not-return',
						},
						panelState: { settings: createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId }), secretPresence: {}, readiness: undefined },
					};
				}),
			};
			createCyberBrickMessageHandler(undefined, { provisioningService });

			await messageHandler.handleMessage({
				command: 'cyberbrickOtaProvisionRequest',
				requestId: 'provision-1',
				payload: { usbPort: '/dev/cu.usbmodem1', friendlyName: 'Alpha', ssid: 'Classroom', wifiPassword: 'do-not-return' },
			});

			const messages = webviewMock.postMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0] as any);
			const progressMessages = messages.filter((message: any) => message.command === 'cyberbrickOtaProvisionProgress');
			assert.deepStrictEqual(progressMessages.map((message: any) => message.payload.step), steps);
			assert(progressMessages.every((message: any) => message.requestId === 'provision-1'));
			assert(progressMessages.every((message: any) => !('message' in message.payload)));
			const resultMessage = messages.find((message: any) => message.command === 'cyberbrickOtaProvisionResult');
			assert.strictEqual(resultMessage.requestId, 'provision-1');
			assert.strictEqual(resultMessage.payload.status, 'succeeded');
			assert.strictEqual('userFacingSummary' in resultMessage.payload, false);
			assert.strictEqual(JSON.stringify(messages).includes('do-not-return'), false);
		});

		it('rejects malformed provisioning messages without calling the service', async () => {
			const provisioningService = { provision: sinon.stub() };
			createCyberBrickMessageHandler(undefined, { provisioningService });
			const validPayload = { usbPort: '/dev/cu.usbmodem1', friendlyName: 'Alpha', ssid: 'Classroom', wifiPassword: '' };
			const invalidMessages = [
				{ command: 'cyberbrickOtaProvisionRequest', payload: validPayload },
				{ command: 'cyberbrickOtaProvisionRequest', requestId: 'bad-top-level-key', payload: validPayload, unexpected: true },
				{ command: 'cyberbrickOtaProvisionRequest', requestId: '', payload: validPayload },
				{ command: 'cyberbrickOtaProvisionRequest', requestId: 'bad-null', payload: null },
				{ command: 'cyberbrickOtaProvisionRequest', requestId: 'bad-array', payload: [] },
				{ command: 'cyberbrickOtaProvisionRequest', requestId: 'bad-port', payload: { ...validPayload, usbPort: {} } },
				{ command: 'cyberbrickOtaProvisionRequest', requestId: 'bad-name', payload: { ...validPayload, friendlyName: 1 } },
				{ command: 'cyberbrickOtaProvisionRequest', requestId: 'bad-ssid', payload: { ...validPayload, ssid: '   ' } },
				{ command: 'cyberbrickOtaProvisionRequest', requestId: 'bad-password', payload: { ...validPayload, wifiPassword: [] } },
			];

			for (const invalidMessage of invalidMessages) {
				webviewMock.postMessage.resetHistory();
				await messageHandler.handleMessage(invalidMessage);
				const response = webviewMock.postMessage.lastCall.args[0];
				assert.strictEqual(response.command, 'cyberbrickOtaProvisionResult');
				assert.strictEqual(response.success, false);
				assert.strictEqual(response.error.code, 'invalid-settings');
			}
			assert.strictEqual(provisioningService.provision.called, false);
		});

		it('correlates a duplicate in-progress result without exposing the original payload', async () => {
			const provisioningService = {
				provision: sinon.stub().resolves({
					result: {
						success: false,
						status: 'failed',
						nextUploadMode: 'usb',
						steps: [],
						error: { code: 'provisioning-in-progress', message: 'Already running.', nextActions: ['Wait.'], details: 'do-not-return' },
					},
					panelState: { settings: createCyberBrickUploadSettings(), secretPresence: {} },
				}),
			};
			createCyberBrickMessageHandler(undefined, { provisioningService });

			await messageHandler.handleMessage({
				command: 'cyberbrickOtaProvisionRequest',
				requestId: 'second-request',
				payload: { usbPort: '/dev/cu.usbmodem1', friendlyName: 'Alpha', ssid: 'Classroom', wifiPassword: 'secret-value' },
			});

			const response = webviewMock.postMessage.lastCall.args[0];
			assert.strictEqual(response.requestId, 'second-request');
			assert.strictEqual(response.success, false);
			assert.strictEqual(response.error.code, 'provisioning-in-progress');
			assert.strictEqual(JSON.stringify(response).includes('secret-value'), false);
			assert.strictEqual(JSON.stringify(response).includes('do-not-return'), false);
		});

		it('checks OTA readiness and uploads without falling back to USB', async () => {
			const device = createCyberBrickDevice({ lastKnownIp: '192.168.1.50' });
			const otaUploader = {
				checkReadiness: sinon.stub().resolves(createReadyOtaStatus(device)),
				upload: sinon.stub().callsFake(async (_payload: unknown, onProgress: Function) => {
					onProgress({ operationId: 'op1', status: 'transferring', progress: 50, stageMessage: 'Uploading', remotePath: '/app/rc_main.py' });
					return {
						operationId: 'op1',
						deviceId: device.deviceId,
						friendlyName: device.friendlyName,
						startedAt: '2026-01-20T12:00:00.000Z',
						finishedAt: '2026-01-20T12:00:02.000Z',
						status: 'succeeded',
						progress: 100,
						stageMessage: 'Done',
						errorCode: null,
						userFacingSummary: 'Done',
						remotePath: '/app/rc_main.py',
					};
				}),
			};
			createCyberBrickMessageHandler(createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId }), {
				otaUploader,
			});

			await messageHandler.handleMessage({ command: 'cyberbrickOtaReadinessRequest', requestId: 'ready-1', payload: {} });
			await messageHandler.handleMessage({ command: 'cyberbrickOtaUploadRequest', requestId: 'ota-1', payload: { board: 'cyberbrick', code: 'print(1)' } });

			const messages = webviewMock.postMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0] as { command?: string });
			assert.ok(messages.some((message: { command?: string }) => message.command === 'cyberbrickOtaReadinessResult'));
			assert.ok(messages.some((message: { command?: string }) => message.command === 'cyberbrickOtaUploadProgress'));
			assert.ok(messages.some((message: { command?: string }) => message.command === 'cyberbrickOtaUploadResult'));
		});

		it('cleans OTA artifacts over USB without exposing secrets', async () => {
			const device = createCyberBrickDevice({ lastKnownIp: '192.168.1.50' });
			const provisioningService = {
				removeOtaArtifacts: sinon.stub().resolves({
					result: {
						success: true,
						deviceId: device.deviceId,
						removedAgent: true,
						removedConfig: true,
						rcMainPatched: true,
						rcMainHadBootstrap: true,
						localPairingRemoved: true,
						userFacingSummary: 'done',
					},
					panelState: { settings: createCyberBrickUploadSettings({ pairedDevices: [] }), secretPresence: {}, readiness: undefined },
				}),
			};
			createCyberBrickMessageHandler(createCyberBrickUploadSettings({ pairedDevices: [device], primaryDeviceId: device.deviceId }), {
				provisioningService,
			});

			await messageHandler.handleMessage({
				command: 'cyberbrickOtaCleanupRequest',
				requestId: 'cleanup-1',
				payload: { usbPort: '/dev/cu.usbmodem1', deviceId: device.deviceId, wifiPassword: 'do-not-return' },
			});

			const response = webviewMock.postMessage.firstCall.args[0];
			assert.strictEqual(response.command, 'cyberbrickOtaCleanupResult');
			assert.strictEqual(response.requestId, 'cleanup-1');
			assert.strictEqual(response.success, true);
			assert.strictEqual(JSON.stringify(response).includes('do-not-return'), false);
		});
	});

	it('should handle create backup message', async () => {
		// 準備測試
		fileServiceStub.fileExists.returns(true);
		fileServiceStub.createDirectory.resolves();
		fileServiceStub.copyFile.resolves();

		// 建立建立備份訊息
		const backupMessage = {
			command: 'createBackup',
			name: 'test-backup',
		};

		// 執行測試
		await messageHandler.handleMessage(backupMessage);

		// 驗證備份操作
		assert(fileServiceStub.createDirectory.calledWith(path.join('blockly', 'backup')));
		assert(fileServiceStub.copyFile.called);

		// 驗證回應
		assert(webviewMock.postMessage.calledOnce);
		const messageArg = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(messageArg.command, 'backupCreated');
		assert.strictEqual(messageArg.name, 'test-backup');
		assert.strictEqual(messageArg.success, true);
	});

	it('should handle get backup list message', async () => {
		// 準備測試
		fileServiceStub.createDirectory.resolves();
		fileServiceStub.listFiles.resolves(['backup1.json', 'backup2.json']);

		// Mock getFileStats with different dates - backup2 is newer
		fileServiceStub.getFileStats
			.onFirstCall()
			.resolves({ birthtime: new Date('2023-01-01T00:00:00Z'), size: 100 } as any)
			.onSecondCall()
			.resolves({ birthtime: new Date('2023-01-02T00:00:00Z'), size: 200 } as any);

		// 建立獲取備份列表訊息
		const listMessage = {
			command: 'getBackupList',
		};

		// 執行測試
		await messageHandler.handleMessage(listMessage);

		// 驗證列表操作
		assert(fileServiceStub.createDirectory.calledOnce);
		assert(fileServiceStub.listFiles.calledOnce);

		// 驗證回應
		assert(webviewMock.postMessage.calledOnce);
		const messageArg = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(messageArg.command, 'backupListResponse');
		assert.strictEqual(messageArg.backups.length, 2);
		// backups are sorted by date (newest first), so backup2 should be first
		assert.strictEqual(messageArg.backups[0].name, 'backup2');
		assert.strictEqual(messageArg.backups[1].name, 'backup1');
	});

	it('lists a replaced backup by its modification time, not its creation time', async () => {
		fileServiceStub.listFiles.resolves(['old.json', 'replaced.json']);
		fileServiceStub.readJsonFile.resolves({});
		fileServiceStub.getFileStats
			.onFirstCall()
			.resolves({ birthtime: new Date('2023-01-02T00:00:00Z'), mtime: new Date('2023-01-02T00:00:00Z'), size: 100 } as any)
			.onSecondCall()
			.resolves({ birthtime: new Date('2023-01-01T00:00:00Z'), mtime: new Date('2023-01-03T00:00:00Z'), size: 200 } as any);

		await messageHandler.handleMessage({ command: 'getBackupList' });

		const messageArg = webviewMock.postMessage.getCall(0).args[0];
		assert.deepStrictEqual(
			messageArg.backups.map((backup: any) => backup.name),
			['replaced', 'old']
		);
		assert.strictEqual(new Date(messageArg.backups[0].date).toISOString(), '2023-01-03T00:00:00.000Z');
	});

	it('refuses a backup delete that the editor did not confirm', async () => {
		fileServiceStub.fileExists.returns(true);

		await messageHandler.handleMessage({ command: 'deleteBackup', name: 'old-backup' });

		assert(vscodeMock.window.showWarningMessage.notCalled);
		assert(fileServiceStub.deleteFile.notCalled);
		const messageArg = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(messageArg.command, 'backupDeleted');
		assert.strictEqual(messageArg.cancelled, true);
	});

	it('deletes without a VS Code prompt once the editor confirmed in the page', async () => {
		fileServiceStub.fileExists.returns(true);
		fileServiceStub.deleteFile.resolves();

		await messageHandler.handleMessage({ command: 'deleteBackup', name: 'old-backup', confirmed: true });

		assert(vscodeMock.window.showWarningMessage.notCalled);
		assert(fileServiceStub.deleteFile.calledOnce);
		const messageArg = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(messageArg.command, 'backupDeleted');
		assert.strictEqual(messageArg.success, true);
	});

	it('deletes several backups at once after the editor confirmed, skipping unsafe names', async () => {
		fileServiceStub.fileExists.callsFake((p: string) => !p.includes('missing'));
		fileServiceStub.deleteFile.resolves();

		await messageHandler.handleMessage({ command: 'deleteBackups', names: ['a', 'auto_1', '../evil', 'missing'], confirmed: true });

		assert(vscodeMock.window.showWarningMessage.notCalled);
		assert.deepStrictEqual(
			fileServiceStub.deleteFile.getCalls().map((call: any) => call.args[0]),
			[path.join('blockly', 'backup', 'a.json'), path.join('blockly', 'backup', 'auto_1.json')]
		);
		const result = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(result.command, 'backupsDeleted');
		assert.deepStrictEqual(result.deleted, ['a', 'auto_1']);
		assert.deepStrictEqual(result.failed.map((item: any) => item.name), ['../evil', 'missing']);
	});

	it('refuses a bulk backup delete the editor did not confirm', async () => {
		fileServiceStub.fileExists.returns(true);

		await messageHandler.handleMessage({ command: 'deleteBackups', names: ['a', 'b'] });

		assert(fileServiceStub.deleteFile.notCalled);
		const result = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(result.command, 'backupsDeleted');
		assert.strictEqual(result.success, false);
	});

	it('should handle errors gracefully', async () => {
		// 準備測試 - 製造錯誤情境
		fileServiceStub.createDirectory.rejects(new Error('Test error'));

		// 建立訊息
		const message = {
			command: 'createBackup',
			name: 'error-backup',
		};

		// 執行測試
		await messageHandler.handleMessage(message);

		// 驗證錯誤處理
		assert(webviewMock.postMessage.calledOnce);
		const messageArg = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(messageArg.command, 'backupCreated');
		assert.strictEqual(messageArg.success, false);
		assert(messageArg.error.includes('Test error'));
	});

	it('should handle restore backup message', async () => {
		const clock = sinon.useFakeTimers({ now: new Date('2026-01-20T18:04:09Z') });
		const backupPath = path.join('blockly', 'backup', 'my.json');
		const mainJsonPath = path.join('blockly', 'main.json');
		const autoBackupName = 'auto_restore_20260120_180409';
		const autoBackupPath = path.join('blockly', 'backup', `${autoBackupName}.json`);

		fileServiceStub.fileExists.withArgs(backupPath).returns(true);
		fileServiceStub.fileExists.withArgs(mainJsonPath).returns(true);
		fileServiceStub.copyFile.resolves();
		fileServiceStub.readJsonFile.resolves({ workspace: {}, board: 'uno' });

		const restoreMessage = {
			command: 'restoreBackup',
			name: 'my',
			confirmed: true,
		};

		try {
			await messageHandler.handleMessage(restoreMessage);

			assert.strictEqual(fileServiceStub.copyFile.callCount, 2);
			assert.deepStrictEqual(fileServiceStub.copyFile.getCall(0).args, [mainJsonPath, autoBackupPath]);
			assert.deepStrictEqual(fileServiceStub.copyFile.getCall(1).args, [backupPath, mainJsonPath]);
			assert(webviewMock.postMessage.calledTwice);
			const loadMsg = webviewMock.postMessage.getCall(0).args[0];
			const resultMsg = webviewMock.postMessage.getCall(1).args[0];
			assert.strictEqual(loadMsg.command, 'loadWorkspace');
			assert.strictEqual(resultMsg.command, 'backupRestored');
			assert.strictEqual(resultMsg.success, true);
			assert.strictEqual(resultMsg.autoBackupName, autoBackupName);
		} finally {
			clock.restore();
		}
	});

	it('restores without a VS Code prompt once the editor confirmed in the page', async () => {
		const backupPath = path.join('blockly', 'backup', 'my.json');
		const mainJsonPath = path.join('blockly', 'main.json');
		fileServiceStub.fileExists.withArgs(backupPath).returns(true);
		fileServiceStub.fileExists.withArgs(mainJsonPath).returns(true);
		fileServiceStub.copyFile.resolves();
		fileServiceStub.readJsonFile.resolves({ workspace: {}, board: 'uno' });

		await messageHandler.handleMessage({ command: 'restoreBackup', name: 'my', confirmed: true });

		assert(vscodeMock.window.showWarningMessage.notCalled);
		assert.strictEqual(fileServiceStub.copyFile.callCount, 2);
		const resultMsg = webviewMock.postMessage.getCall(1).args[0];
		assert.strictEqual(resultMsg.command, 'backupRestored');
		assert.strictEqual(resultMsg.success, true);
	});

	it('refuses a restore that the editor did not confirm', async () => {
		const backupPath = path.join('blockly', 'backup', 'my.json');
		fileServiceStub.fileExists.withArgs(backupPath).returns(true);

		await messageHandler.handleMessage({ command: 'restoreBackup', name: 'my' });

		assert(vscodeMock.window.showWarningMessage.notCalled);
		assert(fileServiceStub.copyFile.notCalled);
		const resultMsg = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(resultMsg.command, 'backupRestored');
		assert.strictEqual(resultMsg.cancelled, true);
	});
	it('should handle preview backup message', async () => {
		const backupPath = path.join('blockly', 'backup', 'pre.json');
		fileServiceStub.fileExists.withArgs(backupPath).returns(true);
		vscodeMock.commands.executeCommand.resolves();

		const previewMessage = { command: 'previewBackup', name: 'pre' };

		await messageHandler.handleMessage(previewMessage);

		assert(vscodeMock.commands.executeCommand.calledOnce);
		const args = vscodeMock.commands.executeCommand.getCall(0).args;
		assert.strictEqual(args[0], 'singular-blockly.previewBackup');
		assert.strictEqual(args[1], path.join(workspacePath, backupPath));
	});

	it('should handle get auto backup settings message', async () => {
		const expectedInterval = 5;
		settingsManagerStub.getAutoBackupInterval.resolves(expectedInterval);

		const getMessage = { command: 'getAutoBackupSettings' };

		await messageHandler.handleMessage(getMessage);

		assert(settingsManagerStub.getAutoBackupInterval.calledOnce);
		assert(webviewMock.postMessage.calledOnce);

		const response = webviewMock.postMessage.getCall(0).args[0];
		assert.strictEqual(response.command, 'autoBackupSettingsResponse');
		assert.strictEqual(response.interval, expectedInterval);
	});

	it('should handle update auto backup settings message', async () => {
		const newInterval = 10;
		settingsManagerStub.updateAutoBackupInterval.resolves();

		const updateMessage = {
			command: 'updateAutoBackupSettings',
			interval: newInterval,
		};

		await messageHandler.handleMessage(updateMessage);

		assert(settingsManagerStub.updateAutoBackupInterval.calledOnce);
		assert(settingsManagerStub.updateAutoBackupInterval.calledWith(newInterval));
	});

	it('should handle boardConfigResult message without action', async () => {
		const boardConfigMessage = {
			command: 'boardConfigResult',
			config: { name: 'Arduino Uno' },
		};

		// boardConfigResult 不需要執行任何動作,只是接收回應
		await messageHandler.handleMessage(boardConfigMessage);

		// 驗證沒有呼叫任何 service 方法
		assert.strictEqual(webviewMock.postMessage.called, false);
		assert.strictEqual(settingsManagerStub.getAutoBackupInterval.called, false);
	});

	it('should open feedback only for the exact product-entry message', async () => {
		await messageHandler.handleMessage({ command: 'provideFeedback' });

		assert(vscodeMock.commands.executeCommand.calledOnceWith('singular-blockly.provideFeedback'));

		vscodeMock.commands.executeCommand.resetHistory();
		await messageHandler.handleMessage({ command: 'provideFeedback', payload: 'unexpected' });
		assert.strictEqual(vscodeMock.commands.executeCommand.called, false);
	});

	it('should handle unknown command with warning', async () => {
		const unknownMessage = {
			command: 'unknownCommand',
			data: 'test',
		};

		// 處理未知命令不應拋出錯誤
		await messageHandler.handleMessage(unknownMessage);

		// 驗證沒有呼叫任何 service 方法
		assert.strictEqual(webviewMock.postMessage.called, false);
	});

	// Error handling branch coverage tests
	describe('Editor code writes during an upload (spec 078)', () => {
		function stubPendingUpload() {
			const pending = createDeferred<any>();
			const upload = sinon.stub().returns(pending.promise);
			sinon.stub(messageHandler as any, 'createArduinoUploader').returns({ upload });
			const finish = () => pending.resolve({
				success: true, timestamp: '2026-11-28T00:00:00.000Z', port: 'auto', duration: 1, mode: 'upload',
			});
			return { upload, finish, fail: (error: Error) => pending.reject(error) };
		}
		const mainCppWrites = () => fileServiceStub.writeFile.getCalls()
			.filter(call => call.args[0] === 'src/main.cpp')
			.map(call => call.args[1]);

		beforeEach(() => {
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeFile.resolves();
			settingsManagerStub.syncPlatformIOSettings.resolves();
		});

		it('holds editor updates until the upload ends, then writes only the latest', async () => {
			const { upload, finish } = stubPendingUpload();
			const uploading = messageHandler.handleMessage({ command: 'requestUpload', code: 'A', board: 'esp32' });
			await new Promise(resolve => setImmediate(resolve));
			assert.ok(upload.calledOnce);

			await messageHandler.handleMessage({ command: 'updateCode', code: 'B', language: 'arduino' });
			await messageHandler.handleMessage({ command: 'updateCode', code: 'C', language: 'arduino' });
			assert.deepStrictEqual(mainCppWrites(), []);
			assert.strictEqual(settingsManagerStub.syncPlatformIOSettings.called, false);

			finish();
			await uploading;
			assert.deepStrictEqual(mainCppWrites(), ['C']);
		});

		it('writes the held update even when the upload throws', async () => {
			const { fail } = stubPendingUpload();
			const uploading = messageHandler.handleMessage({ command: 'requestUpload', code: 'A', board: 'esp32' });
			await new Promise(resolve => setImmediate(resolve));
			await messageHandler.handleMessage({ command: 'updateCode', code: 'B', language: 'arduino' });
			assert.deepStrictEqual(mainCppWrites(), []);

			fail(new Error('boom'));
			await uploading;
			assert.deepStrictEqual(mainCppWrites(), ['B']);
		});

		it('starts the upload only after an editor write already in progress has finished', async () => {
			const { upload, finish } = stubPendingUpload();
			const directory = createDeferred<void>();
			fileServiceStub.createDirectory.returns(directory.promise);
			const writing = messageHandler.handleMessage({ command: 'updateCode', code: 'B', language: 'arduino' });
			const uploading = messageHandler.handleMessage({ command: 'requestUpload', code: 'B', board: 'esp32' });
			await new Promise(resolve => setImmediate(resolve));
			assert.strictEqual(upload.called, false);

			directory.resolve();
			await writing;
			await new Promise(resolve => setImmediate(resolve));
			assert.ok(upload.calledOnce);
			finish();
			await uploading;
		});

		it('writes editor updates right away when no upload is running', async () => {
			await messageHandler.handleMessage({ command: 'updateCode', code: 'B', language: 'arduino' });
			assert.deepStrictEqual(mainCppWrites(), ['B']);
		});
	});

	describe('Arduino path-too-long result (spec 074)', () => {
		function stubUploader(error: { stage: string; message: string; errorCode?: 'path-too-long' }) {
			const upload = sinon.stub().resolves({
				success: false,
				timestamp: '2026-11-26T00:00:00.000Z',
				port: 'COM3',
				duration: 10,
				mode: 'compile-only',
				error,
			});
			sinon.stub(messageHandler as any, 'createArduinoUploader').returns({ upload });
		}

		it('forwards the path-too-long code and offers diagnostics', async () => {
			stubUploader({ stage: 'compiling', message: 'Build failed', errorCode: 'path-too-long' });
			vscodeMock.window.showErrorMessage.resolves('Check environment');

			await (messageHandler as any).handleArduinoUpload(workspacePath, { command: 'requestUpload', code: '', board: 'esp32' });
			await new Promise(resolve => setImmediate(resolve));

			const result = webviewMock.postMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0]).find((message: any) => message.command === 'uploadResult');
			assert.strictEqual(result.error.errorCode, 'path-too-long');
			assert.ok(vscodeMock.window.showErrorMessage.calledWith(sinon.match.string, 'Check environment', 'Choose shorter folder'));
			assert.ok(vscodeMock.commands.executeCommand.calledWith('singular-blockly.checkPlatformioStatus'));
		});

		it('keeps ordinary compile failures free of the path-too-long notice', async () => {
			stubUploader({ stage: 'compiling', message: 'Build failed' });

			await (messageHandler as any).handleArduinoUpload(workspacePath, { command: 'requestUpload', code: '', board: 'esp32' });
			await new Promise(resolve => setImmediate(resolve));

			const result = webviewMock.postMessage.getCalls().map((call: sinon.SinonSpyCall) => call.args[0]).find((message: any) => message.command === 'uploadResult');
			assert.strictEqual(result.error.errorCode, undefined);
			assert.strictEqual(vscodeMock.window.showErrorMessage.called, false);
		});
	});

	describe('Error Handling Branches', () => {
		it('should handle error when no workspace folder open in constructor', async () => {
			// Remove workspace folders
			vscodeMock.workspace.workspaceFolders = undefined;
			_setVSCodeApi(vscodeMock as any);

			// Should throw error when creating handler without workspace
			assert.throws(() => {
				new WebViewMessageHandler({ extensionPath } as any, panelMock, localeServiceStub as any);
			}, /No workspace folder open/);
		});

		it('should handle updateCode error when no workspace folder', async () => {
			// Remove workspace folders after handler creation
			vscodeMock.workspace.workspaceFolders = undefined;

			const updateCodeMessage = { command: 'updateCode', code: '// Test' };
			await messageHandler.handleMessage(updateCodeMessage);

			// Should show error message
			assert(vscodeMock.window.showErrorMessage.called);
		});

		it('should handle updateCode with lib_deps and build_flags', async () => {
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeFile.resolves();
			settingsManagerStub.syncPlatformIOSettings.resolves();

			const updateCodeMessage = {
				command: 'updateCode',
				code: '// Test Arduino Code',
				lib_deps: ['Servo@1.0.0', 'Wire'],
				build_flags: ['-DDEBUG_MODE'],
				lib_ldf_mode: 'chain+',
			};

			await messageHandler.handleMessage(updateCodeMessage);

			assert(fileServiceStub.writeFile.calledWith('src/main.cpp', '// Test Arduino Code'));
			assert(settingsManagerStub.syncPlatformIOSettings.calledWith(['Servo@1.0.0', 'Wire'], ['-DDEBUG_MODE'], 'chain+'));
		});

		it('should handle updateCode error during file write', async () => {
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeFile.rejects(new Error('Write failed'));

			const updateCodeMessage = { command: 'updateCode', code: '// Test' };
			await messageHandler.handleMessage(updateCodeMessage);

			assert(vscodeMock.window.showErrorMessage.called);
		});

		it('should handle updateBoard error when no workspace folder', async () => {
			vscodeMock.workspace.workspaceFolders = undefined;

			const updateBoardMessage = { command: 'updateBoard', board: 'arduino_uno' };
			await messageHandler.handleMessage(updateBoardMessage);

			assert(vscodeMock.window.showErrorMessage.called);
		});

		it('should handle updateBoard with board="none" to delete platformio.ini', async () => {
			fileServiceStub.fileExists.returns(true);
			fileServiceStub.deleteFile.resolves();

			const updateBoardMessage = { command: 'updateBoard', board: 'none' };
			await messageHandler.handleMessage(updateBoardMessage);

			assert(fileServiceStub.deleteFile.calledWith('platformio.ini'));
		});

		it('should handle updateBoard with lib_deps sync', async () => {
			fileServiceStub.fileExists.returns(false);
			fileServiceStub.writeFile.resolves();
			settingsManagerStub.syncPlatformIOSettings.resolves();

			webviewMock.postMessage.callsFake((message: any) => {
				if (message.command === 'getBoardConfig') {
					setTimeout(() => {
						messageHandler.handleMessage({
							command: 'boardConfigResult',
							messageId: message.messageId,
							config: '[env:uno]\nplatform=atmelavr',
						});
					}, 10);
				}
				return Promise.resolve();
			});

			const updateBoardMessage = {
				command: 'updateBoard',
				board: 'arduino_uno',
				lib_deps: ['Servo'],
				build_flags: ['-DDEBUG'],
				lib_ldf_mode: 'deep',
			};

			await messageHandler.handleMessage(updateBoardMessage);

			// Wait for async operations
			await new Promise(resolve => setTimeout(resolve, 150));

			assert(settingsManagerStub.syncPlatformIOSettings.calledWith(['Servo'], ['-DDEBUG'], 'deep'));
		});

		describe('updateBoard keeps user settings in platformio.ini (spec 089)', () => {
			const ESP32 = '[env:esp32]\nplatform = platformio/espressif32@7.0.1\nboard = esp32dev\nframework = arduino';
			const CUSTOM = `${ESP32}\nmonitor_speed = 115200\nlib_deps =\n    me/Mine\n`;

			beforeEach(() => {
				fileServiceStub.fileExists.returns(true);
				fileServiceStub.readBuffer.resolves(Buffer.from(CUSTOM));
				fileServiceStub.writeFile.resolves();
				settingsManagerStub.syncPlatformIOSettings.resolves();
				webviewMock.postMessage.callsFake((message: any) => {
					if (message.command === 'getBoardConfig') {
						const config = message.board === 'uno' ? '[env:uno]\nplatform = platformio/atmelavr@5.3.0\nboard = uno\nframework = arduino' : ESP32;
						setImmediate(() => void messageHandler.handleMessage({ command: 'boardConfigResult', messageId: message.messageId, config }));
					}
					return Promise.resolve();
				});
			});

			it('reopening the editor writes nothing and shows no notice', async () => {
				await messageHandler.handleMessage({ command: 'updateBoard', board: 'esp32' });
				await new Promise(resolve => setTimeout(resolve, 150));
				sinon.assert.notCalled(fileServiceStub.writeFile);
				sinon.assert.notCalled(settingsManagerStub.syncPlatformIOSettings);
				sinon.assert.notCalled(vscodeMock.window.showInformationMessage);
			});

			it('a file that cannot be read is never overwritten', async () => {
				fileServiceStub.readBuffer.rejects(new Error('EACCES'));
				await messageHandler.handleMessage({ command: 'updateBoard', board: 'uno', lib_deps: [] });
				sinon.assert.notCalled(fileServiceStub.writeFile);
				sinon.assert.called(vscodeMock.window.showErrorMessage);
			});

			it('a code update without a library list does not remove libraries', async () => {
				await messageHandler.handleMessage({ command: 'updateCode', code: '// Test', language: 'arduino' });
				sinon.assert.calledWith(fileServiceStub.writeFile, 'src/main.cpp', '// Test');
				sinon.assert.notCalled(settingsManagerStub.syncPlatformIOSettings);
			});

			it('changing the board keeps the other settings and syncs even an empty library list', async () => {
				await messageHandler.handleMessage({ command: 'updateBoard', board: 'uno', lib_deps: [], build_flags: [], lib_ldf_mode: null });
				const [file, content] = fileServiceStub.writeFile.firstCall.args;
				assert.strictEqual(file, 'platformio.ini');
				assert.match(content, /^board = uno$/m);
				assert.match(content, /^monitor_speed = 115200$/m);
				assert.match(content, /^ {4}me\/Mine$/m);
				sinon.assert.calledOnceWithExactly(settingsManagerStub.syncPlatformIOSettings, [], [], null);
			});
		});

		it('should handle updateBoard error during file write', async () => {
			fileServiceStub.fileExists.returns(false);
			fileServiceStub.writeFile.rejects(new Error('Write failed'));

			webviewMock.postMessage.callsFake((message: any) => {
				if (message.command === 'getBoardConfig') {
					setTimeout(() => {
						messageHandler.handleMessage({
							command: 'boardConfigResult',
							messageId: message.messageId,
							config: '[env:uno]\nplatform=atmelavr',
						});
					}, 10);
				}
				return Promise.resolve();
			});

			const updateBoardMessage = { command: 'updateBoard', board: 'arduino_uno' };
			await messageHandler.handleMessage(updateBoardMessage);

			// Wait for async operations
			await new Promise(resolve => setTimeout(resolve, 50));

			assert(vscodeMock.window.showErrorMessage.called);
		});

		it('should handle saveWorkspace JSON serialization error', async () => {
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.fileExists.returns(false);
			fileServiceStub.writeFileAtomic.rejects(new Error('JSON error'));

			const saveWorkspaceMessage = {
				command: 'saveWorkspace',
				state: { blocks: { languageVersion: 0, blocks: [{ type: 'test', id: '1' }] } },
				board: 'uno',
			};

			await messageHandler.handleMessage(saveWorkspaceMessage);

			assert(vscodeMock.window.showErrorMessage.called);
		});

		it('should handle requestInitialState with invalid JSON', async () => {
			fileServiceStub.fileExists.returns(true);
			fileServiceStub.readJsonFile.resolves(null);
			fileServiceStub.readBuffer.resolves(Buffer.from('{'));
			settingsManagerStub.getAutoBackupInterval.resolves(5);

			const requestMessage = { command: 'requestInitialState' };
			await messageHandler.handleMessage(requestMessage);

			assert.strictEqual(fileServiceStub.writeJsonFile.called, false, 'invalid bytes must never be overwritten during startup');
			assert(fileServiceStub.readBuffer.calledWith(path.join('blockly', 'main.json')));
		});

		it('marks only a project without main.json as new so the editor can add a main block', async () => {
			settingsManagerStub.getAutoBackupInterval.resolves(5);
			const initOf = () => webviewMock.postMessage.getCalls().find((call: any) => call.args[0].command === 'init')?.args[0];

			fileServiceStub.fileExists.returns(false);
			await messageHandler.handleMessage({ command: 'requestInitialState' });
			assert.strictEqual(initOf()?.newProject, true);

			webviewMock.postMessage.resetHistory();
			fileServiceStub.fileExists.returns(true);
			fileServiceStub.readBuffer.resolves(Buffer.from('{'));
			await messageHandler.handleMessage({ command: 'requestInitialState' });
			assert.strictEqual(initOf()?.newProject, undefined, 'an unreadable main.json is not a new project');
		});

		it('should handle requestInitialState with invalid workspace format', async () => {
			fileServiceStub.fileExists.returns(true);
			fileServiceStub.readJsonFile.resolves({ board: 'uno' } as any);
			fileServiceStub.readBuffer.resolves(Buffer.from(JSON.stringify({ board: 'uno' })));

			const requestMessage = { command: 'requestInitialState' };
			await messageHandler.handleMessage(requestMessage);

			assert.strictEqual(fileServiceStub.writeJsonFile.called, false, 'structurally invalid bytes must be preserved');
		});

		it('should handle requestInitialState auto backup settings error', async () => {
			fileServiceStub.fileExists.returns(true);
			fileServiceStub.readJsonFile.resolves({ workspace: {}, board: 'uno' });
			fileServiceStub.readBuffer.resolves(Buffer.from(JSON.stringify({ workspace: {}, board: 'uno' })));
			settingsManagerStub.getAutoBackupInterval.rejects(new Error('Settings error'));

			const requestMessage = { command: 'requestInitialState' };
			await messageHandler.handleMessage(requestMessage);

			// Should still send init even if auto backup fails
			const initCall = webviewMock.postMessage.getCalls().find((call: any) => call.args[0].command === 'init');
			assert(initCall, 'init should still be sent');
		});

		it('should handle createBackup when main.json not exists', async () => {
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.fileExists.returns(false);

			const backupMessage = { command: 'createBackup', name: 'test-backup' };
			await messageHandler.handleMessage(backupMessage);

			assert(webviewMock.postMessage.calledOnce);
			const messageArg = webviewMock.postMessage.getCall(0).args[0];
			assert.strictEqual(messageArg.success, false);
		});

		it('should handle deleteBackup when backup does not exist', async () => {
			fileServiceStub.fileExists.returns(false);

			const deleteMessage = { command: 'deleteBackup', name: 'nonexistent' };
			await messageHandler.handleMessage(deleteMessage);

			const messageArg = webviewMock.postMessage.getCall(0).args[0];
			assert.strictEqual(messageArg.success, false);
			assert(messageArg.error.includes('does not exist'));
		});

		it('should handle deleteBackup without name', async () => {
			const deleteMessage = { command: 'deleteBackup' };
			await messageHandler.handleMessage(deleteMessage);

			const messageArg = webviewMock.postMessage.getCall(0).args[0];
			assert.strictEqual(messageArg.success, false);
		});

		it('should handle restoreBackup when backup does not exist', async () => {
			fileServiceStub.fileExists.returns(false);

			const restoreMessage = { command: 'restoreBackup', name: 'nonexistent' };
			await messageHandler.handleMessage(restoreMessage);

			const messageArg = webviewMock.postMessage.getCall(0).args[0];
			assert.strictEqual(messageArg.success, false);
		});

		it('should handle previewBackup when backup does not exist', async () => {
			fileServiceStub.fileExists.returns(false);

			const previewMessage = { command: 'previewBackup', name: 'nonexistent' };
			await messageHandler.handleMessage(previewMessage);

			assert(vscodeMock.window.showErrorMessage.called);
		});

		it('should handle previewBackup without name', async () => {
			const previewMessage = { command: 'previewBackup' };
			await messageHandler.handleMessage(previewMessage);

			assert(vscodeMock.window.showErrorMessage.called);
		});

		it('should reject backup names that escape the backup folder', async () => {
			fileServiceStub.fileExists.returns(true);
			const unsafeNames = ['../main', '..\\..\\package', 'nested/name', 'C:evil', 'line\nbreak', '..', 42];
			for (const [command, responseCommand] of [
				['createBackup', 'backupCreated'],
				['deleteBackup', 'backupDeleted'],
				['restoreBackup', 'backupRestored'],
			]) {
				for (const name of unsafeNames) {
					webviewMock.postMessage.resetHistory();
					await messageHandler.handleMessage({ command, name, state: {} });
					const messageArg = webviewMock.postMessage.getCall(0).args[0];
					assert.strictEqual(messageArg.command, responseCommand);
					assert.strictEqual(messageArg.success, false);
				}
			}
			await messageHandler.handleMessage({ command: 'previewBackup', name: '../main' });

			assert(fileServiceStub.writeJsonFile.notCalled);
			assert(fileServiceStub.deleteFile.notCalled);
			assert(fileServiceStub.copyFile.notCalled);
			assert(fileServiceStub.createDirectory.notCalled);
			assert(vscodeMock.window.showErrorMessage.called);
			assert(!vscodeMock.commands.executeCommand.calledWith('singular-blockly.previewBackup'));
		});

		it('should handle general message processing error', async () => {
			// Make handleMessage throw by corrupting internal state
			fileServiceStub.createDirectory.rejects(new Error('Unexpected error'));
			fileServiceStub.fileExists.returns(false);

			// 使用有效的 state 以通過空狀態驗證
			const message = {
				command: 'saveWorkspace',
				state: { blocks: { languageVersion: 0, blocks: [{ type: 'test', id: '1' }] } },
			};
			await messageHandler.handleMessage(message);

			// Should catch and show error
			assert(vscodeMock.window.showErrorMessage.called);
		});

		it('should handle updateTheme with default theme', async () => {
			const themeMessage = { command: 'updateTheme' };
			await messageHandler.handleMessage(themeMessage);

			assert(settingsManagerStub.updateTheme.calledOnce);
			assert(settingsManagerStub.updateTheme.calledWith('light'));
		});

		it('should handle updateTheme with settings save error', async () => {
			settingsManagerStub.updateTheme.rejects(new Error('Settings error'));

			const themeMessage = { command: 'updateTheme', theme: 'dark' };
			await messageHandler.handleMessage(themeMessage);

			// Error should be caught
			assert(settingsManagerStub.updateTheme.called);
		});

		it('should handle getBackupList with file read error', async () => {
			fileServiceStub.listFiles.resolves(['backup1.json', 'backup2.json']);
			fileServiceStub.readJsonFile.onFirstCall().resolves({ date: '2025-01-01' }).onSecondCall().rejects(new Error('Read error'));

			const getListMessage = { command: 'getBackupList' };
			await messageHandler.handleMessage(getListMessage);

			// Should handle error and return available backups with fallback date
			assert(webviewMock.postMessage.called);
			const response = webviewMock.postMessage.firstCall.args[0];
			assert.strictEqual(response.command, 'backupListResponse');
			assert.strictEqual(response.backups.length, 2);
		});

		it('should handle requestInitialState workspace read error', async () => {
			fileServiceStub.fileExists.returns(true);
			fileServiceStub.readJsonFile.resolves(null);
			fileServiceStub.readBuffer.rejects(new Error('Read error'));
			settingsManagerStub.getAutoBackupInterval.resolves(5);

			const requestMessage = { command: 'requestInitialState' };
			await messageHandler.handleMessage(requestMessage);

			assert.strictEqual(fileServiceStub.writeJsonFile.called, false);
		});

		it('should handle getBackupList with file stats read error', async () => {
			const backupsDir = path.join('/mock/workspace', 'backups');
			fsMock.addDirectory(backupsDir);
			fsMock.addFile(path.join(backupsDir, 'backup1.json'), JSON.stringify({ test: 'data' }));

			// Make getFileStats return null (file read error)
			fileServiceStub.getFileStats.resolves(null);
			fileServiceStub.listFiles.resolves(['backup1.json']);

			const message = { command: 'getBackupList' };
			await messageHandler.handleMessage(message);

			// Should use current time as fallback
			const response = panelMock.webview.postMessage.lastCall?.args[0];
			assert.strictEqual(response.command, 'backupListResponse');
			assert.ok(Array.isArray(response.backups));
		});

		// ===== 空 Workspace 防護機制測試 (spec 019) =====

		it('should reject empty workspace state', async () => {
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeJsonFile.resolves();

			// 建立空狀態的儲存請求
			const saveWorkspaceMessage = {
				command: 'saveWorkspace',
				state: { blocks: { languageVersion: 0, blocks: [] } },
				board: 'uno',
			};

			await messageHandler.handleMessage(saveWorkspaceMessage);

			// 驗證 writeJsonFile 未被呼叫（空狀態被拒絕）
			assert.strictEqual(fileServiceStub.writeJsonFile.called, false);
		});

		it('should reject workspace with missing blocks property', async () => {
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeJsonFile.resolves();

			// 建立缺少 blocks 屬性的儲存請求
			const saveWorkspaceMessage = {
				command: 'saveWorkspace',
				state: {},
				board: 'uno',
			};

			await messageHandler.handleMessage(saveWorkspaceMessage);

			// 驗證 writeJsonFile 未被呼叫
			assert.strictEqual(fileServiceStub.writeJsonFile.called, false);
		});

		it('should reject workspace with null state', async () => {
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeJsonFile.resolves();

			// 建立 null 狀態的儲存請求
			const saveWorkspaceMessage = {
				command: 'saveWorkspace',
				state: null,
				board: 'uno',
			};

			await messageHandler.handleMessage(saveWorkspaceMessage);

			// 驗證 writeJsonFile 未被呼叫
			assert.strictEqual(fileServiceStub.writeJsonFile.called, false);
		});

		it('should atomically replace main and last-valid backup when a valid file exists', async () => {
			const mainJsonPath = path.join('blockly', 'main.json');

			// 設置已存在的 main.json（有有效方塊）
			fileServiceStub.fileExists.withArgs(mainJsonPath).returns(true);
			fileServiceStub.readJsonFile.resolves({
				workspace: { blocks: { languageVersion: 0, blocks: [{ type: 'old_block', id: 'old1' }] } },
				board: 'uno',
			});
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeFileAtomic.resolves();

			// 發送有效的 saveWorkspace 訊息
			const saveWorkspaceMessage = {
				command: 'saveWorkspace',
				state: { blocks: { languageVersion: 0, blocks: [{ type: 'new_block', id: 'new1' }] } },
				board: 'uno',
			};

			await messageHandler.handleMessage(saveWorkspaceMessage);

			assert.deepStrictEqual(
				fileServiceStub.writeFileAtomic.getCalls().map(call => call.args[0]),
				[mainJsonPath, `${mainJsonPath}.bak`]
			);
		});

		it('should skip backup when main.json does not exist', async () => {
			const mainJsonPath = path.join('blockly', 'main.json');

			// 設置 main.json 不存在（新專案首次儲存）
			fileServiceStub.fileExists.withArgs(mainJsonPath).returns(false);
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeFileAtomic.resolves();

			// 發送有效的 saveWorkspace 訊息
			const saveWorkspaceMessage = {
				command: 'saveWorkspace',
				state: { blocks: { languageVersion: 0, blocks: [{ type: 'test_block', id: 't1' }] } },
				board: 'uno',
			};

			await messageHandler.handleMessage(saveWorkspaceMessage);

			assert.deepStrictEqual(
				fileServiceStub.writeFileAtomic.getCalls().map(call => call.args[0]),
				[mainJsonPath, `${mainJsonPath}.bak`]
			);
		});

		it('should skip backup when existing file is empty', async () => {
			const mainJsonPath = path.join('blockly', 'main.json');

			// 設置已存在但為空的 main.json
			fileServiceStub.fileExists.withArgs(mainJsonPath).returns(true);
			fileServiceStub.readJsonFile.resolves({
				workspace: { blocks: { languageVersion: 0, blocks: [] } },
				board: 'uno',
			});
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeFileAtomic.resolves();

			// 發送有效的 saveWorkspace 訊息
			const saveWorkspaceMessage = {
				command: 'saveWorkspace',
				state: { blocks: { languageVersion: 0, blocks: [{ type: 'test_block', id: 't1' }] } },
				board: 'uno',
			};

			await messageHandler.handleMessage(saveWorkspaceMessage);

			assert.deepStrictEqual(
				fileServiceStub.writeFileAtomic.getCalls().map(call => call.args[0]),
				[mainJsonPath, `${mainJsonPath}.bak`]
			);
		});

		it('should retain the valid main file when the last-valid backup update fails', async () => {
			const mainJsonPath = path.join('blockly', 'main.json');

			// 設置已存在的 main.json
			fileServiceStub.fileExists.withArgs(mainJsonPath).returns(true);
			fileServiceStub.readJsonFile.resolves({
				workspace: { blocks: { languageVersion: 0, blocks: [{ type: 'old_block', id: 'old1' }] } },
				board: 'uno',
			});
			fileServiceStub.createDirectory.resolves();
			fileServiceStub.writeFileAtomic.onFirstCall().resolves();
			fileServiceStub.writeFileAtomic.onSecondCall().rejects(new Error('Backup failed'));

			// 發送有效的 saveWorkspace 訊息
			const saveWorkspaceMessage = {
				command: 'saveWorkspace',
				state: { blocks: { languageVersion: 0, blocks: [{ type: 'new_block', id: 'new1' }] } },
				board: 'uno',
			};

			await messageHandler.handleMessage(saveWorkspaceMessage);

			assert.deepStrictEqual(
				fileServiceStub.writeFileAtomic.getCalls().map(call => call.args[0]),
				[mainJsonPath, `${mainJsonPath}.bak`]
			);
			assert.strictEqual(vscodeMock.window.showErrorMessage.called, false);
		});
	});
	describe('block diff backup manager messages', () => {
		const backup = (name: string) => path.join('blockly', 'backup', `${name}.json`);
		const reply = (command: string) => webviewMock.postMessage.getCalls().map((c: any) => c.args[0]).find((m: any) => m.command === command);

		beforeEach(async () => {
			await vscodeMock.workspace.getConfiguration('singular-blockly').update('experimental.blockDiff', true);
			fileServiceStub.renameFile.resolves();
		});

		it('renames a backup without overwriting another one', async () => {
			fileServiceStub.fileExists.callsFake((p: string) => p === backup('old'));
			await messageHandler.handleMessage({ command: 'renameBackup', name: 'old', newName: ' Before servo ' });
			assert.ok(fileServiceStub.renameFile.calledOnceWith(backup('old'), backup('Before servo')));
			assert.strictEqual(reply('backupRenamed').success, true);
		});

		it('refuses a name that already exists', async () => {
			fileServiceStub.fileExists.returns(true);
			await messageHandler.handleMessage({ command: 'renameBackup', name: 'old', newName: 'taken' });
			assert.ok(fileServiceStub.renameFile.notCalled);
			assert.strictEqual(reply('backupRenamed').error, 'exists');
		});

		it('refuses unsafe names', async () => {
			fileServiceStub.fileExists.returns(true);
			await messageHandler.handleMessage({ command: 'renameBackup', name: 'old', newName: '../main' });
			await messageHandler.handleMessage({ command: 'renameBackup', name: '../../x', newName: 'ok' });
			assert.ok(fileServiceStub.renameFile.notCalled);
		});

		it('ignores rename and states while the setting is off', async () => {
			await vscodeMock.workspace.getConfiguration('singular-blockly').update('experimental.blockDiff', false);
			fileServiceStub.fileExists.returns(true);
			await messageHandler.handleMessage({ command: 'renameBackup', name: 'old', newName: 'new' });
			await messageHandler.handleMessage({ command: 'getBackupStates', names: ['old'] });
			assert.ok(fileServiceStub.renameFile.notCalled);
			assert.strictEqual(reply('backupStatesResponse'), undefined);
		});

		it('reads at most 20 backup states and reports broken files', async () => {
			const names = Array.from({ length: 25 }, (_, i) => `b${i}`);
			fileServiceStub.fileExists.returns(true);
			fileServiceStub.readJsonFile.callsFake(async (p: string) => {
				if (p === backup('b1')) {
					throw new Error('bad json');
				}
				return p === backup('b2') ? {} : { workspace: { blocks: {} }, board: 'uno' };
			});
			await messageHandler.handleMessage({ command: 'getBackupStates', requestId: 'q1', names: [...names, '../main'] });
			const res = reply('backupStatesResponse');
			assert.strictEqual(res.requestId, 'q1');
			assert.strictEqual(Object.keys(res.states).length, 20);
			assert.deepStrictEqual(res.states.b1, { error: 'unreadable' });
			assert.deepStrictEqual(res.states.b2, { error: 'missing' });
			assert.strictEqual(res.states.b0.board, 'uno');
		});

		it('saves the auto backup on/off switch', async () => {
			settingsManagerStub.updateAutoBackupEnabled.resolves();
			await messageHandler.handleMessage({ command: 'updateAutoBackupSettings', enabled: false });
			assert.ok(settingsManagerStub.updateAutoBackupEnabled.calledOnceWith(false));
			assert.ok(settingsManagerStub.updateAutoBackupInterval.notCalled);
		});
	});
});
