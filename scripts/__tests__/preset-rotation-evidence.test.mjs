// preset-rotation-evidence.test.mjs — plain node tests (vitest include covers only src/**).
// Run: node scripts/__tests__/preset-rotation-evidence.test.mjs
import assert from "node:assert/strict";
import { deriveSegmentLabel, waitForParticleCountSettle } from "../preset-rotation-evidence.mjs";

// --- deriveSegmentLabel: unique labels despite the shared presetId in all Presets/*.json ---
{
  const shared = "shimmer-orb";
  const presets = [
    { file: "default.json", name: "Default", presetId: shared },
    { file: "electric-current.json", name: "Electric Current", presetId: shared },
    { file: "ice-flower.json", name: "Ice Flower", presetId: shared },
    { file: "viridian-aurora.json", name: "Viridian Aurora", presetId: shared }
  ];
  const labels = presets.map((p, i) => deriveSegmentLabel(p, i));
  assert.deepEqual(labels, ["default", "electric-current", "ice-flower", "viridian-aurora"]);
  assert.equal(new Set(labels).size, 4, "labels must be unique when presetId is shared");
}
{
  assert.equal(deriveSegmentLabel({ file: "A.JSON", presetId: "x" }, 0), "A", "extension strip is case-insensitive");
  assert.equal(deriveSegmentLabel({ name: "Fallback Name", presetId: "x" }, 1), "Fallback Name");
  assert.equal(deriveSegmentLabel({ presetId: "x" }, 2), "preset-2");
  assert.equal(deriveSegmentLabel(null, 3), "preset-3");
  assert.equal(deriveSegmentLabel({ file: "  spaced.json  " }, 0), "spaced");
}

// --- waitForParticleCountSettle: stability polling with bounded timeout, never throws ---
const makeSleep = () => { const calls = []; return { calls, sleep: async ms => { calls.push(ms); } }; };
const readerFrom = sequence => { let i = 0; return async () => (i < sequence.length ? sequence[i++] : sequence[sequence.length - 1]); };

{ // settles once expected count repeats stableReads times
  const { calls, sleep } = makeSleep();
  const res = await waitForParticleCountSettle(readerFrom([65536, 65536, 3_400_000, 3_400_000, 3_400_000, 3_400_000]), { expected: 3_400_000, stableReads: 3, pollMs: 500, timeoutMs: 60_000, sleep });
  assert.deepEqual({ settled: res.settled, timedOut: res.timedOut, particleCount: res.particleCount }, { settled: true, timedOut: false, particleCount: 3_400_000 });
  assert.equal(res.polls, 5);
  assert.deepEqual(calls, [500, 500, 500, 500], "one sleep per non-final poll");
}
{ // expected=null: stability alone settles
  const res = await waitForParticleCountSettle(readerFrom([7, 7, 7]), { stableReads: 3, sleep: makeSleep().sleep });
  assert.equal(res.settled, true);
  assert.equal(res.particleCount, 7);
}
{ // null reads (renderer re-initializing) restart the stability streak
  const res = await waitForParticleCountSettle(readerFrom([100, null, 100, 100, 100]), { stableReads: 3, sleep: makeSleep().sleep });
  assert.equal(res.settled, true);
  assert.equal(res.particleCount, 100);
  assert.equal(res.polls, 5);
}
{ // oscillating count never settles; bounded timeout returns instead of throwing
  let i = 0;
  const res = await waitForParticleCountSettle(async () => (i++ % 2 ? 101 : 100), { expected: 100, stableReads: 2, pollMs: 1, timeoutMs: 5, sleep: makeSleep().sleep });
  assert.equal(res.settled, false);
  assert.equal(res.timedOut, true);
  assert.ok(res.particleCount === 100 || res.particleCount === 101);
}
{ // expected count never reached: still bounded
  const res = await waitForParticleCountSettle(readerFrom([65536]), { expected: 3_400_000, stableReads: 2, pollMs: 1, timeoutMs: 5, sleep: makeSleep().sleep });
  assert.equal(res.timedOut, true);
  assert.equal(res.particleCount, 65536);
}

console.log("preset-rotation-evidence tests passed");
