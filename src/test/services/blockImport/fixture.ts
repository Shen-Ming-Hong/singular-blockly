/**
 * @license
 * Copyright 2026 Singular Blockly Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import * as path from 'path';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

export const BOARDS = ['cyberbrick', 'esp32', 'mega', 'nano', 'supermini', 'txt', 'uno'] as const;

/** A fresh copy of the robot-motion fixture each time. */
export function robotMotionFragment(): any {
	return JSON.parse(
		fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'test', 'fixtures', 'block-fragments', 'robot-motion.sbf.json'), 'utf8')
	);
}
