import { describe, expect, it } from "vitest";
import { projectedEditorPoint, transformWorldForce } from "../WorldObjectOverlay";
import type { CameraMath3d } from "../cameraMath3d";
import type { WorldForce } from "../worldForces";

// Pure gizmo math behind WorldObjectOverlay. The camera uses unit yaw/pitch, so world axes
// map 1:1 onto camera axes and the pixel arithmetic stays hand-checkable.
const camera: CameraMath3d = { yaw: 0, pitch: 0, distance: 3, aspect: 1 };
const width = 800;
const height = 800;

type Drag = Parameters<typeof transformWorldForce>[0];

const force = (overrides: Partial<WorldForce> = {}): WorldForce => ({
  id: "obj", kind: "attract", center: [0, 0, 0], radius: 1, strength: 1, enabled: true, ...overrides
});

const drag = (initial: WorldForce, mode: Drag["mode"], axis: Drag["axis"], start: [number, number]): Drag =>
  ({ id: initial.id, initial, mode, axis, start, camera, width, height });

describe("projectedEditorPoint", () => {
  it("returns null behind the near plane and centered pixels in front of it", () => {
    expect(projectedEditorPoint([0, 0, -4], camera, width, height)).toBeNull();
    const [px, py] = projectedEditorPoint([0, 0, 0], camera, width, height)!;
    expect(px).toBeCloseTo(width / 2);
    expect(py).toBeCloseTo(height / 2);
  });
});

describe("scale gizmo", () => {
  const scaled = (dx: number, initial: WorldForce, axis: Drag["axis"] = null) =>
    transformWorldForce(drag(initial, "scale", axis, [width / 2, height / 2]), width / 2 + dx, height / 2);

  it("clamps sphere radius growth and shrink to the supported bounds", () => {
    expect(scaled(200, force()).radius).toBe(2);
    expect(scaled(-2000, force({ radius: 0.5 })).radius).toBe(0.02);
  });

  it("clamps one box axis without touching the other half extents", () => {
    const box = force({ kind: "solid-box", halfExtents: [1, 0.5, 0.25] });
    expect(scaled(200, box, 0).halfExtents).toEqual([2, 0.5, 0.25]);
    expect(scaled(-2000, box, 1).halfExtents).toEqual([1, 0.02, 0.25]);
  });
});

describe("rotate gizmo", () => {
  const rotated = (dx: number) =>
    transformWorldForce(drag(force({ kind: "solid-box", rotation: [0, 0, 0] }), "rotate", null, [width / 2, height / 2]), width / 2 + dx, height / 2);

  it("wraps angles past +-pi into [-pi, pi] and leaves other axes untouched", () => {
    const forward = rotated(320); // 3.2 rad exceeds pi
    expect(forward.rotation?.[1]).toBeCloseTo(3.2 - 2 * Math.PI);
    expect(forward.rotation?.[0]).toBe(0);
    expect(forward.rotation?.[2]).toBe(0);
    expect(rotated(-320).rotation?.[1]).toBeCloseTo(-3.2 + 2 * Math.PI);
  });
});

describe("move gizmo", () => {
  it("view-plane drag shifts the center along the camera plane only", () => {
    const next = transformWorldForce(drag(force(), "move", null, [width / 2, height / 2]), width / 2 + 100, height / 2);
    expect(next.center[0]).toBeGreaterThan(0);
    expect(next.center[1]).toBe(0);
    expect(next.center[2]).toBe(0);
  });

  it("axis-constrained drag changes only the chosen center component and clamps to the world bounds", () => {
    const d = drag(force(), "move", 0, [width / 2, height / 2]);
    const startPx = projectedEditorPoint([0, 0, 0], camera, width, height)!;
    const endPx = projectedEditorPoint([0.25, 0, 0], camera, width, height)!;
    const moved = transformWorldForce(d, endPx[0], endPx[1]);
    expect(moved.center[0]).toBeCloseTo(0.25);
    expect(moved.center[1]).toBe(0);
    expect(moved.center[2]).toBe(0);
    expect(transformWorldForce(d, startPx[0] + 2000, startPx[1]).center[0]).toBe(1);
  });
});
