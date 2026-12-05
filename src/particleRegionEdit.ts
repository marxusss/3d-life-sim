import { clampIntoShape } from "./realtimeGpuSim3d";
import { PARTICLE_STRIDE } from "./particleInspection";
import { blocksWorldCohort, worldObjectSignedDistance } from "./worldForces";
import type { WorldState } from "./worldSnapshot";

export type RegionSelection = { center: [number, number, number]; radius: number; cohort: number | null };
export type RegionEdit = { kind: "move" | "duplicate"; offset: [number, number, number] } | { kind: "recolor"; cohort: number };

function validateSelection(selection: RegionSelection, state: WorldState): void {
  if (!selection.center.every(Number.isFinite) || !Number.isFinite(selection.radius) || selection.radius <= 0 ||
      (selection.cohort !== null && (!Number.isInteger(selection.cohort) || selection.cohort < 0 || selection.cohort >= state.config.cohorts))) throw new Error("Invalid particle region");
}

export function regionParticleIndices(state: WorldState, selection: RegionSelection): number[] {
  validateSelection(selection,state);
  const indices: number[] = [];
  const radiusSquared = selection.radius ** 2;
  const [cx,cy,cz] = selection.center;
  for (let base = 0; base < state.particles.length; base += PARTICLE_STRIDE) {
    const cohort = state.particles[base+3];
    if (cohort < 0 || (selection.cohort !== null && Math.floor(cohort) !== selection.cohort)) continue;
    const dx = state.particles[base]-cx, dy = state.particles[base+1]-cy, dz = state.particles[base+2]-cz;
    if (dx*dx + dy*dy + dz*dz <= radiusSquared) indices.push(base / PARTICLE_STRIDE);
  }
  return indices;
}

export function editParticleRegion(state: WorldState, selection: RegionSelection, edit: RegionEdit): number {
  const selected = regionParticleIndices(state,selection);
  if (!selected.length) throw new Error("No active particles in the selected region");
  if (edit.kind === "recolor") {
    if (!Number.isInteger(edit.cohort) || edit.cohort < 0 || edit.cohort >= state.config.cohorts) throw new Error("Invalid destination cohort");
  } else if (!edit.offset.every(Number.isFinite)) throw new Error("Invalid translation");
  const vacancies: number[] = [];
  if (edit.kind === "duplicate") {
    for (let i = 0; i < state.ids.length && vacancies.length < selected.length; i++) {
      if (state.particles[i*PARTICLE_STRIDE+3] < 0) vacancies.push(i);
    }
    if (vacancies.length !== selected.length) throw new Error("Not enough vacant particle slots to duplicate the entire region");
  }
  const forces = (state.config.worldForces ?? []).filter(object => object.enabled);
  const destination = (index: number): [number,number,number] => {
    const base = index * PARTICLE_STRIDE;
    const offset = edit.kind === "recolor" ? [0,0,0] : edit.offset;
    return [Math.fround(state.particles[base]+offset[0]), Math.fround(state.particles[base+1]+offset[1]), Math.fround(state.particles[base+2]+offset[2])];
  };
  for (const index of selected) {
    const position = destination(index);
    const cohort = edit.kind === "recolor" ? edit.cohort : state.particles[index*PARTICLE_STRIDE+3];
    const bounded = clampIntoShape(position,state.config.domainShape);
    if (bounded.some((v,i) => Math.abs(v-position[i]) > 0.00001)) throw new Error("An edited particle would leave the world domain");
    if (forces.some(object => blocksWorldCohort(object,cohort) && worldObjectSignedDistance(position,object) < 0)) throw new Error("An edited particle would occupy a blocking solid");
  }
  for (let i = 0; i < selected.length; i++) {
    const source = selected[i];
    const target = edit.kind === "duplicate" ? vacancies[i] : source;
    const sourceBase = source*PARTICLE_STRIDE, targetBase = target*PARTICLE_STRIDE;
    const position = destination(source);
    if (edit.kind === "duplicate") state.particles.set(state.particles.subarray(sourceBase,sourceBase+PARTICLE_STRIDE),targetBase);
    state.particles.set(position,targetBase);
    if (edit.kind === "recolor") state.particles[targetBase+3] = edit.cohort;
    state.previousParticles.set(state.particles.subarray(targetBase,targetBase+PARTICLE_STRIDE),targetBase);
    if(edit.kind === "duplicate" && state.metabolism?.contacts){
      const contacts=state.metabolism.contacts,id=state.ids[target],base=id*4,partner=contacts[base+1];
      if(partner&&contacts[(partner-1)*4+1]===id+1)contacts.fill(0,(partner-1)*4,(partner-1)*4+4);
      contacts.fill(0,base,base+4);
    }
    if(edit.kind === "duplicate" && state.metabolism?.genome)state.metabolism.genome.fill(0,state.ids[target]*4,state.ids[target]*4+4);
    if(edit.kind === "duplicate" && state.portalState)state.portalState.fill(0,state.ids[target]*2,state.ids[target]*2+2);
    if (edit.kind === "duplicate" && state.metabolism) {
      const id = state.ids[target];
      state.metabolism.energy[id] = 0;
      if (state.metabolism.activity) state.metabolism.activity[id] = 0;
    }
  }
  return selected.length;
}
