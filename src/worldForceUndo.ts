import { encodeWorldSnapshot, type WorldState } from "./worldSnapshot";
import { hasTimedPortals, type WorldForce } from "./worldForces";
import type { RenderControls } from "./renderControls";
import type { CapturedCheckpoint } from "./worldCheckpointHistory";

// Build the before/after checkpoint pair for a world-object edit: a discrete
// structural edit (add / remove / duplicate / mesh import) or a committed gizmo
// drag, captured at drag end. Such an edit only changes the world force
// configuration; it never moves particles itself (any drift during a drag comes
// from the live simulation, not the edit). The captured world state
// is therefore encoded once per force set with the force list spliced into the
// config. When a force set no longer contains a timed portal, its portal cooldown
// state is dropped so the snapshot stays valid.
export function worldForceEditCheckpoints(state: WorldState, controls: RenderControls, previous: WorldForce[], next: WorldForce[]): { before: CapturedCheckpoint; after: CapturedCheckpoint } {
  const build = (forces: WorldForce[]): CapturedCheckpoint => {
    const edited: WorldState = { ...state, config: { ...state.config, worldForces: forces } };
    if (!hasTimedPortals(forces)) delete edited.portalState;
    return { blob: encodeWorldSnapshot({ state: edited, controls }), tick: state.timestep };
  };
  return { before: build(previous), after: build(next) };
}
