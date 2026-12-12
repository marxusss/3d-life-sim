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
  if (process.env.LIFESIM_REAL_GPU === "1") expect(probe.webgpu?.deviceOk).toBe(true);
  else test.skip(!probe.webgpu?.deviceOk, "This browser has no usable WebGPU device.");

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
  // Wait for the pause to actually take hold in the profile instead of a blind 400 ms sleep.
  await expect
    .poll(async () => (await readProfile(page)).playing, { timeout: 30_000 })
    .toBe(false);
  const pausedA = await readProfile(page);
  // Keep the original 1200 ms frozen-window semantics, sampling it so a frame that
  // advances while paused fails at once instead of after the whole window.
  const frozenUntil = Date.now() + 1_200;
  let pausedB = pausedA;
  while (Date.now() < frozenUntil) {
    await page.waitForTimeout(200);
    pausedB = await readProfile(page);
    expect(pausedB.playing).toBe(false);
    expect(pausedB.frames).toBe(pausedA.frames);
  }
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
  // The paused render loop keeps drawing: poll until the orbit is visible in a fresh
  // frame instead of a blind 1200 ms sleep before comparing screenshots.
  await expect
    .poll(async () => !(await canvas.screenshot()).equals(beforeOrbit), { timeout: 30_000, message: "canvas pixels change after the orbit" })
    .toBe(true);
  expect((await readProfile(page)).frames).toBe(pausedB.frames);

  await play.click();
  await expect(play).toHaveText("Pause");
  await expect.poll(async () => (await readProfile(page)).frames, { timeout: 60_000 }).toBeGreaterThan(pausedB.frames);

  await play.click();
  await expect(play).toHaveText("Play");
  // Poll for resumed frames instead of the blind 1200 ms sleep that flaked on loaded
  // software-rendered runners (the frame counter had not passed the threshold yet).
  await expect
    .poll(async () => (await readProfile(page)).frames, { timeout: 60_000 })
    .toBeGreaterThan(2);
  const beforeRestart = await readProfile(page);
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


test("world editor and authored cohorts survive a real UI snapshot round trip", async ({ page }) => {
  await page.goto("/?particles=2048");
  await expect.poll(async () => (await readProfile(page)).webgpu?.checked, { timeout: 30_000 }).toBe(true);
  if (process.env.LIFESIM_REAL_GPU === "1") expect((await readProfile(page)).webgpu?.deviceOk).toBe(true);
  else test.skip(!(await readProfile(page)).webgpu?.deviceOk, "This browser has no usable WebGPU device.");
  await expect.poll(async () => (await readProfile(page)).frames, { timeout: 60_000 }).toBeGreaterThan(2);
  await openSettings(page);
  await page.getByTestId("play-toggle").click();
  await expect(page.getByTestId("play-toggle")).toHaveText("Play");
  await page.locator("#control-panel summary", { hasText: "World forces" }).click();
  await page.getByTestId("add-force-portal").click();
  const selection = page.getByTestId("world-force-select");
  const first = await selection.inputValue();
  await page.getByTestId("add-force-portal").click();
  const second = await selection.inputValue();
  expect(second).not.toBe(first);
  await page.getByLabel("Destination", { exact: true }).selectOption(first);
  await page.getByLabel("Allowed cohort").selectOption("0");
  await selection.selectOption(first);
  await page.getByLabel("Destination", { exact: true }).selectOption(second);
  await expect(page.getByTestId("portal-link-status")).toHaveText("Linked in both directions.");
  await page.locator("#control-panel summary", { hasText: "Interact" }).click();
  await page.getByTestId("inspection-mode-checkbox").check();
  await page.getByTestId("inspection-cohort-select").selectOption("0");
  await page.locator("#control-panel summary", { hasText: "Cohort genotypes" }).click();
  const genotype = page.getByTestId("cohort-rule-panel");
  await expect(genotype.getByLabel("Target", { exact: true })).toHaveValue("0");
  await genotype.getByRole("button", { name: "Generate authored rule" }).click();
  await expect(genotype.getByTestId("cohort-traits")).toBeVisible();
  await page.locator("#control-panel summary", { hasText: "World snapshots" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("world-save").click()]);
  const path = await download.path();
  expect(path).not.toBeNull();
  if (!path) throw new Error("Snapshot file missing");
  await page.getByTestId("delete-world-force").click();
  await expect(selection.locator("option")).toHaveCount(1);
  await genotype.getByRole("button", { name: "Revert to inherited rule" }).click();
  await expect(genotype.getByTestId("cohort-traits")).toHaveCount(0);
  await page.getByTestId("world-file").setInputFiles(path);
  await expect(page.getByTestId("world-status")).toHaveText("World restored (paused)", { timeout: 60_000 });
  await expect(selection.locator("option")).toHaveCount(2);
  await selection.selectOption(first);
  await expect(page.getByLabel("Destination", { exact: true })).toHaveValue(second);
  await expect(page.getByTestId("portal-link-status")).toHaveText("Linked in both directions.");
  await expect(genotype.getByTestId("cohort-traits")).toBeVisible();
  await expect(page.getByTestId("play-toggle")).toHaveText("Play");
});


test("moving a viewport handle updates the selected world object and preserves selection", async ({ page }) => {
  await page.goto("/?particles=2048");
  await expect.poll(async () => (await readProfile(page)).webgpu?.checked, { timeout: 30_000 }).toBe(true);
  if (process.env.LIFESIM_REAL_GPU === "1") expect((await readProfile(page)).webgpu?.deviceOk).toBe(true);
  else test.skip(!(await readProfile(page)).webgpu?.deviceOk, "This browser has no usable WebGPU device.");
  await expect.poll(async () => (await readProfile(page)).frames, { timeout: 60_000 }).toBeGreaterThan(2);
  await openSettings(page);
  await page.getByTestId("play-toggle").click();
  await page.locator("#control-panel summary", { hasText: "World forces" }).click();
  await page.getByTestId("add-force-attract").click();
  const select = page.getByTestId("world-force-select");
  const id = await select.inputValue();
  const marker = page.getByTestId(`world-force-marker-${id}`);
  await expect(marker).toBeVisible();
  const before = await marker.boundingBox();
  if (!before) throw new Error("World object marker missing");
  const x = before.x + before.width / 2, y = before.y + before.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 65, y - 45, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => {
    const profile = JSON.parse(await page.getByTestId("profile-json").innerText());
    const object = profile.liveConfig.worldForces.find((item: { id: string }) => item.id === id);
    return object ? Math.hypot(...object.center) : 0;
  }).toBeGreaterThan(0.01);
  await expect(select).toHaveValue(id);
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(select.locator("option")).toHaveCount(2);
  await page.getByTestId("delete-world-force").click();
  await expect(select).toHaveValue(id);
});
