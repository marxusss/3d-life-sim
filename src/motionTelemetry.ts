import type { MotionFeaturesFrame, MotionGroupFeatures } from "./motionAudio";

// Low-rate bounded telemetry for the motion-audio engine: turns one capped GPU particle
// readback into per-group motion features. Pure and allocation-light; the caller owns cadence.
import { PARTICLE_STRIDE } from "./particleInspection";

// Normalization references: a mean speed of MOTION_SPEED_REFERENCE world units per second maps
// to meanSpeed 1, and a group speed spread of MOTION_DISPERSION_REFERENCE maps to dispersion 1.
export const MOTION_SPEED_REFERENCE = 0.35;
export const MOTION_DISPERSION_REFERENCE = 0.6;

export type MotionTelemetryPrevious = Record<number, number>;

export function computeMotionFeatures(
  particles: Float32Array,
  count: number,
  groupCount: number,
  previous?: MotionTelemetryPrevious
): MotionFeaturesFrame {
  const sumSpeed = new Float64Array(groupCount);
  const sumSpeedSq = new Float64Array(groupCount);
  const counts = new Int32Array(groupCount);
  for (let i = 0; i < count; i += 1) {
    const b = i * PARTICLE_STRIDE;
    const group = Math.floor(particles[b + 3]);
    if (group < 0 || group >= groupCount) continue;
    const vx = particles[b + 4];
    const vy = particles[b + 5];
    const vz = particles[b + 6];
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
    // A single corrupt row must not NaN the whole group's features for the audio engine.
    if (!Number.isFinite(speed)) continue;
    sumSpeed[group] += speed;
    sumSpeedSq[group] += speed * speed;
    counts[group] += 1;
  }
  const groups: MotionGroupFeatures[] = [];
  let activitySum = 0;
  let activeGroups = 0;
  for (let group = 0; group < groupCount; group += 1) {
    const n = counts[group];
    const meanSpeed = n === 0 ? 0 : Math.min(1, (sumSpeed[group] / n) / MOTION_SPEED_REFERENCE);
    const variance = n === 0 ? 0 : Math.max(0, sumSpeedSq[group] / n - (sumSpeed[group] / n) ** 2);
    const dispersion = n === 0 ? 0 : Math.min(1, Math.sqrt(variance) / MOTION_DISPERSION_REFERENCE);
    const previousSpeed = previous?.[group];
    const change = previousSpeed === undefined ? 0 : Math.min(1, Math.abs(meanSpeed - previousSpeed) * 2);
    groups.push({ group, meanSpeed, dispersion, change });
    if (n > 0) {
      activitySum += meanSpeed;
      activeGroups += 1;
    }
  }
  const frame: MotionFeaturesFrame = {
    activity: activeGroups === 0 ? 0 : Math.min(1, activitySum / activeGroups),
    groups,
    paused: false
  };
  return frame;
}

export function meanSpeedByGroup(frame: MotionFeaturesFrame): Record<number, number> {
  const out: Record<number, number> = {};
  for (const item of frame.groups) out[item.group] = item.meanSpeed;
  return out;
}
