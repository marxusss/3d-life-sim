import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";

async function centerOf(handle: Locator) {
  const box = await handle.boundingBox();
  if (!box) throw new Error("Expected a visible world object handle");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?particles=2048");
  await expect(page.getByTestId("preset-select")).toBeVisible();
});

test("the selected move handle drags in the view plane even over another object", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "World forces" }).click();
  await page.getByTestId("add-force-attract").click();
  const selection = page.getByTestId("world-force-select");
  const first = await selection.inputValue();
  await page.getByTestId("add-force-repel").click();
  const second = await selection.inputValue();
  expect(second).not.toBe(first);
  await selection.selectOption(first);

  const overlay = page.getByTestId("world-object-overlay");
  const marker = overlay.getByTestId(`world-force-marker-${first}`);
  const otherMarker = overlay.getByTestId(`world-force-marker-${second}`);
  const initial = await centerOf(marker);
  const overlap = await centerOf(otherMarker);
  expect(Math.hypot(initial.x - overlap.x, initial.y - overlap.y)).toBeLessThan(1);
  const grab = { x: initial.x + 4, y: initial.y + 3 };
  const delta = { x: -46, y: 34 };
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await expect(overlay.getByText("move · Enter confirm · Esc cancel", { exact: true })).toBeVisible();
  await expect(selection).toHaveValue(first);
  expect(await centerOf(marker)).toEqual(initial);

  await page.mouse.move(grab.x + delta.x, grab.y + delta.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => {
    const moved = await centerOf(marker);
    return Math.hypot(moved.x - initial.x - delta.x, moved.y - initial.y - delta.y);
  }).toBeLessThan(2);
  expect(await centerOf(otherMarker)).toEqual(overlap);

  const panel = page.getByTestId("world-force-panel");
  const [x, y, z] = ["X", "Y", "Z"].map(axis => panel.getByRole("slider", { name: new RegExp(`^${axis}\\b`) }));
  const [beforeX, beforeY, beforeZ] = await Promise.all([x.inputValue(), y.inputValue(), z.inputValue()]);
  const center = await centerOf(marker);
  const tip = await centerOf(overlay.getByTestId("world-axis-x").locator("circle"));
  const length = Math.hypot(tip.x - center.x, tip.y - center.y);
  await page.mouse.move(tip.x, tip.y);
  await page.mouse.down();
  await expect(overlay.getByText("move X · Enter confirm · Esc cancel", { exact: true })).toBeVisible();
  await page.mouse.move(tip.x + 24 * (tip.x - center.x) / length, tip.y + 24 * (tip.y - center.y) / length, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Number(await x.inputValue())).toBeGreaterThan(Number(beforeX) + 0.03);
  await expect(y).toHaveValue(beforeY);
  await expect(z).toHaveValue(beforeZ);
});

test("portal selection, linking, disabling and deletion agree with the editor", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "World forces" }).click();
  await page.getByTestId("add-force-portal").click();
  const selection = page.getByTestId("world-force-select");
  const first = await selection.inputValue();
  await expect(page.getByTestId("world-editor-checkbox")).toBeChecked();
  await expect(page.getByTestId("portal-link-status")).toHaveText("Inactive: choose a destination portal.");
  await page.getByTestId("add-force-portal").click();
  const second = await selection.inputValue();
  expect(second).not.toBe(first);
  await page.getByLabel("Destination", { exact: true }).selectOption(first);
  await expect(page.getByTestId("portal-link-status")).toHaveText("Linked in one direction.");
  await page.getByLabel("Allowed cohort").selectOption({ label: "Cohort 1" });
  await expect(page.getByLabel("Allowed cohort")).toHaveValue("0");
  await selection.selectOption(first);
  await page.getByLabel("Destination", { exact: true }).selectOption(second);
  await expect(page.getByTestId("portal-link-status")).toHaveText("Linked in both directions.");
  await selection.selectOption(second);
  await page.getByTestId("world-force-panel").getByLabel("Enabled", { exact: true }).uncheck();
  await selection.selectOption(first);
  await expect(page.getByTestId("portal-link-status")).toHaveText("Inactive: destination is disabled.");
  await selection.selectOption(second);
  await page.getByTestId("delete-world-force").click();
  await expect(selection).toHaveValue(first);
  await expect(page.getByLabel("Destination", { exact: true })).toHaveValue("");
  await expect(page.getByTestId("portal-link-status")).toHaveText("Inactive: choose a destination portal.");
});

test("cohort inspection, painting, barriers and genotypes share displayed cohort identities", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "Interact" }).click();
  await page.getByTestId("inspection-mode-checkbox").check();
  await page.getByTestId("inspection-cohort-select").selectOption({ label: "Cohort 1" });
  await page.getByTestId("pointer-tool-paint-particles").click();
  await page.getByTestId("paint-cohort-select").selectOption({ label: "Cohort 1" });
  await expect(page.getByTestId("paint-cohort-select")).toHaveValue("0");
  await page.locator("#control-panel summary", { hasText: "Cohort genotypes" }).click();
  const genotype = page.getByTestId("cohort-rule-panel");
  await expect(genotype.getByLabel("Target", { exact: true })).toHaveValue("0");
  await genotype.getByRole("button", { name: "Generate authored rule" }).click();
  await expect(genotype.getByTestId("cohort-traits")).toBeVisible();
  await genotype.getByRole("button", { name: "Revert to inherited rule" }).click();
  await expect(genotype.getByTestId("cohort-traits")).toHaveCount(0);
  await page.locator("#control-panel summary", { hasText: "World forces" }).click();
  await page.getByTestId("add-force-cohort-barrier").click();
  await page.getByLabel("Blocked cohort").selectOption({ label: "Cohort 1" });
  await expect(page.getByLabel("Blocked cohort")).toHaveValue("0");
  await page.getByTestId("add-force-emitter").click();
  await expect(page.getByLabel("Emitted cohort")).toHaveValue("0");
  await expect(page.getByText("Inactive: increase emission probability to emit particles.")).toBeVisible();
});


test("editor controls fit the mobile drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const toggle = page.getByTestId("panel-toggle");
  if (await page.locator("main.app-shell").evaluate(el => el.classList.contains("panel-collapsed"))) await toggle.click();
  await page.locator("#control-panel summary", { hasText: "World forces" }).click();
  await page.getByTestId("add-force-portal").click();
  await page.locator("#control-panel summary", { hasText: "Interact" }).click();
  await page.getByTestId("pointer-tool-paint-particles").click();
  const panel = page.locator("#control-panel");
  await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
});
