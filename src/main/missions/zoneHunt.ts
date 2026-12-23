// ============================================================================
// main/missions/zoneHunt.ts — verified zone mob & gear upgrade pre-filter.
// ============================================================================
//
// Reads committed `mobs.json` + `items.json` + the player's worn paperdoll to:
//   1. Resolve shorthand zone names ("nurga", "seb", "kc", "lguk", "vp", ...)
//   2. Pre-filter a zone's named/notable mobs + clickies + gear drops for AI prompts
//   3. Hydrate AI-chosen mob targets with 100% real local stats, slots, clickies,
//      and worn comparisons (so the UI never renders hallucinated drops).

import type { MissionDropItem, MissionMobCard } from '../../shared/missions/types'
import type { RawAiMobTarget } from '../../shared/missions/validate'
import { buildItemDbIndex, itemKey, type ItemDbEntry, type ItemDbFile } from '../itemsDb'
import itemsJson from '../data/items.json'
import mobsJson from '../../renderer/src/data/eqlegends/mobs.json'

interface RawMobRow {
  page?: string
  name: string
  level?: string
  zones?: string[]
  drops?: string[]
}

const ZONE_ALIASES: readonly { re: RegExp; zone: string }[] = [
  { re: /\b(nurga|mines of nurga)\b/i, zone: 'Mines of Nurga' },
  { re: /\b(sebilis|old sebilis|seb)\b/i, zone: 'Old Sebilis' },
  { re: /\b(karnor'?s?|kc)\b/i, zone: "Karnor's Castle" },
  { re: /\b(chardok)\b/i, zone: 'Chardok' },
  { re: /\b(veeshan'?s? peak|vp)\b/i, zone: "Veeshan's Peak" },
  { re: /\b(howling stones|charasis|hs)\b/i, zone: 'Charasis' },
  { re: /\b(city of mist|com)\b/i, zone: 'City of Mist' },
  { re: /\b(droga|temple of droga)\b/i, zone: 'Temple of Droga' },
  { re: /\b(kaesora)\b/i, zone: 'Kaesora' },
  { re: /\b(kurn'?s? tower|kurns)\b/i, zone: "Kurn's Tower" },
  { re: /\b(dalnir|crypt of dalnir)\b/i, zone: 'Crypt of Dalnir' },
  { re: /\b(lower guk|lguk)\b/i, zone: 'Lower Guk' },
  { re: /\b(solb|nagafen'?s? lair)\b/i, zone: "Nagafen's Lair" },
  { re: /\b(sola|solusek'?s? eye)\b/i, zone: "Solusek's Eye" },
  { re: /\b(the hole|hole)\b/i, zone: 'The Hole' },
  { re: /\b(plane of sky|posky|airplane)\b/i, zone: 'Plane of Sky' },
  { re: /\b(plane of fear|pof)\b/i, zone: 'Plane of Fear' },
  { re: /\b(plane of hate|poh)\b/i, zone: 'Plane of Hate' }
]

const ALL_MOBS: readonly RawMobRow[] = (mobsJson as { mobs?: RawMobRow[] }).mobs ?? []

let cachedItems: Map<string, ItemDbEntry> | null = null
let cachedZoneNames: string[] | null = null

function getItems(): Map<string, ItemDbEntry> {
  cachedItems ??= buildItemDbIndex(itemsJson as unknown as ItemDbFile)
  return cachedItems
}

function getZoneNames(): string[] {
  if (cachedZoneNames) return cachedZoneNames
  const set = new Set<string>()
  for (const m of ALL_MOBS) {
    for (const z of m.zones ?? []) {
      if (z.trim()) set.add(z.trim())
    }
  }
  cachedZoneNames = [...set].sort((a, b) => b.length - a.length)
  return cachedZoneNames
}

function foldZone(z: string): string {
  return z.toLowerCase().replace(/^the\s+/, '').trim()
}

/** Detect a mentioned EverQuest zone from natural-English prompt text. */
export function detectMentionedZone(text: string): string | null {
  for (const a of ZONE_ALIASES) {
    if (a.re.test(text)) return a.zone
  }
  const low = text.toLowerCase()
  for (const z of getZoneNames()) {
    if (z.length >= 5 && low.includes(z.toLowerCase())) return z
  }
  return null
}

/** List popular Kunark/Classic dungeon zones for preset dropdowns. */
export const POPULAR_MISSION_ZONES: readonly string[] = [
  'Mines of Nurga',
  'Old Sebilis',
  "Karnor's Castle",
  'Chardok',
  'City of Mist',
  'Charasis',
  "Veeshan's Peak",
  'Temple of Droga',
  'Kaesora',
  'Lower Guk',
  "Nagafen's Lair",
  'The Hole',
  'Plane of Sky',
  'Plane of Fear',
  'Plane of Hate'
]

function summarizeItemStats(entry: ItemDbEntry): string {
  const parts: string[] = []
  const st = entry.stats
  if (!st) return ''
  if (st.ac) parts.push(`AC ${st.ac}`)
  if (st.dmg && st.atkDelay) parts.push(`${st.dmg}/${st.atkDelay}`)
  for (const s of st.stats.slice(0, 4)) {
    parts.push(`${s.key} ${s.value}`)
  }
  return parts.join(' · ')
}

function firstSlotOf(entry: ItemDbEntry): string | undefined {
  const raw = entry.stats?.slot?.trim()
  if (!raw) return undefined
  return raw.split(/\s+/)[0]
}

function findClickyEffect(entry: ItemDbEntry): { name: string; detail: string } | null {
  const eff = entry.stats?.effects?.find((e) => e.kind === 'click')
  return eff ? { name: eff.name, detail: eff.detail ?? '' } : null
}

function scoreDrop(entry: ItemDbEntry | undefined): number {
  if (!entry?.stats) return 0
  let score = 0
  if (findClickyEffect(entry)) score += 30
  if (entry.stats.slot) score += 12
  if (entry.stats.ac) score += 5
  if (entry.stats.dmg) score += 8
  score += Math.min(10, entry.stats.stats.length * 2)
  return score
}

function hydrateDrop(
  dropName: string,
  wornBySlot: ReadonlyMap<string, string>,
  heldSet: ReadonlySet<string>
): MissionDropItem {
  const entry = getItems().get(itemKey(dropName))
  const owned = heldSet.has(dropName.toLowerCase())
  if (!entry) return { name: dropName, owned }
  const slot = firstSlotOf(entry)
  const clicky = findClickyEffect(entry)
  const wornItemName = slot ? wornBySlot.get(slot.toLowerCase()) : undefined
  const statSummary = summarizeItemStats(entry)
  return {
    name: entry.page ?? dropName,
    ...(slot ? { slot } : {}),
    ...(clicky ? { clickyEffect: clicky.name, clickyDetail: clicky.detail } : {}),
    ...(wornItemName ? { wornItemName } : {}),
    ...(statSummary ? { statSummary } : {}),
    owned
  }
}

function isNamedLike(name: string): boolean {
  return !/^(?:a|an)\s+[a-z]/.test(name.trim())
}

/** Build verified, ranked Mob Cards for a zone (used both offline and as AI context). */
export function buildZoneMobCards(
  zoneName: string,
  wornBySlot: ReadonlyMap<string, string>,
  heldSet: ReadonlySet<string>,
  limit = 12
): MissionMobCard[] {
  const target = foldZone(zoneName)
  const itemsIdx = getItems()
  const scored: { mob: RawMobRow; score: number; drops: MissionDropItem[] }[] = []

  for (const mob of ALL_MOBS) {
    if (!mob.drops?.length) continue
    const inZone = (mob.zones ?? []).some((z) => foldZone(z) === target)
    if (!inZone) continue
    const rankedDrops = [...mob.drops]
      .map((name) => ({ name, score: scoreDrop(itemsIdx.get(itemKey(name))) }))
      .filter((d) => d.score >= 12)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
    if (rankedDrops.length === 0) continue

    const mobScore =
      rankedDrops.reduce((sum, d) => sum + d.score, 0) + (isNamedLike(mob.name) ? 25 : 0)
    scored.push({
      mob,
      score: mobScore,
      drops: rankedDrops.map((d) => hydrateDrop(d.name, wornBySlot, heldSet))
    })
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ mob, drops }, idx) => {
      const clicky = drops.find((d) => d.clickyEffect)
      const why = clicky
        ? `Drops ${clicky.name} (Click: ${clicky.clickyEffect}) and ${drops.length - 1} other equippable item(s).`
        : `Notable ${zoneName} target dropping ${drops.length} equippable item(s)${mob.level ? ` (Lvl ${mob.level})` : ''}.`
      return {
        id: `mob-${idx}-${mob.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
        mobName: mob.name,
        zone: zoneName,
        why,
        drops
      }
    })
}

/** Format verified zone mobs + drops as compact prompt context so the AI never hallucinates. */
export function formatZoneContextForPrompt(zoneName: string, cards: readonly MissionMobCard[]): string {
  if (cards.length === 0) return ''
  const rows = cards.slice(0, 14).map((c) => {
    const dropStr = c.drops
      .slice(0, 5)
      .map(
        (d) =>
          `${d.name}${d.slot ? `[${d.slot}]` : ''}${d.clickyEffect ? `(Click:${d.clickyEffect})` : ''}${d.statSummary ? `{${d.statSummary}}` : ''}${d.wornItemName ? ` vs worn:${d.wornItemName}` : ''}`
      )
      .join('; ')
    return `- ${c.mobName}: ${dropStr}`
  })
  return `Verified ${zoneName} mobs & equippable drops from mobs.json + items.json:\n${rows.join('\n')}`
}

/** Hydrate AI-proposed mob targets against our real local mobs.json & items.json. */
export function hydrateAiMobTargets(
  targets: readonly RawAiMobTarget[],
  wornBySlot: ReadonlyMap<string, string>,
  heldSet: ReadonlySet<string>
): MissionMobCard[] {
  const mobByName = new Map<string, RawMobRow>()
  for (const m of ALL_MOBS) {
    mobByName.set(m.name.toLowerCase(), m)
  }

  return targets.map((t, idx) => {
    const realMob = mobByName.get(t.mobName.toLowerCase())
    const dropNames =
      t.dropNames.length > 0
        ? t.dropNames
        : (realMob?.drops ?? []).slice(0, 5)
    const drops = dropNames.map((n) => hydrateDrop(n, wornBySlot, heldSet))
    return {
      id: `ai-mob-${idx}-${t.mobName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
      mobName: realMob?.name ?? t.mobName,
      zone: realMob?.zones?.[0] ?? t.zone,
      ...(t.camp ? { camp: t.camp } : {}),
      why: t.why,
      drops
    }
  })
}
