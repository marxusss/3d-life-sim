import { describe, expect, it } from "vitest";
import { selectDemoDriftCandidates, DEMO_DRIFT_DENYLIST, type DriftRegistryEntry } from "./demoDrift";
import { defaultSliderModulation, type SliderModulationConfig, type SliderModulationSettings } from "./audioModulation";

// A MIDI-mapped config: hasEnabledMidiMapping requires enabled === true and a non-null control.
function mapped(min = 0, max = 1): SliderModulationConfig {
  const cfg = defaultSliderModulation(min, max);
  cfg.midi = {
    enabled: true,
    min,
    max,
    control: { inputId: "in", inputName: "pad", messageType: "cc", channel: 1, controller: 7 }
  };
  return cfg;
}

function entry(value = 0.5): DriftRegistryEntry {
  return { value, min: 0, max: 1, step: 0.01, onChange: () => {} };
}

function registryFor(keys: string[]): Record<string, DriftRegistryEntry> {
  return Object.fromEntries(keys.map((k) => [k, entry()]));
}

describe("selectDemoDriftCandidates", () => {
  it("returns every MIDI-mapped, non-denylisted slider when nothing is touched", () => {
    const modulations: SliderModulationSettings = {
      "trail-amount-slider": mapped(),
      "sensor-gain-slider": mapped(),
      "drag-slider": mapped()
    };
    const registry = registryFor(Object.keys(modulations));
    const result = selectDemoDriftCandidates(modulations, registry, new Set());
    expect(result.sort()).toEqual(["drag-slider", "sensor-gain-slider", "trail-amount-slider"]);
  });

  // Semantic delta: the ONLY change is touching one slider. That exact key must disappear and the
  // rest must remain. If this passed when `touched` were ignored, the feature would be a no-op.
  it("excludes exactly the touched slider, leaving the others to keep drifting", () => {
    const modulations: SliderModulationSettings = {
      "trail-amount-slider": mapped(),
      "sensor-gain-slider": mapped(),
      "drag-slider": mapped()
    };
    const registry = registryFor(Object.keys(modulations));

    const untouched = selectDemoDriftCandidates(modulations, registry, new Set());
    const touched = selectDemoDriftCandidates(modulations, registry, new Set(["sensor-gain-slider"]));

    expect(untouched).toContain("sensor-gain-slider");
    expect(touched).not.toContain("sensor-gain-slider");
    expect(touched.sort()).toEqual(["drag-slider", "trail-amount-slider"]);
    // The touch removed one and only one candidate.
    expect(touched.length).toBe(untouched.length - 1);
  });

  // Regression for the old substring denylist: word tokens ("width"/"height"/"depth") froze these
  // REAL modulation keys -- all motion sliders that never reallocate buffers -- so the demo left
  // them static. They must be candidates again.
  it("drifts the real motion sliders whose names contain size words", () => {
    const modulations: SliderModulationSettings = {
      "flare-height-slider": mapped(),
      "pulse-depth-slider": mapped(),
      "lenia-width-slider": mapped()
    };
    const registry = registryFor(Object.keys(modulations));
    const result = selectDemoDriftCandidates(modulations, registry, new Set());
    expect(result.sort()).toEqual(["flare-height-slider", "lenia-width-slider", "pulse-depth-slider"]);
  });

  it("never drifts the orbit-speed slider, which has its own dedicated drive block", () => {
    const modulations: SliderModulationSettings = {
      "orbit-speed-slider": mapped(),
      "trail-amount-slider": mapped()
    };
    const registry = registryFor(Object.keys(modulations));
    const result = selectDemoDriftCandidates(modulations, registry, new Set());
    expect(result).toEqual(["trail-amount-slider"]);
  });

  // The denylist matches EXACT registry keys, not substrings: a motion key that merely contains a
  // frozen key's words must not be blocked, and the frozen set must name real registry keys only.
  it("matches denylist entries by exact key, not substring", () => {
    const modulations: SliderModulationSettings = {
      "orbit-speed-slider": mapped(),
      "orbit-speed-slider-2": mapped(),
      "particle-color-mode-slider": mapped(),
      "color-saturation-slider-extra": mapped(),
      "trail-amount-slider": mapped()
    };
    const registry = registryFor(Object.keys(modulations));
    const result = selectDemoDriftCandidates(modulations, registry, new Set());
    expect(result.sort()).toEqual(["color-saturation-slider-extra", "orbit-speed-slider-2", "trail-amount-slider"]);
  });

  // The instant demo kept flipping the deliberately-chosen palette over to green/solid render
  // states. The frozen color-family keys (all real registry keys) keep the preset's color choice
  // put; motion sliders still drift. Semantic delta: removing a color key from the denylist would
  // let it back into the candidate set.
  it("never drifts the frozen color-family keys, so the chosen palette sticks", () => {
    const modulations: SliderModulationSettings = {
      "particle-color-mode-slider": mapped(),
      "color-saturation-slider": mapped(),
      "variation-color-amount-slider": mapped(),
      "trail-amount-slider": mapped()
    };
    const registry = registryFor(Object.keys(modulations));
    const result = selectDemoDriftCandidates(modulations, registry, new Set());
    expect(result).toEqual(["trail-amount-slider"]);
    expect(DEMO_DRIFT_DENYLIST).toContain("particle-color-mode-slider");
    expect(DEMO_DRIFT_DENYLIST).toContain("color-saturation-slider");
  });

  it("skips MIDI-mapped sliders that have no live registry entry", () => {
    const modulations: SliderModulationSettings = {
      "trail-amount-slider": mapped(),
      "unmounted-slider": mapped()
    };
    // Only the first is mounted in the registry.
    const registry = registryFor(["trail-amount-slider"]);
    const result = selectDemoDriftCandidates(modulations, registry, new Set());
    expect(result).toEqual(["trail-amount-slider"]);
  });

  it("skips sliders whose MIDI mapping is disabled", () => {
    const off = defaultSliderModulation(0, 1); // default midi.enabled === false
    const modulations: SliderModulationSettings = {
      "trail-amount-slider": mapped(),
      "muted-slider": off
    };
    const registry = registryFor(Object.keys(modulations));
    const result = selectDemoDriftCandidates(modulations, registry, new Set());
    expect(result).toEqual(["trail-amount-slider"]);
  });
});
