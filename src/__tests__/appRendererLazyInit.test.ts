import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Source-level guard in the style of publicSurface.test.ts: the live renderer must be
// created lazily once per mount, not via a useRef argument that React evaluates on every
// render (~5 Hz panel publishes and slider drags would each construct and discard a
// full RealtimeGpuSim3d, including its computeRuleEvidence rule-signature work).
const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

describe("live renderer lazy initialization", () => {
  it("does not construct RealtimeGpuSim3d in a per-render useRef argument", () => {
    expect(appSource).not.toContain("useRef(new RealtimeGpuSim3d())");
  });

  it("creates the renderer once per mount through a useState initializer", () => {
    expect(appSource).toContain("useState(() => new RealtimeGpuSim3d())");
  });
});
