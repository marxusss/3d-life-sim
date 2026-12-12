import { createContext, memo, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PointerEvent, ReactNode } from "react";
import { sliderPosToValue, sliderValueToPos } from "./sliderCurve";
import {
  loadRandomizeInclusion,
  pickRandomOption,
  randomCurvedValue,
  randomHexColor,
  randomNumericValue,
  saveRandomizeInclusion,
  type RandomizeInclusion
} from "./randomize";
import type { RenderControls } from "./renderControls";
import { inspectionRenderControls } from "./particleInspection";
import type { ParticlePick } from "./gpuParticlePicking";
import { decodeWorldSnapshot, encodeWorldSnapshot, type WorldSnapshot } from "./worldSnapshot";
import { editParticleRegion, regionParticleIndices, type RegionSelection, type RegionEdit } from "./particleRegionEdit";
import type { WorldCheckpointHistory } from "./worldCheckpointHistory";
import { WorldSnapshotPanel, type WorldSnapshotPanelHandle } from "./WorldSnapshotPanel";
import { worldForceEditCheckpoints } from "./worldForceUndo";
import { WorldForcePanel } from "./WorldForcePanel";
import { PheromonePanel } from "./PheromonePanel";
import { sanitizePheromones } from "./pheromoneChannels";
import { ParticleSensorOverlay, SensorReadingPanel } from "./ParticleSensorOverlay";
import type { ParticleSensorReading } from "./particleSensorProbe";
import { ResourceMetabolismPanel } from "./ResourceMetabolismPanel";
import type { FoodSliceAxis } from "./foodSlice";
import { EvolutionLabPanel } from "./EvolutionLabPanel";
import { countContactBonds, runEvolutionComparison, runEvolutionSweep, type EvolutionExperiment, type EvolutionSweepRequest, type EvolutionSweepResult } from "./evolutionLab";
import { EMPTY_RENDER_RETRY_STATE, nextRenderRetryDecision, type RenderRetryState } from "./renderRetryPolicy";
import { GENOME_WORDS, NEUTRAL_GENES } from "./behavioralGenome";
import { ACTIVITY_UNIT, LINEAGE_WORDS, MIN_ACTIVITY, MAX_ACTIVITY, RESOURCE_UNIT, sanitizeMetabolism, type LifetimeRecord } from "./resourceMetabolism";
import { CohortRulePanel } from "./CohortRulePanel";
import { sanitizeCohortRules } from "./cohortRules";
import { WorldObjectOverlay } from "./WorldObjectOverlay";
import { blocksWorldCohort, isSolidWorldObject, sanitizeWorldForces, worldObjectSignedDistance, type WorldForce } from "./worldForces";
import {
  defaultGpuSim3dConfig,
  GpuSim3dSummary,
  runWebGpuComputeConformance,
  summarizeCompute3d
} from "./gpuSim3d";
import {
  defaultLiveGpu3dConfig,
  LiveGpu3dConfig,
  LiveGpu3dDiagnostics,
  MAX_SIMULATION_SPEED,
  RealtimeGpuSim3d
} from "./realtimeGpuSim3d";
import { analyzeParticleOscillation, type ParticleOscillationReport } from "./particleOscillationProbe";
import { createAutomationRecorder, type AutomationRecording } from "./automationRecorder";
import { createPerformanceAudioRecorder, audioExtensionFor, type PerformanceAudioRecording } from "./performanceAudioRecorder";
import { getLivePreset, liveParticleStep, livePresets, maxLiveParticles, minLiveParticles } from "./livePresets";
import { clampParticleCount } from "./particleLimits";
import {
  clampRayResolution,
  maxRayResolution,
  minRayResolution,
  referenceRayResolution,
  rayResolutionStep
} from "./renderTarget";
import { maxVolumeSize, minVolumeSize, volumeStep } from "./volumeLimits";
import { MIN_TRAIL_RADIUS, maxGpuTrailRadius, maxSupportedTrailRadius, normalizeTrailKernel } from "./trailRadius";
import { probeWebGpu, WebGpuDiagnostics } from "./webgpu";
import {
  SwimmerTracker,
  PARTICLE_STRIDE,
  pickParticle,
  springStep,
  epsForParticleCount,
  DEFAULT_TRACKER_PARAMS,
  type Ray,
  type Spring
} from "./cameraTracking";
import { rayForNdc, rayPointAtCameraDepth, worldToCamera, focalToFocus, focusToFocal, type CameraMath3d, type Vec3 } from "./cameraMath3d";
import {
  pointerToolHints,
  pointerToolLabel,
  pointerToolVerb,
  pointerTools,
  type PointerForceTool,
  type PointerInteraction,
  type PointerTool
} from "./pointerInteraction";
import { TIMELINE_FPS, TIMELINE_TOTAL_FRAMES, advanceFrame, normalizeLoop, planSeek, type TimelineState } from "./timeline";
import { useTimelineTransport } from "./useTimelineTransport";
import { createCameraRecorder, type CameraPose } from "./cameraRecorder";
import { audioMicFromLaunch, chooseBootSettingsId, demoLaunchFromSearch, embedFromLaunch, parallelPipelinesFromLaunch, shouldStartPlaying } from "./launchOptions";
import { isCoarsePointerClient, mobileParticleCount } from "./mobileLaunch";
import { curatedPresetIds, defaultCuratedPresetId } from "./curatedPresets";
import { maxPresetNameLength, sanitizePresetName } from "./presetFiles";
import { autoSaveBlockedMessage, autoSaveDebounceMs, autoSaveLaunchPolicy, autoSaveStorageKey, newerSnapshot } from "./autoSave";
import {
  createBrowserAudio,
  type BrowserAudioController,
  type BrowserAudioSnapshot,
  type BrowserAudioStatus
} from "./micAudio";
import { type AudioAnalysisFrame } from "./audioReactive";
import {
  createMotionAudioEngine,
  type MotionAudioEngine,
  type MotionAudioState
} from "./motionAudio";
import {
  computeMotionFeatures,
  meanSpeedByGroup,
  type MotionTelemetryPrevious
} from "./motionTelemetry";
import {
  applyAudioModulation,
  audioBuckets,
  createAudioModulationRuntime,
  defaultAudioPanelState,
  defaultSliderModulation,
  effectiveSliderRange,
  getSliderModulation,
  hasEnabledSliderModulation,
  sanitizeAudioPanelState,
  sanitizeSliderModulationSettings,
  updateAudioMeters,
  type AudioBucket,
  type AudioModulationRuntime,
  type AudioPanelState,
  type SliderModulationConfig,
  type SliderModulationSettings
} from "./audioModulation";
import {
  hasEnabledMidiMapping,
  mapMidiValue,
  midiAllInputsId,
  midiControlIndexKey,
  midiControlLabel,
  midiMappingFromControl,
  midiMappingMatches,
  midiMessageIndexKeys,
  parseMidiControlMessage,
  type MidiControlMessage
} from "./midiMapping";
import { selectDemoDriftCandidates, DEMO_DRIFT_DENYLIST } from "./demoDrift";
import { controlHint } from "./controlHints";

declare global {
  interface Window {
    __lifesimTrackState?: () => { active: boolean; members: number; centroid: readonly [number, number, number]; panX: number; panY: number; distance: number };
    __lifesimDiagnostics?: () => Record<string, unknown>;
    __lifesimEvolutionProbe?: (settings: EvolutionExperiment) => Promise<{ comparison: Awaited<ReturnType<typeof runEvolutionComparison>>; liveWorldPreserved: boolean }>;
    __lifesimEvolutionSweepProbe?: (request: EvolutionSweepRequest) => Promise<EvolutionSweepResult & { liveWorldPreserved: boolean }>;
    __lifesimCaptureState?: () => Promise<{
      manifest: Record<string, unknown>;
      fieldB64: string;
      particlesB64: string;
    } | null>;
    __lifesimParticleOscillationProbe?: (options?: {
      steps?: number;
      particleCount?: number;
      maxParticles?: number;
      topK?: number;
      snapDistance?: number;
      reset?: boolean;
      config?: Partial<LiveGpu3dConfig>;
    }) => Promise<(ParticleOscillationReport & {
      capStride: number;
      config: Pick<LiveGpu3dConfig, "particleCount" | "simulationSpeed" | "dt" | "sensorAngle" | "sensorDistance" | "drag" | "strafePower" | "strafeMomentum" | "axialForce" | "lateralForce" | "globalForceMult" | "hazardRate" | "cohorts" | "colorByCohort" | "boundaryMode">;
    }) | null>;
    // Deterministic byte-identity probe: reset -> render -> advanceSteps -> captureParticles -> FNV-1a
    // hash of the raw f32 bytes. Same inputs on one device => identical hash, so the emergent-behavior
    // E2E can assert all-zero == baseline and behaviorX>0 != off.
    __lifesimHashParticles?: (options?: {
      steps?: number;
      particleCount?: number;
      maxParticles?: number;
      reset?: boolean;
      config?: Partial<LiveGpu3dConfig>;
    }) => Promise<{ hash: string; fieldHash: string; particleCount: number; steps: number; maxDensity: number } | null>;
    // Wall-clock benchmark of N whole sim steps (advanceSteps awaits GPU completion). Used to prove
    // "off costs the same as baseline" and to measure each behavior's GPU cost when on.
    __lifesimBenchSteps?: (options?: {
      steps?: number;
      reps?: number;
      warmup?: number;
      particleCount?: number;
      config?: Partial<LiveGpu3dConfig>;
    }) => Promise<{ medianMs: number; samples: number[]; steps: number; particleCount: number } | null>;
    __lifesimLoadParityScene?: (spec: {
      name?: string;
      resolution?: { width: number; height: number };
      camera: { yaw: number; pitch: number; distance: number; panX: number; panY: number; fov: number; focusDistance: number; aperture: number; dofBlur: number; dofEnabled?: boolean };
      particles: Array<{ x: number; y: number; z: number; rgb?: [number, number, number]; cohort?: number; velocity?: [number, number, number]; hue?: number; sat?: number; val?: number; alpha?: number }>;
      renderControls?: Partial<RenderControls>;
      seedField?: boolean;
      inactiveUnused?: boolean;
    }) => Promise<{ canvasWidth: number; canvasHeight: number; particleCount: number; hdr?: { width: number; height: number; pixelsB64: string } | null; hdrError?: string }>;
    __parityReady?: boolean;
    __lifesimReadCanvasHDR?: () => Promise<{ width: number; height: number; pixelsB64: string } | null>;
    // Offline HDR replay-export hooks (driven by tools/hdr-export). ReplayBegin suspends the live
    // loop, seeds the sim config, and resets to frame 0. ReplayFrame steps the sim by the recorded
    // timestep delta, renders with the recorded controls (camera baked in) + audio, and returns the
    // linear HDR float pixels. ReplayEnd resumes the live loop.
    __lifesimReplayBegin?: (firstConfig: LiveGpu3dConfig) => Promise<void>;
    __lifesimReplayFrame?: (spec: {
      timestep: number;
      controls: RenderControls;
      config: LiveGpu3dConfig;
      audio: { low: number; mid: number; high: number };
      // Optional forced render aspect (width / height). The exporter passes 9/16 for portrait so the
      // output is exactly 9:16 regardless of the replay browser window; omitted = follow the canvas.
      aspect?: number;
    }) => Promise<{ width: number; height: number; bytesPerRow: number; halfB64: string } | null>;
    __lifesimReplayEnd?: () => void;
    // Timeline evidence hooks: deterministically seek to a frame (resolves after that
    // frame renders), and set the orbit camera instantly (no smoothing) for reproducible
    // camera moves during sequence capture.
    __lifesimTimelineSeek?: (frame: number) => Promise<number>;
    __lifesimSetCameraOrbit?: (pose: { yaw: number; pitch: number; distance: number; panX?: number; panY?: number }) => void;
    __lifesimSetPlaying?: (playing: boolean) => void;
    __lifesimReadSensorRaw?: (id: number) => Promise<number[] | null>;
    __lifesimSetRenderControl?: (patch: Partial<RenderControls>) => void;
    __lifesimSetSplatPrepass?: (enabled: boolean) => void;
    __lifesimSetComputeSplat?: (enabled: boolean) => void;
    __lifesimSetSplatScanline?: (enabled: boolean) => void;
    __lifesimSetFieldTextureSensing?: (enabled: boolean) => void;
    __lifesimSetParticleSort?: (enabled: boolean) => void;
    __lifesimSetNativeBrushClear?: (enabled: boolean) => void;
    // Init-time flag (see RealtimeGpuSim3d.parallelPipelineCompile): only takes effect on the
    // next pipeline build, so callers must set it before first init (or use ?parallelPipelines=1).
    __lifesimSetParallelPipelineCompile?: (enabled: boolean) => void;
    __lifesimApplyPreset?: (preset: SavedSettingsPreset) => void;
    __lifesimInjectAudioFrame?: (frame: AudioAnalysisFrame, dtSec?: number) => void;
    __lifesimInjectMidiMessage?: (data: ArrayLike<number>, inputId?: string, inputName?: string) => void;
    __lifesimBrowserAudio?: () => BrowserAudioSnapshot;
    __lifesimPersistHmrSettings?: () => void;
    // Forces the renderer through its device-loss rebuild path; used by the HMR/device-recovery
    // browser regression script (scripts/hmr-recovery-check.mjs).
    __lifesimSimulateDeviceLoss?: () => void;
    // Incremented once per App mount. React StrictMode mounts twice in dev; a Fast Refresh
    // remount adds another pair, which lets the browser regression script prove a remount ran.
    __lifesimAppMounts?: number;
    // Pointer brush readout for browser checks: active while a tool drag is held, plus the
    // last picked 3D point and the current strength/radius.
    __lifesimPointerState?: () => {
      tool: PointerTool;
      active: boolean;
      center: readonly [number, number, number] | null;
      strength: number;
      radius: number;
    };
    // Deterministic GPU probe: reset, capture radial spread, step with a fixed brush, capture
    // again. Proves the force is applied on the GPU without relying on screenshots.
    __lifesimPointerProbe?: (options?: {
      persistent?: boolean;
      tool?: PointerForceTool;
      center?: [number, number, number];
      strength?: number;
      radius?: number;
      steps?: number;
      particleCount?: number;
      initialPopulationFraction?: number;
      paintCohort?: number;
      settleSteps?: number;
      worldForces?: WorldForce[];
      measureField?: boolean;
      measureMetabolism?: boolean;
      foodSliceProbes?: { axis: FoodSliceAxis; fraction: number }[];
      lifetimeProbes?: { id: number; serial: number; originalEpoch?: boolean }[];
      sensorProbes?: number[];
      measurePortals?: boolean;
      measurePheromones?: boolean;
      measureContacts?: boolean;
      seedPheromones?: { voxel:[number,number,number]; channels:[number,number,number,number] }[];
      snapshotRoundTrip?: boolean;
      seedParticles?: { position: [number, number, number]; velocity: [number, number, number]; cohort: number; metabolicActivity?: number; storedEnergy?: number; lifetime?: number; parentSeedIndex?: number; parentLifetime?: number; genome?: {seed:number;packed:number;memory?:number} }[];
      config?: Partial<LiveGpu3dConfig>;
      stepConfig?: Partial<LiveGpu3dConfig>;
    }) => Promise<{
      tool: PointerForceTool;
      center: [number, number, number];
      steps: number;
      meanRadiusBefore: number;
      meanRadiusAfter: number;
      brushMeanRadiusBefore: number;
      brushMeanRadiusAfter: number;
      brushSampleCount: number;
      movedParticles: number;
      sampleCount: number;
      activeBefore: number;
      activeAfterBrush: number;
      activeAfter: number;
      paintedCohortCount: number;
      insideSolidsBefore: number;
      insideSolidsAfterBrush: number;
      insideSolidsAfter: number;
      meanActiveSpeed: number;
      fieldDensitySum: number | null;
      metabolismStats?: { energyUnits: number; foodUnits: number; minFoodUnits: number; depletedVoxels: number; energized: number; voxelCount: number; maxGeneration: number; descendants: number; meanActivity: number; minActivity: number; maxActivity: number; nonzeroEnergy?: number[]; lifetimes?: LifetimeRecord[] };
      activePositions?: number[][];
      lifetimeProbes?: ({ particle: ParticlePick; lifetime: LifetimeRecord } | null)[];
      sensorReadings?: (ParticleSensorReading|null)[];
      portalCooldowns?: number[];
      pheromoneTotals?: number[];
      contactBondCount?: number;
      foodSlices?: { axis: FoodSliceAxis; index: number; width: number; height: number; depth: number; tick: number; values: number[] }[];
    } | null>;
  }
}

const hmrRecoveryStorageKey = "3d-life-sim:hmr-recovery:v1";
type DisplayMode = "live";
type SavedSettingsPreset = {
  version: 1 | 2;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  presetId: string;
  displayMode: DisplayMode;
  controls: RenderControls;
  liveConfig: LiveGpu3dConfig;
  ui: SavedUiState;
  audio: SavedAudioState;
  fileBacked?: boolean;
};

type SavedAudioState = {
  panel: AudioPanelState;
  sliders: SliderModulationSettings;
};

type SavedUiState = {
  playing: boolean;
  overlay: boolean;
  viewLocked: boolean;
  showWorldObjects: boolean;
  motionAudio: { muted: boolean; volume: number };
  demoMode: boolean;
  frameCap: number;
  cameraOrbit: {
    enabled: boolean;
    speed: number;
  };
  timeline: {
    enabled: boolean;
    state: TimelineState;
  };
  trackingControls: TrackingControls;
};

type HmrRecoverySnapshot = {
  version: 1;
  savedAt: number;
  settings: SavedSettingsPreset;
  instantDemo: boolean;
  viewLocked: boolean;
  panelOpen: boolean;
  selectedSettingsId: string;
  selectedBuiltInPresetId: string;
};

// The last automatic save. Unlike the short-lived HMR session snapshot it has no expiry: it is the
// normal restore path after the tab is closed and reopened.
type AutoSaveSnapshot = {
  version: 1;
  savedAt: number;
  settings: SavedSettingsPreset;
  instantDemo: boolean;
  panelOpen: boolean;
  selectedSettingsId: string;
  selectedBuiltInPresetId: string;
};

// A snapshot is written immediately before every HMR update (Fast Refresh included). If the update
// preserves App's state the snapshot is never read; rejecting stale entries keeps a later manual
// reload from resurrecting settings captured minutes ago.
const hmrRecoveryMaxAgeMs = 60_000;

type MidiInputState = "connected" | "disconnected";
type MidiInputConnection = "open" | "closed" | "pending";

type MidiMessageEventLike = Event & {
  data?: ArrayLike<number>;
};

type MidiInputLike = EventTarget & {
  id: string;
  name?: string | null;
  state?: MidiInputState;
  connection?: MidiInputConnection;
  onmidimessage?: ((event: MidiMessageEventLike) => void) | null;
};

type MidiAccessLike = EventTarget & {
  inputs: { values: () => IterableIterator<MidiInputLike> };
  onstatechange?: (() => void) | null;
};

type MidiInputInfo = {
  id: string;
  name: string;
  state: MidiInputState;
  connection: MidiInputConnection;
};

type MidiPanelStatus = {
  supported: boolean;
  enabled: boolean;
  error: string | null;
  messageCount: number;
  lastMessage: string | null;
};

type OrbitCamera = {
  yaw: number;
  pitch: number;
  distance: number;
  panX: number;
  panY: number;
  fov: number;
  targetYaw: number;
  targetPitch: number;
  targetDistance: number;
  targetPanX: number;
  targetPanY: number;
  targetFov: number;
};

type ViewportDragMode = "orbit" | "pan" | "interact";

const cameraDefaults = {
  yaw: 0.42,
  pitch: -0.32,
  distance: 3.15
};

type TrackingControls = {
  follow: boolean;
  look: boolean;
  followSpeed: number;
  followSmoothing: number;
  lookSpeed: number;
  lookSmoothing: number;
  followDistance: number;
  followHeight: number;
  cohesion: number;
};

const trackingDefaults: TrackingControls = {
  follow: false,
  look: false,
  followSpeed: 3,
  followSmoothing: 1,
  lookSpeed: 4,
  lookSmoothing: 1,
  followDistance: 3.15,
  followHeight: 0,
  cohesion: 0.5
};

type SliderRegistryEntry = {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  onChange: (value: number) => void;
};

type SliderTarget = { key: string; label: string; min: number; max: number; step: number };

type SliderModulationContextValue = {
  expandedKey: string | null;
  settings: SliderModulationSettings;
  midiStatus: MidiPanelStatus;
  midiLearningKey: string | null;
  register: (key: string, entry: SliderRegistryEntry | null) => void;
  sliderTargets: SliderTarget[];
  setExpandedKey: (key: string | null) => void;
  updateConfig: (key: string, config: SliderModulationConfig) => void;
  startMidiLearn: (key: string) => void;
  cancelMidiLearn: () => void;
};

const SliderModulationContext = createContext<SliderModulationContextValue | null>(null);

type RandomizePrefsContextValue = {
  isIncluded: (key: string) => boolean;
  setIncluded: (key: string, included: boolean) => void;
};

const RandomizePrefsContext = createContext<RandomizePrefsContextValue | null>(null);

type RandomizeSectionContextValue = {
  id: string;
  register: (key: string, randomize: () => void) => () => void;
};

const RandomizeSectionContext = createContext<RandomizeSectionContextValue | null>(null);

const renderControlSliderTargets = {
  "p-bright": "particleBrightness",
  "particle-size-slider": "particleSizePx",
  "p-opacity": "particleOpacity",
  "particle-density-cutoff-slider": "particleDensityCutoff",
  "particle-density-radius-slider": "particleDensityRadius",
  "particle-density-normalize-slider": "particleDensityNormalize",
  "particle-density-softness-slider": "particleDensitySoftness",
  "particle-support-mask-slider": "particleSupportMask",
  "particle-support-radius-slider": "particleSupportRadius",
  "particle-support-neighbors-slider": "particleSupportNeighbors",
  "particle-support-flow-slider": "particleSupportFlow",
  "particle-stretch-min-slider": "particleStretchMin",
  "particle-stretch-max-slider": "particleStretch",
  "particle-stretch-speed-slider": "particleStretchSpeed",
  "particle-speed-cutoff-slider": "particleSpeedCutoff",
  "particle-slow-cutoff-slider": "particleSlowCutoff",
  "particle-exponent-slider": "particleExponent",
  "particle-brightness-boost-slider": "particleBrightnessBoost",
  "particle-support-smoothing-slider": "particleSupportSmoothing",
  "particle-haze-cull-slider": "particleHazeCull",
  "particle-despeckle-slider": "particleDespeckle",
  exposure: "exposure",
  "scene-gain": "sceneBrightness",
  "bloom-strength-slider": "bloomStrength",
  "bloom-threshold-slider": "bloomThreshold",
  "bloom-radius-slider": "bloomRadius",
  "color-saturation-slider": "colorSaturation",
  "color-contrast-slider": "colorContrast",
  "chromatic-aberration-slider": "chromaticAberration",
  "vignette-strength-slider": "vignetteStrength",
  "vignette-softness-slider": "vignetteSoftness",
  "streak-strength-slider": "streakStrength",
  "streak-length-slider": "streakLength",
  "streak-vertical-slider": "streakVertical",
  "flare-height-slider": "flareHeight",
  "flare-cutoff-slider": "flareCutoff",
  "fov-slider": "fov",
  "aperture-slider": "aperture",
  "dof-blur-slider": "dofBlur",
  "variation-master-slider": "variationMaster",
  "variation-drift-slider": "variationDrift",
  "variation-noise-mix-slider": "variationNoiseMix",
  "variation-freq-slider": "variationFreq",
  "variation-octaves-slider": "variationOctaves",
  "variation-gain-slider": "variationGain",
  "variation-lacunarity-slider": "variationLacunarity",
  "variation-size-amount-slider": "variationSizeAmount",
  "variation-size-curve-slider": "variationSizeCurve",
  "variation-size-min-slider": "variationSizeMin",
  "variation-size-max-slider": "variationSizeMax",
  "variation-bright-amount-slider": "variationBrightAmount",
  "variation-bright-curve-slider": "variationBrightCurve",
  "variation-bright-min-slider": "variationBrightMin",
  "variation-bright-max-slider": "variationBrightMax",
  "variation-opacity-amount-slider": "variationOpacityAmount",
  "variation-opacity-curve-slider": "variationOpacityCurve",
  "variation-opacity-min-slider": "variationOpacityMin",
  "variation-opacity-max-slider": "variationOpacityMax",
  "variation-color-amount-slider": "variationColorAmount",
  "variation-color-curve-slider": "variationColorCurve",
  "variation-color-min-slider": "variationColorMin",
  "variation-color-max-slider": "variationColorMax"
} as const satisfies Partial<Record<string, keyof RenderControls>>;

const PICK_CONE_RADIUS = 0.04;
// A quick click still needs a visible nudge: hold the brush for a short tail after release.
const POINTER_RELEASE_TAIL_MS = 110;
const defaultPointerStrength = 0.6;
const defaultPointerRadius = 0.28;
const RECLUSTER_INTERVAL_MS = 66; // ~15 Hz
const MOTION_TELEMETRY_LIMIT = 4096;
const MOTION_TELEMETRY_INTERVAL_MS = 250;
const TRACKING_PARTICLE_READBACK_LIMIT = 262144;
const liveParticleFloatCount = PARTICLE_STRIDE;

const minCameraDistance = 0;
const maxCameraDistance = 100000;
const minCameraPitch = -1.32;
const maxCameraPitch = 1.32;
const minCameraPan = -4;
const maxCameraPan = 4;
const cameraPanFocal = 1.85 * 0.92;
const domainShapes: [string, string][] = [["0", "Cube"], ["1", "Sphere"], ["2", "Cylinder"], ["3", "Pyramid"]];
// Keep saved modulation steps in their original order. Value 2 has always been a swirling cloud.
const spawnLayouts: [string, string][] = [
  ["0", "Grid"], ["2", "Swirling cloud"], ["4", "Helix"], ["5", "Disc"],
  ["6", "Dual"], ["7", "Shell"], ["8", "Vortex"], ["9", "Ring"], ["1", "Random"], ["3", "Streams"]
];
const filePresetModules = import.meta.glob<string>("../Presets/*", {
  eager: true,
  import: "default",
  query: "?raw"
});
// Curated sweep order (first = velocity signature, last = audio signature) then the standalone
// gradient ramps, which stay valid for preset compatibility but aren't in the slider sweep.
const blendModeOptions = ["additive", "alpha", "opaque"] as const;

const particleColorModes = [
  "velocity",
  "velocity-inferno",
  "velocity-viridis",
  "velocity-spectral",
  "velocity-cosmic",
  "velocity-ice",
  "solid",
  "audio-magma",
  "audio-viridis",
  "audio-turbo",
  "audio-cosmic",
  "audio-ice",
  "audio-ember",
  "audio-plasma",
  "cohort",
  "audio",
  "gradient-inferno",
  "gradient-magma",
  "gradient-viridis",
  "gradient-turbo",
  "gradient-rainbow",
  "gradient-spectral",
  "gradient-plasma",
  "gradient-cosmic",
  "gradient-ice",
  "gradient-ember"
] as const satisfies readonly RenderControls["particleColorMode"][];

// The curated 16-mode sweep the P Color slider/select expose, in order. Mapped left-to-right
// for live control: velocity family -> solid -> audio family -> cohort -> audio signature.
const particleColorSweep: [RenderControls["particleColorMode"], string][] = [
  ["velocity", "Velocity / Speed"],
  ["velocity-inferno", "Velocity · Inferno"],
  ["velocity-viridis", "Velocity · Viridis"],
  ["velocity-spectral", "Velocity · Spectral"],
  ["velocity-cosmic", "Velocity · Cosmic"],
  ["velocity-ice", "Velocity · Ice"],
  ["solid", "Solid Color"],
  ["audio-magma", "Audio · Magma"],
  ["audio-viridis", "Audio · Viridis"],
  ["audio-turbo", "Audio · Turbo"],
  ["audio-cosmic", "Audio · Cosmic"],
  ["audio-ice", "Audio · Ice"],
  ["audio-ember", "Audio · Ember"],
  ["audio-plasma", "Audio · Plasma"],
  ["cohort", "Cohort"],
  ["audio", "Audio Reactive"]
];

type SliderRange = {
  min: number;
  max: number;
  step: number;
};

const cameraDistanceSliderRange: SliderRange = { min: 0, max: 25, step: 0.001 };

const maxFocusDistanceUniform = 18.5;
// Focal distance in world camera-space units. Maps to the stored focusDistance via 1.85/d
// (focalToFocus). The near end is intentionally lens-close; exact zero would be singular.
// 0.1 -> 18.5 (near), 25 -> ~0.074 (far). Default focusDistance 0.54 -> ~3.43.
const focalDistanceSliderRange: SliderRange = { min: 0.1, max: 25, step: 0.01 };

// Auto-orbit yaw speed in radians/second; negative reverses direction.
const orbitSpeedSliderRange: SliderRange = { min: -1.5, max: 1.5, step: 0.01 };
const defaultCameraOrbit = { enabled: false, speed: 0.3 };

const trackingSliderRanges = {
  followSpeed: { min: 0.5, max: 10, step: 0.1 },
  followSmoothing: { min: 0.4, max: 2, step: 0.05 },
  lookSpeed: { min: 0.5, max: 10, step: 0.1 },
  lookSmoothing: { min: 0.4, max: 2, step: 0.05 },
  followDistance: { min: 0.3, max: 12, step: 0.05 },
  followHeight: { min: -3, max: 3, step: 0.05 },
  cohesion: { min: 0, max: 1, step: 0.02 }
} satisfies Record<keyof Omit<TrackingControls, "follow" | "look">, SliderRange>;

// Vertical FOV (degrees) whose K = 1/tan(fov/2) equals the legacy 1.85*0.92 focal, so the
// default leaves the verified projection unchanged.
const defaultFovDegrees = (2 * Math.atan(1 / (1.85 * 0.92)) * 180) / Math.PI;

const renderSliderRanges = {
  bloomStrength: { min: 0, max: 1, step: 0.01 },
  bloomThreshold: { min: 0, max: 2, step: 0.05 },
  bloomRadius: { min: 0.5, max: 3, step: 0.05 },
  colorSaturation: { min: 0, max: 2, step: 0.01 },
  colorContrast: { min: 0.5, max: 1.8, step: 0.01 },
  chromaticAberration: { min: 0, max: 1, step: 0.01 },
  vignetteStrength: { min: 0, max: 1, step: 0.01 },
  vignetteSoftness: { min: 0, max: 1, step: 0.01 },
  streakStrength: { min: 0, max: 1, step: 0.01 },
  streakLength: { min: 0, max: 1, step: 0.01 },
  streakVertical: { min: 0, max: 1, step: 0.01 },
  flareHeight: { min: 0, max: 1, step: 0.01 },
  flareCutoff: { min: 0, max: 1, step: 0.01 },
  ribbonFraction: { min: 0, max: 1, step: 0.01 },
  ribbonWidth: { min: 0.05, max: 3, step: 0.05 },
  ribbonTaper: { min: 0, max: 1, step: 0.01 },
  ribbonLength: { min: 2, max: 32, step: 1 },
  ribbonJoints: { min: 2, max: 32, step: 1 },
  ribbonFadeStart: { min: 0, max: 1, step: 0.01 },
  ribbonEdgeFade: { min: 0, max: 1, step: 0.01 },
  density: { min: 0.25, max: 2.8, step: 0.05 },
  exposure: { min: 0.4, max: 2.6, step: 0.05 },
  sceneBrightness: { min: 0, max: 2.6, step: 0.05 },
  fov: { min: 20, max: 110, step: 0.5 },
  aperture: { min: 0.05, max: 0.9, step: 0.02 },
  focusDistance: { min: 0.05, max: maxFocusDistanceUniform, step: 0.02 },
  dofBlur: { min: 0, max: 4, step: 0.05 },
  raySteps: { min: 8, max: 512, step: 8 },
  fogRenderScale: { min: 0.25, max: 1, step: 0.05 },
  fogStepScale: { min: 0.125, max: 1, step: 0.025 },
  fogTemporalBlend: { min: 0, max: 0.96, step: 0.02 },
  emptySpaceThreshold: { min: 0, max: 0.2, step: 0.005 },
  emptySpaceStride: { min: 1, max: 8, step: 1 },
  particleSizePx: { min: 0.2, max: 24, step: 0.1 },
  particleMinPx: { min: 0, max: 8, step: 0.1 },
  particleMaxPx: { min: 0.2, max: 32, step: 0.1 },
  particleOpacity: { min: 0, max: 1, step: 0.02 },
  particleBrightness: { min: 0, max: 8, step: 0.05 },
  particleStretch: { min: 0, max: 6, step: 0.05 },
  particleStretchMin: { min: 0, max: 6, step: 0.05 },
  particleStretchSpeed: { min: 0.004, max: 0.12, step: 0.001 },
  particleSpeedCutoff: { min: 0, max: 0.12, step: 0.001 },
  particleSlowCutoff: { min: 0, max: 0.12, step: 0.001 },
  particleGlowCore: { min: 0, max: 1, step: 0.01 },
  particleHotCore: { min: 0, max: 1, step: 0.01 },
  particleExponent: { min: 0, max: 10, step: 0.1 },
  particleBrightnessBoost: { min: 0, max: 5, step: 0.05 },
  particleSupportSmoothing: { min: 0, max: 1, step: 0.01 },
  particleHazeCull: { min: 0, max: 1, step: 0.01 },
  particleDespeckle: { min: 0, max: 1, step: 0.01 },
  particleDensityCutoff: { min: 0, max: 0.03, step: 0.0001 },
  particleDensityRadius: { min: 0, max: 0.18, step: 0.005 },
  particleDensityNormalize: { min: 0, max: 1, step: 0.01 },
  particleDensitySoftness: { min: 0.02, max: 1, step: 0.01 },
  particleSupportMask: { min: 0, max: 1, step: 0.01 },
  particleSupportRadius: { min: 0.35, max: 1.75, step: 0.05 },
  particleSupportNeighbors: { min: 1, max: 24, step: 1 },
  particleSupportFlow: { min: 0, max: 1, step: 0.01 },
  densityPassStrength: { min: 0, max: 8, step: 0.05 },
  densitySmallScale: { min: 0.25, max: 5, step: 0.05 },
  densityLargeScale: { min: 1, max: 36, step: 0.1 },
  densityLargeThreshold: { min: 0, max: 4, step: 0.01 },
  densityContrastGain: { min: 0, max: 20, step: 0.05 },
  densityContrastBalance: { min: 0, max: 1.5, step: 0.02 },
  densityEmissionPower: { min: 0.25, max: 5, step: 0.05 },
  densityOcclusion: { min: 0, max: 1, step: 0.02 },
  accumulationStrength: { min: 0, max: 12, step: 0.05 },
  accumulationRadius: { min: 0.2, max: 4, step: 0.05 },
  accumulationCurve: { min: 0.5, max: 6, step: 0.05 },
  accumulationMemory: { min: 0, max: 0.96, step: 0.01 },
  accumulationNoiseReject: { min: 0, max: 1, step: 0.01 },
  trailOpacity: { min: 0, max: 2.5, step: 0.05 },
  fogBrightness: { min: 0, max: 8, step: 0.05 },
  trailThreshold: { min: 0, max: 0.28, step: 0.005 },
  filament: { min: 0, max: 1, step: 0.02 },
  cameraYaw: { min: -3.14, max: 3.14, step: 0.02 },
  cameraPitch: { min: minCameraPitch, max: maxCameraPitch, step: 0.02 },
  cameraDistance: cameraDistanceSliderRange,
  variationMaster: { min: 0, max: 1, step: 0.01 },
  variationDrift: { min: 0, max: 1, step: 0.01 },
  variationNoiseMix: { min: 0, max: 1, step: 0.01 },
  variationFreq: { min: 0.2, max: 12, step: 0.05 },
  variationOctaves: { min: 1, max: 4, step: 1 },
  variationGain: { min: 0.2, max: 0.8, step: 0.01 },
  variationLacunarity: { min: 1.5, max: 3, step: 0.05 },
  variationSizeAmount: { min: 0, max: 1, step: 0.01 },
  variationSizeCurve: { min: 0.3, max: 6, step: 0.05 },
  variationSizeMin: { min: 0, max: 3, step: 0.01 },
  variationSizeMax: { min: 0, max: 3, step: 0.01 },
  variationBrightAmount: { min: 0, max: 1, step: 0.01 },
  variationBrightCurve: { min: 0.3, max: 6, step: 0.05 },
  variationBrightMin: { min: 0, max: 3, step: 0.01 },
  variationBrightMax: { min: 0, max: 3, step: 0.01 },
  variationOpacityAmount: { min: 0, max: 1, step: 0.01 },
  variationOpacityCurve: { min: 0.3, max: 6, step: 0.05 },
  variationOpacityMin: { min: 0, max: 2, step: 0.01 },
  variationOpacityMax: { min: 0, max: 2, step: 0.01 },
  variationColorAmount: { min: 0, max: 1, step: 0.01 },
  variationColorCurve: { min: 0.3, max: 6, step: 0.05 },
  variationColorMin: { min: -0.5, max: 0.5, step: 0.01 },
  variationColorMax: { min: -0.5, max: 0.5, step: 0.01 }
} satisfies Record<
  | "bloomStrength"
  | "bloomThreshold"
  | "bloomRadius"
  | "colorSaturation"
  | "colorContrast"
  | "chromaticAberration"
  | "vignetteStrength"
  | "vignetteSoftness"
  | "streakStrength"
  | "streakLength"
  | "streakVertical"
  | "flareHeight"
  | "flareCutoff"
  | "ribbonFraction"
  | "ribbonWidth"
  | "ribbonTaper"
  | "ribbonLength"
  | "ribbonJoints"
  | "ribbonFadeStart"
  | "ribbonEdgeFade"
  | "density"
  | "exposure"
  | "sceneBrightness"
  | "fov"
  | "aperture"
  | "focusDistance"
  | "dofBlur"
  | "raySteps"
  | "fogRenderScale"
  | "fogStepScale"
  | "fogTemporalBlend"
  | "emptySpaceThreshold"
  | "emptySpaceStride"
  | "particleSizePx"
  | "particleMinPx"
  | "particleMaxPx"
  | "particleOpacity"
  | "particleBrightness"
  | "particleStretch"
  | "particleStretchMin"
  | "particleStretchSpeed"
  | "particleSpeedCutoff"
  | "particleSlowCutoff"
  | "particleGlowCore"
  | "particleHotCore"
  | "particleExponent"
  | "particleBrightnessBoost"
  | "particleSupportSmoothing"
  | "particleHazeCull"
  | "particleDespeckle"
  | "particleDensityCutoff"
  | "particleDensityRadius"
  | "particleDensityNormalize"
  | "particleDensitySoftness"
  | "particleSupportMask"
  | "particleSupportRadius"
  | "particleSupportNeighbors"
  | "particleSupportFlow"
  | "densityPassStrength"
  | "densitySmallScale"
  | "densityLargeScale"
  | "densityLargeThreshold"
  | "densityContrastGain"
  | "densityContrastBalance"
  | "densityEmissionPower"
  | "densityOcclusion"
  | "accumulationStrength"
  | "accumulationRadius"
  | "accumulationCurve"
  | "accumulationMemory"
  | "accumulationNoiseReject"
  | "trailOpacity"
  | "fogBrightness"
  | "trailThreshold"
  | "filament"
  | "cameraYaw"
  | "cameraPitch"
  | "cameraDistance"
  | "variationMaster"
  | "variationDrift"
  | "variationNoiseMix"
  | "variationFreq"
  | "variationOctaves"
  | "variationGain"
  | "variationLacunarity"
  | "variationSizeAmount"
  | "variationSizeCurve"
  | "variationSizeMin"
  | "variationSizeMax"
  | "variationBrightAmount"
  | "variationBrightCurve"
  | "variationBrightMin"
  | "variationBrightMax"
  | "variationOpacityAmount"
  | "variationOpacityCurve"
  | "variationOpacityMin"
  | "variationOpacityMax"
  | "variationColorAmount"
  | "variationColorCurve"
  | "variationColorMin"
  | "variationColorMax",
  SliderRange
>;

const liveSliderRanges = {
  simulationSpeed: { min: 0, max: 2, step: 0.01 },
  hueSensitivity: { min: -1, max: 1, step: 0.01 },
  depositMass: { min: 0.05, max: 2, step: 0.05 },
  trailPersistence: { min: 0.85, max: 0.999, step: 0.001 },
  trailDiffusion: { min: 0, max: 1, step: 0.01 },
  sensorGain: { min: 0, max: 10, step: 0.05 },
  sensorAngle: { min: -1, max: 1, step: 0.01 },
  sensorDistance: { min: 0, max: 3, step: 0.01 },
  mutationScale: { min: 0, max: 0.5, step: 0.005 },
  drag: { min: -0.5, max: 1, step: 0.01 },
  axialForce: { min: -1, max: 1, step: 0.01 },
  lateralForce: { min: -1, max: 1, step: 0.01 },
  globalForceMult: { min: 0, max: 2, step: 0.01 },
  strafePower: { min: 0, max: 0.5, step: 0.005 },
  strafeMomentum: { min: 0, max: 1, step: 0.01 },
  hazardRate: { min: 0, max: 0.05, step: 0.0005 },
  orientationMix: { min: 0, max: 1, step: 0.01 },
  pulseDepth: { min: 0, max: 1, step: 0.01 },
  restlessness: { min: 0, max: 1, step: 0.01 },
  pulseRate: { min: 0, max: 4, step: 0.01 }
} satisfies Record<
  | "simulationSpeed"
  | "hueSensitivity"
  | "depositMass"
  | "trailPersistence"
  | "trailDiffusion"
  | "sensorGain"
  | "sensorAngle"
  | "sensorDistance"
  | "mutationScale"
  | "drag"
  | "axialForce"
  | "lateralForce"
  | "globalForceMult"
  | "strafePower"
  | "strafeMomentum"
  | "hazardRate"
  | "orientationMix"
  | "pulseDepth"
  | "restlessness"
  | "pulseRate",
  SliderRange
>;

const emergentSliderRanges = {
  mips: { min: 0, max: 1, step: 0.01 },
  anisoFollow: { min: 0, max: 1, step: 0.01 },
  flockAlign: { min: 0, max: 1, step: 0.01 },
  flockSeparate: { min: 0, max: 1, step: 0.01 },
  chemotaxis: { min: -1, max: 1, step: 0.01 },
  runTumble: { min: 0, max: 1, step: 0.01 },
  quorumStrength: { min: 0, max: 1, step: 0.01 },
  quorumArrest: { min: 0, max: 1, step: 0.01 },
  quorumThreshold: { min: 0, max: 1, step: 0.01 },
  leniaStrength: { min: 0, max: 1, step: 0.01 },
  leniaCenter: { min: 0, max: 1, step: 0.01 },
  leniaWidth: { min: 0.001, max: 0.2, step: 0.001 },
  speciesForce: { min: 0, max: 1, step: 0.01 },
  cyclicPursuit: { min: 0, max: 1, step: 0.01 },
  predator: { min: 0, max: 1, step: 0.01 },
  alarm: { min: 0, max: 1, step: 0.01 },
  grayScott: { min: 0, max: 1, step: 0.01 },
  gsFeed: { min: 0, max: 0.1, step: 0.001 },
  gsKill: { min: 0, max: 0.1, step: 0.001 },
  energy: { min: 0, max: 1, step: 0.01 },
  energyDrain: { min: 0, max: 1, step: 0.01 }
} satisfies Record<string, SliderRange>;

const trailRadiusSliderRange = { min: MIN_TRAIL_RADIUS, step: 0.0005 };
const rayResolutionSliderRange = { min: minRayResolution, max: maxRayResolution, step: rayResolutionStep } satisfies SliderRange;

const defaultControls: RenderControls = {
  bloomStrength: 0.05,
  bloomThreshold: 0.6,
  bloomRadius: 1,
  colorSaturation: 1.16,
  colorContrast: 1.08,
  chromaticAberration: 0,
  vignetteStrength: 0,
  vignetteSoftness: 0.5,
  streakStrength: 0,
  streakLength: 0.6,
  streakVertical: 0,
  flareHeight: 0.3,
  flareCutoff: 0,
  ribbonFraction: 0,
  ribbonWidth: 0.6,
  ribbonTaper: 0.7,
  ribbonLength: 16,
  ribbonJoints: 16,
  ribbonFadeStart: 0.5,
  ribbonEdgeFade: 0.5,
  density: 1.15,
  exposure: 1,
  fov: defaultFovDegrees,
  aperture: 0.38,
  focusDistance: 0.54,
  dofBlur: 1,
  dofEnabled: false,
  dofDebug: false,
  sceneBrightness: 1,
  raySteps: 64,
  rayResolution: referenceRayResolution,
  fogTemporal: true,
  fogRenderScale: 0.5,
  fogStepScale: 0.4,
  fogTemporalBlend: 0.84,
  fogBlueNoise: false,
  fieldTextureSampling: false,
  emptySpaceSkipping: false,
  emptySpaceThreshold: 0.035,
  emptySpaceStride: 4,
  particleSizePx: 4.5,
  particleMinPx: 0,
  particleMaxPx: 4.8,
  particleOpacity: 0.42,
  particleBrightness: 1,
  particleColorMode: "solid",
  particleVelocityStretch: false,
  particleStretch: 1.4,
  particleStretchMin: 0,
  particleStretchSpeed: 0.035,
  particleSpeedCutoff: 0,
  particleSlowCutoff: 0,
  particleGlowCore: 0,
  particleHotCore: 0,
  particleExponent: 1,
  particleBrightnessBoost: 1,
  particleSupportSmoothing: 0,
  particleHazeCull: 0,
  particleDespeckle: 0,
  particleBlendMode: "additive",
  particleDensityCutoff: 0,
  particleDensityRadius: 0.035,
  particleDensityNormalize: 0,
  particleDensitySoftness: 0.22,
  particleSupportMask: 0,
  particleSupportRadius: 1.15,
  particleSupportNeighbors: 3,
  particleSupportFlow: 0.35,
  fastParticleRender: true,
  fastNoBloomPost: true,
  particleCutoffPrepass: false,
  densityLargeHalfRes: false,
  densityPassStrength: 0.85,
  densitySmallScale: 1.15,
  densityLargeScale: 7.5,
  densityLargeThreshold: 0.16,
  densityContrastGain: 3.2,
  densityContrastBalance: 0.34,
  densityEmissionPower: 1.55,
  densityOcclusion: 0.55,
  accumulationStrength: 3.6,
  accumulationRadius: 1.05,
  accumulationCurve: 2.2,
  accumulationMemory: 0.72,
  accumulationNoiseReject: 0.35,
  trailOpacity: 1.18,
  fogBrightness: 1,
  trailThreshold: 0,
  trailColorMode: "stable",
  fogTint: "#ffffff",
  particleTint: "#ffffff",
  renderLayer: "particles",
  palette: "aurora",
  filament: 0.72,
  cameraYaw: cameraDefaults.yaw,
  cameraPitch: cameraDefaults.pitch,
  cameraDistance: cameraDefaults.distance,
  cameraPanX: 0,
  cameraPanY: 0,
  // Master defaults to full so the per-feature Amount sliders (Size/Bright/Opacity/Color)
  // work on their own; with every Amount at 0 the variation pass is still a no-op (and the
  // shader early-outs), so the default look is unchanged.
  variationMaster: 1,
  variationDrift: 0.3,
  variationNoiseMix: 0.5,
  variationFreq: 2.5,
  variationOctaves: 2,
  variationGain: 0.5,
  variationLacunarity: 2,
  variationSizeAmount: 0,
  variationSizeCurve: 2.5,
  variationSizeMin: 0.3,
  variationSizeMax: 1.8,
  variationBrightAmount: 0,
  variationBrightCurve: 2,
  variationBrightMin: 0.4,
  variationBrightMax: 1.6,
  variationOpacityAmount: 0,
  variationOpacityCurve: 1.5,
  variationOpacityMin: 0.5,
  variationOpacityMax: 1.3,
  variationColorAmount: 0,
  variationColorCurve: 1,
  variationColorMin: -0.12,
  variationColorMax: 0.12
};

export function App() {
  const [pendingHmrRecovery] = useState(loadHmrRecoverySnapshot);
  const [pendingAutoSave] = useState<AutoSaveSnapshot | null>(loadAutoSaveSnapshot);
  // Both snapshots can exist; use whichever recorded the newest state instead of assuming the
  // HMR copy always wins the race with a debounced automatic save.
  const pendingRestore = useMemo(
    () => newerSnapshot(pendingHmrRecovery, pendingAutoSave),
    [pendingHmrRecovery, pendingAutoSave]
  );
  const initialLiveState = useMemo(() => {
    const settings = pendingRestore?.settings;
    return createInitialLiveState(settings
      ? { presetId: settings.presetId, config: settings.liveConfig, controls: settings.controls }
      : undefined);
  }, [pendingRestore]);
  const profileGpu = useMemo(() => shouldEnableGpuProfiling(new URLSearchParams(window.location.search)), []);
  const initialPlaying = useMemo(
    () => pendingRestore?.settings.ui.playing ?? shouldStartPlaying(window.location.search),
    [pendingRestore]
  );
  const parallelPipelines = useMemo(() => parallelPipelinesFromLaunch(window.location.search), []);
  const autoStartBrowserAudio = useMemo(() => audioMicFromLaunch(window.location.search), []);
  const appShellRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveRendererRef = useRef(new RealtimeGpuSim3d());
  const worldSnapshotRef = useRef<WorldSnapshotPanelHandle>(null);
  const [inspectionMode, setInspectionMode] = useState(false);
  const inspectionModeRef = useRef(false);
  const [inspectionCohort, setInspectionCohort] = useState<number | null>(null);
  const inspectionCohortRef = useRef<number | null>(null);
  const [inspectionIsolation, setInspectionIsolation] = useState<"dim" | "hide">("dim");
  const inspectionIsolationRef = useRef<"dim" | "hide">("dim");
  const [pickedParticle, setPickedParticle] = useState<ParticlePick | null>(null);
  const [pickedLifetime, setPickedLifetime] = useState<LifetimeRecord | null>(null);
  const [lifetimeMessage, setLifetimeMessage] = useState("");
  const pickedEpochRef = useRef<number | null>(null);
  const pinRef = useRef<{ id: number; serial: number; epoch: number } | null>(null);
  const lastPinSampleRef = useRef(0);
  const followPinnedRef = useRef(false);
  const [pinned, setPinned] = useState(false);
  const [followPinned, setFollowPinned] = useState(false);
  const [sensorReading,setSensorReading] = useState<ParticleSensorReading|null>(null);
  const [liveSensors,setLiveSensors] = useState(false);
  const liveSensorsRef = useRef(false);
  const sensorRequestRef = useRef(0);
  const releasePin = useCallback(() => {
    pinRef.current = null;
    followPinnedRef.current = false;
    setPinned(false);
    setFollowPinned(false);
    liveSensorsRef.current = false;
    setLiveSensors(false);
  }, []);
  const [singleParticle, setSingleParticle] = useState(false);
  const isolatedParticleRef = useRef<number | null>(null);
  const clearPickedParticle = useCallback(() => {
    releasePin();
    pickedEpochRef.current = null;
    isolatedParticleRef.current = null;
    setPickedParticle(null);
    setPickedLifetime(null);
    sensorRequestRef.current++;
    setSensorReading(null);
    setLifetimeMessage("");
    setSingleParticle(false);
  }, [releasePin]);
  const selectInspectionCohort = useCallback((cohort: number | null) => {
    inspectionCohortRef.current = cohort;
    setInspectionCohort(cohort);
    clearPickedParticle();
  }, [clearPickedParticle]);
  // Apply the init-time parallel-compile switch before the renderer's first createPipelines().
  // Idempotent; runs synchronously during render, ahead of any ensureInitialized()/rAF.
  liveRendererRef.current.parallelPipelineCompile = parallelPipelines;
  const renderBusyRef = useRef(false);
  const pendingLiveResetRef = useRef(false);
  const controlsRef = useRef<RenderControls>(initialLiveState.controls);
  const liveConfigRef = useRef<LiveGpu3dConfig>(initialLiveState.config);
  const playingRef = useRef(initialPlaying);
  const overlayRef = useRef(pendingRestore?.settings.ui.overlay ?? false);
  const frameRef = useRef(0);
  const lastUiPublishRef = useRef(0);
  const fpsRef = useRef({ lastTime: 0, frames: 0, value: 0 });
  const liveDiagnosticsRef = useRef<LiveGpu3dDiagnostics | null>(null);
  const browserAudioControllerRef = useRef<BrowserAudioController | null>(null);
  const audioModulationRuntimeRef = useRef<AudioModulationRuntime>(createAudioModulationRuntime());
  const audioPanelRef = useRef<AudioPanelState>(pendingRestore?.settings.audio.panel ?? defaultAudioPanelState);
  const pendingAudioUiRef = useRef<{ meters: Record<AudioBucket, number>; frame: AudioAnalysisFrame } | null>(null);
  const audioUiRafRef = useRef<number | null>(null);
  const lastAudioMeterMsRef = useRef(0);
  const lastModUiMsRef = useRef(0);
  const sliderModulationsRef = useRef<SliderModulationSettings>(pendingRestore?.settings.audio.sliders ?? {});
  const sliderRegistryRef = useRef<Record<string, SliderRegistryEntry>>({});
  const midiAccessRef = useRef<MidiAccessLike | null>(null);
  const midiActiveInputIdRef = useRef<string>(midiAllInputsId);
  const midiLearningKeyRef = useRef<string | null>(null);
  const midiMappingIndexRef = useRef<Record<string, string[]>>({});
  const midiMessageCountRef = useRef(0);
  const pendingMidiUiRef = useRef<string | null>(null);
  const midiUiRafRef = useRef<number | null>(null);
  const cameraRef = useRef<OrbitCamera>({
    yaw: initialLiveState.controls.cameraYaw,
    pitch: initialLiveState.controls.cameraPitch,
    distance: initialLiveState.controls.cameraDistance,
    panX: initialLiveState.controls.cameraPanX,
    panY: initialLiveState.controls.cameraPanY,
    fov: initialLiveState.controls.fov,
    targetYaw: initialLiveState.controls.cameraYaw,
    targetPitch: initialLiveState.controls.cameraPitch,
    targetDistance: initialLiveState.controls.cameraDistance,
    targetPanX: initialLiveState.controls.cameraPanX,
    targetPanY: initialLiveState.controls.cameraPanY,
    targetFov: initialLiveState.controls.fov
  });
  // Two-finger gestures: live touch points on the canvas plus the pinch baseline
  // (span/camera distance at pinch start; x/y is the last centroid for panning).
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ span: number; distance: number; x: number; y: number } | null>(null);
  const dragRef = useRef<{ active: boolean; mode: ViewportDragMode | null; pointerId: number | null; x: number; y: number; startX: number; startY: number }>({
    active: false,
    mode: null,
    pointerId: null,
    x: 0,
    y: 0,
    startX: 0,
    startY: 0
  });
  // Click/drag interaction: one transient 3D brush at a time. The refs are read by the
  // pointer handlers so drag updates do not re-render the panel every frame.
  const pointerToolRef = useRef<PointerTool>("orbit");
  const pointerStrengthRef = useRef(defaultPointerStrength);
  const pointerRadiusRef = useRef(defaultPointerRadius);
  const pointerBrushRef = useRef<{
    active: boolean;
    pointerId: number | null;
    depth: number;
    center: [number, number, number] | null;
  }>({ active: false, pointerId: null, depth: 0, center: null });
  const pointerReleaseTimerRef = useRef(0);
  const trackerRef = useRef<SwimmerTracker>(new SwimmerTracker({ ...DEFAULT_TRACKER_PARAMS }));
  const trackingRef = useRef<TrackingControls>(pendingRestore?.settings.ui.trackingControls ?? trackingDefaults);
  // Orbit mode: auto-advance yaw each frame so the camera circles the current tumble point.
  const cameraOrbitRef = useRef(pendingRestore?.settings.ui.cameraOrbit.enabled ?? defaultCameraOrbit.enabled);
  const cameraOrbitSpeedRef = useRef(pendingRestore?.settings.ui.cameraOrbit.speed ?? defaultCameraOrbit.speed);
  const followSpringRef = useRef<{ panX: Spring; panY: Spring; distance: Spring }>({
    panX: { value: 0, velocity: 0 },
    panY: { value: 0, velocity: 0 },
    distance: { value: cameraDefaults.distance, velocity: 0 }
  });
  const lastFollowMsRef = useRef(0);
  // Timeline transport: deterministic playhead (1 timeline frame === 1 sim timestep) +
  // per-frame camera recording for exact replay. See timeline.ts / cameraRecorder.ts.
  const { state: timeline, dispatch: timelineDispatch } = useTimelineTransport();
  const timelineRef = useRef(timeline);
  const playheadRef = useRef(0);
  const playbackAccumRef = useRef(0);
  const wasPlayingRef = useRef(false);
  const cameraRecorderRef = useRef(createCameraRecorder());
  // Performance recorder for offline HDR export (see automationRecorder.ts + tools/hdr-export).
  const automationRecorderRef = useRef(createAutomationRecorder());
  // Real-time audio capture alongside the performance data: the visuals are replayed offline for HDR,
  // but the audio is recorded live and muxed onto the render afterward (see performanceAudioRecorder.ts).
  const performanceAudioRecorderRef = useRef(createPerformanceAudioRecorder());
  // A fallback capture stream acquired on demand when browser audio is not running (held so a later MIDI/hotkey
  // start needs no fresh permission gesture).
  const ownCaptureStreamRef = useRef<MediaStream | null>(null);
  const togglePerformanceRecordingRef = useRef<() => void>(() => {});
  // While a replay-export driver is driving the renderer via __lifesimReplayFrame, the live RAF
  // loop must stand down so it doesn't fight the deterministic replay. replayPrevTimestepRef tracks
  // the sim timestep between replay frames so we step by the exact recorded delta.
  const replayActiveRef = useRef(false);
  const replayPrevTimestepRef = useRef(0);
  const timelineSeekWaitersRef = useRef<Array<{ frame: number; resolve: () => void }>>([]);
  // Timeline transport is opt-in. Off by default = simple free-run play/pause driven by the
  // Sim Speed slider (no deterministic seek/replay on unpause). Deterministic seek still runs
  // whenever an external capture seek is pending, so export stays frame-exact regardless.
  const timelineEnabledRef = useRef(pendingRestore?.settings.ui.timeline.enabled ?? false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const rendererStartupErrorRef = useRef<string | null>(null);
  const [fatalRenderError, setFatalRenderError] = useState(false);
  const loadErrorShownRef = useRef(false);
  const [trackingControls, setTrackingControls] = useState<TrackingControls>(pendingRestore?.settings.ui.trackingControls ?? trackingDefaults);
  const [, setTrackState] = useState<{ active: boolean; members: number; miss?: string }>({ active: false, members: 0 });
  const [cameraOrbit, setCameraOrbit] = useState(pendingRestore?.settings.ui.cameraOrbit.enabled ?? defaultCameraOrbit.enabled);
  const [cameraOrbitSpeed, setCameraOrbitSpeed] = useState(pendingRestore?.settings.ui.cameraOrbit.speed ?? defaultCameraOrbit.speed);
  // When locked, mouse drag-orbit / pan / wheel-zoom are ignored so the viewport can't be nudged
  // mid-set. Off by default (mouse moves the camera as usual). Read via a ref in the input handlers.
  const [viewLocked, setViewLocked] = useState(pendingHmrRecovery?.viewLocked ?? false);
  const viewLockedRef = useRef(pendingHmrRecovery?.viewLocked ?? false);
  // Frame-rate cap (fps). The render loop free-runs at the display refresh; when the render time
  // doesn't divide evenly into the refresh, frames land at uneven intervals (e.g. alternating
  // 13/17ms) and motion -- especially camera orbit -- judders. Capping to an even target paces
  // frames uniformly. 0 = uncapped. Default 60 (matches a 60Hz projector and smooths high-refresh
  // laptop panels). Read via a ref in the loop so changing it doesn't re-create the loop.
  const [frameCap, setFrameCap] = useState(pendingRestore?.settings.ui.frameCap ?? 60);
  const frameCapRef = useRef(pendingRestore?.settings.ui.frameCap ?? 60);
  const lastRenderMsRef = useRef(0);
  // Idle "demo mode": arming toggle (off by default). When armed and the user has been idle for
  // DEMO_IDLE_MS, the rAF loop gently orbits and drifts MIDI-mapped sliders. Audio reactivity is
  // NOT treated as interaction; any real pointer/key/wheel/UI input or new MIDI CC exits demo.
  const [demoMode, setDemoMode] = useState(() => pendingRestore?.settings.ui.demoMode ?? demoLaunchFromSearch(window.location.search).idle);
  const demoModeRef = useRef(pendingRestore?.settings.ui.demoMode ?? false);
  // Instant demo: a separate toggle (off by default) that runs the SAME demo motion as the idle
  // mode above, but engages immediately (no DEMO_IDLE_MS wait) and never exits on interaction --
  // so an embedded sim auto-runs and a viewer can still grab sliders. Sliders the viewer touches
  // are recorded in touchedSlidersRef and dropped from the drift so manual control always wins.
  // Boots on when launched with ?demo=instant (used by the website embed), which also arms the
  // idle demo so the sim re-enters demo if a viewer toggles Instant Demo off and walks away.
  const [instantDemo, setInstantDemo] = useState(() => pendingRestore?.instantDemo ?? demoLaunchFromSearch(window.location.search).instant);
  const instantDemoRef = useRef(pendingRestore?.instantDemo ?? false);
  const touchedSlidersRef = useRef<Set<string>>(new Set());
  // True once the viewer manually toggles the Orbit checkbox (or nudges Orbit Speed) during a demo
  // session. Like touchedSlidersRef, it makes manual control win: the demo's auto-orbit yields, so
  // unchecking Orbit actually stops the camera even while the demo keeps drifting other sliders.
  const orbitTouchedRef = useRef(false);
  const lastInteractionRef = useRef(0);
  const demoStateRef = useRef<{
    active: boolean;
    priorOrbit: { enabled: boolean; speed: number } | null;
    picks: Array<{ key: string; from: number; to: number; lo: number; hi: number; startMs: number; durMs: number }>;
    lastPickMs: number;
    lastDriftMs: number;
  }>({ active: false, priorOrbit: null, picks: [], lastPickMs: 0, lastDriftMs: 0 });
  const displayMode: DisplayMode = "live";
  const [controlsState, setControls] = useState<RenderControls>(initialLiveState.controls);
  const [selectedPresetId, setSelectedPresetId] = useState(initialLiveState.presetId);
  const [liveConfig, setLiveConfig] = useState<LiveGpu3dConfig>(initialLiveState.config);
  const [worldEditor, setWorldEditor] = useState(false);
  const [selectedWorldForce, setSelectedWorldForce] = useState("");
  const lastBrushPoint = useRef<[number, number, number] | null>(null);
  const [playing, setPlaying] = useState(initialPlaying);
  const [timelineEnabled, setTimelineEnabled] = useState(pendingRestore?.settings.ui.timeline.enabled ?? false);
  const [overlay, setOverlay] = useState(pendingRestore?.settings.ui.overlay ?? false);
  // Presentational only: hides world-object visuals and editor gizmos without touching physics.
  const [showWorldObjects, setShowWorldObjects] = useState(pendingRestore?.settings.ui.showWorldObjects ?? true);
  // Motion audio: opt-in Web Audio synth driven by group motion. Muted/volume persist with the
  // autosave UI state; enabled stays gesture-only and never restores.
  const [motionAudioEnabled, setMotionAudioEnabled] = useState(false);
  const [motionAudioMuted, setMotionAudioMuted] = useState(pendingRestore?.settings.ui.motionAudio.muted ?? false);
  const [motionAudioVolume, setMotionAudioVolume] = useState(pendingRestore?.settings.ui.motionAudio.volume ?? 0.7);
  const [motionAudioUiState, setMotionAudioUiState] = useState<MotionAudioState | null>(null);
  const motionAudioEngineRef = useRef<MotionAudioEngine | null>(null);
  const motionTelemetryPrevRef = useRef<MotionTelemetryPrevious | undefined>(undefined);
  const toggleMotionAudio = useCallback(async () => {
    let engine = motionAudioEngineRef.current;
    if (!engine) {
      engine = createMotionAudioEngine({}, { volume: motionAudioVolume });
      motionAudioEngineRef.current = engine;
      engine.setMuted(motionAudioMuted);
    }
    const next = !motionAudioEnabled;
    await engine.setEnabled(next);
    setMotionAudioEnabled(next);
    setMotionAudioUiState(engine.getState());
  }, [motionAudioEnabled, motionAudioMuted, motionAudioVolume]);
  useEffect(() => {
    motionAudioEngineRef.current?.setMuted(motionAudioMuted);
  }, [motionAudioMuted]);
  useEffect(() => {
    motionAudioEngineRef.current?.setVolume(motionAudioVolume);
  }, [motionAudioVolume]);
  useEffect(() => () => {
    void motionAudioEngineRef.current?.dispose();
  }, []);
  // Low-rate telemetry: a bounded particle readback at ~4 Hz feeds the engine while sound is on.
  useEffect(() => {
    if (!motionAudioEnabled) return;
    let cancelled = false;
    let busy = false;
    let timer = 0;
    const tick = async () => {
      const engine = motionAudioEngineRef.current;
      if (cancelled || !engine || busy) {
        if (!cancelled) timer = window.setTimeout(() => { void tick(); }, MOTION_TELEMETRY_INTERVAL_MS);
        return;
      }
      busy = true;
      try {
        const particles = await liveRendererRef.current.captureParticles(MOTION_TELEMETRY_LIMIT);
        if (particles && !cancelled) {
          const count = Math.floor(particles.length / PARTICLE_STRIDE);
          const frame = computeMotionFeatures(particles, count, liveConfigRef.current.cohorts, motionTelemetryPrevRef.current);
          frame.paused = !playingRef.current;
          engine.update(frame);
          motionTelemetryPrevRef.current = meanSpeedByGroup(frame);
          setMotionAudioUiState(engine.getState());
        }
      } catch (error) {
        console.warn("[3d-life-sim] Motion telemetry readback failed", error);
      } finally {
        busy = false;
      }
      if (!cancelled) timer = window.setTimeout(() => { void tick(); }, MOTION_TELEMETRY_INTERVAL_MS);
    };
    timer = window.setTimeout(() => { void tick(); }, MOTION_TELEMETRY_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [motionAudioEnabled]);
  const [dragMode, setDragMode] = useState<ViewportDragMode | null>(null);
  const [pointerTool, setPointerTool] = useState<PointerTool>("orbit");
  const [pointerStrength, setPointerStrength] = useState(defaultPointerStrength);
  const [pointerRadius, setPointerRadius] = useState(defaultPointerRadius);
  // Embedded mode boots clean (menu + FPS hidden) so site visitors see only the sim;
  // the M key toggles the cockpit back. Touch-primary clients boot collapsed too and
  // use the floating menu toggle instead of the keyboard.
  const [embedLaunch] = useState(() => embedFromLaunch(window.location.search));
  const [mobileClient] = useState(() => isCoarsePointerClient());
  const [panelOpen, setPanelOpen] = useState(pendingRestore?.panelOpen ?? (!embedLaunch && !mobileClient));
  // Which rows participate in a section-level Randomize click. Rows default to included, so the
  // feature works before the user touches anything; only exclusions are persisted.
  const [randomizeInclusion, setRandomizeInclusion] = useState<RandomizeInclusion>(() => loadRandomizeInclusion(window.localStorage));
  useEffect(() => {
    saveRandomizeInclusion(window.localStorage, randomizeInclusion);
  }, [randomizeInclusion]);
  const randomizePrefs = useMemo<RandomizePrefsContextValue>(() => ({
    isIncluded: (key) => randomizeInclusion[key] !== false,
    setIncluded: (key, included) => {
      setRandomizeInclusion((current) => {
        if ((current[key] !== false) === included) return current;
        const next = { ...current };
        if (included) delete next[key];
        else next[key] = false;
        return next;
      });
    }
  }), [randomizeInclusion]);
  // Auto-hide the mouse cursor after a short idle while fullscreen (revealed on any move), so the
  // projected image is clean. Gated to :fullscreen in CSS, so it never hides in windowed mode.
  const [cursorIdle, setCursorIdle] = useState(false);
  // Mirror panelOpen into a ref so the rAF loop can skip publishing diagnostics state (which
  // re-renders the whole ~126-control panel ~5x/sec and causes frame-time stutter) when the
  // panel is hidden. Hiding the menu (M) then yields zero per-frame React re-renders.
  const panelOpenRef = useRef(panelOpen);
  useEffect(() => { panelOpenRef.current = panelOpen; }, [panelOpen]);
  // Latest audio band levels (low/mid/high), updated every audio frame regardless of panel
  // visibility, so the audio-reactive color mode keeps driving the visuals during a performance.
  const audioLevelsRef = useRef({ low: 0, mid: 0, high: 0 });
  const [frame, setFrame] = useState(0);
  const [fps, setFps] = useState(0);
  const [savedSettings] = useState<SavedSettingsPreset[]>(loadFileBackedSettings);
  const [customPresets, setCustomPresets] = useState(loadCustomPresets);
  const [newPresetName, setNewPresetName] = useState("");
  const [presetMessage, setPresetMessage] = useState("");
  const autoSavePolicy = useMemo(() => autoSaveLaunchPolicy(window.location.search), []);
  const [autoSaveStatus, setAutoSaveStatus] = useState<{ state: "saved" | "blocked"; message: string }>({
    state: "saved",
    message: "Saved automatically in this browser"
  });
  const autoSaveStatusText = autoSavePolicy.write
    ? autoSaveStatus.message
    : "Settings are not saved automatically in this embedded or automated view.";
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(customPresetPrefix)) setCustomPresets(loadCustomPresets());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const [selectedSettingsId, setSelectedSettingsId] = useState(pendingRestore?.selectedSettingsId ?? "");
  const [selectedBuiltInPresetId, setSelectedBuiltInPresetId] = useState<string>(pendingRestore?.selectedBuiltInPresetId ?? defaultCuratedPresetId);
  const curatedSettings = useMemo(() => curatedPresetIds
    .map((id) => savedSettings.find((settings) => settings.id === id && settings.fileBacked))
    .filter((settings): settings is SavedSettingsPreset => Boolean(settings)), [savedSettings]);
  const [liveDiagnostics, setLiveDiagnostics] = useState<LiveGpu3dDiagnostics | null>(null);
  const [audioCapture, setAudioCapture] = useState<BrowserAudioSnapshot>({
    status: "idle",
    devices: [],
    activeDeviceId: null,
    error: null,
    frameCount: 0,
    lastSequence: null
  });
  const [audioPanel, setAudioPanel] = useState<AudioPanelState>(pendingRestore?.settings.audio.panel ?? defaultAudioPanelState);
  const [audioMeters, setAudioMeters] = useState<Record<AudioBucket, number>>({ low: 0, mid: 0, high: 0 });
  const [audioLastFrame, setAudioLastFrame] = useState<AudioAnalysisFrame | null>(null);
  const [sliderModulations, setSliderModulations] = useState<SliderModulationSettings>(pendingRestore?.settings.audio.sliders ?? {});
  const [sliderTargets, setSliderTargets] = useState<SliderTarget[]>([]);
  const [expandedSliderModulationKey, setExpandedSliderModulationKey] = useState<string | null>(null);
  const [midiStatus, setMidiStatus] = useState<MidiPanelStatus>(() => ({
    supported: typeof navigator.requestMIDIAccess === "function",
    enabled: false,
    error: typeof navigator.requestMIDIAccess === "function" ? null : "Web MIDI unavailable",
    messageCount: 0,
    lastMessage: null
  }));
  const [midiInputs, setMidiInputs] = useState<MidiInputInfo[]>([]);
  const [midiActiveInputId, setMidiActiveInputId] = useState<string>(midiAllInputsId);
  const [midiLearningKey, setMidiLearningKey] = useState<string | null>(null);
  const [compute3d, setCompute3d] = useState<GpuSim3dSummary | null>(null);
  const [webgpu, setWebgpu] = useState<WebGpuDiagnostics>({
    checked: false,
    available: false,
    adapterOk: false,
    deviceOk: false,
    bufferRoundtripOk: false,
    adapterInfo: "pending"
  });

  useEffect(() => {
    probeWebGpu().then(setWebgpu);
    const skipAppCompute = new URLSearchParams(window.location.search).get("skipAppCompute") === "1";
    if (!skipAppCompute) {
      runWebGpuComputeConformance()
        .then((result) => setCompute3d(summarizeCompute3d(result)))
        .catch((error: unknown) => {
          setCompute3d({
            available: false,
            passed: false,
            mode: "failed",
            width: defaultGpuSim3dConfig.width,
            height: defaultGpuSim3dConfig.height,
            depth: defaultGpuSim3dConfig.depth,
            particleCount: defaultGpuSim3dConfig.particleCount,
            steps: defaultGpuSim3dConfig.steps,
            cpuFieldSum: 0,
            gpuFieldSum: 0,
            gpuNonzeroVoxels: 0,
            fieldMeanAbsError: Number.POSITIVE_INFINITY,
            fieldMaxAbsError: Number.POSITIVE_INFINITY,
            particlePositionMeanError: Number.POSITIVE_INFINITY,
            particlePositionMaxError: Number.POSITIVE_INFINITY,
            tolerances: {
              fieldMeanAbsError: 0,
              fieldMaxAbsError: 0,
              particlePositionMeanError: 0,
              particlePositionMaxError: 0
            },
            error: error instanceof Error ? error.message : String(error)
          });
        });
    }
  }, []);

  const currentSavedUi = useMemo(() => buildSavedUiState({
    playing,
    overlay,
    showWorldObjects,
    motionAudioMuted,
    motionAudioVolume,
    demoMode,
    frameCap,
    cameraOrbitEnabled: cameraOrbit,
    cameraOrbitSpeed,
    timelineEnabled,
    timeline,
    trackingControls
  }), [cameraOrbit, cameraOrbitSpeed, demoMode, frameCap, motionAudioMuted, motionAudioVolume, overlay, playing, showWorldObjects, timeline, timelineEnabled, trackingControls]);
  const currentSavedAudio = useMemo(() => buildSavedAudioState({
    panel: audioPanel,
    sliders: sliderModulations
  }), [audioPanel, sliderModulations]);
  // Use the live values the user typed, not a range-clamped copy: the sliders are editable
  // numeric inputs and their ranges are only dragging aids. Sanitizers preserve every finite
  // number through save/load; they only coerce structure (enums, integral counts, paired order)
  // and device-sized fields (particle count, volume, render resolution).
  const controls = useMemo(
    () => normalizeRenderControlsForDisplayMode(
      displayMode,
      renderControlsWithModulationRangeOverrides(controlsState, controlsState, sliderModulations)
    ),
    [controlsState, displayMode, sliderModulations]
  );
  const hmrPersistenceRef = useRef<() => void>(() => {});
  const persistHmrSettings = useCallback(() => {
    try {
      const recoveryControls = snapshotRenderControls(controls, cameraRef.current);
      const snapshot: HmrRecoverySnapshot = {
        version: 1,
        savedAt: Date.now(),
        settings: buildSavedSettingsPreset(
          "HMR recovery",
          selectedPresetId,
          displayMode,
          recoveryControls,
          liveConfig,
          currentSavedUi,
          currentSavedAudio
        ),
        instantDemo,
        viewLocked,
        panelOpen,
        selectedSettingsId,
        selectedBuiltInPresetId
      };
      window.sessionStorage.setItem(hmrRecoveryStorageKey, JSON.stringify(snapshot));
    } catch (error) {
      console.warn("[3d-life-sim] Could not preserve settings before the HMR reload.", error);
    }
  }, [controls, currentSavedAudio, currentSavedUi, displayMode, instantDemo, liveConfig, panelOpen, selectedBuiltInPresetId, selectedPresetId, selectedSettingsId, viewLocked]);
  hmrPersistenceRef.current = persistHmrSettings;

  // The timeline playhead advances several times a second while the panel is open. It must not
  // restart the save debounce forever, so the UI snapshot is read through a ref and the timer
  // watches only the fields that change on user input (or on timeline loop/play edits).
  const latestSavedUiRef = useRef(currentSavedUi);
  latestSavedUiRef.current = currentSavedUi;
  const autoSaveUiRevision = useMemo(() => [
    playing,
    overlay,
    showWorldObjects,
    motionAudioMuted,
    motionAudioVolume,
    demoMode,
    frameCap,
    cameraOrbit,
    cameraOrbitSpeed,
    timelineEnabled,
    timeline.loopIn,
    timeline.loopOut,
    timeline.playbackSpeed,
    timeline.playing,
    trackingControls
  ], [playing, overlay, showWorldObjects, motionAudioMuted, motionAudioVolume, demoMode, frameCap, cameraOrbit, cameraOrbitSpeed, timelineEnabled, timeline.loopIn, timeline.loopOut, timeline.playbackSpeed, timeline.playing, trackingControls]);

  const saveAutoSettings = useCallback(() => {
    if (!autoSavePolicy.write) return;
    const snapshot: AutoSaveSnapshot = {
      version: 1,
      savedAt: Date.now(),
      settings: buildSavedSettingsPreset(
        "Autosaved settings",
        selectedPresetId,
        displayMode,
        snapshotRenderControls(controls, cameraRef.current),
        liveConfig,
        latestSavedUiRef.current,
        currentSavedAudio
      ),
      instantDemo,
      panelOpen,
      selectedSettingsId,
      selectedBuiltInPresetId
    };
    try {
      window.localStorage.setItem(autoSaveStorageKey, JSON.stringify(snapshot));
      setAutoSaveStatus({ state: "saved", message: "Saved automatically in this browser" });
    } catch (error) {
      console.warn("[3d-life-sim] Could not save settings automatically.", error);
      setAutoSaveStatus({ state: "blocked", message: autoSaveBlockedMessage(error) });
    }
  }, [autoSavePolicy.write, controls, currentSavedAudio, displayMode, instantDemo, liveConfig, panelOpen, selectedBuiltInPresetId, selectedPresetId, selectedSettingsId]);
  const autoSaveRef = useRef(saveAutoSettings);
  autoSaveRef.current = saveAutoSettings;

  useEffect(() => {
    if (!autoSavePolicy.write) return;
    const timer = window.setTimeout(saveAutoSettings, autoSaveDebounceMs);
    return () => window.clearTimeout(timer);
  }, [autoSavePolicy.write, saveAutoSettings, autoSaveUiRevision]);

  useEffect(() => {
    const persistLatestSettings = () => {
      // Flush the persistent copy first, then the HMR copy, so the paired timestamps from one
      // event do not make the autosave look like an independently newer state. A genuinely newer
      // save from another tab still wins when the two snapshots are compared at boot.
      autoSaveRef.current();
      hmrPersistenceRef.current();
    };
    window.__lifesimPersistHmrSettings = persistLatestSettings;
    // A manual reload has no Vite event to hook; pagehide still gives us the same session-level
    // settings restore that HMR gets.
    window.addEventListener("pagehide", persistLatestSettings);
    return () => {
      window.removeEventListener("pagehide", persistLatestSettings);
      if (window.__lifesimPersistHmrSettings === persistLatestSettings) {
        delete window.__lifesimPersistHmrSettings;
      }
    };
  }, []);

  // Runs before the RAF effect below. A Fast Refresh remount creates a new renderer during render;
  // this releases the previous mount's device instead of leaving it allocated on the same canvas.
  useEffect(() => {
    window.__lifesimAppMounts = (window.__lifesimAppMounts ?? 0) + 1;
    liveRendererRef.current.activateAsLiveRenderer();
    const loseDevice = () => liveRendererRef.current.debugLoseDevice();
    window.__lifesimSimulateDeviceLoss = loseDevice;
    return () => {
      if (window.__lifesimSimulateDeviceLoss === loseDevice) {
        delete window.__lifesimSimulateDeviceLoss;
      }
    };
  }, []);

  useEffect(() => {
    controlsRef.current = controls;
    // Orbit owns yaw while active, so don't snap it back to the slider value on other edits.
    if (!cameraOrbitRef.current) cameraRef.current.targetYaw = controls.cameraYaw;
    cameraRef.current.targetPitch = controls.cameraPitch;
    cameraRef.current.targetDistance = controls.cameraDistance;
    cameraRef.current.targetPanX = controls.cameraPanX;
    cameraRef.current.targetPanY = controls.cameraPanY;
    cameraRef.current.targetFov = controls.fov;
  }, [controls]);

  useEffect(() => {
    demoModeRef.current = demoMode;
  }, [demoMode]);

  useEffect(() => {
    instantDemoRef.current = instantDemo;
  }, [instantDemo]);

  // Track real user interaction (NOT audio reactivity, which mutates sliders programmatically and
  // never dispatches DOM input events). Resets the idle timer so demo mode yields to live control.
  useEffect(() => {
    const mark = (event?: Event) => {
      lastInteractionRef.current = performance.now();
      // Instant demo stays active through interaction; record which slider the viewer grabbed so
      // its auto-drift yields to them. A slider <input>'s registry key is `data-testid ?? name`
      // (see SliderImpl), reconstructed here from the event target. Demo's own writes are direct
      // onChange() calls (no DOM event), so this only fires for real user input.
      if (!event || (event.type !== "input" && event.type !== "change")) return;
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || target.type !== "range") return;
      const key = target.dataset.testid ?? target.name;
      if (!key || !sliderRegistryRef.current[key]) return;
      touchedSlidersRef.current.add(key);
      const demo = demoStateRef.current;
      if (demo.picks.length) demo.picks = demo.picks.filter((pick) => pick.key !== key);
    };
    mark();
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    const events: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "wheel", "input", "change"];
    for (const ev of events) window.addEventListener(ev, mark, opts);
    return () => {
      for (const ev of events) window.removeEventListener(ev, mark, opts);
    };
  }, []);

  useEffect(() => {
    trackingRef.current = trackingControls;
    trackerRef.current.setCohesion(trackingControls.cohesion);
  }, [trackingControls]);

  useEffect(() => {
    cameraOrbitRef.current = cameraOrbit;
    cameraOrbitSpeedRef.current = cameraOrbitSpeed;
  }, [cameraOrbit, cameraOrbitSpeed]);

  useEffect(() => {
    viewLockedRef.current = viewLocked;
  }, [viewLocked]);

  useEffect(() => {
    pointerToolRef.current = pointerTool;
    if (pointerTool !== "orbit") return;
    window.clearTimeout(pointerReleaseTimerRef.current);
    pointerBrushRef.current = { active: false, pointerId: null, depth: 0, center: null };
    liveRendererRef.current.setPointerInteraction(null);
  }, [pointerTool]);

  useEffect(() => {
    pointerStrengthRef.current = pointerStrength;
    const brush = pointerBrushRef.current;
    const tool = pointerToolRef.current;
    if (!brush.active || !brush.center || tool === "orbit") return;
    liveRendererRef.current.setPointerInteraction({
      tool,
      center: brush.center,
      strength: pointerStrength,
      radius: pointerRadiusRef.current
    });
  }, [pointerStrength]);

  useEffect(() => {
    pointerRadiusRef.current = pointerRadius;
    const brush = pointerBrushRef.current;
    const tool = pointerToolRef.current;
    if (!brush.active || !brush.center || tool === "orbit") return;
    liveRendererRef.current.setPointerInteraction({
      tool,
      center: brush.center,
      strength: pointerStrengthRef.current,
      radius: pointerRadius
    });
  }, [pointerRadius]);

  useEffect(() => () => window.clearTimeout(pointerReleaseTimerRef.current), []);

  useEffect(() => {
    frameCapRef.current = frameCap;
  }, [frameCap]);

  useEffect(() => {
    liveConfigRef.current = liveConfig;
  }, [liveConfig]);

  useEffect(() => {
    audioPanelRef.current = audioPanel;
  }, [audioPanel]);

  useEffect(() => {
    sliderModulationsRef.current = sliderModulations;
    const index: Record<string, string[]> = {};
    for (const [key, config] of Object.entries(sliderModulations)) {
      if (!hasEnabledMidiMapping(config.midi) || !config.midi?.control) continue;
      const indexKey = midiControlIndexKey(config.midi.control);
      index[indexKey] = [...(index[indexKey] ?? []), key];
    }
    midiMappingIndexRef.current = index;
  }, [sliderModulations]);

  useEffect(() => {
    midiActiveInputIdRef.current = midiActiveInputId;
  }, [midiActiveInputId]);

  useEffect(() => {
    midiLearningKeyRef.current = midiLearningKey;
  }, [midiLearningKey]);

  const registerSliderForAudio = useCallback((key: string, entry: SliderRegistryEntry | null) => {
    if (entry) {
      sliderRegistryRef.current[key] = entry;
    } else {
      delete sliderRegistryRef.current[key];
    }
    setSliderTargets(Object.entries(sliderRegistryRef.current)
      .map(([targetKey, target]) => ({ key: targetKey, label: target.label, min: target.min, max: target.max, step: target.step }))
      .sort((a, b) => a.label.localeCompare(b.label)));
  }, []);

  const updateSliderModulationConfig = useCallback((key: string, config: SliderModulationConfig) => {
    setSliderModulations((current) => {
      const next = { ...current, [key]: config };
      sliderModulationsRef.current = next;
      return next;
    });
    delete audioModulationRuntimeRef.current.bucketValues[key];
  }, []);

  const applyMidiMessageToSlider = useCallback((key: string, config: SliderModulationConfig, message: MidiControlMessage) => {
    const entry = sliderRegistryRef.current[key];
    const midi = config.midi;
    if (!entry || !midi) return;
    const nextValue = clamp(
      mapMidiValue(midi.min, midi.max, message.value, entry.value),
      Math.min(entry.min, midi.min, midi.max),
      Math.max(entry.max, midi.min, midi.max)
    );
    if (nextValue !== entry.value) {
      entry.onChange(nextValue);
    }
  }, []);

  const handleMidiControl = useCallback((message: MidiControlMessage) => {
    const activeInputId = midiActiveInputIdRef.current;
    if (activeInputId !== midiAllInputsId && message.inputId !== activeInputId) return;
    // A real MIDI control message counts as live interaction and exits demo mode (audio does not).
    lastInteractionRef.current = performance.now();
    midiMessageCountRef.current += 1;
    pendingMidiUiRef.current = midiControlLabel(message);
    if (midiUiRafRef.current === null) {
      midiUiRafRef.current = requestAnimationFrame(() => {
        midiUiRafRef.current = null;
        const lastMessage = pendingMidiUiRef.current;
        pendingMidiUiRef.current = null;
        setMidiStatus((current) => ({
          ...current,
          enabled: true,
          error: null,
          messageCount: midiMessageCountRef.current,
          lastMessage: lastMessage ?? current.lastMessage
        }));
      });
    }

    const learningKey = midiLearningKeyRef.current;
    if (learningKey) {
      const entry = sliderRegistryRef.current[learningKey];
      if (entry) {
        const currentConfig = getSliderModulation(sliderModulationsRef.current, learningKey, entry.min, entry.max);
        const nextConfig: SliderModulationConfig = {
          ...currentConfig,
          midi: midiMappingFromControl(message, currentConfig.midi?.min ?? entry.min, currentConfig.midi?.max ?? entry.max)
        };
        midiLearningKeyRef.current = null;
        setMidiLearningKey(null);
        updateSliderModulationConfig(learningKey, nextConfig);
        applyMidiMessageToSlider(learningKey, nextConfig, message);
      }
    }

    const targets = new Set<string>();
    for (const indexKey of midiMessageIndexKeys(message)) {
      for (const target of midiMappingIndexRef.current[indexKey] ?? []) {
        targets.add(target);
      }
    }
    for (const key of targets) {
      const config = sliderModulationsRef.current[key];
      if (!config || !midiMappingMatches(config.midi, message)) continue;
      applyMidiMessageToSlider(key, config, message);
    }

  }, [applyMidiMessageToSlider, updateSliderModulationConfig]);

  const handleMidiData = useCallback((inputId: string, inputName: string, data: ArrayLike<number> | null | undefined) => {
    const message = parseMidiControlMessage(inputId, inputName, data);
    if (message) handleMidiControl(message);
  }, [handleMidiControl]);

  const refreshMidiInputs = useCallback((access: MidiAccessLike) => {
    const inputs = midiInputList(access);
    setMidiInputs(inputs);
    setMidiActiveInputId((current) => {
      if (current === midiAllInputsId || inputs.some((input) => input.id === current)) return current;
      midiActiveInputIdRef.current = midiAllInputsId;
      return midiAllInputsId;
    });
    for (const input of access.inputs.values()) {
      input.onmidimessage = (event) => {
        handleMidiData(input.id, input.name ?? input.id, event.data);
      };
    }
  }, [handleMidiData]);

  const ensureMidiAccess = useCallback(async () => {
    if (midiAccessRef.current) {
      refreshMidiInputs(midiAccessRef.current);
      setMidiStatus((current) => ({ ...current, supported: true, enabled: true, error: null }));
      return midiAccessRef.current;
    }
    if (typeof navigator.requestMIDIAccess !== "function") {
      setMidiStatus((current) => ({
        ...current,
        supported: false,
        enabled: false,
        error: "Web MIDI unavailable"
      }));
      return null;
    }
    try {
      const access = await navigator.requestMIDIAccess({ sysex: false }) as unknown as MidiAccessLike;
      midiAccessRef.current = access;
      access.onstatechange = () => refreshMidiInputs(access);
      refreshMidiInputs(access);
      setMidiStatus((current) => ({ ...current, supported: true, enabled: true, error: null }));
      return access;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setMidiStatus((current) => ({
        ...current,
        supported: true,
        enabled: false,
        error: message || "MIDI access denied"
      }));
      return null;
    }
  }, [refreshMidiInputs]);

  useEffect(() => {
    if (!Object.values(sliderModulations).some((config) => hasEnabledMidiMapping(config.midi))) return;
    void ensureMidiAccess();
  }, [ensureMidiAccess, sliderModulations]);

  const startMidiLearn = useCallback((key: string) => {
    setExpandedSliderModulationKey(key);
    midiLearningKeyRef.current = key;
    setMidiLearningKey(key);
    void ensureMidiAccess();
  }, [ensureMidiAccess]);

  const cancelMidiLearn = useCallback(() => {
    midiLearningKeyRef.current = null;
    setMidiLearningKey(null);
  }, []);

  useEffect(() => {
    window.__lifesimInjectMidiMessage = (data: ArrayLike<number>, inputId = "test-midi", inputName = "Test MIDI") => {
      handleMidiData(inputId, inputName, data);
    };
    return () => {
      delete window.__lifesimInjectMidiMessage;
      if (midiUiRafRef.current !== null) {
        cancelAnimationFrame(midiUiRafRef.current);
        midiUiRafRef.current = null;
      }
      const access = midiAccessRef.current;
      if (access) {
        access.onstatechange = null;
        for (const input of access.inputs.values()) {
          input.onmidimessage = null;
        }
      }
    };
  }, [handleMidiData]);

  const sliderModulationContext = useMemo<SliderModulationContextValue>(() => ({
    expandedKey: expandedSliderModulationKey,
    settings: sliderModulations,
    midiStatus,
    midiLearningKey,
    register: registerSliderForAudio,
    sliderTargets,
    setExpandedKey: setExpandedSliderModulationKey,
    updateConfig: updateSliderModulationConfig,
    startMidiLearn,
    cancelMidiLearn
  }), [
    cancelMidiLearn,
    expandedSliderModulationKey,
    midiLearningKey,
    midiStatus,
    registerSliderForAudio,
    sliderModulations,
    sliderTargets,
    startMidiLearn,
    updateSliderModulationConfig
  ]);

  const handleAudioFrame = useCallback((frame: AudioAnalysisFrame, dtSec: number) => {
    const runtime = audioModulationRuntimeRef.current;
    const meters = updateAudioMeters(runtime, frame, audioPanelRef.current, dtSec);
    audioLevelsRef.current = meters;
    pendingAudioUiRef.current = { meters, frame };
    if (audioUiRafRef.current === null) {
      audioUiRafRef.current = requestAnimationFrame(() => {
        audioUiRafRef.current = null;
        const pending = pendingAudioUiRef.current;
        pendingAudioUiRef.current = null;
        if (!pending) return;
        // The audio meters live in the control panel; updating them re-renders the whole panel.
        // Skip entirely while the panel is hidden (the modulation below still drives the visuals
        // every frame via audioLevelsRef). While the panel IS open, throttle the meter readout to
        // ~20 Hz so live audio doesn't re-render App every audio frame (~200/s) and stutter the panel.
        if (!panelOpenRef.current) return;
        const now = performance.now();
        if (now - lastAudioMeterMsRef.current < 50) return;
        lastAudioMeterMsRef.current = now;
        setAudioMeters(pending.meters);
        setAudioLastFrame(pending.frame);
      });
    }

    const settings = sliderModulationsRef.current;
    if (Object.keys(settings).length === 0) return;
    const registry = sliderRegistryRef.current;
    // The modulation envelope must advance every audio frame (it integrates attack/decay over
    // dtSec), so always compute it. Base each slider on its live value.
    const baseValues: Record<string, number> = {};
    for (const key of Object.keys(settings)) {
      const entry = registry[key];
      if (entry) baseValues[key] = entry.value;
    }
    const patches = applyAudioModulation(runtime, frame, audioPanelRef.current, settings, baseValues, dtSec);
    // Apply through each slider's onChange so the value reaches the correct control field (the
    // registry key is the slider's testId, NOT a RenderControls property name, and some sliders
    // are backed by liveConfig rather than controls). onChange -> setControls re-renders App, so
    // throttle the apply: firing per audio frame (up to ~90/s) was the intermittent hitching.
    const now = performance.now();
    if (now - lastModUiMsRef.current < 33) return;
    lastModUiMsRef.current = now;
    for (const [key, value] of Object.entries(patches)) {
      const entry = registry[key];
      if (!entry) continue;
      const nextValue = clamp(value, entry.min, entry.max);
      if (nextValue !== entry.value) entry.onChange(nextValue);
    }
  }, []);

  useEffect(() => () => {
    if (audioUiRafRef.current !== null) {
      cancelAnimationFrame(audioUiRafRef.current);
      audioUiRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    window.__lifesimInjectAudioFrame = (frame: AudioAnalysisFrame, dtSec = 1 / 60) => {
      handleAudioFrame(frame, dtSec);
    };
    return () => { delete window.__lifesimInjectAudioFrame; };
  }, [handleAudioFrame]);

  // Browser audio runs its DSP on the AudioWorklet rendering thread. The handler goes through a
  // ref so React renders never rebuild the stream or cross the audio-thread boundary unnecessarily.
  const handleAudioFrameRef = useRef(handleAudioFrame);
  useEffect(() => { handleAudioFrameRef.current = handleAudioFrame; }, [handleAudioFrame]);
  useEffect(() => {
    const controller = createBrowserAudio({
      onFrame: (frame, dtSec) => handleAudioFrameRef.current(frame, dtSec),
      onState: (next) => {
        setAudioCapture((current) => {
          const devicesChanged = next.devices.length !== current.devices.length || next.devices.some((device, index) => (
            device.id !== current.devices[index]?.id || device.label !== current.devices[index]?.label
          ));
          if (
            next.status === current.status &&
            next.activeDeviceId === current.activeDeviceId &&
            next.error === current.error &&
            !devicesChanged
          ) return current;
          return next;
        });
      }
    });
    browserAudioControllerRef.current = controller;
    setAudioCapture(controller.snapshot());
    window.__lifesimBrowserAudio = () => controller.snapshot();
    if (autoStartBrowserAudio) void controller.start();
    return () => {
      controller.destroy();
      if (browserAudioControllerRef.current === controller) browserAudioControllerRef.current = null;
      delete window.__lifesimBrowserAudio;
    };
  }, [autoStartBrowserAudio]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    window.__lifesimSetPlaying = (nextPlaying: boolean) => {
      playingRef.current = nextPlaying;
      setPlaying(nextPlaying);
    };
    return () => { delete window.__lifesimSetPlaying; };
  }, []);

  // Inspection cross-check hook: raw sensor probe payload for independent CPU decoding.
  useEffect(() => {
    window.__lifesimReadSensorRaw = async (id: number) => liveRendererRef.current.readSensorProbeRaw(id);
    return () => { delete window.__lifesimReadSensorRaw; };
  }, []);

  useEffect(() => {
    overlayRef.current = overlay;
  }, [overlay]);

  useEffect(() => {
    frameRef.current = frame;
  }, [frame]);

  useEffect(() => {
    timelineRef.current = timeline;
  }, [timeline]);

  // Single play source of truth is `playing`; mirror it into the timeline for the bar UI.
  useEffect(() => {
    timelineDispatch({ type: "play", playing });
  }, [playing]);

  useEffect(() => {
    timelineEnabledRef.current = timelineEnabled;
  }, [timelineEnabled]);

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let fatal = false;
    // Bounds the non-terminal render-error retry path; reset on every successful frame.
    let retryState: RenderRetryState = EMPTY_RENDER_RETRY_STATE;
    const loop = async () => {
      // Frame-rate cap: if the target interval hasn't elapsed since the last rendered frame, skip
      // this refresh (re-arm and return) so frames are paced to an even cadence instead of beating
      // against the display refresh. The -1ms tolerance absorbs rAF jitter so a 60-cap on a 60Hz
      // panel still renders every refresh. 0 = uncapped.
      const cap = frameCapRef.current;
      if (cap > 0) {
        const nowCap = performance.now();
        if (nowCap - lastRenderMsRef.current < 1000 / cap - 1) {
          raf = requestAnimationFrame(loop);
          return;
        }
        lastRenderMsRef.current = nowCap;
      }
      // An offline replay-export driver is owning the renderer right now; the live loop stands
      // down so its free-running step+render can't race the deterministic replay. Keep the RAF
      // alive so the loop resumes the instant __lifesimReplayEnd clears the flag.
      if (replayActiveRef.current) {
        raf = requestAnimationFrame(loop);
        return;
      }
      if (canvasRef.current && !renderBusyRef.current) {
        renderBusyRef.current = true;
        try {
          const nowMs = performance.now();
          const followDt = lastFollowMsRef.current === 0 ? 1 / 60 : Math.min(0.05, (nowMs - lastFollowMsRef.current) / 1000);
          lastFollowMsRef.current = nowMs;
          const aspect = Math.max(0.0001, (canvasRef.current.clientWidth || 1) / (canvasRef.current.clientHeight || 1));
          if (lastInteractionRef.current === 0) {
            lastInteractionRef.current = nowMs;
          }
          {
            const demo = demoStateRef.current;
            // Instant demo engages immediately and ignores the idle timer entirely, so interaction
            // never ends it; idle demo still waits for DEMO_IDLE_MS of no real input.
            const shouldDemo = instantDemoRef.current || (demoModeRef.current && nowMs - lastInteractionRef.current > 60000);
            if (shouldDemo && !demo.active) {
              demo.active = true;
              demo.priorOrbit = { enabled: cameraOrbitRef.current, speed: cameraOrbitSpeedRef.current };
              demo.picks = [];
              demo.lastPickMs = 0;
              touchedSlidersRef.current.clear();
              orbitTouchedRef.current = false;
            } else if (!shouldDemo && demo.active) {
              demo.active = false;
              // Only undo the demo's auto-orbit if the viewer never took it over. If they did
              // (orbitTouchedRef), their Orbit setting already stands and must survive demo exit.
              if (demo.priorOrbit && !orbitTouchedRef.current) {
                cameraOrbitRef.current = demo.priorOrbit.enabled;
                cameraOrbitSpeedRef.current = demo.priorOrbit.speed;
                setCameraOrbit(demo.priorOrbit.enabled);
                setCameraOrbitSpeed(demo.priorOrbit.speed);
              }
              demo.priorOrbit = null;
              demo.picks = [];
              touchedSlidersRef.current.clear();
              orbitTouchedRef.current = false;
            }
            if (demo.active) {
              // Gentle auto-orbit -- UNLESS the viewer has grabbed the Orbit control this session,
              // in which case the demo yields and the Orbit checkbox / Orbit Speed slider win (so
              // unchecking Orbit stops the camera). Keep the speed inside the orbit-speed slider's
              // MIDI mapping range (the user's configured bounds) so demo never spins faster than
              // the mapping allows; fall back to the slider's own min/max when there's no MIDI
              // mapping. Set every frame so it holds against the auto-orbit advance below.
              if (!orbitTouchedRef.current) {
                const orbitCfg = sliderModulationsRef.current["orbit-speed-slider"];
                const orbitEntry = sliderRegistryRef.current["orbit-speed-slider"];
                const orbitMidi = orbitCfg && hasEnabledMidiMapping(orbitCfg.midi) ? orbitCfg.midi : null;
                const orbitLo = orbitMidi ? orbitMidi.min : (orbitEntry ? orbitEntry.min : orbitSpeedSliderRange.min);
                const orbitHi = orbitMidi ? orbitMidi.max : (orbitEntry ? orbitEntry.max : orbitSpeedSliderRange.max);
                const nextOrbitSpeed = clamp(0.75, Math.min(orbitLo, orbitHi), Math.max(orbitLo, orbitHi));
                if (!cameraOrbitRef.current) {
                  cameraOrbitRef.current = true;
                  setCameraOrbit(true);
                }
                if (Math.abs(cameraOrbitSpeedRef.current - nextOrbitSpeed) > 0.0001) {
                  cameraOrbitSpeedRef.current = nextOrbitSpeed;
                  setCameraOrbitSpeed(nextOrbitSpeed);
                }
              }
              // Every ~8s, retarget EVERY MIDI-mapped slider to a new value within its mapping range.
              // The MIDI mapping is the selection mechanism: if the user mapped it, demo drives it --
              // including discrete/mode sliders like P Color (the eased value is quantized to the
              // slider's step below). orbit-speed is driven by the dedicated block above; the denylist
              // backstops structural controls (seed/volume/count) that reallocate buffers or reseed.
              if (demo.picks.length === 0 || nowMs - demo.lastPickMs > 24000) {
                demo.lastPickMs = nowMs;
                // Sliders the viewer has grabbed (touchedSlidersRef) are excluded so manual control
                // wins; see selectDemoDriftCandidates for the full selection rules.
                const candidates = selectDemoDriftCandidates(
                  sliderModulationsRef.current,
                  sliderRegistryRef.current,
                  touchedSlidersRef.current,
                  DEMO_DRIFT_DENYLIST
                );
                demo.picks = candidates.map((key) => {
                  const entry = sliderRegistryRef.current[key];
                  // Stay inside the MIDI mapping's configured range (which may be a sub-range of the
                  // slider's full min/max), so demo never drives past what the mapping allows.
                  const midi = sliderModulationsRef.current[key].midi;
                  const rangeLo = midi ? midi.min : entry.min;
                  const rangeHi = midi ? midi.max : entry.max;
                  const lo = Math.min(rangeLo, rangeHi);
                  const hi = Math.max(rangeLo, rangeHi);
                  const from = Math.min(hi, Math.max(lo, entry.value));
                  // Slow, cinematic drift (was 6-11s). Color-ish controls ease ~3x slower so palette
                  // and mode changes are gentle -- with discrete sliders the longer ease lingers on
                  // each step. The ~24s re-pick cadence is long enough that most eases finish first.
                  const isColor = /color|tint|hue|palette|gradient/.test(key.toLowerCase());
                  const durMs = (14000 + Math.random() * 9000) * (isColor ? 3 : 1);
                  return { key, from, to: lo + (hi - lo) * Math.random(), lo, hi, startMs: nowMs, durMs };
                });
              }
              // Apply at ~30 Hz: each onChange -> setControls re-renders App (React batches all of a
              // frame's changes into one render), so per-frame apply with many mapped sliders would
              // be the same churn we throttled for audio. The eases are 6-11s, so 30 Hz looks smooth.
              if (nowMs - demo.lastDriftMs >= 33) {
                demo.lastDriftMs = nowMs;
                for (const pick of demo.picks) {
                  const entry = sliderRegistryRef.current[pick.key];
                  if (!entry) continue;
                  const t = Math.min(1, (nowMs - pick.startMs) / pick.durMs);
                  const eased = t * t * (3 - 2 * t);
                  const raw = pick.from + (pick.to - pick.from) * eased;
                  // Quantize to the slider's step so discrete/mode sliders (step >= 1, e.g. P Color)
                  // land on valid options and we don't spam onChange with sub-step jitter.
                  const step = entry.step > 0 ? entry.step : 0;
                  // Quantize, then clamp back into the mapping range (rounding can nudge a value with
                  // an off-grid bound, e.g. max 0.595 at step 0.01, just past hi).
                  const value = Math.min(pick.hi, Math.max(pick.lo, step > 0 ? Math.round(raw / step) * step : raw));
                  const eps = step > 0 ? step / 2 : 1e-6;
                  if (Math.abs(value - entry.value) > eps) entry.onChange(value);
                }
              }
            }
          }
          if (cameraOrbitRef.current && !dragRef.current.active) {
            // Auto-orbit: advance yaw at the chosen speed (rad/s) around the current tumble point.
            const orbitedYaw = normalizeAngle(cameraRef.current.yaw + cameraOrbitSpeedRef.current * followDt);
            cameraRef.current.yaw = orbitedYaw;
            cameraRef.current.targetYaw = orbitedYaw;
          }
          if (!followPinnedRef.current) applyTrackingToCamera(cameraRef.current, trackerRef.current, trackingRef.current, followSpringRef.current, aspect, followDt);
          const pin = pinRef.current;
          if (pin && (pendingLiveResetRef.current || pin.epoch !== liveRendererRef.current.currentLifetimeEpoch || !liveConfigRef.current.metabolism?.enabled)) {
            clearPickedParticle();
            setLifetimeMessage("Pinned lifetime released because the world changed.");
          } else if (pin && nowMs - lastPinSampleRef.current >= 125) {
            lastPinSampleRef.current = nowMs;
            const reading = await liveRendererRef.current.inspectPinnedLifetime(pin.id, pin.serial, pin.epoch);
            if (pinRef.current === pin) {
              if (!reading) {
                clearPickedParticle();
                setLifetimeMessage("Pinned lifetime ended or no longer exists. The replacement slot was not followed.");
              } else {
                setPickedLifetime(reading.lifetime);
                setPickedParticle(reading.particle);
                if (liveSensorsRef.current) {
                  try {
                    const sample = await liveRendererRef.current.inspectParticleSensors(pin.id);
                    if (pinRef.current === pin && liveSensorsRef.current) setSensorReading(sample);
                  } catch (error) {
                    liveSensorsRef.current = false;
                    setLiveSensors(false);
                    setLifetimeMessage(error instanceof Error ? error.message : String(error));
                  }
                }
                if (followPinnedRef.current && !dragRef.current.active) {
                  const camera = cameraRef.current;
                  const view = worldToCamera(reading.particle.position, { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance, aspect });
                  camera.targetPanX = clamp(-view[0], minCameraPan, maxCameraPan);
                  camera.targetPanY = clamp(-view[1], minCameraPan, maxCameraPan);
                }
              }
            }
          }
          const currentControls = inspectionRenderControls(smoothedRenderControls(controlsRef.current, cameraRef.current), inspectionModeRef.current, inspectionCohortRef.current !== null && inspectionCohortRef.current < liveConfigRef.current.cohorts ? inspectionCohortRef.current : null, inspectionIsolationRef.current, isolatedParticleRef.current);
          const isPlaying = playingRef.current;
          const isOverlay = overlayRef.current;
          {
            if (pendingLiveResetRef.current) {
              await liveRendererRef.current.reset();
              pendingLiveResetRef.current = false;
            }
            const currentConfig = liveConfigRef.current;
            const tl = timelineRef.current;
            const sim = liveRendererRef.current;
            sim.setAudioLevels(audioLevelsRef.current.low, audioLevelsRef.current.mid, audioLevelsRef.current.high);
            // Live playback uses the proven coupled step+render path (stepSimulation=true) so
            // particles and temporal fog render correctly. Paused/scrubbing uses a
            // deterministic seek (forward = step, backward = reset + replay from zero) then a
            // state render. External capture drives the paused/seek path (see
            // __lifesimTimelineSeek), so frame-exact determinism is unaffected by playback.
            let targetFrame: number;
            let diagnostics: LiveGpu3dDiagnostics;
            // Free-run unless the timeline transport is enabled, or a deterministic export seek
            // is pending (so capture stays frame-exact even with the timeline UI hidden).
            const useTimeline = timelineEnabledRef.current || timelineSeekWaitersRef.current.length > 0;
            if (!useTimeline) {
              // Plain play/pause: play steps at the Sim Speed slider (currentConfig.simulationSpeed);
              // pause just re-renders the current state. No seek/replay -> no unpause jank.
              diagnostics = await sim.render(canvasRef.current, currentControls, isOverlay, isPlaying, currentConfig, profileGpu);
              targetFrame = diagnostics.timestep;
            } else if (isPlaying) {
              if (tl.loopOut > tl.loopIn && sim.currentTimestep >= tl.loopOut) {
                // Loop region wrap: jump back to loopIn deterministically, render that state.
                await sim.reset();
                if (tl.loopIn > 0) {
                  await sim.advanceSteps(canvasRef.current, currentConfig, tl.loopIn);
                }
                diagnostics = await sim.render(canvasRef.current, currentControls, isOverlay, false, currentConfig, profileGpu);
              } else {
                // Step forward at the chosen playback speed (1 frame === 1 sim step at 1x).
                const playConfig = { ...currentConfig, simulationSpeed: tl.playbackSpeed };
                diagnostics = await sim.render(canvasRef.current, currentControls, isOverlay, true, playConfig, profileGpu);
              }
              targetFrame = diagnostics.timestep;
            } else {
              targetFrame = tl.currentFrame;
              const seek = planSeek(sim.currentTimestep, targetFrame);
              if (seek.needsReset) {
                await sim.reset();
                await sim.advanceSteps(canvasRef.current, currentConfig, seek.steps);
              } else if (seek.steps > 0) {
                await sim.advanceSteps(canvasRef.current, currentConfig, seek.steps);
              }
              diagnostics = await sim.render(canvasRef.current, currentControls, isOverlay, false, currentConfig, profileGpu);
            }
            liveDiagnosticsRef.current = diagnostics;
            frameRef.current = targetFrame;
            // Record the exact camera pose played at this frame for deterministic replay.
            const playedPose: CameraPose = {
              yaw: currentControls.cameraYaw,
              pitch: currentControls.cameraPitch,
              distance: currentControls.cameraDistance,
              panX: currentControls.cameraPanX,
              panY: currentControls.cameraPanY,
              fov: currentControls.fov,
              focusDistance: currentControls.focusDistance,
              aperture: currentControls.aperture,
              dofBlur: currentControls.dofBlur,
              dofEnabled: currentControls.dofEnabled
            };
            cameraRecorderRef.current.record(targetFrame, playedPose);
            // Capture the performance for offline HDR re-render: the smoothed controls (camera
            // baked in), the live config, the sim timestep, and the audio levels feeding the
            // render uniforms. Cheap (numbers only) so it never perturbs the live framerate.
            if (automationRecorderRef.current.isRecording()) {
              automationRecorderRef.current.record(
                {
                  timestep: targetFrame,
                  controls: currentControls,
                  config: currentConfig,
                  audio: { ...audioLevelsRef.current }
                },
                nowMs
              );
            }
            // Resolve evidence-orchestrator seek waiters now parked on this frame.
            if (timelineSeekWaitersRef.current.length > 0) {
              const stillWaiting: Array<{ frame: number; resolve: () => void }> = [];
              for (const waiter of timelineSeekWaitersRef.current) {
                if (waiter.frame === targetFrame) waiter.resolve();
                else stillWaiting.push(waiter);
              }
              timelineSeekWaitersRef.current = stillWaiting;
            }
            if (!cancelled && panelOpenRef.current) {
              publishUiDiagnostics(() => {
                setLiveDiagnostics(diagnostics);
                setFrame(targetFrame);
                if (isPlaying) timelineDispatch({ type: "scrub", frame: targetFrame });
              }, lastUiPublishRef);
            }
            if (loadErrorShownRef.current) {
              loadErrorShownRef.current = false;
              rendererStartupErrorRef.current = null;
              setLoadError(null);
            }
            retryState = EMPTY_RENDER_RETRY_STATE;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const terminal = isTerminalWebGpuError(message);
          if (terminal) {
            console.error(error);
            if (!cancelled) {
              loadErrorShownRef.current = true;
              setFatalRenderError(true);
              rendererStartupErrorRef.current = message;
              setLoadError(terminalWebGpuMessage(message));
            }
            fatal = true;
          } else {
            // Bound persistent non-terminal errors: recover with exponential backoff and
            // stop recovering after RENDER_RETRY_LIMIT consecutive identical errors, instead
            // of cycling throw -> recover -> throw at display refresh rate. Device loss never
            // lands here: render() self-heals internally (realtimeGpuSim3d deviceLost branch).
            const decision = nextRenderRetryDecision(retryState, message);
            retryState = decision.state;
            if (decision.log) console.error(error);
            if (!cancelled && decision.log) {
              loadErrorShownRef.current = true;
              setFatalRenderError(false);
              rendererStartupErrorRef.current = message;
              setLoadError(message);
            }
            if (decision.recover) liveRendererRef.current.recover();
          }
        } finally {
          renderBusyRef.current = false;
        }
      }
      if (fatal) return;
      publishFps(fpsRef.current, (value) => {
        if (!cancelled && panelOpenRef.current) setFps(value);
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    let busy = false;
    let cancelled = false;
    let timer = 0;
    const tick = async () => {
      if (cancelled) return;
      if (!busy && trackerRef.current.state.active) {
        busy = true;
        try {
          const particles = await liveRendererRef.current.captureParticles(TRACKING_PARTICLE_READBACK_LIMIT);
          if (particles) {
            const count = particles.length / PARTICLE_STRIDE;
            trackerRef.current.setEps(epsForParticleCount(count));
            trackerRef.current.recluster(particles, count, performance.now());
            const s = trackerRef.current.state;
            setTrackState({ active: s.active, members: s.members });
          }
        } catch (error) {
          console.error(error);
        } finally {
          busy = false;
        }
      }
      if (cancelled) return;
      // captureParticles() is a GPU->CPU readback (mapAsync), which forces a pipeline sync.
      // Keep tracking on a bounded sample and back the cadence off with frame cost so Follow
      // stays smooth at high particle counts; the tracker dead-reckons between samples.
      const frameMs = liveDiagnosticsRef.current?.frameTimeMs ?? 16;
      const delay = Math.max(RECLUSTER_INTERVAL_MS, Math.min(250, frameMs * 6));
      timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, RECLUSTER_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    window.__lifesimTrackState = () => {
      const s = trackerRef.current.state;
      const cam = cameraRef.current;
      return { active: s.active, members: s.members, centroid: s.centroid, panX: cam.panX, panY: cam.panY, distance: cam.distance };
    };
    return () => {
      delete window.__lifesimTrackState;
    };
  }, []);

  useEffect(() => {
    window.__lifesimPointerState = () => ({
      tool: pointerToolRef.current,
      active: pointerBrushRef.current.active,
      center: pointerBrushRef.current.center,
      strength: pointerStrengthRef.current,
      radius: pointerRadiusRef.current
    });
    return () => {
      delete window.__lifesimPointerState;
    };
  }, []);

  useEffect(() => {
    window.__lifesimDiagnostics = () => ({
      webgpu,
      mode: "live",
      appMounts: window.__lifesimAppMounts ?? 1,
      renderer: liveDiagnosticsRef.current,
      rendererStartupError: liveDiagnosticsRef.current ? null : rendererStartupErrorRef.current,
      live: liveDiagnosticsRef.current,
      controls,
      audio: {
        capture: browserAudioControllerRef.current?.snapshot() ?? audioCapture,
        panel: audioPanel,
        meters: audioMeters,
        lastSequence: audioLastFrame?.sequence ?? null,
        sliders: sliderModulations
      },
      midi: {
        status: midiStatus,
        inputs: midiInputs,
        activeInputId: midiActiveInputId,
        learningKey: midiLearningKey
      },
      fps,
      vertexCount: liveVertexCount(liveDiagnosticsRef.current, liveConfig),
      savedSettings: savedSettings.map((settings) => ({ id: settings.id, name: settings.name, updatedAt: settings.updatedAt })),
      selectedSettingsId,
      preset: selectedPresetId,
      liveConfig,
      frames: frameRef.current,
      playing,
      overlay,
      profileGpu,
      conformance: {
        deterministicPreset: true,
        visualNonBlank: (liveDiagnosticsRef.current?.timestep ?? 0) > 0,
        webgpuProbeComplete: webgpu.checked,
        webgpuRenderer: liveDiagnosticsRef.current?.renderer === "webgpu-live-3d",
        webgpuCompute3d: compute3d?.passed === true,
        webgpuLive3d: liveWebGpuConformance(liveDiagnosticsRef.current)
      }
    });
    return () => {
      delete window.__lifesimDiagnostics;
    };
  }, [audioCapture, audioLastFrame, audioMeters, audioPanel, compute3d, controls, fps, frame, liveConfig, liveDiagnostics, midiActiveInputId, midiInputs, midiLearningKey, midiStatus, overlay, profileGpu, savedSettings, selectedPresetId, selectedSettingsId, sliderModulations, webgpu]);

  useEffect(() => {
    const toBase64 = (array: Float32Array): string => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    };
    window.__lifesimCaptureState = async () => {
      for (let attempt = 0; renderBusyRef.current && attempt < 120; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
      }
      if (renderBusyRef.current) {
        throw new Error("State capture could not acquire the renderer");
      }
      renderBusyRef.current = true;
      try {
        const state = await liveRendererRef.current.captureState();
        if (!state) return null;
        const rendered = smoothedRenderControls(controlsRef.current, cameraRef.current);
        const canvas = canvasRef.current;
        return {
          manifest: {
            version: 1,
            frame: frameRef.current,
            camera: {
              yaw: rendered.cameraYaw,
              pitch: rendered.cameraPitch,
              distance: rendered.cameraDistance,
              panX: rendered.cameraPanX,
              panY: rendered.cameraPanY,
              fov: rendered.fov,
              focusDistance: rendered.focusDistance,
              aperture: rendered.aperture,
              dofBlur: rendered.dofBlur,
              dofEnabled: rendered.dofEnabled
            },
            resolution: {
              width: canvas?.width ?? 1024,
              height: canvas?.height ?? 1024
            },
            grid: { width: state.width, height: state.height, depth: state.depth },
            voxelCount: state.voxelCount,
            particleCount: state.particleCount,
            timeline: {
              fps: TIMELINE_FPS,
              totalFrames: TIMELINE_TOTAL_FRAMES,
              currentFrame: timelineRef.current.currentFrame,
              loopIn: timelineRef.current.loopIn,
              loopOut: timelineRef.current.loopOut
            },
            liveConfig: liveConfigRef.current,
            renderControls: sanitizeRenderControls(rendered)
          },
          fieldB64: toBase64(state.field),
          particlesB64: toBase64(state.particles)
        };
      } finally {
        renderBusyRef.current = false;
      }
    };
    return () => {
      delete window.__lifesimCaptureState;
    };
  }, []);

  useEffect(() => {
    window.__lifesimParticleOscillationProbe = async (options = {}) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;

      for (let attempt = 0; renderBusyRef.current && attempt < 120; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
      }
      if (renderBusyRef.current) {
        throw new Error("Particle oscillation probe could not acquire the renderer");
      }

      const wasPlaying = playingRef.current;
      playingRef.current = false;
      setPlaying(false);
      renderBusyRef.current = true;

      const sim = liveRendererRef.current;
      const currentConfig = liveConfigRef.current;
      const requestedParticleCount = options.particleCount ?? options.config?.particleCount ?? Math.min(currentConfig.particleCount, 8192);
      const probeConfig = sanitizeLiveConfig({
        ...currentConfig,
        ...options.config,
        particleCount: clampInteger(requestedParticleCount, minLiveParticles, 65536),
        simulationSpeed: 1,
        hazardRate: options.config?.hazardRate ?? 0,
        recycleEnabled: options.config?.recycleEnabled ?? false
      });
      const steps = clampInteger(options.steps ?? 80, 4, 240);
      const maxParticles = clampInteger(options.maxParticles ?? probeConfig.particleCount, 1, probeConfig.particleCount);
      const topK = clampInteger(options.topK ?? 12, 1, 32);
      const frames: Float32Array[] = [];

      try {
        if (options.reset ?? true) {
          await sim.reset();
        }
        await sim.render(canvas, controlsRef.current, overlayRef.current, false, probeConfig, profileGpu);
        const initial = await sim.captureParticles(maxParticles);
        if (!initial) throw new Error("Particle oscillation probe could not capture the initial state");
        frames.push(initial);
        for (let step = 0; step < steps; step += 1) {
          await sim.advanceSteps(canvas, probeConfig, 1);
          const particles = await sim.captureParticles(maxParticles);
          if (!particles) throw new Error(`Particle oscillation probe capture failed at step ${step + 1}`);
          frames.push(particles);
        }
        const capStride = frames.length ? Math.max(4, Math.round(frames[0].length / maxParticles)) : liveParticleFloatCount;
        const report = analyzeParticleOscillation(frames, {
          particleCount: maxParticles,
          stride: capStride,
          topK,
          minStepDistance: 0.00002,
          sampleCount: 12,
          snapDistance: options.snapDistance
        });
        return {
          ...report,
          capStride,
          config: {
            particleCount: probeConfig.particleCount,
            simulationSpeed: probeConfig.simulationSpeed,
            dt: probeConfig.dt,
            sensorAngle: probeConfig.sensorAngle,
            sensorDistance: probeConfig.sensorDistance,
            drag: probeConfig.drag,
            strafePower: probeConfig.strafePower,
            strafeMomentum: probeConfig.strafeMomentum,
            axialForce: probeConfig.axialForce,
            lateralForce: probeConfig.lateralForce,
            globalForceMult: probeConfig.globalForceMult,
            hazardRate: probeConfig.hazardRate,
            cohorts: probeConfig.cohorts,
            colorByCohort: probeConfig.colorByCohort,
            boundaryMode: probeConfig.boundaryMode
          }
        };
      } finally {
        try {
          await sim.reset();
          const diagnostics = await sim.render(canvas, controlsRef.current, overlayRef.current, false, currentConfig, profileGpu);
          liveDiagnosticsRef.current = diagnostics;
          setLiveDiagnostics(diagnostics);
        } finally {
          renderBusyRef.current = false;
          playingRef.current = wasPlaying;
          setPlaying(wasPlaying);
        }
      }
    };
    return () => {
      delete window.__lifesimParticleOscillationProbe;
    };
  }, [profileGpu]);

  useEffect(() => {
    window.__lifesimHashParticles = async (options = {}) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      for (let attempt = 0; renderBusyRef.current && attempt < 120; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
      }
      if (renderBusyRef.current) {
        throw new Error("Hash-particles hook could not acquire the renderer");
      }
      const wasPlaying = playingRef.current;
      playingRef.current = false;
      setPlaying(false);
      renderBusyRef.current = true;

      const sim = liveRendererRef.current;
      const currentConfig = liveConfigRef.current;
      const requestedParticleCount = options.particleCount ?? options.config?.particleCount ?? Math.min(currentConfig.particleCount, 8192);
      const probeConfig = sanitizeLiveConfig({
        ...currentConfig,
        ...options.config,
        particleCount: clampInteger(requestedParticleCount, minLiveParticles, 65536),
        simulationSpeed: 1,
        hazardRate: options.config?.hazardRate ?? 0,
        recycleEnabled: options.config?.recycleEnabled ?? false
      });
      const steps = clampInteger(options.steps ?? 64, 1, 480);

      try {
        if (options.reset ?? true) {
          await sim.reset();
        }
        await sim.render(canvas, controlsRef.current, overlayRef.current, false, probeConfig, profileGpu);
        await sim.advanceSteps(canvas, probeConfig, steps);
        const state = await sim.captureState();
        if (!state) throw new Error("Hash-particles hook could not capture sim state");
        const fnv = (bytes: Uint8Array, start: number, end: number): number => {
          let h = 0x811c9dc5;
          for (let i = start; i < end; i += 1) {
            h ^= bytes[i];
            h = Math.imul(h, 0x01000193);
          }
          return h >>> 0;
        };
        const hashField = (arr: Float32Array): string => {
          const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
          return fnv(bytes, 0, bytes.length).toString(16).padStart(8, "0");
        };
        // Order-independent particle hash: the render depth-sort permutes the particle buffer between
        // runs, so a plain byte hash differs even when the physics is bit-identical. Summing
        // per-particle hashes is commutative -> reordering is invisible, but any real change to a
        // particle's position/velocity/hue still moves the total.
        const hashParticles = (arr: Float32Array): string => {
          const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
          const stride = liveParticleFloatCount * Float32Array.BYTES_PER_ELEMENT;
          let acc = 0;
          for (let p = 0; p + stride <= bytes.length; p += stride) {
            acc = (acc + fnv(bytes, p, p + stride)) >>> 0;
          }
          return (acc >>> 0).toString(16).padStart(8, "0");
        };
        let maxDensity = 0;
        for (let i = 3; i < state.field.length; i += 4) {
          if (state.field[i] > maxDensity) maxDensity = state.field[i];
        }
        // Particle hash catches motion/hue behaviors; field hash catches density-field behaviors
        // (Lenia, Gray-Scott) that particles don't sense for force.
        return { hash: hashParticles(state.particles), fieldHash: hashField(state.field), particleCount: state.particleCount, steps, maxDensity };
      } finally {
        try {
          await sim.reset();
          const diagnostics = await sim.render(canvas, controlsRef.current, overlayRef.current, false, currentConfig, profileGpu);
          liveDiagnosticsRef.current = diagnostics;
          setLiveDiagnostics(diagnostics);
        } finally {
          renderBusyRef.current = false;
          playingRef.current = wasPlaying;
          setPlaying(wasPlaying);
        }
      }
    };
    return () => {
      delete window.__lifesimHashParticles;
    };
  }, [profileGpu]);

  useEffect(() => {
    window.__lifesimPointerProbe = async (options = {}) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      // First WebGPU pipeline compilation can take tens of seconds (and slower on software
      // adapters), so allow the live loop to finish its first frame before taking the renderer.
      for (let attempt = 0; renderBusyRef.current && attempt < 2400; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
      }
      if (renderBusyRef.current) {
        throw new Error("Pointer probe could not acquire the renderer");
      }
      const tool = options.tool ?? "attract";
      if (options.persistent && tool !== "attract" && tool !== "repel" && tool !== "vortex") throw new Error("Persistent probe requires a force tool");
      const wasPlaying = playingRef.current;
      playingRef.current = false;
      setPlaying(false);
      renderBusyRef.current = true;
      const sim = liveRendererRef.current;
      const currentConfig = liveConfigRef.current;
      const center: [number, number, number] = options.center ?? [0, 0, 0];
      const strength = Math.max(0, Number.isFinite(options.strength) ? (options.strength as number) : 1);
      const radius = Math.max(0.02, Number.isFinite(options.radius) ? (options.radius as number) : 0.6);
      const steps = clampInteger(options.steps ?? 24, 1, 240);
      const probeConfig = sanitizeLiveConfig({
        ...currentConfig,
        ...options.config,
        particleCount: clampInteger(options.particleCount ?? Math.min(currentConfig.particleCount, 8192), minLiveParticles, 65536),
        simulationSpeed: 1,
        hazardRate: 0,
        recycleEnabled: false,
        initialPopulationFraction: options.initialPopulationFraction ?? 1,
        paintCohort: options.paintCohort ?? 0,
        worldForces: options.worldForces ?? (options.persistent ? [{ id: "probe", kind: tool, center, strength, radius, enabled: true }] : [])
      });
      const meanRadius = (particles: Float32Array, indices: number[]) => {
        if (indices.length === 0) return 0;
        let sum = 0;
        for (const i of indices) {
          const b = i * PARTICLE_STRIDE;
          const dx = particles[b] - center[0];
          const dy = particles[b + 1] - center[1];
          const dz = particles[b + 2] - center[2];
          sum += Math.hypot(dx, dy, dz);
        }
        return sum / indices.length;
      };
      try {
        await sim.reset();
        await sim.render(canvas, controlsRef.current, overlayRef.current, false, probeConfig, profileGpu);
        if (options.seedParticles || options.seedPheromones) {
          // render(stepSimulation=false) does not create the ecology volume, but a single step
          // on the just-reset (empty) world does, so pheromone fixtures can seed it before capture.
          if (options.seedPheromones) await sim.advanceSteps(canvas, probeConfig, 1);
          const state = await sim.captureWorld();
          if(options.seedPheromones){
            if(!state.ecology)throw new Error("Pheromone fixtures require the ecology field");
            state.ecology.fill(0);
            for(const {voxel:[x,y,z],channels} of options.seedPheromones){
              if(![x,y,z].every(Number.isInteger)||x<0||x>=state.config.width||y<0||y>=state.config.height||z<0||z>=state.config.depth||channels.length!==4||channels.some(v=>!Number.isFinite(v)||v<0||v>16))throw new Error("Invalid pheromone fixture");
              state.ecology.set(channels,((z*state.config.height+y)*state.config.width+x)*4);
            }
          }
          if(options.seedParticles){
          state.particles.fill(0);
          if (state.metabolism) { state.metabolism.energy.fill(0); state.metabolism.lineage?.fill(0); state.metabolism.activity?.fill(0); state.metabolism.genome?.fill(0); state.metabolism.contacts?.fill(0); }
          for (let k = 3; k < state.particles.length; k += PARTICLE_STRIDE) state.particles[k] = -1;
          for (let i = 0; i < Math.min(options.seedParticles.length, state.ids.length); i++) {
            const item = options.seedParticles[i];
            state.particles.set([...item.position, item.cohort, ...item.velocity, 0], i * PARTICLE_STRIDE);
            if (item.metabolicActivity !== undefined || item.storedEnergy !== undefined || item.lifetime !== undefined || item.parentSeedIndex !== undefined || item.parentLifetime !== undefined || item.genome !== undefined) {
              if (!state.metabolism?.lineage || !state.metabolism.activity) throw new Error("Seeded lifetime requires enabled metabolism");
              const id = state.ids[i];
              const activity = item.metabolicActivity ?? 1;
              const energy = item.storedEnergy ?? probeConfig.metabolism?.initialEnergy ?? 0.5;
              if (!Number.isFinite(activity) || !Number.isFinite(energy) || energy <= 0 || energy > 1) throw new Error("Invalid seeded lifetime");
              state.metabolism.energy[id] = Math.max(1, Math.round(energy * RESOURCE_UNIT));
              const serial = item.lifetime ?? 1;
              if (!Number.isInteger(serial) || serial < 1 || serial > 0xffffffff) throw new Error("Invalid seeded lifetime serial");
              let parent = 0, parentSerial = 0;
              if (item.parentSeedIndex !== undefined) {
                const index = item.parentSeedIndex;
                if (!Number.isInteger(index) || index < 0 || index >= Math.min(options.seedParticles.length, state.ids.length) || index === i) throw new Error("Invalid seeded parent index");
                parent = state.ids[index] + 1;
                parentSerial = item.parentLifetime ?? options.seedParticles[index].lifetime ?? 1;
                if (!Number.isInteger(parentSerial) || parentSerial < 1 || parentSerial > 0xffffffff) throw new Error("Invalid seeded parent serial");
              } else if (item.parentLifetime !== undefined) throw new Error("Seeded parent serial requires a parent");
              state.metabolism.lineage.set([serial, parent, parentSerial, parent ? 1 : 0], id * LINEAGE_WORDS);
              state.metabolism.activity[id] = Math.max(MIN_ACTIVITY, Math.min(MAX_ACTIVITY, Math.round(activity * ACTIVITY_UNIT)));
              if(item.genome){
                if(!state.metabolism.genome||![item.genome.seed,item.genome.packed].every(n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff)||!Number.isFinite(item.genome.memory??0)||(item.genome.memory??0)<0||(item.genome.memory??0)>1)throw new Error("Invalid seeded behavioral genome");
                const offset=id*GENOME_WORDS;
                state.metabolism.genome.set([serial,item.genome.seed,item.genome.packed??NEUTRAL_GENES,0],offset);
                new Float32Array(state.metabolism.genome.buffer,state.metabolism.genome.byteOffset,state.metabolism.genome.length)[offset+3]=item.genome.memory??0;
              }
            }
          }
          state.previousParticles.set(state.particles);
          }
          await sim.restoreWorld(canvas, state);
        }
        const originalLifetimeEpoch = sim.currentLifetimeEpoch;
        const beforeParticles = await sim.captureParticles(TRACKING_PARTICLE_READBACK_LIMIT);
        if (!beforeParticles) throw new Error("Pointer probe could not capture the baseline particles");
        const sampleCount = Math.floor(beforeParticles.length / PARTICLE_STRIDE);
        const allIndices = Array.from({ length: sampleCount }, (_, index) => index);
        const brushIndices: number[] = [];
        for (let i = 0; i < sampleCount; i += 1) {
          const b = i * PARTICLE_STRIDE;
          const dx = beforeParticles[b] - center[0];
          const dy = beforeParticles[b + 1] - center[1];
          const dz = beforeParticles[b + 2] - center[2];
          if (Math.hypot(dx, dy, dz) < radius) brushIndices.push(i);
        }
        const before = meanRadius(beforeParticles, allIndices);
        const beforeBrush = meanRadius(beforeParticles, brushIndices);
        sim.setPointerInteraction(options.persistent ? null : { tool, center, strength, radius });
        const stepConfig = options.stepConfig ? sanitizeLiveConfig({ ...probeConfig, ...options.stepConfig }) : probeConfig;
        await sim.advanceSteps(canvas, stepConfig, steps);
        sim.setPointerInteraction(null);
        const activeCount = (data: Float32Array) => {
          let count = 0;
          for (let k = 3; k < data.length; k += PARTICLE_STRIDE) if (data[k] >= 0) count++;
          return count;
        };
        const solids = (probeConfig.worldForces ?? []).filter(object => object.enabled && isSolidWorldObject(object));
        const insideSolids = (data: Float32Array) => {
          let count = 0;
          for (let k = 0; k < data.length; k += PARTICLE_STRIDE) {
            if (data[k + 3] >= 0 && solids.some(object => blocksWorldCohort(object, data[k + 3]) && worldObjectSignedDistance([data[k], data[k + 1], data[k + 2]], object) < -0.00001)) count++;
          }
          return count;
        };
        const brushResult = await sim.captureParticles(TRACKING_PARTICLE_READBACK_LIMIT);
        if (!brushResult) throw new Error("Pointer probe could not capture brush result");
        if (options.snapshotRoundTrip) {
          const snapshot = await decodeWorldSnapshot(encodeWorldSnapshot({ state: await sim.captureWorld(), controls: controlsRef.current }));
          await sim.restoreWorld(canvas, snapshot.state);
        }
        if ((options.settleSteps ?? 0) > 0) await sim.advanceSteps(canvas, stepConfig, clampInteger(options.settleSteps, 0, 240));
        const afterParticles = await sim.captureParticles(TRACKING_PARTICLE_READBACK_LIMIT);
        if (!afterParticles) throw new Error("Pointer probe could not capture the result particles");
        let moved = 0;
        const afterCount = Math.min(sampleCount, Math.floor(afterParticles.length / PARTICLE_STRIDE));
        for (let i = 0; i < afterCount; i += 1) {
          const b = i * PARTICLE_STRIDE;
          const dx = afterParticles[b] - beforeParticles[b];
          const dy = afterParticles[b + 1] - beforeParticles[b + 1];
          const dz = afterParticles[b + 2] - beforeParticles[b + 2];
          if (Math.hypot(dx, dy, dz) > 1e-5) moved += 1;
        }
        let speedSum = 0;
        for (let k = 0; k < afterParticles.length; k += PARTICLE_STRIDE) if (afterParticles[k + 3] >= 0) speedSum += Math.hypot(afterParticles[k + 4], afterParticles[k + 5], afterParticles[k + 6]);
        let fieldDensitySum: number | null = null;
        if (options.measureField) {
          const state = await sim.captureState();
          if (!state) throw new Error("Could not capture material field");
          fieldDensitySum = 0;
          for (let k = 3; k < state.field.length; k += 4) fieldDensitySum += state.field[k];
        }
        let pheromoneTotals:number[]|undefined;
        if(options.measurePheromones){
          const field=(await sim.captureWorld()).ecology;
          pheromoneTotals=[0,0,0,0];
          if(field)for(let i=0;i<field.length;i++)pheromoneTotals[i%4]+=field[i];
        }
        const contactBondCount=options.measureContacts?countContactBonds(await sim.captureWorld()):undefined;
        return {
          tool,
          center,
          steps,
          meanRadiusBefore: before,
          meanRadiusAfter: meanRadius(afterParticles, allIndices),
          brushMeanRadiusBefore: beforeBrush,
          brushMeanRadiusAfter: meanRadius(afterParticles, brushIndices),
          brushSampleCount: brushIndices.length,
          movedParticles: moved,
          sampleCount,
          activeBefore: activeCount(beforeParticles),
          activeAfterBrush: activeCount(brushResult),
          activeAfter: activeCount(afterParticles),
          paintedCohortCount: allIndices.filter(index => afterParticles[index * PARTICLE_STRIDE + 3] === probeConfig.paintCohort).length,
          insideSolidsBefore: insideSolids(beforeParticles),
          insideSolidsAfterBrush: insideSolids(brushResult),
          insideSolidsAfter: insideSolids(afterParticles),
          meanActiveSpeed: speedSum / Math.max(1, activeCount(afterParticles)),
          fieldDensitySum,
          pheromoneTotals,
          contactBondCount,
          metabolismStats: options.measureMetabolism ? await sim.captureMetabolismStats(true) : undefined,
          lifetimeProbes: options.lifetimeProbes ? await Promise.all(options.lifetimeProbes.map(({ id, serial, originalEpoch }) => sim.inspectPinnedLifetime(id, serial, originalEpoch ? originalLifetimeEpoch : sim.currentLifetimeEpoch))) : undefined,
          portalCooldowns: options.measurePortals ? Array.from((await sim.captureWorld()).portalState ?? []).filter((_,i)=>i%2===0).slice(0,options.seedParticles?.length ?? 0) : undefined,
          sensorReadings: options.sensorProbes ? await Promise.all(options.sensorProbes.map(id => sim.inspectParticleSensors(id))) : undefined,
          foodSlices: options.foodSliceProbes ? await Promise.all(options.foodSliceProbes.map(async ({ axis, fraction }) => { const slice = await sim.captureFoodSlice(axis, fraction); return { ...slice, values: Array.from(slice.values) }; })) : undefined,
          activePositions: options.seedParticles ? allIndices.filter(index => afterParticles[index * PARTICLE_STRIDE + 3] >= 0).map(index => Array.from(afterParticles.slice(index * PARTICLE_STRIDE, index * PARTICLE_STRIDE + 7))) : undefined
        };
      } finally {
        try {
          sim.setPointerInteraction(null);
          await sim.reset();
          const diagnostics = await sim.render(canvas, controlsRef.current, overlayRef.current, false, currentConfig, profileGpu);
          liveDiagnosticsRef.current = diagnostics;
          setLiveDiagnostics(diagnostics);
        } finally {
          renderBusyRef.current = false;
          playingRef.current = wasPlaying;
          setPlaying(wasPlaying);
        }
      }
    };
    return () => {
      delete window.__lifesimPointerProbe;
    };
  }, [profileGpu]);

  useEffect(() => {
    window.__lifesimBenchSteps = async (options = {}) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      for (let attempt = 0; renderBusyRef.current && attempt < 120; attempt += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
      }
      if (renderBusyRef.current) {
        throw new Error("Bench hook could not acquire the renderer");
      }
      const wasPlaying = playingRef.current;
      playingRef.current = false;
      setPlaying(false);
      renderBusyRef.current = true;

      const sim = liveRendererRef.current;
      const currentConfig = liveConfigRef.current;
      const requestedParticleCount = options.particleCount ?? options.config?.particleCount ?? Math.min(currentConfig.particleCount, 8192);
      const benchConfig = sanitizeLiveConfig({
        ...currentConfig,
        ...options.config,
        particleCount: clampInteger(requestedParticleCount, minLiveParticles, maxLiveParticles),
        simulationSpeed: 1,
        hazardRate: options.config?.hazardRate ?? 0,
        recycleEnabled: options.config?.recycleEnabled ?? false
      });
      const steps = clampInteger(options.steps ?? 200, 1, 2000);
      const reps = clampInteger(options.reps ?? 5, 1, 30);
      const warmup = clampInteger(options.warmup ?? 30, 0, 500);

      try {
        await sim.reset();
        await sim.render(canvas, controlsRef.current, overlayRef.current, false, benchConfig, profileGpu);
        if (warmup > 0) await sim.advanceSteps(canvas, benchConfig, warmup);
        const samples: number[] = [];
        for (let rep = 0; rep < reps; rep += 1) {
          const t0 = performance.now();
          await sim.advanceSteps(canvas, benchConfig, steps); // awaits onSubmittedWorkDone -> wall time ~= GPU time
          samples.push(performance.now() - t0);
        }
        const sorted = [...samples].sort((a, b) => a - b);
        const medianMs = sorted[Math.floor(sorted.length / 2)];
        return { medianMs, samples, steps, particleCount: benchConfig.particleCount };
      } finally {
        try {
          await sim.reset();
          const diagnostics = await sim.render(canvas, controlsRef.current, overlayRef.current, false, currentConfig, profileGpu);
          liveDiagnosticsRef.current = diagnostics;
          setLiveDiagnostics(diagnostics);
        } finally {
          renderBusyRef.current = false;
          playingRef.current = wasPlaying;
          setPlaying(wasPlaying);
        }
      }
    };
    return () => {
      delete window.__lifesimBenchSteps;
    };
  }, [profileGpu]);

  // Evidence-orchestrator hooks: deterministic per-frame seek + instant camera set.
  useEffect(() => {
    window.__lifesimTimelineSeek = (frame: number) => {
      const target = Math.max(0, Math.min(TIMELINE_TOTAL_FRAMES - 1, Math.round(frame)));
      playingRef.current = false;
      timelineRef.current = { ...timelineRef.current, playing: false, currentFrame: target };
      setPlaying(false);
      timelineDispatch({ type: "play", playing: false });
      timelineDispatch({ type: "scrub", frame: target });
      return new Promise<number>((resolve) => {
        timelineSeekWaitersRef.current.push({ frame: target, resolve: () => resolve(target) });
      });
    };
    window.__lifesimSetCameraOrbit = (pose) => {
      const cam = cameraRef.current;
      cam.yaw = pose.yaw;
      cam.targetYaw = pose.yaw;
      cam.pitch = pose.pitch;
      cam.targetPitch = pose.pitch;
      cam.distance = pose.distance;
      cam.targetDistance = pose.distance;
      if (pose.panX !== undefined) {
        cam.panX = pose.panX;
        cam.targetPanX = pose.panX;
      }
      if (pose.panY !== undefined) {
        cam.panY = pose.panY;
        cam.targetPanY = pose.panY;
      }
    };
    window.__lifesimSetRenderControl = (patch) => {
      setControls((c) => ({ ...c, ...patch }));
    };
    window.__lifesimSetSplatPrepass = (enabled: boolean) => {
      liveRendererRef.current.splatPrepassEnabled = enabled;
    };
    window.__lifesimSetSplatScanline = (enabled: boolean) => { liveRendererRef.current.splatScanlineEnabled = enabled; };
    window.__lifesimSetComputeSplat = (enabled: boolean) => {
      liveRendererRef.current.computeSplatEnabled = enabled;
    };
    window.__lifesimSetFieldTextureSensing = (enabled: boolean) => {
      liveRendererRef.current.fieldTextureSensingEnabled = enabled;
    };
    window.__lifesimSetNativeBrushClear = (enabled: boolean) => {
      liveRendererRef.current.nativeBrushClearEnabled = enabled;
    };
    window.__lifesimSetParticleSort = (enabled: boolean) => {
      liveRendererRef.current.particleSortEnabled = enabled;
    };
    window.__lifesimSetParallelPipelineCompile = (enabled: boolean) => {
      liveRendererRef.current.parallelPipelineCompile = enabled;
    };
    return () => {
      delete window.__lifesimTimelineSeek;
      delete window.__lifesimSetCameraOrbit;
      delete window.__lifesimSetRenderControl;
      delete window.__lifesimSetSplatPrepass;
      delete window.__lifesimSetComputeSplat;
      delete window.__lifesimSetSplatScanline;
      delete window.__lifesimSetFieldTextureSensing;
      delete window.__lifesimSetParticleSort;
      delete window.__lifesimSetNativeBrushClear;
      delete window.__lifesimSetParallelPipelineCompile;
    };
  }, []);

  // Parity test hook: inject deterministic particles + camera into the live
  // WebGPU sim, pause stepping, and let the real WGSL splat pipeline render one
  // frame. The next take_screenshot of the canvas is the "browser" side of
  // render parity (not a 2D analytic redraw).
  useEffect(() => {
    const f32ToBase64 = (arr: Float32Array): string => {
      const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
      return u8ToBase64(bytes);
    };
    const u8ToBase64 = (bytes: Uint8Array): string => {
      let s = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        s += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return btoa(s);
    };
    window.__lifesimReadCanvasHDR = async () => {
      const hdr = await liveRendererRef.current.readCanvasHDR();
      if (!hdr) return null;
      return { width: hdr.width, height: hdr.height, pixelsB64: f32ToBase64(hdr.pixels) };
    };
    // Offline HDR replay export. The driver suspends the live loop (replayActiveRef), then walks
    // the recording frame-by-frame: each ReplayFrame steps the deterministic sim by the recorded
    // timestep delta and re-renders with the recorded controls + audio, with no real-time clock.
    window.__lifesimReplayBegin = async (firstConfig) => {
      replayActiveRef.current = true;
      playingRef.current = false;
      const sim = liveRendererRef.current;
      // Capture the post-processed swapchain into a persistent texture each render so we can read the
      // FINAL HDR (bloom + grade), not the pre-post scene and not the already-presented swapchain.
      sim.captureFinalHDR = true;
      // Seed this.config to the recording's baseline so the first advanceSteps doesn't see a
      // structural config change (which would trigger an extra reset), then reset to frame 0.
      liveConfigRef.current = firstConfig;
      await sim.reset();
      replayPrevTimestepRef.current = 0;
    };
    window.__lifesimReplayFrame = async (spec) => {
      if (!canvasRef.current) return null;
      const sim = liveRendererRef.current;
      const stepDelta = spec.timestep - replayPrevTimestepRef.current;
      if (stepDelta > 0) {
        await sim.advanceSteps(canvasRef.current, spec.config, stepDelta);
      }
      replayPrevTimestepRef.current = spec.timestep;
      // Force the render aspect when the exporter asks for one (e.g. 9:16 portrait), so the output is
      // exact and independent of the headless replay window's shape. 0 = follow the canvas.
      sim.aspectOverride = spec.aspect && spec.aspect > 0 ? spec.aspect : 0;
      // Audio band levels feed the render uniforms (visual modulation); restore them before the draw.
      sim.setAudioLevels(spec.audio.low, spec.audio.mid, spec.audio.high);
      // stepSimulation=false: we already advanced via advanceSteps; this is a pure state render.
      // The smoothed controls carry the exact played camera, so no separate camera set is needed.
      await sim.render(canvasRef.current, spec.controls, false, false, spec.config, false);
      // Raw rgba16float bytes (with row padding) — node decodes half->float. Avoids the ~1.3s/frame
      // in-browser decode loop + halves the base64/transfer vs returning decoded float32.
      const hdr = await sim.readFinalHDRRaw();
      if (!hdr) return null;
      return { width: hdr.width, height: hdr.height, bytesPerRow: hdr.bytesPerRow, halfB64: u8ToBase64(hdr.data) };
    };
    window.__lifesimReplayEnd = () => {
      replayActiveRef.current = false;
      replayPrevTimestepRef.current = 0;
      liveRendererRef.current.captureFinalHDR = false;
      // Clear the forced export aspect so the resumed live loop follows the canvas again.
      liveRendererRef.current.aspectOverride = 0;
    };
    return () => {
      delete window.__lifesimReadCanvasHDR;
      delete window.__lifesimReplayBegin;
      delete window.__lifesimReplayFrame;
      delete window.__lifesimReplayEnd;
    };
  }, []);

  useEffect(() => {
    const seedParityField = (
      config: LiveGpu3dConfig,
      particles: Array<{ x: number; y: number; z: number; velocity?: [number, number, number]; alpha?: number }>,
      visible: number
    ): Float32Array => {
      const width = config.width;
      const height = config.height;
      const depth = config.depth;
      const field = new Float32Array(width * height * depth * 4);
      const writeCell = (x: number, y: number, z: number, particle: { velocity?: [number, number, number]; alpha?: number }, weight: number) => {
        const cx = Math.max(0, Math.min(width - 1, x));
        const cy = Math.max(0, Math.min(height - 1, y));
        const cz = Math.max(0, Math.min(depth - 1, z));
        const base = ((cz * height + cy) * width + cx) * 4;
        const alpha = Math.max(0, particle.alpha ?? 0.045) / 0.045;
        const density = Math.max(0, weight * alpha);
        const velocity = particle.velocity ?? [0, 0, 0];
        field[base + 0] += velocity[0] * density;
        field[base + 1] += velocity[1] * density;
        field[base + 2] += velocity[2] * density;
        field[base + 3] = Math.max(field[base + 3], density);
      };
      for (let i = 0; i < visible; i += 1) {
        const particle = particles[i];
        if (!particle) continue;
        const gx = (particle.x + 1) * 0.5 * width - 0.5;
        const gy = (particle.y + 1) * 0.5 * height - 0.5;
        const gz = (particle.z + 1) * 0.5 * depth - 0.5;
        if (!Number.isFinite(gx + gy + gz)) continue;
        const bx = Math.round(gx);
        const by = Math.round(gy);
        const bz = Math.round(gz);
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const distance = Math.hypot(dx, dy, dz);
              writeCell(bx + dx, by + dy, bz + dz, particle, Math.max(0.08, 1 - distance * 0.32));
            }
          }
        }
      }
      return field;
    };

    window.__parityReady = false;
    window.__lifesimLoadParityScene = async (spec) => {
      for (let attempt = 0; renderBusyRef.current && attempt < 120; attempt += 1) {
        await new Promise<void>(resolve => window.setTimeout(resolve, 16));
      }
      if (renderBusyRef.current || replayActiveRef.current) throw new Error("Renderer unavailable for parity capture");
      renderBusyRef.current = true;
      try {
      playingRef.current = false;
      setPlaying(false);
      const sim = liveRendererRef.current;
      const count = liveConfigRef.current.particleCount;
      // Build the full particle buffer: synthetic in [0..N-1], invisible elsewhere.
      // Packed 8-float layout: pos.xyz, cohort, vel.xyz, hue (saturation/value/alpha are
      // shader constants now; invisibility relies on pushing spares off-domain).
      const stride = PARTICLE_STRIDE;
      const buf = new Float32Array(count * stride);
      const visible = Math.min(spec.particles.length, count);
      for (let i = 0; i < visible; i++) {
        const p = spec.particles[i];
        const base = i * stride;
        buf[base + 0] = p.x; buf[base + 1] = p.y; buf[base + 2] = p.z;
        buf[base + 3] = p.cohort ?? 0;       // pos_cohort.w
        const v = p.velocity ?? [0, 0, 0];
        buf[base + 4] = v[0]; buf[base + 5] = v[1]; buf[base + 6] = v[2];
        buf[base + 7] = p.hue ?? (p.rgb ? p.rgb[0] : 0);  // vel_id.w = hue
      }
      for (let i = visible; i < count; i++) {
        const base = i * stride;
        // Push way off-domain so the splat lands outside the view and is invisible.
        buf[base + 0] = 1e6; buf[base + 1] = 1e6; buf[base + 2] = 1e6;
        if (spec.inactiveUnused) buf[base + 3] = -1;
      }
      sim.clearField();
      if (spec.seedField ?? true) {
        sim.setFieldBufferData(seedParityField(liveConfigRef.current, spec.particles, visible));
      }
      sim.setParticleBufferData(buf);

      // Override camera (current + target) so smoothing doesn't drift.
      const c = spec.camera;
      cameraRef.current.yaw = c.yaw; cameraRef.current.targetYaw = c.yaw;
      cameraRef.current.pitch = c.pitch; cameraRef.current.targetPitch = c.pitch;
      cameraRef.current.distance = c.distance; cameraRef.current.targetDistance = c.distance;
      cameraRef.current.panX = c.panX; cameraRef.current.targetPanX = c.panX;
      cameraRef.current.panY = c.panY; cameraRef.current.targetPanY = c.panY;
      cameraRef.current.fov = c.fov; cameraRef.current.targetFov = c.fov;

      // Force deterministic render config: particles only, solid white, additive
      // by default. Spec.renderControls overrides any of these (color mode,
      // tint, size, velocity stretch, etc.) so the parity test can exercise
      // every particle-rendering knob.
      const overrides = spec.renderControls ?? {};
      const nextControls: RenderControls = {
        ...controlsRef.current,
        ...overrides,
        cameraYaw: c.yaw, cameraPitch: c.pitch, cameraDistance: c.distance,
        cameraPanX: c.panX, cameraPanY: c.panY, fov: c.fov,
        focusDistance: c.focusDistance, aperture: c.aperture,
        dofBlur: c.dofBlur, dofEnabled: c.dofEnabled ?? overrides.dofEnabled ?? controlsRef.current.dofEnabled,
        renderLayer: overrides.renderLayer ?? "particles",
        particleColorMode: overrides.particleColorMode ?? "solid",
        particleBlendMode: overrides.particleBlendMode ?? "additive",
        particleBrightness: overrides.particleBrightness ?? 1,
        particleOpacity: overrides.particleOpacity ?? 0.42,
        particleTint: overrides.particleTint ?? "#ffffff",
        particleSizePx: overrides.particleSizePx ?? controlsRef.current.particleSizePx,
        particleMinPx: overrides.particleMinPx ?? controlsRef.current.particleMinPx,
        particleMaxPx: overrides.particleMaxPx ?? controlsRef.current.particleMaxPx,
        particleVelocityStretch: overrides.particleVelocityStretch ?? false,
        particleStretch: overrides.particleStretch ?? controlsRef.current.particleStretch,
        particleStretchMin: overrides.particleStretchMin ?? controlsRef.current.particleStretchMin,
        particleStretchSpeed: overrides.particleStretchSpeed ?? controlsRef.current.particleStretchSpeed,
        // Force the brightness/exposure stack to known defaults so the WGSL
        // particle_gain() = exposure * (0.35 + sceneBrightness*0.65) * particleBrightness
        // is deterministic for parity tests.
        exposure: overrides.exposure ?? 1,
        sceneBrightness: overrides.sceneBrightness ?? 1
      };
      controlsRef.current = nextControls;
      setControls(nextControls);

      const canvas = canvasRef.current;
      if (!canvas) throw new Error("Parity canvas unavailable");
      sim.snapDiagnosticColorMode(nextControls.particleColorMode);
      // Pin accumulation state: never inherit temporal accumulation from earlier frames.
      sim.resetAccumulationHistoryForCapture();
      const diagnostics = await sim.render(canvas, nextControls, false, false, liveConfigRef.current, profileGpu);
      liveDiagnosticsRef.current = diagnostics;
      setLiveDiagnostics(diagnostics);

      // Read the persistent HDR scene texture immediately after the deterministic
      // render. This avoids the swap-chain texture lifetime issues that can make
      // post-present canvas readback come back blank.
      let hdr: { width: number; height: number; pixelsB64: string } | null = null;
      let hdrError = "";
      try {
        const raw = await liveRendererRef.current.readSceneHDR();
        if (raw) {
          const bytes = new Uint8Array(raw.pixels.buffer, raw.pixels.byteOffset, raw.pixels.byteLength);
          let s = "";
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            s += String.fromCharCode(...bytes.subarray(i, i + chunk));
          }
          hdr = { width: raw.width, height: raw.height, pixelsB64: btoa(s) };
        }
      } catch (err) {
        hdrError = err instanceof Error ? err.message : String(err);
        console.warn("readSceneHDR failed:", err);
      }

      window.__parityReady = true;
      return {
        canvasWidth: canvas?.width ?? 0,
        canvasHeight: canvas?.height ?? 0,
        particleCount: visible,
        hdr,
        hdrError
      } as any;
      } finally { renderBusyRef.current = false; }
    };
    return () => {
      delete window.__lifesimLoadParityScene;
      delete window.__parityReady;
    };
  }, []);

  const acquireWorldRenderer = useCallback(async () => {
    if (replayActiveRef.current) throw new Error("Stop replay before editing the world");
    for (let attempt = 0; renderBusyRef.current && attempt < 120; attempt += 1) {
      await new Promise<void>(resolve => window.setTimeout(resolve, 16));
    }
    if (renderBusyRef.current) throw new Error("World renderer is busy");
    renderBusyRef.current = true;
  }, []);

  const inspectPickedLifetime = useCallback(async (id: number) => {
    try {
      await acquireWorldRenderer();
      try {
        const record = await liveRendererRef.current.inspectLifetime(id);
        pickedEpochRef.current = record ? liveRendererRef.current.currentLifetimeEpoch : null;
        setPickedLifetime(record);
        setLifetimeMessage(record ? "" : "No current energized lifetime in this slot.");
      } finally { renderBusyRef.current = false; }
    } catch (error) { setLifetimeMessage(error instanceof Error ? error.message : String(error)); }
  }, [acquireWorldRenderer]);

  const inspectSelectedSensors = useCallback(async (id: number) => {
    const request = ++sensorRequestRef.current;
    try {
      await acquireWorldRenderer();
      try {
        const pin = pinRef.current;
        if (pin && !await liveRendererRef.current.inspectPinnedLifetime(pin.id,pin.serial,pin.epoch)) throw new Error("Pinned lifetime no longer exists");
        const reading = await liveRendererRef.current.inspectParticleSensors(id);
        if (sensorRequestRef.current === request) {
          setSensorReading(reading);
          setLifetimeMessage(reading ? "" : "No active particle in the selected slot.");
        }
      } finally { renderBusyRef.current = false; }
    } catch (error) { if (sensorRequestRef.current === request) setLifetimeMessage(error instanceof Error ? error.message : String(error)); }
  }, [acquireWorldRenderer]);

  const runLabComparison = useCallback(async (settings: EvolutionExperiment) => {
    await acquireWorldRenderer();
    const wasPlaying = playingRef.current;
    playingRef.current = false;
    setPlaying(false);
    try { return await runEvolutionComparison(settings, smoothedRenderControls(controlsRef.current, cameraRef.current)); }
    finally { playingRef.current = wasPlaying; setPlaying(wasPlaying); renderBusyRef.current = false; }
  }, [acquireWorldRenderer]);

  useEffect(() => {
    window.__lifesimEvolutionProbe = async settings => {
      await acquireWorldRenderer();
      const wasPlaying = playingRef.current;
      playingRef.current = false;
      setPlaying(false);
      try {
        const original = liveRendererRef.current;
        const controls = smoothedRenderControls(controlsRef.current, cameraRef.current);
        const before = await encodeWorldSnapshot({ state: await original.captureWorld(), controls }).arrayBuffer();
        const comparison = await runEvolutionComparison(settings, controls);
        const after = await encodeWorldSnapshot({ state: await original.captureWorld(), controls }).arrayBuffer();
        const a = new Uint8Array(before), b = new Uint8Array(after);
        return { comparison, liveWorldPreserved: original === liveRendererRef.current && a.length === b.length && a.every((value, i) => value === b[i]) };
      } finally { playingRef.current = wasPlaying; setPlaying(wasPlaying); renderBusyRef.current = false; }
    };
    return () => { delete window.__lifesimEvolutionProbe; };
  }, [acquireWorldRenderer]);

  useEffect(() => {
    window.__lifesimEvolutionSweepProbe = async request => {
      await acquireWorldRenderer();
      const wasPlaying = playingRef.current;
      playingRef.current = false;
      setPlaying(false);
      try {
        const original = liveRendererRef.current;
        const controls = smoothedRenderControls(controlsRef.current, cameraRef.current);
        const before = await encodeWorldSnapshot({ state: await original.captureWorld(), controls }).arrayBuffer();
        const sweep = await runEvolutionSweep(request, controls);
        const after = await encodeWorldSnapshot({ state: await original.captureWorld(), controls }).arrayBuffer();
        const a = new Uint8Array(before), b = new Uint8Array(after);
        return { ...sweep, liveWorldPreserved: original === liveRendererRef.current && a.length === b.length && a.every((value, i) => value === b[i]) };
      } finally { playingRef.current = wasPlaying; setPlaying(wasPlaying); renderBusyRef.current = false; }
    };
    return () => { delete window.__lifesimEvolutionSweepProbe; };
  }, [acquireWorldRenderer]);

  const inspectMetabolism = useCallback(async () => {
    await acquireWorldRenderer();
    try { return await liveRendererRef.current.captureMetabolismStats(); }
    finally { renderBusyRef.current = false; }
  }, [acquireWorldRenderer]);

  const inspectFoodSlice = useCallback(async (axis: FoodSliceAxis, fraction: number) => {
    await acquireWorldRenderer();
    try { return await liveRendererRef.current.captureFoodSlice(axis, fraction); }
    finally { renderBusyRef.current = false; }
  }, [acquireWorldRenderer]);

  const captureWorldCheckpoint = useCallback(async () => {
    await acquireWorldRenderer();
    try {
      const state = await liveRendererRef.current.captureWorld();
      const controls = smoothedRenderControls(controlsRef.current, cameraRef.current);
      return { blob: encodeWorldSnapshot({ state, controls }), tick: state.timestep };
    } finally {
      renderBusyRef.current = false;
    }
  }, [acquireWorldRenderer]);

  const captureWorldForceEdit = useCallback(async (previous: WorldForce[], next: WorldForce[]) => {
    try {
      await acquireWorldRenderer();
      try {
        const state = await liveRendererRef.current.captureWorld();
        const controls = smoothedRenderControls(controlsRef.current, cameraRef.current);
        const { before, after } = worldForceEditCheckpoints(state, controls, previous, next);
        worldSnapshotRef.current?.addCheckpointPair(before, after);
      } finally {
        renderBusyRef.current = false;
      }
    } catch {
      // Best-effort: a failed automatic checkpoint must never block the edit.
    }
  }, [acquireWorldRenderer]);

  const saveWorld = useCallback(async () => {
    const { blob, tick } = await captureWorldCheckpoint();
    await savePerformanceFile(`world-${tick}.lifesim-world`, blob);
  }, [captureWorldCheckpoint]);

  const exportWorldCheckpoint = useCallback(async (blob: Blob, tick: number) => {
    await savePerformanceFile(`world-${tick}.lifesim-world`, blob);
  }, []);

  const exportWorldGraph = useCallback(async (blob: Blob) => {
    await savePerformanceFile("world-checkpoints.lifesim-branches", blob);
  }, []);

  const restoreWorldUnderLock = useCallback(async (snapshot: WorldSnapshot) => {
    const config = sanitizeLiveConfig(snapshot.state.config);
    if (config.particleCount !== snapshot.state.config.particleCount || config.width !== snapshot.state.config.width ||
        config.height !== snapshot.state.config.height || config.depth !== snapshot.state.config.depth) {
      throw new Error("Snapshot dimensions are not supported by this build");
    }
    const controls = sanitizeRenderControls(snapshot.controls);
    const canvas = canvasRef.current;
    if (!canvas) throw new Error("World canvas unavailable");
      playingRef.current = false;
      setPlaying(false);
      pendingLiveResetRef.current = false;
      await liveRendererRef.current.restoreWorld(canvas, { ...snapshot.state, config });
      liveConfigRef.current = config;
      controlsRef.current = controls;
      setLiveConfig(config);
      setControls(controls);
      cameraRef.current = { yaw: controls.cameraYaw, pitch: controls.cameraPitch, distance: controls.cameraDistance,
        panX: controls.cameraPanX, panY: controls.cameraPanY, fov: controls.fov,
        targetYaw: controls.cameraYaw, targetPitch: controls.cameraPitch, targetDistance: controls.cameraDistance,
        targetPanX: controls.cameraPanX, targetPanY: controls.cameraPanY, targetFov: controls.fov };
      timelineEnabledRef.current = false;
      setTimelineEnabled(false);
      timelineDispatch({ type: "play", playing: false });
      timelineDispatch({ type: "scrub", frame: snapshot.state.timestep });
      frameRef.current = snapshot.state.timestep;
      setFrame(snapshot.state.timestep);
      setCameraOrbit(false);
      cameraOrbitRef.current = false;
      setDemoMode(false);
      demoModeRef.current = false;
      trackerRef.current = new SwimmerTracker({ ...DEFAULT_TRACKER_PARAMS, cohesion: trackingRef.current.cohesion });
      setTrackState({ active: false, members: 0 });
      selectInspectionCohort(null);
      const diagnostics = await liveRendererRef.current.render(canvas, inspectionRenderControls(controls, inspectionModeRef.current), overlayRef.current, false, config, profileGpu);
      liveDiagnosticsRef.current = diagnostics;
      setLiveDiagnostics(diagnostics);
  }, [profileGpu, selectInspectionCohort, timelineDispatch]);

  const loadWorld = useCallback(async (file: Blob) => {
    const snapshot = await decodeWorldSnapshot(file);
    await acquireWorldRenderer();
    try { await restoreWorldUnderLock(snapshot); }
    finally { renderBusyRef.current = false; }
  }, [acquireWorldRenderer, restoreWorldUnderLock]);

  const inspectParticleRegion = useCallback(async (selection: RegionSelection) => {
    await acquireWorldRenderer();
    try {
      const state = await liveRendererRef.current.captureWorld();
      return { count: regionParticleIndices(state,selection).length, tick: state.timestep };
    } finally { renderBusyRef.current = false; }
  }, [acquireWorldRenderer]);

  const applyParticleRegionEdit = useCallback(async (selection: RegionSelection, edit: RegionEdit, history: WorldCheckpointHistory) => {
    await acquireWorldRenderer();
    try {
      if (pendingLiveResetRef.current) throw new Error("Complete the pending world reset before editing.");
      playingRef.current = false;
      setPlaying(false);
      const state = await liveRendererRef.current.captureWorld();
      const controls = smoothedRenderControls(controlsRef.current,cameraRef.current);
      const before = { blob: encodeWorldSnapshot({ state,controls }), tick: state.timestep };
      const count = editParticleRegion(state,selection,edit);
      const after = { blob: encodeWorldSnapshot({ state,controls }), tick: state.timestep };
      history.requireCapacity([before,after]);
      try { await restoreWorldUnderLock({ state,controls }); }
      catch (error) {
        await restoreWorldUnderLock(await decodeWorldSnapshot(before.blob));
        throw error;
      }
      return { count, checkpoint: history.addPair(before,after).id };
    } finally { renderBusyRef.current = false; }
  }, [acquireWorldRenderer, restoreWorldUnderLock]);

  const requestLiveReset = useCallback(() => {
    clearPickedParticle();
    pendingLiveResetRef.current = true;
    liveDiagnosticsRef.current = null;
    setLiveDiagnostics(null);
    frameRef.current = 0;
    setFrame(0);
  }, [clearPickedParticle]);

  // Record / stop a live performance for offline HDR export. Start snapshots nothing itself — the
  // render loop appends one frame per rendered frame while recording is active (see automationRecorder
  // record call in the loop). Stop serializes the buffer and downloads it for tools/hdr-export.
  // The audio stream to record: prefer the live browser-audio stream (perfect sync, no extra
  // permission), fall back to a held own-capture stream, else acquire one. getUserMedia needs a user
  // gesture only on first acquisition; once cached, MIDI/hotkey starts reuse it gesture-free.
  const ensureCaptureStream = useCallback(async (): Promise<MediaStream | null> => {
    const live = (s: MediaStream | null | undefined) =>
      s && s.getAudioTracks().some((t) => t.readyState === "live") ? s : null;
    const mic = live(browserAudioControllerRef.current?.getStream());
    if (mic) return mic;
    const own = live(ownCaptureStreamRef.current);
    if (own) return own;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      ownCaptureStreamRef.current = stream;
      return stream;
    } catch {
      return null;
    }
  }, []);

  // One toggle for the whole take: starts/stops the visual performance recorder AND the live audio
  // recorder together, then downloads the recording JSON + the audio so tools/hdr-export can mux them.
  // Driven by the button, the 'R' hotkey, and a MIDI-mapped pad (see recordMidiMappingRef below).
  const togglePerformanceRecording = useCallback(async () => {
    const recorder = automationRecorderRef.current;
    const audioRecorder = performanceAudioRecorderRef.current;
    if (recorder.isRecording()) {
      const now = performance.now();
      const recording = recorder.stop();
      const audio = await audioRecorder.stop(now);
      const frameCount = recording?.frames.length ?? 0;
      const savedJson = recording ? await savePerformanceRecording(recording) : null;
      const savedAudio = audio ? await savePerformanceAudio(audio, frameCount) : null;
      if (savedJson || savedAudio) {
        console.info("[3d-life-sim] performance downloaded:", savedJson, savedAudio);
      }
    } else {
      const canvas = canvasRef.current;
      const stream = await ensureCaptureStream();
      const now = performance.now();
      recorder.start({ version: 1, width: canvas?.width ?? 0, height: canvas?.height ?? 0 }, now);
      if (stream) audioRecorder.start(stream, now);
    }
  }, [ensureCaptureStream]);

  // Keep a live pointer to the latest callback so the R hotkey always hits the current closure.
  useEffect(() => {
    togglePerformanceRecordingRef.current = () => { void togglePerformanceRecording(); };
  }, [togglePerformanceRecording]);

  const updateLiveConfig = useCallback((patch: Partial<LiveGpu3dConfig>, resetSimulation = false) => {
    setLiveConfig((value) => {
      const next = normalizeTrailKernel({ ...value, ...patch });
      liveConfigRef.current = next;
      return next;
    });
    if (resetSimulation) {
      requestLiveReset();
    }
  }, [requestLiveReset]);

  const updateWorldForces = useCallback((next: WorldForce[]) => {
    const sanitized = sanitizeWorldForces(next);
    const previous = liveConfigRef.current.worldForces ?? [];
    if (sanitized.length !== previous.length) void captureWorldForceEdit(previous, sanitized);
    updateLiveConfig({ worldForces: sanitized });
  }, [captureWorldForceEdit, updateLiveConfig]);

  const updateParticleBudget = useCallback((particleCount: number) => {
    const count = clampParticleCount(particleCount);
    const volumeSize = recommendedVolumeSize(count, liveConfigRef.current.width);
    updateLiveConfig({
      particleCount: count,
      width: volumeSize,
      height: volumeSize,
      depth: volumeSize
    }, true);
  }, [updateLiveConfig]);

  const applySettingsPreset = useCallback((settings: SavedSettingsPreset, tuneForMobile = mobileClient) => {
    const sanitizedConfig = sanitizeLiveConfig(settings.liveConfig);
    const nextConfig = tuneForMobile
      ? { ...sanitizedConfig, particleCount: mobileParticleCount(sanitizedConfig.particleCount) }
      : sanitizedConfig;
    const sanitizedControls = normalizeRenderControlsForDisplayMode("live", sanitizeRenderControls(settings.controls));
    // Mobile render tuning: no glow, lighter support mask.
    const nextControls = tuneForMobile
      ? { ...sanitizedControls, particleGlowCore: 0, particleSupportMask: 0.2 }
      : sanitizedControls;
    const uiSource = isRecord(settings.ui) ? settings.ui : settings;
    const nextUi = sanitizeSavedUiState(uiSource, fallbackPlayingForSavedUi(uiSource));
    const nextAudio = sanitizeSavedAudioState(settings.audio);
    setSelectedSettingsId(settings.id);
    if (settings.fileBacked && curatedPresetIds.some((id) => id === settings.id)) {
      setSelectedBuiltInPresetId(settings.id);
    }
    setSelectedPresetId(settings.presetId);
    setPlaying(nextUi.playing);
    playingRef.current = nextUi.playing;
    setOverlay(nextUi.overlay);
    overlayRef.current = nextUi.overlay;
    setCameraOrbit(nextUi.cameraOrbit.enabled);
    setCameraOrbitSpeed(nextUi.cameraOrbit.speed);
    cameraOrbitRef.current = nextUi.cameraOrbit.enabled;
    cameraOrbitSpeedRef.current = nextUi.cameraOrbit.speed;
    setViewLocked(false);
    viewLockedRef.current = false;
    setDemoMode(nextUi.demoMode);
    demoModeRef.current = nextUi.demoMode;
    setFrameCap(nextUi.frameCap);
    frameCapRef.current = nextUi.frameCap;
    setTrackingControls(nextUi.trackingControls);
    trackingRef.current = nextUi.trackingControls;
    trackerRef.current.setCohesion(nextUi.trackingControls.cohesion);
    setTimelineEnabled(nextUi.timeline.enabled);
    timelineEnabledRef.current = nextUi.timeline.enabled;
    timelineRef.current = { ...nextUi.timeline.state, playing: nextUi.playing };
    timelineDispatch({ type: "set-loop", loopIn: nextUi.timeline.state.loopIn, loopOut: nextUi.timeline.state.loopOut });
    timelineDispatch({ type: "set-speed", speed: nextUi.timeline.state.playbackSpeed });
    timelineDispatch({ type: "scrub", frame: nextUi.timeline.state.currentFrame });
    timelineDispatch({ type: "play", playing: nextUi.playing });
    controlsRef.current = nextControls;
    liveConfigRef.current = nextConfig;
    audioPanelRef.current = nextAudio.panel;
    sliderModulationsRef.current = nextAudio.sliders;
    setControls(nextControls);
    setLiveConfig(nextConfig);
    setAudioPanel(nextAudio.panel);
    setSliderModulations(nextAudio.sliders);
    audioModulationRuntimeRef.current = createAudioModulationRuntime();
    cameraRef.current = {
      yaw: nextControls.cameraYaw,
      pitch: nextControls.cameraPitch,
      distance: nextControls.cameraDistance,
      panX: nextControls.cameraPanX,
      panY: nextControls.cameraPanY,
      fov: nextControls.fov,
      targetYaw: nextControls.cameraYaw,
      targetPitch: nextControls.cameraPitch,
      targetDistance: nextControls.cameraDistance,
      targetPanX: nextControls.cameraPanX,
      targetPanY: nextControls.cameraPanY,
      targetFov: nextControls.fov
    };
    requestLiveReset();
  }, [mobileClient, requestLiveReset, timelineDispatch]);

  // Expose for preset-sweep automation.
  useEffect(() => {
    window.__lifesimApplyPreset = (preset: SavedSettingsPreset) => {
      applySettingsPreset(preset);
    };
    return () => { delete window.__lifesimApplyPreset; };
  }, [applySettingsPreset]);

  const choosePreset = (id: string) => {
    const preset = customPresets.find((item) => item.id === id) ?? curatedSettings.find((item) => item.id === id);
    if (preset) applySettingsPreset(preset, mobileClient && Boolean(preset.fileBacked));
    setPresetMessage("");
  };

  const addPreset = () => {
    if (!newPresetName.trim()) return;
    const name = sanitizePresetName(newPresetName, "Preset");
    if ([...curatedSettings, ...customPresets].some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      setPresetMessage("A preset already has that name.");
      return;
    }
    const preset = buildSavedSettingsPreset(name, selectedPresetId, displayMode, controls, liveConfig, currentSavedUi, currentSavedAudio);
    try {
      window.localStorage.setItem(customPresetPrefix + preset.id, JSON.stringify(preset));
      setCustomPresets(loadCustomPresets());
      setSelectedSettingsId(preset.id);
      setNewPresetName("");
      setPresetMessage(`Saved ${name} in this browser.`);
    } catch {
      setPresetMessage("Browser storage is unavailable, so this preset could not be saved.");
    }
  };

  const selectedCustomPreset = customPresets.find((item) => item.id === selectedSettingsId);

  const updatePreset = () => {
    if (!selectedCustomPreset) return;
    const preset = buildSavedSettingsPreset(
      selectedCustomPreset.name,
      selectedPresetId,
      displayMode,
      controls,
      liveConfig,
      currentSavedUi,
      currentSavedAudio,
      selectedCustomPreset
    );
    try {
      window.localStorage.setItem(customPresetPrefix + preset.id, JSON.stringify(preset));
      setCustomPresets(loadCustomPresets());
      setPresetMessage(`Updated ${preset.name} in this browser.`);
    } catch {
      setPresetMessage("Browser storage is unavailable, so this preset could not be saved.");
    }
  };

  const deletePreset = () => {
    if (!selectedCustomPreset) return;
    if (!window.confirm(`Delete preset "${selectedCustomPreset.name}"?`)) return;
    try {
      window.localStorage.removeItem(customPresetPrefix + selectedCustomPreset.id);
      setCustomPresets(loadCustomPresets());
      setSelectedSettingsId("");
      setPresetMessage(`Deleted ${selectedCustomPreset.name}.`);
    } catch {
      setPresetMessage("Browser storage is unavailable.");
    }
  };

  // On first load, restore the last automatic save so settings survive a browser restart.
  // A fresh HMR snapshot wins; explicit `?settings=`/`?preset=` links and automation/embed
  // launches skip the restore. Without either, the curated Default preset boots the app.
  const appliedDefaultPresetRef = useRef(false);
  useEffect(() => {
    if (appliedDefaultPresetRef.current) return;
    const applyLaunchOverrides = () => {
      const params = new URLSearchParams(window.location.search);
      // Re-apply every explicit launch override on top of the restored/applied preset. This keeps
      // share links and embed tuning exact even when an automatic save or preset was restored first.
      const next = createInitialLiveState({ presetId: "", config: liveConfigRef.current, controls: controlsRef.current });
      liveConfigRef.current = next.config;
      controlsRef.current = next.controls;
      setLiveConfig(next.config);
      setControls(next.controls);
      if (params.get("playing") === "0") {
        setPlaying(false);
        playingRef.current = false;
      }
    };
    if (pendingHmrRecovery && pendingRestore === pendingHmrRecovery) {
      appliedDefaultPresetRef.current = true;
      applySettingsPreset(pendingHmrRecovery.settings, false);
      setInstantDemo(pendingHmrRecovery.instantDemo);
      instantDemoRef.current = pendingHmrRecovery.instantDemo;
      setViewLocked(pendingHmrRecovery.viewLocked);
      viewLockedRef.current = pendingHmrRecovery.viewLocked;
      setPanelOpen(pendingHmrRecovery.panelOpen);
      panelOpenRef.current = pendingHmrRecovery.panelOpen;
      setSelectedSettingsId(pendingHmrRecovery.selectedSettingsId);
      setSelectedBuiltInPresetId(pendingHmrRecovery.selectedBuiltInPresetId);
      try {
        window.sessionStorage.removeItem(hmrRecoveryStorageKey);
      } catch {
        // Storage can be disabled by the browser; settings were still initialized from the snapshot.
      }
      return;
    }
    try {
      window.sessionStorage.removeItem(hmrRecoveryStorageKey);
    } catch {
      // Ignore disabled storage and continue with the last automatic save.
    }
    if (pendingAutoSave && pendingRestore === pendingAutoSave) {
      appliedDefaultPresetRef.current = true;
      applySettingsPreset(pendingAutoSave.settings, false);
      setInstantDemo(pendingAutoSave.instantDemo);
      instantDemoRef.current = pendingAutoSave.instantDemo;
      setPanelOpen(pendingAutoSave.panelOpen);
      panelOpenRef.current = pendingAutoSave.panelOpen;
      setSelectedSettingsId(pendingAutoSave.selectedSettingsId);
      setSelectedBuiltInPresetId(pendingAutoSave.selectedBuiltInPresetId);
      applyLaunchOverrides();
      return;
    }
    const targetId = chooseBootSettingsId(window.location.search, savedSettings);
    if (targetId === null) {
      const params = new URLSearchParams(window.location.search);
      if (params.has("profileGpu") || params.has("skipAppCompute") || params.has("settings")) appliedDefaultPresetRef.current = true;
      return;
    }
    const def = savedSettings.find((item) => item.id === targetId);
    if (def) {
      appliedDefaultPresetRef.current = true;
      applySettingsPreset(def);
      applyLaunchOverrides();
    }
  }, [pendingHmrRecovery, pendingAutoSave, pendingRestore, savedSettings, applySettingsPreset]);

  const setCameraTarget = useCallback((patch: Partial<Pick<OrbitCamera, "yaw" | "pitch" | "distance" | "panX" | "panY">>, immediate = false) => {
    const camera = cameraRef.current;
    const nextYaw = normalizeAngle(patch.yaw ?? camera.targetYaw);
    const nextPitch = clamp(patch.pitch ?? camera.targetPitch, minCameraPitch, maxCameraPitch);
    const nextDistance = clampCameraDistance(patch.distance ?? camera.targetDistance);
    const nextPanX = clamp(patch.panX ?? camera.targetPanX, minCameraPan, maxCameraPan);
    const nextPanY = clamp(patch.panY ?? camera.targetPanY, minCameraPan, maxCameraPan);
    camera.targetYaw = nextYaw;
    camera.targetPitch = nextPitch;
    camera.targetDistance = nextDistance;
    camera.targetPanX = nextPanX;
    camera.targetPanY = nextPanY;
    if (immediate) {
      camera.yaw = nextYaw;
      camera.pitch = nextPitch;
      camera.distance = nextDistance;
      camera.panX = nextPanX;
      camera.panY = nextPanY;
    }
    setControls((value) => ({
      ...value,
      cameraYaw: nextYaw,
      cameraPitch: nextPitch,
      cameraDistance: nextDistance,
      cameraPanX: nextPanX,
      cameraPanY: nextPanY
    }));
  }, []);

  const clearPointerInteraction = useCallback(() => {
    window.clearTimeout(pointerReleaseTimerRef.current);
    pointerBrushRef.current = { active: false, pointerId: null, depth: 0, center: null };
    liveRendererRef.current.setPointerInteraction(null);
  }, []);

  // Ray-pick the world point under the cursor, then stream the brush to the GPU. A press does one
  // existing captureParticles + pickParticle pass; drag moves re-intersect the ray with the same
  // camera-depth plane, so there is no per-frame CPU loop over the particle buffer.
  const applyPointerAtClient = useCallback(async (clientX: number, clientY: number, pointerId: number, press: boolean) => {
    const tool = pointerToolRef.current;
    const brush = pointerBrushRef.current;
    if (tool === "orbit" || !brush.active || brush.pointerId !== pointerId) return;
    if (!press && !brush.center) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const aspect = width / height;
    const ndc: [number, number] = [
      ((clientX - rect.left) / width) * 2 - 1,
      -(((clientY - rect.top) / height) * 2 - 1)
    ];
    const camera = cameraRef.current;
    const cameraMath: CameraMath3d = { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance, aspect, fov: camera.fov, panX: camera.panX, panY: camera.panY };
    let center: [number, number, number] | null = null;
    if (press) {
      const ray: Ray = rayForNdc(ndc, cameraMath);
      const particles = await liveRendererRef.current.captureParticles(TRACKING_PARTICLE_READBACK_LIMIT);
      const active = pointerBrushRef.current;
      if (!active.active || active.pointerId !== pointerId || pointerToolRef.current !== tool) return;
      if (particles) {
        const count = particles.length / PARTICLE_STRIDE;
        const seed = pickParticle(ray, particles, count, PICK_CONE_RADIUS);
        if (seed >= 0) {
          const index = seed * PARTICLE_STRIDE;
          center = [particles[index], particles[index + 1], particles[index + 2]];
          active.depth = worldToCamera(center, cameraMath)[2];
        }
      }
      if (!center) {
        center = rayPointAtCameraDepth(ndc, cameraMath, 0);
        active.depth = 0;
      }
    } else {
      center = rayPointAtCameraDepth(ndc, cameraMath, brush.depth);
    }
    if (!pointerBrushRef.current.active || pointerBrushRef.current.pointerId !== pointerId) return;
    pointerBrushRef.current.center = center;
    lastBrushPoint.current = center;
    liveRendererRef.current.setPointerInteraction({
      tool,
      center,
      strength: pointerStrengthRef.current,
      radius: pointerRadiusRef.current
    });
  }, []);

  const beginTumble = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (viewLockedRef.current) return;
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    const wantsBrush = event.button === 0 && pointerToolRef.current !== "orbit";
    if (event.pointerType === "touch") {
      touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      event.currentTarget.setPointerCapture(event.pointerId);
      if (touchPointsRef.current.size === 2) {
        // Second finger down: switch from orbit/brush to pinch (zoom + two-finger pan).
        clearPointerInteraction();
        const [a, b] = [...touchPointsRef.current.values()];
        pinchRef.current = {
          span: Math.max(12, Math.hypot(b.x - a.x, b.y - a.y)),
          distance: cameraRef.current.targetDistance,
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2
        };
        dragRef.current = { active: false, mode: null, pointerId: null, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY };
        setDragMode(null);
        return;
      }
      if (touchPointsRef.current.size > 2) return;
    }
    const mode: ViewportDragMode = event.button === 1 ? "pan" : wantsBrush ? "interact" : "orbit";
    const camera = cameraRef.current;
    setCameraTarget({
      yaw: camera.yaw,
      pitch: camera.pitch,
      distance: camera.distance,
      panX: camera.panX,
      panY: camera.panY
    });
    dragRef.current = { active: true, mode, pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragMode(mode);
    if (wantsBrush) {
      window.clearTimeout(pointerReleaseTimerRef.current);
      pointerBrushRef.current = { active: true, pointerId: event.pointerId, depth: 0, center: null };
      void applyPointerAtClient(event.clientX, event.clientY, event.pointerId, true);
    }
  }, [applyPointerAtClient, clearPointerInteraction, setCameraTarget]);

  const tumble = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (viewLockedRef.current) return;
    if (event.pointerType === "touch" && touchPointsRef.current.has(event.pointerId)) {
      touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const pinch = pinchRef.current;
      if (pinch && touchPointsRef.current.size >= 2) {
        event.preventDefault();
        if (pointerBrushRef.current.active) clearPointerInteraction();
        const [a, b] = [...touchPointsRef.current.values()];
        const span = Math.max(12, Math.hypot(b.x - a.x, b.y - a.y));
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const camera = cameraRef.current;
        const canvas = event.currentTarget;
        const width = Math.max(1, canvas.clientWidth);
        const height = Math.max(1, canvas.clientHeight);
        const aspect = width / height;
        const scale = camera.targetDistance / cameraPanFocal;
        setCameraTarget({
          distance: pinch.distance * (pinch.span / span),
          panX: camera.targetPanX + ((cx - pinch.x) * 2 / width) * aspect * scale,
          panY: camera.targetPanY - ((cy - pinch.y) * 2 / height) * scale
        });
        pinchRef.current = { ...pinch, x: cx, y: cy };
        return;
      }
    }
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    dragRef.current = { ...drag, x: event.clientX, y: event.clientY };
    const camera = cameraRef.current;
    if (drag.mode === "interact") {
      void applyPointerAtClient(event.clientX, event.clientY, event.pointerId, false);
    } else if (drag.mode === "pan") {
      const canvas = event.currentTarget;
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      const aspect = width / height;
      const scale = camera.targetDistance / cameraPanFocal;
      setCameraTarget({
        panX: camera.targetPanX + (dx * 2 / width) * aspect * scale,
        panY: camera.targetPanY - (dy * 2 / height) * scale
      });
    } else {
      setCameraTarget({
        yaw: camera.targetYaw + dx * 0.0048,
        pitch: camera.targetPitch - dy * 0.0042
      });
    }
  }, [applyPointerAtClient, clearPointerInteraction, setCameraTarget]);

  const pickAtClient = useCallback(async (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const ndc: [number, number] = [((clientX - rect.left) / width) * 2 - 1, -(((clientY - rect.top) / height) * 2 - 1)];
    const camera = cameraRef.current;
    const ray: Ray = rayForNdc(ndc, { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance, aspect: width / height, fov: camera.fov, panX: camera.panX, panY: camera.panY });
    if (inspectionModeRef.current) {
      try {
        await acquireWorldRenderer();
        try {
          const visibleCohort = inspectionIsolationRef.current === "hide" ? inspectionCohortRef.current : null;
          const selected = await liveRendererRef.current.pickParticle(ray, PICK_CONE_RADIUS, visibleCohort, isolatedParticleRef.current);
          if (selected && inspectionModeRef.current) {
            selectInspectionCohort(selected.cohort);
            setPickedParticle(selected);
            const record = await liveRendererRef.current.inspectLifetime(selected.id);
            pickedEpochRef.current = record ? liveRendererRef.current.currentLifetimeEpoch : null;
            setPickedLifetime(record);
          }
        } finally {
          renderBusyRef.current = false;
        }
      } catch (error) {
        console.error("Particle picking failed", error);
      }
      if (!trackingRef.current.follow && !trackingRef.current.look) return;
    }
    const particles = await liveRendererRef.current.captureParticles(TRACKING_PARTICLE_READBACK_LIMIT);
    if (!particles) return;
    const count = particles.length / PARTICLE_STRIDE;
    trackerRef.current.setEps(epsForParticleCount(count));
    const seed = pickParticle(ray, particles, count, PICK_CONE_RADIUS);
    if (seed < 0) {
      setTrackState({ active: false, members: 0, miss: "no particle under cursor" });
      return;
    }
    const locked = trackerRef.current.lockFromSeed(particles, count, seed);
    const s = trackerRef.current.state;
    setTrackState({ active: locked && s.active, members: s.members, miss: locked ? undefined : "too sparse here — try a denser blob" });
  }, [acquireWorldRenderer, selectInspectionCohort]);

  const endTumble = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "touch" && touchPointsRef.current.delete(event.pointerId)) {
      if (touchPointsRef.current.size >= 2 && pinchRef.current) {
        // A third finger lifted while two remain: re-baseline the pinch.
        const [a, b] = [...touchPointsRef.current.values()];
        pinchRef.current = {
          span: Math.max(12, Math.hypot(b.x - a.x, b.y - a.y)),
          distance: cameraRef.current.targetDistance,
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2
        };
      } else if (touchPointsRef.current.size < 2) pinchRef.current = null;
      if (touchPointsRef.current.size === 1 && !dragRef.current.active && !viewLockedRef.current) {
        // Pinch ended with one finger still down: rebase it into orbit (or the active tool) so the
        // view keeps steering without a jump.
        const [[id, point]] = [...touchPointsRef.current.entries()];
        const wantsBrush = pointerToolRef.current !== "orbit";
        const mode: ViewportDragMode = wantsBrush ? "interact" : "orbit";
        dragRef.current = { active: true, mode, pointerId: id, x: point.x, y: point.y, startX: point.x, startY: point.y };
        setDragMode(mode);
        if (wantsBrush) {
          window.clearTimeout(pointerReleaseTimerRef.current);
          pointerBrushRef.current = { active: true, pointerId: id, depth: 0, center: null };
          void applyPointerAtClient(point.x, point.y, id, true);
        }
        return;
      }
    }
    const drag = dragRef.current;
    if (drag.pointerId !== null && drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (moved < 4 && drag.mode === "orbit" && (inspectionModeRef.current || trackingRef.current.follow || trackingRef.current.look)) {
      void pickAtClient(event.clientX, event.clientY);
    }
    if (drag.mode === "interact") {
      // Keep the force alive briefly so a single quick click still nudges the cloud, then clear it.
      const hadCenter = pointerBrushRef.current.center !== null;
      pointerBrushRef.current.active = false;
      pointerBrushRef.current.pointerId = null;
      window.clearTimeout(pointerReleaseTimerRef.current);
      if (hadCenter) {
        pointerReleaseTimerRef.current = window.setTimeout(() => {
          if (!pointerBrushRef.current.active) liveRendererRef.current.setPointerInteraction(null);
        }, POINTER_RELEASE_TAIL_MS);
      } else {
        liveRendererRef.current.setPointerInteraction(null);
      }
    }
    dragRef.current = { active: false, mode: null, pointerId: null, x: event.clientX, y: event.clientY, startX: drag.startX, startY: drag.startY };
    setDragMode(null);
  }, [applyPointerAtClient, pickAtClient]);

  const applyZoom = useCallback((deltaY: number, deltaMode: number) => {
    if (viewLockedRef.current) return;
    const unit = deltaMode === 1 ? 18 : deltaMode === 2 ? 240 : 1;
    const delta = clamp(deltaY * unit, -420, 420);
    const camera = cameraRef.current;
    const zoomBase = camera.targetDistance <= minCameraDistance && delta > 0
      ? cameraDistanceSliderRange.step
      : camera.targetDistance;
    setCameraTarget({ distance: zoomBase * Math.exp(delta * 0.00145) });
  }, [setCameraTarget]);

  const toggleViewportFullscreen = useCallback(() => {
    if (getFullscreenElement()) {
      const exitFullscreen = getExitFullscreen();
      if (!exitFullscreen) {
        console.warn("Fullscreen API is not available in this browser.");
        return;
      }
      Promise.resolve(exitFullscreen()).catch((error: unknown) => console.warn("Could not exit fullscreen", error));
      return;
    }
    const requestFullscreen = getRequestFullscreen(appShellRef.current ?? canvasRef.current);
    if (!requestFullscreen) {
      console.warn("Fullscreen API is not available in this browser.");
      return;
    }
    Promise.resolve(requestFullscreen()).catch((error: unknown) => console.warn("Could not enter fullscreen", error));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isTextEntryTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === "f") {
        event.preventDefault();
        toggleViewportFullscreen();
      } else if (key === "m") {
        event.preventDefault();
        setPanelOpen((value) => !value);
      } else if (key === "r") {
        event.preventDefault();
        togglePerformanceRecordingRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [toggleViewportFullscreen]);

  // Hide the cursor after 2.5s of no movement while fullscreen; any mouse move (or leaving
  // fullscreen) reveals it again, so the control panel stays usable.
  useEffect(() => {
    let timer = 0;
    const armOrShow = () => {
      setCursorIdle(false);
      window.clearTimeout(timer);
      if (getFullscreenElement()) timer = window.setTimeout(() => setCursorIdle(true), 2500);
    };
    const onFsChange = () => {
      window.clearTimeout(timer);
      if (getFullscreenElement()) timer = window.setTimeout(() => setCursorIdle(true), 2500);
      else setCursorIdle(false);
    };
    window.addEventListener("mousemove", armOrShow);
    window.addEventListener("pointerdown", armOrShow);
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousemove", armOrShow);
      window.removeEventListener("pointerdown", armOrShow);
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stopViewportWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      applyZoom(event.deltaY, event.deltaMode);
    };
    canvas.addEventListener("wheel", stopViewportWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", stopViewportWheel);
    };
  }, [applyZoom]);

  const vertexCount = liveVertexCount(liveDiagnostics, liveConfig);
  return (
    <SliderModulationContext.Provider value={sliderModulationContext}>
      <RandomizePrefsContext.Provider value={randomizePrefs}>
      <main ref={appShellRef} className={`app-shell${panelOpen ? "" : " panel-collapsed"}${mobileClient ? " is-mobile" : ""}${cursorIdle ? " cursor-idle" : ""}`}>
      <section className="viewport-band" data-testid="viewport-band">
        <canvas
          ref={canvasRef}
          className={`simulation-canvas${dragMode === "orbit" ? " is-tumbling" : dragMode === "pan" ? " is-panning" : ""}${pointerTool !== "orbit" ? " is-pointer-tool" : ""}${dragMode === "interact" ? " is-brushing" : ""}`}
          data-testid="simulation-canvas"
          onPointerDown={beginTumble}
          onPointerMove={tumble}
          onPointerUp={endTumble}
          onPointerCancel={endTumble}
          onLostPointerCapture={endTumble}
          onAuxClick={(event) => event.preventDefault()}
        />
        {inspectionMode && sensorReading && <ParticleSensorOverlay canvas={canvasRef} camera={cameraRef} reading={sensorReading} />}
        {worldEditor && showWorldObjects && <WorldObjectOverlay canvas={canvasRef} camera={cameraRef} forces={liveConfig.worldForces ?? []} selected={liveConfig.worldForces?.some(item => item.id === selectedWorldForce) ? selectedWorldForce : liveConfig.worldForces?.[0]?.id ?? ""} select={setSelectedWorldForce} update={updateWorldForces} />}
        {pointerTool !== "orbit" ? (
          <div className="pointer-tool-hint" data-testid="pointer-tool-hint" role="status">
            <strong>{pointerToolLabel(pointerTool)}</strong>
            <span>{" "}· drag in the view to {pointerToolVerb[pointerTool]}</span>
          </div>
        ) : null}
        {panelOpen ? (
          <div className="viewport-stats" data-testid="viewport-stats" aria-label="Viewport performance">
            <div><span>FPS</span><strong>{fps > 0 ? fps.toFixed(0) : "..."}</strong></div>
            <div><span>Verts</span><strong>{formatCount(vertexCount)}</strong></div>
          </div>
        ) : null}
        <script
          type="application/json"
          data-testid="profile-json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              webgpu,
              mode: "live",
              renderer: liveDiagnostics,
              live: liveDiagnostics,
              controls,
              audio: {
                capture: audioCapture,
                panel: audioPanel,
                meters: audioMeters,
                lastSequence: audioLastFrame?.sequence ?? null,
                sliders: sliderModulations
              },
              midi: {
                status: midiStatus,
                inputs: midiInputs,
                activeInputId: midiActiveInputId,
                learningKey: midiLearningKey
              },
              fps,
              vertexCount,
              preset: selectedPresetId,
              liveConfig,
              frames: frame,
              playing,
              overlay,
              profileGpu
            }).replace(/</g, "\\u003c")
          }}
        />
        {loadError ? <div className={`load-error${fatalRenderError ? " is-fatal" : ""}`} role={fatalRenderError ? "alert" : undefined}>{loadError}</div> : null}
      </section>

      <aside id="control-panel" className="control-panel" data-testid="control-panel" aria-label="3D Life cockpit controls" inert={!panelOpen}>
        <PresetSelect value={customPresets.some((item) => item.id === selectedSettingsId) ? selectedSettingsId : selectedBuiltInPresetId}
          settings={curatedSettings} customPresets={customPresets} onChange={choosePreset} />
        <ControlGroup title="Settings">
          <div className="settings-actions">
            <button data-testid="play-toggle" onClick={() => setPlaying((value) => !value)}>{playing ? "Pause" : "Play"}</button>
            <button data-testid="restart-simulation" title="Start again with the current settings and seed" onClick={() => {
              timelineRef.current = { ...timelineRef.current, currentFrame: 0 };
              timelineDispatch({ type: "scrub", frame: 0 });
              requestLiveReset();
              playingRef.current = true;
              setPlaying(true);
            }}>Restart</button>
          </div>
          <div
            className="auto-save-status"
            data-testid="auto-save-status"
            data-state={autoSavePolicy.write ? autoSaveStatus.state : "off"}
            role="status"
          >
            {autoSaveStatusText}
          </div>
          {selectedCustomPreset ? (
            <div className="settings-actions preset-actions">
              <button type="button" data-testid="update-preset" title="Overwrite this preset with the current settings" onClick={updatePreset}>Save changes</button>
              <button type="button" data-testid="delete-preset" title="Delete this preset from this browser" onClick={deletePreset}>Delete preset</button>
            </div>
          ) : null}
          <form className="preset-create" onSubmit={(event) => { event.preventDefault(); addPreset(); }}>
            <input aria-label="Preset name" placeholder="Preset name" value={newPresetName} maxLength={maxPresetNameLength}
              onChange={(event) => { setNewPresetName(event.target.value); setPresetMessage(""); }} />
            <button type="submit" disabled={!newPresetName.trim()}>Add preset</button>
          </form>
          {presetMessage && <div className="preset-message" role="status">{presetMessage}</div>}
        </ControlGroup>
        <NumberField label="Seed" value={liveConfig.seed} readOnly testId="seed-input" />
        <ControlGroup title="Particles">
          <NumberField
            label="Particles"
            value={liveConfig.particleCount}
            min={minLiveParticles}
            max={maxLiveParticles}
            step={liveParticleStep}
            // The stored 33M ceiling is a device limit, not a useful random sample: the sim
            // budget the presets work in tops out far lower. Randomize inside the playable band.
            randomizeMin={1024}
            randomizeMax={65536}
            testId="particle-input"
            onChange={updateParticleBudget}
          />
          <Slider label="P Glow" value={controls.particleGlowCore} {...renderSliderRanges.particleGlowCore} testId="particle-glow-core-slider" onChange={(particleGlowCore) => setControls((c) => ({ ...c, particleGlowCore }))} />
          <Slider label="P Hot" value={controls.particleHotCore} {...renderSliderRanges.particleHotCore} testId="particle-hot-core-slider" onChange={(particleHotCore) => setControls((c) => ({ ...c, particleHotCore }))} />
          <Slider label="Density Exponent" value={controls.particleExponent} {...renderSliderRanges.particleExponent} testId="particle-exponent-slider" onChange={(particleExponent) => setControls((c) => ({ ...c, particleExponent }))} />
          <Slider label="Brightness Boost" value={controls.particleBrightnessBoost} {...renderSliderRanges.particleBrightnessBoost} testId="particle-brightness-boost-slider" onChange={(particleBrightnessBoost) => setControls((c) => ({ ...c, particleBrightnessBoost }))} />
          <ParticleColorModeSelect value={controls.particleColorMode} onChange={(particleColorMode) => setControls((c) => ({ ...c, particleColorMode }))} />
          <ModeSlider
            label="P Color"
            value={controls.particleColorMode}
            testId="particle-color-mode-slider"
            options={particleColorSweep}
            onChange={(value) => setControls((c) => ({ ...c, particleColorMode: value as RenderControls["particleColorMode"] }))}
          />
          <ColorField label="P Tint" value={controls.particleTint} onChange={(particleTint) => setControls((c) => ({ ...c, particleTint }))} />
          <ParticleBlendSelect value={controls.particleBlendMode} onChange={(particleBlendMode) => setControls((c) => ({ ...c, particleBlendMode }))} />
          {/* P Bright removed: in additive blend it and P Opacity are the same multiplier on the
              final contribution. P Opacity is the single particle-intensity knob now; brightness
              stays at its preset/default value so saved looks (incl. presets) are unchanged. */}
          <Slider label="P Scale" value={controls.particleSizePx} {...renderSliderRanges.particleSizePx} testId="particle-size-slider" onChange={(particleSizePx) => setControls((c) => ({ ...c, particleSizePx }))} />
          <Slider label="P Opacity" value={controls.particleOpacity} {...renderSliderRanges.particleOpacity} onChange={(particleOpacity) => setControls((c) => ({ ...c, particleOpacity }))} />
          <Slider label="P Cutoff" value={controls.particleDensityCutoff} {...renderSliderRanges.particleDensityCutoff} curve={3} testId="particle-density-cutoff-slider" onChange={(particleDensityCutoff) => setControls((c) => ({ ...c, particleDensityCutoff }))} />
          <Slider label="P Radius" value={controls.particleDensityRadius} {...renderSliderRanges.particleDensityRadius} testId="particle-density-radius-slider" onChange={(particleDensityRadius) => setControls((c) => ({ ...c, particleDensityRadius }))} />
          <>
              <Slider label="P Keep" value={controls.particleDensityNormalize} {...renderSliderRanges.particleDensityNormalize} testId="particle-density-normalize-slider" onChange={(particleDensityNormalize) => setControls((c) => ({ ...c, particleDensityNormalize }))} />
              <Slider label="P Soft" value={controls.particleDensitySoftness} {...renderSliderRanges.particleDensitySoftness} testId="particle-density-softness-slider" onChange={(particleDensitySoftness) => setControls((c) => ({ ...c, particleDensitySoftness }))} />
              <Slider label="Support" value={controls.particleSupportMask} {...renderSliderRanges.particleSupportMask} testId="particle-support-mask-slider" onChange={(particleSupportMask) => setControls((c) => ({ ...c, particleSupportMask }))} />
              <Slider label="Supp Rad" value={controls.particleSupportRadius} {...renderSliderRanges.particleSupportRadius} testId="particle-support-radius-slider" onChange={(particleSupportRadius) => setControls((c) => ({ ...c, particleSupportRadius }))} />
              <Slider label="Neighbors" value={controls.particleSupportNeighbors} {...renderSliderRanges.particleSupportNeighbors} testId="particle-support-neighbors-slider" onChange={(particleSupportNeighbors) => setControls((c) => ({ ...c, particleSupportNeighbors }))} />
              <Slider label="Flow Agree" value={controls.particleSupportFlow} {...renderSliderRanges.particleSupportFlow} testId="particle-support-flow-slider" onChange={(particleSupportFlow) => setControls((c) => ({ ...c, particleSupportFlow }))} />
              <Slider label="Haze Cull" value={controls.particleHazeCull} {...renderSliderRanges.particleHazeCull} testId="particle-haze-cull-slider" onChange={(particleHazeCull) => setControls((c) => ({ ...c, particleHazeCull }))} />
              <Slider label="Despeckle" value={controls.particleDespeckle} {...renderSliderRanges.particleDespeckle} testId="particle-despeckle-slider" onChange={(particleDespeckle) => setControls((c) => ({ ...c, particleDespeckle }))} />
              <Slider label="Supp Smooth" value={controls.particleSupportSmoothing} {...renderSliderRanges.particleSupportSmoothing} testId="particle-support-smoothing-slider" onChange={(particleSupportSmoothing) => setControls((c) => ({ ...c, particleSupportSmoothing }))} />
              <Checkbox label="Cutoff Prepass" checked={controls.particleCutoffPrepass} testId="cutoff-prepass-checkbox" onChange={(particleCutoffPrepass) => setControls((c) => ({ ...c, particleCutoffPrepass }))} />
          </>
          <Checkbox label="Recycle" checked={liveConfig.recycleEnabled} onChange={(recycleEnabled) => updateLiveConfig({ recycleEnabled })} />
          <Slider label="Flow Color" value={liveConfig.hueSensitivity} {...liveSliderRanges.hueSensitivity} testId="hue-sensitivity-slider" onChange={(hueSensitivity) => updateLiveConfig({ hueSensitivity })} />
          <Checkbox label="Vel Stretch" checked={controls.particleVelocityStretch} testId="particle-velocity-stretch-checkbox" onChange={(particleVelocityStretch) => setControls((c) => ({ ...c, particleVelocityStretch }))} />
          <Slider label="Stretch Min" value={controls.particleStretchMin} {...renderSliderRanges.particleStretchMin} testId="particle-stretch-min-slider" onChange={(particleStretchMin) => setControls((c) => ({ ...c, particleStretchMin, particleStretch: Math.max(c.particleStretch, particleStretchMin) }))} />
          <Slider label="Stretch Max" value={controls.particleStretch} {...renderSliderRanges.particleStretch} testId="particle-stretch-max-slider" onChange={(particleStretch) => setControls((c) => ({ ...c, particleStretch, particleStretchMin: Math.min(c.particleStretchMin, particleStretch) }))} />
          <Slider label="Stretch Speed" value={controls.particleStretchSpeed} {...renderSliderRanges.particleStretchSpeed} testId="particle-stretch-speed-slider" onChange={(particleStretchSpeed) => setControls((c) => ({ ...c, particleStretchSpeed }))} />
          <Slider label="P Speed Cut" value={controls.particleSpeedCutoff} {...renderSliderRanges.particleSpeedCutoff} testId="particle-speed-cutoff-slider" onChange={(particleSpeedCutoff) => setControls((c) => ({ ...c, particleSpeedCutoff }))} />
          <Slider label="P Slow Cut" value={controls.particleSlowCutoff} {...renderSliderRanges.particleSlowCutoff} testId="particle-slow-cutoff-slider" onChange={(particleSlowCutoff) => setControls((c) => ({ ...c, particleSlowCutoff }))} />
        </ControlGroup>

        <ControlGroup title="World forces">
          <Checkbox label="World editor overlay" checked={worldEditor} onChange={setWorldEditor} testId="world-editor-checkbox" />
          <WorldForcePanel forces={liveConfig.worldForces ?? []} cohorts={liveConfig.cohorts} showEditor={() => setWorldEditor(true)} selected={selectedWorldForce} select={setSelectedWorldForce} update={updateWorldForces} brushCenter={() => lastBrushPoint.current} showObjects={showWorldObjects} onShowObjectsChange={setShowWorldObjects} />
        </ControlGroup>
        <ControlGroup title="Cohort genotypes">
          <CohortRulePanel cohorts={liveConfig.cohorts} selectedCohort={inspectionCohort} rules={liveConfig.cohortRules ?? []} defaults={liveConfig} measuredRule={sensorReading} update={cohortRules => updateLiveConfig({ cohortRules })} />
        </ControlGroup>
        <ControlGroup title="World snapshots">
          <WorldSnapshotPanel ref={worldSnapshotRef} save={saveWorld} load={loadWorld} capture={captureWorldCheckpoint} exportCheckpoint={exportWorldCheckpoint} exportArchive={exportWorldGraph} cohorts={liveConfig.cohorts} brushCenter={() => lastBrushPoint.current} inspectRegion={inspectParticleRegion} editRegion={applyParticleRegionEdit} />
        </ControlGroup>
        <ControlGroup title="Interact">
          <Checkbox label="Inspect Cohorts" checked={inspectionMode} testId="inspection-mode-checkbox" onChange={(enabled) => { inspectionModeRef.current = enabled; setInspectionMode(enabled); if (!enabled) clearPickedParticle(); }} />
          {inspectionMode && <>
            <label>Selected cohort <select data-testid="inspection-cohort-select" value={inspectionCohort !== null && inspectionCohort < liveConfig.cohorts ? String(inspectionCohort) : ""} onChange={(event) => selectInspectionCohort(event.target.value === "" ? null : Number(event.target.value))}>
              <option value="">All cohorts</option>
              {Array.from({ length: liveConfig.cohorts }, (_, i) => <option key={i} value={i}>Cohort {i + 1}</option>)}
            </select></label>
            <label>Other cohorts <select data-testid="inspection-isolation-select" value={inspectionIsolation} onChange={(event) => { const value = event.target.value === "hide" ? "hide" : "dim"; inspectionIsolationRef.current = value; setInspectionIsolation(value); }}>
              <option value="dim">Dim gray</option><option value="hide">Hide</option>
            </select></label>
            {pickedParticle && <div data-testid="picked-particle">
              <p>Particle #{pickedParticle.id} · Cohort {pickedParticle.cohort + 1}</p>
              <p>Speed at selection: {Math.hypot(...pickedParticle.velocity).toFixed(5)}</p>
              {liveConfig.metabolism?.enabled && <>
                {!pinned && <button type="button" onClick={() => void inspectPickedLifetime(pickedParticle.id)}>Read current slot lifetime</button>}
                {!pinned && pickedLifetime && pickedLifetime.lifetime < 0xffffffff && <button type="button" data-testid="pin-lifetime" onClick={() => {
                  const epoch = pickedEpochRef.current;
                  if (epoch === null || epoch !== liveRendererRef.current.currentLifetimeEpoch) {
                    clearPickedParticle();
                    setLifetimeMessage("World changed. Select the particle again.");
                    return;
                  }
                  pinRef.current = { id: pickedLifetime.slotId, serial: pickedLifetime.lifetime, epoch };
                  lastPinSampleRef.current = 0;
                  isolatedParticleRef.current = null;
                  setSingleParticle(false);
                  setPinned(true);
                }}>Pin lifetime</button>}
                {pinned && <><p data-testid="pinned-lifetime">Pinned lifetime #{pickedLifetime?.slotId}:{pickedLifetime?.lifetime}</p><label><input type="checkbox" data-testid="follow-lifetime" checked={followPinned} onChange={event => { followPinnedRef.current = event.target.checked; setFollowPinned(event.target.checked); lastPinSampleRef.current = 0; }} />Follow pinned lifetime</label><button type="button" onClick={releasePin}>Release pin</button></>}
                {pickedLifetime?.slotId === pickedParticle.id && <div><p>Lifetime {pickedLifetime.lifetime} · Generation {pickedLifetime.generation}</p><p>Parent: {pickedLifetime.parentSlotId === null ? "Founder" : `#${pickedLifetime.parentSlotId}, lifetime ${pickedLifetime.parentLifetime}`}</p><p>Energy: {(pickedLifetime.energyUnits / RESOURCE_UNIT).toFixed(4)}</p><p>Metabolic activity: {(pickedLifetime.metabolicActivity ?? 1).toFixed(3)}×</p>{pickedLifetime.contactBond&&<p>Contact bond: #{pickedLifetime.contactBond.partnerSlotId}, lifetime {pickedLifetime.contactBond.partnerLifetime}</p>}{pickedLifetime.behavioralGenome&&<div data-testid="lifetime-genome"><p>Inherited seed: {pickedLifetime.behavioralGenome.seed}</p><p>Sensor range: {pickedLifetime.behavioralGenome.sensorRange.toFixed(3)}× · Gain: {pickedLifetime.behavioralGenome.sensorGain.toFixed(3)}×</p><p>Emission: {pickedLifetime.behavioralGenome.emission.toFixed(3)}× · Rule variation: {pickedLifetime.behavioralGenome.ruleVariation.toFixed(3)}</p><p>Remembered density: {pickedLifetime.behavioralGenome.sensorMemory.toFixed(3)}</p></div>}<p>{pinned ? "Live sampled reading; tracking stops when this lifetime ends." : "Last reading; a reused slot can contain a different individual."}</p></div>}
              </>}
              <label><input type="checkbox" data-testid="isolate-particle" disabled={pinned} checked={singleParticle} onChange={(event) => {
                const enabled = event.target.checked;
                isolatedParticleRef.current = enabled ? pickedParticle.id : null;
                setSingleParticle(enabled);
              }} /> Isolate individual</label>
              <button type="button" data-testid="measure-particle-sensors" onClick={() => void inspectSelectedSensors(pickedParticle.id)}>Measure sensors and rule</button>
              {pinned && <label><input type="checkbox" checked={liveSensors} onChange={event => { liveSensorsRef.current=event.target.checked; setLiveSensors(event.target.checked); lastPinSampleRef.current=0; }} />Live sensor samples (8 Hz maximum)</label>}
              {sensorReading && <><SensorReadingPanel reading={sensorReading} /><button type="button" onClick={() => { liveSensorsRef.current=false;setLiveSensors(false);sensorRequestRef.current++;setSensorReading(null); }}>Hide sensor overlay</button></>}
              <button type="button" onClick={clearPickedParticle}>Clear particle</button>
            </div>}
            {lifetimeMessage && <p role="status" data-testid="lifetime-status">{lifetimeMessage}</p>}
            <p className="pointer-tool-description">Click a particle with Orbit selected. The GPU searches every particle, including those outside the CPU tracking sample. Selection changes only the view.</p>
          </>}
          <div className="pointer-tool-palette settings-actions" role="group" aria-label="Pointer tool">
            {pointerTools.map(([value, label]) => <button type="button" key={value} data-testid={`pointer-tool-${value}`} aria-pressed={pointerTool === value} disabled={(value === "paint-pheromone" || value === "erase-pheromone") && !liveConfig.pheromones?.enabled} className={pointerTool === value ? "active" : undefined} onClick={() => setPointerTool(value as PointerTool)}>{label}</button>)}
          </div>
          {pointerTool !== "orbit" && <>
            <Slider label="Brush Strength" value={pointerStrength} min={0} max={2} step={0.01} testId="pointer-strength-slider" onChange={setPointerStrength} />
            <Slider label="Brush Radius" value={pointerRadius} min={0.02} max={1} step={0.01} testId="pointer-radius-slider" onChange={setPointerRadius} />
          </>}
          {pointerTool === "paint-particles" && <label>Paint cohort <select data-testid="paint-cohort-select" value={Math.min(liveConfig.cohorts - 1, liveConfig.paintCohort ?? 0)} onChange={event => updateLiveConfig({ paintCohort: Number(event.target.value) })}>
            {Array.from({ length: liveConfig.cohorts }, (_, i) => <option key={i} value={i}>Cohort {i + 1}</option>)}
          </select></label>}
          {(pointerTool === "paint-pheromone" || pointerTool === "erase-pheromone") && <label>Brush channel<select value={liveConfig.pheromones?.brushChannel ?? 0} onChange={e=>updateLiveConfig({pheromones:{...sanitizePheromones(liveConfig.pheromones),brushChannel:Number(e.target.value)}})}>{Array.from({length:4},(_,i)=><option key={i} value={i}>Channel {i+1}</option>)}</select></label>}
          <p className="pointer-tool-description">{pointerToolHints[pointerTool]}</p>
          <label>Population on next reset <input type="range" min={0} max={1} step={0.05} data-testid="initial-population-slider" value={liveConfig.initialPopulationFraction ?? 1} onChange={event => updateLiveConfig({ initialPopulationFraction: Number(event.target.value) })} /><output>{Math.round((liveConfig.initialPopulationFraction ?? 1) * 100)}%</output></label>
          <p className="pointer-tool-description">Particle budget is capacity. Set the initial population below 100% and reset to reserve slots for painting.</p>
        </ControlGroup>

        <ControlGroup title="Variation">
          <Slider label="Var Master" value={controls.variationMaster} {...renderSliderRanges.variationMaster} testId="variation-master-slider" onChange={(variationMaster) => setControls((c) => ({ ...c, variationMaster }))} />
          <Slider label="Var Drift" value={controls.variationDrift} {...renderSliderRanges.variationDrift} testId="variation-drift-slider" onChange={(variationDrift) => setControls((c) => ({ ...c, variationDrift }))} />
          <Slider label="Var Coherence" value={controls.variationNoiseMix} {...renderSliderRanges.variationNoiseMix} testId="variation-noise-mix-slider" onChange={(variationNoiseMix) => setControls((c) => ({ ...c, variationNoiseMix }))} />
          <Slider label="Var Scale" value={controls.variationFreq} {...renderSliderRanges.variationFreq} testId="variation-freq-slider" onChange={(variationFreq) => setControls((c) => ({ ...c, variationFreq }))} />
          <Slider label="Var Octaves" value={controls.variationOctaves} {...renderSliderRanges.variationOctaves} testId="variation-octaves-slider" onChange={(variationOctaves) => setControls((c) => ({ ...c, variationOctaves }))} />
          <Slider label="Var Gain" value={controls.variationGain} {...renderSliderRanges.variationGain} testId="variation-gain-slider" onChange={(variationGain) => setControls((c) => ({ ...c, variationGain }))} />
          <Slider label="Var Detail" value={controls.variationLacunarity} {...renderSliderRanges.variationLacunarity} testId="variation-lacunarity-slider" onChange={(variationLacunarity) => setControls((c) => ({ ...c, variationLacunarity }))} />
          <Slider label="Size Amt" value={controls.variationSizeAmount} {...renderSliderRanges.variationSizeAmount} testId="variation-size-amount-slider" onChange={(variationSizeAmount) => setControls((c) => ({ ...c, variationSizeAmount }))} />
          <Slider label="Size Curve" value={controls.variationSizeCurve} {...renderSliderRanges.variationSizeCurve} curve={3} testId="variation-size-curve-slider" onChange={(variationSizeCurve) => setControls((c) => ({ ...c, variationSizeCurve }))} />
          <Slider label="Size Min" value={controls.variationSizeMin} {...renderSliderRanges.variationSizeMin} testId="variation-size-min-slider" onChange={(variationSizeMin) => setControls((c) => ({ ...c, variationSizeMin, variationSizeMax: Math.max(c.variationSizeMax, variationSizeMin) }))} />
          <Slider label="Size Max" value={controls.variationSizeMax} {...renderSliderRanges.variationSizeMax} testId="variation-size-max-slider" onChange={(variationSizeMax) => setControls((c) => ({ ...c, variationSizeMax, variationSizeMin: Math.min(c.variationSizeMin, variationSizeMax) }))} />
          <Slider label="Bright Amt" value={controls.variationBrightAmount} {...renderSliderRanges.variationBrightAmount} testId="variation-bright-amount-slider" onChange={(variationBrightAmount) => setControls((c) => ({ ...c, variationBrightAmount }))} />
          <Slider label="Bright Curve" value={controls.variationBrightCurve} {...renderSliderRanges.variationBrightCurve} curve={3} testId="variation-bright-curve-slider" onChange={(variationBrightCurve) => setControls((c) => ({ ...c, variationBrightCurve }))} />
          <Slider label="Bright Min" value={controls.variationBrightMin} {...renderSliderRanges.variationBrightMin} testId="variation-bright-min-slider" onChange={(variationBrightMin) => setControls((c) => ({ ...c, variationBrightMin, variationBrightMax: Math.max(c.variationBrightMax, variationBrightMin) }))} />
          <Slider label="Bright Max" value={controls.variationBrightMax} {...renderSliderRanges.variationBrightMax} testId="variation-bright-max-slider" onChange={(variationBrightMax) => setControls((c) => ({ ...c, variationBrightMax, variationBrightMin: Math.min(c.variationBrightMin, variationBrightMax) }))} />
          <Slider label="Opacity Amt" value={controls.variationOpacityAmount} {...renderSliderRanges.variationOpacityAmount} testId="variation-opacity-amount-slider" onChange={(variationOpacityAmount) => setControls((c) => ({ ...c, variationOpacityAmount }))} />
          <Slider label="Opacity Curve" value={controls.variationOpacityCurve} {...renderSliderRanges.variationOpacityCurve} curve={3} testId="variation-opacity-curve-slider" onChange={(variationOpacityCurve) => setControls((c) => ({ ...c, variationOpacityCurve }))} />
          <Slider label="Opacity Min" value={controls.variationOpacityMin} {...renderSliderRanges.variationOpacityMin} testId="variation-opacity-min-slider" onChange={(variationOpacityMin) => setControls((c) => ({ ...c, variationOpacityMin, variationOpacityMax: Math.max(c.variationOpacityMax, variationOpacityMin) }))} />
          <Slider label="Opacity Max" value={controls.variationOpacityMax} {...renderSliderRanges.variationOpacityMax} testId="variation-opacity-max-slider" onChange={(variationOpacityMax) => setControls((c) => ({ ...c, variationOpacityMax, variationOpacityMin: Math.min(c.variationOpacityMin, variationOpacityMax) }))} />
          <Slider label="Color Amt" value={controls.variationColorAmount} {...renderSliderRanges.variationColorAmount} testId="variation-color-amount-slider" onChange={(variationColorAmount) => setControls((c) => ({ ...c, variationColorAmount }))} />
          <Slider label="Color Curve" value={controls.variationColorCurve} {...renderSliderRanges.variationColorCurve} curve={3} testId="variation-color-curve-slider" onChange={(variationColorCurve) => setControls((c) => ({ ...c, variationColorCurve }))} />
          <Slider label="Hue Lo" value={controls.variationColorMin} {...renderSliderRanges.variationColorMin} testId="variation-color-min-slider" onChange={(variationColorMin) => setControls((c) => ({ ...c, variationColorMin, variationColorMax: Math.max(c.variationColorMax, variationColorMin) }))} />
          <Slider label="Hue Hi" value={controls.variationColorMax} {...renderSliderRanges.variationColorMax} testId="variation-color-max-slider" onChange={(variationColorMax) => setControls((c) => ({ ...c, variationColorMax, variationColorMin: Math.min(c.variationColorMin, variationColorMax) }))} />
        </ControlGroup>

        <ControlGroup title="Render">
          <Slider label="Exposure" value={controls.exposure} {...renderSliderRanges.exposure} onChange={(exposure) => setControls((c) => ({ ...c, exposure }))} />
          <Slider label="Scene Gain" value={controls.sceneBrightness} {...renderSliderRanges.sceneBrightness} onChange={(sceneBrightness) => setControls((c) => ({ ...c, sceneBrightness }))} />
          <Slider label="Bloom" value={controls.bloomStrength} {...renderSliderRanges.bloomStrength} testId="bloom-strength-slider" onChange={(bloomStrength) => setControls((c) => ({ ...c, bloomStrength }))} />
          <Slider label="Bloom Thresh" value={controls.bloomThreshold} {...renderSliderRanges.bloomThreshold} testId="bloom-threshold-slider" onChange={(bloomThreshold) => setControls((c) => ({ ...c, bloomThreshold }))} />
          <Slider label="Bloom Radius" value={controls.bloomRadius} {...renderSliderRanges.bloomRadius} testId="bloom-radius-slider" onChange={(bloomRadius) => setControls((c) => ({ ...c, bloomRadius }))} />
          <Slider label="Color Sat" value={controls.colorSaturation} {...renderSliderRanges.colorSaturation} testId="color-saturation-slider" onChange={(colorSaturation) => setControls((c) => ({ ...c, colorSaturation }))} />
          <Slider label="Contrast" value={controls.colorContrast} {...renderSliderRanges.colorContrast} testId="color-contrast-slider" onChange={(colorContrast) => setControls((c) => ({ ...c, colorContrast }))} />
          <Slider label="Chroma Ab" value={controls.chromaticAberration} {...renderSliderRanges.chromaticAberration} testId="chromatic-aberration-slider" onChange={(chromaticAberration) => setControls((c) => ({ ...c, chromaticAberration }))} />
          <Slider label="Vignette" value={controls.vignetteStrength} {...renderSliderRanges.vignetteStrength} testId="vignette-strength-slider" onChange={(vignetteStrength) => setControls((c) => ({ ...c, vignetteStrength }))} />
          <Slider label="Vign Soft" value={controls.vignetteSoftness} {...renderSliderRanges.vignetteSoftness} testId="vignette-softness-slider" onChange={(vignetteSoftness) => setControls((c) => ({ ...c, vignetteSoftness }))} />
          <Slider label="Flare" value={controls.streakStrength} {...renderSliderRanges.streakStrength} testId="streak-strength-slider" onChange={(streakStrength) => setControls((c) => ({ ...c, streakStrength }))} />
          <Slider label="Flare Len" value={controls.streakLength} {...renderSliderRanges.streakLength} testId="streak-length-slider" onChange={(streakLength) => setControls((c) => ({ ...c, streakLength }))} />
          <Slider label="Flare Star" value={controls.streakVertical} {...renderSliderRanges.streakVertical} testId="streak-vertical-slider" onChange={(streakVertical) => setControls((c) => ({ ...c, streakVertical }))} />
          <Slider label="Flare Height" value={controls.flareHeight} {...renderSliderRanges.flareHeight} testId="flare-height-slider" onChange={(flareHeight) => setControls((c) => ({ ...c, flareHeight }))} />
          <Slider label="Flare Cutoff" value={controls.flareCutoff} {...renderSliderRanges.flareCutoff} testId="flare-cutoff-slider" onChange={(flareCutoff) => setControls((c) => ({ ...c, flareCutoff }))} />
          <Slider label="Render Res" value={controls.rayResolution} {...rayResolutionSliderRange} onChange={(rayResolution) => setControls((c) => ({ ...c, rayResolution: clampRayResolution(rayResolution) }))} />
          <NumberField
            label="Sim Res"
            value={liveConfig.width}
            min={minVolumeSize}
            max={maxVolumeSize}
            step={volumeStep}
            testId="volume-input"
            onChange={(size) => {
              const volumeSize = clampVolumeSize(size);
              updateLiveConfig({ width: volumeSize, height: volumeSize, depth: volumeSize }, true);
            }}
          />
          <p className="control-note" data-testid="sim-res-limit-note">
            Sim Res stops at 160: 168 would dispatch 74,088 workgroups for the field clear pass, above WebGPU&apos;s 65,535-per-dispatch limit.
          </p>
        </ControlGroup>

        <ControlGroup title="Trail Field">
          <Slider label="Emit" value={liveConfig.depositMass} {...liveSliderRanges.depositMass} testId="trail-amount-slider" onChange={(depositMass) => updateLiveConfig({ depositMass })} />
          <Slider label="Radius" value={liveConfig.depositRadius} min={trailRadiusSliderRange.min} max={maxGpuTrailRadius(liveConfig.width)} step={trailRadiusSliderRange.step} testId="trail-radius-slider" limitNote={trailRadiusLimitNote(liveConfig)} onChange={(depositRadius) => updateLiveConfig({ depositRadius })} />
          <Slider label="Persist" value={liveConfig.trailPersistence} {...liveSliderRanges.trailPersistence} testId="trail-persistence-slider" onChange={(trailPersistence) => updateLiveConfig({ trailPersistence })} />
          <Slider label="Diffuse" value={liveConfig.trailDiffusion} {...liveSliderRanges.trailDiffusion} testId="trail-diffusion-slider" onChange={(trailDiffusion) => updateLiveConfig({ trailDiffusion })} />
          <Slider label="Pulse" value={liveConfig.pulseDepth} {...liveSliderRanges.pulseDepth} testId="pulse-depth-slider" onChange={(pulseDepth) => updateLiveConfig({ pulseDepth })} />
          <Slider label="Pulse Rate" value={liveConfig.pulseRate} {...liveSliderRanges.pulseRate} testId="pulse-rate-slider" onChange={(pulseRate) => updateLiveConfig({ pulseRate })} />
          <Slider label="Restless" value={liveConfig.restlessness} {...liveSliderRanges.restlessness} testId="restlessness-slider" onChange={(restlessness) => updateLiveConfig({ restlessness })} />
        </ControlGroup>

        <ControlGroup title="Motion">
          <Slider label="Sim Speed" value={liveConfig.simulationSpeed} {...liveSliderRanges.simulationSpeed} testId="sim-speed-slider" onChange={(simulationSpeed) => updateLiveConfig({ simulationSpeed })} />
          <Slider label="Sensor" value={liveConfig.sensorGain} {...liveSliderRanges.sensorGain} onChange={(sensorGain) => updateLiveConfig({ sensorGain })} />
          <Slider label="Angle" value={liveConfig.sensorAngle} {...liveSliderRanges.sensorAngle} onChange={(sensorAngle) => updateLiveConfig({ sensorAngle })} />
          <Slider label="Distance" value={liveConfig.sensorDistance} {...liveSliderRanges.sensorDistance} onChange={(sensorDistance) => updateLiveConfig({ sensorDistance })} />
          <Slider label="Mutation" value={liveConfig.mutationScale} {...liveSliderRanges.mutationScale} onChange={(mutationScale) => updateLiveConfig({ mutationScale })} />
          <Slider label="Drag" value={liveConfig.drag} {...liveSliderRanges.drag} onChange={(drag) => updateLiveConfig({ drag })} />
          <Slider label="Axial" value={liveConfig.axialForce} {...liveSliderRanges.axialForce} onChange={(axialForce) => updateLiveConfig({ axialForce })} />
          <Slider label="Lateral" value={liveConfig.lateralForce} {...liveSliderRanges.lateralForce} onChange={(lateralForce) => updateLiveConfig({ lateralForce })} />
          <Slider label="Force" value={liveConfig.globalForceMult} {...liveSliderRanges.globalForceMult} onChange={(globalForceMult) => updateLiveConfig({ globalForceMult })} />
          <Slider label="Strafe" value={liveConfig.strafePower} {...liveSliderRanges.strafePower} onChange={(strafePower) => updateLiveConfig({ strafePower })} />
          <Slider label="Strafe Momentum" value={liveConfig.strafeMomentum} {...liveSliderRanges.strafeMomentum} onChange={(strafeMomentum) => updateLiveConfig({ strafeMomentum })} />
          <Slider label="Hazard" value={liveConfig.hazardRate} {...liveSliderRanges.hazardRate} onChange={(hazardRate) => updateLiveConfig({ hazardRate })} />
        </ControlGroup>

        <ControlGroup title="Emergent Behaviors">
          <Slider label="MIPS" value={liveConfig.mips} {...emergentSliderRanges.mips} testId="mips-slider" onChange={(mips) => updateLiveConfig({ mips })} />
          <Slider label="Aniso Follow" value={liveConfig.anisoFollow} {...emergentSliderRanges.anisoFollow} testId="aniso-follow-slider" onChange={(anisoFollow) => updateLiveConfig({ anisoFollow })} />
          <Slider label="Flock Align" value={liveConfig.flockAlign} {...emergentSliderRanges.flockAlign} testId="flock-align-slider" onChange={(flockAlign) => updateLiveConfig({ flockAlign })} />
          <Slider label="Flock Sep" value={liveConfig.flockSeparate} {...emergentSliderRanges.flockSeparate} testId="flock-separate-slider" onChange={(flockSeparate) => updateLiveConfig({ flockSeparate })} />
          <Slider label="Chemotaxis" value={liveConfig.chemotaxis} {...emergentSliderRanges.chemotaxis} testId="chemotaxis-slider" onChange={(chemotaxis) => updateLiveConfig({ chemotaxis })} />
          <Slider label="Run & Tumble" value={liveConfig.runTumble} {...emergentSliderRanges.runTumble} testId="run-tumble-slider" onChange={(runTumble) => updateLiveConfig({ runTumble })} />
          <Slider label="Quorum" value={liveConfig.quorumStrength} {...emergentSliderRanges.quorumStrength} testId="quorum-strength-slider" onChange={(quorumStrength) => updateLiveConfig({ quorumStrength })} />
          <Slider label="Quorum Arrest" value={liveConfig.quorumArrest} {...emergentSliderRanges.quorumArrest} testId="quorum-arrest-slider" onChange={(quorumArrest) => updateLiveConfig({ quorumArrest })} />
          <Slider label="Quorum Thr" value={liveConfig.quorumThreshold} {...emergentSliderRanges.quorumThreshold} testId="quorum-threshold-slider" onChange={(quorumThreshold) => updateLiveConfig({ quorumThreshold })} />
          <Slider label="Lenia" value={liveConfig.leniaStrength} {...emergentSliderRanges.leniaStrength} testId="lenia-strength-slider" onChange={(leniaStrength) => updateLiveConfig({ leniaStrength })} />
          <Slider label="Lenia Mu" value={liveConfig.leniaCenter} {...emergentSliderRanges.leniaCenter} testId="lenia-center-slider" onChange={(leniaCenter) => updateLiveConfig({ leniaCenter })} />
          <Slider label="Lenia Sigma" value={liveConfig.leniaWidth} {...emergentSliderRanges.leniaWidth} testId="lenia-width-slider" onChange={(leniaWidth) => updateLiveConfig({ leniaWidth })} />
          <Slider label="Species" value={liveConfig.speciesForce} {...emergentSliderRanges.speciesForce} testId="species-force-slider" onChange={(speciesForce) => updateLiveConfig({ speciesForce })} />
          <Slider label="Cyclic Chase" value={liveConfig.cyclicPursuit} {...emergentSliderRanges.cyclicPursuit} testId="cyclic-pursuit-slider" onChange={(cyclicPursuit) => updateLiveConfig({ cyclicPursuit })} />
          <Slider label="Predator" value={liveConfig.predator} {...emergentSliderRanges.predator} testId="predator-slider" onChange={(predator) => updateLiveConfig({ predator })} />
          <Slider label="Alarm" value={liveConfig.alarm} {...emergentSliderRanges.alarm} testId="alarm-slider" onChange={(alarm) => updateLiveConfig({ alarm })} />
          <Slider label="Gray-Scott" value={liveConfig.grayScott} {...emergentSliderRanges.grayScott} testId="gray-scott-slider" onChange={(grayScott) => updateLiveConfig({ grayScott })} />
          <Slider label="GS Feed" value={liveConfig.gsFeed} {...emergentSliderRanges.gsFeed} testId="gs-feed-slider" onChange={(gsFeed) => updateLiveConfig({ gsFeed })} />
          <Slider label="GS Kill" value={liveConfig.gsKill} {...emergentSliderRanges.gsKill} testId="gs-kill-slider" onChange={(gsKill) => updateLiveConfig({ gsKill })} />
          <Slider label="Energy" value={liveConfig.energy} {...emergentSliderRanges.energy} testId="energy-slider" onChange={(energy) => updateLiveConfig({ energy })} />
          <Slider label="Energy Drain" value={liveConfig.energyDrain} {...emergentSliderRanges.energyDrain} testId="energy-drain-slider" onChange={(energyDrain) => updateLiveConfig({ energyDrain })} />
        </ControlGroup>

        <ControlGroup title="Resource metabolism">
          <PheromonePanel settings={sanitizePheromones(liveConfig.pheromones)} cohorts={liveConfig.cohorts} update={pheromones=>updateLiveConfig({pheromones})}/>
          <ResourceMetabolismPanel settings={sanitizeMetabolism(liveConfig.metabolism)} update={metabolism => updateLiveConfig({ metabolism })} inspect={inspectMetabolism} inspectFoodSlice={inspectFoodSlice} />
        </ControlGroup>
        <ControlGroup title="Evolution laboratory">
          <EvolutionLabPanel run={runLabComparison} />
        </ControlGroup>
        <ControlGroup title="State">
          <ModeSlider
            label="Domain Shape"
            testId="domain-shape-slider"
            value={String(liveConfig.domainShape)}
            options={domainShapes}
            onChange={(value) => updateLiveConfig({ domainShape: Number(value) as LiveGpu3dConfig["domainShape"] })}
          />
          <ModeSlider
            label="Spawn Layout"
            testId="initial-conditions-slider"
            value={String(liveConfig.initialConditions)}
            options={spawnLayouts}
            onChange={(value) => updateLiveConfig({ initialConditions: Number(value) as LiveGpu3dConfig["initialConditions"] })}
          />
          <p className="control-note">Domain Shape is the containment volume. Spawn Layout is the initial particle distribution.</p>
          <ModeSlider
            label="Boundary"
            testId="boundary-mode-slider"
            value={String(liveConfig.boundaryMode)}
            options={[
              ["0", "Bounce"],
              ["1", "Reset"],
              ["2", "Wrap"],
              ["3", "Tube"],
              ["4", "Sticky"],
              ["5", "Soft"],
              ["6", "Portal"]
            ]}
            onChange={(value) => updateLiveConfig({ boundaryMode: Number(value) as LiveGpu3dConfig["boundaryMode"] })}
          />
          <ModeSlider
            label="Orient"
            testId="absolute-orientation-slider"
            value={String(liveConfig.absoluteOrientation)}
            options={[
              ["0", "Velocity"],
              ["1", "World Y"],
              ["2", "Radial"],
              ["3", "Outward"],
              ["4", "Swirl"],
              ["5", "Noise"]
            ]}
            onChange={(value) => updateLiveConfig({ absoluteOrientation: Number(value) as LiveGpu3dConfig["absoluteOrientation"] })}
          />
          <Slider label="Mix" value={liveConfig.orientationMix} {...liveSliderRanges.orientationMix} onChange={(orientationMix) => updateLiveConfig({ orientationMix })} />
          <Checkbox label="Sym X" checked={(liveConfig.symmetryAxes & 1) !== 0} onChange={(on) => updateLiveConfig({ symmetryAxes: on ? (liveConfig.symmetryAxes | 1) : (liveConfig.symmetryAxes & ~1) })} />
          <Checkbox label="Sym Y" checked={(liveConfig.symmetryAxes & 2) !== 0} onChange={(on) => updateLiveConfig({ symmetryAxes: on ? (liveConfig.symmetryAxes | 2) : (liveConfig.symmetryAxes & ~2) })} />
          <Checkbox label="Sym Z" checked={(liveConfig.symmetryAxes & 4) !== 0} onChange={(on) => updateLiveConfig({ symmetryAxes: on ? (liveConfig.symmetryAxes | 4) : (liveConfig.symmetryAxes & ~4) })} />
        </ControlGroup>

        <ControlGroup title="Camera">
          <Slider label="Yaw" value={controls.cameraYaw} {...renderSliderRanges.cameraYaw} testId="camera-yaw-slider" onChange={(yaw) => setCameraTarget({ yaw })} />
          <Slider label="Pitch" value={controls.cameraPitch} {...renderSliderRanges.cameraPitch} onChange={(pitch) => setCameraTarget({ pitch })} />
          <Slider label="Zoom" value={controls.cameraDistance} {...renderSliderRanges.cameraDistance} testId="camera-zoom-slider" onChange={(distance) => setCameraTarget({ distance })} />
          <Slider label="FOV" value={controls.fov} {...renderSliderRanges.fov} testId="fov-slider" onChange={(fov) => setControls((c) => ({ ...c, fov }))} />
          <Checkbox label="DOF" checked={controls.dofEnabled} testId="dof-enabled-checkbox" onChange={(dofEnabled) => setControls((c) => ({ ...c, dofEnabled }))} />
          <Slider label="Aperture" value={controls.aperture} {...renderSliderRanges.aperture} testId="aperture-slider" onChange={(aperture) => setControls((c) => ({ ...c, aperture }))} />
          <Slider label="Focal Dist" value={focusToFocal(controls.focusDistance)} {...focalDistanceSliderRange} testId="focus-slider" onChange={(focalDistance) => setControls((c) => ({ ...c, focusDistance: clamp(focalToFocus(focalDistance), renderSliderRanges.focusDistance.min, renderSliderRanges.focusDistance.max) }))} />
          <Slider label="DOF Blur" value={controls.dofBlur} {...renderSliderRanges.dofBlur} testId="dof-blur-slider" onChange={(dofBlur) => setControls((c) => ({ ...c, dofBlur }))} />
          <Checkbox label="DOF Debug" checked={controls.dofDebug} onChange={(dofDebug) => setControls((c) => ({ ...c, dofDebug }))} />
          <Checkbox label="Orbit" checked={cameraOrbit} onChange={(value) => { if (demoStateRef.current.active) orbitTouchedRef.current = true; setCameraOrbit(value); }} />
          <Slider label="Orbit Speed" value={cameraOrbitSpeed} {...orbitSpeedSliderRange} testId="orbit-speed-slider" onChange={(value) => { if (demoStateRef.current.active) orbitTouchedRef.current = true; setCameraOrbitSpeed(value); }} />
          <Checkbox label="Demo" checked={demoMode} testId="demo-mode-checkbox" onChange={setDemoMode} />
          <Checkbox label="Instant Demo" checked={instantDemo} testId="instant-demo-checkbox" onChange={setInstantDemo} />
          <Checkbox label="Lock View" checked={viewLocked} testId="view-lock-checkbox" onChange={setViewLocked} />
          <Slider label="Max FPS" value={frameCap} min={0} max={120} step={1} testId="frame-cap-slider" formatValue={(v) => (v <= 0 ? "Off" : String(Math.round(v)))} onChange={(v) => setFrameCap(Math.round(v))} />
        </ControlGroup>

        <AudioPanel
          capture={audioCapture}
          meters={audioMeters}
          panel={audioPanel}
          onCaptureToggle={() => {
            const controller = browserAudioControllerRef.current;
            if (!controller) return;
            if (audioCapture.status === "running" || audioCapture.status === "starting") {
              controller.stop();
            } else {
              void controller.start(audioCapture.activeDeviceId ?? undefined);
            }
          }}
          onInputChange={(deviceId) => { void browserAudioControllerRef.current?.start(deviceId); }}
          onChange={(next) => {
            audioPanelRef.current = next;
            setAudioPanel(next);
          }}
        />
        <MidiPanel
          status={midiStatus}
          inputs={midiInputs}
          activeInputId={midiActiveInputId}
          learningKey={midiLearningKey}
          onEnable={() => { void ensureMidiAccess(); }}
          onRefresh={() => {
            if (midiAccessRef.current) {
              refreshMidiInputs(midiAccessRef.current);
            } else {
              void ensureMidiAccess();
            }
          }}
          onInputChange={(inputId) => {
            midiActiveInputIdRef.current = inputId;
            setMidiActiveInputId(inputId);
          }}
        />
        <MotionAudioPanel
          enabled={motionAudioEnabled}
          muted={motionAudioMuted}
          volume={motionAudioVolume}
          state={motionAudioUiState}
          onToggle={() => { void toggleMotionAudio(); }}
          onMutedChange={setMotionAudioMuted}
          onVolumeChange={setMotionAudioVolume}
        />

      </aside>
      {!embedLaunch ? (
        <button
          type="button"
          className="panel-toggle"
          data-testid="panel-toggle"
          aria-label={panelOpen ? "Close menu" : "Open menu"}
          aria-expanded={panelOpen}
          title={panelOpen ? "Collapse controls (M)" : "Expand controls (M)"}
          aria-controls="control-panel"
          onClick={() => setPanelOpen((value) => !value)}
        >
          {panelOpen ? "✕" : "☰"}
        </button>
      ) : null}
      </main>
      </RandomizePrefsContext.Provider>
    </SliderModulationContext.Provider>
  );
}

function AudioPanel(props: {
  capture: BrowserAudioSnapshot;
  meters: Record<AudioBucket, number>;
  panel: AudioPanelState;
  onCaptureToggle: () => void;
  onInputChange: (deviceId: string) => void;
  onChange: (panel: AudioPanelState) => void;
}) {
  const modulation = useContext(SliderModulationContext);
  const captureLive = props.capture.status === "running";
  const selectedTarget = modulation?.sliderTargets.find(target => target.key === modulation.expandedKey) ?? null;
  const selectedTargetConfig = selectedTarget && modulation
    ? getSliderModulation(modulation.settings, selectedTarget.key, selectedTarget.min, selectedTarget.max)
    : null;
  const captureStarting = props.capture.status === "starting";
  const captureUnsupported = props.capture.status === "unsupported";
  const selectedInput = props.capture.activeDeviceId ?? props.capture.devices[0]?.id ?? "";
  const updateBucket = (bucket: AudioBucket, patch: Partial<AudioPanelState["buckets"][AudioBucket]>) => {
    props.onChange({
      ...props.panel,
      buckets: {
        ...props.panel.buckets,
        [bucket]: { ...props.panel.buckets[bucket], ...patch }
      }
    });
  };
  return (
    <details className="audio-panel control-group-collapsible" data-testid="audio-panel">
      <summary className="audio-panel-title">
        <span>Audio</span>
        <strong data-testid="audio-capture-status" data-state={props.capture.status}>
          {browserAudioStatusLabel(props.capture.status)}
        </strong>
      </summary>
      <div className="audio-capture-strip">
        <button
          className={captureLive ? "audio-capture-toggle active" : "audio-capture-toggle"}
          data-testid="audio-capture-toggle"
          type="button"
          disabled={captureStarting || captureUnsupported}
          onClick={props.onCaptureToggle}
        >
          {captureStarting
            ? "Starting…"
            : captureLive
              ? "Stop microphone"
              : props.capture.status === "denied" || props.capture.status === "error"
                ? "Try microphone"
                : captureUnsupported
                  ? "Microphone unavailable"
                  : "Start microphone"}
        </button>
        <span>Analyzed on this device</span>
      </div>
      {props.capture.error ? <div className="audio-input-error" data-testid="audio-input-error">{props.capture.error}</div> : null}
      {props.capture.devices.length > 0 ? (
        <label className="audio-input-row">
          <span>Input</span>
          <select
            className="audio-input-select"
            data-testid="audio-input-select"
            name="audio-input"
            value={selectedInput}
            disabled={!captureLive}
            onChange={(event) => props.onInputChange(event.currentTarget.value)}
          >
            {props.capture.devices.map((device) => (
              <option key={device.id} value={device.id}>
                {device.label}{device.isDefault ? " · default" : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="audio-enable-row">
        <span>Modulation</span>
        <input
          data-testid="audio-enabled"
          type="checkbox"
          checked={props.panel.enabled}
          onChange={(event) => props.onChange({ ...props.panel, enabled: event.currentTarget.checked })}
        />
      </label>
      <label className="audio-target-row">
        <span>Drive slider</span>
        <select
          className="audio-target-select"
          data-testid="audio-slider-target"
          aria-label="Slider driven by the microphone"
          value={modulation?.expandedKey ?? ""}
          onChange={(event) => modulation?.setExpandedKey(event.currentTarget.value || null)}
        >
          <option value="">Choose a slider…</option>
          {(modulation?.sliderTargets ?? []).map((target) => (
            <option key={target.key} value={target.key}>{target.label}</option>
          ))}
        </select>
      </label>
      {selectedTarget && selectedTargetConfig && modulation ? (
        <div className="audio-target-body">
          <SliderModulationBody
            modulationKey={selectedTarget.key}
            config={selectedTargetConfig}
            step={selectedTarget.step}
            midiStatus={modulation.midiStatus}
            midiLearning={modulation.midiLearningKey === selectedTarget.key}
            onChange={(config) => modulation.updateConfig(selectedTarget.key, config)}
            onMidiLearn={() => modulation.startMidiLearn(selectedTarget.key)}
            onMidiCancel={modulation.cancelMidiLearn}
          />
        </div>
      ) : null}
      <div className="audio-meter-grid">
        {audioBuckets.map((bucket) => (
          <div key={bucket} className="audio-meter" data-testid={`audio-meter-${bucket}`}>
            <span>{bucket}</span>
            <progress max={1} value={props.meters[bucket]} aria-label={`${bucket} level`} />
            <strong>{props.meters[bucket].toFixed(2)}</strong>
          </div>
        ))}
      </div>
      <div className="audio-bucket-controls">
        <div className="audio-bucket-row audio-bucket-header" aria-hidden="true">
          <span />
          <span>gain</span>
          <span>exp</span>
          <span>attack ms</span>
          <span>decay ms</span>
        </div>
        {audioBuckets.map((bucket) => (
          <div key={bucket} className="audio-bucket-row">
            <span>{bucket}</span>
            <DraftNumberInput
              data-testid={`audio-${bucket}-gain`}
              aria-label={`${bucket} gain`}
              name={inputName(`${bucket} gain`)}
              min={0}
              max={8}
              step={0.05}
              value={props.panel.buckets[bucket].gain}
              onChange={(value) => updateBucket(bucket, { gain: clamp(value, 0, 8) })}
            />
            <DraftNumberInput
              data-testid={`audio-${bucket}-exp`}
              aria-label={`${bucket} exponent`}
              name={inputName(`${bucket} exponent`)}
              min={0.1}
              max={8}
              step={0.05}
              value={props.panel.buckets[bucket].exponent}
              onChange={(value) => updateBucket(bucket, { exponent: clamp(value, 0.1, 8) })}
            />
            <DraftNumberInput
              data-testid={`audio-${bucket}-attack`}
              aria-label={`${bucket} attack`}
              name={inputName(`${bucket} attack`)}
              min={1}
              max={2000}
              step={1}
              value={props.panel.buckets[bucket].attackMs}
              onChange={(value) => updateBucket(bucket, { attackMs: clamp(value, 1, 2000) })}
            />
            <DraftNumberInput
              data-testid={`audio-${bucket}-decay`}
              aria-label={`${bucket} decay`}
              name={inputName(`${bucket} decay`)}
              min={1}
              max={2000}
              step={1}
              value={props.panel.buckets[bucket].decayMs}
              onChange={(value) => updateBucket(bucket, { decayMs: clamp(value, 1, 2000) })}
            />
          </div>
        ))}
      </div>
    </details>
  );
}

function browserAudioStatusLabel(status: BrowserAudioStatus): string {
  if (status === "running") return "Live";
  if (status === "starting") return "Starting";
  if (status === "denied") return "Blocked";
  if (status === "error") return "Error";
  if (status === "unsupported") return "Unavailable";
  return "Off";
}

function MotionAudioPanel(props: {
  enabled: boolean;
  muted: boolean;
  volume: number;
  state: MotionAudioState | null;
  onToggle: () => void;
  onMutedChange: (muted: boolean) => void;
  onVolumeChange: (volume: number) => void;
}) {
  const status = !props.enabled
    ? "Off"
    : props.state
      ? `${props.state.paused ? "Paused" : props.state.equilibrium ? "Equilibrium" : "Active"} · ${props.state.activeVoices}/${props.state.voiceCap} voices`
      : "Starting…";
  return (
    <details className="motion-audio-panel audio-panel control-group-collapsible" data-testid="motion-audio-panel">
      <summary className="motion-audio-title audio-panel-title">
        <span>Motion audio</span>
        <strong data-testid="motion-audio-status" data-state={props.enabled ? (props.state?.equilibrium ? "equilibrium" : "active") : "off"}>
          {status}
        </strong>
      </summary>
      <div className="audio-capture-strip">
        <button
          className={props.enabled ? "audio-capture-toggle active" : "audio-capture-toggle"}
          data-testid="motion-audio-toggle"
          type="button"
          onClick={props.onToggle}
        >
          {props.enabled ? "Stop motion audio" : "Start motion audio"}
        </button>
        <span>Synthesized from group motion</span>
      </div>
      <label className="audio-enable-row">
        <span>Mute</span>
        <input
          data-testid="motion-audio-mute"
          type="checkbox"
          checked={props.muted}
          onChange={(event) => props.onMutedChange(event.currentTarget.checked)}
        />
      </label>
      <label className="audio-target-row">
        <span>Volume</span>
        <input
          data-testid="motion-audio-volume"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={props.volume}
          onInput={(event) => props.onVolumeChange(Number(event.currentTarget.value))}
          onChange={(event) => props.onVolumeChange(Number(event.currentTarget.value))}
        />
        <output>{props.volume.toFixed(2)}</output>
      </label>
      <p>
        An ambient pad follows group activity; faster motion adds gentle pentatonic pulses, and settled
        motion crossfades into a calmer sustained harmony until motion rises past a separate exit
        threshold. Separate from microphone input and from simulation pause.
      </p>
    </details>
  );
}

function MidiPanel(props: {
  status: MidiPanelStatus;
  inputs: MidiInputInfo[];
  activeInputId: string;
  learningKey: string | null;
  onEnable: () => void;
  onRefresh: () => void;
  onInputChange: (inputId: string) => void;
}) {
  const [inputMenuOpen, setInputMenuOpen] = useState(false);
  const inputSelectDisabled = !props.status.enabled || props.inputs.length === 0;
  const activeInput = props.inputs.find((input) => input.id === props.activeInputId);
  const activeInputLabel = props.activeInputId === midiAllInputsId
    ? "All inputs"
    : activeInput
      ? midiInputLabel(activeInput)
      : props.activeInputId;
  // Title case to match the audio panel status labels (Live/Off/etc.).
  const statusLabel = props.learningKey ? "Learn" : props.status.enabled ? "On" : "Off";
  return (
    <details className="midi-panel control-group-collapsible" data-testid="midi-panel">
      <summary className="midi-panel-title">
        <span>MIDI</span>
        <strong>{statusLabel}</strong>
      </summary>
      <div className="midi-action-row">
        <button data-testid="midi-enable" type="button" disabled={!props.status.supported} onClick={props.onEnable}>Enable</button>
        <button data-testid="midi-refresh" type="button" disabled={!props.status.supported} onClick={props.onRefresh}>Refresh</button>
      </div>
      <div className="midi-input-row">
        <span>Input</span>
        <div className="midi-input-picker">
          <button
            className="midi-input-button"
            data-testid="midi-input-select"
            type="button"
            aria-haspopup="listbox"
            aria-expanded={inputMenuOpen}
            disabled={inputSelectDisabled}
            onClick={() => setInputMenuOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setInputMenuOpen(false);
            }}
          >
            <span>{props.status.enabled ? activeInputLabel : "Disabled"}</span>
          </button>
          {inputMenuOpen && !inputSelectDisabled ? (
            <div className="midi-input-menu" data-testid="midi-input-menu" role="listbox">
              <button
                className={props.activeInputId === midiAllInputsId ? "active" : ""}
                data-testid="midi-input-option-all"
                type="button"
                role="option"
                aria-selected={props.activeInputId === midiAllInputsId}
                onClick={() => {
                  props.onInputChange(midiAllInputsId);
                  setInputMenuOpen(false);
                }}
              >
                All inputs
              </button>
              {props.inputs.map((input) => (
                <button
                  key={input.id}
                  className={input.id === props.activeInputId ? "active" : ""}
                  data-testid={`midi-input-option-${inputName(input.id)}`}
                  type="button"
                  role="option"
                  aria-selected={input.id === props.activeInputId}
                  onClick={() => {
                    props.onInputChange(input.id);
                    setInputMenuOpen(false);
                  }}
                >
                  {midiInputLabel(input)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <input type="hidden" name="midi-input" value={props.activeInputId} />
      {props.status.error ? <div className="midi-input-error" data-testid="midi-input-error">{props.status.error}</div> : null}
      <div className="midi-frame-readout" data-testid="midi-last-message">
        {props.status.lastMessage ?? String(props.status.messageCount)}
      </div>
    </details>
  );
}

function midiInputLabel(input: MidiInputInfo): string {
  const detail = [
    input.state === "connected" ? "" : input.state,
    input.connection === "open" ? "" : input.connection
  ].filter(Boolean).join(" ");
  return detail ? `${input.name} ${detail}` : input.name;
}

function midiInputList(access: MidiAccessLike): MidiInputInfo[] {
  return Array.from(access.inputs.values()).map((input) => ({
    id: input.id,
    name: input.name || input.id,
    state: input.state ?? "connected",
    connection: input.connection ?? "open"
  })).sort((a, b) => a.name.localeCompare(b.name));
}

// Floating control hint. The popover renders into document.body so the control panel's
// scroll container cannot clip it near the bottom edge, and flips above the label when
// there is not enough room below. The always-present sr-only description keeps the
// slider's aria-describedby valid for assistive technology.
function useControlHint(hint: string | undefined) {
  const [anchor, setAnchor] = useState<{ left: number; top: number; above: boolean } | null>(null);
  const visibleRef = useRef(false);

  const show = useCallback((element: HTMLElement) => {
    if (!hint) return;
    const rect = element.getBoundingClientRect();
    const width = Math.min(260, window.innerWidth - 16);
    const above = window.innerHeight - rect.bottom < 120 && rect.top > 120;
    visibleRef.current = true;
    setAnchor({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      top: above ? rect.top - 6 : rect.bottom + 6,
      above
    });
  }, [hint]);

  const hide = useCallback(() => {
    visibleRef.current = false;
    setAnchor(null);
  }, []);

  useEffect(() => {
    if (!anchor) return;
    const close = () => hide();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor, hide]);

  return { anchor, show, hide, visibleRef };
}

function SliderHint(props: { text: string; anchor: { left: number; top: number; above: boolean } }) {
  return createPortal(
    <span
      role="tooltip"
      aria-hidden="true"
      className={`slider-hint${props.anchor.above ? " is-above" : ""}`}
      style={{ left: props.anchor.left, top: props.anchor.top }}
    >
      {props.text}
    </span>,
    document.body
  );
}

function SliderImpl(props: { label: string; value: number; min: number; max: number; step: number; curve?: number; testId?: string; formatValue?: (value: number) => string; limitNote?: string; onChange: (value: number) => void }) {
  const precision = stepPrecision(props.step);
  const inputId = useId();
  const curve = props.curve ?? 1;
  const modulation = useContext(SliderModulationContext);
  const modulationKey = props.testId ?? inputName(props.label);
  const modulationConfig = modulation ? getSliderModulation(modulation.settings, modulationKey, props.min, props.max) : null;
  const modulationExpanded = modulation?.expandedKey === modulationKey;
  // Audio activity and MIDI mappings may target a range that ignores the slider's pre-baked
  // min/max. Expand the effective range to cover those mappings so the slider track and the
  // clamping applied to audio/MIDI-driven values let the value reach the full mapped range.
  const { min: effectiveMin, max: effectiveMax } = effectiveSliderRange(
    props.min,
    props.max,
    props.value,
    modulationConfig
  );
  useEffect(() => {
    if (!modulation) return;
    modulation.register(modulationKey, {
      value: props.value,
      min: effectiveMin,
      max: effectiveMax,
      step: props.step,
      label: props.label,
      onChange: props.onChange
    });
    return () => modulation.register(modulationKey, null);
  }, [effectiveMax, effectiveMin, modulation, modulationKey, props.onChange, props.step, props.value]);
  const row = useRandomizeRow(
    props.label,
    "number",
    props.testId ?? inputName(props.label),
    () => props.onChange(randomCurvedValue(props.min, props.max, curve, props.step))
  );

  const hint = controlHint(props.label);
  const hintId = hint ? `hint-${modulationKey}` : undefined;
  const hintState = useControlHint(hint);
  const hintDescription = hint && hintId ? <span id={hintId} className="sr-only">{hint}</span> : null;
  const hintPopup = hint && hintState.anchor ? <SliderHint text={hint} anchor={hintState.anchor} /> : null;
  const label = (
    <span
      data-testid={`${modulationKey}-modulation-toggle`}
      className="slider-caption row-label"
      aria-describedby={hintId}
      tabIndex={0}
      onPointerEnter={(event) => hintState.show(event.currentTarget)}
      onPointerMove={(event) => {
        if (!hintState.visibleRef.current) hintState.show(event.currentTarget);
      }}
      onPointerLeave={(event) => {
        if (document.activeElement !== event.currentTarget) hintState.hide();
      }}
      onFocus={(event) => hintState.show(event.currentTarget)}
      onBlur={hintState.hide}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        modulation?.setExpandedKey(modulationExpanded ? null : modulationKey);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          modulation?.setExpandedKey(modulationExpanded ? null : modulationKey);
        } else if (event.key === "Escape") {
          hintState.hide();
        }
      }}
    >
      {props.label}
    </span>
  );

  const body = modulation && modulationConfig && modulationExpanded ? (
    <SliderModulationBody
      modulationKey={modulationKey}
      config={modulationConfig}
      step={props.step}
      midiStatus={modulation.midiStatus}
      midiLearning={modulation.midiLearningKey === modulationKey}
      onChange={(config) => modulation.updateConfig(modulationKey, config)}
      onMidiLearn={() => modulation.startMidiLearn(modulationKey)}
      onMidiCancel={modulation.cancelMidiLearn}
    />
  ) : null;

  const shellClassName = `slider-shell${modulationConfig && (hasEnabledSliderModulation(modulationConfig) || hasEnabledMidiMapping(modulationConfig.midi)) ? " is-modulated" : ""}`;
  const limitNote = props.limitNote ? (
    <p className="slider-limit-note" data-testid={props.testId ? `${props.testId}-limit` : undefined}>
      {props.limitNote}
    </p>
  ) : null;
  // Non-linear sliders drive a normalized 0..1 position through a power curve, giving fine
  // resolution at the low end where the useful values live (cutoff, speed thresholds).
  if (curve !== 1) {
    const pos = sliderValueToPos(props.value, effectiveMin, effectiveMax, curve);
    const apply = (raw: number) => props.onChange(sliderPosToValue(raw, effectiveMin, effectiveMax, curve));
    return (
      <div className={shellClassName}>
        <div className={`control-row${row ? " has-randomize" : ""}`}>
          <div className="row-head">
            <RandomizeInclude row={row} />
            {label}
          </div>
          <input
            id={inputId}
            data-testid={props.testId}
            aria-label={props.label}
            aria-describedby={hintId}
            name={inputName(props.label)}
            type="range"
            value={pos}
            min={0}
            max={1}
            step={0.002}
            onInput={(event) => apply(Number(event.currentTarget.value))}
            onChange={(event) => apply(Number(event.currentTarget.value))}
          />
          <SliderValueInput
            label={props.label}
            value={props.value}
            formatValue={props.formatValue}
            testId={props.testId}
            onChange={props.onChange}
          />
          <RandomizeButton row={row} />
        </div>
        {hintDescription}
        {hintPopup}
        {limitNote}
        {body}
      </div>
    );
  }
  return (
    <div className={shellClassName}>
      <div className={`control-row${row ? " has-randomize" : ""}`}>
        <div className="row-head">
          <RandomizeInclude row={row} />
          {label}
        </div>
        <input
          id={inputId}
          data-testid={props.testId}
          aria-label={props.label}
          aria-describedby={hintId}
          name={inputName(props.label)}
          type="range"
          value={props.value}
          min={effectiveMin}
          max={effectiveMax}
          step={props.step}
          onInput={(event) => props.onChange(Number(event.currentTarget.value))}
          onChange={(event) => props.onChange(Number(event.currentTarget.value))}
        />
        <SliderValueInput
          label={props.label}
          value={props.value}
          formatValue={props.formatValue}
          testId={props.testId}
          onChange={props.onChange}
        />
        <RandomizeButton row={row} />
      </div>
      {hintDescription}
      {hintPopup}
      {limitNote}
      {body}
    </div>
  );
}

// Editable numeric companion to the slider track. The slider range is only a dragging aid:
// any finite typed value is committed as-is, so values outside the track range work. The value
// is shown compactly (12 significant digits) when not focused, and as a plain draft while editing.
function SliderValueInput(props: {
  label: string;
  value: number;
  testId?: string;
  formatValue?: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const display = draft ?? (props.formatValue
    ? props.formatValue(props.value)
    : formatSliderNumber(props.value));
  const commit = () => {
    if (draft === null) return;
    const next = Number(draft);
    if (draft.trim() !== "" && Number.isFinite(next)) {
      props.onChange(next);
    }
    setDraft(null);
  };
  return (
    <input
      className="slider-number-input"
      data-testid={props.testId ? `${props.testId}-value` : undefined}
      aria-label={`${props.label} value`}
      name={`${inputName(props.label)}-value`}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      value={display}
      title={props.formatValue ? props.formatValue(props.value) : undefined}
      onFocus={() => setDraft(formatSliderNumber(props.value))}
      onChange={(event) => {
        const raw = event.currentTarget.value;
        setDraft(raw);
        const next = Number(raw);
        if (raw.trim() !== "" && Number.isFinite(next)) {
          props.onChange(next);
        }
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function SliderModulationBody(props: {
  modulationKey: string;
  config: SliderModulationConfig;
  step: number;
  midiStatus: MidiPanelStatus;
  midiLearning: boolean;
  onChange: (config: SliderModulationConfig) => void;
  onMidiLearn: () => void;
  onMidiCancel: () => void;
}) {
  const precision = Math.max(0, Math.min(6, stepPrecision(props.step)));
  const setBucket = (bucket: AudioBucket, patch: Partial<SliderModulationConfig["buckets"][AudioBucket]>) => {
    props.onChange({
      ...props.config,
      buckets: {
        ...props.config.buckets,
        [bucket]: { ...props.config.buckets[bucket], ...patch }
      }
    });
  };
  const updateRange = (patch: Partial<Pick<SliderModulationConfig, "min" | "max">>) => {
    props.onChange({
      ...props.config,
      ...patch
    });
  };
  const setMidiEnabled = (enabled: boolean) => {
    props.onChange({
      ...props.config,
      midi: {
        enabled,
        min: props.config.midi?.min ?? props.config.min,
        max: props.config.midi?.max ?? props.config.max,
        control: props.config.midi?.control ?? null
      }
    });
  };
  const updateMidiRange = (patch: Partial<Pick<NonNullable<SliderModulationConfig["midi"]>, "min" | "max">>) => {
    props.onChange({
      ...props.config,
      midi: {
        enabled: props.config.midi?.enabled ?? false,
        min: patch.min ?? props.config.midi?.min ?? props.config.min,
        max: patch.max ?? props.config.midi?.max ?? props.config.max,
        control: props.config.midi?.control ?? null
      }
    });
  };
  const clearMidi = () => {
    if (props.midiLearning) props.onMidiCancel();
    props.onChange({
      ...props.config,
      midi: {
        enabled: false,
        min: props.config.midi?.min ?? props.config.min,
        max: props.config.midi?.max ?? props.config.max,
        control: null
      }
    });
  };
  const midiMapped = hasEnabledMidiMapping(props.config.midi);
  const midiMin = props.config.midi?.min ?? props.config.min;
  const midiMax = props.config.midi?.max ?? props.config.max;
  return (
    <div className="slider-modulation-body" data-testid={`${props.modulationKey}-modulation-body`}>
      <div className="slider-modulation-row">
        {audioBuckets.map((bucket) => (
          <input
            key={bucket}
            data-testid={`${props.modulationKey}-${bucket}-mod`}
            aria-label={`${bucket} modulation`}
            type="checkbox"
            checked={props.config.buckets[bucket].enabled}
            onChange={(event) => setBucket(bucket, { enabled: event.currentTarget.checked })}
          />
        ))}
        <DraftNumberInput
          data-testid={`${props.modulationKey}-mod-min`}
          aria-label="modulation min"
          step={props.step}
          precision={precision}
          value={props.config.min}
          onChange={(value) => updateRange({ min: value })}
        />
        <DraftNumberInput
          data-testid={`${props.modulationKey}-mod-max`}
          aria-label="modulation max"
          step={props.step}
          precision={precision}
          value={props.config.max}
          onChange={(value) => updateRange({ max: value })}
        />
      </div>
      <div className="slider-modulation-row gain-row">
        {audioBuckets.map((bucket) => (
          <DraftNumberInput
            key={bucket}
            data-testid={`${props.modulationKey}-${bucket}-gain`}
            aria-label={`${bucket} gain multiplier`}
            min={0}
            max={16}
            step={0.05}
            value={props.config.buckets[bucket].gain}
            onChange={(value) => setBucket(bucket, { gain: clamp(value, 0, 16) })}
          />
        ))}
      </div>
      <div className="slider-midi-row">
        <span>MIDI</span>
        <button
          data-testid={`${props.modulationKey}-midi-learn`}
          type="button"
          disabled={!props.midiStatus.supported}
          onClick={props.midiLearning ? props.onMidiCancel : props.onMidiLearn}
        >
          {props.midiLearning ? "Cancel" : midiMapped ? "Relearn" : "Learn"}
        </button>
        <button
          data-testid={`${props.modulationKey}-midi-clear`}
          type="button"
          disabled={!props.config.midi?.control}
          onClick={clearMidi}
        >
          Clear
        </button>
        <label>
          <input
            data-testid={`${props.modulationKey}-midi-enabled`}
            type="checkbox"
            checked={props.config.midi?.enabled === true}
            disabled={!props.config.midi?.control}
            onChange={(event) => setMidiEnabled(event.currentTarget.checked)}
          />
          <span>On</span>
        </label>
        <DraftNumberInput
          className="midi-range-min"
          data-testid={`${props.modulationKey}-midi-min`}
          aria-label="MIDI min"
          step={props.step}
          precision={precision}
          value={midiMin}
          onChange={(value) => updateMidiRange({ min: value })}
        />
        <DraftNumberInput
          className="midi-range-max"
          data-testid={`${props.modulationKey}-midi-max`}
          aria-label="MIDI max"
          step={props.step}
          precision={precision}
          value={midiMax}
          onChange={(value) => updateMidiRange({ max: value })}
        />
        <output data-testid={`${props.modulationKey}-midi-mapping`}>
          {props.midiLearning ? "Listening" : midiControlLabel(props.config.midi?.control)}
        </output>
      </div>
    </div>
  );
}

function ControlGroup(props: { title: string; children: ReactNode }) {
  const prefs = useContext(RandomizePrefsContext);
  const entriesRef = useRef(new Map<string, () => void>());
  const register = useCallback((key: string, randomize: () => void) => {
    entriesRef.current.set(key, randomize);
    return () => {
      if (entriesRef.current.get(key) === randomize) entriesRef.current.delete(key);
    };
  }, []);
  const section = useMemo<RandomizeSectionContextValue>(() => ({
    id: props.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    register
  }), [props.title, register]);
  const randomizeSection = () => {
    for (const [key, randomize] of entriesRef.current) {
      if (!prefs || prefs.isIncluded(key)) randomize();
    }
  };
  return (
    <RandomizeSectionContext.Provider value={section}>
      <details className="control-group control-group-collapsible">
        <summary className="control-group-title">
          {props.title}
          <button
            type="button"
            className="section-randomize"
            data-testid={`randomize-section-${section.id}`}
            title="Randomize the included values in this section"
            aria-label="Randomize the included values in this section"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              randomizeSection();
            }}
          >
            <RandomizeIcon />
          </button>
        </summary>
        {props.children}
      </details>
    </RandomizeSectionContext.Provider>
  );
}

type RandomizeRow = {
  key: string;
  label: string;
  included: boolean;
  setIncluded: (included: boolean) => void;
  randomize: () => void;
};

function useRandomizeRow(
  label: string,
  kind: "number" | "select" | "boolean" | "color",
  controlKey: string,
  randomize: () => void,
  enabled = true
): RandomizeRow | null {
  const section = useContext(RandomizeSectionContext);
  const prefs = useContext(RandomizePrefsContext);
  const randomizeRef = useRef(randomize);
  randomizeRef.current = randomize;
  const stableRandomize = useCallback(() => randomizeRef.current(), []);
  const key = section && enabled ? `${section.id}/${kind}/${controlKey}` : null;
  useEffect(() => {
    if (!section || !key) return;
    return section.register(key, stableRandomize);
  }, [key, section, stableRandomize]);
  if (!section || !key || !prefs) return null;
  return {
    key,
    label,
    included: prefs.isIncluded(key),
    setIncluded: (included) => prefs.setIncluded(key, included),
    randomize: stableRandomize
  };
}

function RandomizeInclude(props: { row: RandomizeRow | null }) {
  if (!props.row) return null;
  return (
    <input
      className="randomize-include"
      data-testid={`${props.row.key}-include`}
      type="checkbox"
      checked={props.row.included}
      aria-label={`Include ${props.row.label} when randomizing this section`}
      title="Include in section randomize"
      onChange={(event) => props.row?.setIncluded(event.currentTarget.checked)}
    />
  );
}

function RandomizeIcon() {
  return (
    <svg className="randomize-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="1.6" y="1.6" width="12.8" height="12.8" rx="3" />
      <circle cx="5.2" cy="5.2" r="1.1" />
      <circle cx="10.8" cy="5.2" r="1.1" />
      <circle cx="8" cy="8" r="1.1" />
      <circle cx="5.2" cy="10.8" r="1.1" />
      <circle cx="10.8" cy="10.8" r="1.1" />
    </svg>
  );
}

function RandomizeButton(props: { row: RandomizeRow | null }) {
  if (!props.row) return null;
  return (
    <button
      type="button"
      className="randomize-value"
      data-testid={`${props.row.key}-randomize`}
      aria-label={`Randomize ${props.row.label}`}
      title={`Randomize ${props.row.label}`}
      onClick={() => props.row?.randomize()}
    >
      <RandomizeIcon />
    </button>
  );
}

function ParticleBlendSelect(props: { value: RenderControls["particleBlendMode"]; onChange: (value: RenderControls["particleBlendMode"]) => void }) {
  const inputId = useId();
  const row = useRandomizeRow("Blend", "select", "particle-blend", () => props.onChange(pickRandomOption(blendModeOptions, props.value)));
  return (
    <div className={`control-row${row ? " has-randomize" : ""}`}>
      <div className="row-head">
        <RandomizeInclude row={row} />
        <label className="row-label" htmlFor={inputId} title={controlHint("Blend")}>Blend</label>
      </div>
      <select id={inputId} data-testid="particle-blend-select" name="particle-blend" value={props.value} onChange={(event) => props.onChange(event.target.value as RenderControls["particleBlendMode"])}>
        <option value="additive">Additive</option>
        <option value="alpha">Alpha</option>
        <option value="opaque">Opaque</option>
      </select>
      <output />
      <RandomizeButton row={row} />
    </div>
  );
}

function ParticleColorModeSelect(props: { value: RenderControls["particleColorMode"]; onChange: (value: RenderControls["particleColorMode"]) => void }) {
  const inputId = useId();
  const row = useRandomizeRow("Particle Color Mode", "select", "particle-color-mode", () => props.onChange(pickRandomOption(particleColorModes, props.value)));
  return (
    <div className={`control-row${row ? " has-randomize" : ""}`}>
      <div className="row-head">
        <RandomizeInclude row={row} />
        <label className="row-label" htmlFor={inputId} title={controlHint("Particle Color Mode")}>Particle Color Mode</label>
      </div>
      <select id={inputId} data-testid="particle-color-mode-select" name="particle-color-mode" value={props.value} onChange={(event) => props.onChange(event.target.value as RenderControls["particleColorMode"])}>
        {particleColorSweep.map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
        <optgroup label="Gradient (standalone)">
          <option value="gradient-inferno">Gradient Inferno</option>
          <option value="gradient-magma">Gradient Magma</option>
          <option value="gradient-viridis">Gradient Viridis</option>
          <option value="gradient-turbo">Gradient Turbo</option>
          <option value="gradient-rainbow">Gradient Rainbow</option>
          <option value="gradient-spectral">Gradient Spectral</option>
          <option value="gradient-plasma">Gradient Plasma</option>
          <option value="gradient-cosmic">Gradient Cosmic</option>
          <option value="gradient-ice">Gradient Ice</option>
          <option value="gradient-ember">Gradient Ember</option>
        </optgroup>
      </select>
      <output />
      <RandomizeButton row={row} />
    </div>
  );
}

function ColorFieldImpl(props: { label: string; value: string; onChange: (value: string) => void }) {
  const inputId = useId();
  const row = useRandomizeRow(props.label, "color", inputName(props.label), () => props.onChange(randomHexColor()));
  return (
    <div className={`control-row color-row${row ? " has-randomize" : ""}`}>
      <div className="row-head">
        <RandomizeInclude row={row} />
        <label className="row-label" htmlFor={inputId} title={controlHint(props.label)}>{props.label}</label>
      </div>
      <input
        id={inputId}
        name={inputName(props.label)}
        type="color"
        value={props.value}
        onInput={(event) => props.onChange(event.currentTarget.value)}
        onChange={(event) => props.onChange(event.currentTarget.value)}
      />
      <output>{props.value}</output>
      <RandomizeButton row={row} />
    </div>
  );
}

// Stepped slider that walks through a mode's option list, one option per integer step. It is the
// single control for these modes and also lets them be driven by audio/MIDI modulation, which a
// plain <select> cannot do.
function ModeSliderImpl(props: { label: string; value: string; options: [string, string][]; testId?: string; onChange: (value: string) => void }) {
  const clampIndex = (raw: number) => Math.min(props.options.length - 1, Math.max(0, Math.round(raw)));
  const currentIndex = props.options.findIndex(([value]) => value === props.value);
  return (
    <Slider
      label={props.label}
      value={currentIndex < 0 ? 0 : currentIndex}
      min={0}
      max={Math.max(0, props.options.length - 1)}
      step={1}
      testId={props.testId}
      formatValue={(value) => props.options[clampIndex(value)]?.[1] ?? ""}
      onChange={(value) => props.onChange(props.options[clampIndex(value)][0])}
    />
  );
}

function Checkbox(props: { label: string; checked: boolean; testId?: string; onChange: (checked: boolean) => void }) {
  const inputId = useId();
  const row = useRandomizeRow(props.label, "boolean", props.testId ?? inputName(props.label), () => props.onChange(!props.checked));
  return (
    <div className={`control-row checkbox-row${row ? " has-randomize" : ""}`}>
      <div className="row-head">
        <RandomizeInclude row={row} />
        <label className="row-label" htmlFor={inputId} title={controlHint(props.label)}>{props.label}</label>
      </div>
      <input id={inputId} data-testid={props.testId} name={inputName(props.label)} type="checkbox" checked={props.checked} onChange={(event) => props.onChange(event.target.checked)} />
      <output>{props.checked ? "On" : "Off"}</output>
      <RandomizeButton row={row} />
    </div>
  );
}

function PresetSelect(props: {
  value: string;
  settings: SavedSettingsPreset[];
  customPresets: SavedSettingsPreset[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="control-row">
      <span title={controlHint("Preset")}>Preset</span>
      <select data-testid="preset-select" name="preset" value={props.value} onChange={(event) => props.onChange(event.target.value)}>
        {props.settings.map((preset) => (
          <option key={preset.id} value={preset.id}>{preset.name}</option>
        ))}
        {props.customPresets.length > 0 && (
          <optgroup label="My presets">
            {props.customPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
          </optgroup>
        )}
      </select>
      <output />
    </label>
  );
}

function NumberField(props: {
  label: string;
  value: number;
  readOnly?: boolean;
  testId: string;
  min?: number;
  max?: number;
  step?: number;
  randomizeMin?: number;
  randomizeMax?: number;
  onChange?: (value: number) => void;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState(String(props.value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(String(props.value));
    }
  }, [editing, props.value]);

  const commit = () => {
    setEditing(false);
    const next = Number(draft);
    if (Number.isFinite(next)) {
      props.onChange?.(next);
    } else {
      setDraft(String(props.value));
    }
  };
  const updateDraft = (value: string) => {
    setDraft(value);
    const next = Number(value);
    if (!props.readOnly && Number.isFinite(next)) {
      props.onChange?.(next);
    }
  };
  const randomizeMin = props.randomizeMin ?? props.min;
  const randomizeMax = props.randomizeMax ?? props.max;
  const randomizeEnabled = !props.readOnly && Boolean(props.onChange) && randomizeMin !== undefined && randomizeMax !== undefined;
  const row = useRandomizeRow(props.label, "number", props.testId, () => {
    if (randomizeMin === undefined || randomizeMax === undefined) return;
    const next = randomNumericValue(randomizeMin, randomizeMax, props.step ?? 0);
    setDraft(String(next));
    props.onChange?.(next);
  }, randomizeEnabled);

  return (
    <div className={`control-row${row ? " has-randomize" : ""}`}>
      <div className="row-head">
        <RandomizeInclude row={row} />
        <label className="row-label" htmlFor={inputId} title={controlHint(props.label)}>{props.label}</label>
      </div>
      <input
        id={inputId}
        data-testid={props.testId}
        name={inputName(props.label)}
        type="number"
        value={draft}
        readOnly={props.readOnly}
        min={props.min}
        max={props.max}
        step={props.step}
        onFocus={() => setEditing(true)}
        onChange={(event) => updateDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setEditing(false);
            setDraft(String(props.value));
            event.currentTarget.blur();
          }
        }}
      />
      <RandomizeButton row={row} />
    </div>
  );
}

function DraftNumberInput(props: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  name?: string;
  className?: string;
  "data-testid"?: string;
  "aria-label"?: string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(formatDraftNumber(props.value, props.precision));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(formatDraftNumber(props.value, props.precision));
  }, [editing, props.precision, props.value]);

  const updateDraft = (value: string) => {
    setDraft(value);
    if (isPartialNumberDraft(value)) return;
    const next = Number(value);
    if (Number.isFinite(next)) props.onChange(next);
  };
  const commit = () => {
    setEditing(false);
    if (isPartialNumberDraft(draft)) {
      setDraft(formatDraftNumber(props.value, props.precision));
      return;
    }
    const next = Number(draft);
    if (Number.isFinite(next)) {
      props.onChange(next);
      setDraft(formatDraftNumber(next, props.precision));
    } else {
      setDraft(formatDraftNumber(props.value, props.precision));
    }
  };

  return (
    <input
      className={props.className}
      data-testid={props["data-testid"]}
      aria-label={props["aria-label"]}
      name={props.name}
      type="number"
      min={props.min}
      max={props.max}
      step={props.step}
      value={draft}
      onFocus={() => setEditing(true)}
      onChange={(event) => updateDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          setEditing(false);
          setDraft(formatDraftNumber(props.value, props.precision));
          event.currentTarget.blur();
        }
      }}
    />
  );
}

// Memoized control widgets: a value-based comparator so a diagnostics/meter-driven App
// re-render skips every control whose value is unchanged (no panel reconcile while the menu
// is open). onChange identity is intentionally ignored — the closures use functional
// setControls/updateLiveConfig so a "stale" closure still applies the right update.
const Slider = memo(
  SliderImpl,
  (a, b) =>
    a.value === b.value &&
    a.min === b.min &&
    a.max === b.max &&
    a.step === b.step &&
    a.curve === b.curve &&
    a.label === b.label &&
    a.limitNote === b.limitNote
);
const ColorField = memo(ColorFieldImpl, (a, b) => a.value === b.value && a.label === b.label);
const ModeSlider = memo(ModeSliderImpl, (a, b) => a.value === b.value && a.label === b.label);

function inputName(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function formatSliderNumber(value: number): string {
  if (!Number.isFinite(value)) return "";
  // 12 significant digits is enough to round away float noise from range dragging while still
  // preserving values typed beyond the slider's step precision.
  return String(Number(value.toPrecision(12)));
}

// WebGPU startup failures are terminal: retrying cannot succeed until the browser has a GPU
// adapter/device, so the render loop stops instead of spamming the console every frame.
function isTerminalWebGpuError(message: string): boolean {
  return /navigator\.gpu unavailable|No WebGPU adapter|No WebGPU canvas context|No WebGPU device|WebGPU (?:is )?(?:unavailable|not supported)/i.test(message);
}

function terminalWebGpuMessage(message: string): string {
  return `WebGPU is unavailable in this browser, so the simulation cannot start. Enable hardware acceleration or use a WebGPU-capable browser, then reload. (${message})`;
}

function trailRadiusLimitNote(config: LiveGpu3dConfig): string | undefined {
  const reachable = maxSupportedTrailRadius(config);
  if (config.depositRadius <= reachable + 1e-9) return undefined;
  return `Runtime deposit taps limit this radius to ${formatSliderNumber(reachable)}.`;
}

function formatDraftNumber(value: number, precision?: number): string {
  if (!Number.isFinite(value)) return "";
  return precision === undefined ? String(value) : value.toFixed(precision);
}

function isPartialNumberDraft(value: string): boolean {
  const trimmed = value.trim();
  return trimmed === "" || trimmed === "-" || trimmed === "+" || trimmed === "." || trimmed === "-." || trimmed === "+.";
}

type FullscreenTarget = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

function getFullscreenElement(): Element | null {
  const fullscreenDocument = document as FullscreenDocument;
  return fullscreenDocument.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement ?? null;
}

function getRequestFullscreen(target: HTMLElement | null): (() => Promise<void> | void) | undefined {
  const fullscreenTarget = target as FullscreenTarget | null;
  if (!fullscreenTarget) return undefined;
  const requestFullscreen = fullscreenTarget.requestFullscreen ?? fullscreenTarget.webkitRequestFullscreen;
  return requestFullscreen ? () => requestFullscreen.call(fullscreenTarget) : undefined;
}

function getExitFullscreen(): (() => Promise<void> | void) | undefined {
  const fullscreenDocument = document as FullscreenDocument;
  const exitFullscreen = fullscreenDocument.exitFullscreen ?? fullscreenDocument.webkitExitFullscreen;
  return exitFullscreen ? () => exitFullscreen.call(fullscreenDocument) : undefined;
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
}

// Drives cameraRef directly toward the tracked centroid. Look = aim (pan), Follow = distance.
// Sets target* equal to value* so the downstream damp in smoothedRenderControls is a no-op.
function applyTrackingToCamera(
  camera: OrbitCamera,
  tracker: SwimmerTracker,
  tracking: TrackingControls,
  springs: { panX: Spring; panY: Spring; distance: Spring },
  aspect: number,
  dt: number
): void {
  const state = tracker.state;
  if (!state.active || (!tracking.follow && !tracking.look)) return;
  const anchor: Vec3 = [state.centroid[0], state.centroid[1] + tracking.followHeight, state.centroid[2]];
  const camMath: CameraMath3d = { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance, aspect };
  if (tracking.look) {
    const view = worldToCamera(anchor, camMath); // centered when pan = -view
    springs.panX.value = camera.panX;
    springs.panY.value = camera.panY;
    springStep(springs.panX, clamp(-view[0], minCameraPan, maxCameraPan), 1 / tracking.lookSpeed, tracking.lookSmoothing, dt);
    springStep(springs.panY, clamp(-view[1], minCameraPan, maxCameraPan), 1 / tracking.lookSpeed, tracking.lookSmoothing, dt);
    camera.panX = springs.panX.value;
    camera.panY = springs.panY.value;
    camera.targetPanX = camera.panX;
    camera.targetPanY = camera.panY;
  }
  if (tracking.follow) {
    springs.distance.value = camera.distance;
    springStep(springs.distance, clampCameraDistance(tracking.followDistance), 1 / tracking.followSpeed, tracking.followSmoothing, dt);
    camera.distance = springs.distance.value;
    camera.targetDistance = camera.distance;
  }
}

function smoothedRenderControls(controls: RenderControls, camera: OrbitCamera): RenderControls {
  camera.yaw = dampAngle(camera.yaw, camera.targetYaw, 0.26);
  camera.pitch = damp(camera.pitch, camera.targetPitch, 0.26);
  camera.distance = damp(camera.distance, camera.targetDistance, 0.22);
  camera.panX = damp(camera.panX, camera.targetPanX, 0.28);
  camera.panY = damp(camera.panY, camera.targetPanY, 0.28);
  camera.fov = damp(camera.fov, camera.targetFov, 0.18);
  return {
    ...controls,
    fov: camera.fov,
    cameraYaw: camera.yaw,
    cameraPitch: camera.pitch,
    cameraDistance: camera.distance,
    cameraPanX: camera.panX,
    cameraPanY: camera.panY
  };
}

function publishUiDiagnostics(callback: () => void, lastPublished: { current: number }): void {
  const now = performance.now();
  // ~3 Hz HUD refresh: enough for live readouts, but it roughly halves the per-second control-panel
  // React reconciles vs 180ms when the panel is open (and it's already gated off when hidden).
  if (now - lastPublished.current < 300) return;
  lastPublished.current = now;
  callback();
}

function publishFps(stats: { lastTime: number; frames: number; value: number }, callback: (fps: number) => void): void {
  const now = performance.now();
  if (stats.lastTime === 0) {
    stats.lastTime = now;
    return;
  }
  stats.frames += 1;
  const elapsed = now - stats.lastTime;
  if (elapsed < 500) return;
  stats.value = stats.frames * 1000 / elapsed;
  stats.frames = 0;
  stats.lastTime = now;
  callback(stats.value);
}

function liveVertexCount(diagnostics: LiveGpu3dDiagnostics | null, config: LiveGpu3dConfig): number {
  const particleCount = diagnostics?.particleCount ?? config.particleCount;
  if (diagnostics?.effectiveRenderLayer === "debug-voxels") {
    return diagnostics.voxelCount * 6;
  }
  return particleCount * 4;
}

function formatCount(value: number): string {
  if (!Number.isFinite(value)) return "...";
  return Math.max(0, Math.round(value)).toLocaleString("en-US");
}

function liveWebGpuConformance(live: LiveGpu3dDiagnostics | null): boolean {
  if (!live) return false;
  const renderModeOk =
    live.renderMode === "volume-raymarch+particle-splats" ||
    live.renderMode === "particle-splats" ||
    live.renderMode === "volume-density-raymarch";
  const fieldStatsOk = live.renderMode === "particle-splats" || live.fieldStats.nonzeroVoxels > 0;
  return live.renderer === "webgpu-live-3d" &&
    renderModeOk &&
    live.depositMode === "particle-atomic-fixed-point" &&
    live.timestep > 0 &&
    fieldStatsOk &&
    live.ruleEvidence.nonzero &&
    live.ruleEvidence.cohortDependent;
}

function snapshotRenderControls(controls: RenderControls, camera: OrbitCamera): RenderControls {
  return {
    ...controls,
    cameraYaw: camera.targetYaw,
    cameraPitch: camera.targetPitch,
    cameraDistance: camera.targetDistance,
    cameraPanX: camera.targetPanX,
    cameraPanY: camera.targetPanY,
    fov: camera.targetFov
  };
}

function buildSavedSettingsPreset(
  name: string,
  presetId: string,
  displayMode: DisplayMode,
  controls: RenderControls,
  liveConfig: LiveGpu3dConfig,
  ui: SavedUiState,
  audio: SavedAudioState,
  existing?: SavedSettingsPreset
): SavedSettingsPreset {
  const now = new Date().toISOString();
  const normalizedControls = normalizeRenderControlsForDisplayMode(
    displayMode,
    renderControlsWithModulationRangeOverrides(sanitizeRenderControls(controls), controls, audio.sliders)
  );
  return {
    version: 2,
    id: existing?.id ?? makeSettingsId(),
    name: sanitizePresetName(name, "Preset"),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    presetId,
    displayMode,
    controls: normalizedControls,
    liveConfig: sanitizeLiveConfig(liveConfig),
    ui: sanitizeSavedUiState(ui),
    audio: sanitizeSavedAudioState(audio)
  };
}

function buildSavedAudioState(value: { panel: AudioPanelState; sliders: SliderModulationSettings }): SavedAudioState {
  return sanitizeSavedAudioState(value);
}

function renderControlsWithModulationRangeOverrides(
  controls: RenderControls,
  source: RenderControls,
  settings: SliderModulationSettings
): RenderControls {
  let next = controls;
  for (const [sliderKey, controlKey] of Object.entries(renderControlSliderTargets)) {
    const config = settings[sliderKey];
    if (!config || (!hasEnabledSliderModulation(config) && !hasEnabledMidiMapping(config.midi))) continue;
    const currentValue = controls[controlKey];
    if (typeof currentValue !== "number") continue;
    const rawValue = finiteNumber(source[controlKey], currentValue);
    if (rawValue === currentValue) continue;
    if (next === controls) next = { ...controls };
    (next as unknown as Record<keyof RenderControls, unknown>)[controlKey] = rawValue;
  }
  return next;
}

function buildSavedUiState(value: {
  playing: boolean;
  overlay: boolean;
  showWorldObjects: boolean;
  motionAudioMuted: boolean;
  motionAudioVolume: number;
  demoMode: boolean;
  frameCap: number;
  cameraOrbitEnabled: boolean;
  cameraOrbitSpeed: number;
  timelineEnabled: boolean;
  timeline: TimelineState;
  trackingControls: TrackingControls;
}): SavedUiState {
  return sanitizeSavedUiState({
    playing: value.playing,
    overlay: value.overlay,
    viewLocked: false,
    showWorldObjects: value.showWorldObjects,
    motionAudio: { muted: value.motionAudioMuted, volume: value.motionAudioVolume },
    demoMode: value.demoMode,
    frameCap: value.frameCap,
    cameraOrbit: {
      enabled: value.cameraOrbitEnabled,
      speed: value.cameraOrbitSpeed
    },
    timeline: {
      enabled: value.timelineEnabled,
      state: value.timeline
    },
    trackingControls: value.trackingControls
  });
}

// Performance captures are local browser downloads. The public app has no recording backend.
async function savePerformanceFile(filename: string, blob: Blob): Promise<string | null> {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  return filename;
}

function savePerformanceRecording(recording: AutomationRecording): Promise<string | null> {
  const blob = new Blob([JSON.stringify(recording)], { type: "application/json" });
  return savePerformanceFile(`performance_${recording.frames.length}f.lifesim-recording.json`, blob);
}

// Pairs with the recording JSON above (same frame-count stem) so the two files are obviously a
// set; feed the audio file to tools/hdr-export via --audio to mux it onto the offline HDR render.
function savePerformanceAudio(audio: PerformanceAudioRecording, frameCount: number): Promise<string | null> {
  return savePerformanceFile(`performance_${frameCount}f.audio.${audioExtensionFor(audio.mimeType)}`, audio.blob);
}

const customPresetPrefix = "3d-life-sim.preset.";

function loadCustomPresets(): SavedSettingsPreset[] {
  const presets: SavedSettingsPreset[] = [];
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(customPresetPrefix)) continue;
      try {
        const preset = settingsPresetFromJson(window.localStorage.getItem(key) ?? "", "Preset");
        if (customPresetPrefix + preset.id === key) presets.push(preset);
      } catch { /* Ignore a damaged entry without hiding other presets. */ }
    }
  } catch { /* Storage can be disabled. File presets still work. */ }
  return presets.sort((a, b) => a.name.localeCompare(b.name));
}

function loadHmrRecoverySnapshot(): HmrRecoverySnapshot | null {
  // Explicit links (?preset=/?settings=) and automation/embed launches own the boot state; a
  // recent sessionStorage copy must not override them in the same tab.
  if (!autoSaveLaunchPolicy(window.location.search).restore) return null;
  try {
    const raw = window.sessionStorage.getItem(hmrRecoveryStorageKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1) return null;
    const savedAt = typeof value.savedAt === "number" ? value.savedAt : 0;
    if (Date.now() - savedAt > hmrRecoveryMaxAgeMs) return null;
    const settings = settingsPresetFromUnknown(value.settings, "HMR recovery");
    if (!settings) return null;
    return {
      version: 1,
      savedAt,
      settings,
      instantDemo: typeof value.instantDemo === "boolean" ? value.instantDemo : false,
      viewLocked: typeof value.viewLocked === "boolean" ? value.viewLocked : false,
      panelOpen: typeof value.panelOpen === "boolean" ? value.panelOpen : true,
      selectedSettingsId: typeof value.selectedSettingsId === "string" ? value.selectedSettingsId : "",
      selectedBuiltInPresetId: typeof value.selectedBuiltInPresetId === "string"
        ? value.selectedBuiltInPresetId
        : defaultCuratedPresetId
    };
  } catch {
    return null;
  }
}

function loadAutoSaveSnapshot(): AutoSaveSnapshot | null {
  if (!autoSaveLaunchPolicy(window.location.search).restore) return null;
  try {
    const raw = window.localStorage.getItem(autoSaveStorageKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1) return null;
    const settings = settingsPresetFromUnknown(value.settings, "Autosaved settings");
    if (!settings) return null;
    return {
      version: 1,
      savedAt: typeof value.savedAt === "number" ? value.savedAt : 0,
      settings,
      instantDemo: typeof value.instantDemo === "boolean" ? value.instantDemo : false,
      panelOpen: typeof value.panelOpen === "boolean" ? value.panelOpen : true,
      selectedSettingsId: typeof value.selectedSettingsId === "string" ? value.selectedSettingsId : "",
      selectedBuiltInPresetId: typeof value.selectedBuiltInPresetId === "string"
        ? value.selectedBuiltInPresetId
        : defaultCuratedPresetId
    };
  } catch {
    return null;
  }
}

function loadFileBackedSettings(): SavedSettingsPreset[] {
  const presets: SavedSettingsPreset[] = [];
  for (const [path, json] of Object.entries(filePresetModules)) {
    try {
      const fileName = path.split("/").pop() ?? path;
      const name = settingsNameFromFileName(fileName);
      const parsed = JSON.parse(json) as unknown;
      const preset = settingsPresetFromUnknown(
        isRecord(parsed) ? { ...parsed, id: `file-${filenameSlug(fileName)}` } : parsed,
        name
      );
      if (preset) presets.push({ ...preset, fileBacked: true });
    } catch {
      // Ignore malformed repo preset files; the preset portability tests catch them.
    }
  }
  return presets;
}

function settingsPresetFromJson(json: string, fallbackName: string): SavedSettingsPreset {
  return settingsPresetFromUnknown(JSON.parse(json), fallbackName) ?? (() => {
    throw new Error("JSON preset is missing live settings");
  })();
}

function settingsPresetFromUnknown(value: unknown, fallbackName: string): SavedSettingsPreset | null {
  if (!isRecord(value)) return null;
  const controlsSource = isRecord(value.controls) ? value.controls : value;
  const liveSource = isRecord(value.liveConfig)
    ? value.liveConfig
    : isRecord(value.live)
      ? value.live
      : isRecord(value.config)
        ? value.config
        : null;
  if (!liveSource) return null;
  const now = new Date().toISOString();
  const name = sanitizePresetName(value.name, fallbackName);
  const presetId = typeof value.presetId === "string" && livePresets.some((preset) => preset.id === value.presetId)
    ? value.presetId
    : livePresets[0].id;
  const displayMode: DisplayMode = "live";
  const controls = normalizeRenderControlsForDisplayMode(displayMode, sanitizeRenderControls(controlsSource));
  return {
    version: 2,
    id: typeof value.id === "string" && value.id ? value.id : makeSettingsId(),
    name,
    createdAt: typeof value.createdAt === "string" ? value.createdAt : now,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : now,
    presetId,
    displayMode,
    controls,
    liveConfig: sanitizeLiveConfig(liveSource),
    ui: sanitizeSavedUiState(
      isRecord(value.ui) ? value.ui : value,
      fallbackPlayingForSavedUi(isRecord(value.ui) ? value.ui : value)
    ),
    audio: sanitizeSavedAudioState(isRecord(value.audio) ? value.audio : {})
  };
}

function sanitizeSavedAudioState(value: unknown): SavedAudioState {
  const source = isRecord(value) ? value : {};
  return {
    panel: sanitizeAudioPanelState(source.panel),
    sliders: sanitizeSliderModulationSettings(source.sliders)
  };
}

function fallbackPlayingForSavedUi(value: unknown): boolean {
  return hasExplicitPlaybackState(value) ? false : shouldStartPlaying(window.location.search);
}

function hasExplicitPlaybackState(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (typeof value.playing === "boolean") return true;
  const timelineSource = isRecord(value.timeline) ? value.timeline : null;
  if (!timelineSource) return false;
  if (typeof timelineSource.playing === "boolean") return true;
  const timelineStateSource = isRecord(timelineSource.state) ? timelineSource.state : timelineSource;
  return typeof timelineStateSource.playing === "boolean";
}

function sanitizeSavedUiState(value: unknown, fallbackPlaying = false): SavedUiState {
  const source = isRecord(value) ? value : {};
  const timelineSource = isRecord(source.timeline) ? source.timeline : {};
  const timelineStateSource = isRecord(timelineSource.state) ? timelineSource.state : timelineSource;
  const timelineState = sanitizeTimelineState(timelineStateSource, fallbackPlaying);
  const playing = typeof source.playing === "boolean"
    ? source.playing
    : timelineState.playing;
  const orbitSource = isRecord(source.cameraOrbit) ? source.cameraOrbit : {};
  const trackingSource = isRecord(source.trackingControls)
    ? source.trackingControls
    : isRecord(source.tracking)
      ? source.tracking
      : {};
  return {
    playing,
    overlay: typeof source.overlay === "boolean" ? source.overlay : false,
    viewLocked: false,
    showWorldObjects: typeof source.showWorldObjects === "boolean" ? source.showWorldObjects : true,
    motionAudio: {
      muted: isRecord(source.motionAudio) && typeof source.motionAudio.muted === "boolean" ? source.motionAudio.muted : false,
      volume: isRecord(source.motionAudio) ? clamp(finiteNumber(source.motionAudio.volume, 0.7), 0, 1) : 0.7
    },
    demoMode: typeof source.demoMode === "boolean" ? source.demoMode : false,
    frameCap: clamp(finiteNumber(source.frameCap, 60), 0, 120),
    cameraOrbit: {
      enabled: typeof orbitSource.enabled === "boolean" ? orbitSource.enabled : defaultCameraOrbit.enabled,
      speed: clamp(finiteNumber(orbitSource.speed, defaultCameraOrbit.speed), orbitSpeedSliderRange.min, orbitSpeedSliderRange.max)
    },
    timeline: {
      enabled: typeof timelineSource.enabled === "boolean" ? timelineSource.enabled : false,
      state: { ...timelineState, playing }
    },
    trackingControls: sanitizeTrackingControls(trackingSource)
  };
}

function sanitizeTimelineState(value: unknown, fallbackPlaying = false): TimelineState {
  const source = isRecord(value) ? value : {};
  const { loopIn, loopOut } = normalizeLoop(
    finiteNumber(source.loopIn, 0),
    finiteNumber(source.loopOut, TIMELINE_TOTAL_FRAMES - 1)
  );
  return {
    currentFrame: Math.round(clamp(finiteNumber(source.currentFrame, 0), 0, TIMELINE_TOTAL_FRAMES - 1)),
    playing: typeof source.playing === "boolean" ? source.playing : fallbackPlaying,
    loopIn,
    loopOut,
    playbackSpeed: clamp(finiteNumber(source.playbackSpeed, 1), 0.05, 8)
  };
}

function sanitizeTrackingControls(value: unknown): TrackingControls {
  const source = isRecord(value) ? value : {};
  return {
    follow: typeof source.follow === "boolean" ? source.follow : trackingDefaults.follow,
    look: typeof source.look === "boolean" ? source.look : trackingDefaults.look,
    followSpeed: clamp(finiteNumber(source.followSpeed, trackingDefaults.followSpeed), trackingSliderRanges.followSpeed.min, trackingSliderRanges.followSpeed.max),
    followSmoothing: clamp(finiteNumber(source.followSmoothing, trackingDefaults.followSmoothing), trackingSliderRanges.followSmoothing.min, trackingSliderRanges.followSmoothing.max),
    lookSpeed: clamp(finiteNumber(source.lookSpeed, trackingDefaults.lookSpeed), trackingSliderRanges.lookSpeed.min, trackingSliderRanges.lookSpeed.max),
    lookSmoothing: clamp(finiteNumber(source.lookSmoothing, trackingDefaults.lookSmoothing), trackingSliderRanges.lookSmoothing.min, trackingSliderRanges.lookSmoothing.max),
    followDistance: clamp(finiteNumber(source.followDistance, trackingDefaults.followDistance), trackingSliderRanges.followDistance.min, trackingSliderRanges.followDistance.max),
    followHeight: clamp(finiteNumber(source.followHeight, trackingDefaults.followHeight), trackingSliderRanges.followHeight.min, trackingSliderRanges.followHeight.max),
    cohesion: clamp(finiteNumber(source.cohesion, trackingDefaults.cohesion), trackingSliderRanges.cohesion.min, trackingSliderRanges.cohesion.max)
  };
}

// Slider min/max describe the drag track, not a storage bound. A finite typed value is the value
// the user asked for and must survive save/load; render code keeps its own physical clamps.
// This sanitizer therefore only coerces structure: enums, integral counts, paired min/max order,
// and device-sized fields such as render resolution.
function sanitizeRenderControls(value: unknown): RenderControls {
  const source = isRecord(value) ? value : {};
  const palette = source.palette === "ember" || source.palette === "spectral" || source.palette === "aurora"
    ? source.palette
    : defaultControls.palette;
  const particleMinPx = finiteNumber(source.particleMinPx, defaultControls.particleMinPx);
  const particleMaxPx = finiteNumber(source.particleMaxPx, defaultControls.particleMaxPx);
  const particleStretch = finiteNumber(source.particleStretch, defaultControls.particleStretch);
  const particleStretchMin = finiteNumber(source.particleStretchMin, defaultControls.particleStretchMin);
  const variationSizeMin = finiteNumber(source.variationSizeMin, defaultControls.variationSizeMin);
  const variationSizeMax = finiteNumber(source.variationSizeMax, defaultControls.variationSizeMax);
  const variationBrightMin = finiteNumber(source.variationBrightMin, defaultControls.variationBrightMin);
  const variationBrightMax = finiteNumber(source.variationBrightMax, defaultControls.variationBrightMax);
  const variationOpacityMin = finiteNumber(source.variationOpacityMin, defaultControls.variationOpacityMin);
  const variationOpacityMax = finiteNumber(source.variationOpacityMax, defaultControls.variationOpacityMax);
  const variationColorMin = finiteNumber(source.variationColorMin, defaultControls.variationColorMin);
  const variationColorMax = finiteNumber(source.variationColorMax, defaultControls.variationColorMax);
  return {
    ...defaultControls,
    bloomStrength: finiteNumber(source.bloomStrength, defaultControls.bloomStrength),
    bloomThreshold: finiteNumber(source.bloomThreshold, defaultControls.bloomThreshold),
    bloomRadius: finiteNumber(source.bloomRadius, defaultControls.bloomRadius),
    colorSaturation: finiteNumber(source.colorSaturation, defaultControls.colorSaturation),
    colorContrast: finiteNumber(source.colorContrast, defaultControls.colorContrast),
    chromaticAberration: finiteNumber(source.chromaticAberration, defaultControls.chromaticAberration),
    vignetteStrength: finiteNumber(source.vignetteStrength, defaultControls.vignetteStrength),
    vignetteSoftness: finiteNumber(source.vignetteSoftness, defaultControls.vignetteSoftness),
    streakStrength: finiteNumber(source.streakStrength, defaultControls.streakStrength),
    streakLength: finiteNumber(source.streakLength, defaultControls.streakLength),
    streakVertical: finiteNumber(source.streakVertical, defaultControls.streakVertical),
    flareHeight: finiteNumber(source.flareHeight, defaultControls.flareHeight),
    flareCutoff: finiteNumber(source.flareCutoff, defaultControls.flareCutoff),
    ribbonFraction: finiteNumber(source.ribbonFraction, defaultControls.ribbonFraction),
    ribbonWidth: finiteNumber(source.ribbonWidth, defaultControls.ribbonWidth),
    ribbonTaper: finiteNumber(source.ribbonTaper, defaultControls.ribbonTaper),
    ribbonLength: finiteNumber(source.ribbonLength, defaultControls.ribbonLength),
    ribbonJoints: finiteNumber(source.ribbonJoints, defaultControls.ribbonJoints),
    ribbonFadeStart: finiteNumber(source.ribbonFadeStart, defaultControls.ribbonFadeStart),
    ribbonEdgeFade: finiteNumber(source.ribbonEdgeFade, defaultControls.ribbonEdgeFade),
    density: finiteNumber(source.density, defaultControls.density),
    exposure: finiteNumber(source.exposure, defaultControls.exposure),
    sceneBrightness: finiteNumber(source.sceneBrightness, defaultControls.sceneBrightness),
    fov: finiteNumber(source.fov, defaultControls.fov),
    aperture: finiteNumber(source.aperture, defaultControls.aperture),
    focusDistance: finiteNumber(source.focusDistance, defaultControls.focusDistance),
    dofBlur: finiteNumber(source.dofBlur, defaultControls.dofBlur),
    dofEnabled: typeof source.dofEnabled === "boolean" ? source.dofEnabled : defaultControls.dofEnabled,
    dofDebug: typeof source.dofDebug === "boolean" ? source.dofDebug : defaultControls.dofDebug,
    raySteps: Math.round(finiteNumber(source.raySteps, defaultControls.raySteps)),
    rayResolution: clampRayResolution(finiteNumber(source.rayResolution, defaultControls.rayResolution)),
    fogTemporal: typeof source.fogTemporal === "boolean" ? source.fogTemporal : defaultControls.fogTemporal,
    fogRenderScale: finiteNumber(source.fogRenderScale, defaultControls.fogRenderScale),
    fogStepScale: finiteNumber(source.fogStepScale, defaultControls.fogStepScale),
    fogTemporalBlend: finiteNumber(source.fogTemporalBlend, defaultControls.fogTemporalBlend),
    fogBlueNoise: typeof source.fogBlueNoise === "boolean" ? source.fogBlueNoise : defaultControls.fogBlueNoise,
    fieldTextureSampling: typeof source.fieldTextureSampling === "boolean" ? source.fieldTextureSampling : defaultControls.fieldTextureSampling,
    emptySpaceSkipping: typeof source.emptySpaceSkipping === "boolean" ? source.emptySpaceSkipping : defaultControls.emptySpaceSkipping,
    emptySpaceThreshold: finiteNumber(source.emptySpaceThreshold, defaultControls.emptySpaceThreshold),
    emptySpaceStride: Math.round(finiteNumber(source.emptySpaceStride, defaultControls.emptySpaceStride)),
    particleSizePx: finiteNumber(source.particleSizePx, defaultControls.particleSizePx),
    particleMinPx: Math.min(particleMinPx, particleMaxPx),
    particleMaxPx: Math.max(particleMaxPx, particleMinPx),
    particleOpacity: finiteNumber(source.particleOpacity, defaultControls.particleOpacity),
    particleBrightness: finiteNumber(source.particleBrightness, defaultControls.particleBrightness),
    particleColorMode: coerceParticleColorMode(source.particleColorMode) ?? defaultControls.particleColorMode,
    particleVelocityStretch: typeof source.particleVelocityStretch === "boolean" ? source.particleVelocityStretch : defaultControls.particleVelocityStretch,
    particleStretch: Math.max(particleStretch, particleStretchMin),
    particleStretchMin: Math.min(particleStretch, particleStretchMin),
    particleStretchSpeed: finiteNumber(source.particleStretchSpeed, defaultControls.particleStretchSpeed),
    particleSpeedCutoff: finiteNumber(source.particleSpeedCutoff, defaultControls.particleSpeedCutoff),
    particleSlowCutoff: finiteNumber(source.particleSlowCutoff, defaultControls.particleSlowCutoff),
    particleGlowCore: finiteNumber(source.particleGlowCore, defaultControls.particleGlowCore),
    particleHotCore: finiteNumber(source.particleHotCore, defaultControls.particleHotCore),
    particleExponent: finiteNumber(source.particleExponent, defaultControls.particleExponent),
    particleBrightnessBoost: finiteNumber(source.particleBrightnessBoost, defaultControls.particleBrightnessBoost),
    particleSupportSmoothing: finiteNumber(source.particleSupportSmoothing, defaultControls.particleSupportSmoothing),
    particleHazeCull: finiteNumber(source.particleHazeCull, defaultControls.particleHazeCull),
    particleDespeckle: finiteNumber(source.particleDespeckle, defaultControls.particleDespeckle),
    particleBlendMode: parseParticleBlendMode(typeof source.particleBlendMode === "string" ? source.particleBlendMode : null) ?? defaultControls.particleBlendMode,
    particleDensityCutoff: finiteNumber(source.particleDensityCutoff, defaultControls.particleDensityCutoff),
    particleDensityRadius: finiteNumber(source.particleDensityRadius, defaultControls.particleDensityRadius),
    particleDensityNormalize: finiteNumber(source.particleDensityNormalize, defaultControls.particleDensityNormalize),
    particleDensitySoftness: finiteNumber(source.particleDensitySoftness, defaultControls.particleDensitySoftness),
    particleSupportMask: finiteNumber(source.particleSupportMask, defaultControls.particleSupportMask),
    particleSupportRadius: finiteNumber(source.particleSupportRadius, defaultControls.particleSupportRadius),
    particleSupportNeighbors: finiteNumber(source.particleSupportNeighbors, defaultControls.particleSupportNeighbors),
    particleSupportFlow: finiteNumber(source.particleSupportFlow, defaultControls.particleSupportFlow),
    fastParticleRender: typeof source.fastParticleRender === "boolean" ? source.fastParticleRender : defaultControls.fastParticleRender,
    fastNoBloomPost: typeof source.fastNoBloomPost === "boolean" ? source.fastNoBloomPost : defaultControls.fastNoBloomPost,
    particleCutoffPrepass: typeof source.particleCutoffPrepass === "boolean" ? source.particleCutoffPrepass : defaultControls.particleCutoffPrepass,
    densityLargeHalfRes: typeof source.densityLargeHalfRes === "boolean" ? source.densityLargeHalfRes : defaultControls.densityLargeHalfRes,
    densityPassStrength: finiteNumber(source.densityPassStrength, defaultControls.densityPassStrength),
    densitySmallScale: finiteNumber(source.densitySmallScale, defaultControls.densitySmallScale),
    densityLargeScale: finiteNumber(source.densityLargeScale, defaultControls.densityLargeScale),
    densityLargeThreshold: finiteNumber(source.densityLargeThreshold, defaultControls.densityLargeThreshold),
    densityContrastGain: finiteNumber(source.densityContrastGain, defaultControls.densityContrastGain),
    densityContrastBalance: finiteNumber(source.densityContrastBalance, defaultControls.densityContrastBalance),
    densityEmissionPower: finiteNumber(source.densityEmissionPower, defaultControls.densityEmissionPower),
    densityOcclusion: finiteNumber(source.densityOcclusion, defaultControls.densityOcclusion),
    accumulationStrength: finiteNumber(source.accumulationStrength, defaultControls.accumulationStrength),
    accumulationRadius: finiteNumber(source.accumulationRadius, defaultControls.accumulationRadius),
    accumulationCurve: finiteNumber(source.accumulationCurve, defaultControls.accumulationCurve),
    accumulationMemory: finiteNumber(source.accumulationMemory, defaultControls.accumulationMemory),
    accumulationNoiseReject: finiteNumber(source.accumulationNoiseReject, defaultControls.accumulationNoiseReject),
    trailOpacity: finiteNumber(source.trailOpacity, defaultControls.trailOpacity),
    fogBrightness: finiteNumber(source.fogBrightness, defaultControls.fogBrightness),
    trailThreshold: finiteNumber(source.trailThreshold, defaultControls.trailThreshold),
    trailColorMode: parseTrailColorMode(typeof source.trailColorMode === "string" ? source.trailColorMode : null) ?? defaultControls.trailColorMode,
    fogTint: sanitizeHexColor(source.fogTint, defaultControls.fogTint),
    particleTint: sanitizeHexColor(source.particleTint, defaultControls.particleTint),
    renderLayer: "particles",
    palette,
    filament: finiteNumber(source.filament, defaultControls.filament),
    cameraYaw: finiteNumber(source.cameraYaw, defaultControls.cameraYaw),
    cameraPitch: clamp(finiteNumber(source.cameraPitch, defaultControls.cameraPitch), minCameraPitch, maxCameraPitch),
    cameraDistance: clampCameraDistance(finiteNumber(source.cameraDistance, defaultControls.cameraDistance)),
    cameraPanX: clamp(finiteNumber(source.cameraPanX, defaultControls.cameraPanX), minCameraPan, maxCameraPan),
    cameraPanY: clamp(finiteNumber(source.cameraPanY, defaultControls.cameraPanY), minCameraPan, maxCameraPan),
    variationMaster: finiteNumber(source.variationMaster, defaultControls.variationMaster),
    variationDrift: finiteNumber(source.variationDrift, defaultControls.variationDrift),
    variationNoiseMix: finiteNumber(source.variationNoiseMix, defaultControls.variationNoiseMix),
    variationFreq: finiteNumber(source.variationFreq, defaultControls.variationFreq),
    variationOctaves: Math.round(finiteNumber(source.variationOctaves, defaultControls.variationOctaves)),
    variationGain: finiteNumber(source.variationGain, defaultControls.variationGain),
    variationLacunarity: finiteNumber(source.variationLacunarity, defaultControls.variationLacunarity),
    variationSizeAmount: finiteNumber(source.variationSizeAmount, defaultControls.variationSizeAmount),
    variationSizeCurve: finiteNumber(source.variationSizeCurve, defaultControls.variationSizeCurve),
    variationSizeMin: Math.min(variationSizeMin, variationSizeMax),
    variationSizeMax: Math.max(variationSizeMin, variationSizeMax),
    variationBrightAmount: finiteNumber(source.variationBrightAmount, defaultControls.variationBrightAmount),
    variationBrightCurve: finiteNumber(source.variationBrightCurve, defaultControls.variationBrightCurve),
    variationBrightMin: Math.min(variationBrightMin, variationBrightMax),
    variationBrightMax: Math.max(variationBrightMin, variationBrightMax),
    variationOpacityAmount: finiteNumber(source.variationOpacityAmount, defaultControls.variationOpacityAmount),
    variationOpacityCurve: finiteNumber(source.variationOpacityCurve, defaultControls.variationOpacityCurve),
    variationOpacityMin: Math.min(variationOpacityMin, variationOpacityMax),
    variationOpacityMax: Math.max(variationOpacityMin, variationOpacityMax),
    variationColorAmount: finiteNumber(source.variationColorAmount, defaultControls.variationColorAmount),
    variationColorCurve: finiteNumber(source.variationColorCurve, defaultControls.variationColorCurve),
    variationColorMin: Math.min(variationColorMin, variationColorMax),
    variationColorMax: Math.max(variationColorMin, variationColorMax)
  };
}

function sanitizeLiveConfig(value: unknown): LiveGpu3dConfig {
  const source = isRecord(value) ? value : {};
  const width = clampVolumeSize(finiteNumber(source.width, defaultLiveGpu3dConfig.width));
  const height = clampVolumeSize(finiteNumber(source.height, width));
  const depth = clampVolumeSize(finiteNumber(source.depth, width));
  const initialConditions = clampInteger(source.initialConditions, 0, 9) as LiveGpu3dConfig["initialConditions"];
  const boundaryMode = clampInteger(source.boundaryMode, 0, 6) as LiveGpu3dConfig["boundaryMode"];
  const domainShape = clampInteger(source.domainShape, 0, 3) as LiveGpu3dConfig["domainShape"];
  const absoluteOrientation = clampInteger(source.absoluteOrientation, 0, 5) as LiveGpu3dConfig["absoluteOrientation"];
  return normalizeTrailKernel({
    ...defaultLiveGpu3dConfig,
    // Emergent behaviors — finite typed values round-trip; absent keys fall back to the default
    // (0/off) via the spread above, so old presets reproduce the classic engine exactly. The
    // renderer applies its own physical clamps at use time.
    mips: finiteNumber(source.mips, defaultLiveGpu3dConfig.mips),
    anisoFollow: finiteNumber(source.anisoFollow, defaultLiveGpu3dConfig.anisoFollow),
    flockAlign: finiteNumber(source.flockAlign, defaultLiveGpu3dConfig.flockAlign),
    flockSeparate: finiteNumber(source.flockSeparate, defaultLiveGpu3dConfig.flockSeparate),
    chemotaxis: finiteNumber(source.chemotaxis, defaultLiveGpu3dConfig.chemotaxis),
    runTumble: finiteNumber(source.runTumble, defaultLiveGpu3dConfig.runTumble),
    quorumStrength: finiteNumber(source.quorumStrength, defaultLiveGpu3dConfig.quorumStrength),
    quorumArrest: finiteNumber(source.quorumArrest, defaultLiveGpu3dConfig.quorumArrest),
    quorumThreshold: finiteNumber(source.quorumThreshold, defaultLiveGpu3dConfig.quorumThreshold),
    leniaStrength: finiteNumber(source.leniaStrength, defaultLiveGpu3dConfig.leniaStrength),
    leniaCenter: finiteNumber(source.leniaCenter, defaultLiveGpu3dConfig.leniaCenter),
    leniaWidth: finiteNumber(source.leniaWidth, defaultLiveGpu3dConfig.leniaWidth),
    speciesForce: finiteNumber(source.speciesForce, defaultLiveGpu3dConfig.speciesForce),
    cyclicPursuit: finiteNumber(source.cyclicPursuit, 0),
    predator: finiteNumber(source.predator, defaultLiveGpu3dConfig.predator),
    alarm: finiteNumber(source.alarm, defaultLiveGpu3dConfig.alarm),
    grayScott: finiteNumber(source.grayScott, defaultLiveGpu3dConfig.grayScott),
    gsFeed: finiteNumber(source.gsFeed, defaultLiveGpu3dConfig.gsFeed),
    gsKill: finiteNumber(source.gsKill, defaultLiveGpu3dConfig.gsKill),
    energy: finiteNumber(source.energy, defaultLiveGpu3dConfig.energy),
    energyDrain: finiteNumber(source.energyDrain, defaultLiveGpu3dConfig.energyDrain),
    pheromones: sanitizePheromones(source.pheromones),
    metabolism: sanitizeMetabolism(source.metabolism),
    seed: clampInteger(source.seed, 0, 0xffffffff),
    simulationSpeed: clampSimulationSpeed(finiteNumber(source.simulationSpeed, defaultLiveGpu3dConfig.simulationSpeed)),
    width,
    height,
    depth,
    particleCount: clampParticleCount(finiteNumber(source.particleCount, defaultLiveGpu3dConfig.particleCount)),
    dt: finiteNumber(source.dt, defaultLiveGpu3dConfig.dt),
    sensorGain: finiteNumber(source.sensorGain, defaultLiveGpu3dConfig.sensorGain),
    sensorAngle: finiteNumber(source.sensorAngle, defaultLiveGpu3dConfig.sensorAngle),
    sensorDistance: finiteNumber(source.sensorDistance, defaultLiveGpu3dConfig.sensorDistance),
    mutationScale: finiteNumber(source.mutationScale, defaultLiveGpu3dConfig.mutationScale),
    globalForceMult: finiteNumber(source.globalForceMult, defaultLiveGpu3dConfig.globalForceMult),
    drag: finiteNumber(source.drag, defaultLiveGpu3dConfig.drag),
    strafePower: finiteNumber(source.strafePower, defaultLiveGpu3dConfig.strafePower),
    strafeMomentum: finiteNumber(source.strafeMomentum, defaultLiveGpu3dConfig.strafeMomentum),
    axialForce: finiteNumber(source.axialForce, defaultLiveGpu3dConfig.axialForce),
    lateralForce: finiteNumber(source.lateralForce, defaultLiveGpu3dConfig.lateralForce),
    hazardRate: finiteNumber(source.hazardRate, defaultLiveGpu3dConfig.hazardRate),
    trailPersistence: finiteNumber(source.trailPersistence, defaultLiveGpu3dConfig.trailPersistence),
    trailDiffusion: finiteNumber(source.trailDiffusion, defaultLiveGpu3dConfig.trailDiffusion),
    depositRadius: finiteNumber(source.depositRadius, defaultLiveGpu3dConfig.depositRadius),
    depositTapRadius: finiteNumber(source.depositTapRadius, defaultLiveGpu3dConfig.depositTapRadius),
    depositMass: finiteNumber(source.depositMass, defaultLiveGpu3dConfig.depositMass),
    sigma: finiteNumber(source.sigma, defaultLiveGpu3dConfig.sigma),
    pulseDepth: finiteNumber(source.pulseDepth, defaultLiveGpu3dConfig.pulseDepth),
    pulseRate: finiteNumber(source.pulseRate, defaultLiveGpu3dConfig.pulseRate),
    restlessness: finiteNumber(source.restlessness, defaultLiveGpu3dConfig.restlessness),
    cohorts: clampInteger(source.cohorts, 1, 128),
    ruleSeed: finiteNumber(source.ruleSeed, defaultLiveGpu3dConfig.ruleSeed),
    hueSensitivity: finiteNumber(source.hueSensitivity, defaultLiveGpu3dConfig.hueSensitivity),
    colorByCohort: typeof source.colorByCohort === "boolean" ? source.colorByCohort : defaultLiveGpu3dConfig.colorByCohort,
    symmetryAxes: typeof source.symmetryAxes === "number" ? clampInteger(source.symmetryAxes, 0, 7) : (source.disableSymmetry === true ? 0 : 2),
    absoluteOrientation,
    orientationMix: finiteNumber(source.orientationMix, defaultLiveGpu3dConfig.orientationMix),
    initialConditions,
    boundaryMode,
    domainShape,
    rule: Array.isArray(source.rule) ? source.rule.slice(0, 80).map((value) => finiteNumber(value, 0)) : defaultLiveGpu3dConfig.rule,
    cohortRules: sanitizeCohortRules(source.cohortRules),
    worldForces: sanitizeWorldForces(source.worldForces),
    paintCohort: clampInteger(source.paintCohort ?? 0, 0, clampInteger(source.cohorts, 1, 128) - 1),
    initialPopulationFraction: clamp(finiteNumber(source.initialPopulationFraction, 1), 0, 1),
    recycleCutoff: clamp(finiteNumber(source.recycleCutoff, defaultLiveGpu3dConfig.recycleCutoff), 0, 0.25),
    recycleEnabled: typeof source.recycleEnabled === "boolean" ? source.recycleEnabled : defaultLiveGpu3dConfig.recycleEnabled
  });
}

function finiteNumber(value: unknown, fallback: number): number {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function clampInteger(value: unknown, min: number, max: number): number {
  return Math.round(clamp(finiteNumber(value, min), min, max));
}

function makeSettingsId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `settings-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function filenameSlug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "lifesim-settings";
}

function settingsNameFromFileName(value: string): string {
  return value
    .replace(/\.(lifesim3d|fluoddity3d)\.json$/i, "")
    .replace(/\.json$/i, "")
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function createInitialLiveState(base?: { presetId: string; config: LiveGpu3dConfig; controls: RenderControls }): { presetId: string; config: LiveGpu3dConfig; controls: RenderControls } {
  const params = new URLSearchParams(window.location.search);
  const preset = base ? null : getLivePreset(params.get("preset") ?? livePresets[0].id);
  const baseConfig = base?.config ?? preset!.config;
  const baseControls: RenderControls = base?.controls ?? { ...defaultControls, ...preset!.renderControls };
  const particleCount = params.has("particles")
    ? clampParticleCount(Number(params.get("particles")))
    : baseConfig.particleCount;
  const volumeSize = params.has("volume")
    ? clampVolumeSize(Number(params.get("volume")))
    : base ? baseConfig.width : recommendedVolumeSize(particleCount, baseConfig.width);
  const simulationSpeed = params.has("simSpeed")
    ? clampSimulationSpeed(Number(params.get("simSpeed")))
    : params.has("speed")
      ? clampSimulationSpeed(Number(params.get("speed")))
      : baseConfig.simulationSpeed;
  const rayResolution = params.has("rayRes")
    ? clampRayResolution(Number(params.get("rayRes")))
    : baseControls.rayResolution;
  const raySteps = params.has("raySteps")
    ? clampRaySteps(Number(params.get("raySteps")))
    : baseControls.raySteps;
  const bloomStrength = params.has("bloom")
    ? clamp(finiteNumber(Number(params.get("bloom")), baseControls.bloomStrength), renderSliderRanges.bloomStrength.min, renderSliderRanges.bloomStrength.max)
    : baseControls.bloomStrength;
  const bloomThreshold = params.has("bloomThreshold")
    ? clamp(finiteNumber(Number(params.get("bloomThreshold")), baseControls.bloomThreshold), renderSliderRanges.bloomThreshold.min, renderSliderRanges.bloomThreshold.max)
    : baseControls.bloomThreshold;
  const bloomRadius = params.has("bloomRadius")
    ? clamp(finiteNumber(Number(params.get("bloomRadius")), baseControls.bloomRadius), renderSliderRanges.bloomRadius.min, renderSliderRanges.bloomRadius.max)
    : baseControls.bloomRadius;
  const colorSaturation = params.has("colorSaturation")
    ? clamp(finiteNumber(Number(params.get("colorSaturation")), baseControls.colorSaturation), renderSliderRanges.colorSaturation.min, renderSliderRanges.colorSaturation.max)
    : baseControls.colorSaturation;
  const colorContrast = params.has("colorContrast")
    ? clamp(finiteNumber(Number(params.get("colorContrast")), baseControls.colorContrast), renderSliderRanges.colorContrast.min, renderSliderRanges.colorContrast.max)
    : baseControls.colorContrast;
  const chromaticAberration = params.has("chromaticAberration")
    ? clamp(finiteNumber(Number(params.get("chromaticAberration")), baseControls.chromaticAberration), renderSliderRanges.chromaticAberration.min, renderSliderRanges.chromaticAberration.max)
    : baseControls.chromaticAberration;
  const vignetteStrength = params.has("vignetteStrength")
    ? clamp(finiteNumber(Number(params.get("vignetteStrength")), baseControls.vignetteStrength), renderSliderRanges.vignetteStrength.min, renderSliderRanges.vignetteStrength.max)
    : baseControls.vignetteStrength;
  const vignetteSoftness = params.has("vignetteSoftness")
    ? clamp(finiteNumber(Number(params.get("vignetteSoftness")), baseControls.vignetteSoftness), renderSliderRanges.vignetteSoftness.min, renderSliderRanges.vignetteSoftness.max)
    : baseControls.vignetteSoftness;
  const streakStrength = params.has("streakStrength")
    ? clamp(finiteNumber(Number(params.get("streakStrength")), baseControls.streakStrength), renderSliderRanges.streakStrength.min, renderSliderRanges.streakStrength.max)
    : baseControls.streakStrength;
  const streakLength = params.has("streakLength")
    ? clamp(finiteNumber(Number(params.get("streakLength")), baseControls.streakLength), renderSliderRanges.streakLength.min, renderSliderRanges.streakLength.max)
    : baseControls.streakLength;
  const streakVertical = params.has("streakVertical")
    ? clamp(finiteNumber(Number(params.get("streakVertical")), baseControls.streakVertical), renderSliderRanges.streakVertical.min, renderSliderRanges.streakVertical.max)
    : baseControls.streakVertical;
  const flareHeight = params.has("flareHeight")
    ? clamp(finiteNumber(Number(params.get("flareHeight")), baseControls.flareHeight), renderSliderRanges.flareHeight.min, renderSliderRanges.flareHeight.max)
    : baseControls.flareHeight;
  const flareCutoff = params.has("flareCutoff")
    ? clamp(finiteNumber(Number(params.get("flareCutoff")), baseControls.flareCutoff), renderSliderRanges.flareCutoff.min, renderSliderRanges.flareCutoff.max)
    : baseControls.flareCutoff;
  const ribbonFraction = params.has("ribbonFraction")
    ? clamp(finiteNumber(Number(params.get("ribbonFraction")), baseControls.ribbonFraction), renderSliderRanges.ribbonFraction.min, renderSliderRanges.ribbonFraction.max)
    : baseControls.ribbonFraction;
  const ribbonWidth = params.has("ribbonWidth")
    ? clamp(finiteNumber(Number(params.get("ribbonWidth")), baseControls.ribbonWidth), renderSliderRanges.ribbonWidth.min, renderSliderRanges.ribbonWidth.max)
    : baseControls.ribbonWidth;
  const ribbonTaper = params.has("ribbonTaper")
    ? clamp(finiteNumber(Number(params.get("ribbonTaper")), baseControls.ribbonTaper), renderSliderRanges.ribbonTaper.min, renderSliderRanges.ribbonTaper.max)
    : baseControls.ribbonTaper;
  const ribbonLength = params.has("ribbonLength")
    ? clamp(finiteNumber(Number(params.get("ribbonLength")), baseControls.ribbonLength), renderSliderRanges.ribbonLength.min, renderSliderRanges.ribbonLength.max)
    : baseControls.ribbonLength;
  const ribbonJoints = params.has("ribbonJoints")
    ? clamp(finiteNumber(Number(params.get("ribbonJoints")), baseControls.ribbonJoints), renderSliderRanges.ribbonJoints.min, renderSliderRanges.ribbonJoints.max)
    : baseControls.ribbonJoints;
  const ribbonFadeStart = params.has("ribbonFadeStart")
    ? clamp(finiteNumber(Number(params.get("ribbonFadeStart")), baseControls.ribbonFadeStart), renderSliderRanges.ribbonFadeStart.min, renderSliderRanges.ribbonFadeStart.max)
    : baseControls.ribbonFadeStart;
  const ribbonEdgeFade = params.has("ribbonEdgeFade")
    ? clamp(finiteNumber(Number(params.get("ribbonEdgeFade")), baseControls.ribbonEdgeFade), renderSliderRanges.ribbonEdgeFade.min, renderSliderRanges.ribbonEdgeFade.max)
    : baseControls.ribbonEdgeFade;
  const dofEnabled = parseBooleanParam(params.get("dofEnabled") ?? params.get("dof")) ?? baseControls.dofEnabled;
  const sceneBrightness = params.has("sceneBrightness")
    ? clamp(finiteNumber(Number(params.get("sceneBrightness")), baseControls.sceneBrightness), 0, 2.6)
    : baseControls.sceneBrightness;
  const fogTemporal = parseBooleanParam(params.get("fogTemporal")) ?? baseControls.fogTemporal;
  const fogBrightness = params.has("fogBrightness")
    ? clamp(finiteNumber(Number(params.get("fogBrightness")), baseControls.fogBrightness), 0, 8)
    : baseControls.fogBrightness;
  const fogRenderScale = params.has("fogScale")
    ? clamp(finiteNumber(Number(params.get("fogScale")), baseControls.fogRenderScale), 0.25, 1)
    : baseControls.fogRenderScale;
  const fogStepScale = params.has("fogStepScale")
    ? clamp(finiteNumber(Number(params.get("fogStepScale")), baseControls.fogStepScale), 0.125, 1)
    : baseControls.fogStepScale;
  const fogTemporalBlend = params.has("fogBlend")
    ? clamp(finiteNumber(Number(params.get("fogBlend")), baseControls.fogTemporalBlend), 0, 0.96)
    : baseControls.fogTemporalBlend;
  const fogBlueNoise = parseBooleanParam(params.get("fogBlueNoise")) ?? baseControls.fogBlueNoise;
  const fieldTextureSampling = parseBooleanParam(params.get("fieldTexture")) ?? baseControls.fieldTextureSampling;
  const emptySpaceSkipping = parseBooleanParam(params.get("emptySkip")) ?? baseControls.emptySpaceSkipping;
  const emptySpaceThreshold = params.has("emptySkipThreshold")
    ? clamp(finiteNumber(Number(params.get("emptySkipThreshold")), baseControls.emptySpaceThreshold), 0, 0.2)
    : baseControls.emptySpaceThreshold;
  const emptySpaceStride = params.has("emptySkipStride")
    ? Math.round(clamp(finiteNumber(Number(params.get("emptySkipStride")), baseControls.emptySpaceStride), 1, 8))
    : baseControls.emptySpaceStride;
  const particleBlendMode = parseParticleBlendMode(params.get("particleBlend")) ?? baseControls.particleBlendMode;
  const particleColorMode = coerceParticleColorMode(params.get("particleColor")) ?? baseControls.particleColorMode;
  const particleBrightness = params.has("particleBrightness")
    ? clamp(finiteNumber(Number(params.get("particleBrightness")), baseControls.particleBrightness), 0, 8)
    : baseControls.particleBrightness;
  const particleOpacity = params.has("particleOpacity")
    ? clamp(finiteNumber(Number(params.get("particleOpacity")), baseControls.particleOpacity), 0, 1)
    : baseControls.particleOpacity;
  const particleVelocityStretch = parseBooleanParam(params.get("particleVelocityStretch")) ?? baseControls.particleVelocityStretch;
  const particleStretch = params.has("particleStretch")
    ? clamp(finiteNumber(Number(params.get("particleStretch")), baseControls.particleStretch), 0, 6)
    : baseControls.particleStretch;
  const particleStretchMin = params.has("particleStretchMin")
    ? Math.min(particleStretch, clamp(finiteNumber(Number(params.get("particleStretchMin")), baseControls.particleStretchMin), renderSliderRanges.particleStretchMin.min, renderSliderRanges.particleStretchMin.max))
    : Math.min(baseControls.particleStretchMin, particleStretch);
  const particleStretchSpeed = params.has("particleStretchSpeed")
    ? clamp(finiteNumber(Number(params.get("particleStretchSpeed")), baseControls.particleStretchSpeed), renderSliderRanges.particleStretchSpeed.min, renderSliderRanges.particleStretchSpeed.max)
    : baseControls.particleStretchSpeed;
  const particleSpeedCutoff = params.has("particleSpeedCutoff")
    ? clamp(finiteNumber(Number(params.get("particleSpeedCutoff")), baseControls.particleSpeedCutoff), renderSliderRanges.particleSpeedCutoff.min, renderSliderRanges.particleSpeedCutoff.max)
    : baseControls.particleSpeedCutoff;
  const particleSlowCutoff = params.has("particleSlowCutoff")
    ? clamp(finiteNumber(Number(params.get("particleSlowCutoff")), baseControls.particleSlowCutoff), renderSliderRanges.particleSlowCutoff.min, renderSliderRanges.particleSlowCutoff.max)
    : baseControls.particleSlowCutoff;
  const trailColorMode = parseTrailColorMode(params.get("trailColor")) ?? baseControls.trailColorMode;
  const fogTint = sanitizeHexColor(params.get("fogTint"), baseControls.fogTint);
  const particleTint = sanitizeHexColor(params.get("particleTint"), baseControls.particleTint);
  const particleDensityCutoff = params.has("particleCutoff")
    ? clamp(finiteNumber(Number(params.get("particleCutoff")), baseControls.particleDensityCutoff), renderSliderRanges.particleDensityCutoff.min, renderSliderRanges.particleDensityCutoff.max)
    : baseControls.particleDensityCutoff;
  const particleDensityRadius = params.has("particleCutoffRadius")
    ? clamp(finiteNumber(Number(params.get("particleCutoffRadius")), baseControls.particleDensityRadius), 0, 0.18)
    : baseControls.particleDensityRadius;
  const particleDensityNormalize = params.has("particleDensityNormalize")
    ? clamp(finiteNumber(Number(params.get("particleDensityNormalize")), baseControls.particleDensityNormalize), renderSliderRanges.particleDensityNormalize.min, renderSliderRanges.particleDensityNormalize.max)
    : baseControls.particleDensityNormalize;
  const particleDensitySoftness = params.has("particleDensitySoftness")
    ? clamp(finiteNumber(Number(params.get("particleDensitySoftness")), baseControls.particleDensitySoftness), renderSliderRanges.particleDensitySoftness.min, renderSliderRanges.particleDensitySoftness.max)
    : baseControls.particleDensitySoftness;
  const particleSupportMask = params.has("particleSupport")
    ? clamp(finiteNumber(Number(params.get("particleSupport")), baseControls.particleSupportMask), renderSliderRanges.particleSupportMask.min, renderSliderRanges.particleSupportMask.max)
    : baseControls.particleSupportMask;
  const particleSupportRadius = params.has("particleSupportRadius")
    ? clamp(finiteNumber(Number(params.get("particleSupportRadius")), baseControls.particleSupportRadius), renderSliderRanges.particleSupportRadius.min, renderSliderRanges.particleSupportRadius.max)
    : baseControls.particleSupportRadius;
  const particleSupportNeighbors = params.has("particleSupportNeighbors")
    ? clamp(finiteNumber(Number(params.get("particleSupportNeighbors")), baseControls.particleSupportNeighbors), renderSliderRanges.particleSupportNeighbors.min, renderSliderRanges.particleSupportNeighbors.max)
    : baseControls.particleSupportNeighbors;
  const particleSupportFlow = params.has("particleSupportFlow")
    ? clamp(finiteNumber(Number(params.get("particleSupportFlow")), baseControls.particleSupportFlow), renderSliderRanges.particleSupportFlow.min, renderSliderRanges.particleSupportFlow.max)
    : baseControls.particleSupportFlow;
  const fastParticleRender = parseBooleanParam(params.get("fastParticles") ?? params.get("fastParticleRender")) ?? baseControls.fastParticleRender;
  const fastNoBloomPost = parseBooleanParam(params.get("fastNoBloomPost") ?? params.get("fastPost")) ?? baseControls.fastNoBloomPost;
  const particleCutoffPrepass = parseBooleanParam(params.get("cutoffPrepass")) ?? baseControls.particleCutoffPrepass;
  const densityLargeHalfRes = parseBooleanParam(params.get("densityHalfLarge")) ?? baseControls.densityLargeHalfRes;
  const densityPassStrength = params.has("densityStrength")
    ? clamp(finiteNumber(Number(params.get("densityStrength")), baseControls.densityPassStrength), renderSliderRanges.densityPassStrength.min, renderSliderRanges.densityPassStrength.max)
    : baseControls.densityPassStrength;
  const densitySmallScale = params.has("densitySmall")
    ? clamp(finiteNumber(Number(params.get("densitySmall")), baseControls.densitySmallScale), 0.25, 5)
    : baseControls.densitySmallScale;
  const densityLargeScale = params.has("densityLarge")
    ? clamp(finiteNumber(Number(params.get("densityLarge")), baseControls.densityLargeScale), renderSliderRanges.densityLargeScale.min, renderSliderRanges.densityLargeScale.max)
    : baseControls.densityLargeScale;
  const densityLargeThreshold = params.has("densityMask")
    ? clamp(finiteNumber(Number(params.get("densityMask")), baseControls.densityLargeThreshold), renderSliderRanges.densityLargeThreshold.min, renderSliderRanges.densityLargeThreshold.max)
    : baseControls.densityLargeThreshold;
  const densityContrastGain = params.has("densityContrast")
    ? clamp(finiteNumber(Number(params.get("densityContrast")), baseControls.densityContrastGain), renderSliderRanges.densityContrastGain.min, renderSliderRanges.densityContrastGain.max)
    : baseControls.densityContrastGain;
  const densityContrastBalance = params.has("densityBalance")
    ? clamp(finiteNumber(Number(params.get("densityBalance")), baseControls.densityContrastBalance), 0, 1.5)
    : baseControls.densityContrastBalance;
  const densityEmissionPower = params.has("densityCurve")
    ? clamp(finiteNumber(Number(params.get("densityCurve")), baseControls.densityEmissionPower), 0.25, 5)
    : baseControls.densityEmissionPower;
  const densityOcclusion = params.has("densityOcclusion")
    ? clamp(finiteNumber(Number(params.get("densityOcclusion")), baseControls.densityOcclusion), 0, 1)
    : baseControls.densityOcclusion;
  const accumulationStrength = params.has("accumulationStrength")
    ? clamp(finiteNumber(Number(params.get("accumulationStrength")), baseControls.accumulationStrength), renderSliderRanges.accumulationStrength.min, renderSliderRanges.accumulationStrength.max)
    : baseControls.accumulationStrength;
  const accumulationRadius = params.has("accumulationRadius")
    ? clamp(finiteNumber(Number(params.get("accumulationRadius")), baseControls.accumulationRadius), renderSliderRanges.accumulationRadius.min, renderSliderRanges.accumulationRadius.max)
    : baseControls.accumulationRadius;
  const accumulationCurve = params.has("accumulationCurve")
    ? clamp(finiteNumber(Number(params.get("accumulationCurve")), baseControls.accumulationCurve), renderSliderRanges.accumulationCurve.min, renderSliderRanges.accumulationCurve.max)
    : baseControls.accumulationCurve;
  const accumulationMemory = params.has("accumulationMemory")
    ? clamp(finiteNumber(Number(params.get("accumulationMemory")), baseControls.accumulationMemory), renderSliderRanges.accumulationMemory.min, renderSliderRanges.accumulationMemory.max)
    : baseControls.accumulationMemory;
  const accumulationNoiseReject = params.has("accumulationReject")
    ? clamp(finiteNumber(Number(params.get("accumulationReject")), baseControls.accumulationNoiseReject), renderSliderRanges.accumulationNoiseReject.min, renderSliderRanges.accumulationNoiseReject.max)
    : baseControls.accumulationNoiseReject;
  const probeControls = !base && preset!.id === "trail-probe"
    ? {
        particleSizePx: 7.5,
        particleMinPx: 1.2,
        particleMaxPx: 18,
        particleOpacity: 0.95,
        trailOpacity: 1.45,
        trailThreshold: 0,
        density: 1.65,
        raySteps: 64
      }
    : {};
  const config = normalizeTrailKernel({
    ...baseConfig,
    simulationSpeed,
    particleCount,
    width: volumeSize,
    height: volumeSize,
    depth: volumeSize
  });
  const controls = normalizeRenderControlsForDisplayMode("live", {
    ...baseControls,
    ...probeControls,
    rayResolution,
    raySteps,
    bloomStrength,
    chromaticAberration,
    vignetteStrength,
    vignetteSoftness,
    streakStrength,
    streakLength,
    streakVertical,
    flareHeight,
    flareCutoff,
    ribbonFraction,
    ribbonWidth,
    ribbonTaper,
    ribbonLength,
    ribbonJoints,
    ribbonFadeStart,
    ribbonEdgeFade,
    bloomThreshold,
    bloomRadius,
    colorSaturation,
    colorContrast,
    dofEnabled,
    sceneBrightness,
    fogTemporal,
    fogBrightness,
    fogRenderScale,
    fogStepScale,
    fogTemporalBlend,
    fogBlueNoise,
    fieldTextureSampling,
    emptySpaceSkipping,
    emptySpaceThreshold,
    emptySpaceStride,
    particleBlendMode,
    particleColorMode,
    particleBrightness,
    particleOpacity,
    particleVelocityStretch,
    particleStretch,
    particleStretchMin,
    particleStretchSpeed,
    particleSpeedCutoff,
    particleSlowCutoff,
    trailColorMode,
    fogTint,
    particleTint,
    particleDensityCutoff,
    particleDensityRadius,
    particleDensityNormalize,
    particleDensitySoftness,
    particleSupportMask,
    particleSupportRadius,
    particleSupportNeighbors,
    particleSupportFlow,
    fastParticleRender,
    fastNoBloomPost,
    particleCutoffPrepass,
    densityLargeHalfRes,
    densityPassStrength,
    densitySmallScale,
    densityLargeScale,
    densityLargeThreshold,
    densityContrastGain,
    densityContrastBalance,
    densityEmissionPower,
    densityOcclusion,
    accumulationStrength,
    accumulationRadius,
    accumulationCurve,
    accumulationMemory,
    accumulationNoiseReject,
    renderLayer: "particles"
  });
  return {
    presetId: base?.presetId ?? preset!.id,
    config,
    controls
  };
}

function normalizeRenderControlsForDisplayMode(_displayMode: DisplayMode, controls: RenderControls): RenderControls {
  if (controls.renderLayer === "particles" && controls.ribbonFraction === 0) return controls;
  return { ...controls, renderLayer: "particles", ribbonFraction: 0 };
}

function shouldEnableGpuProfiling(params: URLSearchParams): boolean {
  return params.get("profileGpu") === "1" && (params.get("traceGpu") === "1" || params.get("debugGpu") === "1");
}

function parseParticleBlendMode(value: string | null): RenderControls["particleBlendMode"] | null {
  if (value === "additive" || value === "alpha" || value === "opaque") return value;
  return null;
}

function parseTrailColorMode(value: string | null): RenderControls["trailColorMode"] | null {
  if (value === "stable" || value === "flow" || value === "thermal" || value === "tint") return value;
  return null;
}

function coerceParticleColorMode(value: unknown): RenderControls["particleColorMode"] | null {
  return particleColorModes.includes(value as RenderControls["particleColorMode"])
    ? value as RenderControls["particleColorMode"]
    : null;
}

function sanitizeHexColor(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

function parseBooleanParam(value: string | null): boolean | null {
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return null;
}

function damp(current: number, target: number, amount: number): number {
  const next = current + (target - current) * amount;
  return Math.abs(next - target) < 0.0001 ? target : next;
}

function dampAngle(current: number, target: number, amount: number): number {
  const delta = normalizeAngle(target - current);
  const next = current + delta * amount;
  return Math.abs(delta) < 0.0001 ? target : normalizeAngle(next);
}

function normalizeAngle(value: number): number {
  const fullTurn = Math.PI * 2;
  return ((((value + Math.PI) % fullTurn) + fullTurn) % fullTurn) - Math.PI;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampCameraDistance(value: number): number {
  return clamp(Number.isFinite(value) ? value : cameraDefaults.distance, minCameraDistance, maxCameraDistance);
}

function clampVolumeSize(value: number): number {
  const clamped = clamp(Number.isFinite(value) ? value : minVolumeSize, minVolumeSize, maxVolumeSize);
  return Math.round(clamped / volumeStep) * volumeStep;
}

function clampRaySteps(value: number): number {
  const clamped = clamp(Number.isFinite(value) ? value : defaultControls.raySteps, 8, 512);
  return Math.round(clamped / 8) * 8;
}

function clampSimulationSpeed(value: number): number {
  return clamp(Number.isFinite(value) ? value : defaultLiveGpu3dConfig.simulationSpeed, 0, MAX_SIMULATION_SPEED);
}

function stepPrecision(step: number): number {
  const text = String(step);
  const decimalIndex = text.indexOf(".");
  return decimalIndex === -1 ? 0 : text.length - decimalIndex - 1;
}

function recommendedVolumeSize(particleCount: number, current: number): number {
  if (particleCount >= 1048576) return Math.max(current, 64);
  if (particleCount >= 524288) return Math.max(current, 56);
  if (particleCount >= 262144) return Math.max(current, 48);
  if (particleCount >= 131072) return Math.max(current, 40);
  return Math.max(current, minVolumeSize);
}
