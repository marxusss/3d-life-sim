# Interactive editor acceptance

This is a functional browser audit, not a visual quality certification. Run the new and existing browser tests against the exact candidate build.

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm exec playwright test e2e/world-editor.spec.ts e2e/interactivity.spec.ts --project=chromium
$env:LIFESIM_REAL_GPU = "1"
$env:LIFESIM_BROWSER = "msedge"
pnpm exec playwright test e2e/playback-webgpu.spec.ts --project=chromium-webgpu
```

On MAXPC verify the actual adapter is the RTX 5090, not a software or integrated adapter. Record the exact commit, device, browser, resolution and preset. Do not mark GPU tests passed if skipped. Use existing GPU benchmark for physical behavior and timing.

## Exploratory acceptance

- Start with default appearance, then inspect cohorts, switch tools, hide the panel and return to the original view.
- Create two portals, place them separately, link both directions, rotate them, disable one, then delete it. Verify the inspector and viewport agree.
- Drag objects, constrain movement, scale, rotate boxes, duplicate and cancel transforms. Confirm keyboard shortcuts do not affect text inputs.
- Paint and erase particles, change the cohort, generate and mutate a genotype, and compare its behavior without reset.
- Save the world, change objects and rules, restore the snapshot, and confirm the world is paused and its previous state is visible.
- Repeat at narrow/mobile viewport and desktop sizes; inspect clipping, contrast, focus, touch targets, panel scroll, tool feedback and visual hierarchy.
- With normal particle count, measure frame time and input-to-visible-response latency during editing; compare against the baseline with matching settings.

Capture failures with exact reproduction steps and screenshots; retain visual evidence only when needed. Automated control assertions cannot prove discoverability, visual quality or overall UX. No UX approval until an actual browser review has been completed.
