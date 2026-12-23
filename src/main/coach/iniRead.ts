// ============================================================================
// main/coach/iniRead.ts — strictly READ-ONLY parser for EQ character INIs.
// ============================================================================
//
// Reads `<EQRoot>\<Char>_<server>*.ini` (`[Socials]` and `[SpellLoadouts]`) and
// `<EQRoot>\spells_us.txt` (spell ID -> spell name) so the Macro Playbook can
// audit existing socials and generate exact gem-numbered `/cast <N>` macros.
// Never writes to any game file.

import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import { auditSocialLines } from '../../shared/coach/validate'
import type { LoadoutGem, ParsedSocialButton, ParsedSpellLoadout } from '../../shared/coach/types'

export interface SpellLookupMeta {
  castTimeMs: number | null
  durationText: string | null
  spellType: string | null
}

let cachedSpellsUsPath = ''
let cachedSpellsUsMtime = 0
let cachedSpellsUsMap = new Map<number, string>()

/** Read `<eqRoot>/spells_us.txt` into an ID -> spell name map (cached by mtime). */
export function loadSpellsUsNames(eqRoot: string): Map<number, string> {
  const filePath = join(eqRoot, 'spells_us.txt')
  if (!existsSync(filePath)) return new Map()
  try {
    const mtime = statSync(filePath).mtimeMs
    if (filePath === cachedSpellsUsPath && mtime === cachedSpellsUsMtime) {
      return cachedSpellsUsMap
    }
    const map = new Map<number, string>()
    const text = readFileSync(filePath, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const idx1 = line.indexOf('^')
      if (idx1 <= 0) continue
      const idx2 = line.indexOf('^', idx1 + 1)
      if (idx2 <= idx1 + 1) continue
      const id = Number(line.slice(0, idx1))
      const name = line.slice(idx1 + 1, idx2).trim()
      if (Number.isInteger(id) && name) map.set(id, name)
    }
    cachedSpellsUsPath = filePath
    cachedSpellsUsMtime = mtime
    cachedSpellsUsMap = map
    return map
  } catch {
    return new Map()
  }
}

/** Find the newest `<Char>_<server>*.ini` (excluding `UI_*` and `*_Backup_*`). */
export function findCharacterIni(eqRoot: string, name?: string, server?: string): string | null {
  if (!eqRoot || !name || !existsSync(eqRoot)) return null
  const prefix = server ? `${name}_${server}`.toLowerCase() : `${name}_`.toLowerCase()
  try {
    const candidates = readdirSync(eqRoot)
      .filter((f) => {
        const low = f.toLowerCase()
        return (
          low.endsWith('.ini') &&
          low.startsWith(prefix) &&
          !low.startsWith('ui_') &&
          !low.includes('_backup_')
        )
      })
      .map((f) => ({ file: f, full: join(eqRoot, f), mtime: statSync(join(eqRoot, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)
    return candidates[0]?.full ?? null
  } catch {
    return null
  }
}

export interface ParsedCharacterIni {
  socials: ParsedSocialButton[]
  loadouts: ParsedSpellLoadout[]
}

const SECTION_RE = /^\[(.+)\]$/
const SOCIAL_RE = /^Page(\d+)Button(\d+)(Name|Line(\d+))=(.*)$/
const LOADOUT_RE = /^SpellLoadout(\d+)\.(name|slot(\d+))=(.*)$/

interface SocialAcc {
  page: number
  button: number
  name: string
  lines: Map<number, string>
}

interface LoadoutAcc {
  name: string
  slots: Map<number, number>
}

function recordSocialLine(line: string, socialMap: Map<string, SocialAcc>): void {
  const m = SOCIAL_RE.exec(line)
  if (!m) return
  const page = Number(m[1])
  const button = Number(m[2])
  const key = `${page}:${button}`
  let entry = socialMap.get(key)
  if (!entry) {
    entry = { page, button, name: '', lines: new Map() }
    socialMap.set(key, entry)
  }
  if (m[3] === 'Name') {
    entry.name = m[5].trim()
    return
  }
  const val = m[5].trim()
  if (m[4] && val) entry.lines.set(Number(m[4]), val)
}

function recordLoadoutLine(line: string, loadoutMap: Map<number, LoadoutAcc>): void {
  const m = LOADOUT_RE.exec(line)
  if (!m) return
  const id = Number(m[1])
  let entry = loadoutMap.get(id)
  if (!entry) {
    entry = { name: `Loadout ${id}`, slots: new Map() }
    loadoutMap.set(id, entry)
  }
  if (m[2] === 'name') {
    if (m[4].trim()) entry.name = m[4].trim()
    return
  }
  const spellId = Number(m[4].trim())
  if (m[3] && Number.isInteger(spellId) && spellId > 0) {
    entry.slots.set(Number(m[3]), spellId)
  }
}

/** Pure parser for `[Socials]` and `[SpellLoadouts]` from character INI text. */
export function parseCharacterIniText(
  iniText: string,
  spellNamesById: ReadonlyMap<number, string>,
  spellMetaByName: ReadonlyMap<string, SpellLookupMeta>
): ParsedCharacterIni {
  const socialMap = new Map<string, SocialAcc>()
  const loadoutMap = new Map<number, LoadoutAcc>()

  let section = ''
  for (const rawLine of iniText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const secMatch = SECTION_RE.exec(line)
    if (secMatch) {
      section = secMatch[1]
      continue
    }
    if (section === 'Socials') recordSocialLine(line, socialMap)
    else if (section === 'SpellLoadouts') recordLoadoutLine(line, loadoutMap)
  }

  const socials: ParsedSocialButton[] = [...socialMap.values()]
    .map((entry) => {
      const lines = [...entry.lines.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
      return {
        page: entry.page,
        button: entry.button,
        name: entry.name || `P${entry.page}B${entry.button}`,
        lines,
        issues: auditSocialLines(lines)
      }
    })
    .filter((b) => b.lines.length > 0)
    .sort((a, b) => a.page - b.page || a.button - b.button)

  const loadouts: ParsedSpellLoadout[] = [...loadoutMap.entries()]
    .filter(([, entry]) => entry.slots.size > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([id, entry]) => {
      const gems: LoadoutGem[] = [...entry.slots.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([slot, spellId]) => {
          const name = spellNamesById.get(spellId) ?? `Spell #${spellId}`
          const meta =
            spellMetaByName.get(name.toLowerCase()) ??
            spellMetaByName.get(name.replace(/`/g, "'").toLowerCase())
          return {
            slot,
            spellId,
            name,
            castTimeMs: meta?.castTimeMs ?? null,
            durationText: meta?.durationText ?? null,
            spellType: meta?.spellType ?? null
          }
        })
      return { id, name: entry.name, gems }
    })

  return { socials, loadouts }
}
