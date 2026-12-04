import { describe, expect, it } from "vitest";
import {
  createInitialParticles,
  defaultLiveGpu3dConfig,
  domainSdf,
  clampIntoShape,
  liveShaderSources,
  type LiveGpu3dConfig
} from "../realtimeGpuSim3d";

const DOMAIN_SHAPES = [0, 1, 2, 3] as const;
const SPAWN_LAYOUTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function baseConfig(domainShape: LiveGpu3dConfig["domainShape"], initialConditions: LiveGpu3dConfig["initialConditions"]): LiveGpu3dConfig {
  return {
    ...defaultLiveGpu3dConfig,
    particleCount: 2048,
    cohorts: 6,
    domainShape,
    initialConditions
  };
}

function positions(particles: Float32Array): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i + 8 <= particles.length; i += 8) {
    out.push([particles[i], particles[i + 1], particles[i + 2]]);
  }
  return out;
}

describe("domain shape containment", () => {
  it("clamps arbitrary outside points into every shape", () => {
    const probes: Array<[number, number, number]> = [
      [2, 2, 2],
      [-2, -2, -2],
      [0, 1.8, 0],
      [0, -1.8, 0],
      [1.4, 0, 1.4],
      [0.9, 0.9, 0.9],
      [-0.8238, 0.8192, -0.8268]
    ];
    for (const shape of DOMAIN_SHAPES) {
      for (const probe of probes) {
        const clamped = clampIntoShape(probe, shape);
        expect(domainSdf(clamped, shape), `shape ${shape} clamped ${probe}`).toBeLessThanOrEqual(0);
      }
    }
  });

  it("keeps the clamped point inside when applied twice", () => {
    for (const shape of DOMAIN_SHAPES) {
      const once = clampIntoShape([0.8238, 0.8192, 0.8268], shape);
      const twice = clampIntoShape(once, shape);
      for (let axis = 0; axis < 3; axis += 1) {
        expect(twice[axis]).toBeCloseTo(once[axis], 10);
      }
    }
  });

  it("keeps initial spawn positions inside the active domain for every shape/layout", () => {
    for (const shape of DOMAIN_SHAPES) {
      for (const layout of SPAWN_LAYOUTS) {
        const particles = createInitialParticles(baseConfig(shape, layout));
        const points = positions(particles);
        expect(points.length).toBe(2048);
        for (let i = 0; i < points.length; i += 1) {
          const distance = domainSdf(points[i], shape);
          if (distance > 0) {
            throw new Error(`shape ${shape} layout ${layout} particle ${i} outside by ${distance}`);
          }
        }
      }
    }
  });

  it("clamps the pointer spawn burst into the active domain shape", () => {
    const update = liveShaderSources.particleUpdate;
    expect(update).toContain("let burst_pos = clamp_into_shape(");
    expect(update).not.toContain("vec3f(-0.999)");
  });

  it("keeps chunked spawn positions inside the active domain", () => {
    for (const shape of DOMAIN_SHAPES) {
      for (const layout of SPAWN_LAYOUTS) {
        const particles = createInitialParticles(baseConfig(shape, layout), 1024, 1024);
        const points = positions(particles);
        expect(points.length).toBe(1024);
        for (let i = 0; i < points.length; i += 1) {
          expect(domainSdf(points[i], shape)).toBeLessThanOrEqual(0);
        }
      }
    }
  });
});
