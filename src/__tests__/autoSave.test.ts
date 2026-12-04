import { describe, expect, it } from "vitest";
import { autoSaveBlockedMessage, autoSaveLaunchPolicy, newerSnapshot } from "../autoSave";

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
