import { describe, expect, it } from "vitest";
import { defaultEvolutionExperiment, defaultPheromoneABExperiment, defaultSweepExperiment, experimentConfig, sanitizeEvolutionExperiment, sanitizePheromoneABExperiment, sanitizeSweepExperiment, seedPredationWorld } from "../evolutionLab";
import { PARTICLE_STRIDE } from "../particleInspection";
import type { WorldState } from "../worldSnapshot";

const stubPredationWorld = (particleCount: number): WorldState => ({
  particles: new Float32Array(particleCount * PARTICLE_STRIDE),
  previousParticles: new Float32Array(particleCount * PARTICLE_STRIDE),
  ids: Uint32Array.from({ length: particleCount }, (_, n) => n),
  metabolism: {
    energy: new Uint32Array(particleCount),
    food: new Uint32Array(particleCount),
    lineage: new Uint32Array(particleCount * 4),
    activity: new Uint32Array(particleCount),
    ledger: { created: 0n, burned: 0n }
  }
} as unknown as WorldState);

describe("isolated evolution lab", () => {
  it("bounds inputs and keeps both branches on a shared fixed-size world", () => {
    const settings = sanitizeEvolutionExperiment({ ...defaultEvolutionExperiment, seed: -1, ticks: 1000, sampleEvery: 0, mutationA: -1, mutationB: 2 });
    expect(settings).toMatchObject({ seed: 0, ticks: 240, sampleEvery: 1, mutationA: 0, mutationB: 1 });
    const config = experimentConfig(settings);
    expect(config).toMatchObject({ width: 32, height: 32, depth: 32, particleCount: 1024, seed: 0, initialPopulationFraction: 0, worldForces: [], metabolism: { enabled: true, reproduction: true, mutationProbability: 0 } });
  });
});

describe("predation sweep guards", () => {
  it("keeps predator and prey jointly inside the particle budget", () => {
    const overflow = sanitizeSweepExperiment({ ...defaultSweepExperiment, predatorCount: 400, preyCount: 400, particleCount: 512 });
    expect(overflow.predatorCount + overflow.preyCount).toBe(512);
    expect(overflow.predatorCount).toBeGreaterThan(0);
    expect(overflow.preyCount).toBeGreaterThan(0);
    const predatorHeavy = sanitizeSweepExperiment({ ...defaultSweepExperiment, predatorCount: 512, preyCount: 64, particleCount: 512 });
    expect(predatorHeavy.predatorCount + predatorHeavy.preyCount).toBe(512);
    expect(predatorHeavy.preyCount).toBeGreaterThan(0);
    const fits = sanitizeSweepExperiment({ ...defaultSweepExperiment, predatorCount: 16, preyCount: 64, particleCount: 512 });
    expect(fits.predatorCount).toBe(16);
    expect(fits.preyCount).toBe(64);
  });

  it("falls back to default rate lists when the input list is empty or fully filtered", () => {
    expect(sanitizeSweepExperiment({ ...defaultSweepExperiment, predationRates: [] }).predationRates).toEqual(defaultSweepExperiment.predationRates);
    expect(sanitizeSweepExperiment({ ...defaultSweepExperiment, predationRates: [Number.NaN, "x" as unknown as number] }).predationRates).toEqual(defaultSweepExperiment.predationRates);
    expect(sanitizeSweepExperiment({ ...defaultSweepExperiment, differentiationThresholds: [] }).differentiationThresholds).toEqual(defaultSweepExperiment.differentiationThresholds);
  });

  it("places exactly the sanitized predator and prey counts", () => {
    const settings = sanitizeSweepExperiment({ ...defaultSweepExperiment, predatorCount: 400, preyCount: 400, particleCount: 512 });
    const state = stubPredationWorld(settings.particleCount);
    seedPredationWorld(state, settings);
    let predators = 0, prey = 0;
    for (let slot = 0; slot < settings.particleCount; slot++) {
      const cohort = state.particles[slot * PARTICLE_STRIDE + 3];
      expect(cohort).toBeGreaterThanOrEqual(0);
      if (cohort >= 0.5) prey++; else predators++;
    }
    expect(predators).toBe(settings.predatorCount);
    expect(prey).toBe(settings.preyCount);
  });
});

describe("pheromone A/B guards", () => {
  it("keeps both cohorts inside the particle budget", () => {
    const settings = sanitizePheromoneABExperiment({ ...defaultPheromoneABExperiment, particlesPerCohort: 200, particleCount: 128 });
    expect(settings.particlesPerCohort * 2).toBeLessThanOrEqual(settings.particleCount);
    const fits = sanitizePheromoneABExperiment({ ...defaultPheromoneABExperiment });
    expect(fits.particlesPerCohort).toBe(defaultPheromoneABExperiment.particlesPerCohort);
  });
});
