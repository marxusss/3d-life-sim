// preset-rotation.mjs — 30-minute curated preset rotation: frametime and resource growth.
//
// Rotates the four file-backed presets (Presets/*.json) through __lifesimApplyPreset on one page
// for a total of durationMs (default 30 minutes, so each preset gets durationMs/4). Each segment
// plays continuously and samples a 1-second window every 5 s: sim steps/s, render frame rate,
// JS heap used/total. Per-segment verdicts compare first- vs second-half frame rate (throttling
// or degradation across a long segment) and least-squares heap slope (leak); a cross-segment
// heap-at-switch trend shows accumulation across preset switches. No GPU profiling flags are
// enabled so the measurement does not serialize frames on queue completion.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile, readdir, readFile } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { deriveSegmentLabel, waitForParticleCountSettle } from "./preset-rotation-evidence.mjs";

const output = resolve(process.argv[2] ?? `results/preset-rotation-${Date.now()}.json`);
const port = Number(process.env.LIFESIM_ROTATION_PORT ?? 4350);
const url = "http://127.0.0.1:" + port;
const durationMs = Number(process.env.LIFESIM_ROTATION_MS ?? 1_800_000);
const sampleEveryMs = 5_000;
const windowMs = 1_000;
const presetsDir = resolve(process.argv[3] ?? "Presets");

const report = {
  schema: 1, kind: "preset-rotation",
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  host: process.env.COMPUTERNAME, started: new Date().toISOString(), port,
  gpu: (() => { try { return execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } })(),
  durationMs, sampleEveryMs, windowMs, presets: [], segments: [], verdict: null, error: null
};
await mkdir(dirname(output), { recursive: true });
const save = () => writeFile(output, JSON.stringify(report, null, 2));

const presetNames = (await readdir(presetsDir)).filter(f => f.endsWith(".json")).sort();
const presets = [];
for (const name of presetNames) presets.push({ file: name, ...(JSON.parse(await readFile(join(presetsDir, name), "utf8"))) });
report.presets = presets.map((p, i) => ({ file: p.file, name: p.name, presetId: p.presetId, segmentLabel: deriveSegmentLabel(p, i), particleCount: p.liveConfig?.particleCount ?? null }));
const segmentMs = Math.floor(durationMs / presets.length);

const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "inherit" });
const pause = ms => new Promise(r => setTimeout(r, ms));
const median = xs => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const slopeMBs = points => {
  const n = points.length;
  if (n < 2) return null;
  const meanT = points.reduce((a, p) => a + p.t, 0) / n;
  const meanH = points.reduce((a, p) => a + p.h, 0) / n;
  const denom = points.reduce((a, p) => a + (p.t - meanT) ** 2, 0);
  return denom > 0 ? points.reduce((a, p) => a + (p.t - meanT) * (p.h - meanH), 0) / denom / 1e6 : null;
};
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
  // Boot small and fast; each segment switches to the full preset budget in place.
  await page.goto(`${url}/?skipAppCompute=1&particles=65536&volume=64`);
  await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.renderer === "webgpu-live-3d" || window.__lifesimDiagnostics()?.rendererStartupError, null, { timeout: 180000 });
  const startupError = await page.evaluate(() => window.__lifesimDiagnostics()?.rendererStartupError);
  if (startupError) throw new Error("Renderer startup failed: " + startupError);

  const runStart = Date.now();
  let elapsed = 0;
  for (let index = 0; index < presets.length; ) {
    const preset = presets[index];
    const expectedParticles = preset.liveConfig?.particleCount ?? null;
    const segStart = Date.now() - runStart;
    await page.evaluate(p => window.__lifesimApplyPreset(p), preset);
    if (expectedParticles !== null) {
      await page.waitForFunction(n => window.__lifesimDiagnostics()?.liveConfig?.particleCount === n, expectedParticles, { timeout: 180_000 });
    }
    await page.evaluate(() => window.__lifesimSetPlaying(true));
    await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === true, null, { timeout: 30_000 });
    // Warmup: poll the renderer's actual particleCount until it is stable at the expected budget
    // (bounded). The old fixed 5 s pause under-sampled the particle ramp on large budgets.
    const warmupStartedAt = Date.now();
    const warmup = await waitForParticleCountSettle(
      async () => page.evaluate(() => window.__lifesimDiagnostics()?.renderer?.particleCount ?? null),
      { expected: expectedParticles, pollMs: 500, stableReads: 4, timeoutMs: 180_000, sleep: pause }
    );
    const warmupMs = Date.now() - warmupStartedAt;
    if (warmup.timedOut) console.warn(`WARMUP_TIMEOUT ${preset.file}: particleCount not stable after ${warmup.elapsedMs} ms (last=${warmup.particleCount}, expected=${expectedParticles})`);

    const segment = { index, file: preset.file, name: preset.name, presetId: preset.presetId, segmentLabel: deriveSegmentLabel(preset, index), expectedParticles, segStartMs: segStart, warmupMs, warmupTimedOut: warmup.timedOut, warmupParticleCount: warmup.particleCount, samples: [], heapAtSwitchMB: null };
    const heapAtSwitch = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
    segment.heapAtSwitchMB = heapAtSwitch !== null ? +(heapAtSwitch / 1e6).toFixed(2) : null;

    let segElapsed = 0;
    const segWallStart = Date.now();
    while (segElapsed < segmentMs) {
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
      segment.samples.push({ tMs: segElapsed, ...sample });
      segElapsed += sample.elapsedMs + Math.max(sampleEveryMs - windowMs, 0);
      // Keep sampled time aligned with wall clock so each segment really spans segmentMs.
      const drift = (Date.now() - segWallStart) - segElapsed;
      if (drift > 0) await pause(Math.min(drift, 2000));
      console.log("ROTATION " + JSON.stringify({ segment: segment.segmentLabel, preset: preset.name, tMs: Math.round(segElapsed), stepsPerSecond: +sample.stepsPerSecond.toFixed(2), fps: +sample.fps.toFixed(1), heapMB: sample.usedJSHeapSize ? +(sample.usedJSHeapSize / 1e6).toFixed(1) : null }));
      if (!sample.playing) { report.error ??= `Playback stopped during ${preset.name} at t=${Math.round(segElapsed)}`; break; }
    }

    const steps = segment.samples.map(s => s.stepsPerSecond).filter(Number.isFinite);
    const fps = segment.samples.map(s => s.fps).filter(Number.isFinite);
    const half = Math.floor(fps.length / 2);
    const heapPoints = segment.samples.filter(s => s.usedJSHeapSize !== null).map(s => ({ t: s.tMs, h: s.usedJSHeapSize }));
    const firstHeapMB = heapPoints[0]?.h / 1e6 ?? null;
    const lastHeapMB = heapPoints[heapPoints.length - 1]?.h / 1e6 ?? null;
    segment.summary = {
      samples: segment.samples.length,
      stepsPerSecond: { median: median(steps), min: Math.min(...steps), max: Math.max(...steps) },
      fps: { median: median(fps), min: Math.min(...fps), max: Math.max(...fps) },
      firstHalfFpsMedian: half > 0 ? median(fps.slice(0, half)) : null,
      secondHalfFpsMedian: half > 0 ? median(fps.slice(half)) : null,
      heapUsedMB: { first: firstHeapMB, last: lastHeapMB, min: Math.min(...heapPoints.map(p => p.h)) / 1e6, max: Math.max(...heapPoints.map(p => p.h)) / 1e6 },
      heapSlopeMBPerS: slopeMBs(heapPoints)
    };
    report.segments.push(segment);
    await save();
    console.log("ROTATION_SEGMENT " + JSON.stringify({ segment: segment.segmentLabel, preset: preset.name, ...segment.summary }));
    index++;
  }

  const segSummaries = report.segments.map(s => s.summary).filter(Boolean);
  const heapAtSwitch = report.segments.map(s => s.heapAtSwitchMB).filter(v => v !== null);
  const crossSlope = slopeMBs(heapAtSwitch.map((h, i) => ({ t: i, h })));
  const fpsDrift = segSummaries.map(s => (s.secondHalfFpsMedian !== null && s.firstHalfFpsMedian) ? s.secondHalfFpsMedian / s.firstHalfFpsMedian : null);
  report.verdict = {
    segments: segSummaries.length,
    worstHeapSlopeMBPerS: segSummaries.length ? Math.max(...segSummaries.map(s => Math.abs(s.heapSlopeMBPerS ?? 0))) : null,
    heapAtSwitchMB: heapAtSwitch,
    crossSegmentHeapSlopeMBPerSwitch: crossSlope,
    fpsSecondOverFirstRatio: fpsDrift,
    stable: segSummaries.every(s => Math.abs(s.heapSlopeMBPerS ?? 0) < 1 && s.stepsPerSecond.median > 0) &&
      fpsDrift.every(r => r === null || (r > 0.85 && r < 1.15))
  };
  await save();
  console.log("ROTATION_VERDICT " + JSON.stringify(report.verdict));
} catch (error) {
  report.error = String(error);
  await save();
  console.error("ERROR", String(error));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
  server.kill();
}
