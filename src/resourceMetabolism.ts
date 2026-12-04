export const RESOURCE_UNIT = 65536;

export type MetabolismConfig = {
  enabled: boolean;
  initialFood: number;
  initialEnergy: number;
  basalCost: number;
  movementCost: number;
  intake: number;
  replenishment: number;
};

export type MetabolismState = { energy: Uint32Array; food: Uint32Array };

export const defaultMetabolism: MetabolismConfig = {
  enabled: false, initialFood: 1, initialEnergy: 0.5, basalCost: 0.005, movementCost: 0.2, intake: 0.02, replenishment: 0.001
};

export function sanitizeMetabolism(value: unknown): MetabolismConfig {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const bounded = (key: keyof Omit<MetabolismConfig, "enabled">, max = 1) => {
    const n = source[key];
    return typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : defaultMetabolism[key];
  };
  return { enabled: source.enabled === true, initialFood: bounded("initialFood"), initialEnergy: bounded("initialEnergy"), basalCost: bounded("basalCost"), movementCost: bounded("movementCost", 4), intake: bounded("intake"), replenishment: bounded("replenishment") };
}

export function resourceUnits(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * RESOURCE_UNIT);
}

export function resourceShare(food: number, occupants: number, intake: number, room: number): number {
  return occupants > 0 ? Math.min(Math.floor(food / occupants), intake, room) : 0;
}

type Dimensions = { width: number; height: number; depth: number; particleCount: number };
type Chunk = { current: GPUBuffer; previous: GPUBuffer; ids: GPUBuffer; count: number };

const shader = /* wgsl */ `
const CAPACITY = ${RESOURCE_UNIT}u;
struct Particle { pos_cohort: vec4f, vel_id: vec4f }
struct Params {
  width: u32, height: u32, depth: u32, count: u32,
  initial_energy: u32, basal_cost: u32, intake: u32, replenishment: u32,
  movement_cost: f32, elapsed: f32, pad_a: u32, pad_b: u32,
}
@group(0) @binding(0) var<storage, read_write> agents: array<Particle>;
@group(0) @binding(1) var<storage, read> old_agents: array<Particle>;
@group(0) @binding(2) var<storage, read> identities: array<u32>;
@group(0) @binding(3) var<storage, read_write> energy_by_id: array<u32>;
@group(0) @binding(4) var<storage, read_write> food_grid: array<u32>;
@group(0) @binding(5) var<storage, read_write> voxel_counts: array<atomic<u32>>;
@group(0) @binding(6) var<uniform> params: Params;

fn food_cell(position: vec3f) -> u32 {
  let dims = vec3u(params.width, params.height, params.depth);
  let cell = vec3u(clamp((position + vec3f(1.0)) * 0.5 * vec3f(dims), vec3f(0.0), vec3f(dims) - vec3f(1.0)));
  return (cell.z * params.height + cell.y) * params.width + cell.x;
}

@compute @workgroup_size(256)
fn count_agents(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.count || agents[i].pos_cohort.w < 0.0) { return; }
  atomicAdd(&voxel_counts[food_cell(agents[i].pos_cohort.xyz) * 2u], 1u);
}

@compute @workgroup_size(256)
fn feed_agents(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= params.count) { return; }
  let identity = identities[i];
  if (agents[i].pos_cohort.w < 0.0) { energy_by_id[identity] = 0u; return; }
  var stored = energy_by_id[identity];
  if (stored == 0u || old_agents[i].pos_cohort.w < 0.0) { stored = params.initial_energy; }
  let movement = u32(round(clamp(length(agents[i].vel_id.xyz) * params.movement_cost * params.elapsed, 0.0, 1.0) * f32(CAPACITY)));
  let drain = min(CAPACITY, params.basal_cost + movement);
  let remaining = stored - min(stored, drain);
  let cell = food_cell(agents[i].pos_cohort.xyz);
  let occupants = max(1u, atomicLoad(&voxel_counts[cell * 2u]));
  let share = min(food_grid[cell] / occupants, min(params.intake, CAPACITY - remaining));
  if (share > 0u) { atomicAdd(&voxel_counts[cell * 2u + 1u], share); }
  let next_energy = remaining + share;
  energy_by_id[identity] = next_energy;
  if (next_energy == 0u) {
    agents[i].pos_cohort.w = -1.0;
    agents[i].vel_id = vec4f(0.0);
  }
}

@compute @workgroup_size(256)
fn replenish_food(@builtin(global_invocation_id) gid: vec3u) {
  let cell = gid.x;
  if (cell >= params.width * params.height * params.depth) { return; }
  let consumed = atomicLoad(&voxel_counts[cell * 2u + 1u]);
  let stock = food_grid[cell];
  food_grid[cell] = min(CAPACITY, stock - min(stock, consumed) + params.replenishment);
}
`;

export class ResourceMetabolism {
  private readonly energy: GPUBuffer;
  private readonly food: GPUBuffer;
  private readonly counts: GPUBuffer;
  private readonly uniforms: GPUBuffer[];
  private readonly fieldUniform: GPUBuffer;
  private countPipeline!: GPUComputePipeline;
  private feedPipeline!: GPUComputePipeline;
  private replenishPipeline!: GPUComputePipeline;
  private readonly voxelCount: number;
  private groups: { current: GPUBuffer; previous: GPUBuffer; ids: GPUBuffer; count: GPUBindGroup; feed: GPUBindGroup }[][] = [];
  private replenishGroup?: GPUBindGroup;

  private constructor(private readonly device: GPUDevice, private readonly dims: Dimensions, chunks: number, settings: MetabolismConfig) {
    this.voxelCount = dims.width * dims.height * dims.depth;
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.energy = device.createBuffer({ size: dims.particleCount * 4, usage });
    this.food = device.createBuffer({ size: this.voxelCount * 4, usage, mappedAtCreation: true });
    new Uint32Array(this.food.getMappedRange()).fill(resourceUnits(settings.initialFood));
    this.food.unmap();
    this.counts = device.createBuffer({ size: this.voxelCount * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.uniforms = Array.from({ length: chunks }, () => device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
    this.fieldUniform = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  static async create(device: GPUDevice, dims: Dimensions, chunks: number, settings: MetabolismConfig): Promise<ResourceMetabolism> {
    const result = new ResourceMetabolism(device, dims, chunks, settings);
    try {
      const module = device.createShaderModule({ label: "resource metabolism", code: shader });
      [result.countPipeline, result.feedPipeline, result.replenishPipeline] = await Promise.all(
        ["count_agents", "feed_agents", "replenish_food"].map(entryPoint => device.createComputePipelineAsync({ label: entryPoint, layout: "auto", compute: { module, entryPoint } }))
      );
      return result;
    } catch (error) {
      result.destroy();
      throw error;
    }
  }

  private params(count: number, settings: MetabolismConfig, elapsed: number): Uint32Array {
    const data = new Uint32Array(12);
    data.set([this.dims.width, this.dims.height, this.dims.depth, count, resourceUnits(settings.initialEnergy), resourceUnits(settings.basalCost * elapsed), resourceUnits(settings.intake * elapsed), resourceUnits(settings.replenishment * elapsed)]);
    new Float32Array(data.buffer).set([settings.movementCost, elapsed], 8);
    return data;
  }

  private chunkGroups(chunk: Chunk, index: number) {
    const cached = this.groups[index] ?? (this.groups[index] = []);
    const existing = cached.find(g => g.current === chunk.current && g.previous === chunk.previous && g.ids === chunk.ids);
    if (existing) return existing;
    const binding = (index: number, buffer: GPUBuffer) => ({ binding: index, resource: { buffer } });
    const count = this.device.createBindGroup({ layout: this.countPipeline.getBindGroupLayout(0), entries: [binding(0, chunk.current), binding(5, this.counts), binding(6, this.uniforms[index])] });
    const feed = this.device.createBindGroup({ layout: this.feedPipeline.getBindGroupLayout(0), entries: [binding(0, chunk.current), binding(1, chunk.previous), binding(2, chunk.ids), binding(3, this.energy), binding(4, this.food), binding(5, this.counts), binding(6, this.uniforms[index])] });
    const entry = { current: chunk.current, previous: chunk.previous, ids: chunk.ids, count, feed };
    cached.push(entry);
    return entry;
  }

  encode(encoder: GPUCommandEncoder, chunks: Chunk[], settings: MetabolismConfig, elapsed: number): void {
    if (!settings.enabled || elapsed <= 0) return;
    for (const [i, chunk] of chunks.entries()) this.device.queue.writeBuffer(this.uniforms[i], 0, this.params(chunk.count, settings, elapsed));
    this.device.queue.writeBuffer(this.fieldUniform, 0, this.params(0, settings, elapsed));
    encoder.clearBuffer(this.counts);
    const groups = chunks.map((chunk, index) => this.chunkGroups(chunk, index));
    const count = encoder.beginComputePass({ label: "resource occupancy" });
    count.setPipeline(this.countPipeline);
    for (const [i, chunk] of chunks.entries()) {
      count.setBindGroup(0, groups[i].count);
      count.dispatchWorkgroups(Math.ceil(chunk.count / 256));
    }
    count.end();
    const feed = encoder.beginComputePass({ label: "resource consumption" });
    feed.setPipeline(this.feedPipeline);
    for (const [i, chunk] of chunks.entries()) {
      feed.setBindGroup(0, groups[i].feed);
      feed.dispatchWorkgroups(Math.ceil(chunk.count / 256));
    }
    feed.end();
    this.replenishGroup ??= this.device.createBindGroup({ layout: this.replenishPipeline.getBindGroupLayout(0), entries: [
      { binding: 4, resource: { buffer: this.food } }, { binding: 5, resource: { buffer: this.counts } }, { binding: 6, resource: { buffer: this.fieldUniform } }
    ] });
    const replenish = encoder.beginComputePass({ label: "resource replenishment" });
    replenish.setPipeline(this.replenishPipeline);
    replenish.setBindGroup(0, this.replenishGroup);
    replenish.dispatchWorkgroups(Math.ceil(this.voxelCount / 256));
    replenish.end();
  }

  async capture(): Promise<MetabolismState> {
    const read = async (buffer: GPUBuffer) => {
      const staging = this.device.createBuffer({ size: buffer.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      try {
        const encoder = this.device.createCommandEncoder();
        encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size);
        this.device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        return new Uint32Array(staging.getMappedRange().slice(0));
      } finally { staging.destroy(); }
    };
    const [energy, food] = await Promise.all([read(this.energy), read(this.food)]);
    return { energy, food };
  }

  restore(state: MetabolismState): void {
    if (state.energy.byteLength !== this.energy.size || state.food.byteLength !== this.food.size) throw new Error("Metabolism snapshot dimensions do not match");
    this.device.queue.writeBuffer(this.energy, 0, new Uint32Array(state.energy));
    this.device.queue.writeBuffer(this.food, 0, new Uint32Array(state.food));
  }

  destroy(): void {
    for (const buffer of [this.energy, this.food, this.counts, this.fieldUniform, ...this.uniforms]) buffer.destroy();
    this.groups = [];
    this.replenishGroup = undefined;
  }
}
