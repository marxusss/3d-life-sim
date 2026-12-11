export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

export type CameraMath3d = {
  yaw: number;
  pitch: number;
  distance: number;
  aspect: number;
  fov?: number;
  panX?: number;
  panY?: number;
};

// DOF focus: the renderer encodes screen-space depth as DOF_DEPTH_K / view_depth (an
// FOV-independent metric, realtimeGpuSim3d.ts splat_vs), and the `focusDistance` uniform is
// compared in that same space. So the focus PLANE sits at a real camera-space distance of
// DOF_DEPTH_K / focusDistance. The stored `focusDistance` is therefore inverse-distance and
// non-intuitive; these convert to/from an actual world focal distance for the UI.
export const DOF_DEPTH_K = 1.85;

export const liveCameraFocal = DOF_DEPTH_K * 0.92;

export function worldToCamera(position: Vec3, camera: CameraMath3d): [number, number, number] {
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const rx = position[0] * cy - position[2] * sy;
  const rz = position[0] * sy + position[2] * cy;
  const ry = position[1] * cp - rz * sp;
  const rz2 = position[1] * sp + rz * cp;
  return [rx, ry, rz2];
}

export function cameraToWorld(position: Vec3, camera: CameraMath3d): [number, number, number] {
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const y = position[1] * cp + position[2] * sp;
  const rz = -position[1] * sp + position[2] * cp;
  const x = position[0] * cy + rz * sy;
  const z = -position[0] * sy + rz * cy;
  return [x, y, z];
}

function cameraFocal(camera: CameraMath3d): number {
  return camera.fov === undefined ? liveCameraFocal : 1 / Math.tan(Math.min(170, Math.max(10, camera.fov)) * Math.PI / 360);
}

function rayOrigin(camera: CameraMath3d): [number, number, number] {
  return cameraToWorld([-(camera.panX ?? 0), -(camera.panY ?? 0), -camera.distance], camera);
}

export function projectWorldToNdc(position: Vec3, camera: CameraMath3d): [number, number, number] {
  const cameraPosition = worldToCamera(position, camera);
  const depth = Math.max(0.05, camera.distance + cameraPosition[2]);
  const perspective = DOF_DEPTH_K / depth;
  const focal = cameraFocal(camera) / depth;
  return [
    (cameraPosition[0] + (camera.panX ?? 0)) * focal / camera.aspect,
    (cameraPosition[1] + (camera.panY ?? 0)) * focal,
    perspective
  ];
}

export function rayForNdc(ndc: Vec2, camera: CameraMath3d): { origin: [number, number, number]; direction: [number, number, number] } {
  const origin = rayOrigin(camera);
  const cameraDirection: [number, number, number] = [
    ndc[0] * camera.aspect / cameraFocal(camera),
    ndc[1] / cameraFocal(camera),
    1
  ];
  return { origin, direction: normalize(cameraToWorld(cameraDirection, camera)) };
}

// Point where the ray through `ndc` crosses the camera-space plane at `depth` (the same depth
// returned by worldToCamera). Used by the pointer brush: pick once on press, then slide the brush
// on that plane during a drag without another particle readback.
export function rayPointAtCameraDepth(ndc: Vec2, camera: CameraMath3d, depth: number): [number, number, number] {
  const cameraDirection = normalize([
    ndc[0] * camera.aspect / cameraFocal(camera),
    ndc[1] / cameraFocal(camera),
    1
  ]);
  const direction = cameraToWorld(cameraDirection, camera);
  const origin = rayOrigin(camera);
  const distanceAlongRay = (depth + camera.distance) / cameraDirection[2];
  return [
    origin[0] + direction[0] * distanceAlongRay,
    origin[1] + direction[1] * distanceAlongRay,
    origin[2] + direction[2] * distanceAlongRay
  ];
}

export function rayPointForProjectedWorld(position: Vec3, camera: CameraMath3d): [number, number, number] {
  const projected = projectWorldToNdc(position, camera);
  return rayPointAtCameraDepth([projected[0], projected[1]], camera, worldToCamera(position, camera)[2]);
}

function normalize(value: Vec3): [number, number, number] {
  const length = Math.hypot(value[0], value[1], value[2]);
  if (length <= 0) return [0, 0, 0];
  return [value[0] / length, value[1] / length, value[2] / length];
}

// World camera-space focal distance -> stored focusDistance uniform.
export function focalToFocus(focalDistance: number): number {
  return DOF_DEPTH_K / Math.max(1e-4, focalDistance);
}

// Stored focusDistance uniform -> world camera-space focal distance (for display).
export function focusToFocal(focusDistance: number): number {
  return DOF_DEPTH_K / Math.max(1e-4, focusDistance);
}
