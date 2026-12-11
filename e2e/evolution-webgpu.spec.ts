import { expect, test, type Page } from "@playwright/test";
import { NEUTRAL_GENES } from "../src/behavioralGenome";

// GPU acceptance for the evolution/ecology slice: predation, reversible differentiation,
// inherited behavioral genomes, non-kin contact bonds, independent pheromone channels and
// the isolated evolution lab. All behavior is asserted through the deterministic
// __lifesimPointerProbe harness, never through screenshots.

type ProbeOptions = Record<string, unknown> & {
  config?: Record<string, unknown>;
  seedParticles?: Record<string, unknown>[];
  seedPheromones?: { voxel: [number, number, number]; channels: [number, number, number, number] }[];
  lifetimeProbes?: { id: number; serial: number }[];
};

type ProbeResult = {
  activeAfter: number;
  paintedCohortCount: number;
  pheromoneTotals?: number[];
  contactBondCount?: number;
  metabolismStats?: { energyUnits: number; foodUnits: number; energized: number; descendants: number; maxGeneration: number; ledgerCreated: number; ledgerBurned: number };
  lifetimeProbes?: ({ particle: unknown; lifetime: { slotId: number; lifetime: number; generation: number; energyUnits: number; behavioralGenome?: { seed: number; packed: number; sensorMemory: number }; contactBond?: { partnerSlotId: number; partnerLifetime: number } } } | null)[];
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
  // Empty Fourier rule: the seeded probes must stay put unless the system under test moves them.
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

test("predation transfers energy from prey cohort to hunter cohort and can deplete prey", async ({ page }) => {
  test.setTimeout(240_000);
  const metabolism = { ...sterile, initialFood: 0.5, predationRate: 0.5, predationRange: 0.25 };
  // stepTimeScale is 1 per advanceSteps step, so a 0.02 rate moves ~1310 energy units per step;
  // 10 steps keep the prey alive while still proving a directional transfer.
  const transfer = await probe(page, {
    strength: 0,
    steps: 10,
    stepConfig: { metabolism: { ...metabolism, predationRate: 0.02 } },
    particleCount: 256,
    initialPopulationFraction: 0,
    config: { ...baseConfig, metabolism },
    seedParticles: [
      { position: [0, 0, 0], velocity: [0, 0, 0], cohort: 0, storedEnergy: 0.3, lifetime: 7 },
      { position: [0.06, 0, 0], velocity: [0, 0, 0], cohort: 1, storedEnergy: 0.5, lifetime: 3 }
    ],
    measureMetabolism: true,
    lifetimeProbes: [{ id: 0, serial: 7 }, { id: 1, serial: 3 }]
  });
  const [hunter, prey] = transfer.lifetimeProbes ?? [];
  expect(hunter, "hunter survived the encounter").not.toBeNull();
  expect(prey, "prey survived the encounter").not.toBeNull();
  expect(hunter!.lifetime.energyUnits, "hunter gained energy").toBeGreaterThan(Math.round(0.3 * RESOURCE));
  expect(prey!.lifetime.energyUnits, "prey paid the toll").toBeLessThan(Math.round(0.5 * RESOURCE));
  // No energy is created: the pair still holds at most what it started with (rounding aside).
  expect(transfer.metabolismStats!.energyUnits).toBeLessThanOrEqual(Math.round(0.8 * RESOURCE) + 64);
  expect(transfer.metabolismStats!.energized).toBe(2);

  // A nearly depleted prey dies instead of paying a fractional toll.
  const depletion = await probe(page, {
    strength: 0,
    steps: 2,
    particleCount: 256,
    initialPopulationFraction: 0,
    config: { ...baseConfig, metabolism },
    seedParticles: [
      { position: [0, 0, 0], velocity: [0, 0, 0], cohort: 0, storedEnergy: 0.3, lifetime: 7 },
      { position: [0.06, 0, 0], velocity: [0, 0, 0], cohort: 1, storedEnergy: 0.002, lifetime: 3 }
    ],
    measureMetabolism: true,
    lifetimeProbes: [{ id: 0, serial: 7 }, { id: 1, serial: 3 }]
  });
  const [hunterAfter, preyAfter] = depletion.lifetimeProbes ?? [];
  expect(preyAfter, "depleted prey lifetime is gone").toBeNull();
  expect(depletion.activeAfter).toBe(1);
  expect(hunterAfter).not.toBeNull();
  expect(hunterAfter!.lifetime.energyUnits).toBeGreaterThan(Math.round(0.3 * RESOURCE));
});

test("energy specialization reversibly switches cohorts at the differentiation thresholds", async ({ page }) => {
  test.setTimeout(240_000);
  const metabolism = { ...sterile, differentiationThreshold: 0.8, differentiationHysteresis: 0.1 };
  const config = { ...baseConfig, metabolism };

  // Rich cohort-0 particle climbs into cohort 1.
  const climb = await probe(page, {
    strength: 0,
    steps: 4,
    particleCount: 256,
    initialPopulationFraction: 0,
    paintCohort: 1,
    config,
    seedParticles: [{ position: [0, 0, 0], velocity: [0, 0, 0], cohort: 0, storedEnergy: 0.9, lifetime: 5 }]
  });
  expect(climb.paintedCohortCount).toBe(1);

  // Poor cohort-1 particle drops back into cohort 0.
  const drop = await probe(page, {
    strength: 0,
    steps: 4,
    particleCount: 256,
    initialPopulationFraction: 0,
    paintCohort: 0,
    config,
    seedParticles: [{ position: [0, 0, 0], velocity: [0, 0, 0], cohort: 1, storedEnergy: 0.05, lifetime: 9 }]
  });
  expect(drop.paintedCohortCount).toBe(1);

  // Hysteresis band: just above threshold-minus-hysteresis, cohort 1 keeps its role.
  const hold = await probe(page, {
    strength: 0,
    steps: 4,
    particleCount: 256,
    initialPopulationFraction: 0,
    paintCohort: 0,
    config,
    seedParticles: [{ position: [0, 0, 0], velocity: [0, 0, 0], cohort: 1, storedEnergy: 0.75, lifetime: 9 }]
  });
  expect(hold.paintedCohortCount).toBe(0);
});

test("offspring inherit the founder behavioral genome and survive a snapshot v6 round trip", async ({ page }) => {
  test.setTimeout(240_000);
  const result = await probe(page, {
    strength: 0,
    steps: 120,
    particleCount: 256,
    initialPopulationFraction: 0,
    config: {
      ...baseConfig,
      cohorts: 1,
      metabolism: {
        ...sterile,
        initialFood: 1,
        initialEnergy: 0.5,
        basalCost: 0.001,
        intake: 0.3,
        replenishment: 0.1,
        reproduction: true,
        reproductionThreshold: 0.75,
        offspringEnergy: 0.2,
        mutationProbability: 0,
        mutationMagnitude: 0.1,
        behavioralGenomes: true
      }
    },
    seedParticles: [
      { position: [-0.1, 0, 0], velocity: [0, 0, 0], cohort: 0, storedEnergy: 0.6, lifetime: 1, genome: { seed: 101, packed: NEUTRAL_GENES, memory: 0 } },
      { position: [0.1, 0, 0], velocity: [0, 0, 0], cohort: 0, storedEnergy: 0.6, lifetime: 2, genome: { seed: 202, packed: NEUTRAL_GENES, memory: 0 } }
    ],
    measureMetabolism: true,
    snapshotRoundTrip: true
  });
  const stats = result.metabolismStats!;
  expect(stats.descendants, "reproduction produced descendants").toBeGreaterThan(0);
  expect(stats.maxGeneration).toBeGreaterThanOrEqual(1);
  const lifetimes = (result as { metabolismStats?: { lifetimes?: { generation: number; behavioralGenome?: { seed: number } }[] } }).metabolismStats?.lifetimes ?? [];
  const descendants = lifetimes.filter(record => record.generation > 0);
  expect(descendants.length).toBe(stats.descendants);
  for (const record of descendants) {
    expect(record.behavioralGenome, "descendant carries a genome").toBeDefined();
    expect([101, 202]).toContain(record.behavioralGenome!.seed);
  }
});

test("non-kin contact bonds form, persist in a snapshot v7 round trip and rupture at distance", async ({ page }) => {
  test.setTimeout(240_000);
  const metabolism = {
    ...sterile,
    contactBondStrength: 0.02,
    contactFormationRange: 0.06,
    contactRestLength: 0.03,
    contactBreakRange: 0.12
  };
  const config = { ...baseConfig, metabolism };
  const formation = await probe(page, {
    strength: 0,
    steps: 8,
    particleCount: 256,
    initialPopulationFraction: 0,
    config,
    seedParticles: [
      { position: [-0.0025, 0, 0], velocity: [0, 0, 0], cohort: 0, lifetime: 11 },
      { position: [0.0025, 0, 0], velocity: [0, 0, 0], cohort: 0, lifetime: 12 }
    ],
    measureMetabolism: true,
    lifetimeProbes: [{ id: 0, serial: 11 }, { id: 1, serial: 12 }],
    snapshotRoundTrip: true
  });
  const [a, b] = formation.lifetimeProbes ?? [];
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  expect(a!.lifetime.contactBond?.partnerSlotId, "first particle sees its partner").toBe(1);
  expect(a!.lifetime.contactBond?.partnerLifetime).toBe(12);
  expect(b!.lifetime.contactBond?.partnerSlotId, "second particle sees its partner").toBe(0);
  expect(b!.lifetime.contactBond?.partnerLifetime).toBe(11);

  // Same pair launched apart: the bond ruptures once the pair leaves the break range.
  // drag 1.0 keeps the seeded launch velocity alive; the authored cockpit drag would damp it
  // to nothing within a single step.
  const rupture = await probe(page, {
    strength: 0,
    steps: 4,
    particleCount: 256,
    initialPopulationFraction: 0,
    config: { ...config, drag: 1.0 },
    seedParticles: [
      { position: [-0.0025, 0, 0], velocity: [-0.3, 0, 0], cohort: 0, lifetime: 11 },
      { position: [0.0025, 0, 0], velocity: [0.3, 0, 0], cohort: 0, lifetime: 12 }
    ],
    measureMetabolism: true,
    lifetimeProbes: [{ id: 0, serial: 11 }, { id: 1, serial: 12 }]
  });
  const [ra, rb] = rupture.lifetimeProbes ?? [];
  expect(ra).not.toBeNull();
  expect(rb).not.toBeNull();
  expect(ra!.lifetime.contactBond, "first bond ruptured").toBeUndefined();
  expect(rb!.lifetime.contactBond, "second bond ruptured").toBeUndefined();
});

test("pheromone channels decay independently and cohorts emit only into their own channel", async ({ page }) => {
  test.setTimeout(240_000);
  const decay = await probe(page, {
    strength: 0,
    steps: 10,
    particleCount: 256,
    initialPopulationFraction: 0,
    config: { ...baseConfig, pheromones: { enabled: true, persistence: [0.5, 0.5, 0.5, 0.5], brushChannel: 0, rules: [] } },
    seedPheromones: [{ voxel: [16, 16, 16], channels: [8, 0, 0, 0] }],
    measurePheromones: true
  });
  const totals = decay.pheromoneTotals!;
  expect(totals[0], "seeded channel decays by persistence^steps").toBeLessThan(0.1);
  for (const other of totals.slice(1)) expect(other).toBeLessThan(1e-6);

  const emission = await probe(page, {
    strength: 0,
    steps: 20,
    particleCount: 256,
    initialPopulationFraction: 0,
    config: {
      ...baseConfig,
      pheromones: {
        enabled: true,
        persistence: [0.99, 0.99, 0.99, 0.99],
        brushChannel: 0,
        rules: [{ cohort: 0, emission: [1, 0, 0, 0], response: [0, 0, 0, 0] }]
      }
    },
    seedParticles: [{ position: [0, 0, 0], velocity: [0, 0, 0], cohort: 0 }],
    measurePheromones: true
  });
  const emitted = emission.pheromoneTotals!;
  expect(emitted[0], "cohort rule emits into channel 0").toBeGreaterThan(0.15);
  expect(emitted[0]).toBeLessThan(0.6);
  for (const other of emitted.slice(1)) expect(other, "other channels stay empty").toBeLessThan(1e-6);
});

test("the isolated evolution lab runs paired branches and leaves the live world untouched", async ({ page }) => {
  test.setTimeout(240_000);
  // Wait for the live world's first frame, then retry while the renderer is busy or still
  // initializing (an earlier probe may have left it mid-frame).
  await expect
    .poll(async () => page.evaluate(() => {
      const diagnostics = (window as unknown as { __lifesimDiagnostics?: () => { frames?: number } }).__lifesimDiagnostics?.();
      return (diagnostics?.frames ?? 0) > 0;
    }), { timeout: 60_000 })
    .toBe(true);
  let result: unknown = null;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      result = await page.evaluate(async () => {
        const fn = (window as unknown as { __lifesimEvolutionProbe?: (s: unknown) => Promise<unknown> }).__lifesimEvolutionProbe;
        if (!fn) throw new Error("Evolution probe is not registered");
        return fn({ seed: 42, ticks: 20, sampleEvery: 10, mutationA: 0, mutationB: 0.3, magnitude: 0.3, initialFood: 1, replenishment: 0.05 });
      });
      break;
    } catch (error) {
      const message = String(error);
      if (!message.includes("World renderer is busy") && !message.includes("World is not initialized")) throw error;
      await page.waitForTimeout(1000);
    }
  }
  expect(result, "evolution probe eventually produced a comparison").not.toBeNull();
  const probeResult = result as { liveWorldPreserved: boolean; comparison: { a: { mutation: number; samples: unknown[] }; b: { mutation: number; samples: unknown[] }; settings: { ticks: number } } };
  expect(probeResult.liveWorldPreserved, "live world bytes unchanged by the lab").toBe(true);
  const comparison = probeResult.comparison;
  expect(comparison.a.samples).toHaveLength(3);
  expect(comparison.b.samples).toHaveLength(3);
  expect(comparison.a.mutation).toBe(0);
  expect(comparison.b.mutation).toBe(0.3);
});

test("the exact energy ledger balances: created minus burned equals the resource change", async ({ page }) => {
  test.setTimeout(240_000);
  const metabolism = { ...sterile, initialFood: 0.5, basalCost: 0.01, movementCost: 0.05, intake: 0.05, replenishment: 0.02 };
  const result = await probe(page, {
    strength: 0,
    steps: 12,
    particleCount: 256,
    initialPopulationFraction: 0,
    config: { ...baseConfig, metabolism },
    seedParticles: [
      { position: [0, 0, 0], velocity: [0, 0, 0], cohort: 0, storedEnergy: 0.3, lifetime: 7 },
      { position: [0.1, 0, 0], velocity: [0.05, 0, 0], cohort: 1, storedEnergy: 0.5, lifetime: 3 }
    ],
    measureMetabolism: true
  });
  const stats = result.metabolismStats!;
  // Baseline: the two seeded lifetimes plus the fully stocked 32^3 food grid.
  const voxels = 32 * 32 * 32;
  const baseline = Math.round(0.3 * RESOURCE) + Math.round(0.5 * RESOURCE) + Math.round(0.5 * RESOURCE) * voxels;
  expect(stats.ledgerCreated, "replenishment creates food units").toBeGreaterThan(0);
  expect(stats.ledgerBurned, "basal cost and movement burn energy units").toBeGreaterThan(0);
  // Exact accounting: no created energy escapes the ledger.
  expect(stats.energyUnits + stats.foodUnits - baseline - stats.ledgerCreated + stats.ledgerBurned).toBe(0);
});

test("dense packing forms contact bonds and the bond count is deterministic", async ({ page }) => {
  test.setTimeout(240_000);
  const metabolism = { ...sterile, contactBondStrength: 0.02, contactFormationRange: 0.06, contactRestLength: 0.03, contactBreakRange: 0.12 };
  const config = { ...baseConfig, particleCount: 1024, metabolism };
  const seedParticles = Array.from({ length: 1024 }, (_, n) => {
    const y = 1 - (2 * (n + 0.5)) / 1024;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = Math.PI * (3 - Math.sqrt(5)) * n;
    const radius = 0.12 * Math.cbrt((n + 0.5) / 1024);
    return { position: [radius * ring * Math.cos(theta), radius * y, radius * ring * Math.sin(theta)], velocity: [0, 0, 0], cohort: 0, lifetime: n + 1 };
  });
  const run = async (): Promise<number> => {
    const result = await probe(page, {
      strength: 0,
      steps: 6,
      particleCount: 1024,
      initialPopulationFraction: 0,
      config,
      seedParticles,
      measureContacts: true
    });
    return result.contactBondCount!;
  };
  const first = await run();
  const second = await run();
  expect(first, "dense packing forms contact bonds").toBeGreaterThan(0);
  expect(second, "bond formation is deterministic").toBe(first);
});

test("the combined pheromone rules reproduce each alone channel exactly", async ({ page }) => {
  test.setTimeout(240_000);
  const particles = [
    ...Array.from({ length: 6 }, (_, k) => ({ position: [-0.35 + 0.02 * k, 0, 0], velocity: [0, 0, 0], cohort: 0 })),
    ...Array.from({ length: 6 }, (_, k) => ({ position: [0.35 + 0.02 * k, 0, 0], velocity: [0, 0, 0], cohort: 1 }))
  ];
  const run = async (rules: { cohort: number; emission: number[]; response: number[] }[]): Promise<number[]> => {
    const result = await probe(page, {
      strength: 0,
      steps: 18,
      particleCount: 256,
      initialPopulationFraction: 0,
      config: { ...baseConfig, pheromones: { enabled: true, persistence: [0.9, 0.9, 0.9, 0.9], brushChannel: 0, rules } },
      seedParticles: particles,
      measurePheromones: true
    });
    return result.pheromoneTotals!;
  };
  const alone0 = await run([{ cohort: 0, emission: [1, 0, 0, 0], response: [0.5, 0, 0, 0] }]);
  const alone1 = await run([{ cohort: 1, emission: [0, 1, 0, 0], response: [0, 0.5, 0, 0] }]);
  const combined = await run([
    { cohort: 0, emission: [1, 0, 0, 0], response: [0.5, 0, 0, 0] },
    { cohort: 1, emission: [0, 1, 0, 0], response: [0, 0.5, 0, 0] }
  ]);
  expect(alone0[0], "the alone channel-0 run emits").toBeGreaterThan(0);
  expect(alone0.slice(1).every(value => value === 0), "channel 0 stays alone-local").toBe(true);
  expect(alone1[1], "the alone channel-1 run emits").toBeGreaterThan(0);
  expect([alone1[0], alone1[2], alone1[3]].every(value => value === 0), "channel 1 stays alone-local").toBe(true);
  expect(combined[0], "combined channel 0 equals the alone channel-0 run").toBe(alone0[0]);
  expect(combined[1], "combined channel 1 equals the alone channel-1 run").toBe(alone1[1]);
  expect(combined[2], "channel 2 stays empty").toBe(0);
  expect(combined[3], "channel 3 stays empty").toBe(0);
});
