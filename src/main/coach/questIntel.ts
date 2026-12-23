// ============================================================================
// main/coach/questIntel.ts — achievements & held Epic/Key/Sky quest item intel.
// ============================================================================
//
// Keeps analyze.ts lean while feeding the Ask EQL assistant and Quest Log
// generator exact facts about what the character has completed and what quest
// drops are already sitting in their bags/bank.

import {
  CLASS_UNLOCK_CATEGORY,
  CLASS_UNLOCK_PREFIX,
  type AchievementsDump
} from '../../shared/outputs/achievements'
import type { InventoryDump } from '../../shared/outputs/inventory'
import type { CoachAchievementSummary, HeldQuestItem } from '../../shared/coach/types'
import { loadOutput } from '../outputs'
import epicsJson from '../../renderer/src/data/eqlegends/epics.json'
import poskyJson from '../../renderer/src/data/eqlegends/posky.json'

interface QuestRef {
  quest: string
  kind: 'epic' | 'key' | 'sky'
}

interface RawEpicQuest {
  name?: string
  kind?: string
  items?: { name?: string }[]
}

interface RawPoskyQuest {
  name?: string
  cls?: string
  items?: { name?: string }[]
}

let cachedQuestItemIndex: Map<string, QuestRef[]> | null = null

function addQuestRef(map: Map<string, QuestRef[]>, itemName: string, ref: QuestRef): void {
  const key = itemName.trim().toLowerCase()
  if (!key) return
  const list = map.get(key) ?? []
  if (!list.some((x) => x.quest === ref.quest)) list.push(ref)
  map.set(key, list)
}

function indexQuestRows(
  map: Map<string, QuestRef[]>,
  rows: readonly { name?: string; items?: { name?: string }[] }[],
  toRef: (row: { name: string }) => QuestRef
): void {
  for (const q of rows) {
    if (!q.name || !Array.isArray(q.items)) continue
    const ref = toRef({ name: q.name })
    for (const item of q.items) {
      if (item.name) addQuestRef(map, item.name, ref)
    }
  }
}

function getQuestItemIndex(): Map<string, QuestRef[]> {
  if (cachedQuestItemIndex) return cachedQuestItemIndex
  const map = new Map<string, QuestRef[]>()

  const epics = (epicsJson as { quests?: RawEpicQuest[] }).quests ?? []
  for (const q of epics) {
    if (!q.name || !Array.isArray(q.items)) continue
    const kind: 'epic' | 'key' = q.kind === 'key' ? 'key' : 'epic'
    indexQuestRows(map, [q], ({ name }) => ({ quest: name, kind }))
  }

  const sky = (poskyJson as { quests?: RawPoskyQuest[] }).quests ?? []
  for (const q of sky) {
    if (!q.name || !Array.isArray(q.items)) continue
    const label = q.cls ? `Sky: ${q.cls} - ${q.name}` : `Sky: ${q.name}`
    indexQuestRows(map, [q], () => ({ quest: label, kind: 'sky' }))
  }

  cachedQuestItemIndex = map
  return map
}

function stripUpgradeSuffix(name: string): string {
  return name.replace(/\s+\+\d+$/, '').trim()
}

/** Match every item in the character's inventory dump (incl. bags & bank) against Epics, Keys, and Sky. */
export function findHeldQuestItems(dump: InventoryDump | null): HeldQuestItem[] {
  if (!dump) return []
  const idx = getQuestItemIndex()
  const out: HeldQuestItem[] = []
  const seen = new Set<string>()

  for (const row of dump.items) {
    const base = stripUpgradeSuffix(row.name)
    const refs = idx.get(base.toLowerCase())
    if (!refs) continue
    for (const ref of refs) {
      const dedupeKey = `${base.toLowerCase()}\u0000${ref.quest}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      out.push({ item: row.name, quest: ref.quest, kind: ref.kind, location: row.location })
    }
  }
  return out.slice(0, 40)
}

function summarizeClassUnlocks(dump: AchievementsDump): {
  unlockedClasses: string[]
  inProgressClasses: CoachAchievementSummary['inProgressClasses']
} {
  const byClass = new Map<string, { complete: boolean; done: number; total: number; missing: string[] }>()

  for (const row of dump.rows) {
    if (row.category !== CLASS_UNLOCK_CATEGORY) continue
    if (!row.achievement.startsWith(CLASS_UNLOCK_PREFIX)) continue
    const cls = row.achievement.slice(CLASS_UNLOCK_PREFIX.length).trim()
    let entry = byClass.get(cls)
    if (!entry) {
      entry = { complete: false, done: 0, total: 0, missing: [] }
      byClass.set(cls, entry)
    }
    if (!row.component) {
      if (row.status === 'complete') entry.complete = true
      continue
    }
    if (!row.component.startsWith('Obtain ')) continue
    entry.total++
    if (row.status === 'complete') entry.done++
    else entry.missing.push(row.component.slice('Obtain '.length).replace(/\.$/, '').trim())
  }

  const unlockedClasses: string[] = []
  const inProgressClasses: CoachAchievementSummary['inProgressClasses'] = []
  for (const [cls, entry] of byClass.entries()) {
    if (entry.complete) {
      unlockedClasses.push(cls)
    } else if (entry.done > 0) {
      inProgressClasses.push({ cls, done: entry.done, total: entry.total, missing: entry.missing })
    }
  }
  inProgressClasses.sort((a, b) => b.done / Math.max(1, b.total) - a.done / Math.max(1, a.total))
  return { unlockedClasses, inProgressClasses }
}

function collectAchievementTotals(dump: AchievementsDump): {
  completedCount: number
  totalCount: number
  activeProgress: CoachAchievementSummary['activeProgress']
} {
  let completedCount = 0
  let totalCount = 0
  const activeProgress: CoachAchievementSummary['activeProgress'] = []
  const seenActive = new Set<string>()

  for (const row of dump.rows) {
    if (!row.component) {
      totalCount++
      if (row.status === 'complete') completedCount++
      continue
    }
    if (row.status !== 'incomplete' || !row.progress || row.progress.startsWith('0/')) continue
    const key = `${row.category}:${row.achievement}`
    if (seenActive.has(key) || activeProgress.length >= 15) continue
    seenActive.add(key)
    activeProgress.push({
      category: row.category,
      achievement: `${row.achievement} - ${row.component}`,
      progress: row.progress
    })
  }
  return { completedCount, totalCount, activeProgress }
}

/** Parse and summarize `/outputfile achievements` for the active character, if present. */
export function loadAchievementsSummary(
  name?: string,
  server?: string
): CoachAchievementSummary | null {
  try {
    const loaded = loadOutput('achievements', name, server)
    if (!loaded?.result.ok || loaded.result.data.kind !== 'achievements') return null
    const dump = loaded.result.data.dump
    const totals = collectAchievementTotals(dump)
    const { unlockedClasses, inProgressClasses } = summarizeClassUnlocks(dump)
    return { ...totals, unlockedClasses, inProgressClasses }
  } catch {
    return null
  }
}
