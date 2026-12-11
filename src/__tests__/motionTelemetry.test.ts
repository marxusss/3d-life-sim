import { describe, expect, it } from "vitest";
import { MOTION_DISPERSION_REFERENCE, MOTION_SPEED_REFERENCE, computeMotionFeatures, meanSpeedByGroup } from "../motionTelemetry";
import { PARTICLE_STRIDE } from "../particleInspection";

const row = (x: number, y: number, z: number, cohort: number, vx: number, vy: number, vz: number) => [x, y, z, cohort, vx, vy, vz, 0];

describe("motion telemetry", () => {
  it("maps group speeds and spread onto bounded 0..1 features", () => {
    const particles = new Float32Array([
      ...row(0, 0, 0, 0, MOTION_SPEED_REFERENCE, 0, 0),
      ...row(0, 0, 0, 0, MOTION_SPEED_REFERENCE, 0, 0),
      ...row(1, 0, 0, 1, 0, 0, 0)
    ]);
    const frame = computeMotionFeatures(particles, 3, 2);
    expect(frame.groups[0].meanSpeed).toBeCloseTo(1, 6);
    expect(frame.groups[0].dispersion).toBeCloseTo(0, 6);
    expect(frame.groups[1].meanSpeed).toBeCloseTo(0, 6);
    // Activity averages only populated groups.
    expect(frame.activity).toBeCloseTo(0.5, 6);
  });

  it("reports quick change against the previous frame and stays bounded", () => {
    const fast = new Float32Array([
      ...row(0, 0, 0, 0, MOTION_SPEED_REFERENCE, 0, 0),
      ...row(0, 0, 0, 0, MOTION_SPEED_REFERENCE * 4, 0, 0)
    ]);
    const calm = new Float32Array([
      ...row(0, 0, 0, 0, 0, 0, 0),
      ...row(0, 0, 0, 0, 0, 0, 0)
    ]);
    const first = computeMotionFeatures(fast, 2, 1);
    expect(first.groups[0].change).toBe(0);
    const second = computeMotionFeatures(calm, 2, 1, meanSpeedByGroup(first));
    expect(second.groups[0].meanSpeed).toBe(0);
    expect(second.groups[0].change).toBeCloseTo(1, 6);
    expect(second.groups[0].change).toBeLessThanOrEqual(1);
  });

  it("ignores dead particles and unknown cohorts", () => {
    const particles = new Float32Array([
      ...row(0, 0, 0, -1, 1, 1, 1),
      ...row(0, 0, 0, 5, 1, 1, 1),
      ...row(0, 0, 0, 0, MOTION_SPEED_REFERENCE, 0, 0)
    ]);
    const frame = computeMotionFeatures(particles, 3, 2);
    expect(frame.groups[0].meanSpeed).toBeCloseTo(1, 6);
    expect(frame.groups[1].meanSpeed).toBe(0);
    // Activity averages only populated groups; the dead and unknown-cohort rows add nothing.
    expect(frame.activity).toBeCloseTo(1, 6);
  });

  it("uses the shared particle stride layout and scales spread by the dispersion reference", () => {
    const particles = new Float32Array(2 * PARTICLE_STRIDE);
    particles[0 * PARTICLE_STRIDE + 3] = 0;
    particles[1 * PARTICLE_STRIDE + 3] = 0;
    particles[1 * PARTICLE_STRIDE + 4] = MOTION_DISPERSION_REFERENCE;
    const frame = computeMotionFeatures(particles, 2, 1);
    // speeds {0, REF}: std = REF/2, so dispersion = 0.5 * REF / REF.
    expect(frame.groups[0].dispersion).toBeCloseTo(0.5, 6);
  });
  it("skips rows with non-finite velocity so one corrupt particle cannot NaN a group", () => {
    const particles = new Float32Array([
      ...row(0, 0, 0, 0, MOTION_SPEED_REFERENCE, 0, 0),
      ...row(0, 0, 0, 0, Number.NaN, 0, 0),
      ...row(0, 0, 0, 0, 0, 0, 0)
    ]);
    const frame = computeMotionFeatures(particles, 3, 1);
    // The corrupt row is excluded; the mean covers only the two finite rows.
    expect(frame.groups[0].meanSpeed).toBeCloseTo(0.5, 6);
    expect(Number.isFinite(frame.groups[0].dispersion)).toBe(true);
    expect(Number.isFinite(frame.activity)).toBe(true);
  });

  it("stays finite and calm on zero motion and on an empty world", () => {
    const still = new Float32Array([
      ...row(0, 0, 0, 0, 0, 0, 0),
      ...row(1, 0, 0, 0, 0, 0, 0),
      ...row(2, 0, 0, 0, 0, 0, 0)
    ]);
    const frame = computeMotionFeatures(still, 3, 3);
    expect(frame.activity).toBe(0);
    for (const group of frame.groups) {
      expect(Number.isNaN(group.meanSpeed)).toBe(false);
      expect(Number.isNaN(group.dispersion)).toBe(false);
      expect(group.meanSpeed).toBe(0);
    }
    const empty = computeMotionFeatures(new Float32Array(0), 0, 2);
    // Empty groups are reported as zero-count entries, not dropped.
    expect(empty.groups).toHaveLength(2);
    for (const group of empty.groups) expect(group.meanSpeed).toBe(0);
    expect(empty.activity).toBe(0);
    expect(Number.isNaN(empty.activity)).toBe(false);
  });

});
