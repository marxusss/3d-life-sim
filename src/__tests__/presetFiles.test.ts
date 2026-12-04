import { describe, expect, it } from "vitest";
import { maxPresetNameLength, sanitizePresetName } from "../presetFiles";

describe("preset names", () => {
  it("trims and bounds user-controlled preset names", () => {
    expect(sanitizePresetName("  Aurora  ", "Preset")).toBe("Aurora");
    expect(sanitizePresetName("   ", "Preset")).toBe("Preset");
    expect(sanitizePresetName("Safe\u202e.json\u0000Name", "Preset")).toBe("Safe .json Name");
    expect(sanitizePresetName("x".repeat(maxPresetNameLength + 20), "Preset")).toHaveLength(maxPresetNameLength);
  });
});
