import { useEffect, useState } from "react";
import type { RefObject } from "react";
import type { CameraMath3d } from "./cameraMath3d";
import { projectedEditorPoint } from "./WorldObjectOverlay";
import type { ParticleSensorReading } from "./particleSensorProbe";

type Props = { canvas: RefObject<HTMLCanvasElement|null>; camera: RefObject<Omit<CameraMath3d,"aspect">>; reading: ParticleSensorReading };

export function ParticleSensorOverlay({canvas,camera,reading}:Props) {
  const [view,setView] = useState<{width:number;height:number;pose:CameraMath3d}|null>(null);
  useEffect(() => {
    let request = 0;
    const tick = () => {
      const node = canvas.current;
      if (node) {
        const width = Math.max(1,node.clientWidth), height = Math.max(1,node.clientHeight);
        const pose = {...camera.current,aspect:width/height};
        setView(previous => previous && previous.width===width && previous.height===height &&
          previous.pose.yaw===pose.yaw && previous.pose.pitch===pose.pitch && previous.pose.distance===pose.distance &&
          previous.pose.panX===pose.panX && previous.pose.panY===pose.panY && previous.pose.fov===pose.fov ? previous : {width,height,pose});
      }
      request=requestAnimationFrame(tick);
    };
    request=requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  },[canvas,camera]);
  if (!view) return null;
  const {width,height,pose}=view;
  const start=projectedEditorPoint(reading.position,pose,width,height);
  if (!start) return null;
  const colors=["#8cbcff","#8cbcff","#e1b4ff","#e1b4ff"];
  const speed=Math.hypot(...reading.velocity);
  const maxDensity=Math.max(...reading.taps.map(tap=>tap.density),0);
  const end=projectedEditorPoint(reading.position.map((v,i)=>v+reading.velocity[i]*4) as [number,number,number],pose,width,height);
  return <svg data-testid="particle-sensor-overlay" aria-label={`Sensor positions, density, velocity and selected individual at tick ${reading.tick}`} viewBox={`0 0 ${width} ${height}`} style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}}>
    <circle data-testid="sensor-selected-individual" cx={start[0]} cy={start[1]} r={4} stroke="#ffffff" strokeWidth={1.5} fill="none"/>
    {reading.taps.map((tap,i)=>{
      const p=projectedEditorPoint(tap.position,pose,width,height);
      if(!p) return null;
      const barHeight=maxDensity>0?Math.max(0,tap.density)/maxDensity*24:0;
      return <g key={tap.label} stroke={colors[i]} fill={colors[i]} data-testid={`sensor-ray-${tap.label}`}><line x1={start[0]} y1={start[1]} x2={p[0]} y2={p[1]} strokeWidth={1.5}/><circle cx={p[0]} cy={p[1]} r={3}/><text stroke="none" x={p[0]+5} y={p[1]-4} fontSize={11}>{tap.label}</text><rect data-testid={`sensor-density-bar-${tap.label}`} x={p[0]+38} y={p[1]+6-barHeight} width={4} height={barHeight} stroke="none"/><text data-testid={`sensor-density-label-${tap.label}`} stroke="none" x={p[0]+45} y={p[1]+6} fontSize={10}>{tap.density.toFixed(3)}</text></g>;
    })}
    {end && speed>0 && <g data-testid="sensor-velocity-vector" stroke="#86d39c" fill="#86d39c"><line x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]} strokeWidth={2}/><circle cx={end[0]} cy={end[1]} r={3}/><text stroke="none" x={end[0]+5} y={end[1]-4} fontSize={11}>Velocity ×4</text></g>}
    <text data-testid="sensor-tick-label" x={12} y={20} fill="#ddd" fontSize={12}>Sensor sample · tick {reading.tick} · selected individual #{reading.id}</text>
  </svg>;
}

export function SensorReadingPanel({reading}:{reading:ParticleSensorReading}) {
  const vector=(v:number[])=>v.map(n=>n.toFixed(4)).join(", ");
  return <div data-testid="particle-sensor-reading">
    <p>Tick {reading.tick} · {reading.authoredRule?"Authored cohort rule":"Procedural rule"} · Local rate {reading.localRate.toFixed(2)}×</p>
    <table data-testid="sensor-density-table"><thead><tr><th>Sensor</th><th>Density</th><th>Scaled signal magnitude</th></tr></thead><tbody>{reading.taps.map(t=><tr key={t.label}><td>{t.label}</td><td>{t.density.toFixed(4)}</td><td>{Math.hypot(...t.signal).toFixed(4)}</td></tr>)}</tbody></table>
    <p>Rule force: {vector(reading.force)}</p><p>Strafe: {vector(reading.strafe)}</p>
    <details><summary>Effective Fourier coefficients</summary><p data-testid="sensor-coefficient-count">{reading.rule.reduce((total,r)=>total+r.frequency.length+r.amplitude.length,0)} effective coefficients</p><table data-testid="sensor-coefficient-table"><thead><tr><th>Center</th><th>Frequency</th><th>Amplitude</th></tr></thead><tbody>{reading.rule.map((r,i)=><tr key={i}><td>{i+1}</td><td>{vector(r.frequency)}</td><td>{vector(r.amplitude)}</td></tr>)}</tbody></table></details>
    <p>Instantaneous rule response before other forces, collision and integration. The overlay represents the sampled tick.</p>
  </div>;
}
