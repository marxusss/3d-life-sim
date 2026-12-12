// preset-rotation-evidence.mjs — evidence-integrity helpers for scripts/preset-rotation.mjs.
//
// Two problems these helpers fix in the committed preset-rotation evidence:
// 1. All four Presets/*.json files share the same presetId ("shimmer-orb"), so segments recorded
//    with only presetId cannot be told apart. Segment labels are derived from the preset FILENAME
//    (unique by construction, since readdir names are unique) instead of the shared presetId.
// 2. A fixed 5 s warmup after each budget switch under-samples the particle ramp (the committed
//    rtx5090-preset-rotation.json shows electric-current at 32.9 -> 58.9 fps across the first two
//    sample windows). Instead, poll the renderer's actual particleCount until it is stable at the
//    expected budget, with a bounded timeout.
//
// Kept as plain functions with injected sleep/readers so they are unit-testable without a browser.

export function deriveSegmentLabel(preset, index = 0) {
  const file = typeof preset?.file === "string" ? preset.file.trim() : "";
  if (file) return file.replace(/\.json$/i, "");
  const name = typeof preset?.name === "string" ? preset.name.trim() : "";
  if (name) return name;
  return `preset-${index}`;
}

// Polls readParticleCount() (async, may return null while the renderer re-initializes) until the
// value equals `expected` (when given) and has been identical for `stableReads` consecutive polls.
// Never throws on timeout: returns { settled: false, timedOut: true, ... } so the caller can still
// record the segment and flag it in the report.
export async function waitForParticleCountSettle(readParticleCount, {
  expected = null,
  pollMs = 500,
  stableReads = 4,
  timeoutMs = 180_000,
  sleep = ms => new Promise(r => setTimeout(r, ms))
} = {}) {
  const startedAt = Date.now();
  let last = undefined;
  let streak = 0;
  let polls = 0;
  for (;;) {
    const count = await readParticleCount();
    polls++;
    if (count === null || count === undefined) {
      last = null; streak = 0; // renderer diagnostics not ready yet: restart stability streak
    } else {
      const matchesExpected = expected === null || count === expected;
      streak = (count === last && matchesExpected) ? streak + 1 : 1;
      last = count;
      if (matchesExpected && streak >= stableReads) {
        return { settled: true, timedOut: false, particleCount: count, polls, elapsedMs: Date.now() - startedAt };
      }
    }
    if (Date.now() - startedAt >= timeoutMs) {
      return { settled: false, timedOut: true, particleCount: last ?? null, polls, elapsedMs: Date.now() - startedAt };
    }
    await sleep(pollMs);
  }
}
