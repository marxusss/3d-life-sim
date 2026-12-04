import { useState } from "react";
import { RESOURCE_UNIT, type MetabolismConfig } from "./resourceMetabolism";

type Stats = { energyUnits: number; foodUnits: number; minFoodUnits: number; depletedVoxels: number; energized: number; voxelCount: number; maxGeneration: number; descendants: number; meanActivity: number; minActivity: number; maxActivity: number };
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
      <p>Food diffusion exchanges stock between adjacent voxels without adding or removing food. Food stock is finite. Particles in the same voxel share it equally, pay energy costs and deactivate at zero energy. Initial food applies when the resource field is created. Disabling the feature discards the resource and energy state.</p>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true); setError("");
        try { setStats(await inspect()); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
      }}>{busy ? "Reading GPU state" : "Measure resources"}</button>
      {stats && <div><p>Energized particles: {stats.energized.toLocaleString()}</p><p>Living descendants: {stats.descendants.toLocaleString()}</p><p>Highest living generation: {stats.maxGeneration.toLocaleString()}</p><p>Total stored energy: {(stats.energyUnits / RESOURCE_UNIT).toFixed(3)}</p><p>Mean available food: {(100 * stats.foodUnits / RESOURCE_UNIT / stats.voxelCount).toFixed(3)}% of capacity</p><p>Lowest food stock: {(stats.minFoodUnits / RESOURCE_UNIT * 100).toFixed(2)}%</p><p>Empty food voxels: {stats.depletedVoxels.toLocaleString()}</p><p>Metabolic activity: {stats.meanActivity.toFixed(3)}× mean ({stats.minActivity.toFixed(3)}–{stats.maxActivity.toFixed(3)}×)</p><p>Last manual measurement</p></div>}
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}
