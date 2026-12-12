// Click/drag particle interaction state shared by the cockpit UI and the GPU renderer.
// The interaction is transient brush state (never saved into presets): the host ray-picks a
// world point and streams it into one extra uniform block per simulation step, where every
// particle evaluates the same local force in parallel.

export type PointerTool = "orbit" | "attract" | "repel" | "vortex" | "spawn" | "paint-trail" | "erase-trail" | "paint-particles" | "erase-particles" | "paint-pheromone" | "erase-pheromone";
export type PointerForceTool = Exclude<PointerTool, "orbit">;

export type PointerInteraction = {
  tool: PointerForceTool;
  center: readonly [number, number, number];
  strength: number;
  radius: number;
};

export const pointerTools: [string, string][] = [
  ["orbit", "Orbit"],
  ["attract", "Attract"],
  ["repel", "Repel"],
  ["vortex", "Vortex"],
  ["spawn", "Spawn"],
  ["paint-trail", "Paint Trail"],
  ["erase-trail", "Erase Trail"],
  ["paint-particles", "Paint Particles"],
  ["erase-particles", "Erase Particles"],
  ["paint-pheromone", "Paint Pheromone"],
  ["erase-pheromone", "Erase Pheromone"]
];

export const pointerToolModes: Record<PointerForceTool, number> = {
  attract: 1,
  repel: 2,
  vortex: 3,
  spawn: 4,
  "paint-trail": 5,
  "erase-trail": 6,
  "paint-particles": 7,
  "erase-particles": 8,
  "paint-pheromone": 9,
  "erase-pheromone": 10
};

export const pointerToolHints: Record<PointerTool, string> = {
  orbit: "Drag to orbit the camera (the default). Pick a tool below to interact with particles.",
  attract: "Drag in the view to pull particles toward the picked 3D point.",
  repel: "Drag in the view to push particles away from the picked 3D point.",
  vortex: "Drag in the view to swirl particles around the picked 3D point.",
  spawn: "Click or drag in the view to reseed nearby particles into a burst.",
  "paint-trail": "Drag to add trail density at the brush depth while the simulation plays.",
  "erase-trail": "Drag to remove the local trail field while the simulation plays.",
  "paint-particles": "Drag while playing to activate vacant particle slots in the selected cohort. Erase particles first if the pool is full.",
  "erase-particles": "Drag while playing to deactivate nearby particles. They stay absent until painted or the world resets.",
  "paint-pheromone": "Paint the selected custom pheromone channel while playing. Enable custom channels first.",
  "erase-pheromone": "Erase the selected custom pheromone channel while playing. Enable custom channels first."
};

export const pointerToolVerb: Record<PointerForceTool, string> = {
  attract: "pull particles",
  repel: "push particles",
  vortex: "swirl particles",
  spawn: "burst particles",
  "paint-trail": "paint trails",
  "erase-trail": "erase trails",
  "paint-particles": "paint particles",
  "erase-particles": "erase particles",
  "paint-pheromone": "paint pheromone",
  "erase-pheromone": "erase pheromone"
};

export function pointerToolLabel(tool: PointerTool): string {
  return pointerTools.find(([value]) => value === tool)?.[1] ?? "Orbit";
}

// Sim uniform slots. Slots 0..64 are the classic + emergent config (63..64 are quorum arrest and
// run-tumble); slots 65..67 hold paint_cohort, initial_population_fraction and world_solid_count
// (no padding - the vec3f pointer block naturally starts at the 16-byte-aligned slot 68).
// Keep in sync with SimConfig in realtimeGpuSim3d.ts.
export const POINTER_UNIFORM_SLOTS = {
  center: 68,
  mode: 71,
  radius: 72,
  strength: 73,
  active: 74
} as const;

export function writePointerUniforms(
  f32: Float32Array,
  u32: Uint32Array,
  interaction: PointerInteraction | null
): void {
  const center = POINTER_UNIFORM_SLOTS.center;
  if (!interaction) {
    f32[center] = 0;
    f32[center + 1] = 0;
    f32[center + 2] = 0;
    u32[POINTER_UNIFORM_SLOTS.mode] = 0;
    f32[POINTER_UNIFORM_SLOTS.radius] = 0;
    f32[POINTER_UNIFORM_SLOTS.strength] = 0;
    u32[POINTER_UNIFORM_SLOTS.active] = 0;
    return;
  }
  f32[center] = clamp(interaction.center[0], -1, 1);
  f32[center + 1] = clamp(interaction.center[1], -1, 1);
  f32[center + 2] = clamp(interaction.center[2], -1, 1);
  u32[POINTER_UNIFORM_SLOTS.mode] = pointerToolModes[interaction.tool];
  f32[POINTER_UNIFORM_SLOTS.radius] = clamp(interaction.radius, 0.02, 2);
  f32[POINTER_UNIFORM_SLOTS.strength] = clamp(interaction.strength, 0, 4);
  u32[POINTER_UNIFORM_SLOTS.active] = 1;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
