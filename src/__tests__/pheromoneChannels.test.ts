import { describe,it,expect } from "vitest";
import { packPheromones,sanitizePheromones,PHEROMONE_WORDS } from "../pheromoneChannels";
describe("independent pheromone channels",()=>{
  it("preserves explicit signed weights and independent channel rates",()=>{
    const value={enabled:true,persistence:[1,0.5,0,0.25],brushChannel:3,rules:[{cohort:127,emission:[0,1,2,9],response:[-1,0,1,-5]}]};
    const packed=packPheromones(value);
    expect(packed.length).toBe(PHEROMONE_WORDS);
    expect(Array.from(packed.slice(0,8))).toEqual([1,3,0,0,1,0.5,0,0.25]);
    expect(Array.from(packed.slice(-8))).toEqual([0,1,2,2,-1,0,1,-1]);
    expect(packed.slice(8,-8).every(v=>v===0)).toBe(true);
  });
  it("keeps default disabled and rejects invalid cohort rules",()=>{
    expect(sanitizePheromones(undefined).enabled).toBe(false);
    expect(sanitizePheromones({rules:[{cohort:-1},{cohort:128},{cohort:0,emission:[NaN],response:[0.5]}]}).rules).toEqual([{cohort:0,emission:[0,0,0,0],response:[0.5,0,0,0]}]);
  });
});