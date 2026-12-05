import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  POINTER_UNIFORM_SLOTS,
  pointerToolHints,
  pointerToolModes,
  pointerTools,
  writePointerUniforms,
  type PointerInteraction
} from "../pointerInteraction";
import { liveShaderSources } from "../realtimeGpuSim3d";

function views() {
  const buffer = new ArrayBuffer(304);
  return { buffer, f32: new Float32Array(buffer), u32: new Uint32Array(buffer) };
}

describe("pointer interaction uniforms", () => {
  it("zeroes the pointer block when interaction is off", () => {
    const { f32, u32 } = views();
    f32.fill(7);
    u32.fill(9);
    writePointerUniforms(f32, u32, null);
    expect(f32[POINTER_UNIFORM_SLOTS.center]).toBe(0);
    expect(f32[POINTER_UNIFORM_SLOTS.center + 1]).toBe(0);
    expect(f32[POINTER_UNIFORM_SLOTS.center + 2]).toBe(0);
    expect(u32[POINTER_UNIFORM_SLOTS.mode]).toBe(0);
    expect(f32[POINTER_UNIFORM_SLOTS.radius]).toBe(0);
    expect(f32[POINTER_UNIFORM_SLOTS.strength]).toBe(0);
    expect(u32[POINTER_UNIFORM_SLOTS.active]).toBe(0);
  });

  it("writes center, mode, radius, strength and the active flag", () => {
    const { f32, u32 } = views();
    const interaction: PointerInteraction = {
      tool: "attract",
      center: [0.25, -0.5, 0.75],
      strength: 1.4,
      radius: 0.33
    };
    writePointerUniforms(f32, u32, interaction);
    expect(f32[POINTER_UNIFORM_SLOTS.center]).toBeCloseTo(0.25);
    expect(f32[POINTER_UNIFORM_SLOTS.center + 1]).toBeCloseTo(-0.5);
    expect(f32[POINTER_UNIFORM_SLOTS.center + 2]).toBeCloseTo(0.75);
    expect(u32[POINTER_UNIFORM_SLOTS.mode]).toBe(pointerToolModes.attract);
    expect(f32[POINTER_UNIFORM_SLOTS.radius]).toBeCloseTo(0.33);
    expect(f32[POINTER_UNIFORM_SLOTS.strength]).toBeCloseTo(1.4);
    expect(u32[POINTER_UNIFORM_SLOTS.active]).toBe(1);
  });

  it("maps every force tool to a distinct shader mode", () => {
    const modes = Object.values(pointerToolModes);
    expect(modes).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(modes).size).toBe(modes.length);
    for (const [kind] of pointerTools) {
      if (kind === "orbit") continue;
      const { f32, u32 } = views();
      writePointerUniforms(f32, u32, { tool: kind as keyof typeof pointerToolModes, center: [0, 0, 0], strength: 1, radius: 0.5 });
      expect(u32[POINTER_UNIFORM_SLOTS.mode]).toBe(pointerToolModes[kind as keyof typeof pointerToolModes]);
    }
  });

  it("clamps the center to the simulation domain and keeps values finite", () => {
    const { f32, u32 } = views();
    writePointerUniforms(f32, u32, {
      tool: "repel",
      center: [4, -9, Number.NaN],
      strength: 99,
      radius: -3
    });
    expect(f32[POINTER_UNIFORM_SLOTS.center]).toBe(1);
    expect(f32[POINTER_UNIFORM_SLOTS.center + 1]).toBe(-1);
    expect(f32[POINTER_UNIFORM_SLOTS.center + 2]).toBe(-1);
    expect(f32[POINTER_UNIFORM_SLOTS.radius]).toBeCloseTo(0.02, 5);
    expect(f32[POINTER_UNIFORM_SLOTS.strength]).toBe(4);
  });

  it("defaults to orbit and documents every tool", () => {
    expect(pointerTools[0]).toEqual(["orbit", "Orbit"]);
    for (const [kind] of pointerTools) {
      expect(pointerToolHints[kind as keyof typeof pointerToolHints].length).toBeGreaterThan(20);
    }
  });
});

describe("pointer interaction shader", () => {
  it("evaluates attract, repel, vortex and spawn per particle behind an active gate", () => {
    for (const source of [liveShaderSources.particleUpdate, liveShaderSources.particleUpdateEcology]) {
      expect(source).toContain("config.pointer_active == 1u && config.pointer_mode != 0u");
      expect(source).toContain("pointer_push = -brush_dir * brush_gain * POINTER_PUSH;");
      expect(source).toContain("pointer_push = brush_dir * brush_gain * POINTER_PUSH;");
      expect(source).toContain("var tangent = cross(vec3f(0.0, 1.0, 0.0), brush_dir);");
      expect(source).toContain("let burst_dir = vec3f(cos(theta) * rr, z, sin(theta) * rr);");
      expect(source).toContain("particles_out[i].pos_cohort = vec4f(burst_pos, cohort);");
      expect(source).toContain("position = position + pointer_push;");
    }
  });

  it("keeps the pointer block out of the off path", () => {
    const source = liveShaderSources.particleUpdate;
    const gate = source.indexOf("config.pointer_active == 1u");
    const negative = source.indexOf("pointer_push = -brush_dir");
    expect(gate).toBeGreaterThan(-1);
    expect(negative).toBeGreaterThan(gate);
    expect(source).not.toContain("for (var p = 0u; p < config.particle_count");
  });
});

describe("cockpit pointer controls", () => {
  const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  const realtimeSource = readFileSync(new URL("../realtimeGpuSim3d.ts", import.meta.url), "utf8");

  it("defaults to orbit and exposes the tool, strength and radius controls", () => {
    expect(appSource).toContain('const [pointerTool, setPointerTool] = useState<PointerTool>("orbit");');
    expect(appSource).toContain('role="group" aria-label="Pointer tool"');
    expect(appSource).toContain('aria-pressed={pointerTool === value}');
    expect(appSource).toContain('testId="pointer-strength-slider"');
    expect(appSource).toContain('testId="pointer-radius-slider"');
    expect(appSource).toContain('data-testid="pointer-tool-hint"');
  });

  it("routes presses through the existing ray pick and clears the force on release", () => {
    expect(appSource).toContain("const applyPointerAtClient = useCallback(");
    expect(appSource).toContain("captureParticles(TRACKING_PARTICLE_READBACK_LIMIT)");
    expect(appSource).toContain("pickParticle(ray, particles, count, PICK_CONE_RADIUS)");
    expect(appSource).toContain("rayPointAtCameraDepth(ndc, cameraMath, brush.depth)");
    expect(appSource).toContain("liveRendererRef.current.setPointerInteraction(null)");
    expect(realtimeSource).toContain("writePointerUniforms(f32, u32, pointerInteraction);");
    expect(realtimeSource).toContain("const SIM_UNIFORM_BYTES = WORLD_FORCE_UNIFORM_BYTES;");
  });
});
