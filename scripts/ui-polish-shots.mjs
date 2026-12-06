// Baseline/after UI audit screenshots for the visual-polish task.
// Usage: node scripts/ui-polish-shots.mjs <prefix>
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const prefix = process.argv[2] ?? "before";
const outDir = `results/ui-polish`;
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: "msedge",
  args: ["--enable-unsafe-webgpu", "--enable-gpu", "--disable-software-rasterizer"]
});

const sizes = [
  ["desktop", { width: 1920, height: 1080 }],
  ["laptop", { width: 1280, height: 720 }]
];

for (const [name, viewport] of sizes) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4173/?particles=1024");
  await page.getByTestId("preset-select").waitFor();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${outDir}/${prefix}-${name}-default.png` });

  // Open the densest groups to expose hierarchy/spacing/overflow issues.
  for (const label of ["Settings", "World forces", "Particles", "Render"]) {
    const summary = page.locator("#control-panel summary", { hasText: label });
    if (await summary.count()) await summary.first().click();
  }
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${outDir}/${prefix}-${name}-groups.png` });

  // Back to the top with the pointer-tool and settings groups open.
  for (const label of ["Interact", "Settings"]) {
    const summary = page.locator("#control-panel summary", { hasText: label });
    if (await summary.count()) await summary.first().click();
  }
  await page.locator("#control-panel").evaluate(el => el.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${outDir}/${prefix}-${name}-top.png` });

  // Scroll the panel to its bottom to check overflow and the last groups.
  await page.locator("#control-panel").evaluate(el => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/${prefix}-${name}-bottom.png` });

  await context.close();
}

await browser.close();
console.log(`${prefix} shots done`);
