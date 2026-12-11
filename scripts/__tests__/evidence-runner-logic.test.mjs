// Focused checks for the evidence-runner fixes (run: node scripts/__tests__/evidence-runner-logic.test.mjs).
// Vitest only includes src/**/*.test.ts(x), so this is a plain node assert script invoked
// directly from PR verification.
import assert from "node:assert/strict";
import { runProbe } from "../probe-retry.mjs";
import { summarizeParityRows } from "../parity-verdict.mjs";

// 1. Transient busy errors retry with the 1s delay, then resolve.
{
  const waits = [];
  const page = { waitForTimeout: async ms => { waits.push(ms); } };
  let calls = 0;
  const evaluate = async () => {
    calls += 1;
    if (calls <= 2) throw new Error("probe rejected: World renderer is busy");
    return { ok: true };
  };
  const result = await runProbe(page, evaluate, {}, "test sweep");
  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 3);
  assert.deepEqual(waits, [1000, 1000]);
}

// 2. A genuine (non-busy) error throws on the first attempt with no retry delay.
{
  const waits = [];
  const page = { waitForTimeout: async ms => { waits.push(ms); } };
  let calls = 0;
  const evaluate = async () => { calls += 1; throw new Error("HDR capture unavailable"); };
  await assert.rejects(() => runProbe(page, evaluate, {}, "test sweep"), /HDR capture unavailable/);
  assert.equal(calls, 1);
  assert.equal(waits.length, 0);
}

// 3. Persistent busy errors exhaust the attempt budget and report "did not settle".
{
  const page = { waitForTimeout: async () => {} };
  let calls = 0;
  await assert.rejects(
    () => runProbe(page, async () => { calls += 1; throw new Error("World is not initialized"); }, {}, "test sweep", { attempts: 3, delayMs: 0 }),
    /test sweep did not settle/
  );
  assert.equal(calls, 3);
}

// 4. Mixed parity outcome (12 gated, 6 exact) is the documented exit-1 case, not invalid evidence.
{
  const rows = Array.from({ length: 12 }, (_, i) => ({ gatePassed: true, exact: i < 6 }));
  const summary = summarizeParityRows(rows);
  assert.equal(summary.fixtures, 12);
  assert.equal(summary.gated, 12);
  assert.equal(summary.exactMatches, 6);
  assert.equal(summary.scanlineExactlyEquivalent, false);
  assert.equal(summary.verdict, "NOT_EXACTLY_EQUIVALENT");
  assert.equal(summary.exitCode, 1);
}

// 5. All fixtures gated and exactly equivalent: proven, exit 0.
{
  const rows = Array.from({ length: 12 }, () => ({ gatePassed: true, exact: true }));
  const summary = summarizeParityRows(rows);
  assert.equal(summary.verdict, "EXACT_EQUIVALENCE_PROVEN");
  assert.equal(summary.scanlineExactlyEquivalent, true);
  assert.equal(summary.exitCode, 0);
}

// 6. All gated, none exact: not equivalent, exit 1 (unchanged behavior).
{
  const rows = Array.from({ length: 12 }, () => ({ gatePassed: true, exact: false }));
  const summary = summarizeParityRows(rows);
  assert.equal(summary.verdict, "NOT_EXACTLY_EQUIVALENT");
  assert.equal(summary.exitCode, 1);
}

// 7. An errored or gate-failed row anywhere is invalid evidence, exit 2.
{
  // In the runner scripts an errored capture leaves gatePassed null (row.error set).
  const rows = [
    ...Array.from({ length: 11 }, () => ({ gatePassed: true, exact: true })),
    { gatePassed: null, exact: null, error: "capture failed" }
  ];
  const gatedFail = summarizeParityRows([...rows.slice(0, 11), { gatePassed: false, exact: null }]);
  const errored = summarizeParityRows(rows);
  for (const summary of [gatedFail, errored]) {
    assert.equal(summary.verdict, "INVALID_EVIDENCE");
    assert.equal(summary.exitCode, 2);
    assert.equal(summary.scanlineExactlyEquivalent, false);
  }
}

console.log("evidence-runner-logic tests passed");
