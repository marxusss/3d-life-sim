export const maxPresetNameLength = 80;

export function filenameSlug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "lifesim-settings";
}

export function sanitizePresetName(value: unknown, fallback: string): string {
  const clean = (candidate: unknown) => typeof candidate === "string"
    ? candidate
      .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
    : "";
  const normalized = clean(value) || clean(fallback) || "Preset";
  return Array.from(normalized).slice(0, maxPresetNameLength).join("");
}
