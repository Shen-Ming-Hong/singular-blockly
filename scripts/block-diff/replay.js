#!/usr/bin/env node
/**
 * Replays a full block-diff restore outside VS Code, to check that "restore everything" gives the
 * backup back. Usage:
 *   node scripts/block-diff/replay.js <backup.json> <current.json> [--keys all]
 * Both files may be a backup file ({ workspace, board, ... }) or a bare Blockly workspace state.
 * Project blocks are not loaded; each unknown block type gets a stand-in with the same fields,
 * inputs and connections, which is enough to replay the steps. Nothing is written.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "../..");
const Blockly = require(path.join(root, "node_modules/blockly"));
require(path.join(root, "node_modules/blockly/blocks"));
const core = require(path.join(root, "media/js/blockDiffCore.js"));
const sandbox = { Blockly, window: { blockDiffCore: core }, performance };
vm.runInNewContext(
  fs.readFileSync(path.join(root, "media/js/blockDiffApply.js"), "utf8"),
  sandbox,
);
const apply = sandbox.window.blockDiffApply;

const read = (file) => {
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  return json.workspace && json.workspace.blocks !== undefined
    ? json.workspace
    : json;
};

const STATEMENT_NAME = /^(DO|ELSE|STACK|SUBSTACK|SETUP|LOOP|STATEMENT)/i;

/** Stand-in block definitions for every type Blockly does not know, built from the saved states. */
function defineStandIns(states) {
  const types = new Map();
  const info = (type) => {
    if (!types.has(type)) {
      types.set(type, {
        fields: new Map(),
        inputs: new Map(),
        statement: false,
        value: false,
        extra: false,
      });
    }
    return types.get(type);
  };
  const unsure = []; // [parent info, input name, child type] for inputs not yet known to be statements
  const walk = (blk, place) => {
    if (!blk || typeof blk !== "object") {
      return;
    }
    const t = info(blk.type);
    if (place === "statement" || blk.next) {
      t.statement = true;
    }
    if (place === "value") {
      t.value = true;
    }
    if (blk.extraState !== undefined) {
      t.extra = true;
    }
    for (const [name, v] of Object.entries(blk.fields || {})) {
      if (!t.fields.has(name)) {
        t.fields.set(
          name,
          v && typeof v === "object" && "id" in v ? "variable" : "text",
        );
      }
    }
    for (const [name, input] of Object.entries(blk.inputs || {})) {
      if (!t.inputs.has(name)) {
        t.inputs.set(name, null);
      }
      const child = (input && input.block) || (input && input.shadow);
      if (input && input.shadow) {
        t.inputs.set(name, "value");
      }
      if (child) {
        const kind =
          t.inputs.get(name) ||
          (STATEMENT_NAME.test(name) || child.next ? "statement" : null);
        if (kind) {
          t.inputs.set(name, kind);
        }
        if (!kind && input.block) {
          unsure.push([t, name, input.block.type]);
        }
        walk(input.block, kind || "value?");
        walk(input.shadow, "value");
      }
    }
    if (blk.next) {
      walk(blk.next.block, "statement");
    }
  };
  for (const state of states) {
    for (const top of (state.blocks && state.blocks.blocks) || []) {
      walk(top, "top");
    }
  }
  // An input whose child is a statement block (a stand-in seen in a statement place, or a real
  // Blockly block with a previous connection) is a statement input; otherwise it holds values.
  const probe = new Blockly.Workspace();
  const isStatementType = (type) => {
    if (types.has(type) && types.get(type).statement) {
      return true;
    }
    if (!Blockly.Blocks[type] || types.has(type) && !types.get(type).real) {
      return false;
    }
    try {
      return Boolean(probe.newBlock(type).previousConnection);
    } catch {
      return false;
    }
  };
  for (const [type, t] of types) {
    t.real = Boolean(Blockly.Blocks[type]);
  }
  for (const [t, name, childType] of unsure) {
    if (t.inputs.get(name) !== "value" && isStatementType(childType)) {
      t.inputs.set(name, "statement");
    }
  }
  for (const [t, name, childType] of unsure) {
    if (t.inputs.get(name) !== "statement" && types.has(childType)) {
      types.get(childType).value = true;
    }
  }
  probe.dispose();
  for (const t of types.values()) {
    for (const [name, kind] of t.inputs) {
      if (!kind) {
        t.inputs.set(name, STATEMENT_NAME.test(name) ? "statement" : "value");
      }
    }
  }
  let made = 0;
  for (const [type, t] of types) {
    if (Blockly.Blocks[type]) {
      continue;
    }
    made++;
    Blockly.Blocks[type] = {
      init() {
        const head = this.appendDummyInput();
        for (const [name, kind] of t.fields) {
          head.appendField(
            kind === "variable"
              ? new Blockly.FieldVariable("item")
              : new Blockly.FieldTextInput(""),
            name,
          );
        }
        for (const [name, kind] of t.inputs) {
          if (kind === "statement") {
            this.appendStatementInput(name);
          } else {
            this.appendValueInput(name);
          }
        }
        if (t.value && !t.statement) {
          this.setOutput(true);
        } else {
          this.setPreviousStatement(true);
          this.setNextStatement(true);
        }
      },
      ...(t.extra
        ? {
            saveExtraState() {
              return this.extra_;
            },
            loadExtraState(state) {
              this.extra_ = state;
            },
          }
        : {}),
    };
  }
  return made;
}

function main() {
  const [leftFile, currentFile] = process.argv.slice(2);
  if (!leftFile || !currentFile) {
    console.error(
      "usage: node scripts/block-diff/replay.js <backup.json> <current.json>",
    );
    process.exit(2);
  }
  const left = read(leftFile);
  const current = read(currentFile);
  const made = defineStandIns([left, current]);
  const before = core.diff(left, current);
  const keys = before.items.map((i) => i.key);
  const plan = core.planRestore(left, current, keys);
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(current, ws);
  const eventsOn = Blockly.Events.isEnabled();
  Blockly.Events.disable();
  try {
    apply.preview(ws, left, keys);
  } finally {
    if (eventsOn) {
      Blockly.Events.enable();
    }
  }
  const result = Blockly.serialization.workspaces.save(ws);
  const after = core.diff(left, result);
  const count = (items) =>
    items.reduce((acc, i) => ((acc[i.kind] = (acc[i.kind] || 0) + 1), acc), {});
  const out = {
    standInTypes: made,
    before: count(before.items),
    steps: plan.steps.reduce(
      (acc, s) => ((acc[s.op] = (acc[s.op] || 0) + 1), acc),
      {},
    ),
    skipped: plan.skipped,
    after: count(after.items),
    firstDifferences: after.items
      .slice(0, 20)
      .map((i) => ({
        key: i.key,
        type: i.type,
        from: i.from,
        to: i.to,
        changes: i.changes,
      })),
  };
  console.log(JSON.stringify(out, null, 1));
  process.exitCode = after.items.length ? 1 : 0;
}

main();
