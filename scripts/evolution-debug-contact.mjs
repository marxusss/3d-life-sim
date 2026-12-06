import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--enable-unsafe-webgpu", "--enable-gpu", "--disable-software-rasterizer"] });
const page = await browser.newPage();
page.on("console", m => { if (m.type() === "error") console.log("PAGE:", m.text()); });
await page.goto("http://127.0.0.1:4322/?particles=256", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => typeof window.__lifesimPointerProbe === "function", null, { timeout: 60_000 });
const metabolism = { enabled: true, initialFood: 0, initialEnergy: 0.5, basalCost: 0, movementCost: 0, intake: 0, replenishment: 0, diffusion: 0, reproduction: false, contactBondStrength: 0.02, contactFormationRange: 0.06, contactRestLength: 0.03, contactBreakRange: 0.12 };
for (const steps of [2, 6, 12]) {
  const res = await page.evaluate(async opts => window.__lifesimPointerProbe(opts), {
    strength: 0, steps, particleCount: 256, initialPopulationFraction: 0,
    config: { width: 32, height: 32, depth: 32, particleCount: 256, cohorts: 2, initialPopulationFraction: 0, worldForces: [], hazardRate: 0, recycleEnabled: false, speciesForce: 0, predator: 0, alarm: 0, cyclicPursuit: 0, rule: [], metabolism },
    seedParticles: [
      { position: [-0.0025, 0, 0], velocity: [-0.3, 0, 0], cohort: 0, lifetime: 11 },
      { position: [0.0025, 0, 0], velocity: [0.3, 0, 0], cohort: 0, lifetime: 12 }
    ],
    measureMetabolism: true,
    lifetimeProbes: [{ id: 0, serial: 11 }, { id: 1, serial: 12 }]
  });
  console.log("steps", steps, JSON.stringify({
    meanRadiusBefore: res.meanRadiusBefore, meanRadiusAfter: res.meanRadiusAfter,
    activeAfter: res.activeAfter,
    bonds: res.lifetimeProbes,
    positions: res.activePositions
  }));
}
await browser.close();
