/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as vscode from 'vscode';
import { UriRouter } from '../services/uriRouter';

suite('UriRouter (spec 085)', () => {
	test('dispatches each path to its own handler', async () => {
		const router = new UriRouter();
		const seen: string[] = [];
		router.register('/academy-auth', uri => { seen.push(`auth:${uri.query}`); });
		router.register('/import', uri => { seen.push(`import:${uri.query}`); });
		await router.handleUri(vscode.Uri.parse('vscode://Singular-Ray.singular-blockly/academy-auth?code=1'));
		await router.handleUri(vscode.Uri.parse('vscode://singular-ray.singular-blockly/IMPORT?src=x'));
		await router.handleUri(vscode.Uri.parse('vscode-insiders://Singular-Ray.singular-blockly/import/?src=y'));
		assert.deepStrictEqual(seen, ['auth:code=1', 'import:src=x', 'import:src=y']);
	});

	test('ignores unknown paths and contains handler errors', async () => {
		const router = new UriRouter();
		router.register('/import', () => { throw new Error('boom'); });
		await router.handleUri(vscode.Uri.parse('vscode://Singular-Ray.singular-blockly/other'));
		await router.handleUri(vscode.Uri.parse('vscode://Singular-Ray.singular-blockly/import'));
	});

	test('rejects a second handler for the same path and unregisters on dispose', async () => {
		const router = new UriRouter();
		const registration = router.register('/import', () => undefined);
		assert.throws(() => router.register('/IMPORT', () => undefined));
		registration.dispose();
		let called = false;
		router.register('/import', () => { called = true; });
		await router.handleUri(vscode.Uri.parse('vscode://Singular-Ray.singular-blockly/import'));
		assert.ok(called);
	});
});
