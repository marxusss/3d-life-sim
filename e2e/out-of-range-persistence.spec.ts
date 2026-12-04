import { expect, test, type Locator, type Page } from "@playwright/test";

const autoSaveKey = "3d-life-sim.autosave.v1";

async function openSection(page: Page, name: string): Promise<void> {
  const summary = page.locator("#control-panel summary", { hasText: name });
  const open = await summary.evaluate((element) => element.parentElement?.hasAttribute("open") ?? false);
  if (!open) await summary.click();
}

async function typeValue(locator: Locator, value: string): Promise<void> {
  await locator.fill(value);
  await locator.press("Enter");
  await expect(locator).toHaveValue(value);
}

test("typed values outside slider ranges survive a fresh session", async ({ page }) => {
  await page.goto("/?particles=16384");
  await expect(page.getByTestId("preset-select")).toBeVisible();

  await openSection(page, "Trail Field");
  await typeValue(page.getByTestId("trail-radius-slider-value"), "1");
  await openSection(page, "Particles");
  await typeValue(page.locator('input[name="p-opacity-value"]'), "2");

  await expect.poll(() => page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const settings = (JSON.parse(raw) as {
      settings: { liveConfig: { depositRadius: number }; controls: { particleOpacity: number } };
    }).settings;
    return { radius: settings.liveConfig.depositRadius, opacity: settings.controls.particleOpacity };
  }, autoSaveKey)).toEqual({ radius: 1, opacity: 2 });

  // A new tab has fresh sessionStorage, so this proves the persistent localStorage snapshot
  // rather than the HMR recovery copy.
  const context = page.context();
  await page.close();
  const restored = await context.newPage();
  await restored.goto("/?particles=16384");
  await openSection(restored, "Trail Field");
  await expect(restored.getByTestId("trail-radius-slider-value")).toHaveValue("1");
  await openSection(restored, "Particles");
  await expect(restored.locator('input[name="p-opacity-value"]')).toHaveValue("2");
});

test("named presets keep typed values outside slider ranges", async ({ page }) => {
  await page.goto("/?particles=16384");
  const preset = page.getByTestId("preset-select");
  await expect(preset).toBeVisible();

  await openSection(page, "Trail Field");
  await typeValue(page.getByTestId("trail-radius-slider-value"), "1");
  await openSection(page, "Particles");
  const opacity = page.locator('input[name="p-opacity-value"]');
  await typeValue(opacity, "2");

  await openSection(page, "Settings");
  await page.getByLabel("Preset name").fill("Out of range");
  await page.getByRole("button", { name: "Add preset" }).click();
  await expect(page.locator(".preset-message")).toHaveText("Saved Out of range in this browser.");

  await typeValue(page.getByTestId("trail-radius-slider-value"), "0.05");
  await typeValue(opacity, "0.5");

  await preset.selectOption({ label: "Default" });
  await preset.selectOption({ label: "Out of range" });
  await openSection(page, "Trail Field");
  await expect(page.getByTestId("trail-radius-slider-value")).toHaveValue("1");
  await openSection(page, "Particles");
  await expect(opacity).toHaveValue("2");
});
