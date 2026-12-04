import { expect, test } from "@playwright/test";

test("a missing WebGPU device shows a persistent error and stops retrying", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.addInitScript(() => {
    try {
      Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true });
    } catch {
      // Highway-entered documents may reject the override; the assertion below still fails loudly.
    }
  });

  await page.goto("/?particles=2048");
  const alert = page.getByRole("alert");
  await expect(alert).toBeVisible({ timeout: 30_000 });
  await expect(alert).toContainText(/WebGPU is unavailable/i);
  await expect(alert).toContainText(/reload/i);

  const box = await alert.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(300);

  const errorsAtAlert = consoleErrors.length;
  await page.waitForTimeout(1500);
  expect(consoleErrors.length).toBeLessThan(errorsAtAlert + 5);
  expect(consoleErrors.length).toBeLessThan(15);
});
