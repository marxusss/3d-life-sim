import { describe, expect, it } from "vitest";
import { encodePostUniforms, liveShaderSources } from "../realtimeGpuSim3d";

describe("post-process uniform encoding", () => {
  it("packs bloom params, tint, grade, and Spencer octave weights", () => {
    const buf = encodePostUniforms({
      bloomStrength: 0.5,
      bloomThreshold: 0.6,
      bloomRadius: 1.25,
      colorSaturation: 1.16,
      colorContrast: 1.08,
      tint: [1, 0.9, 0.8],
      levelCount: 6,
      weights: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
      chromaticAberration: 0.42,
      vignetteStrength: 0.7,
      vignetteSoftness: 0.25,
      streakStrength: 0.55,
      streakLength: 0.8,
      streakVertical: 0.3,
      flareHeight: 0.4,
      flareCutoff: 0.15
    });
    expect(buf.byteLength).toBe(128);
    const f = new Float32Array(buf);
    expect(f[0]).toBeCloseTo(0.5, 6);
    expect(f[1]).toBeCloseTo(0.6, 6);
    expect(f[2]).toBeCloseTo(1.25, 6);
    expect(f[3]).toBeCloseTo(6, 6); // levelCount
    expect(f[4]).toBeCloseTo(1, 6);
    expect(f[5]).toBeCloseTo(0.9, 6);
    expect(f[6]).toBeCloseTo(0.8, 6);
    expect(f[8]).toBeCloseTo(1.16, 6);
    expect(f[9]).toBeCloseTo(1.08, 6);
    // weights_a (offset 48 = f[12]) and weights_b (offset 64 = f[16])
    expect(f[12]).toBeCloseTo(0.1, 6);
    expect(f[15]).toBeCloseTo(0.4, 6);
    expect(f[16]).toBeCloseTo(0.5, 6);
    expect(f[17]).toBeCloseTo(0.6, 6);
    // lens = (chromatic aberration, vignette strength, vignette softness, reserved)
    expect(f[20]).toBeCloseTo(0.42, 6);
    expect(f[21]).toBeCloseTo(0.7, 6);
    expect(f[22]).toBeCloseTo(0.25, 6);
    // streak = (strength, length, vertical/star mix, reserved)
    expect(f[24]).toBeCloseTo(0.55, 6);
    expect(f[25]).toBeCloseTo(0.8, 6);
    expect(f[26]).toBeCloseTo(0.3, 6);
    // flare = (height, cutoff, reserved, reserved)
    expect(f[28]).toBeCloseTo(0.4, 6);
    expect(f[29]).toBeCloseTo(0.15, 6);
  });
});

// Mirror of the WGSL knee_prefilter bright-pass (pinned by the source guard below).
function kneePrefilter(c: [number, number, number], threshold: number): [number, number, number] {
  const br = Math.max(c[0], c[1], c[2]);
  const knee = threshold * 0.5 + 1e-5;
  let soft = Math.min(Math.max(br - threshold + knee, 0), 2 * knee);
  soft = (soft * soft) / (4 * knee + 1e-5);
  const contrib = Math.max(soft, br - threshold) / Math.max(br, 1e-5);
  return [c[0] * contrib, c[1] * contrib, c[2] * contrib];
}

describe("bloom bright-pass (prefilter knee)", () => {
  it("removes energy well below the threshold", () => {
    const out = kneePrefilter([0.1, 0.1, 0.1], 0.6);
    expect(Math.max(...out)).toBeLessThan(0.01);
  });
  it("passes energy well above the threshold roughly intact", () => {
    const out = kneePrefilter([3, 3, 3], 0.6);
    expect(out[0]).toBeGreaterThan(2.0);
  });
  it("ramps smoothly across the knee (no hard cutoff)", () => {
    const below = Math.max(...kneePrefilter([0.5, 0.5, 0.5], 0.6));
    const at = Math.max(...kneePrefilter([0.6, 0.6, 0.6], 0.6));
    const above = Math.max(...kneePrefilter([0.75, 0.75, 0.75], 0.6));
    expect(below).toBeLessThan(at);
    expect(at).toBeLessThan(above);
    expect(at).toBeGreaterThan(0); // soft knee lets a little through at the threshold
  });
});

describe("post-process shader stack", () => {
  const src = liveShaderSources.post;
  it("runs the AgX view transform (exact Wrensch inset matrix)", () => {
    expect(src).toContain("0.842479062253094");
    expect(src).toContain("fn agx(");
  });
  it("applies cheap saturation and contrast inside the final AgX composite", () => {
    expect(src).toContain("grade: vec4f");
    expect(src).toContain("fn apply_color_grade(");
    expect(src).toContain("mix(vec3f(luma), val, clamp(post.grade.x, 0.0, 2.0))");
    expect(src).toContain("clamp(post.grade.y, 0.5, 1.8)");
    expect(src).toContain("agx_eotf(apply_color_grade(agx(max(combined, vec3f(0.0)))))");
    expect(src).toContain("agx_eotf(apply_color_grade(agx(max(scene, vec3f(0.0)))))");
  });
  it("has the full bloom pyramid plus a no-bloom grade-only composite", () => {
    expect(src).toContain("fn prefilter_fs(");
    expect(src).toContain("fn downsample_fs(");
    expect(src).toContain("fn upsample_fs(");
    expect(src).toContain("fn composite_fs(");
    expect(src).toContain("fn composite_no_bloom_fs(");
  });
  it("samples every declared bloom mip with the encoded octave weights", () => {
    expect(src).toContain("@group(0) @binding(10) var bloom_m7");
    expect(src).toContain("post.weights_a.x");
    expect(src).toContain("textureSampleLevel(bloom_m7");
    expect(src).toContain("post.weights_b.w");
  });
  it("uses a neutral (non-cyan) bloom tint", () => {
    // Scene-specific tint must not be baked into the renderer.
    expect(src).not.toContain("0.30, 0.95, 0.88");
    expect(src).not.toContain("0.95, 0.88");
  });
});

// TS mirror of the WGSL tonemap_hdr highlight-lift chain in livePostShader
// (agx() -> apply_color_grade() -> agx_eotf(), then the highlight ramp). The arrays below
// hold the agx()/agx_eotf() mat3x3 constructor arguments in WGSL source order, which is
// column-major: each triple is one column, matching the WGSL `let agx_mat = mat3x3(...)`
// and `let agx_mat_inv = mat3x3(...)` literals verbatim. mat3Mul therefore computes the
// same M * v product the shader computes for any (including non-gray) input. Grade defaults
// (saturation 1, contrast 1) make apply_color_grade() the identity + [0,1] clamp.
const AGX_MAT_COLS = [
  [0.842479062253094, 0.0784335999999992, 0.0792237451477643],
  [0.0423282422610123, 0.878468636469772, 0.0791661274605434],
  [0.0423756549057051, 0.0784336, 0.879142973793104]
];
const AGX_MAT_INV_COLS = [
  [1.19687900512017, -0.0980208811401368, -0.0990297440797205],
  [-0.0528968517574562, 1.15190312990417, -0.0989611768448433],
  [-0.0529716355144438, -0.0980434501171241, 1.15107367264116]
];

type Vec3 = [number, number, number];

function mat3Mul(cols: number[][], v: Vec3): Vec3 {
  return [
    cols[0][0] * v[0] + cols[1][0] * v[1] + cols[2][0] * v[2],
    cols[0][1] * v[0] + cols[1][1] * v[1] + cols[2][1] * v[2],
    cols[0][2] * v[0] + cols[1][2] * v[1] + cols[2][2] * v[2]
  ];
}

function agxContrastApprox(x: number): number {
  const x2 = x * x;
  const x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

function agx(val: Vec3): Vec3 {
  const minEv = -12.47393;
  const maxEv = 4.026069;
  return mat3Mul(AGX_MAT_COLS, val).map((c) => {
    const l = Math.min(Math.max(Math.log2(Math.max(c, 1e-10)), minEv), maxEv);
    return agxContrastApprox((l - minEv) / (maxEv - minEv));
  }) as Vec3;
}

function agxEotf(val: Vec3): Vec3 {
  return mat3Mul(AGX_MAT_INV_COLS, val).map((c) => Math.pow(Math.max(c, 0), 2.2)) as Vec3;
}

const LUMA = (v: Vec3): number => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];

function applyColorGrade(val: Vec3): Vec3 {
  // Identity saturation/contrast at the live defaults, then the [0,1] clamp.
  return val.map((c) => Math.min(Math.max(c, 0), 1)) as Vec3;
}

// The exact live SDR look: agx_eotf(apply_color_grade(agx(combined))).
function sdrLook(combined: Vec3): Vec3 {
  return agxEotf(applyColorGrade(agx(combined)));
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

function tonemapHdr(val: Vec3, headroom: number): Vec3 {
  const combined = val.map((c) => Math.max(c, 0)) as Vec3;
  const sdr = sdrLook(combined);
  const sceneL = Math.max(LUMA(combined), 1e-6);
  const thresh = 5.0;
  const tau = 3.5;
  const r = Math.max(Math.log2(sceneL) - Math.log2(thresh), 0) / tau;
  const ext = Math.max(headroom, 0) * (1 - Math.exp(-r * r));
  const bright = smoothstep(0.6, 1.0, LUMA(sdr));
  return sdr.map((c) => c * (1 + ext * bright)) as Vec3;
}

describe("HDR-capture tonemap_hdr (highlight lift over the exact live AGX look)", () => {
  it("pins the highlight-ramp and log-range constants in the WGSL source (mirror fidelity guard)", () => {
    // Same pattern as the knee_prefilter guard: the TS mirror above is only useful if the
    // shader still contains the constants it copies.
    const src = liveShaderSources.post;
    expect(src).toContain("let thresh = 5.0;");
    expect(src).toContain("let tau = 3.5;");
    expect(src).toContain("let ext = max(headroom, 0.0) * (1.0 - exp(-r * r));");
    expect(src).toContain("let bright = smoothstep(0.6, 1.0, dot(sdr, vec3f(0.2126, 0.7152, 0.0722)));");
    expect(src).toContain("let min_ev = -12.47393;");
    expect(src).toContain("let max_ev = 4.026069;");
  });
  const mids: Vec3[] = [
    [0.05, 0.05, 0.05],
    [0.2, 0.4, 0.1],
    [1.0, 0.8, 0.6],
    [3.0, 2.0, 1.0] // scene luma ~2.14, still below the threshold of 5
  ];
  it("keeps mids (scene luma below the threshold) bit-identical to the SDR path", () => {
    for (const color of mids) {
      expect(LUMA(color)).toBeLessThan(5);
      const hdr = tonemapHdr(color, 4);
      const sdr = sdrLook(color);
      for (let i = 0; i < 3; i += 1) {
        expect(hdr[i]).toBe(sdr[i]);
      }
    }
  });
  it("lifts genuine highlights above 1.0 toward (1 + headroom) x paper-white", () => {
    const headroom = 3;
    const hdr = tonemapHdr([40, 40, 40], headroom);
    expect(Math.max(...hdr)).toBeGreaterThan(1.0);
    // sdr is display-linear [0,1] and the ramp caps at headroom, so no channel may exceed 1 + headroom.
    for (const c of hdr) {
      expect(c).toBeLessThanOrEqual(1 + headroom + 1e-9);
    }
    // Larger headroom never lowers the peak (monotonic in headroom at fixed color).
    const hdr2 = tonemapHdr([40, 40, 40], headroom * 2);
    expect(Math.max(...hdr2)).toBeGreaterThanOrEqual(Math.max(...hdr));
  });
  it("keeps every output within [0, 1 + headroom] across the bright range", () => {
    const headroom = 2;
    for (let luma = 8; luma <= 64; luma *= 2) {
      const hdr = tonemapHdr([luma, luma * 0.8, luma * 0.6], headroom);
      for (const c of hdr) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1 + headroom + 1e-9);
      }
    }
  });
});
