// ============================================================================
// main/missions/travel.ts — live EQ log & spellbook reader for Mission travel routing.
// ============================================================================

import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'fs'
import { join } from 'path'
import type { CoachSnapshot } from '../../shared/coach/types'
import type { MissionTravelContext } from '../../shared/missions/types'
import { effectiveEqRoot } from '../log/config'
import { getActiveCharacter } from '../session'
import {
  buildOfflineTravelPlan,
  classifyPortSpells,
  extractCurrentZoneFromLines,
  formatTravelContextForPrompt
} from './travelPure'

export { buildOfflineTravelPlan, extractCurrentZoneFromLines, formatTravelContextForPrompt }

const TAIL_BYTES = 350_000
const CAST_LINE_RE = /You begin casting (.+?)\./
const TRAVEL_CLICKY_RE =
  /sledgemallet|skullcap|journeyman'?s? boots|pegasus feather cloak|ring of shadows|traveler'?s? boots|potion of .*gate|philter of major translocation/i

function readRecentLogLines(logPath: string | undefined): string[] {
  if (!logPath || !existsSync(logPath)) return []
  try {
    const size = statSync(logPath).size
    const start = Math.max(0, size - TAIL_BYTES)
    const length = size - start
    if (length <= 0) return []
    const buf = Buffer.alloc(length)
    const fd = openSync(logPath, 'r')
    try {
      readSync(fd, buf, 0, length, start)
    } finally {
      closeSync(fd)
    }
    const lines = buf.toString('utf8').split(/\r?\n/)
    return start > 0 ? lines.slice(1) : lines
  } catch {
    return []
  }
}

function readOptionalSpellbookNames(name: string | undefined, server: string | undefined): string[] {
  if (!name || !server) return []
  const candidates = [
    join(effectiveEqRoot(), `${name}_${server}-Spellbook.txt`),
    join(effectiveEqRoot(), `${name}-Spellbook.txt`)
  ]
  for (const path of candidates) {
    if (!existsSync(path)) continue
    try {
      return readFileSync(path, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.split('\t')[1]?.trim() ?? '')
        .filter(Boolean)
    } catch {
      // Ignore unreadable optional dump.
    }
  }
  return []
}

function collectKnownSpellNames(
  snap: CoachSnapshot,
  lines: readonly string[],
  name: string | undefined,
  server: string | undefined
): string[] {
  const out: string[] = []
  for (const line of lines) {
    const m = CAST_LINE_RE.exec(line)
    if (m?.[1]) out.push(m[1].trim())
  }
  for (const loadout of snap.loadouts) {
    for (const g of loadout.gems) out.push(g.name)
  }
  for (const c of snap.habits.topCasts) out.push(c.name)
  out.push(...readOptionalSpellbookNames(name, server))
  return out
}

/** Detect current zone, Druid/Wizard port availability, and travel clickies for the active char. */
export function detectTravelContext(snap: CoachSnapshot): MissionTravelContext {
  const active = getActiveCharacter()
  const lines = readRecentLogLines(active?.logPath)
  const { currentZone, inInstance } = extractCurrentZoneFromLines(lines)

  const spellNames = collectKnownSpellNames(snap, lines, active?.name, active?.server)
  const { druidSpells, wizardSpells } = classifyPortSpells(spellNames)
  const unlocked = snap.achievements?.unlockedClasses ?? []
  const unlockedPortClasses = unlocked.filter((c) => /^(druid|wizard)$/i.test(c))

  const travelClickies = snap.clickies
    .filter((c) => TRAVEL_CLICKY_RE.test(`${c.name} ${c.effect}`))
    .map((c) => `${c.name} (${c.effect})`)
    .slice(0, 6)

  return {
    currentZone,
    inInstance,
    hasDruidPorts: druidSpells.length > 0 || unlockedPortClasses.some((c) => /druid/i.test(c)),
    hasWizardPorts: wizardSpells.length > 0 || unlockedPortClasses.some((c) => /wizard/i.test(c)),
    detectedPortSpells: [...druidSpells, ...wizardSpells].slice(0, 10),
    travelClickies,
    unlockedPortClasses
  }
}
