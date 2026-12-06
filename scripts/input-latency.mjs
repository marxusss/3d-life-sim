// input-latency.mjs — pointer tumble/zoom input-to-visible-response latency.
//
// Per event: reset the camera instantly (__lifesimSetCameraOrbit), start a page-side rAF watcher,
// stamp t0 in page time, dispatch one trusted input event (mouse drag = tumble, wheel = zoom),
// then read the first watcher detection where rendered camera diagnostics change. With traceGpu=1
// each render awaits GPU queue completion before diagnostics update, so detection granularity is
// ~1 frame and the measurement approximates input -> frame present. Runs paused (render loop
// active, simulation idle) to isolate the render path. Cells run forward then reversed; median/p95.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? `results/input-latency-${Date.now()}.json`);
const port = Number(process.env.LIFESIM_LATENCY_PORT ?? 4347);
const url = "http://127.0.0.1:" + port;
const eventCount = 15;
const settleMs = 150;
const detectWaitMs = 400;

const densities = [
  { name: "sparse", particles: 65536, volume: 64 },
  { name: "dense", particles: 524288, volume: 128 }
];
const resolutions = [720, 1080];
const cells = [];
for (const density of densities) for (const resolution of resolutions) cells.push({ density: density.name, particles: density.particles, volume: density.volume, resolution });

const stats = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const q = p => { const idx = (sorted.length - 1) * p; const lo = Math.floor(idx), hi = Math.ceil(idx); return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo); };
  return { median: q(0.5), p95: q(0.95), min: sorted[0], max: sorted[sorted.length - 1], n: sorted.length };
};

const report = {
  schema: 1, kind: "input-to-visible-latency",
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  host: process.env.COMPUTERNAME, started: new Date().toISOString(), port,
  gpu: (() => { try { return execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } })(),
  eventCount, cells, rows: [], summary: null, error: null
};
await mkdir(dirname(output), { recursive: true });
const save = () => writeFile(output, JSON.stringify(report, null, 2));

const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "inherit" });
const pause = ms => new Promise(r => setTimeout(r, ms));
let browser;
try {
  for (let i = 0; ; i++) {
    if (server.exitCode !== null) throw new Error("Preview server exited");
    try { if ((await fetch(url)).ok) break; } catch {}
    if (i >= 100) throw new Error("Preview server unavailable");
    await pause(250);
  }
  browser = await chromium.launch({ channel: process.env.LIFESIM_BROWSER ?? "msedge", headless: true, args: ["--enable-gpu", "--enable-unsafe-webgpu", "--disable-software-rasterizer"] });
  report.browser = browser.version();

  const startWatcher = page => page.evaluate(() => {
    if (window.__latWatcher) return;
    const state = { t0: null, prev: null, detections: [] };
    window.__latWatcher = state;
    const loop = () => {
      if (window.__latWatcher !== state) return;
      const camera = window.__lifesimDiagnostics()?.renderer?.camera;
      if (camera && state.t0 !== null) {
        const prev = state.prev;
        if (!prev || camera.yaw !== prev.yaw || camera.pitch !== prev.pitch || Math.abs(camera.distance - prev.distance) > 1e-6 || camera.panX !== prev.panX || camera.panY !== prev.panY) {
          state.detections.push(performance.now() - state.t0);
        }
      }
      state.prev = camera;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  const readDetections = async page => page.evaluate(() => {
    const state = window.__latWatcher;
    window.__latWatcher = null;
    return state ? state.detections : [];
  });

  const runRound = async (name, orderedCells) => {
    let page = null;
    let openDensity = null;
    try {
      for (const cell of orderedCells) {
        if (openDensity !== cell.density) {
          if (page) await page.close().catch(() => {});
          page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
          page.on("pageerror", e => { console.error("PAGE_ERROR", String(e)); report.error ??= String(e); });
          await page.goto(`${url}/?skipAppCompute=1&profileGpu=1&traceGpu=1&particles=${cell.particles}&volume=${cell.volume}`);
          await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.renderer === "webgpu-live-3d" || window.__lifesimDiagnostics()?.rendererStartupError, null, { timeout: 180000 });
          const startupError = await page.evaluate(() => window.__lifesimDiagnostics()?.rendererStartupError);
          if (startupError) throw new Error("Renderer startup failed: " + startupError);
          await page.evaluate(() => window.__lifesimSetPlaying(false));
          await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);
          openDensity = cell.density;
        }
        await page.evaluate(r => window.__lifesimSetRenderControl({ rayResolution: r }), cell.resolution);
        await page.waitForFunction(r => window.__lifesimDiagnostics()?.renderer?.renderResolution?.[1] === r, cell.resolution, { timeout: 15000 });
        // Frame period context for this cell.
        const framePeriod = await page.evaluate(async () => {
          const stamps = [];
          const start = performance.now();
          while (stamps.length < 12 && performance.now() - start < 5000) {
            await new Promise(requestAnimationFrame);
            stamps.push(performance.now());
          }
          const deltas = [];
          for (let i = 1; i < stamps.length; i++) deltas.push(stamps[i] - stamps[i - 1]);
          deltas.sort((a, b) => a - b);
          return { medianMs: deltas[Math.floor(deltas.length / 2)], n: deltas.length };
        });
        const latencies = { tumble: [], zoom: [] };
        const misses = { tumble: 0, zoom: 0 };
        const center = { x: 960, y: 540 };
        for (let i = 0; i < eventCount; i++) {
          for (const input of ["tumble", "zoom"]) {
            await page.evaluate(() => window.__lifesimSetCameraOrbit({ yaw: 0.42, pitch: -0.32, distance: 3.15 }));
            await pause(settleMs);
            await startWatcher(page);
            await page.mouse.move(center.x, center.y);
            await page.evaluate(() => { window.__latWatcher.t0 = performance.now(); });
            if (input === "tumble") {
              await page.mouse.down();
              await page.mouse.move(center.x + (i % 2 === 0 ? 40 : -40), center.y, { steps: 4 });
              await page.mouse.up();
            } else {
              await page.mouse.wheel(0, -240);
            }
            await pause(detectWaitMs);
            const detections = await readDetections(page);
            if (detections.length === 0) misses[input]++;
            else latencies[input].push(detections[0]);
          }
        }
        const row = {
          round: name, ...cell, framePeriodMs: framePeriod,
          tumbleMs: latencies.tumble.length ? stats(latencies.tumble) : null,
          zoomMs: latencies.zoom.length ? stats(latencies.zoom) : null,
          tumbleMisses: misses.tumble, zoomMisses: misses.zoom
        };
        report.rows.push(row);
        await save();
        console.log("LATENCY " + JSON.stringify({ round: name, density: cell.density, resolution: cell.resolution, frameMedian: framePeriod.medianMs, tumble: row.tumbleMs, zoom: row.zoomMs, misses }));
      }
    } finally {
      if (page) await page.close().catch(() => {});
    }
  };

  await runRound("forward", cells);
  await runRound("reversed", [...cells].reverse());

  const keyOf = r => `${r.density}|${r.resolution}`;
  const byKey = new Map();
  for (const row of report.rows) {
    const k = keyOf(row);
    (byKey.get(k) ?? byKey.set(k, []).get(k)).push(row);
  }
  const medianOf = xs => { const sorted = [...xs].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)]; };
  report.summary = [...byKey.entries()].map(([key, rows]) => {
    const tumble = rows.flatMap(r => r.tumbleMs ? [r.tumbleMs.median] : []);
    const zoom = rows.flatMap(r => r.zoomMs ? [r.zoomMs.median] : []);
    return { cell: key, tumbleMedianAcrossRounds: tumble.length ? medianOf(tumble) : null, zoomMedianAcrossRounds: zoom.length ? medianOf(zoom) : null };
  });
  await save();
  console.log("LATENCY_DONE " + output);
} catch (error) {
  report.error = String(error);
  await save();
  console.error("ERROR", String(error));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
  server.kill();
}
