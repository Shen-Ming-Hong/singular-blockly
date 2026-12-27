import assert = require('assert');
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { describe, it } from 'mocha';

const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../../..');
const runtime = fs.readFileSync(path.join(root, 'media/js/blocklyRuntime.js'), 'utf8').replace(/\r\n/g, '\n');
const section = runtime.slice(runtime.indexOf('\tconst FOCUS_CLASSES = ['), runtime.indexOf('\tfunction isRebuilding()'));

/** The keyboard-navigation selectors that the installed Blockly injects, written the way the browser reports them. */
function blocklyHasSelectors(): string[] {
	const source = fs.readFileSync(path.join(root, 'node_modules/blockly/blockly_compressed.js'), 'utf8');
	return [...source.matchAll(/([^{}`]*:has\([^{}]*)\{/g)]
		.map(match => match[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\\n/g, ' ').replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim())
		.filter(selector => selector.includes('.blocklyKeyboardNavigation'));
}

function page(body: string) {
	const dom = new JSDOM(`<body>${body}</body>`);
	const { document, MutationObserver } = dom.window;
	let active = false;
	const Blockly = {
		keyboardNavigationController: {
			setIsActive(value: boolean) {
				active = value;
				document.body.classList.toggle('blocklyKeyboardNavigation', value);
			},
			getIsActive: () => active,
		},
	};
	const rules = blocklyHasSelectors().map(selectorText => ({ selectorText }));
	const getElementById = document.getElementById.bind(document);
	document.getElementById = ((id: string) => (id === 'blockly-common-style' ? { sheet: { cssRules: rules } } : getElementById(id))) as never;
	vm.runInNewContext(`${section}\nreplaceKeyboardNavigationHasRules();`, { document, MutationObserver, Blockly, queueMicrotask });
	return { document, rules, controller: Blockly.keyboardNavigationController, settle: () => new Promise(resolve => setTimeout(resolve, 0)) };
}

describe('keyboard navigation styles', () => {
	it('replaces every :has() rule of the installed Blockly, so inserting a block does not restyle all blocks', () => {
		assert.ok(blocklyHasSelectors().length >= 3, 'Blockly no longer uses :has() here; the replacement can be removed');
		for (const { selectorText } of page('').rules) {
			assert.ok(!selectorText.includes(':has('), selectorText);
		}
	});

	// jsdom remembers old :focus-within answers, so the focused field editor is checked in the real editor instead.
	it('keeps the same conditions as classes while keyboard navigation is on', async () => {
		const { document, controller, settle } = page(`
			<div class="blocklyToolbox"></div>
			<svg class="blocklySvg"><g class="blocklyWorkspace"><g id="block"><g id="field" class="blocklyFullBlockField"></g></g></g></svg>
			<svg class="blocklyBlockDragSurface"><g id="dragged"></g></svg>`);
		const has = (selector: string, className: string) => document.querySelector(selector)!.classList.contains(className);
		const field = document.getElementById('field')!;

		field.classList.add('blocklyActiveFocus');
		await settle();
		assert.strictEqual(document.querySelectorAll('[class*="sb-"]').length, 0, 'nothing is tracked in mouse mode');

		controller.setIsActive(true);
		assert.ok(has('.blocklyWorkspace', 'sb-has-active-focus'));
		assert.ok(!has('.blocklyToolbox', 'sb-has-active-focus'));

		field.classList.replace('blocklyActiveFocus', 'blocklyPassiveFocus');
		document.getElementById('dragged')!.classList.add('blocklyActiveFocus');
		await settle();
		assert.ok(!has('.blocklyWorkspace', 'sb-has-active-focus'));
		assert.ok(has('#block', 'sb-has-passive-field'));
		assert.ok(has('.blocklySvg', 'sb-drag-has-active-focus'));

		controller.setIsActive(false);
		assert.strictEqual(document.querySelectorAll('[class*="sb-"]').length, 0);
	});
});
