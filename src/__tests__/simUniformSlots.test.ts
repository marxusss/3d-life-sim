import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultLiveGpu3dConfig, encodeSimUniforms } from "../realtimeGpuSim3d";
import {
  WORLD_FORCE_UNIFORM_BYTES,
  WORLD_SOLID_COUNT_WORD,
  writeWorldForceUniforms,
  type WorldForce,
} from "../worldForces";

// Pins the sim/render uniform slot layout documented in the SimConfig WGSL comment and
// POINTER_UNIFORM_SLOTS. Sim slots 65..67 are live data (no vec3f alignment padding): the
// pointer block naturally starts at the 16-byte-aligned word 68. A future encoder/shader
// desync here would silently corrupt painting, initial population, or solid-object counts.
describe("sim uniform slot layout", () => {
  it("writes paintCohort to slot 65 and initialPopulationFraction to slot 66", () => {
    const config = { ...defaultLiveGpu3dConfig, paintCohort: 3, initialPopulationFraction: 0.5 };
    const buffer = encodeSimUniforms(config, 1 / 60, 1);
    const u32 = new Uint32Array(buffer);
    const f32 = new Float32Array(buffer);
    expect(u32[65]).toBe(3);
    expect(f32[66]).toBeCloseTo(0.5);
  });

  it("writes the solid world-object count to slot 67 via the exported worldForces path", () => {
    expect(WORLD_SOLID_COUNT_WORD).toBe(67);
    const buffer = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const f32 = new Float32Array(buffer);
    const u32 = new Uint32Array(buffer);
    const solid: WorldForce = {
      id: "solid-a",
      kind: "solid-sphere",
      center: [0, 0, 0],
      radius: 0.5,
      strength: 1,
      enabled: true,
    };
    writeWorldForceUniforms(f32, u32, [solid]);
    expect(u32[WORLD_SOLID_COUNT_WORD]).toBe(1);
  });

  it("keeps the inspection/splat fields on render slots 119..122 with slot 123 reserved", () => {
    const source = readFileSync(new URL("../realtimeGpuSim3d.ts", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const body = source.slice(
      source.indexOf("function encodeRenderUniforms"),
      source.indexOf("function renderLayerToUniform")
    );
    expect(body.length).toBeGreaterThan(0);
    expect(body).toContain("u32[119] = uniforms.inspectionCohort;");
    expect(body).toContain("u32[120] = uniforms.inspectionIsolation;");
    expect(body).toContain("u32[121] = uniforms.inspectionParticleId;");
    expect(body).toContain("u32[122] = uniforms.splatScanline;");
    expect(body).not.toContain("[123]");
    expect(source).toContain("  _reserved_123: u32,");
  });
});
