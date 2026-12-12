#!/usr/bin/env node
// 錄製 README 操作說明 GIF：以 Playwright 驅動 .vscode-test/ 中真實的 VS Code，在 xvfb 中操作 Blockly 編輯器，
// 用 ffmpeg x11grab 錄影後轉成小檔 GIF。工作區上會畫一個假游標，因為 Playwright 的合成滑鼠事件不會移動 X 游標。
//
// 用法（repo 根目錄，先完成 `npm run compile`、`npm run compile-tests` 與一次 `xvfb-run -a npm run test:unit:ci`）：
//   for s in open build language compare; do
//     NODE_PATH=/tmp/sb-pw/node_modules xvfb-run -a -s "-screen 0 1280x760x24" \
//       node .github/skills/cloud-local-verification/scripts/record-readme-gifs.mjs --scene $s --out /tmp/sb-gifs
//   done
// language 場景會讀 build 場景存下的 blink.json，所以 build 要先跑。
// compare 場景（積木比較與備份管理）自備閃爍程式，不依賴其他場景：先建一份備份，再把延遲改短，
// 錄「開備份管理 → 點一筆開比較 → 點標記還原其中一項 → 套用」。
// feedback 場景加 `--langpack <zh-hant 語言包.vsix>` 時連 VS Code 本身也是繁體中文。
// feedback 場景（給學生看怎麼回報問題）：用命令面板開「開發環境檢查」，等檢查跑完，按「提供回饋」，
// 在回饋表單捲到描述最下面看自動附上的技術細節，停在「送出」按鈕上（不送出）。介面語言預設繁體中文；英文版加 `--language en --locale en --command "Development Environment"`。
// shortpath 場景（給學生看怎麼設定短路徑）：從資料夾設定不能用的通知按「選擇資料夾」，選短路徑資料夾後重新載入視窗；英文版加 `--language en --locale en`，`--folder` 用還不存在的資料夾。
// tour 場景（第一次開編輯器的新手導覽卡片）從沒選板子的新專案開始，跟著卡片選 Arduino Uno、
// 從積木清單拖一個積木接到主積木、依序按「下一步」看連接與上傳說明，最後切換深色主題結束導覽。
// 輸出 <out>/<scene>.mp4 與 <scene>.gif；確認畫面後，依 README 的檔名複製到 docs/images/readme/。
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { _electron: electron } = createRequire(import.meta.url)("playwright-core");

const W = 1280;
const H = 760;

async function launch({ repo, board = "none", theme = "light", language, locale, files = {}, settings = {}, workspaceState }) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "sb-rec-"));
  const workspace = path.join(temp, "my-robot");
  const extensionsDir = path.join(temp, "extensions");
  const userDataDir = path.join(temp, "user-data");
  const stub = path.join(extensionsDir, "platformio.platformio-ide-0.0.0");
  fs.mkdirSync(path.join(workspace, "blockly"), { recursive: true });
  fs.mkdirSync(stub, { recursive: true });
  fs.writeFileSync(path.join(stub, "package.json"), JSON.stringify({ name: "platformio-ide", publisher: "platformio", version: "0.0.0", engines: { vscode: "*" } }));
  fs.mkdirSync(path.join(userDataDir, "User"), { recursive: true });
  fs.writeFileSync(path.join(userDataDir, "User", "settings.json"), JSON.stringify({
    "workbench.startupEditor": "none",
    "workbench.tips.enabled": false,
    "workbench.secondarySideBar.defaultVisibility": "hidden",
    "chat.disableAIFeatures": true,
    "security.workspace.trust.enabled": false,
    "extensions.autoCheckUpdates": false,
    "update.mode": "none",
    "window.titleBarStyle": "custom",
    "window.commandCenter": false,
    "workbench.layoutControl.enabled": false,
    "editor.minimap.enabled": false,
    "workbench.activityBar.location": "default",
    "window.zoomLevel": 0,
    // README 示範用 VS Code 預設亮色主題（Ray 2026-11-16），不跟著執行環境的深色預設。
    "workbench.colorTheme": "Default Light Modern",
    ...settings,
  }));
  fs.writeFileSync(path.join(workspace, "blockly", "main.json"), JSON.stringify({ workspace: workspaceState || { blocks: { languageVersion: 0, blocks: [] } }, board }));
  fs.mkdirSync(path.join(workspace, ".vscode"), { recursive: true });
  fs.writeFileSync(path.join(workspace, ".vscode", "settings.json"), JSON.stringify({ "singular-blockly.theme": theme, ...(language ? { "singular-blockly.language": language } : {}) }));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(workspace, rel)), { recursive: true });
    fs.writeFileSync(path.join(workspace, rel), content);
  }
  const root = path.join(repo, ".vscode-test");
  const dir = fs.readdirSync(root).find((n) => n.startsWith("vscode-linux-"));
  if (args.langpack) {
    // 語言包要用 CLI 安裝，VS Code 才會寫 languagepacks.json；版本要和 .vscode-test 的 VS Code 相同（例如 1.126.x）。
    execFileSync(path.join(root, dir, "bin", "code"), [`--extensions-dir=${extensionsDir}`, `--user-data-dir=${userDataDir}`, "--install-extension", path.resolve(args.langpack)], { stdio: "ignore" });
    // 第一次啟動才會產生 languagepacks.json，介面語言要到第二次啟動才生效，所以先開關一次。
    const warm = await electron.launch({
      executablePath: path.join(root, dir, "code"),
      args: [`--extensions-dir=${extensionsDir}`, `--user-data-dir=${userDataDir}`, `--locale=${locale || "zh-tw"}`, "--disable-gpu", "--no-sandbox", "--new-window"],
      timeout: 120000,
    });
    const warmWin = await warm.firstWindow();
    await warmWin.waitForSelector(".monaco-workbench", { timeout: 120000 });
    await warmWin.waitForTimeout(4000);
    await warm.close();
  }
  const app = await electron.launch({
    executablePath: path.join(root, dir, "code"),
    args: [workspace, `--extensionDevelopmentPath=${repo}`, `--extensions-dir=${extensionsDir}`, `--user-data-dir=${userDataDir}`,
      "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", "--disable-gpu", "--no-sandbox", "--new-window",
      ...(locale ? [`--locale=${locale}`] : [])],
    timeout: 120000,
  });
  const win = await app.firstWindow();
  await win.waitForSelector(".monaco-workbench", { timeout: 120000 });
  await app.evaluate(({ BrowserWindow }, { W, H }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w.setBounds({ x: 0, y: 0, width: W, height: H });
  }, { W, H });
  await win.waitForTimeout(2500);
  return { app, win, temp, workspace };
}

const CURSOR_SVG = "M2 1 L2 18 L6.5 13.8 L9.6 20.5 L12.6 19.2 L9.6 12.6 L15.5 12.6 Z";

async function installCursor(win) {
  await win.evaluate((svg) => {
    if (document.getElementById("__demo_cursor")) return;
    const c = document.createElement("div");
    c.id = "__demo_cursor";
    const NS = "http://www.w3.org/2000/svg";
    const el = document.createElementNS(NS, "svg");
    el.setAttribute("width", "22"); el.setAttribute("height", "22"); el.setAttribute("viewBox", "0 0 22 22");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", svg);
    p.setAttribute("fill", "black"); p.setAttribute("stroke", "white"); p.setAttribute("stroke-width", "1.4"); p.setAttribute("stroke-linejoin", "round");
    el.appendChild(p); c.appendChild(el);
    Object.assign(c.style, { position: "fixed", left: "640px", top: "380px", width: "22px", height: "22px", zIndex: 2147483647, pointerEvents: "none" });
    const ring = document.createElement("div");
    ring.id = "__demo_ring";
    Object.assign(ring.style, { position: "fixed", width: "30px", height: "30px", marginLeft: "-15px", marginTop: "-15px", borderRadius: "50%", border: "3px solid rgba(255,140,0,0.9)", background: "rgba(255,170,0,0.25)", zIndex: 2147483646, pointerEvents: "none", opacity: "0", transition: "opacity 120ms" });
    document.body.appendChild(ring);
    document.body.appendChild(c);
  }, CURSOR_SVG);
}

function makeMouse(win) {
  let x = 640, y = 380;
  const place = (nx, ny) => win.evaluate(([a, b]) => {
    const c = document.getElementById("__demo_cursor");
    const r = document.getElementById("__demo_ring");
    if (c) { c.style.left = a + "px"; c.style.top = b + "px"; }
    if (r) { r.style.left = a + "px"; r.style.top = b + "px"; }
  }, [nx, ny]);
  const ring = (on) => win.evaluate((v) => { const r = document.getElementById("__demo_ring"); if (r) r.style.opacity = v ? "1" : "0"; }, on);
  async function move(tx, ty, ms = 600) {
    const steps = Math.max(8, Math.round(ms / 30));
    const sx = x, sy = y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const nx = sx + (tx - sx) * e, ny = sy + (ty - sy) * e;
      await win.mouse.move(nx, ny);
      await place(nx, ny);
      await win.waitForTimeout(12);
    }
    x = tx; y = ty;
  }
  async function click(tx, ty, ms) {
    await move(tx, ty, ms);
    await ring(true);
    await win.waitForTimeout(120);
    await win.mouse.down();
    await win.waitForTimeout(60);
    await win.mouse.up();
    await win.waitForTimeout(180);
    await ring(false);
  }
  async function drag(fx, fy, tx, ty, ms = 900) {
    await move(fx, fy, 600);
    await ring(true);
    await win.waitForTimeout(150);
    await win.mouse.down();
    // small first step so Blockly starts the drag gesture
    await win.mouse.move(fx + 6, fy + 6);
    await move(tx, ty, ms);
    await win.waitForTimeout(150);
    await win.mouse.up();
    await ring(false);
  }
  return { move, click, drag, get pos() { return { x, y }; }, place };
}

async function findFrameWith(win, selector, timeout = 90000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const frame of win.frames()) {
      try { if (await frame.$(selector)) return frame; } catch {}
    }
    await win.waitForTimeout(500);
  }
  throw new Error(`no frame with ${selector}`);
}

async function findBlocklyFrame(win, timeout = 90000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const frame of win.frames()) {
      try { if (await frame.$(".blocklySvg")) return frame; } catch {}
    }
    await win.waitForTimeout(500);
  }
  throw new Error("no blockly frame");
}

async function frameOffset(frame) {
  const el = await frame.frameElement();
  const box = await el.boundingBox();
  return { x: box.x, y: box.y };
}

// Center of an element inside the Blockly frame, in top-window coordinates.
async function centerOf(frame, selector) {
  const off = await frameOffset(frame);
  const box = await frame.$eval(selector, (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  return { x: off.x + box.x + box.w / 2, y: off.y + box.y + box.h / 2 };
}


const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i];
  if (!key.startsWith("--")) continue;
  const next = process.argv[i + 1];
  args[key.slice(2)] = next && !next.startsWith("--") ? next : "true";
}
const repo = path.resolve(args.repo || process.cwd());
const scene = args.scene;
const outDir = path.resolve(args.out || path.join(os.tmpdir(), "singular-blockly-gifs"));
if (!["open", "build", "language", "compare", "tour", "feedback", "shortpath"].includes(scene)) throw new Error("--scene must be open, build, language, compare, tour, feedback or shortpath");
fs.mkdirSync(outDir, { recursive: true });

const startBoard = { open: "none", build: "uno", language: "uno", compare: "uno", tour: "none", feedback: "esp32", shortpath: "uno" }[scene];
// compare 場景用的閃爍程式（D13 亮暗，delay 是兩段延遲的毫秒數）。
function blinkState(delay) {
  const write = (level, next) => ({ type: "arduino_digital_write", fields: { PIN: "13" }, inputs: { VALUE: { block: { type: "arduino_level", fields: { LEVEL: level } } } }, next: { block: next } });
  const wait = (ms, next) => ({ type: "arduino_delay", fields: { TIME: ms }, ...(next ? { next: { block: next } } : {}) });
  return { blocks: { languageVersion: 0, blocks: [{ type: "arduino_setup_loop", x: 40, y: 40, inputs: { LOOP: { block: write("HIGH", wait(delay, write("LOW", wait(delay)))) } } }] } };
}
const blink = scene === "language" ? JSON.parse(fs.readFileSync(path.join(outDir, "blink.json"), "utf8")) : scene === "compare" ? blinkState(1000) : null;
// feedback 場景給學生看，擴充功能介面用繁體中文（VS Code 本身仍是英文）。
const forStudents = scene === "feedback" || scene === "shortpath";
// shortpath 場景從一個不能用的 Singular Core 資料夾設定開始（少了磁碟代號，和學生常見的寫法一樣），通知會出現「選擇資料夾」。
const shortPathTarget = args.folder || "/SingularCore";
if (scene === "shortpath") fs.mkdirSync(shortPathTarget, { recursive: true });
const { app, win, temp } = await launch({ repo, board: startBoard, workspaceState: blink, language: forStudents ? args.language || "zh-hant" : undefined,
  // 診斷與回饋面板跟著 VS Code 的語言（env.language），所以另外帶 --locale；VS Code 本身沒有語言包時仍顯示英文。
  locale: forStudents ? args.locale || "zh-tw" : undefined,
  settings: scene === "shortpath" ? { "singularBlockly.managedRuntime.path": "c/singular", "files.simpleDialog.enable": true } : {},
  // 擴充功能寫入使用者設定時，VS Code 會把主題改寫成重新載入後認不得的名稱而變成深色，所以主題另外放在工作區設定。
  files: scene === "shortpath" ? { ".vscode/settings.json": JSON.stringify({ "singular-blockly.theme": "light", "singular-blockly.language": args.language || "zh-hant", "workbench.colorTheme": "Default Light Modern" }) } : {} });

let ffmpeg;
function startRecording() {
  ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-framerate", "15",
    "-video_size", `${W}x${H}`, "-i", `${process.env.DISPLAY}+0,0`, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-pix_fmt", "yuv444p",
    path.join(outDir, `${scene}.mp4`)], { stdio: ["pipe", "inherit", "inherit"] });
}
async function stopRecording() {
  ffmpeg.stdin.write("q");
  await new Promise((r) => ffmpeg.on("close", r));
}

// Hide demo-irrelevant noise: root warning / runtime install toasts and the dev-host title.
async function quietWorkbench() {
  await win.evaluate(() => {
    const s = document.createElement("style");
    s.textContent = `.notifications-toasts, .notifications-center { display: none !important; }
      .window-title { visibility: hidden !important; }`;
    document.head.appendChild(s);
  });
}

// Blockly helpers executed inside the webview frame.
async function flyoutGrab(frame, type) {
  const off = await frameOffset(frame);
  const r = await frame.evaluate((t) => {
    const fly = Blockly.getMainWorkspace().getToolbox().getFlyout();
    const b = fly.getWorkspace().getTopBlocks(false).find((x) => x.type === t);
    const rect = b.getSvgRoot().getBoundingClientRect();
    return { x: rect.x, y: rect.y };
  }, type);
  return { x: off.x + r.x + 8, y: off.y + r.y + 8, dx: 8, dy: 8 };
}
async function connectionPoint(frame, expr) {
  const off = await frameOffset(frame);
  const r = await frame.evaluate((e) => {
    const ws = Blockly.getMainWorkspace();
    // eslint-disable-next-line no-new-func
    const conn = new Function("ws", `return ${e}`)(ws);
    const p = Blockly.utils.svgMath.wsToScreenCoordinates(ws, new Blockly.utils.Coordinate(conn.x, conn.y));
    return { x: p.x, y: p.y };
  }, expr);
  return { x: off.x + r.x, y: off.y + r.y };
}
async function openCategory(frame, mouse, name) {
  const off = await frameOffset(frame);
  const r = await frame.evaluate((n) => {
    const el = [...document.querySelectorAll(".blocklyToolboxCategory, .blocklyTreeRow")].find((e) => e.textContent.trim() === n);
    const b = el.getBoundingClientRect();
    return { x: b.x + Math.min(b.width / 2, 60), y: b.y + b.height / 2 };
  }, name);
  await mouse.click(off.x + r.x, off.y + r.y, 500);
  await win.waitForTimeout(700);
}
async function dragFromFlyout(frame, mouse, category, type, target) {
  await openCategory(frame, mouse, category);
  let g = await flyoutGrab(frame, type);
  const fb = await (await frame.frameElement()).boundingBox();
  for (let i = 0; i < 6 && g.y > fb.y + fb.height - 60; i++) {
    await mouse.move(g.x + 40, fb.y + fb.height / 2, 400);
    await win.mouse.wheel(0, 120);
    await win.waitForTimeout(350);
    g = await flyoutGrab(frame, type);
  }
  const to = typeof target === "string" ? await connectionPoint(frame, target) : target;
  await mouse.drag(g.x, g.y, to.x + g.dx, to.y + g.dy, 900);
  await win.waitForTimeout(600);
}

async function pickDropdown(frame, mouse, type, fieldName, re) {
  const off = await frameOffset(frame);
  const r = await frame.evaluate(([t, f]) => {
    const b = Blockly.getMainWorkspace().getAllBlocks(false).find((x) => x.type === t);
    const field = b.getField(f) || b.inputList.flatMap((i) => i.fieldRow).find((x) => x instanceof Blockly.FieldDropdown);
    const rect = field.getSvgRoot().getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, [type, fieldName]);
  await mouse.click(off.x + r.x, off.y + r.y, 700);
  await win.waitForTimeout(700);
  const item = await frame.evaluateHandle((src) => {
    const rx = new RegExp(src);
    return [...document.querySelectorAll(".blocklyDropDownDiv .blocklyMenuItem")].find((e) => rx.test(e.textContent.trim()));
  }, re.source);
  await item.asElement().evaluate((e) => e.scrollIntoView({ block: "center" }));
  await win.waitForTimeout(400);
  const ib = await item.asElement().boundingBox();
  await mouse.click(ib.x + ib.width / 2, ib.y + ib.height / 2, 600);
  await win.waitForTimeout(900);
}

try {
  // shortpath 場景要看到通知，所以不隱藏通知（游標在場景內裝）
  if (scene !== "shortpath") {
    await quietWorkbench();
    await installCursor(win);
  }
  const mouse = makeMouse(win);
  let frame;

  if (scene === "open") {
    await win.waitForTimeout(1000);
    startRecording();
    await win.waitForTimeout(1200);
    // Activity bar icon of Singular Blockly
    const icon = await win.$('.activitybar a[aria-label^="Singular Blockly"], .activitybar .action-item[aria-label^="Singular Blockly"] a, .activitybar li[aria-label^="Singular Blockly"]');
    const box = await icon.boundingBox();
    await mouse.click(box.x + box.width / 2, box.y + box.height / 2, 900);
    frame = await findBlocklyFrame(win);
    await win.waitForTimeout(2500);
    const toggle = await centerOf(frame, "#boardSelect");
    await mouse.click(toggle.x, toggle.y, 800);
    await win.waitForTimeout(900);
    const uno = await centerOf(frame, '#boardSelect option[value="uno"]');
    await mouse.move(uno.x, uno.y + 120, 500);
    await mouse.move(uno.x, uno.y, 600);
    await win.waitForTimeout(300);
    await mouse.click(uno.x, uno.y, 200);
    await win.waitForTimeout(2200);
    await openCategory(frame, mouse, "Arduino");
    await win.waitForTimeout(1600);
    await stopRecording();
  }

  if (scene === "build") {
    await win.keyboard.press("F1");
    await win.waitForSelector(".quick-input-widget input");
    await win.keyboard.type("Singular Blockly: Open Blockly Edit");
    await win.waitForTimeout(600);
    await win.keyboard.press("Enter");
    frame = await findBlocklyFrame(win);
    await win.waitForTimeout(3000);
    // Close sidebar for a roomy canvas.
    await win.keyboard.press("Control+B");
    await win.waitForTimeout(1500);
    // Show the generated code below the editor.
    await win.keyboard.press("Control+P");
    await win.waitForSelector(".quick-input-widget input");
    await win.keyboard.type("main.cpp", { delay: 60 });
    await win.waitForTimeout(900);
    await win.keyboard.press("Enter");
    await win.waitForTimeout(800);
    await win.keyboard.press("F1");
    await win.waitForSelector(".quick-input-widget input");
    await win.keyboard.type(">View: Move Editor into Group Below".slice(1), { delay: 15 });
    await win.waitForTimeout(700);
    await win.keyboard.press("Enter");
    await win.waitForTimeout(1500);
    // Focus the Blockly group again.
    await win.keyboard.press("Control+1");
    await win.waitForTimeout(1500);
    frame = await findBlocklyFrame(win);
    startRecording();
    await win.waitForTimeout(800);
    const off = await frameOffset(frame);
    await dragFromFlyout(frame, mouse, "Arduino", "arduino_setup_loop", { x: off.x + 260, y: off.y + 40 });
    await dragFromFlyout(frame, mouse, "Arduino", "arduino_digital_write",
      "ws.getTopBlocks(false).find(b=>b.type==='arduino_setup_loop').getInput('LOOP').connection");
    await dragFromFlyout(frame, mouse, "Arduino", "arduino_delay",
      "ws.getAllBlocks(false).find(b=>b.type==='arduino_digital_write').nextConnection");
    await win.waitForTimeout(500);
    await pickDropdown(frame, mouse, "arduino_digital_write", "PIN", /^D?13\b/);
    await pickDropdown(frame, mouse, "arduino_level", "LEVEL", /^HIGH$/);
    await win.waitForTimeout(900);
    await win.waitForTimeout(2500);
    await stopRecording();
  }

  if (scene === "language") {
    await win.keyboard.press("F1");
    await win.waitForSelector(".quick-input-widget input");
    await win.keyboard.type("Singular Blockly: Open Blockly Edit");
    await win.waitForTimeout(600);
    await win.keyboard.press("Enter");
    frame = await findBlocklyFrame(win);
    await win.waitForTimeout(3000);
    await win.keyboard.press("Control+B");
    await win.waitForTimeout(1500);
    startRecording();
    await win.waitForTimeout(800);
    await win.waitForTimeout(800);
    const more = await centerOf(frame, "#toolbarActionsToggle");
    await mouse.click(more.x, more.y, 800);
    await win.waitForTimeout(900);
    const globe = await centerOf(frame, "#languageSelect");
    await mouse.click(globe.x, globe.y, 700);
    await win.waitForTimeout(900);
    const zh = await centerOf(frame, '#languageSelect option[value="zh-hant"]');
    await mouse.move(zh.x, zh.y, 700);
    await win.waitForTimeout(300);
    await mouse.click(zh.x, zh.y, 200);
    await win.waitForTimeout(2500);
    frame = await findBlocklyFrame(win);
    await win.waitForTimeout(1200);
    const theme = await centerOf(frame, "#themeToggle");
    await mouse.click(theme.x, theme.y, 800);
    await win.waitForTimeout(2500);
    await stopRecording();
  }

  if (scene === "compare") {
    await win.keyboard.press("F1");
    await win.waitForSelector(".quick-input-widget input");
    await win.keyboard.type("Singular Blockly: Open Blockly Edit");
    await win.waitForTimeout(600);
    await win.keyboard.press("Enter");
    frame = await findBlocklyFrame(win);
    await win.waitForTimeout(3000);
    await win.keyboard.press("Control+B");
    await win.waitForTimeout(1500);
    // 先把目前「延遲 1 秒」的程式建成備份，再把兩段延遲改成 0.2 秒；積木編號不變，比較時才是「修改」。
    await frame.evaluate(() => {
      localStorage.setItem("singularBlockly.backupManagerTour.seen.v1", "1");
      // 第一次開編輯器的新手導覽也先關掉
      window.guidedTour?.stop();
      const ws = Blockly.getMainWorkspace();
      vscode.postMessage({ command: "createBackup", name: "Blink 1 second", state: Blockly.serialization.workspaces.save(ws), board: "uno", theme: "light" });
    });
    await win.waitForTimeout(2000);
    await frame.evaluate(() => {
      for (const b of Blockly.getMainWorkspace().getAllBlocks(false).filter((x) => x.type === "arduino_delay")) b.setFieldValue(200, "TIME");
    });
    await win.waitForTimeout(2000);
    // 比較頁的說明卡片記在比較頁自己的 webview 儲存區：先開一次比較頁記成看過再關掉，錄影時就不會蓋住畫面。
    const openCompare = async () => {
      await frame.evaluate(() => document.getElementById("backupButton").click());
      await frame.waitForSelector("#bmList .bm-row[data-name] .bm-open", { timeout: 15000 });
      await win.waitForTimeout(800);
      await frame.evaluate(() => document.querySelector("#bmList .bm-row[data-name] .bm-open").click());
    };
    const findCompare = async () => {
      for (let i = 0; i < 60; i++) {
        for (const f of win.frames()) {
          try { if (await f.$(".bd-badges .bd-badge")) return f; } catch {}
        }
        await win.waitForTimeout(500);
      }
      throw new Error("no compare frame");
    };
    await openCompare();
    const warm = await findCompare();
    await win.waitForTimeout(1500);
    await warm.evaluate(() => { localStorage.setItem("singularBlockly.compareTour.seen.v1", "1"); window.guidedTour?.stop(); });
    await win.keyboard.press("Control+W");
    await win.waitForTimeout(1500);
    startRecording();
    await win.waitForTimeout(1000);
    const backup = await centerOf(frame, "#backupButton");
    await mouse.click(backup.x, backup.y, 800);
    await frame.waitForSelector("#bmList .bm-row[data-name] .bm-n", { timeout: 15000 });
    await win.waitForTimeout(1500);
    const row = await centerOf(frame, "#bmList .bm-row[data-name] .bm-open");
    await mouse.move(row.x, row.y, 800);
    await win.waitForTimeout(900);
    await mouse.click(row.x, row.y, 200);
    const cmp = await findCompare();
    const tourShown = await cmp.evaluate(() => !!document.querySelector("#guidedTour"));
    if (tourShown) throw new Error("compare tips showed again after being marked as seen");
    await win.waitForTimeout(2500);
    const mark = await centerOf(cmp, ".bd-badges .bd-badge.mod");
    await mouse.move(mark.x, mark.y, 900);
    await win.waitForTimeout(1200);
    await mouse.click(mark.x, mark.y, 200);
    await cmp.waitForSelector(".bd-badges .bd-badge.inline", { timeout: 10000 });
    await win.waitForTimeout(900);
    const restore = await centerOf(cmp, ".bd-badges .bd-badge.inline");
    await mouse.click(restore.x, restore.y, 700);
    await win.waitForTimeout(1500);
    const apply = await centerOf(cmp, "#bdRestoreSel");
    await mouse.click(apply.x, apply.y, 900);
    await cmp.waitForSelector("#bdConfirm[open]", { timeout: 10000 });
    await win.waitForTimeout(1500);
    const ok = await centerOf(cmp, '#bdConfirm [data-a="ok"]');
    await mouse.click(ok.x, ok.y, 700);
    await win.waitForTimeout(3000);
    await stopRecording();
    frame = cmp;
  }

  if (scene === "tour") {
    await win.keyboard.press("F1");
    await win.waitForSelector(".quick-input-widget input");
    await win.keyboard.type("Singular Blockly: Open Blockly Edit");
    await win.waitForTimeout(600);
    await win.keyboard.press("Enter");
    frame = await findBlocklyFrame(win);
    await win.keyboard.press("Control+B");
    // 新的使用者資料第一次開編輯器會自動跑導覽；等第一張卡片出現再開始錄。
    await frame.waitForSelector("#guidedTour .guided-tour-card", { timeout: 30000 });
    await win.waitForTimeout(1500);
    const tourTitle = () => frame.evaluate(() => document.querySelector("#guidedTour .guided-tour-title")?.textContent || "");
    const waitTitleChange = async (before) => {
      for (let i = 0; i < 40; i++) {
        if ((await tourTitle()) !== before) return;
        await win.waitForTimeout(250);
      }
      throw new Error(`tour did not advance from "${before}"`);
    };
    const clickNext = async () => {
      const before = await tourTitle();
      const n = await centerOf(frame, "#guidedTour .guided-tour-next");
      await mouse.click(n.x, n.y, 800);
      await waitTitleChange(before);
      await win.waitForTimeout(2200);
    };
    startRecording();
    await win.waitForTimeout(2500);
    // 1. 語言：保持英文，按下一步。
    await clickNext();
    // 2. 開發板：選 Arduino Uno，導覽自動進到下一步。
    let before = await tourTitle();
    const board = await centerOf(frame, "#boardSelect");
    await mouse.click(board.x, board.y, 800);
    await win.waitForTimeout(900);
    const uno = await centerOf(frame, '#boardSelect option[value="uno"]');
    await mouse.move(uno.x, uno.y, 700);
    await win.waitForTimeout(300);
    await mouse.click(uno.x, uno.y, 200);
    await waitTitleChange(before);
    frame = await findBlocklyFrame(win);
    await win.waitForTimeout(2200);
    // 3. 積木清單：拖一個數位輸出積木接到主積木的 loop。
    before = await tourTitle();
    await dragFromFlyout(frame, mouse, "Arduino", "arduino_digital_write",
      "ws.getTopBlocks(false).find(b=>b.type==='arduino_setup_loop').getInput('LOOP').connection");
    await waitTitleChange(before);
    await win.waitForTimeout(2200);
    // 4. 工作區、5. 接上開發板、6. 上傳：看說明後按下一步。
    for (let i = 0; i < 3 && !(await tourTitle()).match(/light or dark/i); i++) await clickNext();
    // 7. 主題：按主題按鈕切換深色，導覽結束。
    const theme = await centerOf(frame, "#themeToggle");
    await mouse.click(theme.x, theme.y, 800);
    await win.waitForTimeout(2500);
    const done = await frame.evaluate(() => document.querySelector("#guidedTour .guided-tour-next"));
    if (done) {
      const n = await centerOf(frame, "#guidedTour .guided-tour-next");
      await mouse.click(n.x, n.y, 700);
      await win.waitForTimeout(1800);
    }
    await stopRecording();
  }

  if (scene === "feedback") {
    // 「開發環境檢查」→ 建立回報 → 回饋表單（預填技術細節），給學生看怎麼回報問題。
    await win.waitForTimeout(1500);
    startRecording();
    await win.waitForTimeout(1200);
    await win.keyboard.press("F1");
    await win.waitForSelector(".quick-input-widget input");
    await win.waitForTimeout(500);
    await win.keyboard.type(args.command || "Check Development Environment", { delay: 70 });
    await win.waitForTimeout(1300);
    await win.keyboard.press("Enter");
    const diag = await findFrameWith(win, "#createIssueDraftButton");
    await diag.waitForFunction(() => {
      const b = document.getElementById("createIssueDraftButton");
      const spinner = document.getElementById("loadingSpinner");
      return b && !b.disabled && b.offsetParent !== null && (!spinner || spinner.offsetParent === null);
    }, null, { timeout: 90000 });
    await win.waitForTimeout(2200);
    const button = await centerOf(diag, "#createIssueDraftButton");
    await mouse.move(button.x - 160, button.y + 140, 700);
    await win.waitForTimeout(400);
    await mouse.click(button.x, button.y, 800);
    const form = await findFrameWith(win, "#feedbackForm #description");
    await form.waitForFunction(() => document.getElementById("description")?.value.length > 50, null, { timeout: 30000 });
    await win.waitForTimeout(1800);
    await form.evaluate(() => document.getElementById("description").scrollIntoView({ block: "center" }));
    await win.waitForTimeout(900);
    const description = await centerOf(form, "#description");
    await mouse.move(description.x, description.y, 700);
    await win.waitForTimeout(600);
    // 慢慢捲到描述最下面，讓學生看到自動附上的技術細節
    for (let i = 0; i < 12; i++) {
      await form.evaluate(() => { const d = document.getElementById("description"); d.scrollTop += d.scrollHeight / 12; });
      await win.waitForTimeout(220);
    }
    await win.waitForTimeout(1500);
    const send = await form.$("#submitButton, button[type=submit]");
    if (send) {
      await send.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await win.waitForTimeout(500);
      const sb = await send.boundingBox();
      await mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2, 800);
      await win.waitForTimeout(1800);
    }
    await stopRecording();
  }


  if (scene === "shortpath") {
    // 從「資料夾設定不能用」的通知按「選擇資料夾」→ 選一個短路徑資料夾 → 重新載入視窗 → Singular Core 開始安裝。
    // 容器沒有視窗管理員，系統資料夾視窗會變成沒有邊框的全螢幕，所以改用 VS Code 內建的資料夾視窗（files.simpleDialog.enable）；
    // 學生在 Windows 上看到的是檔案總管，README 文字要說明。
    const hideRootToast = () => win.evaluate(() => {
      const hide = () => document.querySelectorAll(".notification-toast-container").forEach((t) => { if (/root/.test(t.textContent)) t.style.display = "none"; });
      hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true });
      const st = document.createElement("style"); st.textContent = ".window-title { visibility: hidden !important; }"; document.head.appendChild(st);
    });
    await hideRootToast();
    await installCursor(win);
    const toastButton = (re) => win.locator(".notification-toast .monaco-button", { hasText: re }).first();
    const center = async (loc) => { const r = await loc.boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    const chooseRe = new RegExp(args.choose || "選擇資料夾|Choose folder");
    await toastButton(chooseRe).waitFor({ timeout: 90000 });
    startRecording();
    await win.waitForTimeout(3500);
    let c = await center(toastButton(chooseRe));
    await mouse.click(c.x, c.y, 900);
    const input = win.locator(".quick-input-widget .quick-input-box input");
    await input.waitFor({ timeout: 30000 });
    await win.waitForTimeout(1500);
    await input.fill("");
    await win.keyboard.type(shortPathTarget + "/", { delay: 90 });
    await win.waitForTimeout(1500);
    const ok = win.locator(".quick-input-widget .quick-input-action .monaco-button").first();
    c = await center(ok);
    await mouse.click(c.x, c.y, 800);
    const reloadRe = new RegExp(args.reload || "重新載入視窗|Reload Window");
    await toastButton(reloadRe).waitFor({ timeout: 30000 });
    await win.waitForTimeout(2500);
    c = await center(toastButton(reloadRe));
    await mouse.click(c.x, c.y, 900);
    await win.waitForTimeout(2500);
    await win.waitForSelector(".monaco-workbench", { timeout: 120000 });
    await hideRootToast().catch(() => {});
    await installCursor(win).catch(() => {});
    await win.locator(".notification-toast", { hasText: /Singular Core/ }).first().waitFor({ timeout: 60000 }).catch(() => {});
    await win.waitForTimeout(5000);
    await stopRecording();
  }

  if (scene === "build") fs.writeFileSync(path.join(outDir, "blink.json"), JSON.stringify(await frame.evaluate(() => Blockly.serialization.workspaces.save(Blockly.getMainWorkspace()))));
  console.log("blocks:", frame && (await frame.evaluate(() => Blockly.getMainWorkspace().getAllBlocks(false).map((b) => b.type))));
  await win.screenshot({ path: path.join(outDir, `${scene}-final.png`) });
} catch (e) {
  console.error(e);
  await win.screenshot({ path: path.join(outDir, `${scene}-fail.png`) }).catch(() => {});
  if (ffmpeg) await stopRecording().catch(() => {});
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
  fs.rmSync(temp, { recursive: true, force: true });
}

// 15 fps 錄影 → 960px GIF（一般 10 fps、128 色），控制檔案大小。
if (!process.exitCode) {
  const mp4 = path.join(outDir, `${scene}.mp4`);
  const palette = path.join(outDir, `${scene}-palette.png`);
  // compare 與 tour 場景較長（約 20–30 秒），降到 7 fps、64 色，README 的 GIF 合計維持在約 2 MB。
  const [fps, colors] = scene === "compare" || scene === "tour" || scene === "feedback" || scene === "shortpath" ? [7, 64] : [10, 128];
  const filter = `fps=${fps},scale=960:-1:flags=lanczos`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-vf", `${filter},palettegen=max_colors=${colors}:stats_mode=diff`, palette]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-i", palette, "-lavfi",
    `${filter}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`, path.join(outDir, `${scene}.gif`)]);
  fs.rmSync(palette);
  console.log(`GIF: ${path.join(outDir, `${scene}.gif`)} (${fs.statSync(path.join(outDir, `${scene}.gif`)).size} bytes)`);
}
