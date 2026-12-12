import { sanitizeWorldForces } from "../worldForces";
import { describe, expect, it } from "vitest";
import { RESOURCE_UNIT, defaultMetabolism, resourceShare, resourceUnits, sanitizeMetabolism, reproductionTransfer, reproductionPair, diffuseResourcePair, ACTIVITY_UNIT, MIN_ACTIVITY, MAX_ACTIVITY, activityScaledUnits, mutateActivity, packFoodRegions, FOOD_REGION_BYTES, ACTIVITY_BINS, activityBin, replenishmentAtTick, metabolicMotionEnabled, readLifetime } from "../resourceMetabolism";
import { GENOME_WORDS } from "../behavioralGenome";

describe("genome readback guard", () => {
  const genomeState = (memoryWord: number) => {
    const genome = new Uint32Array(2 * GENOME_WORDS);
    genome[0] = 7; genome[1] = 12345; genome[2] = 0x80808080; genome[3] = memoryWord;
    return { energy: new Uint32Array([RESOURCE_UNIT, 0]), food: new Uint32Array(2), lineage: new Uint32Array([7, 0, 0, 2, 0, 0, 0, 0]), genome };
  };
  it("omits a corrupt sensor-memory genome instead of throwing", () => {
    for (const word of [0x7fc00000, 0x40000000]) { // f32 NaN and 2.0
      const record = readLifetime(genomeState(word), 0);
      expect(record?.lifetime).toBe(7);
      expect(record?.generation).toBe(2);
      expect(record?.behavioralGenome).toBeUndefined();
    }
  });
  it("still decodes a valid genome", () => {
    const record = readLifetime(genomeState(0x3f000000), 0); // f32 0.5
    expect(record?.behavioralGenome?.seed).toBe(12345);
    expect(record?.behavioralGenome?.sensorMemory).toBeCloseTo(0.5, 6);
  });
});
describe("fixed-point metabolism", () => {
  it("is disabled by default and clamps invalid settings", () => {
    expect(sanitizeMetabolism(undefined)).toEqual(defaultMetabolism);
    expect(sanitizeMetabolism({ enabled: true, initialFood: -2, intake: 3, movementCost: 5, basalCost: NaN })).toMatchObject({ enabled: true, initialFood: 0, intake: 1, movementCost: 4, basalCost: defaultMetabolism.basalCost });
  });
  it("enables motion gating only for nonzero thresholds and reduced motion", () => {
    expect(metabolicMotionEnabled(defaultMetabolism)).toBe(false);
    expect(metabolicMotionEnabled(sanitizeMetabolism({ enabled: true, dormancyThreshold: 0.25, dormancyMotionRate: 0 }))).toBe(true);
    expect(metabolicMotionEnabled(sanitizeMetabolism({ enabled: true, dormancyThreshold: 0.25, dormancyMotionRate: 1 }))).toBe(false);
    expect(sanitizeMetabolism({ dormancyThreshold: 2, dormancyMotionRate: -1, dormancyBasalRate: 2 })).toMatchObject({ dormancyThreshold: 1, dormancyMotionRate: 0, dormancyBasalRate: 1 });
  });
  it("makes global food cycles periodic and disabled by default", () => {
    const settings = sanitizeMetabolism({ replenishment: 0.125, replenishmentCycleAmplitude: 1, replenishmentCyclePeriod: 4 });
    expect([0,1,2,3,4].map(tick => resourceUnits(replenishmentAtTick(settings,tick)))).toEqual([8192,4096,0,4096,8192]);
    expect(replenishmentAtTick({ ...settings, replenishmentCycleAmplitude: 0 }, 2)).toBe(0.125);
    expect(sanitizeMetabolism({ replenishmentCycleAmplitude: 3, replenishmentCyclePeriod: 1 })).toMatchObject({ replenishmentCycleAmplitude: 1, replenishmentCyclePeriod: 120 });
    expect(sanitizeMetabolism({ replenishmentCyclePeriod: 123456789 })).toMatchObject({ replenishmentCyclePeriod: 123456789 });
    expect(defaultMetabolism.replenishmentCycleAmplitude).toBe(0);
  });
  it("keeps lineage bonds disabled by default and bounds their geometry", () => {
    expect(defaultMetabolism.bondStrength).toBe(0);
    expect(sanitizeMetabolism({ bondStrength: 2, bondRestLength: 0.4, bondRange: 0.1 })).toMatchObject({ bondStrength: 1, bondRestLength: 0.4, bondRange: 0.4 });
    expect(sanitizeMetabolism({ bondStrength: -1, bondRestLength: -1, bondRange: 3 })).toMatchObject({ bondStrength: 0, bondRestLength: 0, bondRange: 1 });
  });
  it("maps both activity boundaries into the histogram", () => {
    expect(activityBin(0.5)).toBe(0);
    expect(activityBin(1)).toBe(5);
    expect(activityBin(1.5)).toBe(ACTIVITY_BINS - 1);
    expect(activityBin(2)).toBe(ACTIVITY_BINS - 1);
  });
  it("packs signed food rates, rotated geometry, and skips inert objects", () => {
    const regions = sanitizeWorldForces([{ id: "a", kind: "food-source", center: [0.25,0,0], strength: 0.5 }, { id: "b", kind: "food-sink", shape: "box", halfExtents: [0.5,0.1,0.2], rotation: [0,0,Math.PI/2], strength: 0.25 }, { id: "c", kind: "food-sink", enabled: false, strength: 1 }, { id: "d", kind: "nutrient", strength: 1 }]);
    const data = packFoodRegions(regions, 0.5);
    const f = new Float32Array(data.buffer), s = new Int32Array(data.buffer);
    expect(data.byteLength).toBe(FOOD_REGION_BYTES);
    expect(data[0]).toBe(2);
    expect(f[4]).toBe(0.25);
    expect(s[16]).toBe(16384);
    expect(s[32]).toBe(-8192);
    expect(s[33]).toBe(1);
    expect(f[26]).toBeCloseTo(Math.SQRT1_2);
    expect(packFoodRegions(regions, 0)[0]).toBe(0);
  });
  it("bounds inherited activity and scales both intake and upkeep", () => {
    expect(mutateActivity(0, 0)).toBe(ACTIVITY_UNIT);
    expect(mutateActivity(ACTIVITY_UNIT, 1024)).toBe(MAX_ACTIVITY);
    expect(mutateActivity(ACTIVITY_UNIT, -1024)).toBe(MIN_ACTIVITY);
    expect(activityScaledUnits(1000, MIN_ACTIVITY)).toBe(500);
    expect(activityScaledUnits(1000, MAX_ACTIVITY)).toBe(1500);
    expect(activityScaledUnits(RESOURCE_UNIT, MAX_ACTIVITY)).toBe(RESOURCE_UNIT);
  });
  it("funds offspring only from a living parent with sufficient energy", () => {
    expect(reproductionTransfer(60000, 50000, 20000)).toBe(20000);
    expect(reproductionTransfer(40000, 50000, 20000)).toBe(0);
    expect(reproductionTransfer(20000, 10000, 20000)).toBe(0);
    expect(reproductionTransfer(60000, 50000, 0)).toBe(0);
  });
  it("pairs disjoint slots deterministically and rotates the partner", () => {
    for (const count of [2, 3, 7, 8192]) for (const tick of [0,1,2,65535]) {
      const pairs = Array.from({ length: Math.floor(count / 2) }, (_, i) => reproductionPair(i, count, tick));
      expect(new Set(pairs.flat()).size).toBe(Math.floor(count / 2) * 2);
      expect(pairs.flat().every(i => i >= 0 && i < count)).toBe(true);
    }
    expect(reproductionPair(0, 8, 0)).not.toEqual(reproductionPair(0, 8, 1));
  });
  it("diffuses food without losing units or exceeding capacity", () => {
    expect(diffuseResourcePair(0, RESOURCE_UNIT, 1)).toEqual([RESOURCE_UNIT / 2, RESOURCE_UNIT / 2]);
    expect(diffuseResourcePair(RESOURCE_UNIT, 0, 0.5)).toEqual([RESOURCE_UNIT * 0.75, RESOURCE_UNIT * 0.25]);
    for (const a of [0, 1, 12345, RESOURCE_UNIT]) for (const b of [0, 7, 34567, RESOURCE_UNIT]) for (const rate of [0, 0.3, 1]) {
      const [x, y] = diffuseResourcePair(a, b, rate);
      expect(x + y).toBe(a + b);
      expect(Math.abs(x - y)).toBeLessThanOrEqual(Math.abs(a - b));
      expect(Math.min(x,y)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x,y)).toBeLessThanOrEqual(RESOURCE_UNIT);
    }
  });
  it("preserves exact integer budgets under contention", () => {
    for (const occupants of [1, 3, 127, 8192]) {
      const share = resourceShare(RESOURCE_UNIT, occupants, RESOURCE_UNIT, RESOURCE_UNIT);
      expect(share * occupants).toBeLessThanOrEqual(RESOURCE_UNIT);
      expect(RESOURCE_UNIT - share * occupants).toBeLessThan(occupants);
    }
    expect(resourceShare(100, 2, 12, 8)).toBe(8);
    expect(resourceShare(100, 0, 12, 8)).toBe(0);
    expect(resourceUnits(0.5)).toBe(32768);
  });
});
