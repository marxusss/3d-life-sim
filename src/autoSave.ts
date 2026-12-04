// Settings are persisted to localStorage after each change instead of being exported by hand.
// These helpers stay pure so the launch policy and failure wording can be unit-tested.

export const autoSaveStorageKey = "3d-life-sim.autosave.v1";
export const autoSaveDebounceMs = 500;

// Explicit launch parameters describe a one-off view, so they must not be replaced by the last
// visit's settings. Embeds also share the site origin with the main app and keep their own presets.
const restoreBlockingParams = ["settings", "preset", "profileGpu", "skipAppCompute", "embed"] as const;
// One-off launch state should not replace the visitor's own automatic save. Only parameters that
// tune the running view without describing a saved look may write; a shared link that pins a
// preset, volume, render resolution, or any visual override stays a view, not a new default.
const writeSafeParams = new Set(["particles", "playing", "demo", "audio", "sdrCanvas", "parallelPipelines"]);

export function autoSaveLaunchPolicy(search: string): { restore: boolean; write: boolean } {
  const params = new URLSearchParams(search);
  const blocks = (keys: readonly string[]) => keys.some((key) => params.has(key));
  return {
    restore: !blocks(restoreBlockingParams),
    write: [...params.keys()].every((key) => writeSafeParams.has(key))
  };
}

export function newerSnapshot<T extends { savedAt: number }>(a: T | null, b: T | null): T | null {
  if (!a) return b;
  if (!b) return a;
  return a.savedAt >= b.savedAt ? a : b;
}

export function autoSaveBlockedMessage(error: unknown): string {
  const name = typeof error === "object" && error !== null && "name" in error
    ? String((error as { name?: unknown }).name ?? "")
    : "";
  if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") {
    return "Automatic saving stopped: this browser's storage is full. Delete a preset or free site data, then change a setting to try again.";
  }
  return "Automatic saving is unavailable: this browser blocks local storage. Settings still work for this visit.";
}
