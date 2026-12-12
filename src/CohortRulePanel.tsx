import { useEffect, useRef, useState } from "react";
import type { ParticleSensorReading } from "./particleSensorProbe";
import { COHORT_TRAITS, createSeededCohortRule, crossCohortRules, mutateCohortRule, parseRuleCoefficients, sanitizeCohortRules, type CohortRule, type CohortTraits, type CohortTraitKey } from "./cohortRules";

type Props = { cohorts: number; selectedCohort: number | null; rules: CohortRule[]; defaults: Record<CohortTraitKey, number>; update: (rules: CohortRule[]) => void; measuredRule?: ParticleSensorReading | null };

export function CohortRulePanel({ cohorts, selectedCohort, rules, defaults, update, measuredRule }: Props) {
  const [target, setTarget] = useState(0);
  const [source, setSource] = useState(0);
  const [seed, setSeed] = useState(1);
  const [amount, setAmount] = useState(0.1);
  const [error, setError] = useState("");
  const cohort = Math.min(target, cohorts - 1);
  const rule = rules.find(item => item.cohort === cohort);
  const sourceCohort = Math.min(source, cohorts - 1);
  const sourceRule = rules.find(item => item.cohort === sourceCohort);
  const savedText = rule ? JSON.stringify(rule.coefficients) : "";
  const [draft, setDraft] = useState(savedText);
  const draftDirtyRef = useRef(false);
  const lastCohortRef = useRef(cohort);
  useEffect(() => { if (selectedCohort !== null) setTarget(selectedCohort); }, [selectedCohort]);
  // Reset the draft when the target cohort changes, or when the saved rule changes while the
  // textarea holds no unsaved edits; external rule updates must not clobber typed text.
  useEffect(() => {
    const cohortChanged = lastCohortRef.current !== cohort;
    lastCohortRef.current = cohort;
    if (cohortChanged || !draftDirtyRef.current) {
      draftDirtyRef.current = false;
      setDraft(savedText);
      setError("");
    }
  }, [cohort, savedText]);
  const apply = (coefficients: number[], traits: CohortTraits = rule?.traits ?? {}) => {
    const parsed = parseRuleCoefficients(coefficients);
    if (!parsed) { setError("Enter exactly 80 finite coefficients between -16 and 16."); return; }
    update(sanitizeCohortRules([...rules.filter(item => item.cohort !== cohort), { cohort, coefficients: parsed, traits }]));
  };
  const options = Array.from({ length: cohorts }, (_, i) => <option key={i} value={i}>Cohort {i + 1}{rules.some(item => item.cohort === i) ? " · authored" : ""}</option>);
  return <div className="editor-panel" data-testid="cohort-rule-panel">
    <label>Target <select aria-label="Target" value={cohort} onChange={event => setTarget(Number(event.target.value))}>{options}</select></label>
    <p>{rule ? "Explicit Fourier rule · fixed coefficients" : "Inherited global / procedural rule"}</p>
    <details><summary>Advanced: rule coefficients (JSON)</summary><label>Rule coefficients (JSON)<textarea value={draft} onChange={event => { draftDirtyRef.current = true; setDraft(event.target.value); }} rows={5} /></label>
    <button type="button" onClick={() => { try { const parsed = parseRuleCoefficients(JSON.parse(draft)); if (!parsed) throw new Error(); apply(parsed); draftDirtyRef.current = false; setError(""); } catch { setError("Enter exactly 80 finite coefficients between -16 and 16."); } }}>Apply without reset</button></details>
    <label>Seed <input type="number" value={seed} min={0} max={4294967295} step={1} onChange={event => setSeed(Math.max(0, Math.min(4294967295, Math.floor(Number(event.target.value) || 0))))} /></label>
    <button type="button" onClick={() => apply(createSeededCohortRule(seed))}>Generate authored rule</button>
    <label>Source <select aria-label="Source" value={sourceCohort} onChange={event => setSource(Number(event.target.value))}>{options}</select></label>
    <button type="button" disabled={!sourceRule} onClick={() => { if (sourceRule) apply(sourceRule.coefficients, sourceRule.traits ?? {}); }}>Clone authored source</button>
    <button type="button" data-testid="clone-measured-rule" disabled={!measuredRule} onClick={() => {
      if (!measuredRule) return;
      const coefficients=measuredRule.rule.flatMap(center=>[...center.frequency,...center.amplitude]);
      apply(coefficients,{...(rules.find(item=>item.cohort===measuredRule.cohort)?.traits??{})});
    }}>Clone measured particle rule into target</button>
    {measuredRule&&<p>Measured particle #{measuredRule.id} · tick {measuredRule.tick}. Clones the sampled Fourier coefficients and authored source traits, not the particle's current energy or memory. Choose a different target cohort to retain the source rule.</p>}
    <label>Mutation amplitude <input type="range" min={0} max={1} step={0.01} value={amount} onChange={event => setAmount(Number(event.target.value))} /><output>{amount.toFixed(2)}</output></label>
    <button type="button" disabled={!rule} onClick={() => { if (rule) apply(mutateCohortRule(rule.coefficients, seed, amount)); }}>Mutate target</button>
    <button type="button" disabled={!rule || !sourceRule || sourceCohort === cohort} onClick={() => { if (rule && sourceRule) apply(crossCohortRules(rule.coefficients, sourceRule.coefficients, seed)); }}>Cross target with source</button>
    <button type="button" disabled={!rule} onClick={() => update(rules.filter(item => item.cohort !== cohort))}>Revert to inherited rule</button>
    {rule && <div data-testid="cohort-traits">
      <p>Independent traits (unchecked = inherit world setting)</p>
      {COHORT_TRAITS.map(trait => {
        const value = rule.traits?.[trait.key];
        return <div key={trait.key}>
          <label><input type="checkbox" checked={value !== undefined} onChange={event => {
            const traits = { ...rule.traits };
            if (event.target.checked) traits[trait.key] = Math.max(trait.min, Math.min(trait.max, defaults[trait.key]));
            else delete traits[trait.key];
            apply(rule.coefficients, traits);
          }} />{trait.label}</label>
          <input type="range" aria-label={trait.label} disabled={value === undefined} min={trait.min} max={trait.max} step={trait.step} value={Math.max(trait.min, Math.min(trait.max, value ?? defaults[trait.key]))} onChange={event => apply(rule.coefficients, { ...rule.traits, [trait.key]: Number(event.target.value) })} />
          <output>{(value ?? defaults[trait.key]).toFixed(3)}</output>
        </div>;
      })}
    </div>}
    {error && <p role="alert">{error}</p>}
    <p>Existing particles retain their cohort and position. Authored coefficients bypass procedural mutation. Clone copies all authored traits; coefficient mutation and crossover retain target traits. Trail diffusion, ecology and render colors remain shared.</p>
  </div>;
}
