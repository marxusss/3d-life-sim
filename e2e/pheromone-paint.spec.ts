import { expect, test } from "@playwright/test";

test("pheromone paint and erase tools gate on enabled channels and expose the brush channel selector", async ({ page }) => {
  await page.goto("/?particles=2048");
  await expect(page.getByTestId("preset-select")).toBeVisible();

  // The pheromone pointer tools are present but disabled until custom channels are on.
  await page.locator("#control-panel summary", { hasText: "Interact" }).click();
  const paint = page.getByTestId("pointer-tool-paint-pheromone");
  const erase = page.getByTestId("pointer-tool-erase-pheromone");
  await expect(paint).toBeDisabled();
  await expect(erase).toBeDisabled();

  // Enable independent pheromone channels from the resource metabolism section.
  await page.locator("#control-panel summary", { hasText: "Resource metabolism" }).click();
  await page.getByTestId("custom-pheromones").check();

  // The tools become available; selecting one reveals the brush channel selector.
  await expect(paint).toBeEnabled();
  await expect(erase).toBeEnabled();
  const channel = page.getByRole("combobox", { name: "Brush channel", exact: true });
  await expect(channel).toHaveCount(0);
  await paint.click();
  await expect(paint).toHaveAttribute("aria-pressed", "true");
  await expect(channel).toBeVisible();
  await channel.selectOption("2");
  await expect(channel).toHaveValue("2");
  await erase.click();
  await expect(erase).toHaveAttribute("aria-pressed", "true");
  await expect(channel).toBeVisible();
  await expect(channel).toHaveValue("2");
});
