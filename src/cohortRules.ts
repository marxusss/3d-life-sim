export const MAX_COHORT_RULES = 128;
export const RULE_COEFFICIENTS = 80;
export const COHORT_RULE_STRIDE = 84;
export const RULE_TABLE_FLOATS = RULE_COEFFICIENTS + MAX_COHORT_RULES * COHORT_RULE_STRIDE;
export type CohortRule = { cohort: number; coefficients: number[] };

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
    if (coefficients) rules.set(item.cohort, { cohort: item.cohort, coefficients });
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
