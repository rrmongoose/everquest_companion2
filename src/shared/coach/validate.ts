// ============================================================================
// shared/coach/validate.ts — deterministic EQ macro auditor & AI output validators.
// ============================================================================

import type { AlertDef, AlertTrigger, AlertTriggerPrimitive, LogEventKind } from '../alertTypes'
import { EQ_SOCIAL_MAX_LINES } from '../outputs/syncMacro'
import type {
  ExtractedMacro,
  GeneratedQuestEntry,
  ValidatedAlertDraft,
  ValidatedQuestLog
} from './types'

const VALID_EVENT_KINDS = new Set<string>([
  'zone', 'loot', 'offer', 'trade', 'level', 'aaGain', 'aaSpend', 'aaPotion',
  'death', 'damage', 'heal', 'healUnstated', 'mitigation', 'miss', 'resist',
  'charm', 'uncharm', 'cc', 'petClaim', 'petSay', 'castBegin', 'castFizzle',
  'castInterrupted', 'buffFade', 'playerDeath', 'spellEmote', 'buffApply',
  'buffWearOff', 'aaActivate', 'illusionFade', 'buffExpired', 'epoch',
  'stanceChange', 'invocationChange', 'spellMemorize', 'spellForget',
  'spellSet', 'consider', 'poisonProc', 'poisonCoat', 'poisonDry'
])

const PAUSE_PREFIX_RE = /^\/pause\s+(\d+)\s*,/i
const CAST_OR_USE_RE = /(?:^|,\s*)\/(?:cast|useitem)\b/i
const FD_RE = /\bfeign\s+death\b/i
const STAND_RE = /(?:^|,\s*)\/stand\b/i
const ATTACK_OFF_RE = /(?:^|,\s*)\/attack\s+off\b/i
const FENCED_JSON_RE = /```(?:json)?\s*\r?\n([\s\S]*?)```/i

function checkSocialLine(
  line: string,
  next: string | undefined,
  idx: number,
  sawAttackOff: boolean
): string[] {
  const found: string[] = []
  const hasPause = PAUSE_PREFIX_RE.test(line)
  if (FD_RE.test(line) && !sawAttackOff) {
    found.push('Feign Death has no "/attack off" before it - auto-attack can break Feign Death.')
  }
  if (FD_RE.test(line) && next && STAND_RE.test(next) && !hasPause) {
    found.push('"/stand" immediately follows Feign Death with no /pause, so both fire on the same tick.')
  }
  if (CAST_OR_USE_RE.test(line) && next && CAST_OR_USE_RE.test(next) && !hasPause) {
    found.push(`Line ${idx + 1} casts or uses an item with no /pause before Line ${idx + 2}.`)
  }
  return found
}

/** Audit an existing EverQuest social button for common real-world syntax bugs. */
export function auditSocialLines(lines: readonly string[]): string[] {
  const issues: string[] = []
  const cleaned = lines.map((l) => l.trim()).filter(Boolean)
  if (cleaned.length > EQ_SOCIAL_MAX_LINES) {
    issues.push(`Has ${cleaned.length} lines - EverQuest socials only run the first 5 lines.`)
  }
  let sawAttackOff = false
  for (let i = 0; i < cleaned.length; i++) {
    if (ATTACK_OFF_RE.test(cleaned[i])) sawAttackOff = true
    issues.push(...checkSocialLine(cleaned[i], cleaned[i + 1], i, sawAttackOff))
  }
  return issues
}

/** Extract fenced `eqmacro` / `macro` blocks from an LLM reply and check EQ syntax. */
export function extractMacrosFromText(text: string): ExtractedMacro[] {
  const out: ExtractedMacro[] = []
  const re = /```(?:eqmacro|macro|eq)\s*([^\r\n]*)\r?\n([\s\S]*?)```/gi
  let match: RegExpExecArray | null
  let idx = 1
  while ((match = re.exec(text)) !== null) {
    const rawHeader = (match[1] ?? '').trim()
    const bodyLines = (match[2] ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'))
    if (bodyLines.length === 0) continue

    out.push({
      name: rawHeader ? rawHeader.slice(0, 16) : `AI Macro ${idx}`,
      lines: bodyLines.slice(0, EQ_SOCIAL_MAX_LINES),
      warnings: auditSocialLines(bodyLines)
    })
    idx++
  }
  return out
}

function isSafeRegex(pattern: string): boolean {
  if (!pattern || pattern.length > 240) return false
  try {
    const compiled = new RegExp(pattern, 'i')
    return Boolean(compiled.source)
  } catch {
    return false
  }
}

function isValidWhereValue(val: string): boolean {
  if (!val) return false
  if (val.startsWith('/') && val.endsWith('/') && val.length > 2) {
    return isSafeRegex(val.slice(1, -1))
  }
  return true
}

function validateWhere(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim()
    const val = typeof v === 'string' ? v.trim() : ''
    if (key && isValidWhereValue(val)) out[key] = val
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function validateEventPrimitive(r: Record<string, unknown>): AlertTriggerPrimitive | null {
  if (typeof r.kind !== 'string' || !VALID_EVENT_KINDS.has(r.kind)) return null
  const where = validateWhere(r.where)
  return where
    ? { type: 'event', kind: r.kind as LogEventKind, where }
    : { type: 'event', kind: r.kind as LogEventKind }
}

function validatePrimitive(raw: unknown): AlertTriggerPrimitive | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (r.type === 'event') return validateEventPrimitive(r)
  if (r.type === 'raw' && typeof r.regex === 'string' && isSafeRegex(r.regex.trim())) {
    return { type: 'raw', regex: r.regex.trim() }
  }
  if (r.type === 'app' && (r.signal === 'bossDefeat' || r.signal === 'questComplete')) {
    return { type: 'app', signal: r.signal }
  }
  return null
}

function validateTrigger(raw: unknown): AlertTrigger | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if ((r.type === 'any' || r.type === 'all') && Array.isArray(r.conditions)) {
    const conds = r.conditions
      .map(validatePrimitive)
      .filter((c): c is AlertTriggerPrimitive => c !== null)
    return conds.length > 0 ? { type: r.type, conditions: conds } : null
  }
  return validatePrimitive(raw)
}

function extractJsonPayload(rawText: string): string | null {
  const fenced = FENCED_JSON_RE.exec(rawText)
  if (fenced?.[1]) return fenced[1].trim()
  const first = rawText.indexOf('{')
  const last = rawText.lastIndexOf('}')
  return first >= 0 && last > first ? rawText.slice(first, last + 1) : null
}

function summarizeTrigger(trigger: AlertTrigger): string {
  if (trigger.type === 'raw') return `Raw log regex /${trigger.regex}/i`
  if (trigger.type === 'app') return `App signal: ${trigger.signal}`
  if (trigger.type === 'event') {
    const where = trigger.where
      ? ' (' + Object.entries(trigger.where).map(([k, v]) => `${k}=${v}`).join(', ') + ')'
      : ''
    return `Event: ${trigger.kind}${where}`
  }
  return `${trigger.type.toUpperCase()} of ${trigger.conditions.length} conditions`
}

function parseJsonObject(rawText: string): Record<string, unknown> | string {
  const jsonStr = extractJsonPayload(rawText)
  if (!jsonStr) return 'No JSON alert block found in the response.'
  try {
    const parsed: unknown = JSON.parse(jsonStr)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return 'Alert JSON must be an object.'
    }
    return parsed as Record<string, unknown>
  } catch {
    return 'Could not parse JSON in the alert block.'
  }
}

function resolveCooldownMs(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 3_000
  return Math.max(0, Math.min(300_000, Math.trunc(raw)))
}

function buildValidatedDef(
  obj: Record<string, unknown>,
  name: string,
  trigger: AlertTrigger,
  sound: { packId: string; soundId: string }
): AlertDef {
  const cooldownMs = resolveCooldownMs(obj.cooldownMs)
  const phrase =
    typeof obj.speechPhrase === 'string' && obj.speechPhrase.trim()
      ? obj.speechPhrase.trim().slice(0, 80)
      : undefined
  const useSpeech = obj.audio === 'speech' || Boolean(phrase)
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28)

  return {
    id: `ai-${slug || 'alert'}-${Date.now().toString(36)}`,
    name,
    enabled: true,
    trigger,
    sound,
    volume: 1,
    cooldownMs,
    cooldownScope: obj.cooldownScope === 'target' ? 'target' : 'alert',
    audio: useSpeech ? 'speech' : 'sound',
    ...(useSpeech ? { speech: phrase ? { mode: 'custom', phrase } : { mode: 'alertName' } } : {}),
    ...(obj.alwaysPlay === true ? { alwaysPlay: true } : {}),
    note: typeof obj.note === 'string' ? obj.note.trim().slice(0, 140) : 'Created with AI Alert Builder'
  }
}

/** Parse and strictly validate an AI-authored Alert JSON payload into an `AlertDef`. */
export function parseAndValidateAlertJson(
  rawText: string,
  defaultPackId = 'alan-rickman',
  defaultSoundId = 'alert'
): ValidatedAlertDraft {
  const obj = parseJsonObject(rawText)
  if (typeof obj === 'string') return { ok: false, error: obj }

  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 64) : ''
  if (!name) return { ok: false, error: 'Alert JSON is missing a non-empty "name".' }

  const trigger = validateTrigger(obj.trigger)
  if (!trigger) {
    return { ok: false, error: 'Alert trigger is missing or uses an unsupported event kind / invalid regex.' }
  }

  const def = buildValidatedDef(obj, name, trigger, { packId: defaultPackId, soundId: defaultSoundId })
  const modeLabel = def.audio === 'speech' ? 'Voice' : 'Sound'
  return {
    ok: true,
    def,
    summary: `${def.name} -> ${summarizeTrigger(def.trigger)} (${modeLabel}, ${Math.round((def.cooldownMs ?? 3000) / 1000)}s cooldown)`
  }
}

function trimmedStr(raw: unknown, maxLen: number, fallback = ''): string {
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, maxLen) : fallback
}

function normalizeQuestEntry(raw: unknown, idx: number): GeneratedQuestEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const title = trimmedStr(r.title, 80)
  if (!title) return null
  const rawSteps = Array.isArray(r.steps) ? r.steps : []
  const steps = rawSteps
    .map((s) => trimmedStr(s, 180))
    .filter(Boolean)
    .slice(0, 8)
  if (steps.length === 0) return null

  const npc = trimmedStr(r.npc, 80)
  const dialog = trimmedStr(r.dialog, 180)
  return {
    id: `ql-${idx}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
    title,
    category: trimmedStr(r.category, 32, 'Quest'),
    zone: trimmedStr(r.zone, 48, 'Various'),
    ...(npc ? { npc } : {}),
    ...(dialog ? { dialog } : {}),
    why: trimmedStr(r.why, 200),
    steps
  }
}

/** Parse and validate an AI-authored custom Quest Log JSON block. */
export function parseAndValidateQuestLogJson(rawText: string): ValidatedQuestLog {
  const obj = parseJsonObject(rawText)
  if (typeof obj === 'string') return { ok: false, error: obj }
  const rawList = Array.isArray(obj.quests) ? obj.quests : Array.isArray(obj.entries) ? obj.entries : null
  if (!rawList) return { ok: false, error: 'Quest Log JSON is missing a "quests" array.' }

  const entries = rawList
    .map((item, idx) => normalizeQuestEntry(item, idx))
    .filter((e): e is GeneratedQuestEntry => e !== null)
    .slice(0, 10)

  if (entries.length === 0) {
    return { ok: false, error: 'No valid quest entries (title + steps) were found in the JSON.' }
  }
  const headline =
    typeof obj.headline === 'string' && obj.headline.trim()
      ? obj.headline.trim().slice(0, 120)
      : 'Personalized EverQuest Legends Quest Log'
  return { ok: true, headline, entries }
}
