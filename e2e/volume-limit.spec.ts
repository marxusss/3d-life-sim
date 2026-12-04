import { expect, test } from "@playwright/test";

test("Sim Res accepts the full step-aligned range through the numeric input", async ({ page }) => {
  await page.goto("/?particles=8192");
  await expect(page.getByTestId("preset-select")).toBeVisible();

  await page.locator("#control-panel summary", { hasText: "Render" }).click();
  const volume = page.getByTestId("volume-input");
  await expect(volume).toHaveAttribute("min", "32");
  await expect(volume).toHaveAttribute("max", "160");
  await expect(volume).toHaveAttribute("step", "8");
  await expect(page.getByTestId("sim-res-limit-note")).toContainText("65,535");

  await volume.fill("160");
  await volume.press("Enter");
  await expect(volume).toHaveValue("160");

  // Values above the safe ceiling clamp back to it instead of failing WebGPU validation.
  await volume.fill("200");
  await volume.press("Enter");
  await expect(volume).toHaveValue("160");

  // Non-step values still use the existing round-to-nearest-step normalization.
  await volume.fill("100");
  await volume.press("Enter");
  await expect(volume).toHaveValue("104");
});
