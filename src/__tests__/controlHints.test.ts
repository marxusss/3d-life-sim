import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTROL_HINTS, controlHint } from "../controlHints";

const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

// Matches both `label="..."` control-row labels and `aria-label="..."` group
// attributes; the aria-label cases are handled by NON_CONTROL_LABELS below.
const LABEL_PATTERN = /\blabel="([^"]+)"/g;

// Labels that intentionally have no CONTROL_HINTS entry: they are aria-label
// attributes on group affordances (or a free-text input whose placeholder
// already names it), not labeled control rows rendered with the hint title.
const NON_CONTROL_LABELS = new Set([
  "Preset name", // aria-label of the free-text preset naming input
  "Pointer tool" // aria-label of the pointer tool button group
]);

function controlGroupTitles(): string[] {
  return [...appSource.matchAll(/<ControlGroup title="([^"]+)">/g)].map((match) => match[1]);
}

function controlLabels(title: string): string[] {
  const start = appSource.indexOf(`<ControlGroup title="${title}">`);
  expect(start, `${title} section exists`).toBeGreaterThan(-1);
  const end = appSource.indexOf("</ControlGroup>", start);
  expect(end, `${title} section closes`).toBeGreaterThan(start);
  return [...appSource.slice(start, end).matchAll(LABEL_PATTERN)].map((match) => match[1]);
}

describe("control hints", () => {
  it("scans every ControlGroup section in App.tsx", () => {
    const titles = controlGroupTitles();
    expect(titles.length).toBeGreaterThanOrEqual(15);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it.each(controlGroupTitles())("%s controls all have a hover hint", (title) => {
    const labels = controlLabels(title).filter((label) => !NON_CONTROL_LABELS.has(label));
    expect(labels.filter((label) => !controlHint(label)?.trim())).toEqual([]);
  });

  it("keeps every hint descriptive rather than a placeholder", () => {
    for (const [label, text] of Object.entries(CONTROL_HINTS)) {
      expect(text.trim().length, label).toBeGreaterThan(15);
    }
  });
});
