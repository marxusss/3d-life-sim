// Round-2 inspection verification: sensor probe acceptance, lifetime-aware pin/follow,
// and the bounded sensor overlay UI. Additive standalone check; the shared full-suite
// benchmark lives in scripts/benchmark-gpu.mjs.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const output = resolve(process.argv[2] ?? "results/inspection-verify.json");
const port = Number(process.env.INSPECTION_VERIFY_PORT ?? 4333);
const url = "http://127.0.0.1:" + port;
const gpu = execFileSync("nvidia-smi", ["--query-gpu=name,driver_version,memory.total", "--format=csv,noheader"], { encoding: "utf8" }).trim();
if (!/RTX 5090/i.test(gpu)) throw new Error("RTX 5090 required: " + gpu);
const report = { schema: 1, sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), host: process.env.COMPUTERNAME, gpu, started: new Date().toISOString(), sections: {}, failures: [] };
await mkdir(dirname(output), { recursive: true });
const save = () => writeFile(output, JSON.stringify(report, null, 2));
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "inherit" });
let browser;
const pause = ms => new Promise(r => setTimeout(r, ms));
const ok = name => { report.sections[name] = "pass"; console.log("PASS " + name); save(); };
try {
  for (let i = 0; ; i++) {
    if (server.exitCode !== null) throw new Error("Preview server exited");
    try { if ((await fetch(url)).ok) break; } catch {}
    if (i >= 100) throw new Error("Preview server unavailable");
    await pause(250);
  }
  browser = await chromium.launch({ channel: process.env.LIFESIM_BROWSER ?? "msedge", headless: true, args: ["--enable-gpu", "--enable-unsafe-webgpu", "--disable-software-rasterizer"] });
  report.browser = browser.version();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on("pageerror", e => console.error("BROWSER_PAGE_ERROR", String(e)));
  page.on("crash", () => console.error("BROWSER_PAGE_CRASH"));
  await page.goto(url + "/?skipAppCompute=1");
  await page.waitForFunction(() => window.__lifesimDiagnostics?.().rendererStartupError || (window.__lifesimBenchSteps && window.__lifesimSetNativeBrushClear && window.__lifesimDiagnostics?.().renderer?.renderer === "webgpu-live-3d"), null, { timeout: 120000 });
  const startupError = await page.evaluate(() => window.__lifesimDiagnostics?.().rendererStartupError);
  if (startupError) throw new Error("Renderer startup failed: " + startupError);
  const adapter = await page.evaluate(async () => {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (!a) return null;
    return { description: a.info.description, fallback: a.isFallbackAdapter };
  });
  if (!adapter || adapter.fallback || /swiftshader|llvmpipe|software/i.test(JSON.stringify(adapter))) throw new Error("Hardware WebGPU adapter not verified: " + JSON.stringify(adapter));
  report.adapter = adapter;
  await page.evaluate(() => window.__lifesimSetPlaying(false));
  await page.waitForFunction(() => window.__lifesimDiagnostics?.().playing === false);
  const probe = (extra = {}) => page.evaluate(o => window.__lifesimPointerProbe(o), { tool: "attract", strength: 0, radius: 2, center: [0, 0, 0], particleCount: 8192, steps: 12, ...extra });

  // 1. Overlay UI on a deterministic scene: pick, measure, bounded overlay elements,
  //    density table, 80 effective coefficients, sampled-tick label, hide.
  await page.evaluate(async () => {
    await window.__lifesimLoadParityScene({
      camera: { yaw: 0, pitch: 0, distance: 3, panX: 0, panY: 0, fov: 60, focusDistance: 1, aperture: 0, dofBlur: 0, dofEnabled: false },
      particles: [
        { x: 0, y: 0, z: 0.4, cohort: 0, velocity: [0.1, 0, 0] },
        { x: 0, y: 0, z: -0.4, cohort: 0, velocity: [0.2, 0, 0] },
        { x: 0.8, y: 0, z: -0.8, cohort: 0, velocity: [0.3, 0, 0] }
      ],
    });
  });
  const openGroup = async (title) => {
    const summary = page.locator("summary.control-group-title", { hasText: title }).first();
    const details = summary.locator("xpath=..");
    if (await details.getAttribute("open") === null) await summary.click({ position: { x: 4, y: 4 } });
  };
  await openGroup("Interact");
  const inspect = page.getByTestId("inspection-mode-checkbox");
  if (!(await inspect.isChecked())) await inspect.check();
  await page.waitForTimeout(300);
  const bounds = await page.getByTestId("simulation-canvas").boundingBox();
  if (!bounds) throw new Error("No simulation canvas for picking test");
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.getByTestId("picked-particle").waitFor({ timeout: 15000 });
  await page.getByTestId("measure-particle-sensors").click();
  await page.getByTestId("particle-sensor-reading").waitFor({ timeout: 15000 });
  const overlay = page.getByTestId("particle-sensor-overlay");
  await overlay.waitFor({ timeout: 15000 });
  for (const label of ["Left", "Right", "Up", "Down"]) {
    await overlay.getByTestId(`sensor-ray-${label}`).first().waitFor({ timeout: 5000 });
    await overlay.getByTestId(`sensor-density-bar-${label}`).first().waitFor({ state: "attached", timeout: 5000 });
  }
  await overlay.getByTestId("sensor-selected-individual").first().waitFor({ timeout: 5000 });
  await overlay.getByTestId("sensor-velocity-vector").first().waitFor({ timeout: 5000 });
  const tickLabel = await overlay.getByTestId("sensor-tick-label").first().textContent();
  if (!/tick \d+ · selected individual #\d+/.test(tickLabel ?? "")) throw new Error("Sampled-tick label missing: " + tickLabel);
  await page.getByTestId("sensor-density-table").waitFor({ timeout: 5000 });
  await page.getByText("Effective Fourier coefficients").click();
  const coeffCount = await page.getByTestId("sensor-coefficient-count").textContent();
  if (!/^\s*80 effective coefficients\s*$/.test(coeffCount ?? "")) throw new Error("Coefficient count wrong: " + coeffCount);
  const coeffRows = await page.getByTestId("sensor-coefficient-table").locator("tbody tr").count();
  if (coeffRows !== 10) throw new Error("Coefficient rows: " + coeffRows);
  report.sections.overlay = { tickLabel, coeffCount: coeffCount.trim(), coeffRows };
  ok("sensor-overlay-ui");
  await page.getByRole("button", { name: "Hide sensor overlay", exact: true }).click();
  await page.getByTestId("particle-sensor-reading").waitFor({ state: "detached", timeout: 5000 });
  ok("sensor-overlay-hide");

  // 2. Live pin UX: enable metabolism, pick, read slot lifetime, pin, follow, live sensor
  //    samples, release, reacquire, then starve the pinned lifetime and confirm the
  //    explicit ended/released status instead of following a reused slot.
  await openGroup("Resource metabolism");
  await page.locator("label", { hasText: "Enable resource metabolism" }).locator("input[type=checkbox]").check();
  await page.waitForFunction(() => window.__lifesimDiagnostics?.().playing !== undefined, null, { timeout: 15000 });
  await page.evaluate(() => window.__lifesimSetPlaying(true));
  await page.waitForTimeout(1500);
  let picked = false;
  for (const [dx, dy] of [[0.5, 0.5], [0.45, 0.48], [0.55, 0.52], [0.5, 0.45], [0.5, 0.55]]) {
    await page.mouse.click(bounds.x + bounds.width * dx, bounds.y + bounds.height * dy);
    try { await page.getByTestId("picked-particle").waitFor({ timeout: 4000 }); picked = true; break; } catch {}
  }
  if (!picked) throw new Error("Could not pick a particle in the live metabolic world");
  await page.getByRole("button", { name: "Read current slot lifetime" }).click();
  await page.getByTestId("pin-lifetime").waitFor({ timeout: 10000 });
  await page.getByTestId("pin-lifetime").click();
  await page.getByTestId("pinned-lifetime").waitFor({ timeout: 10000 });
  const pinnedText = await page.getByTestId("pinned-lifetime").textContent();
  await page.getByTestId("follow-lifetime").check();
  await page.getByText("Live sensor samples (8 Hz maximum)").locator("input").check();
  await page.getByTestId("particle-sensor-reading").waitFor({ timeout: 15000 });
  report.sections.livePin = { pinnedText, follow: true, liveSensorSamples: true };
  ok("live-pin-follow-sampling");
  await page.getByRole("button", { name: "Release pin" }).click();
  await page.getByTestId("pinned-lifetime").waitFor({ state: "detached", timeout: 10000 });
  await page.getByTestId("pin-lifetime").waitFor({ timeout: 10000 });
  await page.getByTestId("pin-lifetime").click();
  await page.getByTestId("pinned-lifetime").waitFor({ timeout: 10000 });
  ok("pin-release-reacquire");
  // Starve the pinned lifetime: basal cost 1/tick, no intake. The pin must end explicitly.
  await page.locator("label", { hasText: "Basal cost per tick" }).locator("input[type=range]").fill("1");
  await page.locator("label", { hasText: "Maximum intake per tick" }).locator("input[type=range]").fill("0");
  await page.getByTestId("lifetime-status").waitFor({ timeout: 20000 });
  const status = await page.getByTestId("lifetime-status").textContent();
  if (!/ended|released/.test(status ?? "")) throw new Error("Unexpected lifetime status: " + status);
  report.sections.pinDeath = { status: status.trim() };
  ok("pinned-lifetime-death");
  await page.evaluate(() => window.__lifesimSetPlaying(false));
  await page.waitForFunction(() => window.__lifesimDiagnostics?.().playing === false, null, { timeout: 15000 });
  // 3. Sensor probe acceptance: authored distances 2 and 3 (inside the supported 0-3 range),
  //    authored-vs-procedural rules, tap geometry, gain scaling, field density, vacant identity.
  const zeroRule = Array(80).fill(0);
  const lateralRule = zeroRule.slice(); lateralRule[5] = 1;
  const traitConfig = { cohorts: 4, dt: 1, drag: 1, globalForceMult: 1, axialForce: 1, lateralForce: 1, strafePower: 0, symmetryAxes: 0, absoluteOrientation: 1, energy: 0, restlessness: 0, mips: 0, anisoFollow: 0, flockAlign: 0, flockSeparate: 0, chemotaxis: 0, quorumStrength: 0, quorumArrest: 0, runTumble: 0, speciesForce: 0, predator: 0, alarm: 0, cyclicPursuit: 0, domainShape: 0, cohortRules: [] };
  const disabledMetabolism = { enabled: false, initialFood: 1, initialEnergy: 0.25, basalCost: 0, movementCost: 0, intake: 1, replenishment: 0 };
  const sensorProbe = await probe({
    config: { ...traitConfig, globalForceMult: 0, depositMass: 1, metabolism: disabledMetabolism, sensorDistance: 2, sensorAngle: 0.25, sensorGain: 1, cohortRules: [{ cohort: 0, coefficients: zeroRule, traits: { sensorDistance: 2, sensorGain: 1 } }, { cohort: 1, coefficients: lateralRule, traits: { sensorDistance: 3, sensorGain: 0.5 } }] },
    seedParticles: [{ position: [0, 0, 0], velocity: [0, 0, 0.02], cohort: 0 }, { position: [0.4, 0, 0], velocity: [0, 0, 0.02], cohort: 1 }], sensorProbes: [0, 1, 2]
  });
  console.log("SENSOR_INSPECTION_RAW " + JSON.stringify(sensorProbe?.sensorReadings));
  const firstSensor = sensorProbe?.sensorReadings?.[0], secondSensor = sensorProbe?.sensorReadings?.[1];
  const distanceOf = (tap, reading) => Math.hypot(...tap.position.map((v, i) => v - reading.position[i]));
  console.log("SENSOR_FAILDATA " + JSON.stringify(sensorProbe?.sensorReadings?.map(r => r && { id: r.id, pos: r.position, authored: r.authoredRule, scaling: r.sensorScaling, force: r.force, strafe: r.strafe, tapDist: r.taps.map(t => Math.hypot(...t.position.map((v, i) => v - r.position[i]))), densities: r.taps.map(t => t.density), ruleNonzero: r.rule.flatMap(x => [...x.frequency, ...x.amplitude]).some(v => v !== 0) })))
  if (!firstSensor || !secondSensor || sensorProbe.sensorReadings[2] !== null ||
      !firstSensor.authoredRule || !secondSensor.authoredRule ||
      firstSensor.taps.length !== 4 || secondSensor.taps.length !== 4 ||
      firstSensor.taps.some(t => Math.abs(distanceOf(t, firstSensor) - 0.02) > 0.00001) ||
      secondSensor.taps.some(t => Math.abs(distanceOf(t, secondSensor) - 0.03) > 0.00001) ||
      Math.abs(firstSensor.sensorScaling - 19.4275) > 0.00001 || Math.abs(secondSensor.sensorScaling - 19.4275 / 2) > 0.00001 ||
      firstSensor.rule.flatMap(r => [...r.frequency, ...r.amplitude]).some(v => v !== 0) ||
      !secondSensor.rule.flatMap(r => [...r.frequency, ...r.amplitude]).some(v => v !== 0) ||
      !firstSensor.taps.some(t => t.density > 0) || firstSensor.force.some(v => v !== 0) || secondSensor.force.some(v => v !== 0)) {
    throw new Error("Sensor geometry, authored coefficients, field sampling or vacant ID regression");
  }
  report.sections.sensorGeometry = { first: firstSensor, second: secondSensor };
  ok("sensor-probe-acceptance");

  // 4. Lifetime-aware pin identity: current serial observed; stale serial, saturated serial,
  //    vacant slot, restored-world epoch and death all rejected.
  const foodOptions = { steps: 1, measureMetabolism: true, initialPopulationFraction: 0, config: { ...traitConfig, width: 64, height: 64, depth: 64, globalForceMult: 0, cohortRules: [{ cohort: 0, coefficients: zeroRule }], metabolism: { enabled: true, initialFood: 1, initialEnergy: 0.25, basalCost: 0, movementCost: 0, intake: 1, replenishment: 0 } } };
  const pinOptions = {
    ...foodOptions, seedParticles: [
      { position: [-0.3, 0, -0.4], velocity: [0, 0, 0.02], cohort: 0, storedEnergy: 0.5, lifetime: 3 },
      { position: [0.4, 0, 0.3], velocity: [0, 0, 0.01], cohort: 1, storedEnergy: 0.125, lifetime: 0xffffffff }
    ],
    config: { ...foodOptions.config, metabolism: { ...disabledMetabolism, ...foodOptions.config.metabolism, enabled: true, initialFood: 0, basalCost: 0, movementCost: 0, intake: 0 } },
    lifetimeProbes: [{ id: 0, serial: 3 }, { id: 0, serial: 2 }, { id: 1, serial: 0xffffffff }, { id: 2, serial: 1 }]
  };
  const pinProbe = await probe(pinOptions);
  const pinReplay = await probe({ ...pinOptions, snapshotRoundTrip: true, lifetimeProbes: [{ id: 0, serial: 3, originalEpoch: true }, { id: 0, serial: 3 }] });
  const pinDeath = await probe({ ...pinOptions, config: { ...pinOptions.config, metabolism: { ...pinOptions.config.metabolism, basalCost: 1 } } });
  console.log("PIN_PROBE " + JSON.stringify(pinProbe?.lifetimeProbes));
  console.log("PIN_REPLAY " + JSON.stringify(pinReplay?.lifetimeProbes));
  console.log("PIN_DEATH " + JSON.stringify(pinDeath?.lifetimeProbes));
  const observed = pinProbe?.lifetimeProbes?.[0];
  if (!observed || observed.particle.id !== 0 || observed.lifetime.lifetime !== 3 ||
      pinProbe.lifetimeProbes.slice(1).some(Boolean) || pinReplay?.lifetimeProbes?.[0] !== null || pinReplay?.lifetimeProbes?.[1]?.lifetime.lifetime !== 3 ||
      !pinDeath?.lifetimeProbes || pinDeath.lifetimeProbes.some(Boolean)) {
    throw new Error("Lifetime tracking matched a stale, dead, saturated, or restored identity");
  }
  report.sections.lifetimeIdentity = { observed, rejected: pinProbe.lifetimeProbes.slice(1), replay: pinReplay.lifetimeProbes, death: pinDeath.lifetimeProbes };
  ok("lifetime-identity-rejections");

  // 5. Reference-value cross-check: overlay DOM values vs an independent CPU decode of the
  //    same raw GPU probe payload, at camera distances 1.5 / 3.15 / 8 and sparse/dense populations.
  //    Tolerance: exact string equality at the displayed precision (both sides format the same
  //    float32 payload; f32->f64 conversion is exact, so any mismatch is a real defect).
  const independentDecode = (raw) => {
    if (!raw || raw.length !== 128 || !(raw[3] > 0)) return null;
    const v3 = word => raw.slice(word * 4, word * 4 + 3);
    return {
      cohort: raw[3] - 1,
      position: v3(0),
      velocity: v3(1),
      localRate: raw[7],
      force: v3(2),
      authoredRule: raw[11] > 0,
      strafe: v3(3),
      gain: raw[15],
      taps: [0, 1, 2, 3].map(i => ({ label: ["Left", "Right", "Up", "Down"][i], position: v3(4 + i), density: raw[(4 + i) * 4 + 3], signal: v3(8 + i) })),
      rule: Array.from({ length: 10 }, (_, i) => ({ frequency: raw.slice((12 + i * 2) * 4, (13 + i * 2) * 4), amplitude: raw.slice((13 + i * 2) * 4, (14 + i * 2) * 4) }))
    };
  };
  const fmt = arr => arr.map(n => n.toFixed(4)).join(", ");
  const cellTexts = async (testid) => {
    const rows = page.getByTestId(testid).locator("tbody tr");
    const count = await rows.count();
    const out = [];
    for (let r = 0; r < count; r++) {
      const cells = rows.nth(r).locator("td");
      const cn = await cells.count();
      const row = [];
      for (let c = 0; c < cn; c++) row.push(((await cells.nth(c).textContent()) ?? "").trim());
      out.push(row);
    }
    return out;
  };
  let prng = 987654321;
  const rnd = () => { prng = (prng * 1103515245 + 12345) & 0x7fffffff; return prng / 0x7fffffff; };
  const densePopulation = [{ x: 0, y: 0, z: 0, cohort: 0, velocity: [0.1, 0, 0] }];
  for (let n = 0; n < 2000; n++) densePopulation.push({ x: (rnd() - 0.5) * 1.2, y: (rnd() - 0.5) * 1.2, z: (rnd() - 0.5) * 1.2, cohort: n % 4, velocity: [(rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.1] });
  const sparsePopulation = [
    { x: 0, y: 0, z: 0, cohort: 0, velocity: [0.1, 0, 0] },
    { x: 0, y: 0, z: -0.4, cohort: 0, velocity: [0.2, 0, 0] },
    { x: 0.8, y: 0, z: -0.8, cohort: 0, velocity: [0.3, 0, 0] }
  ];
  const crossChecks = [];
  for (const [populationName, population] of [["sparse", sparsePopulation], ["dense", densePopulation]]) {
    for (const distance of [1.5, 3.15, 8]) {
      const step = name => console.log(`CC_STEP ${populationName}@${distance} ${name}`);
      await page.evaluate(async spec => {
        await window.__lifesimLoadParityScene(spec);
      }, {
        camera: { yaw: 0, pitch: 0, distance, panX: 0, panY: 0, fov: 60, focusDistance: 1, aperture: 0, dofBlur: 0, dofEnabled: false },
        particles: population
      });
      step("scene-loaded");
      await openGroup("Interact");
      if (!(await inspect.isChecked())) await inspect.check();
      await page.waitForTimeout(250);
      await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await page.getByTestId("picked-particle").waitFor({ timeout: 15000 });
      step("picked");
      await page.getByTestId("measure-particle-sensors").click({ timeout: 10000 });
      await page.getByTestId("particle-sensor-reading").waitFor({ timeout: 15000 });
      const overlayNow = page.getByTestId("particle-sensor-overlay");
      await overlayNow.waitFor({ timeout: 15000 });
      step("measured");
      const tickText = await overlayNow.getByTestId("sensor-tick-label").first().textContent({ timeout: 10000 });
      step("tick");
      const pickedId = Number(/selected individual #(\d+)/.exec(tickText ?? "")?.[1]);
      if (!Number.isInteger(pickedId)) throw new Error(`No picked individual id in "${tickText}"`);
      const panel = page.getByTestId("particle-sensor-reading");
      const densityRows = await cellTexts("sensor-density-table");
      step("density-table");
      await page.getByText("Effective Fourier coefficients").click({ timeout: 10000 });
      const coeffRows = await cellTexts("sensor-coefficient-table");
      step("coefficients");
      const forceText = ((await panel.locator("p", { hasText: "Rule force:" }).textContent()) ?? "").replace("Rule force:", "").trim();
      const strafeText = ((await panel.locator("p", { hasText: "Strafe:" }).textContent()) ?? "").replace("Strafe:", "").trim();
      const barLabels = {};
      for (const label of ["Left", "Right", "Up", "Down"]) {
        barLabels[label] = ((await overlayNow.getByTestId(`sensor-density-label-${label}`).first().textContent({ timeout: 10000 })) ?? "").trim();
      }
      step("bars");
      step("vectors");
      const raw = await page.evaluate(id => window.__lifesimReadSensorRaw(id), pickedId);
      step("raw");
      const expected = independentDecode(raw);
      if (!expected) throw new Error(`Independent decode failed for picked id ${pickedId} (raw ${raw ? "inactive/short" : "null"})`);
      const mismatches = [];
      const compare = (field, domValue, expectedValue) => { if (domValue !== expectedValue) mismatches.push({ field, dom: domValue, expected: expectedValue }); };
      if (densityRows.length !== 4) mismatches.push({ field: "densityRows", dom: String(densityRows.length), expected: "4" });
      densityRows.forEach((row, i) => {
        const tap = expected.taps[i];
        if (!tap) return;
        compare(`density-table.${tap.label}.label`, row[0], tap.label);
        compare(`density-table.${tap.label}.density`, row[1], tap.density.toFixed(4));
        compare(`density-table.${tap.label}.signalMagnitude`, row[2], Math.hypot(...tap.signal).toFixed(4));
      });
      for (const label of ["Left", "Right", "Up", "Down"]) {
        const tap = expected.taps.find(t => t.label === label);
        compare(`density-bar.${label}`, barLabels[label], tap.density.toFixed(3));
      }
      compare("panel.force", forceText, fmt(expected.force));
      compare("panel.strafe", strafeText, fmt(expected.strafe));
      if (coeffRows.length !== 10) mismatches.push({ field: "coeffRows", dom: String(coeffRows.length), expected: "10" });
      coeffRows.forEach((row, i) => {
        const center = expected.rule[i];
        if (!center) return;
        compare(`coefficients.${i}.index`, row[0], String(i + 1));
        compare(`coefficients.${i}.frequency`, row[1], fmt(center.frequency));
        compare(`coefficients.${i}.amplitude`, row[2], fmt(center.amplitude));
      });
      crossChecks.push({ population: populationName, cameraDistance: distance, pickedId, tick: tickText, mismatches });
      if (mismatches.length) throw new Error(`Overlay cross-check mismatch (${populationName}, distance ${distance}): ` + JSON.stringify(mismatches.slice(0, 8)));
      console.log(`CROSS_CHECK_OK ${populationName} @${distance} picked #${pickedId} (${densityRows.length} density rows, ${coeffRows.length} coefficient rows, 0 mismatches)`);
    }
  }
  report.sections.overlayCrossCheck = { tolerance: "exact string equality at displayed precision", cases: crossChecks };
  ok("overlay-reference-cross-check");

  // 6. Pin/follow stress: 50 restore/reacquire cycles. Each cycle asserts that the current
  //    identity resolves without drift, while stale/unborn serials, the saturated 0xffffffff
  //    serial, vacant slots, dead lifetimes and stale epochs are all rejected (no wrong-individual follow).
  const stressCycles = 50;
  const stressFailures = [];
  const stressBase = {
    steps: 1, initialPopulationFraction: 0,
    config: { ...traitConfig, width: 64, height: 64, depth: 64, globalForceMult: 0, cohortRules: [{ cohort: 0, coefficients: zeroRule }], metabolism: { ...disabledMetabolism, enabled: true, initialFood: 0, initialEnergy: 0.25, basalCost: 0, movementCost: 0, intake: 0, replenishment: 0 } }
  };
  const stressSeeds = serial => [
    { position: [-0.3, 0, -0.4], velocity: [0, 0, 0.02], cohort: 0, storedEnergy: 0.5, lifetime: serial },
    { position: [0.4, 0, 0.3], velocity: [0, 0, 0.01], cohort: 1, storedEnergy: 0.125, lifetime: 0xffffffff }
  ];
  for (let cycle = 0; cycle < stressCycles; cycle++) {
    const serial = 1 + cycle;
    const seedParticles = stressSeeds(serial);
    const identity = await probe({
      ...stressBase, seedParticles, sensorProbes: [0, 0],
      lifetimeProbes: [{ id: 0, serial }, { id: 0, serial: serial + 1 }, { id: 1, serial: 0xffffffff }, { id: 2, serial: 1 }]
    });
    const resolved = identity?.lifetimeProbes?.[0];
    if (!resolved || resolved.particle.id !== 0 || resolved.lifetime.lifetime !== serial || resolved.lifetime.slotId !== 0) {
      stressFailures.push({ cycle, kind: "current-identity", got: identity?.lifetimeProbes?.[0] });
    }
    if (identity?.lifetimeProbes?.slice(1).some(Boolean)) stressFailures.push({ cycle, kind: "wrong-identity-accepted", got: identity?.lifetimeProbes?.slice(1) });
    const [sampleA, sampleB] = identity?.sensorReadings ?? [];
    if (!sampleA || !sampleB || sampleA.id !== 0 || sampleB.id !== 0 || JSON.stringify(sampleA) !== JSON.stringify(sampleB)) {
      stressFailures.push({ cycle, kind: "sample-drift", a: sampleA, b: sampleB });
    }
    const dead = await probe({ ...stressBase, seedParticles, config: { ...stressBase.config, metabolism: { ...stressBase.config.metabolism, basalCost: 1 } }, lifetimeProbes: [{ id: 0, serial }, { id: 0, serial: serial + 1 }, { id: 1, serial: 0xffffffff }, { id: 2, serial: 1 }] });
    if (!dead?.lifetimeProbes || dead.lifetimeProbes.some(Boolean)) stressFailures.push({ cycle, kind: "dead-lifetime-followed", got: dead?.lifetimeProbes });
    const restored = await probe({ ...stressBase, seedParticles, snapshotRoundTrip: true, lifetimeProbes: [{ id: 0, serial, originalEpoch: true }, { id: 0, serial }] });
    if (restored?.lifetimeProbes?.[0] !== null) stressFailures.push({ cycle, kind: "stale-epoch-followed", got: restored?.lifetimeProbes?.[0] });
    const reacquired = restored?.lifetimeProbes?.[1];
    if (!reacquired || reacquired.particle.id !== 0 || reacquired.lifetime.lifetime !== serial) stressFailures.push({ cycle, kind: "reacquire-drift", got: reacquired });
    if ((cycle + 1) % 10 === 0) { console.log(`PIN_STRESS_PROGRESS ${cycle + 1}/${stressCycles} cycles, failures so far: ${stressFailures.length}`); save(); }
  }
  if (stressFailures.length) throw new Error("Pin/follow stress failures: " + JSON.stringify(stressFailures.slice(0, 5)));
  report.sections.pinFollowStress = { cycles: stressCycles, assertionsPerCycle: ["current resolves", "unborn serial rejected", "saturated rejected", "vacant rejected", "no sample drift", "dead rejected", "stale epoch rejected", "reacquire stable"], failures: [] };
  ok("pin-follow-stress-50-cycles");

  console.log("INSPECTION_VERIFY_OK " + JSON.stringify(report.sections, null, 2));
} catch (error) {
  report.failures.push(String(error && error.stack || error));
  console.error("INSPECTION_VERIFY_FAILED", error);
} finally {
  await save();
  if (browser) await browser.close();
  server.kill();
}
process.exit(report.failures.length ? 1 : 0);
