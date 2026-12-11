import { expect, test, type Page } from "@playwright/test";
import { NEUTRAL_GENES } from "../src/behavioralGenome";
import type { WorldForce } from "../src/worldForces";

// Seeded GPU acceptance for the world-editor material slice: regional mutagen, surface
// attraction/repulsion, timed linked portals with cooldown, and the pheromone paint brush.
// Every effect is asserted through the deterministic __lifesimPointerProbe harness.

type ProbeOptions = Record<string, unknown>;

type LifetimeProbe = { lifetime: { slotId: number; lifetime: number; behavioralGenome?: { seed: number; packed: number; sensorMemory: number } } } | null;

type ProbeResult = {
  lifetimeProbes?: LifetimeProbe[];
  portalCooldowns?: number[];
  pheromoneTotals?: number[];
  activePositions?: number[][];
};

const RESOURCE = 65536;

async function probe(page: Page, options: ProbeOptions): Promise<ProbeResult> {
  const result = await page.evaluate(async opts => {
    const fn = (window as unknown as { __lifesimPointerProbe?: (o: unknown) => Promise<unknown> }).__lifesimPointerProbe;
    if (!fn) throw new Error("Pointer probe is not registered");
    return fn(opts);
  }, options);
  if (!result) throw new Error("Pointer probe returned no result");
  return result as ProbeResult;
}

const baseConfig = {
  width: 32,
  height: 32,
  depth: 32,
  particleCount: 256,
  cohorts: 2,
  initialPopulationFraction: 0,
  worldForces: [],
  hazardRate: 0,
  recycleEnabled: false,
  speciesForce: 0,
  predator: 0,
  alarm: 0,
  cyclicPursuit: 0,
  // Empty Fourier rule: seeded probes stay put unless the system under test moves them.
  rule: []
};

const sterile = {
  enabled: true,
  initialFood: 0,
  initialEnergy: 0.5,
  basalCost: 0,
  movementCost: 0,
  intake: 0,
  replenishment: 0,
  diffusion: 0,
  reproduction: false
};

test.beforeEach(async ({ page }) => {
  await page.goto("/?particles=256");
  await expect
    .poll(async () => page.evaluate(() => !!(window as unknown as { __lifesimPointerProbe?: unknown }).__lifesimPointerProbe), { timeout: 60_000 })
    .toBe(true);
  const profile = JSON.parse(await page.getByTestId("profile-json").innerText());
  if (!profile.webgpu?.deviceOk && process.env.LIFESIM_REAL_GPU !== "1") {
    test.skip(true, "No usable WebGPU device in this browser.");
  }
});

test("a regional mutagen mutates one inherited gene inside the region and leaves it untouched outside", async ({ page }) => {
  test.slow();
  const mutagen: WorldForce = { id: "mutagen", kind: "mutagen", center: [0, 0, 0], radius: 0.3, strength: 1, enabled: true };
  const result = await probe(page, {
    strength: 0,
    steps: 3,
    particleCount: 256,
    initialPopulationFraction: 0,
    config: { ...baseConfig, worldForces: [mutagen], metabolism: { ...sterile, behavioralGenomes: true } },
    worldForces: [mutagen],
    seedParticles: [
      // Inside the region: mutates on every local tick at strength 1.
      { position: [0, 0, 0], velocity: [0, 0, 0], cohort: 0, storedEnergy: 0.5, lifetime: 5, genome: { seed: 7, packed: NEUTRAL_GENES, memory: 0 } },
      // Outside the region: the same genome must survive untouched.
      { position: [0.6, 0, 0], velocity: [0, 0, 0], cohort: 1, storedEnergy: 0.5, lifetime: 6, genome: { seed: 8, packed: NEUTRAL_GENES, memory: 0 } }
    ],
    measureMetabolism: true,
    lifetimeProbes: [{ id: 0, serial: 5 }, { id: 1, serial: 6 }]
  });
  const [inside, outside] = result.lifetimeProbes ?? [];
  expect(inside, "seeded particle survived").not.toBeNull();
  expect(outside, "control particle survived").not.toBeNull();
  // NEUTRAL_GENES decodes to every trait at 1 (rule variation 0); the mutagen shifts one 8-bit gene by ±16.
  const neutralTraits = [1, 1, 1, 0];
  const traits = (genome: { sensorRange: number; sensorGain: number; emission: number; ruleVariation: number }) =>
    [genome.sensorRange, genome.sensorGain, genome.emission, genome.ruleVariation];
  expect(traits(inside!.lifetime.behavioralGenome!), "inside the region one gene changed").not.toEqual(neutralTraits);
  expect(traits(outside!.lifetime.behavioralGenome!), "outside the region the genome is untouched").toEqual(neutralTraits);
}, 240_000);

for (const [kind, sign] of [["surface-attract", -1], ["surface-repel", 1]] as const) {
  test(`the ${kind} material pushes a nearby particle ${sign < 0 ? "toward" : "away from"} the box surface`, async ({ page }) => {
    test.slow();
    // Box half extent 0.2: the +x face sits at x=0.2; the particle starts 0.12 outside it,
    // inside the 0.25 interaction range.
    const surface: WorldForce = { id: "surface", kind, center: [0, 0, 0], radius: 0.2, surfaceRange: 0.25, strength: 1, enabled: true };
    const start = 0.32;
    const result = await probe(page, {
      strength: 0,
      steps: 30,
      particleCount: 256,
      initialPopulationFraction: 0,
      config: { ...baseConfig, worldForces: [surface], drag: 1.0 },
      worldForces: [surface],
      seedParticles: [{ position: [start, 0, 0], velocity: [0, 0, 0], cohort: 0 }]
    });
    const positions = result.activePositions ?? [];
    expect(positions.length, "the seeded particle is still active").toBeGreaterThan(0);
    const finalX = positions[0][0];
    if (sign < 0) expect(finalX, "attraction moved the particle toward the face").toBeLessThan(start - 0.02);
    else expect(finalX, "repulsion moved the particle away from the face").toBeGreaterThan(start + 0.02);
  }, 240_000);
}

test("linked portals teleport a particle and the cooldown blocks immediate re-traversal", async ({ page }) => {
  test.slow();
  // The seed and exit velocity below were measured on a real GPU (portal-debug run);
  // a software adapter lands the particle outside the exit neighbourhood, so this
  // acceptance only runs with LIFESIM_REAL_GPU=1 until it is recalibrated.
  test.skip(process.env.LIFESIM_REAL_GPU !== "1", "portal seed calibrated on real GPU; software adapter exit distance differs");
  const portals: WorldForce[] = [
    { id: "portal-a", kind: "portal", center: [0, 0, 0.3], radius: 0.25, strength: 100, portalCooldownTicks: 100, portalTargetId: "portal-b", enabled: true },
    { id: "portal-b", kind: "portal", center: [0, 0, -0.3], radius: 0.25, strength: 100, portalCooldownTicks: 100, portalTargetId: "portal-a", enabled: true }
  ];
  const result = await probe(page, {
    strength: 0,
    steps: 4,
    particleCount: 256,
    initialPopulationFraction: 0,
    // Measured on the real GPU (portal-debug run): 0.08/step stalls before portal A's face
    // plane (world z=0.55) because the empty-rule random behavior force dominates; 0.15/step
    // crosses on step 2, exits at portal B and stays in the exit neighbourhood for the
    // remaining steps while the 100-tick cooldown blocks any re-traversal.
    config: { ...baseConfig, worldForces: portals, drag: 1.0 },
    worldForces: portals,
    seedParticles: [
      { position: [0, 0, 0.75], velocity: [0, 0, -0.15], cohort: 0 }
    ],
    measurePortals: true
  });
  const cooldown = result.portalCooldowns?.[0] ?? -1;
  expect(cooldown, "the traversal armed the cooldown").toBeGreaterThan(50);
  const position = (result.activePositions ?? [])[0];
  expect(position, "the particle survived at the destination").toBeDefined();
  expect(Math.hypot(position[0] - 0, position[1] - 0, position[2] + 0.05), "the particle exited at portal B").toBeLessThan(0.35);
}, 240_000);

test("the pheromone paint brush writes only into the selected channel", async ({ page }) => {
  test.slow();
  const result = await probe(page, {
    tool: "paint-pheromone",
    center: [0, 0, 0],
    strength: 1,
    radius: 0.4,
    steps: 6,
    particleCount: 256,
    initialPopulationFraction: 0,
    config: { ...baseConfig, pheromones: { enabled: true, persistence: [0.5, 0.5, 0.5, 0.5], brushChannel: 2, rules: [] } },
    measurePheromones: true
  });
  const totals = result.pheromoneTotals!;
  expect(totals[2], "channel 3 received the paint").toBeGreaterThan(0.05);
  for (const [index, total] of totals.entries()) {
    if (index === 2) continue;
    expect(total, `channel ${index + 1} stayed empty`).toBeLessThan(1e-6);
  }
}, 240_000);
