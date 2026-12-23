// ============================================================================
// main/coach/analyze.ts — builds the local CoachSnapshot for the active character.
// ============================================================================

import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'fs'
import { basename } from 'path'
import type {
  CoachLogHabits,
  CoachSnapshot,
  DetectedClicky,
  FightDigest,
  WornSummaryItem
} from '../../shared/coach/types'
import { buildItemDbIndex, itemKey, type ItemDbEntry, type ItemDbFile } from '../itemsDb'
import itemsJson from '../data/items.json'
import { loadSpellDb } from '../data/spellDb'
import { effectiveEqRoot } from '../log/config'
import { loadInventoryDump } from '../outputs'
import { getActiveCharacter } from '../session'
import {
  findCharacterIni,
  loadSpellsUsNames,
  parseCharacterIniText,
  type SpellLookupMeta
} from './iniRead'
import { buildLocalRecommendations } from './recommendations'
import { findHeldQuestItems, loadAchievementsSummary } from './questIntel'

const LOG_TAIL_BYTES = 2_500_000
const FIGHT_GAP_MS = 25_000

const CLICKY_CAST_RE = /Casting Time:\s*([\d.]+)/i
const TIER_RE = /^(.*?)\s+\+(\d+)$/
const DMG_RE =
  /^You (?:slash|crush|pierce|punch|kick|bash|backstab|frenzy|hit|strike|shoot|bite|claw|flying kick|round kick|tiger claw|dragon punch|eagle strike|slam) (.+?) for (\d+) points? of damage\./i
const NON_MELEE_RE = /^(.+?) was hit by non-melee for (\d+) points? of damage\./i
const VERB_RE =
  /^You (?:try to )?(frenzy|kick|bash|backstab|flying kick|round kick|tiger claw|dragon punch|eagle strike|taunt|slam|disarm|intimidate)\b/i
const CAST_RE = /^You begin casting (.+)\.$/
const WEAR_OFF_RE = /^Your (.+?) spell has worn off\.$/
const STANCE_RE = /^You assume (?:a|an) (.+?) stance\./i
const INVOC_RE = /^You begin reciting the (.+?) invocation\./i
const PET_RE = /told you, '.*Master\.'|Attacking .* Master|Following you, Master/i

let cachedItemIndex: Map<string, ItemDbEntry> | null = null
let cachedSpellMeta: Map<string, SpellLookupMeta> | null = null

function getItemIndex(): Map<string, ItemDbEntry> {
  cachedItemIndex ??= buildItemDbIndex(itemsJson as unknown as ItemDbFile)
  return cachedItemIndex
}

function getSpellMetaIndex(): Map<string, SpellLookupMeta> {
  if (cachedSpellMeta) return cachedSpellMeta
  const map = new Map<string, SpellLookupMeta>()
  for (const s of loadSpellDb().spells) {
    map.set(s.name.toLowerCase(), {
      castTimeMs: s.castTimeMs ?? null,
      durationText: s.durationText ?? null,
      spellType: s.spellType ?? null
    })
  }
  cachedSpellMeta = map
  return map
}

function parseClickyCastMs(detail: string): number | null {
  if (/instant/i.test(detail)) return 0
  const m = CLICKY_CAST_RE.exec(detail)
  if (!m) return null
  const sec = Number(m[1])
  return Number.isFinite(sec) ? Math.round(sec * 1000) : null
}

function stripTier(name: string): { baseName: string; tier: number } {
  const m = TIER_RE.exec(name)
  return m ? { baseName: m[1].trim(), tier: Number(m[2]) } : { baseName: name.trim(), tier: 0 }
}

function readLogTail(logPath: string): string[] {
  if (!logPath || !existsSync(logPath)) return []
  try {
    const size = statSync(logPath).size
    const start = Math.max(0, size - LOG_TAIL_BYTES)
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

function parseLogTs(line: string): number | null {
  if (line.length < 27 || !line.startsWith('[') || line[25] !== ']') return null
  const ts = Date.parse(line.slice(1, 25))
  return Number.isFinite(ts) ? ts : null
}

function stripRomanRank(spell: string): string {
  return spell.replace(/\s+(?:XI|IX|X|IV|V?I{1,3})$/, '').trim()
}

interface ActiveFight {
  startTs: number
  lastTs: number
  startedAt: string
  targetCounts: Map<string, number>
  totalDamage: number
  deaths: number
  resists: number
  casts: Map<string, number>
  melee: Map<string, number>
  buffDrops: Set<string>
}

interface LogMineAcc {
  meleeCounts: Map<string, number>
  castCounts: Map<string, number>
  wearOffCounts: Map<string, number>
  pairCounts: Map<string, number>
  stances: Set<string>
  invocations: Set<string>
  petLines: number
  songLines: number
  prevCast: { ts: number; name: string } | null
  fights: ActiveFight[]
  curFight: ActiveFight | null
}

function touchFight(acc: LogMineAcc, ts: number, rawStamp: string): ActiveFight {
  if (!acc.curFight || ts - acc.curFight.lastTs > FIGHT_GAP_MS) {
    if (acc.curFight && (acc.curFight.totalDamage > 0 || acc.curFight.deaths > 0)) {
      acc.fights.push(acc.curFight)
    }
    acc.curFight = {
      startTs: ts,
      lastTs: ts,
      startedAt: rawStamp,
      targetCounts: new Map(),
      totalDamage: 0,
      deaths: 0,
      resists: 0,
      casts: new Map(),
      melee: new Map(),
      buffDrops: new Set()
    }
  } else {
    acc.curFight.lastTs = ts
  }
  return acc.curFight
}

function activeFightAt(acc: LogMineAcc, ts: number | null): ActiveFight | null {
  if (!acc.curFight || ts === null) return null
  return ts - acc.curFight.lastTs <= FIGHT_GAP_MS ? acc.curFight : null
}

function recordDamage(body: string, ts: number | null, stamp: string, acc: LogMineAcc): void {
  if (ts === null) return
  const m = DMG_RE.exec(body) ?? NON_MELEE_RE.exec(body)
  if (!m) return
  const f = touchFight(acc, ts, stamp)
  const amt = Number(m[2])
  f.totalDamage += amt
  f.targetCounts.set(m[1], (f.targetCounts.get(m[1]) ?? 0) + amt)
}

function recordCast(body: string, ts: number | null, acc: LogMineAcc): boolean {
  const m = CAST_RE.exec(body)
  if (!m) return false
  const name = stripRomanRank(m[1])
  acc.castCounts.set(name, (acc.castCounts.get(name) ?? 0) + 1)
  if (ts === null) return true
  if (acc.prevCast && acc.prevCast.name !== name && ts - acc.prevCast.ts >= 0 && ts - acc.prevCast.ts <= 15_000) {
    const pk = `${acc.prevCast.name}\u0000${name}`
    acc.pairCounts.set(pk, (acc.pairCounts.get(pk) ?? 0) + 1)
  }
  acc.prevCast = { ts, name }
  const f = activeFightAt(acc, ts)
  if (f) f.casts.set(name, (f.casts.get(name) ?? 0) + 1)
  return true
}

function processSecondaryLine(body: string, ts: number | null, stamp: string, acc: LogMineAcc): void {
  if (body.startsWith('You begin singing ')) {
    acc.songLines++
    return
  }
  const wearM = WEAR_OFF_RE.exec(body)
  if (wearM) {
    acc.wearOffCounts.set(wearM[1], (acc.wearOffCounts.get(wearM[1]) ?? 0) + 1)
    const f = activeFightAt(acc, ts)
    if (f) f.buffDrops.add(wearM[1])
    return
  }
  if (/resisted your /i.test(body)) {
    const f = activeFightAt(acc, ts)
    if (f) f.resists++
  }
  if (/^You have been slain by /i.test(body) && ts !== null) touchFight(acc, ts, stamp).deaths++
  if (PET_RE.test(body)) acc.petLines++
  const stanceM = STANCE_RE.exec(body)
  if (stanceM) acc.stances.add(stanceM[1].toLowerCase())
  const invM = INVOC_RE.exec(body)
  if (invM) acc.invocations.add(invM[1].toLowerCase())
}

function finalizeFight(f: ActiveFight, idx: number): FightDigest {
  const dur = Math.max(1, Math.round((f.lastTs - f.startTs) / 1000))
  const topTarget = [...f.targetCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Combat encounter'
  return {
    id: `fight-${idx}-${f.startTs}`,
    label: topTarget,
    startedAt: f.startedAt,
    durationSec: dur,
    totalDamage: f.totalDamage,
    dps: f.totalDamage / dur,
    deaths: f.deaths,
    resists: f.resists,
    topCasts: [...f.casts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, count })),
    meleeCounts: [...f.melee.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([verb, count]) => ({ verb, count })),
    buffDrops: [...f.buffDrops].slice(0, 8)
  }
}

function mineLogLines(
  lines: readonly string[],
  spellMeta: ReadonlyMap<string, SpellLookupMeta>
): { habits: CoachLogHabits; recentFights: FightDigest[] } {
  const acc: LogMineAcc = {
    meleeCounts: new Map(),
    castCounts: new Map(),
    wearOffCounts: new Map(),
    pairCounts: new Map(),
    stances: new Set(),
    invocations: new Set(),
    petLines: 0,
    songLines: 0,
    prevCast: null,
    fights: [],
    curFight: null
  }

  for (const line of lines) {
    if (line.length < 28) continue
    const body = line.slice(27)
    const ts = parseLogTs(line)
    const stamp = line.slice(1, 25)
    recordDamage(body, ts, stamp, acc)
    const verbM = VERB_RE.exec(body)
    if (verbM) {
      const v = verbM[1].toLowerCase()
      acc.meleeCounts.set(v, (acc.meleeCounts.get(v) ?? 0) + 1)
      const f = activeFightAt(acc, ts)
      if (f) f.melee.set(v, (f.melee.get(v) ?? 0) + 1)
    }
    if (!recordCast(body, ts, acc)) processSecondaryLine(body, ts, stamp, acc)
  }

  if (acc.curFight && (acc.curFight.totalDamage > 0 || acc.curFight.deaths > 0)) {
    acc.fights.push(acc.curFight)
  }

  const recentFights = acc.fights
    .filter((f) => f.totalDamage >= 100 || f.deaths > 0)
    .slice(-6)
    .reverse()
    .map((f, i) => finalizeFight(f, i))

  return {
    recentFights,
    habits: {
      scannedLines: lines.length,
      petLines: acc.petLines,
      songLines: acc.songLines,
      meleeCounts: [...acc.meleeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([verb, count]) => ({ verb, count })),
      topCasts: [...acc.castCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([name, count]) => ({
        name,
        count,
        castTimeMs: spellMeta.get(name.toLowerCase())?.castTimeMs ?? null
      })),
      topPairs: [...acc.pairCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, count]) => {
        const [first, second] = k.split('\u0000')
        return { first, second, count }
      }),
      topWearOffs: [...acc.wearOffCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, count]) => ({ name, count })),
      stancesUsed: [...acc.stances],
      invocationsUsed: [...acc.invocations]
    }
  }
}

function collectClickiesForRow(
  row: { location: string; name: string },
  baseName: string,
  isWorn: boolean,
  itemsIdx: ReadonlyMap<string, ItemDbEntry>
): DetectedClicky[] {
  const entry = itemsIdx.get(itemKey(baseName))
  if (!entry?.stats?.effects) return []
  return entry.stats.effects
    .filter((eff) => eff.kind === 'click')
    .map((eff) => {
      const detail = eff.detail ?? ''
      return {
        location: row.location,
        name: row.name,
        baseName,
        effect: eff.name,
        detail,
        castTimeMs: parseClickyCastMs(detail),
        worn: isWorn,
        mustEquip: /must equip/i.test(detail)
      }
    })
}

function collectInventorySummary(
  name: string | undefined,
  server: string | undefined,
  itemsIdx: ReadonlyMap<string, ItemDbEntry>
): {
  worn: WornSummaryItem[]
  wornStats: { upgradedCount: number; avgTier: string }
  clickies: DetectedClicky[]
  questItemsHeld: CoachSnapshot['questItemsHeld']
  inventoryAgeIso: string | null
} {
  const worn: WornSummaryItem[] = []
  const clickies: DetectedClicky[] = []
  const loaded = loadInventoryDump(name, server)
  if (!loaded) {
    return {
      worn,
      wornStats: { upgradedCount: 0, avgTier: '0.0' },
      clickies,
      questItemsHeld: [],
      inventoryAgeIso: null
    }
  }
  for (const row of loaded.dump.items) {
    if (/bank|sharedbank|hoard|depot/i.test(row.location)) continue
    const isBag = /^General\d+-Slot/i.test(row.location)
    const isWorn = !isBag && !/^General\d+$/i.test(row.location) && !/^Cursor/i.test(row.location)
    const { baseName, tier } = stripTier(row.name)
    if (isWorn) worn.push({ slot: row.location, name: row.name, tier })
    clickies.push(...collectClickiesForRow(row, baseName, isWorn, itemsIdx))
  }
  const upgradedCount = worn.filter((w) => w.tier > 0).length
  const avgTier =
    worn.length > 0 ? (worn.reduce((acc, w) => acc + w.tier, 0) / worn.length).toFixed(1) : '0.0'
  return {
    worn,
    wornStats: { upgradedCount, avgTier },
    clickies,
    questItemsHeld: findHeldQuestItems(loaded.dump),
    inventoryAgeIso: loaded.loadedAt
  }
}

function loadIniData(
  eqRoot: string,
  name: string | undefined,
  server: string | undefined,
  spellMeta: ReadonlyMap<string, SpellLookupMeta>
): { iniFile: string | null; socials: CoachSnapshot['socials']; loadouts: CoachSnapshot['loadouts'] } {
  const iniPath = findCharacterIni(eqRoot, name, server)
  if (!iniPath) return { iniFile: null, socials: [], loadouts: [] }
  try {
    const parsed = parseCharacterIniText(readFileSync(iniPath, 'utf8'), loadSpellsUsNames(eqRoot), spellMeta)
    return { iniFile: basename(iniPath), socials: parsed.socials, loadouts: parsed.loadouts }
  } catch {
    return { iniFile: basename(iniPath), socials: [], loadouts: [] }
  }
}

/** Build the complete local CoachSnapshot for the active character. */
export function buildCoachSnapshot(): CoachSnapshot {
  const active = getActiveCharacter()
  const name = active?.name
  const server = active?.server
  const eqRoot = effectiveEqRoot()
  const spellMeta = getSpellMetaIndex()
  const inv = collectInventorySummary(name, server, getItemIndex())
  const ini = loadIniData(eqRoot, name, server, spellMeta)
  const achievements = loadAchievementsSummary(name, server)
  const { habits, recentFights } = mineLogLines(active?.logPath ? readLogTail(active.logPath) : [], spellMeta)
  const recommendations = buildLocalRecommendations({
    socials: ini.socials,
    loadouts: ini.loadouts,
    clickies: inv.clickies,
    habits
  })

  return {
    characterName: name ?? null,
    server: server ?? null,
    iniFile: ini.iniFile,
    inventoryAgeIso: inv.inventoryAgeIso,
    worn: inv.worn,
    wornStats: inv.wornStats,
    clickies: inv.clickies,
    socials: ini.socials,
    loadouts: ini.loadouts,
    habits,
    recommendations,
    recentFights,
    achievements,
    questItemsHeld: inv.questItemsHeld
  }
}
