// Shared scanline-parity summary/exit-code computation for render-parity.mjs and
// parity-active.mjs. Contract (per both scripts' headers):
//   exit 0 = every fixture passed the repeat-reference gate and the candidate is exactly equivalent
//   exit 1 = at least one fixture was gated but not exactly equivalent
//   exit 2 = invalid evidence (a fixture errored or failed the gate)
export function summarizeParityRows(rows) {
  const gated = rows.filter(r => r.gatePassed === true);
  const exact = gated.filter(r => r.exact === true);
  const scanlineExactlyEquivalent = gated.length === rows.length && exact.length === rows.length;
  const gateOrCaptureFailed = gated.length !== rows.length;
  const verdict = scanlineExactlyEquivalent
    ? "EXACT_EQUIVALENCE_PROVEN"
    : gateOrCaptureFailed
      ? "INVALID_EVIDENCE"
      : "NOT_EXACTLY_EQUIVALENT";
  const exitCode = scanlineExactlyEquivalent ? 0 : verdict === "INVALID_EVIDENCE" ? 2 : 1;
  return {
    fixtures: rows.length,
    gated: gated.length,
    exactMatches: exact.length,
    scanlineExactlyEquivalent,
    verdict,
    exitCode
  };
}
