export type SensorVector = [number,number,number];
export type SensorTap = { label: "Left" | "Right" | "Up" | "Down"; position: SensorVector; density: number; signal: SensorVector };
export type ParticleSensorReading = {
  id: number; tick: number; position: SensorVector; cohort: number; velocity: SensorVector;
  localRate: number; authoredRule: boolean; force: SensorVector; strafe: SensorVector; sensorScaling: number;
  taps: SensorTap[]; rule: { frequency: number[]; amplitude: number[] }[];
};

export const SENSOR_PROBE_FLOATS = 128;
const tapLabels = ["Left","Right","Up","Down"] as const;

export function decodeSensorReading(id: number, tick: number, data: Float32Array): ParticleSensorReading | null {
  if (data.length !== SENSOR_PROBE_FLOATS || data[3] <= 0) return null;
  if (!data.every(Number.isFinite)) throw new Error("Nonfinite particle sensor response");
  const vec = (word: number): SensorVector => [data[word*4],data[word*4+1],data[word*4+2]];
  return {
    id,tick,position:vec(0),cohort:data[3]-1,velocity:vec(1),localRate:data[7],
    force:vec(2),authoredRule:data[11]>0,strafe:vec(3),sensorScaling:data[15],
    taps:tapLabels.map((label,i) => ({label,position:vec(4+i),density:data[(4+i)*4+3],signal:vec(8+i)})),
    rule:Array.from({length:10},(_,i) => ({frequency:Array.from(data.subarray((12+i*2)*4,(13+i*2)*4)),amplitude:Array.from(data.subarray((13+i*2)*4,(14+i*2)*4))}))
  };
}

export function sensorProbeSource(base: string, angleIndex: number, distanceIndex: number, gainIndex: number, forceIndex: number, genomes = false): string {
  return base + `
struct SensorTarget { id: u32, pad0: u32, motion_rate: f32, pad1: u32 }
@group(0) @binding(9) var<storage, read_write> sensor_result: array<vec4f>;
@group(0) @binding(10) var<uniform> sensor_target: SensorTarget;

@compute @workgroup_size(256)
fn inspect_particle_sensors(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= config.active_particle_count || particle_ids[i] != sensor_target.id) { return; }
  let particle = particles_in[i];
  if (particle.pos_cohort.w < 0.0) { return; }
  let cohort = floor(particle.pos_cohort.w);
  let offset = cohort_rule_offset(cohort,config);
  var rate = sensor_target.motion_rate;
  if (config.world_time_count > 0u) { rate *= local_particle_time_rate(particle.pos_cohort.xyz,config); }
  let time_scale = sim_time_scale(config) * rate;
  var rule = load_config_rule(offset);
  if (offset == 0u) {
    if (all(rule.centers[0].frequency == vec4f(0.0)) && all(rule.centers[5].amplitude == vec4f(0.0))) { rule = generate_random_centers(config.rule_seed + cohort); }
    rule = mutate_rule(rule,config.mutation_scale*time_scale,config.rule_seed+cohort);
  }
  ${genomes?`let genome=behavioral_genomes[particle_ids[i]-config.particle_offset];
  rule=genome_rule(rule,genome);`:''}
  let frame = build_frame(orientation_axis(particle.pos_cohort.xyz,particle.vel_id.xyz,config));
  let forward = frame[0];
  let left = frame[1];
  let up = frame[2];
  let angle = cohort_trait(offset,${angleIndex}u,config.sensor_angle)*PI;
  let dist = cohort_trait(offset,${distanceIndex}u,config.sensor_distance)*0.01 ${genomes?'*genome_trait(genome,0u)':''};
  let gain = 19.4275*cohort_trait(offset,${gainIndex}u,config.sensor_gain) ${genomes?'*adapted_sensor_gain(genome,genome_settings.x)':''};
  let positions = array<vec3f,4>(
    particle.pos_cohort.xyz+rotate_sensor(forward,left,angle,dist),
    particle.pos_cohort.xyz+rotate_sensor(forward,left,-angle,dist),
    particle.pos_cohort.xyz+rotate_sensor(forward,up,angle,dist),
    particle.pos_cohort.xyz+rotate_sensor(forward,up,-angle,dist)
  );
  var taps: array<vec3f,4>;
  for (var j = 0u; j < 4u; j++) {
    let raw = sample_field(positions[j]);
    taps[j] = raw.xyz*gain;
    sensor_result[4u+j] = vec4f(positions[j],raw.w);
    sensor_result[8u+j] = vec4f(taps[j],0.0);
  }
  let horizontal = calculate_plane_behavior(taps[0],taps[1],forward,left,rule,config);
  let vertical = calculate_plane_behavior(taps[2],taps[3],forward,up,rule,config);
  let force_gain = cohort_trait(offset,${forceIndex}u,config.global_force_mult);
  sensor_result[0] = vec4f(particle.pos_cohort.xyz,cohort+1.0);
  sensor_result[1] = vec4f(particle.vel_id.xyz,rate);
  sensor_result[2] = vec4f((horizontal.force+vertical.force)*0.5*force_gain/200.0,select(0.0,1.0,offset!=0u));
  sensor_result[3] = vec4f((horizontal.strafe+vertical.strafe)*0.5*force_gain/10.0,gain);
  for (var j=0u;j<10u;j++) {
    sensor_result[12u+j*2u] = rule.centers[j].frequency;
    sensor_result[13u+j*2u] = rule.centers[j].amplitude;
  }
}
`;
}
