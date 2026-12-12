import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EMPTY_RENDER_RETRY_STATE,
  RENDER_RETRY_LIMIT,
  nextRenderRetryDecision,
  type RenderRetryState
} from "../renderRetryPolicy";

const PERSISTENT = "live WebGPU render validation failed: boom";
const PLACEHOLDER = "live WebGPU renderer previously failed";

function run(messages: string[], state: RenderRetryState = EMPTY_RENDER_RETRY_STATE) {
  let current = state;
  return messages.map((message) => {
    const decision = nextRenderRetryDecision(current, message);
    current = decision.state;
    return decision;
  });
}

describe("render loop retry policy", () => {
  it("recovers immediately on the first non-terminal error", () => {
    const decision = nextRenderRetryDecision(EMPTY_RENDER_RETRY_STATE, PERSISTENT);
    expect(decision).toMatchObject({ recover: true, log: true, exhausted: false });
    expect(decision.state).toEqual({ message: PERSISTENT, consecutive: 1 });
  });

  it("recovers at exponential backoff points and stays quiet between them", () => {
    const decisions = run([PERSISTENT, PERSISTENT, PERSISTENT, PERSISTENT]);
    // Frames 1 and 2 recover (backoff points), frame 3 does not recover or log.
    expect(decisions.map((d) => d.recover)).toEqual([true, true, false, true]);
    expect(decisions.map((d) => d.log)).toEqual([true, true, false, true]);
    expect(decisions[2].state.consecutive).toBe(3);
  });

  it("counts the placeholder failure message under the previous real error", () => {
    const decisions = run([PERSISTENT, PLACEHOLDER, PLACEHOLDER]);
    // Backoff frames throw the placeholder until recover() runs; they must not reset
    // the counter or start a new bucket.
    expect(decisions.map((d) => d.state.consecutive)).toEqual([1, 2, 3]);
    expect(decisions[2].state.message).toBe(PERSISTENT);
  });

  it("treats the placeholder as its own bucket when no prior error exists", () => {
    const decision = nextRenderRetryDecision(EMPTY_RENDER_RETRY_STATE, PLACEHOLDER);
    expect(decision.state).toEqual({ message: PLACEHOLDER, consecutive: 1 });
  });

  it("restarts the counter when a different error arrives", () => {
    const decisions = run([PERSISTENT, PERSISTENT, "some other error"]);
    expect(decisions.map((d) => d.state.consecutive)).toEqual([1, 2, 1]);
    expect(decisions[2].state.message).toBe("some other error");
    expect(decisions[2].recover).toBe(true);
  });

  it("stops recovering after RENDER_RETRY_LIMIT consecutive identical errors", () => {
    const decisions = run(Array.from({ length: RENDER_RETRY_LIMIT + 2 }, () => PERSISTENT));
    const limitIndex = RENDER_RETRY_LIMIT - 1;
    expect(decisions.slice(0, limitIndex).every((d) => !d.exhausted)).toBe(true);
    expect(decisions[limitIndex].exhausted).toBe(true);
    expect(decisions[limitIndex].recover).toBe(false);
    expect(decisions[limitIndex].log).toBe(true);
    // Exhaustion is sticky: further identical errors keep reporting exhausted without
    // recovering. The loop keeps re-arming frames but stays silent: console/banner log
    // fires exactly once at the transition (consecutive === limit), never again, until
    // a successful frame resets the state.
    expect(decisions.slice(limitIndex).every((d) => d.exhausted && !d.recover)).toBe(true);
    expect(decisions[limitIndex].log).toBe(true);
    expect(decisions.slice(limitIndex + 1).every((d) => !d.log)).toBe(true);
  });

  it("honors a custom limit", () => {
    const decisions = run(["a", "a", "a"], EMPTY_RENDER_RETRY_STATE);
    // Default limit 10 never exhausts here; limit 3 exhausts on the third error.
    expect(nextRenderRetryDecision({ message: "a", consecutive: 2 }, "a", 3).exhausted).toBe(true);
    expect(decisions[2].exhausted).toBe(false);
  });

  it("is wired into the App render loop", () => {
    const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    expect(appSource).toContain("nextRenderRetryDecision(retryState, message)");
    expect(appSource).toContain("retryState = EMPTY_RENDER_RETRY_STATE;");
  });
});
