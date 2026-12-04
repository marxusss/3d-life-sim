// Settings are persisted to localStorage after each change instead of being exported by hand.
// These helpers stay pure so the launch policy and failure wording can be unit-tested.

export const autoSaveStorageKey = "3d-life-sim.autosave.v1";
export const autoSaveDebounceMs = 500;

// Explicit launch parameters describe a one-off view, so they must not be replaced by the last
// visit's settings. Embeds also share the site origin with the main app and keep their own presets.
const restoreBlockingParams = ["settings", "preset", "profileGpu", "skipAppCompute", "embed"] as const;
const writeBlockingParams = ["profileGpu", "skipAppCompute", "embed"] as const;

export function autoSaveLaunchPolicy(search: string): { restore: boolean; write: boolean } {
  const params = new URLSearchParams(search);
  const blocks = (keys: readonly string[]) => keys.some((key) => params.has(key));
  return {
    restore: !blocks(restoreBlockingParams),
    write: !blocks(writeBlockingParams)
  };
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
