import { describe, expect, it } from "vitest";
import { defaultLiveGpu3dConfig } from "../realtimeGpuSim3d";
import {
  MAX_DEPOSIT_TAP_RADIUS,
  maxGpuTrailRadius,
  maxSupportedTrailRadius,
  normalizeTrailKernel,
  sigmaForTrailRadius
} from "../trailRadius";

const base = { ...defaultLiveGpu3dConfig, width: 96, height: 96, depth: 96, particleCount: 262144 };

describe("trail field radius", () => {
  it("keeps a typed radius above the old particle-budget cap", () => {
    const normalized = normalizeTrailKernel({ ...base, depositRadius: 1 });

    expect(normalized.depositRadius).toBe(1);
    expect(normalized.depositTapRadius).toBe(1);
    expect(normalized.sigma).toBeCloseTo(sigmaForTrailRadius(maxSupportedTrailRadius(base)), 12);
    expect(maxSupportedTrailRadius(base)).toBeGreaterThan(0.031);
  });

  it("removes the old artificial 0.28 world-space cap at small volumes", () => {
    expect(maxSupportedTrailRadius({ width: 32, particleCount: 8192 })).toBeCloseTo(0.40625, 12);
    expect(maxGpuTrailRadius(96)).toBeCloseTo((MAX_DEPOSIT_TAP_RADIUS + 0.5) * (2 / 96), 12);
    expect(maxGpuTrailRadius(96)).toBeGreaterThan(0.031);
  });

  it("keeps the physical lower bound but does not clamp the requested upper value", () => {
    expect(normalizeTrailKernel({ ...base, depositRadius: -4 }).depositRadius).toBe(0.0015);
    expect(normalizeTrailKernel({ ...base, depositRadius: 12345 }).depositRadius).toBe(12345);
  });
});
