// ============================================================================
// main/lootAudit.ts — cached main-process Bag & Live Loot Audit service.
// ============================================================================

import type { BagAuditSummary, LootAuditItemReport } from '../shared/lootAudit'
import itemsJson from './data/items.json'
import { buildItemDbIndex, itemKey, type ItemDbFile } from './itemsDb'
import { auditInventoryItems, evaluateLootedItem, type AuditCatalog } from './lootAuditPure'
import { loadInventoryDump } from './outputs'
import { buildEraDerivations } from './planner/eraDerive'
import { getActiveCharacter } from './session'

let cachedCatalog: AuditCatalog | null = null
let sessionCharKey = ''
const sessionLootCounts = new Map<string, number>()

function getAuditCatalog(): AuditCatalog {
  if (cachedCatalog) return cachedCatalog
  const file = itemsJson as unknown as ItemDbFile
  cachedCatalog = {
    items: buildItemDbIndex(file),
    derivations: buildEraDerivations(file)
  }
  return cachedCatalog
}

function ensureSessionForChar(charKey: string): void {
  if (sessionCharKey !== charKey) {
    sessionCharKey = charKey
    sessionLootCounts.clear()
  }
}

/** Run a full Out-of-Era, Dead Quest, and Duplicate audit over the active character's inventory. */
export function runActiveBagAudit(): BagAuditSummary {
  const active = getActiveCharacter()
  const loaded = loadInventoryDump(active?.name, active?.server)
  return auditInventoryItems(loaded?.dump ?? null, loaded?.loadedAt ?? null, getAuditCatalog())
}

/** Check one live-looted item for Out-of-Era / Dead Quest / Duplicate status and record it in-session. */
export function checkLiveLootedItem(itemName: string): LootAuditItemReport | null {
  const active = getActiveCharacter()
  const charKey = active ? `${active.name}@${active.server}` : 'none'
  ensureSessionForChar(charKey)

  const loaded = loadInventoryDump(active?.name, active?.server)
  const report = evaluateLootedItem(
    itemName,
    loaded?.dump ?? null,
    sessionLootCounts,
    getAuditCatalog()
  )
  const key = itemKey(itemName)
  if (key) sessionLootCounts.set(key, (sessionLootCounts.get(key) ?? 0) + 1)
  return report
}
