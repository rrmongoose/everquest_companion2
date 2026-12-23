// ============================================================================
// main/coach/loadout.ts — resolves active 3-class loadout from live combo engine
//                         and intersects Spellbook / [SpellLoadouts] for valid spells.
// ============================================================================

import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type { ComboSnap } from '../../shared/classCombo'
import type { ActiveLoadoutSummary, CoachSnapshot } from '../../shared/coach/types'
import { spellClassIndex } from '../data/spellClasses'
import { serveModuleSnapshot } from '../dataServer/serveShim'
import { effectiveEqRoot } from '../log/config'
import { getActiveCharacter } from '../session'
import { buildCoachSnapshot } from './analyze'
import { buildActiveLoadoutSummary } from './loadoutPure'

/** Read `<Char>_<server>-Spellbook.txt` or `<Char>-Spellbook.txt` if the player exported `/outputfile spellbook`. */
export function readCharacterSpellbook(
  name: string | undefined,
  server: string | undefined
): { found: boolean; spells: string[] } {
  if (!name) return { found: false, spells: [] }
  const root = effectiveEqRoot()
  const candidates = [
    ...(server ? [join(root, `${name}_${server}-Spellbook.txt`)] : []),
    join(root, `${name}-Spellbook.txt`)
  ]
  for (const path of candidates) {
    if (!existsSync(path)) continue
    try {
      const spells = readFileSync(path, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.split('\t')[1]?.trim() ?? '')
        .filter(Boolean)
      return { found: true, spells }
    } catch {
      // Ignore unreadable dump.
    }
  }
  return { found: false, spells: [] }
}

/** Resolve the character's CURRENT 3-class loadout and filter spellbook/loadout spells to valid ones. */
export async function resolveActiveLoadout(snap: CoachSnapshot): Promise<ActiveLoadoutSummary> {
  let interval = null
  try {
    const comboSnap = (await serveModuleSnapshot('combo'))?.state as ComboSnap | undefined
    interval = comboSnap?.current ?? null
  } catch {
    interval = null
  }

  const active = getActiveCharacter()
  const sb = readCharacterSpellbook(active?.name ?? snap.characterName ?? undefined, active?.server ?? snap.server ?? undefined)

  const recentCastNames = snap.habits.topCasts.map((c) => c.name)
  const loadoutGems = snap.loadouts.flatMap((lo) => lo.gems.map((g) => g.name))
  const spellCandidates = [...recentCastNames, ...sb.spells, ...loadoutGems]

  return buildActiveLoadoutSummary({
    interval,
    recentCastNames,
    spellCandidates,
    hasSpellbookDump: sb.found,
    spellClasses: spellClassIndex()
  })
}

/** Build a CoachSnapshot enriched with live active 3-class loadout & valid spells. */
export async function buildCoachSnapshotWithLoadout(): Promise<CoachSnapshot> {
  const snap = buildCoachSnapshot()
  const activeLoadout = await resolveActiveLoadout(snap)
  return { ...snap, activeLoadout }
}
