import { expect, test } from "@playwright/test";

test("region editor number fields keep typed drafts until Enter or blur and clamp committed values", async ({ page }) => {
  await page.goto("/?particles=2048");
  await expect(page.getByTestId("preset-select")).toBeVisible();
  await page.locator("#control-panel summary", { hasText: "World snapshots" }).click();

  const centerX = page.getByTestId("region-center-X");
  await expect(centerX).toBeVisible();

  // Clearing the field keeps an empty draft instead of snapping the value to 0.
  await centerX.click();
  await centerX.fill("");
  await expect(centerX).toHaveValue("");

  // Typing a negative decimal from empty and pressing Enter commits it verbatim.
  await centerX.pressSequentially("-0.35");
  await centerX.press("Enter");
  await expect(centerX).toHaveValue("-0.35");

  // Out-of-range values are clamped into the field's min/max on commit.
  await centerX.pressSequentially("Backspace", { delay: 0 });
  await centerX.fill("5");
  await centerX.press("Enter");
  await expect(centerX).toHaveValue("1");

  // Blur commits as well, and a cleared-then-blurred field reverts to the committed value.
  const radius = page.getByTestId("region-radius");
  await radius.fill("0.75");
  await radius.press("Tab");
  await expect(radius).toHaveValue("0.75");
  await radius.fill("");
  await radius.press("Tab");
  await expect(radius).toHaveValue("0.75");
});
