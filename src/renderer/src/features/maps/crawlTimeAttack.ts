// ============================================================================
// features/maps/crawlTimeAttack.ts — Dungeon Crawl Time Attack pure model.
// ============================================================================
//
// Pure, node-testable logic for rare route discovery, /way formatting,
// drag-and-drop route ordering, spawn-rate stats, ghost PB split deltas,
// combat start detection, DPS/spell capture, and leaderboard ranking.

import { mapFromLoc, type EqLoc } from './mapGeometry'

export interface CrawlRouteMob {
  /** Canonical lowercased mob key (e.g. `a necrosis scarab`). */
  id: string
  /** Display name as printed in EQ logs. */
  name: string
  ns: number
  ew: number
  z: number
  /** Pre-converted 3D map coordinates for route polyline rendering. */
  x: number
  y: number
  /** Number of completed timed crawls where this rare was killed. */
  timedKills: number
  lastSeenTs: number
}

export interface CrawlSplit {
  mobId: string
  mobName: string
  elapsedMs: number
  /** Negative = ahead of PB ghost, positive = behind PB ghost, null = no PB yet. */
  deltaVsPbMs: number | null
}

export interface CrawlTimedRun {
  id: string
  zoneKey: string
  startedAt: number
  completedAt: number
  durationMs: number
  character: string
  classCombo: string
  totalDamage: number
  dps: number
  routeOrder: string[]
  skippedMobs: string[]
  splits: CrawlSplit[]
  spellsUsed: { name: string; count: number }[]
}

export interface ActiveTimeAttack {
  zoneKey: string
  status: 'armed' | 'running'
  armedAt: number
  startedAt: number | null
  routeIds: string[]
  killedIds: string[]
  skippedIds: string[]
  splits: CrawlSplit[]
  totalDamage: number
  spells: Record<string, number>
}

export interface ZoneTimeAttackData {
  route: CrawlRouteMob[]
  runs: CrawlTimedRun[]
}

export const EMPTY_ZONE_TA: ZoneTimeAttackData = { route: [], runs: [] }

/** Format the EQ Legends `/way` command with commas matching `/loc` (`NS, EW, Z`) order. */
export function formatWayCommand(loc: { ns: number; ew: number; z: number }): string {
  return `/way ${String(Math.round(loc.ns))}, ${String(Math.round(loc.ew))}, ${String(Math.round(loc.z))}`
}

/** Format a run timer as `M:SS.d` (or `H:MM:SS.d`). */
export function formatRunClock(ms: number): string {
  const safe = Math.max(0, ms)
  const tenths = Math.floor((safe % 1000) / 100)
  const totalSec = Math.floor(safe / 1000)
  const sec = totalSec % 60
  const totalMin = Math.floor(totalSec / 60)
  const min = totalMin % 60
  const hr = Math.floor(totalMin / 60)
  const secStr = String(sec).padStart(2, '0')
  if (hr > 0) {
    return `${String(hr)}:${String(min).padStart(2, '0')}:${secStr}.${String(tenths)}`
  }
  return `${String(totalMin)}:${secStr}.${String(tenths)}`
}

/** Format a ghost split delta as `-0:14.2` or `+0:08.5`. */
export function formatSplitDelta(deltaMs: number): string {
  const sign = deltaMs <= 0 ? '-' : '+'
  return `${sign}${formatRunClock(Math.abs(deltaMs))}`
}

const PLAYER_DMG_RE =
  /^You\s+(?:hit|slash|pierce|crush|bash|kick|punch|strike|bite|claw|backstab|frenzy|reave|shoot|maul|gore|rend|smash|sting|burn|freeze)\s+.+?\s+for\s+(\d+)\s+points?\s+of\s+(?:[a-z]+\s+)?damage/i
const PLAYER_TRY_RE = /^You try to\s+[a-z]+\s+/i
const PLAYER_CAST_RE = /^You begin (?:casting|singing)\s+(.+?)\.$/i

/** Detect player attacks (for Time Attack start trigger) and extract player damage. */
export function parsePlayerCombatLine(raw: string): { isAttack: boolean; damage: number; spell: string | null } {
  const text = raw.replace(/^\[[^\]]+\]\s*/, '').trim()
  if (!text) return { isAttack: false, damage: 0, spell: null }
  const dm = PLAYER_DMG_RE.exec(text)
  if (dm) return { isAttack: true, damage: Number(dm[1]) || 0, spell: null }
  if (PLAYER_TRY_RE.test(text)) return { isAttack: true, damage: 0, spell: null }
  const cm = PLAYER_CAST_RE.exec(text)
  if (cm) return { isAttack: true, damage: 0, spell: cm[1].trim() }
  return { isAttack: false, damage: 0, spell: null }
}

/** Insert a newly killed rare at the end of the route, or refresh coordinates in place. */
export function upsertRouteRare(
  route: readonly CrawlRouteMob[],
  name: string,
  loc: EqLoc,
  nowMs: number
): CrawlRouteMob[] {
  const id = name.trim().toLowerCase()
  if (!id) return route as CrawlRouteMob[]
  const pos = mapFromLoc(loc)
  const idx = route.findIndex((m) => m.id === id)
  if (idx >= 0) {
    const cur = route[idx]
    const updated: CrawlRouteMob = {
      ...cur,
      ns: loc.ns,
      ew: loc.ew,
      z: loc.z,
      x: pos.x,
      y: pos.y,
      lastSeenTs: nowMs
    }
    const next = [...route]
    next[idx] = updated
    return next
  }
  return [
    ...route,
    {
      id,
      name: name.trim(),
      ns: loc.ns,
      ew: loc.ew,
      z: loc.z,
      x: pos.x,
      y: pos.y,
      timedKills: 0,
      lastSeenTs: nowMs
    }
  ]
}

/** Import confirmed Rare Creature kill marks not yet present in the zone's route. */
export function importRareKillMarksIntoRoute(
  route: readonly CrawlRouteMob[],
  marks: readonly { name: string; ns: number; ew: number; z: number; isRare?: boolean; lastTs: number }[]
): CrawlRouteMob[] {
  const existing = new Set(route.map((m) => m.id))
  let next = route as CrawlRouteMob[]
  for (const m of marks) {
    if (!m.isRare) continue
    const id = m.name.trim().toLowerCase()
    if (!id || existing.has(id)) continue
    existing.add(id)
    next = upsertRouteRare(next, m.name, { ns: m.ns, ew: m.ew, z: m.z }, m.lastTs)
  }
  return next
}

/** Reorder a planned route via drag-and-drop indices. */
export function reorderRoute(
  route: readonly CrawlRouteMob[],
  fromIdx: number,
  toIdx: number
): CrawlRouteMob[] {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= route.length ||
    toIdx >= route.length
  ) {
    return route as CrawlRouteMob[]
  }
  const next = [...route]
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved)
  return next
}

/** Total Euclidean distance along the planned route in map units (helps compare faster paths). */
export function computeRouteDistance(route: readonly CrawlRouteMob[]): number {
  let sum = 0
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]
    const b = route[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dz = b.z - a.z
    sum += Math.sqrt(dx * dx + dy * dy + dz * dz)
  }
  return Math.round(sum)
}

/** Percentage of completed timed crawls where this rare spawned & was killed. */
export function computeMobSpawnPct(mob: CrawlRouteMob, totalTimedRuns: number): number | null {
  if (totalTimedRuns <= 0) return null
  return Math.min(100, Math.max(0, Math.round((mob.timedKills / totalTimedRuns) * 100)))
}

/** Fastest completed run in this zone (the Ghost PB). */
export function findPersonalBest(runs: readonly CrawlTimedRun[]): CrawlTimedRun | null {
  if (runs.length === 0) return null
  return runs.reduce((best, cur) => (cur.durationMs < best.durationMs ? cur : best), runs[0])
}

/** Compare a live kill split against the PB Ghost (same mob first, else same kill index). */
export function computeSplitDeltaVsPb(
  pb: CrawlTimedRun | null,
  mobId: string,
  splitIndex: number,
  elapsedMs: number
): number | null {
  if (!pb || pb.splits.length === 0) return null
  const byMob = pb.splits.find((s) => s.mobId === mobId)
  if (byMob) return elapsedMs - byMob.elapsedMs
  const byIdx = pb.splits[splitIndex]
  return byIdx ? elapsedMs - byIdx.elapsedMs : null
}

/** Next un-killed, un-skipped mob along the planned route. */
export function getNextTargetMob(
  route: readonly CrawlRouteMob[],
  active: ActiveTimeAttack | null
): CrawlRouteMob | null {
  if (route.length === 0) return null
  if (!active) return route[0]
  const done = new Set([...active.killedIds, ...active.skippedIds])
  return route.find((m) => !done.has(m.id)) ?? null
}

export function createArmedRun(zoneKey: string, route: readonly CrawlRouteMob[], nowMs: number): ActiveTimeAttack {
  return {
    zoneKey,
    status: 'armed',
    armedAt: nowMs,
    startedAt: null,
    routeIds: route.map((m) => m.id),
    killedIds: [],
    skippedIds: [],
    splits: [],
    totalDamage: 0,
    spells: {}
  }
}

export function applyCombatToActiveRun(
  active: ActiveTimeAttack,
  combat: { isAttack: boolean; damage: number; spell: string | null },
  nowMs: number
): ActiveTimeAttack {
  if (!combat.isAttack) return active
  const startedAt = active.status === 'armed' ? nowMs : (active.startedAt ?? nowMs)
  const spells = combat.spell
    ? { ...active.spells, [combat.spell]: (active.spells[combat.spell] ?? 0) + 1 }
    : active.spells
  return {
    ...active,
    status: 'running',
    startedAt,
    totalDamage: active.totalDamage + combat.damage,
    spells
  }
}

export function recordRareSplitInRun(
  active: ActiveTimeAttack,
  mob: { id: string; name: string },
  pb: CrawlTimedRun | null,
  nowMs: number
): ActiveTimeAttack {
  if (active.status !== 'running' || active.startedAt === null) return active
  if (active.killedIds.includes(mob.id)) return active
  const elapsedMs = Math.max(0, nowMs - active.startedAt)
  const deltaVsPbMs = computeSplitDeltaVsPb(pb, mob.id, active.splits.length, elapsedMs)
  return {
    ...active,
    killedIds: [...active.killedIds, mob.id],
    skippedIds: active.skippedIds.filter((id) => id !== mob.id),
    splits: [...active.splits, { mobId: mob.id, mobName: mob.name, elapsedMs, deltaVsPbMs }]
  }
}

const MAX_RUNS_PER_ZONE = 50

export interface FinalizeRunArgs {
  zoneData: ZoneTimeAttackData
  active: ActiveTimeAttack
  completedAt: number
  character: string
  classCombo: string
}

/** Complete a timed crawl, increment spawn-rate counters, and append to leaderboard. */
export function finalizeTimedRun(a: FinalizeRunArgs): { nextData: ZoneTimeAttackData; run: CrawlTimedRun } {
  const { zoneData, active, completedAt, character, classCombo } = a
  const startedAt = active.startedAt ?? active.armedAt
  const durationMs = Math.max(100, completedAt - startedAt)
  const dps = Math.round(active.totalDamage / (durationMs / 1000))
  const spellsUsed = Object.entries(active.spells)
    .map(([name, count]) => ({ name, count }))
    .sort((x, y) => y.count - x.count || x.name.localeCompare(y.name))
    .slice(0, 12)
  const nameById = new Map(zoneData.route.map((m) => [m.id, m.name]))
  const run: CrawlTimedRun = {
    id: `${active.zoneKey}#${String(completedAt)}`,
    zoneKey: active.zoneKey,
    startedAt,
    completedAt,
    durationMs,
    character: character || 'Unknown',
    classCombo: classCombo || 'Unknown',
    totalDamage: active.totalDamage,
    dps,
    routeOrder: active.splits.map((s) => s.mobName),
    skippedMobs: active.skippedIds.map((id) => nameById.get(id) ?? id),
    splits: active.splits,
    spellsUsed
  }
  const killedSet = new Set(active.killedIds)
  const nextRoute = zoneData.route.map((m) =>
    killedSet.has(m.id) ? { ...m, timedKills: m.timedKills + 1 } : m
  )
  const nextRuns = [...zoneData.runs, run]
    .sort((x, y) => x.durationMs - y.durationMs)
    .slice(0, MAX_RUNS_PER_ZONE)
  return { nextData: { route: nextRoute, runs: nextRuns }, run }
}
