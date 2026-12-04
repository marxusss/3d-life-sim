import type { RenderControls } from "./renderControls";

export const PARTICLE_STRIDE = 8;

export function inspectionRenderControls(beauty: RenderControls, enabled: boolean, cohort: number | null = null, isolation: "dim" | "hide" = "dim", particleId: number | null = null): RenderControls {
  if (!enabled) return beauty;
  return {
    ...beauty,
    renderLayer: "particles",
    particleColorMode: "cohort",
    inspectionCohort: cohort ?? undefined,
    inspectionIsolation: isolation,
    inspectionParticleId: particleId ?? undefined,
    particleTint: "#ffffff",
    particleBlendMode: "opaque",
    particleSizePx: Math.max(beauty.particleSizePx, 4),
    particleMinPx: 3,
    particleMaxPx: Math.max(beauty.particleMaxPx, 12),
    particleOpacity: 1,
    particleBrightness: 1,
    particleDensityCutoff: 0,
    particleDensityNormalize: 0,
    particleSupportFlow: 0,
    particleSupportMask: 0,
    particleHazeCull: 0,
    particleDespeckle: 0,
    particleSpeedCutoff: 0,
    particleSlowCutoff: 0,
    particleVelocityStretch: false,
    variationMaster: 0,
    dofEnabled: false,
    dofDebug: false,
    bloomStrength: 0,
    chromaticAberration: 0,
    vignetteStrength: 0,
    streakStrength: 0,
    flareHeight: 0,
    ribbonFraction: 0,
    colorSaturation: 1,
    colorContrast: 1
  };
}

export function cohortAt(particles: Float32Array, index: number): number | null {
  if (!Number.isInteger(index) || index < 0 || (index + 1) * PARTICLE_STRIDE > particles.length) return null;
  const cohort = particles[index * PARTICLE_STRIDE + 3];
  return Number.isFinite(cohort) && cohort >= 0 ? Math.floor(cohort) : null;
}
