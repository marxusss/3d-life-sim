import { defineConfig, devices } from "@playwright/test";

const localBaseUrl = "http://127.0.0.1:4173";
const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL?.replace(/\/$/, "");
const realGpu = process.env.LIFESIM_REAL_GPU === "1";

// Specs that require a working WebGPU device ("*-webgpu" plus checkpoint-graph-reload,
// which captures rendered frames) run in the chromium-webgpu project below: without
// --enable-gpu, headless Chromium creates no adapter at all and those specs silently
// skip, so they must never run in the plain chromium project.
const webgpuSpecs = /(?:-webgpu|checkpoint-graph-reload)\.spec\.ts/;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? [["line"], ["html", { open: "never" }]] : "line",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: externalBaseUrl ?? localBaseUrl,
    actionTimeout: 15_000,
    permissions: ["microphone"],
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "retain-on-failure"
  },
  webServer: externalBaseUrl
    ? undefined
    : {
        command: "pnpm exec vite preview --host 127.0.0.1 --port 4173",
        url: localBaseUrl,
        // Never reuse: a stray dev server on this port would silently swap the
        // built dist for source, making the suite pass against the wrong artifact.
        reuseExistingServer: false,
        timeout: 30_000
      },
  projects: [
    {
      name: "chromium",
      // Device-requiring specs (webgpuSpecs) run in the chromium-webgpu project below;
      // software-rendered large desktop presets would make them unusably slow here.
      testIgnore: webgpuSpecs,
      use: {
        ...devices["Desktop Chrome"],
        ...(realGpu ? { channel: process.env.LIFESIM_BROWSER ?? "msedge" } : {}),
        launchOptions: {
          args: [
            "--enable-unsafe-webgpu",
            ...(realGpu ? ["--enable-gpu", "--disable-software-rasterizer"] : process.env.CI ? ["--use-webgpu-adapter=swiftshader"] : []),
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream"
          ]
        }
      }
    },
    {
      name: "chromium-webgpu",
      testMatch: webgpuSpecs,
      use: {
        ...devices["Desktop Chrome"],
        ...(realGpu ? { channel: process.env.LIFESIM_BROWSER ?? "msedge" } : {}),
        launchOptions: {
          args: [
            "--enable-unsafe-webgpu",
            // SwiftShader keeps the simulation test deterministic on GPU-less runners.
            "--enable-gpu",
            ...(realGpu ? ["--disable-software-rasterizer"] : ["--use-webgpu-adapter=swiftshader"]),
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream"
          ]
        }
      }
    }
  ]
});
