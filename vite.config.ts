import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";

// React Fast Refresh preserves App's refs, including its long-lived WebGPU renderer. Reload on
// renderer and GPU helper edits so the next frame uses a fresh renderer instance and pipelines.
const rendererRuntimeFiles = [
  "/src/gpuSim3d.ts",
  "/src/realtimeGpuSim3d.ts",
  "/src/renderTarget.ts",
  "/src/webgpu.ts",
  "/src/webgpuCanvas.ts"
];

const rendererRuntimeHmr: Plugin = {
  name: "renderer-runtime-hmr",
  apply: "serve",
  handleHotUpdate({ file, server }) {
    const normalizedFile = file.replace(/\\/g, "/");
    if (!rendererRuntimeFiles.some((runtimeFile) => normalizedFile.endsWith(runtimeFile))) return;

    server.ws.send({ type: "full-reload" });
    return [];
  }
};

export default defineConfig({
  plugins: [react(), rendererRuntimeHmr],
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "scripts/**/*.test.mjs"]
  },
  server: {
    host: "127.0.0.1",
    port: 6197,
    strictPort: true
  }
});
