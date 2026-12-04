import { describe, it, expect } from "vitest";
import {
  DOF_DEPTH_K,
  focalToFocus,
  focusToFocal,
  projectWorldToNdc,
  rayPointAtCameraDepth,
  worldToCamera,
  type CameraMath3d,
  type Vec3
} from "../cameraMath3d";

describe("DOF focal-distance conversion", () => {
  it("focus plane sits at DOF_DEPTH_K / focusDistance in world units", () => {
    // The default focusDistance 0.54 should mean a focal distance of 1.85/0.54 ≈ 3.43,
    // i.e. roughly the default camera distance — a sensible 'focus on the cloud' default.
    expect(focusToFocal(0.54)).toBeCloseTo(DOF_DEPTH_K / 0.54, 5);
    expect(focusToFocal(0.54)).toBeGreaterThan(3.3);
    expect(focusToFocal(0.54)).toBeLessThan(3.6);
  });

  it("round-trips world distance <-> stored focusDistance", () => {
    for (const d of [2, 3.15, 5, 10]) {
      expect(focusToFocal(focalToFocus(d))).toBeCloseTo(d, 5);
    }
  });

  it("is monotonic: larger focal distance -> smaller stored focusDistance (it was inverted)", () => {
    expect(focalToFocus(2)).toBeGreaterThan(focalToFocus(10));
  });
});

describe("pointer ray at camera depth", () => {
  const camera: CameraMath3d = { yaw: 0.42, pitch: -0.32, distance: 3.15, aspect: 1.6 };
  const points: Vec3[] = [
    [0, 0, 0],
    [0.55, -0.2, 0.3],
    [-0.8, 0.45, -0.6]
  ];

  it("round-trips a projected world point through the depth plane", () => {
    for (const point of points) {
      const projected = projectWorldToNdc(point, camera);
      const depth = worldToCamera(point, camera)[2];
      const hit = rayPointAtCameraDepth([projected[0], projected[1]], camera, depth);
      expect(hit[0]).toBeCloseTo(point[0], 5);
      expect(hit[1]).toBeCloseTo(point[1], 5);
      expect(hit[2]).toBeCloseTo(point[2], 5);
    }
  });

  it("matches panned cameras and changed field of view", () => {
    for (const fov of [25, 70, 120]) {
      const edited = { ...camera, fov, panX: 0.3, panY: -0.2 };
      for (const point of points) {
        const projected = projectWorldToNdc(point, edited);
        const hit = rayPointAtCameraDepth([projected[0], projected[1]], edited, worldToCamera(point, edited)[2]);
        expect(hit[0]).toBeCloseTo(point[0], 5);
        expect(hit[1]).toBeCloseTo(point[1], 5);
        expect(hit[2]).toBeCloseTo(point[2], 5);
      }
    }
  });

  it("maps screen center to the camera axis at the requested depth", () => {
    const hit = rayPointAtCameraDepth([0, 0], camera, 0);
    expect(hit[0]).toBeCloseTo(0, 5);
    expect(hit[1]).toBeCloseTo(0, 5);
    expect(hit[2]).toBeCloseTo(0, 5);
  });
});
