/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..', '..');
const read = (relativePath: string) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');

/**
 * 積木比較與新版備份管理在實驗設定後面：設定關閉時，舊的備份管理與預覽必須照舊。
 */
suite('Block diff experimental contract', () => {
	test('setting is declared and on by default', () => {
		const pkg = JSON.parse(read('package.json'));
		const props = pkg.contributes.configuration.properties ?? Object.assign({}, ...pkg.contributes.configuration.map((c: any) => c.properties));
		assert.strictEqual(props['singular-blockly.experimental.blockDiff'].default, true);
		assert.strictEqual(props['singular-blockly.experimental.blockDiff'].type, 'boolean');
	});

	test('the old backup manager stays in the page and is the fallback', () => {
		const html = read('media/html/blocklyEdit.html');
		assert.match(html, /<dialog id="backupModal"[\s\S]*?<div class="modal-body">/);
		const edit = read('media/js/blocklyEdit.js');
		assert.match(edit, /if \(!window\.backupManagerV2\?\.handleList\(message\)\)/, 'old list renderer must run when V2 declines');
	});

	test('the new backup manager only takes over when the host says the setting is on', () => {
		const v2 = read('media/js/backupManagerV2.js');
		assert.match(v2, /const enabled = Boolean\(message && message\.blockDiffEnabled\)/);
		assert.match(v2, /if \(!enabled\) \{[\s\S]*?oldBody\.style\.display = '';[\s\S]*?return false;/);
	});

	test('the preview compare button starts hidden and only shows when enabled', () => {
		assert.match(read('media/html/blocklyPreview.html'), /id="previewCompareBtn"[^>]*\bhidden\b/);
		assert.match(read('media/js/blocklyPreview.js'), /previewCompareBtn'\)\?\.toggleAttribute\('hidden', message\.blockDiffEnabled !== true\)/);
	});

	test('preview lives in the row menu only; clicking a row already opens the compare page', () => {
		const v2 = read('media/js/backupManagerV2.js');
		const acts = v2.slice(v2.indexOf('class="bm-acts"'), v2.indexOf('</div></div>`;'));
		assert.doesNotMatch(acts, /btn\('pv'/, 'rows must not carry a preview button');
		assert.match(v2, /\['eye', t\('BACKUP_PREVIEW_BTN', 'Preview'\), 'pv'\]/, 'the row menu keeps Preview');
	});

	test('the compare page can hide its change marks, and remembers the choice', () => {
		assert.match(read('media/html/blocklyCompare.html'), /id="bdMarks"[^>]*aria-pressed="true"/);
		const cmp = read('media/js/blocklyCompare.js');
		assert.match(cmp, /function decorateOn\(workspace, side\) \{\s*if \(!S\.marks\) \{\s*return;/);
		assert.match(cmp, /function placeBadges\(\) \{\s*if \(!S\.marks\)/);
		assert.match(cmp, /S\.marks = window\.localStorage\.getItem\(MARKS_KEY\) !== 'off'/);
		assert.match(cmp, /marks\.setAttribute\('aria-pressed', String\(S\.marks\)\)/);
	});

	test('the compare page switches to each side\'s TXT virtual controls with a toolbar toggle, read-only', () => {
		const html = read('media/html/blocklyCompare.html');
		assert.match(html, /id="bdTxt" class="bd-txt" hidden/);
		// 切換鈕預設關、只有 TXT 程式才顯示；面板疊在積木區上，切回來不用重排積木
		assert.match(html, /id="bdTxtView"[^>]*aria-pressed="false"[^>]*aria-controls="bdTxt"[^>]*hidden/);
		const cv = html.slice(html.indexOf('<div class="bd-cv">'), html.indexOf('id="bdToast"'));
		assert.ok(cv.includes('id="bdTxt"'), 'the TXT view lives inside the compare canvas area');
		assert.ok(html.indexOf('{txtControlsViewUri}') > 0 && html.indexOf('{txtControlsViewUri}') < html.indexOf('{compareJsUri}'));
		const cmp = read('media/js/blocklyCompare.js');
		assert.match(cmp, /view\.guardReadonly\(canvas\)/);
		assert.match(cmp, /if \(S\.marks\) \{\s*drawTxtOverlay\(/, 'TXT marks follow the show-marks toggle');
		assert.match(cmp, /toggle\.hidden = !data;/);
		// .bd-btn 設了 display，hidden 屬性要另外蓋掉，否則非 TXT 程式也看得到切換鈕
		assert.match(read('media/css/blockDiff.css'), /#bdTxtView\[hidden\] \{\s*display: none;/);
		assert.match(cmp, /toggle\.setAttribute\('aria-pressed', String\(showTxt\)\)/);
		assert.doesNotMatch(cmp, /blockDiffApplyTxt|txtVirtualControlsChanged/, 'the compare page must not write TXT controls');
	});

	test('TXT button differences can be marked and applied by id only, never while the controls run', () => {
		const cmp = read('media/js/blocklyCompare.js');
		// 標記是真的按鈕、有名稱、可用鍵盤聚焦
		assert.match(cmp, /const badge = document\.createElement\('button'\);\s*badge\.type = 'button';/);
		assert.match(cmp, /badge\.setAttribute\('aria-label', tip\);/);
		assert.match(cmp, /badge\.setAttribute\('aria-pressed', String\(S\.checked\.has\(it\.key\)\)\);/);
		// 比較頁只送按鈕 id，按鈕內容由主程式從備份讀
		assert.match(cmp, /vscode\.postMessage\(\{ command: 'blockDiffRestore', requestId, keys, txtIds \}\);/);
		assert.match(cmp, /const txtIds = canApplyTxt\(\) \? txt\.map\(it => it\.id\) : \[\];/);
		const restore = read('media/js/blockDiffRestore.js');
		assert.match(restore, /if \(message\.baseTxt && bridge && bridge\.isTxtBoard\(\) && bridge\.isRunning\(\)\) \{\s*post\(\{ command: 'blockDiffRestoreResult', requestId, ok: false, error: 'txtRunning' \}\);/);
		for (const file of ['media/html/blocklyCompare.html', 'media/html/blocklyEdit.html']) {
			const html = read(file);
			assert.ok(html.indexOf('{txtControlsDiffUri}') > html.indexOf('{blockDiffCoreUri}'), `${file} loads txtControlsDiff after blockDiffCore`);
		}
	});

	test('pages that build HTML escape every text they insert', () => {
		for (const file of ['media/js/blocklyCompare.js', 'media/js/backupManagerV2.js']) {
			const src = read(file);
			const line = src.split('\n').find(l => /const esc = /.test(l));
			assert.ok(line, `${file} must define esc()`);
			const body = line.slice(line.indexOf('=') + 1).trim().replace(/;$/, '');
			const esc = new Function(`return (${body});`)() as (s: string) => string;
			assert.strictEqual(esc(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
		}
		for (const file of ['media/js/blockDiffRestore.js', 'media/js/blockDiffApply.js', 'media/js/blockDiffCore.js']) {
			assert.doesNotMatch(read(file), /innerHTML|insertAdjacentHTML|document\.write/, `${file} must not write HTML`);
		}
	});
});
