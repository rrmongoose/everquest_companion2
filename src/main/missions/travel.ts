// ============================================================================
// main/missions/travel.ts — live EQ log & active-loadout reader for travel routing.
// ============================================================================

import { closeSync, existsSync, openSync, readSync, statSync } from 'fs'
import type { CoachSnapshot } from '../../shared/coach/types'
import type { MissionTravelContext } from '../../shared/missions/types'
import { readCharacterSpellbook } from '../coach/loadout'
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

interface PortAvailability {
  hasDruidPorts: boolean
  hasWizardPorts: boolean
  altLoadoutPortClasses: string[]
  detectedPortSpells: string[]
}

function resolvePortAvailability(
  activeClasses: readonly string[],
  druidSpells: readonly string[],
  wizardSpells: readonly string[],
  unlockedPortClasses: readonly string[]
): PortAvailability {
  const knowsLoadout = activeClasses.length > 0
  const everDruid = druidSpells.length > 0 || unlockedPortClasses.some((c) => /druid/i.test(c))
  const everWizard = wizardSpells.length > 0 || unlockedPortClasses.some((c) => /wizard/i.test(c))

  if (knowsLoadout) {
    const hasDruidPorts = activeClasses.includes('DRU')
    const hasWizardPorts = activeClasses.includes('WIZ')
    const altLoadoutPortClasses = [
      !hasDruidPorts && everDruid ? 'DRU' : '',
      !hasWizardPorts && everWizard ? 'WIZ' : ''
    ].filter(Boolean)
    const detectedPortSpells = [
      ...(hasDruidPorts ? druidSpells : []),
      ...(hasWizardPorts ? wizardSpells : [])
    ].slice(0, 10)
    return { hasDruidPorts, hasWizardPorts, altLoadoutPortClasses, detectedPortSpells }
  }

  // Loadout unknown: do not assume historical casts are active on the current loadout.
  const altLoadoutPortClasses = [everDruid ? 'DRU' : '', everWizard ? 'WIZ' : ''].filter(Boolean)
  return { hasDruidPorts: false, hasWizardPorts: false, altLoadoutPortClasses, detectedPortSpells: [] }
}

/** Detect current zone, active-loadout ports, alt-swap ports, and travel clickies. */
export function detectTravelContext(snap: CoachSnapshot): MissionTravelContext {
  const active = getActiveCharacter()
  const { currentZone, inInstance, castSpells } = readLogTravelData(active?.logPath)

  const sb = readCharacterSpellbook(active?.name, active?.server)
  const loadoutGems = snap.loadouts.flatMap((lo) => lo.gems.map((g) => g.name))
  const allHistoricalSpells = [...castSpells, ...loadoutGems, ...sb.spells]
  const { druidSpells, wizardSpells } = classifyPortSpells(allHistoricalSpells)

  const unlocked = snap.achievements?.unlockedClasses ?? []
  const unlockedPortClasses = unlocked.filter((c) => /^(druid|wizard)$/i.test(c))
  const activeLoadoutClasses = snap.activeLoadout?.classes ?? []
  const loadoutProvenance = snap.activeLoadout?.provenance ?? 'unknown'

  const ports = resolvePortAvailability(activeLoadoutClasses, druidSpells, wizardSpells, unlockedPortClasses)

  const travelClickies = snap.clickies
    .filter((c) => TRAVEL_CLICKY_RE.test(`${c.name} ${c.effect}`))
    .map((c) => `${c.name} (${c.effect})`)
    .slice(0, 6)

  return {
    currentZone,
    inInstance,
    activeLoadoutClasses,
    loadoutProvenance,
    ...ports,
    travelClickies,
    unlockedPortClasses
  }
}
