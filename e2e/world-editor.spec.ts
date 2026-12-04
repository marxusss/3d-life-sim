import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/?particles=2048");
  await expect(page.getByTestId("preset-select")).toBeVisible();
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
