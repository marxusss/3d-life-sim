import { devices, expect, test } from "@playwright/test";

const { defaultBrowserType: _pixelBrowserType, ...pixel7 } = devices["Pixel 7"];

// Regression: opening the Evolution laboratory section (nested inside the control drawer)
// must grow the drawer's reachable scroll content, and every lab control must be reachable
// by scrolling - including a sibling-heavy drawer and the mobile drawer.
const openSections = async (page: import("@playwright/test").Page, labels: string[]) => {
  for (const label of labels) {
    const summary = page.locator("#control-panel summary", { hasText: label });
    if (await summary.count()) await summary.first().click();
  }
};

test.describe("evolution laboratory drawer scroll", () => {
  test("desktop: opening the lab increases reachable scroll content", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 720 });
    await page.goto("/?particles=1024");
    await page.getByTestId("preset-select").waitFor();
    await openSections(page, ["Settings", "Particles", "World forces"]);
    await page.locator("#control-panel summary", { hasText: "Evolution laboratory" }).first().click();

    const layout = await page.evaluate(() => {
      const panel = document.querySelector("#control-panel");
      if (!panel) throw new Error("control panel missing");
      const details = document.querySelector('[data-testid="evolution-lab"]')?.closest("details");
      if (!details) throw new Error("evolution laboratory section missing");
      const closedHeight = details.getBoundingClientRect().height;
      details.open = false;
      const closed = details.getBoundingClientRect().height;
      details.open = true;
      const open = details.getBoundingClientRect().height;
      return { scrollHeight: panel.scrollHeight, clientHeight: panel.clientHeight, added: open - closed };
    });

    // The drawer already scrolled at 720p; opening the section must add its height to the
    // scrollable content, not just move the existing scrollbar.
    expect(layout.scrollHeight).toBeGreaterThanOrEqual(layout.clientHeight + layout.added - 8);

    const reach = await page.evaluate(() => {
      const panel = document.querySelector("#control-panel");
      if (!panel) throw new Error("control panel missing");
      panel.scrollTop = panel.scrollHeight;
      const panelBox = panel.getBoundingClientRect();
      const run = document.querySelector('[data-testid="run-evolution-lab"]');
      const lastField = document.querySelector('[data-testid="lab-replenishment"]');
      const inside = (element: Element | null) => {
        if (!element) return false;
        const box = element.getBoundingClientRect();
        return box.bottom <= panelBox.bottom + 1 && box.top >= panelBox.top - 1;
      };
      return { runVisible: inside(run), lastFieldVisible: inside(lastField), scrollTop: panel.scrollTop };
    });
    expect(reach.runVisible).toBe(true);
    expect(reach.lastFieldVisible).toBe(true);
  });

});

test.describe("evolution laboratory drawer scroll (mobile)", () => {
  test.use(pixel7);

  test("opening the lab keeps every control reachable in the drawer", async ({ page }) => {
    await page.goto("/?particles=1024");
    await page.getByTestId("panel-toggle").tap();
    await page.locator("#control-panel summary", { hasText: "Evolution laboratory" }).first().click();

    const reach = await page.evaluate(() => {
      const panel = document.querySelector("#control-panel");
      if (!panel) throw new Error("control panel missing");
      panel.scrollTop = panel.scrollHeight;
      const panelBox = panel.getBoundingClientRect();
      const results: Record<string, boolean> = {};
      for (const testId of ["lab-seed", "lab-replenishment", "run-evolution-lab"]) {
        const element = document.querySelector(`[data-testid="${testId}"]`);
        const box = element?.getBoundingClientRect();
        results[testId] = !!box && box.bottom <= panelBox.bottom + 1 && box.top >= panelBox.top - 1;
      }
      return results;
    });
    for (const [testId, visible] of Object.entries(reach)) {
      expect(visible, `${testId} not reachable in the mobile drawer`).toBe(true);
    }
  });
});
