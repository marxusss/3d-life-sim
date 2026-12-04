import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/?particles=8192");
  await expect(page.getByTestId("preset-select")).toBeVisible();
});

test("slider values can be typed beyond the slider range", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "Particles" }).click();

  const opacity = page.locator('input[name="p-opacity-value"]');
  await expect(opacity).toBeVisible();
  await opacity.fill("2");
  await opacity.press("Enter");
  await expect(opacity).toHaveValue("2");
  await expect(page.locator('input[name="p-opacity"]')).toHaveAttribute("type", "range");

  await page.locator("#control-panel summary", { hasText: "Trail Field" }).click();
  const emit = page.getByTestId("trail-amount-slider-value");
  await expect(emit).toBeVisible();
  await emit.fill("10");
  await emit.press("Enter");
  await expect(emit).toHaveValue("10");
  await expect(page.getByTestId("trail-amount-slider")).toHaveAttribute("type", "range");
});

test("trail radius accepts 1 and reports the runtime deposit limit", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "Trail Field" }).click();

  const radius = page.getByTestId("trail-radius-slider-value");
  await expect(radius).toBeVisible();
  await radius.fill("1");
  await radius.press("Enter");

  await expect(radius).toHaveValue("1");
  await expect(page.getByTestId("trail-radius-slider-limit")).toBeVisible();
  await expect(page.getByTestId("trail-radius-slider-limit")).toContainText("limit this radius");

  // The slider track is still a normal range input and still responds to keyboard input.
  const range = page.getByTestId("trail-radius-slider");
  await range.focus();
  await range.press("Home");
  await expect(radius).toHaveValue("0.0015");
});
