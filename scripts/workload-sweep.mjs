// workload-sweep.mjs — representative performance workload sweep for round 2.
//
// Axes: dense/sparse particle budgets, camera zoom levels, internal resolutions, paused vs
// interactive rendering. The full matrix runs twice: forward, then reversed, so order drift is
// measured instead of assumed. Reports per-workload median/p95 GPU queue wait, CPU frame time,
// frame time, steps/s (interactive), JS-heap memory, and per-density initialization time.
//
// After the sweep, a paired scanline A/B section re-measures the parity-proven optimization
// candidate (opt-in flag; app defaults are not changed).
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? `results/workload-sweep-${Date.now()}.json`);
const port = Number(process.env.LIFESIM_SWEEP_PORT ?? 4346);
const url = "http://127.0.0.1:" + port;
const sampleFrames = 24;
const warmupFrames = 5;

const densities = [
  { name: "sparse", particles: 65536, volume: 64 },
  { name: "dense", particles: 524288, volume: 128 }
];
const zooms = [
  { name: "close", distance: 1.5 },
  { name: "default", distance: 3.15 },
  { name: "far", distance: 8 }
];
const resolutions = [720, 1080];
const modes = ["paused", "interactive"];

const matrix = [];
for (const density of densities)
  for (const zoom of zooms)
    for (const resolution of resolutions)
      for (const mode of modes)
        matrix.push({ density: density.name, particles: density.particles, volume: density.volume, zoom: zoom.name, cameraDistance: zoom.distance, resolution, mode });

const report = {
  schema: 2,
  kind: "workload-sweep",
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  host: process.env.COMPUTERNAME,
  started: new Date().toISOString(),
  port,
  gpu: (() => { try { return execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } })(),
  sampleFrames,
  warmupFrames,
  matrix,
  rounds: [],
  initialization: [],
  scanlineAb: [],
  summary: null,
  error: null
};
await mkdir(dirname(output), { recursive: true });
const save = () => writeFile(output, JSON.stringify(report, null, 2));

const keyOf = r => `${r.density}|${r.zoom}|${r.resolution}|${r.mode}`;
const stats = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const q = p => {
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  };
  return { median: q(0.5), p95: q(0.95), min: sorted[0], max: sorted[sorted.length - 1], n: sorted.length };
};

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

  const openDensityPage = async density => {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.on("pageerror", e => { console.error("PAGE_ERROR", String(e)); report.error ??= String(e); });
    const t0 = Date.now();
    await page.goto(`${url}/?skipAppCompute=1&profileGpu=1&traceGpu=1&particles=${density.particles}&volume=${density.volume}`);
    await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.renderer === "webgpu-live-3d" || window.__lifesimDiagnostics()?.rendererStartupError, null, { timeout: 180000 });
    const startupError = await page.evaluate(() => window.__lifesimDiagnostics()?.rendererStartupError);
    if (startupError) throw new Error("Renderer startup failed: " + startupError);
    const init = { density: density.name, particles: density.particles, volume: density.volume, wallMsFromGoto: Date.now() - t0 };
    report.initialization.push(init);
    await save();
    console.log("INIT " + JSON.stringify(init));
    return page;
  };

  const applyWorkload = async (page, workload) => {
    await page.evaluate(w => {
      window.__lifesimSetRenderControl({ rayResolution: w.resolution, cameraDistance: w.cameraDistance, particleVelocityStretch: false, particleStretch: 0 });
    }, workload);
    await page.waitForFunction(w => {
      const d = window.__lifesimDiagnostics();
      return d.controls?.rayResolution === w.resolution && Math.abs((d.renderer?.camera?.distance ?? 0) - w.cameraDistance) < 0.01;
    }, workload, { timeout: 20000 });
  };

  const sampleWorkload = async (page, workload) => {
    if (workload.mode === "paused") {
      await page.evaluate(() => window.__lifesimSetPlaying(false));
      await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);
    } else {
      await page.evaluate(() => window.__lifesimSetPlaying(true));
      await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === true);
      await pause(600);
    }
    const sample = await page.evaluate(async ({ sampleFrames, warmupFrames, interactive }) => {
      const read = () => window.__lifesimDiagnostics();
      let last = read().renderer;
      const frames = [];
      let warm = 0;
      const start = performance.now();
      const timestepStart = read().renderer?.timestep ?? 0;
      while (frames.length < sampleFrames && performance.now() - start < 60000) {
        await new Promise(requestAnimationFrame);
        const d = read().renderer;
        if (!d || d === last) continue;
        last = d;
        if (++warm <= warmupFrames) continue;
        frames.push({ frameMs: d.frameTimeMs, cpuFrameMs: d.cpuFrameTimeMs, queueWaitMs: d.timings?.gpuQueueWaitMs ?? NaN, renderResolution: d.renderResolution });
      }
      const elapsedMs = performance.now() - start;
      const timestepEnd = read().renderer?.timestep ?? 0;
      const memory = performance.memory ? { usedJSHeapSize: performance.memory.usedJSHeapSize, totalJSHeapSize: performance.memory.totalJSHeapSize } : null;
      return { frames, elapsedMs, stepsDelta: timestepEnd - timestepStart, memory };
    }, { sampleFrames, warmupFrames, interactive: workload.mode === "interactive" });
    if (sample.frames.length !== sampleFrames || sample.frames.some(f => !Number.isFinite(f.queueWaitMs) || f.queueWaitMs < 0)) {
      throw new Error(`Invalid sample for ${workload.density}/${workload.zoom}/${workload.resolution}/${workload.mode}: ` + JSON.stringify({ n: sample.frames.length }));
    }
    const queueWait = stats(sample.frames.map(f => f.queueWaitMs));
    const cpuFrame = stats(sample.frames.map(f => f.cpuFrameMs));
    const frame = stats(sample.frames.map(f => f.frameMs));
    const stepsPerSecond = workload.mode === "interactive" ? sample.stepsDelta * 1000 / sample.elapsedMs : null;
    return {
      queueWaitMs: queueWait, cpuFrameMs: cpuFrame, frameMs: frame, stepsPerSecond,
      stepsDelta: sample.stepsDelta, elapsedMs: sample.elapsedMs,
      renderResolution: sample.frames[0].renderResolution, memory: sample.memory
    };
  };

  const runRound = async (name, workloads) => {
    const round = { name, rows: [] };
    report.rounds.push(round);
    let page = null;
    let openDensity = null;
    try {
      for (const workload of workloads) {
        let measurement = null;
        for (let attempt = 0; attempt < 2 && measurement === null; attempt++) {
          try {
            if (openDensity !== workload.density) {
              if (page) await page.close().catch(() => {});
              page = await openDensityPage(densities.find(d => d.name === workload.density));
              openDensity = workload.density;
            }
            await applyWorkload(page, workload);
            measurement = await sampleWorkload(page, workload);
          } catch (error) {
            // A crashed or closed page invalidates the sample: reopen the density page and retry once.
            console.error("WORKLOAD_RETRY " + JSON.stringify({ round: name, workload: keyOf(workload), attempt, error: String(error).slice(0, 200) }));
            if (page) await page.close().catch(() => {});
            page = null;
            openDensity = null;
          }
        }
        if (measurement === null) throw new Error("Workload failed after retry: " + keyOf(workload));
        const row = { ...workload, ...measurement };
        round.rows.push(row);
        await save();
        console.log("ROW " + JSON.stringify({ round: name, density: workload.density, zoom: workload.zoom, resolution: workload.resolution, mode: workload.mode, queueWaitMedian: row.queueWaitMs.median, cpuMedian: row.cpuFrameMs.median, stepsPerSecond: row.stepsPerSecond }));
      }
    } finally {
      if (page) await page.close();
    }
  };

  // Paired forward + reversed rounds over the full matrix.
  await runRound("forward", matrix);
  await runRound("reversed", [...matrix].reverse());

  // Scanline A/B: paired measurement of the parity-proven candidate at default zoom/resolution.
  for (const density of densities) {
    const page = await openDensityPage(density);
    try {
      for (const mode of modes) {
        for (const scanline of [false, true, false, true]) {
          try {
            await applyWorkload(page, { density: density.name, zoom: "default", cameraDistance: 3.15, resolution: 1080, mode });
            await page.evaluate(on => window.__lifesimSetSplatScanline(on), scanline);
            const measurement = await sampleWorkload(page, { density: density.name, zoom: "default", cameraDistance: 3.15, resolution: 1080, mode });
            report.scanlineAb.push({ density: density.name, mode, scanline, ...measurement });
            await save();
            console.log("SCANLINE_AB " + JSON.stringify({ density: density.name, mode, scanline, queueWaitMedian: measurement.queueWaitMs.median, cpuMedian: measurement.cpuFrameMs.median, stepsPerSecond: measurement.stepsPerSecond }));
          } catch (error) {
            console.error("SCANLINE_AB_ERROR " + JSON.stringify({ density: density.name, mode, scanline, error: String(error).slice(0, 200) }));
            report.scanlineAb.push({ density: density.name, mode, scanline, error: String(error) });
            await save();
          }
        }
      }
    } finally {
      await page.close();
    }
  }

  const forward = report.rounds[0].rows, reversed = report.rounds[1].rows;
  const revMap = new Map(reversed.map(r => [keyOf(r), r]));
  const orderDrift = forward.map(r => {
    const other = revMap.get(keyOf(r));
    return { workload: keyOf(r), forwardQueueMedian: r.queueWaitMs.median, reversedQueueMedian: other?.queueWaitMs.median ?? null, queueMedianDelta: other ? other.queueWaitMs.median - r.queueWaitMs.median : null };
  });
  report.summary = {
    orderDrift,
    initialization: report.initialization
  };
  await save();
  console.log("SWEEP_DONE " + output);
} catch (error) {
  report.error = String(error);
  await save();
  console.error("SWEEP_ERROR", String(error));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
  server.kill();
}
