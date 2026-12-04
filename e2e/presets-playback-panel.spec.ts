import { devices, expect, test, type Page } from "@playwright/test";

const presetStoragePrefix = "3d-life-sim.preset.";
const defaultPresetId = "file-default-json";

type Profile = {
  liveConfig: { particleCount: number };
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

async function addPreset(page: Page, name: string): Promise<void> {
  await page.getByLabel("Preset name").fill(name);
  await page.getByRole("button", { name: "Add preset" }).click();
  await expect(page.locator(".preset-message")).toHaveText(`Saved ${name} in this browser.`);
}

test("adds, applies, updates and deletes a named preset", async ({ page }) => {
  await page.goto("/?particles=16384");
  const select = page.getByTestId("preset-select");
  await expect(select).toBeVisible();
  await openSettings(page);
  await openParticles(page);

  await addPreset(page, "Studio A");
  const firstId = await select.inputValue();
  expect(firstId).not.toBe(defaultPresetId);
  await expect(page.getByTestId("update-preset")).toBeVisible();
  await expect(page.getByTestId("delete-preset")).toBeVisible();

  await page.getByTestId("particle-input").fill("32768");
  await addPreset(page, "Studio B");
  const secondId = await select.inputValue();
  expect(secondId).not.toBe(firstId);

  await page.getByLabel("Preset name").fill("studio a");
  await page.getByRole("button", { name: "Add preset" }).click();
  await expect(page.locator(".preset-message")).toHaveText("A preset already has that name.");

  // Applying a preset restores the settings captured when it was saved.
  await select.selectOption({ label: "Studio A" });
  await expect.poll(async () => (await readProfile(page)).liveConfig.particleCount).toBe(16384);
  await select.selectOption({ label: "Studio B" });
  await expect.poll(async () => (await readProfile(page)).liveConfig.particleCount).toBe(32768);

  // Save changes overwrites the selected custom preset.
  await page.getByTestId("particle-input").fill("49152");
  await page.getByTestId("update-preset").click();
  await expect(page.locator(".preset-message")).toHaveText("Updated Studio B in this browser.");
  await select.selectOption({ label: "Studio A" });
  await expect.poll(async () => (await readProfile(page)).liveConfig.particleCount).toBe(16384);
  await select.selectOption({ label: "Studio B" });
  await expect.poll(async () => (await readProfile(page)).liveConfig.particleCount).toBe(49152);

  let dialogMessage = "";
  page.once("dialog", async (dialog) => {
    dialogMessage = dialog.message();
    await dialog.accept();
  });
  await page.getByTestId("delete-preset").click();
  await expect(page.locator(".preset-message")).toHaveText("Deleted Studio B.");
  expect(dialogMessage).toContain("Studio B");
  await expect(select.locator("option", { hasText: "Studio B" })).toHaveCount(0);
  await expect(select).toHaveValue(defaultPresetId);
  await expect(page.getByTestId("update-preset")).toHaveCount(0);

  const stored = await page.evaluate(
    (prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)),
    presetStoragePrefix
  );
  expect(stored).toEqual([`${presetStoragePrefix}${firstId}`]);
});

test("desktop panel expands and contracts with the floating toggle and M", async ({ page }) => {
  await page.goto("/?particles=16384");
  const shell = page.locator("main.app-shell");
  const panel = page.getByTestId("control-panel");
  const toggle = page.getByTestId("panel-toggle");
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("viewport size unavailable");

  await expect(shell).not.toHaveClass(/panel-collapsed/);
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(panel).not.toHaveAttribute("inert", "");
  const openBox = await panel.boundingBox();
  if (!openBox) throw new Error("open panel has no bounding box");
  expect(Math.abs(openBox.x + openBox.width - viewport.width)).toBeLessThanOrEqual(2);

  await toggle.click();
  await expect(shell).toHaveClass(/panel-collapsed/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toHaveAttribute("inert", "");
  await expect.poll(async () => (await panel.boundingBox())?.x ?? 0).toBeGreaterThanOrEqual(viewport.width);

  await page.keyboard.press("m");
  await expect(shell).not.toHaveClass(/panel-collapsed/);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");

  // M stays a normal character while typing a preset name.
  await openSettings(page);
  const nameInput = page.getByLabel("Preset name");
  await nameInput.focus();
  await page.keyboard.press("m");
  await expect(nameInput).toHaveValue("m");
  await expect(shell).not.toHaveClass(/panel-collapsed/);

  await page.getByTestId("play-toggle").focus();
  await page.keyboard.press("m");
  await expect(shell).toHaveClass(/panel-collapsed/);
  await page.keyboard.press("m");
  await expect(shell).not.toHaveClass(/panel-collapsed/);
});

test.describe("mobile panel", () => {
  const { defaultBrowserType: _pixelBrowserType, ...pixel7 } = devices["Pixel 7"];
  test.use(pixel7);

  test("opens from the collapsed drawer with the floating toggle and M", async ({ page }) => {
    await page.goto("/");
    const shell = page.locator("main.app-shell");
    const panel = page.getByTestId("control-panel");
    const toggle = page.getByTestId("panel-toggle");
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("viewport size unavailable");

    await expect(shell).toHaveClass(/is-mobile/);
    await expect(shell).toHaveClass(/panel-collapsed/);
    await expect(toggle).toBeVisible();

    await toggle.tap();
    await expect(shell).not.toHaveClass(/panel-collapsed/);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => {
      const box = await panel.boundingBox();
      if (!box) return Number.POSITIVE_INFINITY;
      return Math.abs(box.x + box.width - viewport.width);
    }).toBeLessThanOrEqual(2);

    await page.keyboard.press("m");
    await expect(shell).toHaveClass(/panel-collapsed/);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");

    await page.keyboard.press("m");
    await expect(shell).not.toHaveClass(/panel-collapsed/);
    await page.keyboard.press("m");
    await expect(shell).toHaveClass(/panel-collapsed/);
  });
});
