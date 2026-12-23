// ============================================================================
// shared/coach/questFacts.ts — pulls verified EQL Epic & Key facts for prompts.
// ============================================================================
//
// When a player asks for a route covering e.g. "berserker and monk epics" or
// "sebilis and vp keys", this matches the mentioned quests against our committed
// `epics.json` scrape so the LLM receives exact EQ Legends NPC givers, start
// zones, required items, dropper mobs, and spawn zones (never hallucinating
// Live EQ's Gates of Discord Berserker epic!).

import epicsJson from '../../renderer/src/data/eqlegends/epics.json'
import type { HeldQuestItem } from './types'

interface EpicDropper {
  mob?: string
  zone?: string
}

interface EpicItemRow {
  name?: string
  droppers?: EpicDropper[]
}

interface EpicQuestRow {
  id: string
  kind?: string
  name: string
  reward?: string
  cls?: string
  className?: string
  startZone?: string
  giver?: string
  zones?: string[]
  items?: EpicItemRow[]
}

const ALL_EPICS: readonly EpicQuestRow[] = (epicsJson as { quests?: EpicQuestRow[] }).quests ?? []

const CLASS_SYNONYMS: Record<string, readonly string[]> = {
  BRD: ['bard', 'brd'],
  BER: ['berserker', 'zerker', 'ber'],
  BST: ['beastlord', 'bst'],
  CLR: ['cleric', 'clr'],
  DRU: ['druid', 'dru'],
  ENC: ['enchanter', 'ench', 'enc'],
  MAG: ['magician', 'mage', 'mag'],
  MNK: ['monk', 'mnk'],
  NEC: ['necromancer', 'necro', 'nec'],
  PAL: ['paladin', 'pally', 'pal'],
  RNG: ['ranger', 'rng'],
  ROG: ['rogue', 'rog'],
  SHD: ['shadowknight', 'shadow knight', 'sk', 'shd'],
  SHM: ['shaman', 'shammy', 'shm'],
  WAR: ['warrior', 'war'],
  WIZ: ['wizard', 'wiz']
}

function hasWord(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\b${escaped}\\b`, 'i').test(haystack)
}

const KEY_PATTERNS: readonly { token: string; re: RegExp }[] = [
  { token: 'sebilis', re: /\b(sebilis|seb|trakanon)\b/i },
  { token: 'veeshan', re: /\b(veeshan|vp)\b/i },
  { token: 'howling', re: /\b(howling|hs|charasis)\b/i }
]

function matchesKeyQuest(query: string, name: string): boolean {
  const low = name.toLowerCase()
  return KEY_PATTERNS.some((p) => low.includes(p.token) && p.re.test(query))
}

function matchesQuest(query: string, q: EpicQuestRow): boolean {
  if (q.cls && CLASS_SYNONYMS[q.cls]?.some((syn) => hasWord(query, syn))) return true
  if (hasWord(query, q.name)) return true
  if (q.reward && hasWord(query, q.reward)) return true
  return q.kind === 'key' && matchesKeyQuest(query, q.name)
}

function formatDropper(d: EpicDropper): string {
  if (d.mob && d.zone) return `${d.mob} (${d.zone})`
  return d.mob ?? d.zone ?? ''
}

function formatQuestBlock(q: EpicQuestRow, heldSet: ReadonlySet<string>): string {
  const header = [
    `[${q.name}]`,
    q.reward ? `Reward: ${q.reward}` : '',
    q.startZone ? `Start: ${q.startZone}${q.giver ? ` (NPC: ${q.giver})` : ''}` : '',
    q.zones?.length ? `Zones: ${q.zones.join(', ')}` : ''
  ]
    .filter(Boolean)
    .join(' | ')

  const itemLines = (q.items ?? []).slice(0, 14).map((item) => {
    const name = item.name ?? 'Unknown'
    const owned = heldSet.has(name.toLowerCase()) ? ' [ALREADY HELD]' : ''
    const drops = (item.droppers ?? []).map(formatDropper).filter(Boolean).slice(0, 3)
    return `  - ${name}${owned}${drops.length ? ` <- ${drops.join('; ')}` : ''}`
  })
  return [header, ...itemLines].join('\n')
}

/**
 * Find any Class Epics or Kunark Key quests mentioned in `queryText` and format
 * their verified EQ Legends wiki facts (NPCs, zones, drops, and held flags).
 */
export function extractRelevantQuestFacts(
  queryText: string | undefined,
  heldItems: readonly HeldQuestItem[] = []
): string | undefined {
  const q = queryText?.trim()
  if (!q) return undefined
  const matched = ALL_EPICS.filter((row) => matchesQuest(q, row)).slice(0, 4)
  if (matched.length === 0) return undefined

  const heldSet = new Set(
    heldItems.map((h) => h.item.replace(/\s+\+\d+$/, '').trim().toLowerCase())
  )
  return matched.map((row) => formatQuestBlock(row, heldSet)).join('\n\n')
}
