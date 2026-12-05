import { describe,expect,it } from "vitest";
import { decodeSensorReading,SENSOR_PROBE_FLOATS } from "../particleSensorProbe";

describe("particle sensor readback",()=>{
  it("rejects missing and invalid results and decodes all four taps and ten Fourier centers",()=>{
    const data=new Float32Array(SENSOR_PROBE_FLOATS);
    expect(decodeSensorReading(42,7,data)).toBeNull();
    data.set([0.1,0.2,0.3,2,0,0,0.02,0.5,1,2,3,1,4,5,6,19.4275]);
    data.set([0.4,0.5,0.6,0.8],16);
    data.set([1,2,3,0],32);
    data.set([1,2,3,4,5,6,7,8],48);
    const reading=decodeSensorReading(42,7,data)!;
    expect(reading).toMatchObject({id:42,tick:7,cohort:1,localRate:0.5,authoredRule:true,force:[1,2,3],strafe:[4,5,6]});
    expect(reading.taps.map(t=>t.label)).toEqual(["Left","Right","Up","Down"]);
    expect(reading.taps[0].signal).toEqual([1,2,3]);
    expect(reading.taps[0].density).toBeCloseTo(0.8);
    expect(reading.rule.length).toBe(10);
    expect(reading.rule[0]).toEqual({frequency:[1,2,3,4],amplitude:[5,6,7,8]});
    data[16]=NaN;
    expect(()=>decodeSensorReading(42,7,data)).toThrow("Nonfinite");
  });
});
