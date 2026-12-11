import { describe, expect, it } from "vitest";
import { liveShaderSources } from "../realtimeGpuSim3d";

// The fog composite shader must bind the render uniform buffer with the exact same
// RenderUniforms layout as the splat/volume shaders. WGSL uniform layout is offset-based,
// so a hand-copied struct that drifts silently shifts fog uniform reads. Both shaders now
// interpolate the shared renderUniformsStruct; this test pins that they still expand to
// one identical definition.
function renderUniformsStruct(source: string): string {
  const start = source.indexOf("struct RenderUniforms {");
  expect(start, "shader declares struct RenderUniforms").toBeGreaterThanOrEqual(0);
  const end = source.indexOf("};", start);
  expect(end, "struct RenderUniforms is closed").toBeGreaterThan(start);
  return source.slice(start, end + 2);
}

describe("fog composite render uniforms", () => {
  it("fogComposite and splatCommon expand to the identical RenderUniforms struct", () => {
    const fogStruct = renderUniformsStruct(liveShaderSources.fogComposite);
    const splatStruct = renderUniformsStruct(liveShaderSources.splatCommon);
    expect(fogStruct).toBe(splatStruct);
  });

  it("the fog shader still declares every uniform field it reads", () => {
    const fog = liveShaderSources.fogComposite;
    const struct = renderUniformsStruct(fog);
    for (const field of ["fog_temporal_blend", "fog_frame"]) {
      expect(struct).toContain(`${field}:`);
      expect(fog).toContain(`uniforms.${field}`);
    }
  });
});
