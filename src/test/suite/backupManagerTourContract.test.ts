/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";

const ROOT = path.join(__dirname, "..", "..", "..");
const read = (relativePath: string): string =>
  fs.readFileSync(path.join(ROOT, relativePath), "utf8");

const STEP_KEYS = [
  "BACKUP_ROW",
  "BACKUP_ACTIONS",
  "BACKUP_SELECT",
  "BACKUP_SORT",
  "BACKUP_CREATE",
];

suite("Backup manager guided tour contract", () => {
  const tour = read("media/js/guidedTour.js");
  const manager = read("media/js/backupManagerV2.js");

  test("guided tour exposes the backup manager tips and remembers them separately", () => {
    assert.match(tour, /maybeStartBackupTour,/);
    assert.match(tour, /singularBlockly\.backupManagerTour\.seen\.v1/);
    assert.match(tour, /getElementById\('backupModal'\)/);
    for (const key of STEP_KEYS) {
      assert.match(tour, new RegExp(`key: '${key}'`), `missing step ${key}`);
    }
  });

  test("backup manager starts the tips once and offers a button to show them again", () => {
    assert.match(manager, /window\.guidedTour\?\.maybeStartBackupTour\?\.\(\)/);
    assert.match(manager, /id="bmTips"/);
    assert.match(manager, /maybeStartBackupTour\?\.\(\{ force: true/);
  });

  test("every locale translates the backup manager tips", () => {
    const locales = fs.readdirSync(path.join(ROOT, "media", "locales"));
    assert.strictEqual(locales.length, 15);
    for (const locale of locales) {
      const messages = read(`media/locales/${locale}/messages.js`);
      for (const key of STEP_KEYS) {
        for (const part of ["TITLE", "BODY"]) {
          assert.match(
            messages,
            new RegExp(`GUIDED_TOUR_${key}_${part}:`),
            `${locale} missing GUIDED_TOUR_${key}_${part}`,
          );
        }
      }
    }
  });
});
