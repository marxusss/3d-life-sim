import type { LiveGpu3dConfig } from "./realtimeGpuSim3d";
import type { RenderControls } from "./renderControls";
import { LINEAGE_WORDS, RESOURCE_UNIT, MIN_ACTIVITY, MAX_ACTIVITY, type MetabolismState } from "./resourceMetabolism";
import { CONTACT_WORDS } from "./contactBonds";
import { GENOME_WORDS } from "./behavioralGenome";
import { PARTICLE_STRIDE } from "./particleInspection";
import { maxLiveParticles, minLiveParticles } from "./particleLimits";
import { maxVolumeSize, minVolumeSize } from "./volumeLimits";
import { hasTimedPortals, MAX_PORTAL_COOLDOWN_TICKS } from "./worldForces";

const magic = "LIFESIM-WORLD";
const headerLimit = 1024 * 1024;

export type WorldState = {
  config: LiveGpu3dConfig;
  timestep: number;
  simulationTime: number;
  accumulator: number;
  renderLerpT: number;
  morphStepsRemaining: number;
  particles: Float32Array;
  previousParticles: Float32Array;
  ids: Uint32Array;
  field: Float32Array;
  previousField: Float32Array;
  ecology: Float32Array | null;
  metabolism?: MetabolismState;
  portalState?: Uint32Array;
};

export type WorldSnapshot = { state: WorldState; controls: RenderControls };

type Metadata = Omit<WorldState, "particles" | "previousParticles" | "ids" | "field" | "previousField" | "ecology" | "metabolism" | "portalState"> & {
  magic: typeof magic;
  version: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  controls: RenderControls;
  ecologyPresent: boolean;
  metabolismPresent?: boolean;
  lineagePresent?: boolean;
  activityPresent?: boolean;
  portalStatePresent?: boolean;
  genomePresent?: boolean;
  contactsPresent?: boolean;
};

function integer(value: number, min: number, max: number): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function dimensions(config: LiveGpu3dConfig): { particles: number; field: number } {
  if (!config || !integer(config.particleCount, minLiveParticles, maxLiveParticles) ||
      ![config.width, config.height, config.depth].every(n => integer(n, minVolumeSize, maxVolumeSize))) {
    throw new Error("Snapshot exceeds supported world dimensions");
  }
  return { particles: config.particleCount * PARTICLE_STRIDE, field: config.width * config.height * config.depth * 4 };
}

function validateMetadata(meta: Metadata): void {
  if (!meta || meta.magic !== magic || (![1,2,3,4,5,6,7].includes(meta.version)) || typeof meta.ecologyPresent !== "boolean" || (meta.version >= 2 && meta.version <= 4 && typeof meta.metabolismPresent !== "boolean") || (meta.version === 1 && meta.metabolismPresent === true) || (meta.version >= 3 && meta.version <= 4 && (meta.lineagePresent !== true || meta.metabolismPresent !== true)) || (meta.version < 3 && meta.lineagePresent === true) || (meta.version === 4 && meta.activityPresent !== true) || (meta.version < 4 && meta.activityPresent === true) || (meta.version === 5 && meta.portalStatePresent !== true) || (meta.version === 6 && (meta.genomePresent !== true || meta.activityPresent !== true || meta.lineagePresent !== true || meta.metabolismPresent !== true)) || (meta.version < 6 && meta.genomePresent === true) || (meta.version === 7 && (meta.contactsPresent !== true || meta.lineagePresent !== true || meta.metabolismPresent !== true)) || (meta.version < 7 && meta.contactsPresent === true) || (meta.version < 5 && meta.portalStatePresent === true) || (meta.lineagePresent && !meta.metabolismPresent) || (meta.activityPresent && !meta.lineagePresent) ||
      !meta.controls || typeof meta.controls !== "object" ||
      !integer(meta.timestep, 0, 0xffffffff) ||
      !Number.isFinite(meta.simulationTime) || meta.simulationTime < 0 ||
      !Number.isFinite(meta.accumulator) || meta.accumulator < 0 || meta.accumulator >= 1 ||
      !Number.isFinite(meta.renderLerpT) || meta.renderLerpT < 0 || meta.renderLerpT > 1 ||
      !integer(meta.morphStepsRemaining, 0, 0xffffffff)) {
    throw new Error("Invalid or unsupported world snapshot");
  }
  dimensions(meta.config);
}

export function validateWorldState(state: WorldState, skipFiniteScan = false): void {
  const sizes = dimensions(state.config);
  if (state.particles.length !== sizes.particles || state.previousParticles.length !== sizes.particles ||
      state.ids.length !== state.config.particleCount || state.field.length !== sizes.field ||
      state.previousField.length !== sizes.field || (state.ecology && state.ecology.length !== sizes.field)) {
    throw new Error("World snapshot buffer sizes do not match configuration");
  }
  // The per-float finite scan dominates encode cost at large world sizes (up to
  // maxLiveParticles * PARTICLE_STRIDE floats per buffer). Encode snapshots come from
  // trusted GPU-origin state and decode re-validates untrusted input, so encode skips it.
  if (!skipFiniteScan) {
    for (const values of [state.particles, state.previousParticles, state.field, state.previousField, state.ecology]) {
      if (values) for (const value of values) {
        if (!Number.isFinite(value)) throw new Error("World snapshot contains non-finite simulation data");
      }
    }
  }
  if (state.metabolism) {
    if (!state.config.metabolism?.enabled || state.metabolism.energy.length !== state.config.particleCount || state.metabolism.food.length !== sizes.field / 4) throw new Error("Invalid metabolism snapshot dimensions or settings");
    for (const values of [state.metabolism.energy, state.metabolism.food]) for (const value of values) if (value > RESOURCE_UNIT) throw new Error("Metabolism snapshot exceeds resource capacity");
    const activity = state.metabolism.activity;
    if (activity && (!state.metabolism.lineage || activity.length !== state.config.particleCount || activity.some(value => value !== 0 && (value < MIN_ACTIVITY || value > MAX_ACTIVITY)))) throw new Error("Invalid inherited activity snapshot");
    const contacts=state.metabolism.contacts;
    if(contacts){
      const lineage=state.metabolism.lineage;
      if(!((state.config.metabolism.contactBondStrength??0)>0)||!lineage||contacts.length!==state.config.particleCount*CONTACT_WORDS)throw new Error('Invalid contact bond snapshot dimensions');
      for(let i=0;i<contacts.length;i+=CONTACT_WORDS){
        const partner: number = contacts[i + 1];
        if(!partner)continue;
        const j=(partner-1)*CONTACT_WORDS;
        if(j===i||j>=contacts.length||contacts[i]!==lineage[i]||contacts[i+2]!==lineage[j]||!state.metabolism.energy[i/CONTACT_WORDS]||!state.metabolism.energy[j/CONTACT_WORDS]||contacts[j]!==contacts[i+2]||contacts[j+1]!==i/CONTACT_WORDS+1||contacts[j+2]!==contacts[i])throw new Error('Invalid reciprocal contact bond');
      }
    }
    const genome=state.metabolism.genome;
    if(genome){
      if(!state.config.metabolism.behavioralGenomes||!state.metabolism.lineage||!state.metabolism.activity||genome.length!==state.config.particleCount*GENOME_WORDS)throw new Error('Invalid behavioral genome snapshot dimensions');
      const memory=new Float32Array(genome.buffer,genome.byteOffset,genome.length);
      for(let i=0;i<genome.length;i+=GENOME_WORDS){
        if(genome[i]!==0 && genome[i]!==state.metabolism.lineage[i])throw new Error('Behavioral genome lifetime mismatch');
        if(!Number.isFinite(memory[i+3])||memory[i+3]<0||memory[i+3]>1)throw new Error('Invalid sensor memory');
      }
    }
    const lineage = state.metabolism.lineage;
    if (lineage) {
      if (lineage.length !== state.config.particleCount * LINEAGE_WORDS) throw new Error("Invalid lineage snapshot dimensions");
      for (let i = 0; i < lineage.length; i += LINEAGE_WORDS) {
        const [serial, parent, parentSerial, generation] = lineage.subarray(i, i + LINEAGE_WORDS);
        if (parent > state.config.particleCount || parent === i / LINEAGE_WORDS + 1 || (parent === 0 && (parentSerial !== 0 || generation !== 0)) || (parent !== 0 && (!serial || !parentSerial || !generation))) throw new Error("Invalid lineage record");
      }
    }
  }
  if (state.portalState && (!hasTimedPortals(state.config.worldForces) || state.portalState.length !== state.config.particleCount*2 || state.portalState.some((n,i)=>i%2===0 && n>MAX_PORTAL_COOLDOWN_TICKS))) throw new Error("Invalid portal state");
  const seen = new Uint8Array(state.ids.length);
  for (const id of state.ids) {
    if (id >= seen.length || seen[id]) throw new Error("World snapshot contains invalid particle IDs");
    seen[id] = 1;
  }
}

function bytes(values: Float32Array | Uint32Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(values.buffer as ArrayBuffer, values.byteOffset, values.byteLength);
}

export function encodeWorldSnapshot(snapshot: WorldSnapshot): Blob {
  const { state, controls } = snapshot;
  const { particles, previousParticles, ids, field, previousField, ecology, metabolism, portalState, ...rest } = state;
  const metadata: Metadata = { ...rest, magic, version: metabolism?.contacts ? 7 : metabolism?.genome ? 6 : portalState ? 5 : metabolism?.activity ? 4 : metabolism?.lineage ? 3 : metabolism ? 2 : 1, controls, ecologyPresent: ecology !== null, ...(metabolism ? { metabolismPresent: true } : {}), ...(metabolism?.lineage ? { lineagePresent: true } : {}), ...(metabolism?.activity ? { activityPresent: true } : {}), ...(portalState ? { portalStatePresent: true } : {}), ...(metabolism?.genome?{genomePresent:true}:{}), ...(metabolism?.contacts?{contactsPresent:true}:{}) };
  validateMetadata(metadata);
  validateWorldState(state, true);
  const header = new TextEncoder().encode(JSON.stringify(metadata));
  if (header.length > headerLimit) throw new Error("Snapshot header too large");
  const prefix = new ArrayBuffer(4);
  new DataView(prefix).setUint32(0, header.length, true);
  return new Blob([prefix, header, bytes(particles), bytes(previousParticles), bytes(ids), bytes(field), bytes(previousField), ...(ecology ? [bytes(ecology)] : []), ...(metabolism ? [bytes(metabolism.energy), bytes(metabolism.food)] : []), ...(metabolism?.lineage ? [bytes(metabolism.lineage)] : []), ...(metabolism?.activity ? [bytes(metabolism.activity)] : []), ...(portalState ? [bytes(portalState)] : []), ...(metabolism?.genome?[bytes(metabolism.genome)]:[]), ...(metabolism?.contacts?[bytes(metabolism.contacts)]:[])], { type: "application/octet-stream" });
}

export async function decodeWorldSnapshot(blob: Blob): Promise<WorldSnapshot> {
  if (blob.size < 4) throw new Error("Truncated world snapshot");
  const length = new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0, true);
  if (length === 0 || length > headerLimit || 4 + length > blob.size) throw new Error("Invalid snapshot header size");
  const meta = JSON.parse(await blob.slice(4, 4 + length).text()) as Metadata;
  validateMetadata(meta);
  const sizes = dimensions(meta.config);
  const expected = 4 + length + (sizes.particles * 2 + meta.config.particleCount + sizes.field * (meta.ecologyPresent ? 3 : 2) + (meta.metabolismPresent ? meta.config.particleCount + sizes.field / 4 : 0) + (meta.lineagePresent ? meta.config.particleCount * LINEAGE_WORDS : 0) + (meta.activityPresent ? meta.config.particleCount : 0) + (meta.portalStatePresent ? meta.config.particleCount*2 : 0) + (meta.genomePresent?meta.config.particleCount*GENOME_WORDS:0) + (meta.contactsPresent?meta.config.particleCount*CONTACT_WORDS:0)) * 4;
  if (blob.size !== expected) throw new Error("World snapshot length mismatch");
  let offset = 4 + length;
  const read = async (count: number) => {
    const end = offset + count * 4;
    const buffer = await blob.slice(offset, end).arrayBuffer();
    offset = end;
    return buffer;
  };
  const state: WorldState = {
    config: meta.config, timestep: meta.timestep, simulationTime: meta.simulationTime, accumulator: meta.accumulator,
    renderLerpT: meta.renderLerpT, morphStepsRemaining: meta.morphStepsRemaining,
    particles: new Float32Array(await read(sizes.particles)),
    previousParticles: new Float32Array(await read(sizes.particles)),
    ids: new Uint32Array(await read(meta.config.particleCount)),
    field: new Float32Array(await read(sizes.field)),
    previousField: new Float32Array(await read(sizes.field)),
    ecology: meta.ecologyPresent ? new Float32Array(await read(sizes.field)) : null
  };
  if (meta.metabolismPresent) state.metabolism = { energy: new Uint32Array(await read(meta.config.particleCount)), food: new Uint32Array(await read(sizes.field / 4)) };
  if (meta.lineagePresent && state.metabolism) state.metabolism.lineage = new Uint32Array(await read(meta.config.particleCount * LINEAGE_WORDS));
  if (meta.activityPresent && state.metabolism) state.metabolism.activity = new Uint32Array(await read(meta.config.particleCount));
  if(meta.portalStatePresent)state.portalState=new Uint32Array(await read(meta.config.particleCount*2));
  if(meta.genomePresent && state.metabolism)state.metabolism.genome=new Uint32Array(await read(meta.config.particleCount*GENOME_WORDS));
  if(meta.contactsPresent&&state.metabolism)state.metabolism.contacts=new Uint32Array(await read(meta.config.particleCount*CONTACT_WORDS));
  validateWorldState(state);
  return { state, controls: meta.controls };
}
