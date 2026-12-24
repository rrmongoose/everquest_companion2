// ============================================================================
// features/maps/mapZoneResolve.ts — /who short-name & ambiguous zone resolver.
// ============================================================================
//
// Pure, node-testable helpers shared by the 3D Map Overlay and live log seed.

import type { ZoneShort } from '../../../../shared/maps'
import { ZONES, zoneKey, zoneShortName } from '../../../../shared/zones'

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

let SHORT_TO_NAME: Map<string, string> | null = null

function shortNameMap(): Map<string, string> {
  if (SHORT_TO_NAME) return SHORT_TO_NAME
  const m = new Map<string, string>()
  for (const z of ZONES) {
    if (!m.has(z.short)) m.set(z.short, z.name)
  }
  SHORT_TO_NAME = m
  return m
}

/** Friendly label for a map picker `<option>` (e.g. `Cabilis East (cabeast)`). */
export function formatZoneOptionLabel(short: ZoneShort): string {
  const name = shortNameMap().get(short.toLowerCase())
  return name ? `${name} (${short})` : short
}

/** Sort installed map stems alphabetically by friendly display name. */
export function sortZoneOptions(zones: readonly ZoneShort[]): ZoneShort[] {
  const names = shortNameMap()
  return [...zones].sort((a, b) => {
    const na = names.get(a.toLowerCase()) ?? a
    const nb = names.get(b.toLowerCase()) ?? b
    return na.localeCompare(nb)
  })
}
