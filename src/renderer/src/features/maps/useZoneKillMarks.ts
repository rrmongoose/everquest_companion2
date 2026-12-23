// ============================================================================
// features/maps/useZoneKillMarks.ts — live kill marker tracker & cleanse hook.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import type { LogLine } from '@shared/types'
import type { EqLoc } from './mapGeometry'
import {
  cleanseKillMarksOlderThan,
  cleanseTrashKillMarks,
  loadZoneKillMarks,
  parseKillLogLine,
  recordKillMark,
  removeKillMark,
  saveZoneKillMarks,
  subscribeZoneKillMarks,
  type KillMark,
  type KillMarksMode
} from './mapKillMarks'

export interface ZoneKillMarksHandle {
  marks: readonly KillMark[]
  removeOne: (id: string) => void
  clearTrash: () => void
  clearOlderThan: (maxAgeMs: number) => void
  clearAll: () => void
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

  const latestRef = useRef({ zoneKey, locMarker, mode, inCrawl })
  latestRef.current = { zoneKey, locMarker, mode, inCrawl }

  useEffect(() => {
    setMarks(zoneKey ? loadZoneKillMarks(zoneKey) : [])
  }, [zoneKey])

  useEffect(() => {
    if (!zoneKey) return () => undefined
    return subscribeZoneKillMarks(() => setMarks(loadZoneKillMarks(zoneKey)))
  }, [zoneKey])

  useEffect(() => {
    return onLine((line) => {
      const cur = latestRef.current
      if (!cur.zoneKey || !cur.locMarker || cur.mode === 'off') return
      const kill = parseKillLogLine(line.raw)
      if (!kill) return
      if (cur.mode === 'named' && !kill.isNamed) return
      const existing = loadZoneKillMarks(cur.zoneKey)
      const next = recordKillMark({
        prev: existing,
        kill,
        loc: cur.locMarker,
        nowMs: Date.now(),
        logTs: line.ts,
        inCrawl: cur.inCrawl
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
  const clearOlderThan = useCallback(
    (maxAgeMs: number) => mutate((prev) => cleanseKillMarksOlderThan(prev, maxAgeMs, Date.now())),
    [mutate]
  )
  const clearAll = useCallback(() => mutate(() => []), [mutate])

  return { marks, removeOne, clearTrash, clearOlderThan, clearAll }
}
