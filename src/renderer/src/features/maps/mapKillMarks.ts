// ============================================================================
// features/maps/mapKillMarks.ts — live kill-location markers & cleanse logic.
// ============================================================================
//
// Pure, node-testable kill line parser, spatial clustering, age/type cleansing,
// and per-zone localStorage sync shared by the 3D Map tab and 3D Map Overlay.

import { CONSIDER_FACTION_RUNGS } from '../../../../shared/considerFaction'
import { mapFromLoc, type EqLoc } from './mapGeometry'

export type KillMarksMode = 'off' | 'rare' | 'named' | 'all'

export interface KillMark {
  id: string
  name: string
  x: number
  y: number
  z: number
  ns: number
  ew: number
  isNamed: boolean
  /** True when confirmed via `- a rare creature -` in `/con` (Dungeon Crawl required kill). */
  isRare?: boolean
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

export interface ParsedCon {
  name: string
  isRare: boolean
  level?: number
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

const CON_LINE_RE = /^(.+?)\s+--\s+.+?\(Lvl:\s*(\d+)\)\s*$/i
const RARE_INFIX_RE = /\s+-\s+a rare creature\s+-$/i

/**
 * Parse an EverQuest Legends `/con` line and detect the `- a rare creature -` infix:
 *   A necrosis scarab - a rare creature - scowls at you, ready to attack -- it appears to be quite formidable. (Lvl: 53)
 */
export function parseConLogLine(raw: string): ParsedCon | null {
  const text = raw.replace(/^\[[^\]]+\]\s*/, '').trim()
  const match = CON_LINE_RE.exec(text)
  if (!match) return null
  const head = match[1].trim()
  const level = Number(match[2])
  const headLower = head.toLowerCase()
  for (const { phrase } of CONSIDER_FACTION_RUNGS) {
    if (!headLower.endsWith(phrase)) continue
    const rawMob = head.slice(0, head.length - phrase.length).trim()
    if (!rawMob) return null
    if (RARE_INFIX_RE.test(rawMob)) {
      const name = rawMob.replace(RARE_INFIX_RE, '').trim()
      return name ? { name, isRare: true, level } : null
    }
    return { name: rawMob, isRare: false, level }
  }
  return null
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
  confirmedRare?: boolean
}

function isWithinCluster(m: KillMark, pos: { x: number; y: number; z: number }): boolean {
  const dx = m.x - pos.x
  const dy = m.y - pos.y
  return dx * dx + dy * dy <= CLUSTER_XY_SQ && Math.abs(m.z - pos.z) <= CLUSTER_Z_MAX
}

/**
 * Record one kill at the player's current `/loc`.
 * Clusters repeat kills of the same mob within ~34 map units and ignores
 * duplicate broadcasts from the same log timestamp across windows.
 */
export function recordKillMark(a: RecordKillArgs): KillMark[] {
  const { prev, kill, loc, nowMs, logTs, inCrawl, confirmedRare = false } = a
  const pos = mapFromLoc(loc)
  const wantKey = kill.name.toLowerCase()
  const effectiveNamed = kill.isNamed || confirmedRare

  for (let i = prev.length - 1; i >= 0; i--) {
    const m = prev[i]
    if (m.name.toLowerCase() !== wantKey) continue
    if (m.lastLogTs === logTs && Math.abs(nowMs - m.lastTs) < 5_000) {
      return prev as KillMark[]
    }
    if (isWithinCluster(m, pos)) {
      const updated: KillMark = {
        ...m,
        isNamed: m.isNamed || effectiveNamed,
        isRare: m.isRare === true || confirmedRare,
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
    isNamed: effectiveNamed,
    isRare: confirmedRare,
    count: 1,
    firstTs: nowMs,
    lastTs: nowMs,
    lastLogTs: logTs,
    inCrawl
  }
  const next = [...prev, created]
  return next.length > MAX_MARKS_PER_ZONE ? next.slice(next.length - MAX_MARKS_PER_ZONE) : next
}

/** Upgrade any existing kill mark matching a newly confirmed Rare Creature con. */
export function promoteRareKillMarks(marks: readonly KillMark[], mobName: string): KillMark[] {
  const key = mobName.trim().toLowerCase()
  if (!key) return marks as KillMark[]
  let changed = false
  const next = marks.map((m) => {
    if (m.name.toLowerCase() !== key || (m.isRare && m.isNamed)) return m
    changed = true
    return { ...m, isNamed: true, isRare: true }
  })
  return changed ? next : (marks as KillMark[])
}

/** Filter marks according to the active display mode. */
export function visibleKillMarks(marks: readonly KillMark[], mode: KillMarksMode): KillMark[] {
  if (mode === 'off') return []
  if (mode === 'rare') return marks.filter((m) => Boolean(m.isRare))
  if (mode === 'named') return marks.filter((m) => m.isNamed || Boolean(m.isRare))
  return marks as KillMark[]
}

export function removeKillMark(marks: readonly KillMark[], id: string): KillMark[] {
  return marks.filter((m) => m.id !== id)
}

export function cleanseTrashKillMarks(marks: readonly KillMark[]): KillMark[] {
  return marks.filter((m) => m.isNamed || Boolean(m.isRare))
}

export function cleanseNonRareKillMarks(marks: readonly KillMark[]): KillMark[] {
  return marks.filter((m) => Boolean(m.isRare))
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
  if (cur === 'off') return 'rare'
  if (cur === 'rare') return 'named'
  if (cur === 'named') return 'all'
  return 'off'
}

// ---- Per-zone persistence & cross-window sync ----

const STORAGE_KEY = 'eq.maps.killMarks.v1'
const RARE_MOBS_KEY = 'eq.maps.rareMobs.v1'
const SYNC_EVENT = 'eq:maps-kill-marks'

type KillMarkStore = Record<string, KillMark[]>
type RareMobStore = Record<string, string[]>

function readRareStore(): RareMobStore {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(RARE_MOBS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return typeof parsed === 'object' && parsed !== null ? (parsed as RareMobStore) : {}
  } catch {
    return {}
  }
}

function writeRareStore(store: RareMobStore): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RARE_MOBS_KEY, JSON.stringify(store))
    }
  } catch {
    // Ignore quota / headless errors.
  }
}

export function loadZoneRareMobs(zoneKey: string): string[] {
  const list = readRareStore()[zoneKey]
  return Array.isArray(list) ? list : []
}

export function rememberZoneRareMob(zoneKey: string, mobName: string): void {
  const key = mobName.trim().toLowerCase()
  if (!key) return
  const store = readRareStore()
  const prev = Array.isArray(store[zoneKey]) ? store[zoneKey] : []
  if (prev.includes(key)) return
  const next = [...prev, key].slice(-120)
  const entries = Object.entries(store).filter(([k]) => k !== zoneKey)
  entries.push([zoneKey, next])
  writeRareStore(Object.fromEntries(entries.slice(-30)))
}

export function forgetZoneRareMob(zoneKey: string, mobName: string): void {
  const key = mobName.trim().toLowerCase()
  if (!key) return
  const store = readRareStore()
  const prev = Array.isArray(store[zoneKey]) ? store[zoneKey] : []
  if (!prev.includes(key)) return
  const next = prev.filter((item) => item !== key)
  const entries = Object.entries(store).filter(([k]) => k !== zoneKey)
  if (next.length > 0) entries.push([zoneKey, next])
  writeRareStore(Object.fromEntries(entries))
}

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
