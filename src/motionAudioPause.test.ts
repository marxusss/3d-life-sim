import { describe, expect, it, vi } from "vitest";
import { createMotionAudioEngine, type MotionFeaturesFrame } from "./motionAudio";
import { PULSE_BASE_HZ, ACCENT_BASE_HZ, SOUND_BUS } from "./motionAudioAnalysis";

type AutomationCall = { value: number; time: number; tau: number };
type StartEvent = { time: number | undefined; freq: number; type: string };

type MockParam = { value: number; setTargetAtTime: (value: number, time: number, tau: number) => void };

function mockParam(value: number, log: AutomationCall[]): MockParam {
  return {
    value,
    setTargetAtTime: (v: number, time: number, tau: number) => {
      log.push({ value: v, time, tau });
    }
  };
}

function harness() {
  let clockSec = 0;
  const automation: AutomationCall[] = [];
  const gains: { gain: MockParam; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  const filters: { type: string; frequency: MockParam; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  const panners: { pan: MockParam; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  const delays: { delayTime: MockParam; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  const oscillators: {
    type: string; frequency: MockParam; detune: MockParam;
    connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
    starts: StartEvent[];
  }[] = [];
  const context = {
    get state() { return state; },
    get currentTime() { return clockSec; },
    destination: {},
    createGain: vi.fn(() => {
      const gain = mockParam(1, automation);
      const node = { gain, connect: vi.fn(), disconnect: vi.fn() };
      gains.push(node);
      return node;
    }),
    createBiquadFilter: vi.fn(() => {
      const frequency = mockParam(350, automation);
      const node = { type: "lowpass" as BiquadFilterType, frequency, connect: vi.fn(), disconnect: vi.fn() };
      filters.push(node);
      return node;
    }),
    createStereoPanner: vi.fn(() => {
      const pan = mockParam(0, automation);
      const node = { pan, connect: vi.fn(), disconnect: vi.fn() };
      panners.push(node);
      return node;
    }),
    createDelay: vi.fn(() => {
      const delayTime = mockParam(0, automation);
      const node = { delayTime, connect: vi.fn(), disconnect: vi.fn() };
      delays.push(node);
      return node;
    }),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: mockParam(-24, automation), knee: mockParam(30, automation), ratio: mockParam(12, automation),
      attack: mockParam(0.003, automation), release: mockParam(0.25, automation),
      connect: vi.fn(), disconnect: vi.fn()
    })),
    createMediaStreamDestination: vi.fn(() => ({ stream: { id: "recording" }, connect: vi.fn(), disconnect: vi.fn() })),
    resume: vi.fn(async () => { state = "running"; }),
    suspend: vi.fn(async () => { state = "suspended"; }),
    close: vi.fn(async () => { state = "closed"; })
  };
  let state = "suspended"; // a fresh AudioContext waits for the user gesture
  const realCreateOscillator = () => {
    const frequency = mockParam(440, automation);
    const detune = mockParam(0, automation);
    const node = {
      type: "sine" as OscillatorType,
      frequency,
      detune,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn((time?: number) => { node.starts.push({ time, freq: frequency.value, type: node.type }); }),
      stop: vi.fn(),
      onended: null as (() => void) | null,
      starts: [] as StartEvent[]
    };
    oscillators.push(node);
    return node;
  };
  (context as Record<string, unknown>).createOscillator = vi.fn(realCreateOscillator);

  const advance = (seconds: number) => { clockSec += seconds; };
  return { context, automation, gains, filters, panners, delays, oscillators, advance, clock: () => clockSec };
}

function frame(activity: number, groups: { group: number; meanSpeed: number; dispersion?: number; change?: number }[], paused = false): MotionFeaturesFrame {
  return {
    activity,
    paused,
    groups: groups.map((entry) => ({
      group: entry.group,
      meanSpeed: entry.meanSpeed,
      dispersion: entry.dispersion ?? 0.5,
      change: entry.change ?? 0
    }))
  };
}

const scheduledPulses = (kit: ReturnType<typeof harness>) =>
  kit.oscillators
    .filter((osc) => osc.type === "triangle" && osc.starts.some((event) => event.time !== undefined))
    .flatMap((osc) => osc.starts.filter((event) => event.time !== undefined).map((event) => ({ time: event.time as number, freq: event.freq })))

// A pulse note is "pending" when its oscillator starts after the given time and nothing has
// cut it short yet: every stop() call so far is the natural tail scheduled at schedule time
// (start + NOTE_TAIL_SEC), which always lies after the start.
const pulseOscs = (kit: ReturnType<typeof harness>) =>
  kit.oscillators.filter((osc) => osc.type === "triangle" && osc.starts.some((event) => event.time !== undefined));

const stopTimes = (osc: { stop: { mock: { calls: unknown[][] } } }) =>
  osc.stop.mock.calls.map((call) => call[0] as number);

const pendingPulseOscs = (kit: ReturnType<typeof harness>, timeSec: number) =>
  pulseOscs(kit).filter((osc) => {
    const start = osc.starts[0].time as number;
    return start > timeSec && stopTimes(osc).every((stop) => stop > timeSec);
  });

// Steps the engine in small increments until the lookahead window actually holds a note,
// so the test never depends on exact beat-grid arithmetic.
const runUntilPending = (engine: ReturnType<typeof createMotionAudioEngine>, kit: ReturnType<typeof harness>): number => {
  for (let step = 0; step < 200; step++) {
    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.8 }]));
    if (pendingPulseOscs(kit, kit.clock()).length > 0) return kit.clock();
    kit.advance(0.05);
  }
  return -1;
};

describe("motion audio pause silencing", () => {
  it("cancels lookahead pulse voices at pause without truncating sounding notes", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);

    const pauseTime = runUntilPending(engine, kit);
    expect(pauseTime).toBeGreaterThan(0);
    const pending = pendingPulseOscs(kit, pauseTime);
    expect(pending.length).toBeGreaterThan(0);
    const voicesBefore = engine.getState().activeVoices;
    const stopsBefore = new Map(pulseOscs(kit).map((osc) => [osc, stopTimes(osc).length]));

    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.8 }], true));

    // Pending notes get exactly one extra stop at the pause edge, silencing them per spec
    // (stop before start) without waiting for their future start time.
    for (const osc of pending) {
      const stops = stopTimes(osc);
      expect(stops).toHaveLength((stopsBefore.get(osc) ?? 0) + 1);
      expect(stops[stops.length - 1]).toBeLessThanOrEqual(pauseTime);
    }
    // Notes already sounding (including stolen ones with a scheduled tail) keep their tails.
    for (const osc of pulseOscs(kit)) {
      if (pending.includes(osc)) continue;
      expect(stopTimes(osc)).toHaveLength(stopsBefore.get(osc) ?? 0);
    }
    expect(engine.getState().activeVoices).toBe(voicesBefore - pending.length);

    // Resume stays seamless: the beat grid re-anchors and new pulses schedule again.
    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.8 }]));
    const resumedTime = runUntilPending(engine, kit);
    expect(resumedTime).toBeGreaterThan(pauseTime);
    expect(pendingPulseOscs(kit, resumedTime).length).toBeGreaterThan(0);
    await engine.dispose();
  });

  it("cancels every future pulse at each pause across repeated pause/resume cycles", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);

    const firstPause = runUntilPending(engine, kit);
    expect(firstPause).toBeGreaterThan(0);
    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.8 }], true));
    expect(pendingPulseOscs(kit, firstPause)).toHaveLength(0);

    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.8 }]));
    const secondPause = runUntilPending(engine, kit);
    expect(secondPause).toBeGreaterThan(firstPause);
    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.8 }], true));
    expect(pendingPulseOscs(kit, secondPause)).toHaveLength(0);
    await engine.dispose();
  });
});
