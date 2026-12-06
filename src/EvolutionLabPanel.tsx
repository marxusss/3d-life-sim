import { useState, useRef } from "react";
import { defaultEvolutionExperiment, sanitizeEvolutionExperiment, type EvolutionComparison, type EvolutionExperiment } from "./evolutionLab";

type Props = { run: (settings: EvolutionExperiment) => Promise<EvolutionComparison> };
const fields = [
  { key: "seed", label: "Simulation seed", min: 0, max: 4294967295, step: 1 },
  { key: "ticks", label: "Ticks per branch", min: 1, max: 240, step: 1 },
  { key: "sampleEvery", label: "Sample every ticks", min: 1, max: 240, step: 1 },
  { key: "mutationA", label: "Branch A mutation probability", min: 0, max: 1, step: 0.01 },
  { key: "mutationB", label: "Branch B mutation probability", min: 0, max: 1, step: 0.01 },
  { key: "magnitude", label: "Mutation magnitude", min: 0, max: 1, step: 0.01 },
  { key: "initialFood", label: "Initial food", min: 0, max: 1, step: 0.01 },
  { key: "replenishment", label: "Food replenishment", min: 0, max: 1, step: 0.01 }
] as const;

// Grouping for the lab settings: three labelled fieldsets instead of one flat stack of inputs.
const FIELD_GROUPS: { label: string; keys: (typeof fields)[number]["key"][] }[] = [
  { label: "Experiment", keys: ["seed", "ticks", "sampleEvery"] },
  { label: "Mutation", keys: ["mutationA", "mutationB", "magnitude"] },
  { label: "Resources", keys: ["initialFood", "replenishment"] }
];

export function EvolutionLabPanel({ run }: Props) {
  const [settings, setSettings] = useState(defaultEvolutionExperiment);
  const [result, setResult] = useState<EvolutionComparison | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const execute = async () => {
    if (running.current) return;
    running.current = true; setBusy(true); setError(""); setResult(null);
    try { setResult(await run(sanitizeEvolutionExperiment(settings))); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { running.current = false; setBusy(false); }
  };
  const rows = result ? [result.a, result.b] : [];
  const maxPopulation = Math.max(1, ...rows.flatMap(trial => trial.samples.map(s => s.population)));
  return <div data-testid="evolution-lab">
    <p>Isolated GPU comparison: 16 identical founders, 1,024 slots, 32³ food grid. Both branches start from the same checkpoint. Only mutation probability differs. The live world is not edited.</p>
    {FIELD_GROUPS.map(group => (
      <fieldset className="lab-fieldset" data-testid={`lab-group-${group.label.toLowerCase()}`} key={group.label}>
        <legend>{group.label}</legend>
        {fields.filter(field => group.keys.includes(field.key)).map(field => (
          <label key={field.key}>{field.label}<input aria-label={field.label} data-testid={`lab-${field.key}`} type="number" min={field.min} max={field.max} step={field.step} disabled={busy} value={settings[field.key]} onChange={e => setSettings(s => ({ ...s, [field.key]: Number(e.target.value) }))} /></label>
        ))}
      </fieldset>
    ))}
    <button type="button" data-testid="run-evolution-lab" disabled={busy} onClick={() => void execute()}>{busy ? "Running isolated experiment" : "Run paired experiment"}</button>
    {error && <p role="alert">{error}</p>}
    {result && <div data-testid="evolution-lab-result">
      <p>Seed {result.settings.seed} · {result.settings.ticks} ticks per branch</p>
      <svg viewBox="0 0 240 100" role="img" aria-label="Population by simulated tick for branches A and B" style={{ width: "100%", height: 100 }}>
        {rows.map((trial, i) => <polyline key={i} points={trial.samples.map(s => `${240*s.tick/result.settings.ticks},${100*(1-s.population/maxPopulation)}`).join(" ")} fill="none" stroke={i === 0 ? "#8cbcff" : "#f4b975"} strokeWidth="1.5" />)}
      </svg>
      <p><span style={{color:"#8cbcff"}}>A</span> / <span style={{color:"#f4b975"}}>B</span> · Population 0–{maxPopulation}</p>
      <table><thead><tr><th>Final measurement</th><th>A</th><th>B</th></tr></thead><tbody>
      <tr><td>Mutation probability</td>{rows.map((t,i)=><td key={i}>{(100*t.mutation).toFixed(0)}%</td>)}</tr>
      {([{key:"population",label:"Population"},{key:"descendants",label:"Descendants"},{key:"generation",label:"Max generation"},{key:"meanActivity",label:"Mean activity"},{key:"energy",label:"Energy"},{key:"food",label:"Food stock"}] as const).map(row => <tr key={row.key}><td>{row.label}</td>{rows.map((trial,i)=><td key={i}>{row.key === "meanActivity" && !trial.samples.at(-1)!.population ? "—" : trial.samples.at(-1)![row.key].toLocaleString(undefined,{maximumFractionDigits:3})}</td>)}</tr>)}
      {([{ key: "recordedStarts", label: "Recorded lifetime starts" }, { key: "recordedEnds", label: "Recorded lifetime ends" }] as const).map(row => <tr key={row.key}><td>{row.label}</td>{rows.map((trial,i) => <td key={i}>{BigInt(trial.samples.at(-1)![row.key]).toLocaleString()}</td>)}</tr>)}
      </tbody></table>
      <button type="button" onClick={() => { const url = URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:"application/json"})); const a = document.createElement("a"); a.href=url; a.download=`evolution-${result.settings.seed}.json`; a.click(); URL.revokeObjectURL(url); }}>Export experiment JSON</button>
    </div>}
  </div>;
}
