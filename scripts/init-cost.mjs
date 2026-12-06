// init-cost.mjs — initialization phases, adapter limits, memory, GPU pass breakdown, and the
// observed interactive steps/s explanation.
//
// Initialization: wall time from goto to first rendered-frame diagnostics (includes app boot, module
// load, adapter/device request, buffer allocation and pipeline compilation); the first frame's
// ensureMs isolates renderer init; navigation timing entries split document load.
// Adapter limits and requestAdapter/requestDevice costs are measured with a separate probe evaluate
// (additive cost, noted).
// Memory: performance.measureUserAgentSpecificMemory() when crossOriginIsolated allows it, else
// performance.memory (JS heap only; GPU/VRAM memory is not observable from the page).
// GPU pass timings: sample paused and interactive frames with traceGpu=1 and report medians of the
// renderer's timestamp-pass breakdown (sim: clearBrush/deposit/particleUpdate/fieldUpdate;
// render: density/accumulation/support passes) plus queue wait.
// Steps/s: per-frame timestep deltas and intervals during interactive play explain the rate
// (steps/s = frame rate x steps per frame at simulationSpeed).
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? `results/init-cost-${Date.now()}.json`);
const port = Number(process.env.LIFESIM_INIT_PORT ?? 4348);
const url = "http://127.0.0.1:" + port;
const densities = [
  { name: "sparse", particles: 65536, volume: 64 },
  { name: "dense", particles: 524288, volume: 128 }
];

const stats = values => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const q = p => { const idx = (sorted.length - 1) * p; const lo = Math.floor(idx), hi = Math.ceil(idx); return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo); };
  return { median: q(0.5), p95: q(0.95), min: sorted[0], max: sorted[sorted.length - 1], n: sorted.length };
};

const report = {
  schema: 1, kind: "init-and-steady-cost",
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  host: process.env.COMPUTERNAME, started: new Date().toISOString(), port,
  gpu: (() => { try { return execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } })(),
  runs: [], error: null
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

  for (const density of densities) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.on("pageerror", e => { console.error("PAGE_ERROR", String(e)); report.error ??= String(e); });
    const run = { density: density.name, particles: density.particles, volume: density.volume };
    const t0 = Date.now();
    await page.goto(`${url}/?skipAppCompute=1&profileGpu=1&traceGpu=1&particles=${density.particles}&volume=${density.volume}`);
    await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.renderer === "webgpu-live-3d" || window.__lifesimDiagnostics()?.rendererStartupError, null, { timeout: 180000 });
    run.wallMsGotoToFirstRenderedFrame = Date.now() - t0;
    run.navigation = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      return nav ? { domContentLoadedMs: nav.domContentLoadedEventEnd, responseEndMs: nav.responseEnd, durationMs: nav.duration } : null;
    });
    const first = await page.evaluate(() => {
      const d = window.__lifesimDiagnostics();
      return { startupError: d.rendererStartupError, ensureMs: d.renderer?.timings?.ensureMs, renderFrame: d.renderer?.renderFrame, pageLoadMs: performance.now() };
    });
    run.firstFrame = first;
    run.adapterProbe = await page.evaluate(async () => {
      const tAdapter = performance.now();
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
      const tAdapterMs = performance.now() - tAdapter;
      if (!adapter) return { error: "no adapter" };
      const tDevice = performance.now();
      const device = await adapter.requestDevice();
      const tDeviceMs = performance.now() - tDevice;
      device.destroy();
      const info = adapter.info;
      const l = adapter.limits;
      return {
        tAdapterMs, tDeviceMs,
        description: info.description, vendor: info.vendor, architecture: info.architecture, device: info.device, fallback: info.isFallbackAdapter,
        limits: {
          maxTextureDimension2D: l.maxTextureDimension2D, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize,
          maxComputeWorkgroupStorageSize: l.maxComputeWorkgroupStorageSize, maxComputeInvocationsPerWorkgroup: l.maxComputeInvocationsPerWorkgroup,
          maxComputeWorkgroupsPerDimension: l.maxComputeWorkgroupsPerDimension, maxBufferSize: l.maxBufferSize,
          timestampQuery: !!l.timestampQuery, subgroupSize: null
        },
        features: [...adapter.features]
      };
    });
    run.memory = await page.evaluate(async () => {
      const base = { crossOriginIsolated: window.crossOriginIsolated === true, performanceMemory: performance.memory ? { usedJSHeapSize: performance.memory.usedJSHeapSize, totalJSHeapSize: performance.memory.totalJSHeapSize, jsHeapSizeLimit: performance.memory.jsHeapSizeLimit } : null };
      if (typeof navigator.measureUserAgentSpecificMemory === "function") {
        try {
          const m = await navigator.measureUserAgentSpecificMemory();
          base.userAgentSpecific = { bytes: m.bytes, breakdownTop: m.breakdown.slice(0, 5).map(b => ({ type: b.types?.[0] ?? b.type, bytes: b.bytes })) };
        } catch (e) { base.measureError = String(e); }
      }
      return base;
    });
    await page.evaluate(() => window.__lifesimSetPlaying(false));
    await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);

    // Paused steady-state GPU pass breakdown.
    const pausedSample = await page.evaluate(async () => {
      const read = () => window.__lifesimDiagnostics();
      let last = read().renderer;
      const frames = [];
      let warm = 0;
      const start = performance.now();
      while (frames.length < 24 && performance.now() - start < 30000) {
        await new Promise(requestAnimationFrame);
        const d = read().renderer;
        if (!d || d === last) continue;
        last = d;
        if (++warm <= 5) continue;
        frames.push({ queueWaitMs: d.timings?.gpuQueueWaitMs, encodeStepMs: d.timings?.encodeStepMs, frameMs: d.frameTimeMs, cpuFrameMs: d.cpuFrameTimeMs, pass: d.timings?.gpuPassMs });
      }
      return frames;
    });
    const interactiveSample = await page.evaluate(async () => {
      window.__lifesimSetPlaying(true);
      const read = () => window.__lifesimDiagnostics();
      let last = read().renderer;
      const frames = [];
      let warm = 0;
      const start = performance.now();
      let prevTimestep = read().renderer?.timestep ?? 0;
      let prevStamp = start;
      while (frames.length < 24 && performance.now() - start < 60000) {
        await new Promise(requestAnimationFrame);
        const d = read().renderer;
        if (!d || d === last) continue;
        const now = performance.now();
        last = d;
        if (++warm <= 5) { prevTimestep = d.timestep; prevStamp = now; continue; }
        frames.push({
          timestepDelta: d.timestep - prevTimestep,
          intervalMs: now - prevStamp,
          queueWaitMs: d.timings?.gpuQueueWaitMs,
          encodeStepMs: d.timings?.encodeStepMs,
          frameMs: d.frameTimeMs,
          cpuFrameMs: d.cpuFrameTimeMs,
          pass: d.timings?.gpuPassMs
        });
        prevTimestep = d.timestep;
        prevStamp = now;
      }
      const totalSteps = frames.reduce((acc, f) => acc + f.timestepDelta, 0);
      const totalMs = frames.reduce((acc, f) => acc + f.intervalMs, 0);
      return { frames, stepsPerSecond: totalMs > 0 ? totalSteps * 1000 / totalMs : null, simulationSpeed: read().liveConfig?.simulationSpeed };
    });

    const passKeys = ["clearBrushMs", "depositMs", "particleUpdateMs", "fieldUpdateMs", "particleSupportClearMs", "particleSupportBuildMs", "particleSupportResolveMs", "densitySmallMs", "densityLargeMs", "densityCompositeMs", "accumulationSplatMs", "accumulationCompositeMs", "volumeDensityClearMs", "volumeDensityDepositMs"];
    const summarizePasses = frames => {
      const withPass = frames.filter(f => f.pass);
      const out = {};
      for (const key of passKeys) out[key] = stats(withPass.map(f => f.pass?.[key]).filter(v => v !== undefined && v !== null));
      out.any = withPass.length;
      return out;
    };
    run.paused = {
      frames: pausedSample.length,
      queueWaitMs: stats(pausedSample.map(f => f.queueWaitMs)),
      frameMs: stats(pausedSample.map(f => f.frameMs)),
      cpuFrameMs: stats(pausedSample.map(f => f.cpuFrameMs)),
      gpuPassMs: summarizePasses(pausedSample)
    };
    run.interactive = {
      frames: interactiveSample.frames.length,
      stepsPerSecond: interactiveSample.stepsPerSecond,
      simulationSpeed: interactiveSample.simulationSpeed,
      timestepDeltas: stats(interactiveSample.frames.map(f => f.timestepDelta)),
      frameIntervalsMs: stats(interactiveSample.frames.map(f => f.intervalMs)),
      queueWaitMs: stats(interactiveSample.frames.map(f => f.queueWaitMs)),
      encodeStepMs: stats(interactiveSample.frames.map(f => f.encodeStepMs)),
      frameMs: stats(interactiveSample.frames.map(f => f.frameMs)),
      cpuFrameMs: stats(interactiveSample.frames.map(f => f.cpuFrameMs)),
      gpuPassMs: summarizePasses(interactiveSample.frames)
    };
    run.memoryAfterSampling = await page.evaluate(() => performance.memory ? { usedJSHeapSize: performance.memory.usedJSHeapSize, totalJSHeapSize: performance.memory.totalJSHeapSize } : null);
    report.runs.push(run);
    await save();
    console.log("INIT_COST " + JSON.stringify({ density: run.density, wallMs: run.wallMsGotoToFirstRenderedFrame, firstEnsureMs: run.firstFrame?.ensureMs, stepsPerSecond: run.interactive.stepsPerSecond, timestepDeltas: run.interactive.timestepDeltas, frameIntervalsMs: run.interactive.frameIntervalsMs }));
    await page.close();
  }
  console.log("INIT_COST_DONE " + output);
} catch (error) {
  report.error = String(error);
  await save();
  console.error("ERROR", String(error));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
  server.kill();
}
