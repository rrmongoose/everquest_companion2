// ============================================================================
// features/maps/mapZoneResolve.ts — /who short-name & ambiguous zone resolver.
// ============================================================================
//
// Pure, node-testable helpers shared by the 3D Map Overlay and live log seed.

import type { ZoneShort } from '../../../../shared/maps'
import { scoreQuery, tokenize } from '../../../../shared/fuzzy'
import { ZONES, zoneKey, zoneShortName, type ZoneEntry } from '../../../../shared/zones'

export interface ParsedWhoZone {
  longName: string
  short: ZoneShort
}

// Real EQ Legends `/who` row:
//   [55 SHD/SHM/BER] Surgg (Iksar) <Firefly> ZONE: Cabilis (cabeast)
const WHO_ZONE_RE = /\bZONE:\s+(.+?)\s*\(([a-z0-9_]+)\)\s*$/i

/** Extract the exact map stem printed by `/who` (`ZONE: Cabilis (cabeast)` -> `cabeast`). */
export function parseWhoZoneShort(raw: string): ParsedWhoZone | null {
  const stripped = raw.replace(/^\[[^\]]+\]\s*/, '').trim()
  const m = WHO_ZONE_RE.exec(stripped)
  if (!m) return null
  const longName = m[1].trim()
  const short = m[2].trim().toLowerCase()
  return longName && short ? { longName, short } : null
}

/**
 * Resolve a raw EQ log zone name to a map-file stem.
 * Priority:
 *   1. Explicit `/who` short name observed in the current zone (e.g. `cabeast`)
 *   2. Exact table match via `zoneShortName(rawZone)`
 *   3. Deterministic adjacency fallback for ambiguous `Cabilis` (`fieldofbone` -> `cabeast`,
 *      `swampofnohope`/`lakeofillomen` -> `cabwest`, `cabeast` <-> `cabwest`)
 */
export function resolveZoneShort(opts: {
  rawZone: string | null | undefined
  whoZoneShort?: string | null
  prevShort?: ZoneShort | null
}): ZoneShort | null {
  const who = opts.whoZoneShort?.trim().toLowerCase()
  if (who) return who

  const direct = zoneShortName(opts.rawZone)
  if (direct) return direct

  if (zoneKey(opts.rawZone) === 'cabilis') {
    const prev = opts.prevShort?.toLowerCase() ?? null
    if (prev === 'fieldofbone' || prev === 'cabwest') return 'cabeast'
    if (prev === 'swampofnohope' || prev === 'lakeofillomen' || prev === 'cabeast') return 'cabwest'
  }
  return null
}

let SHORT_TO_ENTRY: Map<string, ZoneEntry> | null = null

function shortEntryMap(): Map<string, ZoneEntry> {
  if (SHORT_TO_ENTRY) return SHORT_TO_ENTRY
  const m = new Map<string, ZoneEntry>()
  for (const z of ZONES) {
    if (!m.has(z.short)) m.set(z.short, z)
  }
  SHORT_TO_ENTRY = m
  return m
}

/** Friendly display name for a zone stem (or the raw stem if not in the EQ Legends table). */
export function friendlyZoneName(short: ZoneShort): string {
  return shortEntryMap().get(short.toLowerCase())?.name ?? short
}

/** Friendly label for a map picker (e.g. `Cabilis East (cabeast)`). */
export function formatZoneOptionLabel(short: ZoneShort): string {
  const entry = shortEntryMap().get(short.toLowerCase())
  return entry ? `${entry.name} (${short})` : short
}

function sortKeyForZone(short: ZoneShort): string {
  const name = friendlyZoneName(short)
  return name.replace(/^the\s+/i, '').toLowerCase()
}

/** Sort known EQ Legends zones (friendly names) FIRST alphabetically, then unknown raw stems. */
export function sortZoneOptions(zones: readonly ZoneShort[]): ZoneShort[] {
  const entries = shortEntryMap()
  return [...zones].sort((a, b) => {
    const ka = entries.has(a.toLowerCase()) ? 0 : 1
    const kb = entries.has(b.toLowerCase()) ? 0 : 1
    if (ka !== kb) return ka - kb
    return sortKeyForZone(a).localeCompare(sortKeyForZone(b))
  })
}

const SEARCH_TOKENS = new Map<string, string[]>()

function tokensForZone(short: ZoneShort): string[] {
  const key = short.toLowerCase()
  const cached = SEARCH_TOKENS.get(key)
  if (cached) return cached
  const entry = shortEntryMap().get(key)
  const parts = [short, entry?.name ?? '', ...(entry?.aliases ?? []), ...(entry?.mobCatalogNames ?? [])]
  const built = tokenize(parts.join(' '))
  SEARCH_TOKENS.set(key, built)
  return built
}

/** Fuzzy-search zones by friendly name, alias (`Old Sebilis`, `East Cabilis`, `Lower Guk`), or stem. */
export function filterOverlayZones(
  zones: readonly ZoneShort[],
  query: string,
  limit = 60
): ZoneShort[] {
  const q = tokenize(query)
  if (q.length === 0) return zones.slice(0, limit)
  const entries = shortEntryMap()
  const scored: { zone: ZoneShort; score: number; known: number }[] = []
  for (const zone of zones) {
    const score = scoreQuery([...q], tokensForZone(zone))
    if (score !== null) {
      scored.push({ zone, score, known: entries.has(zone.toLowerCase()) ? 1 : 0 })
    }
  }
  scored.sort(
    (a, b) => b.score - a.score || b.known - a.known || sortKeyForZone(a.zone).localeCompare(sortKeyForZone(b.zone))
  )
  return scored.slice(0, limit).map((s) => s.zone)
}
