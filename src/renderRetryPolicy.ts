// Retry policy for the live render loop's non-terminal error path.
//
// Without a bound, a persistent non-terminal render error cycles throw -> recover() ->
// throw at display refresh rate (recover() resets the renderer's failed flag, so the next
// frame throws again), spamming the console and burning GPU frames forever. This policy
// keeps a message-keyed consecutive-error counter, recovers with exponential backoff
// (frames 1, 2, 4, 8), and after RENDER_RETRY_LIMIT consecutive identical errors stops
// recovering so the loop can surface a non-fatal banner instead.
//
// Device loss never reaches this path: render() self-heals internally (the deviceLost
// branch in realtimeGpuSim3d.ts calls recover() without throwing), so the bound cannot
// delay device-loss recovery.
export const RENDER_RETRY_LIMIT = 10;

// While the renderer is in its failed state, render() throws this placeholder instead of
// the underlying error until recover() runs. It must count as the same error as the
// previous real message, otherwise the counter would reset every backoff frame.
const PREVIOUS_FAILURE_MESSAGE = "live WebGPU renderer previously failed";

export type RenderRetryState = { message: string | null; consecutive: number };

export const EMPTY_RENDER_RETRY_STATE: RenderRetryState = { message: null, consecutive: 0 };

export type RenderRetryDecision = {
  state: RenderRetryState;
  // True when recover() should run this frame (immediately on the first error of a
  // bucket, then at exponential backoff points: frames 1, 2, 4, 8, ...).
  recover: boolean;
  // True when the error should be logged / the banner state published this frame:
  // on the first error, on recover ticks, and exactly once at the exhaustion
  // transition (consecutive === limit). Sticky post-exhaustion frames never re-log,
  // so console + banner updates stay bounded even while the loop keeps spinning.
  log: boolean;
  // True once the consecutive count has reached the limit: stop recovering.
  exhausted: boolean;
};

export function nextRenderRetryDecision(
  state: RenderRetryState,
  message: string,
  limit: number = RENDER_RETRY_LIMIT
): RenderRetryDecision {
  const bucket =
    message === PREVIOUS_FAILURE_MESSAGE && state.message !== null ? state.message : message;
  const consecutive = bucket === state.message ? state.consecutive + 1 : 1;
  const exhausted = consecutive >= limit;
  const recover = !exhausted && (consecutive === 1 || (consecutive & (consecutive - 1)) === 0);
  const log = consecutive === 1 || recover || consecutive === limit;
  return { state: { message: bucket, consecutive }, recover, log, exhausted };
}
