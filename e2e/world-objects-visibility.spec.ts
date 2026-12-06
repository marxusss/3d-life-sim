import { expect, test } from "@playwright/test";

// The world-object visibility toggle is presentational: visuals and editor gizmos hide, while
// configuration and simulation physics stay untouched.
test("show objects & gizmos hides visuals without changing configuration or physics", async ({ page }) => {
  await page.goto("/?particles=1024");
  await page.getByTestId("preset-select").waitFor();
  await page.locator("#control-panel summary", { hasText: "World forces" }).first().click();
  await page.getByTestId("add-force-attract").click();
  await page.getByTestId("add-force-solid-box").click();

  const fingerprint = () => page.evaluate(() => {
    const select = document.querySelector('[data-testid="world-force-select"]') as HTMLSelectElement | null;
    const status = document.querySelector('[data-testid="world-force-panel"] p[role="status"]');
    const radius = document.querySelector('[data-testid="world-force-panel"] input[type="range"]') as HTMLInputElement | null;
    return {
      options: select ? Array.from(select.options).map(option => option.textContent) : [],
      status: status?.textContent ?? "",
      radius: radius?.value ?? ""
    };
  });
  const probe = () => page.evaluate(() => (window as unknown as {
    __lifesimPointerProbe: (options: Record<string, unknown>) => Promise<Record<string, unknown>>;
  }).__lifesimPointerProbe({
    steps: 24,
    seedParticles: true,
    worldForces: [{ id: "probe-attract", kind: "attract", center: [0, 0, 0], radius: 0.6, strength: 0.8, enabled: true }]
  }));

  await expect(page.getByTestId("world-object-overlay")).toBeVisible();
  const overlayChildren = await page.evaluate(() => document.querySelector('[data-testid="world-object-overlay"]')?.children.length ?? 0);
  expect(overlayChildren).toBeGreaterThan(0);

  const before = await fingerprint();
  const physicsBefore = await probe();

  await page.getByTestId("show-world-objects").uncheck();
  await expect(page.getByTestId("world-object-overlay")).toHaveCount(0);
  expect(await fingerprint()).toEqual(before);
  expect(await probe()).toEqual(physicsBefore);

  await page.getByTestId("show-world-objects").check();
  await expect(page.getByTestId("world-object-overlay")).toBeVisible();
  expect(await fingerprint()).toEqual(before);
});
