import { describe, expect, it } from "vitest";
import { worldForceDragCommit } from "../WorldObjectOverlay";
import { worldForceEditCheckpoints } from "../worldForceUndo";
import { decodeWorldSnapshot, type WorldState } from "../worldSnapshot";
import { WorldCheckpointHistory } from "../worldCheckpointHistory";
import { defaultLiveGpu3dConfig } from "../realtimeGpuSim3d";
import type { RenderControls } from "../renderControls";
import type { WorldForce } from "../worldForces";

const controls = { particleColorMode: "cohort" } as RenderControls;

function sampleState(): WorldState {
  const config = { ...defaultLiveGpu3dConfig, width: 32, height: 32, depth: 32, particleCount: 128 };
  const particles = new Float32Array(config.particleCount * 8);
  particles[4] = 0.125;
  const field = new Float32Array(config.width * config.height * config.depth * 4);
  return {
    config, timestep: 17, simulationTime: 17, accumulator: 0.4, renderLerpT: 0.4, morphStepsRemaining: 5,
    particles, previousParticles: particles.slice(),
    ids: Uint32Array.from({ length: config.particleCount }, (_, i) => config.particleCount - 1 - i),
    field, previousField: field.slice(), ecology: field.slice(),
  };
}

const moved: WorldForce = { id: "moved", kind: "attract", center: [0.25, 0, 0], radius: 0.5, strength: 1, enabled: true };
const untouched: WorldForce = { id: "untouched", kind: "repel", center: [0, 0.5, 0], radius: 0.4, strength: 0.5, enabled: true };
const startOfMoved: WorldForce = { ...moved, center: [0, 0, 0] };
const drag = { id: "moved", initial: startOfMoved };

describe("worldForceDragCommit", () => {
  it("restores only the dragged force to its drag-start state, preserving order", () => {
    const previous = worldForceDragCommit([moved, untouched], drag);
    expect(previous).toEqual([startOfMoved, untouched]);
  });

  it("treats a changed radius or rotation as a committed change", () => {
    const scaled: WorldForce = { ...moved, radius: 1 };
    expect(worldForceDragCommit([scaled, untouched], drag)).toEqual([startOfMoved, untouched]);
    const rotated: WorldForce = { ...moved, rotation: [0, 1.5, 0] };
    expect(worldForceDragCommit([untouched, rotated], { ...drag, initial: { ...moved, rotation: [0, 0, 0] } })).toEqual([untouched, { ...moved, rotation: [0, 0, 0] }]);
  });

  it("returns null for a drag that changed nothing or a missing force", () => {
    expect(worldForceDragCommit([startOfMoved, untouched], drag)).toBeNull();
    expect(worldForceDragCommit([untouched], drag)).toBeNull();
  });

  it("feeds a count-preserving drag pair through the checkpoint pipeline", async () => {
    const previous = worldForceDragCommit([moved, untouched], drag)!;
    const { before, after } = worldForceEditCheckpoints(sampleState(), controls, previous, [moved, untouched]);
    const decodedBefore = await decodeWorldSnapshot(before.blob);
    const decodedAfter = await decodeWorldSnapshot(after.blob);
    expect(decodedBefore.state.config.worldForces).toEqual([startOfMoved, untouched]);
    expect(decodedAfter.state.config.worldForces).toEqual([moved, untouched]);
    expect(decodedBefore.state.particles).toEqual(decodedAfter.state.particles);
    const history = new WorldCheckpointHistory();
    history.addPair(before, after);
    expect(history.undoTarget?.blob).toBe(before.blob);
  });
});
