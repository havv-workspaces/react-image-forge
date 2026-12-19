export type Vec3 = readonly [number, number, number];
export interface Bounds {
  min: Vec3;
  max: Vec3;
}
export interface CameraSpec {
  azimuthDeg: number;
  elevationDeg: number;
  /** Vertical field of view; DEFAULT_FOV_DEG when omitted. */
  fovDeg?: number;
}
export type PresetId = "ecommerce-8" | "square-2000";
export interface Preset {
  size: { w: number; h: number };
  background: { kind: "transparent" } | { kind: "color"; hex: string };
  groundShadow: boolean;
  cameras: CameraSpec[];
}

export const DEFAULT_FOV_DEG = 30;
/** Extra room around the bounding sphere so the object never touches the frame edge. */
const FIT_MARGIN = 1.2;

export const PRESETS: Record<PresetId, Preset> = {
  "ecommerce-8": {
    size: { w: 2000, h: 2000 },
    background: { kind: "color", hex: "#ffffff" },
    groundShadow: true,
    cameras: Array.from({ length: 8 }, (_, i) => ({ azimuthDeg: i * 45, elevationDeg: 15, fovDeg: DEFAULT_FOV_DEG })),
  },
  "square-2000": {
    size: { w: 2000, h: 2000 },
    background: { kind: "transparent" },
    groundShadow: false,
    cameras: [{ azimuthDeg: 0, elevationDeg: 15, fovDeg: DEFAULT_FOV_DEG }],
  },
};

export function presetCameras(id: PresetId): CameraSpec[] {
  return PRESETS[id].cameras.map((c) => ({ ...c }));
}

/** Distance at which a sphere of `radius` fits the vertical field of view (with margin). */
export function fitDistance(radius: number, fovDeg: number): number {
  return (radius / Math.sin((fovDeg * Math.PI) / 360)) * FIT_MARGIN;
}

/** Camera position and target for a camera spec: azimuth 0 looks from +z, 90 from +x, always at the same distance. */
export function cameraPose(cam: CameraSpec, b: Bounds): { position: [number, number, number]; target: [number, number, number] } {
  const target: [number, number, number] = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
  const radius = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2;
  const d = fitDistance(radius, cam.fovDeg ?? DEFAULT_FOV_DEG);
  const az = (cam.azimuthDeg * Math.PI) / 180;
  const el = (cam.elevationDeg * Math.PI) / 180;
  return {
    target,
    position: [target[0] + d * Math.cos(el) * Math.sin(az), target[1] + d * Math.sin(el), target[2] + d * Math.cos(el) * Math.cos(az)],
  };
}
