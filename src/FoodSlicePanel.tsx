import { useEffect, useRef, useState } from "react";
import { RESOURCE_UNIT } from "./resourceMetabolism";
import type { FoodSlice, FoodSliceAxis } from "./foodSlice";

type Sample = FoodSlice & { tick: number };
type Props = { inspect: (axis: FoodSliceAxis, fraction: number) => Promise<Sample> };

export function FoodSlicePanel({ inspect }: Props) {
  const [axis, setAxis] = useState<FoodSliceAxis>("z");
  const [fraction, setFraction] = useState(0.5);
  const [sample, setSample] = useState<Sample | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!sample || !canvas.current) return;
    const ctx = canvas.current.getContext("2d");
    if (!ctx) return;
    const pixels = ctx.createImageData(sample.width, sample.height);
    for (let y = 0; y < sample.height; y++) {
      for (let x = 0; x < sample.width; x++) {
        const value = Math.min(1, sample.values[y*sample.width+x]/RESOURCE_UNIT);
        const p = ((sample.height-1-y)*sample.width+x)*4;
        pixels.data[p] = Math.round(12 + 225*value*value);
        pixels.data[p+1] = Math.round(17 + 221*value);
        pixels.data[p+2] = Math.round(25 + 220*Math.sqrt(value));
        pixels.data[p+3] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }, [sample]);
  const measure = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try { setSample(await inspect(axis, fraction)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const mean = sample ? sample.values.reduce((a,b) => a+b,0)/(sample.values.length*RESOURCE_UNIT) : 0;
  return <div data-testid="food-slice-panel">
    <p>Inspect food stock in a single plane. Measurements are manual and do not change the world.</p>
    <label>Plane normal<select aria-label="Food slice axis" value={axis} disabled={busy} onChange={e => setAxis(e.target.value as FoodSliceAxis)}><option value="x">X</option><option value="y">Y</option><option value="z">Z</option></select></label>
    <label>Plane position<input aria-label="Food slice position" type="range" min={0} max={1} step={0.001} value={fraction} disabled={busy} onChange={e => setFraction(Number(e.target.value))} /><output>{(2*fraction-1).toFixed(3)}</output></label>
    <button type="button" disabled={busy} onClick={() => void measure()}>{busy ? "Reading food plane" : "Measure food plane"}</button>
    {error && <p role="alert">{error}</p>}
    {sample && <div>
      <p>Tick {sample.tick} · {sample.axis.toUpperCase()} plane {sample.index+1}/{sample.depth} · {sample.width} × {sample.height} voxels</p>
      <canvas ref={canvas} width={sample.width} height={sample.height} aria-label="Food stock heatmap, dark empty and bright full" style={{ width: "100%", maxHeight: 240, objectFit: "contain", imageRendering: "pixelated", background: "#0c1119" }} />
      <p>Horizontal: {sample.axis === "x" ? "Z" : "X"} · Vertical: {sample.axis === "y" ? "Z" : "Y"} · Mean stock {(100*mean).toFixed(2)}%</p>
      <div style={{ height: 8, background: "linear-gradient(90deg,#0c1119,#44889f,#edf0f5)" }} /><div style={{ display: "flex", justifyContent: "space-between" }}><span>Empty</span><span>Full</span></div>
    </div>}
  </div>;
}
