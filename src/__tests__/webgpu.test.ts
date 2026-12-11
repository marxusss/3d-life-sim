import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { probeWebGpu } from "../webgpu";

// The unit env is "node" (no WebGPU), so the probe runs against a fake navigator.gpu that
// records createBuffer/destroy calls and can be told where to fail. copyBufferToBuffer is
// emulated so the readback buffer returns what was written to the source buffer.
type ProbeOptions = {
  adapter?: GPUAdapter | null;
  deviceFails?: boolean;
  mapFails?: boolean;
};

function createFakeGpu(options: ProbeOptions = {}) {
  const log = { createBuffer: 0, bufferDestroys: 0, deviceDestroys: 0 };
  const written = new Map<object, Uint32Array>();
  const makeBuffer = () => {
    log.createBuffer += 1;
    const buffer: Record<string, unknown> = {
      destroy: () => {
        log.bufferDestroys += 1;
      },
      mapAsync: async () => {
        if (options.mapFails) throw new Error("map failed");
      },
      getMappedRange: () => (written.get(buffer) ?? new Uint32Array()).slice().buffer,
      unmap: () => {}
    };
    return buffer;
  };
  const device = {
    createBuffer: () => makeBuffer(),
    createCommandEncoder: () => ({
      copyBufferToBuffer: (source: object, _sourceOffset: number, destination: object) => {
        const data = written.get(source);
        if (data) written.set(destination, data);
      },
      finish: () => ({})
    }),
    queue: {
      writeBuffer: (buffer: object, _offset: number, data: Uint32Array) => {
        written.set(buffer, data);
      },
      submit: () => {}
    },
    destroy: () => {
      log.deviceDestroys += 1;
    }
  };
  const adapter = options.adapter === undefined
    ? {
        info: { description: "Fake GPU" },
        requestDevice: async () => {
          if (options.deviceFails) throw new Error("device creation failed");
          return device;
        }
      }
    : options.adapter;
  return { gpu: { requestAdapter: async () => adapter }, log };
}

beforeEach(() => {
  (globalThis as { GPUBufferUsage?: unknown }).GPUBufferUsage = { COPY_DST: 0x0002, COPY_SRC: 0x0001, MAP_READ: 0x0004 };
  (globalThis as { GPUMapMode?: unknown }).GPUMapMode = { READ: 0x0001 };
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { GPUBufferUsage?: unknown }).GPUBufferUsage;
  delete (globalThis as { GPUMapMode?: unknown }).GPUMapMode;
});

describe("probeWebGpu resource cleanup and stage diagnostics", () => {
  it("destroys both buffers and the probe device after a successful roundtrip", async () => {
    const { gpu, log } = createFakeGpu({});
    vi.stubGlobal("navigator", { gpu });
    const diagnostics = await probeWebGpu();
    expect(diagnostics).toMatchObject({ checked: true, available: true, adapterOk: true, deviceOk: true, bufferRoundtripOk: true });
    expect(log.createBuffer).toBe(2);
    expect(log.bufferDestroys).toBe(2);
    expect(log.deviceDestroys).toBe(1);
  });

  it("still destroys buffers and device when the readback map fails, keeping deviceOk true", async () => {
    const { gpu, log } = createFakeGpu({ mapFails: true });
    vi.stubGlobal("navigator", { gpu });
    const diagnostics = await probeWebGpu();
    expect(diagnostics.adapterOk).toBe(true);
    expect(diagnostics.deviceOk).toBe(true);
    expect(diagnostics.bufferRoundtripOk).toBe(false);
    expect(diagnostics.error).toContain("map failed");
    expect(log.bufferDestroys).toBe(2);
    expect(log.deviceDestroys).toBe(1);
  });

  it("reports adapterOk true but deviceOk false when device creation fails, destroying nothing extra", async () => {
    const { gpu, log } = createFakeGpu({ deviceFails: true });
    vi.stubGlobal("navigator", { gpu });
    const diagnostics = await probeWebGpu();
    expect(diagnostics.adapterOk).toBe(true);
    expect(diagnostics.deviceOk).toBe(false);
    expect(diagnostics.bufferRoundtripOk).toBe(false);
    expect(diagnostics.error).toContain("device creation failed");
    expect(log.createBuffer).toBe(0);
    expect(log.bufferDestroys).toBe(0);
    expect(log.deviceDestroys).toBe(0);
  });

  it("reports no adapter without requesting a device", async () => {
    const { gpu, log } = createFakeGpu({ adapter: null });
    vi.stubGlobal("navigator", { gpu });
    const diagnostics = await probeWebGpu();
    expect(diagnostics).toMatchObject({ available: true, adapterOk: false, deviceOk: false, bufferRoundtripOk: false });
    expect(diagnostics.error).toContain("no adapter");
    expect(log.deviceDestroys).toBe(0);
  });

  it("reports navigator.gpu unavailable", async () => {
    vi.stubGlobal("navigator", {});
    const diagnostics = await probeWebGpu();
    expect(diagnostics).toMatchObject({ checked: true, available: false, error: "navigator.gpu unavailable" });
  });
});
