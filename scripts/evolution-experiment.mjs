import { chromium } from "@playwright/test";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

// Controlled multigeneration selection experiment for the round-2 evolution slice.
// Runs the app's isolated GPU evolution lab (16 identical founders, 1024 slots, 32^3 food
// grid, paired A/B branches that differ only in mutation probability) against the built app
// on the local RTX 5090 host, and records the measured samples plus honest limitations.

const port = Number(process.env.LIFESIM_EVIDENCE_PORT ?? 4322);
const url = process.env.LIFESIM_EVIDENCE_URL ?? `http://127.0.0.1:${port}`;
const out = resolve(process.argv[2] ?? "evolution-experiment.json");

const browser = await chromium.launch({
  channel: process.env.LIFESIM_BROWSER ?? "msedge",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--enable-gpu", "--disable-software-rasterizer"]
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", err => console.error("PAGE ERROR:", err.message));
await page.goto(`${url}/?particles=1024`, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => typeof window.__lifesimEvolutionProbe === "function", null, { timeout: 60_000 });
// Wait for the live world's first frame before taking the renderer.
await page.waitForFunction(() => ((window.__lifesimDiagnostics?.()?.frames ?? 0) > 0), null, { timeout: 60_000 });

const runProbe = async settings => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      return await page.evaluate(async s => window.__lifesimEvolutionProbe(s), settings);
    } catch (error) {
      const message = String(error?.message ?? error);
      if (!message.includes("World renderer is busy") && !message.includes("World is not initialized")) throw error;
      await page.waitForTimeout(1000);
    }
  }
  throw new Error("evolution probe stayed busy");
};

const runs = [];
const experiments = [
  { name: "default", settings: { seed: 42, ticks: 60, sampleEvery: 10, mutationA: 0, mutationB: 0.3, magnitude: 0.3, initialFood: 1, replenishment: 0.05 } },
  { name: "long", settings: { seed: 42, ticks: 240, sampleEvery: 20, mutationA: 0, mutationB: 0.3, magnitude: 0.3, initialFood: 1, replenishment: 0.05 } }
];
for (const run of experiments) {
  const started = Date.now();
  const result = await runProbe(run.settings);
  runs.push({ name: run.name, settings: run.settings, wallMs: Date.now() - started, ...result });
  console.log(run.name, "done in", Date.now() - started, "ms; liveWorldPreserved =", result.liveWorldPreserved);
}

const gpu = await page.evaluate(async () => {
  const adapter = await navigator.gpu?.requestAdapter?.();
  const info = adapter?.info;
  return { vendor: info?.vendor ?? null, architecture: info?.architecture ?? null, device: info?.device ?? null, description: info?.description ?? null };
});

const report = {
  schema: 1,
  host: process.env.COMPUTERNAME ?? null,
  gpu,
  url,
  started: new Date().toISOString(),
  note: "Isolated in-page GPU experiment: two branches from one shared seeded checkpoint (16 founders, 1024 slots, 32^3 food grid). Only mutation probability differs. Samples record population, descendants, max generation, mean activity, energy and food stock per tick.",
  limitations: [
    "Single fixed world geometry, rule and founder ring; results depend on this one scene.",
    "Selection pressure comes from food competition and basal cost only; there is no authored fitness.",
    "Short horizon (60/240 sim ticks); long-run open-ended evolution is not claimed.",
    "Branch B differs only in mutation probability; this measures the effect of heritable variation, not speciation."
  ],
  runs
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(report, null, 2));
console.log("wrote", out);
await browser.close();
