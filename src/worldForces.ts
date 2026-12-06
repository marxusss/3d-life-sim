export const MAX_WORLD_FORCES = 16;
export const WORLD_FORCE_START_WORD = 76;
export const WORLD_FORCE_WORDS = 16;
export const WORLD_FORCE_COUNT_WORD = 75;
export const WORLD_SOLID_COUNT_WORD = 67;
export const WORLD_MATERIAL_START_WORD = WORLD_FORCE_START_WORD + MAX_WORLD_FORCES * WORLD_FORCE_WORDS;
export const WORLD_FILTER_START_WORD = WORLD_MATERIAL_START_WORD + 8;
export const WORLD_FORCE_UNIFORM_BYTES = (WORLD_FILTER_START_WORD + MAX_WORLD_FORCES*4)*4;
export const MAX_PORTAL_COOLDOWN_TICKS = 0xffffff;

export const worldForceKinds = ["attract", "repel", "vortex", "solid-sphere", "solid-box", "permeable", "nutrient", "absorber", "viscosity", "sticky", "cohort-barrier", "portal", "time-region", "emitter", "hazard", "food-source", "food-sink", "mutagen", "surface-attract", "surface-repel"] as const;
export type WorldForceKind = typeof worldForceKinds[number];

// Presentation grouping for the world-object add buttons: every kind exactly once.
export const ADD_CLUSTERS: { label: string; kinds: WorldForceKind[] }[] = [
  { label: "Forces", kinds: ["attract", "repel", "vortex", "time-region"] },
  { label: "Fields and media", kinds: ["nutrient", "absorber", "viscosity", "sticky", "permeable", "emitter", "hazard"] },
  { label: "Solids and barriers", kinds: ["solid-sphere", "solid-box", "cohort-barrier"] },
  { label: "Food and genes", kinds: ["food-source", "food-sink", "mutagen"] },
  { label: "Surfaces and portals", kinds: ["surface-attract", "surface-repel", "portal"] },
];
export type WorldForce = {
  id: string;
  kind: WorldForceKind;
  center: [number, number, number];
  radius: number;
  strength: number;
  enabled: boolean;
  halfExtents?: [number, number, number];
  rotation?: [number, number, number];
  shape?: "sphere" | "box";
  blockedCohort?: number;
  portalTargetId?: string;
  portalCohort?: number;
  cohortFilter?: number[];
  portalCooldownTicks?: number;
  emittedCohort?: number;
  surfaceRange?: number;
};

function bounded(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function isFoodRegion(kind: WorldForceKind): boolean {
  return kind === "food-source" || kind === "food-sink";
}

export function sanitizeWorldForces(input: unknown): WorldForce[] {
  if (!Array.isArray(input)) return [];
  const result: WorldForce[] = [];
  const seen = new Set<string>();
  for (const value of input) {
    if (result.length >= MAX_WORLD_FORCES) break;
    if (!value || typeof value !== "object" || !worldForceKinds.includes(value.kind) ||
        typeof value.id !== "string" || !value.id || seen.has(value.id)) continue;
    seen.add(value.id);
    const center = Array.isArray(value.center) ? value.center : [];
    const extents = Array.isArray(value.halfExtents) ? value.halfExtents : [];
    const rotation = Array.isArray(value.rotation) ? value.rotation : [];
    result.push({
      id: value.id, kind: value.kind,
      center: [bounded(center[0], -1, 1, 0), bounded(center[1], -1, 1, 0), bounded(center[2], -1, 1, 0)],
      radius: bounded(value.radius, 0.02, 2, 0.28),
      strength: value.kind === "time-region" ? bounded(value.strength, 0, 2, 1) : value.kind === "emitter" || value.kind === "hazard" || value.kind === "mutagen" || isFoodRegion(value.kind) ? bounded(value.strength, 0, 1, 0) : bounded(value.strength, 0, 4, 0.6),
      enabled: value.enabled !== false,
      shape: value.shape === "box" ? "box" : "sphere",
      blockedCohort: Math.floor(bounded(value.blockedCohort, 0, 127, 0)),
      portalTargetId: typeof value.portalTargetId === "string" && value.portalTargetId !== value.id ? value.portalTargetId : undefined,
      portalCohort: Math.floor(bounded(value.portalCohort, -1, 127, -1)),
      ...(Array.isArray(value.cohortFilter) ? { cohortFilter: [...new Set<number>(value.cohortFilter.filter((n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 128))].sort((a,b)=>a-b) } : {}),
      portalCooldownTicks: Math.floor(bounded(value.portalCooldownTicks,0,MAX_PORTAL_COOLDOWN_TICKS,0)),
      surfaceRange: bounded(value.surfaceRange,0.005,2,0.2),
      emittedCohort: Math.floor(bounded(value.emittedCohort, 0, 127, 0)),
      halfExtents: [bounded(extents[0], 0.02, 2, 0.28), bounded(extents[1], 0.02, 2, 0.28), bounded(extents[2], 0.02, 2, 0.28)],
      rotation: [bounded(rotation[0], -Math.PI, Math.PI, 0), bounded(rotation[1], -Math.PI, Math.PI, 0), bounded(rotation[2], -Math.PI, Math.PI, 0)]
    });
  }
  return result;
}

export function worldCohortFilter(object: WorldForce): number[] {
  if (object.cohortFilter !== undefined) return object.cohortFilter;
  if (object.kind === 'portal') return (object.portalCohort ?? -1) < 0 ? Array.from({length:128},(_,i)=>i) : [Math.floor(bounded(object.portalCohort,0,127,0))];
  return [Math.floor(bounded(object.blockedCohort,0,127,0))];
}

export function hasTimedPortals(forces: readonly WorldForce[] | undefined): boolean {
  return !!forces?.some(source => source.enabled && source.kind === 'portal' && (source.portalCooldownTicks ?? 0) > 0 && forces.some(target => target.enabled && target.kind === 'portal' && target.id !== source.id && target.id === source.portalTargetId));
}

export function writeWorldForceUniforms(f32: Float32Array, u32: Uint32Array, forces: readonly WorldForce[] | undefined): void {
  let count = 0;
  let solidCount = 0;
  let fieldCount = 0;
  let motionCount = 0;
  let portalCount = 0;
  let timeCount = 0;
  let emitterCount = 0;
  let hazardCount = 0;
  u32.fill(0,WORLD_FILTER_START_WORD,WORLD_FILTER_START_WORD+MAX_WORLD_FORCES*4);
  const packed = (forces ?? []).filter(force => force.enabled && force.kind !== "permeable" && !isFoodRegion(force.kind) && (force.kind === "time-region" ? bounded(force.strength, 0, 2, 1) !== 1 : force.strength > 0 || isSolidWorldObject(force) || force.kind === "portal")).slice(0, MAX_WORLD_FORCES);
  for (const force of packed) {
    const base = WORLD_FORCE_START_WORD + count * WORLD_FORCE_WORDS;
    f32.set(force.center, base);
    f32[base + 3] = force.radius;
    f32[base + 4] = force.kind === 'portal' ? Math.floor(bounded(force.portalCooldownTicks,0,MAX_PORTAL_COOLDOWN_TICKS,0)) : force.kind === "time-region" ? bounded(force.strength, 0, 2, 1) : force.kind === "emitter" || force.kind === "hazard" ? bounded(force.strength, 0, 1, 0) : force.strength;
    u32[base + 5] = worldForceKinds.indexOf(force.kind) + 1;
    u32[base + 6] = isBoxWorldObject(force) ? 1 : 0;
    u32[base + 7] = force.kind === "portal" ? Math.floor(bounded(force.portalCohort, -1, 127, -1)) + 1 : Math.floor(bounded(force.kind === "emitter" ? force.emittedCohort : force.blockedCohort, 0, 127, 0));
    if (force.kind === 'portal' || force.kind === 'cohort-barrier') for (const cohort of worldCohortFilter(force)) {
      u32[WORLD_FILTER_START_WORD + count*4 + (cohort >>> 5)] |= 1 << (cohort & 31);
    }
    f32.set(worldObjectQuaternion(force), base + 8);
    f32.set(force.halfExtents ?? [force.radius, force.radius, force.radius], base + 12);
    if (force.kind === "portal") {
      const target = packed.findIndex(other => other.kind === "portal" && other.id !== force.id && other.id === force.portalTargetId);
      f32[base + 15] = target + 1;
      if (target >= 0) portalCount++;
    } else {
      f32[base + 15] = force.kind === 'surface-attract' || force.kind === 'surface-repel' ? bounded(force.surfaceRange,0.005,2,0.2) : 0;
    }
    count++;
    if (isSolidWorldObject(force)) solidCount++;
    if (force.kind === "time-region") timeCount++;
    if (force.kind === "emitter") emitterCount++;
    if (force.kind === "hazard") hazardCount++;
    if (force.kind === "nutrient" || force.kind === "absorber") fieldCount++;
    if (force.kind === "absorber" || force.kind === "viscosity" || force.kind === "sticky") motionCount++;
  }
  u32[WORLD_FORCE_COUNT_WORD] = count;
  u32[WORLD_SOLID_COUNT_WORD] = solidCount;
  u32[WORLD_MATERIAL_START_WORD] = fieldCount;
  u32[WORLD_MATERIAL_START_WORD + 1] = motionCount;
  u32[WORLD_MATERIAL_START_WORD + 2] = portalCount;
  u32[WORLD_MATERIAL_START_WORD + 3] = timeCount;
  u32[WORLD_MATERIAL_START_WORD + 4] = emitterCount;
  u32[WORLD_MATERIAL_START_WORD + 5] = hazardCount;
}

export function isSolidWorldObject(object: WorldForce): boolean {
  return object.kind === "solid-sphere" || object.kind === "solid-box" || object.kind === "cohort-barrier";
}

export function blocksWorldCohort(object: WorldForce, cohort: number): boolean {
  return isSolidWorldObject(object) && (object.kind !== "cohort-barrier" || worldCohortFilter(object).includes(Math.floor(cohort)));
}

export function isBoxWorldObject(object: WorldForce): boolean {
  return object.kind === "solid-box" || object.kind === "portal" || (worldForceKinds.indexOf(object.kind) >= 5 && object.shape === "box");
}

export function worldObjectQuaternion(object: WorldForce): [number, number, number, number] {
  const [x, y, z] = (object.rotation ?? [0, 0, 0]).map(v => v * 0.5);
  const [sx, sy, sz] = [Math.sin(x), Math.sin(y), Math.sin(z)];
  const [cx, cy, cz] = [Math.cos(x), Math.cos(y), Math.cos(z)];
  return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}

export function rotateWorldObjectPoint(point: readonly [number, number, number], q: readonly [number, number, number, number]): [number, number, number] {
  const [x, y, z] = point;
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx];
}

export function worldObjectSignedDistance(point: readonly [number, number, number], object: WorldForce): number {
  const delta: [number, number, number] = [point[0] - object.center[0], point[1] - object.center[1], point[2] - object.center[2]];
  if (!isBoxWorldObject(object)) return Math.hypot(...delta) - object.radius;
  const q = worldObjectQuaternion(object);
  const local = rotateWorldObjectPoint(delta, [-q[0], -q[1], -q[2], q[3]]);
  const h = object.halfExtents ?? [object.radius, object.radius, object.radius];
  const d = local.map((v, i) => Math.abs(v) - h[i]);
  return Math.hypot(...d.map(v => Math.max(v, 0))) + Math.min(Math.max(...d), 0);
}
