import { expect, test } from "@playwright/test";

test.setTimeout(180_000);

type PointerState = {
  tool: string;
  active: boolean;
  center: readonly [number, number, number] | null;
  strength: number;
  radius: number;
};

test.beforeEach(async ({ page }) => {
  await page.goto("/?particles=8192");
  await expect(page.getByTestId("preset-select")).toBeVisible();
});

test("keeps orbit as the default pointer tool", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "Interact" }).click();
  await expect(page.getByTestId("pointer-tool-orbit")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("pointer-strength-slider")).toHaveCount(0);
  await expect(page.getByTestId("pointer-tool-hint")).toHaveCount(0);

  const canvas = page.getByTestId("simulation-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // Wait for the pointer-state diagnostic hook to answer instead of a blind 80 ms sleep.
  await expect
    .poll(() => page.evaluate(() => {
      const read = (window as unknown as { __lifesimPointerState?: () => PointerState }).__lifesimPointerState;
      return read?.() ?? null;
    }), { timeout: 10_000 })
    .not.toBeNull();
  const state = await page.evaluate(() => {
    const read = (window as unknown as { __lifesimPointerState?: () => PointerState }).__lifesimPointerState;
    return read?.() ?? null;
  });
  await page.mouse.up();
  expect(state?.tool).toBe("orbit");
  expect(state?.active).toBe(false);
});

test("attract tool picks a 3D point and applies a GPU force", async ({ page }) => {
  const adapterAvailable = await page.evaluate(async () => {
    if (!navigator.gpu) return false;
    try {
      return Boolean(await navigator.gpu.requestAdapter());
    } catch {
      return false;
    }
  });
  test.skip(!adapterAvailable, "WebGPU adapter unavailable in this browser session");
  await page.waitForFunction(
    () => ((window as unknown as { __lifesimDiagnostics?: () => { live?: { timestep?: number } } }).__lifesimDiagnostics?.().live?.timestep ?? 0) > 0,
    null,
    { timeout: 90_000 }
  );
  await page.locator("#control-panel summary", { hasText: "Interact" }).click();
  const tool = page.getByTestId("pointer-tool-attract");
  await tool.click();
  await expect(tool).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("pointer-tool-hint")).toContainText("Attract");
  await expect(page.getByTestId("pointer-tool-hint")).toContainText("pull particles");
  await expect(page.getByTestId("pointer-strength-slider")).toHaveValue("0.6");
  await expect(page.getByTestId("pointer-radius-slider")).toHaveValue("0.28");

  const canvas = page.getByTestId("simulation-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => {
    const read = (window as unknown as { __lifesimPointerState?: () => PointerState }).__lifesimPointerState;
    return read?.().active ?? false;
  })).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const read = (window as unknown as { __lifesimPointerState?: () => PointerState }).__lifesimPointerState;
    return read?.().center ?? null;
  }), { timeout: 10_000 }).not.toBeNull();
  const held = await page.evaluate(() => {
    const read = (window as unknown as { __lifesimPointerState?: () => PointerState }).__lifesimPointerState;
    return read?.() ?? null;
  });
  // Keep the pointer held while the simulation demonstrably advances at least one more
  // frame (was a blind 350 ms hold), so the release assertion below always runs against
  // a live render loop.
  const readFrames = () => page.evaluate(() => (window as unknown as { __lifesimDiagnostics?: () => { frames?: number } }).__lifesimDiagnostics?.().frames ?? 0);
  const framesBeforeRelease = await readFrames();
  await expect.poll(readFrames, { timeout: 10_000 }).toBeGreaterThan(framesBeforeRelease);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => {
    const read = (window as unknown as { __lifesimPointerState?: () => PointerState }).__lifesimPointerState;
    return read?.().active ?? true;
  })).toBe(false);

  expect(held?.tool).toBe("attract");
  expect(held?.center?.every((value) => Number.isFinite(value))).toBe(true);
  expect(held?.strength).toBeCloseTo(0.6, 5);
  expect(held?.radius).toBeCloseTo(0.28, 5);

  const probe = await page.evaluate(async () => {
    const fn = (window as unknown as {
      __lifesimPointerProbe?: (options: {
        tool: string;
        center: [number, number, number];
        strength: number;
        radius: number;
        steps: number;
        particleCount: number;
      }) => Promise<{
        tool: string;
        meanRadiusBefore: number;
        meanRadiusAfter: number;
        brushMeanRadiusBefore: number;
        brushMeanRadiusAfter: number;
        brushSampleCount: number;
        movedParticles: number;
        sampleCount: number;
      } | null>;
    }).__lifesimPointerProbe;
    return fn ? fn({ tool: "attract", center: [0, 0, 0], strength: 2, radius: 1, steps: 12, particleCount: 8192 }) : null;
  });
  expect(probe).not.toBeNull();
  if (!probe) return;
  expect(probe.sampleCount).toBeGreaterThan(0);
  expect(probe.brushSampleCount).toBeGreaterThan(0);
  expect(probe.movedParticles).toBeGreaterThan(0);
  expect(probe.brushMeanRadiusAfter).toBeLessThan(probe.brushMeanRadiusBefore);
});

test("switching back to orbit removes the brush hint", async ({ page }) => {
  await page.locator("#control-panel summary", { hasText: "Interact" }).click();
  await page.getByTestId("pointer-tool-attract").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("pointer-tool-hint")).toBeVisible();
  await page.getByTestId("pointer-tool-orbit").click();
  await expect(page.getByTestId("pointer-tool-orbit")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("pointer-tool-hint")).toHaveCount(0);
});
