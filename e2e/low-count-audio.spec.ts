import { expect, test } from "@playwright/test";

// Low-density coverage for both audio features: the smallest supported live count (128) and the
// repo's 512 fixture (clamped to a liveParticleStep multiple by clampParticleCount). These runs
// prove the capped telemetry readback, the drive-slider mapping and the engine's calm/paused
// behaviour stay finite when the world is sparse or empty. Real GPU: headless msedge with
// LIFESIM_REAL_GPU=1 (playwright.config.ts), asserted via the WebGPU adapter below.
async function adapterInfo(page: import("@playwright/test").Page) {
  return page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter?.({ powerPreference: "high-performance" });
    return adapter ? { vendor: adapter.info?.vendor ?? null, architecture: adapter.info?.architecture ?? null } : null;
  });
}

for (const count of [128, 512]) {
  test(`motion audio and the drive-slider mapping stay finite at ${count} particles`, async ({ page }) => {
    await page.goto(`/?particles=${count}`);
    await page.getByTestId("preset-select").waitFor();
    const info = await adapterInfo(page);
    if (process.env.LIFESIM_REAL_GPU === "1") {
      expect(info?.vendor, "WebGPU adapter").toBe("nvidia");
      // Same readiness gate as playback-webgpu.spec.ts: the profile JSON reports the WebGPU device.
      await expect
        .poll(async () => JSON.parse(await page.getByTestId("profile-json").innerText()).webgpu?.checked, { timeout: 30_000 })
        .toBe(true);
      expect(JSON.parse(await page.getByTestId("profile-json").innerText()).webgpu?.deviceOk).toBe(true);
    }

    await page.locator("#control-panel summary", { hasText: "Motion audio" }).first().click();
    await page.getByTestId("motion-audio-toggle").click();
    const status = page.getByTestId("motion-audio-status");
    await expect(status).toContainText(/Active|Equilibrium/);
    await expect(status).toContainText(/\d+\/\d+ voices/);
    await expect(status).not.toContainText("NaN");

    await page.getByTestId("motion-audio-mute").check();
    await expect(page.getByTestId("motion-audio-mute")).toBeChecked();
    await expect(status).not.toContainText("NaN");
    await page.getByTestId("motion-audio-mute").uncheck();

    // Drive-slider mapping: pick any registered slider from the select and exercise its range.
    await page.locator("#control-panel summary", { hasText: "Audio" }).first().click();
    const target = page.getByTestId("audio-slider-target");
    const firstKey = await target.locator("option").nth(1).getAttribute("value");
    expect(firstKey).toBeTruthy();
    await target.selectOption(firstKey!);
    // The same body also renders under the slider's own group; scope to the Audio panel copy.
    const minInput = page.getByTestId("audio-panel").getByTestId(`${firstKey}-mod-min`);
    await expect(minInput).toBeVisible();
    await minInput.fill("0.25");
    await expect(minInput).toHaveValue("0.25");
    await target.selectOption("");

    await page.getByTestId("motion-audio-toggle").click();
    await expect(status).toHaveText("Off");
  });
}

test("paused and empty worlds keep motion audio calm without NaN", async ({ page }) => {
  await page.goto("/?particles=128");
  await page.getByTestId("preset-select").waitFor();
  await page.locator("#control-panel summary", { hasText: "Motion audio" }).first().click();
  await page.getByTestId("motion-audio-toggle").click();
  const status = page.getByTestId("motion-audio-status");
  await expect(status).toContainText(/Active|Equilibrium/);

  // Paused simulation: the engine reports Paused instead of chasing motion that is not advancing.
  await page.locator("#control-panel summary", { hasText: "Settings" }).first().click();
  const play = page.getByTestId("play-toggle");
  await play.click();
  await expect(status).toContainText("Paused");
  await play.click();

  // Empty world: no groups at all. Voices drain to zero and the status stays finite.
  await page.evaluate(() => (window as unknown as { __lifesimPointerProbe?: (o: { particleCount: number }) => Promise<unknown> }).__lifesimPointerProbe?.({ particleCount: 0 }));
  await expect(status).not.toContainText("NaN");
  await expect
    .poll(async () => (await status.textContent()) ?? "", { timeout: 20_000 })
    .toMatch(/0\/\d+ voices|Equilibrium/);
});
