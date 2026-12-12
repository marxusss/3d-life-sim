import { describe, expect, it } from "vitest";
import { curatedPresetIds } from "../curatedPresets";
import { livePresets } from "../livePresets";
import { filenameSlug, sanitizePresetName } from "../presetFiles";

// Mirrors App.tsx loadFileBackedSettings: the repo ships curated presets as raw JSON files,
// each loaded through settingsPresetFromUnknown after its id is overridden with
// `file-${filenameSlug(fileName)}`. A file that fails to parse, lacks a live config source, or
// references an unknown presetId is silently skipped or downgraded, so a curated preset can
// vanish from the picker with no runtime signal. These tests pin the load contract.
const presetFiles = import.meta.glob<string>("../../Presets/*.json", {
  eager: true,
  import: "default",
  query: "?raw"
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const fileNames = Object.keys(presetFiles).map((path) => path.split("/").pop() ?? path);

function parsedPreset(fileName: string): Record<string, unknown> {
  const json = presetFiles[`../../Presets/${fileName}`];
  const parsed: unknown = JSON.parse(json);
  if (!isRecord(parsed)) throw new Error(`${fileName} must parse to a JSON object`);
  return parsed;
}

describe("curated preset files load like curated presets", () => {
  it("covers exactly the curated preset ids, one file each", () => {
    const derivedIds = fileNames.map((fileName) => `file-${filenameSlug(fileName)}`);
    expect(derivedIds).toHaveLength(new Set(derivedIds).size);
    for (const id of curatedPresetIds) {
      expect(derivedIds.filter((derived) => derived === id), `${id} must match exactly one Presets file`).toHaveLength(1);
    }
    for (const derived of derivedIds) {
      expect(curatedPresetIds, `${derived} must be a curated preset id`).toContain(derived);
    }
  });

  it("never carries an internal id that disagrees with the derived id", () => {
    // Files may omit id (App.tsx fills the derived id on load), but a present id must match:
    // a stale id like the former "file-ar10-json" survives id-trusting import paths.
    for (const fileName of fileNames) {
      const parsed = parsedPreset(fileName);
      if (parsed.id !== undefined) {
        expect(parsed.id, `${fileName} internal id`).toBe(`file-${filenameSlug(fileName)}`);
      }
    }
  });

  it("passes the settingsPresetFromUnknown acceptance gates for every file", () => {
    const livePresetIds = livePresets.map((preset) => preset.id);
    for (const fileName of fileNames) {
      const parsed = parsedPreset(fileName);
      // settingsPresetFromUnknown returns null (file skipped) without one of these keys.
      const liveSource = isRecord(parsed.liveConfig) ? parsed.liveConfig
        : isRecord(parsed.live) ? parsed.live
        : isRecord(parsed.config) ? parsed.config
        : null;
      expect(liveSource, `${fileName} needs liveConfig/live/config`).not.toBeNull();
      // An unknown presetId silently falls back to livePresets[0].id, misrepresenting the file.
      expect(livePresetIds, `${fileName} presetId must be a live preset`).toContain(parsed.presetId);
      // The name falls back to the file name when missing; curated files should state it.
      const name = sanitizePresetName(parsed.name, fileName);
      expect(typeof parsed.name === "string" && parsed.name.trim().length > 0, `${fileName} needs a name`).toBe(true);
      expect(name.length).toBeGreaterThan(0);
    }
  });
});
