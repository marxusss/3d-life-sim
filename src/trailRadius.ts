// Trail deposit radius: the slider is a suggestion, typed values are the request.
//
// `depositRadius` is the radius the user asked for. The GPU deposit kernel can only reach a
// limited number of voxel cells per particle: the shader clamps its tap loop to
// MAX_DEPOSIT_TAP_RADIUS, and large particle counts lower that budget further to keep the
// deposit pass affordable. Values above that effective limit are kept on the config (so typing
// 1 stays 1) while sigma/taps use the reachable radius; the UI reports the limit separately.
import type { LiveGpu3dConfig } from "./realtimeGpuSim3d";

export const MIN_TRAIL_RADIUS = 0.0015;
export const MAX_DEPOSIT_TAP_RADIUS = 6;

// Per-particle deposit pass budget. The shader itself accepts up to MAX_DEPOSIT_TAP_RADIUS,
// but the tap cube grows cubically; larger particle counts must use fewer cells per particle.
export function maxDepositTapRadius(particleCount: number): number {
  if (particleCount >= 262144) return 1;
  if (particleCount >= 65536) return 2;
  if (particleCount >= 16384) return 3;
  return MAX_DEPOSIT_TAP_RADIUS;
}

export function maxSupportedTrailRadius(config: Pick<LiveGpu3dConfig, "width" | "particleCount">): number {
  const voxelSize = 2 / Math.max(1, config.width);
  const taps = Math.max(1, Math.min(MAX_DEPOSIT_TAP_RADIUS, maxDepositTapRadius(config.particleCount)));
  return Math.max(MIN_TRAIL_RADIUS, (taps + 0.5) * voxelSize);
}

// Largest radius the shader can represent at all, ignoring the per-particle performance budget.
export function maxGpuTrailRadius(width: number): number {
  const voxelSize = 2 / Math.max(1, width);
  return (MAX_DEPOSIT_TAP_RADIUS + 0.5) * voxelSize;
}

export function sigmaForTrailRadius(radius: number): number {
  return Math.max(0.00075, radius * 0.34);
}

export function trailTapRadius(radius: number, width: number, particleCount: number): number {
  const voxelSize = 2 / Math.max(1, width);
  return Math.max(1, Math.min(maxDepositTapRadius(particleCount), Math.ceil(radius / voxelSize)));
}

export function normalizeTrailKernel(config: LiveGpu3dConfig): LiveGpu3dConfig {
  const requested = Number.isFinite(config.depositRadius) ? config.depositRadius : MIN_TRAIL_RADIUS;
  const depositRadius = Math.max(MIN_TRAIL_RADIUS, requested);
  const reachableRadius = Math.min(depositRadius, maxSupportedTrailRadius(config));
  return {
    ...config,
    depositRadius,
    sigma: sigmaForTrailRadius(reachableRadius),
    depositTapRadius: trailTapRadius(reachableRadius, config.width, config.particleCount)
  };
}
