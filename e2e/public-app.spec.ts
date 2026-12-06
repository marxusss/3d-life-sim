import { expect, test } from "@playwright/test";
import { CONTROL_HINTS } from "../src/controlHints";

const presetNames = ["Default", "Electric Current", "Ice Flower", "Viridian Aurora"];
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test.beforeEach(async ({ page }) => {
  await page.goto("/?particles=16384");
  await expect(page.getByTestId("preset-select")).toBeVisible();
});

test("boots the curated public cockpit with collapsed controls", async ({ page }) => {
  const preset = page.getByTestId("preset-select");
  await expect(preset.locator("option")).toHaveText(presetNames);
  await expect(preset).toHaveValue("file-default-json");
  await expect(page.locator("#control-panel details[open]")).toHaveCount(0);

  await page.locator("#control-panel summary", { hasText: "Settings" }).click();
  await expect(page.getByTestId("play-toggle")).toHaveText("Pause");
  await expect(page.getByTestId("save-settings")).toHaveCount(0);
  await expect(page.getByTestId("import-settings")).toHaveCount(0);
  await expect(page.getByTestId("json-preset-input")).toHaveCount(0);
  await expect(page.getByTestId("auto-save-status")).toHaveText("Saved automatically in this browser");

  await page.getByTestId("play-toggle").click();
  await expect(page.getByTestId("play-toggle")).toHaveText("Play");

  await page.keyboard.press("m");
  await expect(page.locator("main.app-shell")).toHaveClass(/panel-collapsed/);
  await page.keyboard.press("m");
  await expect(page.locator("main.app-shell")).not.toHaveClass(/panel-collapsed/);
});

test("keeps camera lock disabled and restores settings from this browser", async ({ page }) => {
  const preset = page.getByTestId("preset-select");
  await page.locator("#control-panel summary", { hasText: "Camera" }).click();
  const viewLock = page.getByTestId("view-lock-checkbox");
  await expect(viewLock).not.toBeChecked();

  for (const name of presetNames) {
    await preset.selectOption({ label: name });
    await expect(viewLock).not.toBeChecked();
  }

  // Pick a distinctive state, then open a fresh tab. sessionStorage (the HMR snapshot) is
  // per-tab, so only the persistent autosave can restore these values in the new tab.
  await preset.selectOption({ label: "Ice Flower" });
  await page.locator("#control-panel summary", { hasText: "Particles" }).click();
  await page.getByTestId("particle-input").fill("32768");
  await page.getByTestId("particle-input").press("Enter");
  const glow = page.getByTestId("particle-glow-core-slider-value");
  await glow.fill("0.5");
  await glow.press("Enter");
  await expect.poll(() => page.evaluate(() => {
    const raw = localStorage.getItem("3d-life-sim.autosave.v1");
    if (!raw) return null;
    const settings = (JSON.parse(raw) as {
      settings: { controls: { particleGlowCore: number }; liveConfig: { particleCount: number } };
    }).settings;
    return { glow: settings.controls.particleGlowCore, particles: settings.liveConfig.particleCount };
  })).toEqual({ glow: 0.5, particles: 32768 });

  const context = page.context();
  await page.close();
  const restored = await context.newPage();
  await restored.goto("/");
  await expect(restored.getByTestId("preset-select")).toHaveValue("file-ice-flower-json");
  await restored.locator("#control-panel summary", { hasText: "Particles" }).click();
  await expect(restored.getByTestId("particle-input")).toHaveValue("32768");
  await expect(restored.getByTestId("particle-glow-core-slider-value")).toHaveValue("0.5");
  await restored.locator("#control-panel summary", { hasText: "Camera" }).click();
  await expect(restored.getByTestId("view-lock-checkbox")).not.toBeChecked();
});

test("handles blocked or full browser storage without losing the current session", async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "3d-life-sim.autosave.v1") {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      return setItem.call(this, key, value);
    };
  });
  await page.reload();

  await page.locator("#control-panel summary", { hasText: "Particles" }).click();
  const glow = page.getByTestId("particle-glow-core-slider-value");
  await glow.fill("0.75");
  await glow.press("Enter");

  await expect(page.getByTestId("auto-save-status")).toHaveText(/storage is full/i);
  await expect(glow).toHaveValue("0.75");
});

test("runs microphone analysis entirely in the browser", async ({ page }) => {
  await page.getByTestId("audio-panel").locator("summary").click();
  const capture = page.getByTestId("audio-capture-toggle");

  await expect(capture).toHaveText("Start microphone");
  await capture.click();
  await expect(capture).toHaveText("Stop microphone");
  await expect(page.getByTestId("audio-capture-status")).toHaveText("Live");
  await expect(page.getByTestId("audio-input-select")).toBeEnabled();
  await expect.poll(() => page.evaluate(() => (
    (window as unknown as { __lifesimBrowserAudio?: () => { frameCount: number } })
      .__lifesimBrowserAudio?.().frameCount ?? 0
  ))).toBeGreaterThan(0);
});

test("renders one control row per mode setting", async ({ page }) => {
  // The pointer tool is a button palette inside the Interact group, not a captioned slider row.
  await expect(page.locator('.pointer-tool-palette[aria-label="Pointer tool"]')).toHaveCount(1);
  for (const label of ["Domain Shape", "Spawn Layout", "Boundary", "Orient"]) {
    const labels = page.locator("#control-panel .slider-caption", { hasText: new RegExp(`^${label}$`) });
    await expect(labels, label).toHaveCount(1);
  }
});

test("shows an unclipped hint when hovering every Motion and Emergent control label", async ({ page }) => {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();

  for (const sectionTitle of ["Motion", "Emergent Behaviors"]) {
    // Exact title match: "Motion audio" also starts with "Motion".
    const section = page.locator("#control-panel > details").filter({
      has: page.locator("summary").filter({ hasText: new RegExp(`^${sectionTitle}$`) })
    });
    await expect(section).toHaveCount(1);
    if (!await section.evaluate((element) => (element as HTMLDetailsElement).open)) {
      await section.locator("> summary").click();
    }

    const labels = await section.locator(".slider-caption").allTextContents();
    expect(labels.length).toBeGreaterThan(0);

    for (const label of labels) {
      const caption = section.locator(".slider-caption", {
        hasText: new RegExp(`^${escapeRegExp(label)}$`)
      });
      await caption.scrollIntoViewIfNeeded();
      await caption.hover();

      const tooltip = page.locator(".slider-hint");
      await expect(tooltip, label).toBeVisible();
      await expect(tooltip, label).toHaveText(CONTROL_HINTS[label]);

      const box = await tooltip.boundingBox();
      expect(box, label).not.toBeNull();
      expect(box!.x, label).toBeGreaterThanOrEqual(0);
      expect(box!.y, label).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, label).toBeLessThanOrEqual(viewport!.width + 0.5);
      expect(box!.y + box!.height, label).toBeLessThanOrEqual(viewport!.height + 0.5);

      await page.mouse.move(4, 4);
    }
  }
});
