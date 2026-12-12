import { describe, expect, it } from "vitest";
import { analyzeParticleOscillation } from "../particleOscillationProbe";
import { PARTICLE_STRIDE } from "../particleInspection";

// Pins analyzeParticleOscillation's row slicing and cohort bucketing against the production
// stride-8 layout (App.tsx capture capStride = frames[0].length / maxParticles) and against the
// stride-omitted default. NOTE: on origin/main (8986aa6) the module default is 12; PR #21
// (fix/oscillation-probe-layout) changes it to 8 -- if #21 merges first, the stride-omitted
// expectations below must flip to the 8-word layout.

type Cell = { pos: readonly [number, number, number]; cohort: number };

function frameWithWords(wordsPerRow: number, cells: readonly Cell[]): Float32Array {
  const values = new Float32Array(cells.length * wordsPerRow);
  cells.forEach((cell, i) => {
    const base = i * wordsPerRow;
    values[base + 0] = cell.pos[0];
    values[base + 1] = cell.pos[1];
    values[base + 2] = cell.pos[2];
    values[base + 3] = cell.cohort;
  });
  return values;
}

describe("oscillation probe layout", () => {
  it("slices rows at the explicit production stride and buckets cohorts from word 3", () => {
    // Trajectories: p0 and p1 oscillate and return home (positive score); p2 is static
    // (score 0 -> bucketed but never ranked).
    const trajectories: { pos: (step: number) => readonly [number, number, number]; cohort: number }[] = [
      { pos: (step) => [step === 1 ? 0.01 : 0, 0, 0], cohort: 0 },
      { pos: (step) => [step === 1 ? -0.49 : -0.5, 0, 0], cohort: 1 },
      { pos: () => [0.25, 0.25, 0.25], cohort: 0 }
    ];
    const frames = [0, 1, 2].map((step) => frameWithWords(PARTICLE_STRIDE, trajectories.map((t) => ({ pos: t.pos(step), cohort: t.cohort }))));
    expect(frames[0].length).toBe(3 * PARTICLE_STRIDE);

    const report = analyzeParticleOscillation(frames, { stride: PARTICLE_STRIDE, minStepDistance: 0, topK: 5 });
    expect(report.particleCount).toBe(3);
    expect(report.analyzedParticles).toBe(2);
    expect(report.top.map((track) => track.index).sort((a, b) => a - b)).toEqual([0, 1]);
    expect(report.top.find((track) => track.index === 0)?.cohort).toBe(0);
    expect(report.top.find((track) => track.index === 1)?.cohort).toBe(1);
    // The static particle is bucketed but not ranked (score 0).
    const cohortSummary = (cohort: number) => report.cohorts.find((item) => item.cohort === cohort);
    expect(cohortSummary(0)?.particleCount).toBe(2);
    expect(cohortSummary(1)?.particleCount).toBe(1);
  });

  it("falls back to the 12-word default stride when stride is omitted", () => {
    const trajectories: { pos: (step: number) => readonly [number, number, number]; cohort: number }[] = [
      { pos: (step) => [step === 1 ? 0.01 : 0, 0, 0], cohort: 0 },
      { pos: (step) => [step === 1 ? -0.49 : -0.5, 0, 0], cohort: 3 }
    ];
    const frames = [0, 1, 2].map((step) => frameWithWords(12, trajectories.map((t) => ({ pos: t.pos(step), cohort: t.cohort }))));
    expect(frames[0].length).toBe(24);

    // Same 24-word buffer, two readings. The default (12-word) layout infers 2 particles and
    // reads cohorts from word 3 of each 12-word row.
    const defaulted = analyzeParticleOscillation(frames, { minStepDistance: 0, topK: 5 });
    expect(defaulted.particleCount).toBe(2);
    expect(defaulted.cohorts.map((item) => item.cohort).sort((a, b) => a - b)).toEqual([0, 3]);
    expect(defaulted.analyzedParticles).toBe(2);

    // The explicit production stride slices the same buffer into 3 rows of 8 words: row 0
    // still sees p0's real positions (words 0-2) but cohorts at word 3 of every row collapse
    // into cohort 0, since p1's cohort (word 15) and positions (words 12-14) fall in row 1's
    // padding zone and read as zeros.
    const explicit = analyzeParticleOscillation(frames, { stride: PARTICLE_STRIDE, minStepDistance: 0, topK: 5 });
    expect(explicit.particleCount).toBe(3);
    expect(explicit.cohorts.map((item) => item.cohort)).toEqual([0]);
    // Only row 0 retains real motion; rows 1-2 read static zeros.
    expect(explicit.analyzedParticles).toBe(1);
    expect(explicit.top[0].index).toBe(0);
  });
});
