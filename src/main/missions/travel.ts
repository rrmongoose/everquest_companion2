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

const ZONE_CHUNK_BYTES = 2_000_000
const MAX_ZONE_SCAN_BYTES = 24_000_000
const MAX_PORT_SCAN_BYTES = 24_000_000
const CAST_LINE_GLOBAL_RE = /You begin casting ([^\r\n.]+)\./g
const TRAVEL_CLICKY_RE =
  /sledgemallet|skullcap|journeyman'?s? boots|pegasus feather cloak|ring of shadows|traveler'?s? boots|potion of .*gate|philter of major translocation/i

interface CachedLogTravel {
  logPath: string
  size: number
  currentZone: string | null
  inInstance: boolean
  castSpells: string[]
}

let cachedScan: CachedLogTravel | null = null

function readFileSlice(fd: number, start: number, length: number): string {
  const buf = Buffer.alloc(length)
  const read = readSync(fd, buf, 0, length, start)
  return buf.toString('utf8', 0, read)
}

function scanLatestZoneBackwards(fd: number, size: number): { currentZone: string | null; inInstance: boolean } {
  let end = size
  let scanned = 0
  while (end > 0 && scanned < MAX_ZONE_SCAN_BYTES) {
    const start = Math.max(0, end - ZONE_CHUNK_BYTES)
    const slice = readFileSlice(fd, start, end - start)
    const lines = slice.split(/\r?\n/)
    const found = extractCurrentZoneFromLines(start > 0 ? lines.slice(1) : lines)
    if (found.currentZone) return found
    scanned += end - start
    end = start
  }
  return { currentZone: null, inInstance: false }
}

function scanCastSpells(fd: number, size: number): string[] {
  const start = Math.max(0, size - MAX_PORT_SCAN_BYTES)
  const text = readFileSlice(fd, start, size - start)
  const seen = new Set<string>()
  let m: RegExpExecArray | null
  CAST_LINE_GLOBAL_RE.lastIndex = 0
  while ((m = CAST_LINE_GLOBAL_RE.exec(text)) !== null) {
    const spell = m[1].trim()
    if (spell) seen.add(spell)
  }
  return [...seen]
}

function readLogTravelData(logPath: string | undefined): {
  currentZone: string | null
  inInstance: boolean
  castSpells: string[]
} {
  if (!logPath || !existsSync(logPath)) {
    return { currentZone: null, inInstance: false, castSpells: [] }
  }
  try {
    const size = statSync(logPath).size
    if (cachedScan?.logPath === logPath && cachedScan.size === size) {
      return cachedScan
    }
    const fd = openSync(logPath, 'r')
    try {
      const { currentZone, inInstance } = scanLatestZoneBackwards(fd, size)
      const castSpells = scanCastSpells(fd, size)
      cachedScan = { logPath, size, currentZone, inInstance, castSpells }
      return cachedScan
    } finally {
      closeSync(fd)
    }
  } catch {
    return { currentZone: null, inInstance: false, castSpells: [] }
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
  castSpells: readonly string[],
  name: string | undefined,
  server: string | undefined
): string[] {
  const out: string[] = [...castSpells]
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
  const { currentZone, inInstance, castSpells } = readLogTravelData(active?.logPath)

  const spellNames = collectKnownSpellNames(snap, castSpells, active?.name, active?.server)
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
