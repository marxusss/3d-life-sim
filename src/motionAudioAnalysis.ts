// Pure motion-audio analysis: feature mappings and the equilibrium detector with
// hysteresis. No Web Audio, no clock reads of its own — everything is passed in, so the
// engine layer (and unit tests) stay deterministic.

export function unit(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

// Pentatonic offsets (semitones over a base pitch). Every group lands on a consonant
// degree, so arbitrary group motion stays calm by construction.
export const PENTATONIC_OFFSETS = [0, 2, 4, 7, 9] as const;

// Singing register: pulse voices live in one pentatonic octave over A3, accents an octave
// below. Keeping the whole soundscape inside ~110-400 Hz removes the shrill upper stack.
export const PULSE_BASE_HZ = 220;
export const ACCENT_BASE_HZ = 110;

// Worst-case simultaneous amplitude budget. The engine scales each bus by these, so the
// pre-compressor sum stays at or below 1.0 no matter how many groups move.
export const SOUND_BUS = {
  padBus: 0.55,
  pulseBus: 0.4,
  accentBus: 0.45,
  swellBus: 0.5,
  delaySend: 0.24,
  notePeak: 0.14,
  accentPeak: 0.12,
  swellPeak: 0.16
} as const;

// Worst-case pre-compressor amplitude budget. The fast scenario (full pad + full pulse line
// + accents + delay returns) and the equilibrium scenario (dominant pad + swell) are both
// computed from SOUND_BUS in the tests and must stay at or below this ceiling.
export const HEADROOM_BUDGET = 1.6;

export function groupPitchOffsetSemitones(group: number): number {
  const g = Math.abs(Math.trunc(Number.isFinite(group) ? group : 0));
  return PENTATONIC_OFFSETS[g % PENTATONIC_OFFSETS.length];
}

// Deterministic, stable pan in [-0.7, 0.7]: the same group always sits in the same place.
export function groupPan(group: number): number {
  const g = Math.abs(Math.trunc(Number.isFinite(group) ? group : 0));
  const span = 1.4;
  const slots = 8;
  const slot = g % slots;
  const centered = (slot / (slots - 1)) * 2 - 1; // -1..1
  return centered * (span / 2);
}

export type MotionMappingInput = {
  activity: number;
  speed: number;
  dispersion: number;
  change: number;
  equilibrium: boolean;
};

export type MotionMapping = {
  padGain: number;
  pulseRateHz: number;
  cutoffHz: number;
  accentGain: number;
  panSpread: number;
  swellGain: number;
  bpm: number;
};

const PAD_FLOOR = 0.08;
// Shared pulse gate: motion at or below this floor produces no pulse notes. motionAudio.ts
// imports this same constant for its per-group mover filter, so the analysis rate gate and
// the engine's scheduling filter can never drift apart.
export const PULSE_SPEED_FLOOR = 0.12;

// Calm-by-default mappings. Monotonic in speed for liveliness (rate, brightness, tempo)
// but capped: fast groups read as a brisk pulse line, never a storm. At equilibrium the
// pulse family rests and a deliberate sustained swell layer takes over.
export function mapMotionToSound(input: MotionMappingInput): MotionMapping {
  const activity = unit(input.activity);
  const speed = unit(input.speed);
  const dispersion = unit(input.dispersion);
  const change = unit(input.change);
  const equilibrium = input.equilibrium === true;

  let padGain = PAD_FLOOR + 0.5 * Math.pow(activity, 1.6);
  let cutoffHz = 500 + 2100 * Math.pow(speed, 1.3);
  let accentGain = 0.12 * change * change;
  const panSpread = 0.15 + 0.85 * dispersion;
  let swellGain = 0;
  const bpm = 76 + 30 * speed;
  // Single source of truth for the note rate: the engine schedules exactly one note per
  // beat, so the rate it actually plays is bpm/60. pulseRateHz reports that rate (and 0 at
  // or below the speed floor); the engine gates on it and locks its grid to the same bpm.
  let pulseRateHz = speed <= PULSE_SPEED_FLOOR ? 0 : bpm / 60;

  if (equilibrium) {
    // Crossfade into the deliberate sustained harmony: the pad carries the sound with a
    // swelling fifth/octave layer, the pulse and accents rest, and the tone darkens.
    padGain = Math.min(0.8, padGain * 1.15 + 0.12);
    pulseRateHz = 0;
    accentGain *= 0.25;
    cutoffHz = Math.min(cutoffHz, 1200);
    swellGain = 1;
  }
  return { padGain, pulseRateHz, cutoffHz, accentGain, panSpread, swellGain, bpm };
}

export type EquilibriumOptions = {
  // Stable multi-second window: equilibrium is a pattern over time, not one slow frame.
  windowSec?: number;
  // Enter when every group's smoothed speed stays at or below this AND the group spread
  // and the within-window speed range stay inside the tolerances.
  enterSpeed?: number;
  // Exit (resume pulses) only when some group's smoothed speed stays at or above this
  // for exitHoldSec — a separate, higher threshold than enterSpeed (hysteresis).
  exitSpeed?: number;
  exitHoldSec?: number;
  stabilityTolerance?: number;
  smoothingTauSec?: number;
};

export type GroupObservation = { group: number; meanSpeed: number };

export type EquilibriumStatus = {
  equilibrium: boolean;
  perGroupSpeed: Record<number, number>;
};

export type EquilibriumDetector = {
  observe(timeSec: number, groups: readonly GroupObservation[]): EquilibriumStatus;
  reset(): void;
};

const DEFAULTS = {
  windowSec: 4,
  enterSpeed: 0.22,
  exitSpeed: 0.55,
  exitHoldSec: 1,
  stabilityTolerance: 0.18,
  smoothingTauSec: 0.6
};

type GroupTrack = {
  smoothed: number;
  lastSeenSec: number;
  aboveExitSinceSec: number | null;
};

type WindowEntry = {
  timeSec: number;
  maxSpeed: number;
  minSpeed: number;
};

export function createEquilibriumDetector(options: EquilibriumOptions = {}): EquilibriumDetector {
  const windowSec = Math.max(0.5, options.windowSec ?? DEFAULTS.windowSec);
  const enterSpeed = clamp(options.enterSpeed ?? DEFAULTS.enterSpeed, 0, 1);
  const exitSpeed = clamp(options.exitSpeed ?? DEFAULTS.exitSpeed, 0, 1);
  const exitHoldSec = Math.max(0, options.exitHoldSec ?? DEFAULTS.exitHoldSec);
  const stabilityTolerance = Math.max(0, options.stabilityTolerance ?? DEFAULTS.stabilityTolerance);
  const tau = Math.max(0.01, options.smoothingTauSec ?? DEFAULTS.smoothingTauSec);

  const tracks = new Map<number, GroupTrack>();
  const history: WindowEntry[] = [];
  let equilibrium = false;
  let lastTimeSec: number | null = null;

  const perGroupSpeed = (): Record<number, number> => {
    const out: Record<number, number> = {};
    for (const [group, track] of tracks) out[group] = track.smoothed;
    return out;
  };

  const observe = (timeSec: number, groups: readonly GroupObservation[]): EquilibriumStatus => {
    const t = Number.isFinite(timeSec) ? timeSec : 0;
    const dt = lastTimeSec === null ? 0 : Math.max(0, t - lastTimeSec);
    lastTimeSec = t;

    let maxSpeed = 0;
    let minSpeed = 1;
    for (const observation of groups) {
      const group = Math.trunc(Number.isFinite(observation.group) ? observation.group : 0);
      const speed = unit(observation.meanSpeed);
      const track = tracks.get(group) ?? { smoothed: speed, lastSeenSec: t, aboveExitSinceSec: null };
      if (dt > 0) {
        const alpha = 1 - Math.exp(-dt / tau);
        track.smoothed += (speed - track.smoothed) * alpha;
      } else {
        track.smoothed = speed;
      }
      track.lastSeenSec = t;
      track.smoothed = unit(track.smoothed);
      tracks.set(group, track);

      if (track.smoothed >= exitSpeed) {
        track.aboveExitSinceSec ??= t;
      } else {
        track.aboveExitSinceSec = null;
      }
      maxSpeed = Math.max(maxSpeed, track.smoothed);
      minSpeed = Math.min(minSpeed, track.smoothed);
    }

    // Prune groups nobody has observed for a full window.
    for (const [group, track] of tracks) {
      if (t - track.lastSeenSec > windowSec) tracks.delete(group);
    }

    if (groups.length > 0 || history.length > 0) {
      history.push({ timeSec: t, maxSpeed, minSpeed });
    }
    while (history.length > 0 && t - history[0].timeSec > windowSec) history.shift();

    // Exit first: a sustained fast group always resumes pulses, even mid-window.
    const exitHeld = exitHoldSec <= 0
      ? [...tracks.values()].some((track) => track.aboveExitSinceSec !== null)
      : [...tracks.values()].some((track) => track.aboveExitSinceSec !== null && t - track.aboveExitSinceSec >= exitHoldSec);
    if (exitHeld) equilibrium = false;

    // Enter: the whole window must be calm — every sample at or below enterSpeed, the
    // group spread and the within-window range inside tolerance, and the window must
    // actually span its duration.
    if (!equilibrium && history.length > 0) {
      const spanSec = t - history[0].timeSec;
      const windowCalmed = spanSec >= windowSec * 0.9
        && history.every((entry) => entry.maxSpeed <= enterSpeed)
        && history.every((entry) => entry.maxSpeed - entry.minSpeed <= stabilityTolerance)
        && maxSpeed - minSpeed <= stabilityTolerance;
      if (windowCalmed) equilibrium = true;
    }

    return { equilibrium, perGroupSpeed: perGroupSpeed() };
  };

  const reset = (): void => {
    tracks.clear();
    history.length = 0;
    equilibrium = false;
    lastTimeSec = null;
  };

  return { observe, reset };
}
