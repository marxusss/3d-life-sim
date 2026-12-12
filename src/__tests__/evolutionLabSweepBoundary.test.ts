import { describe, expect, it } from "vitest";
import { defaultSweepExperiment, sanitizeSweepExperiment, seedPredationWorld, type SweepExperiment } from "../evolutionLab";
import { energyLedgerResidual } from "../metabolismStatistics";
import { PARTICLE_STRIDE } from "../particleInspection";
import type { WorldState } from "../worldSnapshot";

// Boundary behavior of the predation sweep layer on main's Number domain.
// Post-merge update notes (open PRs at time of writing):
// - #8 (fix/evolution-sweep-guards) changes sanitizeSweepExperiment to a joint predator+prey cap
//   with proportional predator scale-down, and adds a default fallback for empty-after-filter rate
//   lists. Tests marked [POST-#8] will need their expected values updated when #8 merges.
// - #19 (fix/ledger-bigint) makes energyLedgerResidual return bigint. Tests marked [POST-#19]
//   need BigInt() expectations.
// The summary-line aggregation of maxAbsResidualUnits (evolutionLab.ts, Math.max over per-case
// values with Math.abs applied per sample) is only reachable through runPredationDifferentiationSweep,
// which requires a live WebGPU renderer and a DOM canvas; it is covered by e2e/evolution-webgpu.spec.ts
// instead. The sign-symmetry of the residual feeding that aggregation is pinned below via
// energyLedgerResidual, the pure primitive the sweep calls per sample.

const stubWorld = (particleCount: number): WorldState => {
  const ids = new Uint32Array(particleCount);
  for (let i = 0; i < particleCount; i++) ids[i] = i + 1;
  const metabolism = {
    energy: new Float64Array(particleCount),
    food: new Float64Array(4),
    lineage: new Int32Array(particleCount * 4),
    activity: new Float64Array(particleCount),
    ledger: {},
    genome: new Float64Array(particleCount),
    contacts: new Int32Array(particleCount * 8),
  };
  return {
    config: {} as WorldState["config"], timestep: 0, simulationTime: 0, accumulator: 0, renderLerpT: 0, morphStepsRemaining: 0,
    particles: new Float32Array(particleCount * PARTICLE_STRIDE), previousParticles: new Float32Array(particleCount * PARTICLE_STRIDE),
    ids, field: new Float32Array(4), previousField: new Float32Array(4), ecology: null, metabolism,
  } as unknown as WorldState;
};

const cohortCounts = (state: WorldState, particleCount: number) => {
  let predators = 0; let prey = 0;
  for (let slot = 0; slot < particleCount; slot++) {
    const cohort = state.particles[slot * PARTICLE_STRIDE + 3];
    if (cohort === 0) predators++;
    else if (cohort === 1) prey++;
  }
  return { predators, prey };
};

const stubStats = (energyUnits: number) => ({ energyUnits, foodUnits: 0, ledgerCreated: 0, ledgerBurned: 0 });

describe("predation sweep sanitization boundaries (main Number domain)", () => {
  it("clamps a predator-only overflow to the particle budget, leaving prey untouched [POST-#8]", () => {
    // main clamps each cohort independently, so the joint total may still exceed the budget
    // (522 > 512 here); #8 replaces this with proportional predator scale-down.
    const s = sanitizeSweepExperiment({ ...defaultSweepExperiment, predatorCount: 600, preyCount: 10 });
    expect(s).toMatchObject({ particleCount: 512, predatorCount: 512, preyCount: 10 });
  });

  it("clamps a prey-only overflow to the particle budget, leaving predators untouched [POST-#8]", () => {
    const s = sanitizeSweepExperiment({ ...defaultSweepExperiment, predatorCount: 8, preyCount: 600 });
    expect(s).toMatchObject({ particleCount: 512, predatorCount: 8, preyCount: 512 });
  });

  it("keeps a joint cap that lands exactly on particleCount unchanged", () => {
    // 400 + 112 == 512: valid on main AND under #8's joint cap, so this survives both merges.
    const s = sanitizeSweepExperiment({ ...defaultSweepExperiment, predatorCount: 400, preyCount: 112 });
    expect(s).toMatchObject({ particleCount: 512, predatorCount: 400, preyCount: 112 });
  });
});

describe("seedPredationWorld placement boundaries", () => {
  it("places predators first and silently truncates prey at the budget", () => {
    // 400 + 400 in a 512-particle world: predators take 400 slots, prey placement stops at 112.
    // seedPredationWorld is untouched by #8, so this pins main's truncation mechanism directly.
    const state = stubWorld(512);
    seedPredationWorld(state, { predatorCount: 400, preyCount: 400, particleCount: 512 } as SweepExperiment);
    expect(cohortCounts(state, 512)).toEqual({ predators: 400, prey: 112 });
  });

  it("leaves zero prey when predators alone consume the budget", () => {
    const state = stubWorld(512);
    seedPredationWorld(state, { predatorCount: 512, preyCount: 512, particleCount: 512 } as SweepExperiment);
    expect(cohortCounts(state, 512)).toEqual({ predators: 512, prey: 0 });
  });
});

describe("rate list sanitization", () => {
  it("falls back to the sorted default list for non-array input", () => {
    const s = sanitizeSweepExperiment({ ...defaultSweepExperiment, predationRates: undefined as unknown as number[] });
    expect(s.predationRates).toEqual([0, 0.25, 1]);
  });

  it("dedupes, sorts, and clamps mixed values into [0, 1]", () => {
    const s = sanitizeSweepExperiment({ ...defaultSweepExperiment, predationRates: [0.9, 0.1, 2, 0.1, -1] });
    expect(s.predationRates).toEqual([0, 0.1, 0.9, 1]);
  });

  it("returns an empty list when every value is filtered out [POST-#8]", () => {
    // main has no empty-after-filter fallback, so the sweep would run zero cases; #8 adds the
    // sorted-default fallback.
    const s = sanitizeSweepExperiment({ ...defaultSweepExperiment, predationRates: [NaN, NaN] });
    expect(s.predationRates).toEqual([]);
  });
});

describe("residual sign boundary feeding maxAbsResidualUnits aggregation", () => {
  it("treats positive and negative residuals symmetrically and passes zero exactly [POST-#19]", () => {
    // maxAbsResidualUnits applies Math.abs per sample before Math.max, so sign must not matter;
    // energyLedgerResidual is the pure primitive the sweep calls. Becomes bigint under #19.
    const pos = energyLedgerResidual(stubStats(105) as never, 100);
    const neg = energyLedgerResidual(stubStats(95) as never, 100);
    const zero = energyLedgerResidual(stubStats(100) as never, 100);
    expect(Math.abs(pos)).toBe(Math.abs(neg));
    expect(Number(pos)).toBe(5);
    expect(Number(neg)).toBe(-5);
    expect(Number(zero)).toBe(0);
  });
});
