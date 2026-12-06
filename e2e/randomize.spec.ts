import { devices, expect, test, type Page } from "@playwright/test";

type Profile = {
  controls: {
    particleGlowCore: number;
    particleHotCore: number;
    particleSizePx: number;
  };
  liveConfig: {
    particleCount: number;
    domainShape: number;
  };
};

async function readProfile(page: Page): Promise<Profile> {
  return JSON.parse(await page.getByTestId("profile-json").innerText()) as Profile;
}

async function openSection(page: Page, name: string): Promise<void> {
  const summary = page.locator("#control-panel summary", { hasText: name });
  const open = await summary.evaluate((element) => element.parentElement?.hasAttribute("open") ?? false);
  if (!open) await summary.click();
}

test("randomize actions keep the panel compact", async ({ page }) => {
  await page.goto("/?particles=16384");
  await expect(page.getByTestId("preset-select")).toBeVisible();
  await openSection(page, "Particles");

  const rows = page.locator("#control-panel .control-row.has-randomize");
  expect(await rows.count()).toBeGreaterThan(50);
  // 15 randomize sections = the current ControlGroup count. This fixture was authored when the
  // panel had 10 groups; World forces, Cohort genotypes, World snapshots, Resource metabolism
  // and Evolution laboratory groups were added afterwards.
  await expect(page.locator(".section-randomize")).toHaveCount(15);

  const layout = await page.evaluate(() => {
    const panel = document.querySelector("#control-panel");
    if (!panel) throw new Error("panel missing");
    const right = panel.getBoundingClientRect().right;
    const actions = Array.from(panel.querySelectorAll(".control-row.has-randomize"));
    const ranges = Array.from(panel.querySelectorAll(".control-row.has-randomize input[type=range]"))
      .map((element) => element.getBoundingClientRect().width)
      .filter((width) => width > 0);
    return {
      overflow: actions.filter((row) => row.getBoundingClientRect().right > right + 0.5).length,
      panelScroll: panel.scrollWidth - panel.clientWidth,
      minRange: Math.min(...ranges)
    };
  });
  expect(layout.overflow).toBe(0);
  expect(layout.panelScroll).toBeLessThanOrEqual(1);
  expect(layout.minRange).toBeGreaterThan(90);
});

test("section and value randomize respect inclusion and persist it", async ({ page }) => {
  await page.goto("/?particles=16384");
  await expect(page.getByTestId("preset-select")).toBeVisible();
  await openSection(page, "Particles");

  // Keep the particle budget fixed so the check stays cheap, then verify that an excluded
  // slider is skipped by the section button but still randomizes from its own dice button.
  const countInclude = page.getByTestId("particles/number/particle-input-include");
  const glowInclude = page.getByTestId("particles/number/particle-glow-core-slider-include");
  await expect(glowInclude).toBeChecked();
  await countInclude.uncheck();
  await glowInclude.uncheck();

  const glowBefore = (await readProfile(page)).controls.particleGlowCore;
  await expect.poll(async () => {
    await page.getByTestId("particles/number/particle-glow-core-slider-randomize").click();
    return (await readProfile(page)).controls.particleGlowCore;
  }).not.toBe(glowBefore);

  const beforeSection = await readProfile(page);
  await page.getByTestId("randomize-section-particles").click();
  await expect.poll(async () => {
    const controls = (await readProfile(page)).controls;
    return `${controls.particleHotCore}/${controls.particleSizePx}`;
  }).not.toBe(`${beforeSection.controls.particleHotCore}/${beforeSection.controls.particleSizePx}`);
  expect((await readProfile(page)).controls.particleGlowCore).toBe(beforeSection.controls.particleGlowCore);

  // The section button must not collapse its details element.
  await expect(page.locator("#control-panel details", { hasText: "Particles" }).first()).toHaveAttribute("open", "");

  const prepass = page.getByTestId("cutoff-prepass-checkbox");
  const prepassBefore = await prepass.isChecked();
  await page.getByTestId("particles/boolean/cutoff-prepass-checkbox-randomize").click();
  expect(await prepass.isChecked()).toBe(!prepassBefore);

  const tint = page.locator('#control-panel input[name="p-tint"]');
  const tintBefore = await tint.inputValue();
  await page.getByTestId("particles/color/p-tint-randomize").click();
  await expect(tint).not.toHaveValue(tintBefore);
  await expect(tint).toHaveValue(/^#[0-9a-f]{6}$/);

  await openSection(page, "State");
  const shapeBefore = (await readProfile(page)).liveConfig.domainShape;
  await expect.poll(async () => {
    await page.getByTestId("state/number/domain-shape-slider-randomize").click();
    return (await readProfile(page)).liveConfig.domainShape;
  }).not.toBe(shapeBefore);
  expect([0, 1, 2, 3]).toContain((await readProfile(page)).liveConfig.domainShape);

  // Inclusion flags survive a reload and only exclusions are stored.
  await page.reload();
  await expect(page.getByTestId("preset-select")).toBeVisible();
  await openSection(page, "Particles");
  await expect(page.getByTestId("particles/number/particle-glow-core-slider-include")).not.toBeChecked();
  await expect(page.getByTestId("particles/number/particle-input-include")).not.toBeChecked();
  await page.getByTestId("particles/number/particle-glow-core-slider-include").check();
  await page.getByTestId("particles/number/particle-input-include").check();
});

const { defaultBrowserType: _pixelBrowserType, ...pixel7 } = devices["Pixel 7"];

test.describe("mobile randomize layout", () => {
  test.use(pixel7);

  test("compact actions fit the drawer", async ({ page }) => {
    await page.goto("/?particles=16384");
    await expect(page.getByTestId("preset-select")).toBeVisible();
    await page.getByTestId("panel-toggle").tap();
    await openSection(page, "Particles");

    const layout = await page.evaluate(() => {
      const panel = document.querySelector("#control-panel");
      if (!panel) throw new Error("panel missing");
      const box = panel.getBoundingClientRect();
      const actions = Array.from(panel.querySelectorAll(".control-row.has-randomize"));
      const ranges = Array.from(panel.querySelectorAll(".control-row.has-randomize input[type=range]"))
        .map((element) => element.getBoundingClientRect().width)
        .filter((width) => width > 0);
      return {
        overflow: actions.filter((row) => {
          const rowBox = row.getBoundingClientRect();
          return rowBox.right > box.right + 0.5 || rowBox.left < box.left - 0.5;
        }).length,
        minRange: Math.min(...ranges)
      };
    });
    expect(layout.overflow).toBe(0);
    expect(layout.minRange).toBeGreaterThan(50);
    await expect(page.getByTestId("particles/number/particle-glow-core-slider-randomize")).toBeVisible();
  });
});
