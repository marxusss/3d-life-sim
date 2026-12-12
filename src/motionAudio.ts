// Motion-audio engine: turns low-rate particle/group motion telemetry into a calm Web Audio
// soundscape. This module owns the synth lifecycle and voice budget; the pure mappings and
// equilibrium hysteresis live in motionAudioAnalysis.ts. The host (App/UI lane) supplies
// telemetry via update() and flips enabled/mute/volume from a user gesture.
//
// Sound design (round-2 revision, after the first pass read as dense and harsh):
// - one pentatonic note per beat with a deterministic group rotation — fast groups read as
//   a brisk pulse line, never an oscillator storm;
// - a consonant pad (root/fifth/octave, slow breathing LFO) carries activity;
// - a swelling fifth/octave layer takes over at equilibrium (deliberate sustained texture);
// - accents are low-register mallets on strong transients only (min interval 0.4 s);
// - a beat-locked feedback delay adds space instead of dry stacking;
// - every bus is scaled by SOUND_BUS so the pre-compressor sum never exceeds the headroom
//   budget, and all parameter moves ride setTargetAtTime ramps (no clicks/zippers).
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
  SOUND_BUS,
  PULSE_BASE_HZ,
  ACCENT_BASE_HZ,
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
const PULSE_VOICE_LIMIT = 3;
const ACCENT_VOICE_LIMIT = 2;
const PULSE_LOOKAHEAD_SEC = 0.5;
const NOTE_TAIL_SEC = 1.2;
const ACCENT_MIN_INTERVAL_SEC = 0.4;
const ACCENT_CHANGE_THRESHOLD = 0.45;
const PULSE_SPEED_FLOOR = 0.12;
const DELAY_TONE_HZ = 1800;
const SWELL_IN_TAU_SEC = 1.6;
const SWELL_OUT_TAU_SEC = 2.2;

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
  padBus: GainNode;
  padOscillators: OscillatorNode[];
  lfo: OscillatorNode;
  lfoDepth: GainNode;
  pulseFilter: BiquadFilterNode;
  pulseBus: GainNode;
  delaySend: GainNode;
  delay: DelayNode;
  delayTone: BiquadFilterNode;
  delayFeedback: GainNode;
  accentFilter: BiquadFilterNode;
  accentBus: GainNode;
  swellGain: GainNode;
  swellFilter: BiquadFilterNode;
  swellBus: GainNode;
  swellOscillators: OscillatorNode[];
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
  let pulseRotation = 0;
  let lastAccentSec = Number.NEGATIVE_INFINITY;
  let lastDelaySec = 0.4;
  let lastPanSpread = -1;

  const ensureFamily = (group: number): GroupFamily | null => {
    if (!graph) return null;
    const existing = graph.families.get(group);
    if (existing) return existing;
    const panner = graph.context.createStereoPanner();
    panner.pan.value = groupPan(group) * (0.35 + 0.65 * Math.max(0, lastPanSpread));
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
    master.gain.value = 0;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 20;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.3;
    master.connect(compressor);
    compressor.connect(context.destination);
    const recordDestination = context.createMediaStreamDestination();
    master.connect(recordDestination);

    // Pad: root + fifth + slightly wide octave, slow breathing LFO, activity-driven gain.
    const padBus = context.createGain();
    padBus.gain.value = SOUND_BUS.padBus;
    padBus.connect(master);
    const padFilter = context.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = 900;
    padFilter.connect(padBus);
    const padGain = context.createGain();
    padGain.gain.value = 0.00001;
    padGain.connect(padFilter);
    const padOscillators: OscillatorNode[] = [];
    const padShape: Array<[number, OscillatorType, number]> = [
      [PULSE_BASE_HZ / 2, "sine", -4],
      [(PULSE_BASE_HZ / 2) * 1.5, "sine", 3],
      [PULSE_BASE_HZ * 1.005, "triangle", 0]
    ];
    for (const [hz, type, detune] of padShape) {
      const osc = context.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      osc.detune.value = detune;
      osc.connect(padGain);
      osc.start();
      padOscillators.push(osc);
    }
    const lfo = context.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.07;
    const lfoDepth = context.createGain();
    lfoDepth.gain.value = 0.04;
    lfo.connect(lfoDepth);
    lfoDepth.connect(padGain.gain);
    lfo.start();

    // Pulse line: lowpassed, sent into a beat-locked feedback delay for space.
    const pulseBus = context.createGain();
    pulseBus.gain.value = SOUND_BUS.pulseBus;
    pulseBus.connect(master);
    const pulseFilter = context.createBiquadFilter();
    pulseFilter.type = "lowpass";
    pulseFilter.frequency.value = 800;
    pulseFilter.connect(pulseBus);

    const delaySend = context.createGain();
    delaySend.gain.value = SOUND_BUS.delaySend;
    pulseFilter.connect(delaySend);
    const delay = context.createDelay(2);
    delay.delayTime.value = lastDelaySec;
    const delayTone = context.createBiquadFilter();
    delayTone.type = "lowpass";
    delayTone.frequency.value = DELAY_TONE_HZ;
    const delayFeedback = context.createGain();
    delayFeedback.gain.value = 0.32;
    delaySend.connect(delay);
    delay.connect(delayTone);
    delayTone.connect(delayFeedback);
    delayFeedback.connect(delay);
    delayTone.connect(master);

    // Accents: low-register mallets, also fed to the delay.
    const accentBus = context.createGain();
    accentBus.gain.value = SOUND_BUS.accentBus;
    accentBus.connect(master);
    const accentFilter = context.createBiquadFilter();
    accentFilter.type = "lowpass";
    accentFilter.frequency.value = 1500;
    accentFilter.connect(accentBus);
    accentFilter.connect(delaySend);

    // Equilibrium swell: a soft fifth/octave sustained layer, faded in over ~1.6 s.
    const swellBus = context.createGain();
    swellBus.gain.value = SOUND_BUS.swellBus;
    swellBus.connect(master);
    const swellFilter = context.createBiquadFilter();
    swellFilter.type = "lowpass";
    swellFilter.frequency.value = 1200;
    swellFilter.connect(swellBus);
    const swellGain = context.createGain();
    swellGain.gain.value = 0.00001;
    swellGain.connect(swellFilter);
    const swellOscillators: OscillatorNode[] = [];
    for (const hz of [PULSE_BASE_HZ, PULSE_BASE_HZ * 1.5]) {
      const osc = context.createOscillator();
      osc.type = "sine";
      osc.frequency.value = hz;
      osc.connect(swellGain);
      osc.start();
      swellOscillators.push(osc);
    }

    return {
      context, master, compressor, recordDestination,
      padGain, padFilter, padBus, padOscillators, lfo, lfoDepth,
      pulseFilter, pulseBus, delaySend, delay, delayTone, delayFeedback,
      accentFilter, accentBus,
      swellGain, swellFilter, swellBus, swellOscillators,
      families: new Map()
    };
  };

  const retireVoice = (voice: Voice, nowSec: number): void => {
    exponentialRamp(voice.gain.gain as Param, 0.00001, nowSec, 0.05);
    try {
      voice.osc.stop(nowSec + 0.2);
    } catch {
      // Already stopped (mock or double retire); cleanup below still runs.
    }
  };

  // Pulse notes are scheduled up to PULSE_LOOKAHEAD_SEC ahead of the beat grid. While paused,
  // not-yet-started oscillators would still fire with their full envelope and ring out after
  // the pause. Cancel those voices (stop before start = silence per spec); notes already
  // sounding keep their own decaying envelope, so nothing is truncated mid-note.
  const cancelPendingPulses = (nowSec: number): void => {
    for (let i = voices.length - 1; i >= 0; i--) {
      const voice = voices[i];
      if (voice.family !== "pulse" || voice.startedAtSec <= nowSec) continue;
      voices.splice(i, 1);
      exponentialRamp(voice.gain.gain as Param, 0.00001, nowSec, 0.02);
      try {
        voice.osc.stop(nowSec);
      } catch {
        // Already stopped (mock or repeated pause); the voice is removed above either way.
      }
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
    osc.frequency.value = PULSE_BASE_HZ * Math.pow(2, pitchOffset / 12) * (1 + 0.04 * unit(speed));
    const gain = graph.context.createGain();
    gain.gain.value = 0.00001;
    osc.connect(gain);
    gain.connect(family.bus);
    // Soft 20 ms attack, long gentle tail: notes blend into the delay instead of stacking dry.
    gain.gain.setTargetAtTime(SOUND_BUS.notePeak, atSec, 0.02);
    gain.gain.setTargetAtTime(0.00001, atSec + 0.05, 0.18);
    osc.start(atSec);
    osc.stop(atSec + NOTE_TAIL_SEC);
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
    osc.frequency.value = ACCENT_BASE_HZ * Math.pow(2, groupPitchOffsetSemitones(group) / 12);
    const gain = graph.context.createGain();
    gain.gain.value = 0.00001;
    osc.connect(gain);
    gain.connect(graph.accentFilter);
    const peak = Math.min(SOUND_BUS.accentPeak, SOUND_BUS.accentPeak * unit(change));
    gain.gain.setTargetAtTime(Math.max(0.00001, peak), atSec, 0.015);
    gain.gain.setTargetAtTime(0.00001, atSec + 0.04, 0.1);
    osc.start(atSec);
    osc.stop(atSec + 0.8);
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
    exponentialRamp(graph.pulseFilter.frequency as Param, mapping.cutoffHz, nowSec, 0.25);

    // Equilibrium swell layer: the deliberate sustained texture, hysteresis comes from the detector.
    const swellTarget = paused ? 0.00001 : mapping.swellGain > 0 ? SOUND_BUS.swellPeak : 0.00001;
    exponentialRamp(graph.swellGain.gain as Param, swellTarget, nowSec, swellTarget > 0.0001 ? SWELL_IN_TAU_SEC : SWELL_OUT_TAU_SEC);

    // Beat-locked delay: dotted-beat time, ramped when the tempo moves.
    const beatSec = 60 / mapping.bpm;
    const delaySec = clamp(beatSec * 0.66, 0.12, 1.2);
    if (Math.abs(delaySec - lastDelaySec) > 0.02) {
      graph.delay.delayTime.setTargetAtTime(delaySec, nowSec, 0.15);
      lastDelaySec = delaySec;
    }

    // Dispersion steers the stereo field; only re-ramp when it actually moves.
    const spread = mapping.panSpread;
    if (Math.abs(spread - lastPanSpread) > 0.05) {
      lastPanSpread = spread;
      for (const [group, family] of graph.families) {
        family.panner.pan.setTargetAtTime(groupPan(group) * (0.35 + 0.65 * spread), nowSec, 0.3);
      }
    }

    if (paused) {
      cancelPendingPulses(nowSec);
      nextPulseSec = null;
      return;
    }

    // Accents: strong quick-change transients only, min-interval limited.
    if (pulseEnabled && mapping.accentGain > 0 && changeMax >= ACCENT_CHANGE_THRESHOLD && nowSec - lastAccentSec >= ACCENT_MIN_INTERVAL_SEC) {
      scheduleAccent(changeGroup, smoothedChange, nowSec);
      lastAccentSec = nowSec;
    }

    // Pulse line: ONE note per beat, rotating deterministically through the groups above the
    // speed floor. Fast motion reads as a brisk, sparse pulse — never an oscillator storm.
    if (pulseEnabled && mapping.pulseRateHz > 0) {
      if (nextPulseSec === null || nextPulseSec < nowSec - beatSec) nextPulseSec = nowSec + beatSec;
      let guard = 0;
      while (nextPulseSec !== null && nextPulseSec < nowSec + PULSE_LOOKAHEAD_SEC && guard < 8) {
        const atSec = Math.max(nextPulseSec, nowSec + 0.015);
        const movers = groups
          .map((entry) => ({ group: Math.trunc(Number.isFinite(entry.group) ? entry.group : 0), speed: smoothedSpeeds.get(Math.trunc(Number.isFinite(entry.group) ? entry.group : 0)) ?? 0 }))
          .filter((entry) => entry.speed > PULSE_SPEED_FLOOR)
          .sort((a, b) => b.speed - a.speed);
        if (movers.length > 0) {
          // Always schedule; enforceVoiceLimits steals the oldest pulse past the cap, so the
          // budget holds even when a context never reclaims voices via onended.
          const picked = movers[pulseRotation % movers.length];
          pulseRotation = (pulseRotation + 1) % Math.max(1, movers.length);
          schedulePulse(picked.group, picked.speed, atSec);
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
    const persistent: Array<OscillatorNode | AudioNode> = [
      ...current.padOscillators,
      ...current.swellOscillators,
      current.lfo,
      current.lfoDepth,
      current.padGain,
      current.padFilter,
      current.padBus,
      current.pulseFilter,
      current.pulseBus,
      current.delaySend,
      current.delay,
      current.delayTone,
      current.delayFeedback,
      current.accentFilter,
      current.accentBus,
      current.swellGain,
      current.swellFilter,
      current.swellBus,
      current.master,
      current.compressor,
      current.recordDestination
    ];
    for (const node of persistent) {
      if ("stop" in node) {
        try {
          (node as OscillatorNode).stop();
        } catch {
          // Already stopped or not an oscillator.
        }
      }
      node.disconnect();
    }
    for (const family of current.families.values()) {
      family.bus.disconnect();
      family.panner.disconnect();
    }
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
