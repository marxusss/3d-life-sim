import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { liveShaderSources, renderUniformByteLength } from "../realtimeGpuSim3d";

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

// The shared struct must exactly fill the 512-byte uniform buffer the encoder allocates
// (renderUniformByteLength), and encodeRenderUniforms must never write past its end.
// The field-order snapshot below makes any addition, rename, or reorder a deliberate,
// test-visible change instead of a silent uniform-layout drift.
describe("render uniform buffer sizing", () => {
  const EXPECTED_RENDER_UNIFORM_FIELDS = [
  "resolution",
  "width",
  "height",
  "depth",
  "particle_count",
  "voxel_count",
  "timestep",
  "density",
  "exposure",
  "focus_distance",
  "aperture",
  "overlay",
  "palette",
  "filament",
  "yaw_cos",
  "yaw_sin",
  "pitch_cos",
  "pitch_sin",
  "distance",
  "ray_steps",
  "fog_step_scale",
  "fog_temporal_blend",
  "fog_blue_noise",
  "fog_frame",
  "field_texture_mode",
  "empty_space_skip",
  "empty_space_threshold",
  "empty_space_stride",
  "particle_size_px",
  "particle_min_px",
  "particle_max_px",
  "particle_opacity",
  "particle_blend_mode",
  "particle_density_cutoff",
  "particle_density_radius",
  "trail_opacity",
  "trail_threshold",
  "render_layer",
  "camera_pan_x",
  "camera_pan_y",
  "trail_color_mode",
  "fog_tint_r",
  "fog_tint_g",
  "fog_tint_b",
  "particle_tint_r",
  "particle_tint_g",
  "particle_tint_b",
  "scene_brightness",
  "particle_brightness",
  "fog_brightness",
  "particle_color_mode",
  "particle_velocity_stretch",
  "particle_stretch",
  "particle_gradient_sensitivity",
  "focal_k",
  "dof_blur",
  "dof_debug",
  "render_lerp_t",
  "dof_enabled",
  "density_pass_strength",
  "density_small_scale",
  "density_large_scale",
  "density_large_threshold",
  "density_contrast_gain",
  "density_contrast_balance",
  "density_emission_power",
  "density_occlusion",
  "cohorts",
  "particle_slow_cutoff",
  "particle_glow_core",
  "particle_hot_core",
  "accumulation_strength",
  "accumulation_radius",
  "accumulation_curve",
  "accumulation_memory",
  "accumulation_noise_reject",
  "particle_density_reference",
  "particle_density_normalize",
  "particle_density_softness",
  "particle_support_mask",
  "particle_support_radius",
  "particle_support_neighbors",
  "particle_support_flow",
  "particle_support_grid_size",
  "particle_stretch_min",
  "particle_stretch_speed",
  "particle_speed_cutoff",
  "variation_master",
  "variation_time",
  "variation_drift",
  "variation_noise_mix",
  "variation_freq",
  "variation_octaves",
  "variation_gain",
  "variation_lacunarity",
  "variation_size_amount",
  "variation_size_curve",
  "variation_size_min",
  "variation_size_max",
  "variation_bright_amount",
  "variation_bright_curve",
  "variation_bright_min",
  "variation_bright_max",
  "variation_opacity_amount",
  "variation_opacity_curve",
  "variation_opacity_min",
  "variation_opacity_max",
  "variation_color_amount",
  "variation_color_curve",
  "variation_color_min",
  "variation_color_max",
  "domain_shape",
  "audio_low",
  "audio_mid",
  "audio_high",
  "particle_color_mode_from",
  "particle_color_blend",
  "particle_cutoff_prepass",
  "inspection_cohort",
  "inspection_isolation",
  "inspection_particle_id",
  "splat_scanline",
  "_reserved_123",
  "particle_exponent",
  "particle_brightness_boost",
  "particle_support_smoothing",
  "particle_haze_cull"
  ];

  function renderUniformFields(source: string): { name: string; type: string }[] {
    return [...renderUniformsStruct(source).matchAll(/^\s*(\w+):\s*(vec2f|f32|u32),\s*$/gm)].map(
      (m) => ({ name: m[1], type: m[2] }),
    );
  }

  it("the shared struct's slot count exactly fills renderUniformByteLength", () => {
    const slots = renderUniformFields(liveShaderSources.splatCommon).reduce(
      (n, field) => n + (field.type === "vec2f" ? 2 : 1),
      0,
    );
    expect(slots * 4).toBe(renderUniformByteLength);
  });

  it("encodeRenderUniforms never writes past the buffer end", () => {
    const source = readFileSync(new URL("../realtimeGpuSim3d.ts", import.meta.url), "utf8");
    const start = source.indexOf("function encodeRenderUniforms");
    const end = source.indexOf("function renderLayerToUniform");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const slots = [...source.slice(start, end).matchAll(/[fu]32\[(\d+)\]/g)].map((m) => Number(m[1]));
    expect(Math.max(...slots) + 1).toBeLessThanOrEqual(renderUniformByteLength / 4);
  });

  it("pins the RenderUniforms field count and order", () => {
    const names = renderUniformFields(liveShaderSources.splatCommon).map((f) => f.name);
    expect(names).toEqual(EXPECTED_RENDER_UNIFORM_FIELDS);
  });
});
