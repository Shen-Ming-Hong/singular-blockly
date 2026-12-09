/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";

const ROOT = path.join(__dirname, "..", "..", "..");

type Step = { key: string; countAhead?: boolean };
type Progress = { current: number; total: number };
type TourProgress = (
  steps: Step[],
  index: number,
  isAvailable: (step: Step) => boolean,
) => Progress;

// guidedTour.js 是 WebView 腳本，不能 import；在沙箱裡載入，只拿不碰 DOM 的步數計算。
function loadTourProgress(): TourProgress {
  const source = fs.readFileSync(
    path.join(ROOT, "media", "js", "guidedTour.js"),
    "utf8",
  );
  const window: { guidedTour?: { tourProgress: TourProgress } } = {};
  const document = { readyState: "loading", addEventListener: () => {} };
  vm.runInNewContext(source, { window, document });
  assert.ok(window.guidedTour, "guidedTour.js did not register window.guidedTour");
  const fn = window.guidedTour.tourProgress;
  // 沙箱裡建立的物件原型不同，轉成這邊的一般物件再比對。
  return (steps, index, isAvailable) => ({ ...fn(steps, index, isAvailable) });
}

suite("Guided tour progress", () => {
  const tourProgress = loadTourProgress();
  const mainSource = fs.readFileSync(
    path.join(ROOT, "media", "js", "guidedTour.js"),
    "utf8",
  );
  // 和主導覽相同的順序：WORKSPACE 的主積木要選好開發板才出現；CONNECT、UPLOAD 跟著上傳按鈕。
  const steps: Step[] = [
    { key: "LANGUAGE" },
    { key: "BOARD" },
    { key: "TOOLBOX" },
    { key: "WORKSPACE", countAhead: true },
    { key: "CONNECT", countAhead: true },
    { key: "UPLOAD", countAhead: true },
    { key: "THEME" },
  ];
  // 還沒選開發板：工作區沒有主積木。
  const noBoard = (step: Step) => step.key !== "WORKSPACE";
  const boardChosen = () => true;

  test("total stays the same when the main block appears after choosing a board", () => {
    assert.deepStrictEqual(tourProgress(steps, 0, noBoard), { current: 1, total: 7 });
    assert.deepStrictEqual(tourProgress(steps, 1, noBoard), { current: 2, total: 7 });
    assert.deepStrictEqual(tourProgress(steps, 2, boardChosen), { current: 3, total: 7 });
    assert.deepStrictEqual(tourProgress(steps, 6, boardChosen), { current: 7, total: 7 });
  });

  test("steps that are not available and not marked countAhead are left out", () => {
    const noTheme = (step: Step) => step.key !== "THEME";
    assert.deepStrictEqual(tourProgress(steps, 0, noTheme), { current: 1, total: 6 });
  });

  test("the main tour marks the board-dependent steps", () => {
    for (const key of ["WORKSPACE", "CONNECT", "UPLOAD"]) {
      const block = mainSource.slice(mainSource.indexOf(`key: '${key}'`));
      const stepText = block.slice(0, block.indexOf("},"));
      assert.match(stepText, /countAhead: true/, `${key} should count ahead`);
    }
  });
});
