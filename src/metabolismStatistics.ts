import { ACTIVITY_BINS, LINEAGE_WORDS, RESOURCE_UNIT, activityBin, readLifetime, type LifetimeRecord, type MetabolismState } from "./resourceMetabolism";

export const RESOURCE_BINS = 10;

export type MetabolismStats = {
  tick: number;
  energyUnits: number;
  foodUnits: number;
  minFoodUnits: number;
  depletedVoxels: number;
  energized: number;
  voxelCount: number;
  maxGeneration: number;
  descendants: number;
  meanActivity: number;
  minActivity: number;
  maxActivity: number;
  activityHistogram: number[];
  energyHistogram: number[];
  foodHistogram: number[];
  recordedStarts: string;
  recordedEnds: string;
  untrackedLiving: number;
  saturatedLifetimeSlots: number;
  // Cumulative exact energy ledger since the last world restore, in resource units (1/65536).
  // The identity energyUnits + foodUnits - baseline == ledgerCreated - ledgerBurned must hold exactly.
  // Kept as bigint: the GPU counters are u64, and Number() would round past 2^53.
  ledgerCreated: bigint;
  ledgerBurned: bigint;
  nonzeroEnergy?: number[];
  lifetimes?: LifetimeRecord[];
};

export function energyLedgerResidual(stats: MetabolismStats, baselineUnits: number): bigint {
  return BigInt(stats.energyUnits) + BigInt(stats.foodUnits) - BigInt(baselineUnits) - stats.ledgerCreated + stats.ledgerBurned;
}

function resourceBin(value: number): number {
  return Math.min(RESOURCE_BINS - 1, Math.max(0, Math.floor(value / RESOURCE_UNIT * RESOURCE_BINS)));
}

export function summarizeMetabolism(state: MetabolismState, tick: number, includeEnergy = false): MetabolismStats {
  const { energy, food, lineage } = state;
  let energyUnits = 0, foodUnits = 0, energized = 0, maxGeneration = 0, descendants = 0;
  let starts = 0n, trackedLiving = 0, saturatedLifetimeSlots = 0;
  const nonzeroEnergy: number[] = [];
  const lifetimes: LifetimeRecord[] = [];
  let activitySum = 0, minActivity = Infinity, maxActivity = 0;
  const activityHistogram = Array<number>(ACTIVITY_BINS).fill(0);
  const energyHistogram = Array<number>(RESOURCE_BINS).fill(0);
  const foodHistogram = Array<number>(RESOURCE_BINS).fill(0);
  for (let id = 0; id < energy.length; id++) {
    const value = energy[id];
    const serial = lineage?.[id * LINEAGE_WORDS] ?? 0;
    if (serial) starts += BigInt(serial);
    if (serial === 0xffffffff) saturatedLifetimeSlots++;
    energyUnits += value;
    if (value === 0) continue;
    energized++;
    if (serial) trackedLiving++;
    energyHistogram[resourceBin(value)]++;
    const lifetime = readLifetime(state, id);
    const activity = lifetime?.metabolicActivity ?? 1;
    activityHistogram[activityBin(activity)]++;
    activitySum += activity;
    minActivity = Math.min(minActivity, activity);
    maxActivity = Math.max(maxActivity, activity);
    if (lifetime) {
      maxGeneration = Math.max(maxGeneration, lifetime.generation);
      if (lifetime.generation > 0) descendants++;
      if (includeEnergy) lifetimes.push(lifetime);
    }
    if (includeEnergy) nonzeroEnergy.push(value);
  }
  let minFoodUnits = Infinity, depletedVoxels = 0;
  for (const value of food) {
    foodUnits += value;
    minFoodUnits = Math.min(minFoodUnits, value);
    if (value === 0) depletedVoxels++;
    foodHistogram[resourceBin(value)]++;
  }
  return {
    tick, energyUnits, foodUnits, minFoodUnits: food.length ? minFoodUnits : 0, depletedVoxels, energized, voxelCount: food.length, maxGeneration, descendants,
    meanActivity: energized ? activitySum / energized : 0, minActivity: energized ? minActivity : 0, maxActivity,
    activityHistogram, energyHistogram, foodHistogram,
    recordedStarts: starts.toString(), recordedEnds: (starts - BigInt(trackedLiving)).toString(), untrackedLiving: energized - trackedLiving, saturatedLifetimeSlots,
    ledgerCreated: state.ledger ? state.ledger.created : 0n,
    ledgerBurned: state.ledger ? state.ledger.burned : 0n,
    ...(includeEnergy ? { nonzeroEnergy, lifetimes } : {})
  };
}

export function appendPopulationSample(history: readonly MetabolismStats[], next: MetabolismStats, limit = 64): MetabolismStats[] {
  const last = history[history.length - 1];
  if (!last || next.tick < last.tick || BigInt(next.recordedStarts) < BigInt(last.recordedStarts)) return [next];
  if (next.tick === last.tick) return [...history.slice(0, -1), next];
  return [...history, next].slice(-limit);
}
