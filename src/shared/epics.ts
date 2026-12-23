// epics.ts — pure model and filtering for the Kunark Epic 1.0 & Key Quest tracker.
//
// Pure: no Node, no Electron, no React. Relative value imports so `npm test` loads it directly.

import type { ClassAbbr } from './classCombo'
import { itemBaseName } from './itemStats'

export type EpicKind = 'epic' | 'key'

export interface EpicDropper {
  mob: string
  zone?: string
}

export interface EpicItem {
  name: string
  page?: string
  iconId?: number
  droppers?: EpicDropper[]
}

export interface EpicQuest {
  id: string
  kind: EpicKind
  name: string
  page: string
  /** Class abbreviation for the 16 Class Epic 1.0 quests; absent on Kunark key quests. */
  cls?: ClassAbbr
  className?: string
  reward: string
  rewardPage?: string
  rewardIconId?: number
  startZone?: string
  giver?: string
  zones: string[]
  items: EpicItem[]
}

export interface EpicsData {
  scrapedAt: string
  quests: EpicQuest[]
}

export interface EpicItemProgress {
  item: EpicItem
  held: number
  checked: boolean
  done: boolean
}

export interface EpicQuestProgress {
  quest: EpicQuest
  items: EpicItemProgress[]
  haveCount: number
  totalCount: number
  ownedReward: boolean
  pct: number
}

export type EpicFilterKind = 'all' | 'epic' | 'key'

export interface EpicFilterOpts {
  kind: EpicFilterKind
  query: string
  loadoutOnly: boolean
  loadoutClasses: readonly ClassAbbr[]
}

/** Normalized item lookup key, matching `itemCountKey` (`+N`-stripped, lowercased). */
export function epicItemKey(name: string): string {
  return itemBaseName(name).toLowerCase()
}

/** Stable checklist key for manual step check-off. */
export function epicCheckKey(questId: string, itemName: string): string {
  return `${questId}::${epicItemKey(itemName)}`
}

/** Compute live item + overall progress for one epic or Kunark key quest. */
export function computeEpicProgress(
  quest: EpicQuest,
  heldCounts: Readonly<Record<string, number>>,
  checked: ReadonlySet<string>
): EpicQuestProgress {
  const ownedReward = (heldCounts[epicItemKey(quest.reward)] ?? 0) > 0
  const items: EpicItemProgress[] = quest.items.map((item) => {
    const held = heldCounts[epicItemKey(item.name)] ?? 0
    const isChecked = checked.has(epicCheckKey(quest.id, item.name))
    return { item, held, checked: isChecked, done: ownedReward || held > 0 || isChecked }
  })
  const totalCount = items.length
  const haveCount = items.filter((i) => i.done).length
  const pct = totalCount === 0 ? (ownedReward ? 100 : 0) : Math.round((haveCount / totalCount) * 100)
  return { quest, items, haveCount, totalCount, ownedReward, pct }
}

function matchesQuery(q: EpicQuest, needle: string): boolean {
  if (needle === '') return true
  const hay = [
    q.name,
    q.reward,
    q.cls ?? '',
    q.className ?? '',
    q.startZone ?? '',
    q.giver ?? '',
    ...q.zones,
    ...q.items.map((i) => i.name)
  ]
    .join(' ')
    .toLowerCase()
  return hay.includes(needle)
}

/** Filter and sort epic/key progress cards: active loadout epics first, then keys, then alphabetical. */
export function filterEpics(
  rows: readonly EpicQuestProgress[],
  opts: EpicFilterOpts
): EpicQuestProgress[] {
  const needle = opts.query.trim().toLowerCase()
  const loadout = new Set(opts.loadoutClasses)
  const kept = rows.filter((r) => {
    if (opts.kind !== 'all' && r.quest.kind !== opts.kind) return false
    if (opts.loadoutOnly && r.quest.kind === 'epic' && r.quest.cls && !loadout.has(r.quest.cls)) {
      return false
    }
    return matchesQuery(r.quest, needle)
  })
  return [...kept].sort((a, b) => rankRow(a, loadout) - rankRow(b, loadout) || a.quest.name.localeCompare(b.quest.name))
}

function rankRow(row: EpicQuestProgress, loadout: ReadonlySet<ClassAbbr>): number {
  const q = row.quest
  if (q.kind === 'epic' && q.cls && loadout.has(q.cls)) return 0
  if (q.kind === 'key') return 1
  return 2
}

export interface EpicsTally {
  epicsOwned: number
  totalEpics: number
  keysOwned: number
  totalKeys: number
}

/** Count owned vs total Epic 1.0 quests and Kunark Key quests. */
export function tallyEpics(rows: readonly EpicQuestProgress[]): EpicsTally {
  let epicsOwned = 0
  let totalEpics = 0
  let keysOwned = 0
  let totalKeys = 0
  for (const r of rows) {
    if (r.quest.kind === 'epic') {
      totalEpics++
      if (r.ownedReward) epicsOwned++
    } else {
      totalKeys++
      if (r.ownedReward) keysOwned++
    }
  }
  return { epicsOwned, totalEpics, keysOwned, totalKeys }
}
