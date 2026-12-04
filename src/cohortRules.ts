export const MAX_COHORT_RULES = 128;
export const RULE_COEFFICIENTS = 80;
export const COHORT_RULE_STRIDE = 88;
export const RULE_TABLE_FLOATS = RULE_COEFFICIENTS + MAX_COHORT_RULES * COHORT_RULE_STRIDE;
export const COHORT_TRAITS = [
  { key: "sensorGain", label: "Sensor gain", min: 0, max: 10, step: 0.05 },
  { key: "sensorAngle", label: "Sensor angle", min: -1, max: 1, step: 0.01 },
  { key: "sensorDistance", label: "Sensor distance", min: 0, max: 3, step: 0.01 },
  { key: "globalForceMult", label: "Behavior force", min: 0, max: 2, step: 0.01 },
  { key: "depositMass", label: "Trail emission", min: 0, max: 2, step: 0.05 },
  { key: "drag", label: "Drag", min: -0.5, max: 1, step: 0.01 }
] as const;
export type CohortTraitKey = typeof COHORT_TRAITS[number]["key"];
export type CohortTraits = Partial<Record<CohortTraitKey, number>>;
export type CohortRule = { cohort: number; coefficients: number[]; traits?: CohortTraits };

export function sanitizeCohortTraits(value: unknown): CohortTraits {
  const result: CohortTraits = {};
  if (!value || typeof value !== "object") return result;
  const source = value as Record<string, unknown>;
  for (const trait of COHORT_TRAITS) {
    const n = source[trait.key];
    if (typeof n === "number" && Number.isFinite(n)) result[trait.key] = Math.fround(Math.max(trait.min, Math.min(trait.max, n)));
  }
  return result;
}

export function parseRuleCoefficients(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== RULE_COEFFICIENTS || !value.every(n => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 16)) return null;
  return value.map(Math.fround);
}

export function sanitizeCohortRules(value: unknown): CohortRule[] {
  if (!Array.isArray(value)) return [];
  const rules = new Map<number, CohortRule>();
  for (const item of value) {
    if (!item || typeof item !== "object" || !Number.isInteger(item.cohort) || item.cohort < 0 || item.cohort >= MAX_COHORT_RULES) continue;
    const coefficients = parseRuleCoefficients(item.coefficients);
    const traits = sanitizeCohortTraits(item.traits);
    if (coefficients) rules.set(item.cohort, { cohort: item.cohort, coefficients, ...(Object.keys(traits).length ? { traits } : {}) });
  }
  return [...rules.values()].sort((a, b) => a.cohort - b.cohort);
}

export function packCohortRuleTable(globalRule: readonly number[] = [], rules: readonly CohortRule[] = []): Float32Array {
  const data = new Float32Array(RULE_TABLE_FLOATS);
  for (let i = 0; i < Math.min(globalRule.length, RULE_COEFFICIENTS); i++) data[i] = Math.fround(globalRule[i]);
  for (const rule of sanitizeCohortRules(rules)) {
    const start = RULE_COEFFICIENTS + rule.cohort * COHORT_RULE_STRIDE;
    data.set(rule.coefficients, start);
    data[start + RULE_COEFFICIENTS] = 1;
    let flags = 0;
    for (const [index, trait] of COHORT_TRAITS.entries()) {
      const value = rule.traits?.[trait.key];
      if (value !== undefined) { flags |= 1 << index; data[start + RULE_COEFFICIENTS + 2 + index] = value; }
    }
    data[start + RULE_COEFFICIENTS + 1] = flags;
  }
  return data;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function createSeededCohortRule(seed: number): number[] {
  const random = seededRandom(seed);
  return Array.from({ length: RULE_COEFFICIENTS }, (_, i) => Math.fround((random() * 2 - 1) * (i % 8 < 4 ? 3 : 1)));
}

export function mutateCohortRule(coefficients: readonly number[], seed: number, amount: number): number[] {
  const random = seededRandom(seed);
  const magnitude = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
  return coefficients.map(n => Math.fround(Math.max(-16, Math.min(16, n + (random() * 2 - 1) * magnitude))));
}

export function crossCohortRules(first: readonly number[], second: readonly number[], seed: number): number[] {
  const random = seededRandom(seed);
  return Array.from({ length: 10 }, (_, i) => (random() < 0.5 ? first : second).slice(i * 8, i * 8 + 8)).flat();
}
