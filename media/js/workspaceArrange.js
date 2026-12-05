/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 橫向整理積木的版面規則（純計算，不碰 Blockly）。
 *
 * 規則：
 * 1. 主程式積木固定在第一欄最上面，其他積木依原本由左到右、由上到下的順序放（Ray，2026-12-03）。
 * 2. 放積木時優先補進左邊還有空間的欄，各欄高度盡量平均，排成方形、不要排成 T 形（Ray，2026-12-03）。
 * 3. 每欄寬度跟著該欄最寬的積木。
 * 4. 欄數只看積木本身，與縮放、視窗大小都無關（Ray，2026-12-05 選定 MakeCode 做法）：
 *    MakeCode「Format Code」用積木總面積決定版面寬度；這裡把每種欄數都試一次，挑整體長寬比
 *    最接近黃金比例 1.62（約等於 16:10 螢幕）的那個，所以同一支程式不論怎麼縮放都排出同樣結果，
 *    縮放到看得到全部時也會接近填滿畫面。
 *    歷史：12/3 起依「目前縮放下看得到的範圍」排（同一支程式縮放不同就排得不同）；12/5 #345 改成
 *    固定用 100% 畫面換算，縮小檢視時只排兩欄、右邊大片空白，#348 改回；之後 Ray 選定本規則。
 *    不要再改回依畫面大小排列。
 *
 * 用 UMD 包裝，讓 WebView 與 Node 測試共用同一份規則。
 */

(function (root, factory) {
	'use strict';

	const api = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.workspaceArrange = api;
	}
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
	'use strict';

	function measureColumns(items, columns, columnGap, rowGap) {
		const widths = columns.map(column => Math.max(...column.map(index => items[index].width)));
		const heights = columns.map(
			column => column.reduce((sum, index) => sum + items[index].height, 0) + rowGap * (column.length - 1)
		);
		const width = widths.reduce((sum, value) => sum + value, 0) + columnGap * (columns.length - 1);
		return { widths, heights, width, height: Math.max(...heights) };
	}

	/**
	 * 往左補：依順序放積木，每個積木放進最左邊還放得下的那一欄（高度不超過 cap），
	 * 每一欄都放不下才開新欄。這樣後面的小積木會補到左邊的空位，不會一直往右長。
	 */
	function fillLeftFirst(heights, cap, rowGap) {
		const columns = [];
		const used = [];
		heights.forEach((height, index) => {
			const target = used.findIndex(value => value + rowGap + height <= cap);
			if (target === -1) {
				columns.push([index]);
				used.push(height);
				return;
			}
			columns[target].push(index);
			used[target] += rowGap + height;
		});
		return columns;
	}

	/**
	 * 在 [low, high] 之間找最小的欄高上限，讓 accept(版面) 成立；找不到就用 high。
	 */
	function smallestCap(low, high, layoutFor, accept) {
		let best = layoutFor(high);
		if (!accept(best)) {
			return best;
		}
		for (let i = 0; i < 40 && high - low > 0.5; i++) {
			const mid = (low + high) / 2;
			const candidate = layoutFor(mid);
			if (accept(candidate)) {
				high = mid;
				best = candidate;
			} else {
				low = mid;
			}
		}
		return best;
	}

	const GOLDEN_RATIO = 1.62;

	/**
	 * 計算橫向整理的版面（與縮放、視窗大小無關）。
	 * @param {Array<{id: string, width: number, height: number}>} items 已排好順序的積木外框（工作區座標）
	 * @param {{columnGap: number, rowGap: number, ratio?: number}} options ratio 是目標長寬比，預設黃金比例
	 * @returns {{columns: string[][], positions: Array<{id: string, x: number, y: number}>, width: number, height: number}}
	 *   positions 是相對於版面左上角的座標。
	 */
	function planColumns(items, options) {
		if (!Array.isArray(items) || items.length === 0) {
			return { columns: [], positions: [], width: 0, height: 0 };
		}
		const { columnGap, rowGap } = options;
		const ratio = options.ratio > 0 ? options.ratio : GOLDEN_RATIO;
		const heights = items.map(item => item.height);
		const tallest = Math.max(...heights);
		const total = heights.reduce((sum, height) => sum + height, 0) + rowGap * (heights.length - 1);
		const layoutFor = cap => {
			const columns = fillLeftFirst(heights, cap, rowGap);
			return { columns, size: measureColumns(items, columns, columnGap, rowGap) };
		};

		// 每種欄數都試一次：先用最矮的欄高上限把各欄拉平，再挑長寬比最接近目標的；一樣接近時取欄數少的。
		let best = null;
		let bestScore = Infinity;
		let previousCount = 0;
		for (let count = 1; count <= items.length; count++) {
			const layout = smallestCap(tallest, total, layoutFor, candidate => candidate.columns.length <= count);
			if (layout.columns.length <= previousCount) {
				continue;
			}
			previousCount = layout.columns.length;
			const score = Math.abs(Math.log(layout.size.width / layout.size.height / ratio));
			if (score < bestScore - 1e-9) {
				best = layout;
				bestScore = score;
			}
		}

		const positions = [];
		let x = 0;
		best.columns.forEach((column, columnIndex) => {
			let y = 0;
			column.forEach(index => {
				positions.push({ id: items[index].id, x, y });
				y += items[index].height + rowGap;
			});
			x += best.size.widths[columnIndex] + columnGap;
		});
		return {
			columns: best.columns.map(column => column.map(index => items[index].id)),
			positions,
			width: best.size.width,
			height: best.size.height,
		};
	}

	/**
	 * 排出整理順序：主程式第一，其他依閱讀順序。
	 * 先由上往下把積木分段：下一個積木的頂端離目前這段的底部不到 splitGap，就算同一段
	 * （同一欄上下相鄰的積木、或並排的欄都會連成一段）。段落由上往下，段內先比 x 再比 y。
	 * splitGap 要大於同欄積木的間距、小於段與段的間距，這樣已經橫向整理過的版面
	 * （含分段）再整理一次時順序不變。
	 * @param {Array<{id: string, left: number, top: number, bottom: number}>} items
	 * @param {string|null} mainId
	 * @param {number} [splitGap]
	 */
	function orderItems(items, mainId, splitGap) {
		const threshold = typeof splitGap === 'number' ? splitGap : 0;
		const byTop = items.slice().sort((a, b) => a.top - b.top || a.left - b.left);
		const bands = [];
		let bottom = -Infinity;
		for (const item of byTop) {
			if (bands.length === 0 || item.top >= bottom + threshold) {
				bands.push([]);
				bottom = item.bottom;
			} else {
				bottom = Math.max(bottom, item.bottom);
			}
			bands[bands.length - 1].push(item);
		}
		const ordered = bands.flatMap(band => band.sort((a, b) => a.left - b.left || a.top - b.top));
		const main = ordered.filter(item => item.id === mainId);
		return main.concat(ordered.filter(item => item.id !== mainId));
	}

	return Object.freeze({ fillLeftFirst, orderItems, planColumns });
});
