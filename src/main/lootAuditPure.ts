// ============================================================================
// main/lootAuditPure.ts — pure Out-of-Era, Dead Quest, and Duplicate classifier.
// ============================================================================

import type { BagAuditSummary, LootAuditFlag, LootAuditItemReport } from '../shared/lootAudit'
import { itemUpgradeTier } from '../shared/lootAudit'
import type { InventoryDump } from '../shared/outputs/inventory'
import {
  eraBadge,
  layeredVerdict,
  type EraDerivation
} from '../shared/planner/era'
import { itemKey, knowledgeFromDb, type ItemDbEntry } from './itemsDb'

const SKIP_DUPLICATE_NAME_RE =
  /\b(?:mote of|coin|platinum|gold|silver|copper|arrow|bolt|ration|water flask|bandage|potion|philter|elixir|tonic|peridot|emerald|ruby|sapphire|diamond|jasper|opal|star ruby|fire opal|black pearl|malachite|bone chips|bat wing|fish scales|tiny dagger|cat's eye agate|jade|pearl|backpack|bag|box|satchel|pouch|sack|quiver|toolkit|sewing kit|scroll:|spell:|song:|tome of)\b/i

export interface AuditCatalog {
  items: ReadonlyMap<string, ItemDbEntry>
  derivations: ReadonlyMap<string, EraDerivation>
}

interface EraCheck {
  outOfEra: boolean
  deadQuest: boolean
  reason?: string
  isQuestItem: boolean
  inEraQuestUses: string[]
}

function pageZones(entry: ItemDbEntry): string[] {
  const out: string[] = []
  for (const s of entry.dropsFrom ?? []) {
    if (s.zone) out.push(s.zone)
  }
  return out
}

function isOutOfEraDerivation(derived: EraDerivation | undefined): string | null {
  if (derived?.verdict !== 'out-of-era') return null
  return `${derived.basis}: ${derived.detail || derived.target}`
}

function isPureQuestDrop(entry: ItemDbEntry): boolean {
  const k = knowledgeFromDb(entry)
  const hasSlot = Boolean(k.stats?.slot && k.stats.slot.trim().length > 0)
  const hasClick = Boolean(k.stats?.effects?.some((e) => e.kind === 'click'))
  return k.quest && !hasSlot && !hasClick
}

/** Determine whether an item is Out-of-Era (Velious/Luclin/revamp) or a dead quest drop. */
export function classifyItemEra(
  itemName: string,
  catalog: AuditCatalog
): EraCheck {
  const key = itemKey(itemName)
  const entry = catalog.items.get(key)
  if (!entry) {
    return { outOfEra: false, deadQuest: false, isQuestItem: false, inEraQuestUses: [] }
  }
  const k = knowledgeFromDb(entry)
  const derived = catalog.derivations.get(itemKey(entry.page))
  const verdict = layeredVerdict(pageZones(entry), entry.eraTag)
  const tagOut = entry.eraTag ? eraBadge(entry.eraTag) === 'out' : false
  const derivedOut = isOutOfEraDerivation(derived)

  if (verdict === 'out-of-era' || tagOut || derivedOut) {
    const reason = entry.eraTag && tagOut ? `${entry.eraTag} era` : (derivedOut ?? 'Post-Kunark drop')
    return {
      outOfEra: true,
      deadQuest: false,
      reason,
      isQuestItem: k.quest,
      inEraQuestUses: []
    }
  }

  const questUses = k.questUses.map((u) => u.quest)
  if (isPureQuestDrop(entry) && questUses.length === 0) {
    return {
      outOfEra: false,
      deadQuest: true,
      reason: 'Quest-flagged drop with no documented in-era quest',
      isQuestItem: true,
      inEraQuestUses: []
    }
  }

  return {
    outOfEra: false,
    deadQuest: false,
    isQuestItem: k.quest,
    inEraQuestUses: questUses.slice(0, 6)
  }
}

function hasNotableItemFlag(entry: ItemDbEntry | undefined): boolean {
  if (!entry) return false
  if (entry.lore || entry.quest) return true
  if (entry.stats?.slot) return true
  return Boolean(entry.stats?.effects?.some((e) => e.kind === 'click'))
}

function isDuplicateCandidate(
  itemName: string,
  rowCount: number,
  location: string,
  entry: ItemDbEntry | undefined
): boolean {
  if (SKIP_DUPLICATE_NAME_RE.test(itemName)) return false
  if (rowCount > 1 && !entry?.quest && !entry?.stats?.slot) return false
  if (hasNotableItemFlag(entry)) return true
  if (itemUpgradeTier(itemName) > 0) return true
  return rowCount === 1 && /^hoard\b/i.test(location)
}

const PAIRED_WORN_RE = /^(?:primary|secondary|ear|wrist|fingers)$/i

function isOnlyPairedEquipped(rawLocations: readonly string[]): boolean {
  return rawLocations.length === 2 && rawLocations.every((loc) => PAIRED_WORN_RE.test(loc))
}

interface OwnedGroup {
  baseKey: string
  displayName: string
  copies: number
  locations: string[]
  rawLocations: string[]
  highestTier: number
  candidate: boolean
}

function groupInventoryOwned(
  dump: InventoryDump | null,
  catalog: AuditCatalog
): Map<string, OwnedGroup> {
  const groups = new Map<string, OwnedGroup>()
  if (!dump) return groups

  for (const row of dump.items) {
    const baseKey = itemKey(row.name)
    if (!baseKey) continue
    const entry = catalog.items.get(baseKey)
    const tier = itemUpgradeTier(row.name)
    const locLabel = tier > 0 ? `${row.location} (+${tier})` : row.location
    const cand = isDuplicateCandidate(row.name, row.count, row.location, entry)
    const existing = groups.get(baseKey)
    if (!existing) {
      groups.set(baseKey, {
        baseKey,
        displayName: row.name,
        copies: 1,
        locations: [locLabel],
        rawLocations: [row.location],
        highestTier: tier,
        candidate: cand
      })
    } else {
      existing.copies++
      if (existing.locations.length < 6) existing.locations.push(locLabel)
      existing.rawLocations.push(row.location)
      if (tier > existing.highestTier) {
        existing.highestTier = tier
        existing.displayName = row.name
      }
      if (cand) existing.candidate = true
    }
  }
  return groups
}

/** Audit the character's entire `/outputfile inventory` for Out-of-Era, Dead Quest, and Duplicate items. */
export function auditInventoryItems(
  dump: InventoryDump | null,
  loadedAt: string | null,
  catalog: AuditCatalog
): BagAuditSummary {
  const groups = groupInventoryOwned(dump, catalog)
  const outOfEraItems: LootAuditItemReport[] = []
  const duplicateItems: LootAuditItemReport[] = []
  const deadQuestItems: LootAuditItemReport[] = []
  const flaggedKeys = new Set<string>()

  for (const g of groups.values()) {
    const era = classifyItemEra(g.displayName, catalog)
    const isDup = g.candidate && g.copies >= 2 && !isOnlyPairedEquipped(g.rawLocations)
    const flags: LootAuditFlag[] = []
    if (era.outOfEra) flags.push('out-of-era')
    if (era.deadQuest) flags.push('dead-quest')
    if (isDup) flags.push('duplicate')
    if (flags.length === 0) continue

    flaggedKeys.add(g.baseKey)
    const report: LootAuditItemReport = {
      itemName: g.displayName,
      baseKey: g.baseKey,
      flags,
      ...(era.reason ? { outOfEraReason: era.reason } : {}),
      duplicateCount: g.copies,
      existingLocations: g.locations,
      highestOwnedTier: g.highestTier,
      isQuestItem: era.isQuestItem,
      inEraQuestUses: era.inEraQuestUses
    }
    if (era.outOfEra) outOfEraItems.push(report)
    if (era.deadQuest) deadQuestItems.push(report)
    if (isDup) duplicateItems.push(report)
  }

  duplicateItems.sort((a, b) => b.duplicateCount - a.duplicateCount || a.itemName.localeCompare(b.itemName))
  outOfEraItems.sort((a, b) => a.itemName.localeCompare(b.itemName))
  deadQuestItems.sort((a, b) => a.itemName.localeCompare(b.itemName))

  return {
    inventoryLoadedAt: loadedAt,
    outOfEraItems,
    duplicateItems,
    deadQuestItems,
    totalFlagged: flaggedKeys.size
  }
}

function collectFlags(era: EraCheck, isDup: boolean): LootAuditFlag[] {
  const flags: LootAuditFlag[] = []
  if (era.outOfEra) flags.push('out-of-era')
  if (era.deadQuest) flags.push('dead-quest')
  if (isDup) flags.push('duplicate')
  return flags
}

function buildLootedLocations(owned: OwnedGroup | undefined, priorSession: number): string[] {
  const out = owned ? [...owned.locations] : []
  if (priorSession > 0) out.push(`Looted earlier this session (x${priorSession})`)
  return out
}

/** Evaluate one newly-looted item against Era DB, `/outputfile inventory`, and session-looted counts. */
export function evaluateLootedItem(
  itemName: string,
  dump: InventoryDump | null,
  sessionCounts: ReadonlyMap<string, number>,
  catalog: AuditCatalog
): LootAuditItemReport | null {
  const baseKey = itemKey(itemName)
  if (!baseKey) return null
  const entry = catalog.items.get(baseKey)
  const era = classifyItemEra(itemName, catalog)
  const owned = groupInventoryOwned(dump, catalog).get(baseKey)
  const priorSession = sessionCounts.get(baseKey) ?? 0
  const hasPrior = owned !== undefined || priorSession > 0
  const flags = collectFlags(era, hasPrior && isDuplicateCandidate(itemName, 1, 'Loot', entry))
  if (flags.length === 0) return null

  return {
    itemName,
    baseKey,
    flags,
    ...(era.reason ? { outOfEraReason: era.reason } : {}),
    duplicateCount: (owned?.copies ?? 0) + priorSession + 1,
    existingLocations: buildLootedLocations(owned, priorSession),
    highestOwnedTier: Math.max(owned?.highestTier ?? 0, itemUpgradeTier(itemName)),
    isQuestItem: era.isQuestItem,
    inEraQuestUses: era.inEraQuestUses
  }
}
