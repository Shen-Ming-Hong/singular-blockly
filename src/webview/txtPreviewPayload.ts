/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { PreviewWarning } from '../types/previewMessages';
import { TxtVirtualControlsDocument, normalizeTxtVirtualControlsDocument } from '../types/txtVirtualControls';

/** 備份或目前程式裡的 TXT 虛擬控制面板，整理成預覽頁與比較頁用的唯讀資料，並列出要提醒的問題 */
export interface TxtPreviewPayload {
	txtVirtualControls?: TxtVirtualControlsDocument;
	previewWarnings: PreviewWarning[];
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getStringValue(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function hasFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function controlNeedsRecovery(control: Record<string, unknown>): boolean {
	const position = isObjectRecord(control.position) ? control.position : undefined;
	const size = isObjectRecord(control.size) ? control.size : undefined;
	const style = isObjectRecord(control.style) ? control.style : undefined;

	return (
		!getStringValue(control.displayName) ||
		!getStringValue(control.identifier) ||
		!position ||
		!hasFiniteNumber(position.x) ||
		!hasFiniteNumber(position.y) ||
		!size ||
		!hasFiniteNumber(size.width) ||
		!hasFiniteNumber(size.height) ||
		!style ||
		!getStringValue(style.backgroundColor) ||
		!getStringValue(style.textColor)
	);
}

function collectReferencedTxtVirtualControlIds(workspaceState: unknown): Map<string, { blockId?: string; fallbackText?: string }> {
	const references = new Map<string, { blockId?: string; fallbackText?: string }>();

	const visitBlock = (blockState: unknown) => {
		if (!isObjectRecord(blockState)) {
			return;
		}

		if (blockState.type === 'txt_virtual_button_state') {
			const fields = isObjectRecord(blockState.fields) ? blockState.fields : undefined;
			const stableId = getStringValue(fields?.BUTTON_ID);
			if (stableId && stableId !== '__none__' && !references.has(stableId)) {
				const extraState = isObjectRecord(blockState.extraState) ? blockState.extraState : undefined;
				references.set(stableId, {
					blockId: getStringValue(blockState.id) || undefined,
					fallbackText: getStringValue(extraState?.displayNameSnapshot) || stableId,
				});
			}
		}

		const inputs = isObjectRecord(blockState.inputs) ? blockState.inputs : undefined;
		if (inputs) {
			for (const inputState of Object.values(inputs)) {
				if (isObjectRecord(inputState) && inputState.block) {
					visitBlock(inputState.block);
				}
			}
		}

		const next = isObjectRecord(blockState.next) ? blockState.next : undefined;
		if (next?.block) {
			visitBlock(next.block);
		}
	};

	const workspace = isObjectRecord(workspaceState) ? workspaceState : undefined;
	const blocksContainer = isObjectRecord(workspace?.blocks) ? workspace.blocks : undefined;
	const topBlocks = Array.isArray(blocksContainer?.blocks) ? blocksContainer.blocks : [];
	for (const block of topBlocks) {
		visitBlock(block);
	}

	return references;
}

export function buildTxtPreviewPayload(rawDocument: unknown, workspaceState: unknown): TxtPreviewPayload {
	const previewWarnings: PreviewWarning[] = [];
	const hasDocument = isObjectRecord(rawDocument);
	const rawControls = hasDocument && Array.isArray(rawDocument.controls) ? rawDocument.controls : [];

	if (!hasDocument) {
		previewWarnings.push({
			code: 'legacy-missing-document',
			severity: 'info',
			scope: 'canvas',
		});
	} else if (rawControls.length === 0) {
		previewWarnings.push({
			code: 'empty-controls',
			severity: 'info',
			scope: 'canvas',
		});
	}

	for (const [index, control] of rawControls.entries()) {
		if (!isObjectRecord(control)) {
			previewWarnings.push({
				code: 'invalid-control-shape',
				severity: 'warning',
				scope: 'control',
				fallbackText: `Control #${index + 1}`,
			});
			continue;
		}

		const stableId = getStringValue(control.stableId);
		if (!stableId) {
			previewWarnings.push({
				code: 'invalid-control-shape',
				severity: 'warning',
				scope: 'control',
				fallbackText: getStringValue(control.displayName) || `Control #${index + 1}`,
			});
			continue;
		}

		if (controlNeedsRecovery(control)) {
			previewWarnings.push({
				code: 'invalid-control-shape',
				severity: 'warning',
				scope: 'control',
				stableId,
				fallbackText: getStringValue(control.displayName) || stableId,
			});
		}
	}

	const txtVirtualControls = normalizeTxtVirtualControlsDocument(rawDocument, { forceEditingMode: true });
	const validControlIds = new Set(txtVirtualControls.controls.map(control => control.stableId));
	const references = collectReferencedTxtVirtualControlIds(workspaceState);
	for (const [stableId, reference] of references.entries()) {
		if (!validControlIds.has(stableId)) {
			previewWarnings.push({
				code: 'missing-control-reference',
				severity: 'warning',
				scope: 'reference',
				stableId,
				blockId: reference.blockId,
				fallbackText: reference.fallbackText,
			});
		}
	}

	return {
		txtVirtualControls,
		previewWarnings,
	};
}
