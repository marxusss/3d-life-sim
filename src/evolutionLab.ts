import { RealtimeGpuSim3d, defaultLiveGpu3dConfig, type LiveGpu3dConfig } from "./realtimeGpuSim3d";
import { ACTIVITY_UNIT, LINEAGE_WORDS, RESOURCE_UNIT, defaultMetabolism } from "./resourceMetabolism";
import { energyLedgerResidual, summarizeMetabolism } from "./metabolismStatistics";
import type { RenderControls } from "./renderControls";
import type { WorldState } from "./worldSnapshot";
import { CONTACT_WORDS } from "./contactBonds";
import type { PheromoneRule } from "./pheromoneChannels";
import { PARTICLE_STRIDE } from "./particleInspection";

export type EvolutionExperiment = { seed: number; ticks: number; sampleEvery: number; mutationA: number; mutationB: number; magnitude: number; initialFood: number; replenishment: number };
export type EvolutionSample = { tick: number; population: number; descendants: number; generation: number; meanActivity: number; energy: number; food: number; histogram: number[]; energyHistogram: number[]; foodHistogram: number[]; recordedStarts: string; recordedEnds: string };
export type EvolutionTrial = { mutation: number; samples: EvolutionSample[] };
export type EvolutionComparison = { settings: EvolutionExperiment; a: EvolutionTrial; b: EvolutionTrial };

export const defaultEvolutionExperiment: EvolutionExperiment = { seed: 42, ticks: 60, sampleEvery: 10, mutationA: 0, mutationB: 0.3, magnitude: 0.3, initialFood: 1, replenishment: 0.05 };

export function sanitizeEvolutionExperiment(input: EvolutionExperiment): EvolutionExperiment {
  const n = (value: number, fallback: number, low: number, high: number) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;
  const d = defaultEvolutionExperiment;
  return { seed: Math.floor(n(input.seed, d.seed, 0, 0xffffffff)), ticks: Math.floor(n(input.ticks, d.ticks, 1, 240)), sampleEvery: Math.floor(n(input.sampleEvery, d.sampleEvery, 1, 240)), mutationA: n(input.mutationA, d.mutationA, 0, 1), mutationB: n(input.mutationB, d.mutationB, 0, 1), magnitude: n(input.magnitude, d.magnitude, 0, 1), initialFood: n(input.initialFood, d.initialFood, 0, 1), replenishment: n(input.replenishment, d.replenishment, 0, 1) };
}

export function experimentConfig(input: EvolutionExperiment): LiveGpu3dConfig {
  const s = sanitizeEvolutionExperiment(input);
  return { ...defaultLiveGpu3dConfig, seed: s.seed, width: 32, height: 32, depth: 32, particleCount: 1024, cohorts: 1, initialPopulationFraction: 0, worldForces: [], hazardRate: 0, recycleEnabled: false, metabolism: { ...defaultMetabolism, enabled: true, initialFood: s.initialFood, initialEnergy: 0.5, basalCost: 0.02, movementCost: 0.2, intake: 0.1, replenishment: s.replenishment, diffusion: 0.2, reproduction: true, reproductionThreshold: 0.75, offspringEnergy: 0.25, mutationProbability: 0, mutationMagnitude: s.magnitude } };
}

export function seedExperimentWorld(state: WorldState): void {
  const m = state.metabolism;
  if (!m?.lineage || !m.activity) throw new Error("Evolution experiment requires lifetime resources");
  state.particles.fill(0);
  for (let i = 3; i < state.particles.length; i += PARTICLE_STRIDE) state.particles[i] = -1;
  m.energy.fill(0); m.lineage.fill(0); m.activity.fill(0);
  for (let i = 0; i < 16; i++) {
    const id = state.ids[i];
    const angle = 2 * Math.PI * i / 16;
    state.particles.set([0.5*Math.cos(angle), 0.5*Math.sin(angle), 0, 0, -0.001*Math.sin(angle), 0.001*Math.cos(angle), 0, 0], i * PARTICLE_STRIDE);
    m.energy[id] = RESOURCE_UNIT / 2;
    m.lineage[id * LINEAGE_WORDS] = 1;
    m.activity[id] = ACTIVITY_UNIT;
  }
  state.previousParticles.set(state.particles);
}

export async function runEvolutionComparison(input: EvolutionExperiment, controls: RenderControls): Promise<EvolutionComparison> {
  const settings = sanitizeEvolutionExperiment(input);
  const canvas = document.createElement("canvas");
  canvas.width = 32; canvas.height = 32;
  const renderer = new RealtimeGpuSim3d();
  try {
    const config = experimentConfig(settings);
    await renderer.render(canvas, { ...controls, rayResolution: 32 }, false, false, config);
    const checkpoint = await renderer.captureWorld();
    seedExperimentWorld(checkpoint);
    const branch = async (mutation: number): Promise<EvolutionTrial> => {
      const branchConfig = { ...config, metabolism: { ...config.metabolism!, mutationProbability: mutation } };
      await renderer.restoreWorld(canvas, { ...checkpoint, config: branchConfig });
      const samples: EvolutionSample[] = [];
      const sample = async (tick: number) => {
        const s = await renderer.captureMetabolismStats();
        samples.push({ tick, population: s.energized, descendants: s.descendants, generation: s.maxGeneration, meanActivity: s.meanActivity, energy: s.energyUnits / RESOURCE_UNIT, food: s.foodUnits / RESOURCE_UNIT, histogram: s.activityHistogram, energyHistogram: s.energyHistogram, foodHistogram: s.foodHistogram, recordedStarts: s.recordedStarts, recordedEnds: s.recordedEnds });
      };
      await sample(0);
      for (let tick = 0; tick < settings.ticks;) {
        const count = Math.min(settings.sampleEvery, settings.ticks - tick);
        await renderer.advanceSteps(canvas, branchConfig, count);
        tick += count;
        await sample(tick);
      }
      return { mutation, samples };
    };
    const a = await branch(settings.mutationA);
    const b = await branch(settings.mutationB);
    return { settings, a, b };
  } finally { renderer.dispose(); }
}

// --- E2: controlled predator/prey + differentiation sweep --------------------------------
//
// Every case runs a closed, seeded predator/prey world and checks the exact energy ledger:
//   energyUnits + foodUnits - baselineUnits == ledgerCreated - ledgerBurned
// must hold as integers (units of 1/65536) at every sample. Predation, reproduction and food
// intake only transfer units; the shader ledger counts every created and burned unit, so a
// nonzero residual would mean the simulation created or destroyed energy out of nowhere.

export type SweepExperiment = {
  seed: number;
  ticks: number;
  sampleEvery: number;
  predationRates: number[];
  differentiationThresholds: number[];
  hysteresis: number;
  predatorCount: number;
  preyCount: number;
  particleCount: number;
  initialFood: number;
  replenishment: number;
};

export const defaultSweepExperiment: SweepExperiment = {
  seed: 7, ticks: 120, sampleEvery: 20,
  predationRates: [0, 0.25, 1],
  differentiationThresholds: [0, 0.5, 0.9],
  hysteresis: 0.15,
  predatorCount: 16, preyCount: 64, particleCount: 512,
  initialFood: 1, replenishment: 0.05
};

export function sanitizeSweepExperiment(input: SweepExperiment): SweepExperiment {
  const d = defaultSweepExperiment;
  const n = (value: number, fallback: number, low: number, high: number) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;
  const rateList = (value: unknown, fallback: number[]) => {
    const list = Array.isArray(value) ? value.filter(v => Number.isFinite(v)).map(v => Math.max(0, Math.min(1, v))) : fallback;
    const clean = [...new Set(list)].sort((a, b) => a - b);
    // An empty (or NaN-emptied) list would run zero cases and report a vacuous pass, so fall back to defaults.
    return clean.length > 0 ? clean : [...new Set(fallback)].sort((a, b) => a - b);
  };
  const count = (value: number, fallback: number) => Math.floor(n(value, fallback, 0, 65536));
  const particleCount = Math.max(128, count(input.particleCount, d.particleCount));
  // Both cohorts must fit: seedPredationWorld places predators first and silently drops anything
  // past the budget, which would turn "prey extinct" into a seeding artifact. On overflow, scale
  // predators down proportionally and give prey the remainder.
  let predatorCount = Math.min(count(input.predatorCount, d.predatorCount), particleCount);
  let preyCount = Math.min(count(input.preyCount, d.preyCount), particleCount);
  if (predatorCount + preyCount > particleCount) {
    predatorCount = Math.floor(predatorCount * particleCount / (predatorCount + preyCount));
    preyCount = particleCount - predatorCount;
  }
  return {
    seed: Math.floor(n(input.seed, d.seed, 0, 0xffffffff)),
    ticks: Math.floor(n(input.ticks, d.ticks, 1, 240)),
    sampleEvery: Math.floor(n(input.sampleEvery, d.sampleEvery, 1, 240)),
    predationRates: rateList(input.predationRates, d.predationRates),
    differentiationThresholds: rateList(input.differentiationThresholds, d.differentiationThresholds),
    hysteresis: n(input.hysteresis, d.hysteresis, 0, 1),
    predatorCount,
    preyCount,
    particleCount,
    initialFood: n(input.initialFood, d.initialFood, 0, 1),
    replenishment: n(input.replenishment, d.replenishment, 0, 1)
  };
}

export function sweepConfig(s: SweepExperiment): LiveGpu3dConfig {
  return { ...defaultLiveGpu3dConfig, seed: s.seed, width: 32, height: 32, depth: 32, particleCount: s.particleCount, cohorts: 2, initialPopulationFraction: 0, worldForces: [], hazardRate: 0, recycleEnabled: false,
    metabolism: { ...defaultMetabolism, enabled: true, initialFood: s.initialFood, initialEnergy: 0.5, basalCost: 0.02, movementCost: 0.05, intake: 0.02, replenishment: s.replenishment, diffusion: 0, reproduction: false, predationRange: 0.25, differentiationHysteresis: s.hysteresis } };
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

// Deterministic shell placement: no RNG, identical layout on every device and run.
export function seedPredationWorld(state: WorldState, s: SweepExperiment): void {
  const m = state.metabolism;
  if (!m?.lineage || !m.activity || !m.ledger) throw new Error("Sweep requires lifetime resources");
  const lineage = m.lineage, activity = m.activity;
  state.particles.fill(0);
  for (let i = 3; i < state.particles.length; i += PARTICLE_STRIDE) state.particles[i] = -1;
  m.energy.fill(0); lineage.fill(0); activity.fill(0); m.genome?.fill(0); m.contacts?.fill(0);
  // One mixed cluster: predators and prey interleave inside a single golden-angle ball so
  // encounters within predationRange actually happen (static velocities, no pursuit forces).
  let n = 0;
  const place = (cohort: number, count: number, energyUnits: number, offset: number) => {
    for (let k = 0; k < count && n < s.particleCount; k++) {
      const id = state.ids[n];
      const t = (k + 0.5) / count;
      const r = 0.3 * Math.cbrt(t);
      const theta = GOLDEN_ANGLE * (k + offset);
      const phi = Math.acos(1 - 2 * t);
      state.particles.set([r * Math.sin(phi) * Math.cos(theta), r * Math.sin(phi) * Math.sin(theta), r * Math.cos(phi), cohort, 0, 0, 0, 0], n * PARTICLE_STRIDE);
      m.energy[id] = Math.round(energyUnits * RESOURCE_UNIT);
      lineage[id * LINEAGE_WORDS] = n + 1;
      activity[id] = ACTIVITY_UNIT;
      n++;
    }
  };
  place(0, s.predatorCount, 0.6, 0);
  place(1, s.preyCount, 0.4, s.predatorCount);
  state.previousParticles.set(state.particles);
}

export type SweepSample = {
  tick: number;
  predatorsInCohort0: number;
  predatorsInCohort1: number;
  preyInCohort0: number;
  preyInCohort1: number;
  predatorEnergyUnits: number;
  preyEnergyUnits: number;
  energyUnits: number;
  foodUnits: number;
  ledgerCreated: number;
  ledgerBurned: number;
  residualUnits: number;
  meanActivity: number;
  descendants: number;
  maxGeneration: number;
};

export type SweepCase = {
  predationRate: number;
  differentiationThreshold: number;
  baselineUnits: number;
  samples: SweepSample[];
  maxAbsResidualUnits: number;
  ledgerExact: boolean;
  preySurvived: boolean;
  finalPredators: number;
  finalPrey: number;
};

export type SweepResult = {
  settings: SweepExperiment;
  cases: SweepCase[];
  summary: {
    caseCount: number;
    ledgerExact: boolean;
    maxAbsResidualUnits: number;
    preySurvivedByRate: Record<string, boolean>;
  };
};

const stateUnitSum = (state: WorldState): number => {
  const m = state.metabolism;
  if (!m) throw new Error("Sweep requires enabled metabolism");
  let units = 0;
  for (const value of m.energy) units += value;
  for (const value of m.food) units += value;
  return units;
};

export async function runPredationDifferentiationSweep(input: SweepExperiment, controls: RenderControls): Promise<SweepResult> {
  const settings = sanitizeSweepExperiment(input);
  const canvas = document.createElement("canvas");
  canvas.width = 32; canvas.height = 32;
  const renderer = new RealtimeGpuSim3d();
  try {
    const config = sweepConfig(settings);
    await renderer.render(canvas, { ...controls, rayResolution: 32 }, false, false, config);
    const checkpoint = await renderer.captureWorld();
    seedPredationWorld(checkpoint, settings);
    const seeded = { ...checkpoint, particles: new Float32Array(checkpoint.particles), previousParticles: new Float32Array(checkpoint.previousParticles) };
    const baselineUnits = stateUnitSum(seeded);
    // Classify by identity, not slot: the sim sorts particles every SORT_INTERVAL_STEPS,
    // so slot positions permute while identities stay stable.
    const initialCohort = new Map<number, number>();
    for (let slot = 0; slot < seeded.ids.length; slot++) {
      const cohort = seeded.particles[slot * PARTICLE_STRIDE + 3];
      if (cohort >= 0) initialCohort.set(seeded.ids[slot], cohort >= 0.5 ? 1 : 0);
    }
    const cases: SweepCase[] = [];
    for (const predationRate of settings.predationRates) {
      for (const differentiationThreshold of settings.differentiationThresholds) {
        const caseConfig = { ...config, metabolism: { ...config.metabolism!, predationRate, differentiationThreshold } };
        await renderer.restoreWorld(canvas, { ...seeded, config: caseConfig });
        const samples: SweepSample[] = [];
        const sample = async (tick: number): Promise<SweepSample> => {
          const state = await renderer.captureWorld();
          const stats = summarizeMetabolism(state.metabolism!, tick);
          let predatorsInCohort0 = 0, predatorsInCohort1 = 0, preyInCohort0 = 0, preyInCohort1 = 0;
          let predatorEnergyUnits = 0, preyEnergyUnits = 0;
          for (let slot = 0; slot < state.ids.length; slot++) {
            const cohort = state.particles[slot * PARTICLE_STRIDE + 3];
            if (cohort < 0) continue;
            const id = state.ids[slot];
            const energy = state.metabolism!.energy[id];
            const initial = initialCohort.get(id);
            const inCohort1 = cohort >= 0.5;
            if (initial === 1) {
              if (inCohort1) { preyInCohort1++; preyEnergyUnits += energy; } else { preyInCohort0++; preyEnergyUnits += energy; }
            } else {
              if (inCohort1) { predatorsInCohort1++; predatorEnergyUnits += energy; } else { predatorsInCohort0++; predatorEnergyUnits += energy; }
            }
          }
          return { tick, predatorsInCohort0, predatorsInCohort1, preyInCohort0, preyInCohort1, predatorEnergyUnits, preyEnergyUnits,
            energyUnits: stats.energyUnits, foodUnits: stats.foodUnits, ledgerCreated: stats.ledgerCreated, ledgerBurned: stats.ledgerBurned,
            residualUnits: energyLedgerResidual(stats, baselineUnits), meanActivity: stats.meanActivity, descendants: stats.descendants, maxGeneration: stats.maxGeneration };
        };
        samples.push(await sample(0));
        for (let tick = 0; tick < settings.ticks;) {
          const count = Math.min(settings.sampleEvery, settings.ticks - tick);
          await renderer.advanceSteps(canvas, caseConfig, count);
          tick += count;
          samples.push(await sample(tick));
        }
        const maxAbsResidualUnits = Math.max(...samples.map(entry => Math.abs(entry.residualUnits)));
        const final = samples[samples.length - 1];
        cases.push({ predationRate, differentiationThreshold, baselineUnits, samples, maxAbsResidualUnits,
          ledgerExact: maxAbsResidualUnits === 0,
          preySurvived: final.preyInCohort0 + final.preyInCohort1 > 0,
          finalPredators: final.predatorsInCohort0 + final.predatorsInCohort1,
          finalPrey: final.preyInCohort0 + final.preyInCohort1 });
      }
    }
    const preySurvivedByRate: Record<string, boolean> = {};
    for (const entry of cases) {
      const key = String(entry.predationRate);
      preySurvivedByRate[key] = (preySurvivedByRate[key] ?? true) && entry.preySurvived;
    }
    return { settings, cases, summary: { caseCount: cases.length, ledgerExact: cases.every(entry => entry.ledgerExact), maxAbsResidualUnits: cases.length > 0 ? Math.max(...cases.map(entry => entry.maxAbsResidualUnits)) : 0, preySurvivedByRate } };
  } finally { renderer.dispose(); }
}

// --- E2: contact-bond formation/rupture stress at capacity --------------------------------
//
// Stress the same-bin contact discovery and the reciprocal bond records at a particle count far
// above the acceptance fixtures, dense enough that several candidates compete for one grid cell.
// The formation phase proves bonds form and stay reciprocal; the rupture phase launches the
// cluster apart and proves every bond ruptures past the break range. The formation phase is run
// twice from the identical seeded checkpoint to prove determinism.

export type BondStressExperiment = {
  seed: number;
  particleCount: number;
  clusterRadius: number;
  formationSteps: number;
  ruptureSteps: number;
  launchSpeed: number;
  bondStrength: number;
  formationRange: number;
  restLength: number;
  breakRange: number;
};

export const defaultBondStressExperiment: BondStressExperiment = {
  seed: 11, particleCount: 8192, clusterRadius: 0.12,
  formationSteps: 8, ruptureSteps: 12, launchSpeed: 0.5,
  bondStrength: 0.05, formationRange: 0.06, restLength: 0.03, breakRange: 0.12
};

export type BondStressSeriesEntry = { tick: number; bonds: number };

export type BondStressResult = {
  settings: BondStressExperiment;
  formation: { bondSeries: BondStressSeriesEntry[]; peakBonds: number; finalBonds: number };
  rupture: { bondSeries: BondStressSeriesEntry[]; peakBonds: number; finalBonds: number; rupturedBonds: number };
  deterministic: boolean;
  ledgerExact: boolean;
  maxAbsResidualUnits: number;
  ledgerCreated: number;
  ledgerBurned: number;
};

export function sanitizeBondStressExperiment(input: BondStressExperiment): BondStressExperiment {
  const d = defaultBondStressExperiment;
  const n = (value: number, fallback: number, low: number, high: number) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;
  return {
    seed: Math.floor(n(input.seed, d.seed, 0, 0xffffffff)),
    particleCount: Math.floor(n(input.particleCount, d.particleCount, 128, 65536)),
    clusterRadius: n(input.clusterRadius, d.clusterRadius, 0.01, 1),
    formationSteps: Math.floor(n(input.formationSteps, d.formationSteps, 1, 60)),
    ruptureSteps: Math.floor(n(input.ruptureSteps, d.ruptureSteps, 1, 60)),
    launchSpeed: n(input.launchSpeed, d.launchSpeed, 0, 2),
    bondStrength: n(input.bondStrength, d.bondStrength, 0, 1),
    formationRange: n(input.formationRange, d.formationRange, 0.005, 0.5),
    restLength: n(input.restLength, d.restLength, 0.001, 0.5),
    breakRange: n(input.breakRange, d.breakRange, 0.001, 1)
  };
}

export function bondStressConfig(s: BondStressExperiment, launched: boolean): LiveGpu3dConfig {
  return { ...defaultLiveGpu3dConfig, seed: s.seed, width: 32, height: 32, depth: 32, particleCount: s.particleCount, cohorts: 1, initialPopulationFraction: 0, worldForces: [], hazardRate: 0, recycleEnabled: false,
    // drag 1.0 keeps a launch velocity alive; the authored cockpit drag damps it to nothing in one step.
    drag: launched ? 1.0 : 0.125,
    metabolism: { ...defaultMetabolism, enabled: true, initialFood: 0, initialEnergy: 0.5, basalCost: 0.001, movementCost: 0.05, intake: 0, replenishment: 0, diffusion: 0, reproduction: false,
      contactBondStrength: s.bondStrength, contactFormationRange: s.formationRange, contactRestLength: s.restLength, contactBreakRange: s.breakRange } };
}

// Deterministic uniform-ball sunflower packing; launch adds a radial outward velocity.
export function seedBondCluster(state: WorldState, s: BondStressExperiment, launched: boolean): void {
  const m = state.metabolism;
  if (!m?.lineage || !m.activity || !m.contacts || !m.ledger) throw new Error("Bond stress requires lifetime resources and contact bonds");
  state.particles.fill(0);
  for (let i = 3; i < state.particles.length; i += PARTICLE_STRIDE) state.particles[i] = -1;
  m.energy.fill(0); m.lineage.fill(0); m.activity.fill(0); m.genome?.fill(0); m.contacts.fill(0);
  const count = Math.min(s.particleCount, state.ids.length);
  for (let n = 0; n < count; n++) {
    const id = state.ids[n];
    const y = count === 1 ? 0 : 1 - (2 * (n + 0.5)) / count;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * n;
    const radius = s.clusterRadius * Math.cbrt((n + 0.5) / count);
    const x = radius * ring * Math.cos(theta), py = radius * y, pz = radius * ring * Math.sin(theta);
    const speed = launched && radius > 1e-6 ? s.launchSpeed / radius : 0;
    state.particles.set([x, py, pz, 0, x * speed, py * speed, pz * speed, 0], n * PARTICLE_STRIDE);
    m.energy[id] = Math.round(0.5 * RESOURCE_UNIT);
    m.lineage[id * LINEAGE_WORDS] = n + 1;
    m.activity[id] = ACTIVITY_UNIT;
  }
  state.previousParticles.set(state.particles);
}

// Each bond is recorded on both partners; count every pair once (partner slot > own slot).
export function countContactBonds(state: WorldState): number {
  const contacts = state.metabolism?.contacts;
  if (!contacts) return 0;
  let bonds = 0;
  for (let i = 0; i < contacts.length; i += CONTACT_WORDS) {
    const partner = contacts[i + 1];
    if (partner && partner - 1 > i / CONTACT_WORDS) bonds++;
  }
  return bonds;
}

const sameWorld = (a: WorldState, b: WorldState): boolean => {
  if (a.particles.length !== b.particles.length) return false;
  for (let i = 0; i < a.particles.length; i++) if (a.particles[i] !== b.particles[i]) return false;
  const ca = a.metabolism?.contacts, cb = b.metabolism?.contacts;
  if ((ca?.length ?? 0) !== (cb?.length ?? 0)) return false;
  if (ca && cb) for (let i = 0; i < ca.length; i++) if (ca[i] !== cb[i]) return false;
  const ea = a.metabolism?.energy, eb = b.metabolism?.energy;
  if (ea && eb) for (let i = 0; i < ea.length; i++) if (ea[i] !== eb[i]) return false;
  return true;
};

export async function runContactBondStress(input: BondStressExperiment, controls: RenderControls): Promise<BondStressResult> {
  const settings = sanitizeBondStressExperiment(input);
  const canvas = document.createElement("canvas");
  canvas.width = 32; canvas.height = 32;
  const renderer = new RealtimeGpuSim3d();
  try {
    const config = bondStressConfig(settings, false);
    await renderer.render(canvas, { ...controls, rayResolution: 32 }, false, false, config);
    const checkpoint = await renderer.captureWorld();
    seedBondCluster(checkpoint, settings, false);
    const runFormation = async (): Promise<{ series: BondStressSeriesEntry[]; final: WorldState; baselineUnits: number }> => {
      await renderer.restoreWorld(canvas, { ...checkpoint, config });
      const baselineUnits = stateUnitSum(await renderer.captureWorld());
      const series: BondStressSeriesEntry[] = [];
      let final = await renderer.captureWorld();
      series.push({ tick: 0, bonds: countContactBonds(final) });
      for (let tick = 1; tick <= settings.formationSteps; tick++) {
        await renderer.advanceSteps(canvas, config, 1);
        final = await renderer.captureWorld();
        series.push({ tick, bonds: countContactBonds(final) });
      }
      return { series, final, baselineUnits };
    };
    const first = await runFormation();
    const second = await runFormation();
    const deterministic = sameWorld(first.final, second.final);
    // Rupture: same seeded cluster, radial launch velocities, undamped.
    const launchedConfig = bondStressConfig(settings, true);
    await renderer.restoreWorld(canvas, { ...checkpoint, config: launchedConfig });
    const launchedState = await renderer.captureWorld();
    seedBondCluster(launchedState, settings, true);
    await renderer.restoreWorld(canvas, launchedState);
    const baselineUnits = stateUnitSum(launchedState);
    const ruptureSeries: BondStressSeriesEntry[] = [];
    let final = await renderer.captureWorld();
    ruptureSeries.push({ tick: 0, bonds: countContactBonds(final) });
    for (let tick = 1; tick <= settings.ruptureSteps; tick++) {
      await renderer.advanceSteps(canvas, launchedConfig, 1);
      final = await renderer.captureWorld();
      ruptureSeries.push({ tick, bonds: countContactBonds(final) });
    }
    const created = Number(final.metabolism?.ledger?.created ?? 0);
    const burned = Number(final.metabolism?.ledger?.burned ?? 0);
    const residual = stateUnitSum(final) - baselineUnits - created + burned;
    const peak = (series: BondStressSeriesEntry[]) => Math.max(...series.map(entry => entry.bonds));
    const rupturePeak = peak(ruptureSeries);
    return {
      settings,
      formation: { bondSeries: first.series, peakBonds: peak(first.series), finalBonds: first.series[first.series.length - 1].bonds },
      rupture: { bondSeries: ruptureSeries, peakBonds: rupturePeak, finalBonds: ruptureSeries[ruptureSeries.length - 1].bonds, rupturedBonds: Math.max(0, rupturePeak - ruptureSeries[ruptureSeries.length - 1].bonds) },
      deterministic,
      ledgerExact: residual === 0,
      maxAbsResidualUnits: Math.abs(residual),
      ledgerCreated: created,
      ledgerBurned: burned
    };
  } finally { renderer.dispose(); }
}

// --- E2: independent pheromone-channel A/B ------------------------------------------------
//
// Branch A lets cohort 0 emit and respond on channel 0 only; branch B lets cohort 1 do the same
// on channel 1; the combined branch runs both cohorts at once. If channels are truly independent,
// the combined branch reproduces branch A's channel-0 trajectory and branch B's channel-1
// trajectory exactly, and the idle channels stay empty.

export type PheromoneABExperiment = {
  seed: number;
  steps: number;
  sampleEvery: number;
  persistence: number;
  particlesPerCohort: number;
  particleCount: number;
  emission: number;
  response: number;
};

export const defaultPheromoneABExperiment: PheromoneABExperiment = {
  seed: 5, steps: 24, sampleEvery: 6, persistence: 0.9,
  particlesPerCohort: 8, particleCount: 256, emission: 1, response: 0.5
};

export type PheromoneBranchResult = {
  name: "channel-0-only" | "channel-1-only" | "combined";
  rules: PheromoneRule[];
  series: { step: number; totals: number[] }[];
  finalTotals: number[];
};

export type PheromoneABResult = {
  settings: PheromoneABExperiment;
  branches: PheromoneBranchResult[];
  checks: {
    channel0EmitsOnlyIntoChannel0: boolean;
    channel1EmitsOnlyIntoChannel1: boolean;
    combinedChannel0MatchesAlone: boolean;
    combinedChannel1MatchesAlone: boolean;
    maxAbsDiffChannel0: number;
    maxAbsDiffChannel1: number;
    combinedIdleChannelsEmpty: boolean;
  };
};

export function sanitizePheromoneABExperiment(input: PheromoneABExperiment): PheromoneABExperiment {
  const d = defaultPheromoneABExperiment;
  const n = (value: number, fallback: number, low: number, high: number) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;
  const particleCount = Math.floor(n(input.particleCount, d.particleCount, 128, 65536));
  return {
    seed: Math.floor(n(input.seed, d.seed, 0, 0xffffffff)),
    steps: Math.floor(n(input.steps, d.steps, 1, 240)),
    sampleEvery: Math.floor(n(input.sampleEvery, d.sampleEvery, 1, 240)),
    persistence: n(input.persistence, d.persistence, 0, 1),
    // runPheromoneChannelAB fills cohort 0 first; both cohorts must fit the particle budget.
    particlesPerCohort: Math.min(Math.floor(n(input.particlesPerCohort, d.particlesPerCohort, 1, 4096)), Math.floor(particleCount / 2)),
    particleCount,
    emission: n(input.emission, d.emission, 0, 2),
    response: n(input.response, d.response, 0, 1)
  };
}

export async function runPheromoneChannelAB(input: PheromoneABExperiment, controls: RenderControls): Promise<PheromoneABResult> {
  const settings = sanitizePheromoneABExperiment(input);
  const canvas = document.createElement("canvas");
  canvas.width = 32; canvas.height = 32;
  const renderer = new RealtimeGpuSim3d();
  try {
    const base: LiveGpu3dConfig = { ...defaultLiveGpu3dConfig, seed: settings.seed, width: 32, height: 32, depth: 32, particleCount: settings.particleCount, cohorts: 2, initialPopulationFraction: 0, worldForces: [], hazardRate: 0, recycleEnabled: false };
    await renderer.render(canvas, { ...controls, rayResolution: 32 }, false, false, base);
    const checkpoint = await renderer.captureWorld();
    // Both cohorts sit at fixed deterministic positions; only the pheromone rules differ per branch.
    const state = { ...checkpoint, particles: new Float32Array(checkpoint.particles), previousParticles: new Float32Array(checkpoint.previousParticles) };
    state.particles.fill(0);
    for (let i = 3; i < state.particles.length; i += PARTICLE_STRIDE) state.particles[i] = -1;
    for (let n = 0; n < settings.particlesPerCohort * 2 && n < state.ids.length; n++) {
      const cohort = n < settings.particlesPerCohort ? 0 : 1;
      const k = n % Math.max(1, settings.particlesPerCohort);
      const center = cohort === 0 ? -0.35 : 0.35;
      const y = 1 - (2 * (k + 0.5)) / settings.particlesPerCohort;
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = GOLDEN_ANGLE * k;
      const radius = 0.12 * Math.cbrt((k + 0.5) / settings.particlesPerCohort);
      state.particles.set([center + radius * ring * Math.cos(theta), radius * y, radius * ring * Math.sin(theta), cohort, 0, 0, 0, 0], n * PARTICLE_STRIDE);
    }
    state.previousParticles.set(state.particles);
    const branch = async (name: PheromoneBranchResult["name"], rules: PheromoneRule[]): Promise<PheromoneBranchResult> => {
      const config: LiveGpu3dConfig = { ...base, pheromones: { enabled: true, persistence: [settings.persistence, settings.persistence, settings.persistence, settings.persistence], brushChannel: 0, rules } };
      await renderer.restoreWorld(canvas, { ...state, config });
      const series: PheromoneBranchResult["series"] = [];
      for (let step = 0; step < settings.steps;) {
        const count = Math.min(settings.sampleEvery, settings.steps - step);
        await renderer.advanceSteps(canvas, config, count);
        step += count;
        const field = (await renderer.captureWorld()).ecology;
        const totals = [0, 0, 0, 0];
        if (field) for (let i = 0; i < field.length; i++) totals[i % 4] += field[i];
        series.push({ step, totals });
      }
      return { name, rules, series, finalTotals: series[series.length - 1].totals };
    };
    const alone0 = await branch("channel-0-only", [{ cohort: 0, emission: [settings.emission, 0, 0, 0], response: [settings.response, 0, 0, 0] }]);
    const alone1 = await branch("channel-1-only", [{ cohort: 1, emission: [0, settings.emission, 0, 0], response: [0, settings.response, 0, 0] }]);
    const combined = await branch("combined", [
      { cohort: 0, emission: [settings.emission, 0, 0, 0], response: [settings.response, 0, 0, 0] },
      { cohort: 1, emission: [0, settings.emission, 0, 0], response: [0, settings.response, 0, 0] }
    ]);
    const maxDiff = (a: PheromoneBranchResult, b: PheromoneBranchResult, channel: number): number => {
      let worst = 0;
      for (const [i, entry] of a.series.entries()) {
        worst = Math.max(worst, Math.abs(entry.totals[channel] - b.series[i].totals[channel]));
      }
      return worst;
    };
    const diff0 = maxDiff(alone0, combined, 0);
    const diff1 = maxDiff(alone1, combined, 1);
    return {
      settings,
      branches: [alone0, alone1, combined],
      checks: {
        channel0EmitsOnlyIntoChannel0: alone0.finalTotals[0] > 0 && alone0.finalTotals.slice(1).every(value => value === 0),
        channel1EmitsOnlyIntoChannel1: alone1.finalTotals[1] > 0 && [alone1.finalTotals[0], alone1.finalTotals[2], alone1.finalTotals[3]].every(value => value === 0),
        combinedChannel0MatchesAlone: diff0 === 0,
        combinedChannel1MatchesAlone: diff1 === 0,
        maxAbsDiffChannel0: diff0,
        maxAbsDiffChannel1: diff1,
        combinedIdleChannelsEmpty: combined.finalTotals[2] === 0 && combined.finalTotals[3] === 0
      }
    };
  } finally { renderer.dispose(); }
}

// --- E2: probe dispatcher ------------------------------------------------------------------

export type EvolutionSweepKind = "predation-sweep" | "bond-stress" | "pheromone-ab";

export type EvolutionSweepRequest = {
  kind: EvolutionSweepKind;
  sweep?: Partial<SweepExperiment>;
  bondStress?: Partial<BondStressExperiment>;
  pheromoneAb?: Partial<PheromoneABExperiment>;
};

export type EvolutionSweepResult =
  | { kind: "predation-sweep"; result: SweepResult }
  | { kind: "bond-stress"; result: BondStressResult }
  | { kind: "pheromone-ab"; result: PheromoneABResult };

export async function runEvolutionSweep(request: EvolutionSweepRequest, controls: RenderControls): Promise<EvolutionSweepResult> {
  switch (request.kind) {
    case "predation-sweep":
      return { kind: request.kind, result: await runPredationDifferentiationSweep({ ...defaultSweepExperiment, ...request.sweep }, controls) };
    case "bond-stress":
      return { kind: request.kind, result: await runContactBondStress({ ...defaultBondStressExperiment, ...request.bondStress }, controls) };
    case "pheromone-ab":
      return { kind: request.kind, result: await runPheromoneChannelAB({ ...defaultPheromoneABExperiment, ...request.pheromoneAb }, controls) };
  }
}
