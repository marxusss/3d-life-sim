import { describe, expect, it } from "vitest";
import { defaultEvolutionExperiment, experimentConfig, sanitizeEvolutionExperiment } from "../evolutionLab";

describe("isolated evolution lab", () => {
  it("bounds inputs and keeps both branches on a shared fixed-size world", () => {
    const settings = sanitizeEvolutionExperiment({ ...defaultEvolutionExperiment, seed: -1, ticks: 1000, sampleEvery: 0, mutationA: -1, mutationB: 2 });
    expect(settings).toMatchObject({ seed: 0, ticks: 240, sampleEvery: 1, mutationA: 0, mutationB: 1 });
    const config = experimentConfig(settings);
    expect(config).toMatchObject({ width: 32, height: 32, depth: 32, particleCount: 1024, seed: 0, initialPopulationFraction: 0, worldForces: [], metabolism: { enabled: true, reproduction: true, mutationProbability: 0 } });
  });
});
