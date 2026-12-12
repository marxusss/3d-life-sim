import { describe, expect, it } from "vitest";
import { createDiscoveryBatch, defaultDiscoveryBatchSize } from "../discovery";

// Pins CURRENT createDiscoveryBatch behavior at the count >= 49 boundary on purpose:
// the batch `count` is passed straight through as `cohortBudget` into surveyLiveConfig,
// which switches particleCount (16384 -> 65536), the cohort pool ([6,9,16,25,36,64] ->
// [32,48,64]) and the normalized depositTapRadius (3 -> 2) at that threshold. These
// tests document the coupling so a future decouple PR is a deliberate behavior change
// that must update them.
const SMALL_POOL = [6, 9, 16, 25, 36, 64];
const LARGE_POOL = [32, 48, 64];

describe("discovery batch count/cohortBudget coupling (boundary pin)", () => {
  it("keeps counts below 49 in the small-particle regime", () => {
    const batch = createDiscoveryBatch({ seed: 1234, count: 48, basePresetId: "angles" });
    expect(batch).toHaveLength(48);
    expect(batch.every((candidate) => candidate.liveConfig.particleCount === 16384)).toBe(true);
    expect(batch.every((candidate) => SMALL_POOL.includes(candidate.liveConfig.cohorts))).toBe(true);
    expect(batch.every((candidate) => candidate.liveConfig.depositTapRadius === 3)).toBe(true);
  });

  it("switches to the large-particle regime at count 49", () => {
    const atBoundary = createDiscoveryBatch({ seed: 1234, count: 49, basePresetId: "angles" });
    const aboveBoundary = createDiscoveryBatch({ seed: 1234, count: 64, basePresetId: "angles" });
    for (const batch of [atBoundary, aboveBoundary]) {
      expect(batch.every((candidate) => candidate.liveConfig.particleCount === 65536)).toBe(true);
      expect(batch.every((candidate) => LARGE_POOL.includes(candidate.liveConfig.cohorts))).toBe(true);
      expect(batch.every((candidate) => candidate.liveConfig.depositTapRadius === 2)).toBe(true);
    }
    expect(atBoundary).toHaveLength(49);
    expect(aboveBoundary).toHaveLength(64);
  });

  it("clamps count to 1..64 without changing the regime rules", () => {
    const clampedLow = createDiscoveryBatch({ seed: 7, count: 0, basePresetId: "angles" });
    const clampedHigh = createDiscoveryBatch({ seed: 7, count: 100, basePresetId: "angles" });
    expect(clampedLow).toHaveLength(1);
    expect(clampedLow[0].liveConfig.particleCount).toBe(16384);
    expect(clampedHigh).toHaveLength(64);
    expect(clampedHigh.every((candidate) => candidate.liveConfig.particleCount === 65536)).toBe(true);
  });

  it("uses the small regime for the default batch size", () => {
    expect(defaultDiscoveryBatchSize).toBe(9);
    const batch = createDiscoveryBatch({ seed: 1234, basePresetId: "angles" });
    expect(batch).toHaveLength(defaultDiscoveryBatchSize);
    expect(batch.every((candidate) => candidate.liveConfig.particleCount === 16384)).toBe(true);
  });

  it("keeps candidate ids stable across the boundary for the same seed", () => {
    const small = createDiscoveryBatch({ seed: 1234, count: 9, basePresetId: "angles" });
    const large = createDiscoveryBatch({ seed: 1234, count: 50, basePresetId: "angles" });
    // The batch count feeds the survey regime, not the id sequence: shared prefixes must
    // carry identical ids and per-candidate seeds even though their configs differ.
    expect(large.slice(0, 9).map((candidate) => candidate.id)).toEqual(small.map((candidate) => candidate.id));
    expect(large.slice(0, 9).map((candidate) => candidate.seed)).toEqual(small.map((candidate) => candidate.seed));
    expect(small[0].liveConfig.particleCount).toBe(16384);
    expect(large[0].liveConfig.particleCount).toBe(65536);
  });
});
