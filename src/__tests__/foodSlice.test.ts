import { describe, expect, it } from "vitest";
import { foodSliceGeometry, packFoodSlice } from "../foodSlice";

describe("orthogonal food slice geometry", () => {
  const dims = { width: 16, height: 32, depth: 64 };
  it("preserves the correct noncubic plane dimensions and orientation", () => {
    expect(foodSliceGeometry(dims,"x",0.5)).toEqual({ axis:"x", index:8, depth:16, width:64, height:32 });
    expect(foodSliceGeometry(dims,"y",1)).toEqual({ axis:"y", index:31, depth:32, width:16, height:64 });
    expect(foodSliceGeometry(dims,"z",0)).toEqual({ axis:"z", index:0, depth:64, width:16, height:32 });
    expect(Array.from(packFoodSlice(dims,foodSliceGeometry(dims,"x",0.5)))).toEqual([16,32,64,0,64,32,8,0]);
    expect(Array.from(packFoodSlice(dims,foodSliceGeometry(dims,"y",1)))).toEqual([16,32,64,1,16,64,31,0]);
  });
  it("clamps finite fractions and rejects invalid requests", () => {
    expect(foodSliceGeometry(dims,"z",-5).index).toBe(0);
    expect(foodSliceGeometry(dims,"z",5).index).toBe(63);
    expect(() => foodSliceGeometry(dims,"z",NaN)).toThrow();
  });
});
