import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? "results/gpu-benchmark.json");
const port = Number(process.env.LIFESIM_BENCH_PORT ?? 4197);
const url = "http://127.0.0.1:" + port;
const flags = {
  nativeClear: "__lifesimSetNativeBrushClear",
  texture: "__lifesimSetFieldTextureSensing",
  sort: "__lifesimSetParticleSort",
  prepass: "__lifesimSetSplatPrepass",
  computeSplat: "__lifesimSetComputeSplat"
};
const defaults = { nativeClear: false, texture: true, sort: true, prepass: true, computeSplat: true };
const cases = [
  ["baseline", defaults],
  ["native-clear", { ...defaults, nativeClear: true }],
  ["buffer-sensing", { ...defaults, texture: false }],
  ["no-sort", { ...defaults, sort: false }],
  ["no-splat-prepass", { ...defaults, prepass: false }],
  ["no-compute-splat", { ...defaults, computeSplat: false }],
  ["all-alternatives", { nativeClear: true, texture: false, sort: false, prepass: false, computeSplat: false }]
];
const workloads = [
  { particleCount: 65536, config: { width: 64, height: 64, depth: 64, seed: 42 }, steps: 12, reps: 3, warmup: 8 },
  { particleCount: 524288, config: { width: 128, height: 128, depth: 128, seed: 42 }, steps: 12, reps: 3, warmup: 8 }
];
const gpu = execFileSync("nvidia-smi", ["--query-gpu=name,driver_version,memory.total", "--format=csv,noheader"], { encoding: "utf8" }).trim();
if (!/RTX 5090/i.test(gpu)) throw new Error("RTX 5090 required: " + gpu);
const report = { schema: 1, sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), host: process.env.COMPUTERNAME, gpu, started: new Date().toISOString(), workloads, cases, results: [], parity: [], failures: [] };
await mkdir(dirname(output), { recursive: true });
const save = () => writeFile(output, JSON.stringify(report, null, 2));
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "inherit" });
let browser;
const pause = ms => new Promise(r => setTimeout(r, ms));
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
  const errors = [];
  page.on("pageerror", e => { errors.push(String(e)); console.error("BROWSER_PAGE_ERROR", String(e)); });
  page.on("console", message => { if (message.type() === "error" || message.type() === "warning") { const diagnostic = message.text(); (report.browserDiagnostics ??= []).push(diagnostic); console.log("BROWSER_DIAGNOSTIC", diagnostic); } });
  await page.goto(url + "/?skipAppCompute=1");
  await page.waitForFunction(() => window.__lifesimDiagnostics?.().rendererStartupError || (window.__lifesimBenchSteps && window.__lifesimSetNativeBrushClear && window.__lifesimDiagnostics?.().renderer?.renderer === "webgpu-live-3d"), null, { timeout: 120000 });
  const startupError = await page.evaluate(() => window.__lifesimDiagnostics?.().rendererStartupError);
  if (startupError) throw new Error("Renderer startup failed: " + startupError);
  report.adapter = await page.evaluate(async () => {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (!a) return null;
    const i = a.info;
    return { vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description, fallback: i.isFallbackAdapter, features: [...a.features], limits: { maxStorageBufferBindingSize: a.limits.maxStorageBufferBindingSize, maxComputeWorkgroupsPerDimension: a.limits.maxComputeWorkgroupsPerDimension } };
  });
  if (!report.adapter || report.adapter.fallback || !/nvidia|10de|5090/i.test(JSON.stringify(report.adapter)) || /swiftshader|llvmpipe|software/i.test(JSON.stringify(report.adapter))) throw new Error("Hardware WebGPU adapter not verified: " + JSON.stringify(report.adapter));
  await page.evaluate(() => window.__lifesimSetPlaying(false));
  await page.waitForFunction(() => window.__lifesimDiagnostics?.().playing === false);
  report.initial = await page.evaluate(() => window.__lifesimDiagnostics());
  await save();
  const setFlags = values => page.evaluate(({ flags, values }) => { for (const [name, fn] of Object.entries(flags)) { if (typeof window[fn] !== "function") throw new Error("Missing " + fn); window[fn](values[name]); } }, { flags, values });
  for (const [name, values] of cases) {
    await setFlags(values);
    for (const workload of workloads) {
      const result = await page.evaluate(opts => window.__lifesimBenchSteps(opts), workload);
      if (!result || result.particleCount !== workload.particleCount || result.samples.length !== workload.reps || result.samples.some(x => !Number.isFinite(x) || x <= 0)) throw new Error("Invalid benchmark result " + name);
      report.results.push({ name, flags: values, workload, result, medianStepMs: result.medianMs / result.steps, stepsPerSecond: result.steps * 1000 / result.medianMs });
      await save();
      console.log(JSON.stringify({ name, particleCount: result.particleCount, medianStepMs: result.medianMs / result.steps }));
    }
    await page.evaluate(() => window.__lifesimSetPlaying(true));
    await page.waitForFunction(() => window.__lifesimDiagnostics?.().playing === true);
    await page.waitForTimeout(1200);
    const live = await page.evaluate(async () => {
      const read = () => window.__lifesimDiagnostics();
      const windows = [];
      for (let sample = 0; sample < 3; sample++) {
        const start = performance.now();
        const first = read();
        let last = first.renderer;
        let completed = 0;
        const frameIntervalsMs = [];
        let lastCompletion = start;
        while (performance.now() - start < 1500) {
          await new Promise(requestAnimationFrame);
          const next = read().renderer;
          if (next && next !== last) {
            const now = performance.now();
            frameIntervalsMs.push(now - lastCompletion);
            lastCompletion = now;
            completed++;
            last = next;
          }
        }
        const end = read();
        windows.push({ elapsedMs: performance.now() - start, completed, frameIntervalsMs, stepDelta: (end.renderer?.timestep ?? 0) - (first.renderer?.timestep ?? 0), lastTimings: end.renderer?.timings });
      }
      return { windows, config: read().liveConfig, controls: read().controls };
    });
    await page.evaluate(() => window.__lifesimSetPlaying(false));
    await page.waitForFunction(() => window.__lifesimDiagnostics?.().playing === false);
    if (live.windows.some(w => w.completed === 0 || w.stepDelta <= 0)) throw new Error("Live render stalled: " + name);
    report.live ??= [];
    report.live.push({ name, flags: values, ...live });
    await save();
    console.log(JSON.stringify({ name, live: live.windows.map(w => ({ fps: w.completed * 1000 / w.elapsedMs, stepsPerSecond: w.stepDelta * 1000 / w.elapsedMs })) }));
  }
  const stretchPage = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  try {
    await stretchPage.goto(url + "/?skipAppCompute=1&particles=65536&profileGpu=1&traceGpu=1");
    await stretchPage.waitForFunction(() => window.__lifesimDiagnostics?.().renderer?.renderer === "webgpu-live-3d", null, { timeout: 120000 });
    await stretchPage.evaluate(() => window.__lifesimSetPlaying(false));
    await stretchPage.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);
    const modes = ["compute", "compute-scanline", "prepared", "classic"];
    const levels = [0, 1.4, 3, 6];
    const variants = modes.flatMap(path => levels.map(stretch => ({ path, stretch })));
    report.velocityStretch = [];
    for (let round = 0; round < 2; round++) {
      for (const variant of round === 0 ? variants : [...variants].reverse()) {
        await stretchPage.evaluate(({ path, stretch }) => {
          window.__lifesimSetSplatPrepass(path !== "classic");
          window.__lifesimSetComputeSplat(path.startsWith("compute"));
          window.__lifesimSetSplatScanline(path === "compute-scanline");
          window.__lifesimSetRenderControl({ renderLayer: "particles", particleBlendMode: "additive", fastParticleRender: true, particleDensityCutoff: 0, particleDensityNormalize: 0, particleSupportMask: 0, dofEnabled: false, dofDebug: false, ribbonFraction: 0, particleVelocityStretch: stretch > 0, particleStretchMin: stretch, particleStretch: stretch });
        }, variant);
        await stretchPage.waitForFunction(({ path, stretch }) => {
          const d = window.__lifesimDiagnostics();
          return d.renderer?.splatPath === (path === "compute-scanline" ? "compute" : path) && d.renderer?.particleVelocityStretch === (stretch > 0) && d.renderer?.particleStretch === stretch;
        }, variant, { timeout: 15000 });
        const sample = await stretchPage.evaluate(async () => {
          const read = () => window.__lifesimDiagnostics();
          let last = read().renderer;
          const samples = [];
          let warmup = 0;
          const start = performance.now();
          while (samples.length < 20 && performance.now() - start < 30000) {
            await new Promise(requestAnimationFrame);
            const now = read().renderer;
            if (!now || now === last) continue;
            last = now;
            if (++warmup <= 5) continue;
            samples.push({ frameMs: now.frameTimeMs, queueWaitMs: now.timings.gpuQueueWaitMs });
          }
          return { samples, timestep: last?.timestep, particleCount: last?.particleCount, controls: read().controls, path: last?.splatPath };
        });
        if (sample.samples.length !== 20 || sample.particleCount !== 65536 || sample.samples.some(x => !Number.isFinite(x.queueWaitMs) || x.queueWaitMs < 0)) throw new Error("Invalid velocity stretch timing");
        report.velocityStretch.push({ round, ...variant, ...sample });
        await save();
        console.log("VELOCITY_STRETCH " + JSON.stringify({ round, ...variant, queueWaitMs: sample.samples.map(x => x.queueWaitMs), frameMs: sample.samples.map(x => x.frameMs) }));
      }
    }
    const reference = { renderLayer: "particles", particleBlendMode: "additive", fastParticleRender: true, particleDensityCutoff: 0, particleDensityNormalize: 0, particleSupportMask: 0, dofEnabled: false, dofDebug: false, ribbonFraction: 0, particleVelocityStretch: false, particleStretch: 0, particleStretchMin: 0, particleSizePx: 2, particleMinPx: 0.5, particleMaxPx: 24, particleGlowCore: 0, particleHotCore: 0, bloomStrength: 0, raySteps: 64, fogRenderScale: 1, densityPassStrength: 0, trailOpacity: 1 };
    const sweeps = [
      ["baseline", {}],
      ["large-particles", { particleSizePx: 12 }],
      ["glow-core", { particleGlowCore: 1 }],
      ["hot-core", { particleHotCore: 1 }],
      ["bloom", { bloomStrength: 1 }],
      ["depth-of-field", { dofEnabled: true, dofBlur: 4 }],
      ["density-cutoff", { particleDensityCutoff: 0.1, particleDensityRadius: 0.05 }],
      ["support-mask", { particleSupportMask: 1 }],
      ["fog-64-steps", { renderLayer: "both" }],
      ["fog-256-steps", { renderLayer: "both", raySteps: 256 }],
      ["fog-half-resolution", { renderLayer: "both", fogRenderScale: 0.5 }],
      ["screen-density", { renderLayer: "both", densityPassStrength: 1 }]
    ];
    report.controlAudit = [];
    for (let round = 0; round < 2; round++) {
      for (const [name, patch] of round === 0 ? sweeps : [...sweeps].reverse()) {
        const controls = { ...reference, ...patch };
        if (controls.renderLayer !== "particles") {
          report.controlAudit.push({ round, name, controls, status: "unsupported", reason: "UI normalizes renderLayer to particles" });
          await save();
          continue;
        }
        await stretchPage.evaluate(controls => {
          window.__lifesimSetSplatPrepass(true);
          window.__lifesimSetComputeSplat(true);
          window.__lifesimSetSplatScanline(false);
          window.__lifesimSetRenderControl(controls);
        }, controls);
        await stretchPage.waitForFunction(values => {
          const d = window.__lifesimDiagnostics();
          return Object.entries(values).every(([key, value]) => d.controls[key] === value);
        }, controls);
        const result = await stretchPage.evaluate(async () => {
          const read = () => window.__lifesimDiagnostics();
          let last = read().renderer;
          const samples = [];
          let warmup = 0;
          const start = performance.now();
          while (samples.length < 20 && performance.now() - start < 30000) {
            await new Promise(requestAnimationFrame);
            const d = read().renderer;
            if (!d || d === last) continue;
            last = d;
            if (++warmup <= 5) continue;
            samples.push({ frameMs: d.frameTimeMs, queueWaitMs: d.timings.gpuQueueWaitMs, cpuFrameMs: d.cpuFrameTimeMs });
          }
          return { samples, path: last?.splatPath, particleCount: last?.particleCount, timestep: last?.timestep };
        });
        if (result.samples.length !== 20 || result.samples.some(s => !Number.isFinite(s.queueWaitMs) || s.queueWaitMs < 0)) throw new Error("Invalid control audit timing");
        report.controlAudit.push({ round, name, controls, ...result });
        await save();
        console.log("CONTROL_AUDIT " + JSON.stringify({ round, name, ...result }));
      }
    }
  } finally {
    await stretchPage.close();
  }
  const parityPage = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
  report.scanlineParity = [];
  try {
    await parityPage.goto(url + "/?skipAppCompute=1&particles=8192&profileGpu=1");
    await parityPage.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.renderer === "webgpu-live-3d", null, { timeout: 120000 });
    await parityPage.evaluate(() => window.__lifesimSetPlaying(false));
    await parityPage.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);
    for (const fixture of [
      { width: 640, height: 480, count: 64, spread: 0.95, particleSizePx: 2 },
      { width: 1280, height: 720, count: 4096, spread: 0.30, particleSizePx: 12 }
    ]) {
      await parityPage.setViewportSize({ width: fixture.width, height: fixture.height });
      for (const stretch of [0, 1.4, 3, 6]) {
        const result = await parityPage.evaluate(async ({ fixture, stretch }) => {
          let state = 42;
          const rand = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
          const particles = Array.from({ length: fixture.count }, (_, i) => {
            const angle = i * Math.PI * (3 - Math.sqrt(5));
            return { x: (2*rand()-1)*fixture.spread, y: (2*rand()-1)*fixture.spread, z: (2*rand()-1)*0.4,
              cohort: i % 4, velocity: [Math.cos(angle)*0.05, Math.sin(angle)*0.05, (2*rand()-1)*0.05] };
          });
          const spec = {
            camera: { yaw: 0, pitch: 0, distance: 3, panX: 0, panY: 0, fov: 60, focusDistance: 1, aperture: 0, dofBlur: 0, dofEnabled: false },
            particles, seedField: false, inactiveUnused: true,
            renderControls: { renderLayer: "particles", particleBlendMode: "additive", fastParticleRender: true, particleDensityCutoff: 0, particleDensityNormalize: 0, particleSupportMask: 0, dofEnabled: false, dofDebug: false, ribbonFraction: 0, particleVelocityStretch: stretch > 0, particleStretchMin: stretch, particleStretch: stretch, rayResolution: fixture.height, particleSizePx: fixture.particleSizePx, particleMinPx: 0.5, particleMaxPx: 24, particleGlowCore: 0.4, particleHotCore: 0.3, bloomStrength: 0 }
          };
          window.__lifesimSetSplatPrepass(true);
          window.__lifesimSetComputeSplat(true);
          const capture = async enabled => {
            window.__lifesimSetSplatScanline(enabled);
            const result = await window.__lifesimLoadParityScene(spec);
            const hdr = result.hdr;
            if (!hdr || result.hdrError || window.__lifesimDiagnostics()?.renderer?.splatPath !== "compute") throw new Error("Compute HDR capture unavailable: " + result.hdrError);
            const binary = Uint8Array.from(atob(hdr.pixelsB64), c => c.charCodeAt(0));
            if (binary.byteLength !== hdr.width * hdr.height * 16) throw new Error("Invalid HDR dimensions");
            return { width: hdr.width, height: hdr.height, pixels: new Float32Array(binary.buffer) };
          };
          const reference = await capture(false);
          const candidate = await capture(true);
          const repeated = await capture(false);
          if (reference.width !== candidate.width || reference.height !== candidate.height ||
              reference.width !== repeated.width || reference.height !== repeated.height) throw new Error("HDR dimensions changed");
          let litPixels = 0, differentPixels = 0, repeatDifferentPixels = 0, maxAbsDifference = 0, sumSquare = 0;
          for (let i = 0; i < reference.pixels.length; i += 4) {
            let lit = false, different = false, repeatDifferent = false;
            for (let c = 0; c < 3; c++) {
              const a = reference.pixels[i+c], b = candidate.pixels[i+c], r = repeated.pixels[i+c];
              if (![a,b,r].every(Number.isFinite)) throw new Error("Nonfinite HDR sample");
              lit ||= a > 0.01;
              different ||= a !== b;
              repeatDifferent ||= a !== r;
              const delta = Math.abs(a-b);
              maxAbsDifference = Math.max(maxAbsDifference,delta);
              sumSquare += delta*delta;
            }
            litPixels += Number(lit);
            differentPixels += Number(different);
            repeatDifferentPixels += Number(repeatDifferent);
          }
          return { width: reference.width, height: reference.height, litPixels, differentPixels, repeatDifferentPixels, maxAbsDifference, rmse: Math.sqrt(sumSquare/(reference.width*reference.height*3)) };
        }, { fixture, stretch });
        if (result.litPixels === 0 || result.repeatDifferentPixels !== 0) throw new Error("HDR reference blank or nondeterministic: " + JSON.stringify(result));
        const row = { fixture, stretch, ...result, exact: result.differentPixels === 0 };
        report.scanlineParity.push(row);
        await save();
        console.log("SCANLINE_PARITY " + JSON.stringify(row));
      }
    }
  } catch (error) {
    report.scanlineParityInvalid = String(error);
    console.log("SCANLINE_PARITY_INVALID " + report.scanlineParityInvalid);
    await save();
  } finally {
    await parityPage.close();
  }
  for (const ecology of [false, true]) {
    const opts = { particleCount: 8192, steps: 12, config: { width: 32, height: 32, depth: 32, seed: 42, speciesForce: ecology ? 0.5 : 0, predator: 0, alarm: 0, cyclicPursuit: 0 } };
    await setFlags(defaults);
    const reference = await page.evaluate(o => window.__lifesimHashParticles(o), opts);
    await setFlags({ ...defaults, nativeClear: true });
    const candidate = await page.evaluate(o => window.__lifesimHashParticles(o), opts);
    const identical = !!reference && !!candidate && reference.hash === candidate.hash && reference.fieldHash === candidate.fieldHash;
    report.parity.push({ ecology, opts, reference, candidate, identical });
    await save();
    if (!identical) report.failures.push("Native clear checkpoint differs: ecology=" + ecology);
  }
  await setFlags(defaults);
  const beautyMode = await page.evaluate(() => window.__lifesimDiagnostics().controls.particleColorMode);
  const inspect = page.getByTestId("inspection-mode-checkbox");
  await page.locator("#control-panel summary", { hasText: "Interact" }).click();
  await inspect.check();
  await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.particleColorModel === "cohort");
  await page.getByTestId("inspection-cohort-select").selectOption("0");
  await page.getByTestId("inspection-isolation-select").selectOption("hide");
  await page.waitForTimeout(400);
  if ((await page.getByTestId("inspection-cohort-select").inputValue()) !== "0") throw new Error("Inspection selection failed");
  await inspect.uncheck();
  await page.waitForFunction(mode => window.__lifesimDiagnostics()?.renderer?.particleColorModel === mode, beautyMode);
  report.inspectionSmoke = { cohortSelection: true, hideControl: true, restoredBeautyMode: beautyMode };
  await save();
  console.log("INSPECTION_SMOKE " + JSON.stringify(report.inspectionSmoke));
  await page.evaluate(() => window.__lifesimSetPlaying(false));
  await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);
  const beforeWorld = await page.evaluate(() => window.__lifesimCaptureState());
  if (!beforeWorld) throw new Error("World snapshot test could not capture original");
  await page.locator("#control-panel summary", { hasText: "World snapshots" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("world-save").click()]);
  const snapshotPath = resolve(dirname(output), "world-roundtrip.lifesim-world");
  await download.saveAs(snapshotPath);
  await page.evaluate(() => window.__lifesimSetPlaying(true));
  await page.waitForFunction(frame => (window.__lifesimDiagnostics()?.renderer?.timestep ?? 0) > frame + 2, beforeWorld.manifest.frame);
  await page.evaluate(() => window.__lifesimSetPlaying(false));
  await page.getByTestId("world-file").setInputFiles(snapshotPath);
  await page.getByTestId("world-status").getByText("World restored (paused)", { exact: true }).waitFor();
  const afterWorld = await page.evaluate(() => window.__lifesimCaptureState());
  if (!afterWorld || beforeWorld.fieldB64 !== afterWorld.fieldB64 || beforeWorld.particlesB64 !== afterWorld.particlesB64 || beforeWorld.manifest.frame !== afterWorld.manifest.frame) {
    throw new Error("World snapshot roundtrip differs");
  }
  await rm(snapshotPath, { force: true });
  report.worldRoundtrip = { exactParticleBytes: true, exactFieldBytes: true, timestep: beforeWorld.manifest.frame };
  console.log("WORLD_ROUNDTRIP " + JSON.stringify(report.worldRoundtrip));
  await save();
  const checkpointCapture = page.getByTestId("checkpoint-capture");
  const checkpointSelect = page.getByTestId("checkpoint-select");
  const worldStatus = page.getByTestId("world-status");
  const captureCheckpoint = async id => {
    await checkpointCapture.click();
    await worldStatus.getByText("Checkpoint captured", { exact: true }).waitFor();
    if (await checkpointSelect.inputValue() !== String(id)) throw new Error("Unexpected checkpoint ID");
  };
  const advanceWorld = async frame => {
    await page.evaluate(() => window.__lifesimSetPlaying(true));
    await page.waitForFunction(tick => (window.__lifesimDiagnostics()?.renderer?.timestep ?? 0) > tick + 2, frame);
    await page.evaluate(() => window.__lifesimSetPlaying(false));
    await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);
  };
  const sameWorld = (a,b) => !!a && !!b && a.fieldB64 === b.fieldB64 && a.particlesB64 === b.particlesB64 && a.manifest.frame === b.manifest.frame;
  await captureCheckpoint(1);
  await advanceWorld(afterWorld.manifest.frame);
  await captureCheckpoint(2);
  const childWorld = await page.evaluate(() => window.__lifesimCaptureState());
  await page.getByTestId("checkpoint-undo").click();
  await worldStatus.getByText("Previous checkpoint restored (paused)", { exact: true }).waitFor();
  const undone = await page.evaluate(() => window.__lifesimCaptureState());
  await page.getByTestId("checkpoint-redo").click();
  await worldStatus.getByText("Next checkpoint restored (paused)", { exact: true }).waitFor();
  const redone = await page.evaluate(() => window.__lifesimCaptureState());
  if (!sameWorld(afterWorld, undone) || !sameWorld(childWorld, redone)) throw new Error("Checkpoint undo/redo changed world bytes");
  await page.getByTestId("checkpoint-undo").click();
  await worldStatus.getByText("Previous checkpoint restored (paused)", { exact: true }).waitFor();
  await captureCheckpoint(3);
  const branchWorld = await page.evaluate(() => window.__lifesimCaptureState());
  await checkpointSelect.selectOption("2");
  await page.getByTestId("checkpoint-restore").click();
  await worldStatus.getByText("Checkpoint restored (paused)", { exact: true }).waitFor();
  const originalBranch = await page.evaluate(() => window.__lifesimCaptureState());
  const choices = await checkpointSelect.locator("option").allTextContents();
  if (!sameWorld(afterWorld, branchWorld) || !sameWorld(childWorld, originalBranch) ||
      !choices.some(label => label.startsWith("#3") && label.includes("from #1"))) throw new Error("Checkpoint branch lost or changed");
  const [graphDownload] = await Promise.all([page.waitForEvent("download"),page.getByTestId("checkpoint-export-graph").click()]);
  const graphPath = resolve(dirname(output), "world-branches.lifesim-branches");
  await graphDownload.saveAs(graphPath);
  await page.getByRole("button", { name: "Clear history", exact: true }).click();
  await worldStatus.getByText("Checkpoint history cleared", { exact: true }).waitFor();
  await page.getByTestId("checkpoint-graph-file").setInputFiles(graphPath);
  await worldStatus.getByText("Checkpoint graph imported", { exact: true }).waitFor();
  const importedWorld = await page.evaluate(() => window.__lifesimCaptureState());
  const importedChoices = await checkpointSelect.locator("option").allTextContents();
  if (!sameWorld(childWorld,importedWorld) || JSON.stringify(choices) !== JSON.stringify(importedChoices)) throw new Error("Imported checkpoint graph differs");
  await page.getByTestId("checkpoint-undo").click();
  await worldStatus.getByText("Previous checkpoint restored (paused)", { exact: true }).waitFor();
  await page.getByTestId("checkpoint-redo").click();
  await worldStatus.getByText("Next checkpoint restored (paused)", { exact: true }).waitFor();
  if (!sameWorld(childWorld,await page.evaluate(() => window.__lifesimCaptureState()))) throw new Error("Imported graph redo changed world");
  await rm(graphPath,{force:true});
  await page.getByRole("button", { name: "Clear history", exact: true }).click();
  await worldStatus.getByText("Checkpoint history cleared", { exact: true }).waitFor();
  report.checkpointGraphArchive = { exactWorld: true, exactBranchChoices: true, exactRedo: true };
  console.log("CHECKPOINT_ARCHIVE " + JSON.stringify(report.checkpointGraphArchive));
  await page.evaluate(() => window.__lifesimLoadParityScene({
    camera: { yaw:0,pitch:0,distance:3,panX:0,panY:0,fov:60,focusDistance:1,aperture:0,dofBlur:0,dofEnabled:false },
    particles: [{x:0,y:0,z:0,cohort:0,velocity:[0.01,0,0]},{x:0.6,y:0,z:0,cohort:1,velocity:[0,0,0.02]}],
    seedField:false,inactiveUnused:true
  }));
  const regionBefore = await page.evaluate(() => window.__lifesimCaptureState());
  const decodeParticles = snapshot => {
    const bytes = Buffer.from(snapshot.particlesB64,"base64");
    return Array.from(new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4)).reduce((rows,value,index,array) => {
      if(index%8===0 && array[index+3]>=0) rows.push(array.slice(index,index+8));
      return rows;
    },[]);
  };
  if (decodeParticles(regionBefore).length !== 2) throw new Error("Unexpected editor fixture");
  await page.getByTestId("region-measure").click();
  await worldStatus.getByText(/1 particles at tick/).waitFor();
  await page.getByTestId("region-offset-X").fill("0.3");
  await page.getByTestId("region-move").click();
  await worldStatus.getByText("Edited 1 particles (paused)",{exact:true}).waitFor();
  const regionMoved = await page.evaluate(() => window.__lifesimCaptureState());
  const moved = decodeParticles(regionMoved);
  if (moved.length !== 2 || Math.abs(moved[0][0]-0.3)>0.00001 || Math.abs(moved[1][0]-0.6)>0.00001 || regionMoved.fieldB64 !== regionBefore.fieldB64) throw new Error("Particle region translation differs");
  await page.getByTestId("checkpoint-undo").click();
  await worldStatus.getByText("Previous checkpoint restored (paused)",{exact:true}).waitFor();
  if (!sameWorld(regionBefore,await page.evaluate(() => window.__lifesimCaptureState()))) throw new Error("Region edit undo differs");
  await page.getByTestId("checkpoint-redo").click();
  await worldStatus.getByText("Next checkpoint restored (paused)",{exact:true}).waitFor();
  if (!sameWorld(regionMoved,await page.evaluate(() => window.__lifesimCaptureState()))) throw new Error("Region edit redo differs");
  await page.getByTestId("region-center-X").fill("0.3");
  await page.getByTestId("region-offset-X").fill("-0.3");
  await page.getByTestId("region-duplicate").click();
  await worldStatus.getByText("Edited 1 particles (paused)",{exact:true}).waitFor();
  const duplicated = decodeParticles(await page.evaluate(() => window.__lifesimCaptureState()));
  if (duplicated.length !== 3 || !duplicated.some(p => Math.abs(p[0])<0.00001 && p[3]===0)) throw new Error("Region duplicate did not use vacant slot");
  await page.getByTestId("region-target-cohort").selectOption("1");
  await page.getByTestId("region-recolor").click();
  await worldStatus.getByText("Edited 1 particles (paused)",{exact:true}).waitFor();
  const recolored = decodeParticles(await page.evaluate(() => window.__lifesimCaptureState()));
  if (recolored.filter(p => p[3]===1).length !== 2) throw new Error("Region cohort edit did not apply");
  await page.getByRole("button",{name:"Clear history",exact:true}).click();
  await worldStatus.getByText("Checkpoint history cleared",{exact:true}).waitFor();
  report.particleRegionEditing = { moved: true, exactUndo:true,exactRedo:true,duplicated:true,recolored:true };
  console.log("PARTICLE_REGION_EDIT " + JSON.stringify(report.particleRegionEditing));

  report.checkpointBranches = { exactUndo: true, exactRedo: true, originalBranchRetained: true, choices };
  console.log("CHECKPOINT_BRANCHES " + JSON.stringify(report.checkpointBranches));
  await save();
  await page.evaluate(async () => {
    await window.__lifesimLoadParityScene({
      camera: { yaw: 0, pitch: 0, distance: 3, panX: 0, panY: 0, fov: 60, focusDistance: 1, aperture: 0, dofBlur: 0, dofEnabled: false },
      particles: [
        { x: 0, y: 0, z: 0.4, cohort: 0, velocity: [0.1, 0, 0] },
        { x: 0, y: 0, z: -0.4, cohort: 0, velocity: [0.2, 0, 0] },
        { x: 0.8, y: 0, z: -0.8, cohort: 0, velocity: [0.3, 0, 0] }
      ],
      seedField: false
    });
  });
  await inspect.check();
  await page.getByTestId("inspection-cohort-select").selectOption("");
  await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.particleColorModel === "cohort");
  const bounds = await page.getByTestId("simulation-canvas").boundingBox();
  if (!bounds) throw new Error("No simulation canvas for picking test");
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  const picked = page.getByTestId("picked-particle");
  await picked.getByText("Speed at selection: 0.20000", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByTestId("measure-particle-sensors").click();
  await page.getByTestId("particle-sensor-reading").waitFor({timeout:15000});
  await page.getByTestId("particle-sensor-overlay").waitFor({timeout:15000});
  await page.getByRole("button",{name:"Hide sensor overlay",exact:true}).click();

  await page.getByTestId("isolate-particle").check();
  await page.waitForTimeout(400);
  if (!(await page.getByTestId("isolate-particle").isChecked())) throw new Error("Individual isolation failed");
  report.gpuPicking = { frontmostOfOverlappingParticles: true, individualIsolationControl: true };
  console.log("GPU_PICKING " + JSON.stringify(report.gpuPicking));
  await save();
  await inspect.uncheck();
  const probeOptions = { persistent: true, center: [0, 0, 0], radius: 1, steps: 12, particleCount: 8192 };
  const noForce = await page.evaluate(o => window.__lifesimPointerProbe(o), { ...probeOptions, tool: "attract", strength: 0 });
  const attract = await page.evaluate(o => window.__lifesimPointerProbe(o), { ...probeOptions, tool: "attract", strength: 4 });
  const repel = await page.evaluate(o => window.__lifesimPointerProbe(o), { ...probeOptions, tool: "repel", strength: 4 });
  if (!noForce || !attract || !repel || noForce.brushSampleCount === 0 ||
      attract.brushSampleCount !== noForce.brushSampleCount || repel.brushSampleCount !== noForce.brushSampleCount ||
      attract.brushMeanRadiusAfter >= noForce.brushMeanRadiusAfter || repel.brushMeanRadiusAfter <= noForce.brushMeanRadiusAfter) {
    throw new Error("Persistent force direction test failed");
  }
  report.worldForces = { noForce, attract, repel };
  console.log("WORLD_FORCES " + JSON.stringify(report.worldForces));
  await save();
  const erase = await page.evaluate(o => window.__lifesimPointerProbe(o), { tool: "erase-particles", center: [0, 0, 0], strength: 4, radius: 2, steps: 8, settleSteps: 8, particleCount: 8192 });
  const paint = await page.evaluate(o => window.__lifesimPointerProbe(o), { tool: "paint-particles", center: [0, 0, 0], strength: 2, radius: 0.5, steps: 8, settleSteps: 8, particleCount: 8192, initialPopulationFraction: 0, paintCohort: 0 });
  if (!erase || !paint || erase.activeBefore !== 8192 || erase.activeAfterBrush >= erase.activeBefore || erase.activeAfter !== erase.activeAfterBrush ||
      paint.activeBefore !== 0 || paint.activeAfterBrush <= 0 || paint.activeAfter !== paint.activeAfterBrush || paint.paintedCohortCount !== paint.activeAfter) {
    throw new Error("Particle pool lifecycle test failed");
  }
  report.particlePool = { erase, paint };
  console.log("PARTICLE_POOL " + JSON.stringify(report.particlePool));
  await save();
  const solids = [
    { id: "sphere", kind: "solid-sphere", enabled: true, center: [0, 0, 0], radius: 0.3, strength: 0.5 },
    { id: "box", kind: "solid-box", enabled: true, center: [0.24, 0, 0], radius: 0.2, halfExtents: [0.18, 0.25, 0.12], rotation: [0, 0.5, 0.35], strength: 0.5 }
  ];
  const collision = await page.evaluate(o => window.__lifesimPointerProbe(o), { tool: "attract", center: [0, 0, 0], strength: 2, radius: 1, steps: 12, settleSteps: 8, particleCount: 8192, worldForces: solids });
  const blockedPaint = await page.evaluate(o => window.__lifesimPointerProbe(o), { tool: "paint-particles", center: [0, 0, 0], strength: 2, radius: 0.1, steps: 8, settleSteps: 8, particleCount: 8192, initialPopulationFraction: 0, worldForces: solids });
  const freePaint = await page.evaluate(o => window.__lifesimPointerProbe(o), { tool: "paint-particles", center: [-0.6, 0, 0], strength: 2, radius: 0.1, steps: 8, settleSteps: 8, particleCount: 8192, initialPopulationFraction: 0, worldForces: solids });
  report.solidLifecycle = { collision, blockedPaint, freePaint };
  console.log("SOLID_LIFECYCLE " + JSON.stringify(report.solidLifecycle));
  await save();
  if (!collision || !blockedPaint || !freePaint || collision.activeBefore < 8000 || collision.activeAfter < 8000 || blockedPaint.activeAfter !== 0 || freePaint.activeAfter === 0 || [collision, blockedPaint, freePaint].some(x => x.insideSolidsBefore || x.insideSolidsAfterBrush || x.insideSolidsAfter)) throw new Error("Solid collision lifecycle regression");
  const materialOptions = { tool: "attract", strength: 0, radius: 2, center: [0, 0, 0], particleCount: 8192, steps: 12 };
  const material = (kind, strength) => [{ id: kind, kind, strength, radius: 2, center: [0,0,0], enabled: true }];
  const probeMaterial = (worldForces, extra = {}) => page.evaluate(o => window.__lifesimPointerProbe(o), { ...materialOptions, worldForces, ...extra });
  const base = await probeMaterial([]);
  const permeable = await probeMaterial(material("permeable", 1));
  const viscosity = await probeMaterial(material("viscosity", 4));
  const sticky = await probeMaterial(material("sticky", 1));
  const absorber = await probeMaterial(material("absorber", 4));
  const empty = await probeMaterial([], { initialPopulationFraction: 0, measureField: true });
  const nutrient = await probeMaterial(material("nutrient", 4), { initialPopulationFraction: 0, measureField: true });
  report.materials = { base, permeable, viscosity, sticky, absorber, empty, nutrient };
  console.log("WORLD_MATERIALS " + JSON.stringify(report.materials));
  await save();
  if (!base || !permeable || !viscosity || !sticky || !absorber || !empty || !nutrient ||
      base.activeAfter !== permeable.activeAfter || Math.abs(base.meanActiveSpeed - permeable.meanActiveSpeed) > 0.00001 ||
      viscosity.meanActiveSpeed >= base.meanActiveSpeed || sticky.meanActiveSpeed !== 0 || absorber.activeAfter >= base.activeAfter ||
      nutrient.fieldDensitySum <= empty.fieldDensitySum || nutrient.activeAfter !== 0) throw new Error("Regional material regression");
  const barrier = [{ id: "gate", kind: "cohort-barrier", blockedCohort: 0, enabled: true, center: [0, 0, 0], radius: 0.3, strength: 0 }];
  const barrierPaint = (paintCohort) => page.evaluate(o => window.__lifesimPointerProbe(o), { tool: "paint-particles", center: [0, 0, 0], strength: 2, radius: 0.1, steps: 8, settleSteps: 8, particleCount: 8192, initialPopulationFraction: 0, paintCohort, worldForces: barrier });
  const blocked = await barrierPaint(0);
  const admitted = await barrierPaint(1);
  const barrierMotion = await probeMaterial(barrier, { tool: "attract", strength: 2, radius: 1, settleSteps: 8 });
  report.cohortBarrier = { blocked, admitted, barrierMotion };
  console.log("COHORT_BARRIER " + JSON.stringify(report.cohortBarrier));
  await save();
  if (!blocked || !admitted || !barrierMotion || blocked.activeAfter !== 0 || admitted.activeAfter <= 0 || admitted.paintedCohortCount !== admitted.activeAfter || [blocked, admitted, barrierMotion].some(x => x.insideSolidsBefore || x.insideSolidsAfterBrush || x.insideSolidsAfter)) throw new Error("Cohort barrier regression");
  const portals = [
    { id: "entry", kind: "portal", enabled: true, center: [-0.55, 0, 0], halfExtents: [0.15, 0.15, 0.02], portalTargetId: "exit", portalCohort: 0, radius: 0.15, strength: 0 },
    { id: "exit", kind: "portal", enabled: true, center: [0.55, 0, 0], halfExtents: [0.15, 0.15, 0.02], portalTargetId: "entry", radius: 0.15, strength: 0 }
  ];
  const portalProbe = await probeMaterial(portals, { steps: 1, settleSteps: 1, config: { dt: 1, drag: 1, globalForceMult: 0, strafePower: 0, energy: 0, restlessness: 0, mips: 0, anisoFollow: 0, flockAlign: 0, flockSeparate: 0, chemotaxis: 0, quorumStrength: 0, quorumArrest: 0, runTumble: 0, speciesForce: 0, predator: 0, alarm: 0, cyclicPursuit: 0, initialConditions: 0, domainShape: 0 }, seedParticles: [
    { position: [-0.55, 0, 0.021], velocity: [0, 0, -0.04], cohort: 0 },
    { position: [-0.55, 0, 0.021], velocity: [0, 0, -0.04], cohort: 1 },
    { position: [-0.55, 0, -0.021], velocity: [0, 0, 0.04], cohort: 2 }
  ] });
  report.portals = portalProbe;
  console.log("WORLD_PORTALS " + JSON.stringify(portalProbe));
  await save();
  if (!portalProbe || portalProbe.activeAfter !== 3 || !portalProbe.activePositions?.some(p => p[3] === 0 && p[0] > 0.4 && p[6] > 0) || !portalProbe.activePositions?.some(p => p[3] === 1 && p[0] < -0.4) || !portalProbe.activePositions?.some(p => p[3] === 2 && p[0] < -0.4)) throw new Error("Directional portal regression");
  const portalConfig={dt:1,drag:1,globalForceMult:0,strafePower:0,energy:0,restlessness:0,mips:0,anisoFollow:0,flockAlign:0,flockSeparate:0,chemotaxis:0,quorumStrength:0,quorumArrest:0,runTumble:0,speciesForce:0,predator:0,alarm:0,cyclicPursuit:0,initialConditions:0,domainShape:0,cohorts:4};
  const portalSeeds=[0,1,2].map(cohort=>({position:[-0.55,0,0.021],velocity:[0,0,-0.04],cohort}));
  const timedPortals=[{...portals[0],cohortFilter:[0,2],portalCooldownTicks:3},portals[1]];
  const timed=await probeMaterial(timedPortals,{steps:1,config:portalConfig,seedParticles:portalSeeds,measurePortals:true});
  const cooled=await probeMaterial(timedPortals,{steps:1,settleSteps:2,config:portalConfig,seedParticles:portalSeeds,measurePortals:true});
  const replayedPortal=await probeMaterial(timedPortals,{steps:1,settleSteps:2,config:portalConfig,seedParticles:portalSeeds,measurePortals:true,snapshotRoundTrip:true});
  const oppositePortal={id:"second-entry",kind:"portal",enabled:true,center:[0.55,0,0.06],halfExtents:[0.15,0.15,0.02],rotation:[Math.PI,0,0],portalTargetId:"entry",radius:0.15,strength:0};
  const chained=[...timedPortals,oppositePortal];
  const blockedChain=await probeMaterial(chained,{steps:2,config:portalConfig,seedParticles:portalSeeds,measurePortals:true});
  const immediateChain=await probeMaterial([{...chained[0],portalCooldownTicks:0},...chained.slice(1)],{steps:2,config:portalConfig,seedParticles:portalSeeds});
  const customGate=[{...barrier[0],cohortFilter:[0,2]}];
  const customGateProbe=await probeMaterial(customGate,{tool:"paint-particles",strength:2,radius:0.1,steps:8,initialPopulationFraction:0,paintCohort:2,config:{cohorts:4}});
  report.timedPortals={timed,cooled,replayedPortal,blockedChain,immediateChain,customGateProbe};
  console.log("TIMED_PORTALS "+JSON.stringify(report.timedPortals));
  await save();
  const xOf=(p,c)=>p?.activePositions?.find(a=>a[3]===c)?.[0];
  if(JSON.stringify(timed?.portalCooldowns)!=="[3,0,3]" || JSON.stringify(cooled?.portalCooldowns)!=="[1,0,1]" || JSON.stringify(cooled)!==JSON.stringify(replayedPortal) || !(xOf(timed,0)>0.4 && xOf(timed,1)<-0.4 && xOf(timed,2)>0.4) || !(xOf(blockedChain,0)>0.4 && xOf(immediateChain,0)<-0.4) || customGateProbe?.activeAfter!==0)throw new Error("Timed portal cooldown, replay or multi-cohort filtering regression");
  const pheromoneSettings={enabled:true,persistence:[1,0.5,1,0],brushChannel:2,rules:[
    {cohort:0,emission:[1,0,0,0],response:[0,0,0,0]},
    {cohort:1,emission:[0,0,0,0],response:[1,0,0,0]},
    {cohort:2,emission:[0,0,0,0],response:[-1,0,0,0]},
    {cohort:3,emission:[0,0,0,0],response:[0,1,0,0]}
  ]};
  const pheromoneConfig={...portalConfig,width:32,height:32,depth:32,depositMass:0,pheromones:pheromoneSettings};
  const seeds=[{position:[3/32,1/32,1/32],velocity:[0,0,0.02],cohort:0},...[1,2,3].map(cohort=>({position:[1/32,1/32,1/32],velocity:[0,0,0.02],cohort}))];
  const pheromoneOptions={steps:1,config:pheromoneConfig,seedParticles:seeds,measurePheromones:true,measureField:true};
  const custom=await probeMaterial([],pheromoneOptions);
  const vOf=(p,c)=>p?.activePositions?.find(v=>v[3]===c)?.[4];
  if(!custom || custom.pheromoneTotals?.[0]!==1311/65536 || custom.pheromoneTotals.slice(1).some(v=>v!==0) || !(vOf(custom,1)>0 && vOf(custom,2)<0) || Math.abs(vOf(custom,3))>1e-7 || custom.fieldDensitySum!==0)throw new Error("Independent pheromone deposit, attraction or avoidance regression");
  const seededField={...pheromoneOptions,seedParticles:[],seedPheromones:[{voxel:[16,16,16],channels:[1,2,3,4]}]};
  const decayed=await probeMaterial([],seededField);
  const decayedReplay=await probeMaterial([],{...seededField,settleSteps:1,snapshotRoundTrip:true});
  const decayedControl=await probeMaterial([],{...seededField,settleSteps:1});
  const painted=await probeMaterial([],{...seededField,tool:"paint-pheromone",center:[1/32,1/32,1/32],strength:2,radius:0.02});
  const erased=await probeMaterial([],{...seededField,tool:"erase-pheromone",center:[1/32,1/32,1/32],strength:2,radius:0.02});
  if(JSON.stringify(decayed?.pheromoneTotals)!=="[1,1,3,0]" || JSON.stringify(painted?.pheromoneTotals)!=="[1,1,5,0]" || JSON.stringify(erased?.pheromoneTotals)!=="[1,1,1,0]" || JSON.stringify(decayedReplay?.pheromoneTotals)!==JSON.stringify(decayedControl?.pheromoneTotals) || [decayed,painted,erased].some(p=>p.fieldDensitySum!==0))throw new Error("Pheromone persistence, isolated brush or exact replay regression");
  report.customPheromones={custom,decayed,painted,erased,replay:decayedReplay};
  console.log("CUSTOM_PHEROMONES "+JSON.stringify(report.customPheromones));
  await save();
  const timeRegions = [
    { id: "freeze", kind: "time-region", enabled: true, center: [-0.6, 0, 0], radius: 0.1, strength: 0 },
    { id: "slow", kind: "time-region", enabled: true, center: [-0.2, 0, 0], radius: 0.1, strength: 0.5 },
    { id: "fast", kind: "time-region", enabled: true, center: [0.6, 0, 0], radius: 0.1, strength: 2 }
  ];
  const localTimeProbe = await probeMaterial(timeRegions, { steps: 1, config: { dt: 1, drag: 1, globalForceMult: 0, strafePower: 0, energy: 0, restlessness: 0, mips: 0, anisoFollow: 0, flockAlign: 0, flockSeparate: 0, chemotaxis: 0, quorumStrength: 0, quorumArrest: 0, runTumble: 0, speciesForce: 0, predator: 0, alarm: 0, cyclicPursuit: 0, domainShape: 0 }, seedParticles: [-0.6, -0.2, 0.2, 0.6].map((x, cohort) => ({ position: [x, 0, 0], velocity: [0, 0, 0.02], cohort })) });
  report.localTime = localTimeProbe;
  console.log("LOCAL_TIME " + JSON.stringify(localTimeProbe));
  await save();
  const localZ = [0, 1, 2, 3].map(cohort => localTimeProbe?.activePositions?.find(p => p[3] === cohort)?.[2]);
  if (!localTimeProbe || localTimeProbe.activeAfter !== 4 || localZ.some(z => z === undefined || !Number.isFinite(z)) || Math.abs(localZ[0]) > 0.00001 || !(localZ[2] > 0) || Math.abs(localZ[1] / localZ[2] - 0.5) > 0.01 || Math.abs(localZ[3] / localZ[2] - 2) > 0.01) throw new Error("Local particle time regression");
  const source = { id: "source", kind: "emitter", center: [0,0,0], radius: 0.1, strength: 1, enabled: true, emittedCohort: 1 };
  const emitted = await probeMaterial([source], { initialPopulationFraction: 0, paintCohort: 1, steps: 1, config: { domainShape: 0, cohorts: 4 } });
  const obstructed = await probeMaterial([source, { id: "wall", kind: "solid-sphere", center: [0,0,0], radius: 0.25, strength: 0, enabled: true }], { initialPopulationFraction: 0, steps: 1, config: { domainShape: 0, cohorts: 4 } });
  const hazard = await probeMaterial([{ id: "hazard", kind: "hazard", center: [0,0,0], radius: 0.2, strength: 1, enabled: true }], { steps: 1, config: { domainShape: 0, cohorts: 4 }, seedParticles: [
    { position: [0,0,0], velocity: [0,0,0], cohort: 0 },
    { position: [0.7,0,0], velocity: [0,0,0], cohort: 1 }
  ] });
  report.sourcesAndHazards = { emitted, obstructed, hazard };
  console.log("WORLD_SOURCES_AND_HAZARDS " + JSON.stringify(report.sourcesAndHazards));
  await save();
  if (!emitted || emitted.activeBefore !== 0 || emitted.activeAfter !== emitted.sampleCount || emitted.paintedCohortCount !== emitted.activeAfter || !obstructed || obstructed.activeAfter !== 0 || !hazard || hazard.activeAfter !== 1 || hazard.activePositions?.[0]?.[3] !== 1) throw new Error("World source or hazard regression");
  const zeroRule = Array(80).fill(0);
  const lateralRule = zeroRule.slice();
  lateralRule[5] = 1;
  const genotypeProbe = await probeMaterial([], { steps: 1, config: { cohorts: 4, dt: 1, drag: 1, globalForceMult: 1, axialForce: 1, lateralForce: 1, strafePower: 0, symmetryAxes: 0, absoluteOrientation: 1, energy: 0, restlessness: 0, mips: 0, anisoFollow: 0, flockAlign: 0, flockSeparate: 0, chemotaxis: 0, quorumStrength: 0, quorumArrest: 0, runTumble: 0, speciesForce: 0, predator: 0, alarm: 0, cyclicPursuit: 0, domainShape: 0, cohortRules: [] }, stepConfig: { cohortRules: [{ cohort: 0, coefficients: zeroRule }, { cohort: 1, coefficients: lateralRule }, { cohort: 2, coefficients: lateralRule }] }, seedParticles: [0, 1, 2].map(cohort => ({ position: [0,0,0], velocity: [0,0,0.02], cohort })) });
  report.cohortRules = genotypeProbe;
  console.log("COHORT_RULES " + JSON.stringify(genotypeProbe));
  await save();
  const ruleSamples = [0,1,2].map(cohort => genotypeProbe?.activePositions?.find(p => p[3] === cohort));
  const velocityDelta = (a, b) => Math.hypot(a[4] - b[4], a[5] - b[5], a[6] - b[6]);
  if (!genotypeProbe || genotypeProbe.activeAfter !== 3 || ruleSamples.some(p => !p) || velocityDelta(ruleSamples[0], ruleSamples[1]) <= 0.0001 || velocityDelta(ruleSamples[1], ruleSamples[2]) > 0.00001) throw new Error("Authored cohort rule live-update regression");
  const traitConfig = { cohorts: 4, dt: 1, drag: 1, globalForceMult: 1, axialForce: 1, lateralForce: 1, strafePower: 0, symmetryAxes: 0, absoluteOrientation: 1, energy: 0, restlessness: 0, mips: 0, anisoFollow: 0, flockAlign: 0, flockSeparate: 0, chemotaxis: 0, quorumStrength: 0, quorumArrest: 0, runTumble: 0, speciesForce: 0, predator: 0, alarm: 0, cyclicPursuit: 0, domainShape: 0, cohortRules: [] };
  const traitProbe = await probeMaterial([], { steps: 1, config: traitConfig, stepConfig: { cohortRules: [{ cohort: 0, coefficients: lateralRule, traits: { globalForceMult: 0 } }, { cohort: 1, coefficients: lateralRule, traits: { globalForceMult: 1 } }, { cohort: 2, coefficients: lateralRule, traits: { globalForceMult: 1 } }] }, seedParticles: [0,1,2].map(cohort => ({ position: [0,0,0], velocity: [0,0,0.02], cohort })) });
  const depositProbe = async depositMass => probeMaterial([], { steps: 2, measureField: true, initialPopulationFraction: 0, config: { ...traitConfig, globalForceMult: 0, depositMass: 1 }, stepConfig: { cohortRules: [{ cohort: 0, coefficients: zeroRule, traits: { depositMass } }] }, seedParticles: [{ position: [0,0,0], velocity: [0,0,0.02], cohort: 0 }] });
  const silent = await depositProbe(0), emitting = await depositProbe(1);
  const dragProbe = await probeMaterial([], { steps: 1, config: traitConfig, stepConfig: { cohortRules: [{ cohort: 0, coefficients: zeroRule, traits: { drag: 0.5 } }, { cohort: 1, coefficients: zeroRule, traits: { drag: 1 } }, { cohort: 2, coefficients: zeroRule }] }, seedParticles: [0,1,2].map(cohort => ({ position: [0,0,0], velocity: [0,0,0.02], cohort })) });
  report.cohortTraits = { traitProbe, silent, emitting, dragProbe };
  console.log("COHORT_TRAITS " + JSON.stringify(report.cohortTraits));
  await save();
  const traitSamples = [0,1,2].map(cohort => traitProbe?.activePositions?.find(p => p[3] === cohort));
  const dragSamples = [0,1,2].map(cohort => dragProbe?.activePositions?.find(p => p[3] === cohort));
  if (!traitProbe || traitProbe.activeAfter !== 3 || traitSamples.some(p => !p) || velocityDelta(traitSamples[0], traitSamples[1]) <= 0.0001 || velocityDelta(traitSamples[1], traitSamples[2]) > 0.00001 || !silent || !emitting || silent.fieldDensitySum !== 0 || !(emitting.fieldDensitySum > 0) || !dragProbe || dragProbe.activeAfter !== 3 || dragSamples.some(p => !p) || Math.abs(dragSamples[0][6] - 0.01) > 0.00001 || Math.abs(dragSamples[1][6] - 0.02) > 0.00001 || velocityDelta(dragSamples[1], dragSamples[2]) > 0.00001) throw new Error("Independent cohort trait regression");
  const sensorProbe = await probeMaterial([], {
    config:{...traitConfig,globalForceMult:0,depositMass:1,sensorDistance:2,sensorAngle:0.25,sensorGain:1,cohortRules:[{cohort:0,coefficients:zeroRule,traits:{sensorDistance:2,sensorGain:1}},{cohort:1,coefficients:lateralRule,traits:{sensorDistance:3,sensorGain:0.5}}]},
    seedParticles:[{position:[0,0,0],velocity:[0,0,0.02],cohort:0},{position:[0.4,0,0],velocity:[0,0,0.02],cohort:1}], sensorProbes:[0,1,2]
  });
  const firstSensor=sensorProbe?.sensorReadings?.[0], secondSensor=sensorProbe?.sensorReadings?.[1];
  console.log("SENSOR_INSPECTION_RAW "+JSON.stringify(sensorProbe?.sensorReadings));
  const distanceOf=(tap,reading)=>Math.hypot(...tap.position.map((v,i)=>v-reading.position[i]));
  if (!firstSensor || !secondSensor || sensorProbe.sensorReadings[2]!==null ||
      !firstSensor.authoredRule || !secondSensor.authoredRule ||
      firstSensor.taps.length!==4 || secondSensor.taps.length!==4 ||
      firstSensor.taps.some(t=>Math.abs(distanceOf(t,firstSensor)-0.02)>0.00001) ||
      secondSensor.taps.some(t=>Math.abs(distanceOf(t,secondSensor)-0.03)>0.00001) ||
      Math.abs(firstSensor.sensorScaling-19.4275)>0.00001 || Math.abs(secondSensor.sensorScaling-19.4275/2)>0.00001 ||
      firstSensor.rule.flatMap(r=>[...r.frequency,...r.amplitude]).some(v=>v!==0) ||
      !secondSensor.rule.flatMap(r=>[...r.frequency,...r.amplitude]).some(v=>v!==0) ||
      !firstSensor.taps.some(t=>t.density>0) || firstSensor.force.some(v=>v!==0) || secondSensor.force.some(v=>v!==0)) throw new Error("Sensor geometry, authored coefficients, field sampling or vacant ID regression");
  report.sensorInspection={first:firstSensor,second:secondSensor};
  console.log("SENSOR_INSPECTION "+JSON.stringify(report.sensorInspection));
  await save();
  const metabolicConfig = { ...traitConfig, width: 64, height: 64, depth: 64, globalForceMult: 0, cohortRules: [{ cohort: 0, coefficients: zeroRule }], metabolism: { enabled: true, initialFood: 1, initialEnergy: 0.25, basalCost: 0, movementCost: 0, intake: 1, replenishment: 0 } };
  const fedSeeds = [0, 1].map(() => ({ position: [0,0,0], velocity: [0,0,0.001], cohort: 0 }));
  const foodOptions = { config: metabolicConfig, seedParticles: fedSeeds, initialPopulationFraction: 0, steps: 1, measureMetabolism: true };
  const fed = await probeMaterial([], foodOptions);
  const fedTwoSteps = await probeMaterial([], { ...foodOptions, settleSteps: 1 });
  const restoredFed = await probeMaterial([], { ...foodOptions, settleSteps: 1, snapshotRoundTrip: true });
  const starve = { ...metabolicConfig.metabolism, initialFood: 0, basalCost: 0.125, intake: 0 };
  const hungry = await probeMaterial([], { ...foodOptions, config: { ...metabolicConfig, metabolism: starve } });
  const starved = await probeMaterial([], { ...foodOptions, config: { ...metabolicConfig, metabolism: starve }, settleSteps: 1 });
  const replenished = await probeMaterial([], { ...foodOptions, seedParticles: [], config: { ...metabolicConfig, metabolism: { ...starve, replenishment: 0.125 } } });
  report.metabolism = { fed, fedTwoSteps, restoredFed, hungry, starved, replenished };
  console.log("RESOURCE_METABOLISM " + JSON.stringify(report.metabolism));
  await save();
  const u = 65536;
  if (!fed || fed.activeAfter !== 2 || fed.metabolismStats?.energyUnits !== 1.5 * u || fed.metabolismStats.foodUnits !== (64 ** 3 - 1) * u ||
      !hungry || hungry.metabolismStats?.energyUnits !== 0.25 * u || hungry.activeAfter !== 2 ||
      !starved || starved.activeAfter !== 0 || starved.metabolismStats?.energyUnits !== 0 ||
      !replenished || replenished.activeAfter !== 0 || replenished.metabolismStats?.foodUnits !== 64 ** 3 * 0.125 * u ||
      !fedTwoSteps || !restoredFed || JSON.stringify(fedTwoSteps.metabolismStats) !== JSON.stringify(restoredFed.metabolismStats) ||
      JSON.stringify(fedTwoSteps.activePositions) !== JSON.stringify(restoredFed.activePositions)) throw new Error("Resource metabolism or snapshot replay regression");
  const pinOptions = {
    ...foodOptions, seedParticles: [
      { position: [-0.3,0,-0.4], velocity: [0,0,0.02], cohort: 0, storedEnergy: 0.5, lifetime: 3 },
      { position: [0.4,0,0.3], velocity: [0,0,0.01], cohort: 1, storedEnergy: 0.125, lifetime: 0xffffffff }
    ],
    config: { ...metabolicConfig, metabolism: { ...starve, basalCost: 0, movementCost: 0 } },
    lifetimeProbes: [{ id: 0, serial: 3 }, { id: 0, serial: 2 }, { id: 1, serial: 0xffffffff }, { id: 2, serial: 1 }]
  };
  const pinProbe = await probeMaterial([], pinOptions);
  const pinReplay = await probeMaterial([], { ...pinOptions, snapshotRoundTrip: true, lifetimeProbes: [{ id: 0, serial: 3, originalEpoch: true }, { id: 0, serial: 3 }] });
  const pinDeath = await probeMaterial([], { ...pinOptions, config: { ...pinOptions.config, metabolism: { ...pinOptions.config.metabolism, basalCost: 1 } } });
  const observed = pinProbe?.lifetimeProbes?.[0];
  if (!observed || observed.particle.id !== 0 || observed.lifetime.lifetime !== 3 || observed.particle.position[2] > -0.37 || observed.particle.position[2] < -0.39 ||
      pinProbe.lifetimeProbes.slice(1).some(Boolean) || pinReplay?.lifetimeProbes?.[0] !== null || pinReplay?.lifetimeProbes?.[1]?.lifetime.lifetime !== 3 ||
      !pinDeath?.lifetimeProbes || pinDeath.lifetimeProbes.some(Boolean)) throw new Error("Lifetime tracking matched a stale, dead, saturated, or restored identity");
  report.lifetimeTracking = { observed, rejected: pinProbe.lifetimeProbes.slice(1), replay: pinReplay.lifetimeProbes, death: pinDeath.lifetimeProbes };
  console.log("LIFETIME_TRACKING " + JSON.stringify(report.lifetimeTracking));
  await save();
  const dormantSettings = { ...starve, initialEnergy: 0.5, basalCost: 0.125, movementCost: 0.5, dormancyThreshold: 0.25, dormancyMotionRate: 0, dormancyBasalRate: 0.5 };
  const dormantSeeds = [
    { position: [-0.2,0,0], velocity: [0,0,0.02], cohort: 0, storedEnergy: 0.125 },
    { position: [0.2,0,0], velocity: [0,0,0.02], cohort: 0, storedEnergy: 0.75 }
  ];
  const dormantOptions = { ...foodOptions, seedParticles: dormantSeeds, config: { ...metabolicConfig, metabolism: dormantSettings } };
  const dormant = await probeMaterial([], dormantOptions);
  const slowed = await probeMaterial([], { ...dormantOptions, config: { ...dormantOptions.config, metabolism: { ...dormantSettings, dormancyMotionRate: 0.5 } } });
  const wakeOptions = { ...dormantOptions, config: { ...dormantOptions.config, metabolism: { ...dormantSettings, initialFood: 1, basalCost: 0, movementCost: 0, intake: 0.5 } } };
  const waking = await probeMaterial([], wakeOptions);
  const awakened = await probeMaterial([], { ...wakeOptions, settleSteps: 1 });
  const wakingReplay = await probeMaterial([], { ...wakeOptions, settleSteps: 1, snapshotRoundTrip: true });
  await setFlags({ ...defaults, texture: false });
  const bufferDormant = await probeMaterial([], dormantOptions);
  await setFlags(defaults);
  const ecologyDormant = await probeMaterial([], { ...dormantOptions, config: { ...dormantOptions.config, speciesForce: 0.1 } });
  const bondDormant = await probeMaterial([], { ...dormantOptions, seedParticles: [
    { ...dormantSeeds[0], position: [-0.05,0,0], lifetime: 1 },
    { ...dormantSeeds[1], position: [0.05,0,0], parentSeedIndex: 0, parentLifetime: 1 }
  ], config: { ...dormantOptions.config, metabolism: { ...dormantSettings, basalCost: 0, movementCost: 0, bondStrength: 1, bondRestLength: 0.025, bondRange: 0.15 } } });
  const sorted = p => p?.activePositions?.slice().sort((a,b) => a[0]-b[0]);
  const near = (value, expected) => Math.abs(value-expected) < 0.00001;
  const frozen = sorted(dormant), halfMotion = sorted(slowed), firstWake = sorted(waking), secondWake = sorted(awakened), ecologyMotion = sorted(ecologyDormant), dormantBondMotion = sorted(bondDormant);
  if (!frozen || frozen.length !== 2 || !near(frozen[0][2],0) || !near(frozen[1][2],0.02) || !near(frozen[0][6],0.02) ||
      dormant.metabolismStats?.lifetimes?.find(l => l.slotId === 0)?.energyUnits !== u/16 ||
      !halfMotion || !near(halfMotion[0][2],0.01) || !near(halfMotion[1][2],0.02) ||
      !firstWake || !near(firstWake[0][2],0) || waking.metabolismStats?.lifetimes?.find(l => l.slotId === 0)?.energyUnits !== 0.625*u ||
      !secondWake || !near(secondWake[0][2],0.02) || !near(secondWake[1][2],0.04) ||
      JSON.stringify(awakened.activePositions) !== JSON.stringify(wakingReplay?.activePositions) ||
      JSON.stringify(awakened.metabolismStats) !== JSON.stringify(wakingReplay?.metabolismStats) ||
      JSON.stringify(dormant.activePositions) !== JSON.stringify(bufferDormant?.activePositions) ||
      JSON.stringify(dormant.metabolismStats) !== JSON.stringify(bufferDormant?.metabolismStats) ||
      !ecologyMotion || !near(ecologyMotion[0][2],0) || ecologyMotion[1][2] < 0.01 ||
      !dormantBondMotion || dormantBondMotion.some(p => !near(p[4],0))) throw new Error("Energy-dependent dormancy, wake, sensing backend, bond interaction or replay regression");
  report.dormancy = { dormant, slowed, waking, awakened, wakingReplay, bufferDormant, ecologyDormant, bondDormant };
  console.log("DORMANCY " + JSON.stringify(report.dormancy));
  await save();
  const cycleOptions = { ...foodOptions, seedParticles: [], config: { ...metabolicConfig, metabolism: { ...starve, replenishment: 0.125, replenishmentCycleAmplitude: 1, replenishmentCyclePeriod: 4 } } };
  const cycleTwo = await probeMaterial([], { ...cycleOptions, steps: 2 });
  const cycleFour = await probeMaterial([], { ...cycleOptions, steps: 2, settleSteps: 2 });
  const cycleReplay = await probeMaterial([], { ...cycleOptions, steps: 2, settleSteps: 2, snapshotRoundTrip: true });
  const constantFood = await probeMaterial([], { ...cycleOptions, steps: 4, config: { ...cycleOptions.config, metabolism: { ...cycleOptions.config.metabolism, replenishmentCycleAmplitude: 0 } } });
  if (!cycleTwo || !cycleFour || !cycleReplay || !constantFood ||
      cycleTwo.metabolismStats?.foodUnits !== 64**3 * 0.1875*u ||
      cycleFour.metabolismStats?.foodUnits !== 64**3 * 0.25*u ||
      constantFood.metabolismStats?.foodUnits !== 64**3 * 0.5*u ||
      JSON.stringify(cycleFour.metabolismStats) !== JSON.stringify(cycleReplay.metabolismStats)) throw new Error("Seasonal food replenishment or snapshot phase replay regression");
  report.replenishmentCycle = { two: cycleTwo.metabolismStats, four: cycleFour.metabolismStats, replay: cycleReplay.metabolismStats, constant: constantFood.metabolismStats };
  console.log("REPLENISHMENT_CYCLE " + JSON.stringify(report.replenishmentCycle));
  await save();
  const diffusionOptions = { ...foodOptions, config: { ...metabolicConfig, metabolism: { ...metabolicConfig.metabolism, diffusion: 1 } } };
  const spread = await probeMaterial([], diffusionOptions);
  const spreadNext = await probeMaterial([], { ...diffusionOptions, settleSteps: 1 });
  const spreadRestored = await probeMaterial([], { ...diffusionOptions, settleSteps: 1, snapshotRoundTrip: true });
  report.resourceDiffusion = { without: fed.metabolismStats, spread: spread?.metabolismStats, spreadNext: spreadNext?.metabolismStats, spreadRestored: spreadRestored?.metabolismStats };
  console.log("RESOURCE_DIFFUSION " + JSON.stringify(report.resourceDiffusion));
  await save();
  if (!spread || spread.metabolismStats?.foodUnits !== fed.metabolismStats.foodUnits || spread.metabolismStats.minFoodUnits !== 0.875 * u || spread.metabolismStats.depletedVoxels !== 0 || fed.metabolismStats.minFoodUnits !== 0 || fed.metabolismStats.depletedVoxels !== 1 || spread.metabolismStats.energyUnits !== fed.metabolismStats.energyUnits || !spreadNext || !spreadRestored || JSON.stringify(spreadNext.metabolismStats) !== JSON.stringify(spreadRestored.metabolismStats)) throw new Error("Conservative food diffusion or snapshot replay regression");
  const reproductiveSettings = { enabled: true, initialFood: 0, initialEnergy: 0.75, basalCost: 0, movementCost: 0, intake: 0, replenishment: 0, reproduction: true, reproductionThreshold: 0.5, offspringEnergy: 0.25 };
  const birthConfig = { ...metabolicConfig, cohortRules: [{ cohort: 2, coefficients: zeroRule }], metabolism: reproductiveSettings };
  const birthOptions = { ...foodOptions, config: birthConfig, seedParticles: [{ position: [0,0,0], velocity: [0,0,0.001], cohort: 2 }] };
  const genomeSettings={...reproductiveSettings,behavioralGenomes:true,genomeMutationProbability:0,sensorAdaptation:1,sensorMemoryRetention:1};
  const gene={seed:123456,packed:0xc0a08040,memory:0.5};
  const geneOptions={...birthOptions,config:{...birthConfig,metabolism:genomeSettings},seedParticles:[{...birthOptions.seedParticles[0],storedEnergy:0.75,genome:gene}],measureMetabolism:true};
  const inherited=await probeMaterial([],geneOptions);
  const mutated=await probeMaterial([],{...geneOptions,config:{...geneOptions.config,metabolism:{...genomeSettings,genomeMutationProbability:1,genomeMutationMagnitude:1}}});
  const inheritedNext=await probeMaterial([],{...geneOptions,settleSteps:1});
  const inheritedReplay=await probeMaterial([],{...geneOptions,settleSteps:1,snapshotRoundTrip:true});
  const parent=inherited?.metabolismStats?.lifetimes?.find(l=>l.generation===0)?.behavioralGenome;
  const child=inherited?.metabolismStats?.lifetimes?.find(l=>l.generation===1)?.behavioralGenome;
  const mutant=mutated?.metabolismStats?.lifetimes?.find(l=>l.generation===1)?.behavioralGenome;
  if(!parent||!child||!mutant||JSON.stringify({...parent,sensorMemory:0})!==JSON.stringify(child)||child.seed!==gene.seed||child.sensorMemory!==0||parent.sensorMemory!==0.5||JSON.stringify(mutant)===JSON.stringify(child)||JSON.stringify(inheritedNext?.metabolismStats)!==JSON.stringify(inheritedReplay?.metabolismStats))throw new Error("Behavioral genome inheritance, mutation, memory reset or replay regression");
  const individualGenes=await probeMaterial([],{
    ...geneOptions,
    config:{...geneOptions.config,sensorDistance:2,sensorGain:1,metabolism:{...genomeSettings,reproduction:false}},
    seedParticles:[{position:[-0.4,0,0],velocity:[0,0,0.02],cohort:2,storedEnergy:0.5,genome:gene},{position:[0.4,0,0],velocity:[0,0,0.02],cohort:2,storedEnergy:0.5,genome:{seed:123456,packed:0x80808080,memory:0}}],
    sensorProbes:[0,1]
  });
  const g1=individualGenes?.sensorReadings?.[0],g2=individualGenes?.sensorReadings?.[1];
  const distance=(tap,reading)=>Math.hypot(...tap.position.map((v,i)=>v-reading.position[i]));
  if(!g1||!g2||g1.cohort!==g2.cohort||Math.abs(g1.sensorScaling-19.4275/1.5)>1e-4||Math.abs(g2.sensorScaling-19.4275)>1e-4||g1.taps.some(t=>Math.abs(distance(t,g1)-0.015)>1e-5)||g2.taps.some(t=>Math.abs(distance(t,g2)-0.02)>1e-5)||JSON.stringify(g1.rule)===JSON.stringify(g2.rule))throw new Error("Independent lifetime rule, range or memory adaptation regression");
  report.behavioralGenomes={parent,child,mutant,individualGenes:individualGenes.sensorReadings};
  console.log("BEHAVIORAL_GENOMES "+JSON.stringify(report.behavioralGenomes));
  await save();
  const born = await probeMaterial([], birthOptions);
  const birthsDisabled = await probeMaterial([], { ...birthOptions, config: { ...birthConfig, metabolism: { ...reproductiveSettings, reproduction: false } } });
  const insufficient = await probeMaterial([], { ...birthOptions, config: { ...birthConfig, metabolism: { ...reproductiveSettings, reproductionThreshold: 0.9 } } });
  const nextBirth = await probeMaterial([], { ...birthOptions, settleSteps: 1 });
  const replayBirth = await probeMaterial([], { ...birthOptions, settleSteps: 1, snapshotRoundTrip: true });
  const full = await probeMaterial([], { ...birthOptions, seedParticles: undefined, initialPopulationFraction: 1 });
  report.reproduction = { born, birthsDisabled, insufficient, nextBirth, replayBirth, full: { activeAfter: full?.activeAfter, energyUnits: full?.metabolismStats?.energyUnits } };
  console.log("ENERGY_REPRODUCTION " + JSON.stringify(report.reproduction));
  await save();
  const bornEnergy = born?.metabolismStats?.nonzeroEnergy?.slice().sort((a,b) => a-b);
  if (!born || born.activeAfter !== 2 || born.activePositions?.some(p => p[3] !== 2) || JSON.stringify(bornEnergy) !== JSON.stringify([0.25*u, 0.5*u]) ||
      !birthsDisabled || birthsDisabled.activeAfter !== 1 || birthsDisabled.metabolismStats?.energyUnits !== 0.75*u ||
      !insufficient || insufficient.activeAfter !== 1 || insufficient.metabolismStats?.energyUnits !== 0.75*u ||
      !nextBirth || !replayBirth || nextBirth.metabolismStats?.energyUnits !== 0.75*u ||
      JSON.stringify(nextBirth.metabolismStats) !== JSON.stringify(replayBirth.metabolismStats) ||
      JSON.stringify(nextBirth.activePositions) !== JSON.stringify(replayBirth.activePositions) ||
      !full || full.activeAfter !== 8192 || full.metabolismStats?.energyUnits !== 8192*0.75*u) throw new Error("Energy-funded reproduction or replay regression");
  const contactSettings={...reproductiveSettings,reproduction:false,contactBondStrength:1,contactFormationRange:0.08,contactRestLength:0.02,contactBreakRange:0.1};
  const contactOptions={...birthOptions,config:{...birthConfig,metabolism:contactSettings},seedParticles:[
    {position:[0.05,0.02,0.02],velocity:[0,0,0.001],cohort:2,storedEnergy:0.5},
    {position:[0.09,0.02,0.02],velocity:[0,0,0.001],cohort:2,storedEnergy:0.5}
  ]};
  const contact=await probeMaterial([],contactOptions);
  const contactReplay=await probeMaterial([],{...contactOptions,settleSteps:1,snapshotRoundTrip:true});
  const contactControl=await probeMaterial([],{...contactOptions,settleSteps:1});
  const contactLives=contact?.metabolismStats?.lifetimes;
  const contactVel=contact?.activePositions?.slice().sort((a,b)=>a[0]-b[0]);
  if(!contactLives||contactLives.length!==2||contactLives.some(l=>l.parentSlotId!==null)||contactLives[0].contactBond?.partnerSlotId!==contactLives[1].slotId||contactLives[1].contactBond?.partnerSlotId!==contactLives[0].slotId||!contactVel||contactVel[0][4]<0.019||contactVel[1][4]>-0.019||Math.abs(contactVel[0][4]+contactVel[1][4])>1e-6||JSON.stringify(contactReplay?.metabolismStats)!==JSON.stringify(contactControl?.metabolismStats)||JSON.stringify(contactReplay?.activePositions)!==JSON.stringify(contactControl?.activePositions))throw new Error("Non-kin reciprocal contact or replay regression");
  const ruptureOptions={...contactOptions,config:{...contactOptions.config,metabolism:{...contactSettings,contactBondStrength:0.0001,contactRestLength:0.04,contactBreakRange:0.09}},seedParticles:[
    {...contactOptions.seedParticles[0],position:[0.065,0.02,0.02],velocity:[-0.005,0,0.001]},
    {...contactOptions.seedParticles[1],position:[0.095,0.02,0.02],velocity:[0.005,0,0.001]}
  ]};
  const formed=await probeMaterial([],ruptureOptions);
  const persisted=await probeMaterial([],{...ruptureOptions,settleSteps:4});
  const ruptured=await probeMaterial([],{...ruptureOptions,settleSteps:8});
  if(!formed?.metabolismStats?.lifetimes?.every(l=>l.contactBond)||!persisted?.metabolismStats?.lifetimes?.every(l=>l.contactBond)||ruptured?.metabolismStats?.lifetimes?.some(l=>l.contactBond))throw new Error("Contact persistence and rupture regression");
  const encounterSettings={...reproductiveSettings,reproduction:false,predationRate:0.25,predationRange:0.1};
  const encounterOptions={...birthOptions,config:{...birthConfig,metabolism:encounterSettings},seedParticles:[
    {position:[0.015,0.02,0.02],velocity:[0,0,0],cohort:0,storedEnergy:0.25},
    {position:[0.035,0.02,0.02],velocity:[0,0,0],cohort:1,storedEnergy:0.5}
  ]};
  const encounter=await probeMaterial([],encounterOptions);
  const killed=await probeMaterial([],{...encounterOptions,settleSteps:1});
  const replayEncounter=await probeMaterial([],{...encounterOptions,settleSteps:1,snapshotRoundTrip:true});
  const separated=await probeMaterial([],{...encounterOptions,seedParticles:[encounterOptions.seedParticles[0],{...encounterOptions.seedParticles[1],position:[0.5,0.02,0.02]}]});
  const energies=r=>r?.metabolismStats?.lifetimes?.map(l=>l.energyUnits).sort((a,b)=>a-b);
  if(JSON.stringify(energies(encounter))!==JSON.stringify([16384,32768])||JSON.stringify(energies(killed))!==JSON.stringify([49152])||JSON.stringify(killed?.metabolismStats)!==JSON.stringify(replayEncounter?.metabolismStats)||JSON.stringify(energies(separated))!==JSON.stringify([16384,32768]))throw new Error("Predation transfer, death, range or replay regression");
  const specialization=await probeMaterial([],{...encounterOptions,config:{...birthConfig,metabolism:{...reproductiveSettings,reproduction:false,differentiationThreshold:0.6,differentiationHysteresis:0.1}},seedParticles:[
    {...encounterOptions.seedParticles[0],storedEnergy:0.8},
    {...encounterOptions.seedParticles[1],storedEnergy:0.2}
  ]});
  if(specialization?.activePositions?.length!==2||specialization.activePositions[0][3]!==1||specialization.activePositions[1][3]!==0||specialization.metabolismStats?.lifetimes?.some(l=>l.lifetime!==1))throw new Error("Reversible cohort differentiation regression");
  report.predation={encounter,killed,replay:replayEncounter,separated,specialization};
  console.log("PREDATION_DIFFERENTIATION "+JSON.stringify(report.predation));
  report.contactBonds={contact,formed,persisted,ruptured,replay:contactReplay};
  console.log("CONTACT_BONDS "+JSON.stringify(report.contactBonds));
  await save();
  const bondConfig = { ...birthConfig, metabolism: { ...reproductiveSettings, bondStrength: 1, bondRestLength: 0.025, bondRange: 0.15 } };
  const bondOptions = { ...birthOptions, config: bondConfig };
  const bonded = await probeMaterial([], bondOptions);
  const bondedNext = await probeMaterial([], { ...bondOptions, settleSteps: 1 });
  const bondedReplay = await probeMaterial([], { ...bondOptions, settleSteps: 1, snapshotRoundTrip: true });
  const unrelated = await probeMaterial([], { ...bondOptions, config: { ...bondConfig, metabolism: { ...bondConfig.metabolism, reproduction: false } }, seedParticles: Array.from({ length: 2 }, () => ({ position: [0,0,0], velocity: [0,0,0.001], cohort: 2 })) });
  const tetherProbe = (strength, range, parentSerial, distance = 0.1) => probeMaterial([], {
    ...bondOptions,
    config: { ...bondConfig, metabolism: { ...bondConfig.metabolism, reproduction: false, bondStrength: strength, bondRange: range } },
    seedParticles: [
      { position: [-distance/2,0,0], velocity: [0,0,0.001], cohort: 2, storedEnergy: 0.5, lifetime: parentSerial },
      { position: [distance/2,0,0], velocity: [0,0,0.001], cohort: 2, storedEnergy: 0.5, parentSeedIndex: 0, parentLifetime: 1 }
    ]
  });
  const tethered = await tetherProbe(1, 0.15, 1);
  const tetherDisabled = await tetherProbe(0, 0.15, 1);
  const staleParent = await tetherProbe(1, 0.15, 2);
  const outsideRange = await tetherProbe(1, 0.05, 1);
  const compressed = await tetherProbe(1, 0.15, 1, 0.01);
  const orderedPositions = probe => probe?.activePositions?.slice().sort((a,b) => a[0]-b[0]);
  const stretched = orderedPositions(tethered), resting = orderedPositions(tetherDisabled), squeezed = orderedPositions(compressed);
  if (!stretched || stretched.length !== 2 || !resting || resting.length !== 2 || !squeezed || squeezed.length !== 2 ||
      stretched[0][4] < 0.01 || stretched[1][4] > -0.01 || Math.abs(stretched[0][4]+stretched[1][4]) > 0.00001 ||
      squeezed[0][4] >= -0.001 || squeezed[1][4] <= 0.001 ||
      JSON.stringify(orderedPositions(staleParent)) !== JSON.stringify(resting) ||
      JSON.stringify(orderedPositions(outsideRange)) !== JSON.stringify(resting)) throw new Error("Lineage spring stretch, compression, stale lifetime or range regression");
  const bondVelocities = bonded?.activePositions?.map(p => p.slice(4,7));
  const baselineVelocities = born.activePositions?.map(p => p.slice(4,7));
  if (!bonded || bonded.activeAfter !== 2 || bonded.metabolismStats?.energyUnits !== born.metabolismStats.energyUnits ||
      !bondVelocities || bondVelocities.length !== 2 || !baselineVelocities || baselineVelocities.length !== 2 ||
      Math.hypot(...bondVelocities[0].map((v,i) => v-bondVelocities[1][i])) < 0.02 ||
      Math.hypot(...bondVelocities[0].map((v,i) => v+bondVelocities[1][i]-baselineVelocities[0][i]-baselineVelocities[1][i])) > 0.00001 ||
      !unrelated || unrelated.activeAfter !== 2 || unrelated.activePositions?.some(p => Math.abs(p[4]) > 0.00001 || Math.abs(p[5]) > 0.00001 || Math.abs(p[6]-0.001) > 0.00001) ||
      !bondedNext || !bondedReplay || JSON.stringify(bondedNext.activePositions) !== JSON.stringify(bondedReplay.activePositions) ||
      JSON.stringify(bondedNext.metabolismStats) !== JSON.stringify(bondedReplay.metabolismStats)) throw new Error("Lineage spring momentum, unrelated founders or snapshot replay regression");
  report.lineageBonds = { bonded, bondedNext, bondedReplay, unrelated, tethered, tetherDisabled, staleParent, outsideRange, compressed };
  console.log("LINEAGE_BONDS " + JSON.stringify(report.lineageBonds));
  await save();
  const turnover = [fed, starved, born, nextBirth, replayBirth].map(probe => probe.metabolismStats);
  if (JSON.stringify(turnover.map(s => [s.recordedStarts,s.recordedEnds,s.energized])) !== JSON.stringify([["2","0",2],["2","2",0],["2","0",2],["3","0",3],["3","0",3]]) ||
      turnover.some(s => s.untrackedLiving !== 0 || s.energyHistogram.reduce((a,b) => a+b,0) !== s.energized || s.foodHistogram.reduce((a,b) => a+b,0) !== s.voxelCount)) throw new Error("Population turnover or resource histogram regression");
  report.populationTelemetry = turnover.map(s => ({ tick: s.tick, starts: s.recordedStarts, ends: s.recordedEnds, living: s.energized, energyHistogram: s.energyHistogram, foodHistogram: s.foodHistogram }));
  console.log("POPULATION_TELEMETRY " + JSON.stringify(report.populationTelemetry));
  await save();
  const founding = born?.metabolismStats?.lifetimes?.find(l => l.generation === 0);
  const offspring = born?.metabolismStats?.lifetimes?.find(l => l.generation === 1);
  const secondGeneration = nextBirth?.metabolismStats?.lifetimes;
  if (!founding || !offspring || founding.lifetime !== 1 || offspring.lifetime !== 1 ||
      founding.parentSlotId !== null || offspring.parentSlotId !== founding.slotId || offspring.parentLifetime !== founding.lifetime ||
      born.metabolismStats.descendants !== 1 || born.metabolismStats.maxGeneration !== 1 ||
      !secondGeneration || secondGeneration.length !== 3 || nextBirth.metabolismStats.descendants !== 2 ||
      !secondGeneration.filter(l => l.generation === 1).every(l => l.parentSlotId === founding.slotId && l.parentLifetime === founding.lifetime) ||
      starved.metabolismStats.lifetimes.length !== 0) throw new Error("Lifetime lineage or founder identity regression");
  report.lineage = { founding, offspring, secondGeneration };
  console.log("LIFETIME_LINEAGE " + JSON.stringify(report.lineage));
  await save();
  const hashActivity = value => {
    const state = (Math.imul(value, 747796405) + 2891336453) >>> 0;
    const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
    return ((word >>> 22) ^ word) >>> 0;
  };
  const mutationSettings = { ...reproductiveSettings, mutationProbability: 1, mutationMagnitude: 1 };
  const mutationOptions = { ...birthOptions, config: { ...birthConfig, metabolism: mutationSettings } };
  const mutated = await probeMaterial([], mutationOptions);
  const inherited = await probeMaterial([], { ...mutationOptions, settleSteps: 1, snapshotRoundTrip: true });
  const mutationReplay = await probeMaterial([], { ...mutationOptions, settleSteps: 1 });
  const mutantFounder = mutated?.metabolismStats?.lifetimes?.find(l => l.generation === 0);
  const mutantChild = mutated?.metabolismStats?.lifetimes?.find(l => l.generation === 1);
  const rand = mutantChild ? hashActivity((mutantChild.slotId ^ hashActivity(mutantChild.lifetime) ^ hashActivity(0)) >>> 0) : 0;
  const expectedActivity = (1024 + hashActivity(rand) % 1025 - 512) / 1024;
  if (!mutantFounder || !mutantChild || mutantFounder.metabolicActivity !== 1 ||
      mutantChild.metabolicActivity !== expectedActivity || mutantChild.metabolicActivity === 1 ||
      mutated.metabolismStats.energyUnits !== 0.75*u || born.metabolismStats.lifetimes.some(l => l.metabolicActivity !== 1) ||
      !inherited || !mutationReplay || JSON.stringify(inherited.metabolismStats) !== JSON.stringify(mutationReplay.metabolismStats)) throw new Error("Inherited metabolic mutation or snapshot replay regression");
  report.inheritedActivity = { mutated: mutated.metabolismStats, inherited: inherited.metabolismStats, expectedActivity };
  console.log("INHERITED_ACTIVITY " + JSON.stringify(report.inheritedActivity));
  await save();
  const selectionSettings = { ...reproductiveSettings, initialEnergy: 0.5, initialFood: 1, basalCost: 0.125, intake: 0.25, replenishment: 1, reproductionThreshold: 0.75, offspringEnergy: 0.25, mutationProbability: 0 };
  const selectionSeeds = flip => Array.from({ length: 8 }, (_, i) => ({
    position: [-0.7 + 0.2*i, 0, 0], velocity: [0,0,0], cohort: 0,
    metabolicActivity: (i % 2 === 0) !== flip ? 0.5 : 1.5, storedEnergy: 0.5
  }));
  const selectionProbe = (rich, flip, steps, snapshotRoundTrip = false) => probeMaterial([], {
    ...foodOptions, steps: 1, settleSteps: steps - 1, snapshotRoundTrip,
    config: { ...metabolicConfig, metabolism: { ...selectionSettings, initialFood: rich ? 1 : 0, replenishment: rich ? 1 : 0 } },
    seedParticles: selectionSeeds(flip)
  });
  const summarizeSelection = probe => {
    const lifetimes = probe?.metabolismStats?.lifetimes ?? [];
    const bins = probe?.metabolismStats?.activityHistogram;
    if (!bins || bins.length !== 10 || bins.reduce((sum, count) => sum + count, 0) !== lifetimes.length || bins[0] + bins[9] !== lifetimes.length) throw new Error("Selection histogram count mismatch");
    return { population: lifetimes.length, low: lifetimes.filter(l => l.metabolicActivity === 0.5).length, high: lifetimes.filter(l => l.metabolicActivity === 1.5).length, maxGeneration: probe?.metabolismStats?.maxGeneration, meanActivity: probe?.metabolismStats?.meanActivity, energy: probe?.metabolismStats?.energyUnits };
  };
  const trials = [];
  for (const flip of [false, true]) {
    const rich = await selectionProbe(true, flip, 8);
    const scarce = await selectionProbe(false, flip, 5);
    const replay = await selectionProbe(true, flip, 8, true);
    trials.push({ flip, rich: summarizeSelection(rich), scarce: summarizeSelection(scarce), replay: summarizeSelection(replay) });
    if (!rich || !scarce || !replay || JSON.stringify(rich.metabolismStats) !== JSON.stringify(replay.metabolismStats)) throw new Error("Selection trial snapshot replay mismatch");
  }
  report.naturalSelection = { initial: { low: 4, high: 4, meanActivity: 1 }, trials };
  console.log("NATURAL_SELECTION " + JSON.stringify(report.naturalSelection));
  await save();
  if (trials.some(t => t.rich.high <= t.rich.low || t.rich.high <= 4 || t.rich.maxGeneration < 2 || t.scarce.high !== 0 || t.scarce.low !== 4 || t.scarce.meanActivity !== 0.5)) throw new Error("Controlled selection or multigeneration inheritance regression");
  const regionConfig = { ...metabolicConfig, depositMass: 0, metabolism: { ...metabolicConfig.metabolism, initialFood: 0, intake: 0, replenishment: 0 } };
  const regionOptions = { ...foodOptions, config: regionConfig, seedParticles: [], measureField: true };
  const sourceRegion = { id: "food-source", kind: "food-source", center: [1/64,1/64,1/64], radius: 0.02, shape: "box", halfExtents: [0.05,0.02,0.02], rotation: [0,0,Math.PI/2], strength: 0.5, enabled: true };
  const sinkRegion = { id: "food-sink", kind: "food-sink", center: [1/64,3/64,1/64], radius: 0.02, strength: 0.25, enabled: true };
  const regionsOnly = await probeMaterial([sourceRegion], regionOptions);
  const regionsCombined = await probeMaterial([sourceRegion, sinkRegion], { ...regionOptions, foodSliceProbes: [
    { axis: "x", fraction: 32/63 }, { axis: "y", fraction: 33/63 }, { axis: "z", fraction: 32/63 }, { axis: "z", fraction: 0 }
  ] });
  const regionsReversed = await probeMaterial([sinkRegion, sourceRegion], regionOptions);
  const regionsDisabled = await probeMaterial([{ ...sourceRegion, enabled: false }, sinkRegion], regionOptions);
  const regionsReplay = await probeMaterial([sourceRegion, sinkRegion], { ...regionOptions, settleSteps: 1, snapshotRoundTrip: true });
  const regionsTwo = await probeMaterial([sourceRegion, sinkRegion], { ...regionOptions, settleSteps: 1 });
  const regionSummary = p => ({ stock: p?.metabolismStats?.foodUnits, depleted: p?.metabolismStats?.depletedVoxels, active: p?.activeAfter, trail: p?.fieldDensitySum });
  report.foodRegions = { source: regionSummary(regionsOnly), combined: regionSummary(regionsCombined), reversed: regionSummary(regionsReversed), disabled: regionSummary(regionsDisabled), twoSteps: regionSummary(regionsTwo), replay: regionSummary(regionsReplay) };
  console.log("FOOD_REGIONS " + JSON.stringify(report.foodRegions));
  await save();
  if (!regionsOnly || regionsOnly.metabolismStats?.foodUnits !== 1.5*u || regionsOnly.metabolismStats.depletedVoxels !== 64**3 - 3 ||
      !regionsCombined || regionsCombined.metabolismStats?.foodUnits !== 1.25*u ||
      !regionsReversed || regionsReversed.metabolismStats?.foodUnits !== 1.25*u ||
      !regionsDisabled || regionsDisabled.metabolismStats?.foodUnits !== 0 ||
      !regionsTwo || regionsTwo.metabolismStats?.foodUnits !== 2.5*u ||
      !regionsReplay || JSON.stringify(regionsTwo.metabolismStats) !== JSON.stringify(regionsReplay.metabolismStats) ||
      [regionsOnly, regionsCombined, regionsReversed, regionsDisabled, regionsTwo, regionsReplay].some(p => p.activeAfter !== 0 || p.fieldDensitySum !== 0)) throw new Error("Spatial food region, rotated geometry, net accounting or replay regression");
  const slices = regionsCombined.foodSlices?.map(slice => ({
    axis: slice.axis, index: slice.index, width: slice.width, height: slice.height, depth: slice.depth, tick: slice.tick,
    nonzero: slice.values.flatMap((value, i) => value ? [[i % slice.width, Math.floor(i / slice.width), value]] : [])
  }));
  if (!slices || slices.length !== 4 || slices.some(s => s.width !== 64 || s.height !== 64 || s.depth !== 64 || s.tick !== 1) ||
      JSON.stringify(slices.map(s => [s.axis,s.index,s.nonzero])) !== JSON.stringify([
        ["x",32,[[32,31,u/2],[32,32,u/2],[32,33,u/4]]],
        ["y",33,[[32,32,u/4]]],
        ["z",32,[[32,31,u/2],[32,32,u/2],[32,33,u/4]]],
        ["z",0,[]]
      ])) throw new Error("Orthogonal food slice orientation or voxel stock regression");
  report.foodSlices = slices;
  console.log("FOOD_SLICES " + JSON.stringify(slices));
  await save();
  const labSettings = { seed: 42, ticks: 12, sampleEvery: 3, mutationA: 0, mutationB: 1, magnitude: 1, initialFood: 1, replenishment: 0.1 };
  const lab = await page.evaluate(s => window.__lifesimEvolutionProbe(s), labSettings);
  const controlLab = await page.evaluate(s => window.__lifesimEvolutionProbe(s), { ...labSettings, mutationB: 0 });
  report.evolutionLab = { lab, controlLab };
  console.log("EVOLUTION_LAB " + JSON.stringify(report.evolutionLab));
  await save();
  const { a, b } = lab.comparison;
  if (!lab.liveWorldPreserved || !controlLab.liveWorldPreserved ||
      JSON.stringify(a.samples[0]) !== JSON.stringify(b.samples[0]) ||
      a.samples[0].population !== 16 || a.samples.at(-1).tick !== 12 ||
      a.samples.at(-1).population <= 16 || b.samples.at(-1).descendants <= 0 ||
      JSON.stringify(a.samples) === JSON.stringify(b.samples) ||
      JSON.stringify(controlLab.comparison.a.samples) !== JSON.stringify(controlLab.comparison.b.samples) ||
      JSON.stringify(controlLab.comparison.a.samples) !== JSON.stringify(a.samples) ||
      [a, b].some(trial => trial.samples.some(s => s.histogram.reduce((x,y) => x+y,0) !== s.population || s.energyHistogram.reduce((x,y) => x+y,0) !== s.population || s.foodHistogram.reduce((x,y) => x+y,0) !== 32**3 || BigInt(s.recordedStarts) - BigInt(s.recordedEnds) !== BigInt(s.population)))) throw new Error("Isolated evolution laboratory, paired controls or live-world preservation regression");
  report.pageErrors = errors;
  if (errors.length) report.failures.push("Page errors occurred");
  if (report.failures.length) throw new Error(report.failures.join("; "));
} catch (error) {
  report.failures.push(String(error));
  throw error;
} finally {
  report.finished = new Date().toISOString();
  await save();
  await browser?.close();
  server.kill();
}
