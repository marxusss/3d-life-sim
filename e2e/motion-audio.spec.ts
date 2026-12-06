import { expect, test } from "@playwright/test";

// The motion-audio panel is an opt-in synth UI: gesture-gated engine, persisted mute/volume,
// and a status line that reports the engine's equilibrium/voice state.
test("motion audio opt-in starts the synth and reports engine state", async ({ page }) => {
  await page.goto("/?particles=1024");
  await page.getByTestId("preset-select").waitFor();
  await page.locator("#control-panel summary", { hasText: "Motion audio" }).first().click();

  await expect(page.getByTestId("motion-audio-status")).toHaveText("Off");
  await page.getByTestId("motion-audio-toggle").click();
  await expect(page.getByTestId("motion-audio-toggle")).toHaveText("Stop motion audio");
  await expect(page.getByTestId("motion-audio-status")).toContainText(/Active|Equilibrium|Paused/);
  // Telemetry loop publishes the engine's voice budget into the status line.
  await expect(page.getByTestId("motion-audio-status")).toContainText(/\d\/\d+ voices/);

  await page.getByTestId("motion-audio-mute").check();
  await expect(page.getByTestId("motion-audio-mute")).toBeChecked();
  const volume = page.getByTestId("motion-audio-volume");
  await volume.fill("0.4");
  await expect(volume).toHaveValue("0.4");

  await page.getByTestId("motion-audio-toggle").click();
  await expect(page.getByTestId("motion-audio-status")).toHaveText("Off");
});

test("motion audio mute and volume survive a reload", async ({ page }) => {
  await page.goto("/?particles=1024");
  await page.getByTestId("preset-select").waitFor();
  await page.locator("#control-panel summary", { hasText: "Motion audio" }).first().click();
  await page.getByTestId("motion-audio-mute").check();
  await page.getByTestId("motion-audio-volume").fill("0.35");
  // Let the autosave debounce write the UI snapshot before the reload restore path runs.
  await page.waitForTimeout(1200);
  await page.reload();
  await page.getByTestId("preset-select").waitFor();
  await page.locator("#control-panel summary", { hasText: "Motion audio" }).first().click();
  await expect(page.getByTestId("motion-audio-mute")).toBeChecked();
  await expect(page.getByTestId("motion-audio-volume")).toHaveValue("0.35");
});
