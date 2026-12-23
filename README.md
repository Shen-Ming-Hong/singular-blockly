# Singular Blockly

[![CI](https://github.com/Shen-Ming-Hong/singular-blockly/actions/workflows/ci.yml/badge.svg)](https://github.com/Shen-Ming-Hong/singular-blockly/actions/workflows/ci.yml)
[![Built on Blockly](https://img.shields.io/badge/Built%20on-Blockly-4285F4?style=flat&cacheSeconds=3600&logoWidth=20&labelColor=5F6368&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGlkPSJMYXllcl82IiBkYXRhLW5hbWU9IkxheWVyIDYiIHZpZXdCb3g9IjAgMCAxOTIgMTkyIj4KICA8ZGVmcyBpZD0iZGVmczkwMiIvPgogIDxnIGlkPSJnMTAxMyIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMjMuNSAtOCkiPgogICAgPHBhdGggaWQ9InBhdGg5MDYiIGZpbGw9IiM0Mjg1ZjQiIGQ9Ik0yMC4xIDMyQzEzLjQgMzIgOCAzNy40IDggNDQuMVYxNDljMCA2LjcgNS40IDEyLjEgMTIuMSAxMi4xSDI1YTIwIDIwIDAgMCAwIDM4LjUgMEg4NGE4IDggMCAwIDAgOC04VjQwbC04LTh6Ii8+CiAgICA8cGF0aCBpZD0icGF0aDkwOCIgZmlsbD0iI2M4ZDFkYiIgZD0iTTgwIDMyVjg1bC0xNi42LTkuNGEzLjYgMy42IDAgMCAwLTUuNCAzLjF2NDAuN2MwIDIuNyAzIDQuNCA1LjQgM2wxNi42LTkuM1YxNjFoNDUuNGM2LjQgMCAxMS42IDAgMCAwIDExLjYtMTEuNXYtMTA2YzAtNi40LTUuMi0xMS41LTExLjUtMTEuNXoiLz4KICA8L2c+Cjwvc3ZnPgo=)](https://github.com/google/blockly)
[![PlatformIO](https://img.shields.io/badge/PlatformIO-Scripts-orange.svg)](https://platformio.org/)
[![CyberBrick](https://img.shields.io/badge/Supports-CyberBrick%20MicroPython-00979D?style=flat)](https://github.com/CyberBrick-Official/CyberBrick_Controller_Core)
[![VS Code Marketplace](https://vsmarketplacebadges.dev/version-short/Singular-Ray.singular-blockly.svg?color=teal&style=flat)](https://marketplace.visualstudio.com/items?itemName=Singular-Ray.singular-blockly&ssr=false#overview)
[![Open VSX](https://img.shields.io/open-vsx/v/Singular-Ray/singular-blockly?style=flat&label=Open%20VSX)](https://open-vsx.org/extension/Singular-Ray/singular-blockly)
[![Downloads](https://vsmarketplacebadges.dev/downloads-short/Singular-Ray.singular-blockly.svg?color=7A52B3&style=flat)](https://marketplace.visualstudio.com/items?itemName=Singular-Ray.singular-blockly)
[![Rating](https://vsmarketplacebadges.dev/rating-star/Singular-Ray.singular-blockly.svg?color=E05D44&style=flat)](https://marketplace.visualstudio.com/items?itemName=Singular-Ray.singular-blockly)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

**English** · [繁體中文](docs/readme/README.zh-hant.md) · [日本語](docs/readme/README.ja.md) · [한국어](docs/readme/README.ko.md) · [Deutsch](docs/readme/README.de.md) · [Español](docs/readme/README.es.md) · [Français](docs/readme/README.fr.md) · [Italiano](docs/readme/README.it.md) · [Polski](docs/readme/README.pl.md) · [Português (Brasil)](docs/readme/README.pt-br.md) · [Русский](docs/readme/README.ru.md) · [Türkçe](docs/readme/README.tr.md) · [Čeština](docs/readme/README.cs.md) · [Magyar](docs/readme/README.hu.md) · [Български](docs/readme/README.bg.md)

<p align="center">
  <img src="images/icon.png" width="112" alt="Singular Blockly icon">
</p>

**Drag-and-drop block coding for Arduino, ESP32, CyberBrick, and fischertechnik TXT Controller—inside VS Code.**

Build with Blockly, preview generated code instantly, and upload through PlatformIO, USB, local-network OTA, or SSH.

[Install from VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Singular-Ray.singular-blockly) · [Install from Open VSX](https://open-vsx.org/extension/Singular-Ray/singular-blockly) · [Read the documentation](docs/specifications/README.md)

## See It in Action

These recordings were captured in a real VS Code window with the current extension build.

**1. Follow the guide cards on first launch.** The first time you open the editor, guide cards walk you through choosing a language and a board, dragging your first block, connecting the board, uploading, and switching the theme. Each card points at the button to use and waits for you to try it; click **?** in the toolbar to see the tour again.

![First-run guide cards walk through choosing a board, dragging a block, uploading, and switching to the dark theme](docs/images/readme/first-run-guide-cards.gif)

**2. Open the editor and choose a board.** Click the Singular Blockly icon in the activity bar, then pick your board from **Select Board**.

![Open the Blockly editor from the activity bar and select Arduino Uno](docs/images/readme/open-editor-and-select-board.gif)

**3. Drag blocks and watch the code update.** Drag blocks from the toolbox into **Setup** and **Loop**, change values with the dropdowns, and keep `src/main.cpp` open next to the editor to see the generated program change as you work.

![Build a blink program with drag and drop while src/main.cpp updates](docs/images/readme/build-program-with-live-code.gif)

**4. Switch the language and theme.** Expand the toolbar with the arrow button, use the globe menu to change the editor language immediately, and use the theme button to switch between light and dark.

![Switch the editor to Traditional Chinese and the dark theme](docs/images/readme/switch-language-and-theme.gif)

**5. Compare a backup and restore only what you need.** Open **Backup Manager** from the toolbar and click a backup to compare it with your current program block by block. Marks next to the blocks show what was added, changed, removed, or moved. Click a mark and its restore arrow to pick a change, then click **Apply**; your current program is backed up first. The first time you open the backup manager or a comparison, tip cards show where to click, and the **?** button shows them again.

![Open a backup from Backup Manager, compare it block by block, and restore one changed delay](docs/images/readme/compare-and-restore-backups.gif)

## Feedback, Online Services, and Data Use

Use the clearly labeled **Provide Feedback** button inside the Blockly editor, run **Singular Blockly: Provide Feedback** from the Command Palette, or use VS Code's issue reporter. No GitHub account is required. Opening or filling the form makes no network request; before sending, the form shows the complete payload and asks for explicit confirmation.

When compiling or uploading fails, open the Command Palette (F1), run **Singular Blockly: Check Development Environment**, and press **Provide feedback**. The form adds technical details (stages, error codes, which tools were used; no paths or error text) so we can find the cause. You still review everything before sending.

![Opening Check Development Environment and pressing Provide feedback](docs/images/readme/report-a-problem-from-environment-check.gif)

Basic environment diagnostics are on by default and can be disabled. Recent structured events are off by default. The allowlist excludes source code, Blockly workspace content, generated code, file and folder names, paths, machine and device identifiers, serial ports, Wi-Fi and IP information, environment variables, credentials, raw errors, and raw logs. One optional screenshot is locally re-encoded, stripped of original metadata, limited to 1920 pixels and 3 MiB, previewed, and sent only after confirmation.

**Singular Academy AI suggestions** (for Singular Academy students, off by default): after you turn on `singularBlockly.academyAi.enabled` and sign in through the browser, Python files get grey-text suggestions. Only code from the current file is sent to `academy.singular-ai.org`: up to 12,000 characters before the cursor (for longer files, about the first 3,000 characters plus the code just before the cursor) and up to 2,000 characters after it; file names, paths, and other project files are not. Requests also carry timing numbers for the suggestions (milliseconds and counts, never code). The sign-in token is kept in VS Code SecretStorage and can be revoked from the status bar menu.

Feedback uses an anonymous secret stored in VS Code SecretStorage and a dedicated Cloudflare D1/R2 service; a private GitHub repository is used for maintainer workflow. This user-initiated support transfer is not telemetry or analytics. See the [Privacy Notice](PRIVACY.md), [Support Policy](SUPPORT.md), [Feedback Service Terms](TERMS.md), and [Security Policy](SECURITY.md).

## Why Singular Blockly?

- **One visual editor, three programming workflows**: Arduino C++, CyberBrick MicroPython, and TXT Controller Python.
- **Hardware-ready uploads**: PlatformIO for Arduino, USB or Wi-Fi for ESP32, USB or paired LAN OTA for CyberBrick, and SSH for TXT Controller.
- **Classroom-friendly tools**: first-run guide cards, localized samples, virtual TXT controls, I/O testing, backups, and clear hardware diagnostics.
- **Modern Blockly experience**: Blockly 13.5.1 with `@blockly/theme-modern`, light and dark themes, block search, touch support, keyboard navigation, and semantic control labels—all packaged for offline use.
- **Safe project files**: automatic persistence, backup recovery, orphan-block guards, and runtime validation of external workspace edits.
- **AI-aware projects**: project-local Agent Skills give coding agents the current board, workspace format, and block contract.

## Quick Start

1. Install Singular Blockly from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Singular-Ray.singular-blockly) or [Open VSX](https://open-vsx.org/extension/Singular-Ray/singular-blockly).
2. Open a writable folder in VS Code.
3. Click the Singular Blockly icon in the activity bar, or run **Singular Blockly: Open Blockly Edit** from the Command Palette.
4. Select a board and build your program from the toolbox.
5. Open the generated file (for example `src/main.cpp`) to review the code, then click the upload button in the editor toolbar.

After VS Code startup, Singular Blockly begins preparing its own verified Python, tested-range PlatformIO Core, and `mpremote` runtime in extension-owned storage. Opening the Blockly editor checks that runtime again without blocking editing. Arduino keeps the existing provider-first route: VS Code uses `platformio.platformio-ide`, while Open VSX environments such as VSCodium can use `pioarduino.pioarduino-ide`; the Singular Core is the fallback. A custom managed-runtime folder must be empty when first claimed, preventing repair or cleanup from adopting unrelated files.

<details>
<summary><b>Offline VSIX installation</b></summary>

1. Download the latest `.vsix` from [GitHub Releases](https://github.com/Shen-Ming-Hong/singular-blockly/releases).
2. Open **Extensions: Install from VSIX...** from the Command Palette.
3. Select the downloaded file.

```bash
code --install-extension singular-blockly-X.Y.Z.vsix
```

</details>

<details>
<summary><b>CyberBrick USB troubleshooting</b></summary>

`mpremote` is installed automatically in the Singular managed runtime, which does not require a system Python. Run **Singular Blockly: Check Development Environment** to check or repair it. The PlatformIO provider environment remains a compatibility fallback and is never removed or cleaned by Singular Blockly.

</details>

<details>
<summary><b>Windows: "path too long" or Singular Core does not install</b></summary>

Windows limits how long a path can be, so Singular Core works best in a short folder such as `C:\SingularCore`.

1. When a notification about the Singular Core folder or a path that is too long appears, click **Choose folder**.
2. Pick an empty folder with a short path, such as `C:\SingularCore`, and click **Use this folder**. If you pick a whole drive or a folder that already has other files, a `SingularCore` folder inside it is used.
3. Click **Reload Window**. Singular Core starts installing into the new folder.

To set it by hand, open Settings, search for `singularBlockly.managedRuntime.path`, enter a full path with a drive letter (for example `C:\SingularCore`, not `c/singular`), and reload the window. If the notification says PlatformIO IDE reported the long path, move your project to a short folder such as `C:\Projects\robot` instead.

![Choosing a short Singular Core folder from the notification and reloading the window](docs/images/readme/set-short-singular-core-folder.gif)

The animation shows VS Code's built-in folder window; on Windows, File Explorer opens instead.

</details>

## Supported Boards

| Board                          | Generated code      | Selector ID  | Upload / runtime workflow                            |
| ------------------------------ | ------------------- | ------------ | ---------------------------------------------------- |
| Arduino Uno                    | `src/main.cpp`      | `uno`        | PlatformIO                                           |
| Arduino Nano                   | `src/main.cpp`      | `nano`       | PlatformIO                                           |
| Arduino Mega                   | `src/main.cpp`      | `mega`       | PlatformIO                                           |
| ESP32 Dev Module               | `src/main.cpp`      | `esp32`      | PlatformIO (USB or Wi-Fi)                            |
| ESP32-C3 Super Mini            | `src/main.cpp`      | `supermini`  | PlatformIO (USB or Wi-Fi)                            |
| CyberBrick                     | `src/rc_main.py`    | `cyberbrick` | USB `mpremote` or paired LAN OTA → `/app/rc_main.py` |
| fischertechnik TXT Controller  | `src/main.py`       | `txt`        | SSH + `python3` → `/tmp/singular_blockly/main.py`    |

Arduino projects keep `platformio.ini`; CyberBrick and TXT projects use Python workflows and remove it when it is not needed.

## Key Workflows

### Arduino and ESP32

- Generate Arduino C++ and synchronize `platformio.ini` automatically.
- Compile and upload through PlatformIO with board-aware port detection and actionable error messages.
- Upload to ESP32 and ESP32-C3 Super Mini over Wi-Fi as well: click the connection status in the toolbar and set the board up once over USB. While a USB cable is plugged in, uploads use USB. Each board remembers up to 5 Wi-Fi networks and lists them; add one over USB without erasing the others.
- Monitor serial output in a VS Code terminal; ESP32 projects enable exception decoding automatically.
- Build with I/O, PWM, servo, encoder motor, Wi-Fi/MQTT, Pixetto, HUSKYLENS, and standard programming blocks.
- Receive CyberBrick ESP-NOW remote-control input on an ESP32 DevKit with the experimental RC receiver blocks.

### CyberBrick

- Generate MicroPython for the ESP32-C3, including GPIO, onboard LED, timing, Wi-Fi, X11/X12, and ESP-NOW RC blocks.
- Use USB by default; configure a paired local-network OTA target from the CyberBrick gear menu.
- Complete first-time OTA setup over USB. Failed OTA uploads never fall back to USB automatically, preventing code from reaching the wrong classroom device.
- Keep compatible OTA agents current during network uploads; an agent-update warning does not discard the main program upload.
- Monitor MicroPython `print()` output through `mpremote` from a VS Code terminal.
- Browse localized CyberBrick samples with a packaged offline fallback.
- See which Wi-Fi networks each CyberBrick remembers (up to 5), add one without erasing the others, or switch to a remembered one over USB without typing its password again.
- Rename a paired CyberBrick from **My CyberBricks** in the upload settings without reconnecting USB. The name is stored only in this computer's settings.
- Keep Wi-Fi passwords, OTA tokens, and pairing secrets in VS Code SecretStorage. OTA setup does not modify firmware, `/boot.py`, WebREPL, or unrelated device files.

[CyberBrick details](docs/specifications/03-hardware-support/cyberbrick-micropython.md) · [Expansion boards](docs/specifications/03-hardware-support/cyberbrick-expansion-boards.md) · [RC pairing](docs/specifications/03-hardware-support/cyberbrick-rc.md)

### TXT Controller

- Author one setup flow and multiple concurrent TXT process flows.
- Upload, run, and stop Python programs over SSH.
- Configure the connection and test it without leaving the Blockly editor.
- Create draggable virtual buttons with stable bindings.
- Test motors, outputs, and sensors from the integrated I/O Test Panel.

TXT passwords are stored in VS Code SecretStorage. The default target is `192.168.7.2` with username `ftc`; the generated program is uploaded to `/tmp/singular_blockly/main.py`.

[TXT Controller details](docs/specifications/03-hardware-support/txt-controller.md)

### AI-Assisted Workflows

Project-local Agent Skills give Codex and Claude Code the current board, workspace format, and runtime-derived block contract. No user-installed Node.js server is required.

External changes to `blockly/main.json` pass through disposable Blockly runtimes before reaching the live workspace. Invalid candidates are quarantined and the last valid workspace is restored.

[Agent Skills and workspace safety](docs/specifications/06-features/agent-skills.md)

### Block Fragments

Send a set of blocks (functions) into the open project with a link. Clicking a link like the one below on a web page, in a handout, or in a message opens VS Code and adds the blocks; a `.sbf.json` file or the clipboard works too, through the **Import block fragment…** toolbar button or the **Import Block Fragment…** command.

```text
vscode://Singular-Ray.singular-blockly/import?src=https%3A%2F%2Fexample.com%2Fwalk.sbf.json
```

- Before anything changes, the editor lists which functions will be added, reused, or renamed, and you can preview the result.
- A named backup is written to `blockly/backup/` first; one Ctrl+Z or **Undo** on the completion message takes the whole import back. Nothing is uploaded to a board.
- Turn off `singular-blockly.blockImport.enabled` to ignore import links.

To make a working link:

1. **Write the fragment.** A JSON document with `"format": "singular-blockly-fragment"`, `"formatVersion": 1`, `"minExtensionVersion": "0.104.0"`, the `board`, a `source` (`title` shown to the user, and a stable `key` so sending again updates the same functions), and `definitions` (Blockly JSON block trees whose root is `arduino_function`). See the [fragment format guide](resources/project-skills/singular-blockly/canonical/references/fragment-format.md) and [JSON Schema](resources/project-skills/singular-blockly/canonical/references/fragment.schema.json); AI agents in a Singular Blockly project can generate fragments from the same guide.
2. **Serve it over HTTPS.** No user name or password, the default port, no `#`, `Content-Type: application/json` or `text/plain`, at most 256 KiB, and at most 3 redirects on the same host.
3. **Build the link.** URL-encode the address into the `src` parameter (other parameters are ignored). Use `vscode-insiders://` for VS Code Insiders and `vscodium://` for VSCodium.
4. **Offer the file as well.** A web page cannot tell whether the extension is installed, so put a download of the `.sbf.json` file and an install or update link next to the import link.

## Project Files

| Path                    | Purpose                                                    |
| ----------------------- | ---------------------------------------------------------- |
| `blockly/main.json`     | Source of truth for blocks, board selection, and UI state  |
| `blockly/main.json.bak` | Last valid workspace backup                                |
| `src/main.cpp`          | Generated Arduino / ESP32 program                          |
| `src/rc_main.py`        | Generated CyberBrick MicroPython program                   |
| `src/main.py`           | Generated TXT Controller program                           |
| `platformio.ini`        | Arduino-only PlatformIO environment configuration          |

## Configuration

Settings are available through VS Code's Settings UI. Defaults below match the extension manifest.

| Setting                                             | Default                                      | Purpose                                      |
| --------------------------------------------------- | -------------------------------------------- | -------------------------------------------- |
| `singularBlockly.managedRuntime.path`               | `""`                                         | Optional folder for the managed runtime      |
| `singularBlockly.safetyGuard.suppressWarning`       | `false`                                      | Hide the non-Blockly-project safety warning  |
| `singularBlockly.academyAi.enabled`                 | `false`                                      | Singular Academy AI suggestions in `.py` files |
| `singular-blockly.blockImport.enabled`              | `true`                                       | Accept block fragment import links           |
| `singular-blockly.txt.host`                         | `192.168.7.2`                                | TXT Controller host                          |
| `singular-blockly.txt.username`                     | `ftc`                                        | TXT SSH username                             |
| `singular-blockly.txt.remotePath`                   | `/tmp/singular_blockly/main.py`              | TXT upload destination                       |
| `singular-blockly.txt.runtimePort`                  | `8080`                                       | TXT I/O Test Panel base port                  |
| `singular-blockly.cyberbrick.uploadSettings`        | `{ "schemaVersion": 2, "pairedDevices": [] }` | CyberBrick USB / paired OTA device registry  |

Wi-Fi passwords, OTA tokens, pairing secrets, and TXT passwords are stored in VS Code SecretStorage, not in `settings.json`. Documentation and logs use placeholders or redacted values; never paste real credentials into project files or bug reports.

## Requirements

- VS Code 1.126.0 or later, or VSCodium 1.126.04524 or later. Upgrade older editors before installing this extension version.
- A workspace folder with write access.
- Arduino / ESP32: PlatformIO provider and the C/C++ extension (`ms-vscode.cpptools`).
- CyberBrick: USB for normal upload and first-time OTA setup; a shared local network only for OTA. The extension prepares `mpremote` in its own managed Python runtime after activation and rechecks it when the Blockly editor opens.
- TXT Controller: network access to the controller, with Python 3 and `ftrobopy` available on the device.

Node.js is not required for extension users.

## Documentation and Help

The interface ships in 15 languages: English, Traditional Chinese, Japanese, Korean, German, Spanish, French, Italian, Polish, Portuguese (Brazil), Russian, Turkish, Czech, Hungarian, and Bulgarian. Auto mode follows the VS Code display language, while the editor's globe menu can switch languages immediately. This README is available in the same 15 languages; see the language links at the top.

- Enjoying Singular Blockly? [Rate it on the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Singular-Ray.singular-blockly&ssr=false#review-details); reviews help other teachers and students find it.
- [Integrated specifications](docs/specifications/README.md)
- [PlatformIO diagnostics and guided repair](docs/specifications/06-features/platformio-diagnostics.md)
- [Serial Monitor](docs/specifications/06-features/serial-monitor.md)
- [Internationalization](docs/specifications/02-internationalization/i18n.md)
- [User-facing localization workflow](docs/specifications/02-internationalization/user-facing-localization.md)
- [Changelog](CHANGELOG.md)
- [Issue tracker](https://github.com/Shen-Ming-Hong/singular-blockly/issues)
- [Security policy](SECURITY.md)

Example project: [CyberBrick SoccerBot](https://github.com/Shen-Ming-Hong/Blockly_SoccerBot) — an ESP-NOW remote-controlled robot with English and Traditional Chinese documentation.

## Development

Contributor baseline: Node.js 24.20.0 (minimum supported: 22.16.0), TypeScript 6.0.3, Blockly 13.5.1, `@blockly/theme-modern` 13.5.1, and VS Code 1.126.0+.

```bash
npm install
npm run compile
npm run lint
npm test
npm run validate:i18n
npm run check:project-skills
```

When block definitions, toolbox entries, the workspace schema, or packaged Skill content changes, run `npm run generate:project-skills` before the freshness check. Add new user-facing block messages to all 15 locale files. When this README changes, update the translated copies in `docs/readme/` in the same pull request.

## License

Licensed under the [Apache License 2.0](LICENSE).
