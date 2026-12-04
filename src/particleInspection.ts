import type { RenderControls } from "./renderControls";

export const PARTICLE_STRIDE = 8;

export function inspectionRenderControls(beauty: RenderControls, enabled: boolean): RenderControls {
  if (!enabled) return beauty;
  return {
    ...beauty,
    renderLayer: "particles",
    particleColorMode: "cohort",
    particleTint: "#ffffff",
    particleBlendMode: "opaque",
    particleSizePx: Math.max(beauty.particleSizePx, 4),
    particleMinPx: 3,
    particleMaxPx: Math.max(beauty.particleMaxPx, 12),
    particleOpacity: 1,
    particleBrightness: 1,
    particleDensityCutoff: 0,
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
