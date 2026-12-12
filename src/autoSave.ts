// Settings are persisted to localStorage after each change instead of being exported by hand.
// These helpers stay pure so the launch policy and failure wording can be unit-tested.

import { demoLaunchFromSearch, shouldStartPlaying } from "./launchOptions";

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

// An explicit ?playing / ?demo launch param describes the current launch, so it wins over the
// last visit's saved playback/demo state: a shared ?playing=0 or ?demo=instant link must behave
// the same for a first-time visitor and for someone with a prior autosave. Without the param the
// snapshot decides, and with no snapshot the plain launch default applies.
export function playingAtLaunch(search: string, savedPlaying: boolean | undefined): boolean {
  const params = new URLSearchParams(search);
  if (params.has("playing")) return params.get("playing") !== "0";
  return savedPlaying ?? shouldStartPlaying(search);
}

export function demoAtLaunch(
  search: string,
  saved: { demoMode?: boolean; instantDemo?: boolean }
): { demoMode: boolean; instantDemo: boolean } {
  const launch = demoLaunchFromSearch(search);
  if (new URLSearchParams(search).has("demo")) {
    return { demoMode: launch.idle, instantDemo: launch.instant };
  }
  return { demoMode: saved.demoMode ?? launch.idle, instantDemo: saved.instantDemo ?? launch.instant };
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
