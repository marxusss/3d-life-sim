import { devices, expect, test, type Page } from "@playwright/test";

// src/mobileLaunch.ts promises "Explicit ?particles= still wins" over the ~200K mobile preset
// cap (mobileMaxParticles = round(200000 / 1024) * 1024 = 199680). The cockpit suite in
// mobile.spec.ts only ever loads ?particles=16384 -- below the cap -- so no existing test
// distinguishes "the cap applies to presets" from "an explicit launch param survives the
// capped preset". These two cases pin that contract on a Pixel 7 profile.

type Profile = { liveConfig: { particleCount: number } };

async function readProfile(page: Page): Promise<Profile> {
  return JSON.parse(await page.getByTestId("profile-json").innerText());
}

// defaultBrowserType cannot be overridden inside a describe group (it would force a
// new worker); the suite already runs on chromium, so drop it from the descriptor.
const { defaultBrowserType: _pixelBrowserType, ...pixel7 } = devices["Pixel 7"];

test.describe("mobile explicit ?particles= overrides", () => {
  test.use(pixel7);

  test("an explicit below-cap ?particles= survives the mobile preset cap", async ({ page }) => {
    await page.goto("/?particles=4096");
    await expect(page.locator("main.app-shell")).toHaveClass(/is-mobile/);
    await expect(page.getByTestId("viewport-band")).toBeVisible();
    await expect.poll(async () => (await readProfile(page)).liveConfig.particleCount).toBe(4096);
  });

  // Characterization, not endorsement. CURRENT behavior: an explicit launch param bypasses the
  // mobile cap entirely -- createInitialLiveState applies ?particles= through clampParticleCount
  // (src/particleLimits.ts) with no mobile clamp, and applyLaunchOverrides re-applies it on top
  // of the capped preset in App.tsx. Whether an explicit share-link param SHOULD bypass the
  // touch-device safety cap is an open product question; this test documents today's contract so
  // a future decision change shows up as a visible, deliberate test edit rather than a surprise.
  test("characterization: an explicit above-cap ?particles= currently bypasses the mobile cap", async ({ page }) => {
    await page.goto("/?particles=262144"); // 256 * 1024, above the 199680 cap and an exact step multiple
    await expect(page.locator("main.app-shell")).toHaveClass(/is-mobile/);
    await expect(page.getByTestId("viewport-band")).toBeVisible();
    await expect.poll(async () => (await readProfile(page)).liveConfig.particleCount).toBe(262144);
  });
});
