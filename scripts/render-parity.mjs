// render-parity.mjs — repaired diagnostic render-parity capture harness.
//
// Protocol per fixture (all captures under the App renderer lock via __lifesimLoadParityScene,
// which performs exactly one paused render + HDR readback):
//   1. capture the reference frame (scanline off)
//   2. capture the reference again — repeat-reference gate: pixel equality is REQUIRED before any
//      comparison; a nondeterministic capture invalidates the fixture instead of being compared
//   3. capture the scanline candidate and compare against the reference
//      - exact equivalence = zero differing pixels across all RGBA channels
//
// Fixed inputs per capture: internal resolution (rayResolution control), camera (current+target
// pinned in the App hook), deterministic particle buffer, cleared field, accumulation history reset.
//
// Exit codes: 0 = every fixture passed the gate and the candidate is exactly equivalent,
// 1 = at least one fixture was gated but not exactly equivalent,
// 2 = harness/capture error (invalid evidence).
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? `results/render-parity-${Date.now()}.json`);
const port = Number(process.env.LIFESIM_PARITY_PORT ?? 4345);
const url = "http://127.0.0.1:" + port;

// Full fixture set: sparse/large-splat/dense-fine layouts x velocity stretch levels.
const fixtures = [
  { name: "sparse-480p", width: 640, height: 480, count: 64, spread: 0.95, particleSizePx: 2, rayResolution: 480 },
  { name: "large-splat-720p", width: 1280, height: 720, count: 4096, spread: 0.3, particleSizePx: 12, rayResolution: 720 },
  { name: "dense-fine-480p", width: 640, height: 480, count: 8192, spread: 0.55, particleSizePx: 1, rayResolution: 480 }
];
const stretchLevels = [0, 1.4, 3, 6];
const pageParticleCount = 8192;

const report = {
  schema: 2,
  kind: "scanline-render-parity",
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  host: process.env.COMPUTERNAME,
  started: new Date().toISOString(),
  port,
  fixtures,
  stretchLevels,
  rows: [],
  summary: null,
  error: null
};
await mkdir(dirname(output), { recursive: true });
const save = () => writeFile(output, JSON.stringify(report, null, 2));

let gpuLine = "";
try { gpuLine = execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim(); } catch {}
report.gpu = gpuLine || "unknown";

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

  for (const fixture of fixtures) {
    await page.setViewportSize({ width: fixture.width, height: fixture.height });
    for (const stretch of stretchLevels) {
      const row = { fixture: fixture.name, width: fixture.width, height: fixture.height, stretch, gatePassed: null, exact: null };
      try {
        const result = await page.evaluate(async ({ fixture, stretch }) => {
          let state = 42;
          const rand = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
          const particles = Array.from({ length: fixture.count }, (_, i) => {
            const angle = i * Math.PI * (3 - Math.sqrt(5));
            return {
              x: (2 * rand() - 1) * fixture.spread, y: (2 * rand() - 1) * fixture.spread, z: (2 * rand() - 1) * 0.4,
              cohort: i % 4,
              velocity: [Math.cos(angle) * 0.05, Math.sin(angle) * 0.05, (2 * rand() - 1) * 0.05]
            };
          });
          const spec = {
            camera: { yaw: 0, pitch: 0, distance: 3, panX: 0, panY: 0, fov: 60, focusDistance: 1, aperture: 0, dofBlur: 0, dofEnabled: false },
            particles, seedField: false, inactiveUnused: true,
            renderControls: {
              renderLayer: "particles", particleBlendMode: "additive", fastParticleRender: true,
              particleDensityCutoff: 0, particleDensityNormalize: 0, particleSupportMask: 0,
              dofEnabled: false, dofDebug: false, ribbonFraction: 0,
              particleVelocityStretch: stretch > 0, particleStretchMin: stretch, particleStretch: stretch,
              rayResolution: fixture.rayResolution, particleSizePx: fixture.particleSizePx,
              particleMinPx: 0.5, particleMaxPx: 24, particleGlowCore: 0.4, particleHotCore: 0.3, bloomStrength: 0
            }
          };
          const capture = async scanline => {
            window.__lifesimSetSplatPrepass(true);
            window.__lifesimSetComputeSplat(true);
            window.__lifesimSetSplatScanline(scanline);
            const result = await window.__lifesimLoadParityScene(spec);
            if (!result.hdr || result.hdrError) throw new Error("HDR capture unavailable: " + result.hdrError);
            const renderer = window.__lifesimDiagnostics()?.renderer;
            if (renderer?.splatPath !== "compute") throw new Error("Expected compute splat path, got " + renderer?.splatPath);
            const binary = Uint8Array.from(atob(result.hdr.pixelsB64), c => c.charCodeAt(0));
            if (binary.byteLength !== result.hdr.width * result.hdr.height * 16) throw new Error("Invalid HDR payload size");
            return { width: result.hdr.width, height: result.hdr.height, pixels: new Float32Array(binary.buffer) };
          };
          const reference = await capture(false);
          const repeatedReference = await capture(false); // repeat-reference gate
          const candidate = await capture(true);
          const dims = [reference, repeatedReference, candidate].map(c => `${c.width}x${c.height}`).join("|");
          if (new Set([reference, repeatedReference, candidate].map(c => `${c.width}x${c.height}`)).size !== 1) {
            throw new Error("HDR dimensions changed between captures: " + dims);
          }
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
          const gate = compare(reference.pixels, repeatedReference.pixels);
          const comparison = compare(reference.pixels, candidate.pixels);
          return { gate, comparison };
        }, { fixture, stretch });
        row.internalResolution = `${fixture.width}x${fixture.height}`;
        row.litPixels = result.comparison.lit;
        row.gatePassed = result.gate.different === 0;
        row.gateDifferentPixels = result.gate.different;
        row.differentPixels = result.comparison.different;
        row.maxAbsDifference = result.comparison.maxAbs;
        row.rmse = result.comparison.rmse;
        row.exact = row.gatePassed && result.comparison.different === 0;
        if (row.litPixels === 0) row.note = "reference blank";
      } catch (error) {
        row.error = String(error);
      }
      report.rows.push(row);
      await save();
      console.log("PARITY " + JSON.stringify(row));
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
