import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTROL_HINTS, controlHint } from "../controlHints";

const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

function controlLabels(title: string): string[] {
  const start = appSource.indexOf(`<ControlGroup title="${title}">`);
  expect(start, `${title} section exists`).toBeGreaterThan(-1);
  const end = appSource.indexOf("</ControlGroup>", start);
  expect(end, `${title} section closes`).toBeGreaterThan(start);
  return [...appSource.slice(start, end).matchAll(/\blabel="([^"]+)"/g)].map((match) => match[1]);
}

describe("control hints", () => {
  it.each(["Motion", "Emergent Behaviors"])("%s controls all have a hover hint", (title) => {
    const labels = controlLabels(title);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.filter((label) => !controlHint(label)?.trim())).toEqual([]);
  });

  it("keeps every hint descriptive rather than a placeholder", () => {
    for (const [label, text] of Object.entries(CONTROL_HINTS)) {
      expect(text.trim().length, label).toBeGreaterThan(15);
    }
  });
});
