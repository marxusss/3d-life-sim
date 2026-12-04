#!/usr/bin/env node
// Browser regression check for WebGPU recovery across Vite HMR and full reloads.
//
// It starts its own Vite dev server, drives real Chrome via Playwright, and verifies:
//   - the canvas renders particles before any HMR
//   - a normal Fast Refresh (comment edit) keeps the simulation advancing
//   - a Fast Refresh remount (hook-order change) preserves settings and re-renders
//   - a renderer-file edit (forced full reload) preserves settings and re-renders
//   - a simulated device loss rebuilds the device and resumes rendering
//   - a manual browser reload re-renders
//
// Usage: pnpm check:hmr
// Env: HMR_PORT (default 4399), HMR_CHANNEL (default chrome; use chromium for bundled),
//      HMR_EVIDENCE_DIR (default <repo>/hmr-recovery-evidence)
//
// The script edits src/App.tsx and src/realtimeGpuSim3d.ts to trigger HMR and restores both
// files in finally (including on SIGINT/SIGTERM).

import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appPath = path.join(repoRoot, "src", "App.tsx");
const rendererPath = path.join(repoRoot, "src", "realtimeGpuSim3d.ts");
const evidenceDir = process.env.HMR_EVIDENCE_DIR || path.join(repoRoot, "hmr-recovery-evidence");
const port = Number(process.env.HMR_PORT || 4399);
const baseUrl = process.env.HMR_BASE_URL?.replace(/\/$/, "") || `http://127.0.0.1:${port}`;
const ownedServer = !process.env.HMR_BASE_URL;

const originals = new Map([
  [appPath, fs.readFileSync(appPath, "utf8")],
  [rendererPath, fs.readFileSync(rendererPath, "utf8")]
]);
const logLines = [];
let vite;
let browser;
let restored = false;

function log(message) {
  const line = `[hmr-check] ${message}`;
  console.log(line);
  logLines.push(line);
}

function restoreSources() {
  if (restored) return;
  restored = true;
  for (const [file, contents] of originals) {
    try {
      fs.writeFileSync(file, contents);
    } catch (error) {
      console.error(`[hmr-check] could not restore ${file}: ${error}`);
    }
  }
}

function stopServer() {
  if (!vite) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(vite.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      vite.kill("SIGTERM");
    }
  } catch {
    // Best effort only for the server this script started.
  }
  vite = undefined;
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    restoreSources();
    stopServer();
    process.exit(1);
  });
}

// Minimal 8-bit non-interlaced PNG reader so the check has no extra dependencies.
function readPng(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat = [];
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  if (bitDepth !== 8 || interlace !== 0) throw new Error(`unsupported PNG (depth ${bitDepth}, interlace ${interlace})`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!channels) throw new Error(`unsupported PNG color type ${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  let p = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[p++];
    const row = raw.subarray(p, p + stride);
    p += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? cur[x - channels] : 0;
      const up = prev ? prev[x] : 0;
      const upLeft = prev && x >= channels ? prev[x - channels] : 0;
      let value = row[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(up - upLeft);
        const pb = Math.abs(left - upLeft);
        const pc = Math.abs(left + up - 2 * upLeft);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) {
        throw new Error(`unsupported PNG filter ${filter}`);
      }
      cur[x] = value & 255;
    }
  }
  return { width, height, channels, data: out };
}

function imageStats(image) {
  let lit = 0;
  let sum = 0;
  const pixels = image.width * image.height;
  for (let i = 0; i < image.data.length; i += image.channels) {
    const max = Math.max(image.data[i], image.data[i + 1], image.data[i + 2]);
    if (max > 8) lit += 1;
    sum += max;
  }
  return { nonBlack: lit / pixels, mean: sum / pixels };
}

function changedFraction(a, b) {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) return 1;
  let changed = 0;
  const pixels = a.width * a.height;
  for (let i = 0; i < a.data.length; i += a.channels) {
    const delta = Math.max(
      Math.abs(a.data[i] - b.data[i]),
      Math.abs(a.data[i + 1] - b.data[i + 1]),
      Math.abs(a.data[i + 2] - b.data[i + 2])
    );
    if (delta > 2) changed += 1;
  }
  return changed / pixels;
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForServer(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Vite did not start at ${url}`);
}

async function launchBrowser() {
  const channel = process.env.HMR_CHANNEL;
  const args = [
    "--enable-unsafe-webgpu",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows"
  ];
  if (channel === "chromium") {
    args.push("--use-webgpu-adapter=swiftshader");
    return chromium.launch({ headless: true, args });
  }
  try {
    return await chromium.launch({ headless: true, channel: channel || "chrome", args });
  } catch (error) {
    if (channel) throw error;
    log(`Chrome channel unavailable (${error.message}); trying bundled Chromium + SwiftShader.`);
    return chromium.launch({ headless: true, args: [...args, "--use-webgpu-adapter=swiftshader"] });
  }
}

const diagExpression = `(() => {
  const d = window.__lifesimDiagnostics?.();
  if (!d) return null;
  return {
    appMounts: d.appMounts ?? 1,
    timestep: d.renderer?.timestep ?? 0,
    renderer: d.renderer?.renderer ?? null,
    playing: d.playing ?? null,
    preset: d.preset ?? null,
    selectedSettingsId: d.selectedSettingsId ?? null,
    particles: d.liveConfig?.particleCount ?? null,
    deviceGeneration: d.renderer?.deviceGeneration ?? null,
    lossRecoveries: d.renderer?.deviceLossRecoveries ?? null,
    errorBox: document.querySelector(".load-error")?.textContent ?? null
  };
})()`;

async function run() {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const screenshots = [];
  const pageErrors = [];
  const consoleErrors = [];

  if (ownedServer) {
    log(`starting Vite on ${baseUrl}`);
    vite = spawn(
      process.platform === "win32" ? "pnpm" : "pnpm",
      ["exec", "vite", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
      { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" }
    );
    vite.stdout?.on("data", (data) => logLines.push(`[vite] ${String(data).trimEnd()}`));
    vite.stderr?.on("data", (data) => logLines.push(`[vite:err] ${String(data).trimEnd()}`));
    await waitForServer(baseUrl);
  }

  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error") consoleErrors.push(text);
    if (text.includes("hot updated")) log(`vite: ${text}`);
  });

  const canvas = page.getByTestId("simulation-canvas");
  const read = () => page.evaluate(diagExpression);
  const waitFor = (predicate, timeout, message, arg = null) => page.waitForFunction(predicate, arg, { timeout }).catch(() => {
    throw new Error(message);
  });
  const shot = async (name) => {
    const file = path.join(evidenceDir, name);
    await canvas.screenshot({ path: file, timeout: 90_000 });
    screenshots.push(file);
    const image = readPng(file);
    const stats = imageStats(image);
    log(`${name}: ${image.width}x${image.height} non-black ${(stats.nonBlack * 100).toFixed(2)}% mean ${stats.mean.toFixed(2)}`);
    return image;
  };

  try {
    await page.goto(`${baseUrl}/?particles=16384`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await waitFor(() => Boolean(window.__lifesimDiagnostics), 90_000, "diagnostics hook never appeared");
    await page.getByTestId("preset-select").selectOption({ label: "Ice Flower" });
    await waitFor(() => (window.__lifesimDiagnostics?.().renderer?.timestep ?? 0) > 20, 120_000, "initial simulation did not advance");
    const initial = await read();
    check(initial.renderer === "webgpu-live-3d", `renderer is ${initial.renderer}`);
    check(initial.selectedSettingsId === "file-ice-flower-json", `unexpected preset ${initial.selectedSettingsId}`);
    log(`initial ${JSON.stringify(initial)}`);

    const initialCanvas = await shot("01-initial.png");
    const initialStats = imageStats(initialCanvas);
    check(initialStats.nonBlack > 0.005, `canvas is blank initially (non-black ${(initialStats.nonBlack * 100).toFixed(2)}%)`);
    const initialFrame2 = await shot("02-initial-advanced.png");
    check(changedFraction(initialCanvas, initialFrame2) > 0.001, "initial frames are identical; simulation is not animating");

    // 1. Normal Fast Refresh: edit a comment. State/refs must be preserved and rendering continue.
    const beforeComment = await read();
    fs.writeFileSync(appPath, originals.get(appPath) + `\n// hmr-comment-probe ${Date.now()}\n`);
    await waitFor(
      (threshold) => (window.__lifesimDiagnostics?.().renderer?.timestep ?? 0) > threshold,
      90_000,
      "simulation did not advance after comment HMR",
      beforeComment.timestep + 10
    );
    const afterComment = await read();
    check(afterComment.appMounts === beforeComment.appMounts, `comment HMR remounted App (${beforeComment.appMounts} -> ${afterComment.appMounts})`);
    check(afterComment.selectedSettingsId === initial.selectedSettingsId, "comment HMR lost the selected preset");
    const commentCanvas = await shot("03-fast-refresh-preserved.png");
    check(imageStats(commentCanvas).nonBlack > 0.005, "canvas went blank after comment HMR");

    // 2. Hook-order Fast Refresh: forces React to remount App, which is where state and GPU
    //    resources used to be lost.
    const beforeRemount = await read();
    const appSource = originals.get(appPath);
    const appMarker = "export function App() {";
    const appMarkerIndex = appSource.indexOf(appMarker);
    check(appMarkerIndex >= 0, "App component marker not found");
    const appMarkerNewline = appSource.indexOf("\n", appMarkerIndex);
    fs.writeFileSync(
      appPath,
      appSource.slice(0, appMarkerNewline + 1) + "  const __hmrProbe = useState(0);\n" + appSource.slice(appMarkerNewline + 1)
    );
    await waitFor(
      (threshold) => (window.__lifesimDiagnostics?.().appMounts ?? 1) > threshold,
      90_000,
      "Fast Refresh remount did not happen",
      beforeRemount.appMounts
    );
    await waitFor(() => (window.__lifesimDiagnostics?.().renderer?.timestep ?? 0) > 10, 120_000, "simulation did not resume after remount");
    const afterRemount = await read();
    log(`after remount ${JSON.stringify(afterRemount)}`);
    check(afterRemount.appMounts > beforeRemount.appMounts, "App did not remount");
    check(afterRemount.selectedSettingsId === initial.selectedSettingsId, "remount lost the selected preset");
    check(afterRemount.playing === beforeRemount.playing, "remount lost the play/pause state");
    check(afterRemount.particles === beforeRemount.particles, "remount lost the particle count");
    check(!afterRemount.errorBox, `remount shows an error: ${afterRemount.errorBox}`);
    const remountCanvas = await shot("04-fast-refresh-remount.png");
    check(imageStats(remountCanvas).nonBlack > 0.005, "canvas is blank after Fast Refresh remount");

    // 3. Renderer edit: the Vite plugin forces a full reload. The session snapshot must restore
    //    settings before the first frame and rendering must resume.
    const beforeReload = await read();
    const navigation = page.waitForEvent("framenavigated", { timeout: 90_000 });
    fs.writeFileSync(rendererPath, originals.get(rendererPath) + `\n// hmr-full-reload-probe ${Date.now()}\n`);
    await navigation;
    await waitFor(() => Boolean(window.__lifesimDiagnostics), 90_000, "diagnostics hook missing after full reload");
    await waitFor(() => (window.__lifesimDiagnostics?.().renderer?.timestep ?? 0) > 20, 120_000, "simulation did not resume after full reload");
    const afterReload = await read();
    log(`after full reload ${JSON.stringify(afterReload)}`);
    check(afterReload.selectedSettingsId === initial.selectedSettingsId, "full reload lost the selected preset");
    check(afterReload.playing === beforeReload.playing, "full reload lost the play/pause state");
    check(afterReload.particles === beforeReload.particles, "full reload lost the particle count");
    check(!afterReload.errorBox, `full reload shows an error: ${afterReload.errorBox}`);
    const reloadCanvas = await shot("05-full-reload.png");
    check(imageStats(reloadCanvas).nonBlack > 0.005, "canvas is blank after full reload");

    // 4. Device loss: the renderer must rebuild the device, not keep submitting to a dead one.
    const beforeLoss = await read();
    await page.evaluate(() => window.__lifesimSimulateDeviceLoss?.());
    await waitFor(
      (threshold) => (window.__lifesimDiagnostics?.().renderer?.deviceLossRecoveries ?? 0) > threshold,
      120_000,
      "device loss was not recovered",
      beforeLoss.lossRecoveries
    );
    await waitFor(() => (window.__lifesimDiagnostics?.().renderer?.timestep ?? 0) > 10, 120_000, "simulation did not resume after device loss");
    const afterLoss = await read();
    log(`after device loss ${JSON.stringify(afterLoss)}`);
    check(afterLoss.deviceGeneration > beforeLoss.deviceGeneration, "device generation did not change after loss");
    check(afterLoss.lossRecoveries > beforeLoss.lossRecoveries, "loss recovery counter did not increase");
    check(!afterLoss.errorBox, `device recovery left an error box: ${afterLoss.errorBox}`);
    const lossCanvas = await shot("06-device-loss-recovered.png");
    check(imageStats(lossCanvas).nonBlack > 0.005, "canvas is blank after device-loss recovery");

    // 5. Manual browser reload; pagehide should persist session settings just like HMR.
    const beforeManualReload = await read();
    await page.reload({ waitUntil: "load", timeout: 90_000 });
    await waitFor(() => Boolean(window.__lifesimDiagnostics), 90_000, "diagnostics hook missing after manual reload");
    await waitFor(() => (window.__lifesimDiagnostics?.().renderer?.timestep ?? 0) > 10, 120_000, "simulation did not resume after manual reload");
    const afterManualReload = await read();
    log(`after manual reload ${JSON.stringify(afterManualReload)}`);
    check(afterManualReload.selectedSettingsId === beforeManualReload.selectedSettingsId, "manual reload lost the selected preset");
    check(afterManualReload.playing === beforeManualReload.playing, "manual reload lost the play/pause state");
    const manualCanvas = await shot("07-manual-reload.png");
    check(imageStats(manualCanvas).nonBlack > 0.005, "canvas is blank after manual reload");

    check(pageErrors.length === 0, `page errors: ${pageErrors.join(" | ")}`);
    log("PASS");
    return {
      status: "pass",
      screenshots,
      checks: {
        initial,
        afterComment,
        afterRemount,
        afterReload,
        afterLoss,
        afterManualReload
      },
      pageErrors,
      consoleErrors
    };
  } finally {
    restoreSources();
    if (browser) await browser.close().catch(() => {});
    browser = undefined;
    stopServer();
    fs.writeFileSync(path.join(evidenceDir, "run.log"), logLines.join("\n") + "\n");
  }
}

run()
  .then((result) => {
    fs.writeFileSync(path.join(evidenceDir, "result.json"), JSON.stringify(result, null, 2));
    console.log(`[hmr-check] evidence: ${evidenceDir}`);
  })
  .catch((error) => {
    console.error(`[hmr-check] FAIL: ${error.stack || error}`);
    fs.writeFileSync(path.join(evidenceDir, "run.log"), logLines.join("\n") + `\nFAIL: ${error.stack || error}\n`);
    process.exitCode = 1;
  });
