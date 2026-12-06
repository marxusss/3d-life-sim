import { useState, useRef, useEffect } from "react";
import { ADD_CLUSTERS, MAX_WORLD_FORCES, MAX_PORTAL_COOLDOWN_TICKS, worldCohortFilter, isBoxWorldObject, isSolidWorldObject, isFoodRegion, worldForceKinds, type WorldForce, type WorldForceKind } from "./worldForces";

export function WorldForcePanel({ forces, cohorts, selected, select, update, brushCenter, showEditor, showObjects, onShowObjectsChange }: { forces: WorldForce[]; cohorts: number; selected: string; select: (id: string) => void; update: (next: WorldForce[]) => void; brushCenter: () => [number, number, number] | null; showEditor: () => void; showObjects: boolean; onShowObjectsChange: (next: boolean) => void }) {
  const [placementMessage, setPlacementMessage] = useState("");
  const [meshBusy,setMeshBusy]=useState(false);
  const [meshFill,setMeshFill]=useState(true);
  const meshInput=useRef<HTMLInputElement>(null);
  const meshJob=useRef<Worker|null>(null);
  useEffect(()=>()=>{meshJob.current?.terminate();meshJob.current=null;},[]);
  const latestForces=useRef(forces);
  latestForces.current=forces;
  const importMesh=async(file:File)=>{
    if(meshJob.current)return;
    const capacity=MAX_WORLD_FORCES-latestForces.current.length;
    if(capacity<1){setPlacementMessage("No free world object slots.");return;}
    if(file.size>32*1024*1024){setPlacementMessage("Mesh exceeds 32 MiB.");return;}
    const worker=new Worker(new URL("./meshCollisionWorker.ts",import.meta.url),{type:"module"});
    meshJob.current=worker;
    setMeshBusy(true);
    setPlacementMessage("Converting mesh to collision boxes…");
    const finish=(message:string)=>{if(meshJob.current!==worker)return;worker.terminate();meshJob.current=null;setMeshBusy(false);setPlacementMessage(message);};
    worker.onerror=()=>finish("Mesh conversion worker failed.");
    worker.onmessage=event=>{
      if(meshJob.current!==worker)return;
      const result=event.data as {error?:string;objects?:WorldForce[];resolution?:number;triangles?:number};
      if(result.error||!result.objects?.length){finish(result.error??"No collision boxes produced.");return;}
      const current=latestForces.current;
      if(current.length+result.objects.length>MAX_WORLD_FORCES){finish("World object capacity changed. Import again.");return;}
      const objects=result.objects.map(object=>({...object,id:crypto.randomUUID()}));
      update([...current,...objects]);select(objects[0].id);showEditor();
      finish(`Imported ${result.triangles} triangles as ${objects.length} collision boxes (${result.resolution}³ grid).`);
    };
    try{const buffer=await file.arrayBuffer();if(meshJob.current===worker)worker.postMessage({name:file.name,buffer,capacity,fill:meshFill},[buffer]);}catch(error){finish(String(error));}
  };
  const force = forces.find(item => item.id === selected) ?? forces[0];
  const patch = (change: Partial<WorldForce>) => {
    if (force) update(forces.map(item => item.id === force.id ? { ...item, ...change } : item));
  };
  const add = (kind: WorldForceKind) => {
    if (forces.length >= MAX_WORLD_FORCES) return;
    const id = crypto.randomUUID();
    update([...forces, { id, kind, center: [0, 0, 0], radius: 0.28, strength: kind === "time-region" ? 1 : kind === "emitter" || kind === "hazard" || kind === "mutagen" || isFoodRegion(kind) ? 0 : 0.6, enabled: true }]);
    select(id);
    showEditor();
    setPlacementMessage("");
  };
  const cohortOptions = (current: number, allowAll = false) => <>
    {allowAll && <option value={-1}>All cohorts</option>}
    {Array.from({ length: cohorts }, (_, i) => <option key={i} value={i}>Cohort {i + 1}</option>)}
    {current >= cohorts && <option value={current} disabled>Cohort {current + 1} (not in world)</option>}
  </>;
  const portalDestination = forces.find(item => item.kind === "portal" && item.id !== force?.id && item.id === force?.portalTargetId);
  const objectName = (item: WorldForce) => `${forces.indexOf(item) + 1}: ${item.kind.replaceAll("-", " ")}${item.enabled ? "" : " (off)"}`;
  return <div className="editor-panel" data-testid="world-force-panel">
    <div className="add-clusters">
      {ADD_CLUSTERS.map(group => (
        <div className="add-cluster" key={group.label}>
          <span className="add-cluster-label">{group.label}</span>
          <div className="settings-actions">
            {group.kinds.map(kind => <button type="button" key={kind} data-testid={`add-force-${kind}`} disabled={forces.length >= MAX_WORLD_FORCES} onClick={() => add(kind)}>Add {kind.replaceAll("-", " ")}</button>)}
          </div>
        </div>
      ))}
    </div>
    <div className="settings-actions">
      <input ref={meshInput} type="file" accept=".obj,.stl,.glb" hidden onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void importMesh(file);}}/>
      <button type="button" disabled={meshBusy||forces.length>=MAX_WORLD_FORCES} onClick={()=>meshInput.current?.click()} data-testid="import-mesh">Import mesh collision</button>
      {meshBusy&&<button type="button" onClick={()=>{meshJob.current?.terminate();meshJob.current=null;setMeshBusy(false);setPlacementMessage("Mesh conversion canceled.");}}>Cancel conversion</button>}
      <label><input type="checkbox" checked={meshFill} onChange={event=>setMeshFill(event.target.checked)} disabled={meshBusy}/> Fill enclosed cavities</label>
      <label data-testid="show-world-objects-label"><input type="checkbox" data-testid="show-world-objects" checked={showObjects} onChange={event=>onShowObjectsChange(event.target.checked)}/> Show objects &amp; gizmos</label>
    </div>
    <details className="mesh-help">
      <summary>Mesh import help</summary>
      <p>OBJ, STL and static embedded GLB meshes are fitted into the world and voxelized into editable solid boxes. This is an approximate collision proxy, not imported render geometry. Resolution is reduced to fit the available object slots.</p>
    </details>
    <p>{forces.length} / {MAX_WORLD_FORCES} world objects. New objects appear at the origin; move them with the editor handles or position controls.</p>
    {force && <>
      <label>Object <select aria-label="Object" data-testid="world-force-select" value={force.id} onChange={event => { select(event.target.value); setPlacementMessage(""); }}>
        {forces.map(item => <option value={item.id} key={item.id}>{objectName(item)}</option>)}
      </select></label>
      <label><input type="checkbox" checked={force.enabled} onChange={event => patch({ enabled: event.target.checked })} /> Enabled</label>
      <label>Type <select aria-label="Type" value={force.kind} onChange={event => patch({ kind: event.target.value as WorldForceKind })}>
        {worldForceKinds.map(kind => <option key={kind} value={kind}>{kind.replaceAll("-", " ")}</option>)}
      </select></label>
      {(["X", "Y", "Z"] as const).map((axis, i) => <label key={axis}>{axis} <input type="range" min={-1} max={1} step={0.01} value={force.center[i]} onChange={event => {
        const center: [number, number, number] = [...force.center];
        center[i] = Number(event.target.value);
        patch({ center });
      }} /><output>{force.center[i].toFixed(2)}</output></label>)}
      {worldForceKinds.indexOf(force.kind) >= 5 && force.kind !== "portal" && <label>Shape <select aria-label="Shape" value={force.shape ?? "sphere"} onChange={event => patch({ shape: event.target.value as "sphere" | "box" })}><option value="sphere">Sphere</option><option value="box">Box</option></select></label>}
      {!isBoxWorldObject(force) && <label>Radius <input type="range" min={0.02} max={2} step={0.01} value={force.radius} onChange={event => patch({ radius: Number(event.target.value) })} /><output>{force.radius.toFixed(2)}</output></label>}
      {isBoxWorldObject(force) && ([0, 1, 2] as const).map(i => <label key={`extent-${i}`}>Half size {"XYZ"[i]} <input type="range" min={0.02} max={2} step={0.01} value={(force.halfExtents ?? [force.radius, force.radius, force.radius])[i]} onChange={event => { const halfExtents: [number, number, number] = [...(force.halfExtents ?? [force.radius, force.radius, force.radius])]; halfExtents[i] = Number(event.target.value); patch({ halfExtents }); }} /></label>)}
      {isBoxWorldObject(force) && ([0, 1, 2] as const).map(i => <label key={`rotation-${i}`}>Rotate {"XYZ"[i]} <input type="range" min={-180} max={180} step={1} value={(force.rotation?.[i] ?? 0) * 180 / Math.PI} onChange={event => { const rotation: [number, number, number] = [...(force.rotation ?? [0, 0, 0])]; rotation[i] = Number(event.target.value) * Math.PI / 180; patch({ rotation }); }} /></label>)}
      {force.kind === "cohort-barrier" && force.cohortFilter===undefined && <label>Blocked cohort <select aria-label="Blocked cohort" value={force.blockedCohort ?? 0} onChange={event => patch({ blockedCohort: Number(event.target.value) })}>{cohortOptions(force.blockedCohort ?? 0)}</select></label>}
      {force.kind === "cohort-barrier" && <p>Blocks the selected cohorts; all others pass through. Shared fields are unchanged.</p>}
      {force.kind === "portal" && <>
        <label>Destination <select aria-label="Destination" value={portalDestination?.id ?? ""} onChange={event => patch({ portalTargetId: event.target.value || undefined })}><option value="">Unlinked</option>{forces.filter(item => item.kind === "portal" && item.id !== force.id).map(item => <option key={item.id} value={item.id}>{objectName(item)}</option>)}</select></label>
        {force.cohortFilter===undefined && <label>Allowed cohort <select aria-label="Allowed cohort" value={force.portalCohort ?? -1} onChange={event => patch({ portalCohort: Number(event.target.value) })}>{cohortOptions(force.portalCohort ?? -1, true)}</select></label>}
        <label>Cooldown (world ticks) <input aria-label="Portal cooldown ticks" type="number" min={0} max={MAX_PORTAL_COOLDOWN_TICKS} step={1} value={force.portalCooldownTicks ?? 0} onChange={event=>patch({portalCooldownTicks:Math.floor(Math.max(0,Math.min(MAX_PORTAL_COOLDOWN_TICKS,Number(event.target.value)||0)))})}/></label>
        <p>A successful traversal prevents that particle from using any portal for the next N world ticks.</p>
        <p role="status" data-testid="portal-link-status">{!force.enabled ? "Portal disabled." : !portalDestination ? "Inactive: choose a destination portal." : !portalDestination.enabled ? "Inactive: destination is disabled." : portalDestination.portalTargetId === force.id ? "Linked in both directions." : "Linked in one direction."}</p>
        <p>Enter through the local +Z face; exit through the linked portal toward its +Z face. Link both endpoints for two-way travel. Unlinked or disabled destinations are inert.</p>
      </>}
      {(force.kind === "cohort-barrier" || force.kind === "portal") && <>
        <label><input type="checkbox" checked={force.cohortFilter!==undefined} onChange={event=>patch({cohortFilter:event.target.checked?worldCohortFilter(force):undefined})}/> Custom cohort filter</label>
        {force.cohortFilter!==undefined && <><label>{force.kind==="portal"?"Allowed cohorts":"Blocked cohorts"} <select multiple size={Math.min(8,cohorts)} aria-label="Custom cohort filter" value={force.cohortFilter.map(String)} onChange={event=>patch({cohortFilter:Array.from(event.target.selectedOptions,option=>Number(option.value))})}>{Array.from({length:cohorts},(_,i)=><option key={i} value={i}>Cohort {i+1}</option>)}</select></label><div className="settings-actions"><button type="button" onClick={()=>patch({cohortFilter:Array.from({length:cohorts},(_,i)=>i)})}>Select all</button><button type="button" onClick={()=>patch({cohortFilter:[]})}>Clear filter</button></div></>}
      </>}
      {force.kind !== "permeable" && force.kind !== "portal" && force.kind !== "emitter" && force.kind !== "hazard" && force.kind !== "mutagen" && !isFoodRegion(force.kind) && <label>{isSolidWorldObject(force) ? "Restitution" : force.kind === "sticky" ? "Adhesion" : force.kind === "time-region" ? "Particle time rate" : "Strength"} <input type="range" min={0} max={isSolidWorldObject(force) ? 1 : force.kind === "time-region" ? 2 : 4} step={0.01} value={force.strength} onChange={event => patch({ strength: Number(event.target.value) })} /><output>{force.strength.toFixed(2)}</output></label>}
      {(force.kind === "emitter" || force.kind === "hazard") && <label>{force.kind === "emitter" ? "Emission probability per vacant slot per step" : "Death probability per step"} <input type="number" min={0} max={1} step={0.0001} value={force.strength} onChange={event => patch({ strength: Math.max(0, Math.min(1, Number(event.target.value))) })} /></label>}
      {force.kind === "mutagen" && <><label>Mutation probability per local tick<input type="number" min={0} max={1} step={0.01} value={force.strength} onChange={event=>patch({strength:Math.max(0,Math.min(1,Number(event.target.value)))})}/></label><p>Changes one inherited behavioral gene of a living particle inside the region. Requires resource metabolism and individual behavioral genomes.</p></>}
      {(force.kind==="surface-attract"||force.kind==="surface-repel")&&<><label>Surface interaction range<input type="range" min={0.005} max={2} step={0.005} value={force.surfaceRange??0.2} onChange={e=>patch({surfaceRange:Number(e.target.value)})}/><output>{(force.surfaceRange??0.2).toFixed(3)}</output></label><p>Applies attraction toward or repulsion away from the nearest surface within the selected range. This object is permeable; add a solid separately for collision.</p></>}
      {isFoodRegion(force.kind) && <><label>{force.kind === "food-source" ? "Food added per voxel per tick" : "Food removed per voxel per tick"} <input type="number" min={0} max={1} step={0.001} value={force.strength} onChange={event => patch({ strength: Math.max(0, Math.min(1, Number(event.target.value))) })} /></label><p>Applies only to the separate resource grid when resource metabolism is enabled. Changes food stock without directly moving or killing particles or changing the trail field.</p></>}
      {force.kind === "emitter" && <><label>Emitted cohort <select aria-label="Emitted cohort" value={force.emittedCohort ?? 0} onChange={event => patch({ emittedCohort: Number(event.target.value) })}>{cohortOptions(force.emittedCohort ?? 0)}</select></label>{force.strength === 0 && <p role="status">Inactive: increase emission probability to emit particles.</p>}<p>Activates vacant slots within the region. The total capacity is unchanged; reserve space by lowering the initial population or erasing particles. Emission uses world time.</p></>}
      {force.kind === "hazard" && <p>Deactivates particles entering or occupying the region, without draining the trail field. The probability follows local particle time.</p>}
      {force.kind === "time-region" && <p>0 freezes particle physics, 1 is normal, 2 doubles the local integration interval. Overlapping regions multiply up to 2×; the shared trail and ecology fields still run at world time. Paint, erase and reset remain editor operations.</p>}
      {force.kind === "nutrient" && <p>Supplies shared trail density, which feeds existing metabolism. Not a separate food resource.</p>}
      {force.kind === "absorber" && <p>Removes particles and drains local trail density.</p>}
      {force.kind === "sticky" && <p>Reduces displacement and velocity inside the region; particles are not permanently attached.</p>}
      {force.kind === "permeable" && <p>Nonblocking reference volume; no physical effect.</p>}
      <div className="settings-actions">
        <button type="button" onClick={() => { const center = brushCenter(); if (center) { patch({ center }); setPlacementMessage("Moved to the last brush point."); } else setPlacementMessage("Use a particle brush in the viewport first."); }}>Use last brush point</button>
        <button type="button" disabled={forces.length >= MAX_WORLD_FORCES} onClick={() => {
          const id = crypto.randomUUID();
          update([...forces, { ...force, id, center: [...force.center] }]);
          select(id);
          showEditor();
          setPlacementMessage("");
        }}>Duplicate</button>
        <button type="button" data-testid="delete-world-force" onClick={() => { const remaining = forces.filter(item => item.id !== force.id); update(remaining); select(remaining[0]?.id ?? ""); setPlacementMessage(""); }}>Delete</button>
      </div>
    </>}
    <p role="status">{placementMessage}</p>
  </div>;
}
