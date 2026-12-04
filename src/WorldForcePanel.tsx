import { MAX_WORLD_FORCES, isBoxWorldObject, isSolidWorldObject, isFoodRegion, worldForceKinds, type WorldForce, type WorldForceKind } from "./worldForces";

export function WorldForcePanel({ forces, selected, select, update, brushCenter }: { forces: WorldForce[]; selected: string; select: (id: string) => void; update: (next: WorldForce[]) => void; brushCenter: () => [number, number, number] | null }) {
  const force = forces.find(item => item.id === selected) ?? forces[0];
  const patch = (change: Partial<WorldForce>) => {
    if (force) update(forces.map(item => item.id === force.id ? { ...item, ...change } : item));
  };
  const add = (kind: WorldForceKind) => {
    if (forces.length >= MAX_WORLD_FORCES) return;
    const id = crypto.randomUUID();
    update([...forces, { id, kind, center: [0, 0, 0], radius: 0.28, strength: kind === "time-region" ? 1 : kind === "emitter" || kind === "hazard" || isFoodRegion(kind) ? 0 : 0.6, enabled: true }]);
    select(id);
  };
  return <div data-testid="world-force-panel">
    <div className="settings-actions">
      {worldForceKinds.map(kind => <button type="button" key={kind} data-testid={`add-force-${kind}`} disabled={forces.length >= MAX_WORLD_FORCES} onClick={() => add(kind)}>Add {kind}</button>)}
    </div>
    <p>{forces.length} / {MAX_WORLD_FORCES} force objects</p>
    {force && <>
      <label>Object <select data-testid="world-force-select" value={force.id} onChange={event => select(event.target.value)}>
        {forces.map((item, index) => <option value={item.id} key={item.id}>{index + 1}: {item.kind}{item.enabled ? "" : " (off)"}</option>)}
      </select></label>
      <label><input type="checkbox" checked={force.enabled} onChange={event => patch({ enabled: event.target.checked })} /> Enabled</label>
      <label>Type <select value={force.kind} onChange={event => patch({ kind: event.target.value as WorldForceKind })}>
        {worldForceKinds.map(kind => <option key={kind} value={kind}>{kind}</option>)}
      </select></label>
      {(["X", "Y", "Z"] as const).map((axis, i) => <label key={axis}>{axis} <input type="range" min={-1} max={1} step={0.01} value={force.center[i]} onChange={event => {
        const center: [number, number, number] = [...force.center];
        center[i] = Number(event.target.value);
        patch({ center });
      }} /><output>{force.center[i].toFixed(2)}</output></label>)}
      {worldForceKinds.indexOf(force.kind) >= 5 && force.kind !== "portal" && <label>Shape <select value={force.shape ?? "sphere"} onChange={event => patch({ shape: event.target.value as "sphere" | "box" })}><option value="sphere">Sphere</option><option value="box">Box</option></select></label>}
      {!isBoxWorldObject(force) && <label>Radius <input type="range" min={0.02} max={2} step={0.01} value={force.radius} onChange={event => patch({ radius: Number(event.target.value) })} /><output>{force.radius.toFixed(2)}</output></label>}
      {isBoxWorldObject(force) && ([0, 1, 2] as const).map(i => <label key={`extent-${i}`}>Half size {"XYZ"[i]} <input type="range" min={0.02} max={2} step={0.01} value={(force.halfExtents ?? [force.radius, force.radius, force.radius])[i]} onChange={event => { const halfExtents: [number, number, number] = [...(force.halfExtents ?? [force.radius, force.radius, force.radius])]; halfExtents[i] = Number(event.target.value); patch({ halfExtents }); }} /></label>)}
      {isBoxWorldObject(force) && ([0, 1, 2] as const).map(i => <label key={`rotation-${i}`}>Rotate {"XYZ"[i]} <input type="range" min={-180} max={180} step={1} value={(force.rotation?.[i] ?? 0) * 180 / Math.PI} onChange={event => { const rotation: [number, number, number] = [...(force.rotation ?? [0, 0, 0])]; rotation[i] = Number(event.target.value) * Math.PI / 180; patch({ rotation }); }} /></label>)}
      {force.kind === "cohort-barrier" && <label>Blocked cohort <input type="number" min={0} max={127} step={1} value={force.blockedCohort ?? 0} onChange={event => patch({ blockedCohort: Math.max(0, Math.min(127, Math.floor(Number(event.target.value)))) })} /></label>}
      {force.kind === "cohort-barrier" && <p>Blocks only the selected zero-based cohort; all others pass through. Shared fields are unchanged.</p>}
      {force.kind === "portal" && <>
        <label>Destination <select value={force.portalTargetId ?? ""} onChange={event => patch({ portalTargetId: event.target.value || undefined })}><option value="">Unlinked</option>{forces.filter(item => item.kind === "portal" && item.id !== force.id).map(item => <option key={item.id} value={item.id}>{forces.indexOf(item) + 1}: portal{item.enabled ? "" : " (off)"}</option>)}</select></label>
        <label>Allowed cohort (-1 = all) <input type="number" min={-1} max={127} step={1} value={force.portalCohort ?? -1} onChange={event => patch({ portalCohort: Math.max(-1, Math.min(127, Math.floor(Number(event.target.value)))) })} /></label>
        <p>Enter through the local +Z face; exit through the linked portal toward its +Z face. Link both endpoints for two-way travel. Unlinked or disabled destinations are inert.</p>
      </>}
      {force.kind !== "permeable" && force.kind !== "portal" && force.kind !== "emitter" && force.kind !== "hazard" && !isFoodRegion(force.kind) && <label>{isSolidWorldObject(force) ? "Restitution" : force.kind === "sticky" ? "Adhesion" : force.kind === "time-region" ? "Particle time rate" : "Strength"} <input type="range" min={0} max={isSolidWorldObject(force) ? 1 : force.kind === "time-region" ? 2 : 4} step={0.01} value={force.strength} onChange={event => patch({ strength: Number(event.target.value) })} /><output>{force.strength.toFixed(2)}</output></label>}
      {(force.kind === "emitter" || force.kind === "hazard") && <label>{force.kind === "emitter" ? "Emission probability per vacant slot per step" : "Death probability per step"} <input type="number" min={0} max={1} step={0.0001} value={force.strength} onChange={event => patch({ strength: Math.max(0, Math.min(1, Number(event.target.value))) })} /></label>}
      {isFoodRegion(force.kind) && <><label>{force.kind === "food-source" ? "Food added per voxel per tick" : "Food removed per voxel per tick"} <input type="number" min={0} max={1} step={0.001} value={force.strength} onChange={event => patch({ strength: Math.max(0, Math.min(1, Number(event.target.value))) })} /></label><p>Applies only to the separate resource grid when resource metabolism is enabled. Changes food stock without directly moving or killing particles or changing the trail field.</p></>}
      {force.kind === "emitter" && <><label>Emitted cohort <input type="number" min={0} max={127} step={1} value={force.emittedCohort ?? 0} onChange={event => patch({ emittedCohort: Math.max(0, Math.min(127, Math.floor(Number(event.target.value)))) })} /></label><p>Activates vacant slots within the region. The total capacity is unchanged; reserve space by lowering the initial population or erasing particles. Emission uses world time.</p></>}
      {force.kind === "hazard" && <p>Deactivates particles entering or occupying the region, without draining the trail field. The probability follows local particle time.</p>}
      {force.kind === "time-region" && <p>0 freezes particle physics, 1 is normal, 2 doubles the local integration interval. Overlapping regions multiply up to 2×; the shared trail and ecology fields still run at world time. Paint, erase and reset remain editor operations.</p>}
      {force.kind === "nutrient" && <p>Supplies shared trail density, which feeds existing metabolism. Not a separate food resource.</p>}
      {force.kind === "absorber" && <p>Removes particles and drains local trail density.</p>}
      {force.kind === "sticky" && <p>Reduces displacement and velocity inside the region; particles are not permanently attached.</p>}
      {force.kind === "permeable" && <p>Nonblocking reference volume; no physical effect.</p>}
      <div className="settings-actions">
        <button type="button" onClick={() => { const center = brushCenter(); if (center) patch({ center }); }}>Use last brush point</button>
        <button type="button" disabled={forces.length >= MAX_WORLD_FORCES} onClick={() => {
          const id = crypto.randomUUID();
          update([...forces, { ...force, id, center: [...force.center] }]);
          select(id);
        }}>Duplicate</button>
        <button type="button" data-testid="delete-world-force" onClick={() => update(forces.filter(item => item.id !== force.id))}>Delete</button>
      </div>
    </>}
  </div>;
}
