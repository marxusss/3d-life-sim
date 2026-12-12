import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureHdrWebGpuCanvas } from "../webgpuCanvas";

// The unit env is "node" (no DOM/WebGPU), so we stub the minimal globals configureHdrWebGpuCanvas
// touches: GPUTextureUsage, navigator.gpu.getPreferredCanvasFormat, and window (only read by
// shouldUseSdrCanvas). The mocked GPUCanvasContext records every configure() call and can be
// told to throw on specific calls.
type ConfigureRecord = {
  format: string;
  colorSpace?: string;
  toneMapping?: { mode: string };
  usage?: number;
};

function createMockContext(onConfigure: (callIndex: number) => void) {
  const calls: ConfigureRecord[] = [];
  const context = {
    configure: (configuration: ConfigureRecord) => {
      calls.push(configuration);
      onConfigure(calls.length - 1);
    },
    getConfiguration: () => undefined,
    unconfigure: () => {}
  };
  return { context: context as unknown as GPUCanvasContext, calls };
}

const device = {} as GPUDevice;

beforeEach(() => {
  (globalThis as { GPUTextureUsage?: unknown }).GPUTextureUsage = { RENDER_ATTACHMENT: 0x0008, COPY_SRC: 0x0004 };
  // Node's globalThis.navigator is getter-only, so use vitest's stub helpers.
  vi.stubGlobal("navigator", { gpu: { getPreferredCanvasFormat: () => "bgra8unorm-srgb" } });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (globalThis as { GPUTextureUsage?: unknown }).GPUTextureUsage;
  delete (globalThis as { window?: unknown }).window;
});

describe("configureHdrWebGpuCanvas HDR fallback", () => {
  it("configures HDR first and reports it when the first configure succeeds", () => {
    const { context, calls } = createMockContext(() => {});
    const color = configureHdrWebGpuCanvas(context, device);
    expect(calls).toHaveLength(1);
    expect(calls[0].format).toBe("rgba16float");
    expect(calls[0].toneMapping).toEqual({ mode: "extended" });
    expect(color.fallback).toBe(false);
  });

  it("falls back to the preferred format without the extended tone-mapping mode when HDR configure throws", () => {
    // The extended mode belongs to the rgba16float HDR format; requesting it on the 8-bit
    // preferred format can throw the same validation error and defeat the fallback.
    const { context, calls } = createMockContext((index) => {
      if (index === 0) throw new Error("HDR canvas format unsupported");
    });
    const color = configureHdrWebGpuCanvas(context, device);
    expect(calls).toHaveLength(2);
    expect(calls[1].format).toBe("bgra8unorm-srgb");
    // The 8-bit fallback canvas must stay in sRGB; display-p3 on an 8-bit format is invalid.
    expect(calls[1].colorSpace).toBe("srgb");
    expect(calls[1].toneMapping?.mode ?? "standard").toBe("standard");
    expect(color.fallback).toBe(true);
    expect(color.hdr).toBe(false);
  });

  it("throws a terminal-classified error when both the HDR and SDR configure calls fail", () => {
    // App.tsx treats messages matching its terminal WebGPU regex as fatal and shows the
    // persistent unavailable alert instead of retrying every frame.
    const { context, calls } = createMockContext(() => {
      throw new Error("context lost");
    });
    let thrown: unknown;
    try {
      configureHdrWebGpuCanvas(context, device);
    } catch (error) {
      thrown = error;
    }
    expect(calls).toHaveLength(2);
    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    // Verbatim copy of the isTerminalWebGpuError regex from src/App.tsx. The sync check below
    // fails this suite if App.tsx's pattern drifts away from this copy.
    const appTerminalPattern = /navigator\.gpu unavailable|No WebGPU adapter|No WebGPU canvas context|No WebGPU device|WebGPU (?:is )?(?:unavailable|not supported)/i;
    expect(appTerminalPattern.test(message)).toBe(true);
    expect(message).toContain("context lost");
  });

  it("keeps the terminal WebGPU error pattern in sync with src/App.tsx", () => {
    // Pins the regex source literal used by isTerminalWebGpuError in App.tsx. If App's terminal
    // classification changes, this test fails until the verbatim copy above is updated.
    const appSource = readFileSync(fileURLToPath(new URL("../App.tsx", import.meta.url)), "utf8");
    const appRegexSource = "/navigator\\.gpu unavailable|No WebGPU adapter|No WebGPU canvas context|No WebGPU device|WebGPU (?:is )?(?:unavailable|not supported)/i";
    expect(appSource).toContain(appRegexSource);
  });
});

describe("configureHdrWebGpuCanvas SDR query parameter", () => {
  it("configures the plain SDR setup once for ?sdrCanvas=1 without touching tone mapping", () => {
    (globalThis as { window?: unknown }).window = { location: { search: "?sdrCanvas=1" } };
    const { context, calls } = createMockContext(() => {});
    const color = configureHdrWebGpuCanvas(context, device);
    expect(calls).toHaveLength(1);
    expect(calls[0].format).toBe("bgra8unorm-srgb");
    expect(calls[0].colorSpace).toBe("srgb");
    expect(calls[0].toneMapping).toBeUndefined();
    expect(color.fallback).toBe(true);
  });
});
