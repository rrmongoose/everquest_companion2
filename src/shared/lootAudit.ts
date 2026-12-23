// ============================================================================
// shared/lootAudit.ts — contracts & pure helpers for Out-of-Era & Duplicate Loot Alerts.
// ============================================================================

export type LootAuditFlag = 'out-of-era' | 'duplicate' | 'dead-quest'

export interface LootAuditPrefs {
  duplicateAlert: boolean
  outOfEraAlert: boolean
  speakAlert: boolean
}

export const DEFAULT_LOOT_AUDIT_PREFS: LootAuditPrefs = {
  duplicateAlert: true,
  outOfEraAlert: true,
  speakAlert: false
}

export interface LootAuditItemReport {
  itemName: string
  baseKey: string
  flags: LootAuditFlag[]
  outOfEraReason?: string
  duplicateCount: number
  existingLocations: string[]
  highestOwnedTier: number
  isQuestItem: boolean
  inEraQuestUses: string[]
}

export interface BagAuditSummary {
  inventoryLoadedAt: string | null
  outOfEraItems: LootAuditItemReport[]
  duplicateItems: LootAuditItemReport[]
  deadQuestItems: LootAuditItemReport[]
  totalFlagged: number
}

const TIMESTAMP_PREFIX_RE = /^\[[A-Z][a-z]{2}\s+[A-Z][a-z]{2}\s+\d{2}\s+\d{2}:\d{2}:\d{2}\s+\d{4}\]\s*/
const LOOT_LINE_RE = /--You have looted (?:a|an|(\d+))\s+(.+?)\s+from\s+.+?'s corpse\.--/i

/** Parse a raw EverQuest log line into the looted item name + quantity, or null. */
export function parseLootedItemFromRawLine(rawLine: string): { item: string; qty: number } | null {
  const body = rawLine.replace(TIMESTAMP_PREFIX_RE, '').trim()
  const m = LOOT_LINE_RE.exec(body)
  if (!m?.[2]) return null
  const item = m[2].trim()
  if (!item) return null
  const qty = m[1] ? Math.max(1, Number(m[1])) : 1
  return { item, qty }
}

/** Extract trailing `+N` upgrade tier from an EQL item name (e.g. "Cobalt Helm +4" -> 4). */
export function itemUpgradeTier(name: string): number {
  const m = /\s+\+(\d+)$/.exec(name.trim())
  return m ? Number(m[1]) : 0
}

/** Format a compact 1-line summary for a live toast / spoken alert. */
export function formatLiveLootAlertText(report: LootAuditItemReport): string {
  const tags: string[] = []
  if (report.flags.includes('out-of-era')) {
    tags.push(report.outOfEraReason ? `OUT OF ERA (${report.outOfEraReason})` : 'OUT OF ERA')
  } else if (report.flags.includes('dead-quest')) {
    tags.push(report.outOfEraReason ?? 'Quest item with no active Kunark use')
  }
  if (report.flags.includes('duplicate')) {
    const loc = report.existingLocations.slice(0, 2).join(', ')
    const tierNote = report.highestOwnedTier > 0 ? ` (own +${report.highestOwnedTier})` : ''
    tags.push(`DUPLICATE x${report.duplicateCount}${tierNote}${loc ? ` in ${loc}` : ''}`)
  }
  return `${report.itemName}: ${tags.join(' | ')}`
}
