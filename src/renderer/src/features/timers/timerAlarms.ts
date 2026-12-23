// ============================================================================
// features/timers/timerAlarms.ts — pure respawn timer alarm engine & prefs.
// ============================================================================
//
// Pure trigger logic is node-tested with no DOM; prefs persist in localStorage
// and broadcast changes via a window CustomEvent so the always-mounted watcher
// reacts immediately without lifting state onto App.tsx.

import {
  respawnReading,
  respawnZoneKey,
  type RespawnRow
} from '../../../../shared/respawn'

export type TimerAlarmTone = 'chime' | 'bell' | 'klaxon' | 'voice'
export type TimerAlarmLeadSec = 0 | 15 | 30 | 60

export interface TimerAlarmPrefs {
  enabled: boolean
  tone: TimerAlarmTone
  leadSec: TimerAlarmLeadSec
  volume: number
  currentZoneOnly: boolean
  mutedKeys: string[]
}

export const TIMER_ALARM_TONES: readonly { id: TimerAlarmTone; label: string }[] = [
  { id: 'chime', label: 'Chime' },
  { id: 'bell', label: 'Bell' },
  { id: 'klaxon', label: 'Klaxon' },
  { id: 'voice', label: 'Voice' }
]

export const TIMER_ALARM_LEADS: readonly { sec: TimerAlarmLeadSec; label: string }[] = [
  { sec: 0, label: 'At 0s' },
  { sec: 15, label: '15s early' },
  { sec: 30, label: '30s early' },
  { sec: 60, label: '60s early' }
]

export const DEFAULT_TIMER_ALARM_PREFS: TimerAlarmPrefs = {
  enabled: false,
  tone: 'chime',
  leadSec: 0,
  volume: 0.75,
  currentZoneOnly: true,
  mutedKeys: []
}

/**
 * Maximum age past the alarm trigger timestamp that still rings.
 * Prevents cold-start or enabling alarms from blasting every overdue historical clock at once.
 */
export const ALARM_FIRE_WINDOW_MS = 10_000

const STORAGE_KEY = 'eq.timers.alarmPrefs.v1'
const PREFS_EVENT = 'eq:timer-alarm-prefs'

function isValidTone(v: unknown): v is TimerAlarmTone {
  return v === 'chime' || v === 'bell' || v === 'klaxon' || v === 'voice'
}

function isValidLead(v: unknown): v is TimerAlarmLeadSec {
  return v === 0 || v === 15 || v === 30 || v === 60
}

function clampVolume(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_TIMER_ALARM_PREFS.volume
  return Math.min(1, Math.max(0.1, Math.round(v * 100) / 100))
}

function normalizeMutedKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const k = item.trim().toLowerCase()
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(k)
    if (out.length >= 200) break
  }
  return out
}

export function normalizeTimerAlarmPrefs(raw: unknown): TimerAlarmPrefs {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_TIMER_ALARM_PREFS, mutedKeys: [] }
  const p = raw as Partial<TimerAlarmPrefs>
  return {
    enabled: p.enabled === true,
    tone: isValidTone(p.tone) ? p.tone : DEFAULT_TIMER_ALARM_PREFS.tone,
    leadSec: isValidLead(p.leadSec) ? p.leadSec : DEFAULT_TIMER_ALARM_PREFS.leadSec,
    volume: clampVolume(p.volume),
    currentZoneOnly: p.currentZoneOnly !== false,
    mutedKeys: normalizeMutedKeys(p.mutedKeys)
  }
}

export function toggleMutedMobKey(prefs: TimerAlarmPrefs, mobKey: string): TimerAlarmPrefs {
  const k = mobKey.trim().toLowerCase()
  if (!k) return prefs
  const exists = prefs.mutedKeys.includes(k)
  const mutedKeys = exists
    ? prefs.mutedKeys.filter((item) => item !== k)
    : [...prefs.mutedKeys, k]
  return { ...prefs, mutedKeys }
}

/** Stable cycle identifier so re-killing a mob arms a fresh alarm automatically. */
export function alarmCycleKey(row: Pick<RespawnRow, 'id' | 'baseTs'>, leadSec: TimerAlarmLeadSec): string {
  return `${row.id}@${String(row.baseTs)}#${String(leadSec)}`
}

export interface AlarmTrigger {
  cycleKey: string
  row: RespawnRow
  leadSec: TimerAlarmLeadSec
  message: string
}

export function formatTimerAlarmMessage(mobDisplay: string, leadSec: TimerAlarmLeadSec): string {
  return leadSec > 0
    ? `${mobDisplay} respawn due in ${String(leadSec)} seconds`
    : `${mobDisplay} respawn due`
}

function isRowEligibleForAlarm(
  row: RespawnRow,
  currentZoneKey: string,
  mutedSet: ReadonlySet<string>,
  currentZoneOnly: boolean
): boolean {
  if (row.estimateMs === undefined || row.estimateMs <= 0) return false
  if (mutedSet.has(row.key.trim().toLowerCase())) return false
  if (currentZoneOnly && respawnZoneKey(row.zone) !== currentZoneKey) return false
  return true
}

/**
 * Pure detector: returns alarms that just crossed their due (or early-warning) threshold
 * within ALARM_FIRE_WINDOW_MS and have not already fired for this spawn cycle.
 */
export function detectDueAlarms(params: {
  rows: readonly RespawnRow[]
  currentZone: string
  nowMs: number
  prefs: TimerAlarmPrefs
  alreadyFired: ReadonlySet<string>
}): AlarmTrigger[] {
  const { rows, currentZone, nowMs, prefs, alreadyFired } = params
  if (!prefs.enabled || rows.length === 0) return []

  const curZoneKey = respawnZoneKey(currentZone)
  const mutedSet = new Set(prefs.mutedKeys)
  const leadMs = prefs.leadSec * 1000
  const triggers: AlarmTrigger[] = []

  for (const row of rows) {
    if (!isRowEligibleForAlarm(row, curZoneKey, mutedSet, prefs.currentZoneOnly)) continue
    const cycleKey = alarmCycleKey(row, prefs.leadSec)
    if (alreadyFired.has(cycleKey)) continue

    const reading = respawnReading(row, nowMs)
    if (reading.seen || reading.stale) continue

    const triggerTs = row.baseTs + (row.estimateMs ?? 0) - leadMs
    const pastMs = nowMs - triggerTs
    if (pastMs >= 0 && pastMs <= ALARM_FIRE_WINDOW_MS) {
      triggers.push({
        cycleKey,
        row,
        leadSec: prefs.leadSec,
        message: formatTimerAlarmMessage(row.display, prefs.leadSec)
      })
    }
  }
  return triggers
}

export function loadTimerAlarmPrefs(): TimerAlarmPrefs {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_TIMER_ALARM_PREFS, mutedKeys: [] }
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_TIMER_ALARM_PREFS, mutedKeys: [] }
    return normalizeTimerAlarmPrefs(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_TIMER_ALARM_PREFS, mutedKeys: [] }
  }
}

export function saveTimerAlarmPrefs(next: TimerAlarmPrefs): TimerAlarmPrefs {
  const clean = normalizeTimerAlarmPrefs(next)
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean))
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<TimerAlarmPrefs>(PREFS_EVENT, { detail: clean }))
    }
  } catch {
    // Ignore storage quota / SSR errors.
  }
  return clean
}

export function subscribeTimerAlarmPrefs(listener: (prefs: TimerAlarmPrefs) => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const onCustom = (ev: Event): void => {
    const detail = (ev as CustomEvent<TimerAlarmPrefs>).detail
    listener(normalizeTimerAlarmPrefs(detail))
  }
  const onStorage = (ev: StorageEvent): void => {
    if (ev.key === STORAGE_KEY) listener(loadTimerAlarmPrefs())
  }
  window.addEventListener(PREFS_EVENT, onCustom)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(PREFS_EVENT, onCustom)
    window.removeEventListener('storage', onStorage)
  }
}
