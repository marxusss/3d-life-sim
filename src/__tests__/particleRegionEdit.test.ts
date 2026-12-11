import { describe, expect, it } from "vitest";
import { defaultLiveGpu3dConfig } from "../realtimeGpuSim3d";
import { editParticleRegion, regionParticleIndices } from "../particleRegionEdit";
import type { WorldState } from "../worldSnapshot";

const selection = { center: [0,0,0] as [number,number,number], radius: 0.2, cohort: null };
function world(): WorldState {
  const particles = new Float32Array([0,0,0,0,0.01,0.02,0.03,0.4, 0.6,0,0,1,0,0,0,0, 0,0,0,-1,0,0,0,0, 0,0,0,-1,0,0,0,0]);
  return {
    config: { ...defaultLiveGpu3dConfig, particleCount:4, cohorts:2, worldForces:[], domainShape:0 },
    timestep:3, simulationTime:3, accumulator:0, renderLerpT:1, morphStepsRemaining:0,
    particles, previousParticles:particles.slice(), ids:new Uint32Array([2,0,3,1]), field:new Float32Array(4), previousField:new Float32Array(4), ecology:null,
    metabolism:{energy:new Uint32Array([100,0,200,99]), food:new Uint32Array([100]), lineage:new Uint32Array([1,0,0,0,0,0,0,0,2,0,0,0,4,0,0,0]),activity:new Uint32Array([1024,0,768,1280])}
  };
}

describe("particle region edits", () => {
  it("selects only active particles, optionally filtered by cohort", () => {
    const state = world();
    expect(regionParticleIndices(state,selection)).toEqual([0]);
    expect(regionParticleIndices(state,{...selection,cohort:1})).toEqual([]);
  });
  it("moves both render buffers without changing stable IDs, energy or other particles", () => {
    const state = world(), before = structuredClone(state);
    expect(editParticleRegion(state,selection,{kind:"move",offset:[0.25,0,0]})).toBe(1);
    expect(state.particles[0]).toBe(0.25);
    expect(state.previousParticles[0]).toBe(0.25);
    expect(state.particles.subarray(3)).toEqual(before.particles.subarray(3));
    expect(state.ids).toEqual(before.ids);
    expect(state.metabolism).toEqual(before.metabolism);
  });
  it("duplicates into a vacant stable identity without copying energy or ancestry", () => {
    const state = world(), before = structuredClone(state);
    expect(editParticleRegion(state,selection,{kind:"duplicate",offset:[0.25,0,0]})).toBe(1);
    expect(Array.from(state.particles.subarray(16,24))).toEqual([0.25,...before.particles.subarray(1,8)]);
    expect(state.previousParticles.subarray(16,24)).toEqual(state.particles.subarray(16,24));
    expect(state.metabolism!.energy[2]).toBe(0);
    expect(state.metabolism!.activity![2]).toBe(0);
    expect(state.metabolism!.lineage).toEqual(before.metabolism!.lineage);
    expect(state.particles.subarray(0,16)).toEqual(before.particles.subarray(0,16));
  });
  it("changes cohort without changing lifetime or velocity and rejects a blocked cohort", () => {
    const state = world();
    const before = structuredClone(state);
    editParticleRegion(state,selection,{kind:"recolor",cohort:1});
    expect(state.particles[3]).toBe(1);
    expect(state.metabolism).toEqual(before.metabolism);
    expect(state.particles.subarray(4)).toEqual(before.particles.subarray(4));
    const blocked = world();
    blocked.config.worldForces = [{id:"barrier",kind:"cohort-barrier",center:[0,0,0],radius:0.3,strength:1,enabled:true,blockedCohort:1}];
    const original = structuredClone(blocked);
    expect(() => editParticleRegion(blocked,selection,{kind:"recolor",cohort:1})).toThrow("blocking solid");
    expect(blocked).toEqual(original);
  });
  it("clears only the duplicated slot's metabolism records when stable ids are permuted", () => {
    // slots 0/1 hold living particles bonded to each other; slot 2 (the duplicate target) is vacant; ids[2] = 1.
    const particles = new Float32Array([0,0,0,0, 0,0,0,0, 0.6,0,0,1, 0,0,0,0, 0,0,0,-1, 0,0,0,0, 0,0,0,-1, 0,0,0,0]);
    const contacts = new Uint32Array(16);
    contacts.set([11,2,22,0],0); // slot 0 record: partner stored as slot+1 -> slot 1
    contacts.set([22,1,11,0],4); // slot 1 record: partner -> slot 0
    const state: WorldState = {
      config: { ...defaultLiveGpu3dConfig, particleCount:4, cohorts:2, worldForces:[], domainShape:0 },
      timestep:3, simulationTime:3, accumulator:0, renderLerpT:1, morphStepsRemaining:0,
      particles, previousParticles:particles.slice(), ids:new Uint32Array([2,3,1,0]), field:new Float32Array(4), previousField:new Float32Array(4), ecology:null,
      metabolism:{ energy:new Uint32Array([100,200,0,0]), food:new Uint32Array([100]), lineage:new Uint32Array(16), activity:new Uint32Array([1024,1024,0,0]), genome:new Uint32Array(16).fill(7), contacts }
    };
    expect(editParticleRegion(state,selection,{kind:"duplicate",offset:[0.25,0,0]})).toBe(1);
    const m = state.metabolism!;
    expect(Array.from(m.contacts!.subarray(0,8))).toEqual([11,2,22,0,22,1,11,0]); // bonded records of slots 0/1 intact
    expect(Array.from(m.contacts!.subarray(8,12))).toEqual([0,0,0,0]);           // duplicated slot's record cleared
    expect(Array.from(m.genome!.subarray(8,12))).toEqual([0,0,0,0]);             // duplicated slot's genome cleared
    expect([m.energy[0],m.energy[1]]).toEqual([100,200]);                        // living particles keep energy
  });
  it("rejects the entire operation before mutation on insufficient capacity or invalid destinations", () => {
    const state = world();
    state.particles[19] = 1;
    const before = structuredClone(state);
    expect(() => editParticleRegion(state,{...selection,radius:2},{kind:"duplicate",offset:[0,0,0]})).toThrow("vacant");
    expect(() => editParticleRegion(state,selection,{kind:"move",offset:[2,0,0]})).toThrow("domain");
    expect(state).toEqual(before);
  });
});
