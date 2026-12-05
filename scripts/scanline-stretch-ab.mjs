// scanline-stretch-ab.mjs — paired A/B of the scanline splat candidate under velocity stretch.
// The parity harness (render-parity.mjs) proves exact HDR equivalence; this script measures the
// performance effect where the candidate is designed to help: stretched splat quads, where the
// scanline span test skips the most pixels. Paired off/on/on/off order per cell cancels drift.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? `results/scanline-stretch-ab-${Date.now()}.json`);
const port = Number(process.env.LIFESIM_SWEEP_PORT ?? 4346);
const url = "http://127.0.0.1:" + port;
const sampleFrames = 24;
const stretchLevels = [0, 3, 6];
const densities = [
  { name: "sparse", particles: 65536, volume: 64 },
  { name: "dense", particles: 524288, volume: 128 }
];

const report = {
  schema: 1, kind: "scanline-stretch-ab",
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  host: process.env.COMPUTERNAME, started: new Date().toISOString(), port,
  gpu: (() => { try { return execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } })(),
  stretchLevels, rows: [], error: null
};
await mkdir(dirname(output), { recursive: true });
const save = () => writeFile(output, JSON.stringify(report, null, 2));
const stats = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const q = p => { const idx = (sorted.length - 1) * p; const lo = Math.floor(idx), hi = Math.ceil(idx); return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo); };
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
  for (const density of densities) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.on("pageerror", e => { console.error("PAGE_ERROR", String(e)); report.error ??= String(e); });
    await page.goto(`${url}/?skipAppCompute=1&profileGpu=1&traceGpu=1&particles=${density.particles}&volume=${density.volume}`);
    await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.renderer === "webgpu-live-3d" || window.__lifesimDiagnostics()?.rendererStartupError, null, { timeout: 180000 });
    const startupError = await page.evaluate(() => window.__lifesimDiagnostics()?.rendererStartupError);
    if (startupError) throw new Error("Renderer startup failed: " + startupError);
    await page.evaluate(() => window.__lifesimSetPlaying(false));
    await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);
    // Warm the process once so the first A/B cell is not biased by startup (measured in the sweep).
    await pause(3000);
    for (const stretch of stretchLevels) {
      for (const scanline of [false, true, true, false]) {
        await page.evaluate(({ stretch, scanline }) => {
          window.__lifesimSetSplatPrepass(true);
          window.__lifesimSetComputeSplat(true);
          window.__lifesimSetSplatScanline(scanline);
          window.__lifesimSetRenderControl({ rayResolution: 1080, cameraDistance: 3.15, particleVelocityStretch: stretch > 0, particleStretchMin: stretch, particleStretch: stretch, fastParticleRender: true });
        }, { stretch, scanline });
        await page.waitForFunction(({ stretch, scanline }) => {
          const d = window.__lifesimDiagnostics();
          return d.renderer?.splatPath === "compute" && d.controls?.particleVelocityStretch === (stretch > 0) && d.controls?.particleStretch === stretch;
        }, { stretch, scanline }, { timeout: 15000 });
        const sample = await page.evaluate(async sampleFrames => {
          const read = () => window.__lifesimDiagnostics();
          let last = read().renderer;
          const frames = [];
          let warm = 0;
          const start = performance.now();
          while (frames.length < sampleFrames && performance.now() - start < 60000) {
            await new Promise(requestAnimationFrame);
            const d = read().renderer;
            if (!d || d === last) continue;
            last = d;
            if (++warm <= 5) continue;
            frames.push({ frameMs: d.frameTimeMs, cpuFrameMs: d.cpuFrameTimeMs, queueWaitMs: d.timings?.gpuQueueWaitMs ?? NaN });
          }
          return frames;
        }, sampleFrames);
        if (sample.length !== sampleFrames || sample.some(f => !Number.isFinite(f.queueWaitMs) || f.queueWaitMs < 0)) throw new Error("Invalid sample");
        const row = { density: density.name, stretch, scanline, queueWaitMs: stats(sample.map(f => f.queueWaitMs)), cpuFrameMs: stats(sample.map(f => f.cpuFrameMs)), frameMs: stats(sample.map(f => f.frameMs)) };
        report.rows.push(row);
        await save();
        console.log("AB " + JSON.stringify({ density: row.density, stretch, scanline, qwMed: row.queueWaitMs.median, qwP95: row.queueWaitMs.p95, frameMed: row.frameMs.median }));
      }
    }
    await page.close();
  }
  console.log("AB_DONE " + output);
} catch (error) {
  report.error = String(error);
  await save();
  console.error("AB_ERROR", String(error));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
  server.kill();
}
