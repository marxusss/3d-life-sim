import { describe, expect, it } from "vitest";
import { COHORT_RULE_STRIDE, COHORT_TRAITS, RULE_COEFFICIENTS, RULE_TABLE_FLOATS, createSeededCohortRule, crossCohortRules, mutateCohortRule, packCohortRuleTable, parseRuleCoefficients, sanitizeCohortRules } from "../cohortRules";

describe("authored cohort rules", () => {
  it("stores explicit zero rules independently from missing rules and legacy global coefficients", () => {
    const zero = Array(80).fill(0);
    const authored = createSeededCohortRule(12);
    const table = packCohortRuleTable([2], [{ cohort: 127, coefficients: authored }, { cohort: 0, coefficients: zero }]);
    expect(table.length).toBe(RULE_TABLE_FLOATS);
    expect(table[0]).toBe(2);
    expect(table[RULE_COEFFICIENTS * 2]).toBe(1);
    expect(table[RULE_COEFFICIENTS * 2 + COHORT_RULE_STRIDE]).toBe(0);
    const start = RULE_COEFFICIENTS + 127 * COHORT_RULE_STRIDE;
    expect(Array.from(table.slice(start, start + RULE_COEFFICIENTS))).toEqual(authored);
    expect(table[start + RULE_COEFFICIENTS]).toBe(1);
  });
  it("rejects malformed, nonfinite and out-of-range coefficients and invalid cohort IDs", () => {
    const valid = createSeededCohortRule(1);
    expect(parseRuleCoefficients([1])).toBeNull();
    expect(parseRuleCoefficients([...valid.slice(1), Infinity])).toBeNull();
    expect(parseRuleCoefficients([...valid.slice(1), 17])).toBeNull();
    expect(sanitizeCohortRules([{ cohort: -1, coefficients: valid }, { cohort: 128, coefficients: valid }, { cohort: 4, coefficients: valid }])).toEqual([{ cohort: 4, coefficients: valid }]);
  });
  it("packs explicit zero and inherited traits with independent presence bits", () => {
    const coefficients = createSeededCohortRule(2);
    const rules = sanitizeCohortRules([{ cohort: 3, coefficients, traits: { sensorGain: 0, sensorAngle: -2, drag: Infinity, depositMass: 4 } }]);
    expect(rules[0].traits).toEqual({ sensorGain: 0, sensorAngle: -1, depositMass: 2 });
    const table = packCohortRuleTable([], rules);
    const meta = RULE_COEFFICIENTS + 3 * COHORT_RULE_STRIDE + RULE_COEFFICIENTS;
    expect(table[meta]).toBe(1);
    expect(table[meta + 1]).toBe((1 << COHORT_TRAITS.findIndex(t => t.key === "sensorGain")) | (1 << COHORT_TRAITS.findIndex(t => t.key === "sensorAngle")) | (1 << COHORT_TRAITS.findIndex(t => t.key === "depositMass")));
    expect(Array.from(table.slice(meta + 2, meta + 8))).toEqual([0, -1, 0, 0, 2, 0]);
  });
  it("clones by value and produces deterministic independent variants", () => {
    const a = createSeededCohortRule(5), b = createSeededCohortRule(6);
    expect(a).toEqual(createSeededCohortRule(5));
    expect(a).not.toEqual(b);
    expect(mutateCohortRule(a, 7, 0)).toEqual(a);
    const mutant = mutateCohortRule(a, 7, 0.1);
    expect(mutant).toEqual(mutateCohortRule(a, 7, 0.1));
    expect(mutant).not.toEqual(a);
    const crossed = crossCohortRules(a, b, 9);
    for (let i = 0; i < 80; i += 8) expect([a.slice(i, i + 8), b.slice(i, i + 8)]).toContainEqual(crossed.slice(i, i + 8));
  });
});
