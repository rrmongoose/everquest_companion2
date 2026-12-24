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

export const FOG_RADIUS_MIN = 20
export const FOG_RADIUS_MAX = 250
export const FOG_RADIUS_STEP = 5
export const FOG_RADIUS_DEFAULT = 65

export interface FogRadiusSpec {
  /** Horizontal reveal radius in EQ map units. */
  xyRadius: number
  /** Vertical Z half-height so upper floors do not reveal lower floors. */
  zHalfHeight: number
}

/** Clamp a numeric fog radius (or migrate legacy 'sm'/'md'/'lg' presets) into [20, 250]. */
export function clampFogRadius(raw: unknown): number {
  if (raw === 'sm') return 55
  if (raw === 'md') return FOG_RADIUS_DEFAULT
  if (raw === 'lg') return 140
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return FOG_RADIUS_DEFAULT
  const snapped = Math.round(raw / FOG_RADIUS_STEP) * FOG_RADIUS_STEP
  return Math.min(FOG_RADIUS_MAX, Math.max(FOG_RADIUS_MIN, snapped))
}

export function resolveFogRadius(radius: number): FogRadiusSpec {
  const xyRadius = clampFogRadius(radius)
  return {
    xyRadius,
    zHalfHeight: Math.max(14, Math.round(xyRadius * 0.35))
  }
}

// ---- Dungeon Crawl log detector (verified against live EQ Legends logs) ----

const INSTANCE_CREATE_RE = /Player\s+\S+\s+creating instance\s+(.+?)\s+\d+\./i
const INSTANCE_AVAIL_RE = /^.+?\s+is now available to you\./i
const SOLO_GROUP_TAG_RE = /\s-\s*(?:Solo|Group)\b/i
const REMOVED_FROM_RE = /\bhas been removed from\s+(.+?)\./i
const CRAWL_VICTORY_RE =
  /^(?:You have completed the Dungeon Crawl|You gained reward experience from the Dungeon Crawl)/i
const ENTERED_ZONE_RE = /You have entered (.+?)\./
const NON_ZONE_MSG_RE = /^(?:an area where|a pvp|a non-pvp|the arena|an? safe)/i

export type CrawlLogSignal =
  | { kind: 'crawl-armed'; zone: string }
  | { kind: 'non-crawl-armed' }
  | { kind: 'crawl-victory' }
  | { kind: 'entered'; zone: string; isSoloOrGroup: boolean; hasTier: boolean }
  | { kind: 'removed' }

/** Classify one raw EQ log line for Dungeon Crawl lifecycle detection. */
export function parseCrawlLogLine(raw: string): CrawlLogSignal | null {
  const stripped = raw.replace(/^\[[^\]]+\]\s*/, '').trim()
  if (!stripped) return null
  if (CRAWL_VICTORY_RE.test(stripped)) return { kind: 'crawl-victory' }
  const cm = INSTANCE_CREATE_RE.exec(stripped)
  if (cm) return { kind: 'crawl-armed', zone: cm[1].trim() }
  if (INSTANCE_AVAIL_RE.test(stripped)) {
    if (SOLO_GROUP_TAG_RE.test(stripped)) return { kind: 'non-crawl-armed' }
    const z = stripped.replace(/\s+is now available to you\.$/i, '').trim()
    return z ? { kind: 'crawl-armed', zone: z } : null
  }
  if (REMOVED_FROM_RE.test(stripped)) return { kind: 'removed' }
  const em = ENTERED_ZONE_RE.exec(stripped)
  if (em) {
    const z = em[1].trim()
    if (!z || NON_ZONE_MSG_RE.test(z)) return null
    return {
      kind: 'entered',
      zone: z,
      isSoloOrGroup: SOLO_GROUP_TAG_RE.test(z),
      hasTier: /\s+\d+\s*\([^)]+\)\s*$/.test(z)
    }
  }
  return null
}

/**
 * Determine whether the most recent zone entry in a chronological array of log lines
 * entered a Dungeon Crawl instance (true) vs open world / Solo / Group instance (false).
 */
export function detectActiveDungeonCrawl(lines: readonly string[]): boolean {
  let armedZone: string | null = null
  let inCrawl = false
  for (const line of lines) {
    const sig = parseCrawlLogLine(line)
    if (!sig) continue
    if (sig.kind === 'crawl-armed') {
      armedZone = sig.zone.toLowerCase()
    } else if (sig.kind === 'non-crawl-armed') {
      armedZone = null
    } else if (sig.kind === 'removed') {
      armedZone = null
      inCrawl = false
    } else if (sig.kind === 'entered') {
      const base = sig.zone.replace(/\s+\d+\s*\([^)]+\)\s*$/, '').trim().toLowerCase()
      const matchesArmed = armedZone !== null && base === armedZone
      inCrawl = !sig.isSoloOrGroup && sig.hasTier && matchesArmed
      armedZone = null
    }
  }
  return inCrawl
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
