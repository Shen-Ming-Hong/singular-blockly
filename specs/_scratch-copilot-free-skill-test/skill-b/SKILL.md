---
name: singular-blockly
description: Write, change, or explain Blockly blocks (積木) in a Singular Blockly project. Use for any request to make an Arduino, ESP32, CyberBrick, or TXT program with blocks, or to read or edit blockly/main.json.
---

# Work with Singular Blockly

The program is one JSON file: `blockly/main.json`. Write the blocks there. Do not write `.ino`, `.cpp`, or `.py` files; Singular Blockly generates them.

## Steps

1. Read `blockly/main.json`. Note the `board` value and the existing block ids.
2. Read the one block sheet for that board: `references/boards/<board>.md`. It lists every legal block, with JSON to copy.
3. Read [examples.md](references/examples.md) for how blocks nest.
4. If [project-notes.md](project-notes.md) exists, read it and follow it.
5. Edit `blockly/main.json`. Keep the board, the main block, and everything the user did not ask to change.
6. Check your work against the list below.
7. Wait 2 seconds, then read `blockly/.singular-blockly/workspace-validation-status.json` if it exists. If it says the file was rejected, `blockly/main.json` was restored to the old version: fix the named block and write again. If the file does not exist, tell the user to open the Blockly editor to check the result.

## Rules

- Use only block types, field names, input names, and options in the sheet. Never guess a name.
- A number or option written after a block name in the sheet may be a **field** (goes in `fields`) or an **input** (goes in `inputs`). Copy the JSON line; do not move values between the two.
- A `statement` block goes in a `statements` input. The next statement goes in `"next": {"block": ...}` of the one before it, never in an array.
- A `value` block goes in a `value` input: `"inputs": {"A": {"block": {...}}}`. A plain number is `{"shadow": {"type": "math_number", "fields": {"NUM": 5}}}`.
- Every statement must be inside the main block (`arduino_setup_loop`, `micropython_main`, or `txt_setup`) or inside an `arduino_function`. No loose blocks.
- Put blocks that configure hardware in `SETUP`, and repeated work in `LOOP`. `micropython_main` has only `MAIN` and runs once, so put a `controls_forever` in it to repeat.
- A variable needs an entry in `workspace.variables` (`name` and `id`), and every block uses `"VAR": {"id": "<that id>"}`.
- `controls_if` with else needs `extraState`: `{"elseIfCount": 1, "hasElse": true}` adds inputs `IF1`, `DO1`, and `ELSE`.
- To call a function, `extraState.name` must equal the function's `NAME`.

## Check before you finish

- The file is valid JSON and still has `board` and `workspace`.
- Every `type`, field, input, and option appears in the sheet.
- The request is fully covered: pins, numbers, units (milliseconds or seconds), and what happens in the "otherwise" case.

## Other requests

- Block packs (`customBlocks`, `pack_` blocks): [block-packs.md](references/block-packs.md).
- Blocks to give to another project or person: [fragment-format.md](references/fragment-format.md).
- More about the file format: [workspace-format.md](references/workspace-format.md).
