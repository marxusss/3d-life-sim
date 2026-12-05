import { describe, expect, it } from "vitest";
import { worldForceEditCheckpoints } from "../worldForceUndo";
import { decodeWorldSnapshot, type WorldState } from "../worldSnapshot";
import { WorldCheckpointHistory } from "../worldCheckpointHistory";
import { defaultLiveGpu3dConfig } from "../realtimeGpuSim3d";
import type { RenderControls } from "../renderControls";
import type { WorldForce } from "../worldForces";

const controls = { particleColorMode: "cohort" } as RenderControls;

function sampleState(portalState?: Uint32Array): WorldState {
  const config = { ...defaultLiveGpu3dConfig, width: 32, height: 32, depth: 32, particleCount: 128 };
  const particles = new Float32Array(config.particleCount * 8);
  particles[4] = 0.125;
  const field = new Float32Array(config.width * config.height * config.depth * 4);
  const state: WorldState = {
    config, timestep: 17, simulationTime: 17, accumulator: 0.4, renderLerpT: 0.4, morphStepsRemaining: 5,
    particles, previousParticles: particles.slice(),
    ids: Uint32Array.from({ length: config.particleCount }, (_, i) => config.particleCount - 1 - i),
    field, previousField: field.slice(), ecology: field.slice(),
  };
  if (portalState) state.portalState = portalState;
  return state;
}

const existing: WorldForce = { id: "existing", kind: "attract", center: [0, 0, 0], radius: 0.5, strength: 1, enabled: true };
const added: WorldForce = { id: "added", kind: "repel", center: [0.5, 0, 0], radius: 0.4, strength: 0.5, enabled: true };

describe("worldForceEditCheckpoints", () => {
  it("encodes the previous and next force sets as decodable before/after checkpoints", async () => {
    const { before, after } = worldForceEditCheckpoints(sampleState(), controls, [existing], [existing, added]);
    const decodedBefore = await decodeWorldSnapshot(before.blob);
    const decodedAfter = await decodeWorldSnapshot(after.blob);
    expect(decodedBefore.state.config.worldForces).toEqual([existing]);
    expect(decodedAfter.state.config.worldForces).toEqual([existing, added]);
    expect(decodedBefore.state.particles).toEqual(decodedAfter.state.particles);
    expect(before.tick).toBe(17);
    expect(after.tick).toBe(17);
  });

  it("drops portal cooldown state when the edited force set has no timed portal", async () => {
    const portalA: WorldForce = { id: "portal-a", kind: "portal", center: [0, 0, 0], radius: 0.3, strength: 1, enabled: true, portalCooldownTicks: 10, portalTargetId: "portal-b" };
    const portalB: WorldForce = { id: "portal-b", kind: "portal", center: [0.5, 0, 0], radius: 0.3, strength: 1, enabled: true };
    const { before, after } = worldForceEditCheckpoints(sampleState(new Uint32Array(128 * 2)), controls, [portalA, portalB], [existing]);
    const decodedBefore = await decodeWorldSnapshot(before.blob);
    const decodedAfter = await decodeWorldSnapshot(after.blob);
    expect(decodedBefore.state.portalState).toBeInstanceOf(Uint32Array);
    expect(decodedBefore.state.portalState!.length).toBe(256);
    expect(decodedAfter.state.portalState).toBeUndefined();
  });

  it("produces a pair the checkpoint history accepts and can undo back to the pre-edit state", () => {
    const { before, after } = worldForceEditCheckpoints(sampleState(), controls, [existing], [existing, added]);
    const history = new WorldCheckpointHistory();
    const node = history.addPair(before, after);
    expect(node.id).toBe(history.current?.id);
    expect(history.undoTarget?.blob).toBe(before.blob);
  });
});
