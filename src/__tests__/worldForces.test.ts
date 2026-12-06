import { describe, expect, it } from "vitest";
import { ADD_CLUSTERS, MAX_WORLD_FORCES, WORLD_FORCE_COUNT_WORD, WORLD_SOLID_COUNT_WORD, WORLD_MATERIAL_START_WORD, WORLD_FORCE_START_WORD, WORLD_FORCE_WORDS, WORLD_FORCE_UNIFORM_BYTES, WORLD_FILTER_START_WORD, hasTimedPortals, blocksWorldCohort, worldObjectSignedDistance, sanitizeWorldForces, writeWorldForceUniforms, worldForceKinds } from "../worldForces";

describe("world forces", () => {
  it("add clusters cover every world force kind exactly once", () => {
    const listed = ADD_CLUSTERS.flatMap(group => group.kinds);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual([...worldForceKinds].sort());
  });

  it("packs enabled forces in the aligned GPU uniform layout", () => {
    const forces = sanitizeWorldForces([
      { id: "a", kind: "attract", center: [0.25, 0, -0.5], radius: 0.5, strength: 2 },
      { id: "b", kind: "repel", enabled: false },
      { id: "c", kind: "vortex", strength: 1 }
    ]);
    const buffer = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const f = new Float32Array(buffer);
    const u = new Uint32Array(buffer);
    writeWorldForceUniforms(f, u, forces);
    expect(u[WORLD_FORCE_COUNT_WORD]).toBe(2);
    expect(u[WORLD_SOLID_COUNT_WORD]).toBe(0);
    expect(Array.from(f.slice(WORLD_FORCE_START_WORD, WORLD_FORCE_START_WORD + 5))).toEqual([0.25, 0, -0.5, 0.5, 2]);
    expect(u[WORLD_FORCE_START_WORD + 5]).toBe(1);
    expect(u[WORLD_FORCE_START_WORD + WORLD_FORCE_WORDS + 5]).toBe(3);
  });

  it("rejects invalid kinds, duplicate IDs and limits object count", () => {
    const input = Array.from({ length: MAX_WORLD_FORCES + 4 }, (_, i) => ({ id: String(i), kind: "repel", center: [8, -8, NaN], strength: 100 }));
    const forces = sanitizeWorldForces([{ id: "bad", kind: "unknown" }, input[0], ...input]);
    expect(forces).toHaveLength(MAX_WORLD_FORCES);
    expect(forces[0].center).toEqual([1, -1, 0]);
    expect(forces[0].strength).toBe(4);
    expect(new Set(forces.map(f => f.id)).size).toBe(MAX_WORLD_FORCES);
  });

  it("writes zero active count for worlds without forces", () => {
    const buffer = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const f = new Float32Array(buffer);
    const u = new Uint32Array(buffer);
    writeWorldForceUniforms(f, u, undefined);
    expect(u[WORLD_FORCE_COUNT_WORD]).toBe(0);
  });
});

describe("separate food regions", () => {
  it("preserves geometry and bounds rates without consuming legacy shader entries", () => {
    const regions = sanitizeWorldForces([{ id: "source", kind: "food-source", strength: 2 }, { id: "sink", kind: "food-sink", shape: "box", strength: 0.25, halfExtents: [0.4, 0.1, 0.2] }, { id: "motion", kind: "attract", strength: 1 }]);
    expect(regions.map(r => r.strength)).toEqual([1, 0.25, 1]);
    const buffer = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const u = new Uint32Array(buffer);
    writeWorldForceUniforms(new Float32Array(buffer), u, regions);
    expect(u[WORLD_FORCE_COUNT_WORD]).toBe(1);
    expect(u[WORLD_FORCE_START_WORD + 5]).toBe(1);
    expect(u[WORLD_MATERIAL_START_WORD]).toBe(0);
  });
});

describe("solid object geometry", () => {
  it("packs a rotated box with a zero restitution setting", () => {
    const objects = sanitizeWorldForces([{ id: "box", kind: "solid-box", strength: 0, halfExtents: [0.6, 0.1, 0.2], rotation: [0, 0, Math.PI / 2] }]);
    const bytes = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const f = new Float32Array(bytes), u = new Uint32Array(bytes);
    writeWorldForceUniforms(f, u, objects);
    expect(u[WORLD_FORCE_COUNT_WORD]).toBe(1);
    expect(u[WORLD_SOLID_COUNT_WORD]).toBe(1);
    expect(u[WORLD_FORCE_START_WORD + 5]).toBe(5);
    expect(f[WORLD_FORCE_START_WORD + 10]).toBeCloseTo(Math.SQRT1_2);
    expect(worldObjectSignedDistance([0, 0.5, 0], objects[0])).toBeLessThan(0);
    expect(worldObjectSignedDistance([0.5, 0, 0], objects[0])).toBeGreaterThan(0);
  });
  it("reports positive distance outside a sphere and negative inside", () => {
    const [object] = sanitizeWorldForces([{ id: "sphere", kind: "solid-sphere", center: [0,0,0], radius: 0.5 }]);
    expect(worldObjectSignedDistance([0,0,0], object)).toBeCloseTo(-0.5);
    expect(worldObjectSignedDistance([1,0,0], object)).toBeCloseTo(0.5);
  });
});

describe("regional materials", () => {
  it("packs only effective objects and independently gates field and motion work", () => {
    const objects = sanitizeWorldForces([
      { id: "p", kind: "permeable" },
      { id: "n", kind: "nutrient", shape: "box", halfExtents: [0.5, 0.1, 0.1] },
      { id: "a", kind: "absorber" },
      { id: "v", kind: "viscosity" },
      { id: "s", kind: "sticky", strength: 0 }
    ]);
    const buffer = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const f = new Float32Array(buffer), u = new Uint32Array(buffer);
    writeWorldForceUniforms(f, u, objects);
    expect(u[WORLD_FORCE_COUNT_WORD]).toBe(3);
    expect(u[WORLD_SOLID_COUNT_WORD]).toBe(0);
    expect(u[WORLD_MATERIAL_START_WORD]).toBe(2);
    expect(u[WORLD_MATERIAL_START_WORD + 1]).toBe(2);
    expect(u[WORLD_FORCE_START_WORD + 5]).toBe(7);
    expect(u[WORLD_FORCE_START_WORD + 6]).toBe(1);
    expect(worldObjectSignedDistance([0.4, 0, 0], objects[1])).toBeLessThan(0);
    expect(worldObjectSignedDistance([0, 0.4, 0], objects[1])).toBeGreaterThan(0);
  });
});

describe("cohort barriers", () => {
  it("packs a box that blocks only its selected cohort even at zero restitution", () => {
    const [barrier] = sanitizeWorldForces([{ id: "gate", kind: "cohort-barrier", blockedCohort: 42, shape: "box", strength: 0, halfExtents: [0.4, 0.1, 0.2] }]);
    const buffer = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const u = new Uint32Array(buffer);
    writeWorldForceUniforms(new Float32Array(buffer), u, [barrier]);
    expect(u[WORLD_SOLID_COUNT_WORD]).toBe(1);
    expect(Array.from(u.slice(WORLD_FORCE_START_WORD + 5, WORLD_FORCE_START_WORD + 8))).toEqual([11, 1, 42]);
    expect(blocksWorldCohort(barrier, 42)).toBe(true);
    expect(blocksWorldCohort(barrier, 41)).toBe(false);
    expect(worldObjectSignedDistance([0.3, 0, 0], barrier)).toBeLessThan(0);
    expect(worldObjectSignedDistance([0, 0.3, 0], barrier)).toBeGreaterThan(0);
  });
  it("bounds invalid cohort settings to supported IDs", () => {
    const [low, high, invalid] = sanitizeWorldForces([{ id: "low", kind: "cohort-barrier", blockedCohort: -1 }, { id: "high", kind: "cohort-barrier", blockedCohort: 999 }, { id: "invalid", kind: "cohort-barrier", blockedCohort: NaN }]);
    expect([low.blockedCohort, high.blockedCohort, invalid.blockedCohort]).toEqual([0, 127, 0]);
  });
});

describe("portals", () => {
  it("resolves links against packed enabled objects and supports a zero-strength endpoint", () => {
    const objects = sanitizeWorldForces([{ id: "a", kind: "portal", portalTargetId: "b", portalCohort: 7, strength: 0 }, { id: "skip", kind: "attract", enabled: false }, { id: "b", kind: "portal", portalTargetId: "a" }]);
    const buffer = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const f = new Float32Array(buffer), u = new Uint32Array(buffer);
    writeWorldForceUniforms(f, u, objects);
    expect(u[WORLD_MATERIAL_START_WORD + 2]).toBe(2);
    expect(u[WORLD_FORCE_START_WORD + 5]).toBe(12);
    expect(u[WORLD_FORCE_START_WORD + 7]).toBe(8);
    expect(f[WORLD_FORCE_START_WORD + 15]).toBe(2);
    expect(f[WORLD_FORCE_START_WORD + WORLD_FORCE_WORDS + 15]).toBe(1);
    writeWorldForceUniforms(f, u, [objects[0], { ...objects[2], enabled: false }]);
    expect(u[WORLD_MATERIAL_START_WORD + 2]).toBe(0);
    expect(f[WORLD_FORCE_START_WORD + 15]).toBe(0);
  });
});

describe("local particle time", () => {
  it("packs freeze regions, omits neutral regions, and clamps rates", () => {
    const objects = sanitizeWorldForces([{ id: "normal", kind: "time-region", strength: 1 }, { id: "freeze", kind: "time-region", strength: 0 }, { id: "fast", kind: "time-region", strength: 9 }]);
    const bytes = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const u = new Uint32Array(bytes), f = new Float32Array(bytes);
    writeWorldForceUniforms(f, u, objects);
    expect(u[WORLD_FORCE_COUNT_WORD]).toBe(2);
    expect(u[WORLD_MATERIAL_START_WORD + 3]).toBe(2);
    expect(u[WORLD_FORCE_START_WORD + 5]).toBe(13);
    expect(f[WORLD_FORCE_START_WORD + 4]).toBe(0);
    expect(f[WORLD_FORCE_START_WORD + WORLD_FORCE_WORDS + 4]).toBe(2);
    writeWorldForceUniforms(f, u, [objects[0]]);
    expect(u[WORLD_MATERIAL_START_WORD + 3]).toBe(0);
  });
});

describe("particle sources and hazards", () => {
  it("packs probability and cohort, independently gates active sources and hazards", () => {
    const objects = sanitizeWorldForces([{ id: "source", kind: "emitter", strength: 2, emittedCohort: 7 }, { id: "dead", kind: "hazard", strength: 0.5 }, { id: "neutral", kind: "emitter", strength: 0 }]);
    const bytes = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
    const u = new Uint32Array(bytes), f = new Float32Array(bytes);
    writeWorldForceUniforms(f, u, objects);
    expect(u[WORLD_FORCE_COUNT_WORD]).toBe(2);
    expect(u[WORLD_MATERIAL_START_WORD + 4]).toBe(1);
    expect(u[WORLD_MATERIAL_START_WORD + 5]).toBe(1);
    expect(u[WORLD_FORCE_START_WORD + 5]).toBe(14);
    expect(u[WORLD_FORCE_START_WORD + 7]).toBe(7);
    expect(f[WORLD_FORCE_START_WORD + 4]).toBe(1);
    expect(u[WORLD_FORCE_START_WORD + WORLD_FORCE_WORDS + 5]).toBe(15);
    expect(f[WORLD_FORCE_START_WORD + WORLD_FORCE_WORDS + 4]).toBe(0.5);
    writeWorldForceUniforms(f, u, []);
    expect(u[WORLD_MATERIAL_START_WORD + 4]).toBe(0);
    expect(u[WORLD_MATERIAL_START_WORD + 5]).toBe(0);
  });
});

describe("multi-cohort filters",()=>{
  it("packs masks across all four words and preserves the legacy all-cohort portal default",()=>{
    const forces=sanitizeWorldForces([{id:"gate",kind:"cohort-barrier",cohortFilter:[127,32,31,0,32,-1,128,2.5]},{id:"a",kind:"portal",portalTargetId:"b",portalCooldownTicks:3.8},{id:"b",kind:"portal"}]);
    expect(forces[0].cohortFilter).toEqual([0,31,32,127]);
    expect(blocksWorldCohort(forces[0],31)).toBe(true);
    expect(blocksWorldCohort(forces[0],33)).toBe(false);
    const buffer=new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES), u=new Uint32Array(buffer), f=new Float32Array(buffer);
    writeWorldForceUniforms(f,u,forces);
    expect(Array.from(u.slice(WORLD_FILTER_START_WORD,WORLD_FILTER_START_WORD+4))).toEqual([0x80000001,1,0,0x80000000]);
    expect(Array.from(u.slice(WORLD_FILTER_START_WORD+4,WORLD_FILTER_START_WORD+8))).toEqual(Array(4).fill(0xffffffff));
    expect(f[WORLD_FORCE_START_WORD+WORLD_FORCE_WORDS+4]).toBe(3);
    expect(hasTimedPortals(forces)).toBe(true);
    expect(hasTimedPortals([forces[1],{...forces[2],enabled:false}])).toBe(false);
    writeWorldForceUniforms(f,u,[]);
    expect(u.slice(WORLD_FILTER_START_WORD).every(n=>n===0)).toBe(true);
  });
});
