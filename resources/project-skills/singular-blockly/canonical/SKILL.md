---
name: singular-blockly
description: Write, change, or explain Blockly blocks in a Singular Blockly project. Use for any request to make an Arduino, ESP32, CyberBrick, or TXT program with blocks, and when reading, adding, changing, or removing blocks in blockly/main.json.
---

# Work with Singular Blockly

The program is one JSON file: `blockly/main.json`. Write the blocks there. Never write `.ino`, `.cpp`, or `.py` program files; Singular Blockly generates them from the blocks.

## Steps

1. Read `blockly/main.json`. Note the `board` value and the existing blocks.
2. Read `references/boards/<board>.md`, for example [uno.md](references/boards/uno.md) or [cyberbrick.md](references/boards/cyberbrick.md). It lists the common blocks for that board with JSON to copy. Its last lines name the less common blocks and the file that has them; open that file only if you need one of them.
3. Read [examples.md](references/examples.md) to see how blocks nest.
4. Read [project-notes.md](project-notes.md) if it exists, and follow it.
5. Read `blockly/main.json` again right before you write it: the user may have changed blocks since step 1. Then edit it. Keep the board, the main block, block ids, and everything the user did not ask to change.
6. Go through the checklist below.
7. Wait 2 seconds, then read `blockly/.singular-blockly/workspace-validation-status.json`.
   - `"status": "accepted"`: the blocks loaded.
   - `"status": "rejected"`: `blockly/main.json` was put back to the old version. `issue.blockType` and `issue.field` name the block and the field or input to fix. Your version is in `blockly/main.invalid.json`. Correct it and write `blockly/main.json` again.
   - `"status": "conflict"`: the user changed blocks at the same time. Both versions are saved. Stop. Do not write `blockly/main.json`. Ask the user to choose a version in the Singular Blockly editor.
   - `"status": "user-kept-editor"`: the user kept their own version, so your edit is not in the program. Read `blockly/main.json` again and ask before you make the change again.
   - No file, or an `updatedAt` older than your edit: the editor is not open. Say that the blocks are not verified yet and ask the user to open the Singular Blockly editor.

## Rules

- Use only the block types, fields, inputs, and options in the block sheets. Never guess a name.
- Copy the JSON line and keep each name where it is: a name in `fields` is not an input, and a name in `inputs` is not a field.
- `statement` blocks go in an input marked `(statements)`. Put the next statement in `"next": {"block": {...}}` of the one before it, never in an array.
- `value` blocks go in an input marked `(value)`: `"inputs": {"A": {"block": {...}}}`. A plain number is `{"shadow": {"type": "math_number", "fields": {"NUM": 5}}}`.
- Every statement belongs inside the main block (`arduino_setup_loop`, `micropython_main`, or `txt_setup`) or an `arduino_function`. No loose blocks.
- In `arduino_setup_loop`, blocks that configure hardware go in `SETUP` and repeated work goes in `LOOP`. `micropython_main` runs once, so put a `controls_forever` in it to repeat.
- List each variable in `workspace.variables` with a `name` and an `id`, and use `"VAR": {"id": "<that id>"}` in every block.
- `controls_if` gets more branches from `extraState`: `{"elseIfCount": 1, "hasElse": true}` adds the inputs `IF1`, `DO1`, and `ELSE`.
- To call a function, set `extraState.name` of `arduino_function_call` to the function's `NAME`.
- Keep the names the user gave to functions and variables, in the user's language.
- Choose numbers that fit the range in the block sheet. A motor speed near zero does not move a motor.
- A button wired between a pin and GND needs `arduino_pullup` in `SETUP` and reads LOW while pressed. To count presses, remember the last state in a variable, act only when it changes, and wait about 50 ms so one press is not counted twice.

## Checklist

- The file is valid JSON and still has `board` and `workspace`.
- Every block type, field, input, and option is in a block sheet.
- The whole request is covered: pins, numbers, units (milliseconds or seconds), and what happens otherwise.

## Other tasks

- Block packs, `workspace.customBlocks`, or `pack_` blocks: [block-packs.md](references/block-packs.md).
- Blocks to give to another project, a website, or another person: write a block fragment with [fragment-format.md](references/fragment-format.md) and [fragment.schema.json](references/fragment.schema.json), not a workspace.
- File format questions, TXT virtual controls, and generated program paths: [workspace-format.md](references/workspace-format.md) and [workspace.schema.json](references/workspace.schema.json).
- Exact connection checks that a block sheet does not answer: find the type in `shards[].blockTypes` of the [block contract index](references/block-contract.json), then read only the referenced category shard files. They are large, so search them for the block type instead of reading them whole.
- Never delete `blockly/main.json.bak`, `blockly/main.invalid.json`, or recovery history.
