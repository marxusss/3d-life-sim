import { describe, expect, it, vi } from "vitest";
import { defaultGpuSim3dConfig, runWebGpuComputeConformance } from "../gpuSim3d";

// Focused coverage for the device-cleanup paths of runWebGpuComputeConformance that
// gpuSim3d.test.ts does not exercise: destroy-once on a successful conformance run,
// and destroy-once when the 10s timeout fires while GPU work is still in flight.
// Both stub navigator.gpu with a controllable fake device instead of real WebGPU.

type FakeBuffer = {
  data: Uint8Array;
  mapAsync: () => Promise<void>;
  getMappedRange: () => ArrayBuffer;
  unmap: () => void;
  destroy: () => void;
};

function createFakeDevice(options: { hangOnSubmittedWork: boolean }) {
  const destroy = vi.fn();
  const createBuffer = ({ size }: { size: number }): FakeBuffer => {
    const data = new Uint8Array(size);
    return {
      data,
      mapAsync: async () => {},
      getMappedRange: () => data.buffer,
      unmap: () => {},
      destroy: () => {}
    };
  };
  const device = {
    destroy,
    createBuffer,
    createShaderModule: () => ({}),
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => ({
      beginComputePass: () => ({
        setPipeline: () => {},
        setBindGroup: () => {},
        dispatchWorkgroups: () => {},
        end: () => {}
      }),
      copyBufferToBuffer: () => {},
      finish: () => ({})
    }),
    queue: {
      writeBuffer: (buffer: FakeBuffer, _offset: number, data: Float32Array | ArrayBuffer) => {
        buffer.data.set(new Uint8Array(data instanceof Float32Array ? data.buffer : data));
      },
      submit: () => {},
      onSubmittedWorkDone: () => (options.hangOnSubmittedWork ? new Promise(() => {}) : Promise.resolve())
    }
  };
  return { device, destroy };
}

function stubWebGpuEnvironment(device: unknown) {
  vi.stubGlobal("navigator", { gpu: { requestAdapter: async () => ({ requestDevice: async () => device }) } });
  vi.stubGlobal("GPUBufferUsage", { STORAGE: 1, COPY_DST: 2, COPY_SRC: 4, UNIFORM: 8, MAP_READ: 16 });
  vi.stubGlobal("GPUMapMode", { READ: 1 });
}

describe("3D WebGPU conformance device cleanup", () => {
  it("destroys the device once and returns the compute summary on the success path", async () => {
    const { device, destroy } = createFakeDevice({ hangOnSubmittedWork: false });
    stubWebGpuEnvironment(device);
    // withTimeout also arms window.setTimeout on the success path; the fake never fires it.
    vi.stubGlobal("window", { setTimeout: () => 1, clearTimeout: () => {} });
    try {
      const result = await runWebGpuComputeConformance(defaultGpuSim3dConfig);
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(result.available).toBe(true);
      expect(result.mode).toBe("webgpu-compute-3d");
      expect(result.error).toBeUndefined();
      expect(result.gpuField).toHaveLength(defaultGpuSim3dConfig.width * defaultGpuSim3dConfig.height * defaultGpuSim3dConfig.depth);
      // The fake device echoes the initial (zeroed) field instead of computing, so the
      // summary must report a failed comparison; cleanup happens regardless.
      expect(result.passed).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("destroys the device once when the conformance run times out", async () => {
    const { device, destroy } = createFakeDevice({ hangOnSubmittedWork: true });
    stubWebGpuEnvironment(device);
    let timerCallback: (() => void) | undefined;
    vi.stubGlobal("window", {
      setTimeout: (callback: () => void) => {
        timerCallback = callback;
        return 42;
      },
      clearTimeout: () => {}
    });
    try {
      const pending = runWebGpuComputeConformance(defaultGpuSim3dConfig);
      // Pump microtasks until the conformance run has armed its timeout timer.
      for (let i = 0; i < 200 && timerCallback === undefined; i += 1) {
        await Promise.resolve();
      }
      expect(timerCallback).toBeTypeOf("function");
      timerCallback?.();
      const result = await pending;
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(result.available).toBe(false);
      expect(result.mode).toBe("failed");
      expect(result.error).toContain("WebGPU 3D compute timed out");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
