/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * 橫向整理積木的版面規則（純計算，不碰 Blockly）。
 *
 * 規則（Ray，2026-12-03 選定「少欄優先、不超出畫面寬」）：
 * 1. 主程式積木固定在第一欄最上面，其他積木依原本由左到右、由上到下的順序放。
 * 2. 先找「一頁高度放得下」的最少欄數，再把各欄高度平均分配。欄高上限是一個畫面高，
 *    有積木比畫面還高時以它為準；放積木時優先補進左邊還有空間的欄（Ray，2026-12-03：
 *    排成方形，不要排成 T 形）。
 * 3. 這個欄數會超出可視寬度時，減少欄數直到放得下，多出來的高度往下長，
 *    使用者只需要上下捲動。但結果不能變成一條直排：可視寬度連兩欄都放不下時（例如旁邊
 *    開著備份預覽、編輯器只剩一半寬），改用「最寬的兩個積木並排」的寬度重排，需要時左右
 *    捲動（Ray，2026-12-03：至少排兩欄）。
 * 4. 每欄寬度跟著該欄最寬的積木。
 * 5. 有積木寬到讓兩欄並排就超出畫面時，上面的做法會退回單欄。這時改用「分段」：
 *    由上往下一段一段排，每段最高一個畫面、最寬一個畫面，放不下就開新的一段，
 *    寬積木自成一段，其他積木仍然併成多欄。兩種排法取總高度較矮的。
 *
 * 6. 「一個畫面」的大小只看視窗，不看縮放（Ray，2026-12-05）：可視區的像素一律用固定的
 *    基準縮放（工作區的初始縮放 100%）換算成工作區座標，同樣的視窗寬度不論放大縮小，
 *    都排出同樣的欄數與分組。放大檢視時結果可能比畫面寬，需要左右捲動。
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

	function planSingleBand(items, options) {
		const { availableWidth, availableHeight, columnGap, rowGap } = options;
		const heights = items.map(item => item.height);
		const tallest = Math.max(...heights);
		const total = heights.reduce((sum, height) => sum + height, 0) + rowGap * (heights.length - 1);
		const layoutFor = cap => {
			const columns = fillLeftFirst(heights, cap, rowGap);
			return { columns, size: measureColumns(items, columns, columnGap, rowGap) };
		};

		// 1. 欄高上限是一個畫面高；有積木比畫面還高時，就以最高的積木為準，其他積木往左補。
		const pageCap = Math.max(availableHeight, tallest);
		const fewestColumns = layoutFor(pageCap).columns.length;
		// 2. 欄數不變的前提下，把欄高壓到最矮，讓各欄高度接近。
		let plan = smallestCap(tallest, pageCap, layoutFor, layout => layout.columns.length <= fewestColumns);
		// 3. 超出可視寬度時，放寬欄高（往下長）直到寬度放得下；單欄還是太寬就維持單欄。
		if (plan.size.width > availableWidth) {
			plan = smallestCap(pageCap, total, layoutFor, layout => layout.size.width <= availableWidth);
		}
		const chosen = plan.columns;
		const size = plan.size;

		const positions = [];
		let x = 0;
		chosen.forEach((column, columnIndex) => {
			let y = 0;
			column.forEach(index => {
				positions.push({ id: items[index].id, x, y });
				y += items[index].height + rowGap;
			});
			x += size.widths[columnIndex] + columnGap;
		});
		return { columns: chosen, positions, width: size.width, height: size.height };
	}

	/**
	 * 分段排法：依順序一段一段往下排，每段的高與寬都不超過一個畫面。
	 * 放得進目前這欄就放（不能把這段撐到超出畫面寬），否則開新欄，新欄也放不下就開新的一段。
	 */
	function planBands(items, options) {
		const { availableWidth, availableHeight, columnGap, rowGap, bandGap } = options;
		const bands = [];
		let band = null;
		const bandWidth = target => target.widths.reduce((sum, value) => sum + value, 0) + columnGap * (target.widths.length - 1);

		items.forEach((item, index) => {
			if (!band) {
				band = { columns: [[index]], widths: [item.width], heights: [item.height] };
				bands.push(band);
				return;
			}
			const last = band.columns.length - 1;
			const currentWidth = bandWidth(band);
			const widened = currentWidth - band.widths[last] + Math.max(band.widths[last], item.width);
			if (
				band.heights[last] + rowGap + item.height <= availableHeight &&
				(widened <= availableWidth || widened <= currentWidth)
			) {
				band.columns[last].push(index);
				band.widths[last] = Math.max(band.widths[last], item.width);
				band.heights[last] += rowGap + item.height;
				return;
			}
			if (currentWidth + columnGap + item.width <= availableWidth) {
				band.columns.push([index]);
				band.widths.push(item.width);
				band.heights.push(item.height);
				return;
			}
			band = { columns: [[index]], widths: [item.width], heights: [item.height] };
			bands.push(band);
		});

		const positions = [];
		const columns = [];
		let top = 0;
		let width = 0;
		bands.forEach((current, bandIndex) => {
			let x = 0;
			current.columns.forEach((column, columnIndex) => {
				let y = top;
				column.forEach(index => {
					positions.push({ id: items[index].id, x, y });
					y += items[index].height + rowGap;
				});
				columns.push(column);
				x += current.widths[columnIndex] + columnGap;
			});
			width = Math.max(width, bandWidth(current));
			top += Math.max(...current.heights) + (bandIndex < bands.length - 1 ? bandGap : 0);
		});
		return { columns, positions, width, height: top };
	}

	/**
	 * 把可視區（像素）換算成排版可用的寬高（工作區座標），只看視窗大小、不看目前縮放。
	 * @param {{widthPx: number, heightPx: number, topInsetPx?: number, marginPx?: number, referenceScale?: number}} viewport
	 * @returns {{availableWidth: number, availableHeight: number}}
	 */
	function layoutArea(viewport) {
		const reference = viewport.referenceScale > 0 ? viewport.referenceScale : 1;
		const margin = viewport.marginPx || 0;
		const topInset = viewport.topInsetPx || 0;
		return {
			availableWidth: Math.max(0, (viewport.widthPx - margin * 2) / reference),
			availableHeight: Math.max(0, (viewport.heightPx - topInset - margin * 2) / reference),
		};
	}

	/**
	 * 計算橫向整理的版面。
	 * @param {Array<{id: string, width: number, height: number}>} items 已排好順序的積木外框
	 * @param {{availableWidth: number, availableHeight: number, columnGap: number, rowGap: number, bandGap?: number}} options
	 * @returns {{columns: string[][], positions: Array<{id: string, x: number, y: number}>, width: number, height: number, fitsWidth: boolean, fitsHeight: boolean}}
	 *   positions 是相對於版面左上角的座標。
	 */
	function planColumns(items, options) {
		const { availableWidth, availableHeight } = options;
		if (!Array.isArray(items) || items.length === 0) {
			return { columns: [], positions: [], width: 0, height: 0, fitsWidth: true, fitsHeight: true };
		}
		const bandGap = options.bandGap ?? options.columnGap * 2;
		const planFor = width => {
			const resolved = { ...options, availableWidth: width, bandGap };
			const single = planSingleBand(items, resolved);
			const banded = planBands(items, resolved);
			return banded.height < single.height ? banded : single;
		};
		let plan = planFor(availableWidth);
		// 排出來全部疊在同一條直線上，就和內建的直排一樣；改用最寬兩個積木並排的寬度再排一次。
		const allStacked = plan.positions.every(position => position.x === 0);
		if (allStacked && items.length > 1) {
			const widest = items.map(item => item.width).sort((a, b) => b - a);
			const twoColumnWidth = widest[0] + options.columnGap + widest[1];
			if (twoColumnWidth > availableWidth) {
				plan = planFor(twoColumnWidth);
			}
		}
		return {
			columns: plan.columns.map(column => column.map(index => items[index].id)),
			positions: plan.positions,
			width: plan.width,
			height: plan.height,
			fitsWidth: plan.width <= availableWidth,
			fitsHeight: plan.height <= availableHeight,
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

	return Object.freeze({ fillLeftFirst, layoutArea, orderItems, planBands, planColumns });
});
