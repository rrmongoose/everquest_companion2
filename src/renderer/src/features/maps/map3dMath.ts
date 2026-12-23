// ============================================================================
// features/maps/map3dMath.ts — pure 3D orbit camera, mat4 projection, and live /loc parser.
// ============================================================================
//
// Right-handed 3D world frame aligned with mapGeometry.ts (JOS-65 verified signs):
//   worldX = mapX           (+X = East)
//   worldY = mapZ * zScale  (+Y = Elevation Up)
//   worldZ = mapY           (+Z = South, so -Z = North)
//
// Cross check: East(1,0,0) x Up(0,1,0) = South(0,0,1) -> right-handed, zero mirroring.

import type { MapBounds } from '@shared/maps'
import type { EqLoc, MapCoord } from './mapGeometry'

export interface Camera3D {
  /** Orbit target in unscaled map coords (x = East, y = South, z = Elevation). */
  tx: number
  ty: number
  tz: number
  /** Azimuth in radians around vertical Up axis (0 = looking North from South). */
  yaw: number
  /** Pitch in radians above horizontal plane (clamped [0.08, 1.54]). */
  pitch: number
  /** Orbit distance from target in world units. */
  distance: number
}

export interface ProjectedPoint3D {
  px: number
  py: number
  ndcZ: number
  visible: boolean
}

const MIN_PITCH = 0.08
const MAX_PITCH = 1.54
const DEFAULT_YAW = 0.28
const DEFAULT_PITCH = 0.72
const FOV_Y_RAD = (48 * Math.PI) / 180

const LIVE_LOC_RE = /Your Location is\s+([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)/i

/** Parse a live EQ log line containing `Your Location is <ns>, <ew>, <z>`, or null. */
export function parseLiveLocLogLine(rawLine: string): EqLoc | null {
  const m = LIVE_LOC_RE.exec(rawLine)
  if (!m) return null
  const ns = Number(m[1])
  const ew = Number(m[2])
  const z = Number(m[3])
  if (!Number.isFinite(ns) || !Number.isFinite(ew) || !Number.isFinite(z)) return null
  return { ns, ew, z }
}

/** Convert map-file coord `(x=East, y=South, z=Up)` to 3D world `(wx, wy, wz)`. */
export function mapToWorld3D(p: MapCoord, zScale: number): [number, number, number] {
  return [p.x, p.z * zScale, p.y]
}

/** Compute the diagonal span of a zone's bounds (floor 100 units). */
export function boundsRadius(bounds: MapBounds): number {
  const dx = Math.max(1, bounds.maxX - bounds.minX)
  const dy = Math.max(1, bounds.maxY - bounds.minY)
  const dz = Math.max(1, bounds.maxZ - bounds.minZ)
  return Math.max(50, Math.hypot(dx, dy, dz) * 0.5)
}

/** Default isometric 3D camera framed cleanly on the whole zone. */
export function fitCamera3D(bounds: MapBounds): Camera3D {
  const r = boundsRadius(bounds)
  return {
    tx: (bounds.minX + bounds.maxX) / 2,
    ty: (bounds.minY + bounds.maxY) / 2,
    tz: (bounds.minZ + bounds.maxZ) / 2,
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
    distance: Math.max(120, r * 2.15)
  }
}

/** Focus camera tightly on one 3D point (e.g. `/loc` ping or mob pin). */
export function focusCamera3D(cam: Camera3D, target: MapCoord, bounds: MapBounds): Camera3D {
  const r = boundsRadius(bounds)
  const targetDist = Math.min(cam.distance, Math.max(180, r * 0.42))
  return {
    ...cam,
    tx: target.x,
    ty: target.y,
    tz: target.z,
    distance: targetDist
  }
}

/** Orbit camera by pointer drag deltas (pixels). */
export function orbitCamera3D(cam: Camera3D, dx: number, dy: number): Camera3D {
  const pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, cam.pitch + dy * 0.0075))
  return { ...cam, yaw: cam.yaw - dx * 0.0075, pitch }
}

/** Pan camera target horizontally along the camera's right/forward ground plane. */
export function panCamera3D(cam: Camera3D, dx: number, dy: number, viewportH: number): Camera3D {
  const scale = (cam.distance * 1.1) / Math.max(200, viewportH)
  const cosY = Math.cos(cam.yaw)
  const sinY = Math.sin(cam.yaw)
  // Screen right = (cosY, 0, -sinY) in (East, Up, South)
  const moveX = (-dx * cosY - dy * sinY) * scale
  const moveY = (dx * sinY - dy * cosY) * scale
  return { ...cam, tx: cam.tx + moveX, ty: cam.ty + moveY }
}

/** Zoom camera orbit radius smoothly within safe bounds. */
export function zoomCamera3D(cam: Camera3D, factor: number, bounds: MapBounds): Camera3D {
  const r = boundsRadius(bounds)
  const minDist = Math.max(30, r * 0.04)
  const maxDist = Math.max(1500, r * 6)
  const next = Math.min(maxDist, Math.max(minDist, cam.distance * factor))
  return { ...cam, distance: next }
}

/** Column-major perspective projection matrix (OpenGL/WebGL NDC z in [-1, 1]). */
export function perspectiveMat4(fovY: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovY / 2)
  const nf = 1 / (near - far)
  const out = new Float32Array(16)
  out[0] = f / Math.max(0.01, aspect)
  out[5] = f
  out[10] = (far + near) * nf
  out[11] = -1
  out[14] = 2 * far * near * nf
  return out
}

/** Column-major right-handed lookAt view matrix. */
export function lookAtMat4(
  eye: readonly [number, number, number],
  target: readonly [number, number, number]
): Float32Array {
  let zx = eye[0] - target[0]
  let zy = eye[1] - target[1]
  let zz = eye[2] - target[2]
  const zl = Math.hypot(zx, zy, zz) || 1
  zx /= zl
  zy /= zl
  zz /= zl

  // right = up(0,1,0) x z = (zz, 0, -zx)
  let xx = zz
  let xy = 0
  let xz = -zx
  const xl = Math.hypot(xx, xy, xz) || 1
  xx /= xl
  xy /= xl
  xz /= xl

  // trueUp = z x x
  const yx = zy * xz - zz * xy
  const yy = zz * xx - zx * xz
  const yz = zx * xy - zy * xx

  const out = new Float32Array(16)
  out[0] = xx
  out[1] = yx
  out[2] = zx
  out[4] = xy
  out[5] = yy
  out[6] = zy
  out[8] = xz
  out[9] = yz
  out[10] = zz
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2])
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2])
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2])
  out[15] = 1
  return out
}

/** Column-major 4x4 matrix multiply: out = a * b. */
export function multiplyMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16)
  for (let col = 0; col < 4; col++) {
    const c = col * 4
    const b0 = b[c]
    const b1 = b[c + 1]
    const b2 = b[c + 2]
    const b3 = b[c + 3]
    out[c] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3
    out[c + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3
    out[c + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3
    out[c + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3
  }
  return out
}

export interface MvpBuildArgs {
  cam: Camera3D
  zScale: number
  width: number
  height: number
  bounds: MapBounds
}

/** Build combined Model-View-Projection matrix for a Camera3D and viewport. */
export function buildMvp3D(a: MvpBuildArgs): Float32Array {
  const { cam, zScale, width, height, bounds } = a
  const target = mapToWorld3D({ x: cam.tx, y: cam.ty, z: cam.tz }, zScale)
  const cosP = Math.cos(cam.pitch)
  const eye: [number, number, number] = [
    target[0] + cam.distance * cosP * Math.sin(cam.yaw),
    target[1] + cam.distance * Math.sin(cam.pitch),
    target[2] + cam.distance * cosP * Math.cos(cam.yaw)
  ]
  const span = Math.max(500, boundsRadius(bounds) * 8, cam.distance * 5)
  const near = Math.max(2, cam.distance * 0.005)
  const proj = perspectiveMat4(FOV_Y_RAD, width / Math.max(1, height), near, span)
  const view = lookAtMat4(eye, target)
  return multiplyMat4(proj, view)
}

export interface ProjectView3D {
  zScale: number
  mvp: Float32Array
  width: number
  height: number
}

/** Project one map-space 3D coordinate into CSS pixels through `view.mvp`. */
export function projectPoint3D(p: MapCoord, view: ProjectView3D): ProjectedPoint3D {
  const { zScale, mvp, width, height } = view
  const [wx, wy, wz] = mapToWorld3D(p, zScale)
  const cx = mvp[0] * wx + mvp[4] * wy + mvp[8] * wz + mvp[12]
  const cy = mvp[1] * wx + mvp[5] * wy + mvp[9] * wz + mvp[13]
  const cz = mvp[2] * wx + mvp[6] * wy + mvp[10] * wz + mvp[14]
  const cw = mvp[3] * wx + mvp[7] * wy + mvp[11] * wz + mvp[15]
  if (cw <= 0.001) return { px: -9999, py: -9999, ndcZ: 2, visible: false }
  const nx = cx / cw
  const ny = cy / cw
  const nz = cz / cw
  const visible = nx >= -1.2 && nx <= 1.2 && ny >= -1.2 && ny <= 1.2 && nz >= -1 && nz <= 1
  return {
    px: (nx * 0.5 + 0.5) * width,
    py: (0.5 - ny * 0.5) * height,
    ndcZ: nz,
    visible
  }
}

/** Map an elevation `z` within `[minZ, maxZ]` to a high-contrast RGB `[0..1]` ramp. */
export function elevationRgb(z: number, minZ: number, maxZ: number): [number, number, number] {
  const span = maxZ - minZ
  const t = span > 1 ? Math.min(1, Math.max(0, (z - minZ) / span)) : 0.5
  // Deep indigo/blue -> cyan -> emerald -> warm gold/orange
  if (t < 0.33) {
    const u = t / 0.33
    return [0.22 - 0.1 * u, 0.36 + 0.44 * u, 0.92 + 0.06 * u]
  }
  if (t < 0.66) {
    const u = (t - 0.33) / 0.33
    return [0.12 + 0.34 * u, 0.8 + 0.1 * u, 0.98 - 0.52 * u]
  }
  const u = (t - 0.66) / 0.34
  return [0.46 + 0.52 * u, 0.9 - 0.32 * u, 0.46 - 0.34 * u]
}
