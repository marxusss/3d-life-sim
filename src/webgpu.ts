export type WebGpuDiagnostics = {
  checked: boolean;
  available: boolean;
  adapterOk: boolean;
  deviceOk: boolean;
  bufferRoundtripOk: boolean;
  adapterInfo: string;
  error?: string;
};

export const highPerformanceWebGpuAdapterOptions: GPURequestAdapterOptions = {
  powerPreference: "high-performance"
};

export function requestHighPerformanceWebGpuAdapter(gpu: GPU): Promise<GPUAdapter | null> {
  return gpu.requestAdapter(highPerformanceWebGpuAdapterOptions);
}

export function describeWebGpuAdapter(adapter: GPUAdapter): string {
  const info = adapter.info;
  const parts = [
    info?.description,
    info?.vendor,
    info?.architecture,
    info?.device
  ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  return parts.length > 0 ? [...new Set(parts)].join(" / ") : "adapter-present";
}

export async function probeWebGpu(): Promise<WebGpuDiagnostics> {
  const gpu = navigator.gpu;
  if (!gpu) {
    return {
      checked: true,
      available: false,
      adapterOk: false,
      deviceOk: false,
      bufferRoundtripOk: false,
      adapterInfo: "navigator.gpu unavailable",
      error: "navigator.gpu unavailable"
    };
  }
  // Track which stages were actually reached so the diagnostics do not blame device
  // creation for a failure that happened later (e.g. during the buffer roundtrip).
  let adapterOk = false;
  let deviceOk = false;
  let adapter: GPUAdapter | null = null;
  let device: GPUDevice | undefined;
  let buffer: GPUBuffer | undefined;
  let readback: GPUBuffer | undefined;
  try {
    adapter = await requestHighPerformanceWebGpuAdapter(gpu);
    if (!adapter) {
      return {
        checked: true,
        available: true,
        adapterOk: false,
        deviceOk: false,
        bufferRoundtripOk: false,
        adapterInfo: "no adapter returned",
        error: "no adapter returned"
      };
    }
    adapterOk = true;
    device = await adapter.requestDevice();
    deviceOk = true;
    const input = new Uint32Array([0x46554f44, 7, 11, 13]);
    buffer = device.createBuffer({
      size: input.byteLength,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    readback = device.createBuffer({
      size: input.byteLength,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
    device.queue.writeBuffer(buffer, 0, input);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, 0, readback, 0, input.byteLength);
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const output = new Uint32Array(readback.getMappedRange().slice(0));
    readback.unmap();
    return {
      checked: true,
      available: true,
      adapterOk,
      deviceOk,
      bufferRoundtripOk: output.every((value, index) => value === input[index]),
      adapterInfo: describeWebGpuAdapter(adapter)
    };
  } catch (error) {
    return {
      checked: true,
      available: true,
      adapterOk,
      deviceOk,
      bufferRoundtripOk: false,
      adapterInfo: adapter ? describeWebGpuAdapter(adapter) : "probe failed",
      error: error instanceof Error ? error.message : String(error)
    };
  } finally {
    // The probe owns these resources end to end; destroy them so a passing probe does
    // not leave a GPUDevice and two buffers alive until GC.
    readback?.destroy();
    buffer?.destroy();
    device?.destroy();
  }
}
