// ============================================================================
// shared/coach/types.ts — contracts for the AI Coach & Macro Playbook.
// ============================================================================
//
// Pure types + provider metadata shared between main, preload, renderer, and tests.
// Raw API keys never cross back from main to the renderer: CoachPrefs carries only
// `hasApiKey: boolean`.

import type { AlertDef } from '../alertTypes'

export type CoachProvider = 'none' | 'ollama' | 'gemini' | 'openai' | 'anthropic'

export type CoachTaskId = 'chat' | 'quests' | 'macros' | 'fight' | 'farm' | 'alert' | 'boss'

export interface CoachProviderMeta {
  id: CoachProvider
  label: string
  defaultModel: string
  defaultBaseUrl: string
  needsApiKey: boolean
  hint: string
}

export const COACH_PROVIDERS: readonly CoachProviderMeta[] = [
  {
    id: 'none',
    label: 'Off (Copy Prompt only)',
    defaultModel: '',
    defaultBaseUrl: '',
    needsApiKey: false,
    hint: 'Free zero-setup mode: copy structured prompts for ChatGPT, Claude, or Gemini web.'
  },
  {
    id: 'ollama',
    label: 'Ollama / Local Server (Free)',
    defaultModel: 'llama3.1',
    defaultBaseUrl: 'http://localhost:11434/v1',
    needsApiKey: false,
    hint: 'Runs 100% locally via Ollama or LM Studio OpenAI-compatible endpoint.'
  },
  {
    id: 'gemini',
    label: 'Google Gemini (BYO API Key)',
    defaultModel: 'gemini-3.5-flash-lite',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    needsApiKey: true,
    hint: 'Fast, low-cost cloud model using your own Gemini API key.'
  },
  {
    id: 'openai',
    label: 'OpenAI (BYO API Key)',
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: 'https://api.openai.com/v1',
    needsApiKey: true,
    hint: 'Uses your own OpenAI API key via /v1/chat/completions.'
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude (BYO API Key)',
    defaultModel: 'claude-3-5-haiku-latest',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    needsApiKey: true,
    hint: 'Uses your own Anthropic API key via /v1/messages.'
  }
]

export function coachProviderMeta(id: CoachProvider): CoachProviderMeta {
  return COACH_PROVIDERS.find((p) => p.id === id) ?? COACH_PROVIDERS[0]
}

export function isCoachProvider(v: unknown): v is CoachProvider {
  return v === 'none' || v === 'ollama' || v === 'gemini' || v === 'openai' || v === 'anthropic'
}

/** Safe prefs returned to renderer (raw key is never exposed). */
export interface CoachPrefs {
  provider: CoachProvider
  model: string
  baseUrl: string
  hasApiKey: boolean
  /** True when running on a private Buddy Build baked-in default key. */
  usingBuddyDefault?: boolean
}

/** Patch sent from renderer to main when saving AI Coach prefs. */
export interface CoachPrefsUpdate {
  provider?: CoachProvider
  model?: string
  baseUrl?: string
  /** string = set/replace key, null = clear key, undefined = leave unchanged. */
  apiKey?: string | null
}

/** One existing social button parsed read-only from `<Char>_<server>*.ini`. */
export interface ParsedSocialButton {
  page: number
  button: number
  name: string
  lines: string[]
  issues: string[]
}

/** One spell gem inside a saved `[SpellLoadouts]` set. */
export interface LoadoutGem {
  slot: number
  spellId: number
  name: string
  castTimeMs: number | null
  durationText: string | null
  spellType: string | null
}

/** One saved spell set parsed read-only from `<Char>_<server>*.ini`. */
export interface ParsedSpellLoadout {
  id: number
  name: string
  gems: LoadoutGem[]
}

/** Clicky item found in `/outputfile inventory` (worn or in bags). */
export interface DetectedClicky {
  location: string
  name: string
  baseName: string
  effect: string
  detail: string
  castTimeMs: number | null
  worn: boolean
  mustEquip: boolean
}

/** Summary of one worn gear slot for farm / boss prep advice. */
export interface WornSummaryItem {
  slot: string
  name: string
  tier: number
}

/** Local deterministic recommendation card (works 100% offline). */
export interface CoachRecommendation {
  id: string
  category: 'fix' | 'multibind' | 'buffs' | 'combat' | 'clicky' | 'pet' | 'cleanup'
  title: string
  why: string
  impact?: string
  kind: 'social' | 'multibind' | 'note'
  macroName?: string
  lines: string[]
  notes?: string
}

/** Compact summary of one recent combat fight mined from the log tail. */
export interface FightDigest {
  id: string
  label: string
  startedAt: string
  durationSec: number
  totalDamage: number
  dps: number
  deaths: number
  resists: number
  topCasts: { name: string; count: number }[]
  meleeCounts: { verb: string; count: number }[]
  buffDrops: string[]
}

/** Log habit counts mined from the recent log tail. */
export interface CoachLogHabits {
  scannedLines: number
  petLines: number
  songLines: number
  meleeCounts: { verb: string; count: number }[]
  topCasts: { name: string; count: number; castTimeMs: number | null }[]
  topPairs: { first: string; second: string; count: number }[]
  topWearOffs: { name: string; count: number }[]
  stancesUsed: string[]
  invocationsUsed: string[]
}

/** Summary of the character's `/outputfile achievements` dump for Quest Log & Ask EQL. */
export interface CoachAchievementSummary {
  completedCount: number
  totalCount: number
  unlockedClasses: string[]
  inProgressClasses: { cls: string; done: number; total: number; missing: string[] }[]
  activeProgress: { category: string; achievement: string; progress?: string }[]
}

/** A quest item (Epic, Kunark Key, or Plane of Sky) currently held in bags/bank/equipped. */
export interface HeldQuestItem {
  item: string
  quest: string
  kind: 'epic' | 'key' | 'sky'
  location: string
}

/** One turn of a multi-turn conversation with the Ask EQL assistant. */
export interface CoachChatTurn {
  role: 'user' | 'assistant'
  text: string
}

/** One structured quest or zone-route stop generated by the AI Quest Log. */
export interface GeneratedQuestEntry {
  id: string
  title: string
  category: string
  zone: string
  npc?: string
  dialog?: string
  why: string
  steps: string[]
}

/** Validated structured Quest Log returned by `quests` mode or pasted JSON. */
export type ValidatedQuestLog =
  | { ok: true; headline: string; entries: GeneratedQuestEntry[] }
  | { ok: false; error: string }

/** Active 3-class loadout resolved from the live combo engine + valid spellbook intersection. */
export interface ActiveLoadoutSummary {
  classes: string[]
  ambiguousSlots: string[][]
  level: number | null
  provenance: 'user' | 'who' | 'inferred' | 'unknown'
  validSpells: string[]
  filteredOutCount: number
  hasSpellbookDump: boolean
}

/** Full local analysis snapshot for the active character. */
export interface CoachSnapshot {
  characterName: string | null
  server: string | null
  iniFile: string | null
  inventoryAgeIso: string | null
  activeLoadout?: ActiveLoadoutSummary
  worn: WornSummaryItem[]
  wornStats: { upgradedCount: number; avgTier: string }
  clickies: DetectedClicky[]
  socials: ParsedSocialButton[]
  loadouts: ParsedSpellLoadout[]
  habits: CoachLogHabits
  recommendations: CoachRecommendation[]
  recentFights: FightDigest[]
  achievements: CoachAchievementSummary | null
  questItemsHeld: HeldQuestItem[]
}

/** Request payload for `coach:ask`. */
export interface CoachAskRequest {
  task: CoachTaskId
  question?: string
  history?: CoachChatTurn[]
  questFocus?: string
  /** Optional server-injected verified EQL quest/epic facts matching the user's question. */
  relevantQuestFacts?: string
  fightId?: string
  bossName?: string
  bossZone?: string
  bossCategory?: string
  bossNotes?: string
  loadoutId?: number
}

/** One validated macro extracted from an LLM reply. */
export interface ExtractedMacro {
  name: string
  lines: string[]
  warnings: string[]
}

/** Result of parsing/validating an LLM-authored AlertDef JSON block. */
export type ValidatedAlertDraft =
  | { ok: true; def: AlertDef; summary: string }
  | { ok: false; error: string }

/** Reply of `coach:ask`. */
export type CoachAskResult =
  | {
      ok: true
      provider: CoachProvider
      model: string
      text: string
      macros: ExtractedMacro[]
      alertDraft?: ValidatedAlertDraft
      questLog?: ValidatedQuestLog
    }
  | { ok: false; error: string }

export type CoachTestResult = { ok: true; message: string } | { ok: false; error: string }
