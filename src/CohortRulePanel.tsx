import { useEffect, useState } from "react";
import { createSeededCohortRule, crossCohortRules, mutateCohortRule, parseRuleCoefficients, sanitizeCohortRules, type CohortRule } from "./cohortRules";

type Props = { cohorts: number; selectedCohort: number | null; rules: CohortRule[]; update: (rules: CohortRule[]) => void };

export function CohortRulePanel({ cohorts, selectedCohort, rules, update }: Props) {
  const [target, setTarget] = useState(0);
  const [source, setSource] = useState(0);
  const [seed, setSeed] = useState(1);
  const [amount, setAmount] = useState(0.1);
  const [error, setError] = useState("");
  const cohort = Math.min(target, cohorts - 1);
  const rule = rules.find(item => item.cohort === cohort);
  const sourceRule = rules.find(item => item.cohort === source && item.cohort < cohorts);
  const savedText = rule ? JSON.stringify(rule.coefficients) : "";
  const [draft, setDraft] = useState(savedText);
  useEffect(() => { if (selectedCohort !== null) setTarget(selectedCohort); }, [selectedCohort]);
  useEffect(() => { setDraft(savedText); setError(""); }, [cohort, savedText]);
  const apply = (coefficients: number[]) => {
    const parsed = parseRuleCoefficients(coefficients);
    if (!parsed) { setError("Enter exactly 80 finite coefficients between -16 and 16."); return; }
    update(sanitizeCohortRules([...rules.filter(item => item.cohort !== cohort), { cohort, coefficients: parsed }]));
    setError("");
  };
  const options = Array.from({ length: cohorts }, (_, i) => <option key={i} value={i}>Cohort {i + 1}{rules.some(item => item.cohort === i) ? " · authored" : ""}</option>);
  return <div data-testid="cohort-rule-panel">
    <label>Target <select value={cohort} onChange={event => setTarget(Number(event.target.value))}>{options}</select></label>
    <p>{rule ? "Explicit Fourier rule · fixed coefficients" : "Inherited global / procedural rule"}</p>
    <label>Rule coefficients (JSON)<textarea value={draft} onChange={event => setDraft(event.target.value)} rows={5} /></label>
    <button type="button" onClick={() => { try { const parsed = parseRuleCoefficients(JSON.parse(draft)); if (!parsed) throw new Error(); apply(parsed); } catch { setError("Enter exactly 80 finite coefficients between -16 and 16."); } }}>Apply without reset</button>
    <label>Seed <input type="number" value={seed} min={0} max={4294967295} step={1} onChange={event => setSeed(Math.max(0, Math.min(4294967295, Math.floor(Number(event.target.value) || 0))))} /></label>
    <button type="button" onClick={() => apply(createSeededCohortRule(seed))}>Generate authored rule</button>
    <label>Source <select value={Math.min(source, cohorts - 1)} onChange={event => setSource(Number(event.target.value))}>{options}</select></label>
    <button type="button" disabled={!sourceRule} onClick={() => { if (sourceRule) apply(sourceRule.coefficients); }}>Clone authored source</button>
    <label>Mutation amplitude <input type="range" min={0} max={1} step={0.01} value={amount} onChange={event => setAmount(Number(event.target.value))} /><output>{amount.toFixed(2)}</output></label>
    <button type="button" disabled={!rule} onClick={() => { if (rule) apply(mutateCohortRule(rule.coefficients, seed, amount)); }}>Mutate target</button>
    <button type="button" disabled={!rule || !sourceRule || source === cohort} onClick={() => { if (rule && sourceRule) apply(crossCohortRules(rule.coefficients, sourceRule.coefficients, seed)); }}>Cross target with source</button>
    <button type="button" disabled={!rule} onClick={() => update(rules.filter(item => item.cohort !== cohort))}>Revert to inherited rule</button>
    {error && <p role="alert">{error}</p>}
    <p>Existing particles retain their cohort and position. Authored coefficients bypass procedural mutation. Sensors, trail deposition and colors still use the existing global/cohort settings.</p>
  </div>;
}
