// ============================================================================
// shared/missions/matcher.ts — pure live EverQuest log matcher for Missions.
// ============================================================================
//
// Hooks into real verified EverQuest Legends log lines:
//   - Dungeon Crawl completion: "You have completed the Dungeon Crawl and earned reward loot!"
//   - Mote loot: "--You have looted a Mote of Major Potential from ...--"
//   - Instance charge refund: "You earned a refund of your instance charge."
//   - General loot: "--You have looted a/an/<N> <Item> from <corpse>.--"
//   - Mob kills: "You have slain <Mob>!" / "<Mob> has been slain by ..."

import type { Mission, MissionMobCard, MissionStep, MissionTracker } from './types'

const CRAWL_COMPLETE_RE = /You have completed the Dungeon Crawl and earned reward loot!/i
const REFUND_RE = /You earned a refund of your instance charge\./i
const LOOT_RE = /--You have looted (?:a|an|(\d+))\s+(.+?)\s+from\s+.+?'s corpse\.--/i
const SLAIN_YOU_RE = /^You have slain (.+?)!/i
const SLAIN_OTHER_RE = /^(.+?) has been slain by /i
const TIMESTAMP_PREFIX_RE = /^\[[A-Z][a-z]{2}\s+[A-Z][a-z]{2}\s+\d{2}\s+\d{2}:\d{2}:\d{2}\s+\d{4}\]\s*/

function stripTimestamp(raw: string): string {
  return raw.replace(TIMESTAMP_PREFIX_RE, '').trim()
}

function normalizeName(name: string): string {
  return name.replace(/\s+\+\d+$/, '').trim().toLowerCase()
}

function parseLootLine(body: string): { item: string; qty: number } | null {
  const m = LOOT_RE.exec(body)
  if (!m) return null
  const qty = m[1] ? Math.max(1, Number(m[1])) : 1
  const item = m[2].trim()
  return item ? { item, qty } : null
}

function parseSlainMob(body: string): string | null {
  const m1 = SLAIN_YOU_RE.exec(body)
  if (m1?.[1]) return m1[1].trim()
  const m2 = SLAIN_OTHER_RE.exec(body)
  return m2?.[1]?.trim() ?? null
}

function bumpBreakdown(
  existing: Record<string, number> | undefined,
  key: string,
  delta: number
): Record<string, number> {
  const next = { ...(existing ?? {}) }
  next[key] = (next[key] ?? 0) + delta
  return next
}

function matchesCustomRegex(pattern: string | undefined, body: string): boolean {
  if (!pattern || pattern.length > 200) return false
  try {
    return new RegExp(pattern, 'i').test(body)
  } catch {
    return false
  }
}

function applyMoteTracker(
  t: MissionTracker,
  loot: { item: string; qty: number } | null
): { next: MissionTracker; changed: boolean } {
  if (!loot || !/\bmote\b/i.test(loot.item)) return { next: t, changed: false }
  return {
    next: {
      ...t,
      count: t.count + loot.qty,
      breakdown: bumpBreakdown(t.breakdown, loot.item, loot.qty)
    },
    changed: true
  }
}

function applyLootTracker(
  t: MissionTracker,
  loot: { item: string; qty: number } | null
): { next: MissionTracker; changed: boolean } {
  if (!loot || !t.targetItems?.length) return { next: t, changed: false }
  const low = normalizeName(loot.item)
  const hit = t.targetItems.some((target) => low.includes(target) || target.includes(low))
  if (!hit) return { next: t, changed: false }
  return {
    next: {
      ...t,
      count: t.count + loot.qty,
      breakdown: bumpBreakdown(t.breakdown, loot.item, loot.qty)
    },
    changed: true
  }
}

function applyKillTracker(
  t: MissionTracker,
  slain: string | null
): { next: MissionTracker; changed: boolean } {
  if (!slain || !t.targetMobs?.length) return { next: t, changed: false }
  const low = slain.toLowerCase()
  const hit = t.targetMobs.some((target) => low.includes(target) || target.includes(low))
  if (!hit) return { next: t, changed: false }
  return {
    next: {
      ...t,
      count: t.count + 1,
      breakdown: bumpBreakdown(t.breakdown, slain, 1)
    },
    changed: true
  }
}

function applyToTracker(
  t: MissionTracker,
  body: string,
  loot: { item: string; qty: number } | null,
  slain: string | null
): { next: MissionTracker; changed: boolean } {
  switch (t.kind) {
    case 'crawl':
      return CRAWL_COMPLETE_RE.test(body) ? { next: { ...t, count: t.count + 1 }, changed: true } : { next: t, changed: false }
    case 'refund':
      return REFUND_RE.test(body) ? { next: { ...t, count: t.count + 1 }, changed: true } : { next: t, changed: false }
    case 'mote':
      return applyMoteTracker(t, loot)
    case 'loot':
      return applyLootTracker(t, loot)
    case 'kill':
      return applyKillTracker(t, slain)
    case 'regex':
      return matchesCustomRegex(t.pattern, body) ? { next: { ...t, count: t.count + 1 }, changed: true } : { next: t, changed: false }
  }
}

function updateStepsForLoot(
  steps: readonly MissionStep[],
  lootedItem: string
): { next: MissionStep[]; changed: boolean } {
  const low = normalizeName(lootedItem)
  let changed = false
  const next = steps.map((step) => {
    if (step.done || !step.requiredItems?.length) return step
    const matched = step.requiredItems.some((req) => normalizeName(req) === low)
    if (!matched) return step
    changed = true
    return { ...step, done: true, autoCompleted: true }
  })
  return { next, changed }
}

function updateMobCardsForLoot(
  cards: readonly MissionMobCard[],
  lootedItem: string
): { next: MissionMobCard[]; changed: boolean } {
  const low = normalizeName(lootedItem)
  let changed = false
  const next = cards.map((card) => {
    let cardChanged = false
    const drops = card.drops.map((d) => {
      if (d.lootedInSession || normalizeName(d.name) !== low) return d
      cardChanged = true
      changed = true
      return { ...d, lootedInSession: true }
    })
    return cardChanged ? { ...card, drops } : card
  })
  return { next, changed }
}

/**
 * Evaluate one live log line against an active Mission. Returns the SAME
 * object reference when nothing matched so React state updates stay minimal.
 */
export function applyLogLineToMission(mission: Mission, rawLine: string): Mission {
  if (mission.status !== 'active') return mission
  const body = stripTimestamp(rawLine)
  if (!body) return mission

  const loot = parseLootLine(body)
  const slain = loot ? null : parseSlainMob(body)

  let anyChanged = false
  const trackers = mission.trackers.map((t) => {
    const res = applyToTracker(t, body, loot, slain)
    if (res.changed) anyChanged = true
    return res.next
  })

  let steps = mission.steps
  let mobCards = mission.mobCards
  let lootedItems = mission.lootedItems

  if (loot) {
    const stepRes = updateStepsForLoot(steps, loot.item)
    if (stepRes.changed) {
      steps = stepRes.next
      anyChanged = true
    }
    const cardRes = updateMobCardsForLoot(mobCards, loot.item)
    if (cardRes.changed) {
      mobCards = cardRes.next
      anyChanged = true
    }
    if (stepRes.changed || cardRes.changed || /\bmote\b/i.test(loot.item)) {
      lootedItems = [loot.item, ...lootedItems].slice(0, 50)
      anyChanged = true
    }
  }

  return anyChanged ? { ...mission, trackers, steps, mobCards, lootedItems } : mission
}

/** Compute per-hour rate once at least 30s have elapsed. */
export function trackerRatePerHour(count: number, elapsedMs: number): number | null {
  if (count <= 0 || elapsedMs < 30_000) return null
  return (count / elapsedMs) * 3_600_000
}

/** Format elapsed session milliseconds as `1h 04m` or `12m 30s`. */
export function formatMissionElapsed(elapsedMs: number): string {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000))
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`
  return `${s}s`
}

export function countDoneSteps(steps: readonly MissionStep[]): number {
  let n = 0
  for (const s of steps) {
    if (s.done) n++
  }
  return n
}

export function partitionMissions(missions: readonly Mission[]): { active: Mission[]; completed: Mission[] } {
  const active: Mission[] = []
  const completed: Mission[] = []
  for (const m of missions) {
    if (m.status === 'completed') completed.push(m)
    else active.push(m)
  }
  return { active, completed }
}

export function applyLogLineToAllMissions(missions: Mission[], rawLine: string): Mission[] {
  let changed = false
  const next = missions.map((m) => {
    const updated = applyLogLineToMission(m, rawLine)
    if (updated !== m) changed = true
    return updated
  })
  return changed ? next : missions
}

export function tickActiveMissions(missions: Mission[], deltaMs: number): Mission[] {
  if (!missions.some((m) => m.status === 'active')) return missions
  return missions.map((m) => (m.status === 'active' ? { ...m, elapsedMs: m.elapsedMs + deltaMs } : m))
}

export function toggleMissionPause(missions: Mission[], id: string): Mission[] {
  return missions.map((m) =>
    m.id === id && m.status !== 'completed' ? { ...m, status: m.status === 'active' ? 'paused' : 'active' } : m
  )
}

export function endMissionById(missions: Mission[], id: string, now: number): Mission[] {
  return missions.map((m) => (m.id === id ? { ...m, status: 'completed', endedAt: now } : m))
}

export function toggleMissionStep(missions: Mission[], missionId: string, stepId: string): Mission[] {
  return missions.map((m) =>
    m.id !== missionId
      ? m
      : {
          ...m,
          steps: m.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done, autoCompleted: false } : s))
        }
  )
}

export function adjustMissionTracker(
  missions: Mission[],
  missionId: string,
  trackerId: string,
  delta: number
): Mission[] {
  return missions.map((m) =>
    m.id !== missionId
      ? m
      : {
          ...m,
          trackers: m.trackers.map((t) => (t.id === trackerId ? { ...t, count: Math.max(0, t.count + delta) } : t))
        }
  )
}

export function removeMissionById(missions: Mission[], id: string): Mission[] {
  return missions.filter((m) => m.id !== id)
}
