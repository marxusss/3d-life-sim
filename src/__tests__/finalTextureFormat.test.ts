import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RealtimeGpuSim3d } from "../realtimeGpuSim3d";

// The unit env is "node" (no WebGPU), so ensureFinalTexture is exercised against a stubbed
// device that records createTexture/destroy calls. GPUTextureUsage only needs the three
// flags ensureFinalTexture references.
type FakeTexture = { format: string; destroyed: number };

describe("ensureFinalTexture recreates on same-size format switch", () => {
  let sim: RealtimeGpuSim3d;
  let internals: Record<string, unknown>;
  let ensureFn: (w: number, h: number) => void;
  let created: Array<{ size: { width: number; height: number }; format: string }>;
  let textures: FakeTexture[];

  beforeEach(() => {
    (globalThis as { GPUTextureUsage?: unknown }).GPUTextureUsage ??= {
      COPY_DST: 0x0002,
      COPY_SRC: 0x0001,
      TEXTURE_BINDING: 0x0004
    };
    sim = new RealtimeGpuSim3d();
    internals = sim as unknown as Record<string, unknown>;
    created = [];
    textures = [];
    internals.device = {
      createTexture: (desc: { size: { width: number; height: number }; format: string }) => {
        created.push(desc);
        const texture: FakeTexture = { format: desc.format, destroyed: 0 };
        textures.push(texture);
        return {
          format: texture.format,
          destroy: () => {
            texture.destroyed += 1;
          }
        };
      }
    };
    internals.finalTexture = undefined;
    internals.finalTextureSize = [0, 0];
    ensureFn = (internals.ensureFinalTexture as (w: number, h: number) => void).bind(sim);
  });

  afterEach(() => {
    delete (globalThis as { GPUTextureUsage?: unknown }).GPUTextureUsage;
  });

  it("reuses the texture while size and format are unchanged", () => {
    internals.format = "rgba16float";
    ensureFn(64, 64);
    ensureFn(64, 64);
    expect(created.length).toBe(1);
    expect(textures[0].destroyed).toBe(0);
  });

  it("recreates the texture when this.format changes at the same size", () => {
    internals.format = "rgba16float";
    ensureFn(64, 64);
    internals.format = "bgra8unorm";
    ensureFn(64, 64);
    expect(created.length).toBe(2);
    expect(created[1].format).toBe("bgra8unorm");
    expect(textures[0].destroyed).toBe(1);
    expect(internals.finalTextureSize).toEqual([64, 64]);
  });

  it("still recreates on a size change even when the format is unchanged", () => {
    internals.format = "rgba16float";
    ensureFn(64, 64);
    ensureFn(128, 64);
    expect(created.length).toBe(2);
    expect(textures[0].destroyed).toBe(1);
  });
});
