import { expect, test, type Page } from "@playwright/test";

type Profile = {
  preset: string;
  controls: { rayResolution: number; raySteps: number; bloomStrength: number; fov: number; particleSizePx: number };
  liveConfig: { width: number; particleCount: number; cohorts: number; simulationSpeed: number };
};

async function profile(page: Page): Promise<Profile> {
  return JSON.parse(await page.getByTestId("profile-json").innerText()) as Profile;
}

async function waitReady(page: Page): Promise<void> {
  await expect(page.getByTestId("preset-select")).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __lifesimDiagnostics?: unknown }).__lifesimDiagnostics))).toBe(true);
}

test("volume and rayRes launch params apply over the boot state", async ({ page }) => {
  await page.goto("/?particles=4096&volume=64&rayRes=480&raySteps=128&simSpeed=2&bloom=0.9");
  await waitReady(page);
  const value = await profile(page);
  expect(value.liveConfig.width).toBe(64);
  expect(value.controls.rayResolution).toBe(480);
  expect(value.controls.raySteps).toBe(128);
  expect(value.controls.bloomStrength).toBeCloseTo(0.9, 5);
  expect(value.liveConfig.simulationSpeed).toBe(2);
});

test("preset launch params select the live preset instead of the curated default", async ({ page }) => {
  await page.goto("/?preset=circuits&particles=4096");
  await waitReady(page);
  const circuits = await profile(page);
  expect(circuits.preset).toBe("circuits");
  expect(circuits.liveConfig.cohorts).toBe(10);

  await page.goto("/?preset=trail-probe");
  await waitReady(page);
  const probe = await profile(page);
  expect(probe.preset).toBe("trail-probe");
  expect(probe.liveConfig.particleCount).toBe(8);
  expect(probe.controls.particleSizePx).toBe(7.5);
});

test("one-off launch links do not overwrite the automatic save", async ({ page }) => {
  await page.goto("/?particles=4096");
  await waitReady(page);
  await page.locator("#control-panel summary", { hasText: "Particles" }).click();
  const glow = page.getByTestId("particle-glow-core-slider-value");
  await glow.fill("0.5");
  await glow.press("Enter");
  await expect.poll(() => page.evaluate(() => {
    const raw = localStorage.getItem("3d-life-sim.autosave.v1");
    if (!raw) return null;
    return (JSON.parse(raw) as { settings: { controls: { particleGlowCore: number } } }).settings.controls.particleGlowCore;
  })).toBe(0.5);

  await page.goto("/?preset=shimmer-orb&particles=4096");
  await waitReady(page);
  await page.waitForTimeout(1200);
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem("3d-life-sim.autosave.v1");
    if (!raw) return null;
    return (JSON.parse(raw) as { settings: { controls: { particleGlowCore: number } } }).settings.controls.particleGlowCore;
  });
  expect(saved).toBe(0.5);
});
