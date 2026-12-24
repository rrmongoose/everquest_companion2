// ============================================================================
// features/maps/useCrawlTimeAttack.ts — live Time Attack hook & route manager.
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LogLine } from '@shared/types'
import type { EqLoc } from './mapGeometry'
import { parseCrawlLogLine } from './mapCrawl'
import {
  forgetZoneRareMob,
  loadZoneKillMarks,
  loadZoneRareMobs,
  parseConLogLine,
  parseKillLogLine,
  rememberZoneRareMob
} from './mapKillMarks'
import {
  EMPTY_ZONE_TA,
  applyCombatToActiveRun,
  createArmedRun,
  finalizeTimedRun,
  findPersonalBest,
  formatWayCommand,
  getNextTargetMob,
  importRareKillMarksIntoRoute,
  parsePlayerCombatLine,
  recordRareSplitInRun,
  reorderRoute,
  upsertRouteRare,
  type ActiveTimeAttack,
  type CrawlRouteMob,
  type CrawlTimedRun,
  type ZoneTimeAttackData
} from './crawlTimeAttack'
import {
  claimTimeAttackLine,
  loadActiveTimeAttack,
  loadZoneTimeAttack,
  saveActiveTimeAttack,
  saveZoneTimeAttack,
  subscribeTimeAttack
} from './crawlTimeAttackStore'

const RECENT_CON_TTL_MS = 5 * 60 * 1000

export interface UseCrawlTimeAttackArgs {
  zoneKey: string | null
  locMarker: EqLoc | null
  characterName: string
  classCombo: string
  onLine: (cb: (line: LogLine) => void) => () => void
  writeClipboard: (text: string) => Promise<boolean>
}

export interface CrawlTimeAttackHandle {
  data: ZoneTimeAttackData
  active: ActiveTimeAttack | null
  isActiveHere: boolean
  elapsedMs: number
  pb: CrawlTimedRun | null
  nextTarget: CrawlRouteMob | null
  armRun: () => void
  cancelRun: () => void
  skipMob: (mobId: string) => void
  unskipMob: (mobId: string) => void
  reorder: (fromIdx: number, toIdx: number) => void
  removeRouteMob: (mobId: string) => void
  clearRoute: () => void
  deleteRun: (runId: string) => void
  importSavedRares: () => void
  importableRareCount: number
  copyWay: (mob: CrawlRouteMob) => void
}

interface ProcessCtx {
  zoneKey: string
  locMarker: EqLoc | null
  characterName: string
  classCombo: string
  recentCons: Map<string, { rare: boolean; ts: number }>
  nowMs: number
}

function isConfirmedRare(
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

function handleVictoryLine(ctx: ProcessCtx): void {
  const active = loadActiveTimeAttack()
  if (active?.zoneKey !== ctx.zoneKey || active.status !== 'running') return
  const zoneData = loadZoneTimeAttack(ctx.zoneKey)
  if (zoneData.runs.some((r) => Math.abs(r.completedAt - ctx.nowMs) < 10_000)) {
    saveActiveTimeAttack(null)
    return
  }
  const { nextData } = finalizeTimedRun({
    zoneData,
    active,
    completedAt: ctx.nowMs,
    character: ctx.characterName,
    classCombo: ctx.classCombo
  })
  saveZoneTimeAttack(ctx.zoneKey, nextData)
  saveActiveTimeAttack(null)
}

function handleKillLine(ctx: ProcessCtx, mobName: string): void {
  const rare = isConfirmedRare(ctx.zoneKey, mobName, ctx.recentCons, ctx.nowMs)
  let zoneData = loadZoneTimeAttack(ctx.zoneKey)
  const key = mobName.trim().toLowerCase()
  const inRoute = zoneData.route.some((m) => m.id === key)

  if (rare && ctx.locMarker) {
    const nextRoute = upsertRouteRare(zoneData.route, mobName, ctx.locMarker, ctx.nowMs)
    zoneData = { ...zoneData, route: nextRoute }
    saveZoneTimeAttack(ctx.zoneKey, zoneData)
  }

  const active = loadActiveTimeAttack()
  if (active?.zoneKey === ctx.zoneKey && active.status === 'running' && (rare || inRoute)) {
    const pb = findPersonalBest(zoneData.runs)
    const nextActive = recordRareSplitInRun(active, { id: key, name: mobName }, pb, ctx.nowMs)
    if (nextActive !== active) saveActiveTimeAttack(nextActive)
  }
}

function loadOrSeedZoneTimeAttack(zoneKey: string): ZoneTimeAttackData {
  const cur = loadZoneTimeAttack(zoneKey)
  if (cur.route.length > 0 || cur.runs.length > 0) return cur
  const seeded = importRareKillMarksIntoRoute([], loadZoneKillMarks(zoneKey))
  if (seeded.length === 0) return cur
  const next: ZoneTimeAttackData = { route: seeded, runs: [] }
  saveZoneTimeAttack(zoneKey, next)
  return next
}

function processLiveTimeAttackLine(ctx: ProcessCtx, line: LogLine): void {
  const con = parseConLogLine(line.raw)
  if (con) {
    ctx.recentCons.set(con.name.toLowerCase(), { rare: con.isRare, ts: ctx.nowMs })
    if (con.isRare) {
      rememberZoneRareMob(ctx.zoneKey, con.name)
      const zoneData = loadZoneTimeAttack(ctx.zoneKey)
      const matchMark = loadZoneKillMarks(ctx.zoneKey).find(
        (m) => m.name.toLowerCase() === con.name.toLowerCase()
      )
      if (matchMark) {
        const nextRoute = upsertRouteRare(
          zoneData.route,
          matchMark.name,
          { ns: matchMark.ns, ew: matchMark.ew, z: matchMark.z },
          matchMark.lastTs
        )
        saveZoneTimeAttack(ctx.zoneKey, { ...zoneData, route: nextRoute })
      }
    } else {
      forgetZoneRareMob(ctx.zoneKey, con.name)
    }
    return
  }
  if (!claimTimeAttackLine(line.ts, line.raw)) return

  const crawlSig = parseCrawlLogLine(line.raw)
  if (crawlSig?.kind === 'crawl-victory') {
    handleVictoryLine(ctx)
    return
  }

  const kill = parseKillLogLine(line.raw)
  if (kill) {
    handleKillLine(ctx, kill.name)
    return
  }

  const active = loadActiveTimeAttack()
  if (active?.zoneKey !== ctx.zoneKey) return
  const combat = parsePlayerCombatLine(line.raw)
  if (!combat.isAttack) return
  const nextActive = applyCombatToActiveRun(active, combat, ctx.nowMs)
  if (nextActive !== active) saveActiveTimeAttack(nextActive)
}

function useTimeAttackActions(
  zoneKey: string | null,
  setData: (d: ZoneTimeAttackData) => void,
  setActive: (a: ActiveTimeAttack | null) => void,
  writeClipboard: (text: string) => Promise<boolean>
): Pick<
  CrawlTimeAttackHandle,
  | 'armRun'
  | 'cancelRun'
  | 'skipMob'
  | 'unskipMob'
  | 'reorder'
  | 'removeRouteMob'
  | 'clearRoute'
  | 'deleteRun'
  | 'importSavedRares'
  | 'copyWay'
> {
  const mutateData = useCallback(
    (fn: (prev: ZoneTimeAttackData) => ZoneTimeAttackData) => {
      if (!zoneKey) return
      const next = fn(loadZoneTimeAttack(zoneKey))
      saveZoneTimeAttack(zoneKey, next)
      setData(next)
    },
    [zoneKey, setData]
  )
  const armRun = useCallback(() => {
    if (!zoneKey) return
    const fresh = createArmedRun(zoneKey, loadZoneTimeAttack(zoneKey).route, Date.now())
    saveActiveTimeAttack(fresh)
    setActive(fresh)
  }, [zoneKey, setActive])
  const cancelRun = useCallback(() => {
    saveActiveTimeAttack(null)
    setActive(null)
  }, [setActive])
  const skipMob = useCallback(
    (mobId: string) => {
      const cur = loadActiveTimeAttack()
      if (!cur || cur.skippedIds.includes(mobId)) return
      const next: ActiveTimeAttack = { ...cur, skippedIds: [...cur.skippedIds, mobId] }
      saveActiveTimeAttack(next)
      setActive(next)
    },
    [setActive]
  )
  const unskipMob = useCallback(
    (mobId: string) => {
      const cur = loadActiveTimeAttack()
      if (!cur) return
      const next: ActiveTimeAttack = { ...cur, skippedIds: cur.skippedIds.filter((id) => id !== mobId) }
      saveActiveTimeAttack(next)
      setActive(next)
    },
    [setActive]
  )
  const reorder = useCallback((fromIdx: number, toIdx: number) => {
    mutateData((prev) => ({ ...prev, route: reorderRoute(prev.route, fromIdx, toIdx) }))
  }, [mutateData])
  const removeRouteMob = useCallback((mobId: string) => {
    mutateData((prev) => ({ ...prev, route: prev.route.filter((m) => m.id !== mobId) }))
  }, [mutateData])
  const clearRoute = useCallback(() => mutateData((prev) => ({ ...prev, route: [] })), [mutateData])
  const deleteRun = useCallback((runId: string) => {
    mutateData((prev) => ({ ...prev, runs: prev.runs.filter((r) => r.id !== runId) }))
  }, [mutateData])
  const importSavedRares = useCallback(() => {
    if (!zoneKey) return
    const marks = loadZoneKillMarks(zoneKey)
    mutateData((prev) => ({ ...prev, route: importRareKillMarksIntoRoute(prev.route, marks) }))
  }, [zoneKey, mutateData])
  const copyWay = useCallback(
    (mob: CrawlRouteMob) => {
      void writeClipboard(formatWayCommand(mob)).catch(() => undefined)
    },
    [writeClipboard]
  )
  return { armRun, cancelRun, skipMob, unskipMob, reorder, removeRouteMob, clearRoute, deleteRun, importSavedRares, copyWay }
}

export function useCrawlTimeAttack(args: UseCrawlTimeAttackArgs): CrawlTimeAttackHandle {
  const { zoneKey, locMarker, characterName, classCombo, onLine, writeClipboard } = args
  const [data, setData] = useState<ZoneTimeAttackData>(() =>
    zoneKey ? loadOrSeedZoneTimeAttack(zoneKey) : EMPTY_ZONE_TA
  )
  const [active, setActive] = useState<ActiveTimeAttack | null>(loadActiveTimeAttack)
  const [nowTick, setNowTick] = useState<number>(() => Date.now())
  const recentConsRef = useRef<Map<string, { rare: boolean; ts: number }>>(new Map())

  const latestRef = useRef({ zoneKey, locMarker, characterName, classCombo })
  latestRef.current = { zoneKey, locMarker, characterName, classCombo }

  useEffect(() => {
    recentConsRef.current.clear()
    setData(zoneKey ? loadOrSeedZoneTimeAttack(zoneKey) : EMPTY_ZONE_TA)
  }, [zoneKey])

  useEffect(() => {
    return subscribeTimeAttack(() => {
      const z = latestRef.current.zoneKey
      setData(z ? loadZoneTimeAttack(z) : EMPTY_ZONE_TA)
      setActive(loadActiveTimeAttack())
    })
  }, [])

  useEffect(() => {
    return onLine((line) => {
      const cur = latestRef.current
      if (!cur.zoneKey) return
      processLiveTimeAttackLine(
        {
          zoneKey: cur.zoneKey,
          locMarker: cur.locMarker,
          characterName: cur.characterName,
          classCombo: cur.classCombo,
          recentCons: recentConsRef.current,
          nowMs: Date.now()
        },
        line
      )
    })
  }, [onLine])

  const isActiveHere = active !== null && zoneKey !== null && active.zoneKey === zoneKey
  useEffect(() => {
    if (!isActiveHere || active.status !== 'running') return
    const id = setInterval(() => setNowTick(Date.now()), 100)
    return () => clearInterval(id)
  }, [isActiveHere, active?.status])

  const elapsedMs =
    isActiveHere && active.status === 'running' && active.startedAt !== null
      ? Math.max(0, nowTick - active.startedAt)
      : 0

  const pb = useMemo(() => findPersonalBest(data.runs), [data.runs])
  const nextTarget = useMemo(
    () => getNextTargetMob(data.route, isActiveHere ? active : null),
    [data.route, isActiveHere, active]
  )
  const importableRareCount = useMemo(() => {
    if (!zoneKey) return 0
    const inRoute = new Set(data.route.map((m) => m.id))
    return loadZoneKillMarks(zoneKey).filter((m) => m.isRare === true && !inRoute.has(m.name.toLowerCase())).length
  }, [zoneKey, data.route])
  const actions = useTimeAttackActions(zoneKey, setData, setActive, writeClipboard)
  return { data, active, isActiveHere, elapsedMs, pb, nextTarget, importableRareCount, ...actions }
}
