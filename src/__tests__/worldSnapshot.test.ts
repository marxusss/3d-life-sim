import { describe, expect, it } from "vitest";
import { decodeWorldSnapshot, encodeWorldSnapshot, type WorldSnapshot } from "../worldSnapshot";
import { defaultLiveGpu3dConfig } from "../realtimeGpuSim3d";
import type { RenderControls } from "../renderControls";
import { defaultMetabolism, LINEAGE_WORDS, RESOURCE_UNIT, readLifetime } from "../resourceMetabolism";

function sample(): WorldSnapshot {
  const config = { ...defaultLiveGpu3dConfig, width: 32, height: 32, depth: 32, particleCount: 128 };
  const particles = new Float32Array(config.particleCount * 8);
  const previousParticles = particles.slice();
  particles[4] = 0.125;
  previousParticles[4] = -0.25;
  const ids = Uint32Array.from({ length: config.particleCount }, (_, i) => config.particleCount - 1 - i);
  const field = new Float32Array(config.width * config.height * config.depth * 4);
  field[7] = 0.25;
  const previousField = field.slice();
  previousField[7] = 0.5;
  const ecology = field.slice();
  ecology[3] = 0.75;
  return { state: { config, timestep: 17, simulationTime: 17, accumulator: 0.4, renderLerpT: 0.4, morphStepsRemaining: 5,
    particles, previousParticles, ids, field, previousField, ecology }, controls: { particleColorMode: "cohort" } as RenderControls };
}

describe("binary world snapshots", () => {
  it("preserves both buffers, ecology, sorted IDs and clocks", async () => {
    const original = sample();
    const decoded = await decodeWorldSnapshot(encodeWorldSnapshot(original));
    expect(decoded).toEqual(original);
  });

  it("preserves persistent world force configuration", async () => {
    const original = sample();
    original.state.config.worldForces = [{ id: "vortex-1", kind: "vortex", center: [0.1, -0.2, 0.3], radius: 0.5, strength: 1.2, enabled: true }];
    expect((await decodeWorldSnapshot(encodeWorldSnapshot(original))).state.config.worldForces).toEqual(original.state.config.worldForces);
  });

  it("supports a world without ecology", async () => {
    const original = sample();
    original.state.ecology = null;
    const decoded = await decodeWorldSnapshot(encodeWorldSnapshot(original));
    expect(decoded).toEqual(original);
  });

  it("round-trips resource stock and energy indexed by persistent identity", async () => {
    const original = sample();
    original.state.config.metabolism = { ...defaultMetabolism, enabled: true };
    original.state.metabolism = { energy: new Uint32Array(128), food: new Uint32Array(32 ** 3) };
    original.state.metabolism.energy[127] = RESOURCE_UNIT / 2;
    original.state.metabolism.food[7] = RESOURCE_UNIT;
    expect(await decodeWorldSnapshot(encodeWorldSnapshot(original))).toEqual(original);
    original.state.metabolism.food[7] = RESOURCE_UNIT + 1;
    expect(() => encodeWorldSnapshot(original)).toThrow("resource capacity");
  });
  it("preserves generation-specific parent references across slot reuse", async () => {
    const original = sample();
    original.state.config.metabolism = { ...defaultMetabolism, enabled: true };
    const lineage = new Uint32Array(128 * LINEAGE_WORDS);
    lineage.set([3, 0, 0, 0], 0);
    lineage.set([2, 1, 2, 1], 4);
    original.state.metabolism = { energy: new Uint32Array(128).fill(100), food: new Uint32Array(32 ** 3), lineage };
    const decoded = await decodeWorldSnapshot(encodeWorldSnapshot(original));
    expect(decoded).toEqual(original);
    expect(readLifetime(decoded.state.metabolism!, 1)).toEqual({ slotId: 1, lifetime: 2, parentSlotId: 0, parentLifetime: 2, generation: 1, energyUnits: 100 });
    lineage[5] = 2;
    expect(() => encodeWorldSnapshot(original)).toThrow("Invalid lineage record");
  });
  it("round-trips inherited activity and rejects out-of-range genes", async () => {
    const original = sample();
    original.state.config.metabolism = { ...defaultMetabolism, enabled: true };
    original.state.metabolism = { energy: new Uint32Array(128), food: new Uint32Array(32 ** 3), lineage: new Uint32Array(128 * LINEAGE_WORDS), activity: new Uint32Array(128).fill(768) };
    const decoded = await decodeWorldSnapshot(encodeWorldSnapshot(original));
    expect(decoded).toEqual(original);
    original.state.metabolism.activity![1] = 1537;
    expect(() => encodeWorldSnapshot(original)).toThrow("Invalid inherited activity snapshot");
  });
  it("rejects truncated and oversized snapshots", async () => {
    const blob = encodeWorldSnapshot(sample());
    await expect(decodeWorldSnapshot(blob.slice(0, blob.size - 4))).rejects.toThrow("length mismatch");
    await expect(decodeWorldSnapshot(new Blob([blob, new Uint8Array(4)]))).rejects.toThrow("length mismatch");
  });

  it("rejects invalid particle identities on encode", () => {
    const duplicate = sample();
    duplicate.state.ids[1] = duplicate.state.ids[0];
    expect(() => encodeWorldSnapshot(duplicate)).toThrow("invalid particle IDs");
  });

  it("skips the bulk finite scan on encode but keeps it on decode", async () => {
    const large = sample();
    large.state.config.particleCount = 65536;
    large.state.particles = new Float32Array(65536 * 8);
    large.state.previousParticles = large.state.particles.slice();
    large.state.ids = Uint32Array.from({ length: 65536 }, (_, i) => i);
    const originalIsFinite = Number.isFinite;
    let calls = 0;
    Number.isFinite = (value: unknown) => { calls += 1; return originalIsFinite(value); };
    try {
      encodeWorldSnapshot(large);
    } finally {
      Number.isFinite = originalIsFinite;
    }
    // The scan would touch 65536 * 8 * 2 particle floats plus 32^3 * 4 * 2 field floats;
    // encode should now only hit the few scalar metadata checks.
    expect(calls).toBeLessThan(50);
    const invalid = sample();
    invalid.state.field[0] = NaN;
    await expect(decodeWorldSnapshot(encodeWorldSnapshot(invalid))).rejects.toThrow("non-finite simulation data");
  });
});

describe("timed portal snapshots",()=>{
  it("round-trips cooldown and optional lifetime serial with and without metabolism",async()=>{
    const original=sample();
    original.state.config.worldForces=[{id:"a",kind:"portal",center:[-0.5,0,0],radius:0.1,strength:0,enabled:true,portalTargetId:"b",portalCooldownTicks:3},{id:"b",kind:"portal",center:[0.5,0,0],radius:0.1,strength:0,enabled:true}];
    original.state.portalState=new Uint32Array(256);
    original.state.portalState.set([3,1],254);
    expect(await decodeWorldSnapshot(encodeWorldSnapshot(original))).toEqual(original);
    original.state.config.metabolism={...defaultMetabolism,enabled:true};
    original.state.metabolism={energy:new Uint32Array(128),food:new Uint32Array(32**3),lineage:new Uint32Array(128*LINEAGE_WORDS),activity:new Uint32Array(128).fill(1024)};
    expect(await decodeWorldSnapshot(encodeWorldSnapshot(original))).toEqual(original);
    original.state.portalState[254]=0xffffffff;
    expect(()=>encodeWorldSnapshot(original)).toThrow("Invalid portal state");
  });
});

describe("individual genome and contact snapshots",()=>{
  it("retains packed genes, memory and reciprocal lifetime bonds",async()=>{
    const original=sample();
    original.state.config.metabolism={...defaultMetabolism,enabled:true,behavioralGenomes:true,contactBondStrength:1};
    const lineage=new Uint32Array(128*LINEAGE_WORDS),genome=new Uint32Array(128*4),contacts=new Uint32Array(128*4),energy=new Uint32Array(128);
    lineage.set([1,0,0,0,3,0,0,0]);energy.set([100,200]);
    genome.set([1,123,0xc0a08040,0,3,456,0x80808080,0]);new Float32Array(genome.buffer)[3]=0.5;
    contacts.set([1,2,3,0,3,1,1,0]);
    original.state.metabolism={energy,food:new Uint32Array(32**3),lineage,activity:new Uint32Array(128).fill(1024),genome,contacts};
    expect(await decodeWorldSnapshot(encodeWorldSnapshot(original))).toEqual(original);
    contacts[6]=2;
    expect(()=>encodeWorldSnapshot(original)).toThrow("Invalid reciprocal contact bond");
    contacts[6]=1;
    genome[0]=2;
    expect(()=>encodeWorldSnapshot(original)).toThrow("Behavioral genome lifetime mismatch");
  });
});
