import { describe, expect, it } from "vitest";
import { defaultLiveGpu3dConfig } from "../realtimeGpuSim3d";
import { PARTICLE_STRIDE } from "../particleInspection";
import { editParticleRegion } from "../particleRegionEdit";
import type { WorldState } from "../worldSnapshot";

// Identity-index convention for captured metabolism arrays (adjudication behind the withdrawn
// duplicate-slot change): the GPU producers index captured records by persistent identity, not
// by slot. feed_agents writes energy_by_id[identities[i]] (src/resourceMetabolism.ts:279-310),
// gather_bond_positions writes bond_positions[identities[i] - identity_offset] (:353), and
// capture() copies those buffers linearly, so the CPU arrays are identity-indexed; form_contacts
// stores partner values as identity+1. editParticleRegion duplicates into a vacant slot whose
// previous occupant is dead, so it must clear the record of identity state.ids[target] and never
// the record indexed by the slot number, which would corrupt a LIVING particle whose identity
// happens to equal that slot index. The permuted ids fixture below (slot i holds identity
// [3,1,0,2]) makes the two conventions disagree and pins the correct one.

const selection = { center: [0,0,0] as [number,number,number], radius: 0.2, cohort: null };

function world(): WorldState {
  // Slots: 0 alive (identity 3, at origin), 1 alive (identity 1, out of radius),
  // 2 vacant (cohort -1; dead previous occupant identity 0), 3 alive (identity 2, out of radius).
  const particles = new Float32Array([
    0,0,0,0, 0,0,0,0,
    0.6,0,0,1, 0,0,0,0,
    0,0,0,-1, 0,0,0,0,
    0.7,0,0,0, 0,0,0,0,
  ]);
  return {
    config: { ...defaultLiveGpu3dConfig, particleCount:4, cohorts:2, worldForces:[], domainShape:0 },
    timestep:3, simulationTime:3, accumulator:0, renderLerpT:1, morphStepsRemaining:0,
    particles, previousParticles:particles.slice(),
    ids:new Uint32Array([3,1,0,2]),
    field:new Float32Array(4), previousField:new Float32Array(4), ecology:null,
    metabolism:{
      energy:new Uint32Array([101,202,303,404]),
      food:new Uint32Array([100]),
      activity:new Uint32Array([1024,2048,3072,4096]),
      genome:new Uint32Array([10,11,12,13, 20,21,22,23, 30,31,32,33, 40,41,42,43]),
      contacts:new Uint32Array(16),
    },
    portalState:new Uint32Array([1,2, 3,4, 5,6, 7,8]),
  };
}

describe("particle region duplicate edits follow the identity-index convention", () => {
  it("clears only the dead previous occupant's identity record and keeps every living particle's record intact", () => {
    const state = world();
    // Vacant slot 2 holds dead identity 0, so the duplicate must clear identity 0's records.
    // A slot-indexed variant would instead zero identity 2's record (a living particle in
    // slot 3) and leave the dead identity 0 record behind.
    expect(editParticleRegion(state,selection,{kind:"duplicate",offset:[0.25,0,0]})).toBe(1);
    expect(Array.from(state.particles.subarray(2*PARTICLE_STRIDE,3*PARTICLE_STRIDE))).toEqual([0.25,0,0,0,0,0,0,0]);
    expect(state.metabolism!.energy[0]).toBe(0);
    expect(state.metabolism!.activity![0]).toBe(0);
    expect(state.metabolism!.energy[1]).toBe(202);
    expect(state.metabolism!.energy[2]).toBe(303);
    expect(state.metabolism!.energy[3]).toBe(404);
    expect(Array.from(state.metabolism!.activity!.subarray(1))).toEqual([2048,3072,4096]);
    expect(state.metabolism!.genome!.subarray(0,4).every(value => value === 0)).toBe(true);
    expect(Array.from(state.metabolism!.genome!.subarray(4))).toEqual([20,21,22,23,30,31,32,33,40,41,42,43]);
    // portal_state is indexed by particle identity too (stride 2): identity 0's pair cleared.
    expect(Array.from(state.portalState!.subarray(0,2))).toEqual([0,0]);
    expect(Array.from(state.portalState!.subarray(2))).toEqual([3,4,5,6,7,8]);
    expect(Array.from(state.ids)).toEqual([3,1,0,2]);
  });

  it("clears a verified reciprocal contact bond on both sides and only on both sides", () => {
    const state = world();
    // Dead identity 0 is reciprocally bonded to living identity 3: partner stored as identity+1
    // (form_contacts convention), backlink contacts[3*4+1] = 0+1.
    state.metabolism!.contacts![1] = 4;
    state.metabolism!.contacts![13] = 1;
    // Uninvolved living identities keep sentinel contact words (partner 0).
    state.metabolism!.contacts!.set([90,0,91,92],4);
    state.metabolism!.contacts!.set([93,0,94,95],8);
    editParticleRegion(state,selection,{kind:"duplicate",offset:[0.25,0,0]});
    // Both bond sides are hygiene-cleared; unrelated records and energy survive.
    expect(Array.from(state.metabolism!.contacts!.subarray(0,4))).toEqual([0,0,0,0]);
    expect(Array.from(state.metabolism!.contacts!.subarray(12,16))).toEqual([0,0,0,0]);
    expect(Array.from(state.metabolism!.contacts!.subarray(4,8))).toEqual([90,0,91,92]);
    expect(Array.from(state.metabolism!.contacts!.subarray(8,12))).toEqual([93,0,94,95]);
    expect(state.metabolism!.energy[0]).toBe(0);
    expect(state.metabolism!.energy[2]).toBe(303);
    expect(state.metabolism!.energy[3]).toBe(404);
  });

  it("leaves a contact record alone when the partner's backlink does not name it", () => {
    const state = world();
    // Dead identity 0 claims partner identity 3, but identity 3's backlink names someone else,
    // so the reciprocity guard (contacts[(partner-1)*4+1] === id+1) must skip the partner clear.
    state.metabolism!.contacts![1] = 4;
    state.metabolism!.contacts![13] = 2;
    state.metabolism!.contacts!.set([93,0,94,95],12);
    editParticleRegion(state,selection,{kind:"duplicate",offset:[0.25,0,0]});
    expect(Array.from(state.metabolism!.contacts!.subarray(0,4))).toEqual([0,0,0,0]);
    expect(Array.from(state.metabolism!.contacts!.subarray(12,16))).toEqual([93,0,94,95]);
  });
});
