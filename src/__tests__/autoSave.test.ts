import { describe, expect, it } from "vitest";
import { autoSaveBlockedMessage, autoSaveLaunchPolicy, demoAtLaunch, newerSnapshot, playingAtLaunch } from "../autoSave";

describe("automatic save launch policy", () => {
  it("restores and writes on a plain visit", () => {
    expect(autoSaveLaunchPolicy("")).toEqual({ restore: true, write: true });
    expect(autoSaveLaunchPolicy("?particles=16384")).toEqual({ restore: true, write: true });
  });

  it("does not overwrite explicit settings links on restore or on write", () => {
    for (const search of ["?settings=Ice%20Flower", "?preset=vid2"]) {
      expect(autoSaveLaunchPolicy(search), search).toEqual({ restore: false, write: false });
    }
  });

  it("keeps one-off view overrides out of the automatic save", () => {
    for (const search of ["?volume=64", "?rayRes=480", "?raySteps=128", "?simSpeed=2", "?speed=0.5"]) {
      expect(autoSaveLaunchPolicy(search), search).toEqual({ restore: true, write: false });
    }
  });

  it("keeps embeds and automation from changing the saved settings", () => {
    for (const search of ["?embed=1&particles=16384", "?profileGpu=1", "?skipAppCompute=1"]) {
      expect(autoSaveLaunchPolicy(search), search).toEqual({ restore: false, write: false });
    }
  });
});

describe("launch param precedence over the automatic save", () => {
  it("lets an explicit ?playing param win over the restored playback state", () => {
    expect(playingAtLaunch("?playing=0", true)).toBe(false);
    expect(playingAtLaunch("?playing=1", false)).toBe(true);
  });

  it("falls back to the snapshot, then to the plain launch default", () => {
    expect(playingAtLaunch("", true)).toBe(true);
    expect(playingAtLaunch("", false)).toBe(false);
    expect(playingAtLaunch("", undefined)).toBe(true);
  });

  it("lets an explicit ?demo param win over the restored demo state", () => {
    expect(demoAtLaunch("?demo=instant", { demoMode: false, instantDemo: false })).toEqual({ demoMode: true, instantDemo: true });
    expect(demoAtLaunch("?demo=instant", { demoMode: true, instantDemo: true })).toEqual({ demoMode: true, instantDemo: true });
  });

  it("keeps the restored demo state when no demo param is present", () => {
    expect(demoAtLaunch("", { demoMode: true, instantDemo: true })).toEqual({ demoMode: true, instantDemo: true });
    expect(demoAtLaunch("", {})).toEqual({ demoMode: false, instantDemo: false });
  });
});

describe("snapshot selection", () => {
  it("prefers the newest snapshot regardless of source", () => {
    expect(newerSnapshot({ savedAt: 20 }, { savedAt: 10 })).toEqual({ savedAt: 20 });
    expect(newerSnapshot({ savedAt: 10 }, { savedAt: 20 })).toEqual({ savedAt: 20 });
    expect(newerSnapshot(null, { savedAt: 10 })).toEqual({ savedAt: 10 });
    expect(newerSnapshot({ savedAt: 10 }, null)).toEqual({ savedAt: 10 });
    expect(newerSnapshot(null, null)).toBeNull();
  });
});

describe("automatic save failure wording", () => {
  it("names a full quota separately from blocked storage", () => {
    expect(autoSaveBlockedMessage(Object.assign(new Error("full"), { name: "QuotaExceededError" }))).toContain("storage is full");
    expect(autoSaveBlockedMessage(Object.assign(new Error("denied"), { name: "SecurityError" }))).toContain("blocks local storage");
    expect(autoSaveBlockedMessage("unknown")).toContain("blocks local storage");
  });
});
