import { describe, expect, it, vi } from "vitest";
import { createMotionAudioEngine, type MotionFeaturesFrame } from "./motionAudio";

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
  return { context, automation, gains, filters, panners, oscillators, advance, clock: () => clockSec };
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

describe("motion audio engine lifecycle", () => {
  it("builds the graph only on enable and exposes the recording stream", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });

    expect(engine.getState().contextState).toBe("idle");
    expect(engine.outputNode).toBeNull();
    expect(kit.context.createGain).not.toHaveBeenCalled();

    await engine.setEnabled(true);

    expect(kit.context.createGain).toHaveBeenCalled();
    expect(kit.context.resume).toHaveBeenCalled();
    // Three persistent pad oscillators start with the graph.
    expect(kit.oscillators.filter((osc) => osc.starts.length > 0 && osc.starts[0].time === undefined)).toHaveLength(3);
    expect(engine.outputNode).not.toBeNull();
    expect(engine.mediaStream()).not.toBeNull();
    const state = engine.getState();
    expect(state.enabled).toBe(true);
    expect(state.muted).toBe(false);
    expect(state.volume).toBe(0.7);
    expect(state.voiceCap).toBeGreaterThanOrEqual(2);
    expect(state.contextState).toBe("running");
  });

  it("tracks telemetry and equilibrium before enable without building audio", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    for (let i = 0; i <= 24; i++) {
      engine.update(frame(0.02, [{ group: 0, meanSpeed: 0.03 }]));
      kit.advance(0.25);
    }
    expect(engine.getState().equilibrium).toBe(true);
    expect(kit.context.createGain).not.toHaveBeenCalled();
    await engine.dispose();
  });

  it("mutes, restores and closes cleanly", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);
    const master = kit.gains[0];

    engine.setMuted(true);
    expect(engine.getState().muted).toBe(true);
    void master;
    // The mute rides a setTargetAtTime ramp toward silence.
    const mutedRamp = kit.automation[kit.automation.length - 1];
    expect(mutedRamp.value).toBeLessThan(0.001);

    engine.setMuted(false);
    engine.setVolume(0.3);
    expect(engine.getState().volume).toBe(0.3);
    const restored = kit.automation[kit.automation.length - 1];
    expect(restored.value).toBeCloseTo(0.3, 5);

    await engine.dispose();
    expect(kit.context.close).toHaveBeenCalled();
    expect(engine.getState().contextState).toBe("closed");
    const before = kit.oscillators.length;
    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.9 }]));
    expect(kit.oscillators).toHaveLength(before);
    await engine.dispose(); // idempotent
  });
});

describe("motion audio synthesis mappings", () => {
  it("schedules pentatonic pulses on a speed-scaled beat grid", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);

    const speed = 0.8;
    for (let i = 0; i <= 12; i++) {
      engine.update(frame(0.5, [{ group: 0, meanSpeed: speed }]));
      kit.advance(0.25);
    }

    // Pulse voices are the oscillators started at a scheduled time with the pulse shape.
    const pulses = kit.oscillators.filter((osc) => osc.starts.some((event) => event.time !== undefined));
    expect(pulses.length).toBeGreaterThan(3);
    const times = pulses.flatMap((osc) => osc.starts.map((event) => event.time as number)).sort((a, b) => a - b);
    const beatSec = 60 / (84 + 40 * speed);
    // Consecutive grid intervals are multiples of the beat, never arbitrary.
    for (let i = 1; i < times.length; i++) {
      const gap = times[i] - times[i - 1];
      const multiples = gap / beatSec;
      expect(Math.abs(multiples - Math.round(multiples))).toBeLessThan(1e-6);
      expect(multiples).toBeGreaterThanOrEqual(1 - 1e-9);
    }
    // Group 0 sits on pentatonic degree 0 over A3: 220 Hz lifted by the speed detune.
    const freqs = new Set(pulses.map((osc) => osc.starts[0].freq));
    expect(freqs.has(220 * (1 + 0.06 * speed))).toBe(true);
    for (const osc of pulses) expect(osc.type).toBe("triangle");
  });

  it("keeps the pulse voice budget with six fast groups", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);
    const groups = Array.from({ length: 6 }, (_, group) => ({ group, meanSpeed: 0.9 }));
    for (let i = 0; i <= 20; i++) {
      engine.update(frame(0.6, groups));
      kit.advance(0.25);
    }
    const state = engine.getState();
    expect(state.activeVoices).toBeLessThanOrEqual(state.voiceCap);
    expect(state.activeVoices).toBeLessThanOrEqual(6);
    // Every group keeps its own stable pitch: six distinct pulse frequencies.
    const freqs = new Set(kit.oscillators.flatMap((osc) => osc.starts.map((event) => event.freq)));
    expect(freqs.size).toBeGreaterThanOrEqual(6);
  });

  it("adds accents on quick changes with a minimum interval", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);
    const accents = () => kit.oscillators.filter((osc) => osc.type === "sine" && osc.starts.some((event) => event.time !== undefined && event.freq === 660));

    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.05, change: 0.9 }]));
    expect(accents()).toHaveLength(1);
    // Inside the min interval: suppressed.
    kit.advance(0.1);
    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.05, change: 0.9 }]));
    expect(accents()).toHaveLength(1);
    // Past the interval: a new accent.
    kit.advance(0.4);
    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.05, change: 0.9 }]));
    expect(accents()).toHaveLength(2);
  });

  it("pauses to silence and resumes without losing the grid", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);
    const padGain = kit.gains[1];

    for (let i = 0; i <= 8; i++) {
      engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.7 }]));
      kit.advance(0.25);
    }
    const pulsesBefore = kit.oscillators.filter((osc) => osc.starts.some((event) => event.time !== undefined)).length;

    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.7 }], true));
    expect(engine.getState().paused).toBe(true);
    void padGain;
    // The paused pad release is the only automation with the paused tau (0.5s).
    const padRelease = [...kit.automation].reverse().find((call) => call.tau === 0.5);
    expect(padRelease).toBeDefined();
    expect(padRelease!.value).toBeLessThan(0.001);

    for (let i = 0; i <= 8; i++) {
      engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.7 }], true));
      kit.advance(0.25);
    }
    const pulsesAfter = kit.oscillators.filter((osc) => osc.starts.some((event) => event.time !== undefined)).length;
    expect(pulsesAfter).toBe(pulsesBefore);

    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.7 }], false));
    expect(engine.getState().paused).toBe(false);
    kit.advance(0.25);
    engine.update(frame(0.5, [{ group: 0, meanSpeed: 0.7 }], false));
    const pulsesResumed = kit.oscillators.filter((osc) => osc.starts.some((event) => event.time !== undefined)).length;
    expect(pulsesResumed).toBeGreaterThanOrEqual(pulsesAfter);
  });

  it("crossfades into the calm harmony once equilibrium settles", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({
      createContext: () => kit.context as unknown as AudioContext,
      now: kit.clock
    }, {
      equilibrium: { windowSec: 2, enterSpeed: 0.2, exitSpeed: 0.6, exitHoldSec: 0.5, smoothingTauSec: 0.1 }
    });
    await engine.setEnabled(true);

    // Stable but moving: slow, even, sustained — the equilibrium fixture.
    for (let i = 0; i <= 40; i++) {
      engine.update(frame(0.4, [
        { group: 0, meanSpeed: 0.1 },
        { group: 1, meanSpeed: 0.12 }
      ]));
      kit.advance(0.25);
    }
    expect(engine.getState().equilibrium).toBe(true);
    const pulses = kit.oscillators.filter((osc) => osc.starts.some((event) => event.time !== undefined));
    expect(pulses).toHaveLength(0);
    // The pad carries the harmony: its last automation target is well above the floor.
    const padCalls = kit.automation.filter((call) => call.value > 0.05 && call.value <= 1 && call.tau === 0.35);
    expect(padCalls.length).toBeGreaterThan(0);

    // A fast burst resumes pulses once the exit threshold is held.
    for (let i = 0; i <= 24; i++) {
      engine.update(frame(0.7, [
        { group: 0, meanSpeed: 0.85 },
        { group: 1, meanSpeed: 0.8 }
      ]));
      kit.advance(0.25);
    }
    expect(engine.getState().equilibrium).toBe(false);
    const resumed = kit.oscillators.filter((osc) => osc.starts.some((event) => event.time !== undefined));
    expect(resumed.length).toBeGreaterThan(0);
  });

  it("is deterministic: identical clocks and frames produce identical note events", async () => {
    const run = async () => {
      const kit = harness();
      const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
      await engine.setEnabled(true);
      for (let i = 0; i <= 16; i++) {
        engine.update(frame(0.5, [
          { group: 0, meanSpeed: 0.7, change: i === 4 ? 0.8 : 0 },
          { group: 1, meanSpeed: 0.3 }
        ]));
        kit.advance(0.25);
      }
      return kit.oscillators.flatMap((osc) => osc.starts.map((event) => `${event.time}:${event.freq.toFixed(4)}:${event.type}`));
    };
    const first = await run();
    const second = await run();
    expect(first.length).toBeGreaterThan(4);
    expect(first).toEqual(second);
  });
});

describe("motion audio engine edge-case telemetry", () => {
  const finite = (value: number): boolean => Number.isFinite(value);

  const assertNoNaN = (kit: ReturnType<typeof harness>, engine: ReturnType<typeof createMotionAudioEngine>): void => {
    const state = engine.getState();
    for (const value of [state.volume, state.activeVoices, state.voiceCap]) {
      expect(finite(value), `state.${value}`).toBe(true);
    }
    for (const call of kit.automation) {
      expect(finite(call.value), `automation value ${call.value}`).toBe(true);
      expect(finite(call.time), `automation time ${call.time}`).toBe(true);
      expect(finite(call.tau), `automation tau ${call.tau}`).toBe(true);
    }
    for (const osc of kit.oscillators) {
      for (const event of osc.starts) {
        expect(finite(event.freq), `start freq ${event.freq}`).toBe(true);
        if (event.time !== undefined) expect(finite(event.time), `start time ${event.time}`).toBe(true);
      }
    }
  };

  const scheduledVoices = (kit: ReturnType<typeof harness>): number =>
    kit.oscillators.filter((osc) => osc.starts.some((event) => event.time !== undefined)).length;

  // The mock context never runs on real time, so voices are never reclaimed by onended.
  // Fire the handlers to simulate the notes finishing before checking the voice budget.
  const drainVoices = (kit: ReturnType<typeof harness>): void => {
    for (const osc of kit.oscillators) {
      if (osc.starts.some((event) => event.time !== undefined)) osc.onended?.();
    }
  };

  it("survives empty groups without voices, NaN or a false equilibrium", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);

    for (let i = 0; i <= 24; i++) {
      engine.update(frame(0.3, []));
      kit.advance(0.25);
    }

    const state = engine.getState();
    expect(state.paused).toBe(false);
    expect(state.equilibrium).toBe(false); // no observations at all: nothing has settled yet
    expect(state.activeVoices).toBe(0);
    expect(scheduledVoices(kit)).toBe(0); // only the persistent pad exists
    assertNoNaN(kit, engine);
  });

  it("treats silence after real motion as equilibrium once the window spans", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({
      createContext: () => kit.context as unknown as AudioContext,
      now: kit.clock
    }, { equilibrium: { windowSec: 2, enterSpeed: 0.2, exitSpeed: 0.6, exitHoldSec: 0.5, smoothingTauSec: 0.1 } });
    await engine.setEnabled(true);

    for (let i = 0; i <= 12; i++) {
      engine.update(frame(0.6, [{ group: 0, meanSpeed: 0.8 }]));
      kit.advance(0.25);
    }
    expect(engine.getState().equilibrium).toBe(false);

    // Groups vanish: the detector keeps the window and must reach equilibrium from calm air.
    for (let i = 0; i <= 12; i++) {
      engine.update(frame(0.1, []));
      kit.advance(0.25);
    }
    drainVoices(kit);
    expect(engine.getState().equilibrium).toBe(true);
    expect(engine.getState().activeVoices).toBe(0);
    assertNoNaN(kit, engine);
  });

  it("settles a single low-speed group into equilibrium without voices", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({
      createContext: () => kit.context as unknown as AudioContext,
      now: kit.clock
    }, { equilibrium: { windowSec: 2, enterSpeed: 0.2, exitSpeed: 0.6, exitHoldSec: 0.5, smoothingTauSec: 0.1 } });
    await engine.setEnabled(true);

    for (let i = 0; i <= 20; i++) {
      engine.update(frame(0.08, [{ group: 0, meanSpeed: 0.04 }]));
      kit.advance(0.25);
    }

    const state = engine.getState();
    expect(state.equilibrium).toBe(true);
    expect(state.activeVoices).toBe(0);
    expect(scheduledVoices(kit)).toBe(0);
    assertNoNaN(kit, engine);
  });

  it("drives bounded voices from a small fast group and leaves equilibrium", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({
      createContext: () => kit.context as unknown as AudioContext,
      now: kit.clock
    }, { equilibrium: { windowSec: 2, enterSpeed: 0.2, exitSpeed: 0.6, exitHoldSec: 0.5, smoothingTauSec: 0.1 } });
    await engine.setEnabled(true);

    for (let i = 0; i <= 16; i++) {
      engine.update(frame(0.7, [
        { group: 0, meanSpeed: 0.95 },
        { group: 1, meanSpeed: 0.9 }
      ]));
      kit.advance(0.25);
      expect(engine.getState().activeVoices).toBeLessThanOrEqual(6);
    }

    const state = engine.getState();
    expect(state.equilibrium).toBe(false);
    expect(state.activeVoices).toBeGreaterThan(0);
    expect(state.activeVoices).toBeLessThanOrEqual(state.voiceCap);
    // Both groups keep distinct, finite pentatonic pitches.
    const freqs = new Set(kit.oscillators.flatMap((osc) => osc.starts.map((event) => event.freq)));
    expect(freqs.size).toBeGreaterThanOrEqual(2);
    assertNoNaN(kit, engine);
  });

  it("holds paused and near-zero motion silent, calm and NaN-free", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({
      createContext: () => kit.context as unknown as AudioContext,
      now: kit.clock
    }, { equilibrium: { windowSec: 2, enterSpeed: 0.2, exitSpeed: 0.6, exitHoldSec: 0.5, smoothingTauSec: 0.1 } });
    await engine.setEnabled(true);

    // Paused: everything fades to silence-held and no pulses are scheduled.
    const before = scheduledVoices(kit);
    for (let i = 0; i <= 8; i++) {
      engine.update(frame(0.4, [{ group: 0, meanSpeed: 0.6 }], true));
      kit.advance(0.25);
    }
    expect(engine.getState().paused).toBe(true);
    expect(scheduledVoices(kit)).toBe(before);
    const pausedRelease = [...kit.automation].reverse().find((call) => call.tau === 0.5);
    expect(pausedRelease).toBeDefined();
    expect(pausedRelease!.value).toBeLessThan(0.001);

    // Near-zero motion after resume: settles into equilibrium with zero voices.
    for (let i = 0; i <= 20; i++) {
      engine.update(frame(0.002, [{ group: 0, meanSpeed: 0.001 }], false));
      kit.advance(0.25);
      expect(engine.getState().activeVoices).toBeLessThanOrEqual(6);
    }
    // The resume transient crosses the pulse floor once before decaying below it; after the
    // notes finish, near-zero motion must leave the voice budget empty.
    drainVoices(kit);
    const state = engine.getState();
    expect(state.paused).toBe(false);
    expect(state.equilibrium).toBe(true);
    expect(state.activeVoices).toBe(0);
    assertNoNaN(kit, engine);
  });

  it("keeps the voice budget bounded over a long fast run with accents", async () => {
    const kit = harness();
    const engine = createMotionAudioEngine({ createContext: () => kit.context as unknown as AudioContext, now: kit.clock });
    await engine.setEnabled(true);

    for (let i = 0; i <= 120; i++) {
      engine.update(frame(0.8, [
        { group: 0, meanSpeed: 0.9, change: i % 5 === 0 ? 0.9 : 0 },
        { group: 1, meanSpeed: 0.85, change: i % 7 === 0 ? 0.8 : 0 },
        { group: 2, meanSpeed: 0.8 },
        { group: 3, meanSpeed: 0.75 }
      ]));
      kit.advance(0.25);
      expect(engine.getState().activeVoices).toBeLessThanOrEqual(6);
      assertNoNaN(kit, engine);
    }

    const state = engine.getState();
    expect(state.activeVoices).toBeLessThanOrEqual(state.voiceCap);
    // 120 updates x up to 4 pulse families: the scheduler produced voices but never leaked past the caps.
    expect(scheduledVoices(kit)).toBeGreaterThan(20);
  });
});
