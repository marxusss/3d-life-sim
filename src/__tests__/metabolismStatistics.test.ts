import { describe, expect, it } from "vitest";
import { appendPopulationSample, summarizeMetabolism } from "../metabolismStatistics";
import { ACTIVITY_UNIT, RESOURCE_UNIT } from "../resourceMetabolism";

describe("metabolism observations", () => {
  const u = RESOURCE_UNIT;
  const state = {
    energy: new Uint32Array([u/2, 0, u, u/4]),
    food: new Uint32Array([0, u/2, u]),
    lineage: new Uint32Array([3, 0, 0, 0, 2, 0, 0, 0, 1, 1, 3, 1, 0, 0, 0, 0]),
    activity: new Uint32Array([ACTIVITY_UNIT, 0, ACTIVITY_UNIT*1.5, 0])
  };
  it("counts recorded starts and ends independently of missing legacy lineage", () => {
    const s = summarizeMetabolism(state, 7, true);
    expect(s).toMatchObject({ tick: 7, energized: 3, recordedStarts: "6", recordedEnds: "4", untrackedLiving: 1, descendants: 1, maxGeneration: 1, energyUnits: 1.75*u, foodUnits: 1.5*u, minFoodUnits: 0, depletedVoxels: 1, saturatedLifetimeSlots: 0 });
    expect(s.lifetimes?.length).toBe(2);
    expect(s.nonzeroEnergy).toEqual([u/2, u, u/4]);
    expect(s.energyHistogram.reduce((a,b) => a+b, 0)).toBe(3);
    expect(s.foodHistogram.reduce((a,b) => a+b, 0)).toBe(3);
    expect(s.foodHistogram[0]).toBe(1);
    expect(s.foodHistogram[5]).toBe(1);
    expect(s.foodHistogram[9]).toBe(1);
    expect(s.energyHistogram[2]).toBe(1);
    expect(s.energyHistogram[5]).toBe(1);
    expect(s.energyHistogram[9]).toBe(1);
    expect(s.activityHistogram.reduce((a,b) => a+b, 0)).toBe(3);
  });
  it("flags saturated serial counters and handles old snapshots without inventing counts", () => {
    expect(summarizeMetabolism({ energy: new Uint32Array([u]), food: new Uint32Array(0) }, 0)).toMatchObject({ recordedStarts: "0", recordedEnds: "0", untrackedLiving: 1, minFoodUnits: 0 });
    expect(summarizeMetabolism({ energy: new Uint32Array([0]), food: new Uint32Array(0), lineage: new Uint32Array([0xffffffff,0,0,0]) }, 0)).toMatchObject({ recordedStarts: "4294967295", recordedEnds: "4294967295", saturatedLifetimeSlots: 1 });
  });
  it("replaces repeated ticks and restarts history when time or recorded starts rewind", () => {
    const s = summarizeMetabolism(state, 7);
    const next = { ...s, tick: 10 };
    expect(appendPopulationSample([s], next)).toEqual([s, next]);
    expect(appendPopulationSample([s, next], { ...next, energized: 4 })).toEqual([s, { ...next, energized: 4 }]);
    expect(appendPopulationSample([s, next], { ...s, tick: 8 })).toEqual([{ ...s, tick: 8 }]);
    expect(appendPopulationSample([s, next], { ...next, tick: 11, recordedStarts: "1" })).toEqual([{ ...next, tick: 11, recordedStarts: "1" }]);
    expect(appendPopulationSample([s, next], { ...next, tick: 12 }, 2)).toEqual([next, { ...next, tick: 12 }]);
  });
});
