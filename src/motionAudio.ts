// Motion-audio engine: turns low-rate particle/group motion telemetry into a calm Web Audio
// soundscape. This module owns the synth lifecycle and voice budget; the pure mappings and
// equilibrium hysteresis live in motionAudioAnalysis.ts. The host (App/UI lane) supplies
// telemetry via update() and flips enabled/mute/volume from a user gesture.
//
// Constraints honoured here: no per-particle voices (group families only), no blocking
// readbacks (update() is synchronous O(groups)), audio never touches simulation state, and
// the AudioContext is injected so unit tests run against a deterministic mock.

import {
  clamp,
  unit,
  createEquilibriumDetector,
  groupPan,
  groupPitchOffsetSemitones,
  mapMotionToSound,
  type EquilibriumOptions,
  type GroupObservation
} from "./motionAudioAnalysis";

export type MotionGroupFeatures = {
  group: number;
  meanSpeed: number;
  dispersion: number;
  change: number;
};

export type MotionFeaturesFrame = {
  activity: number;
  groups: MotionGroupFeatures[];
  paused: boolean;
  timeSec?: number;
};

export type MotionAudioState = {
  enabled: boolean;
  muted: boolean;
  volume: number;
  equilibrium: boolean;
  paused: boolean;
  activeVoices: number;
  voiceCap: number;
  contextState: string;
};

export type MotionAudioDependencies = {
  createContext: () => AudioContext;
  now?: () => number;
};

export type MotionAudioEngine = {
  update(frame: MotionFeaturesFrame): void;
  setEnabled(on: boolean): Promise<void>;
  setMuted(muted: boolean): void;
  setVolume(volume: number): void;
  getState(): MotionAudioState;
  readonly outputNode: AudioNode | null;
  mediaStream(): MediaStream | null;
  dispose(): Promise<void>;
};

export type MotionAudioEngineOptions = {
  volume?: number;
  voiceCap?: number;
  pulseEnabled?: boolean;
  equilibrium?: EquilibriumOptions;
};

const DEFAULT_VOLUME = 0.7;
const DEFAULT_VOICE_CAP = 8;
const PULSE_VOICE_LIMIT = 4;
const ACCENT_VOICE_LIMIT = 2;
const PAD_BASE_HZ = 110; // A2; the pad is a detuned A-major-ish triad, calm by construction.
const PAD_INTERVALS_HZ = [1, 1.5, 2.01]; // relative detune factors (fifth + slightly wide octave).
const PULSE_LOOKAHEAD_SEC = 0.5;
const PULSE_NOTE_DECAY_SEC = 0.38;
const ACCENT_MIN_INTERVAL_SEC = 0.25;
const ACCENT_CHANGE_THRESHOLD = 0.35;
const PULSE_SPEED_FLOOR = 0.12;
const BASE_BPM = 84;
const MAX_BPM_ADD = 40;

type Param = { value: number; setTargetAtTime: (value: number, startTime: number, timeConstant: number) => void };

type Voice = {
  family: "pulse" | "accent";
  startedAtSec: number;
  osc: OscillatorNode;
  gain: GainNode;
};

type GroupFamily = {
  panner: StereoPannerNode;
  bus: GainNode;
};

type EngineGraph = {
  context: AudioContext;
  master: GainNode;
  compressor: DynamicsCompressorNode;
  recordDestination: MediaStreamAudioDestinationNode;
  padGain: GainNode;
  padFilter: BiquadFilterNode;
  padOscillators: OscillatorNode[];
  pulseFilter: BiquadFilterNode;
  accentGain: GainNode;
  accentFilter: BiquadFilterNode;
  families: Map<number, GroupFamily>;
};

function exponentialRamp(param: Param, target: number, nowSec: number, tauSec: number): void {
  param.setTargetAtTime(Math.max(0.00001, target), nowSec, Math.max(0.005, tauSec));
}

function ema(previous: number, target: number, dtSec: number, tauSec: number): number {
  if (!(dtSec > 0) || !(tauSec > 0)) return target;
  const alpha = 1 - Math.exp(-dtSec / tauSec);
  return previous + (target - previous) * alpha;
}

export function createMotionAudioEngine(
  dependencies: Partial<MotionAudioDependencies> = {},
  options: MotionAudioEngineOptions = {}
): MotionAudioEngine {
  const createContext = dependencies.createContext ?? (() => new AudioContext());
  const defaultNow = (): number => (graph ? graph.context.currentTime : 0);
  const clock = dependencies.now ?? defaultNow;

  const voiceCap = Math.max(2, Math.trunc(options.voiceCap ?? DEFAULT_VOICE_CAP) || DEFAULT_VOICE_CAP);
  const pulseEnabled = options.pulseEnabled !== false;
  let volume = clamp(options.volume ?? DEFAULT_VOLUME, 0, 1);
  let muted = false;
  let enabled = false;
  let disposed = false;

  let graph: EngineGraph | null = null;
  let lastClockSec: number | null = null;

  // Smoothed engine-level features (per-group speeds smooth inside the detector).
  let smoothedActivity = 0;
  let smoothedSpeeds = new Map<number, number>();
  let smoothedChange = 0;

  const detector = createEquilibriumDetector(options.equilibrium);
  let equilibrium = false;
  let paused = false;

  const voices: Voice[] = [];
  let nextPulseSec: number | null = null;
  let lastAccentSec = Number.NEGATIVE_INFINITY;

  const ensureFamily = (group: number): GroupFamily | null => {
    if (!graph) return null;
    const existing = graph.families.get(group);
    if (existing) return existing;
    const panner = graph.context.createStereoPanner();
    panner.pan.value = groupPan(group);
    const bus = graph.context.createGain();
    bus.gain.value = 1;
    bus.connect(panner);
    panner.connect(graph.pulseFilter);
    const family = { panner, bus };
    graph.families.set(group, family);
    return family;
  };

  const buildGraph = (): EngineGraph => {
    const context = createContext();
    const master = context.createGain();
    master.gain.value = enabled && !muted ? volume : 0;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 24;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.35;
    master.connect(compressor);
    compressor.connect(context.destination);
    const recordDestination = context.createMediaStreamDestination();
    master.connect(recordDestination);

    const padFilter = context.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = 900;
    const padGain = context.createGain();
    padGain.gain.value = 0.00001;
    padFilter.connect(padGain);
    padGain.connect(master);
    const padOscillators: OscillatorNode[] = [];
    for (const factor of PAD_INTERVALS_HZ) {
      const osc = context.createOscillator();
      osc.type = factor > 1.8 ? "triangle" : "sine";
      osc.frequency.value = PAD_BASE_HZ * factor;
      osc.detune.value = factor > 1.8 ? 4 : -3;
      osc.connect(padFilter);
      osc.start();
      padOscillators.push(osc);
    }

    const pulseFilter = context.createBiquadFilter();
    pulseFilter.type = "lowpass";
    pulseFilter.frequency.value = 800;
    pulseFilter.connect(master);

    const accentFilter = context.createBiquadFilter();
    accentFilter.type = "lowpass";
    accentFilter.frequency.value = 2400;
    const accentGainNode = context.createGain();
    accentGainNode.gain.value = 1;
    accentFilter.connect(accentGainNode);
    accentGainNode.connect(master);

    return { context, master, compressor, recordDestination, padGain, padFilter, padOscillators, pulseFilter, accentGain: accentGainNode, accentFilter, families: new Map() };
  };

  const retireVoice = (voice: Voice, nowSec: number): void => {
    exponentialRamp(voice.gain.gain as Param, 0.00001, nowSec, 0.05);
    try {
      voice.osc.stop(nowSec + 0.2);
    } catch {
      // Already stopped (mock or double retire); cleanup below still runs.
    }
  };

  const enforceVoiceLimits = (family: "pulse" | "accent", nowSec: number): void => {
    const limit = family === "pulse" ? PULSE_VOICE_LIMIT : ACCENT_VOICE_LIMIT;
    const sameFamily = voices.filter((voice) => voice.family === family);
    const overflow = sameFamily.length - limit;
    for (let i = 0; i < overflow; i++) {
      const victim = sameFamily[i];
      const index = voices.indexOf(victim);
      if (index >= 0) voices.splice(index, 1);
      retireVoice(victim, nowSec);
    }
  };

  const schedulePulse = (group: number, speed: number, atSec: number): void => {
    if (!graph) return;
    const family = ensureFamily(group);
    if (!family) return;
    const pitchOffset = groupPitchOffsetSemitones(group);
    const osc = graph.context.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 220 * Math.pow(2, pitchOffset / 12) * (1 + 0.06 * unit(speed));
    const gain = graph.context.createGain();
    gain.gain.value = 0.00001;
    osc.connect(gain);
    gain.connect(family.bus);
    const attackEnd = atSec + 0.02;
    gain.gain.setTargetAtTime(0.16, atSec, 0.012);
    gain.gain.setTargetAtTime(0.00001, attackEnd, PULSE_NOTE_DECAY_SEC / 3);
    osc.start(atSec);
    osc.stop(atSec + PULSE_NOTE_DECAY_SEC + 0.25);
    const voice: Voice = { family: "pulse", startedAtSec: atSec, osc, gain };
    osc.onended = () => {
      const index = voices.indexOf(voice);
      if (index >= 0) voices.splice(index, 1);
    };
    voices.push(voice);
    enforceVoiceLimits("pulse", atSec);
  };

  const scheduleAccent = (group: number, change: number, atSec: number): void => {
    if (!graph) return;
    const family = ensureFamily(group);
    if (!family) return;
    const osc = graph.context.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 660 * Math.pow(2, groupPitchOffsetSemitones(group) / 12);
    const gain = graph.context.createGain();
    gain.gain.value = 0.00001;
    osc.connect(gain);
    gain.connect(graph.accentFilter);
    gain.gain.setTargetAtTime(0.1 * unit(change), atSec, 0.008);
    gain.gain.setTargetAtTime(0.00001, atSec + 0.03, 0.09);
    osc.start(atSec);
    osc.stop(atSec + 0.5);
    const voice: Voice = { family: "accent", startedAtSec: atSec, osc, gain };
    osc.onended = () => {
      const index = voices.indexOf(voice);
      if (index >= 0) voices.splice(index, 1);
    };
    voices.push(voice);
    enforceVoiceLimits("accent", atSec);
  };

  const applyMasterTarget = (nowSec: number): void => {
    if (!graph) return;
    const target = enabled && !muted ? volume : 0;
    exponentialRamp(graph.master.gain as Param, target, nowSec, 0.08);
  };

  const update = (frame: MotionFeaturesFrame): void => {
    if (disposed) return;
    // One clock per pass: node scheduling (osc.start, setTargetAtTime) needs context time,
    // and the frame clock is the fallback while the engine is still disabled.
    const nowSec = graph
      ? graph.context.currentTime
      : Number.isFinite(frame.timeSec)
        ? (frame.timeSec as number)
        : clock();
    const dtSec = lastClockSec === null ? 0 : Math.max(0, nowSec - lastClockSec);
    lastClockSec = nowSec;
    paused = frame.paused === true;

    const groups = Array.isArray(frame.groups) ? frame.groups : [];
    const activity = unit(frame.activity);
    smoothedActivity = ema(smoothedActivity, activity, dtSec, 0.8);

    // Per-group smoothing feeds both the detector and the mapping.
    const observations: GroupObservation[] = [];
    let speedMax = 0;
    let dispersionSum = 0;
    let changeMax = 0;
    let changeGroup = 0;
    for (const entry of groups) {
      const group = Math.trunc(Number.isFinite(entry.group) ? entry.group : 0);
      const speed = unit(entry.meanSpeed);
      const previous = smoothedSpeeds.get(group) ?? speed;
      const smoothed = ema(previous, speed, dtSec, 0.5);
      smoothedSpeeds.set(group, smoothed);
      observations.push({ group, meanSpeed: smoothed });
      speedMax = Math.max(speedMax, smoothed);
      dispersionSum += unit(entry.dispersion);
      if (unit(entry.change) > changeMax) {
        changeMax = unit(entry.change);
        changeGroup = group;
      }
    }
    for (const group of [...smoothedSpeeds.keys()]) {
      if (!observations.some((observation) => observation.group === group)) smoothedSpeeds.delete(group);
    }
    const dispersion = groups.length > 0 ? dispersionSum / groups.length : 0;
    smoothedChange = ema(smoothedChange, changeMax, dtSec, 0.2);

    const status = detector.observe(nowSec, observations);
    equilibrium = status.equilibrium;

    const mapping = mapMotionToSound({
      activity: smoothedActivity,
      speed: speedMax,
      dispersion,
      change: smoothedChange,
      equilibrium
    });

    if (!graph) {
      // Disabled or not yet started: telemetry still tracks equilibrium state.
      return;
    }

    // Pad follows activity; equilibrium crossfades the pad into the dominant calm voice.
    const padTarget = paused ? 0.00001 : mapping.padGain;
    exponentialRamp(graph.padGain.gain as Param, padTarget, nowSec, paused ? 0.5 : 0.35);
    exponentialRamp(graph.pulseFilter.frequency as Param, mapping.cutoffHz, nowSec, 0.2);

    if (paused) {
      nextPulseSec = null;
      return;
    }

    // Accents: quick-change transients, min-interval limited.
    if (pulseEnabled && mapping.accentGain > 0 && changeMax >= ACCENT_CHANGE_THRESHOLD && nowSec - lastAccentSec >= ACCENT_MIN_INTERVAL_SEC) {
      scheduleAccent(changeGroup, smoothedChange, nowSec);
      lastAccentSec = nowSec;
    }

    // Pulse grid: one shared beat grid; every group above the speed floor sounds on it,
    // capped by the voice budget. Rate and grid scale with the fastest group's speed.
    if (pulseEnabled && mapping.pulseRateHz > 0) {
      const bpm = BASE_BPM + MAX_BPM_ADD * unit(speedMax);
      const beatSec = 60 / bpm;
      if (nextPulseSec === null || nextPulseSec < nowSec - beatSec) nextPulseSec = nowSec + beatSec;
      let guard = 0;
      while (nextPulseSec !== null && nextPulseSec < nowSec + PULSE_LOOKAHEAD_SEC && guard < 16) {
        const movers = groups
          .filter((entry) => (smoothedSpeeds.get(Math.trunc(Number.isFinite(entry.group) ? entry.group : 0)) ?? 0) > PULSE_SPEED_FLOOR)
          .sort((a, b) => b.meanSpeed - a.meanSpeed);
        for (const entry of movers) {
          const group = Math.trunc(Number.isFinite(entry.group) ? entry.group : 0);
          const smoothed = smoothedSpeeds.get(group) ?? 0;
          if (smoothed <= PULSE_SPEED_FLOOR) continue;
          if (voices.filter((voice) => voice.family === "pulse").length >= PULSE_VOICE_LIMIT) break;
          schedulePulse(group, smoothed, nextPulseSec);
        }
        nextPulseSec += beatSec;
        guard++;
      }
    } else {
      nextPulseSec = null;
    }
  };

  const setEnabled = async (on: boolean): Promise<void> => {
    if (disposed) return;
    if (on) {
      if (!graph) graph = buildGraph();
      if (graph.context.state !== "running") {
        try {
          await graph.context.resume();
        } catch {
          // A denied/failed resume still leaves the graph usable on the next gesture.
        }
      }
      enabled = true;
      applyMasterTarget(graph.context.currentTime);
      return;
    }
    enabled = false;
    if (graph) {
      applyMasterTarget(graph.context.currentTime);
      nextPulseSec = null;
      try {
        await graph.context.suspend();
      } catch {
        // Suspension is best-effort.
      }
    }
  };

  const setMuted = (nextMuted: boolean): void => {
    muted = nextMuted === true;
    if (graph) applyMasterTarget(graph.context.currentTime);
  };

  const setVolume = (nextVolume: number): void => {
    volume = clamp(nextVolume, 0, 1);
    if (graph) applyMasterTarget(graph.context.currentTime);
  };

  const getState = (): MotionAudioState => ({
    enabled,
    muted,
    volume,
    equilibrium,
    paused,
    activeVoices: voices.length,
    voiceCap,
    contextState: graph ? graph.context.state : disposed ? "closed" : "idle"
  });

  const mediaStream = (): MediaStream | null => (graph ? graph.recordDestination.stream : null);

  const dispose = async (): Promise<void> => {
    if (disposed) return;
    disposed = true;
    const current = graph;
    graph = null;
    if (!current) return;
    for (const voice of voices.splice(0)) {
      try {
        voice.osc.stop();
      } catch {
        // Already stopped.
      }
      voice.osc.disconnect();
      voice.gain.disconnect();
    }
    for (const oscillator of current.padOscillators) {
      try {
        oscillator.stop();
      } catch {
        // Already stopped.
      }
      oscillator.disconnect();
    }
    for (const family of current.families.values()) {
      family.bus.disconnect();
      family.panner.disconnect();
    }
    current.padGain.disconnect();
    current.padFilter.disconnect();
    current.pulseFilter.disconnect();
    current.accentGain.disconnect();
    current.accentFilter.disconnect();
    current.master.disconnect();
    current.compressor.disconnect();
    current.recordDestination.disconnect();
    try {
      await current.context.close();
    } catch {
      // Close is best-effort.
    }
  };

  const engine: MotionAudioEngine = {
    update,
    setEnabled,
    setMuted,
    setVolume,
    getState,
    mediaStream,
    dispose,
    get outputNode(): AudioNode | null {
      return graph ? graph.master : null;
    }
  };
  return engine;
}

export type { MotionMapping } from "./motionAudioAnalysis";
