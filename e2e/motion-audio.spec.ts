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
  // Wait until the autosave debounce has actually persisted the snapshot (debounce is
  // autoSaveDebounceMs = 500, src/autoSave.ts:5) instead of guessing with a fixed
  // 1200 ms sleep before the reload restore path runs.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem("3d-life-sim.autosave.v1");
          if (!raw) return null;
          try {
            const ui = JSON.parse(raw)?.settings?.ui?.motionAudio;
            return ui ? `${ui.muted}/${ui.volume}` : null;
          } catch {
            return null;
          }
        }),
      { timeout: 10_000, message: "autosaved motion-audio snapshot" }
    )
    .toBe("true/0.35");
  await page.reload();
  await page.getByTestId("preset-select").waitFor();
  await page.locator("#control-panel summary", { hasText: "Motion audio" }).first().click();
  await expect(page.getByTestId("motion-audio-mute")).toBeChecked();
  await expect(page.getByTestId("motion-audio-volume")).toHaveValue("0.35");
});
