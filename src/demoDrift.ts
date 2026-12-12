import { hasEnabledMidiMapping } from "./midiMapping";
import type { SliderModulationSettings } from "./audioModulation";

// Structural view of a live slider registry entry (matches App's SliderRegistryEntry without
// importing it, keeping this module free of the App graph so it stays unit-testable).
export type DriftRegistryEntry = {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
};

// Controls the demo never drives, matched by EXACT registry key so motion sliders whose names
// contain size words (flare-height-slider, pulse-depth-slider, lenia-width-slider) keep drifting.
// orbit-speed has its own dedicated drive block in the loop; the color family is frozen so the
// preset's audio-reactive palette stays put. To freeze a new control, add its exact registry key.
export const DEMO_DRIFT_DENYLIST = [
  "orbit-speed-slider",
  // Color-mode/palette keys: the demo kept flipping the chosen palette over to green/solid render
  // states. Freeze color so the preset's palette stays put; motion still drifts.
  "particle-color-mode-slider",
  "color-saturation-slider",
  "color-contrast-slider",
  "variation-color-amount-slider",
  "variation-color-curve-slider",
  "variation-color-min-slider",
  "variation-color-max-slider"
];

// Which MIDI-mapped sliders the idle/instant demo is allowed to drift this re-pick. The MIDI mapping
// is the opt-in: if the user mapped it, demo may drive it. Excludes anything without a live registry
// entry, anything on the exact-key denylist, and -- the instant-demo addition -- anything the
// viewer has already grabbed (`touched`), so manual control always wins over the auto-drift.
export function selectDemoDriftCandidates(
  modulations: SliderModulationSettings,
  registry: Record<string, DriftRegistryEntry>,
  touched: ReadonlySet<string>,
  denylist: readonly string[] = DEMO_DRIFT_DENYLIST
): string[] {
  return Object.keys(modulations).filter((key) => {
    const cfg = modulations[key];
    const entry = registry[key];
    if (!entry || !hasEnabledMidiMapping(cfg.midi)) return false;
    if (touched.has(key)) return false;
    return !denylist.includes(key);
  });
}
