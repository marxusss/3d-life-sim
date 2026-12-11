import { chromium } from "@playwright/test";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

// Round-2 evolution E2 evidence runner: drives the app's isolated GPU sweep probe
// (__lifesimEvolutionSweepProbe) against a served build and writes one machine-readable JSON
// file with three measured sections:
//   1. predationSweep  - predator/prey x differentiation parameter sweep with the exact energy
//                        ledger (E + F - baseline == created - burned must be 0 at every sample).
//   2. bondStress      - contact-bond formation/rupture at particle capacity, plus a doubled
//                        formation run proving determinism.
//   3. pheromoneAb     - independent pheromone-channel A/B: the combined branch must reproduce
//                        each alone branch's channel trajectory exactly.
//
// Usage: serve the built app first (e.g. `pnpm exec vite preview --port 4322`), then
//   node scripts/evolution-sweep.mjs [out.json]
// Environment: LIFESIM_EVIDENCE_URL / LIFESIM_EVIDENCE_PORT, LIFESIM_BROWSER (default msedge).

const port = Number(process.env.LIFESIM_EVIDENCE_PORT ?? 4322);
const url = process.env.LIFESIM_EVIDENCE_URL ?? `http://127.0.0.1:${port}`;
const out = resolve(process.argv[2] ?? "evolution-sweep.json");

const browser = await chromium.launch({
  channel: process.env.LIFESIM_BROWSER ?? "msedge",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--enable-gpu", "--disable-software-rasterizer"]
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", err => console.error("PAGE ERROR:", err.message));
await page.goto(`${url}/?particles=1024`, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => typeof window.__lifesimEvolutionSweepProbe === "function", null, { timeout: 60_000 });
await page.waitForFunction(() => ((window.__lifesimDiagnostics?.()?.frames ?? 0) > 0), null, { timeout: 60_000 });

const runProbe = async (request, label) => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      return await page.evaluate(async req => {
        const fn = window.__lifesimEvolutionSweepProbe;
        if (!fn) throw new Error("Sweep probe is not registered");
        return fn(req);
      }, request);
    } catch (error) {
      const message = String(error);
      if (!message.includes("World renderer is busy") && !message.includes("World is not initialized") && attempt < 29) {
        await page.waitForTimeout(1000);
        continue;
      }
      if (attempt === 29) throw error;
    }
  }
  throw new Error(`${label} did not settle`);
};

const startedAt = new Date().toISOString();
const predationSweep = await runProbe({ kind: "predation-sweep" }, "predation sweep");
// Sweep results carry bigint ledger counters; serialize them as decimal strings for JSON output.
const jsonSafe = (_key, value) => typeof value === "bigint" ? value.toString() : value;
console.log("predation sweep done:", JSON.stringify(predationSweep.result.summary, jsonSafe));
const bondStress = await runProbe({ kind: "bond-stress" }, "bond stress");
console.log("bond stress done: peak", bondStress.result.formation.peakBonds, "deterministic", bondStress.result.deterministic);
const pheromoneAb = await runProbe({ kind: "pheromone-ab" }, "pheromone A/B");
console.log("pheromone A/B done:", JSON.stringify(pheromoneAb.result.checks));

const document = {
  generatedAt: startedAt,
  finishedAt: new Date().toISOString(),
  url,
  browser: process.env.LIFESIM_BROWSER ?? "msedge",
  liveWorldPreserved: {
    predationSweep: predationSweep.liveWorldPreserved,
    bondStress: bondStress.liveWorldPreserved,
    pheromoneAb: pheromoneAb.liveWorldPreserved
  },
  predationSweep,
  bondStress,
  pheromoneAb
};

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(document, jsonSafe, 2));
console.log("wrote", out);
await browser.close();
