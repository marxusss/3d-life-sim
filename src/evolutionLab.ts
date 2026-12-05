import { RealtimeGpuSim3d, defaultLiveGpu3dConfig, type LiveGpu3dConfig } from "./realtimeGpuSim3d";
import { ACTIVITY_UNIT, LINEAGE_WORDS, RESOURCE_UNIT, defaultMetabolism } from "./resourceMetabolism";
import type { RenderControls } from "./renderControls";
import type { WorldState } from "./worldSnapshot";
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
