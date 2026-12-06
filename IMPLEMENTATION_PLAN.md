# Artificial-life sandbox: implementation plan

## Objective

Preserve the current beautiful render mode and develop an interactive, editable artificial-life world for a single experienced user. Maximize verified performance on the RTX 5090, regardless of implementation effort. Do not replace the rendering or physics implementation merely because it is browser-based.

## Performance workstream

- Record the exact baseline commit, adapter/backend, GPU/driver, browser, seed, simulation configuration, resolution, particle count and render settings on the AllLocalAllAI Windows runner labelled maxpc. Require real RTX 5090 hardware, never SwiftShader. Keep isolated workspaces; do not interfere with unrelated runs.
- Record raw repeated samples and median/p95 frame time, GPU pass timings, steps/second, particles updated/second, input-to-visible-response latency, memory allocation and initialization time. Measure steady state and interaction, with rendering enabled and with simulation-only timing. Use representative beautiful presets and varied dense/sparse worlds, particle counts and grid resolutions. Save machine-readable results with code SHA and configuration.
- First measure existing switches (field texture sensing, spatial sorting, splat prepass, compute splat, pipeline compilation). Establish actual default values and effective backend support. Never compare a software fallback to real hardware.
- Implement new experiments behind independent flags: multidimensional/chunked volume clears; device-limit-aware allocation; buffer reuse and lazy allocation; memory layout and coalescing; workgroup size; deposition/atomic contention; field/sensor sampling; dispatch and bind-group overhead; simulation/render cadence; GPU-side picking/selection; rendering and zoom quality. Compare each against the same baseline, then combine compatible winners and remeasure. Separate quality-changing variants from equivalent work. Use deterministic checkpoints where supported and numerical tolerances and visual/motion comparisons where not. Reject regressions and report negative results.
- Profile before refactoring hot code. Incrementally split App.tsx and realtimeGpuSim3d.ts into UI state/input, configuration, GPU resources, simulation passes, field, particle rendering, postprocessing and WGSL modules when needed for safe changes. Preserve defaults and existing behavior. Audit substantive tests rather than relying on source-string assertions.
- Once WebGPU is optimized, compare matched native Vulkan/D3D12/CUDA implementations on the same GPU and workloads. Native migration is acceptable only if measured benefit justifies it; do not assume a particular API wins.

## Phase 1: see and understand the world

- Preserve current beauty mode as the default; add a separate inspection mode. Color by stable species/cohort/genotype, isolate or highlight selected individuals/populations, dim/desaturate/hide others, show particle markers and readable zoom, optional trails, density, sensors and velocity overlays.
- Improve zoom quality without altering the default aesthetic; compare splat size, sampling, render scaling, aliasing and camera behavior. Avoid cosmetic changes that conceal physics.
- GPU picking of a visible particle using depth and a small readback; support inspect, pin, follow and brush/region selection. Inspect stable particle identity, cohort, effective behavior rule, energy and motion. Account for GPU sorting and respawns.
- Measure and make existing energy, resource drainage, predator/prey, mutation, sensor and trail settings observable. Add state/field probes, controlled comparison scenes and numerical behavior evidence. Fix ineffective controls based on measured behavior, not stronger arbitrary constants.
- Save/load actual world checkpoints (particle IDs/state, fields, rules, time, seed, world objects and relevant settings); support pause, step, undo/redo, restore, branching and reproducible replay. Use binary storage/IndexedDB or local files rather than localStorage for large states.

## Phase 2: direct world interaction

- Particle paint, erase, select, move, duplicate, recolor and inject chosen species. Brush radius, depth, falloff and strength; camera-relative or world-space positioning. True particle creation/removal requires active-count/pool architecture rather than merely reseeding fixed slots.
- Paint/erase chemical trails and separate pheromone channels; inspect sensor response in real time.
- Persistent editable attractors, repulsors, vortices, emitters, absorbers, nutrients, hazards, mutagens, viscosity and sticky regions.
- World editor with familiar Blender-style selection, G/R/S transforms, axis constraints, duplication and delete, plus simple gizmos. Avoid building a full mesh modeler or three-plane editor. Use primitive SDFs and transformed objects; import GLB/OBJ/STL with a bounded voxel/SDF conversion. Render geometry optionally, independently of its physical effect.
- Solid and permeable obstacles, walls, tunnels, selective species barriers, selective portals with paired transforms and cooldown to avoid immediate loops. Support attraction/repulsion to surfaces, adhesion, absorption, emission, nutrient, mutagenic and viscous materials. Test containment, collisions, tunneling, portal reentry and species filtering.
- Regional physics and local time scaling (define field coupling and boundary behavior explicitly); freeze/slow/accelerate selected regions. Cluster selection/manipulation and duplication.

## Phase 3: evolution

- Independent species/genotype rules, sensor/trail parameters and colors. Stable lineage IDs and a GPU-efficient rule table. Select a particle or formation, recover its actual effective rule, clone, mutate, breed and introduce variants without restarting the world. Review upstream Fluoddity/Web selection and mutation algorithms and licenses.
- Evolution laboratory with seeded side-by-side mutations, checkpoints and selection. Keep beauty and analysis modes independently configurable.
- Resource fields and metabolism with observable energy, consumption and replenishment; meaningful hunter/prey behavior. Reproduction, death, inheritance and natural selection; bounded populations, resource accounting and lineage tracking. Avoid presenting deterministic cohort perturbations or fixed-slot recycling as genetic evolution.
- Multiple pheromone channels; trail attraction/avoidance; sensor adaptation and short-term memory; energy-dependent behavior; adhesion and elastic bonds; differentiation; dormancy; environmental cycles; selective permeability. Isolate features and expose useful controls rather than arbitrary coupled knobs.
- Track populations, births/deaths, lineage changes and resource distributions; enable experimentation rather than impose gameplay objectives.

## Delivery gates

Direct commits to main are authorized; do not open PRs unless required. Keep changes small and reversible; preserve existing visual defaults. Start with the benchmark harness and baseline, then measure independent and combined experiments. Do not claim performance gains until runner evidence is available. Store compact JSON evidence, not large unnecessary captures. Keep existing runner workloads intact. Record outstanding limitations and next experiments in the repository.

## Performance control audit

- Sweep controls individually across representative scenes and both paused rendering and active simulation. Record paired/reversed trials, full GPU queue wait, CPU frame time, medians and p95. Compare dense/sparse worlds and zoom/resolution separately. Avoid interpreting FPS capped by display cadence as throughput.
- Prioritize velocity stretch, particle size/coverage, density gating, support compaction, depth of field, ray steps/resolution, fog scale, bloom, and simulation deposit/sensor cost. Track actual selected render path and active features.
- Velocity stretch candidate: conservative scanline clipping of rotated compute splats, preserving the original per-pixel coverage test and all color/antialias math. Keep disabled until image equivalence and GPU timing are established. Compare classic/prepared/compute/scanline modes.

### Implemented world-force foundation

Persistent attract, repel and vortex objects now use a bounded uniform list (16 objects initially), with position/radius/strength/type/enable, duplicate and delete controls. Stored in world configuration and snapshots. This is a numerical editor, not yet the Blender-style gizmo or SDF editor. No force work executes when the active count is zero; performance still requires measurement.

### Particle-pool editing foundation

Negative cohort marks an inactive slot; erase deactivates rather than reseeding, paint activates vacant slots in a chosen cohort, and the next-reset population fraction reserves capacity. All simulation deposit and particle-update paths, render splats, density, support, ribbons and picking exclude inactive slots. The original 32-byte particle layout is retained. Capacity remains fixed, active-count compaction and unique per-lifetime identities are future work. Brush actions require stepping; trail history decays naturally. Verification pending.

### World editor viewport foundation

Optional world-space sphere wireframes, selectable markers, axis translation handles, G/S with X/Y/Z constraints for translation, Shift+D duplication, Delete, and confirm/cancel. The overlay is separate from beauty rendering and has no per-particle shader cost. Spherical forces have no meaningful rotation; rotation and nonuniform scale are deferred until non-spherical geometry. No claim of hardware verification yet.

### Solid object foundation

Solid sphere and oriented box objects share the world-object configuration and uniform list. Analytic sphere intersection and local-space slab intersection test the ordinary movement segment; endpoint penetration is projected out and inward velocity is reflected according to restitution. Box half extents and rotation are editable and rendered as wireframes. Initial seeding, hazard/respawn, painting, wrapping and overlapping solids still need dedicated collision tests and resolution; geometry is not yet a mesh/SDF import pipeline. Fog audit records unavailable display modes rather than timing out. Defaults unchanged.

### Solid collision lifecycle

Normal integration now checks the earliest swept contact, then resolves endpoint overlaps after the domain boundary operation. GPU initialization and reset/morph use bounded four-pass penetration resolution, and paint/reseed brush candidates inside solids are rejected. If a trapped particle cannot be projected free, retain its previous position when valid; otherwise deactivate the slot. This is a conservative bounded solver, not a full rigid-body contact manifold or arbitrary mesh collision solver. Solid count gates collision work independently of force-only worlds.

### Regional materials foundation

Sphere/box regions support permeable markers (no physical effect), nutrient injection into shared trail density, stochastic particle absorption and trail draining, viscosity, and displacement adhesion. Field and motion material counts gate their respective loops; default worlds skip both. Nutrient is not yet a separately conserved resource; sticky is not a persistent contact bond. Region coefficients and particle/voxel costs require GPU tests. All object kinds retain the shared 16-object capacity.

### Cohort-selective barriers

Sphere or oriented box barriers block a single zero-based cohort (0–127) and allow every other cohort through. The existing solid solver checks the cohort during GPU initialization, reset, morph, swept movement, endpoint projection and paint/reseed placement. The existing uniform padding word stores the cohort index; no per-particle storage increase. These are cohort filters, not independent genotype filters; shared field transport is unaffected. GPU verification is pending.

### Paired directional portals

Oriented box endpoints link by persistent ID; disabled, missing and self targets cannot transport. Each entrance can allow all cohorts or one cohort. A front-face segment crossing maps aperture coordinates and velocity through the linked endpoint, exits facing outward, and permits at most one traversal per step. Destinations outside the domain, inside blocking solids or overlapping other endpoints are rejected. The geometric exit offset and front-face direction prevent a same-step loop; a multi-step timed cooldown is not yet implemented. The shared field does not teleport. Added packing and seeded GPU regression tests; hardware verification pending.

### Regional particle time rate

Sphere/box time regions use a 0–2 multiplier, evaluated at the start of each particle step. Overlap multiplies rates with a final 2× cap; zero freezes integration and preserves stored velocity, with solid containment still enforced. The local interval scales motion, time-scaled forces, hazard and metabolism probability, and approximates discrete steering impulses. Shared trail/ecology diffusion and deposition remain at world time; the global seed/timestep and editor operations do not change. Faster regions do not perform additional substeps, so this is not an exact independent-clock simulation; negative-drag sign flips and threshold recycle are discrete. Neutral/disabled regions are omitted from the packed list. Added uniform and deterministic GPU displacement tests. Hardware verification pending.

### Persistent particle sources and hazards

Sphere/box emitters activate vacant slots with an editable cohort and probability per vacant slot per unit step. Sampling is volumetric and rejects points outside the domain or inside a blocking solid. Manual paint has priority, disabled/zero-probability sources are skipped, and capacity never expands. Hazards deactivate particles along the physical movement segment, after solid collision and before portal transport; unlike absorbers they do not drain the trail field. Emission runs at world time; hazard probability follows local particle time. Both default inactive until configured. Added packed-layout and deterministic GPU lifecycle tests. These are environmental birth/death operations, not autonomous reproduction or inherited genomes. Hardware verification pending.

### Authored cohort genotypes

An optional explicit 80-coefficient Fourier rule per existing cohort is stored in a GPU table and world/preset configuration. Authored rules override the global/procedural rule and its mutation, including explicitly zero coefficients; missing rules follow the legacy path. Live edits do not reset particle state. The editor supports seeded generation, copying authored rules, deterministic coefficient mutation and whole-center crossover. The table uses 43,328 bytes (128 cohort slots plus the original rule), no per-particle storage increase. Current limitations: no per-lifetime lineage, independent sensor/deposit parameters, procedural-rule GPU readback or autonomous inheritance. Unit and seeded GPU live-edit tests added; hardware verification pending. The previous shader-invariant assertions were updated for local time integration without dropping their original guards.

### Hardware verification — portals, local time, sources and authored rules

MAXPC (RTX 5090, driver 621.14), run 47393940164, exact source c14278802e1dc05a8b68e0048a03f88344f59fe8: 300/300 unit tests, production build, GPU regression suite passed. Selective barrier: 0 blocked spawns, 3,614 admitted, zero solid penetrations. Portals: correct directional/cohort gating and outward velocity. Local time: measured displacement 0, 0.00999999, 0.01999998, 0.03999996. Emitters: 8,192/8,192 vacancies filled, zero inside obstructed source. Hazard: 1/2 removed. Authored rule: two cloned cohorts had identical velocity, distinct zero rule retained original velocity. This supersedes prior hardware-pending notes for these features.

### Independent authored genotype traits

Authored cohort rules can individually override sensor gain, angle, distance, behavior force, drag and main trail emission. Presence bits distinguish zero from inheritance. The particle update reads the same rule table used by both physical and visual trail-deposit passes; no extra buffer per particle. The table now occupies 45,376 bytes. Cloning copies traits; coefficient mutation and crossover retain target traits. Global diffusion, trail kernel radius, ecology-field emission and rendering remain shared. Added packing and deterministic GPU force, drag and deposition checks. Hardware verification pending.

### Persistent resource metabolism

An optional GPU subsystem stores normalized energy per stable particle ID and a distinct fixed-point food grid. Each world tick counts post-movement occupancy, assigns an equal integer food allowance to each active particle without overspending stock, applies basal and speed-based energy costs, subtracts actual intake, deactivates zero-energy particles, and replenishes food up to voxel capacity. Sharing is independent of thread order; unused shares remain in the grid. Resource/energy state is captured in version-2 world snapshots; version-1 snapshots remain readable. Manual GPU measurement reports total stock and energy. No cost of allocation or new dispatches when disabled. Enabled overhead: 4 bytes per particle and 12 bytes per voxel (food and scratch counts), plus uniforms. Settings are adjustable simulation parameters, not empirically calibrated biological constants. Resource consumption uses world ticks and destination voxels, not the local-time multiplier; food does not diffuse, regional nutrient objects still feed the old trail, and fixed-slot respawns do not yet have lifetime generations. Disabling the feature discards this state. Reproduction, food visualization, inherited metabolic traits and lifetime lineage remain pending. Added exact budget, starvation, replenishment and snapshot replay GPU tests. Hardware verification pending.

### Energy-funded autonomous reproduction

Optional deterministic GPU birth pass after feeding; parent must exceed the configurable energy threshold and retain positive energy after a transfer. Child inherits the parent's existing cohort (and therefore authored rule and traits), position, velocity and hue, with transferred energy rather than newly created energy. No birth at full slot capacity; the pass does not expand buffers. Disjoint pairs across two rotating halves of each GPU particle chunk guarantee no competing writes; odd-sized chunks alternate the unpaired endpoint. Pairing is based on current sorted slot order, not exhaustive global vacancy allocation, and no birth probability or displacement is applied. Newborns feed on the next tick. No additional per-particle buffers or snapshot format changes; the existing energy, particles, IDs and timestep encode the reproduction state. Disabled reproduction adds no dispatch. Limitations: within-chunk vacancy matching, cloned offspring initially overlap parents, lifetime lineage and mutation still absent, and cohort rules remain shared across members rather than per-child genomes. Added unit and GPU energy-conservation, threshold, capacity, inheritance and replay regressions. Hardware verification pending.

### Lifetime lineage and inspection

Verified prior reproduction on MAXPC: run 47401994051, 306/306 tests, GPU suite passed. One founder became two then three living agents while total energy remained exactly 0.75; full capacity and snapshot replay passed.

Persistent per-slot lifetime serial, parent slot, parent lifetime serial and descent generation are tracked in chunked GPU buffers (16 bytes per capacity slot with metabolism enabled). Dead slots retain the last serial so later births can be distinguished from older occupants. Founders have no parent; reproducing offspring point to the actual parental lifetime. Inspector reads one slot's energy and lineage (20 bytes), and manual population measurements include living descendant count and maximum generation. Snapshot version 3 preserves lineage; older snapshots are readable, with existing energized particles treated as founders on the first subsequent feeding step. No complete historical family tree is retained, and existing particle picking identifies a reusable slot rather than locking to a lifetime. Metabolic snapshot restores reject identities that cross current chunk boundaries; normal simulation sorting preserves those boundaries. Added snapshot and seeded GPU lineage/replay checks. Hardware verification pending.

### Hardware verification — metabolism and lifetime lineage

MAXPC run 47401430580 passed 304/304 tests and GPU metabolism, cohort trait, resource budget and snapshot tests. Run 47403869881 passed 307/307 tests, production build and the full GPU suite. One founder (slot 0, lifetime 1) produced children (slots 4096 and 4097, lifetime 1) with parental references to slot 0 lifetime 1, all at total energy 0.75. This supersedes the previous hardware-pending notes.

### Conservative food diffusion

Optional bounded fixed-point food diffusion exchanges equal and opposite integer stock between disjoint adjacent voxel pairs, with alternating parity and axis order on successive ticks. Each axis is a separate GPU pass; no atomics, new resource buffers or per-particle storage. No wrapping across grid faces; diffusion coefficient controls pairwise mixing, not a calibrated physical diffusion coefficient. Zero (default) adds no diffusion dispatches. Added exact conservation, minimum stock/depletion measurements and GPU checkpoint replay regressions. Hardware verification pending.

### Hardware verification — conservative diffusion

MAXPC run 47406710479 passed 308/308 tests and the full GPU suite. The lowest food voxel rose from 0% to 87.5% capacity with no change in total stock (17,179,803,648 units); checkpoint replay matched exactly.

### Inherited metabolic variation

Each lifetime now has a fixed-point activity gene (0.5–1.5×, neutral founder 1×) that scales maximum intake and basal upkeep together. Offspring copy the parent's gene with optional deterministic bounded mutation driven by child slot, lifetime and world tick; zero probability preserves the gene. Mutation does not create energy or change the parent's gene. This introduces a heritable fitness tradeoff in finite-resource environments rather than random changes to a shared cohort. Activity uses 4 bytes per capacity slot with metabolism enabled and no new GPU dispatch; feed/reproduction share the existing passes. Snapshot version 4 retains genes, older snapshots initialize neutral activity. Exposed per-lifetime inspection and mean/min/max activity, adjustable mutation controls. GPU mutation, energy conservation and replay acceptance tests added. Hardware verification pending. Fourier rules are still shared by cohort, and a controlled multi-generation selection experiment is still needed; do not claim demonstrated natural selection yet.

### Controlled natural-selection experiments

MAXPC run 47407915910 verified inherited metabolic activity: 310/310 tests, full GPU regression suite passed. Seeded birth produced activity 0.9560546875 from a neutral founder, exact energy conservation and checkpoint replay.

Added explicit seeded lifetime activity/energy to the deterministic browser probe, with validation and stable-ID indexing. Controlled selection trials compare eight equal-energy founders split between 0.5x and 1.5x activity. Each lives in a separate starting voxel; the labels swap positions and slots in a second trial. Mutation is disabled to isolate differential survival/reproduction and inherited activity. The resource-rich condition runs eight ticks and requires the high-activity type to outnumber the low type and reach a second descent generation; the zero-food condition runs five ticks and requires all four low-activity founders to survive while all high-activity founders starve. Replays must match exactly. This is a bounded artificial selection test, not a demonstration of emergent open-ended evolution; actual results require GPU verification.

### Evolution observation panel

Added a ten-bin living activity histogram and a bounded history of the latest 64 manual measurements. Histogram totals are checked against living lifetime records in the controlled selection trials. No new GPU dispatch or per-particle storage; the existing explicit measurement readback produces the histogram. Empty populations do not plot a fabricated mean. Measurements are indexed by sampling order, not uniform simulation time; clear history when starting a new world or comparison. This is observational tooling, not an isolated automated evolution laboratory. Hardware verification pending.

### Spatial food sources and sinks

New sphere/oriented-box world objects modify the separate fixed-point food grid without changing trail density or directly affecting particle motion or survival. Region rates are expressed as 0–1 capacity per world tick. The GPU uses voxel-center containment and sums signed source/sink rates across overlaps before clamping to capacity, making results independent of object order. Applied after global replenishment and before diffusion, so new stock becomes available for feeding on the next tick. Old nutrient/absorber behavior is unchanged. Existing world snapshots preserve the geometry and rates. Added a 1,040-byte uniform and one voxel dispatch only when an effective food region exists; no per-particle storage. Food sources/sinks are inert when metabolism is disabled and excluded from legacy shader world-force packing. Added unit packing and seeded GPU tests for rotated geometry, exact stock, overlap, order independence, disabled regions, trail isolation and replay. Hardware verification pending.

### Isolated evolution laboratory

A separate, temporary WebGPU renderer creates a fixed 1,024-slot, 32³ food-grid world with sixteen neutral founders. Both sequential branches restore the same captured checkpoint and differ only in the selected mutation probability; seed, mutation magnitude, food and replenishment are shared. Configurable ticks and sampling interval, side-by-side population plot and final statistics, and downloadable JSON containing all measured samples. The existing live renderer is not reset or replaced; it is paused during the experiment to avoid concurrent GPU contention and resumed afterwards. Temporary GPU resources are disposed on success or failure. GPU acceptance checks compare initial samples, identical-probability controls, repeatability, mutation differences, histogram totals and byte-identical live-world snapshots before and after. Deliberately bounded experiment, not an unrestricted full-world clone, no simultaneous rendered views or individual Fourier-rule mutation yet. Hardware verification pending.

### Lifetime elastic bond foundation

Optional parent–offspring springs use existing stable lifetime ancestry, so sorted slots and snapshot restore preserve bond identity and a reused parental slot cannot attach to an old offspring. A three-pass GPU solver gathers positions by stable ID, accumulates equal-and-opposite fixed-point spring impulses, then applies them to velocities. Per-edge impulses are bounded to protect integer accumulation; the rest length separates coincident newborns along a deterministic axis. The interaction is limited to the configured range; separated living relatives may reconnect. No additional persistent state, snapshot version change or dispatch when strength is zero; enabled scratch storage is 28 bytes per capacity slot, allocated on first use and retained until metabolism is destroyed. The solver runs at world time after reproduction, affects the next integration step, and does not implement arbitrary contact bonds, permanent rupture, damping, periodic minimum-image distance or independent local-time scaling. The feature is disabled by default. Configuration and seeded GPU regression tests cover newborn separation, equal-and-opposite impulses, energy, unrelated founders and replay. Hardware verification pending.

### Hardware verification — food regions, evolution laboratory and lifetime springs

MAXPC RTX 5090 (driver 621.14), run 47470255519, exact source 5ba777004cd5f2e8ca0f09de8aa85c06b9bf3cf9: 315/315 unit tests, production build and full GPU benchmark passed. Spatial food regions and isolated evolution lab acceptance passed. Newborn relative velocity separation was 0.0400085; stretched springs applied ±0.0200043 velocity impulses, compressed springs ±0.0149994 outward. Unrelated founders, stale lifetime references and out-of-range relatives were unaffected. Energy budgets and checkpoint replay were exact. No measured claim of improved performance or arbitrary multicellular contact bonds.

### Population and resource telemetry

Manual state readback now reports exact recorded lifetime starts and ends by summing stable-slot lifetime serials and subtracting currently recorded living slots. This counts founders and external activations as well as reproduction; it cannot reconstruct history preceding old checkpoints or separate historical event types. Saturated lifetime counters are flagged. Added ten-bin energy and food histograms, tick-indexed population and activity histories, and equivalent observations to paired laboratory JSON exports. Repeated tick samples replace each other; detectable rewind clears history. No per-frame GPU allocations or passes. Unit tests and seeded GPU conservation, starvation, reproduction and replay assertions added. Hardware verification pending.

### Hardware verification — population and resource telemetry

MAXPC RTX 5090 run 47470639245, exact source c14a8834c25e219fc3bdc7d21ba9ea14f505d8e0: 318/318 tests, production build and full GPU suite passed. Recorded starts/ends/living were 2/0/2 after feeding, 2/2/0 after starvation, and 3/0/3 after reproduction and replay. Histogram totals matched the living population and grid size; evolution comparisons remained reproducible.

### Environmental food cycles and spatial resource inspection

Global replenishment can optionally vary from its configured peak to a periodic trough using a user-controlled depth and integer period in world ticks. The zero-depth default preserves the previous rate exactly. Local time, regional resource sources and sinks, and existing fixed-point capacity limits remain independent. Cycle phase derives from the checkpoint timestep, with no new persistent GPU state or simulation dispatches. Added a manual orthogonal food-stock plane probe with a lazy GPU extraction pipeline, temporary plane-sized buffers, and an exact fixed-point heatmap. Probe samples carry the measured tick and voxel coordinates; no continuous readback or world mutation. Unit tests and seeded GPU assertions cover cycle phase replay, exact stock, orthogonal coordinates and noncubic plane geometry. Hardware verification pending.

### Hardware verification — environmental cycles and food-plane probes

MAXPC RTX 5090 run 47471080025, exact source 8f9e9a2cd410b00468fd936df183dc49fd36a8b7: 321/321 tests, build and full GPU suite passed. A four-tick cycle with peak replenishment 0.125 and full trough produced exactly 0.25 stock per voxel (constant control 0.5); restored phase matched exactly. Orthogonal plane probes reproduced all three nonzero voxel coordinates and exact stock values of the rotated food-region fixture, and the empty plane contained no stock.

### Reversible energy-dependent dormancy

An optional normalized energy threshold scales local particle motion and basal upkeep independently. The simulation uses lazy classic-buffer, texture-sensing and ecology shader variants only when motion gating is active; the disabled default retains the original particle shader and dispatch sequence. Stable IDs index existing energy storage, and no new persistent per-particle state is required. Dormant agents retain their stored velocity, continue world-clock feeding, and wake on the next tick after exceeding the threshold. Movement-cost scaling follows the configured motility rate; it is not a displacement-derived energy accounting model. Initial unmeasured founders receive their energy on the first feed, and manual erase/morph and solid containment still work. Spring impulses are scaled symmetrically by the dormant motion rate when either endpoint is below threshold after feeding. No hysteresis, per-genome dormancy threshold, or dormancy-specific trail emission gating yet. Unit and GPU acceptance tests cover motion, upkeep, waking, the sensing variants, bonds and checkpoint replay. Hardware verification pending.


### Hardware verification — reversible dormancy

MAXPC RTX 5090 driver 621.14, run 47471556030, exact source cab6dd6eeea9c55a6bb677e08be0912c99ff9f97: 322/322 tests, production build and full GPU regression suite passed. The low-energy particle moved 0 with zero motility and 0.00999999 with half motility; the energetic control moved 0.01999998. The dormant particle retained 4096/65536 energy after upkeep and woke after food restored it to 40960/65536; next-tick displacement 0.01999998. Buffer and texture paths agreed, ecology gating and symmetric spring scaling passed, and checkpoint replay matched exactly.

### Performance evidence — latest matched control sweep

MAXPC run 47471080025, source 8f9e9a2cd410b00468fd936df183dc49fd36a8b7, 1920×1080, 65,536 particles, paused, two reversed-order rounds of 20 samples each. Median / p95 GPU queue wait in ms:

| Velocity stretch | Compute | Scanline candidate | Prepared raster | Classic raster |
|---|---:|---:|---:|---:|
| 0 | 4.00 / 6.50 | 4.05 / 7.40 | 4.30 / 7.00 | 4.00 / 4.50 |
| 1.4 | 6.65 / 9.00 | 6.55 / 8.50 | 4.00 / 5.80 | 4.00 / 5.40 |
| 3 | 10.75 / 12.60 | 9.65 / 10.50 | 4.00 / 6.70 | 4.00 / 6.90 |
| 6 | 17.35 / 19.50 | 13.60 / 14.80 | 4.00 / 6.50 | 5.60 / 7.30 |

At stretch 6 the candidate reduced measured median queue wait by 21.6%; strict visual equivalence is not yet established, so the candidate stays disabled by default. Raster path equivalence is also not established. The one-at-a-time control sweep measured baseline 3.9/5.6 ms, 12-pixel particles versus 2-pixel baseline 44.2/46.7 ms, glow 4.0/5.7, hotness 3.9/6.1, bloom 3.9/6.4, depth of field 3.95/4.2, density cutoff 4.0/6.4 and support mask 4.0/5.8. Fog variants were unavailable in this particle-only UI. These are specific workload observations, not general speedup guarantees. Full evidence remains in the runner report.

### Manual checkpoint branches

Explicit binary checkpoints retain parent links and the latest chosen redo child in an in-session history. Restore, undo, redo, and selection of an earlier divergent branch use the same actual-world restore function as loading a binary world file; restored worlds pause. Export any stored checkpoint independently, start an independent root, or clear history. Capture and restore are serialized with the renderer; no per-frame GPU work. History is capped at 32 checkpoints and 512 MiB of encoded blobs, refuses overflow without eviction, and does not use localStorage. Captures are manual (not automatic per-edit transactions), unsaved live changes are not recovered, and in-session history does not survive a reload unless individual checkpoints were exported. GPU UI acceptance and unit tests added. Hardware verification pending.


### Hardware verification — checkpoint history

MAXPC RTX 5090 run 47472093626, exact source 01d94e6af0a13a80e7c235afa2f8bb3ce15bcf7e: 325/325 unit tests, production build and full GPU benchmark passed. The UI captured root tick 0, child tick 3, restored exact root and child particle/field bytes with undo/redo, then retained both children after branching from the root. No automatic edit history or persistence of the branch graph is implied.

### Scanline rendering equivalence experiment — inconclusive

Isolated branch roadmap/scanline-parity, source ab1c46be436e3f5580fddbf1bae9786a13f43a91, MAXPC run 47472423406: 325/325 unit tests and build passed, but the new HDR comparison failed its repeat-reference control. The first 2880×2160 capture differed from both the candidate and repeated unmodified reference by 1,170 pixels. This cannot establish whether the scanline optimization is equivalent. No rendering default was changed and the candidate branch was not merged. Next, isolate a single render plus readback under the renderer lock, hold internal resolution, camera, and accumulation controls fixed, and require repeat-reference equality before comparing candidate images.

### Remaining roadmap scope

The roadmap remains open. Verified foundations are not substitutes for these remaining acceptance criteria:

- Performance: exact rendering equivalence, wider repeated representative scene/zoom/density workloads, combined optimization winners, latency and memory/initialization measurements, and matched native Vulkan/D3D12/CUDA comparisons.
- Inspection: complete lifetime-aware pin/follow across slot reuse, richer diagnostic overlays and sensor response visualization.
- World editing: particle/cluster selection, move, duplicate and recolor workflows; general mesh import to bounded collision representations; automatic edit-level undo and persistent branch graph; timed portal cooldown, generalized filtering and independently controlled pheromone channels.
- Audio-to-scene interaction: let the user assign a live audio band to a chosen scene/simulation slider, with adjustable output range/gain and attack/decay. Treat brightness as one optional target; acceptance requires the assigned control to measurably alter simulation behavior from live audio, not merely render brightness, plus UI and GPU/browser test evidence.
- Particle-motion sonification: add opt-in Web Audio output, separate from microphone input. Use low-rate, bounded asynchronous summaries for selected cohorts/groups (activity, mean speed, cohesion/dispersion, and quick changes): a soft ambient pad follows activity, while faster motion adds a gentle pentatonic pulse and brighter timbre; stable pitch/pan distinguishes groups. Define equilibrium as a stable motion pattern over a multi-second window, not a single slow frame; crossfade into a calmer sustained harmony when group metrics settle, and resume pulses only past a separate exit threshold (hysteresis). Keep this distinct from pause/mute. Smooth changes, limit voices/volume, start only after user activation, and suspend or mute when disabled. Avoid per-particle voices and blocking per-frame GPU readbacks; keep audio out of simulation state and include generated sound in performance recordings. Acceptance: seeded slow/fast and stable-but-moving fixtures verify the mapping, equilibrium transitions, repeatability, mute and voice limits; manual listening confirms a calm character; target <=5% median frame-time overhead at 524K particles.
- Evolution: separate inherited per-lifetime behavioral genomes, adaptive sensors and short-term memory, differentiation, arbitrary contact bond formation and rupture, and additional validated predator/prey and multigeneration experiments.

Retain existing defaults and only advance main after exact source verification. Historical notes marked hardware pending are superseded by later verification sections when those sections explicitly cover the feature.

### Lifetime-aware pin and follow

An inspection selection records the current slot's living lifetime serial under the renderer lock. Pinning binds that serial to a renderer-world epoch, not merely the reusable slot. While pinned, sampled lookups at up to 8 Hz reject dead, replaced, saturated or restored identities, release the pin on world reset or resource subsystem teardown, and optionally center the camera on the current position. Lookup uses the existing GPU reduction in the corresponding particle chunk with identity rather than ray geometry, plus a small lineage readback. No dispatch when unpinned. Individual slot isolation is disabled during pinning to avoid suggesting it is lifetime-filtered in the draw shader. The follow target is sampled, not frame-exact, and lifetime pinning requires resource metabolism. Seeded GPU fixtures test correct identity, stale serial, saturated serial, death and restore epoch. Verification pending.

### Hardware verification — lifetime tracking

MAXPC RTX 5090 run 47499829458 at 335c3c84aff13998405f5d2d6e2931e486c9d335 passed 325/325 tests, build and full GPU regression suite. The stable-ID lookup returned lifetime 3 at the moved position, rejected stale, saturated and absent IDs, rejected the old world epoch after restore, and returned no dead individuals.

### Persistent checkpoint graph and particle region editing

The bounded checkpoint graph exports to a versioned binary archive with every snapshot, parent link, preferred redo path and cursor. Import validates topology, bounds, lengths and every embedded world snapshot before replacing the graph, and restores the selected checkpoint if attached. A spherical selection with optional cohort filtering measures active particles at a specific tick. Translation, duplication into vacant slots and cohort reassignment pause the world, validate every destination and reserve two exact checkpoints before restoring the edited state. Both particle buffers change consistently, fields remain unchanged, and duplicated slots do not copy stored energy or prior lifetime ancestry; the next feeding step creates a new founder. Region actions automatically record before/after checkpoints and use the existing undo/redo UI. This explicit CPU snapshot edit is not a continuous GPU brush, does not move field history, and does not implement automatic undo for all other controls. Verification pending.

### Hardware verification — checkpoint archives and region edits

MAXPC RTX 5090 run 47500427698, exact source bc36d237820f5680cf4e2f95abda2816a9a800fb: 332/332 tests, build and full GPU suite passed. UI graph export/clear/import preserved exact world bytes, branch choices and redo. The measured particle region moved one particle, restored its exact before/after world bytes, duplicated it into a vacancy and changed its cohort without changing fields.

### GPU-native sensor inspection

A lazy diagnostic compute entry point reuses the actual buffer-sensing shader helpers, effective authored/procedural Fourier rule, orientation, cohort sensor traits and local-time rate. It returns four sensor positions, raw density and scaled vector taps, instantaneous rule force and strafe, velocity and all 80 effective rule coefficients in a 512-byte result. Manual measurement and optional pinned samples (up to 8 Hz) display the sampled tick, sensor/velocity overlay and coefficients. This is a pre-integration diagnostic, not a replay of every hazard, collision and additional steering force; it has no cost when unused. Added real GPU and interactive overlay checks. Verification pending.

### Render parity repair

Diagnostic capture now owns the renderer across upload, render and HDR readback, uses the fixture FOV/resolution and snaps time-dependent color crossfades. Unused fixture slots are inactive and the lit-pixel test excludes the clear color. Inconclusive repeat-reference comparisons are recorded separately from application regression failures. The scanline path remains opt-in until valid evidence. Verification pending.


### Scanline evidence and sensor verification status

MAXPC run 47500907377 produced exact HDR RGB agreement between the baseline and scanline candidate across eight controlled fixtures, with zero repeat-reference differences. The run later failed the sensor acceptance assertion: its second authored distance was 4, outside the existing supported 0–3 range. Candidate c65cd7fae790e878ec00457d089218c69de040bd corrects that fixture and logs raw sensor readings. Run 47501403821 is queued. No scanline default or sensor merge is authorized by the failed run.

### Multi-cohort filters and timed portals (candidate)

Custom 128-cohort masks replace the single-value acceptance test when explicitly selected; old settings retain single/all semantics. The optional timed variant tracks remaining world ticks by stable identity, clears cooldown on vacancy/lifetime replacement, and carries it in snapshot version 5. The legacy zero-cooldown path allocates no cooldown buffer. Unit and GPU regression fixtures cover custom admission, chained portals, decay and exact replay. Verification pending.

### Bounded mesh collision import (candidate)

The editor accepts OBJ, ASCII/binary STL and static embedded GLB 2.0 triangle meshes, including nested node transformations. A cancelable worker normalizes mesh bounds, conservatively marks intersected voxels and optionally flood-fills enclosed volume, then greedily merges occupied voxels into editable solid boxes. Conversion reduces the grid resolution from at most 16³ to fit the existing 16-object capacity, or reports failure. This is an approximation, not imported visual geometry; concave OBJ polygon faces are fan-triangulated, animated/skinned/morphed/compressed GLB geometry is unsupported, and cavities can close at coarse resolutions. File size and triangle counts are bounded. Unit tests added; full build, UI and GPU verification pending.

### Remaining gates

Latest verified roadmap application source is bc36d237820f5680cf4e2f95abda2816a9a800fb (332/332 tests and GPU suite). Main subsequently received the independent world-gizmo fix 9d76e3f86be113012fb4a673623453ace873fac5. Candidate branches diverge by that independent commit; retain it when integrating and verify the exact combined tree before merging. Further open items include general automatic edit undo, independently controlled pheromone channels, independent inherited behavioral genomes, adaptive sensors and memory, differentiation, contact bonds, further evolution experiments and the remaining performance/native comparison gates. Do not count unverified candidates as completed.

### Independent pheromone channels (candidate)

Four custom channels share the existing ecology buffer when explicitly enabled. Each channel has independent persistence, per-cohort emission and signed attraction/avoidance response. Paint and erase tools act on the selected channel without changing the vector trail or food. Existing legacy ecology rules remain the default. Unit tests and isolated deposit, steering, decay, brush and replay fixtures added; verification pending.

### Inherited lifetime behavior and sensory adaptation (candidate)

Optional sixteen-byte per-lifetime records hold the serial, inherited procedural seed, four packed trait offsets and exponentially retained local density. Offspring inherit the seed and offsets with bounded independently sampled mutation; memory starts empty. The GPU uses the offsets for sensor range, gain, trail emission and variation of the authored/procedural Fourier rule; the inspector uses the same effective rule and exposes the individual record. This is a compact genome relative to the cohort base rule, not an immutable copy of eighty coefficients. Enabled snapshots preserve the genome and memory (version 6). No genome allocation in the disabled case. Unit, inheritance, mutation, adaptation and replay fixtures added; verification pending.

### Non-kin contact bonds (candidate)

Optional deterministic same-bin contact matching admits one reciprocal contact per lifetime within each GPU chunk. Bonds persist outside formation range until rupture distance, death or lifetime replacement; equal-and-opposite fixed-point forces share the lineage spring solver. The contact state is archived in version 7, with reciprocal identity validation. This is bounded approximate contact discovery, not exhaustive cross-chunk neighbor search or arbitrary-valence multicellular topology. Unit and GPU formation, rupture and replay fixtures added; verification pending.

### Predation and energy specialization (candidate)

An opt-in two-pass spatial encounter grid selects at most one hunter/prey pair per bin and chunk, then transfers energy from cohort index 1 to cohort index 0, bounded by prey stock, hunter room and configured rate. No energy is created; depleted prey deactivate before reproduction. A separate opt-in energy threshold and hysteresis reversibly switches between the first two cohort behaviors without changing lineage. Both require at least two cohorts. No predation allocation or dispatch when disabled. Added seeded transfer, death, distance, differentiation and replay fixtures; verification pending. This is controlled local predation and role switching rather than demonstrated open-ended evolution.

### Current verification gate

The old sensor run 47501403821 is queued under a mismatched runner label; corrected integrated sensor run 47502408121 was blocked behind it. The runner workflow requires the MAXPC hostname and RTX 5090. Preserve the independently merged gizmo changes when constructing the combined candidate. General automatic edit history, full representative performance sweeps and native matched comparisons remain open; do not close the roadmap on candidate implementation alone.

### Measured-rule cloning and regional mutation/surface forces (editor candidate)

The cohort editor accepts the most recently sampled effective GPU Fourier rule as a live target-cohort rule. This copies the sampled coefficients and authored cohort traits, not the selected lifetime's memory or energy. Mutagen regions optionally change one packed behavioral gene per local-time probability event in living genome-enabled particles; surface attraction and repulsion use the signed distance and normal of editable primitive geometry with independent range. All new material types require explicit placement. This editor branch extends combined-validation but has not been built or GPU-verified. General automatic edit history and representative/native performance comparisons are still outstanding.

### Combined validation status

Combined-validation source 859adf699ca93e760caad4274198645fdf127c3c retains both independent gizmo-fix files from main. Run 47504222241 was queued before setup on the maxpc label. Obsolete run 47501403821 was canceled by the Life Sim workflow's own concurrency group, not by touching unrelated jobs. Historical successful runs used the rivet-pc1 label while verifying the MAXPC hostname, so the precise reason for current runner unavailability has not been established. No new build or GPU acceptance is recorded. Do not merge or mark the roadmap complete without the required evidence.


### Round 2 — Performance (2026-12-05, verified on MAXPC RTX 5090)

Render-parity capture repair (verified): `__lifesimLoadParityScene` performs one paused render plus HDR
readback under the App renderer lock, with fixed camera (current+target pinned), fixed internal
resolution (`rayResolution` control), deterministic particle buffer, cleared field, color-mode snap and a
new renderer `resetAccumulationHistoryForCapture()` so temporal accumulation state can never leak between
captures. The standalone harness `scripts/render-parity.mjs` requires a repeat-reference pixel-equality
gate before any comparison and compares all RGBA channels.

Scanline splat equivalence (verified): on the RTX 5090 (driver 621.14), headless Edge with hardware WebGPU,
all 12 fixtures (3 layouts x velocity stretch 0/1.4/3/6) passed the repeat-reference gate and the scanline
candidate was bit-exact (0 differing pixels, RMSE 0) against the reference HDR frame.
Evidence: `benchmarks/results/rtx5090-render-parity-scanline.json`.

Active-simulation parity (verified): `scripts/parity-active.mjs` drives the existing deterministic replay
hooks (`__lifesimReplayBegin/Frame/End`) to reset a fixed seeded config, advance exactly 48 simulation
steps (`advanceSteps`: fixed count, no accumulator, no real-time clock) and capture the post-processed HDR
frame under the suspended live loop. On the RTX 5090 all 12 fixtures (3 layouts x stretch 0/1.4/3/6) passed
the repeat-reference gate and the scanline candidate was bit-exact (0 differing pixels, RMSE 0). The
paused-only equivalence therefore extends to the running simulation path. Evidence:
`benchmarks/results/rtx5090-render-parity-active-scanline.json`.

Scanline performance (measured, kept opt-in): paired off/on/on/off A/B at stretch 0/3/6, sparse 65536 and
dense 524288 particles, 1080p paused renders show no measurable difference (queue-wait median ratio
0.92-1.06, within run noise). The earlier round's larger apparent scanline win did not reproduce under
paired steady-state measurement. The candidate stays opt-in (`__lifesimSetSplatScanline`, default off);
app defaults and UI behavior are unchanged. Evidence: `benchmarks/results/rtx5090-scanline-stretch-ab.json`.

Workload sweep (measured): `scripts/workload-sweep.mjs` ran the full matrix (2 densities x 3 zoom levels x
2 resolutions x paused/interactive = 24 workloads) twice, forward and reversed. Steady state (reversed
round) GPU queue wait median 3.7-4.7 ms across all cells; CPU frame encode median 0.3-0.4 ms; interactive
steps/s ~23 regardless of density. A first-round warm-up bias of +1 to +4 ms queue wait was measured and is
reported per round instead of being averaged away (largest deltas on dense cells). Initialization from
goto to first rendered frame: 11-16 s wall (includes app boot and WebGPU init); JS heap after sampling
9-15 MB (GPU-side memory is not measurable from the page). Evidence:
`benchmarks/results/rtx5090-workload-sweep.json`.

Open: matched native Vulkan/D3D12 comparison (requires the rest complete; not started), and enabling any
optimization as a default (explicitly out of scope this round).

### Round 2 — Editor (2026-12-05, world editor completion)

Verified on MAXPC RTX 5090: `tsc --noEmit`, 347/347 unit tests, production build, and the world-editor plus pheromone-paint Playwright specs on a real GPU device.

- Base-test unblocker: the candidate's pheromone paint/erase pointer tools (shader modes 9/10) were already wired through the ecology pass and the cockpit UI, but `pointerInteraction.test.ts` still expected 8 force-tool modes. The fixture now expects `[1..10]` and the `Pointer Tool` control hint was refreshed. The two modes are a finished feature and were kept, not reverted.
- Bounded mesh collision import (OBJ, ASCII+binary STL, static GLB with nested transforms; cancelable worker; capacity report; panel-unmount cleanup) verified by unit tests and by a file-upload e2e (`e2e/mesh-import.spec.ts`: a 4-triangle OBJ imports into capacity-report boxes, an empty mesh is rejected).
- Timed portal cooldown and arbitrary 128-cohort filter masks (four-word mask) with snapshot persistence verified by uniform/snapshot tests, shader inspection, and the world-editor e2e.
- Regional mutagen and surface attraction/repulsion materials verified by shader inspection, uniform-packing tests (`worldMaterials.test.ts`) and seeded GPU fixtures (`e2e/editor-effects-webgpu.spec.ts`: mutagen mutates one gene inside the region only; surface attract/repel push the same particle in opposite directions). Timed linked portals teleport a particle and arm a cooldown that blocks immediate re-traversal; the pheromone paint brush writes only into the selected channel. Measured effective-rule cloning is wired in the evolution-owned `CohortRulePanel` and is not unit-tested here.
- Checkpoint branch graph with file-export persistence, undo/redo, and automatic region-edit before/after capture verified by unit tests. General automatic edit-level undo beyond region edits is implemented (commit `82088bf`): discrete structural world-object edits (add, remove, duplicate, mesh import) capture CPU-override before/after checkpoint pairs through the existing checkpoint graph; config-only edits never move particles, portal cooldown state is dropped when the edited set has no timed portal, and capture is best-effort. Covered by `src/__tests__/worldForceUndo.test.ts`; design notes in `reports/round2-editor.md`. Browser-reload persistence is covered by `e2e/checkpoint-graph-reload.spec.ts`: capture plus an automatic structural-edit pair, export the versioned graph archive, reload the page (in-memory graph discarded), re-import, and assert the restored graph keeps every checkpoint and stays restorable.
- Pheromone-channel paint/erase UI and brush channel selector verified by unit tests, shader inspection, and a new real-GPU e2e.

Commits: `8e5a0df` (fixture + hint), `56274c6` (material packing tests), `99aba6c` (pheromone e2e), `82088bf` (automatic edit-level undo for structural world-object edits), `cc37859` (mesh-import upload e2e + seeded GPU effect fixtures), `5a9ae0d` (checkpoint-graph browser-reload persistence e2e). Report: `reports/round2-editor.md`.


### Round 2 — Inspection (2026-12-05, sensor probe, overlays, lifetime pin/follow)

Verified on MAXPC RTX 5090 (driver 621.14, Edge 158 headless WebGPU): `tsc --noEmit`, 348/348 unit
tests, production build, and a new standalone GPU verification script
(`scripts/inspection-verify.mjs`, port 4333) covering this theme end to end.

- The authored sensor distance 4 acceptance-fixture defect was already corrected on the shared base
  (`6ce6752`): the benchmark authors distances 2 and 3, inside the supported 0-3 trait range, and logs
  raw readings before assertions. Support widening is not needed; `sanitizeCohortTraits` clamps
  `sensorDistance` to 0-3 (new unit test asserts authored 4 clamps to 3 and -2 to 0).
- GPU sensor probe acceptance verified with real readings: tap geometry at authored distances 0.02/0.03,
  gain scaling 19.4275 and 9.7137, authored-vs-zero Fourier rules, field density sampling, and null for a
  vacant identity (`results/inspection-verify.json`, section `sensor-probe-acceptance`).
- Bounded overlay completion: per-tap density bars with numeric density labels next to each sensor ray,
  selected-individual marker, velocity vector, sampled-tick label including the individual id, and an
  explicit "80 effective coefficients" count with a 10-row coefficient table in the reading panel.
  All verified by the GPU UI flow (`sensor-overlay-ui`, `sensor-overlay-hide`).
- Lifetime-aware pin/follow verified in the live UI: pin after reading the slot lifetime, follow-pinned
  camera sampling, live 8 Hz sensor samples while pinned, release then reacquire, and an explicit
  "Pinned lifetime ended or no longer exists. The replacement slot was not followed." status when the
  pinned individual starves instead of following a reused slot (`live-pin-follow-sampling`,
  `pin-release-reacquire`, `pinned-lifetime-death`).
- Renderer identity rejections verified through probes: stale serial, saturated serial (0xffffffff),
  vacant slot, stale epoch across world restore, and death all return null while the current identity
  resolves (`lifetime-identity-rejections`).
- No simulation behavior changes; edits are limited to `particleSensorProbe`-adjacent overlay UI,
  inspection tests, and the new verification script.

Commits: `70708d5`, `fd31cce`, `a84b5d0` (pushed to main). Report: `reports/round2-inspection.md`.

### Round 2 — Evolution (verified 2026-12-05)

Verified the inherited evolution/ecology candidate stack on `roadmap/wt2-evolution` and completed
its acceptance coverage. Verified on MAXPC (RTX 5090, Edge headless, real WebGPU):

- Inherited per-lifetime behavioral genomes with adaptive sensor memory (snapshot v6): unit tests
  plus a real-GPU acceptance test where seeded founders reproduce, descendants carry the founder
  genome seed, and a v6 snapshot round trip restores the live world.
- Non-kin contact bonds with the reciprocal impulse solver (snapshot v7): real-GPU acceptance test
  proves deterministic same-bin formation, reciprocal records through a v7 snapshot round trip,
  and rupture once the pair leaves the break range. The rupture fixture needs `drag: 1.0`; the
  authored cockpit drag damps a launch velocity to nothing within one step.
- Predation and reversible energy specialization: real-GPU acceptance tests prove directional
  conserved energy transfer from cohort 1 to cohort 0, prey depletion/deactivation, and both
  differentiation directions including the hysteresis band.
- Independent pheromone channels: real-GPU acceptance tests prove per-channel persistence decay,
  per-cohort emission confined to its own channel, and channel independence. Fixed a real defect:
  the pointer probe's pheromone fixture captured the world before the ecology volume existed, so
  seeding always threw; the probe now takes one step on the just-reset empty world first.
- One controlled multigeneration selection experiment with measured evidence:
  `reports/evolution-evidence/evolution-experiment.json` (paired A/B mutation branches, 16 founders,
  1024 slots, 32^3 food grid, 60 and 240 ticks, `liveWorldPreserved: true`). Honest reading: both
  branches plateau near 306/1024 by tick ~160; the mutable branch keeps a small persistent mean
  activity advantage (~1.004–1.019 vs 1.000) and reaches marginally higher generations earlier.
  The scene shows weak selection pressure; no strong adaptation is claimed.

Checks run on the rebased tree: `pnpm exec tsc --noEmit` clean, `pnpm test` 348/348,
`pnpm build` green, and `e2e/evolution-webgpu.spec.ts` 6/6 against the built app on the RTX 5090.

### Round 2 — Inspection continuation (2026-12-06, I2 raw-readback cross-check and I3 full suite)

Verified on MAXPC (RTX 5090, driver 621.14, Edge 158 headless WebGPU), on top of origin/main 82088bf.

- I2: `RealtimeGpuSim3d.readSensorProbeRaw` exposes the raw 128-float sensor probe payload through
  `window.__lifesimReadSensorRaw`; `scripts/inspection-verify.mjs` decodes it independently on the CPU
  and compares it, at displayed precision, with every overlay DOM value (density table rows, per-tap
  density bar labels, rule force, strafe, and all ten coefficient rows) at camera distances 1.5 / 3.15 /
  8 over sparse (3) and dense (2001) populations. Six cases, zero mismatches. Density labels now carry
  `sensor-density-label-<Tap>` testids.
- I2: 50-cycle pin/follow restore stress. Each cycle asserts the current lifetime resolves without
  drift, while unborn serials, the saturated 0xffffffff serial, vacant slots, dead lifetimes, stale
  epochs across a snapshot round trip and slot reuse are all rejected, and a re-pinned identity stays
  stable. 50/50 cycles clean.
- I3: full Playwright suite (44 tests, both projects) on the merged head. 43/44 in one run with a
  single transient `ERR_CONNECTION_REFUSED` on `randomize.spec.ts:25` (the preview server blipped and
  Playwright restarted it mid-run); that spec then passed 3/3 standalone, so all 44 tests are green.
  Two stale round-1 specs were corrected against other lanes' UI changes: `public-app.spec.ts`
  "renders one control row per mode setting" now checks the pointer-tool button palette (the Pointer
  Tool slider row became a palette in 5028bd8) and `randomize.spec.ts` expects 15 randomize sections
  (10 sections grew to 15 across the editor and evolution lanes). Neither is an inspection regression.
- I3: visible overlay-state evidence in `results/overlay-shots/` (sensor rays, density bars and labels,
  velocity vector, selected individual, expanded 80-coefficient readout, pinned-follow with live
  samples), produced by `scripts/inspection-overlay-shots.mjs`.
- Final head after the editor mesh-import landing: tsc clean, 351/351 unit tests, build green, and
  7/7 for `e2e/mesh-import.spec.ts` + `e2e/editor-effects-webgpu.spec.ts` on this head; a full-suite
  attempt on it hit the same server blip after 12 tests, so full-suite coverage on the final head is
  assembled from the completed run above plus these two specs.
- Environment note: the Vite preview server died mid-suite in several runs (~60-120 s lifetime,
  independent of server type; a plain `python -m http.server` died the same way). Playwright restarted
  it once and recovered. Treated as host flakiness, not an app regression; the reported suite result
  is the run that completed.

### Round 2 — Evolution E2 (2026-12-06, wt2-evolution)

Energy accounting is now exact at the shader level: a run-scoped hi/lo `atomic<u32>`
ledger (`@binding(16)`) books gross created energy (respawn credits, headroom-clamped
food replenishment, regional growth) and burned energy (`min(stored, drain)`), with
per-add carry from the `atomicAdd` prev value; `energyUnits + foodUnits - baseline
- created + burned` equals respawn credits exactly (verified 0 residual per tick and
across the whole sweep). One accounting bug found in verification: net-delta ledgering
hid regrowth inside voxels that ate more than they regrew; replenishment is now
ledgered gross.

Measured E2 evidence in `reports/evolution-evidence/evolution-sweep.json`:
- **Predation x differentiation sweep** (3x3, 512 particles, 120 ticks, deterministic
  golden-angle mixed-cluster seeding, identity-based cohort tracking because the sim
  sorts slots every 16 steps): surviving prey 64/55/50 at predationRate 0/0.25/1
  (threshold 0), predator energy 629K -> 996K -> 996K; thresholds 0.5/0.9 fully
  specialize with no net predation gain; residual 0 in all 9 cases.
- **Contact-bond stress at capacity**: 8192 particles in a radius-0.12 cluster;
  formation peaks at 426 bonds; rupture run peaks 2764, settles 1668 (1096 ruptured);
  double-run formation is bit-identical (deterministic).
- **Pheromone-channel A/B**: combined rules reproduce each alone branch exactly
  (maxAbsDiff 0 on both channels); idle channels empty.
- `liveWorldPreserved: true` for all three lab runs.

Checks on the rebased tree: `pnpm exec tsc --noEmit` clean, `pnpm test` 351/351,
`pnpm build` green, `e2e/evolution-webgpu.spec.ts` 9/9 (msedge headless, RTX 5090).

### Round 2 — Integration audit (V1, 2026-12-06, wt2-editor)

Independent audit of merged `main` at `7a9cebd`, verified on MAXPC RTX 5090 (headless Edge hardware
WebGPU): `tsc --noEmit` clean, 351/351 unit tests, production build, and one clean non-overlapping
`pnpm check:all` with the full Playwright suite **55/55** (4.0 m, EXIT=0, no server blip, no retries).

- Defaults unchanged: `src/gpuSim3d.ts`, `src/livePresets.ts` and `Presets/` are byte-identical to
  the shared base `8484167`; the only shared-file drift in that set is the one-line Pointer-Tool
  hint refresh (`8e5a0df`).
- No lane disabled another: all 19 commit hashes cited across the four lane reports are ancestors
  of `7a9cebd`, and the 55-test suite exercises every lane's user-visible surface on the merged head.
- Roadmap claims trace to committed evidence: `benchmarks/results/rtx5090-*.json` (performance),
  `results/inspection-verify.json` + `results/overlay-shots/` (inspection),
  `reports/evolution-evidence/*.json` (evolution), and the editor e2e specs + `worldForceUndo.test.ts`.
- Prior-head flakiness record: 54/55 (transient preview-server `ERR_CONNECTION_REFUSED`), 54/55
  (self-inflicted `test-results/` artifact collision between two overlapping runs), and a
  user-stopped 17/17 partial — all host/coordination level, superseded by the clean 55/55 final run.
- Coverage gaps: single-run 55/55 only on the final head; P3 native comparison not started (out of
  scope); measured effective-rule cloning untested at unit level; GPU-side memory unmeasurable from
  the page; adapter `description` empty in `inspection-verify.json` (vendor-level `nvidia` evidence
  committed instead).

No cross-lane app defect was found; docs-only change. Report: `reports/round2-integration.md`.


### Round 2 — Editor: UI pass 3 (2026-12-06)

- Drawer-scroll regression e2e pins that opening the Evolution laboratory section grows the
  reachable scroll content and keeps every lab control reachable (desktop + Pixel 7). Verified
  present on 4ac5a69; pinned by e2e/evolution-lab-scroll.spec.ts.
- Evolution Laboratory settings group into Experiment / Mutation / Resources fieldsets.
- Audio panel "Drive slider" select + inline band/range body expose microphone mapping without
  clicking slider labels; registry entries carry labels; existing mapping behaviour unchanged.
- World forces "Show objects & gizmos" toggle (default ON, autosave-persisted) hides overlay and
  gizmos only; regression e2e proves configuration and a seeded probe measurement are identical
  across the toggle.
- Motion audio opt-in panel (Start/Stop, mute, volume, equilibrium/voice status) over the
  sibling motion-audio engine (ec51b6b), driven by a 4 Hz bounded telemetry readback via
  src/motionTelemetry.ts. Mute/volume persist; enabled stays gesture-only.
- Verified: tsc clean, 378/378 unit tests, build green; full hardware Playwright suite after
  engine integration (see reports/round2-editor.md pass 3 for the final count).
