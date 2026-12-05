import type { Ray } from "./cameraTracking";

export type ParticlePick = {
  id: number;
  cohort: number;
  position: [number, number, number];
  velocity: [number, number, number];
  hue: number;
  distance: number;
};

export type PickChunk = { current: GPUBuffer; previous: GPUBuffer; ids: GPUBuffer; count: number };

const groupSize = 256;
const resultWords = 12;
const noHit = 0xffffffff;
const pipelines = new WeakMap<GPUDevice, Promise<[GPUComputePipeline, GPUComputePipeline]>>();

const shader = `
struct Particle { pos_cohort: vec4f, vel_hue: vec4f }
struct Params {
  origin: vec4f,
  direction: vec4f,
  lerp_t: f32,
  snap_distance: f32,
  cohort: u32,
  particle_id: u32,
  groups: u32,
  count: u32,
  lookup_only: u32,
  pad1: u32,
}
@group(0) @binding(0) var<storage, read> current: array<Particle>;
@group(0) @binding(1) var<storage, read> previous: array<Particle>;
@group(0) @binding(2) var<storage, read> ids: array<u32>;
@group(0) @binding(3) var<uniform> params: Params;
@group(0) @binding(4) var<storage, read_write> candidates: array<vec2u>;
@group(0) @binding(5) var<storage, read_write> result: array<u32>;
var<workgroup> winners: array<vec2u, ${groupSize}>;
const MISS = vec2u(0xffffffffu);

fn better(a: vec2u, b: vec2u) -> vec2u {
  if (b.x < a.x || (b.x == a.x && b.y < a.y)) { return b; }
  return a;
}

fn reduce_group(lane: u32, candidate: vec2u) {
  winners[lane] = candidate;
  workgroupBarrier();
  var stride = ${groupSize / 2}u;
  loop {
    if (lane < stride) { winners[lane] = better(winners[lane], winners[lane + stride]); }
    workgroupBarrier();
    if (stride == 1u) { break; }
    stride /= 2u;
  }
}

fn displayed_position(i: u32) -> vec3f {
  let now = current[i].pos_cohort.xyz;
  let old = previous[i].pos_cohort.xyz;
  let delta = now - old;
  if (any(abs(delta) > vec3f(1.0)) || length(delta) > params.snap_distance) { return now; }
  return mix(old, now, params.lerp_t);
}

@compute @workgroup_size(${groupSize})
fn scan(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  let i = gid.x;
  var candidate = MISS;
  if (i < params.count && current[i].pos_cohort.w >= 0.0) {
    let cohort = u32(floor(current[i].pos_cohort.w));
    if ((params.cohort == 0u || cohort + 1u == params.cohort) &&
        (params.particle_id == 0u || ids[i] + 1u == params.particle_id)) {
      if (params.lookup_only == 1u) {
        candidate = vec2u(bitcast<u32>(1.0), i);
      } else {
      let delta = displayed_position(i) - params.origin.xyz;
      let t = dot(delta, params.direction.xyz);
      let perpendicular = delta - t * params.direction.xyz;
      let radius = t * params.origin.w;
      if (t > 0.0 && dot(perpendicular, perpendicular) <= radius * radius) {
        candidate = vec2u(bitcast<u32>(t), i);
      }
      }
    }
  }
  reduce_group(lane, candidate);
  if (lane == 0u) { candidates[group.x] = winners[0]; }
}

@compute @workgroup_size(${groupSize})
fn finish(@builtin(local_invocation_index) lane: u32) {
  var candidate = MISS;
  for (var i = lane; i < params.groups; i += ${groupSize}u) {
    candidate = better(candidate, candidates[i]);
  }
  reduce_group(lane, candidate);
  if (lane == 0u) {
    let winner = winners[0];
    result[0] = winner.x;
    if (winner.x != MISS.x) {
      let i = winner.y;
      let p = current[i];
      let position = displayed_position(i);
      result[1] = ids[i];
      result[2] = u32(floor(p.pos_cohort.w));
      result[3] = i;
      result[4] = bitcast<u32>(position.x);
      result[5] = bitcast<u32>(position.y);
      result[6] = bitcast<u32>(position.z);
      result[7] = bitcast<u32>(p.vel_hue.x);
      result[8] = bitcast<u32>(p.vel_hue.y);
      result[9] = bitcast<u32>(p.vel_hue.z);
      result[10] = bitcast<u32>(p.vel_hue.w);
    }
  }
}
`;

function getPipelines(device: GPUDevice): Promise<[GPUComputePipeline, GPUComputePipeline]> {
  let pending = pipelines.get(device);
  if (!pending) {
    const module = device.createShaderModule({ code: shader });
    const layout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } }
    ] });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    pending = Promise.all([
      device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint: "scan" } }),
      device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint: "finish" } })
    ]);
    pipelines.set(device, pending);
    pending.catch(() => pipelines.delete(device));
  }
  return pending;
}

export async function pickGpuParticle(device: GPUDevice, chunks: PickChunk[], ray: Ray, cone: number, lerp: number, cohort: number | null, particleId: number | null, snapDistance: number, lookupOnly = false): Promise<ParticlePick | null> {
  if (!chunks.length || (lookupOnly && particleId === null)) return null;
  const [scan, finish] = await getPipelines(device);
  const allocated: GPUBuffer[] = [];
  const allocate = (size: number, usage: GPUBufferUsageFlags) => {
    const buffer = device.createBuffer({ size, usage });
    allocated.push(buffer);
    return buffer;
  };
  try {
    const stride = resultWords * 4;
    const staging = allocate(chunks.length * stride, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const encoder = device.createCommandEncoder();
    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index];
      const groups = Math.ceil(chunk.count / groupSize);
      const params = new ArrayBuffer(64);
      const f = new Float32Array(params);
      const u = new Uint32Array(params);
      f.set(ray.origin, 0); f[3] = cone;
      f.set(ray.direction, 4); f[8] = lerp; f[9] = snapDistance;
      u[10] = cohort === null ? 0 : cohort + 1;
      u[11] = particleId === null ? 0 : particleId + 1;
      u[12] = groups; u[13] = chunk.count; u[14] = lookupOnly ? 1 : 0;
      const uniform = allocate(params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      device.queue.writeBuffer(uniform, 0, params);
      const candidates = allocate(groups * 8, GPUBufferUsage.STORAGE);
      const result = allocate(stride, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const bind = device.createBindGroup({ layout: scan.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: chunk.current } }, { binding: 1, resource: { buffer: chunk.previous } },
        { binding: 2, resource: { buffer: chunk.ids } }, { binding: 3, resource: { buffer: uniform } },
        { binding: 4, resource: { buffer: candidates } }, { binding: 5, resource: { buffer: result } }
      ] });
      const first = encoder.beginComputePass();
      first.setPipeline(scan); first.setBindGroup(0, bind); first.dispatchWorkgroups(groups); first.end();
      const second = encoder.beginComputePass();
      second.setPipeline(finish); second.setBindGroup(0, bind); second.dispatchWorkgroups(1); second.end();
      encoder.copyBufferToBuffer(result, 0, staging, index * stride, stride);
    }
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const data = staging.getMappedRange();
    const u = new Uint32Array(data);
    const f = new Float32Array(data);
    let best: ParticlePick | null = null;
    for (let i = 0; i < u.length; i += resultWords) {
      if (u[i] === noHit || !Number.isFinite(f[i]) || f[i] <= 0) continue;
      if (!best || f[i] < best.distance || (f[i] === best.distance && u[i + 1] < best.id)) {
        best = { distance: f[i], id: u[i + 1], cohort: u[i + 2], position: [f[i + 4], f[i + 5], f[i + 6]], velocity: [f[i + 7], f[i + 8], f[i + 9]], hue: f[i + 10] };
      }
    }
    staging.unmap();
    return best;
  } finally {
    for (const buffer of allocated) buffer.destroy();
  }
}
