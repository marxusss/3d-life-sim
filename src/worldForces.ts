export const MAX_WORLD_FORCES = 16;
export const WORLD_FORCE_START_WORD = 76;
export const WORLD_FORCE_WORDS = 8;
export const WORLD_FORCE_COUNT_WORD = 75;
export const WORLD_FORCE_UNIFORM_BYTES = (WORLD_FORCE_START_WORD + MAX_WORLD_FORCES * WORLD_FORCE_WORDS) * 4;

export const worldForceKinds = ["attract", "repel", "vortex"] as const;
export type WorldForceKind = typeof worldForceKinds[number];
export type WorldForce = {
  id: string;
  kind: WorldForceKind;
  center: [number, number, number];
  radius: number;
  strength: number;
  enabled: boolean;
};

function bounded(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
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
    result.push({
      id: value.id, kind: value.kind,
      center: [bounded(center[0], -1, 1, 0), bounded(center[1], -1, 1, 0), bounded(center[2], -1, 1, 0)],
      radius: bounded(value.radius, 0.02, 2, 0.28),
      strength: bounded(value.strength, 0, 4, 0.6),
      enabled: value.enabled !== false
    });
  }
  return result;
}

export function writeWorldForceUniforms(f32: Float32Array, u32: Uint32Array, forces: readonly WorldForce[] | undefined): void {
  let count = 0;
  for (const force of forces ?? []) {
    if (!force.enabled || force.strength <= 0 || count >= MAX_WORLD_FORCES) continue;
    const base = WORLD_FORCE_START_WORD + count * WORLD_FORCE_WORDS;
    f32.set(force.center, base);
    f32[base + 3] = force.radius;
    f32[base + 4] = force.strength;
    u32[base + 5] = worldForceKinds.indexOf(force.kind) + 1;
    count++;
  }
  u32[WORLD_FORCE_COUNT_WORD] = count;
}
