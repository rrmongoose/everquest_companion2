// ============================================================================
// shared/missions/validate.ts — parser & validator for AI-authored Mission JSON.
// ============================================================================

import type { MissionKind, MissionStep, MissionTracker, MissionTrackerKind, MissionTravelPlan } from './types'

export interface RawAiMobTarget {
  mobName: string
  zone: string
  camp?: string
  why: string
  dropNames: string[]
}

export interface ParsedAiMissionDraft {
  title: string
  summary: string
  kind: MissionKind
  zone?: string
  travelPlan?: MissionTravelPlan
  trackers: MissionTracker[]
  steps: MissionStep[]
  mobTargets: RawAiMobTarget[]
}

export type ValidatedMissionDraft =
  | { ok: true; draft: ParsedAiMissionDraft }
  | { ok: false; error: string }

const FENCED_JSON_RE = /```(?:json)?\s*\r?\n([\s\S]*?)```/i
const VALID_KINDS = new Set<string>(['crawl', 'quest', 'hunt', 'custom'])
const VALID_TRACKER_KINDS = new Set<string>(['crawl', 'mote', 'refund', 'loot', 'kill', 'regex'])

function trimmed(v: unknown, maxLen: number, fallback = ''): string {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, maxLen) : fallback
}

function strArray(v: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(v)) return []
  return v
    .map((x) => trimmed(x, maxLen))
    .filter(Boolean)
    .slice(0, maxItems)
}

function isSafeRegex(pattern: string): boolean {
  if (!pattern || pattern.length > 200) return false
  try {
    const r = new RegExp(pattern, 'i')
    return Boolean(r.source)
  } catch {
    return false
  }
}

function resolveTrackerFields(
  kind: MissionTrackerKind,
  r: Record<string, unknown>
): Pick<MissionTracker, 'pattern' | 'targetItems' | 'targetMobs'> | null {
  if (kind === 'regex') {
    const pattern = trimmed(r.pattern, 180)
    return isSafeRegex(pattern) ? { pattern } : null
  }
  if (kind === 'loot') {
    const targetItems = strArray(r.targetItems, 12, 80).map((s) => s.toLowerCase())
    return targetItems.length ? { targetItems } : {}
  }
  if (kind === 'kill') {
    const targetMobs = strArray(r.targetMobs, 12, 80).map((s) => s.toLowerCase())
    return targetMobs.length ? { targetMobs } : {}
  }
  return {}
}

function parseTracker(raw: unknown, idx: number): MissionTracker | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const kindRaw = typeof r.kind === 'string' ? r.kind.trim().toLowerCase() : ''
  if (!VALID_TRACKER_KINDS.has(kindRaw)) return null
  const label = trimmed(r.label, 48)
  if (!label) return null

  const kind = kindRaw as MissionTrackerKind
  const fields = resolveTrackerFields(kind, r)
  if (!fields) return null

  return {
    id: `trk-${idx}-${kind}`,
    label,
    kind,
    ...fields,
    count: 0,
    showRatePerHour: r.showRatePerHour === true || kind === 'mote' || kind === 'crawl'
  }
}

function parseStepOptionals(r: Record<string, unknown>): Partial<MissionStep> {
  const out: Partial<MissionStep> = {}
  const questTag = trimmed(r.questTag, 40)
  const travel = trimmed(r.travel, 180)
  const npc = trimmed(r.npc, 80)
  const loc = trimmed(r.loc, 40)
  const dialog = trimmed(r.dialog, 200)
  const notes = trimmed(r.notes, 220)
  const requiredItems = strArray(r.requiredItems, 8, 80)
  if (questTag) out.questTag = questTag
  if (travel) out.travel = travel
  if (npc) out.npc = npc
  if (loc) out.loc = loc
  if (dialog) out.dialog = dialog
  if (notes) out.notes = notes
  if (requiredItems.length) out.requiredItems = requiredItems
  return out
}

function parseStep(raw: unknown, idx: number, fallbackZone: string): MissionStep | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const title = trimmed(r.title ?? r.text ?? r.summary ?? r.description, 110)
  if (!title) return null
  return {
    id: `step-${idx}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20)}`,
    title,
    zone: trimmed(r.zone, 56, fallbackZone),
    ...parseStepOptionals(r),
    done: false
  }
}

function parseMobTarget(raw: unknown, fallbackZone: string): RawAiMobTarget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const mobName = trimmed(r.mobName ?? r.name, 80)
  if (!mobName) return null
  const camp = trimmed(r.camp, 60)
  return {
    mobName,
    zone: trimmed(r.zone, 56, fallbackZone),
    ...(camp ? { camp } : {}),
    why: trimmed(r.why, 200, 'Notable target for your loadout.'),
    dropNames: strArray(r.dropNames, 10, 80)
  }
}

function tryParseJsonObj(candidate: string): Record<string, unknown> | null {
  const cleaned = candidate.trim().replace(/,\s*([}\]])/g, '$1')
  if (!cleaned) return null
  try {
    const parsed: unknown = JSON.parse(cleaned)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function extractJsonObject(rawText: string): Record<string, unknown> | string {
  const fenced = FENCED_JSON_RE.exec(rawText)?.[1]
  if (fenced) {
    const obj = tryParseJsonObj(fenced)
    if (obj) return obj
  }
  const a = rawText.indexOf('{')
  const b = rawText.lastIndexOf('}')
  if (a >= 0 && b > a) {
    const obj = tryParseJsonObj(rawText.slice(a, b + 1))
    if (obj) return obj
  }
  return 'Could not parse JSON in the mission block.'
}

function parseTravelPlan(raw: unknown, fallbackToZone: string): MissionTravelPlan | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  const legs = strArray(r.legs, 10, 220)
  if (legs.length === 0) return undefined
  const notes = trimmed(r.notes, 200)
  return {
    fromZone: trimmed(r.fromZone, 64, 'Current Zone'),
    toZone: trimmed(r.toZone, 64, fallbackToZone),
    portsUsed: strArray(r.portsUsed, 6, 64),
    legs,
    ...(notes ? { notes } : {})
  }
}

function parseDraftModules(obj: Record<string, unknown>, fallbackZone: string): {
  travelPlan?: MissionTravelPlan
  trackers: MissionTracker[]
  steps: MissionStep[]
  mobTargets: RawAiMobTarget[]
} {
  const rawTrackers = Array.isArray(obj.trackers) ? obj.trackers : []
  const rawSteps = Array.isArray(obj.steps) ? obj.steps : []
  const rawMobs = Array.isArray(obj.mobTargets) ? obj.mobTargets : []
  return {
    travelPlan: parseTravelPlan(obj.travelPlan, fallbackZone),
    trackers: rawTrackers.map((t, i) => parseTracker(t, i)).filter((t): t is MissionTracker => t !== null).slice(0, 6),
    steps: rawSteps.map((s, i) => parseStep(s, i, fallbackZone)).filter((s): s is MissionStep => s !== null).slice(0, 24),
    mobTargets: rawMobs.map((m) => parseMobTarget(m, fallbackZone)).filter((m): m is RawAiMobTarget => m !== null).slice(0, 14)
  }
}

/** Parse and validate an AI-generated Mission JSON block before hydration. */
export function parseMissionDraftJson(rawText: string): ValidatedMissionDraft {
  const obj = extractJsonObject(rawText)
  if (typeof obj === 'string') return { ok: false, error: obj }

  const title = trimmed(obj.title, 80)
  if (!title) return { ok: false, error: 'Mission JSON is missing a non-empty "title".' }

  const kindRaw = typeof obj.kind === 'string' ? obj.kind.trim().toLowerCase() : 'custom'
  const kind: MissionKind = VALID_KINDS.has(kindRaw) ? (kindRaw as MissionKind) : 'custom'
  const zone = trimmed(obj.zone, 56) || undefined
  const { travelPlan, trackers, steps, mobTargets } = parseDraftModules(obj, zone ?? 'Various')

  if (!travelPlan && trackers.length === 0 && steps.length === 0 && mobTargets.length === 0) {
    return { ok: false, error: 'Mission JSON must include at least one tracker, step, or mob target.' }
  }

  return {
    ok: true,
    draft: {
      title,
      summary: trimmed(obj.summary, 220, 'Live EverQuest Legends mission'),
      kind,
      zone,
      ...(travelPlan ? { travelPlan } : {}),
      trackers,
      steps,
      mobTargets
    }
  }
}
