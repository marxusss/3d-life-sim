export type FoodSliceAxis = "x" | "y" | "z";
export type FoodGridDimensions = { width: number; height: number; depth: number };
export type FoodSliceGeometry = { axis: FoodSliceAxis; index: number; depth: number; width: number; height: number };
export type FoodSlice = FoodSliceGeometry & { values: Uint32Array };

export function foodSliceGeometry(dims: FoodGridDimensions, axis: FoodSliceAxis, fraction: number): FoodSliceGeometry {
  if (!Number.isFinite(fraction)) throw new Error("Invalid food slice fraction");
  const depth = axis === "x" ? dims.width : axis === "y" ? dims.height : dims.depth;
  const width = axis === "x" ? dims.depth : dims.width;
  const height = axis === "y" ? dims.depth : dims.height;
  const index = Math.round(Math.max(0, Math.min(1, fraction)) * (depth - 1));
  return { axis, index, depth, width, height };
}

export function packFoodSlice(dims: FoodGridDimensions, geometry: FoodSliceGeometry): Uint32Array {
  return new Uint32Array([dims.width, dims.height, dims.depth, ["x","y","z"].indexOf(geometry.axis), geometry.width, geometry.height, geometry.index, 0]);
}

export const foodSliceShader = `
struct Params { dimensions: vec4u, slice: vec4u }
@group(0) @binding(0) var<storage, read> food: array<u32>;
@group(0) @binding(1) var<storage, read_write> output_values: array<u32>;
@group(0) @binding(2) var<uniform> params: Params;
@compute @workgroup_size(8, 8)
fn extract_food_slice(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= params.slice.x || gid.y >= params.slice.y) { return; }
  var p = vec3u(gid.x, gid.y, params.slice.z);
  if (params.dimensions.w == 0u) {
    p = vec3u(params.slice.z, gid.y, gid.x);
  } else if (params.dimensions.w == 1u) {
    p = vec3u(gid.x, params.slice.z, gid.y);
  }
  output_values[gid.y * params.slice.x + gid.x] = food[(p.z * params.dimensions.y + p.y) * params.dimensions.x + p.x];
}
`;
