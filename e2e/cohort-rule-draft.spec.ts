import { expect, test } from "@playwright/test";

// The JSON coefficient draft must survive external rule updates (e.g. mutating the target rule
// from the same panel, or a preset switch) while the user has unsaved edits, and must still
// reset on a cohort switch.

test.beforeEach(async ({ page }) => {
  await page.goto("/?particles=2048");
  await expect(page.getByTestId("preset-select")).toBeVisible();
});

test("unsaved JSON draft edits survive external rule updates and reset on cohort switch", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "Cohort genotypes" }).click();
  const genotype = page.getByTestId("cohort-rule-panel");

  // Author a rule for cohort 1 so the traits section and the JSON draft have real content.
  await genotype.getByRole("button", { name: "Generate authored rule" }).click();
  await expect(genotype.getByTestId("cohort-traits")).toBeVisible();

  await genotype.locator("details", { hasText: "Advanced: rule coefficients" }).locator("summary").click();
  const textarea = genotype.getByLabel("Rule coefficients (JSON)");
  await expect(textarea).toBeVisible();

  // Invalid JSON that has not been applied: both the typed text and the error must persist.
  await textarea.fill("[not valid json]");
  await genotype.getByRole("button", { name: "Apply without reset" }).click();
  await expect(genotype.getByRole("alert")).toHaveText("Enter exactly 80 finite coefficients between -16 and 16.");

  // A trait toggle and a mutation change the stored rule while the textarea is dirty; the
  // typed text and the shown error stay untouched.
  await genotype.getByTestId("cohort-traits").getByRole("checkbox").first().check();
  await genotype.getByLabel("Seed", { exact: true }).fill("7");
  await genotype.getByRole("button", { name: "Mutate target" }).click();
  await expect(textarea).toHaveValue("[not valid json]");
  await expect(genotype.getByRole("alert")).toHaveText("Enter exactly 80 finite coefficients between -16 and 16.");

  // Switching the target cohort still resets the draft to the new cohort's saved rule.
  await genotype.getByLabel("Target", { exact: true }).selectOption({ label: "Cohort 2" });
  await expect(textarea).toHaveValue("");
  await expect(genotype.getByRole("alert")).toHaveCount(0);
});

test("unsaved JSON draft survives a preset switch that drops the authored rule", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "Cohort genotypes" }).click();
  const genotype = page.getByTestId("cohort-rule-panel");

  // Author a rule for cohort 1, then dirty the draft with text that was never applied.
  await genotype.getByRole("button", { name: "Generate authored rule" }).click();
  await expect(genotype.getByTestId("cohort-traits")).toBeVisible();
  await genotype.locator("details", { hasText: "Advanced: rule coefficients" }).locator("summary").click();
  const textarea = genotype.getByLabel("Rule coefficients (JSON)");
  await expect(textarea).toHaveValue(/^\[/);
  await textarea.fill("[not valid json]");

  // No curated preset ships cohort rules, so switching presets clears the stored rule for the
  // same target cohort from outside this panel; the dirty draft and its absent error stay.
  await page.getByTestId("preset-select").selectOption({ label: "Electric Current" });
  await expect(page.getByTestId("preset-select")).toHaveValue("file-electric-current-json");
  await expect(genotype.getByRole("button", { name: "Generate authored rule" })).toBeVisible();
  await expect(textarea).toHaveValue("[not valid json]");
});
