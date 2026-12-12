import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { projectWorldToNdc, rayPointAtCameraDepth, worldToCamera, type CameraMath3d, type Vec3 } from "./cameraMath3d";
import { MAX_WORLD_FORCES, isBoxWorldObject, rotateWorldObjectPoint, worldObjectQuaternion, type WorldForce } from "./worldForces";

type Axis = 0 | 1 | 2;
type Point = [number, number, number];
type Mode = "move" | "scale" | "rotate";
type Pose = Omit<CameraMath3d, "aspect">;
type Props = {
  canvas: RefObject<HTMLCanvasElement | null>;
  camera: RefObject<Pose>;
  forces: WorldForce[];
  selected: string;
  select: (id: string) => void;
  update: (forces: WorldForce[]) => void;
};
type Drag = { id: string; initial: WorldForce; mode: Mode; axis: Axis | null; start: [number, number]; camera: CameraMath3d; width: number; height: number; pointerId?: number; pendingOrigin?: boolean };
const colors: Record<WorldForce["kind"], string> = { attract: "#63d8b4", repel: "#f29a88", vortex: "#91b7ff", "solid-sphere": "#e8cf93", "solid-box": "#e8cf93", permeable: "#9b9da5", nutrient: "#92dc75", absorber: "#bd83d9", viscosity: "#66c8d1", sticky: "#e2a463", "cohort-barrier": "#e4a7e8", portal: "#b4a6ff", "time-region": "#e7ca74", emitter: "#85e6ac", hazard: "#ff7777", "food-source": "#b2e87b", "food-sink": "#e9ac75", mutagen:"#c6a1ef","surface-attract":"#63d8b4","surface-repel":"#f29a88" };
const axisColors = ["#f27d81", "#86d39c", "#82aef8"];
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function projectedEditorPoint(point: Vec3, camera: CameraMath3d, width: number, height: number): [number, number] | null {
  if (camera.distance + worldToCamera(point, camera)[2] <= 0.05) return null;
  const [x, y] = projectWorldToNdc(point, camera);
  return [(x + 1) * width / 2, (1 - y) * height / 2];
}

export function transformWorldForce(drag: Drag, x: number, y: number): WorldForce {
  const { initial, axis, camera, width, height, start, mode } = drag;
  if (mode === "scale") {
    const factor = Math.exp((x - start[0] - y + start[1]) / Math.max(1, Math.min(width, height) * 0.25));
    if (isBoxWorldObject(initial)) {
      const h: Point = [...(initial.halfExtents ?? [initial.radius, initial.radius, initial.radius])];
      for (let i = 0; i < 3; i++) if (axis === null || axis === i) h[i] = clamp(h[i] * factor, 0.02, 2);
      return { ...initial, halfExtents: h };
    }
    return { ...initial, radius: clamp(initial.radius * factor, 0.02, 2) };
  }
  if (mode === "rotate") {
    const rotation: Point = [...(initial.rotation ?? [0, 0, 0])];
    const i = axis ?? 1;
    const angle = rotation[i] + (x - start[0]) * 0.01;
    rotation[i] = Math.atan2(Math.sin(angle), Math.cos(angle));
    return { ...initial, rotation };
  }
  if (axis !== null) {
    const startPx = projectedEditorPoint(initial.center, camera, width, height);
    const endpoint: Point = [...initial.center];
    endpoint[axis] += 0.25;
    const endPx = projectedEditorPoint(endpoint, camera, width, height);
    if (!startPx || !endPx) return initial;
    const dx = endPx[0] - startPx[0], dy = endPx[1] - startPx[1];
    const length2 = dx * dx + dy * dy;
    if (length2 < 4) return initial;
    const delta = ((x - start[0]) * dx + (y - start[1]) * dy) * 0.25 / length2;
    const center: Point = [...initial.center];
    center[axis] = clamp(center[axis] + delta, -1, 1);
    return { ...initial, center };
  }
  const depth = worldToCamera(initial.center, camera)[2];
  const unproject = (px: number, py: number) => rayPointAtCameraDepth([px * 2 / width - 1, 1 - py * 2 / height], camera, depth);
  const from = unproject(...start), to = unproject(x, y);
  return { ...initial, center: initial.center.map((v, i) => clamp(v + to[i] - from[i], -1, 1)) as Point };
}

// Keyboard-initiated drags start before any pointermove, so the recorded start can be stale
// (or the initial [0,0]). The first pointermove instead rebases the origin here, so the object
// follows the pointer from where it actually is instead of jumping by the stale delta. Callers
// that are not a pointermove (the x/y/z axis switch) pass deferOrigin so they never rebase with
// a stale mouse position; the origin stays pending until the first real pointermove.
export function dragFrame(drag: Drag, mouse: [number, number], deferOrigin = false): WorldForce | null {
  if (drag.pendingOrigin) {
    if (deferOrigin) return null;
    drag.start = [...mouse] as [number, number];
    drag.pendingOrigin = false;
    return null;
  }
  return transformWorldForce(drag, ...mouse);
}

export function WorldObjectOverlay(props: Props) {
  const { canvas, camera, forces, selected, select, update } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const mouse = useRef<[number, number]>([0, 0]);
  const [view, setView] = useState<{ width: number; height: number; pose: CameraMath3d } | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [axis, setAxis] = useState<Axis | null>(null);
  useEffect(() => {
    let request = 0;
    const tick = () => {
      const node = canvas.current;
      if (node) {
        const width = Math.max(1, node.clientWidth), height = Math.max(1, node.clientHeight);
        const pose = { ...camera.current, aspect: width / height };
        setView(prev => prev && prev.width === width && prev.height === height && ["yaw","pitch","distance","fov","panX","panY"].every(k => prev.pose[k as keyof CameraMath3d] === pose[k as keyof CameraMath3d]) ? prev : { width, height, pose });
      }
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [canvas, camera]);
  const apply = (next: WorldForce) => {
    const current = latest.current;
    current.update(current.forces.map(force => force.id === next.id ? next : force));
  };
  const finish = (cancel = false) => {
    if (cancel && dragRef.current) apply(dragRef.current.initial);
    dragRef.current = null;
    setMode(null);
    setAxis(null);
  };
  const begin = (force: WorldForce, mode: Mode, axis: Axis | null, start: [number, number], pointerId?: number) => {
    const node = canvas.current;
    if (!node) return;
    const width = Math.max(1, node.clientWidth), height = Math.max(1, node.clientHeight);
    dragRef.current = { id: force.id, initial: { ...force, center: [...force.center] }, mode, axis, start, camera: { ...camera.current, aspect: width / height }, width, height, pointerId, pendingOrigin: pointerId === undefined };
    select(force.id);
    setMode(mode);
    setAxis(axis);
  };
  useEffect(() => {
    const onMove = (event: globalThis.PointerEvent) => {
      const rect = canvas.current?.getBoundingClientRect();
      if (!rect) return;
      mouse.current = [event.clientX - rect.left, event.clientY - rect.top];
      const drag = dragRef.current;
      if (drag && (drag.pointerId === undefined || drag.pointerId === event.pointerId)) {
        const next = dragFrame(drag, mouse.current);
        if (next) apply(next);
      }
    };
    const onUp = (event: globalThis.PointerEvent) => {
      if (dragRef.current?.pointerId === event.pointerId) finish();
    };
    const onDown = (event: globalThis.PointerEvent) => {
      if (dragRef.current && dragRef.current.pointerId === undefined) {
        event.preventDefault();
        event.stopPropagation();
        finish(event.button === 2);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || (event.target instanceof HTMLElement && (event.target.matches("input,select,textarea,button") || event.target.isContentEditable))) return;
      const current = latest.current;
      const force = current.forces.find(item => item.id === current.selected);
      const key = event.key.toLowerCase();
      const drag = dragRef.current;
      if (drag && (key === "escape" || key === "enter")) {
        event.preventDefault(); event.stopImmediatePropagation(); finish(key === "escape"); return;
      }
      if (drag && ["x","y","z"].includes(key)) {
        event.preventDefault(); event.stopImmediatePropagation();
        drag.axis = "xyz".indexOf(key) as Axis;
        setAxis(drag.axis);
        const next = dragFrame(drag, mouse.current, true);
        if (next) apply(next);
        return;
      }
      if (!force || drag) return;
      if (key === "g" || key === "s" || (key === "r" && isBoxWorldObject(force))) {
        event.preventDefault(); event.stopImmediatePropagation();
        begin(force, key === "g" ? "move" : key === "r" ? "rotate" : "scale", null, mouse.current);
      } else if (key === "delete") {
        event.preventDefault(); event.stopImmediatePropagation();
        current.update(current.forces.filter(item => item.id !== force.id));
        current.select(current.forces.find(item => item.id !== force.id)?.id ?? "");
      } else if (event.shiftKey && key === "d" && current.forces.length < MAX_WORLD_FORCES) {
        event.preventDefault(); event.stopImmediatePropagation();
        const duplicate = { ...force, center: [...force.center] as Point, id: crypto.randomUUID() };
        current.update([...current.forces, duplicate]);
        current.select(duplicate.id);
        begin(duplicate, "move", null, mouse.current);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [canvas, camera]);
  if (!view) return null;
  const { width, height, pose } = view;
  const point = (p: Vec3) => projectedEditorPoint(p, pose, width, height);
  const selectedForce = forces.find(force => force.id === selected);
  const selectedCenter = selectedForce ? point(selectedForce.center) : null;
  const handle = (event: ReactPointerEvent<SVGElement>, force: WorldForce, mode: Mode, axis: Axis | null) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect) return;
    begin(force, mode, axis, [event.clientX - rect.left, event.clientY - rect.top], event.pointerId);
  };
  return <svg ref={svgRef} className="world-object-overlay" data-testid="world-object-overlay" viewBox={`0 0 ${width} ${height}`} aria-label="World object editor">
    {forces.map(force => {
      const center = point(force.center);
      if (!center) return null;
      const active = force.id === selected;
      const color = colors[force.kind];
      const boxPaths: string[] = [];
      if (isBoxWorldObject(force)) {
        const h = force.halfExtents ?? [force.radius, force.radius, force.radius];
        const q = worldObjectQuaternion(force);
        const vertices = Array.from({ length: 8 }, (_, i) => {
          const v = rotateWorldObjectPoint([i & 1 ? h[0] : -h[0], i & 2 ? h[1] : -h[1], i & 4 ? h[2] : -h[2]], q);
          return point([v[0] + force.center[0], v[1] + force.center[1], v[2] + force.center[2]]);
        });
        for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) {
          const a = vertices[i], b = vertices[i | bit];
          if (a && b) boxPaths.push(`M${a[0]},${a[1]} L${b[0]},${b[1]}`);
        }
      }
      const rings = isBoxWorldObject(force) ? boxPaths : [0,1,2].map(normal => {
        const coords: string[] = [];
        for (let step = 0; step <= 48; step++) {
          const theta = step * Math.PI / 24;
          const p: Point = [...force.center];
          p[(normal + 1) % 3] += Math.cos(theta) * force.radius;
          p[(normal + 2) % 3] += Math.sin(theta) * force.radius;
          const pixel = point(p);
          coords.push(pixel ? `${coords.length && coords[coords.length - 1] !== "" ? "L" : "M"}${pixel[0].toFixed(2)},${pixel[1].toFixed(2)}` : "");
        }
        return coords.join(" ");
      });
      return <g key={force.id} opacity={force.enabled ? 1 : 0.4}>
        {rings.map((d,i) => <path key={i} d={d} fill="none" stroke={color} strokeWidth={active ? 1.5 : 1} strokeOpacity={active ? 0.8 : 0.35} />)}
        {!active && <circle className="world-object-handle" data-testid={`world-force-marker-${force.id}`} cx={center[0]} cy={center[1]} r={8} fill={color} stroke="#111" strokeWidth={1.5} onPointerDown={event => handle(event, force, "move", null)} />}
        <text x={center[0] + 10} y={center[1] - 10} fill={color} fontSize="12">{force.kind}</text>
        {active && ([0,1,2] as Axis[]).map(i => {
          const end: Point = [...force.center];
          end[i] += Math.max(0.2, Math.min(0.5, force.radius * 0.8));
          const tip = point(end);
          if (!tip) return null;
          return <g key={i} className="world-object-handle" data-testid={`world-axis-${"xyz"[i]}`} onPointerDown={event => handle(event, force, "move", i)}>
            <line x1={center[0]} y1={center[1]} x2={tip[0]} y2={tip[1]} stroke="transparent" strokeWidth={14}/>
            <line x1={center[0]} y1={center[1]} x2={tip[0]} y2={tip[1]} stroke={axisColors[i]} strokeWidth={axis === i ? 4 : 2}/>
            <circle cx={tip[0]} cy={tip[1]} r={5} fill={axisColors[i]}/>
            <text x={tip[0]+7} y={tip[1]+4} fill={axisColors[i]} fontSize="12">{"XYZ"[i]}</text>
          </g>;
        })}
      </g>;
    })}
    <text x={width / 2} y={height - 24} textAnchor="middle" fill="#ddd" fontSize="12">{mode ? `${mode}${axis === null ? "" : " " + "XYZ"[axis]} · Enter confirm · Esc cancel` : "G move · X/Y/Z constrain · S scale · R rotate box · Shift+D duplicate · Delete"}</text>
    {selectedForce && selectedCenter && <circle
      className="world-object-handle"
      data-testid={`world-force-marker-${selectedForce.id}`}
      cx={selectedCenter[0]}
      cy={selectedCenter[1]}
      r={10}
      fill="#111"
      fillOpacity={0.8}
      stroke="#fff"
      strokeWidth={2}
      opacity={selectedForce.enabled ? 1 : 0.4}
      onPointerDown={event => handle(event, selectedForce, "move", null)}
    >
      <title>Drag to move in the view plane</title>
    </circle>}
  </svg>;
}
