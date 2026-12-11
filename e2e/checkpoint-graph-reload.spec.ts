import { expect, test, type Page } from "@playwright/test";

// Browser-reload persistence for the checkpoint branch graph: capture + automatic structural
// edits build a graph, "Export checkpoint graph" writes the versioned binary archive, a full
// page reload discards all in-memory state, and "Import checkpoint graph" must restore the
// graph so its checkpoints stay selectable and restorable. The renderer can report a transient
// "busy" while startup frames are still compiling, so every status-producing click retries.

async function clickUntilStatus(page: Page, testid: string, expected: string, timeoutMs = 25_000) {
  const status = page.getByTestId("world-status");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // Read before clicking: a click while busy is ignored, and clicking again after success
    // would overwrite the settled status (and, for captures, burn history slots).
    const text = await status.innerText();
    if (text === expected) return;
    if (text !== "Processing world…") {
      await page.getByTestId(testid).click();
      await page.waitForTimeout(300);
    } else {
      await page.waitForTimeout(200);
}
  }
  await expect(status).toHaveText(expected);
}

test("the checkpoint graph survives a browser reload through the exported archive", async ({ page }) => {
  await page.goto("/?particles=512");
  await expect(page.getByTestId("preset-select")).toBeVisible();
  const profile = JSON.parse(await page.getByTestId("profile-json").innerText());
  if (!profile.webgpu?.deviceOk && process.env.LIFESIM_REAL_GPU !== "1") {
    test.skip(true, "No usable WebGPU device in this browser.");
  }

  await page.locator("#control-panel summary", { hasText: "World snapshots" }).click();
  await page.locator("#control-panel summary", { hasText: "World forces" }).click();

  // One manual checkpoint, then one automatic before/after pair from a structural world-object
  // edit (ED1). Each click that loses the renderer race is retried; a retry adds another force,
  // which is fine because the assertions only compare counts before export and after import.
  await clickUntilStatus(page, "checkpoint-capture", "Checkpoint captured");
  const options = page.getByTestId("checkpoint-select").locator("option");
  await expect.poll(async () => {
    if ((await options.count()) <= 2) {
      await page.getByTestId("add-force-attract").click().catch(() => {});
    }
    return options.count();
  }, { timeout: 25_000 }).toBeGreaterThan(2);
  const beforeExport = await options.count();

  const downloadPromise = page.waitForEvent("download");
  await clickUntilStatus(page, "checkpoint-export-graph", "Checkpoint graph exported");
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("world-checkpoints.lifesim-branches");
  const archivePath = await download.path();
  expect(archivePath).toBeTruthy();

  // A full reload drops every in-memory graph; the archive is the only persistence.
  await page.reload();
  await expect(page.getByTestId("preset-select")).toBeVisible();
  await page.locator("#control-panel summary", { hasText: "World snapshots" }).click();
  await expect(page.getByTestId("checkpoint-export-graph")).toBeDisabled();

  const status = page.getByTestId("world-status");
  const importDeadline = Date.now() + 25_000;
  while (Date.now() < importDeadline) {
    const text = await status.innerText();
    if (text === "Checkpoint graph imported") break;
    if (text !== "Processing world…") {
      await page.getByTestId("checkpoint-graph-file").setInputFiles(archivePath!);
      await page.waitForTimeout(300);
    } else {
      await page.waitForTimeout(200);
    }
  }
  await expect(status).toHaveText("Checkpoint graph imported");
  await expect(page.getByTestId("checkpoint-export-graph")).toBeEnabled();

  // The restored graph keeps its size and stays operable: select and restore a checkpoint.
  const afterImport = await page.getByTestId("checkpoint-select").locator("option").count();
  expect(afterImport, "the imported graph restores every checkpoint").toBe(beforeExport);
  await page.getByTestId("checkpoint-select").selectOption({ index: 1 });
  await clickUntilStatus(page, "checkpoint-restore", "Checkpoint restored (paused)");
});

// Capture checkpoints until the select lists optionCount entries (plus the placeholder option).
// Manual captures are the only source here; a click that loses the renderer race is retried.
async function captureUntil(page: Page, optionCount: number) {
  const options = page.getByTestId("checkpoint-select").locator("option");
  const status = page.getByTestId("world-status");
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if ((await options.count()) >= optionCount) return;
    if ((await status.innerText()) !== "Processing world…") {
      await page.getByTestId("checkpoint-capture").click().catch(() => {});
    }
    await page.waitForTimeout(300);
  }
  await expect.poll(async () => (await options.count())).toBeGreaterThanOrEqual(optionCount);
}

test("Clear history asks for confirmation and only clears the graph on accept", async ({ page }) => {
  await page.goto("/?particles=512");
  await expect(page.getByTestId("preset-select")).toBeVisible();
  const profile = JSON.parse(await page.getByTestId("profile-json").innerText());
  if (!profile.webgpu?.deviceOk && process.env.LIFESIM_REAL_GPU !== "1") {
    test.skip(true, "No usable WebGPU device in this browser.");
  }

  await page.locator("#control-panel summary", { hasText: "World snapshots" }).click();
  await captureUntil(page, 3); // two manual checkpoints plus the placeholder option

  // Declined confirmation: the dialog is dismissed and nothing is lost.
  page.once("dialog", dialog => void dialog.dismiss());
  await page.getByTestId("checkpoint-clear-history").click();
  await expect(page.getByTestId("world-status")).not.toHaveText("Checkpoint history cleared");
  await expect(page.getByTestId("checkpoint-select").locator("option")).toHaveCount(3);
  await expect(page.getByTestId("checkpoint-clear-history")).toBeEnabled();

  // Accepted confirmation: the whole graph is cleared.
  page.once("dialog", dialog => void dialog.accept());
  await page.getByTestId("checkpoint-clear-history").click();
  await expect(page.getByTestId("world-status")).toHaveText("Checkpoint history cleared");
  await expect(page.getByTestId("checkpoint-select")).toBeDisabled();
  await expect(page.getByTestId("checkpoint-clear-history")).toBeDisabled();
});
