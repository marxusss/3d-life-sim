export const minLiveParticles = 128;
// Four times the original particle budget. RealtimeGpuSim3d chunks particle data to device buffer
// limits; actual frame cost still depends on render settings and runtime GPU capability.
export const maxLiveParticles = 33554432;
export const liveParticleStep = 1024;

export function clampParticleCount(value: number): number {
  if (!Number.isFinite(value)) return minLiveParticles;
  const rounded = Math.round(value / liveParticleStep) * liveParticleStep;
  return Math.max(minLiveParticles, Math.min(maxLiveParticles, rounded));
}
