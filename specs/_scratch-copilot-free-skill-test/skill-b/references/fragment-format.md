# Singular Blockly Block Fragments

A block fragment is a small JSON document that adds functions to another Singular Blockly project without replacing anything. Generate a fragment, not a whole `blockly/main.json`, when the user wants blocks for a different project, a website, a lesson handout, or a classmate. The shape is checked by [fragment.schema.json](fragment.schema.json); the Blockly runtime still checks every block.

## Document

```json
{
  "format": "singular-blockly-fragment",
  "formatVersion": 1,
  "minExtensionVersion": "0.104.0",
  "board": "cyberbrick",
  "source": { "title": "Robot moves", "key": "example:robot-moves" },
  "variables": [{ "name": "speed", "type": "" }],
  "definitions": [
    {
      "key": "motion-k3f9a2",
      "block": {
        "type": "arduino_function",
        "extraState": "<mutation xmlns=\"http://www.w3.org/1999/xhtml\"></mutation>",
        "fields": { "NAME": "walk" },
        "inputs": { "STACK": { "block": { "type": "x11_servo_180_angle", "fields": { "PORT": "1" }, "inputs": { "ANGLE": { "shadow": { "type": "math_number", "fields": { "NUM": 60 } } } } } } }
      }
    }
  ],
  "main": {
    "key": "main",
    "functionName": "run moves",
    "blocks": { "type": "arduino_function_call", "extraState": "<mutation xmlns=\"http://www.w3.org/1999/xhtml\" version=\"1\" name=\"walk\" has_return=\"false\" return_type=\"void\"></mutation>" }
  }
}
```

| Field | Required | Rule |
| --- | --- | --- |
| `format` | yes | Always `singular-blockly-fragment`. |
| `formatVersion` | yes | Integer. This format is `1`; a newer number is rejected until the extension is updated. |
| `minExtensionVersion` | no | `x.y.z`. Older extensions reject the fragment and ask for an update. |
| `board` | yes | One of the block contract `boards[].id` values. |
| `source.title` | yes | 1-40 characters, shown in the confirmation dialog. Display text only. |
| `source.key` | yes | `^[a-z0-9][a-z0-9:._-]{0,63}$`. Keep it the same for the same source so sending again updates. |
| `variables[]` | no | Up to 100. `name` is 1-40 characters; `type` is a string (`""` for ordinary variables, the default when omitted); optional `id` (1-100 characters) lets block fields refer to the variable as `{ "id": ... }`. Matched to existing variables by name and type; the id is never kept. |
| `definitions[]` | yes | 1-50 items. |
| `definitions[].key` | yes | `^[A-Za-z0-9_-]{1,64}$`, unique in the fragment and different from `main.key`. |
| `definitions[].block` | yes | One Blockly JSON block tree whose root `type` is `arduino_function`. |
| `main` | no | The statements to run. |
| `main.key` | with `main` | Same rule as `definitions[].key`. |
| `main.functionName` | no | Defaults to `執行動作`. The extension wraps `main.blocks` in a new function with this name. |
| `main.blocks` | with `main` | One chain of statement blocks (Blockly JSON joined with `next`). |

No other top-level fields are accepted, including `workspace`, `customBlocks`, and `txtVirtualControls`.

## Block rules

- Use only block types whose contract entry lists the fragment `board`, with the fields, inputs, and connections of `variants[board]`.
- Never use `micropython_main`, `arduino_setup_loop`, `txt_setup`, or any `pack_` block. Block packs are not part of format 1.
- Leave out `id`, `x`, `y`, `collapsed`, `deletable`, `movable`, `editable`, and `data`; the extension resets them.
- Write variable fields as `{ "name": "speed", "type": "" }`. A field written as `{ "id": "..." }` must match an `id` in `variables[]`.
- Call functions with `arduino_function_call`; its `extraState` `name` should be a function in this fragment's `definitions`.

## Limits

Files are at most 256 KiB (UTF-8 bytes), 5,000 blocks, 200 levels deep, and 2,000 characters in one text field.

## Delivery

- File: save it as `<name>.sbf.json`. The user runs **Singular Blockly: Import Block Fragment…** and picks **From file…**.
- Clipboard: the same JSON text; the user picks **From clipboard**.
- Link: `vscode://Singular-Ray.singular-blockly/import?src=<URL-encoded https address>` (`vscode-insiders://` and `vscodium://` work too). The extension downloads `src` itself (https only, no credentials, default port, no `#`, at most 3 same-host redirects, `application/json` or `text/plain`, at most 256 KiB). Offer the file as a download next to the link for people without the extension.

## What the extension does

1. Nothing is replaced. Existing blocks, the main program, and variables stay. A named backup is made first.
2. A function with the same `source.key` and item `key` as a previous import is updated in place.
3. A function with the same name from another source is reused when its blocks are the same; otherwise the new one gets a number suffix (`walk2`) and the fragment's own calls follow.
4. `main` becomes a new function. When the main program is empty, a call to it is also added at the end of the main program by default; otherwise the user chooses in the dialog.
5. Any invalid part rejects the whole fragment and leaves the project unchanged.
6. Nothing is uploaded to a device. One Ctrl+Z undoes the whole import.

The extension writes `sbf1:<source.key>#<key>` into each imported function's `data`. Do not write `data` yourself.
