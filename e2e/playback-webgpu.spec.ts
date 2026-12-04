import { expect, test, type Page } from "@playwright/test";

type Profile = {
  frames: number;
  playing: boolean;
  fps: number;
  webgpu?: { checked: boolean; deviceOk: boolean };
  liveConfig: { particleCount: number; seed: number };
  controls: { cameraYaw: number };
};

async function readProfile(page: Page): Promise<Profile> {
  return JSON.parse(await page.getByTestId("profile-json").innerText());
}

async function openSettings(page: Page): Promise<void> {
  await page.locator("#control-panel summary", { hasText: "Settings" }).click();
  await expect(page.getByLabel("Preset name")).toBeVisible();
}

async function openParticles(page: Page): Promise<void> {
  await page.locator("#control-panel summary", { hasText: "Particles" }).click();
  await expect(page.getByTestId("particle-input")).toBeVisible();
}

test("pause stops stepping while rendering continues, and restart resumes with current settings", async ({ page }) => {
  // A light scene keeps software-WebGPU runners responsive; the behavior is size-independent.
  await page.goto("/?particles=2048");
  await expect(page.getByTestId("preset-select")).toBeVisible();
  await expect.poll(async () => (await readProfile(page)).webgpu?.checked, { timeout: 30_000 }).toBe(true);
  const probe = await readProfile(page);
  test.skip(!probe.webgpu?.deviceOk, "This browser has no usable WebGPU device.");

  const shell = page.locator("main.app-shell");
  await expect(shell).not.toHaveClass(/panel-collapsed/);
  await openSettings(page);
  await openParticles(page);
  const play = page.getByTestId("play-toggle");
  await expect(play).toHaveText("Pause");
  await expect.poll(async () => (await readProfile(page)).frames, { timeout: 60_000 }).toBeGreaterThan(2);

  // A setting changed while playing must survive Pause and Restart.
  await page.getByTestId("particle-input").fill("4096");
  await expect.poll(async () => (await readProfile(page)).liveConfig.particleCount).toBe(4096);
  await expect.poll(async () => (await readProfile(page)).frames, { timeout: 60_000 }).toBeGreaterThan(2);

  await play.click();
  await expect(play).toHaveText("Play");
  await page.waitForTimeout(400);
  const pausedA = await readProfile(page);
  await page.waitForTimeout(1200);
  const pausedB = await readProfile(page);
  expect(pausedB.playing).toBe(false);
  expect(pausedB.frames).toBe(pausedA.frames);
  expect(pausedB.fps).toBeGreaterThan(0);

  // The frame keeps being drawn while paused: orbit the camera and the image changes.
  const canvas = page.getByTestId("simulation-canvas");
  const beforeOrbit = await canvas.screenshot();
  const yawBefore = pausedB.controls.cameraYaw;
  await page.mouse.move(320, 400);
  await page.mouse.down();
  await page.mouse.move(470, 350, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await readProfile(page)).controls.cameraYaw - yawBefore)).toBeGreaterThan(0.1);
  await page.waitForTimeout(1200);
  const afterOrbit = await canvas.screenshot();
  expect(afterOrbit.equals(beforeOrbit)).toBe(false);
  expect((await readProfile(page)).frames).toBe(pausedB.frames);

  await play.click();
  await expect(play).toHaveText("Pause");
  await expect.poll(async () => (await readProfile(page)).frames, { timeout: 60_000 }).toBeGreaterThan(pausedB.frames);

  await play.click();
  await expect(play).toHaveText("Play");
  await page.waitForTimeout(1200);
  const beforeRestart = await readProfile(page);
  expect(beforeRestart.frames).toBeGreaterThan(2);
  const restartSeed = beforeRestart.liveConfig.seed;
  await page.getByTestId("restart-simulation").click();
  await expect(play).toHaveText("Pause");
  await expect.poll(async () => (await readProfile(page)).playing).toBe(true);
  await expect.poll(async () => (await readProfile(page)).frames, { timeout: 60_000 }).toBeLessThan(beforeRestart.frames);
  const restarted = await readProfile(page);
  expect(restarted.liveConfig.particleCount).toBe(4096);
  expect(restarted.liveConfig.seed).toBe(restartSeed);
  await expect(page.getByTestId("seed-input")).toHaveValue(String(restartSeed));
  await expect.poll(async () => (await readProfile(page)).frames, { timeout: 60_000 }).toBeGreaterThan(restarted.frames);
});
