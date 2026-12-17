/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * Block fragment import in the Blockly editor (spec 085).
 * The Extension Host has already checked the fragment format. Here the editor checks every block type
 * against the board contract, plans the merge (blockFragmentMerge.js), runs the same round-trip gate as
 * AI workspace writes on the merged workspace, asks the user in the shared in-page confirm dialog,
 * waits for the named backup, then applies everything in one Blockly event group so one Ctrl+Z undoes
 * the whole import. Nothing is uploaded.
 */
(function () {
	'use strict';

	const merge = window.blockFragmentMerge;
	const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
	const SNACKBAR_MS = 10000;
	/** Placement rules from the spec: new functions start 80px right of the existing blocks, 40px apart. */
	const PLACE_GAP_X = 80;
	const PLACE_GAP_Y = 40;

	let deps = null;
	let active = null;
	const waiters = new Map();

	const t = (key, fallback, ...args) => {
		let text = (window.languageManager && window.languageManager.getMessage(key, fallback)) || fallback;
		args.forEach((value, index) => {
			text = text.split(`{${index}}`).join(String(value));
		});
		return text;
	};

	const warn = (message, detail) => {
		if (typeof log !== 'undefined' && log.warn) {
			log.warn(message, detail);
		}
	};

	const post = message => deps.postMessage(message);

	/**
	 * Blockly fires change events on the next animation frame. While the compare tab covers the editor
	 * the frame never comes and the undo stack misses the change, so use a timer for this one apply.
	 */
	function withTimerFrames(fn) {
		const native = window.requestAnimationFrame;
		window.requestAnimationFrame = callback => setTimeout(() => callback(performance.now()), 0);
		try {
			return fn();
		} finally {
			window.requestAnimationFrame = native;
		}
	}

	function waitFor(command, requestId) {
		return new Promise(resolve => {
			waiters.set(`${command}:${requestId}`, resolve);
		});
	}

	function settle(command, message) {
		const key = `${command}:${message.requestId}`;
		const resolve = waiters.get(key);
		if (resolve) {
			waiters.delete(key);
			resolve(message);
		}
	}

	function boardName(board) {
		return (window.BOARD_CONFIGS && window.BOARD_CONFIGS[board] && window.BOARD_CONFIGS[board].name) || board || '';
	}

	function originLabel(origin) {
		if (origin && origin.kind === 'clipboard') {
			return t('BLOCK_IMPORT_ORIGIN_CLIPBOARD', 'the clipboard');
		}
		return (origin && typeof origin.label === 'string' && origin.label) || '';
	}

	/** Block types that this board's contract does not have (first five, for the error message). */
	function unknownBlockTypes(fragment) {
		const contract = window.SINGULAR_BLOCK_CONTRACT;
		const byType = new Map(((contract && contract.blocks) || []).map(entry => [entry.type, entry]));
		const unknown = [];
		for (const type of merge.fragmentBlockTypes(fragment)) {
			const entry = byType.get(type);
			const known = Boolean(Blockly.Blocks[type]) && entry && Array.isArray(entry.boards) && entry.boards.includes(fragment.board);
			if (!known) {
				unknown.push(type);
			}
		}
		return unknown.slice(0, 5);
	}

	/**
	 * Fragments write call and function mutations as XML text; the editor's loader turns them into the JSON
	 * extra state these blocks read. Blocks appended outside a full workspace load need the same step.
	 */
	function prepare(state) {
		const copy = JSON.parse(JSON.stringify(state));
		const runtime = window.blocklyRuntime;
		if (runtime && typeof runtime.normalizeWorkspaceState === 'function') {
			runtime.normalizeWorkspaceState({ blocks: { languageVersion: 0, blocks: [copy] } });
		}
		return copy;
	}

	/** The same step for a whole merged workspace, so the preview compares JSON extra state with JSON. */
	function prepareWorkspace(state) {
		const runtime = window.blocklyRuntime;
		if (runtime && typeof runtime.normalizeWorkspaceState === 'function') {
			runtime.normalizeWorkspaceState(state);
		}
		return state;
	}

	function append(state, ws) {
		return Blockly.serialization.blocks.append(prepare(state), ws, { recordUndo: true });
	}

	/**
	 * Loads a function definition in a scratch workspace and saves it again, so a fragment that leaves out
	 * default fields still compares equal to the same function already in the project. Variable fields come
	 * back as name and type (the scratch workspace's variable ids mean nothing elsewhere).
	 */
	function normalize(state) {
		const scratch = new Blockly.Workspace();
		const originalGetter = window.getBlocklyWorkspace;
		try {
			window.getBlocklyWorkspace = () => scratch;
			const block = Blockly.serialization.blocks.append(prepare(state), scratch, { recordUndo: false });
			const saved = Blockly.serialization.blocks.save(block, { addCoordinates: false, saveIds: false });
			const visit = node => {
				if (!node || typeof node !== 'object') return;
				for (const [name, value] of Object.entries(node.fields || {})) {
					if (value && typeof value === 'object' && typeof value.id === 'string') {
						const variable = scratch.getVariableMap().getVariableById(value.id);
						node.fields[name] = variable ? { name: variable.getName(), type: variable.getType() || '' } : value;
					}
				}
				for (const input of Object.values(node.inputs || {})) {
					if (input) {
						visit(input.block);
						visit(input.shadow);
					}
				}
				if (node.next) visit(node.next.block);
			};
			visit(saved);
			return saved || state;
		} catch (error) {
			warn('[block-import] Could not normalize a function for comparison', String(error));
			return state;
		} finally {
			window.getBlocklyWorkspace = originalGetter;
			scratch.dispose();
		}
	}

	/** The workspace JSON the plan is made against; an empty project that changes board starts from the new main block. */
	function planningState(ws, fragment, switching) {
		const live = Blockly.serialization.workspaces.save(ws);
		if (!switching) {
			return live;
		}
		return {
			blocks: { languageVersion: 0, blocks: [{ type: deps.mainBlockTypeFor(fragment.board), id: 'sbf_main', x: 40, y: 40 }] },
			...(live.variables ? { variables: live.variables } : {}),
		};
	}

	function makePlan(fragment, state) {
		return merge.planMerge(fragment, state, { normalize });
	}

	/** Runs the shared candidate gate (round-trip, contract, orphans, dynamic dropdowns) on the merged workspace. */
	function validate(state, board) {
		const result = deps.validateCandidate({ requestId: 'block-import', document: { workspace: state, board } });
		return result && result.valid ? null : (result && result.issue) || { code: 'ROUND_TRIP_FAILED' };
	}

	function confirmItems(summary) {
		const items = [];
		summary.added.forEach(name => items.push(t('BLOCK_IMPORT_ITEM_ADDED', 'Add function “{0}”', name)));
		summary.updated.forEach(name => items.push(t('BLOCK_IMPORT_ITEM_UPDATED', 'Update function “{0}”', name)));
		summary.reused.forEach(name => items.push(t('BLOCK_IMPORT_ITEM_REUSED', 'Keep the existing “{0}” (same blocks)', name)));
		summary.renamed.forEach(entry =>
			items.push(t('BLOCK_IMPORT_ITEM_RENAMED', '“{0}” already exists with other blocks, so the new one is named “{1}”', entry.from, entry.to))
		);
		return items;
	}

	function finish(requestId, outcome, extra) {
		active = null;
		post(Object.assign({ command: 'blockImportDone', requestId, outcome }, extra || {}));
	}

	function reject(requestId, code, detail, extra) {
		finish(requestId, 'rejected', Object.assign({ code }, detail ? { detail: String(detail).slice(0, 200) } : {}, extra || {}));
	}

	async function start(message) {
		const requestId = message.requestId;
		const fragment = message.fragment;
		if (!deps || !merge || typeof requestId !== 'string' || !REQUEST_ID.test(requestId) || !fragment || typeof fragment !== 'object') {
			return;
		}
		if (active) {
			// The host allows one import at a time; anything else is stale.
			reject(requestId, 'BUSY');
			return;
		}
		active = { requestId };
		try {
			await run(message);
		} catch (error) {
			warn('[block-import] Import failed', String(error));
			if (active && active.requestId === requestId) {
				reject(requestId, 'ROUND_TRIP_FAILED');
			}
		}
	}

	async function run(message) {
		const { requestId, fragment } = message;
		const ws = deps.getWorkspace();
		if (!ws) {
			reject(requestId, 'EDITOR_NOT_OPEN');
			return;
		}
		const currentBoard = deps.getBoard();
		const switching = fragment.board !== currentBoard;
		if (switching && !deps.isProjectEmpty(ws)) {
			reject(requestId, 'FRAGMENT_BOARD_MISMATCH', boardName(fragment.board), { projectBoard: boardName(currentBoard) });
			return;
		}
		const unknown = unknownBlockTypes(fragment);
		if (unknown.length > 0) {
			reject(requestId, 'FRAGMENT_UNKNOWN_BLOCK', unknown.join(', '));
			return;
		}

		const base = planningState(ws, fragment, switching);
		const plan = makePlan(fragment, base);
		const issue = validate(merge.buildMergedState(base, plan, { includeMainCall: true }), fragment.board);
		if (issue) {
			reject(requestId, issue.code, issue.blockType);
			return;
		}

		const summary = merge.summarize(plan);
		const hasMainCall = Boolean(plan.mainFunctionName && plan.mainInput);
		let previewAvailable = Boolean(message.previewAvailable);
		let includeMainCall = hasMainCall && plan.mainEmpty;
		for (;;) {
			const choice = await showConfirmChoice({
				title: t('BLOCK_IMPORT_CONFIRM_TITLE', 'Add these blocks to this project?'),
				message: t(
					'BLOCK_IMPORT_CONFIRM_MESSAGE',
					'“{0}” from {1} will be added to “{2}” ({3} blocks):',
					fragment.source.title,
					originLabel(message.origin),
					message.projectName || '',
					summary.blockCount
				),
				items: confirmItems(summary),
				detail: switching
					? t('BLOCK_IMPORT_CONFIRM_DETAIL_BOARD', 'The project is empty, so it switches to {0}. A backup is made before adding.', boardName(fragment.board))
					: t('BLOCK_IMPORT_CONFIRM_DETAIL', 'Existing blocks are not removed. A backup is made before adding.'),
				checkbox: hasMainCall
					? { label: t('BLOCK_IMPORT_RUN_IN_MAIN', 'Also run “{0}” at the end of the main program', plan.mainFunctionName), checked: includeMainCall }
					: undefined,
				confirmLabel: t('BLOCK_IMPORT_ADD', 'Add'),
				secondaryLabel: previewAvailable ? t('BLOCK_IMPORT_PREVIEW', 'Preview') : undefined,
				cancelLabel: t('CONFIRM_DIALOG_CANCEL', 'Cancel'),
			});
			includeMainCall = hasMainCall && choice.checked;
			if (choice.action === 'cancel') {
				finish(requestId, 'cancelled');
				return;
			}
			if (choice.action === 'confirm') {
				break;
			}
			post({
				command: 'blockImportPreview',
				requestId,
				state: prepareWorkspace(merge.buildMergedState(base, plan, { includeMainCall })),
				...(switching ? {} : { current: base }),
				board: fragment.board,
			});
			const decision = await waitFor('blockImportPreviewDecision', requestId);
			if (decision.decision === 'add') {
				break;
			}
			if (decision.decision === 'unavailable') {
				previewAvailable = false;
				continue;
			}
			finish(requestId, 'cancelled');
			return;
		}

		// Back up first; nothing changes when the backup fails.
		post(
			deps.appendTxtPayload(
				{ command: 'blockImportBackup', requestId, state: Blockly.serialization.workspaces.save(ws), board: currentBoard },
				currentBoard
			)
		);
		const backup = await waitFor('blockImportBackupResult', requestId);
		if (!backup.ok) {
			// The host shows the error notification; nothing was changed.
			reject(requestId, 'BACKUP_FAILED');
			return;
		}

		if (switching) {
			await deps.switchBoard(fragment.board);
			// Let the board switch's own changes reach the undo stack first; they are not part of the import.
			await new Promise(resolve => setTimeout(resolve, 100));
		}
		// Plan again against the live workspace right before applying, and check it once more.
		const live = Blockly.serialization.workspaces.save(ws);
		const finalPlan = makePlan(fragment, live);
		const finalIssue = validate(merge.buildMergedState(live, finalPlan, { includeMainCall }), fragment.board);
		if (finalIssue) {
			reject(requestId, finalIssue.code, finalIssue.blockType);
			return;
		}
		const applied = apply(ws, finalPlan, includeMainCall);
		deps.save();
		const finalSummary = merge.summarize(finalPlan);
		showDone(ws, applied, finalSummary, message.origin, backup.name);
		finish(requestId, 'applied', {
			summary: {
				added: finalSummary.added.length + finalSummary.renamed.length,
				updated: finalSummary.updated.length,
				reused: finalSummary.reused.length,
				renamed: finalSummary.renamed.length,
				blockCount: finalSummary.blockCount,
			},
		});
	}

	function fireMutation(block, before) {
		const after = JSON.stringify(block.saveExtraState());
		if (after !== before) {
			const BlockChange = Blockly.Events.get(Blockly.Events.BLOCK_CHANGE);
			Blockly.Events.fire(new BlockChange(block, 'mutation', null, before, after));
		}
	}

	const FOLLOW_UP_MS = 500;

	/**
	 * Some blocks react to the import a moment later (call blocks refresh their shape after 100ms). Those
	 * follow-up changes join the import's group so one Ctrl+Z, or Undo, still takes back the whole import.
	 */
	function adoptFollowUps(ws, group, firstIndex) {
		setTimeout(() => {
			const stack = typeof ws.getUndoStack === 'function' ? ws.getUndoStack() : null;
			if (!stack) return;
			for (let i = firstIndex; i < stack.length; i++) {
				stack[i].group = group;
			}
		}, FOLLOW_UP_MS);
	}

	/** Applies the plan in one event group. Returns the group id and the first function to show. */
	function apply(ws, plan, includeMainCall) {
		const undoStack = typeof ws.getUndoStack === 'function' ? ws.getUndoStack() : null;
		const firstIndex = undoStack ? undoStack.length : 0;
		Blockly.Events.setGroup(true);
		const group = Blockly.Events.getGroup();
		let focusId = null;
		try {
			withTimerFrames(() => {
				const variables = ws.getVariableMap();
				for (const variable of plan.variablesToCreate) {
					if (!variables.getVariable(variable.name, variable.type)) {
						variables.createVariable(variable.name, variable.type);
					}
				}
				// Calls already in the project follow a function the update renames.
				const renames = plan.projectRenames;
				if (Object.keys(renames).length > 0) {
					for (const call of ws.getBlocksByType('arduino_function_call', false)) {
						const name = call.getFieldValue('NAME');
						if (Object.prototype.hasOwnProperty.call(renames, name)) {
							const before = JSON.stringify(call.saveExtraState());
							call.loadExtraState(Object.assign({}, call.saveExtraState(), { name: renames[name] }));
							fireMutation(call, before);
						}
					}
				}
				// Updates replace the function in place: same position, the new name and blocks.
				for (const update of plan.updates) {
					const old = ws.getBlockById(update.targetId);
					if (!old) continue;
					const xy = old.getRelativeToSurfaceXY();
					old.dispose(false);
					const state = {
						type: 'arduino_function',
						x: xy.x,
						y: xy.y,
						fields: { NAME: update.finalName },
						data: update.data,
						...(update.extraState !== undefined ? { extraState: update.extraState } : {}),
						...(update.stack ? { inputs: { STACK: update.stack } } : {}),
					};
					const block = append(state, ws);
					focusId = focusId || block.id;
				}
				// New functions go to the right of everything, top to bottom.
				if (plan.newRoots.length > 0) {
					const box = ws.getBlocksBoundingBox();
					const hasBlocks = ws.getTopBlocks(false).length > 0;
					const x = hasBlocks ? box.right + PLACE_GAP_X : 40;
					let y = hasBlocks ? box.top : 40;
					for (const root of plan.newRoots) {
						const block = append(Object.assign({}, root.state, { x, y }), ws);
						focusId = focusId || block.id;
						y += block.getHeightWidth().height + PLACE_GAP_Y;
					}
				}
				const call = includeMainCall ? merge.mainCallState(plan) : null;
				const mainRoot = call && (ws.getBlockById(plan.mainRootId) || ws.getTopBlocks(false).find(block => merge.MAIN_INPUTS[block.type]));
				const input = mainRoot && mainRoot.getInput(merge.MAIN_INPUTS[mainRoot.type]);
				if (call && input && input.connection) {
					const callBlock = append(call, ws);
					let last = input.connection.targetBlock();
					if (!last) {
						input.connection.connect(callBlock.previousConnection);
					} else {
						while (last.getNextBlock()) last = last.getNextBlock();
						last.nextConnection.connect(callBlock.previousConnection);
					}
				}
			});
		} finally {
			Blockly.Events.setGroup(false);
		}
		adoptFollowUps(ws, group, firstIndex);
		return { group, focusId };
	}

	function undoImport(ws, group) {
		const stack = typeof ws.getUndoStack === 'function' ? ws.getUndoStack() : null;
		const top = stack && stack[stack.length - 1];
		if (!top || top.group !== group) {
			toastError(t('BLOCK_IMPORT_UNDO_UNAVAILABLE', 'The project changed after the import. Use Ctrl+Z or the backup instead.'));
			return false;
		}
		withTimerFrames(() => ws.undo(false));
		setTimeout(() => deps.save(), 0);
		return true;
	}

	function toastError(text) {
		if (deps && deps.toast) {
			deps.toast(text, 'error');
		}
	}

	let snackbar = null;

	function hideSnackbar() {
		if (snackbar) {
			snackbar.dispose();
			snackbar = null;
		}
	}

	/**
	 * In-editor status message with two actions, bottom left (VS Code notifications use the bottom right).
	 * It stays while hovered or focused (WCAG 2.2.1) and is announced by screen readers.
	 */
	function showSnackbar(text, actions) {
		hideSnackbar();
		const el = document.createElement('div');
		el.className = 'block-import-snackbar';
		const live = document.createElement('span');
		live.className = 'block-import-snackbar-text';
		live.setAttribute('role', 'status');
		live.setAttribute('aria-live', 'polite');
		el.appendChild(live);
		const buttons = actions.map((action, index) => {
			const button = document.createElement('button');
			button.type = 'button';
			button.className = index === 0 ? 'primary-btn' : 'secondary-btn';
			button.textContent = action.label;
			button.addEventListener('click', () => {
				hideSnackbar();
				action.run();
			});
			return button;
		});
		el.append(...buttons);
		document.body.appendChild(el);
		// Fill the live region after it is in the page so screen readers announce it.
		requestAnimationFrame(() => {
			live.textContent = text;
			el.classList.add('visible');
		});
		let timer = null;
		const schedule = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				if (!el.matches(':hover') && !el.contains(document.activeElement)) {
					hideSnackbar();
				} else {
					schedule();
				}
			}, SNACKBAR_MS);
		};
		const onKey = event => {
			if (event.key === 'Escape' && el.contains(document.activeElement)) {
				hideSnackbar();
			}
		};
		el.addEventListener('keydown', onKey);
		schedule();
		snackbar = {
			element: el,
			dispose() {
				clearTimeout(timer);
				el.remove();
			},
		};
		return snackbar;
	}

	function showDone(ws, applied, summary, origin, backupName) {
		if (applied.focusId) {
			const block = ws.getBlockById(applied.focusId);
			if (block) {
				ws.centerOnBlock(block.id);
				const focus = typeof Blockly.getFocusManager === 'function' ? Blockly.getFocusManager() : null;
				if (focus) {
					focus.focusNode(block);
				} else {
					block.select();
				}
			}
		}
		const added = summary.added.length + summary.renamed.length;
		const text = t('BLOCK_IMPORT_DONE', 'Added {0} functions and updated {1} (from {2}).', added, summary.updated.length, originLabel(origin));
		showSnackbar(text, [
			{ label: t('BLOCK_IMPORT_UNDO', 'Undo'), run: () => undoImport(ws, applied.group) },
			{ label: t('BLOCK_IMPORT_VIEW_BACKUP', 'View backup'), run: () => deps.openBackups(backupName) },
		]);
	}

	function handleMessage(message) {
		if (!message || typeof message.command !== 'string') {
			return false;
		}
		switch (message.command) {
			case 'blockImportStart':
				void start(message);
				return true;
			case 'blockImportBackupResult':
			case 'blockImportPreviewDecision':
				settle(message.command, message);
				return true;
			default:
				return false;
		}
	}

	window.blockImport = Object.freeze({
		init(options) {
			deps = options;
		},
		handleMessage,
	});
})();
