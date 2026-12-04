import { defineConfig, devices } from "@playwright/test";

const localBaseUrl = "http://127.0.0.1:4173";
const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL?.replace(/\/$/, "");
const realGpu = process.env.LIFESIM_REAL_GPU === "1";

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
      // Tests that need a working WebGPU device run in the chromium-webgpu project below;
      // headless Chromium only creates a device with --enable-gpu, which makes the large
      // desktop presets unusably slow in software rendering.
      testIgnore: /playback-webgpu\.spec\.ts/,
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
      testMatch: /playback-webgpu\.spec\.ts/,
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
