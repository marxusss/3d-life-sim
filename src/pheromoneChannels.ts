export const PHEROMONE_CHANNELS = 4;
export const PHEROMONE_COHORTS = 128;
export const PHEROMONE_WORDS = 8 + PHEROMONE_COHORTS*8;
export type ChannelVector = [number,number,number,number];
export type PheromoneRule = { cohort:number; emission:ChannelVector; response:ChannelVector };
export type PheromoneConfig = { enabled:boolean; persistence:ChannelVector; brushChannel:number; rules:PheromoneRule[] };
const zeros=():ChannelVector=>[0,0,0,0];
export const defaultPheromones:PheromoneConfig={enabled:false,persistence:[0.9,0.9,0.9,0.9],brushChannel:0,rules:[]};
function vector(value:unknown,fallback:ChannelVector,lo:number,hi:number):ChannelVector {
  return Array.from({length:4},(_,i)=>{
    const v=Array.isArray(value)?value[i]:undefined;
    return typeof v==="number"&&Number.isFinite(v)?Math.fround(Math.max(lo,Math.min(hi,v))):fallback[i];
  }) as ChannelVector;
}
export function sanitizePheromones(value:unknown):PheromoneConfig {
  const s=value&&typeof value==="object"?value as Partial<PheromoneConfig>:{};
  const rules=new Map<number,PheromoneRule>();
  if(Array.isArray(s.rules))for(const r of s.rules){
    if(!r||!Number.isInteger(r.cohort)||r.cohort<0||r.cohort>=PHEROMONE_COHORTS)continue;
    rules.set(r.cohort,{cohort:r.cohort,emission:vector(r.emission,zeros(),0,2),response:vector(r.response,zeros(),-1,1)});
  }
  return {enabled:s.enabled===true,persistence:vector(s.persistence,defaultPheromones.persistence,0,1),brushChannel:Number.isInteger(s.brushChannel)?Math.max(0,Math.min(3,s.brushChannel!)):0,rules:[...rules.values()].sort((a,b)=>a.cohort-b.cohort)};
}
export function packPheromones(value:unknown):Float32Array {
  const settings=sanitizePheromones(value),data=new Float32Array(PHEROMONE_WORDS);
  data[0]=Number(settings.enabled);
  data[1]=settings.brushChannel;
  data.set(settings.persistence,4);
  for(const rule of settings.rules){
    data.set(rule.emission,8+rule.cohort*8);
    data.set(rule.response,12+rule.cohort*8);
  }
  return data;
}
export const pheromoneUniformSource=`
struct PheromoneRule { emission:vec4f, response:vec4f }
struct PheromoneConfig { settings:vec4f, persistence:vec4f, rules:array<PheromoneRule,128> }
`;
