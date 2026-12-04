import { describe, expect, it } from "vitest";
import { MAX_WORLD_FORCES, WORLD_FORCE_COUNT_WORD, WORLD_FORCE_START_WORD, WORLD_FORCE_UNIFORM_BYTES, sanitizeWorldForces, writeWorldForceUniforms } from "../worldForces";

describe("world forces", () => {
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
    expect(Array.from(f.slice(WORLD_FORCE_START_WORD, WORLD_FORCE_START_WORD + 5))).toEqual([0.25, 0, -0.5, 0.5, 2]);
    expect(u[WORLD_FORCE_START_WORD + 5]).toBe(1);
    expect(u[WORLD_FORCE_START_WORD + 13]).toBe(3);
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
