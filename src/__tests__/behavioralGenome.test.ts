import {describe,it,expect} from "vitest";
import {decodeBehavioralGenome,NEUTRAL_GENES} from "../behavioralGenome";
describe("lifetime behavioral genome",()=>{
  it("decodes neutral and independently varied traits",()=>{
    const data=new Uint32Array([1,42,NEUTRAL_GENES,0,2,43,0xc0a08040,0]);
    new Float32Array(data.buffer)[7]=0.5;
    expect(decodeBehavioralGenome(data,0)).toEqual({seed:42,sensorRange:1,sensorGain:1,emission:1,ruleVariation:0,sensorMemory:0});
    expect(decodeBehavioralGenome(data,4)).toEqual({seed:43,sensorRange:0.75,sensorGain:1,emission:1.125,ruleVariation:0.5,sensorMemory:0.5});
    data[0]=0;
    expect(decodeBehavioralGenome(data,0)).toBeNull();
    new Float32Array(data.buffer)[7]=NaN;
    expect(()=>decodeBehavioralGenome(data,4)).toThrow("Invalid sensor memory");
  });
});