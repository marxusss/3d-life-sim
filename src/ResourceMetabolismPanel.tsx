import { useState } from "react";
import { RESOURCE_UNIT, type MetabolismConfig } from "./resourceMetabolism";

import { appendPopulationSample, type MetabolismStats as Stats } from "./metabolismStatistics";
import { FoodSlicePanel } from "./FoodSlicePanel";
import type { FoodSlice, FoodSliceAxis } from "./foodSlice";
type Props = { settings: MetabolismConfig; update: (settings: MetabolismConfig) => void; inspect: () => Promise<Stats>; inspectFoodSlice: (axis: FoodSliceAxis, fraction: number) => Promise<FoodSlice & { tick: number }> };

const controls = [
  { key: "initialFood", label: "Initial food per voxel", max: 1, step: 0.01 },
  { key: "initialEnergy", label: "Starting energy", max: 1, step: 0.01 },
  { key: "basalCost", label: "Basal cost per tick", max: 1, step: 0.001 },
  { key: "movementCost", label: "Movement cost", max: 4, step: 0.01 },
  { key: "intake", label: "Maximum intake per tick", max: 1, step: 0.001 },
  { key: "replenishment", label: "Food regenerated per voxel per tick", max: 1, step: 0.001 }
] as const;

export function ResourceMetabolismPanel({ settings, update, inspect, inspectFoodSlice }: Props) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [history, setHistory] = useState<Stats[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <div data-testid="resource-metabolism-panel">
    <label><input type="checkbox" checked={settings.enabled} onChange={event => { setStats(null); setHistory([]); setError(""); update({ ...settings, enabled: event.target.checked }); }} />Enable resource metabolism</label>
    {settings.enabled && <>
      {controls.map(control => <label key={control.key}>{control.label}<input type="range" min={0} max={control.max} step={control.step} value={settings[control.key]} onChange={event => update({ ...settings, [control.key]: Number(event.target.value) })} /><output>{settings[control.key].toFixed(3)}</output></label>)}
      <label>Replenishment cycle depth<input type="range" min={0} max={1} step={0.01} value={settings.replenishmentCycleAmplitude ?? 0} onChange={event => update({ ...settings, replenishmentCycleAmplitude: Number(event.target.value) })} /><output>{((settings.replenishmentCycleAmplitude ?? 0)*100).toFixed(0)}%</output></label>
      {(settings.replenishmentCycleAmplitude ?? 0) > 0 && <>
        <label>Replenishment cycle period (ticks)<input type="number" min={2} step={1} value={settings.replenishmentCyclePeriod ?? 120} onChange={event => { const period = Number(event.target.value); if (Number.isSafeInteger(period) && period >= 2) update({ ...settings, replenishmentCyclePeriod: period }); }} /></label>
        <p>Global replenishment starts at its configured peak and varies periodically down to the selected trough. Regional sources and sinks remain independent.</p>
      </>}
      <label>Food diffusion<input type="range" min={0} max={1} step={0.01} value={settings.diffusion ?? 0} onChange={event => update({ ...settings, diffusion: Number(event.target.value) })} /><output>{(settings.diffusion ?? 0).toFixed(2)}</output></label>
      <label><input type="checkbox" checked={settings.reproduction === true} onChange={event => update({ ...settings, reproduction: event.target.checked })} />Enable energy-funded reproduction</label>
      {settings.reproduction && <>
        <label>Parent energy threshold<input type="range" min={0} max={1} step={0.01} value={settings.reproductionThreshold ?? 0.9} onChange={event => update({ ...settings, reproductionThreshold: Number(event.target.value) })} /><output>{(settings.reproductionThreshold ?? 0.9).toFixed(2)}</output></label>
        <label>Energy transferred to child<input type="range" min={0} max={1} step={0.01} value={settings.offspringEnergy ?? 0.3} onChange={event => update({ ...settings, offspringEnergy: Number(event.target.value) })} /><output>{(settings.offspringEnergy ?? 0.3).toFixed(2)}</output></label>
        <label>Mutation probability<input type="range" min={0} max={1} step={0.01} value={settings.mutationProbability ?? 0} onChange={event => update({ ...settings, mutationProbability: Number(event.target.value) })} /><output>{((settings.mutationProbability ?? 0) * 100).toFixed(0)}%</output></label>
        <label>Mutation magnitude<input type="range" min={0} max={1} step={0.01} value={settings.mutationMagnitude ?? 0.1} onChange={event => update({ ...settings, mutationMagnitude: Number(event.target.value) })} /><output>{(settings.mutationMagnitude ?? 0.1).toFixed(2)}</output></label>
        <p>Inherited metabolic activity scales both maximum food intake and basal energy cost. Mutations change activity within 0.5–1.5×. A zero mutation probability preserves the parental activity.</p>
        <p>Eligible parents share energy with a vacant slot, producing a child of the same cohort. No birth at full capacity. Slot pairing rotates each tick.</p>
      </>}
      <label><input type="checkbox" checked={settings.behavioralGenomes===true} onChange={event=>update({...settings,behavioralGenomes:event.target.checked})}/> Inherit individual behavioral genomes</label>
      {settings.behavioralGenomes&&<>
        {([{key:"genomeMutationProbability",label:"Behavior mutation probability",fallback:0},{key:"genomeMutationMagnitude",label:"Behavior mutation magnitude",fallback:0.1},{key:"sensorAdaptation",label:"Sensitivity adaptation to remembered density",fallback:0},{key:"sensorMemoryRetention",label:"Sensor memory retained per active tick",fallback:0.8}] as const).map(item=><label key={item.key}>{item.label}<input type="range" min={0} max={1} step={0.01} value={settings[item.key]??item.fallback} onChange={event=>update({...settings,[item.key]:Number(event.target.value)})}/><output>{(settings[item.key]??item.fallback).toFixed(2)}</output></label>)}
        <p>Each lifetime inherits sensor range, gain, trail emission and a seeded Fourier-rule variation. Mutation changes these genes independently of the cohort. Remembered density adjusts sensitivity; offspring begin with empty memory. Disabling genomes discards individual genes.</p>
      </>}
      <label>Dormancy energy threshold<input type="range" min={0} max={1} step={0.01} value={settings.dormancyThreshold ?? 0} onChange={event => update({ ...settings, dormancyThreshold: Number(event.target.value) })} /><output>{((settings.dormancyThreshold ?? 0)*100).toFixed(0)}%</output></label>
      {(settings.dormancyThreshold ?? 0) > 0 && <>
        <label>Dormant motion rate<input type="range" min={0} max={1} step={0.01} value={settings.dormancyMotionRate ?? 0} onChange={event => update({ ...settings, dormancyMotionRate: Number(event.target.value) })} /><output>{((settings.dormancyMotionRate ?? 0)*100).toFixed(0)}%</output></label>
        <label>Dormant basal upkeep<input type="range" min={0} max={1} step={0.01} value={settings.dormancyBasalRate ?? 0.1} onChange={event => update({ ...settings, dormancyBasalRate: Number(event.target.value) })} /><output>{((settings.dormancyBasalRate ?? 0.1)*100).toFixed(0)}%</output></label>
        <p>Low-energy particles slow or stop their motion and reduce upkeep. They continue consuming food and resume normal motion once their stored energy exceeds the threshold.</p>
      </>}
      <label>Lineage bond strength<input type="range" min={0} max={1} step={0.01} value={settings.bondStrength ?? 0} onChange={event => update({ ...settings, bondStrength: Number(event.target.value) })} /><output>{(settings.bondStrength ?? 0).toFixed(2)}</output></label>
      {(settings.bondStrength ?? 0) > 0 && <>
        <label>Bond rest length<input type="range" min={0} max={1} step={0.005} value={settings.bondRestLength ?? 0.025} onChange={event => { const length = Number(event.target.value); update({ ...settings, bondRestLength: length, bondRange: Math.max(length, settings.bondRange ?? 0.15) }); }} /><output>{(settings.bondRestLength ?? 0.025).toFixed(3)}</output></label>
        <label>Bond interaction range<input type="range" min={settings.bondRestLength ?? 0.025} max={1} step={0.005} value={settings.bondRange ?? 0.15} onChange={event => update({ ...settings, bondRange: Number(event.target.value) })} /><output>{(settings.bondRange ?? 0.15).toFixed(3)}</output></label>
        <p>Living parents and offspring exert equal and opposite spring impulses within range. A reused parent slot does not inherit the bond. Separated relatives can reconnect when they return within range.</p>
      </>}
      <label>Contact bond strength<input type="range" min={0} max={1} step={0.01} value={settings.contactBondStrength??0} onChange={e=>update({...settings,contactBondStrength:Number(e.target.value)})}/><output>{(settings.contactBondStrength??0).toFixed(2)}</output></label>
      {(settings.contactBondStrength??0)>0&&<>{([{key:"contactFormationRange",label:"Contact formation range",fallback:0.06},{key:"contactRestLength",label:"Contact rest length",fallback:0.03},{key:"contactBreakRange",label:"Contact rupture distance",fallback:0.12}] as const).map(item=><label key={item.key}>{item.label}<input type="range" min={0.005} max={1} step={0.005} value={settings[item.key]??item.fallback} onChange={e=>{const next={...settings,[item.key]:Number(e.target.value)};next.contactBreakRange=Math.max(next.contactFormationRange??0.06,next.contactRestLength??0.03,next.contactBreakRange??0.12);update(next);}}/><output>{(settings[item.key]??item.fallback).toFixed(3)}</output></label>)}<p>Unrelated living particles can form one contact bond each in a shared spatial bin within their GPU chunk. Bonds persist until rupture or lifetime end. Candidate selection is bounded, not an exhaustive nearest-neighbor search.</p></>}
      <label>Predation transfer per tick<input type="range" min={0} max={1} step={0.01} value={settings.predationRate??0} onChange={e=>update({...settings,predationRate:Number(e.target.value)})}/><output>{(settings.predationRate??0).toFixed(2)}</output></label>
      {(settings.predationRate??0)>0&&<><label>Predation range<input type="range" min={0.005} max={1} step={0.005} value={settings.predationRange??0.06} onChange={e=>update({...settings,predationRange:Number(e.target.value)})}/><output>{(settings.predationRange??0.06).toFixed(3)}</output></label><p>In worlds with at least two cohorts, cohort 1 takes energy from nearby cohort 2. Transfer is limited by prey energy and predator storage. Empty prey die; no energy is created. Only one candidate pair per occupied encounter bin is processed per tick. Predation is evaluated within each predator's GPU chunk, so in multi-chunk worlds prey sitting in another chunk are never taken.</p></>}
      <label>Energy specialization threshold<input type="range" min={0} max={1} step={0.01} value={settings.differentiationThreshold??0} onChange={e=>update({...settings,differentiationThreshold:Number(e.target.value)})}/><output>{(settings.differentiationThreshold??0).toFixed(2)}</output></label>
      {(settings.differentiationThreshold??0)>0&&<><label>Specialization hysteresis<input type="range" min={0} max={1} step={0.01} value={settings.differentiationHysteresis??0.1} onChange={e=>update({...settings,differentiationHysteresis:Number(e.target.value)})}/><output>{(settings.differentiationHysteresis??0.1).toFixed(2)}</output></label><p>Cohort 1 switches to cohort 2's behavior at the threshold, returning below the threshold minus hysteresis. The lifetime and genome are retained. Zero threshold disables switching.</p></>}
      <p>Food diffusion exchanges stock between adjacent voxels without adding or removing food. Food stock is finite. Particles in the same voxel share it equally, pay energy costs and deactivate at zero energy. Initial food applies when the resource field is created. Disabling the feature discards the resource and energy state.</p>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true); setError("");
        try { const reading = await inspect(); setStats(reading); setHistory(previous => appendPopulationSample(previous, reading)); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
      }}>{busy ? "Reading GPU state" : "Measure resources"}</button>
      {stats && <div><p>Energized particles: {stats.energized.toLocaleString()}</p><p>Living descendants: {stats.descendants.toLocaleString()}</p><p>Highest living generation: {stats.maxGeneration.toLocaleString()}</p><p>Total stored energy: {(stats.energyUnits / RESOURCE_UNIT).toFixed(3)}</p><p>Mean available food: {(100 * stats.foodUnits / RESOURCE_UNIT / stats.voxelCount).toFixed(3)}% of capacity</p><p>Lowest food stock: {(stats.minFoodUnits / RESOURCE_UNIT * 100).toFixed(2)}%</p><p>Empty food voxels: {stats.depletedVoxels.toLocaleString()}</p><p>Metabolic activity: {stats.meanActivity.toFixed(3)}× mean ({stats.minActivity.toFixed(3)}–{stats.maxActivity.toFixed(3)}×)</p><p>Last manual measurement · tick {stats.tick.toLocaleString()}</p><p>Recorded lifetime starts: {BigInt(stats.recordedStarts).toLocaleString()}</p><p>Recorded lifetime ends: {BigInt(stats.recordedEnds).toLocaleString()}</p><p>Starts include founders, externally activated slots, and reproduction. Counts cover the recorded lifetime history only.</p>{stats.untrackedLiving > 0 && <p>Living slots without lineage history: {stats.untrackedLiving.toLocaleString()}</p>}{stats.saturatedLifetimeSlots > 0 && <p>Some lifetime counters have saturated; totals are lower bounds.</p>}
        <div aria-label="Living metabolic activity distribution" data-testid="activity-histogram">
          <p>Living activity distribution</p>
          <div style={{ display: "flex", alignItems: "end", gap: 3, height: 64 }}>
            {stats.activityHistogram.map((count, i) => <div key={i} title={`${(0.5+i/10).toFixed(1)}–${(0.6+i/10).toFixed(1)}×: ${count}`} style={{ flex: 1, height: `${100 * count / Math.max(1, ...stats.activityHistogram)}%`, background: "currentColor", opacity: 0.65 }} />)}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>0.5×</span><span>1.0×</span><span>1.5×</span></div>
        </div>
        {([{ label: "Living energy distribution", bins: stats.energyHistogram }, { label: "Food stock distribution", bins: stats.foodHistogram }]).map(({ label, bins }) => <div key={label} aria-label={label}><p>{label}</p><div style={{ display: "flex", alignItems: "end", gap: 3, height: 64 }}>{bins.map((count, i) => <div key={i} title={`${i*10}–${(i+1)*10}%: ${count}`} style={{ flex: 1, height: `${100*count/Math.max(1, ...bins)}%`, background: "currentColor", opacity: 0.65 }} />)}</div><div style={{ display: "flex", justifyContent: "space-between" }}><span>0%</span><span>50%</span><span>100%</span></div></div>)}
        {history.length > 1 && <><p>Population across {history.length} sampled ticks</p><svg viewBox="0 0 240 56" role="img" aria-label="Living population history" style={{ width: "100%", height: 56 }}><path d={history.map((sample, i) => `${i === 0 ? "M" : "L"}${240*(sample.tick-history[0].tick)/(history[history.length-1].tick-history[0].tick)} ${56*(1-sample.energized/Math.max(1, ...history.map(s => s.energized)))}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg><p>Mean activity across {history.length} manual samples</p><svg viewBox="0 0 240 56" role="img" aria-label="Mean metabolic activity history" style={{ width: "100%", height: 56 }}><path d="M0 28 H240" stroke="currentColor" opacity="0.25" /><path d={history.map((sample, i) => sample.energized ? `${i > 0 && history[i-1].energized ? "L" : "M"}${240*(sample.tick-history[0].tick)/(history[history.length-1].tick-history[0].tick)} ${56*(1.5-sample.meanActivity)}` : "").join(" ")} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg><button type="button" onClick={() => setHistory(stats ? [stats] : [])}>Clear measurement history</button></>}
      </div>}
      {error && <p role="alert">{error}</p>}
      <FoodSlicePanel inspect={inspectFoodSlice} />
    </>}
  </div>;
}
