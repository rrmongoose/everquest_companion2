// ============================================================================
// main/missions/walkthroughs.ts — bundled EQL Epic & Key walkthrough reader.
// ============================================================================

import type { MissionStep } from '../../shared/missions/types'
import walkthroughsJson from '../data/epicWalkthroughs.json'

interface RawWalkthroughStep {
  zone: string
  npc?: string
  loc?: string
  dialog?: string
  summary: string
}

export interface WalkthroughRecord {
  id: string
  name: string
  cls?: string
  kind: 'epic' | 'key'
  source: string
  reward?: string
  startZone?: string
  giver?: string
  steps: RawWalkthroughStep[]
  excerpt: string
}

const ALL_WALKTHROUGHS: readonly WalkthroughRecord[] =
  (walkthroughsJson as { walkthroughs?: WalkthroughRecord[] }).walkthroughs ?? []

const CLASS_RE: Record<string, RegExp> = {
  BRD: /\b(bard|brd)\b/i,
  BER: /\b(berserker|zerker|ber)\b/i,
  BST: /\b(beastlord|bst)\b/i,
  CLR: /\b(cleric|clr)\b/i,
  DRU: /\b(druid|dru)\b/i,
  ENC: /\b(enchanter|ench|enc)\b/i,
  MAG: /\b(magician|mage|mag)\b/i,
  MNK: /\b(monk|mnk)\b/i,
  NEC: /\b(necromancer|necro|nec)\b/i,
  PAL: /\b(paladin|pally|pal)\b/i,
  RNG: /\b(ranger|rng)\b/i,
  ROG: /\b(rogue|rog)\b/i,
  SHD: /\b(shadowknight|shadow knight|sk|shd)\b/i,
  SHM: /\b(shaman|shammy|shm)\b/i,
  WAR: /\b(warrior|war)\b/i,
  WIZ: /\b(wizard|wiz)\b/i
}

function matchesKeyPrompt(id: string, prompt: string): boolean {
  if (id === 'key:sebilis') return /\b(sebilis key|old sebilis key|seb key)\b/i.test(prompt)
  if (id === 'key:vp') return /\b(veeshan'?s? peak key|vp key)\b/i.test(prompt)
  if (id === 'key:charasis') return /\b(howling stones key|charasis key|hs key)\b/i.test(prompt)
  return false
}

/** Find up to 3 bundled walkthroughs mentioned in a user's prompt. */
export function findMatchingWalkthroughs(prompt: string): WalkthroughRecord[] {
  const matched: WalkthroughRecord[] = []
  for (const w of ALL_WALKTHROUGHS) {
    if (w.cls && CLASS_RE[w.cls]?.test(prompt)) {
      matched.push(w)
      continue
    }
    if (matchesKeyPrompt(w.id, prompt)) matched.push(w)
  }
  return matched.slice(0, 3)
}

/** Find walkthroughs by explicit class codes (for the offline Combined Epics preset). */
export function findWalkthroughsByClasses(classes: readonly string[]): WalkthroughRecord[] {
  const wanted = new Set(classes.map((c) => c.toUpperCase()))
  return ALL_WALKTHROUGHS.filter((w) => w.cls && wanted.has(w.cls)).slice(0, 3)
}

/** Format matched EQL walkthroughs cleanly for Gemini prompt injection. */
export function formatWalkthroughsForPrompt(records: readonly WalkthroughRecord[]): string {
  if (records.length === 0) return ''
  return records
    .map((w) => {
      const head = `=== ${w.name} (Reward: ${w.reward ?? 'Epic'} | Start: ${w.startZone ?? '?'} - NPC: ${w.giver ?? '?'}) ===`
      return `${head}\n${w.excerpt.slice(0, 2200)}`
    })
    .join('\n\n')
}

function pickZone(stepZone: string, startZone: string | undefined): string {
  if (stepZone.trim().length > 0) return stepZone
  if (startZone && startZone.trim().length > 0) return startZone
  return 'Various'
}

/** Build an instant offline combined punch-list directly from bundled walkthrough steps. */
export function buildOfflineEpicSteps(records: readonly WalkthroughRecord[]): MissionStep[] {
  const steps: MissionStep[] = []
  for (const w of records) {
    const tag = w.cls ? `${w.cls} Epic` : w.name
    w.steps.slice(0, 10).forEach((s, idx) => {
      steps.push({
        id: `off-${w.id}-${idx}`,
        title: s.summary.slice(0, 96),
        questTag: tag,
        zone: pickZone(s.zone, w.startZone),
        ...(s.npc ? { npc: s.npc } : {}),
        ...(s.loc ? { loc: s.loc } : {}),
        ...(s.dialog ? { dialog: s.dialog } : {}),
        done: false
      })
    })
  }
  return steps
}
