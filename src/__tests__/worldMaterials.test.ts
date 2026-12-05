import { describe, expect, it } from "vitest";
import {
  WORLD_FORCE_COUNT_WORD,
  WORLD_SOLID_COUNT_WORD,
  WORLD_MATERIAL_START_WORD,
  WORLD_FORCE_START_WORD,
  WORLD_FORCE_WORDS,
  WORLD_FORCE_UNIFORM_BYTES,
  sanitizeWorldForces,
  writeWorldForceUniforms,
  blocksWorldCohort,
  isSolidWorldObject
} from "../worldForces";

function views() {
  const buffer = new ArrayBuffer(WORLD_FORCE_UNIFORM_BYTES);
  return { f: new Float32Array(buffer), u: new Uint32Array(buffer) };
}
const slot = (index: number) => WORLD_FORCE_START_WORD + index * WORLD_FORCE_WORDS;

describe("regional mutagen and surface materials", () => {
  it("bounds mutagen probability to 0-1 and surface strength to 0-4 with a clamped surface range", () => {
    const [mutagen, attract, repel] = sanitizeWorldForces([
      { id: "m", kind: "mutagen", strength: 5 },
      { id: "a", kind: "surface-attract", strength: 9, surfaceRange: 9 },
      { id: "r", kind: "surface-repel", strength: -3, surfaceRange: -1 }
    ]);
    expect(mutagen.strength).toBe(1);
    expect(attract.strength).toBe(4);
    expect(attract.surfaceRange).toBe(2);
    expect(repel.strength).toBe(0);
    expect(repel.surfaceRange).toBe(0.005);
  });

  it("packs only effective materials with distinct shader modes and a surface range word", () => {
    const forces = sanitizeWorldForces([
      { id: "m", kind: "mutagen", strength: 0.5 },
      { id: "idle", kind: "mutagen", strength: 0 },
      { id: "a", kind: "surface-attract", strength: 1.5, surfaceRange: 0.3 },
      { id: "r", kind: "surface-repel", strength: 2, surfaceRange: 0.15 }
    ]);
    const { f, u } = views();
    writeWorldForceUniforms(f, u, forces);
    // The zero-probability mutagen is omitted; the three effective materials are packed.
    expect(u[WORLD_FORCE_COUNT_WORD]).toBe(3);
    // Materials are not solids and gate no field/motion/portal/time/source/hazard work.
    expect(u[WORLD_SOLID_COUNT_WORD]).toBe(0);
    for (let offset = 0; offset <= 5; offset++) expect(u[WORLD_MATERIAL_START_WORD + offset]).toBe(0);
    // Mutagen: mode 18, probability strength, no surface range.
    expect(u[slot(0) + 5]).toBe(18);
    expect(f[slot(0) + 4]).toBe(0.5);
    expect(f[slot(0) + 15]).toBe(0);
    // Surface attract: mode 19, strength, surface range in the half-extents.w word.
    expect(u[slot(1) + 5]).toBe(19);
    expect(f[slot(1) + 4]).toBe(1.5);
    expect(f[slot(1) + 15]).toBeCloseTo(0.3);
    // Surface repel: mode 20, strength, surface range.
    expect(u[slot(2) + 5]).toBe(20);
    expect(f[slot(2) + 4]).toBe(2);
    expect(f[slot(2) + 15]).toBeCloseTo(0.15);
  });

  it("keeps surface materials permeable and non-blocking like other non-solid forces", () => {
    const [attract, repel] = sanitizeWorldForces([
      { id: "a", kind: "surface-attract", strength: 1 },
      { id: "r", kind: "surface-repel", strength: 1 }
    ]);
    for (const object of [attract, repel]) {
      expect(isSolidWorldObject(object)).toBe(false);
      expect(blocksWorldCohort(object, 3)).toBe(false);
    }
  });
});
