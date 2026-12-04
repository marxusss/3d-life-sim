import { describe, expect, it } from "vitest";
import { RESOURCE_UNIT, defaultMetabolism, resourceShare, resourceUnits, sanitizeMetabolism } from "../resourceMetabolism";

describe("fixed-point metabolism", () => {
  it("is disabled by default and clamps invalid settings", () => {
    expect(sanitizeMetabolism(undefined)).toEqual(defaultMetabolism);
    expect(sanitizeMetabolism({ enabled: true, initialFood: -2, intake: 3, movementCost: 5, basalCost: NaN })).toMatchObject({ enabled: true, initialFood: 0, intake: 1, movementCost: 4, basalCost: defaultMetabolism.basalCost });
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
