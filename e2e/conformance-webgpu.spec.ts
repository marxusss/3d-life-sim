import { expect, test } from "@playwright/test";

// GPU conformance contract: the app shell must report a passing WebGPU 3D compute
// conformance run (runWebGpuComputeConformance in src/gpuSim3d.ts, surfaced through
// window.__lifesimDiagnostics().conformance.webgpuCompute3d in src/App.tsx). This spec
// is routed to the chromium-webgpu project, which always provides an adapter
// (real GPU or SwiftShader), so a false result is a genuine failure, not a skip.
test("boot diagnostics report a passing WebGPU 3D compute conformance run", async ({ page }) => {
  await page.goto("/?particles=256");
  await expect(page.getByTestId("preset-select")).toBeVisible();
  await expect
    .poll(
      async () =>
        page.evaluate(
          () =>
            (window as unknown as {
              __lifesimDiagnostics?: () => { conformance?: Record<string, unknown> };
            }).__lifesimDiagnostics?.().conformance?.webgpuCompute3d ?? null
        ),
      { timeout: 60_000, message: "conformance.webgpuCompute3d" }
    )
    .toBe(true);
});
