import { useState } from "react";
import { MAX_WORLD_FORCES, worldForceKinds, type WorldForce, type WorldForceKind } from "./worldForces";

export function WorldForcePanel({ forces, update, brushCenter }: { forces: WorldForce[]; update: (next: WorldForce[]) => void; brushCenter: () => [number, number, number] | null }) {
  const [selected, setSelected] = useState("");
  const force = forces.find(item => item.id === selected) ?? forces[0];
  const patch = (change: Partial<WorldForce>) => {
    if (force) update(forces.map(item => item.id === force.id ? { ...item, ...change } : item));
  };
  const add = (kind: WorldForceKind) => {
    if (forces.length >= MAX_WORLD_FORCES) return;
    const id = crypto.randomUUID();
    update([...forces, { id, kind, center: [0, 0, 0], radius: 0.28, strength: 0.6, enabled: true }]);
    setSelected(id);
  };
  return <div data-testid="world-force-panel">
    <div className="settings-actions">
      {worldForceKinds.map(kind => <button type="button" key={kind} data-testid={`add-force-${kind}`} disabled={forces.length >= MAX_WORLD_FORCES} onClick={() => add(kind)}>Add {kind}</button>)}
    </div>
    <p>{forces.length} / {MAX_WORLD_FORCES} force objects</p>
    {force && <>
      <label>Object <select data-testid="world-force-select" value={force.id} onChange={event => setSelected(event.target.value)}>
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
      <label>Radius <input type="range" min={0.02} max={2} step={0.01} value={force.radius} onChange={event => patch({ radius: Number(event.target.value) })} /><output>{force.radius.toFixed(2)}</output></label>
      <label>Strength <input type="range" min={0} max={4} step={0.01} value={force.strength} onChange={event => patch({ strength: Number(event.target.value) })} /><output>{force.strength.toFixed(2)}</output></label>
      <div className="settings-actions">
        <button type="button" onClick={() => { const center = brushCenter(); if (center) patch({ center }); }}>Use last brush point</button>
        <button type="button" disabled={forces.length >= MAX_WORLD_FORCES} onClick={() => {
          const id = crypto.randomUUID();
          update([...forces, { ...force, id, center: [...force.center] }]);
          setSelected(id);
        }}>Duplicate</button>
        <button type="button" data-testid="delete-world-force" onClick={() => update(forces.filter(item => item.id !== force.id))}>Delete</button>
      </div>
    </>}
  </div>;
}
