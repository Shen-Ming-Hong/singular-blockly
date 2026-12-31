/**
 * @license
 * Copyright 2025 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import assert = require('assert');
import * as path from 'path';
import * as sinon from 'sinon';
import { describe, it, beforeEach, afterEach } from 'mocha';
import { activate, deactivate, _setVSCodeApi, _reset } from '../extension';
import * as logging from '../services/logging';
import { VSCodeMock } from './helpers/mocks';
import { WebViewManager } from '../webview/webviewManager';
import { ProjectSkillService } from '../services/projectSkillService';
import { WorkspaceCandidateService } from '../services/workspaceCandidateService';
import { SettingsManager } from '../services/settingsManager';

describe('Extension activate', () => {
	let vscodeMock: VSCodeMock;
	let context: any;

	beforeEach(() => {
		vscodeMock = new VSCodeMock();
		vscodeMock.window.registerWebviewViewProvider = sinon.stub().returns({ dispose: sinon.stub() });
		_setVSCodeApi(vscodeMock as any);
		context = { extensionPath: '/mock/extension', subscriptions: [] };

	});

	afterEach(() => {
		// activate() 會把 /mock/workspace 的候選服務登記到全域，不釋放會讓之後的測試改走那個服務
		for (const subscription of context.subscriptions) {
			subscription?.dispose?.();
		}

		_reset();

		sinon.restore();
	});

	it('registers commands and creates status bar on activate', async () => {
		await activate(context as any);

		const registered = vscodeMock.commands.registerCommand.getCalls().map((c: any) => c.args[0]);
		assert(registered.includes('singular-blockly.openBlocklyEdit'));
		assert(!registered.includes('singular-blockly.toggleTheme'));
		assert(!registered.includes('singular-blockly.showOutput'));
		assert(registered.includes('singular-blockly.previewBackup'));
		assert(registered.includes('singular-blockly.checkPlatformioStatus'));
		assert(registered.includes('singular-blockly.provideFeedback'));
		assert(registered.includes('singular-blockly.copyPlatformioRepairPacket'));
	});

	it('does not install Skills during activation, including for existing Blockly workspace folders', async () => {
		vscodeMock.workspace.workspaceFolders = [
			{ uri: { fsPath: '/mock/first' } },
			{ uri: { fsPath: '/mock/second' } },
		];
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(true);
		const ensureInstalled = sinon.stub(ProjectSkillService.prototype, 'ensureInstalled').resolves('ready');

		await activate(context as any);
		await new Promise(resolve => setImmediate(resolve));

		assert.strictEqual(ensureInstalled.callCount, 0);
		assert.strictEqual(vscodeMock.window.showInformationMessage.called, false);
		assert.strictEqual(vscodeMock.window.showWarningMessage.called, false);
	});

	it('does not install into a general folder until the user accepts Blockly project initialization', async () => {
		vscodeMock.workspace.workspaceFolders = [{ uri: { fsPath: '/mock/general' } }];
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(false);
		const ensureInstalled = sinon.stub(ProjectSkillService.prototype, 'ensureInstalled').resolves('ready');
		sinon.stub(WebViewManager.prototype, 'createAndShowWebView').resolves('opened');

		await activate(context as any);
		await new Promise(resolve => setImmediate(resolve));
		assert.strictEqual(ensureInstalled.called, false);

		const open = vscodeMock.commands.registerCommand
			.getCalls()
			.find((call: any) => call.args[0] === 'singular-blockly.openBlocklyEdit');
		await open.args[1]();
		await new Promise(resolve => setImmediate(resolve));
		assert.strictEqual(ensureInstalled.callCount, 1);
	});

	it('does not install Skills or configure workspace settings when project initialization is cancelled', async () => {
		vscodeMock.workspace.workspaceFolders = [{ uri: { fsPath: '/mock/general' } }];
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(false);
		const ensureInstalled = sinon.stub(ProjectSkillService.prototype, 'ensureInstalled').resolves('ready');
		const configurePlatformIOSettings = sinon.stub(SettingsManager.prototype, 'configurePlatformIOSettings').resolves();
		sinon.stub(WebViewManager.prototype, 'createAndShowWebView').resolves('cancelled');

		await activate(context as any);
		const open = vscodeMock.commands.registerCommand
			.getCalls()
			.find((call: any) => call.args[0] === 'singular-blockly.openBlocklyEdit');
		await open.args[1]();
		await new Promise(resolve => setImmediate(resolve));

		assert.strictEqual(ensureInstalled.called, false);
		assert.strictEqual(configurePlatformIOSettings.called, false);
	});

	it('coalesces concurrent editor opens so one cancelled safety prompt cannot race another Skill install', async () => {
		vscodeMock.workspace.workspaceFolders = [{ uri: { fsPath: '/mock/general' } }];
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(false);
		const ensureInstalled = sinon.stub(ProjectSkillService.prototype, 'ensureInstalled').resolves('ready');
		let resolveOpen!: (result: 'cancelled') => void;
		const createAndShowWebView = sinon.stub(WebViewManager.prototype, 'createAndShowWebView').callsFake(
			() => new Promise(resolve => {
				resolveOpen = resolve;
			})
		);

		await activate(context as any);
		const open = vscodeMock.commands.registerCommand
			.getCalls()
			.find((call: any) => call.args[0] === 'singular-blockly.openBlocklyEdit');
		const first = open.args[1]();
		const second = open.args[1]();
		await new Promise(resolve => setImmediate(resolve));

		assert.strictEqual(createAndShowWebView.callCount, 1);
		resolveOpen('cancelled');
		await Promise.all([first, second]);
		assert.strictEqual(ensureInstalled.called, false);
	});

	it('does not install Skills into a replacement workspace after the safety prompt resolves', async () => {
		const original = { uri: { fsPath: '/mock/original' } };
		const replacement = { uri: { fsPath: '/mock/replacement' } };
		vscodeMock.workspace.workspaceFolders = [original];
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(false);
		const ensureInstalled = sinon.stub(ProjectSkillService.prototype, 'ensureInstalled').resolves('ready');
		let resolveOpen!: (result: 'opened') => void;
		sinon.stub(WebViewManager.prototype, 'createAndShowWebView').callsFake(
			() => new Promise(resolve => {
				resolveOpen = resolve;
			})
		);

		await activate(context as any);
		const open = vscodeMock.commands.registerCommand
			.getCalls()
			.find((call: any) => call.args[0] === 'singular-blockly.openBlocklyEdit');
		const pendingOpen = open.args[1]();
		await new Promise(resolve => setImmediate(resolve));
		vscodeMock.workspace.workspaceFolders = [replacement];
		resolveOpen('opened');
		await pendingOpen;

		assert.strictEqual(ensureInstalled.called, false);
	});

	it('opening the editor only marks the primary folder in a mixed multi-root workspace', async () => {
		vscodeMock.workspace.workspaceFolders = [
			{ uri: { fsPath: '/mock/primary' } },
			{ uri: { fsPath: '/mock/unrelated' } },
		];
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(false);
		const ensureInstalled = sinon.stub(ProjectSkillService.prototype, 'ensureInstalled').resolves('ready');
		sinon.stub(WebViewManager.prototype, 'createAndShowWebView').resolves('opened');

		await activate(context as any);
		const open = vscodeMock.commands.registerCommand
			.getCalls()
			.find((call: any) => call.args[0] === 'singular-blockly.openBlocklyEdit');
		await open.args[1]();
		await new Promise(resolve => setImmediate(resolve));

		assert.strictEqual(ensureInstalled.callCount, 1);
		assert.strictEqual((ensureInstalled.firstCall.thisValue as any).workspaceKey, path.resolve('/mock/primary'));
	});

	it('waits for an accepted editor open before installing Skills in a newly added Blockly folder', async () => {
		vscodeMock.workspace.workspaceFolders = undefined;
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(true);
		const ensureInstalled = sinon.stub(ProjectSkillService.prototype, 'ensureInstalled').resolves('ready');
		sinon.stub(WebViewManager.prototype, 'createAndShowWebView').resolves('opened');
		await activate(context as any);

		vscodeMock.fireWorkspaceFoldersChanged([{ uri: { fsPath: '/mock/added' } }]);
		await new Promise(resolve => setImmediate(resolve));
		assert.strictEqual(ensureInstalled.callCount, 0);

		const open = vscodeMock.commands.registerCommand
			.getCalls()
			.find((call: any) => call.args[0] === 'singular-blockly.openBlocklyEdit');
		await open.args[1]();
		await new Promise(resolve => setImmediate(resolve));

		assert.strictEqual(ensureInstalled.callCount, 1);
	});

	it('disposes candidate monitoring when a workspace folder is removed', async () => {
		const folder = { uri: { fsPath: '/mock/removed' } };
		vscodeMock.workspace.workspaceFolders = [folder];
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(true);
		const dispose = sinon.spy(WorkspaceCandidateService.prototype, 'dispose');

		await activate(context as any);
		vscodeMock.fireWorkspaceFoldersChanged([], [folder]);

		assert.strictEqual(dispose.calledOnce, true);
	});

	it('replaces candidate monitoring when the primary workspace folder changes', async () => {
		const first = { uri: { fsPath: '/mock/first-primary' } };
		const second = { uri: { fsPath: '/mock/second-primary' } };
		vscodeMock.workspace.workspaceFolders = [first];
		sinon.stub(ProjectSkillService, 'isBlocklyProject').returns(true);
		const start = sinon.spy(WorkspaceCandidateService.prototype, 'start');
		const dispose = sinon.spy(WorkspaceCandidateService.prototype, 'dispose');

		await activate(context as any);
		vscodeMock.fireWorkspaceFoldersChanged([second], [first]);

		assert.strictEqual(start.callCount, 2);
		assert.strictEqual(dispose.calledOnce, true);
	});

	it('disposes output channel on deactivate', () => {
		const disposeStub = sinon.stub(logging, 'disposeOutputChannel');
		deactivate();
		assert(disposeStub.calledOnce);
	});

	it('should execute checkPlatformioStatus command', async () => {
		const { PlatformioDiagnosticPanel } = require('../webview/platformioDiagnosticPanel');
		const showStub = sinon.stub(PlatformioDiagnosticPanel.prototype, 'show').resolves();

		await activate(context as any);

		const commandCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.checkPlatformioStatus');

		assert(commandCall, 'checkPlatformioStatus command should be registered');

		await commandCall.args[1]();

		assert(showStub.calledOnce, 'PlatformIO diagnostic panel should be shown');
	});

	it('should show error when checkPlatformioStatus command fails', async () => {
		const { PlatformioDiagnosticPanel } = require('../webview/platformioDiagnosticPanel');
		sinon.stub(PlatformioDiagnosticPanel.prototype, 'show').rejects(new Error('panel failed'));

		await activate(context as any);

		const commandCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.checkPlatformioStatus');

		assert(commandCall, 'checkPlatformioStatus command should be registered');

		await commandCall.args[1]();

		assert(vscodeMock.window.showErrorMessage.called, 'Should surface panel launch failures');
	});

	it('should route stopTxtExecution command through WebViewManager', async () => {
		sinon.stub(WebViewManager.prototype, 'createAndShowWebView').resolves('opened');
		sinon.stub(WebViewManager.prototype, 'isPanelCreated').returns(true);
		const stopTxtExecutionStub = sinon.stub(WebViewManager.prototype, 'stopTxtExecutionFromExtension').resolves(true);

		await activate(context as any);

		const openBlocklyEditCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.openBlocklyEdit');
		const stopTxtExecutionCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.stopTxtExecution');

		assert(openBlocklyEditCall, 'openBlocklyEdit command should be registered');
		assert(stopTxtExecutionCall, 'stopTxtExecution command should be registered');

		await openBlocklyEditCall.args[1]();
		await stopTxtExecutionCall.args[1]();

		assert(stopTxtExecutionStub.calledOnce, 'stopTxtExecution should be delegated to WebViewManager');
	});

	it('should route txt.installRuntime command through WebViewManager', async () => {
		sinon.stub(WebViewManager.prototype, 'createAndShowWebView').resolves('opened');
		sinon.stub(WebViewManager.prototype, 'isPanelCreated').returns(true);
		const installTxtRuntimeStub = sinon.stub(WebViewManager.prototype, 'installTxtRuntimeFromExtension').resolves(true);

		await activate(context as any);

		const openBlocklyEditCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.openBlocklyEdit');
		const installTxtRuntimeCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.txt.installRuntime');

		assert(openBlocklyEditCall, 'openBlocklyEdit command should be registered');
		assert(installTxtRuntimeCall, 'txt.installRuntime command should be registered');

		await openBlocklyEditCall.args[1]();
		await installTxtRuntimeCall.args[1]();

		assert(installTxtRuntimeStub.calledOnce, 'txt.installRuntime should be delegated to WebViewManager');
	});

	it('should handle previewBackup command with no workspace', async () => {
		vscodeMock.workspace.workspaceFolders = undefined;

		await activate(context as any);

		// 取得 previewBackup 命令處理器
		const previewBackupCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.previewBackup');

		assert(previewBackupCall, 'previewBackup command should be registered');

		const commandHandler = previewBackupCall.args[1];

		// 執行命令處理器
		await commandHandler();

		// 驗證顯示錯誤訊息
		assert(vscodeMock.window.showErrorMessage.called, 'Should show error message when no workspace');
	});

	it('should handle previewBackup command with backupPath', async () => {
		vscodeMock.workspace.workspaceFolders = [{ uri: { fsPath: '/mock/workspace' } }];

		const backupPath = '/mock/workspace/backups/test.json';

		await activate(context as any);

		// 取得 previewBackup 命令處理器
		const previewBackupCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.previewBackup');

		assert(previewBackupCall, 'previewBackup command should be registered');

		const commandHandler = previewBackupCall.args[1];

		// Stub WebViewManager.previewBackup to avoid complex initialization
		const WebViewManager = require('../webview/webviewManager').WebViewManager;
		const previewBackupStub = sinon.stub(WebViewManager.prototype, 'previewBackup').resolves();

		// 執行命令處理器
		await commandHandler(backupPath);

		// 驗證 previewBackup 被呼叫
		assert(previewBackupStub.calledOnce, 'previewBackup should be called');
		assert(previewBackupStub.calledWith(backupPath), 'previewBackup should be called with correct path');
	});

	it('should handle activity bar view provider', async () => {
		await activate(context as any);

		// 取得 registerWebviewViewProvider 的呼叫
		const registerCall = vscodeMock.window.registerWebviewViewProvider.getCall(0);
		assert(registerCall, 'WebviewViewProvider should be registered');
		assert.strictEqual(registerCall.args[0], 'singular-blockly-view', 'Should register correct view ID');

		const provider = registerCall.args[1];
		assert(provider.resolveWebviewView, 'Provider should have resolveWebviewView method');

		// 模擬 webviewView
		const webviewView: any = {
			visible: false,
			onDidChangeVisibility: sinon.stub(),
		};

		// 執行 resolveWebviewView
		await provider.resolveWebviewView(webviewView);

		// 驗證命令被執行
		assert(vscodeMock.commands.executeCommand.calledWith('workbench.action.closeSidebar'));
		assert(vscodeMock.commands.executeCommand.calledWith('singular-blockly.openBlocklyEdit'));
	});

	it('should handle errors during activation', async () => {
		// 製造錯誤情境: 讓 registerWebviewViewProvider 拋出錯誤
		vscodeMock.window.registerWebviewViewProvider = sinon.stub().throws(new Error('Registration failed'));

		await activate(context as any);

		// 驗證錯誤訊息被顯示
		assert(vscodeMock.window.showErrorMessage.called, 'Should show error message on activation failure');
	});

	it('should handle cleanup stale temp files error', async () => {
		// Stub WebViewManager.cleanupStaleTempFiles to reject
		const WebViewManager = require('../webview/webviewManager').WebViewManager;
		sinon.stub(WebViewManager, 'cleanupStaleTempFiles').rejects(new Error('Cleanup failed'));

		// Activation should still complete successfully
		await activate(context as any);

		// Verify extension still activated (commands registered)
		const registered = vscodeMock.commands.registerCommand.getCalls().map((c: any) => c.args[0]);
		assert(registered.includes('singular-blockly.openBlocklyEdit'));
	});

	it('should handle activity bar visibility change', async () => {
		await activate(context as any);

		const registerCall = vscodeMock.window.registerWebviewViewProvider.getCall(0);
		const provider = registerCall.args[1];

		// Mock webviewView with visibility change callback
		let visibilityCallback: any;
		const webviewView: any = {
			visible: false,
			onDidChangeVisibility: (callback: any) => {
				visibilityCallback = callback;
			},
		};

		// Execute resolveWebviewView to register callback
		await provider.resolveWebviewView(webviewView);

		// Clear previous command calls
		vscodeMock.commands.executeCommand.resetHistory();

		// Simulate visibility change
		webviewView.visible = true;
		await visibilityCallback();

		// Verify commands executed again
		assert(vscodeMock.commands.executeCommand.calledWith('workbench.action.closeSidebar'));
		assert(vscodeMock.commands.executeCommand.calledWith('singular-blockly.openBlocklyEdit'));
	});

	it('should not execute commands when activity bar becomes invisible', async () => {
		await activate(context as any);

		const registerCall = vscodeMock.window.registerWebviewViewProvider.getCall(0);
		const provider = registerCall.args[1];

		let visibilityCallback: any;
		const webviewView: any = {
			visible: false,
			onDidChangeVisibility: (callback: any) => {
				visibilityCallback = callback;
			},
		};

		await provider.resolveWebviewView(webviewView);
		vscodeMock.commands.executeCommand.resetHistory();

		// Simulate visibility change to false
		webviewView.visible = false;
		await visibilityCallback();

		// Verify no commands executed
		assert.strictEqual(vscodeMock.commands.executeCommand.called, false);
	});

	it('should handle previewBackup with backups directory check', async () => {
		vscodeMock.workspace.workspaceFolders = [{ uri: { fsPath: '/mock/workspace' } }];

		// Mock workspace.fs.stat to throw (no backups directory)
		vscodeMock.workspace.fs = {
			stat: sinon.stub().rejects(new Error('ENOENT')),
		};

		await activate(context as any);

		const previewBackupCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.previewBackup');
		const previewHandler = previewBackupCall.args[1];

		await previewHandler();

		// Should show message about no backups
		assert(vscodeMock.window.showInformationMessage.called);
	});

	it('should handle previewBackup with non-directory path', async () => {
		vscodeMock.workspace.workspaceFolders = [{ uri: { fsPath: '/mock/workspace' } }];

		// Mock workspace.fs.stat to return file type (not directory)
		vscodeMock.workspace.fs = {
			stat: sinon.stub().resolves({
				type: 0, // Not a directory
			}),
		};

		await activate(context as any);

		const previewBackupCall = vscodeMock.commands.registerCommand
			.getCalls()
			.find((c: any) => c.args[0] === 'singular-blockly.previewBackup');
		const previewHandler = previewBackupCall.args[1];

		await previewHandler();

		// Should show message about no backups
		assert(vscodeMock.window.showInformationMessage.called);
	});

});
