// ============================================================================
// features/maps/mapKillMarks.ts — live kill-location markers & cleanse logic.
// ============================================================================
//
// Pure, node-testable kill line parser, spatial clustering, age/type cleansing,
// and per-zone localStorage sync shared by the 3D Map tab and 3D Map Overlay.

import { mapFromLoc, type EqLoc } from './mapGeometry'

export type KillMarksMode = 'off' | 'named' | 'all'

export interface KillMark {
  id: string
  name: string
  x: number
  y: number
  z: number
  ns: number
  ew: number
  isNamed: boolean
  count: number
  firstTs: number
  lastTs: number
  /** Log line timestamp of the most recent kill; prevents double-counting across two open windows. */
  lastLogTs: number
  inCrawl: boolean
}

export interface ParsedKill {
  name: string
  isNamed: boolean
}

const YOU_SLAIN_RE = /^You have slain (.+)!$/i
const OTHER_SLAIN_RE = /^(.+?)\s+has been slain by\s+(.+)!$/i
const PET_SUFFIX_RE = /\s+pet$/i
const ARTICLE_TRASH_RE = /^(?:a|an)\s+/i
const GENERIC_TRASH_RE =
  /^(?:froglok\s+(?:bok|dar|jin|kor|krup|il|ton|gaz|tuk|wan|scry|ghoul)\b|dar\s+ghoul\b|goblin\s+|sarnak\s+|iksar\s+|drolvarg\s+|skeletal\s+|spectral\s+warrior|greater\s+skeleton|large\s+skeleton)/i

/** Heuristic distinction between likely named/boss spawns and common dungeon trash. */
export function isLikelyNamedKill(name: string): boolean {
  const clean = name.trim()
  if (!clean || ARTICLE_TRASH_RE.test(clean) || GENERIC_TRASH_RE.test(clean)) return false
  if (/^[A-Z]/.test(clean)) return true
  // Lowercase non-article names without generic trash prefixes (e.g. "crypt caretaker", "froglok chef")
  return !/\b(?:knight|shaman|wizard|warrior|cleric|monk|rogue|necromancer|enchanter|magician|bard|paladin|ranger|druid|shadowknight|guard|sentry|scout|footman|soldier|grunt|initiate|acolyte|apprentice|disciple|minion|servant|slave|peon|worker|hatchling|whelp|drake|wurm|wyvern|beetle|scarab|spider|rat|bat|snake|wolf|bear|orc|gnoll|kobold)\b$/i.test(
    clean
  )
}

/** Extract the slain creature name from a raw EQ log line, or null if not a mob kill. */
export function parseKillLogLine(raw: string): ParsedKill | null {
  const text = raw.replace(/^\[[^\]]+\]\s*/, '').trim()
  if (!text) return null

  let mob: string | null = null
  const m1 = YOU_SLAIN_RE.exec(text)
  if (m1) {
    mob = m1[1].trim()
  } else {
    const m2 = OTHER_SLAIN_RE.exec(text)
    if (m2) {
      const victim = m2[1].trim()
      if (!/^you$/i.test(victim)) mob = victim
    }
  }
  if (!mob || mob.length < 2 || PET_SUFFIX_RE.test(mob)) return null
  return { name: mob, isNamed: isLikelyNamedKill(mob) }
}

const CLUSTER_XY_SQ = 34 * 34
const CLUSTER_Z_MAX = 24
const MAX_MARKS_PER_ZONE = 200

export interface RecordKillArgs {
  prev: readonly KillMark[]
  kill: ParsedKill
  loc: EqLoc
  nowMs: number
  logTs: number
  inCrawl: boolean
}

/**
 * Record one kill at the player's current `/loc`.
 * Clusters repeat kills of the same mob within ~34 map units and ignores
 * duplicate broadcasts from the same log timestamp across windows.
 */
export function recordKillMark(a: RecordKillArgs): KillMark[] {
  const { prev, kill, loc, nowMs, logTs, inCrawl } = a
  const pos = mapFromLoc(loc)
  const wantKey = kill.name.toLowerCase()

  for (let i = prev.length - 1; i >= 0; i--) {
    const m = prev[i]
    if (m.name.toLowerCase() !== wantKey) continue
    if (m.lastLogTs === logTs && Math.abs(nowMs - m.lastTs) < 5_000) {
      return prev as KillMark[]
    }
    const dx = m.x - pos.x
    const dy = m.y - pos.y
    const dz = Math.abs(m.z - pos.z)
    if (dx * dx + dy * dy <= CLUSTER_XY_SQ && dz <= CLUSTER_Z_MAX) {
      const updated: KillMark = {
        ...m,
        count: m.count + 1,
        lastTs: nowMs,
        lastLogTs: logTs,
        inCrawl: m.inCrawl || inCrawl
      }
      const next = [...prev]
      next[i] = updated
      return next
    }
  }

  const created: KillMark = {
    id: `${wantKey}@${String(Math.round(pos.x))},${String(Math.round(pos.y))},${String(Math.round(pos.z))}#${String(nowMs)}`,
    name: kill.name,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    ns: loc.ns,
    ew: loc.ew,
    isNamed: kill.isNamed,
    count: 1,
    firstTs: nowMs,
    lastTs: nowMs,
    lastLogTs: logTs,
    inCrawl
  }
  const next = [...prev, created]
  return next.length > MAX_MARKS_PER_ZONE ? next.slice(next.length - MAX_MARKS_PER_ZONE) : next
}

/** Filter marks according to the active display mode. */
export function visibleKillMarks(marks: readonly KillMark[], mode: KillMarksMode): KillMark[] {
  if (mode === 'off') return []
  if (mode === 'named') return marks.filter((m) => m.isNamed)
  return marks as KillMark[]
}

export function removeKillMark(marks: readonly KillMark[], id: string): KillMark[] {
  return marks.filter((m) => m.id !== id)
}

export function cleanseTrashKillMarks(marks: readonly KillMark[]): KillMark[] {
  return marks.filter((m) => m.isNamed)
}

export function cleanseKillMarksOlderThan(
  marks: readonly KillMark[],
  maxAgeMs: number,
  nowMs: number
): KillMark[] {
  const cutoff = nowMs - maxAgeMs
  return marks.filter((m) => m.lastTs >= cutoff)
}

export function nextKillMarksMode(cur: KillMarksMode): KillMarksMode {
  return cur === 'off' ? 'named' : cur === 'named' ? 'all' : 'off'
}

// ---- Per-zone persistence & cross-window sync ----

const STORAGE_KEY = 'eq.maps.killMarks.v1'
const SYNC_EVENT = 'eq:maps-kill-marks'

type KillMarkStore = Record<string, KillMark[]>

function readStore(): KillMarkStore {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return typeof parsed === 'object' && parsed !== null ? (parsed as KillMarkStore) : {}
  } catch {
    return {}
  }
}

function writeStore(store: KillMarkStore): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SYNC_EVENT))
    }
  } catch {
    // Ignore quota / headless errors.
  }
}

export function loadZoneKillMarks(zoneKey: string): KillMark[] {
  const store = readStore()
  const list = store[zoneKey]
  return Array.isArray(list) ? list : []
}

export function saveZoneKillMarks(zoneKey: string, marks: readonly KillMark[]): void {
  const store = readStore()
  const entries = Object.entries(store).filter(([k]) => k !== zoneKey)
  if (marks.length > 0) entries.push([zoneKey, marks.slice(-MAX_MARKS_PER_ZONE)])
  const trimmed = entries.length > 30 ? entries.slice(entries.length - 30) : entries
  writeStore(Object.fromEntries(trimmed))
}

export function subscribeZoneKillMarks(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const onStorage = (e: StorageEvent): void => {
    if (e.key === STORAGE_KEY) listener()
  }
  window.addEventListener(SYNC_EVENT, listener)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(SYNC_EVENT, listener)
    window.removeEventListener('storage', onStorage)
  }
}
