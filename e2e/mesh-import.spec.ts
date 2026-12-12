import { expect, test } from "@playwright/test";

// File-upload path for bounded mesh collision import: the hidden file input feeds a worker that
// voxelizes the mesh into editable solid boxes. Verified end to end in the browser (real GPU),
// complementing the unit tests in src/__tests__/meshCollision.test.ts.

test.beforeEach(async ({ page }) => {
  await page.goto("/?particles=512");
  await expect(page.getByTestId("preset-select")).toBeVisible();
});

async function openWorldForces(page: import("@playwright/test").Page) {
  await page.locator("#control-panel summary", { hasText: "World forces" }).click();
  const panel = page.getByTestId("world-force-panel");
  await expect(panel).toBeVisible();
  return panel;
}

test("uploading an OBJ converts it into collision boxes and selects the first one", async ({ page }) => {
  const panel = await openWorldForces(page);
  await expect(panel).toContainText("0 / 16 world objects");

  await panel.locator('input[type="file"]').setInputFiles("e2e/fixtures/tetra.obj");
  // The placement message is the only <p role="status">; slider outputs also carry role=status.
  await expect(panel.locator('p[role="status"]')).toHaveText(/Imported 4 triangles as [1-9]\d* collision boxes \(\d+³ grid\)\./, { timeout: 30_000 });

  // The import filled the free slots, opened the editor overlay and selected the new object.
  await expect(panel).toContainText(/[1-9]\d* \/ 16 world objects/);
  await expect(page.getByTestId("world-editor-checkbox")).toBeChecked();
  // A voxelized box world object exposes the half-size controls, proving the solid-box kind.
  await expect(panel.getByLabel("Half size X")).toBeVisible();
});

test("uploading a binary STL converts it into collision boxes", async ({ page }) => {
  const panel = await openWorldForces(page);
  await panel.locator('input[type="file"]').setInputFiles("e2e/fixtures/tetra.stl");
  await expect(panel.locator('p[role="status"]')).toHaveText(/Imported 4 triangles as [1-9]\d* collision boxes \(\d+³ grid\)\./, { timeout: 30_000 });
  await expect(panel).toContainText(/[1-9]\d* \/ 16 world objects/);
});

test("uploading an indexed GLB converts it into collision boxes", async ({ page }) => {
  const panel = await openWorldForces(page);
  await panel.locator('input[type="file"]').setInputFiles("e2e/fixtures/tetra.glb");
  await expect(panel.locator('p[role="status"]')).toHaveText(/Imported 4 triangles as [1-9]\d* collision boxes \(\d+³ grid\)\./, { timeout: 30_000 });
  await expect(panel).toContainText(/[1-9]\d* \/ 16 world objects/);
});

test("a mesh without triangles is rejected with a clear message", async ({ page }) => {
  const panel = await openWorldForces(page);
  await panel.locator('input[type="file"]').setInputFiles("e2e/fixtures/empty.obj");
  await expect(panel.locator('p[role="status"]')).toHaveText("Mesh contains no nondegenerate triangles", { timeout: 30_000 });
  await expect(panel).toContainText("0 / 16 world objects");
});
