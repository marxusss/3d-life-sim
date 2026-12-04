export const minVolumeSize = 32;
export const volumeStep = 8;

// A device requested without requiredLimits uses the WebGPU defaults below. The simulation's
// field is one vec4f per voxel, bound as a storage buffer, while the clear passes (brush,
// ecology, visual field, volume density) dispatch four i32 lanes per voxel in 256-thread
// workgroups. The largest cube that fits both limits is 161.2 voxels, so 160 is the largest
// step-aligned Sim Res that stays inside a single dispatch and one storage binding.
const defaultMaxComputeWorkgroupsPerDimension = 65535;
const defaultMaxStorageBufferBindingSize = 128 * 1024 * 1024;
const fieldBytesPerVoxel = 4 * Float32Array.BYTES_PER_ELEMENT;
const clearLanesPerVoxel = 4;
const clearWorkgroupSize = 256;

const dispatchVoxelCeiling =
  (defaultMaxComputeWorkgroupsPerDimension * clearWorkgroupSize) / clearLanesPerVoxel;
const bindingVoxelCeiling = defaultMaxStorageBufferBindingSize / fieldBytesPerVoxel;
const cubeSide = Math.floor(Math.cbrt(Math.min(dispatchVoxelCeiling, bindingVoxelCeiling)));

// 160: 64,000 clear workgroups (limit 65,535) and 64 MiB per field buffer (limit 128 MiB).
// 168 would dispatch 74,088 workgroups. Larger values need the clears split into batches.
export const maxVolumeSize = Math.floor(cubeSide / volumeStep) * volumeStep;
