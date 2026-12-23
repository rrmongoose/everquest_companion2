// ============================================================================
// shared/outputs/syncMacro.ts — EverQuest in-game Sync Macro generator.
// ============================================================================
//
// Generates ready-to-use EverQuest Social Hotkey macros (max 5 lines per button)
// that run every command EQ Legends Companion consumes:
//   1. /log on                   — ensures game logging is active
//   2. /outputfile inventory     — equipment, bags, bank, hoard, depot, keyring
//   3. /outputfile achievements  — Sky quest completions & achievements
//   4. /who <Character>          — level & multiclass loadout line in log
//   5. /pet who leader           — binds active summoned/charmed pet to DPS meter
//
// An optional second 5-line macro covers the remaining `/outputfile` kinds EQ
// supports (spellbook, alternateadv, factions, guild, raid) for players who want
// a complete raw dump of everything the client can export.
//
// Pure TypeScript, zero fs/Electron imports — the app never writes to EverQuest
// `.ini` files; it only generates copyable macro lines and `[Socials]` snippets.

import { OUTPUT_KINDS, outputKind } from './kinds'

/** EverQuest Social Hotkeys support at most 5 command lines per button. */
export const EQ_SOCIAL_MAX_LINES = 5
export const EQ_SOCIAL_MIN_PAGE = 1
export const EQ_SOCIAL_MAX_PAGE = 10
export const EQ_SOCIAL_MIN_BUTTON = 1
export const EQ_SOCIAL_MAX_BUTTON = 12

export interface MacroLine {
  /** Exact line to paste into an EQ Social button (including `/pause` where needed). */
  command: string
  /** Short plain-English explanation of what this line feeds in the companion. */
  purpose: string
}

export interface EqSocialMacro {
  /** Short social button label (fits on an EQ hotkey button). */
  name: string
  /** Up to 5 command lines in execution order. */
  lines: readonly MacroLine[]
}

export interface SyncMacroCharacter {
  name?: string
  server?: string
}

/**
 * Normalize a character name for `/who <name>`. Returns empty string if absent
 * or containing whitespace/control characters that would break an EQ slash command.
 */
function sanitizeWhoName(name: string | undefined): string {
  if (!name) return ''
  const trimmed = name.trim()
  if (!trimmed || /\s/.test(trimmed)) return ''
  return trimmed
}

/**
 * Primary 5-line EverQuest Social macro covering every command the companion app
 * actively consumes today.
 *
 * Note on EverQuest `/pause`: in EQ social macros, `/pause N, <cmd>` executes
 * `<cmd>` FIRST and then pauses N/10 seconds before the next line. Lines 1–4 carry
 * short pauses so back-to-back `/outputfile` writes never drop; Line 5 needs none.
 */
export function buildSyncMacro(character?: SyncMacroCharacter): EqSocialMacro {
  const invCmd = outputKind('inventory').command
  const achCmd = outputKind('achievements').command
  const whoName = sanitizeWhoName(character?.name)
  const whoCmd = whoName ? `/who ${whoName}` : '/who'

  return {
    name: 'EQL Sync',
    lines: [
      {
        command: '/pause 5, /log on',
        purpose: 'Ensures EverQuest logging is turned on'
      },
      {
        command: `/pause 10, ${invCmd}`,
        purpose: 'Exports equipped gear, bags, keyring, plus open Bank / Hoard / Depot'
      },
      {
        command: `/pause 10, ${achCmd}`,
        purpose: 'Exports achievements & Plane of Sky quest completions'
      },
      {
        command: `/pause 5, ${whoCmd}`,
        purpose: 'Logs your exact level and multiclass loadout'
      },
      {
        command: '/pet who leader',
        purpose: 'Binds your active pet to your DPS meter'
      }
    ]
  }
}

/**
 * Secondary 5-line EverQuest Social macro for the remaining `/outputfile` kinds
 * defined in the registry (`spellbook`, `alternateadv`, `factions`, `guild`, `raid`).
 * Not parsed by the companion yet, but handy for players who want full raw exports.
 */
export function buildExtraOutputsMacro(): EqSocialMacro {
  const extraKinds = OUTPUT_KINDS.filter((k) => k.status === 'awaiting-sample').slice(
    0,
    EQ_SOCIAL_MAX_LINES
  )
  const lines: MacroLine[] = extraKinds.map((def, idx) => {
    const isLast = idx === extraKinds.length - 1
    return {
      command: isLast ? def.command : `/pause 10, ${def.command}`,
      purpose: def.why
    }
  })
  return {
    name: 'EQL Extra',
    lines
  }
}

/** Join a macro's lines as plain newline-separated text for clipboard copy. */
export function formatMacroLines(macro: EqSocialMacro): string {
  return macro.lines.map((l) => l.command).join('\n')
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

/**
 * Format an EverQuest `[Socials]` INI block ready to paste into `<Character>_<server>.ini`.
 * Defaults to Page 10, Button 12 (bottom-right of the last social page) to avoid colliding
 * with a player's everyday Page 1 hotkeys.
 */
export function formatSocialIniBlock(
  macro: EqSocialMacro,
  page = EQ_SOCIAL_MAX_PAGE,
  button = EQ_SOCIAL_MAX_BUTTON
): string {
  const p = clampInt(page, EQ_SOCIAL_MIN_PAGE, EQ_SOCIAL_MAX_PAGE)
  const b = clampInt(button, EQ_SOCIAL_MIN_BUTTON, EQ_SOCIAL_MAX_BUTTON)
  const prefix = `Page${p}Button${b}`
  const rows = [`${prefix}Name=${macro.name}`, `${prefix}Color=0`]
  macro.lines.slice(0, EQ_SOCIAL_MAX_LINES).forEach((line, idx) => {
    rows.push(`${prefix}Line${idx + 1}=${line.command}`)
  })
  return rows.join('\n')
}

/** Character INI filename in the EverQuest install folder (where `[Socials]` lives). */
export function characterIniFileName(character?: SyncMacroCharacter): string {
  const name = sanitizeWhoName(character?.name)
  const server = sanitizeWhoName(character?.server)
  if (name && server) return `${name}_${server}.ini`
  return '<Character>_<server>.ini'
}
