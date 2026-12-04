// Pure helpers behind the panel's randomize actions. Keeping the sampling and storage logic here
// lets the UI stay declarative and lets the values be checked without rendering the App.

export type RandomSource = () => number;
export type RandomizeInclusion = Record<string, boolean>;

export const randomizeInclusionStorageKey = "3d-life-sim.randomize.inclusion.v1";

function stepDecimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 6;
  const text = String(step);
  const decimalIndex = text.indexOf(".");
  if (decimalIndex === -1) return 0;
  // toFixed accepts at most 100 digits, and steps in this app are far shorter than that.
  return Math.min(10, text.length - decimalIndex - 1);
}

function snapToStep(value: number, min: number, step: number, max: number): number {
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0;
  if (safeStep === 0) return Math.min(max, Math.max(min, value));
  const snapped = min + Math.round((value - min) / safeStep) * safeStep;
  const clamped = Math.min(max, Math.max(min, snapped));
  return Number(clamped.toFixed(stepDecimals(safeStep)));
}

// Uniform sample inside a declared control range, snapped to its step. The caller supplies the
// random source so tests can make the result deterministic.
export function randomNumericValue(min: number, max: number, step: number, rng: RandomSource = Math.random): number {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) return min;
  const sample = min + rng() * (max - min);
  return snapToStep(sample, min, step, max);
}

// Curved sliders expose more travel near their low end. Sampling the slider position (then applying
// the same curve) spreads random values the way the instrument is actually laid out.
export function randomCurvedValue(
  min: number,
  max: number,
  curve: number,
  step: number,
  rng: RandomSource = Math.random
): number {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) return min;
  const shape = Number.isFinite(curve) && curve > 0 ? curve : 1;
  const position = rng();
  const value = min + (max - min) * (shape === 1 ? position : Math.pow(position, shape));
  return snapToStep(value, min, step, max);
}

// Random valid option, preferring a different one so a click always visibly changes the value.
export function pickRandomOption<T>(options: readonly T[], current: T, rng: RandomSource = Math.random): T {
  if (options.length === 0) return current;
  const candidates = options.length > 1 ? options.filter((option) => option !== current) : options;
  const index = Math.min(candidates.length - 1, Math.floor(rng() * candidates.length));
  return candidates[index];
}

function colorChannel(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0");
}

export function randomHexColor(rng: RandomSource = Math.random): string {
  const hue = rng() * 360;
  const saturation = 0.55 + rng() * 0.4;
  const lightness = 0.4 + rng() * 0.3;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const segment = hue / 60;
  const secondary = chroma * (1 - Math.abs((segment % 2) - 1));
  let red = 0;
  let green = 0;
  let blue = 0;
  if (segment < 1) [red, green, blue] = [chroma, secondary, 0];
  else if (segment < 2) [red, green, blue] = [secondary, chroma, 0];
  else if (segment < 3) [red, green, blue] = [0, chroma, secondary];
  else if (segment < 4) [red, green, blue] = [0, secondary, chroma];
  else if (segment < 5) [red, green, blue] = [secondary, 0, chroma];
  else [red, green, blue] = [chroma, 0, secondary];
  const match = lightness - chroma / 2;
  return `#${colorChannel((red + match) * 255)}${colorChannel((green + match) * 255)}${colorChannel((blue + match) * 255)}`;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function loadRandomizeInclusion(storage: StorageLike | null | undefined): RandomizeInclusion {
  if (!storage) return {};
  try {
    const raw = storage.getItem(randomizeInclusionStorageKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const result: RandomizeInclusion = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (value === false && key.length > 0) result[key] = false;
    }
    return result;
  } catch {
    return {};
  }
}

export function saveRandomizeInclusion(storage: StorageLike | null | undefined, inclusion: RandomizeInclusion): void {
  if (!storage) return;
  try {
    const exact: RandomizeInclusion = {};
    for (const [key, value] of Object.entries(inclusion)) {
      if (value === false) exact[key] = false;
    }
    storage.setItem(randomizeInclusionStorageKey, JSON.stringify(exact));
  } catch {
    // Storage can be disabled or full; the panel keeps working without persistence.
  }
}
