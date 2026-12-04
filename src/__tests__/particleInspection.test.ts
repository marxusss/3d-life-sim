import { describe, expect, it } from "vitest";
import { cohortAt, inspectionRenderControls, PARTICLE_STRIDE } from "../particleInspection";
import { pickParticle } from "../cameraTracking";
import type { RenderControls } from "../renderControls";

describe("particle inspection", () => {
  it("picks the actual frontmost particle from packed GPU records", () => {
    const data = new Float32Array([1, 0, 4, 7, 0, 0, 0, 0.4, 0, 0, 2, 1, 0, 0, 0, 0.6]);
    expect(PARTICLE_STRIDE).toBe(8);
    expect(cohortAt(data, 0)).toBe(7);
    expect(cohortAt(data, 1)).toBe(1);
    expect(cohortAt(data, -1)).toBeNull();
    expect(cohortAt(data, 2)).toBeNull();
    expect(pickParticle({ origin: [0, 0, 0], direction: [0, 0, 1] }, data, 2, 0.01, 7)).toBe(-1);
    expect(pickParticle({ origin: [0, 0, 0], direction: [0, 0, 1] }, data, 2, 0.01)).toBe(1);
  });

  it("preserves beauty settings and uses a separate opaque cohort view", () => {
    const beauty = Object.freeze({ particleSizePx: 1, particleMaxPx: 5, particleColorMode: "solid", bloomStrength: 0.8, dofEnabled: true, particleDensityCutoff: 0.5 } as RenderControls);
    expect(inspectionRenderControls(beauty, false)).toBe(beauty);
    const inspection = inspectionRenderControls(beauty, true);
    expect(inspection).toMatchObject({ particleColorMode: "cohort", particleBlendMode: "opaque", particleSizePx: 4, particleMaxPx: 12, particleDensityCutoff: 0, bloomStrength: 0, dofEnabled: false });
    expect(beauty.particleColorMode).toBe("solid");
    expect(beauty.bloomStrength).toBe(0.8);
    expect(inspectionRenderControls(beauty, true, 2, "hide")).toMatchObject({ inspectionCohort: 2, inspectionIsolation: "hide" });
    expect(inspectionRenderControls(beauty, false, 2, "hide")).toBe(beauty);
    expect(inspectionRenderControls(beauty, true, 2, "hide", 123)).toMatchObject({ inspectionParticleId: 123 });
    expect(inspectionRenderControls(beauty, false, 2, "hide", 123)).toBe(beauty);
  });
});
