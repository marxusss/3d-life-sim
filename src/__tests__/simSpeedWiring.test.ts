import { describe, expect, it } from "vitest";
import {
  analyzeSimSpeedSamples,
  type SimSpeedLabEvent,
  type SimSpeedLabReport,
  type SimSpeedLabSample
} from "../simSpeedLab";

// Contract-level test for the SimSpeedDebugLab publish cycle, which lives in a
// React component and therefore cannot be exercised under the node-only vitest
// environment (no jsdom). The helpers below mirror the component's contract
// one-for-one (see SimSpeedDebugLab.tsx renderErrorsRef / publishSnapshot /
// clearSamples, and PR #9 for the reference implementation):
//
//   - the render-error accumulator (renderErrorsRef) survives across frames and
//     is merged into every publishSnapshot result, because the sample-driven
//     analyzeSimSpeedSamples() rebuild would otherwise erase render errors
//     (buildSample hardcodes renderErrorEvents: 0);
//   - clearSamples resets the accumulator so a new run starts clean;
//   - accumulator events are capped at 64, matching the report event cap.

type RenderErrorAccumulator = { count: number; events: SimSpeedLabEvent[] };

const MAX_ACCUMULATED_EVENTS = 64;

function makeAccumulator(): RenderErrorAccumulator {
  return { count: 0, events: [] };
}

// Mirrors the component catch path: record the error in the persistent
// accumulator instead of only in the current snapshot report.
function recordRenderError(accumulator: RenderErrorAccumulator, sample: SimSpeedLabSample): void {
  accumulator.count += 1;
  accumulator.events = [
    ...accumulator.events,
    {
      frame: sample.frame,
      timestep: sample.timestep,
      kind: "render-error" as const,
      value: -1,
      renderLerpT: sample.renderLerpT
    }
  ].slice(-MAX_ACCUMULATED_EVENTS);
}

// Mirrors publishSnapshot: analyze the samples, then apply the accumulator.
function publishSnapshot(samples: readonly SimSpeedLabSample[], accumulator: RenderErrorAccumulator): SimSpeedLabReport {
  const report = analyzeSimSpeedSamples(samples);
  if (accumulator.count === 0) return report;
  return {
    ...report,
    renderErrorEvents: report.renderErrorEvents + accumulator.count,
    events: [...report.events, ...accumulator.events].slice(-MAX_ACCUMULATED_EVENTS)
  };
}

// Mirrors the component buildSample: steady healthy frame with renderErrorEvents
// hardcoded to 0 — the reason sample-driven rebuilds erase accumulated errors.
function makeSample(frame: number): SimSpeedLabSample {
  return {
    frame,
    timestep: frame,
    simulationTime: frame / 60,
    simulationTimeAdvance: 1,
    renderLerpT: 0,
    statsReadMs: 0,
    statsReadPending: false,
    frameTimeMs: 16,
    cpuFrameTimeMs: 8,
    renderErrorEvents: 0,
    meanLuma: 0.5,
    lumaDelta: 0,
    meanChannelDelta: 0.01,
    maxChannelDelta: 0.02,
    stepScales: [1]
  };
}

function makeSamples(count: number): SimSpeedLabSample[] {
  return Array.from({ length: count }, (_, index) => makeSample(index));
}

describe("sim speed lab publish-cycle contract (component wiring mirror)", () => {
  it("keeps a render error across repeated sample-driven report rebuilds", () => {
    const accumulator = makeAccumulator();
    const samples = makeSamples(6);
    recordRenderError(accumulator, samples[3]);
    // The component republishes via analyzeSimSpeedSamples on later frames
    // (frame % 6 === 0); every published report must still surface the error.
    for (let cycle = 0; cycle < 5; cycle += 1) {
      const report = publishSnapshot(samples, accumulator);
      expect(report.renderErrorEvents).toBe(1);
      expect(report.events.filter((event) => event.kind === "render-error")).toHaveLength(1);
    }
  });

  it("characterizes the erasure the accumulator exists to prevent: analyze alone drops render errors", () => {
    const samples = makeSamples(6);
    // Simulates the pre-fix component: errors were written straight into the
    // snapshot report and the next analyze rebuild zeroed them out.
    const naiveFirst = analyzeSimSpeedSamples(samples);
    const rebuilt = analyzeSimSpeedSamples(samples);
    expect(naiveFirst.renderErrorEvents).toBe(0);
    expect(rebuilt.renderErrorEvents).toBe(0);
    // ... while the accumulator contract keeps the same error visible.
    const accumulator = makeAccumulator();
    recordRenderError(accumulator, samples[3]);
    expect(publishSnapshot(samples, accumulator).renderErrorEvents).toBe(1);
  });

  it("is identity when no render errors were recorded", () => {
    const samples = makeSamples(14);
    const accumulator = makeAccumulator();
    const published = publishSnapshot(samples, accumulator);
    const analyzed = analyzeSimSpeedSamples(samples);
    expect(published).toEqual(analyzed);
    expect(published.renderErrorEvents).toBe(0);
  });

  it("clearSamples semantics: resetting the accumulator clears errors from later publishes", () => {
    const samples = makeSamples(8);
    const accumulator = makeAccumulator();
    recordRenderError(accumulator, samples[2]);
    expect(publishSnapshot(samples, accumulator).renderErrorEvents).toBe(1);
    // Mirrors clearSamples(): fresh accumulator for the new run.
    const reset = makeAccumulator();
    const report = publishSnapshot(samples, reset);
    expect(report.renderErrorEvents).toBe(0);
    expect(report.events.filter((event) => event.kind === "render-error")).toHaveLength(0);
  });

  it("caps accumulated render-error events at 64 while preserving the total count", () => {
    const samples = makeSamples(6);
    const accumulator = makeAccumulator();
    for (const sample of samples) {
      recordRenderError(accumulator, sample);
      for (let extra = 0; extra < 10; extra += 1) {
        recordRenderError(accumulator, sample);
      }
    }
    expect(accumulator.count).toBe(66);
    expect(accumulator.events).toHaveLength(MAX_ACCUMULATED_EVENTS);
    const report = publishSnapshot(samples, accumulator);
    expect(report.renderErrorEvents).toBe(66);
    expect(report.events).toHaveLength(MAX_ACCUMULATED_EVENTS);
    expect(report.events.every((event) => event.kind === "render-error")).toBe(true);
  });
});
