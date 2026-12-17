/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * Block fragment merge plan (spec 085): pure functions shared by the editor WebView and Node tests.
 * Nothing here touches Blockly or the DOM. The fragment has already passed the Extension Host format
 * check; the editor still checks block types against the contract and runs the round-trip gate on
 * the merged workspace before anything is applied.
 *
 * Merge rules (contract §4): never replace; same source key + item key updates that function; same
 * name with the same content is reused; same name with different content gets a number suffix and
 * the fragment's own calls follow; `main` becomes a new function that is called from the end of the
 * main program only when the user ticks the box (ticked by default when the main program is empty).
 */

(function (root, factory) {
	'use strict';

	const api = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.blockFragmentMerge = api;
	}
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
	'use strict';

	const FUNCTION_TYPE = 'arduino_function';
	const CALL_TYPE = 'arduino_function_call';
	const TAG_PREFIX = 'sbf1:';
	/** Main program block type → statement input that runs the program. Arduino boards use LOOP. */
	const MAIN_INPUTS = { micropython_main: 'MAIN', arduino_setup_loop: 'LOOP', txt_setup: 'DO' };
	const RESET_PROPERTIES = ['id', 'x', 'y', 'data', 'collapsed', 'deletable', 'movable', 'editable'];

	const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

	function tagFor(sourceKey, itemKey) {
		return `${TAG_PREFIX}${sourceKey}#${itemKey}`;
	}

	function escapeXmlAttribute(value) {
		return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	}

	function unescapeXmlAttribute(value) {
		return String(value)
			.replace(/&quot;/g, '"')
			.replace(/&apos;/g, "'")
			.replace(/&lt;/g, '<')
			.replace(/&gt;/g, '>')
			.replace(/&amp;/g, '&');
	}

	const MUTATION_NAME = /(<mutation\b[^>]*?\sname=")([^"]*)(")/;

	/** The function name a call block refers to: an XML mutation (fragments) or a JSON extra state (saved workspaces). */
	function callName(state) {
		if (!state || state.type !== CALL_TYPE) return null;
		const extraState = state.extraState;
		if (extraState && typeof extraState === 'object') return typeof extraState.name === 'string' ? extraState.name : null;
		if (typeof extraState !== 'string') return null;
		const match = MUTATION_NAME.exec(extraState);
		return match ? unescapeXmlAttribute(match[2]) : null;
	}

	function withCallName(extraState, name) {
		if (extraState && typeof extraState === 'object') return Object.assign({}, extraState, { name });
		return extraState.replace(MUTATION_NAME, (_, start, __, end) => `${start}${escapeXmlAttribute(name)}${end}`);
	}

	function mainCallExtraState(name) {
		return `<mutation xmlns="http://www.w3.org/1999/xhtml" version="1" name="${escapeXmlAttribute(name)}" has_return="false" return_type="void"></mutation>`;
	}

	/** Visits every block state in a tree (inputs and next), iteratively. */
	function forEachBlock(rootState, visit) {
		const stack = [rootState];
		while (stack.length > 0) {
			const state = stack.pop();
			if (!state || typeof state !== 'object') continue;
			visit(state);
			for (const input of Object.values(state.inputs || {})) {
				if (input && typeof input === 'object') stack.push(input.block, input.shadow);
			}
			if (state.next && typeof state.next === 'object') stack.push(state.next.block);
		}
	}

	function countBlocks(rootState) {
		let count = 0;
		forEachBlock(rootState, () => {
			count += 1;
		});
		return count;
	}

	/** Removes ids, positions, data and lock flags from a whole tree (in place). */
	function stripTree(rootState) {
		forEachBlock(rootState, state => {
			for (const key of RESET_PROPERTIES) delete state[key];
		});
		return rootState;
	}

	function renameCallsInTree(rootState, renames) {
		forEachBlock(rootState, state => {
			const name = callName(state);
			if (name !== null && Object.prototype.hasOwnProperty.call(renames, name)) {
				state.extraState = withCallName(state.extraState, renames[name]);
			}
		});
	}

	function sortKeys(value) {
		if (Array.isArray(value)) return value.map(sortKeys);
		if (value && typeof value === 'object') {
			const out = {};
			for (const key of Object.keys(value).sort()) out[key] = sortKeys(value[key]);
			return out;
		}
		return value;
	}

	/**
	 * A comparable form of a function definition: no ids, positions or data; variable fields by
	 * name and type (the live workspace saves them by id).
	 */
	function comparable(state, variablesById) {
		const copy = stripTree(clone(state));
		forEachBlock(copy, block => {
			for (const [name, value] of Object.entries(block.fields || {})) {
				if (value && typeof value === 'object') {
					const known = typeof value.id === 'string' ? variablesById.get(value.id) : null;
					block.fields[name] = {
						name: known ? known.name : value.name,
						type: (known ? known.type : value.type) || '',
					};
				}
			}
		});
		return JSON.stringify(sortKeys(copy));
	}

	function functionName(state) {
		const name = state && state.fields && state.fields.NAME;
		return typeof name === 'string' ? name : '';
	}

	/** Finds the main program root in a serialized workspace. */
	function findMainRoot(roots) {
		return roots.find(root => root && Object.prototype.hasOwnProperty.call(MAIN_INPUTS, root.type)) || null;
	}

	function isMainEmpty(mainRoot) {
		if (!mainRoot) return true;
		const input = mainRoot.inputs && mainRoot.inputs[MAIN_INPUTS[mainRoot.type]];
		return !(input && input.block);
	}

	/**
	 * Builds the merge plan.
	 * @param {object} fragment sanitized fragment from the Extension Host
	 * @param {object} currentState Blockly JSON of the live workspace
	 * @param {{normalize?: (state: object) => object}} [options] normalize loads and saves a function
	 *   in a scratch workspace so a fragment that leaves out defaults still compares equal
	 */
	function planMerge(fragment, currentState, options) {
		const normalize = (options && options.normalize) || (state => state);
		const roots = (currentState && currentState.blocks && currentState.blocks.blocks) || [];
		const currentVariables = (currentState && currentState.variables) || [];
		const variablesById = new Map(currentVariables.map(variable => [variable.id, variable]));

		const functions = roots.filter(rootState => rootState && rootState.type === FUNCTION_TYPE);
		const byTag = new Map();
		const byName = new Map();
		for (const fn of functions) {
			if (typeof fn.data === 'string' && fn.data.startsWith(TAG_PREFIX) && !byTag.has(fn.data)) byTag.set(fn.data, fn);
			const name = functionName(fn);
			if (name && !byName.has(name)) byName.set(name, fn);
		}
		const taken = new Set(byName.keys());
		const uniqueName = base => {
			let n = 2;
			while (taken.has(`${base}${n}`)) n += 1;
			return `${base}${n}`;
		};

		const items = fragment.definitions.map(definition => ({
			key: definition.key,
			state: stripTree(clone(definition.block)),
			isMain: false,
		}));
		if (fragment.main) {
			items.push({
				key: fragment.main.key,
				isMain: true,
				state: {
					type: FUNCTION_TYPE,
					extraState: '<mutation xmlns="http://www.w3.org/1999/xhtml"></mutation>',
					fields: { NAME: fragment.main.functionName },
					inputs: { STACK: { block: stripTree(clone(fragment.main.blocks)) } },
				},
			});
		}

		// Pass 1: decide the action and final name of every item.
		const entries = [];
		const renames = {};
		const updatedTargets = new Set();
		for (const item of items) {
			const name = functionName(item.state);
			const tag = tagFor(fragment.source.key, item.key);
			const tagged = byTag.get(tag);
			let entry;
			if (tagged && !updatedTargets.has(tagged.id)) {
				updatedTargets.add(tagged.id);
				const oldName = functionName(tagged);
				let finalName = name;
				if (name !== oldName) {
					// The function being updated gives up its old name first, so sending again keeps `walk2`.
					taken.delete(oldName);
					if (taken.has(name)) finalName = uniqueName(name);
				}
				entry = { key: item.key, action: 'update', name, finalName, oldName, targetId: tagged.id, target: tagged };
			} else if (byName.has(name) && !updatedTargets.has(byName.get(name).id)) {
				entry = { key: item.key, action: 'samename', name, target: byName.get(name) };
			} else {
				const finalName = taken.has(name) ? uniqueName(name) : name;
				entry = { key: item.key, action: finalName === name ? 'add' : 'rename', name, finalName };
			}
			if (entry.finalName) taken.add(entry.finalName);
			entry.item = item;
			entries.push(entry);
		}
		// Pass 2: same-name items compare content after the fragment's own calls are renamed.
		for (const entry of entries) {
			if (entry.finalName && entry.finalName !== entry.name) renames[entry.name] = entry.finalName;
		}
		for (const entry of entries) {
			if (entry.action !== 'samename') continue;
			const candidate = clone(entry.item.state);
			renameCallsInTree(candidate, renames);
			const same = comparable(normalize(candidate), new Map()) === comparable(entry.target, variablesById);
			if (same) {
				entry.action = 'reuse';
				entry.finalName = entry.name;
				entry.targetId = entry.target.id;
			} else {
				entry.action = 'rename';
				entry.finalName = uniqueName(entry.name);
				taken.add(entry.finalName);
				renames[entry.name] = entry.finalName;
			}
			delete entry.target;
		}
		// Pass 3: sending the same blocks again leaves an unchanged function alone instead of rebuilding it.
		for (const entry of entries) {
			if (entry.action !== 'update') continue;
			const candidate = clone(entry.item.state);
			renameCallsInTree(candidate, renames);
			candidate.fields = Object.assign({}, candidate.fields, { NAME: entry.finalName });
			if (comparable(normalize(candidate), new Map()) === comparable(entry.target, variablesById)) {
				entry.action = 'reuse';
				delete entry.oldName;
			}
			delete entry.target;
		}

		// Build the new roots and updates with every call renamed.
		const newRoots = [];
		const updates = [];
		let blockCount = 0;
		let mainFunctionName = null;
		for (const entry of entries) {
			const state = clone(entry.item.state);
			renameCallsInTree(state, renames);
			state.fields = Object.assign({}, state.fields, { NAME: entry.finalName });
			if (entry.item.isMain) mainFunctionName = entry.finalName;
			const tag = tagFor(fragment.source.key, entry.key);
			if (entry.action === 'add' || entry.action === 'rename') {
				state.data = tag;
				newRoots.push({ key: entry.key, state });
				blockCount += countBlocks(state);
			} else if (entry.action === 'update') {
				const stack = state.inputs && state.inputs.STACK ? state.inputs.STACK : null;
				updates.push({
					key: entry.key,
					targetId: entry.targetId,
					finalName: entry.finalName,
					oldName: entry.oldName,
					extraState: state.extraState,
					stack: stack ? clone(stack) : null,
					data: tag,
				});
				blockCount += stack && stack.block ? countBlocks(stack.block) : 0;
			}
			delete entry.item;
		}
		// An update that renamed a function also renames calls already in the project.
		const projectRenames = {};
		for (const update of updates) {
			if (update.oldName && update.oldName !== update.finalName) projectRenames[update.oldName] = update.finalName;
		}

		const knownVariables = new Set(currentVariables.map(variable => `${variable.name}\u0000${variable.type || ''}`));
		const variablesToCreate = [];
		for (const variable of fragment.variables || []) {
			const id = `${variable.name}\u0000${variable.type || ''}`;
			if (!knownVariables.has(id)) {
				knownVariables.add(id);
				variablesToCreate.push({ name: variable.name, type: variable.type || '' });
			}
		}

		const mainRoot = findMainRoot(roots);
		return {
			entries,
			callRenames: renames,
			projectRenames,
			newRoots,
			updates,
			variablesToCreate,
			// The optional call in the main program is not counted; the dialog adds it when the box is ticked.
			blockCount,
			mainRootId: mainRoot ? mainRoot.id || null : null,
			mainInput: mainRoot ? MAIN_INPUTS[mainRoot.type] : null,
			mainEmpty: isMainEmpty(mainRoot),
			mainFunctionName,
		};
	}

	function summarize(plan) {
		const names = action => plan.entries.filter(entry => entry.action === action);
		return {
			added: names('add').map(entry => entry.finalName),
			updated: names('update').map(entry => entry.finalName),
			reused: names('reuse').map(entry => entry.finalName),
			renamed: names('rename').map(entry => ({ from: entry.name, to: entry.finalName })),
			blockCount: plan.blockCount,
		};
	}

	function mainCallState(plan) {
		return plan.mainFunctionName ? { type: CALL_TYPE, extraState: mainCallExtraState(plan.mainFunctionName) } : null;
	}

	/**
	 * The merged workspace JSON (for the round-trip gate and the preview). Positions of new roots are
	 * rough here; the live apply places them next to the existing blocks.
	 */
	/** Gives every block without an id a new one, so the compare tab can mark the added blocks. */
	function assignIds(rootState, createId) {
		forEachBlock(rootState, state => {
			if (typeof state.id !== 'string') state.id = createId();
		});
		return rootState;
	}

	function buildMergedState(currentState, plan, options) {
		const includeMainCall = Boolean(options && options.includeMainCall);
		const createId = (options && options.createId) || (() => `sbf_${Math.random().toString(36).slice(2)}`);
		const merged = clone(currentState) || {};
		merged.blocks = merged.blocks || { languageVersion: 0, blocks: [] };
		merged.blocks.blocks = merged.blocks.blocks || [];
		const roots = merged.blocks.blocks;

		if (Object.keys(plan.projectRenames).length > 0) {
			for (const rootState of roots) renameCallsInTree(rootState, plan.projectRenames);
		}
		for (const update of plan.updates) {
			const target = roots.find(rootState => rootState.id === update.targetId);
			if (!target) continue;
			target.fields = Object.assign({}, target.fields, { NAME: update.finalName });
			if (typeof update.extraState === 'string') target.extraState = update.extraState;
			target.data = update.data;
			target.inputs = Object.assign({}, target.inputs);
			if (update.stack && update.stack.block) target.inputs.STACK = { block: assignIds(clone(update.stack.block), createId) };
			else if (update.stack) target.inputs.STACK = clone(update.stack);
			else delete target.inputs.STACK;
		}
		let maxX = 0;
		for (const rootState of roots) maxX = Math.max(maxX, Number(rootState.x) || 0);
		let y = 0;
		for (const newRoot of plan.newRoots) {
			roots.push(assignIds(Object.assign(clone(newRoot.state), { x: maxX + 400, y }), createId));
			y += 200;
		}
		if (plan.variablesToCreate.length > 0) {
			merged.variables = (merged.variables || []).concat(
				plan.variablesToCreate.map(variable => ({ name: variable.name, type: variable.type, id: createId() }))
			);
		}
		const call = mainCallState(plan);
		if (call) call.id = createId();
		if (includeMainCall && call && plan.mainInput) {
			const mainRoot = roots.find(rootState => rootState.id === plan.mainRootId) || findMainRoot(roots);
			if (mainRoot) {
				mainRoot.inputs = mainRoot.inputs || {};
				const input = mainRoot.inputs[plan.mainInput] || (mainRoot.inputs[plan.mainInput] = {});
				if (!input.block) {
					input.block = call;
				} else {
					let last = input.block;
					while (last.next && last.next.block) last = last.next.block;
					last.next = { block: call };
				}
			}
		}
		return merged;
	}

	/** Every block type in the fragment (for the contract check). */
	function fragmentBlockTypes(fragment) {
		const types = new Set();
		const roots = fragment.definitions.map(definition => definition.block);
		if (fragment.main) roots.push(fragment.main.blocks);
		for (const rootState of roots) forEachBlock(rootState, state => types.add(state.type));
		if (fragment.main) types.add(CALL_TYPE);
		return Array.from(types);
	}

	return Object.freeze({
		TAG_PREFIX,
		MAIN_INPUTS,
		tagFor,
		callName,
		withCallName,
		mainCallExtraState,
		mainCallState,
		countBlocks,
		comparable,
		planMerge,
		summarize,
		buildMergedState,
		fragmentBlockTypes,
		isMainEmpty,
		findMainRoot,
	});
});
