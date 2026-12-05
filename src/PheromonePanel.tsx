import { useState } from "react";
import { sanitizePheromones,type ChannelVector,type PheromoneConfig,type PheromoneRule } from "./pheromoneChannels";

export function PheromonePanel({settings,cohorts,update}:{settings:PheromoneConfig;cohorts:number;update:(value:PheromoneConfig)=>void}) {
  const [selected,setSelected]=useState(0);
  const cohort=Math.min(Math.max(0,cohorts-1),selected);
  const rule:PheromoneRule=settings.rules.find(r=>r.cohort===cohort)??{cohort,emission:[0,0,0,0],response:[0,0,0,0]};
  const setChannel=(key:"emission"|"response",index:number,value:number)=>{
    const values=[...rule[key]] as ChannelVector;
    values[index]=value;
    const changed:PheromoneRule={...rule,[key]:values};
    update(sanitizePheromones({...settings,rules:[...settings.rules.filter(r=>r.cohort!==cohort),changed]}));
  };
  return <div data-testid="pheromone-panel">
    <label><input type="checkbox" data-testid="custom-pheromones" checked={settings.enabled} onChange={e=>update({...settings,enabled:e.target.checked})}/> Independent pheromone channels</label>
    {settings.enabled&&<>
      <p>Custom channels replace the legacy species, predator, alarm and cyclic-chase field rules while enabled. The vector trail and food stock remain separate.</p>
      <label>Cohort<select value={cohort} onChange={e=>setSelected(Number(e.target.value))}>{Array.from({length:cohorts},(_,i)=><option key={i} value={i}>Cohort {i+1}</option>)}</select></label>
      {Array.from({length:4},(_,i)=><fieldset key={i}><legend>Channel {i+1}</legend>
        <label>Persistence<input type="range" min={0} max={1} step={0.01} value={settings.persistence[i]} onChange={e=>{const persistence=[...settings.persistence] as ChannelVector;persistence[i]=Number(e.target.value);update({...settings,persistence});}}/><output>{settings.persistence[i].toFixed(2)}</output></label>
        <label>Emission<input type="range" min={0} max={2} step={0.01} value={rule.emission[i]} onChange={e=>setChannel("emission",i,Number(e.target.value))}/><output>{rule.emission[i].toFixed(2)}</output></label>
        <label>Response (avoid / attract)<input type="range" min={-1} max={1} step={0.01} value={rule.response[i]} onChange={e=>setChannel("response",i,Number(e.target.value))}/><output>{rule.response[i].toFixed(2)}</output></label>
      </fieldset>)}
      <p>Use Paint Pheromone or Erase Pheromone with the selected brush channel. Zero emission and response mean no automatic interaction.</p>
    </>}
  </div>;
}
