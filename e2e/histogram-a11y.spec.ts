import { expect, test } from "@playwright/test";

// Histogram bars used to carry their bin value only in a title tooltip, so assistive
// technology received nothing. Each bar is now role="img" with an accessible name.

test("metabolism histogram bars expose accessible names", async ({ page }) => {
  await page.goto("/?particles=512");
  await expect(page.getByTestId("preset-select")).toBeVisible();
  const profile = JSON.parse(await page.getByTestId("profile-json").innerText());
  if (!profile.webgpu?.deviceOk && process.env.LIFESIM_REAL_GPU !== "1") {
    test.skip(true, "No usable WebGPU device in this browser.");
  }

  await page.locator("#control-panel summary", { hasText: "Resource metabolism" }).click();
  await page.getByRole("checkbox", { name: "Enable resource metabolism" }).check();

  // Enabling metabolism rebuilds the world, so the first measure click can land while the
  // renderer is busy; retry until the reading settles.
  const panel = page.getByTestId("resource-metabolism-panel");
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline && (await panel.getByTestId("activity-histogram").count()) === 0) {
    const alert = panel.getByRole("alert");
    const busy = (await alert.count()) > 0 && (await alert.innerText()).includes("busy");
    if (!busy) {
      await panel.getByRole("button", { name: /Measure resources|Reading GPU state/ }).click().catch(() => {});
    }
    await page.waitForTimeout(500);
  }
  await expect(panel.getByTestId("activity-histogram")).toBeVisible();

  // Ten activity bins, each named like "0.5–0.6×: <count>".
  const activity = panel.getByTestId("activity-histogram").getByRole("img");
  await expect(activity).toHaveCount(10);
  await expect(activity.nth(0)).toHaveAccessibleName(/^0\.5–0\.6×: \d+$/);
  await expect(activity.nth(9)).toHaveAccessibleName(/^1\.4–1\.5×: \d+$/);

  // The energy and food stock histograms follow the same pattern.
  for (const name of ["Living energy distribution", "Food stock distribution"]) {
    const bars = page.locator(`[aria-label="${name}"]`).getByRole("img");
    await expect(bars).toHaveCount(10);
    await expect(bars.nth(0)).toHaveAccessibleName(/^0–10%: \d+$/);
    await expect(bars.nth(9)).toHaveAccessibleName(/^90–100%: \d+$/);
  }
});
