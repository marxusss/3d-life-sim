import { describe, expect, it } from "vitest";
import {
  createEquilibriumDetector,
  groupPan,
  groupPitchOffsetSemitones,
  mapMotionToSound,
  HEADROOM_BUDGET,
  PENTATONIC_OFFSETS,
  PULSE_SPEED_FLOOR,
  SOUND_BUS
} from "./motionAudioAnalysis";

describe("group identity", () => {
  it("gives every group a stable pentatonic pitch offset", () => {
    for (const group of [0, 1, 2, 3, 4, 5, 6, 7, 12, -3, 99]) {
      const offset = groupPitchOffsetSemitones(group);
      expect(groupPitchOffsetSemitones(group)).toBe(offset);
      expect(offset % 12).toBe(PENTATONIC_OFFSETS[Math.abs(group) % PENTATONIC_OFFSETS.length]);
      expect(offset).toBeGreaterThanOrEqual(0);
      // One register only: no octave extension, so the singing range stays bounded.
      expect(offset).toBeLessThanOrEqual(9);
    }
  });

  it("gives every group a stable pan inside the stereo field", () => {
    for (const group of [0, 1, 2, 3, 4, 5, 6, 7, 8, 17, -5]) {
      const pan = groupPan(group);
      expect(pan).toBeGreaterThanOrEqual(-0.71);
      expect(pan).toBeLessThanOrEqual(0.71);
      expect(groupPan(group)).toBe(pan);
    }
  });
});

describe("mapMotionToSound", () => {
  const base = { activity: 0.4, speed: 0.5, dispersion: 0.5, change: 0.2, equilibrium: false };

  it("is monotonic in speed for rate and brightness", () => {
    let previousRate = -1;
    let previousCutoff = -1;
    for (let i = 0; i <= 10; i++) {
      const mapping = mapMotionToSound({ ...base, speed: i / 10 });
      expect(mapping.pulseRateHz).toBeGreaterThanOrEqual(previousRate);
      expect(mapping.cutoffHz).toBeGreaterThanOrEqual(previousCutoff);
      previousRate = mapping.pulseRateHz;
      previousCutoff = mapping.cutoffHz;
    }
    expect(mapMotionToSound({ ...base, speed: 0 }).pulseRateHz).toBe(0);
    expect(mapMotionToSound({ ...base, speed: 0.05 }).pulseRateHz).toBe(0);
    // Density is capped: even at full speed the pulse line stays sparse (max 2 Hz).
    const top = mapMotionToSound({ ...base, speed: 1 });
    expect(top.pulseRateHz).toBeGreaterThan(1.5);
    expect(top.pulseRateHz).toBeLessThanOrEqual(2);
  });

  it("rises with activity and stays inside the unit range", () => {
    let previousGain = -1;
    for (let i = 0; i <= 10; i++) {
      const mapping = mapMotionToSound({ ...base, activity: i / 10 });
      expect(mapping.padGain).toBeGreaterThanOrEqual(previousGain);
      expect(mapping.padGain).toBeGreaterThanOrEqual(0);
      expect(mapping.padGain).toBeLessThanOrEqual(1);
      previousGain = mapping.padGain;
    }
    expect(mapMotionToSound({ ...base, activity: 0 }).padGain).toBeGreaterThan(0);
  });

  it("scales accents with the squared change magnitude", () => {
    expect(mapMotionToSound({ ...base, change: 0 }).accentGain).toBe(0);
    const half = mapMotionToSound({ ...base, change: 0.5 }).accentGain;
    const full = mapMotionToSound({ ...base, change: 1 }).accentGain;
    expect(half).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(half);
    expect(full).toBeLessThanOrEqual(1);
  });

  it("widens the stereo field with dispersion", () => {
    const tight = mapMotionToSound({ ...base, dispersion: 0 });
    const wide = mapMotionToSound({ ...base, dispersion: 1 });
    expect(wide.panSpread).toBeGreaterThan(tight.panSpread);
    expect(tight.panSpread).toBeGreaterThan(0);
    expect(wide.panSpread).toBeLessThanOrEqual(1);
  });

  it("crossfades into the calm harmony at equilibrium", () => {
    const fast = mapMotionToSound({ ...base, speed: 0.9, change: 0.8, equilibrium: false });
    const calm = mapMotionToSound({ ...base, speed: 0.9, change: 0.8, equilibrium: true });
    expect(calm.pulseRateHz).toBe(0);
    expect(calm.padGain).toBeGreaterThan(fast.padGain);
    expect(calm.padGain).toBeLessThanOrEqual(0.8);
    expect(calm.accentGain).toBeLessThan(fast.accentGain);
    expect(calm.cutoffHz).toBeLessThanOrEqual(1200);
    // The deliberate sustained texture is a distinct mapping output, not a pad gain bump.
    expect(calm.swellGain).toBe(1);
    expect(fast.swellGain).toBe(0);
  });

  it("keeps the tempo musical and bounded in speed", () => {
    let previousBpm = -1;
    for (let i = 0; i <= 10; i++) {
      const mapping = mapMotionToSound({ ...base, speed: i / 10 });
      expect(mapping.bpm).toBeGreaterThanOrEqual(previousBpm);
      expect(mapping.bpm).toBeGreaterThanOrEqual(76);
      expect(mapping.bpm).toBeLessThanOrEqual(106);
      previousBpm = mapping.bpm;
    }
  });

  it("keeps the worst-case bus sum inside the headroom budget", () => {
    const fast =
      3 * 0.58 * SOUND_BUS.padBus + // non-equilibrium pad peak
      3 * SOUND_BUS.notePeak * SOUND_BUS.pulseBus +
      2 * SOUND_BUS.accentPeak * SOUND_BUS.accentBus +
      SOUND_BUS.delaySend * (3 * SOUND_BUS.notePeak * SOUND_BUS.pulseBus + 2 * SOUND_BUS.accentPeak * SOUND_BUS.accentBus);
    const equilibrium =
      3 * 0.8 * SOUND_BUS.padBus + // equilibrium pad ceiling
      2 * SOUND_BUS.swellPeak * SOUND_BUS.swellBus;
    expect(fast).toBeLessThanOrEqual(HEADROOM_BUDGET);
    expect(equilibrium).toBeLessThanOrEqual(HEADROOM_BUDGET);
  });

  it("shares one speed floor with the engine and reports the real note rate", () => {
    expect(PULSE_SPEED_FLOOR).toBe(0.12);
    const atFloor = mapMotionToSound({ ...base, speed: PULSE_SPEED_FLOOR });
    const above = mapMotionToSound({ ...base, speed: PULSE_SPEED_FLOOR + 0.01 });
    expect(atFloor.pulseRateHz).toBe(0);
    expect(above.pulseRateHz).toBeGreaterThan(0);
    // pulseRateHz is the rate the engine actually schedules: one note per beat = bpm/60.
    expect(above.pulseRateHz).toBeCloseTo(above.bpm / 60, 10);
  });

  it("clamps non-finite inputs instead of producing NaN", () => {
    const mapping = mapMotionToSound({ activity: NaN, speed: Infinity, dispersion: -2, change: 5, equilibrium: false });
    for (const value of Object.values(mapping)) expect(Number.isFinite(value)).toBe(true);
  });
});

describe("equilibrium detector", () => {
  it("needs a full stable window, not one slow frame", () => {
    const detector = createEquilibriumDetector({ windowSec: 4, enterSpeed: 0.22 });
    const first = detector.observe(0, [{ group: 0, meanSpeed: 0.05 }]);
    expect(first.equilibrium).toBe(false);
    for (let t = 0.25; t <= 3.5; t += 0.25) {
      const status = detector.observe(t, [{ group: 0, meanSpeed: 0.05 }]);
      expect(status.equilibrium, `t=${t}`).toBe(false);
    }
    const settled = detector.observe(3.75, [{ group: 0, meanSpeed: 0.05 }]);
    expect(settled.equilibrium).toBe(true);
  });

  it("rejects slow-but-uneven motion via the stability tolerance", () => {
    const detector = createEquilibriumDetector({ windowSec: 2, enterSpeed: 0.3, stabilityTolerance: 0.1 });
    // Both groups below enterSpeed, but the spread 0.3 exceeds the tolerance.
    for (let t = 0; t <= 4; t += 0.25) {
      const status = detector.observe(t, [
        { group: 0, meanSpeed: 0.05 },
        { group: 1, meanSpeed: 0.35 }
      ]);
      expect(status.equilibrium).toBe(false);
    }
  });

  it("holds equilibrium through the hysteresis band and exits only past exitSpeed", () => {
    const detector = createEquilibriumDetector({
      windowSec: 2,
      enterSpeed: 0.2,
      exitSpeed: 0.6,
      exitHoldSec: 0.75,
      smoothingTauSec: 0.1
    });
    // Settle into equilibrium with a calm window.
    for (let t = 0; t <= 3; t += 0.1) detector.observe(t, [{ group: 0, meanSpeed: 0.05 }]);
    expect(detector.observe(3.1, [{ group: 0, meanSpeed: 0.05 }]).equilibrium).toBe(true);

    // Inside the band (0.2 .. 0.6): equilibrium holds.
    let held = true;
    for (let t = 3.2; t <= 5; t += 0.1) {
      held = detector.observe(t, [{ group: 0, meanSpeed: 0.4 }]).equilibrium;
    }
    expect(held).toBe(true);

    // Past exitSpeed but not yet held long enough: still equilibrium.
    for (let t = 5.1; t <= 5.8; t += 0.1) {
      expect(detector.observe(t, [{ group: 0, meanSpeed: 0.8 }]).equilibrium, `t=${t}`).toBe(true);
    }
    // Sustained past the exit threshold: pulses may resume.
    for (let t = 6.05; t <= 6.9; t += 0.1) {
      expect(detector.observe(t, [{ group: 0, meanSpeed: 0.8 }]).equilibrium, `t=${t}`).toBe(false);
    }
  });

  it("reports per-group smoothed speeds and prunes vanished groups", () => {
    const detector = createEquilibriumDetector({ windowSec: 1, smoothingTauSec: 0.05 });
    const status = detector.observe(0, [
      { group: 0, meanSpeed: 0.5 },
      { group: 1, meanSpeed: 0.1 }
    ]);
    expect(status.perGroupSpeed[0]).toBeCloseTo(0.5, 5);
    expect(status.perGroupSpeed[1]).toBeCloseTo(0.1, 5);
    for (let t = 0.25; t <= 3; t += 0.25) {
      detector.observe(t, [{ group: 1, meanSpeed: 0.1 }]);
    }
    const later = detector.observe(3.25, [{ group: 1, meanSpeed: 0.1 }]);
    expect(Object.keys(later.perGroupSpeed)).toEqual(["1"]);
  });

  it("reset returns to the not-equilibrium baseline", () => {
    const detector = createEquilibriumDetector({ windowSec: 1 });
    for (let t = 0; t <= 3; t += 0.1) detector.observe(t, [{ group: 0, meanSpeed: 0.02 }]);
    expect(detector.observe(3.1, [{ group: 0, meanSpeed: 0.02 }]).equilibrium).toBe(true);
    detector.reset();
    expect(detector.observe(3.2, [{ group: 0, meanSpeed: 0.02 }]).equilibrium).toBe(false);
  });
});
