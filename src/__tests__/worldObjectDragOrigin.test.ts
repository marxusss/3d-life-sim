import { describe, expect, it } from "vitest";
import { dragFrame } from "../WorldObjectOverlay";
import type { CameraMath3d } from "../cameraMath3d";
import type { WorldForce } from "../worldForces";

// Keyboard-initiated drags (G/S/R/Shift+D) begin before any pointermove, so their recorded
// start can be stale. dragFrame must rebase the origin on the first move instead of applying
// a transform relative to it.
const camera: CameraMath3d = { yaw: 0, pitch: 0, distance: 3, aspect: 1 };
type Drag = Parameters<typeof dragFrame>[0];

const force: WorldForce = { id: "obj", kind: "attract", center: [0, 0, 0], radius: 1, strength: 1, enabled: true };
const drag = (start: [number, number], pendingOrigin?: boolean): Drag =>
  ({ id: force.id, initial: { ...force, center: [...force.center] as [number, number, number] }, mode: "move", axis: null, start, camera, width: 800, height: 800, pendingOrigin });

describe("dragFrame keyboard drag origin", () => {
  it("rebases on the first pointermove instead of transforming from the stale start", () => {
    const d = drag([0, 0], true); // keyboard begin with an untouched pointer
    expect(dragFrame(d, [500, 300])).toBeNull();
    expect(d.start).toEqual([500, 300]);
    expect(d.pendingOrigin).toBe(false);
    const next = dragFrame(d, [520, 300]);
    expect(next).not.toBeNull();
    expect(next!.center[0]).toBeGreaterThan(0); // moves with the pointer from the real origin
    expect(next!.center[1]).toBe(0);
    expect(next!.center[2]).toBe(0);
  });

  it("applies the first frame immediately for pointer-initiated drags", () => {
    const d = drag([400, 400]);
    expect(dragFrame(d, [420, 400])).not.toBeNull();
    expect(d.start).toEqual([400, 400]);
  });
});
