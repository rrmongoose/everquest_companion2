// ============================================================================
// features/maps/mapCrawl.ts — Dungeon Crawl mode: named-spawn filter & 3D Fog of War.
// ============================================================================
//
// Pure, node-testable helpers shared by the 3D Map tab and the floating 3D Map Overlay.

import type { MapPoint } from '../../../../shared/maps'
import { mapFromLoc, type EqLoc, type MapCoord } from './mapGeometry'

/** Explored 3D anchor in map-file coordinates (x=East, y=South, z=Elevation). */
export interface ExploredNode {
  x: number
  y: number
  z: number
}

export type FogRadiusId = 'sm' | 'md' | 'lg'

export interface FogRadiusSpec {
  id: FogRadiusId
  label: string
  /** Horizontal reveal radius in EQ map units. */
  xyRadius: number
  /** Vertical Z half-height so upper floors do not reveal lower floors. */
  zHalfHeight: number
}

export const FOG_RADIUS_PRESETS: readonly FogRadiusSpec[] = [
  { id: 'sm', label: 'S', xyRadius: 110, zHalfHeight: 38 },
  { id: 'md', label: 'M', xyRadius: 175, zHalfHeight: 52 },
  { id: 'lg', label: 'L', xyRadius: 260, zHalfHeight: 68 }
]

export function resolveFogRadius(id: FogRadiusId): FogRadiusSpec {
  return FOG_RADIUS_PRESETS.find((p) => p.id === id) ?? FOG_RADIUS_PRESETS[1]
}

// ---- Named-mob label classifier (Brewall + default pack conventions) ----

const ZONE_LINE_RE = /^(?:to|from|zone)\s+/i
const NAMED_TAG_RE = /\((?:hunter|raid|named|roam|roamer|rare|ph|boss|spawn)\)/i
const LANDMARK_RE =
  /\b(?:door|wall|passage|water|hall|room|library|lab(?:oratory)?|disco|crypt|jail|camp|bridge|fall|trap|stair|stairs|lift|portal|exit|entrance|safe|banish|firepot|key|secret|wing|floor|tunnel|cave|temple|tower|pyramid|courtyard|throne|altar|pool|dock|boat|port|ring|spire|shrine|statue|well|pit|cell|gate|arch|chasm|lava|zone|ledge|ramp|elevator|drop|bank|guild|forge|oven|pottery|kiln|brew|loom|vendor|merchant|soulbinder|guard|click)\b/i

function isRedZoneLineColor(pt: Pick<MapPoint, 'r' | 'g' | 'b'>): boolean {
  return pt.r >= 200 && pt.g <= 45 && pt.b <= 45
}

function isLandmarkColor(pt: Pick<MapPoint, 'r' | 'g' | 'b'>): boolean {
  const isWhite = pt.r >= 200 && pt.g >= 200 && pt.b >= 200
  const isYellow = pt.r >= 200 && pt.g >= 200 && pt.b <= 70
  const isCyanBlue = pt.r <= 80 && pt.g >= 140 && pt.b >= 180
  return isWhite || isYellow || isCyanBlue
}

function isNamedMobColor(pt: Pick<MapPoint, 'r' | 'g' | 'b'>): boolean {
  const isHunterBrown = pt.r >= 85 && pt.r <= 175 && pt.g >= 35 && pt.g <= 105 && pt.b <= 45
  const isRaidOrange = pt.r >= 200 && pt.g >= 85 && pt.g <= 170 && pt.b <= 45
  const isMobBlack = pt.r <= 25 && pt.g <= 25 && pt.b <= 25
  return isHunterBrown || isRaidOrange || isMobBlack
}

/**
 * True when a map pack label represents a traditional named/roaming/raid mob spawn
 * rather than a zone line, room landmark, door, or hazard.
 */
export function isNamedMobLabel(pt: Pick<MapPoint, 'display' | 'r' | 'g' | 'b'>): boolean {
  const text = pt.display.trim()
  if (!text) return false
  if (ZONE_LINE_RE.test(text) || isRedZoneLineColor(pt)) return false
  if (NAMED_TAG_RE.test(text)) return true
  if (isLandmarkColor(pt) || LANDMARK_RE.test(text)) return false
  return isNamedMobColor(pt)
}

// ---- 3D Fog of War spatial exploration tracker ----

const MIN_NODE_STEP_SQ = 22 * 22
const MAX_EXPLORED_NODES = 600

/** Add a live `/loc` to the explored node list if moved meaningfully from existing nodes. */
export function addExploredLoc(prev: readonly ExploredNode[], loc: EqLoc): ExploredNode[] {
  const pos: MapCoord = mapFromLoc(loc)
  for (let i = prev.length - 1; i >= 0; i--) {
    const n = prev[i]
    const dx = n.x - pos.x
    const dy = n.y - pos.y
    const dz = n.z - pos.z
    if (dx * dx + dy * dy + dz * dz < MIN_NODE_STEP_SQ) return prev as ExploredNode[]
  }
  const next: ExploredNode[] = [...prev, { x: pos.x, y: pos.y, z: pos.z }]
  return next.length > MAX_EXPLORED_NODES ? next.slice(next.length - MAX_EXPLORED_NODES) : next
}

/** Build an explored-node list from an existing breadcrumb trail. */
export function exploredFromTrail(trail: readonly EqLoc[]): ExploredNode[] {
  let acc: ExploredNode[] = []
  for (const loc of trail) acc = addExploredLoc(acc, loc)
  return acc
}

export interface FogBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

/** Precompute an expanded AABB around all explored nodes for O(1) rejection of far geometry. */
export function computeFogBounds(nodes: readonly ExploredNode[], spec: FogRadiusSpec): FogBounds | null {
  if (nodes.length === 0) return null
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const n of nodes) {
    if (n.x < minX) minX = n.x
    if (n.x > maxX) maxX = n.x
    if (n.y < minY) minY = n.y
    if (n.y > maxY) maxY = n.y
    if (n.z < minZ) minZ = n.z
    if (n.z > maxZ) maxZ = n.z
  }
  return {
    minX: minX - spec.xyRadius,
    maxX: maxX + spec.xyRadius,
    minY: minY - spec.xyRadius,
    maxY: maxY + spec.xyRadius,
    minZ: minZ - spec.zHalfHeight,
    maxZ: maxZ + spec.zHalfHeight
  }
}

/** True when 3D map coordinate `(x, y, z)` lies inside any explored 3D cylinder. */
export function isPointExplored(
  pos: { x: number; y: number; z: number },
  nodes: readonly ExploredNode[],
  spec: FogRadiusSpec,
  box: FogBounds | null
): boolean {
  if (!box || nodes.length === 0) return false
  if (
    pos.x < box.minX ||
    pos.x > box.maxX ||
    pos.y < box.minY ||
    pos.y > box.maxY ||
    pos.z < box.minZ ||
    pos.z > box.maxZ
  ) {
    return false
  }
  const rSq = spec.xyRadius * spec.xyRadius
  const zHalf = spec.zHalfHeight
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]
    if (Math.abs(pos.z - n.z) > zHalf) continue
    const dx = pos.x - n.x
    const dy = pos.y - n.y
    if (dx * dx + dy * dy <= rSq) return true
  }
  return false
}

// ---- Per-zone fog persistence (syncs across Maps tab & 3D Map Overlay) ----

const FOG_STORAGE_KEY = 'eq.maps.fogExplored.v1'
const FOG_EVENT = 'eq:maps-fog-updated'

type FogStoreMap = Record<string, ExploredNode[]>

function readFogStore(): FogStoreMap {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(FOG_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return typeof parsed === 'object' && parsed !== null ? (parsed as FogStoreMap) : {}
  } catch {
    return {}
  }
}

function writeFogStore(store: FogStoreMap): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FOG_STORAGE_KEY, JSON.stringify(store))
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(FOG_EVENT))
    }
  } catch {
    // Ignore storage quota / headless errors.
  }
}

export function loadZoneFog(zoneKey: string): ExploredNode[] {
  const store = readFogStore()
  const list = store[zoneKey]
  return Array.isArray(list) ? list : []
}

export function saveZoneFog(zoneKey: string, nodes: readonly ExploredNode[]): void {
  const store = readFogStore()
  const entries = Object.entries(store).filter(([k]) => k !== zoneKey)
  entries.push([zoneKey, nodes.slice(-MAX_EXPLORED_NODES)])
  const trimmed = entries.length > 12 ? entries.slice(entries.length - 12) : entries
  writeFogStore(Object.fromEntries(trimmed))
}

export function clearZoneFog(zoneKey: string): void {
  const store = readFogStore()
  if (!(zoneKey in store)) return
  const entries = Object.entries(store).filter(([k]) => k !== zoneKey)
  writeFogStore(Object.fromEntries(entries))
}

export function subscribeZoneFog(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const onStorage = (e: StorageEvent): void => {
    if (e.key === FOG_STORAGE_KEY) listener()
  }
  window.addEventListener(FOG_EVENT, listener)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(FOG_EVENT, listener)
    window.removeEventListener('storage', onStorage)
  }
}
