import { describe, it, expect } from "vitest";
import {
  springStep,
  pickParticle,
  growCluster,
  nearestParticleIndex,
  epsForParticleCount,
  SwimmerTracker,
  PARTICLE_STRIDE,
  type Spring,
  type Ray,
  type GrowParams,
  type Cluster
} from "../cameraTracking";

function buildParticles(points: Array<[number, number, number]>): Float32Array {
  const buf = new Float32Array(points.length * PARTICLE_STRIDE);
  points.forEach((p, i) => {
    buf[i * PARTICLE_STRIDE + 0] = p[0];
    buf[i * PARTICLE_STRIDE + 1] = p[1];
    buf[i * PARTICLE_STRIDE + 2] = p[2];
  });
  return buf;
}

function buildFull(rows: Array<[number, number, number, number, number, number]>): Float32Array {
  const buf = new Float32Array(rows.length * PARTICLE_STRIDE);
  rows.forEach((r, i) => {
    const b = i * PARTICLE_STRIDE;
    buf[b] = r[0]; buf[b + 1] = r[1]; buf[b + 2] = r[2];
    buf[b + 4] = r[3]; buf[b + 5] = r[4]; buf[b + 6] = r[5];
  });
  return buf;
}

function blob(cx: number, cy: number, cz: number, n: number, vel: [number, number, number]) {
  const rows: Array<[number, number, number, number, number, number]> = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    rows.push([cx + 0.01 * Math.cos(a), cy + 0.01 * Math.sin(a), cz, vel[0], vel[1], vel[2]]);
  }
  return rows;
}

function settle(target: number, speed: number, damping: number, steps: number): Spring {
  const s: Spring = { value: 0, velocity: 0 };
  for (let i = 0; i < steps; i++) springStep(s, target, 1 / speed, damping, 1 / 60);
  return s;
}

function stepsTo90(target: number, speed: number, damping: number): number {
  const s: Spring = { value: 0, velocity: 0 };
  for (let i = 1; i <= 1000; i++) {
    springStep(s, target, 1 / speed, damping, 1 / 60);
    if (s.value >= 0.9 * target) return i;
  }
  return Infinity;
}

describe("springStep", () => {
  it("converges to the target", () => {
    const s = settle(5, 4, 1, 600);
    expect(Math.abs(s.value - 5)).toBeLessThan(0.01);
    expect(Math.abs(s.velocity)).toBeLessThan(0.01);
  });

  it("does not meaningfully overshoot at critical/over damping", () => {
    const s: Spring = { value: 0, velocity: 0 };
    let maxValue = 0;
    for (let i = 0; i < 600; i++) {
      springStep(s, 1, 1 / 4, 1, 1 / 60);
      maxValue = Math.max(maxValue, s.value);
    }
    expect(maxValue).toBeLessThanOrEqual(1.01);
  });

  it("higher speed converges in fewer steps", () => {
    expect(stepsTo90(5, 8, 1)).toBeLessThan(stepsTo90(5, 2, 1));
  });
});

describe("pickParticle", () => {
  const ray: Ray = { origin: [0, 0, -5], direction: [0, 0, 1] };

  it("picks the frontmost particle near the ray", () => {
    const particles = buildParticles([
      [0, 0, 2],
      [0, 0, -1],
      [3, 3, 0]
    ]);
    expect(pickParticle(ray, particles, 3, 0.1)).toBe(1);
  });

  it("returns -1 when nothing is within the cone", () => {
    const particles = buildParticles([[3, 3, 0], [-3, 2, 1]]);
    expect(pickParticle(ray, particles, 2, 0.1)).toBe(-1);
  });

  it("ignores particles behind the ray origin", () => {
    const particles = buildParticles([[0, 0, -9]]);
    expect(pickParticle(ray, particles, 1, 0.1)).toBe(-1);
  });
});

describe("growCluster", () => {
  const params = { eps: 0.05, maxMembers: 1000, maxRadius: 0.5, cohesion: 0 };

  it("captures only the seeded blob, not a far blob", () => {
    const rows = [...blob(-0.5, 0, 0, 60, [1, 0, 0]), ...blob(0.5, 0, 0, 60, [0, 0, 0])];
    const particles = buildFull(rows);
    const cluster = growCluster(particles, rows.length, 0, params);
    expect(cluster.members.length).toBe(60);
    expect(cluster.centroid[0]).toBeCloseTo(-0.5, 2);
    expect(cluster.velocity[0]).toBeCloseTo(1, 2);
  });

  it("semantic delta: merging blobs within eps grows membership", () => {
    const apart = buildFull([...blob(-0.2, 0, 0, 50, [0, 0, 0]), ...blob(0.2, 0, 0, 50, [0, 0, 0])]);
    const near = buildFull([...blob(-0.02, 0, 0, 50, [0, 0, 0]), ...blob(0.02, 0, 0, 50, [0, 0, 0])]);
    const a = growCluster(apart, 100, 0, params).members.length;
    const b = growCluster(near, 100, 0, params).members.length;
    expect(a).toBe(50);
    expect(b).toBe(100);
  });

  it("tracks a moved blob's centroid", () => {
    const moved = buildFull(blob(0.3, 0.4, -0.1, 40, [0, 0, 0]));
    const cluster = growCluster(moved, 40, 0, params);
    expect(cluster.centroid[0]).toBeCloseTo(0.3, 2);
    expect(cluster.centroid[1]).toBeCloseTo(0.4, 2);
  });

  it("cohesion gate: high cohesion does NOT merge adjacent blobs moving opposite ways", () => {
    const rows = [...blob(-0.02, 0, 0, 50, [1, 0, 0]), ...blob(0.02, 0, 0, 50, [-1, 0, 0])];
    const particles = buildFull(rows);
    const loose = growCluster(particles, 100, 0, { ...params, cohesion: 0 });
    const tight = growCluster(particles, 100, 0, { ...params, cohesion: 0.9 });
    expect(loose.members.length).toBe(100);
    expect(tight.members.length).toBe(50);
  });

  it("cohesion gate is skipped for near-stationary particles", () => {
    const rows = [...blob(-0.02, 0, 0, 50, [0, 0, 0]), ...blob(0.02, 0, 0, 50, [0, 0, 0])];
    const cluster = growCluster(buildFull(rows), 100, 0, { ...params, cohesion: 1 });
    expect(cluster.members.length).toBe(100);
  });
});

describe("epsForParticleCount", () => {
  // Regression: at the app's default 8192 particles, eps MUST exceed the mean particle
  // spacing or no cluster forms and locking silently fails (the real-world bug).
  it("exceeds mean particle spacing at low/default densities", () => {
    for (const n of [4096, 8192, 16384]) {
      const spacing = Math.cbrt(8 / n);
      expect(epsForParticleCount(n)).toBeGreaterThan(spacing);
    }
  });

  it("shrinks as density rises and stays in a sane band", () => {
    expect(epsForParticleCount(8192)).toBeGreaterThan(epsForParticleCount(262144));
    expect(epsForParticleCount(1_000_000)).toBeGreaterThanOrEqual(0.05);
    expect(epsForParticleCount(500)).toBeLessThanOrEqual(0.22);
  });

  it("forms a connected cluster from a uniform 8192-particle cloud (the failure case)", () => {
    // 8192 points on a jittered grid in [-1,1]^3, all moving together.
    const side = 20; // 20^3 = 8000 ≈ 8192
    const rows: Array<[number, number, number, number, number, number]> = [];
    for (let x = 0; x < side; x++)
      for (let y = 0; y < side; y++)
        for (let z = 0; z < side; z++) {
          rows.push([
            -1 + (2 * x) / side, -1 + (2 * y) / side, -1 + (2 * z) / side,
            1, 0, 0
          ]);
        }
    const particles = buildFull(rows);
    const eps = epsForParticleCount(rows.length);
    // Old hard-coded eps=0.06 < spacing(0.1) → singleton clusters → lock fails.
    expect(growCluster(particles, rows.length, 0, { eps: 0.06, maxMembers: 5000, maxRadius: 2, cohesion: 0 }).members.length).toBeLessThan(15);
    // Adaptive eps connects the cloud → a real cluster forms.
    expect(growCluster(particles, rows.length, 0, { eps, maxMembers: 5000, maxRadius: 2, cohesion: 0 }).members.length).toBeGreaterThan(100);
  });
});

describe("nearestParticleIndex", () => {
  it("finds the closest particle to a point", () => {
    const particles = buildFull([[0, 0, 0, 0, 0, 0], [1, 1, 1, 0, 0, 0], [0.4, 0, 0, 0, 0, 0]]);
    expect(nearestParticleIndex(particles, 3, [0.45, 0, 0])).toBe(2);
  });
});

const PARAMS = { eps: 0.05, maxMembers: 1000, maxRadius: 0.5, minMembers: 30, reacquireRadius: 0.3, reacquireTimeoutMs: 1000, cohesion: 0 };

describe("SwimmerTracker", () => {
  it("locks onto a seed blob and reports state", () => {
    const t = new SwimmerTracker(PARAMS);
    const particles = buildFull(blob(0.2, 0, 0, 50, [0.5, 0, 0]));
    expect(t.lockFromSeed(particles, 50, 0)).toBe(true);
    expect(t.state.active).toBe(true);
    expect(t.state.members).toBe(50);
    expect(t.state.centroid[0]).toBeCloseTo(0.2, 2);
  });

  it("re-seeds toward the moved blob on recluster", () => {
    const t = new SwimmerTracker(PARAMS);
    t.lockFromSeed(buildFull(blob(0, 0, 0, 50, [1, 0, 0])), 50, 0);
    t.recluster(buildFull(blob(0.3, 0, 0, 50, [1, 0, 0])), 50, 100);
    expect(t.state.centroid[0]).toBeCloseTo(0.3, 2);
    expect(t.state.active).toBe(true);
  });

  it("re-acquires a reformed blob near the last centroid", () => {
    const t = new SwimmerTracker(PARAMS);
    t.lockFromSeed(buildFull(blob(0, 0, 0, 50, [0, 0, 0])), 50, 0);
    const reformed = buildFull([...blob(0, 0, 0, 5, [0, 0, 0]), ...blob(0.1, 0, 0, 50, [0, 0, 0])]);
    t.recluster(reformed, 55, 100);
    expect(t.state.active).toBe(true);
    expect(t.state.members).toBe(50);
  });

  it("auto-releases after the timeout when nothing qualifies nearby", () => {
    const t = new SwimmerTracker(PARAMS);
    t.lockFromSeed(buildFull(blob(0, 0, 0, 50, [0, 0, 0])), 50, 0);
    const sparse = buildFull(blob(0, 0, 0, 5, [0, 0, 0]));
    t.recluster(sparse, 5, 100);
    expect(t.state.active).toBe(true);
    t.recluster(sparse, 5, 100 + PARAMS.reacquireTimeoutMs + 1);
    expect(t.state.active).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Numeric-grid parity: the original string-keyed growCluster grid, kept here as
// a reference ONLY so seeded equivalence tests can prove the optimized
// (numeric-key) growCluster returns identical results for any input.
// ---------------------------------------------------------------------------
function growClusterStringGrid(
  particles: Float32Array,
  count: number,
  seedIndex: number,
  params: GrowParams
): Cluster {
  if (seedIndex < 0 || seedIndex >= count || particles[seedIndex * PARTICLE_STRIDE + 3] < 0) return { members: [], centroid: [0, 0, 0], velocity: [0, 0, 0], boundingRadius: 0 };
  const { eps, maxMembers, maxRadius, cohesion } = params;
  const minCohesionSpeed = 1e-4; // MIN_COHESION_SPEED
  const cosThreshold = 2 * cohesion - 1;
  const svb = seedIndex * PARTICLE_STRIDE;
  const seedVx = particles[svb + 4], seedVy = particles[svb + 5], seedVz = particles[svb + 6];
  const seedSpeed = Math.sqrt(seedVx * seedVx + seedVy * seedVy + seedVz * seedVz);

  const grid = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    const b = i * PARTICLE_STRIDE;
    if (particles[b + 3] < 0) continue;
    const key = `${Math.floor(particles[b] / eps)},${Math.floor(particles[b + 1] / eps)},${Math.floor(particles[b + 2] / eps)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(i);
    else grid.set(key, [i]);
  }

  const eps2 = eps * eps;
  const maxR2 = maxRadius * maxRadius;
  const sb = seedIndex * PARTICLE_STRIDE;
  const seed: [number, number, number] = [particles[sb], particles[sb + 1], particles[sb + 2]];
  const visited = new Set<number>([seedIndex]);
  const members: number[] = [];
  const queue: number[] = [seedIndex];

  while (queue.length > 0 && members.length < maxMembers) {
    const idx = queue.shift() as number;
    const b = idx * PARTICLE_STRIDE;
    const x = particles[b], y = particles[b + 1], z = particles[b + 2];
    const drx = x - seed[0], dry = y - seed[1], drz = z - seed[2];
    if (drx * drx + dry * dry + drz * drz > maxR2) continue;
    members.push(idx);
    const cx = Math.floor(x / eps), cy = Math.floor(y / eps), cz = Math.floor(z / eps);
    for (let gx = -1; gx <= 1; gx++)
      for (let gy = -1; gy <= 1; gy++)
        for (let gz = -1; gz <= 1; gz++) {
          const bucket = grid.get(`${cx + gx},${cy + gy},${cz + gz}`);
          if (!bucket) continue;
          for (const j of bucket) {
            if (visited.has(j)) continue;
            const jb = j * PARTICLE_STRIDE;
            const ddx = particles[jb] - x, ddy = particles[jb + 1] - y, ddz = particles[jb + 2] - z;
            if (ddx * ddx + ddy * ddy + ddz * ddz > eps2) continue;
            if (cosThreshold > -1 && seedSpeed > minCohesionSpeed) {
              const jvx = particles[jb + 4], jvy = particles[jb + 5], jvz = particles[jb + 6];
              const jSpeed = Math.sqrt(jvx * jvx + jvy * jvy + jvz * jvz);
              if (jSpeed > minCohesionSpeed) {
                const cos = (jvx * seedVx + jvy * seedVy + jvz * seedVz) / (jSpeed * seedSpeed);
                if (cos < cosThreshold) continue;
              }
            }
            visited.add(j);
            queue.push(j);
          }
        }
  }

  let sx = 0, sy = 0, sz = 0, svx = 0, svy = 0, svz = 0;
  for (const idx of members) {
    const b = idx * PARTICLE_STRIDE;
    sx += particles[b]; sy += particles[b + 1]; sz += particles[b + 2];
    svx += particles[b + 4]; svy += particles[b + 5]; svz += particles[b + 6];
  }
  const n = Math.max(1, members.length);
  const centroid: [number, number, number] = [sx / n, sy / n, sz / n];
  let boundingRadius = 0;
  for (const idx of members) {
    const b = idx * PARTICLE_STRIDE;
    const ex = particles[b] - centroid[0], ey = particles[b + 1] - centroid[1], ez = particles[b + 2] - centroid[2];
    boundingRadius = Math.max(boundingRadius, Math.sqrt(ex * ex + ey * ey + ez * ez));
  }
  return { members, centroid, velocity: [svx / n, svy / n, svz / n], boundingRadius };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCloud(n: number, rng: () => number, spread: number, velScale: number): Float32Array {
  const buf = new Float32Array(n * PARTICLE_STRIDE);
  for (let i = 0; i < n; i++) {
    const b = i * PARTICLE_STRIDE;
    buf[b] = (rng() * 2 - 1) * spread;
    buf[b + 1] = (rng() * 2 - 1) * spread;
    buf[b + 2] = (rng() * 2 - 1) * spread;
    buf[b + 3] = 0; // alive cohort
    buf[b + 4] = (rng() * 2 - 1) * velScale;
    buf[b + 5] = (rng() * 2 - 1) * velScale;
    buf[b + 6] = (rng() * 2 - 1) * velScale;
  }
  return buf;
}

function expectIdentical(particles: Float32Array, count: number, seedIndex: number, params: GrowParams): void {
  expect(growCluster(particles, count, seedIndex, params)).toEqual(growClusterStringGrid(particles, count, seedIndex, params));
}

describe("growCluster numeric grid parity", () => {
  it("matches the string grid on seeded random clouds (no cohesion)", () => {
    for (const seed of [1, 42, 1337]) {
      const rng = mulberry32(seed);
      const particles = makeCloud(1500, rng, 6, 0);
      for (const seedIndex of [0, 7, 300, 1499]) {
        expectIdentical(particles, 1500, seedIndex, { eps: 0.75, maxMembers: 100000, maxRadius: 5, cohesion: 0 });
      }
    }
  });

  it("matches with velocity-cohesion gating active", () => {
    const rng = mulberry32(99);
    const particles = makeCloud(1200, rng, 5, 2);
    expectIdentical(particles, 1200, 0, { eps: 1, maxMembers: 100000, maxRadius: 4, cohesion: 0.8 });
    expectIdentical(particles, 1200, 500, { eps: 1, maxMembers: 100000, maxRadius: 4, cohesion: 0.55 });
  });

  it("matches with particles exactly on cell boundaries (floor edge cases)", () => {
    const eps = 1;
    const rows: Array<[number, number, number]> = [];
    // exact multiples of eps (floor flips at the boundary), plus straddling pairs
    for (const k of [-3, -2, -1, 0, 1, 2, 3]) {
      rows.push([k * eps, k * eps, 0]);
      rows.push([k * eps + 1e-7, k * eps - 1e-7, eps / 2]);
      rows.push([k * eps - 1e-7, k * eps + eps - 1e-7, -eps / 2]);
    }
    rows.push([-eps, 0, eps], [0, -eps, 0], [eps, eps, -eps]);
    const buf = new Float32Array(rows.length * PARTICLE_STRIDE);
    rows.forEach((p, i) => {
      buf[i * PARTICLE_STRIDE] = p[0];
      buf[i * PARTICLE_STRIDE + 1] = p[1];
      buf[i * PARTICLE_STRIDE + 2] = p[2];
      buf[i * PARTICLE_STRIDE + 3] = 0;
    });
    for (let i = 0; i < rows.length; i++) {
      expectIdentical(buf, rows.length, i, { eps, maxMembers: 100000, maxRadius: 10, cohesion: 0 });
    }
  });

  it("matches with dead (cohort < 0) particles interleaved", () => {
    const rng = mulberry32(7);
    const particles = makeCloud(600, rng, 4, 0);
    for (let i = 0; i < 600; i += 3) particles[i * PARTICLE_STRIDE + 3] = -1;
    expectIdentical(particles, 600, 1, { eps: 0.9, maxMembers: 100000, maxRadius: 6, cohesion: 0 });
  });

  it("matches under maxMembers truncation (order-sensitive)", () => {
    const rng = mulberry32(2024);
    const particles = makeCloud(2000, rng, 8, 0.5);
    expectIdentical(particles, 2000, 0, { eps: 0.6, maxMembers: 50, maxRadius: 20, cohesion: 0.3 });
  });

  it("matches when cell coordinates exceed the packed-key range (string fallback)", () => {
    // Cell coords far beyond MAX_GRID_CELL must use the string-key fallback grid.
    const buf = new Float32Array((20 + 20 + 5) * PARTICLE_STRIDE);
    let i = 0;
    for (const [cx, cy, cz] of [[200000, -300000, 500000], [-150000, 120000, -250000]] as const) {
      for (let k = 0; k < 20; k++) {
        const b = i * PARTICLE_STRIDE;
        buf[b] = cx + k * 0.1; buf[b + 1] = cy + k * 0.1; buf[b + 2] = cz;
        buf[b + 3] = 0;
        i++;
      }
    }
    // one in-range cluster, spatially separate from both far clusters
    for (let k = 0; k < 5; k++) {
      const b = i * PARTICLE_STRIDE;
      buf[b] = k * 0.1; buf[b + 1] = 0; buf[b + 2] = 0;
      buf[b + 3] = 0;
      i++;
    }
    expectIdentical(buf, i, 0, { eps: 0.5, maxMembers: 100000, maxRadius: 100, cohesion: 0 });
    // and the far cluster actually clusters (fallback path is exercised, not just empty)
    expect(growCluster(buf, i, 0, { eps: 0.5, maxMembers: 100000, maxRadius: 100, cohesion: 0 }).members.length).toBe(20);
  });

  it("matches with NaN coordinates (SameValueZero NaN map keys)", () => {
    const buf = new Float32Array(6 * PARTICLE_STRIDE);
    const pts: Array<[number, number, number]> = [
      [0, 0, 0], [0.1, 0, 0], [Number.NaN, 1, 1], [Number.NaN, Number.NaN, Number.NaN], [2, 2, 2], [0.2, 0.1, 0]
    ];
    pts.forEach((p, i) => {
      buf[i * PARTICLE_STRIDE] = p[0];
      buf[i * PARTICLE_STRIDE + 1] = p[1];
      buf[i * PARTICLE_STRIDE + 2] = p[2];
      buf[i * PARTICLE_STRIDE + 3] = 0;
    });
    for (let i = 0; i < pts.length; i++) {
      expectIdentical(buf, pts.length, i, { eps: 0.5, maxMembers: 100, maxRadius: 10, cohesion: 0 });
    }
  });
});
