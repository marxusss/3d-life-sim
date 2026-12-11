import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOF_DEPTH_K } from "../cameraMath3d";

const source = readFileSync(new URL("../realtimeGpuSim3d.ts", import.meta.url), "utf8");

// TS mirrors of the two shader DOF paths in realtimeGpuSim3d.ts.
const PARTICLE_NEAR = 0.05;

// particle_focus_defocus / project(): depth is encoded as DOF_DEPTH_K / view depth.
function particleDepthMetric(viewDepth: number): number {
  return DOF_DEPTH_K / Math.max(PARTICLE_NEAR, viewDepth);
}

// Fixed fog path (volume_fs): the ray sample's world view depth is encoded in the
// same metric before comparing against focus_distance, with the same x8 aperture scale.
function fogFocusGainFixed(viewDepth: number, focusDistance: number, aperture: number): number {
  const focusError = Math.abs(particleDepthMetric(viewDepth) - focusDistance);
  return 1 / (1 + focusError * aperture * 8);
}

// Legacy fog path (pre-fix volume_fs): a ray fraction inside the box was compared
// directly against the inverse-depth focus_distance uniform.
function fogFocusGainLegacy(rayFraction: number, focusDistance: number, aperture: number): number {
  return 1 / (1 + Math.abs(rayFraction - focusDistance) * aperture * 4);
}

describe("fog DOF focus metric", () => {
  it("volume_fs encodes fog DOF depth in the particle path's inverse-depth metric", () => {
    expect(source).toContain("let fog_depth_metric = 1.85 / max(PARTICLE_NEAR, view_depth);");
    expect(source).not.toContain("abs(normalized_depth - uniforms.focus_distance)");
  });

  it("fog sharpens exactly at the particle focal plane (camera 3.15, focus 0.54)", () => {
    const focusDistance = 0.54;
    const cameraDistance = 3.15;
    // Axis-aligned ray along +z from z = -cameraDistance; box spans t in [cameraDistance - 1, cameraDistance + 1].
    const tStart = cameraDistance - 1;
    const tEnd = cameraDistance + 1;
    // The particle focal plane sits at world view depth DOF_DEPTH_K / focusDistance.
    const focalViewDepth = DOF_DEPTH_K / focusDistance;
    // The ray starts at z = -cameraDistance along +z, so the view depth of a sample
    // (distance + camera-space z) equals its ray parameter t.
    const focalT = focalViewDepth;
    expect(focalT).toBeGreaterThan(tStart);
    expect(focalT).toBeLessThan(tEnd);
    // Fixed path: gain peaks (== 1) exactly on the particle focal plane.
    expect(fogFocusGainFixed(focalViewDepth, focusDistance, 1.0)).toBeCloseTo(1, 10);
    expect(fogFocusGainFixed(focalViewDepth, focusDistance, 1.0)).toBeGreaterThan(
      fogFocusGainFixed(focalViewDepth + 0.5, focusDistance, 1.0),
    );
  });

  it("the legacy ray-fraction comparison missed the particle focal plane", () => {
    const focusDistance = 0.54;
    const cameraDistance = 3.15;
    // Legacy sharpened fog where the ray fraction equals focusDistance ...
    const legacySharpFraction = focusDistance;
    const legacySharpT = (cameraDistance - 1) + legacySharpFraction * 2;
    const legacySharpViewDepth = legacySharpT; // z = t - cameraDistance, view depth = distance + z = t
    // ... which is NOT the particle focal plane: the particle metric there is off-focus.
    const particleErrorAtLegacySharp = Math.abs(particleDepthMetric(legacySharpViewDepth) - focusDistance);
    expect(particleErrorAtLegacySharp * 8).toBeGreaterThan(0.1);
    expect(fogFocusGainLegacy(legacySharpFraction, focusDistance, 1.0)).toBeCloseTo(1, 10);
  });
});
