// sustained-run.mjs — five-minute sustained interactive run: resource growth or stability.
//
// Runs the dense workload (524,288 particles, 1080p) playing continuously for 300 s, sampling a
// 1-second window every 5 s: sim steps/s, render frame rate, JS heap used/total. Reports series,
// least-squares heap growth slope, steps/s and fps spread, and a stability verdict. No GPU profiling
// flags are enabled so the measurement does not serialize frames on queue completion.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? `results/sustained-run-${Date.now()}.json`);
const port = Number(process.env.LIFESIM_SUSTAINED_PORT ?? 4349);
const url = "http://127.0.0.1:" + port;
const durationMs = Number(process.env.LIFESIM_DURATION_MS ?? 300_000);
const sampleEveryMs = 5_000;
const windowMs = 1_000;
// Sustained workload is configurable for stress runs (defaults keep the 5-minute dense baseline).
const density = {
  name: process.env.LIFESIM_DENSITY_NAME ?? "dense",
  particles: Number(process.env.LIFESIM_PARTICLES ?? 524288),
  volume: Number(process.env.LIFESIM_VOLUME ?? 128)
};
const rayRes = Number(process.env.LIFESIM_RAY_RES ?? 1080);

const report = {
  schema: 1, kind: "sustained-run",
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  host: process.env.COMPUTERNAME, started: new Date().toISOString(), port,
  gpu: (() => { try { return execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } })(),
  density, durationMs, sampleEveryMs, windowMs,
  samples: [], verdict: null, error: null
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
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on("pageerror", e => { console.error("PAGE_ERROR", String(e)); report.error ??= String(e); });
  await page.goto(`${url}/?skipAppCompute=1&particles=${density.particles}&volume=${density.volume}`);
  await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.renderer === "webgpu-live-3d" || window.__lifesimDiagnostics()?.rendererStartupError, null, { timeout: 180000 });
  const startupError = await page.evaluate(() => window.__lifesimDiagnostics()?.rendererStartupError);
  if (startupError) throw new Error("Renderer startup failed: " + startupError);
  await page.evaluate(r => window.__lifesimSetRenderControl({ rayResolution: r }), rayRes);
  await page.waitForFunction(r => window.__lifesimDiagnostics()?.renderer?.renderResolution?.[1] === r, rayRes, { timeout: 15000 });
  await page.evaluate(() => window.__lifesimSetPlaying(true));
  await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === true);

  const start = Date.now();
  let elapsed = 0;
  while (elapsed < durationMs) {
    await pause(windowMs);
    const sample = await page.evaluate(async windowMs => {
      const read = () => window.__lifesimDiagnostics();
      const first = read().renderer;
      const t0 = performance.now();
      let last = first;
      let frames = 0;
      while (performance.now() - t0 < windowMs) {
        await new Promise(requestAnimationFrame);
        const d = read().renderer;
        if (d && d !== last) { last = d; frames++; }
      }
      const end = read().renderer;
      const elapsedMs = performance.now() - t0;
      return {
        elapsedMs,
        steps: (end?.timestep ?? 0) - (first?.timestep ?? 0),
        frames,
        stepsPerSecond: ((end?.timestep ?? 0) - (first?.timestep ?? 0)) * 1000 / elapsedMs,
        fps: frames * 1000 / elapsedMs,
        usedJSHeapSize: performance.memory?.usedJSHeapSize ?? null,
        totalJSHeapSize: performance.memory?.totalJSHeapSize ?? null,
        playing: read().playing
      };
    }, windowMs);
    const row = { tMs: elapsed, ...sample };
    report.samples.push(row);
    await save();
    console.log("SUSTAINED " + JSON.stringify({ tMs: row.tMs, stepsPerSecond: row.stepsPerSecond, fps: row.fps, heapMB: row.usedJSHeapSize ? +(row.usedJSHeapSize / 1e6).toFixed(1) : null }));
    if (!sample.playing) { report.error ??= "Playback stopped during sustained run at t=" + elapsed; break; }
    elapsed += sample.elapsedMs + (sampleEveryMs - windowMs > 0 ? sampleEveryMs - windowMs : 0);
    const drift = elapsed - (Date.now() - start);
    if (drift > 0) await pause(Math.min(drift, 2000));
  }

  const samples = report.samples;
  const stepsPerSecond = samples.map(s => s.stepsPerSecond).filter(Number.isFinite);
  const fps = samples.map(s => s.fps).filter(Number.isFinite);
  const heap = samples.map((s, i) => ({ t: s.tMs, h: s.usedJSHeapSize })).filter(s => s.h !== null);
  // Least-squares slope of heap over time (MB/s).
  const n = heap.length;
  const meanT = heap.reduce((a, s) => a + s.t, 0) / n;
  const meanH = heap.reduce((a, s) => a + s.h, 0) / n;
  const denom = heap.reduce((a, s) => a + (s.t - meanT) ** 2, 0);
  const slopeMBs = denom > 0 ? heap.reduce((a, s) => a + (s.t - meanT) * (s.h - meanH), 0) / denom / 1e6 : null;
  const median = xs => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const medSteps = median(stepsPerSecond);
  const medFps = median(fps);
  report.verdict = {
    samples: samples.length,
    stepsPerSecond: { median: medSteps, min: Math.min(...stepsPerSecond), max: Math.max(...stepsPerSecond) },
    fps: { median: medFps, min: Math.min(...fps), max: Math.max(...fps) },
    heapUsedMB: { first: heap[0]?.h / 1e6, last: heap[heap.length - 1]?.h / 1e6, min: Math.min(...heap.map(s => s.h)) / 1e6, max: Math.max(...heap.map(s => s.h)) / 1e6 },
    heapSlopeMBPerS: slopeMBs,
    stable: Math.abs(slopeMBs ?? 0) < 1 && medSteps > 0 && Math.min(...stepsPerSecond) > medSteps * 0.7 && Math.max(...stepsPerSecond) < medSteps * 1.3
  };
  await save();
  console.log("SUSTAINED_VERDICT " + JSON.stringify(report.verdict));
} catch (error) {
  report.error = String(error);
  await save();
  console.error("ERROR", String(error));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
  server.kill();
}
