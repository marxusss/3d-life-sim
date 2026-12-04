import { useState } from "react";
import { RESOURCE_UNIT, type MetabolismConfig } from "./resourceMetabolism";

type Stats = { energyUnits: number; foodUnits: number; energized: number; voxelCount: number };
type Props = { settings: MetabolismConfig; update: (settings: MetabolismConfig) => void; inspect: () => Promise<Stats> };

const controls = [
  { key: "initialFood", label: "Initial food per voxel", max: 1, step: 0.01 },
  { key: "initialEnergy", label: "Starting energy", max: 1, step: 0.01 },
  { key: "basalCost", label: "Basal cost per tick", max: 1, step: 0.001 },
  { key: "movementCost", label: "Movement cost", max: 4, step: 0.01 },
  { key: "intake", label: "Maximum intake per tick", max: 1, step: 0.001 },
  { key: "replenishment", label: "Food regenerated per voxel per tick", max: 1, step: 0.001 }
] as const;

export function ResourceMetabolismPanel({ settings, update, inspect }: Props) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <div data-testid="resource-metabolism-panel">
    <label><input type="checkbox" checked={settings.enabled} onChange={event => { setStats(null); setError(""); update({ ...settings, enabled: event.target.checked }); }} />Enable resource metabolism</label>
    {settings.enabled && <>
      {controls.map(control => <label key={control.key}>{control.label}<input type="range" min={0} max={control.max} step={control.step} value={settings[control.key]} onChange={event => update({ ...settings, [control.key]: Number(event.target.value) })} /><output>{settings[control.key].toFixed(3)}</output></label>)}
      <p>Food stock is finite. Particles in the same voxel share it equally, pay energy costs and deactivate at zero energy. Initial food applies when the resource field is created. Disabling the feature discards the resource and energy state.</p>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true); setError("");
        try { setStats(await inspect()); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
      }}>{busy ? "Reading GPU state" : "Measure resources"}</button>
      {stats && <div><p>Energized particles: {stats.energized.toLocaleString()}</p><p>Total stored energy: {(stats.energyUnits / RESOURCE_UNIT).toFixed(3)}</p><p>Mean available food: {(100 * stats.foodUnits / RESOURCE_UNIT / stats.voxelCount).toFixed(3)}% of capacity</p><p>Last manual measurement</p></div>}
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}
