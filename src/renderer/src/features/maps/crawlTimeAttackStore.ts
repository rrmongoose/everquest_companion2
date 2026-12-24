// ============================================================================
// features/maps/crawlTimeAttackStore.ts — cross-window localStorage sync.
// ============================================================================

import {
  EMPTY_ZONE_TA,
  type ActiveTimeAttack,
  type ZoneTimeAttackData
} from './crawlTimeAttack'

const DATA_KEY = 'eq.maps.timeAttack.v1'
const ACTIVE_KEY = 'eq.maps.timeAttackActive.v1'
const LAST_LINE_KEY = 'eq.maps.timeAttackLastLine.v1'
const SYNC_EVENT = 'eq:maps-time-attack'

/** Deduplicate identical log lines broadcast to both Maps tab and 3D Map Overlay. */
export function claimTimeAttackLine(ts: number, raw: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return true
    const sig = `${String(ts)}|${raw}`
    if (localStorage.getItem(LAST_LINE_KEY) === sig) return false
    localStorage.setItem(LAST_LINE_KEY, sig)
    return true
  } catch {
    return true
  }
}

type TimeAttackStore = Record<string, ZoneTimeAttackData>

function readDataStore(): TimeAttackStore {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(DATA_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return typeof parsed === 'object' && parsed !== null ? (parsed as TimeAttackStore) : {}
  } catch {
    return {}
  }
}

function broadcastSync(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT))
  }
}

function writeDataStore(store: TimeAttackStore): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DATA_KEY, JSON.stringify(store))
    }
    broadcastSync()
  } catch {
    // Ignore storage quota / headless errors.
  }
}

export function loadZoneTimeAttack(zoneKey: string): ZoneTimeAttackData {
  const entry = readDataStore()[zoneKey]
  if (!entry || !Array.isArray(entry.route) || !Array.isArray(entry.runs)) {
    return EMPTY_ZONE_TA
  }
  return entry
}

export function saveZoneTimeAttack(zoneKey: string, data: ZoneTimeAttackData): void {
  const store = readDataStore()
  const entries = Object.entries(store).filter(([k]) => k !== zoneKey)
  if (data.route.length > 0 || data.runs.length > 0) {
    entries.push([zoneKey, data])
  }
  writeDataStore(Object.fromEntries(entries.slice(-30)))
}

export function loadActiveTimeAttack(): ActiveTimeAttack | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(ACTIVE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ActiveTimeAttack | null
    return parsed && typeof parsed.zoneKey === 'string' ? parsed : null
  } catch {
    return null
  }
}

export function saveActiveTimeAttack(active: ActiveTimeAttack | null): void {
  try {
    if (typeof localStorage !== 'undefined') {
      if (active) localStorage.setItem(ACTIVE_KEY, JSON.stringify(active))
      else localStorage.removeItem(ACTIVE_KEY)
    }
    broadcastSync()
  } catch {
    // Ignore storage quota / headless errors.
  }
}

export function subscribeTimeAttack(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const onStorage = (e: StorageEvent): void => {
    if (e.key === DATA_KEY || e.key === ACTIVE_KEY) listener()
  }
  window.addEventListener(SYNC_EVENT, listener)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(SYNC_EVENT, listener)
    window.removeEventListener('storage', onStorage)
  }
}
