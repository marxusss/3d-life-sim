import { CONTACT_GRID_SIDE, CONTACT_WORDS, contactBondShader, readContactBond, type ContactBond } from "./contactBonds";
import { decodeBehavioralGenome, GENOME_WORDS, NEUTRAL_GENES, type BehavioralGenome } from "./behavioralGenome";
import { foodSliceGeometry, packFoodSlice, foodSliceShader, type FoodSlice, type FoodSliceAxis } from "./foodSlice";
import { MAX_WORLD_FORCES, isBoxWorldObject, isFoodRegion, worldObjectQuaternion, type WorldForce } from "./worldForces";

export const RESOURCE_UNIT = 65536;

export type MetabolismConfig = {
  enabled: boolean;
  initialFood: number;
  initialEnergy: number;
  basalCost: number;
  movementCost: number;
  intake: number;
  replenishment: number;
  diffusion?: number;
  reproduction?: boolean;
  reproductionThreshold?: number;
  offspringEnergy?: number;
  mutationProbability?: number;
  mutationMagnitude?: number;
  bondStrength?: number;
  bondRestLength?: number;
  bondRange?: number;
  replenishmentCycleAmplitude?: number;
  replenishmentCyclePeriod?: number;
  dormancyThreshold?: number;
  dormancyMotionRate?: number;
  dormancyBasalRate?: number;
  behavioralGenomes?: boolean;
  genomeMutationProbability?: number;
  genomeMutationMagnitude?: number;
  sensorAdaptation?: number;
  sensorMemoryRetention?: number;
  contactBondStrength?: number;
  contactFormationRange?: number;
  contactRestLength?: number;
  contactBreakRange?: number;
  predationRate?: number;
  predationRange?: number;
  differentiationThreshold?: number;
  differentiationHysteresis?: number;
};

export const LINEAGE_WORDS = 4;
export const ACTIVITY_UNIT = 1024;
export const MIN_ACTIVITY = ACTIVITY_UNIT / 2;
export const MAX_ACTIVITY = ACTIVITY_UNIT * 3 / 2;
export const ACTIVITY_BINS = 10;
export function activityBin(activity: number): number {
  return Math.min(ACTIVITY_BINS - 1, Math.max(0, Math.floor((activity - 0.5) * ACTIVITY_BINS)));
}
export type EnergyLedger = { created: bigint; burned: bigint };
export type MetabolismState = { energy: Uint32Array; food: Uint32Array; lineage?: Uint32Array; activity?: Uint32Array; genome?: Uint32Array; contacts?: Uint32Array; ledger?: EnergyLedger };
export type LifetimeRecord = { slotId: number; lifetime: number; parentSlotId: number | null; parentLifetime: number | null; generation: number; energyUnits: number; metabolicActivity?: number; behavioralGenome?: BehavioralGenome; contactBond?: ContactBond };

// The GPU writer clamps sensor memory, so decodeBehavioralGenome only throws for corrupt readbacks;
// live sampling must degrade to a missing genome instead of failing the whole record.
function decodeGenomeGuarded(genome: Uint32Array, offset: number): BehavioralGenome | null {
  try { return decodeBehavioralGenome(genome, offset); } catch { return null; }
}

export function readLifetime(state: MetabolismState, slotId: number): LifetimeRecord | null {
  if (!state.lineage || !Number.isInteger(slotId) || slotId < 0 || slotId >= state.energy.length) return null;
  const offset = slotId * LINEAGE_WORDS;
  const lifetime = state.lineage[offset];
  if (!lifetime || !state.energy[slotId]) return null;
  const parent = state.lineage[offset + 1];
  const genome = state.genome && state.genome[offset] === lifetime ? decodeGenomeGuarded(state.genome, offset) : null;
  return { slotId, lifetime, parentSlotId: parent ? parent - 1 : null, parentLifetime: parent ? state.lineage[offset + 2] : null, generation: state.lineage[offset + 3], energyUnits: state.energy[slotId], ...(state.activity ? { metabolicActivity: (state.activity[slotId] || ACTIVITY_UNIT) / ACTIVITY_UNIT } : {}), ...(genome ? {behavioralGenome:genome}: {}),...(readContactBond(state.contacts,slotId,lifetime)?{contactBond:readContactBond(state.contacts,slotId,lifetime)!}:{}) };
}

export const defaultMetabolism: MetabolismConfig = {
  enabled: false, initialFood: 1, initialEnergy: 0.5, basalCost: 0.005, movementCost: 0.2, intake: 0.02, replenishment: 0.001, diffusion: 0, reproduction: false, reproductionThreshold: 0.9, offspringEnergy: 0.3, mutationProbability: 0, mutationMagnitude: 0.1, bondStrength: 0, bondRestLength: 0.025, bondRange: 0.15, replenishmentCycleAmplitude: 0, replenishmentCyclePeriod: 120, dormancyThreshold: 0, dormancyMotionRate: 0, dormancyBasalRate: 0.1, behavioralGenomes:false,genomeMutationProbability:0,genomeMutationMagnitude:0.1,sensorAdaptation:0,sensorMemoryRetention:0.8,contactBondStrength:0,contactFormationRange:0.06,contactRestLength:0.03,contactBreakRange:0.12,predationRate:0,predationRange:0.06,differentiationThreshold:0,differentiationHysteresis:0.1
};

export function sanitizeMetabolism(value: unknown): MetabolismConfig {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const bounded = (key: "initialFood" | "initialEnergy" | "basalCost" | "movementCost" | "intake" | "replenishment" | "diffusion" | "reproductionThreshold" | "offspringEnergy" | "mutationProbability" | "mutationMagnitude" | "bondStrength" | "bondRestLength" | "bondRange" | "replenishmentCycleAmplitude" | "dormancyThreshold" | "dormancyMotionRate" | "dormancyBasalRate" | "genomeMutationProbability" | "genomeMutationMagnitude" | "sensorAdaptation" | "sensorMemoryRetention" | "contactBondStrength" | "contactFormationRange" | "contactRestLength" | "contactBreakRange" | "predationRate" | "predationRange" | "differentiationThreshold" | "differentiationHysteresis", max = 1) => {
    const n = source[key];
    return typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : defaultMetabolism[key]!;
  };
  const period = typeof source.replenishmentCyclePeriod === "number" ? Math.floor(source.replenishmentCyclePeriod) : NaN;
  return { enabled: source.enabled === true, initialFood: bounded("initialFood"), initialEnergy: bounded("initialEnergy"), basalCost: bounded("basalCost"), movementCost: bounded("movementCost", 4), intake: bounded("intake"), replenishment: bounded("replenishment"), diffusion: bounded("diffusion"), reproduction: source.reproduction === true, reproductionThreshold: bounded("reproductionThreshold"), offspringEnergy: bounded("offspringEnergy"), mutationProbability: bounded("mutationProbability"), mutationMagnitude: bounded("mutationMagnitude"), bondStrength: bounded("bondStrength"), bondRestLength: bounded("bondRestLength"), bondRange: Math.max(bounded("bondRestLength"), bounded("bondRange")), replenishmentCycleAmplitude: bounded("replenishmentCycleAmplitude"), replenishmentCyclePeriod: Number.isSafeInteger(period) && period >= 2 ? period : defaultMetabolism.replenishmentCyclePeriod, dormancyThreshold: bounded("dormancyThreshold"), dormancyMotionRate: bounded("dormancyMotionRate"), dormancyBasalRate: bounded("dormancyBasalRate"),behavioralGenomes:source.behavioralGenomes===true,genomeMutationProbability:bounded("genomeMutationProbability"),genomeMutationMagnitude:bounded("genomeMutationMagnitude"),sensorAdaptation:bounded("sensorAdaptation"),sensorMemoryRetention:bounded("sensorMemoryRetention"),contactBondStrength:bounded("contactBondStrength"),contactFormationRange:bounded("contactFormationRange"),contactRestLength:bounded("contactRestLength"),contactBreakRange:Math.max(bounded("contactFormationRange"),bounded("contactRestLength"),bounded("contactBreakRange")),predationRate:bounded("predationRate"),predationRange:bounded("predationRange"),differentiationThreshold:bounded("differentiationThreshold"),differentiationHysteresis:bounded("differentiationHysteresis") };
}

export function metabolicMotionEnabled(settings: MetabolismConfig): boolean {
  return settings.enabled && resourceUnits(settings.dormancyThreshold ?? 0) > 0 && (settings.dormancyMotionRate ?? 0) < 1;
}

export function replenishmentAtTick(settings: MetabolismConfig, tick: number): number {
  const amplitude = settings.replenishmentCycleAmplitude ?? 0;
  if (amplitude === 0) return settings.replenishment;
  const period = settings.replenishmentCyclePeriod ?? 120;
  const phase = ((tick % period) + period) % period / period;
  return settings.replenishment * (1 - amplitude * (1 - Math.cos(2 * Math.PI * phase)) / 2);
}

export function resourceUnits(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * RESOURCE_UNIT);
}

export const FOOD_REGION_BYTES = (4 + MAX_WORLD_FORCES * 16) * 4;
export function packFoodRegions(forces: readonly WorldForce[] | undefined, elapsed: number): Uint32Array {
  const words = new Uint32Array(FOOD_REGION_BYTES / 4);
  const floats = new Float32Array(words.buffer);
  const signed = new Int32Array(words.buffer);
  for (const force of forces ?? []) {
    if (!force.enabled || !isFoodRegion(force.kind) || words[0] >= MAX_WORLD_FORCES) continue;
    const amount = resourceUnits(force.strength * elapsed);
    if (!amount) continue;
    const base = 4 + words[0] * 16;
    floats.set([...force.center, force.radius], base);
    floats.set(worldObjectQuaternion(force), base + 4);
    floats.set(force.halfExtents ?? [force.radius, force.radius, force.radius], base + 8);
    signed[base + 12] = force.kind === "food-source" ? amount : -amount;
    signed[base + 13] = isBoxWorldObject(force) ? 1 : 0;
    words[0]++;
  }
  return words;
}

export function resourceShare(food: number, occupants: number, intake: number, room: number): number {
  return occupants > 0 ? Math.min(Math.floor(food / occupants), intake, room) : 0;
}

export function diffuseResourcePair(first: number, second: number, rate: number): [number, number] {
  const coefficient = Math.round(Math.max(0, Math.min(1, rate)) * RESOURCE_UNIT / 2);
  const transfer = Math.floor(Math.abs(first - second) * coefficient / RESOURCE_UNIT);
  return first >= second ? [first - transfer, second + transfer] : [first + transfer, second - transfer];
}

export function activityScaledUnits(units: number, activity: number): number {
  return Math.min(RESOURCE_UNIT, Math.floor(units * activity / ACTIVITY_UNIT));
}

export function mutateActivity(parent: number, delta: number): number {
  return Math.max(MIN_ACTIVITY, Math.min(MAX_ACTIVITY, (parent || ACTIVITY_UNIT) + delta));
}

export function reproductionTransfer(parent: number, threshold: number, offspring: number): number {
  return offspring > 0 && parent >= threshold && parent > offspring ? offspring : 0;
}

export function reproductionPair(index: number, count: number, tick: number): [number, number] {
  const half = Math.floor(count / 2);
  if (index < 0 || index >= half) throw new Error("Invalid reproduction pair index");
  const start = count % 2 === 1 && tick % 2 === 1 ? 1 : 0;
  return [start + index, start + half + (index + tick % half) % half];
}

type Dimensions = { width: number; height: number; depth: number; particleCount: number };
type ChunkRange = { offset: number; count: number };
type Chunk = ChunkRange & { current: GPUBuffer; previous: GPUBuffer; ids: GPUBuffer };

const shader = /* wgsl */ `
const CAPACITY = ${RESOURCE_UNIT}u;
struct Particle { pos_cohort: vec4f, vel_id: vec4f }
struct Params {
  width: u32, height: u32, depth: u32, count: u32,
  initial_energy: u32, basal_cost: u32, intake: u32, replenishment: u32,
  movement_cost: f32, elapsed: f32, birth_threshold: u32, offspring_energy: u32,
  tick: u32, identity_offset: u32, diffusion_units: u32, mutation_settings: u32,
  bond: vec4f,
  dormancy: vec4f,
  genome_settings: vec4f,
  contact:vec4f,
  predation:vec4f,
  differentiation:vec4f,
}
@group(0) @binding(0) var<storage, read_write> agents: array<Particle>;
@group(0) @binding(1) var<storage, read> old_agents: array<Particle>;
@group(0) @binding(2) var<storage, read> identities: array<u32>;
@group(0) @binding(3) var<storage, read_write> energy_by_id: array<u32>;
@group(0) @binding(4) var<storage, read_write> food_grid: array<u32>;
@group(0) @binding(5) var<storage, read_write> voxel_counts: array<atomic<u32>>;
@group(0) @binding(6) var<uniform> params: Params;
@group(0) @binding(7) var<storage, read_write> lineage_by_id: array<vec4u>;
@group(0) @binding(8) var<storage, read_write> activity_by_id: array<u32>;
struct FoodRegion {
  center_radius: vec4f,
  rotation: vec4f,
  half_extents: vec4f,
  rate_shape: vec4i,
}
struct FoodRegions {
  header: vec4u,
  regions: array<FoodRegion, ${MAX_WORLD_FORCES}>,
}
@group(0) @binding(9) var<uniform> food_regions: FoodRegions;
@group(0) @binding(10) var<storage, read_write> bond_positions: array<vec4f>;
@group(0) @binding(11) var<storage, read_write> bond_impulses: array<atomic<i32>>;
@group(0) @binding(12) var<storage, read_write> portal_state: array<vec2u>;
@group(0) @binding(13) var<storage,read_write> genomes:array<vec4u>;
// Exact energy ledger, 64-bit counters as hi/lo u32 words: [0]=created_lo [1]=created_hi
// [2]=burned_lo [3]=burned_hi. Created counts resource units added since the last world restore
// (respawn credits, food replenishment, food-region growth); burned counts basal + movement drain.
// Predation, reproduction and food intake only transfer units and never touch the ledger, so
// E + F - baseline == created - burned must hold exactly (integer units of 1/65536).
// atomicAdd returns the pre-add value, so per-add carry detection is exact and order-independent.
@group(0) @binding(16) var<storage,read_write> ledger:array<atomic<u32>>;
fn ledger_add(index: u32, delta: u32) {
  let prev = atomicAdd(&ledger[index], delta);
  atomicAdd(&ledger[index + 1u], select(0u, 1u, prev + delta < prev));
}
const ACTIVITY_UNIT = ${ACTIVITY_UNIT}u;
const MIN_ACTIVITY = ${MIN_ACTIVITY}u;
const MAX_ACTIVITY = ${MAX_ACTIVITY}u;

fn activity_hash(value: u32) -> u32 {
  let state = value * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
fn inherited_activity(parent_activity: u32, child_id: u32, serial: u32) -> u32 {
  let probability = params.mutation_settings & 65535u;
  let magnitude = params.mutation_settings >> 16u;
  if (probability == 0u || magnitude == 0u) { return parent_activity; }
  let random = activity_hash(child_id ^ activity_hash(serial) ^ activity_hash(params.tick));
  if (random % 65535u >= probability) { return parent_activity; }
  let delta = i32(activity_hash(random) % (magnitude * 2u + 1u)) - i32(magnitude);
  return u32(clamp(i32(parent_activity) + delta, i32(MIN_ACTIVITY), i32(MAX_ACTIVITY)));
}
fn activity_scale(value: u32, activity: u32) -> u32 { return min(CAPACITY, value * activity / ACTIVITY_UNIT); }

fn inherited_genome(parent:vec4u,child_id:u32,serial:u32)->vec4u{
  var packed=parent.z;
  let random=activity_hash(child_id^activity_hash(serial)^activity_hash(params.tick));
  if(f32(random&65535u)/65536.0<params.genome_settings.x){
    let magnitude=i32(round(params.genome_settings.y*127.0));
    for(var i=0u;i<4u;i++){
      let old=i32((packed>>(i*8u))&255u);
      let delta=i32(activity_hash(random^i) % u32(magnitude*2i+1i))-magnitude;
      let next=u32(clamp(old+delta,0i,255i));
      packed=(packed&~(255u<<(i*8u)))|(next<<(i*8u));
    }
  }
  return vec4u(serial,parent.y,packed,0u);
}

@compute @workgroup_size(256)
fn sync_behavioral_genome(@builtin(global_invocation_id) gid:vec3u){
  let local=gid.x;
  if(local>=params.count){return;}
  let id=params.identity_offset+local;
  let serial=lineage_by_id[local].x;
  if(energy_by_id[id]==0u||serial==0u){genomes[local]=vec4u(0u);return;}
  if(genomes[local].x!=serial){
    genomes[local]=vec4u(serial,activity_hash(id^activity_hash(serial)),${NEUTRAL_GENES}u,0u);
  }
}

fn next_lifetime(serial: u32) -> u32 { return min(serial, 0xfffffffeu) + 1u; }

fn food_cell(position: vec3f) -> u32 {
  let dims = vec3u(params.width, params.height, params.depth);
  let cell = vec3u(clamp((position + vec3f(1.0)) * 0.5 * vec3f(dims), vec3f(0.0), vec3f(dims) - vec3f(1.0)));
  return (cell.z * params.height + cell.y) * params.width + cell.x;
}

@compute @workgroup_size(256)
fn sync_portal_lifetime(@builtin(global_invocation_id) gid:vec3u) {
  if(gid.x >= params.count){ return; }
  let id=params.identity_offset+gid.x;
  let serial=lineage_by_id[gid.x].x;
  let previous=portal_state[id];
  let alive=energy_by_id[id]>0u;
  if(!alive || (previous.y!=0u && previous.y!=serial) || (previous.y==0u && lineage_by_id[gid.x].y!=0u)){
    portal_state[id]=vec2u(0u,serial);
  }else{
    portal_state[id].y=serial;
  }
}

@compute @workgroup_size(256)
fn count_agents(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.count || agents[i].pos_cohort.w < 0.0) { return; }
  atomicAdd(&voxel_counts[food_cell(agents[i].pos_cohort.xyz) * 2u], 1u);
}

@compute @workgroup_size(256)
fn feed_agents(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.count) { return; }
  let identity = identities[i];
  if (agents[i].pos_cohort.w < 0.0) { energy_by_id[identity] = 0u; return; }
  var stored = energy_by_id[identity];
  let previously_living = stored > 0u && old_agents[i].pos_cohort.w >= 0.0;
  let dormant = previously_living && stored <= u32(round(params.dormancy.x * f32(CAPACITY)));
  if (stored == 0u || old_agents[i].pos_cohort.w < 0.0) {
    stored = params.initial_energy;
    ledger_add(0u, params.initial_energy);
    activity_by_id[identity - params.identity_offset] = ACTIVITY_UNIT;
    lineage_by_id[identity - params.identity_offset] = vec4u(next_lifetime(lineage_by_id[identity - params.identity_offset].x), 0u, 0u, 0u);
  } else if (lineage_by_id[identity - params.identity_offset].x == 0u) {
    lineage_by_id[identity - params.identity_offset] = vec4u(1u, 0u, 0u, 0u);
  }
  let activity = select(activity_by_id[identity - params.identity_offset], ACTIVITY_UNIT, activity_by_id[identity - params.identity_offset] == 0u);
  activity_by_id[identity - params.identity_offset] = activity;
  var movement_rate = 1.0;
  var basal = activity_scale(params.basal_cost, activity);
  if (dormant) {
    movement_rate = params.dormancy.y;
    basal = u32(round(f32(basal) * params.dormancy.z));
  }
  let movement = u32(round(clamp(length(agents[i].vel_id.xyz) * params.movement_cost * params.elapsed * movement_rate, 0.0, 1.0) * f32(CAPACITY)));
  let drain = min(CAPACITY, basal + movement);
  let burned = min(stored, drain);
  ledger_add(2u, burned);
  let remaining = stored - burned;
  let cell = food_cell(agents[i].pos_cohort.xyz);
  let occupants = max(1u, atomicLoad(&voxel_counts[cell * 2u]));
  let share = min(food_grid[cell] / occupants, min(activity_scale(params.intake, activity), CAPACITY - remaining));
  if (share > 0u) { atomicAdd(&voxel_counts[cell * 2u + 1u], share); }
  let next_energy = remaining + share;
  energy_by_id[identity] = next_energy;
  if(params.differentiation.x>0.0&&params.differentiation.z>=2.0&&next_energy>0u){
    let cohort=u32(floor(agents[i].pos_cohort.w));
    let fraction=f32(next_energy)/f32(CAPACITY);
    if(cohort==0u&&fraction>=params.differentiation.x){agents[i].pos_cohort.w+=1.0;}
    else if(cohort==1u&&fraction<max(0.0,params.differentiation.x-params.differentiation.y)){agents[i].pos_cohort.w-=1.0;}
  }
  if (next_energy == 0u) {
    agents[i].pos_cohort.w = -1.0;
    agents[i].vel_id = vec4f(0.0);
  }
}

@compute @workgroup_size(256)
fn reproduce_agents(@builtin(global_invocation_id) gid: vec3u) {
  let half_count = params.count / 2u;
  if (gid.x >= half_count || params.offspring_energy == 0u) { return; }
  let start = select(0u, 1u, params.count % 2u == 1u && params.tick % 2u == 1u);
  let first = start + gid.x;
  let second = start + half_count + (gid.x + params.tick % half_count) % half_count;
  let first_alive = agents[first].pos_cohort.w >= 0.0;
  let second_alive = agents[second].pos_cohort.w >= 0.0;
  if (first_alive == second_alive) { return; }
  let parent_index = select(second, first, first_alive);
  let child_index = select(first, second, first_alive);
  let parent_id = identities[parent_index];
  let child_id = identities[child_index];
  let stored = energy_by_id[parent_id];
  if (stored < params.birth_threshold || stored <= params.offspring_energy) { return; }
  energy_by_id[parent_id] = stored - params.offspring_energy;
  energy_by_id[child_id] = params.offspring_energy;
  let ancestry = lineage_by_id[parent_id - params.identity_offset];
  lineage_by_id[child_id - params.identity_offset] = vec4u(next_lifetime(lineage_by_id[child_id - params.identity_offset].x), parent_id + 1u, ancestry.x, next_lifetime(ancestry.w));
  let parent_activity = select(activity_by_id[parent_id - params.identity_offset], ACTIVITY_UNIT, activity_by_id[parent_id - params.identity_offset] == 0u);
  activity_by_id[child_id - params.identity_offset] = inherited_activity(parent_activity, child_id, lineage_by_id[child_id - params.identity_offset].x);
  agents[child_index] = agents[parent_index];
}

const BOND_SCALE = 65536.0;
@compute @workgroup_size(256)
fn gather_bond_positions(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.count) { return; }
  bond_positions[identities[i] - params.identity_offset] = agents[i].pos_cohort;
}
@compute @workgroup_size(256)
fn calculate_bond_impulses(@builtin(global_invocation_id) gid: vec3u) {
  let child = gid.x;
  if (child >= params.count || bond_positions[child].w < 0.0) { return; }
  let ancestry = lineage_by_id[child];
  if (ancestry.y == 0u || ancestry.z == 0u) { return; }
  let parent_id = ancestry.y - 1u;
  if (parent_id < params.identity_offset || parent_id - params.identity_offset >= params.count) { return; }
  let parent = parent_id - params.identity_offset;
  if (parent == child || bond_positions[parent].w < 0.0 || lineage_by_id[parent].x != ancestry.z) { return; }
  let delta = bond_positions[parent].xyz - bond_positions[child].xyz;
  let distance = length(delta);
  if (distance > params.bond.z) { return; }
  var direction = vec3f(0.0);
  if (distance > 0.000001) {
    direction = delta / distance;
  } else {
    let axis = activity_hash(child + params.identity_offset) % 3u;
    direction[axis] = select(-1.0, 1.0, activity_hash(parent_id ^ child) % 2u == 0u);
  }
  let limit = min(0.02, f32(1000000000u / max(1u, params.count)) / BOND_SCALE);
  var pair_rate = 1.0;
  let threshold = u32(round(params.dormancy.x * f32(CAPACITY)));
  if (threshold > 0u && (energy_by_id[parent_id] <= threshold || energy_by_id[child + params.identity_offset] <= threshold)) {
    pair_rate = params.dormancy.y;
  }
  let amount = clamp((distance - params.bond.y) * params.bond.x * params.elapsed * pair_rate, -limit, limit);
  let impulse = vec3i(round(direction * amount * BOND_SCALE));
  for (var axis = 0u; axis < 3u; axis++) {
    atomicAdd(&bond_impulses[child * 3u + axis], impulse[axis]);
    atomicAdd(&bond_impulses[parent * 3u + axis], -impulse[axis]);
  }
}
@compute @workgroup_size(256)
fn apply_bond_impulses(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.count || agents[i].pos_cohort.w < 0.0) { return; }
  let base = (identities[i] - params.identity_offset) * 3u;
  let impulse = vec3f(f32(atomicLoad(&bond_impulses[base])), f32(atomicLoad(&bond_impulses[base+1u])), f32(atomicLoad(&bond_impulses[base+2u]))) / BOND_SCALE;
  agents[i].vel_id = vec4f(agents[i].vel_id.xyz + impulse, agents[i].vel_id.w);
}

@compute @workgroup_size(256)
fn replenish_food(@builtin(global_invocation_id) gid: vec3u) {
  let cell = gid.x;
  if (cell >= params.width * params.height * params.depth) { return; }
  let consumed = atomicLoad(&voxel_counts[cell * 2u + 1u]);
  let stock = food_grid[cell];
  // Ledger the gross replenishment, not the net voxel delta: a voxel that eats more than it
  // regrows still received the replenishment inside a negative delta, and the identity
  // dF == created - consumed must stay exact.
  let after_consumption = stock - min(stock, consumed);
  let replenished = min(params.replenishment, CAPACITY - after_consumption);
  food_grid[cell] = after_consumption + replenished;
  if (replenished > 0u) { ledger_add(0u, replenished); }
}

fn region_contains(position: vec3f, region: FoodRegion) -> bool {
  let delta = position - region.center_radius.xyz;
  if (region.rate_shape.y == 0) { return dot(delta, delta) <= region.center_radius.w * region.center_radius.w; }
  let q = vec4f(-region.rotation.xyz, region.rotation.w);
  let t = 2.0 * cross(q.xyz, delta);
  let local = delta + q.w * t + cross(q.xyz, t);
  return all(abs(local) <= region.half_extents.xyz);
}

@compute @workgroup_size(256)
fn apply_food_regions(@builtin(global_invocation_id) gid: vec3u) {
  let cell = gid.x;
  let dims = vec3u(params.width, params.height, params.depth);
  if (cell >= dims.x * dims.y * dims.z) { return; }
  let coordinate = vec3u(cell % dims.x, (cell / dims.x) % dims.y, cell / (dims.x * dims.y));
  let position = (vec3f(coordinate) + vec3f(0.5)) / vec3f(dims) * 2.0 - vec3f(1.0);
  var amount = 0i;
  for (var i = 0u; i < food_regions.header.x; i++) {
    let region = food_regions.regions[i];
    if (region_contains(position, region)) { amount += region.rate_shape.x; }
  }
  let before = food_grid[cell];
  let next = u32(clamp(i32(before) + amount, 0i, i32(CAPACITY)));
  // Growth counts as created; a regional sink removes food, which the burned word accounts for.
  if (next > before) { ledger_add(0u, next - before); }
  if (next < before) { ledger_add(2u, before - next); }
  food_grid[cell] = next;
}

fn diffuse_pair(cell: u32, direction: u32) {
  let dimensions = vec3u(params.width, params.height, params.depth);
  if (cell >= dimensions.x * dimensions.y * dimensions.z) { return; }
  let coordinate = vec3u(cell % dimensions.x, (cell / dimensions.x) % dimensions.y, cell / (dimensions.x * dimensions.y));
  let lane = coordinate[direction];
  if (lane % 2u != params.tick % 2u || lane + 1u >= dimensions[direction]) { return; }
  let strides = vec3u(1u, dimensions.x, dimensions.x * dimensions.y);
  let neighbor = cell + strides[direction];
  let first = food_grid[cell];
  let second = food_grid[neighbor];
  let amount = (max(first, second) - min(first, second)) * params.diffusion_units / CAPACITY;
  if (first >= second) {
    food_grid[cell] = first - amount;
    food_grid[neighbor] = second + amount;
  } else {
    food_grid[cell] = first + amount;
    food_grid[neighbor] = second - amount;
  }
}

@compute @workgroup_size(256)
fn diffuse_x(@builtin(global_invocation_id) gid: vec3u) { diffuse_pair(gid.x, 0u); }
@compute @workgroup_size(256)
fn diffuse_y(@builtin(global_invocation_id) gid: vec3u) { diffuse_pair(gid.x, 1u); }
@compute @workgroup_size(256)
fn diffuse_z(@builtin(global_invocation_id) gid: vec3u) { diffuse_pair(gid.x, 2u); }
`;

const predationShader=`
@group(0) @binding(14) var<storage,read_write> encounter_grid:array<atomic<u32>>;
fn encounter_side()->u32{return u32(clamp(ceil(2.0/max(0.00001,params.predation.y)),1.0,${CONTACT_GRID_SIDE}.0));}
fn encounter_cell(pos:vec3f)->u32{
  let side=encounter_side();
  let shift=f32(params.tick%2u)*0.5;
  let p=vec3u(clamp(floor((pos+vec3f(1.0))*0.5*f32(side)+vec3f(shift)),vec3f(0.0),vec3f(f32(side-1u))));
  return (p.z*side+p.y)*side+p.x;
}
@compute @workgroup_size(256)
fn claim_predators_and_prey(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;
  if(i>=params.count||agents[i].pos_cohort.w<0.0||energy_by_id[identities[i]]==0u){return;}
  let cohort=u32(floor(agents[i].pos_cohort.w));
  if(cohort>1u){return;}
  atomicMax(&encounter_grid[encounter_cell(agents[i].pos_cohort.xyz)*2u+cohort],i+1u);
}
@compute @workgroup_size(256)
fn transfer_prey_energy(@builtin(global_invocation_id) gid:vec3u){
  let cell=gid.x;
  let side=encounter_side();
  if(cell>=side*side*side){return;}
  let hunter=atomicLoad(&encounter_grid[cell*2u]);
  let prey=atomicLoad(&encounter_grid[cell*2u+1u]);
  if(hunter==0u||prey==0u){return;}
  let h=hunter-1u;
  let p=prey-1u;
  if(distance(agents[h].pos_cohort.xyz,agents[p].pos_cohort.xyz)>params.predation.y){return;}
  let hid=identities[h];
  let pid=identities[p];
  let transfer=min(min(energy_by_id[pid],CAPACITY-energy_by_id[hid]),u32(round(clamp(params.predation.x*params.elapsed,0.0,1.0)*f32(CAPACITY))));
  energy_by_id[hid]+=transfer;
  energy_by_id[pid]-=transfer;
  if(energy_by_id[pid]==0u){agents[p].pos_cohort.w=-1.0;agents[p].vel_id=vec4f(0.0);}
}
`;

export class ResourceMetabolism {
  private readonly energy: GPUBuffer;
  private readonly lineage: GPUBuffer[];
  private readonly activity: GPUBuffer[];
  private readonly food: GPUBuffer;
  private readonly ledger: GPUBuffer;
  private readonly counts: GPUBuffer;
  private readonly uniforms: GPUBuffer[];
  private readonly fieldUniform: GPUBuffer;
  private readonly foodRegionUniform: GPUBuffer;
  private motionUniform?: GPUBuffer;
  private genomeBuffers?: GPUBuffer[];
  private genomeUniform?:GPUBuffer;
  private genomeKey='';
  private genomeSyncPipeline?:GPUComputePipeline;
  private genomeBirthPipeline?:GPUComputePipeline;
  private genomeSyncGroups:GPUBindGroup[]=[];
  private genomeBirthGroups:{current:GPUBuffer;ids:GPUBuffer;group:GPUBindGroup}[][]=[];
  private foodSlicePipeline?: Promise<GPUComputePipeline>;
  private foodRegionPipeline!: GPUComputePipeline;
  private foodRegionGroup?: GPUBindGroup;
  private countPipeline!: GPUComputePipeline;
  private feedPipeline!: GPUComputePipeline;
  private replenishPipeline!: GPUComputePipeline;
  private reproductionPipeline!: GPUComputePipeline;
  private portalSyncPipeline?: GPUComputePipeline;
  private portalSyncBuffer?: GPUBuffer;
  private portalSyncGroups: GPUBindGroup[] = [];
  private bondPipelines: GPUComputePipeline[] = [];
  private contactBuffers?:GPUBuffer[];
  private contactGrid?:GPUBuffer;
  private contactPipelines:GPUComputePipeline[]=[];
  private contactGroups:GPUBindGroup[][]=[];
  private predationGrid?:GPUBuffer;
  private predationPipelines?:GPUComputePipeline[];
  private predationGroups:{current:GPUBuffer;ids:GPUBuffer;groups:GPUBindGroup[]}[][]=[];
  private bondScratch?: { positions: GPUBuffer; impulses: GPUBuffer }[];
  private bondGroups: { current: GPUBuffer; ids: GPUBuffer; groups: GPUBindGroup[] }[][] = [];
  private diffusionPipelines: GPUComputePipeline[] = [];
  private diffusionGroups: GPUBindGroup[] = [];
  private readonly voxelCount: number;
  private groups: { current: GPUBuffer; previous: GPUBuffer; ids: GPUBuffer; count: GPUBindGroup; feed: GPUBindGroup; reproduce: GPUBindGroup }[][] = [];
  private replenishGroup?: GPUBindGroup;

  private constructor(private readonly device: GPUDevice, private readonly dims: Dimensions, private readonly chunks: readonly ChunkRange[], settings: MetabolismConfig) {
    this.voxelCount = dims.width * dims.height * dims.depth;
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.energy = device.createBuffer({ size: dims.particleCount * 4, usage });
    this.lineage = chunks.map(chunk => device.createBuffer({ size: chunk.count * LINEAGE_WORDS * 4, usage }));
    this.activity = chunks.map(chunk => device.createBuffer({ size: chunk.count * 4, usage }));
    this.food = device.createBuffer({ size: this.voxelCount * 4, usage, mappedAtCreation: true });
    new Uint32Array(this.food.getMappedRange()).fill(resourceUnits(settings.initialFood));
    this.food.unmap();
    this.ledger = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    this.counts = device.createBuffer({ size: this.voxelCount * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.uniforms = Array.from({ length: chunks.length }, () => device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
    this.fieldUniform = device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.foodRegionUniform = device.createBuffer({ size: FOOD_REGION_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  static async create(device: GPUDevice, dims: Dimensions, chunks: readonly ChunkRange[], settings: MetabolismConfig): Promise<ResourceMetabolism> {
    const result = new ResourceMetabolism(device, dims, chunks, settings);
    try {
      const module = device.createShaderModule({ label: "resource metabolism", code: shader });
      [result.countPipeline, result.feedPipeline, result.replenishPipeline, result.reproductionPipeline, result.foodRegionPipeline, ...result.diffusionPipelines] = await Promise.all(
        ["count_agents", "feed_agents", "replenish_food", "reproduce_agents", "apply_food_regions", "diffuse_x", "diffuse_y", "diffuse_z"].map(entryPoint => device.createComputePipelineAsync({ label: entryPoint, layout: "auto", compute: { module, entryPoint } }))
      );
      result.bondPipelines = await Promise.all(["gather_bond_positions", "calculate_bond_impulses", "apply_bond_impulses"].map(entryPoint => device.createComputePipelineAsync({ label: entryPoint, layout: "auto", compute: { module, entryPoint } })));
      return result;
    } catch (error) {
      result.destroy();
      throw error;
    }
  }

  private params(count: number, settings: MetabolismConfig, elapsed: number, tick: number, offset = 0, cohorts = 1): Uint32Array {
    const data = new Uint32Array(40);
    data.set([this.dims.width, this.dims.height, this.dims.depth, count, resourceUnits(settings.initialEnergy), resourceUnits(settings.basalCost * elapsed), resourceUnits(settings.intake * elapsed), resourceUnits(replenishmentAtTick(settings, tick) * elapsed)]);
    new Float32Array(data.buffer).set([settings.movementCost, elapsed], 8);
    data.set([resourceUnits(settings.reproductionThreshold ?? 0.9), settings.reproduction ? resourceUnits(settings.offspringEnergy ?? 0.3) : 0, tick >>> 0, offset], 10);
    data[14] = Math.round(resourceUnits((settings.diffusion ?? 0) * elapsed) / 2);
    data[15] = Math.round((settings.mutationProbability ?? 0) * 65535) | (Math.round((settings.mutationMagnitude ?? 0.1) * (MAX_ACTIVITY - MIN_ACTIVITY) / 2) << 16);
    new Float32Array(data.buffer).set([settings.bondStrength ?? 0, settings.bondRestLength ?? 0.025, Math.max(settings.bondRestLength ?? 0.025, settings.bondRange ?? 0.15), 0], 16);
    new Float32Array(data.buffer).set([resourceUnits(settings.dormancyThreshold ?? 0) / RESOURCE_UNIT, settings.dormancyMotionRate ?? 0, settings.dormancyBasalRate ?? 0.1, 0], 20);
    new Float32Array(data.buffer).set([settings.genomeMutationProbability??0,settings.genomeMutationMagnitude??0.1,settings.sensorAdaptation??0,settings.sensorMemoryRetention??0.8],24);
    new Float32Array(data.buffer).set([settings.contactFormationRange??0.06,settings.contactRestLength??0.03,settings.contactBreakRange??0.12,settings.contactBondStrength??0],28);
    new Float32Array(data.buffer).set([settings.predationRate??0,settings.predationRange??0.06,cohorts,0],32);
    new Float32Array(data.buffer).set([settings.differentiationThreshold??0,settings.differentiationHysteresis??0.1,cohorts,0],36);
    return data;
  }

  prepareMotion(settings: MetabolismConfig): { energy: GPUBuffer; settings: GPUBuffer } {
    this.motionUniform ??= this.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const words = new Uint32Array(4);
    words[0] = resourceUnits(settings.dormancyThreshold ?? 0);
    new Float32Array(words.buffer)[1] = settings.dormancyMotionRate ?? 0;
    this.device.queue.writeBuffer(this.motionUniform, 0, words);
    return { energy: this.energy, settings: this.motionUniform };
  }

  get behavioralGenomesActive():boolean{return !!this.genomeBuffers;}
  getGenomeBuffer(index:number):GPUBuffer|undefined{return this.genomeBuffers?.[index];}
  getGenomeUniform():GPUBuffer|undefined{return this.genomeUniform;}

  async ensureBehavioralGenomes(settings:MetabolismConfig):Promise<boolean>{
    if(!settings.behavioralGenomes){
      if(!this.genomeBuffers)return false;
      this.releaseGenomes();
      return true;
    }
    let changed=false;
    if(!this.genomeBuffers){
      this.genomeBuffers=this.chunks.map(chunk=>this.device.createBuffer({size:chunk.count*GENOME_WORDS*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}));
      this.genomeUniform=this.device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
      const module=this.device.createShaderModule({code:shader.replace("agents[child_index] = agents[parent_index];","genomes[child_id-params.identity_offset]=inherited_genome(genomes[parent_id-params.identity_offset],child_id,lineage_by_id[child_id-params.identity_offset].x);\n  agents[child_index] = agents[parent_index];")});
      try{
        [this.genomeSyncPipeline,this.genomeBirthPipeline]=await Promise.all(["sync_behavioral_genome","reproduce_agents"].map(entryPoint=>this.device.createComputePipelineAsync({layout:"auto",compute:{module,entryPoint}})));
        this.genomeSyncGroups=this.chunks.map((_,i)=>this.device.createBindGroup({layout:this.genomeSyncPipeline!.getBindGroupLayout(0),entries:[
          {binding:3,resource:{buffer:this.energy}},{binding:6,resource:{buffer:this.uniforms[i]}},{binding:7,resource:{buffer:this.lineage[i]}},{binding:13,resource:{buffer:this.genomeBuffers![i]}}
        ]}));
      }catch(error){this.releaseGenomes();throw error;}
      changed=true;
    }
    const values=[settings.sensorAdaptation??0,settings.sensorMemoryRetention??0.8,0,0];
    const key=values.join(",");
    if(key!==this.genomeKey){this.device.queue.writeBuffer(this.genomeUniform!,0,new Float32Array(values));this.genomeKey=key;}
    return changed;
  }

  private releaseGenomes():void{
    for(const b of this.genomeBuffers??[])b.destroy();
    this.genomeUniform?.destroy();
    this.genomeBuffers=undefined;this.genomeUniform=undefined;this.genomeKey="";
    this.genomeSyncGroups=[];this.genomeBirthGroups=[];
  }

  private encodeGenomeSync(encoder:GPUCommandEncoder):void{
    const pass=encoder.beginComputePass({label:"Synchronize behavioral lifetime genes"});
    pass.setPipeline(this.genomeSyncPipeline!);
    for(const [i,chunk] of this.chunks.entries()){pass.setBindGroup(0,this.genomeSyncGroups[i]);pass.dispatchWorkgroups(Math.ceil(chunk.count/256));}
    pass.end();
  }

  private genomeBirthGroup(chunk:Chunk,index:number):GPUBindGroup{
    const cache=this.genomeBirthGroups[index]??(this.genomeBirthGroups[index]=[]);
    const found=cache.find(g=>g.current===chunk.current&&g.ids===chunk.ids);
    if(found)return found.group;
    const binding=(binding:number,buffer:GPUBuffer)=>({binding,resource:{buffer}});
    const group=this.device.createBindGroup({layout:this.genomeBirthPipeline!.getBindGroupLayout(0),entries:[binding(0,chunk.current),binding(2,chunk.ids),binding(3,this.energy),binding(6,this.uniforms[index]),binding(7,this.lineage[index]),binding(8,this.activity[index]),binding(13,this.genomeBuffers![index])]});
    cache.push({current:chunk.current,ids:chunk.ids,group});return group;
  }

  private chunkGroups(chunk: Chunk, index: number) {
    const cached = this.groups[index] ?? (this.groups[index] = []);
    const existing = cached.find(g => g.current === chunk.current && g.previous === chunk.previous && g.ids === chunk.ids);
    if (existing) return existing;
    const binding = (index: number, buffer: GPUBuffer) => ({ binding: index, resource: { buffer } });
    const count = this.device.createBindGroup({ layout: this.countPipeline.getBindGroupLayout(0), entries: [binding(0, chunk.current), binding(5, this.counts), binding(6, this.uniforms[index])] });
    const feed = this.device.createBindGroup({ layout: this.feedPipeline.getBindGroupLayout(0), entries: [binding(0, chunk.current), binding(1, chunk.previous), binding(2, chunk.ids), binding(3, this.energy), binding(4, this.food), binding(5, this.counts), binding(6, this.uniforms[index]), binding(7, this.lineage[index]), binding(8, this.activity[index]), binding(16, this.ledger)] });
    const reproduce = this.device.createBindGroup({ layout: this.reproductionPipeline.getBindGroupLayout(0), entries: [binding(0, chunk.current), binding(2, chunk.ids), binding(3, this.energy), binding(6, this.uniforms[index]), binding(7, this.lineage[index]), binding(8, this.activity[index])] });
    const entry = { current: chunk.current, previous: chunk.previous, ids: chunk.ids, count, feed, reproduce };
    cached.push(entry);
    return entry;
  }

  async ensureContactBonds(settings:MetabolismConfig):Promise<void>{
    if(!(settings.contactBondStrength!>0)){
      this.releaseContacts();return;
    }
    if(this.contactBuffers)return;
    this.contactBuffers=this.chunks.map(chunk=>this.device.createBuffer({size:chunk.count*CONTACT_WORDS*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}));
    this.contactGrid=this.device.createBuffer({size:CONTACT_GRID_SIDE**3*8,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
    try{
      const module=this.device.createShaderModule({code:shader+contactBondShader});
      this.contactPipelines=await Promise.all(["validate_contacts","claim_contact_first","claim_contact_second","form_contacts","contact_impulses"].map(entryPoint=>this.device.createComputePipelineAsync({layout:"auto",compute:{module,entryPoint}})));
    }catch(error){this.releaseContacts();throw error;}
  }

  async ensurePredation(settings:MetabolismConfig):Promise<void>{
    if(!(settings.predationRate!>0)){
      this.predationGrid?.destroy();this.predationGrid=undefined;this.predationGroups=[];return;
    }
    if(this.predationGrid)return;
    this.predationGrid=this.device.createBuffer({size:CONTACT_GRID_SIDE**3*8,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
    try{
      const module=this.device.createShaderModule({code:shader+predationShader});
      this.predationPipelines=await Promise.all(["claim_predators_and_prey","transfer_prey_energy"].map(entryPoint=>this.device.createComputePipelineAsync({layout:"auto",compute:{module,entryPoint}})));
    }catch(error){this.predationGrid.destroy();this.predationGrid=undefined;throw error;}
  }

  private encodePredation(encoder:GPUCommandEncoder,chunks:Chunk[]):void{
    if(!this.predationGrid||!this.predationPipelines)return;
    for(const [i,chunk] of chunks.entries()){
      encoder.clearBuffer(this.predationGrid);
      const cache=this.predationGroups[i]??(this.predationGroups[i]=[]);
      let entry=cache.find(g=>g.current===chunk.current&&g.ids===chunk.ids);
      if(!entry){
        const shared=[{binding:0,resource:{buffer:chunk.current}},{binding:2,resource:{buffer:chunk.ids}},{binding:3,resource:{buffer:this.energy}},{binding:6,resource:{buffer:this.uniforms[i]}},{binding:14,resource:{buffer:this.predationGrid}}];
        entry={current:chunk.current,ids:chunk.ids,groups:this.predationPipelines.map(pipeline=>this.device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:shared}))};cache.push(entry);
      }
      for(const [j,pipeline] of this.predationPipelines.entries()){
        const pass=encoder.beginComputePass({label:j===0?"Claim predator and prey candidates":"Transfer conserved prey energy"});
        pass.setPipeline(pipeline);pass.setBindGroup(0,entry.groups[j]);pass.dispatchWorkgroups(Math.ceil((j===0?chunk.count:CONTACT_GRID_SIDE**3)/256));pass.end();
      }
    }
  }

  private releaseContacts():void{
    for(const b of this.contactBuffers??[])b.destroy();
    this.contactGrid?.destroy();this.contactBuffers=undefined;this.contactGrid=undefined;this.contactGroups=[];
  }

  private encodeContactBonds(encoder:GPUCommandEncoder):void{
    if(!this.contactBuffers||!this.bondScratch||!this.contactGrid)return;
    const bind=(binding:number,buffer:GPUBuffer)=>({binding,resource:{buffer}});
    for(const [i,chunk] of this.chunks.entries()){
      encoder.clearBuffer(this.contactGrid);
      if(!this.contactGroups[i]){
        const base=[bind(6,this.uniforms[i]),bind(7,this.lineage[i]),bind(10,this.bondScratch[i].positions),bind(14,this.contactBuffers[i])];
        const grid=bind(15,this.contactGrid);
        const entries=[base,[...base,grid],[...base,grid],[...base,grid],[...base,bind(3,this.energy),bind(11,this.bondScratch[i].impulses)]];
        this.contactGroups[i]=this.contactPipelines.map((pipeline,j)=>this.device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:entries[j]}));
      }
      for(const [j,pipeline] of this.contactPipelines.entries()){
        const pass=encoder.beginComputePass({label:["Validate contact bonds","Claim first contact","Claim second contact","Form contact bonds","Accumulate contact impulses"][j]});
        pass.setPipeline(pipeline);pass.setBindGroup(0,this.contactGroups[i][j]);pass.dispatchWorkgroups(Math.ceil(chunk.count/256));pass.end();
      }
    }
  }

  private encodeBonds(encoder: GPUCommandEncoder, chunks: Chunk[],lineageEnabled:boolean): void {
    const scratch = this.bondScratch ?? (this.bondScratch = this.chunks.map(chunk => ({
      positions: this.device.createBuffer({ size: chunk.count * 16, usage: GPUBufferUsage.STORAGE }),
      impulses: this.device.createBuffer({ size: chunk.count * 12, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
    })));
    const binding = (index: number, buffer: GPUBuffer) => ({ binding: index, resource: { buffer } });
    const all = chunks.map((chunk, index) => {
      const cached = this.bondGroups[index] ?? (this.bondGroups[index] = []);
      const existing = cached.find(group => group.current === chunk.current && group.ids === chunk.ids);
      encoder.clearBuffer(scratch[index].impulses);
      if (existing) return existing.groups;
      const common = [binding(6, this.uniforms[index])];
      const particles = [binding(0, chunk.current), binding(2, chunk.ids)];
      const positions = binding(10, scratch[index].positions);
      const impulses = binding(11, scratch[index].impulses);
      const entries = [[...common, ...particles, positions], [...common, binding(3, this.energy), binding(7, this.lineage[index]), positions, impulses], [...common, ...particles, impulses]];
      const groups = this.bondPipelines.map((pipeline, i) => this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: entries[i] }));
      cached.push({ current: chunk.current, ids: chunk.ids, groups });
      return groups;
    });
    for (let stage = 0; stage < this.bondPipelines.length; stage++) {
      if(stage===1&&!lineageEnabled)continue;
      if(stage===2&&this.contactBuffers)this.encodeContactBonds(encoder);
      const pass = encoder.beginComputePass({ label: ["gather lifetime positions", "accumulate elastic impulses", "apply elastic impulses"][stage] });
      pass.setPipeline(this.bondPipelines[stage]);
      for (const [i, chunk] of chunks.entries()) {
        pass.setBindGroup(0, all[i][stage]);
        pass.dispatchWorkgroups(Math.ceil(chunk.count / 256));
      }
      pass.end();
    }
  }

  async ensurePortalSync(): Promise<void> {
    this.portalSyncPipeline ??= await this.device.createComputePipelineAsync({layout:"auto",compute:{module:this.device.createShaderModule({code:shader}),entryPoint:"sync_portal_lifetime"}});
  }

  encodePortalSync(encoder:GPUCommandEncoder,buffer:GPUBuffer):void {
    const pipeline=this.portalSyncPipeline;
    if(!pipeline)throw new Error("Portal lifetime synchronization unavailable");
    if(this.portalSyncBuffer!==buffer){
      this.portalSyncBuffer=buffer;
      this.portalSyncGroups=this.chunks.map((_,index)=>this.device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
        {binding:3,resource:{buffer:this.energy}},{binding:6,resource:{buffer:this.uniforms[index]}},{binding:7,resource:{buffer:this.lineage[index]}},{binding:12,resource:{buffer}}
      ]}));
    }
    const pass=encoder.beginComputePass({label:"Portal lifetime synchronization"});
    pass.setPipeline(pipeline);
    this.chunks.forEach((chunk,index)=>{pass.setBindGroup(0,this.portalSyncGroups[index]);pass.dispatchWorkgroups(Math.ceil(chunk.count/256));});
    pass.end();
  }

  encode(encoder: GPUCommandEncoder, chunks: Chunk[], settings: MetabolismConfig, elapsed: number, tick: number, forces?: readonly WorldForce[], cohorts = 1): void {
    if (!settings.enabled || elapsed <= 0) return;
    for (const [i, chunk] of chunks.entries()) this.device.queue.writeBuffer(this.uniforms[i], 0, this.params(chunk.count, settings, elapsed, tick, chunk.offset, cohorts));
    this.device.queue.writeBuffer(this.fieldUniform, 0, this.params(0, settings, elapsed, tick));
    encoder.clearBuffer(this.counts);
    const groups = chunks.map((chunk, index) => this.chunkGroups(chunk, index));
    const count = encoder.beginComputePass({ label: "resource occupancy" });
    count.setPipeline(this.countPipeline);
    for (const [i, chunk] of chunks.entries()) {
      count.setBindGroup(0, groups[i].count);
      count.dispatchWorkgroups(Math.ceil(chunk.count / 256));
    }
    count.end();
    const feed = encoder.beginComputePass({ label: "resource consumption" });
    feed.setPipeline(this.feedPipeline);
    for (const [i, chunk] of chunks.entries()) {
      feed.setBindGroup(0, groups[i].feed);
      feed.dispatchWorkgroups(Math.ceil(chunk.count / 256));
    }
    feed.end();
    if(this.predationGrid&&cohorts>=2)this.encodePredation(encoder,chunks);
    if(this.genomeBuffers)this.encodeGenomeSync(encoder);
    if (settings.reproduction) {
      const birth = encoder.beginComputePass({ label: "energy-funded reproduction" });
      birth.setPipeline(this.genomeBuffers?this.genomeBirthPipeline!:this.reproductionPipeline);
      for (const [i, chunk] of chunks.entries()) {
        if (chunk.count < 2) continue;
        birth.setBindGroup(0, this.genomeBuffers?this.genomeBirthGroup(chunk,i):groups[i].reproduce);
        birth.dispatchWorkgroups(Math.ceil(Math.floor(chunk.count / 2) / 256));
      }
      birth.end();
    }
    if ((settings.bondStrength ?? 0) > 0||this.contactBuffers) this.encodeBonds(encoder,chunks,(settings.bondStrength??0)>0);
    this.replenishGroup ??= this.device.createBindGroup({ layout: this.replenishPipeline.getBindGroupLayout(0), entries: [
      { binding: 4, resource: { buffer: this.food } }, { binding: 5, resource: { buffer: this.counts } }, { binding: 6, resource: { buffer: this.fieldUniform } }, { binding: 16, resource: { buffer: this.ledger } }
    ] });
    const replenish = encoder.beginComputePass({ label: "resource replenishment" });
    replenish.setPipeline(this.replenishPipeline);
    replenish.setBindGroup(0, this.replenishGroup);
    replenish.dispatchWorkgroups(Math.ceil(this.voxelCount / 256));
    replenish.end();
    if (forces?.some(force => force.enabled && isFoodRegion(force.kind) && force.strength > 0)) {
      const regions = packFoodRegions(forces, elapsed);
      if (regions[0] > 0) {
        this.device.queue.writeBuffer(this.foodRegionUniform, 0, regions);
        this.foodRegionGroup ??= this.device.createBindGroup({ layout: this.foodRegionPipeline.getBindGroupLayout(0), entries: [
          { binding: 4, resource: { buffer: this.food } }, { binding: 6, resource: { buffer: this.fieldUniform } }, { binding: 9, resource: { buffer: this.foodRegionUniform } }, { binding: 16, resource: { buffer: this.ledger } }
        ] });
        const regionPass = encoder.beginComputePass({ label: "regional food sources and sinks" });
        regionPass.setPipeline(this.foodRegionPipeline);
        regionPass.setBindGroup(0, this.foodRegionGroup);
        regionPass.dispatchWorkgroups(Math.ceil(this.voxelCount / 256));
        regionPass.end();
      }
    }
    if ((settings.diffusion ?? 0) > 0) {
      for (const direction of (tick % 2 === 0 ? [0, 1, 2] : [2, 1, 0])) {
        const pipeline = this.diffusionPipelines[direction];
        const group = this.diffusionGroups[direction] ?? (this.diffusionGroups[direction] = this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
          { binding: 4, resource: { buffer: this.food } }, { binding: 6, resource: { buffer: this.fieldUniform } }
        ] }));
        const diffuse = encoder.beginComputePass({ label: "conservative resource diffusion" });
        diffuse.setPipeline(pipeline);
        diffuse.setBindGroup(0, group);
        diffuse.dispatchWorkgroups(Math.ceil(this.voxelCount / 256));
        diffuse.end();
      }
    }
  }

  private async read(buffer: GPUBuffer, offset = 0, length = buffer.size): Promise<Uint32Array> {
      const staging = this.device.createBuffer({ size: length, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      try {
        const encoder = this.device.createCommandEncoder();
        encoder.copyBufferToBuffer(buffer, offset, staging, 0, length);
        this.device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        return new Uint32Array(staging.getMappedRange().slice(0));
      } finally { staging.destroy(); }
  }

  async captureFoodSlice(axis: FoodSliceAxis, fraction: number): Promise<FoodSlice> {
    const geometry = foodSliceGeometry(this.dims, axis, fraction);
    if (!this.foodSlicePipeline) {
      const module = this.device.createShaderModule({ label: "food slice probe", code: foodSliceShader });
      this.foodSlicePipeline = this.device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint: "extract_food_slice" } }).catch(error => {
        this.foodSlicePipeline = undefined;
        throw error;
      });
    }
    const pipeline = await this.foodSlicePipeline;
    const output = this.device.createBuffer({ size: geometry.width * geometry.height * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const uniform = this.device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    try {
      this.device.queue.writeBuffer(uniform, 0, packFoodSlice(this.dims, geometry));
      const group = this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: this.food } }, { binding: 1, resource: { buffer: output } }, { binding: 2, resource: { buffer: uniform } }
      ] });
      const encoder = this.device.createCommandEncoder();
      const pass = encoder.beginComputePass({ label: "extract requested food slice" });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(geometry.width / 8), Math.ceil(geometry.height / 8));
      pass.end();
      this.device.queue.submit([encoder.finish()]);
      return { ...geometry, values: await this.read(output) };
    } finally { output.destroy(); uniform.destroy(); }
  }

  async inspectLifetime(id: number): Promise<LifetimeRecord | null> {
    if (!Number.isInteger(id) || id < 0 || id >= this.dims.particleCount) return null;
    const index = this.chunks.findIndex(chunk => id >= chunk.offset && id < chunk.offset + chunk.count);
    if (index < 0) return null;
    const [energy, ancestry, activity] = await Promise.all([this.read(this.energy, id * 4, 4), this.read(this.lineage[index], (id - this.chunks[index].offset) * LINEAGE_WORDS * 4, LINEAGE_WORDS * 4), this.read(this.activity[index], (id - this.chunks[index].offset) * 4, 4)]);
    if (!energy[0] || !ancestry[0]) return null;
    const contact=this.contactBuffers?await this.read(this.contactBuffers[index],(id-this.chunks[index].offset)*CONTACT_WORDS*4,CONTACT_WORDS*4):undefined;
    const genes=this.genomeBuffers?await this.read(this.genomeBuffers[index],(id-this.chunks[index].offset)*GENOME_WORDS*4,GENOME_WORDS*4):undefined;
    const genome=genes && genes[0]===ancestry[0] ? decodeGenomeGuarded(genes,0) : null;
    return { slotId: id, lifetime: ancestry[0], parentSlotId: ancestry[1] ? ancestry[1] - 1 : null, parentLifetime: ancestry[1] ? ancestry[2] : null, generation: ancestry[3], energyUnits: energy[0], metabolicActivity: (activity[0] || ACTIVITY_UNIT) / ACTIVITY_UNIT, ...(genome?{behavioralGenome:genome}:{}),...(readContactBond(contact,0,ancestry[0])?{contactBond:readContactBond(contact,0,ancestry[0])!}:{}) };
  }

  async capture(): Promise<MetabolismState> {
    const [energy, food] = await Promise.all([this.read(this.energy), this.read(this.food)]);
    const lineage = new Uint32Array(this.dims.particleCount * LINEAGE_WORDS);
    for (const [i, buffer] of this.lineage.entries()) lineage.set(await this.read(buffer), this.chunks[i].offset * LINEAGE_WORDS);
    const activity = new Uint32Array(this.dims.particleCount);
    for (const [i, buffer] of this.activity.entries()) activity.set(await this.read(buffer), this.chunks[i].offset);
    const genome=this.genomeBuffers?new Uint32Array(this.dims.particleCount*GENOME_WORDS):undefined;
    if(genome)for(const [i,b] of this.genomeBuffers!.entries())genome.set(await this.read(b),this.chunks[i].offset*GENOME_WORDS);
    const contacts=this.contactBuffers?new Uint32Array(this.dims.particleCount*CONTACT_WORDS):undefined;
    if(contacts)for(const [i,b] of this.contactBuffers!.entries())contacts.set(await this.read(b),this.chunks[i].offset*CONTACT_WORDS);
    return { energy, food, lineage, activity, ledger: await this.captureLedger(), ...(genome?{genome}:{}),...(contacts?{contacts}:{}) };
  }

  async captureLedger(): Promise<EnergyLedger> {
    const staging = this.device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.ledger, 0, staging, 0, 16);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const [createdLo, createdHi, burnedLo, burnedHi] = new Uint32Array(staging.getMappedRange());
      const word = (lo: number, hi: number) => BigInt(hi) * 4294967296n + BigInt(lo);
      return { created: word(createdLo, createdHi), burned: word(burnedLo, burnedHi) };
    } finally { staging.destroy(); }
  }

  restore(state: MetabolismState): void {
    if (state.energy.byteLength !== this.energy.size || state.food.byteLength !== this.food.size) throw new Error("Metabolism snapshot dimensions do not match");
    this.device.queue.writeBuffer(this.energy, 0, new Uint32Array(state.energy));
    this.device.queue.writeBuffer(this.food, 0, new Uint32Array(state.food));
    // The ledger is run-scoped: every restore restarts the accounting at zero so the exact
    // identity E + F - baseline == created - burned holds for the segment after the restore.
    this.device.queue.writeBuffer(this.ledger, 0, new Uint32Array(4));
    if (state.activity) {
      if (state.activity.length !== this.dims.particleCount) throw new Error("Activity snapshot dimensions do not match");
      for (const [i, chunk] of this.chunks.entries()) this.device.queue.writeBuffer(this.activity[i], 0, new Uint32Array(state.activity.subarray(chunk.offset, chunk.offset + chunk.count)));
    }
    if(state.contacts){
      if(!this.contactBuffers||state.contacts.length!==this.dims.particleCount*CONTACT_WORDS)throw new Error('Contact snapshot dimensions do not match');
      for(const [i,chunk] of this.chunks.entries())this.device.queue.writeBuffer(this.contactBuffers[i],0,new Uint32Array(state.contacts.subarray(chunk.offset*CONTACT_WORDS,(chunk.offset+chunk.count)*CONTACT_WORDS)));
    }
    if(state.genome){
      if(!this.genomeBuffers||state.genome.length!==this.dims.particleCount*GENOME_WORDS)throw new Error('Genome snapshot dimensions do not match');
      for(const [i,chunk] of this.chunks.entries())this.device.queue.writeBuffer(this.genomeBuffers[i],0,new Uint32Array(state.genome.subarray(chunk.offset*GENOME_WORDS,(chunk.offset+chunk.count)*GENOME_WORDS)));
    }
    if (state.lineage) {
      if (state.lineage.length !== this.dims.particleCount * LINEAGE_WORDS) throw new Error("Lineage snapshot dimensions do not match");
      for (const [i, chunk] of this.chunks.entries()) this.device.queue.writeBuffer(this.lineage[i], 0, new Uint32Array(state.lineage.subarray(chunk.offset * LINEAGE_WORDS, (chunk.offset + chunk.count) * LINEAGE_WORDS)));
    }
  }

  destroy(): void {
    this.releaseContacts();
    this.predationGrid?.destroy();this.predationGrid=undefined;this.predationGroups=[];
    this.releaseGenomes();
    for (const buffer of [this.energy, ...this.lineage, ...this.activity, this.food, this.ledger, this.counts, this.fieldUniform, this.foodRegionUniform, ...this.uniforms]) buffer.destroy();
    this.motionUniform?.destroy();
    this.motionUniform = undefined;
    for (const scratch of this.bondScratch ?? []) { scratch.positions.destroy(); scratch.impulses.destroy(); }
    this.bondScratch = undefined;
    this.bondGroups = [];
    this.groups = [];
    this.replenishGroup = undefined;
    this.diffusionGroups = [];
    this.foodRegionGroup = undefined;
  }
}
