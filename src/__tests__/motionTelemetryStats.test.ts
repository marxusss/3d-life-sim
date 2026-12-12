import { describe, expect, it } from "vitest";
import { MOTION_DISPERSION_REFERENCE, MOTION_SPEED_REFERENCE, computeMotionFeatures, meanSpeedByGroup } from "../motionTelemetry";
import { PARTICLE_STRIDE } from "../particleInspection";

// Stride-8 production row layout: xyz position, cohort, xyz velocity, hue.
const row = (cohort: number, vx: number, vy = 0, vz = 0) => [0, 0, 0, cohort, vx, vy, vz, 0];

describe("motion telemetry stats", () => {
  it("reports a single-row group as motion without spread regardless of speed magnitude", () => {
    const particles = new Float32Array([
      ...row(0, MOTION_SPEED_REFERENCE * 4, 0, 0),
      ...row(1, 0, 0, 0)
    ]);
    const frame = computeMotionFeatures(particles, 2, 2);
    // One sample: mean clamps to 1, but variance must stay exactly 0 (no spread from a lone row).
    expect(frame.groups[0].meanSpeed).toBeCloseTo(1, 6);
    expect(frame.groups[0].dispersion).toBe(0);
    expect(frame.groups[0].change).toBe(0);
    expect(frame.groups[1].meanSpeed).toBe(0);
    expect(frame.groups[1].dispersion).toBe(0);
    // Activity averages only populated groups.
    expect(frame.activity).toBeCloseTo(0.5, 6);
  });

  it("measures spread from unclamped speeds even when meanSpeed saturates at 1", () => {
    // speeds {REF, 3*REF}: mean = 2*REF (meanSpeed clamps to 1), but the variance must come
    // from the unclamped speeds: var = 5*REF^2 - (2*REF)^2 = REF^2, so std = REF.
    const particles = new Float32Array([
      ...row(0, MOTION_SPEED_REFERENCE, 0, 0),
      ...row(0, MOTION_SPEED_REFERENCE * 3, 0, 0)
    ]);
    const frame = computeMotionFeatures(particles, 2, 1);
    expect(frame.groups[0].meanSpeed).toBe(1);
    expect(frame.groups[0].dispersion).toBeCloseTo(MOTION_SPEED_REFERENCE / MOTION_DISPERSION_REFERENCE, 6);
  });

  it("excludes dead particles from the stats of the group they would otherwise join", () => {
    // A dead row (cohort -1) with a huge speed shares group 0's fate if exclusion is ever
    // implemented as clamping instead of skipping: it would drag the mean and fake spread.
    const particles = new Float32Array([
      ...row(-1, 100, 100, 100),
      ...row(0, MOTION_SPEED_REFERENCE, 0, 0)
    ]);
    const frame = computeMotionFeatures(particles, 2, 2);
    expect(frame.groups[0].meanSpeed).toBeCloseTo(1, 6);
    expect(frame.groups[0].dispersion).toBe(0);
    // Only group 0 is populated, so activity averages that single group alone.
    expect(frame.activity).toBeCloseTo(1, 6);
  });

  it("treats an all-dead frame as fully idle", () => {
    const particles = new Float32Array([
      ...row(-1, 5, 0, 0),
      ...row(-2, 0, 7, 0),
      ...row(9, 0, 0, 9)
    ]);
    const frame = computeMotionFeatures(particles, 3, 2);
    for (const group of frame.groups) {
      expect(group.meanSpeed).toBe(0);
      expect(group.dispersion).toBe(0);
      expect(group.change).toBe(0);
    }
    expect(frame.activity).toBe(0);
    // meanSpeedByGroup still records every known group, zeros included.
    expect(meanSpeedByGroup(frame)).toEqual({ 0: 0, 1: 0 });
  });
});
