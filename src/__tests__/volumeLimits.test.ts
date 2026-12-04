import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { maxVolumeSize, minVolumeSize, volumeStep } from "../volumeLimits";

// WebGPU defaults. The renderer calls requestDevice without requiredLimits.
const webGpuDefaultMaxComputeWorkgroupsPerDimension = 65_535;
const webGpuDefaultMaxStorageBufferBindingSize = 128 * 1024 * 1024;
const fieldBytesPerVoxel = 4 * Float32Array.BYTES_PER_ELEMENT;
const clearLanesPerVoxel = 4;
const clearWorkgroupSize = 256;

function clearWorkgroups(volumeSize: number): number {
  return Math.ceil((volumeSize ** 3 * clearLanesPerVoxel) / clearWorkgroupSize);
}

describe("volumeLimits", () => {
  it("caps Sim Res at the largest step-aligned cube that fits the default WebGPU dispatch and binding limits", () => {
    const dispatchCeiling = (webGpuDefaultMaxComputeWorkgroupsPerDimension * clearWorkgroupSize) / clearLanesPerVoxel;
    const bindingCeiling = webGpuDefaultMaxStorageBufferBindingSize / fieldBytesPerVoxel;
    const expected = Math.floor(Math.cbrt(Math.min(dispatchCeiling, bindingCeiling)) / volumeStep) * volumeStep;

    expect(expected).toBe(160);
    expect(maxVolumeSize).toBe(expected);
    expect(minVolumeSize).toBe(32);
    expect(volumeStep).toBe(8);
  });

  it("keeps the limiting clear pass inside one dispatch and the field inside one storage binding", () => {
    expect(clearWorkgroups(maxVolumeSize)).toBeLessThanOrEqual(webGpuDefaultMaxComputeWorkgroupsPerDimension);
    expect(maxVolumeSize ** 3 * fieldBytesPerVoxel).toBeLessThanOrEqual(webGpuDefaultMaxStorageBufferBindingSize);

    // One more step would exceed the per-dimension dispatch limit, so 160 is the real ceiling for
    // the current single-dispatch clears rather than an arbitrary UI cap.
    expect(clearWorkgroups(maxVolumeSize + volumeStep)).toBeGreaterThan(webGpuDefaultMaxComputeWorkgroupsPerDimension);
  });

  it("matches the clear and field buffer shapes used by the WebGPU simulator", () => {
    const source = readFileSync(new URL("../realtimeGpuSim3d.ts", import.meta.url), "utf8").replaceAll("\r\n", "\n");

    expect(source).toContain("clearPass.dispatchWorkgroups(Math.ceil((this.voxelCount() * 4) / 256));");
    expect(source).toContain("const field = new Float32Array(this.voxelCount() * 4);");
    expect(source).toContain("const fieldBytes = this.voxelCount() * 4 * Float32Array.BYTES_PER_ELEMENT;");
  });
});
