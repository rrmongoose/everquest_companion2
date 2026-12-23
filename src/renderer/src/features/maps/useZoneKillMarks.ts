// ============================================================================
// features/maps/useZoneKillMarks.ts — live kill marker tracker & cleanse hook.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import type { LogLine } from '@shared/types'
import type { EqLoc } from './mapGeometry'
import {
  cleanseKillMarksOlderThan,
  cleanseNonRareKillMarks,
  cleanseTrashKillMarks,
  forgetZoneRareMob,
  loadZoneKillMarks,
  loadZoneRareMobs,
  parseConLogLine,
  parseKillLogLine,
  promoteRareKillMarks,
  recordKillMark,
  rememberZoneRareMob,
  removeKillMark,
  saveZoneKillMarks,
  subscribeZoneKillMarks,
  type KillMark,
  type KillMarksMode
} from './mapKillMarks'

const RECENT_CON_TTL_MS = 5 * 60 * 1000

export interface ZoneKillMarksHandle {
  marks: readonly KillMark[]
  removeOne: (id: string) => void
  clearTrash: () => void
  clearNonRare: () => void
  clearOlderThan: (maxAgeMs: number) => void
  clearAll: () => void
}

function isKillAllowedByMode(mode: KillMarksMode, isNamed: boolean, confirmedRare: boolean): boolean {
  if (mode === 'off') return false
  if (mode === 'rare') return confirmedRare
  if (mode === 'named') return isNamed || confirmedRare
  return true
}

function resolveConfirmedRare(
  zoneKey: string,
  mobName: string,
  recentCons: Map<string, { rare: boolean; ts: number }>,
  nowMs: number
): boolean {
  const key = mobName.trim().toLowerCase()
  const recent = recentCons.get(key)
  if (recent && nowMs - recent.ts <= RECENT_CON_TTL_MS) return recent.rare
  return loadZoneRareMobs(zoneKey).includes(key)
}

function handleConEvent(
  zoneKey: string,
  con: { name: string; isRare: boolean },
  recentCons: Map<string, { rare: boolean; ts: number }>,
  nowMs: number
): KillMark[] | null {
  recentCons.set(con.name.toLowerCase(), { rare: con.isRare, ts: nowMs })
  if (!con.isRare) {
    forgetZoneRareMob(zoneKey, con.name)
    return null
  }
  rememberZoneRareMob(zoneKey, con.name)
  const existing = loadZoneKillMarks(zoneKey)
  const promoted = promoteRareKillMarks(existing, con.name)
  if (promoted === existing) return null
  saveZoneKillMarks(zoneKey, promoted)
  return promoted
}

export function useZoneKillMarks(args: {
  zoneKey: string | null
  locMarker: EqLoc | null
  mode: KillMarksMode
  inCrawl: boolean
  onLine: (cb: (line: LogLine) => void) => () => void
}): ZoneKillMarksHandle {
  const { zoneKey, locMarker, mode, inCrawl, onLine } = args
  const [marks, setMarks] = useState<KillMark[]>(() => (zoneKey ? loadZoneKillMarks(zoneKey) : []))
  const recentConsRef = useRef<Map<string, { rare: boolean; ts: number }>>(new Map())

  const latestRef = useRef({ zoneKey, locMarker, mode, inCrawl })
  latestRef.current = { zoneKey, locMarker, mode, inCrawl }

  useEffect(() => {
    recentConsRef.current.clear()
    setMarks(zoneKey ? loadZoneKillMarks(zoneKey) : [])
  }, [zoneKey])

  useEffect(() => {
    if (!zoneKey) return () => undefined
    return subscribeZoneKillMarks(() => setMarks(loadZoneKillMarks(zoneKey)))
  }, [zoneKey])

  useEffect(() => {
    return onLine((line) => {
      const cur = latestRef.current
      if (!cur.zoneKey) return
      const nowMs = Date.now()
      const con = parseConLogLine(line.raw)
      if (con) {
        const promoted = handleConEvent(cur.zoneKey, con, recentConsRef.current, nowMs)
        if (promoted) setMarks(promoted)
        return
      }
      if (!cur.locMarker || cur.mode === 'off') return
      const kill = parseKillLogLine(line.raw)
      if (!kill) return
      const confirmedRare = resolveConfirmedRare(cur.zoneKey, kill.name, recentConsRef.current, nowMs)
      if (!isKillAllowedByMode(cur.mode, kill.isNamed, confirmedRare)) return
      const existing = loadZoneKillMarks(cur.zoneKey)
      const next = recordKillMark({
        prev: existing,
        kill,
        loc: cur.locMarker,
        nowMs,
        logTs: line.ts,
        inCrawl: cur.inCrawl,
        confirmedRare
      })
      if (next !== existing) {
        saveZoneKillMarks(cur.zoneKey, next)
        setMarks(next)
      }
    })
  }, [onLine])

  const mutate = useCallback(
    (fn: (prev: readonly KillMark[]) => KillMark[]) => {
      if (!zoneKey) return
      const next = fn(loadZoneKillMarks(zoneKey))
      saveZoneKillMarks(zoneKey, next)
      setMarks(next)
    },
    [zoneKey]
  )

  const removeOne = useCallback((id: string) => mutate((prev) => removeKillMark(prev, id)), [mutate])
  const clearTrash = useCallback(() => mutate(cleanseTrashKillMarks), [mutate])
  const clearNonRare = useCallback(() => mutate(cleanseNonRareKillMarks), [mutate])
  const clearOlderThan = useCallback(
    (maxAgeMs: number) => mutate((prev) => cleanseKillMarksOlderThan(prev, maxAgeMs, Date.now())),
    [mutate]
  )
  const clearAll = useCallback(() => mutate(() => []), [mutate])

  return { marks, removeOne, clearTrash, clearNonRare, clearOlderThan, clearAll }
}
