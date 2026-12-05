// parity-active.mjs — render-parity for the ACTIVE simulation path (scanline vs baseline).
//
// Uses the existing deterministic replay hooks (__lifesimReplayBegin/Frame/End): ReplayBegin resets
// the sim to frame 0 with a fixed seeded config, ReplayFrame advances exactly N deterministic sim
// steps (advanceSteps: fixed count, no accumulator, no real-time clock) and renders one state frame,
// returning the post-processed HDR frame as raw rgba16float bytes. The live RAF loop is suspended, so
// this is measurement-only; no app defaults or UI behavior change.
//
// Protocol per fixture mirrors render-parity.mjs:
//   1. reference capture (scanline off)
//   2. repeat capture — pixel-equality gate REQUIRED before comparison
//   3. scanline candidate — compared against the reference over all RGBA channels
//
// Fixtures mirror the paused fixture set's axes (layout density, splat size, internal resolution,
// velocity stretch). Particle layout comes from the seeded spawn (deterministic), not the injected
// synthetic buffer, because the active path steps the real simulation.
//
// Exit codes: 0 = every fixture gated and exactly equivalent, 1 = gated but not equivalent, 2 = invalid evidence.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? `results/parity-active-${Date.now()}.json`);
const port = Number(process.env.LIFESIM_PARITY_PORT ?? 4345);
const url = "http://127.0.0.1:" + port;
const pageParticleCount = 8192;
const simTicks = 48;
const seed = 20261205;

const fixtures = [
  { name: "sparse-480p", width: 640, height: 480, particleCount: 2048, volume: 64, particleSizePx: 2, rayResolution: 480 },
  { name: "large-splat-720p", width: 1280, height: 720, particleCount: 4096, volume: 128, particleSizePx: 12, rayResolution: 720 },
  { name: "dense-fine-480p", width: 640, height: 480, particleCount: 8192, volume: 32, particleSizePx: 1, rayResolution: 480 }
];
const stretchLevels = [0, 1.4, 3, 6];

function halfToFloat(h) {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h & 0x7c00) >> 10;
  const frac = h & 0x03ff;
  if (exp === 0) return sign * Math.pow(2, -14) * (frac / 1024);
  if (exp === 31) return frac ? NaN : sign * Infinity;
  return sign * Math.pow(2, exp - 15) * (1 + frac / 1024);
}

const report = {
  schema: 2,
  kind: "scanline-render-parity-active-sim",
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  host: process.env.COMPUTERNAME,
  started: new Date().toISOString(),
  port, gpu: (() => { try { return execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } })(),
  simTicks, seed, fixtures, stretchLevels,
  rows: [], summary: null, error: null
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
  const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
  page.on("pageerror", e => { console.error("PAGE_ERROR", String(e)); report.error ??= String(e); });
  await page.goto(`${url}/?skipAppCompute=1&particles=${pageParticleCount}&profileGpu=1`);
  await page.waitForFunction(() => window.__lifesimDiagnostics()?.renderer?.renderer === "webgpu-live-3d", null, { timeout: 120000 });
  report.adapter = await page.evaluate(async () => {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (!a) return null;
    const i = a.info;
    return { vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description, fallback: i.isFallbackAdapter };
  });
  if (!report.adapter || report.adapter.fallback || /swiftshader|llvmpipe|software/i.test(JSON.stringify(report.adapter))) {
    throw new Error("Hardware WebGPU adapter not verified: " + JSON.stringify(report.adapter));
  }
  await page.evaluate(() => window.__lifesimSetPlaying(false));
  await page.waitForFunction(() => window.__lifesimDiagnostics()?.playing === false);

  const capture = async (fixture, stretch, scanline) => {
    await page.setViewportSize({ width: fixture.width, height: fixture.height });
    return page.evaluate(async ({ fixture, stretch, scanline, simTicks, seed, pageParticleCount }) => {
      const base = window.__lifesimDiagnostics();
      const config = { ...base.liveConfig, seed, particleCount: fixture.particleCount, width: fixture.volume, height: fixture.volume, depth: fixture.volume };
      const controls = {
        ...base.controls,
        cameraYaw: 0.3, cameraPitch: 0.2, cameraDistance: 3, cameraPanX: 0, cameraPanY: 0, fov: 60,
        rayResolution: fixture.rayResolution,
        renderLayer: "particles", particleBlendMode: "additive", fastParticleRender: true,
        particleDensityCutoff: 0, particleDensityNormalize: 0, particleSupportMask: 0,
        dofEnabled: false, dofDebug: false, ribbonFraction: 0,
        particleVelocityStretch: stretch > 0, particleStretchMin: stretch, particleStretch: stretch,
        particleSizePx: fixture.particleSizePx, particleMinPx: 0.5, particleMaxPx: 24,
        particleGlowCore: 0.4, particleHotCore: 0.3, bloomStrength: 0
      };
      window.__lifesimSetSplatPrepass(true);
      window.__lifesimSetComputeSplat(true);
      window.__lifesimSetSplatScanline(scanline);
      await window.__lifesimReplayBegin(config);
      let frame = null;
      try {
        frame = await window.__lifesimReplayFrame({ timestep: simTicks, controls, config, audio: { low: 0, mid: 0, high: 0 } });
      } finally {
        window.__lifesimReplayEnd();
      }
      if (!frame) throw new Error("Replay frame HDR unavailable");
      return frame; // { width, height, bytesPerRow, halfB64 }
    }, { fixture, stretch, scanline, simTicks, seed, pageParticleCount });
  };

  // Node-side decode of the base64 half-float payload (with 256-byte row padding).
  const decodeFrame = frame => {
    const binary = Buffer.from(frame.halfB64, "base64");
    const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    const pixels = new Float32Array(frame.width * frame.height * 4);
    for (let y = 0; y < frame.height; y++) {
      const rowOffset = y * frame.bytesPerRow;
      for (let x = 0; x < frame.width; x++) {
        const i = rowOffset + x * 8;
        const d = (y * frame.width + x) * 4;
        pixels[d] = halfToFloat(view.getUint16(i, true));
        pixels[d + 1] = halfToFloat(view.getUint16(i + 2, true));
        pixels[d + 2] = halfToFloat(view.getUint16(i + 4, true));
        pixels[d + 3] = halfToFloat(view.getUint16(i + 6, true));
      }
    }
    return { width: frame.width, height: frame.height, pixels };
  };

  const compare = (a, b) => {
    let different = 0, maxAbs = 0, sumSquare = 0, lit = 0;
    for (let i = 0; i < a.length; i += 4) {
      let diff = false;
      for (let c = 0; c < 4; c++) {
        const x = a[i + c], y = b[i + c];
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Nonfinite HDR sample");
        if (c < 3 && x > 0.01) lit++;
        if (x !== y) { diff = true; const delta = Math.abs(x - y); if (delta > maxAbs) maxAbs = delta; sumSquare += delta * delta; }
      }
      if (diff) different++;
    }
    return { different, maxAbs, rmse: Math.sqrt(sumSquare / (a.length / 4 * 4)), lit };
  };

  for (const fixture of fixtures) {
    for (const stretch of stretchLevels) {
      const row = { fixture: fixture.name, width: fixture.width, height: fixture.height, stretch, simTicks, gatePassed: null, exact: null };
      try {
        const reference = decodeFrame(await capture(fixture, stretch, false));
        const repeated = decodeFrame(await capture(fixture, stretch, false));
        const candidate = decodeFrame(await capture(fixture, stretch, true));
        const dims = new Set([reference, repeated, candidate].map(c => `${c.width}x${c.height}`));
        if (dims.size !== 1) throw new Error("HDR dimensions changed between captures: " + [...dims].join("|"));
        row.internalResolution = `${reference.width}x${reference.height}`;
        const gate = compare(reference.pixels, repeated.pixels);
        const comparison = compare(reference.pixels, candidate.pixels);
        row.litPixels = comparison.lit;
        row.gatePassed = gate.different === 0;
        row.gateDifferentPixels = gate.different;
        row.differentPixels = comparison.different;
        row.maxAbsDifference = comparison.maxAbs;
        row.rmse = comparison.rmse;
        row.exact = row.gatePassed && comparison.different === 0;
        if (row.litPixels === 0) row.note = "reference blank";
      } catch (error) {
        row.error = String(error);
      }
      report.rows.push(row);
      await save();
      console.log("ACTIVE_PARITY " + JSON.stringify(row));
    }
  }

  const gated = report.rows.filter(r => r.gatePassed === true);
  const exact = gated.filter(r => r.exact === true);
  report.summary = {
    fixtures: report.rows.length,
    gated: gated.length,
    exactMatches: exact.length,
    scanlineExactlyEquivalent: gated.length === report.rows.length && exact.length === report.rows.length,
    verdict: gated.length === report.rows.length && exact.length === report.rows.length
      ? "EXACT_EQUIVALENCE_PROVEN"
      : exact.length === 0 && gated.length === report.rows.length
        ? "NOT_EXACTLY_EQUIVALENT"
        : "INVALID_EVIDENCE"
  };
  await save();
  console.log("SUMMARY " + JSON.stringify(report.summary));
  process.exitCode = report.summary.scanlineExactlyEquivalent ? 0 : (report.summary.verdict === "INVALID_EVIDENCE" ? 2 : 1);
} catch (error) {
  report.error = String(error);
  await save();
  console.error("HARNESS_ERROR", String(error));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
  server.kill();
}
