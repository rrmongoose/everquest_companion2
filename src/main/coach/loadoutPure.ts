// ============================================================================
// main/coach/loadoutPure.ts — pure active 3-class loadout & spellbook validator.
// ============================================================================
//
// Step 1: Resolve the character's CURRENT 3-class loadout (from live ComboSnap
//         or conservative fallback from current-session exclusive casts).
// Step 2: Intersect Spellbook + saved [SpellLoadouts] + recent casts against
//         `spellClassIndex()` so ONLY spells valid for the CURRENT loadout are
//         passed to AI Coach & Mission Builder prompts.

import { resolvedClasses, type ClassAbbr, type ComboInterval } from '../../shared/classCombo'
import type { ActiveLoadoutSummary } from '../../shared/coach/types'
import { spellCanonKey } from '../../shared/spellKey'

export interface LoadoutSpellFilterResult {
  validSpells: string[]
  filteredOutCount: number
}

/**
 * Filter candidate spell names (from Spellbook, [SpellLoadouts], or casts)
 * down to spells castable by at least one class in the active loadout.
 *
 * Unknown/NPC/custom spells not present in `spellClasses` are skipped when an
 * active loadout is known, preventing stale alt-class spells from leaking in.
 */
export function filterSpellsForLoadout(
  candidateSpells: readonly string[],
  allowedClasses: readonly string[],
  spellClasses: ReadonlyMap<string, ReadonlySet<ClassAbbr>>
): LoadoutSpellFilterResult {
  const uniqueNames: string[] = []
  const seenKey = new Set<string>()
  for (const raw of candidateSpells) {
    const clean = raw.trim()
    if (!clean) continue
    const k = spellCanonKey(clean)
    if (!k || seenKey.has(k)) continue
    seenKey.add(k)
    uniqueNames.push(clean)
  }

  if (allowedClasses.length === 0) {
    return { validSpells: uniqueNames.slice(0, 60), filteredOutCount: 0 }
  }

  const allowedSet = new Set(allowedClasses.map((c) => c.toUpperCase()))
  const validSpells: string[] = []
  let filteredOutCount = 0

  for (const name of uniqueNames) {
    const owners = spellClasses.get(spellCanonKey(name))
    if (!owners || owners.size === 0) continue
    let ok = false
    for (const cls of owners) {
      if (allowedSet.has(cls)) {
        ok = true
        break
      }
    }
    if (ok) validSpells.push(name)
    else filteredOutCount++
  }

  return { validSpells: validSpells.slice(0, 60), filteredOutCount }
}

/**
 * Conservative fallback when the engine's `combo` module is unavailable:
 * infer active classes ONLY from spells in the current session's recent casts
 * that belong EXCLUSIVELY to a single class (e.g. Cannibalization -> SHM,
 * Harm Touch -> SHD), capped at 3 classes.
 */
export function inferExclusiveClassesFromRecentCasts(
  recentCastNames: readonly string[],
  spellClasses: ReadonlyMap<string, ReadonlySet<ClassAbbr>>
): ClassAbbr[] {
  const counts = new Map<ClassAbbr, number>()
  for (const name of recentCastNames) {
    const owners = spellClasses.get(spellCanonKey(name))
    if (owners?.size !== 1) continue
    const cls = [...owners][0]
    counts.set(cls, (counts.get(cls) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cls]) => cls)
}

function resolveProvenance(interval: ComboInterval): ActiveLoadoutSummary['provenance'] {
  if (interval.userLocked) return 'user'
  if (interval.slots.some((s) => s.provenance === 'who')) return 'who'
  return 'inferred'
}

/** Build an ActiveLoadoutSummary from the live combo interval + spell candidates. */
export function buildActiveLoadoutSummary(opts: {
  interval: ComboInterval | null
  recentCastNames: readonly string[]
  spellCandidates: readonly string[]
  hasSpellbookDump: boolean
  spellClasses: ReadonlyMap<string, ReadonlySet<ClassAbbr>>
}): ActiveLoadoutSummary {
  const { interval, recentCastNames, spellCandidates, hasSpellbookDump, spellClasses } = opts

  let classes: string[] = []
  let ambiguousSlots: string[][] = []
  let level: number | null = null
  let provenance: ActiveLoadoutSummary['provenance'] = 'unknown'

  if (interval) {
    classes = resolvedClasses(interval)
    ambiguousSlots = interval.slots
      .filter((s) => s.candidates.length > 1 && s.candidates.length <= 4)
      .map((s) => [...s.candidates])
    level = interval.levelHi ?? interval.levelLo
    if (classes.length > 0 || ambiguousSlots.length > 0) {
      provenance = resolveProvenance(interval)
    }
  }

  if (classes.length === 0 && recentCastNames.length > 0) {
    const exclusive = inferExclusiveClassesFromRecentCasts(recentCastNames, spellClasses)
    if (exclusive.length > 0) {
      classes = exclusive
      provenance = 'inferred'
    }
  }

  const allowedForFilter = [...classes, ...ambiguousSlots.flat()]
  const { validSpells, filteredOutCount } = filterSpellsForLoadout(
    spellCandidates,
    allowedForFilter,
    spellClasses
  )

  return {
    classes,
    ambiguousSlots,
    level,
    provenance,
    validSpells,
    filteredOutCount,
    hasSpellbookDump
  }
}

/** Format an ActiveLoadoutSummary for AI prompt injection. */
export function formatActiveLoadoutForPrompt(lo: ActiveLoadoutSummary | undefined): string[] {
  if (!lo || (lo.classes.length === 0 && lo.ambiguousSlots.length === 0)) {
    return [
      'Active 3-Class Loadout: Unknown (player has not run /who or confirmed loadout yet - do NOT assume alt-class spells or ports are available without noting a loadout swap).'
    ]
  }
  const slotLabels = [
    ...lo.classes,
    ...lo.ambiguousSlots.map((cands) => `(${cands.join('/')})`)
  ]
  const metaBits = [
    lo.level ? `Lv ${lo.level}` : '',
    lo.provenance
  ].filter(Boolean)
  const lines = [
    `Active 3-Class Loadout: ${slotLabels.join(' / ')} (${metaBits.join(', ')})`,
    'STRICT LOADOUT RULE: Recommend ONLY spells, songs, and ports valid for the Active 3-Class Loadout above. Ignore spells from other loadouts unless explicitly noting a loadout swap.'
  ]
  if (lo.validSpells.length > 0) {
    const src = lo.hasSpellbookDump ? 'spellbook + loadouts + recent casts' : 'saved loadouts + recent casts'
    const dropNote =
      lo.filteredOutCount > 0 ? ` (${lo.filteredOutCount} other-loadout spells filtered out)` : ''
    lines.push(`Valid spells for current loadout [${src}${dropNote}]: ${lo.validSpells.slice(0, 36).join(', ')}`)
  }
  return lines
}
