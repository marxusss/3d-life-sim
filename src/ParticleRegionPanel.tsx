import { useState } from "react";
import type { RegionSelection, RegionEdit } from "./particleRegionEdit";

type Props = {
  cohorts: number;
  busy: boolean;
  brushCenter: () => [number, number, number] | null;
  measure: (selection: RegionSelection) => Promise<void>;
  apply: (selection: RegionSelection, edit: RegionEdit) => Promise<void>;
};

export function ParticleRegionPanel({ cohorts, busy, brushCenter, measure, apply }: Props) {
  const [center,setCenter] = useState<[number,number,number]>([0,0,0]);
  const [offset,setOffset] = useState<[number,number,number]>([0.2,0,0]);
  const [radius,setRadius] = useState(0.2);
  const [cohort,setCohort] = useState<number | null>(null);
  const [target,setTarget] = useState(0);
  const [drafts,setDrafts] = useState<Record<string,string>>({});
  const commitDraft = (key:string,lo:number,hi:number,commit:(value:number)=>void) => {
    const raw = drafts[key];
    if (raw === undefined) return;
    const parsed = Number(raw);
    if (raw.trim() !== "" && Number.isFinite(parsed)) commit(Math.min(hi,Math.max(lo,parsed)));
    setDrafts(current => { const next = {...current}; delete next[key]; return next; });
  };
  const numberField = (key:string,lo:number,hi:number,value:number,commit:(value:number)=>void,testid:string) =>
    <input type="number" step={0.05} min={lo} max={hi} disabled={busy} data-testid={testid} value={drafts[key] ?? String(value)}
      onChange={e => setDrafts(current => ({...current,[key]:e.target.value}))}
      onBlur={() => commitDraft(key,lo,hi,commit)}
      onKeyDown={e => { if (e.key === "Enter") commitDraft(key,lo,hi,commit); }} />;
  const selection: RegionSelection = { center, radius, cohort: cohort !== null && cohort < cohorts ? cohort : null };
  const setComponent = (values: [number,number,number], setter: (values: [number,number,number]) => void, axis: number, value: number) => {
    const next = [...values] as [number,number,number];
    next[axis] = value;
    setter(next);
  };
  return <div data-testid="particle-region-editor">
    <p>Particle region editing</p>
    <p>Select a sphere in world coordinates. Edits pause the simulation and capture exact undo and redo checkpoints. Trails and fields are not translated.</p>
    <button type="button" disabled={busy || !brushCenter()} onClick={() => { const p = brushCenter(); if (p) { setCenter([...p]); setDrafts({}); } }}>Use last brush center</button>
    {(["X","Y","Z"] as const).map((axis,i) => <label key={axis}>Center {axis}{numberField(`center-${axis}`,-1,1,center[i],value => setComponent(center,setCenter,i,value),`region-center-${axis}`)}</label>)}
    <label>Selection radius{numberField("radius",0.01,2,radius,setRadius,"region-radius")}</label>
    <label>Filter cohort<select disabled={busy} value={selection.cohort ?? ""} onChange={e => setCohort(e.target.value === "" ? null : Number(e.target.value))}><option value="">All</option>{Array.from({length:cohorts},(_,i) => <option key={i} value={i}>Cohort {i+1}</option>)}</select></label>
    <button type="button" data-testid="region-measure" disabled={busy} onClick={() => void measure(selection)}>Measure selection</button>
    {(["X","Y","Z"] as const).map((axis,i) => <label key={axis}>Offset {axis}{numberField(`offset-${axis}`,-2,2,offset[i],value => setComponent(offset,setOffset,i,value),`region-offset-${axis}`)}</label>)}
    <button type="button" data-testid="region-move" disabled={busy} onClick={() => void apply(selection,{kind:"move",offset})}>Move selected</button>
    <button type="button" data-testid="region-duplicate" disabled={busy} onClick={() => void apply(selection,{kind:"duplicate",offset})}>Duplicate selected</button>
    <label>Destination cohort<select data-testid="region-target-cohort" disabled={busy} value={Math.min(target,cohorts-1)} onChange={e => setTarget(Number(e.target.value))}>{Array.from({length:cohorts},(_,i) => <option key={i} value={i}>Cohort {i+1}</option>)}</select></label>
    <button type="button" data-testid="region-recolor" disabled={busy} onClick={() => void apply(selection,{kind:"recolor",cohort:Math.min(target,cohorts-1)})}>Change selected cohort</button>
    <p>Changing cohort also changes the effective cohort rule. Duplication uses vacant slots, creates new founders on the next metabolic tick, and does not copy stored energy.</p>
  </div>;
}
