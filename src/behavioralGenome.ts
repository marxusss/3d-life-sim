export const GENOME_WORDS = 4;
export const NEUTRAL_GENES = 0x80808080;
export type BehavioralGenome = {
  seed:number; sensorRange:number; sensorGain:number; emission:number; ruleVariation:number; sensorMemory:number
};
export function decodeBehavioralGenome(words:Uint32Array,offset:number):BehavioralGenome|null {
  if(offset<0||offset+GENOME_WORDS>words.length||words[offset]===0)return null;
  const packed=words[offset+2];
  const trait=(i:number)=>((packed>>>(i*8)&255)-128)/256+1;
  const memory=new Float32Array(words.buffer,words.byteOffset,words.length)[offset+3];
  if(!Number.isFinite(memory)||memory<0||memory>1)throw new Error("Invalid sensor memory");
  return {seed:words[offset+1],sensorRange:trait(0),sensorGain:trait(1),emission:trait(2),ruleVariation:((packed>>>24)-128)/128,sensorMemory:memory};
}
export const genomeTraitShader=`
fn genome_trait(record:vec4u,index:u32)->f32 {
  if(record.x==0u){return 1.0;}
  return 1.0+(f32((record.z>>(index*8u))&255u)-128.0)/256.0;
}
`;
export const genomeBehaviorShader=`
${genomeTraitShader}
fn genome_hash(n:u32)->u32{
  let state=n*747796405u+2891336453u;
  let word=((state>>((state>>28u)+4u))^state)*277803737u;
  return (word>>22u)^word;
}
fn genome_variation(record:vec4u,index:u32)->vec4f {
  if(record.x==0u){return vec4f(0.0);}
  let scale=(f32(record.z>>24u)-128.0)/128.0;
  let key=genome_hash(record.y^genome_hash(index));
  return (vec4f(f32(key&255u),f32((key>>8u)&255u),f32((key>>16u)&255u),f32(key>>24u))/127.5-1.0)*scale;
}
fn genome_rule(base:Rule,record:vec4u)->Rule {
  if(record.x==0u||(record.z>>24u)==128u){return base;}
  var result=base;
  for(var i=0u;i<10u;i++){
    result.centers[i].frequency=clamp(base.centers[i].frequency+genome_variation(record,i*2u),vec4f(-16.0),vec4f(16.0));
    result.centers[i].amplitude=clamp(base.centers[i].amplitude+genome_variation(record,i*2u+1u)*0.25,vec4f(-16.0),vec4f(16.0));
  }
  return result;
}
fn adapted_sensor_gain(record:vec4u,adaptation:f32)->f32{
  let memory=select(0.0,clamp(bitcast<f32>(record.w),0.0,1.0),record.x!=0u);
  return genome_trait(record,1u)/(1.0+adaptation*memory);
}
`;
