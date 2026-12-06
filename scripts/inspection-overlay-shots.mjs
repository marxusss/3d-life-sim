// Visible overlay-state evidence for the inspection lane: sensor rays, density bars, velocity
// vector, selected individual, 80-coefficient readout and pinned follow. Additive; no sim changes.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const outDir = resolve(process.argv[2] ?? "results/overlay-shots");
const port = Number(process.env.INSPECTION_SHOTS_PORT ?? 4334);
const url = "http://127.0.0.1:" + port;
const gpu = execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim();
if (!/RTX 5090/i.test(gpu)) throw new Error("RTX 5090 required: " + gpu);
const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
await mkdir(outDir, { recursive: true });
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
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  await page.goto(url + "/?skipAppCompute=1");
  await page.waitForFunction(() => window.__lifesimDiagnostics?.().rendererStartupError || (window.__lifesimBenchSteps && window.__lifesimSetNativeBrushClear && window.__lifesimDiagnostics?.().renderer?.renderer === "webgpu-live-3d"), null, { timeout: 120000 });
  await page.evaluate(() => window.__lifesimSetPlaying(false));
  await page.evaluate(async () => {
    await window.__lifesimLoadParityScene({
      camera: { yaw: 0, pitch: 0, distance: 3, panX: 0, panY: 0, fov: 60, focusDistance: 1, aperture: 0, dofBlur: 0, dofEnabled: false },
      particles: [
        { x: 0, y: 0, z: 0.4, cohort: 0, velocity: [0.1, 0, 0] },
        { x: 0, y: 0, z: -0.4, cohort: 0, velocity: [0.2, 0, 0] },
        { x: 0.8, y: 0, z: -0.8, cohort: 0, velocity: [0.3, 0, 0] }
      ]
    });
  });
  const openGroup = async (title) => {
    const summary = page.locator("summary.control-group-title", { hasText: title }).first();
    const details = summary.locator("xpath=..");
    if (await details.getAttribute("open") === null) await summary.click({ position: { x: 4, y: 4 } });
  };
  await openGroup("Interact");
  const inspect = page.getByTestId("inspection-mode-checkbox");
  if (!(await inspect.isChecked())) await inspect.check();
  await page.waitForTimeout(300);
  const bounds = await page.getByTestId("simulation-canvas").boundingBox();
  if (!bounds) throw new Error("No simulation canvas");
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.getByTestId("picked-particle").waitFor({ timeout: 15000 });
  await page.getByTestId("measure-particle-sensors").click();
  await page.getByTestId("particle-sensor-overlay").waitFor({ timeout: 15000 });
  for (const label of ["Left", "Right", "Up", "Down"]) {
    await page.getByTestId("sensor-density-label-" + label).first().waitFor({ timeout: 5000 });
  }
  // State 1: overlay with rays, density bars + labels, velocity vector, selected individual, tick label.
  await page.screenshot({ path: resolve(outDir, "sensor-overlay.png") });
  // State 2: reading panel with the 80 effective coefficients table expanded.
  await page.getByText("Effective Fourier coefficients").click();
  await page.getByTestId("sensor-coefficient-table").waitFor({ timeout: 5000 });
  await page.screenshot({ path: resolve(outDir, "sensor-coefficients.png") });
  // State 3: pinned follow with live sensor samples in a metabolic world.
  await openGroup("Resource metabolism");
  await page.locator("label", { hasText: "Enable resource metabolism" }).locator("input[type=checkbox]").check();
  await page.evaluate(() => window.__lifesimSetPlaying(true));
  await page.waitForTimeout(1500);
  let picked = false;
  for (const [dx, dy] of [[0.5, 0.5], [0.45, 0.48], [0.55, 0.52], [0.5, 0.45], [0.5, 0.55]]) {
    await page.mouse.click(bounds.x + bounds.width * dx, bounds.y + bounds.height * dy);
    try { await page.getByTestId("picked-particle").waitFor({ timeout: 4000 }); picked = true; break; } catch {}
  }
  if (!picked) throw new Error("Could not pick a particle in the live metabolic world");
  await page.getByRole("button", { name: "Read current slot lifetime" }).click();
  await page.getByTestId("pin-lifetime").waitFor({ timeout: 10000 });
  await page.getByTestId("pin-lifetime").click();
  await page.getByTestId("pinned-lifetime").waitFor({ timeout: 10000 });
  await page.getByTestId("follow-lifetime").check();
  await page.getByText("Live sensor samples (8 Hz maximum)").locator("input").check();
  await page.getByTestId("particle-sensor-reading").waitFor({ timeout: 15000 });
  await page.screenshot({ path: resolve(outDir, "pinned-follow.png") });
  const pinnedText = (await page.getByTestId("pinned-lifetime").textContent())?.trim();
  await writeFile(resolve(outDir, "evidence.json"), JSON.stringify({ gpu, sha, browser: browser.version(), pinnedText, shots: ["sensor-overlay.png", "sensor-coefficients.png", "pinned-follow.png"] }, null, 2));
  console.log("OVERLAY_SHOTS_OK", JSON.stringify({ pinnedText }));
} catch (error) {
  console.error("OVERLAY_SHOTS_FAIL", String(error && error.stack || error));
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
