import { describe, expect, it } from "vitest";
import {
  loadRandomizeInclusion,
  pickRandomOption,
  randomCurvedValue,
  randomHexColor,
  randomNumericValue,
  randomizeInclusionStorageKey,
  saveRandomizeInclusion,
  type RandomizeInclusion
} from "../randomize";

describe("randomNumericValue", () => {
  it("stays inside the range and on the step", () => {
    const samples = [0, 0.13, 0.5, 0.77, 0.999].map((sample) => randomNumericValue(-0.5, 0.5, 0.01, () => sample));
    for (const value of samples) {
      expect(value).toBeGreaterThanOrEqual(-0.5);
      expect(value).toBeLessThanOrEqual(0.5);
      expect(Math.abs(value * 100 - Math.round(value * 100))).toBeLessThan(1e-9);
    }
  });

  it("falls back to the minimum for a collapsed range", () => {
    expect(randomNumericValue(2, 2, 1, () => 0.5)).toBe(2);
    expect(randomNumericValue(3, 1, 1, () => 0.5)).toBe(3);
  });
});

describe("randomCurvedValue", () => {
  it("keeps curved values in range and step-aligned", () => {
    for (const curve of [1, 3]) {
      for (const sample of [0, 0.25, 0.5, 0.9, 1]) {
        const value = randomCurvedValue(0, 0.03, curve, 0.0001, () => sample);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(0.03);
        expect(Math.abs(value * 10000 - Math.round(value * 10000))).toBeLessThan(1e-6);
      }
    }
  });

  it("spreads curved samples toward the low end", () => {
    const low = randomCurvedValue(0, 1, 3, 0.001, () => 0.25);
    expect(low).toBeLessThan(0.1);
  });
});

describe("pickRandomOption", () => {
  it("returns a valid option that differs from the current value when possible", () => {
    const options = ["a", "b", "c"];
    expect(pickRandomOption(options, "b", () => 0)).toBe("a");
    expect(pickRandomOption(options, "b", () => 0.99)).toBe("c");
    expect(pickRandomOption(["only"], "only", () => 0.5)).toBe("only");
    expect(pickRandomOption([], "missing", () => 0.5)).toBe("missing");
  });
});

describe("randomHexColor", () => {
  it("returns a six-digit hex color", () => {
    for (const sample of [0, 0.2, 0.5, 0.8, 0.999]) {
      expect(randomHexColor(() => sample)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("randomize inclusion storage", () => {
  function memoryStorage() {
    const values = new Map<string, string>();
    return {
      values,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); }
    };
  }

  it("defaults to an empty map and persists only exclusions", () => {
    const storage = memoryStorage();
    expect(loadRandomizeInclusion(storage)).toEqual({});
    const inclusion: RandomizeInclusion = { "particles/number/a": false, "render/number/b": true };
    saveRandomizeInclusion(storage, inclusion);
    expect(JSON.parse(storage.values.get(randomizeInclusionStorageKey) ?? "{}")).toEqual({ "particles/number/a": false });
    expect(loadRandomizeInclusion(storage)).toEqual({ "particles/number/a": false });
  });

  it("ignores malformed or unavailable storage", () => {
    const broken = {
      getItem: () => "not json",
      setItem: () => { throw new Error("disabled"); }
    };
    expect(loadRandomizeInclusion(broken)).toEqual({});
    expect(loadRandomizeInclusion(null)).toEqual({});
    expect(() => saveRandomizeInclusion(broken, {})).not.toThrow();
  });
});
