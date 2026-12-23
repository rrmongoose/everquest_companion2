// ============================================================================
// main/missions/builder.ts — creates live Missions (offline presets & AI-built).
// ============================================================================

import { extractRelevantQuestFacts } from '../../shared/coach/questFacts'
import type {
  Mission,
  MissionBuildRequest,
  MissionBuildResult,
  MissionImportRequest,
  MissionPresetRequest,
  MissionStep,
  MissionTracker
} from '../../shared/missions/types'
import { parseMissionDraftJson } from '../../shared/missions/validate'
import { buildCoachSnapshot } from '../coach/analyze'
import { invokeCoachLlm } from '../coach/llm'
import { loadInventoryDump } from '../outputs'
import { getActiveCharacter } from '../session'
import {
  buildOfflineEpicSteps,
  findMatchingWalkthroughs,
  findWalkthroughsByClasses,
  formatWalkthroughsForPrompt
} from './walkthroughs'
import {
  buildZoneMobCards,
  detectMentionedZone,
  formatZoneContextForPrompt,
  hydrateAiMobTargets
} from './zoneHunt'

const MISSION_SYSTEM_PROMPT = [
  'You are the EverQuest Legends (Rulers of Kunark era, 3-class multiclass) Mission & Quest Builder.',
  'Convert the player goal into ONE structured JSON Mission inside a ```json fenced block.',
  'Use ONLY the verified EQ Legends walkthroughs, mob names, and drop names provided below - never invent mobs or Live EQ Gates of Discord quests.',
  'Required JSON shape:',
  '{',
  '  "title": "Short mission title (max 60 chars)",',
  '  "summary": "1-sentence goal summary",',
  '  "kind": "crawl" | "quest" | "hunt" | "custom",',
  '  "zone": "Primary zone name if zone-focused (optional)",',
  '  "trackers": [',
  '    { "label": "Crawls Completed", "kind": "crawl", "showRatePerHour": true },',
  '    { "label": "Motes Earned", "kind": "mote", "showRatePerHour": true },',
  '    { "label": "Instance Refunds", "kind": "refund" },',
  '    { "label": "Target Drops", "kind": "loot", "targetItems": ["item name"] },',
  '    { "label": "Target Kills", "kind": "kill", "targetMobs": ["mob name"] }',
  '  ],',
  '  "steps": [',
  '    {',
  '      "title": "Short actionable step title",',
  '      "questTag": "e.g. WAR Epic or MNK Epic",',
  '      "zone": "Exact zone name",',
  '      "travel": "How to get there (ports, boats, zone connections)",',
  '      "npc": "NPC or mob name",',
  '      "loc": "Optional (y, x) /loc",',
  '      "dialog": "Optional exact /say phrase or turn-in instruction",',
  '      "requiredItems": ["Exact item name to loot/hold"],',
  '      "notes": "Optional quick tip"',
  '    }',
  '  ],',
  '  "mobTargets": [',
  '    {',
  '      "mobName": "Exact mob name from the verified zone list",',
  '      "zone": "Exact zone name",',
  '      "camp": "Camp/wing in zone (e.g. Disco, Crypt, Juggs)",',
  '      "why": "Why this mob is a great upgrade or clicky for this player loadout",',
  '      "dropNames": ["Exact item names from verified drops"]',
  '    }',
  '  ]',
  '}',
  'Include only the modules that fit the goal: crawl/farm goals get crawl+mote+refund trackers and notable zone mobTargets; epic/quest goals get turn-by-turn steps grouped geographically by zone + loot trackers; zone hunt goals get mobTargets + loot+mote trackers.'
].join('\n')

function buildWornAndHeld(): { wornBySlot: Map<string, string>; heldSet: Set<string> } {
  const active = getActiveCharacter()
  const wornBySlot = new Map<string, string>()
  const heldSet = new Set<string>()
  const loaded = loadInventoryDump(active?.name, active?.server)
  if (!loaded) return { wornBySlot, heldSet }

  for (const row of loaded.dump.items) {
    const base = row.name.replace(/\s+\+\d+$/, '').trim().toLowerCase()
    heldSet.add(base)
    const isStorage = /bank|sharedbank|hoard|depot|^General\d+|^Cursor/i.test(row.location)
    if (!isStorage) wornBySlot.set(row.location.toLowerCase(), row.name)
  }
  return { wornBySlot, heldSet }
}

function autoCheckHeldSteps(steps: MissionStep[], heldSet: ReadonlySet<string>): MissionStep[] {
  return steps.map((s) => {
    if (s.done || !s.requiredItems?.length) return s
    const allHeld = s.requiredItems.every((item) => heldSet.has(item.toLowerCase()))
    return allHeld ? { ...s, done: true, autoCompleted: true } : s
  })
}

function defaultCrawlTrackers(): MissionTracker[] {
  return [
    { id: 'trk-crawl', label: 'Crawls Completed', kind: 'crawl', count: 0, showRatePerHour: true },
    { id: 'trk-mote', label: 'Motes Earned', kind: 'mote', count: 0, showRatePerHour: true },
    { id: 'trk-refund', label: 'Instance Refunds', kind: 'refund', count: 0 }
  ]
}

function nonEmpty(value: string | undefined, fallback: string): string {
  const t = value?.trim()
  return t && t.length > 0 ? t : fallback
}

/** Instant offline preset missions (work with zero AI setup). */
export function buildPresetMission(req: MissionPresetRequest): MissionBuildResult {
  const { wornBySlot, heldSet } = buildWornAndHeld()
  const now = Date.now()

  if (req.preset === 'crawl') {
    const zone = nonEmpty(req.zone, 'Mines of Nurga')
    const mobCards = buildZoneMobCards(zone, wornBySlot, heldSet, 8)
    const mission: Mission = {
      id: `m-${now.toString(36)}`,
      title: `${zone} Dungeon Crawls`,
      summary: `Live crawl & mote farming tracker for ${zone}, plus notable named drops.`,
      kind: 'crawl',
      status: 'active',
      zone,
      startedAt: now,
      elapsedMs: 0,
      trackers: defaultCrawlTrackers(),
      steps: [],
      mobCards,
      lootedItems: [],
      promptUsed: `Preset: ${zone} Dungeon Crawls`
    }
    return { ok: true, mission, source: 'local' }
  }

  if (req.preset === 'hunt') {
    const zone = nonEmpty(req.zone, 'Old Sebilis')
    const mobCards = buildZoneMobCards(zone, wornBySlot, heldSet, 12)
    const targetItems = mobCards.flatMap((c) => c.drops.map((d) => d.name.toLowerCase())).slice(0, 12)
    const mission: Mission = {
      id: `m-${now.toString(36)}`,
      title: `${zone} Upgrade & Clicky Hunt`,
      summary: `Verified named mobs, equippable upgrades, and clickies in ${zone}.`,
      kind: 'hunt',
      status: 'active',
      zone,
      startedAt: now,
      elapsedMs: 0,
      trackers: [
        { id: 'trk-drops', label: 'Target Drops', kind: 'loot', targetItems, count: 0 },
        { id: 'trk-mote', label: 'Motes Earned', kind: 'mote', count: 0, showRatePerHour: true }
      ],
      steps: [],
      mobCards,
      lootedItems: [],
      promptUsed: `Preset: ${zone} Upgrade Hunt`
    }
    return { ok: true, mission, source: 'local' }
  }

  const classes = req.classes?.length ? req.classes : ['WAR', 'MNK']
  const records = findWalkthroughsByClasses(classes)
  const steps = autoCheckHeldSteps(buildOfflineEpicSteps(records), heldSet)
  const mission: Mission = {
    id: `m-${now.toString(36)}`,
    title: `${classes.join(' + ')} Epic Punch-List`,
    summary: `Turn-by-turn walkthrough steps pulled directly from eqlwiki.com for ${classes.join(' & ')}.`,
    kind: 'quest',
    status: 'active',
    startedAt: now,
    elapsedMs: 0,
    trackers: [{ id: 'trk-mote', label: 'Motes Earned', kind: 'mote', count: 0, showRatePerHour: true }],
    steps,
    mobCards: [],
    lootedItems: [],
    promptUsed: `Preset: ${classes.join(' + ')} Epics`
  }
  return { ok: true, mission, source: 'local' }
}

function assembleMissionPrompt(promptText: string, wornBySlot: ReadonlyMap<string, string>, heldSet: ReadonlySet<string>): {
  userPrompt: string
  zone: string | null
  copyPrompt: string
} {
  const snap = buildCoachSnapshot()
  const zone = detectMentionedZone(promptText)
  const zoneCards = zone ? buildZoneMobCards(zone, wornBySlot, heldSet, 14) : []
  const zoneBlock = zone ? formatZoneContextForPrompt(zone, zoneCards) : ''
  const walkthroughs = findMatchingWalkthroughs(promptText)
  const walkthroughBlock = formatWalkthroughsForPrompt(walkthroughs)
  const itemFacts = extractRelevantQuestFacts(promptText, snap.questItemsHeld)

  const header = [
    `Character: ${snap.characterName ?? 'Unknown'}@${snap.server ?? 'unknown'}`,
    snap.worn.length > 0
      ? 'Worn gear: ' + snap.worn.slice(0, 18).map((w) => `${w.slot}:${w.name}`).join(', ')
      : '',
    snap.clickies.length > 0
      ? 'Clickies owned: ' + snap.clickies.slice(0, 10).map((c) => `${c.name}(${c.effect})`).join(', ')
      : '',
    snap.questItemsHeld.length > 0
      ? 'Held quest items: ' + snap.questItemsHeld.slice(0, 12).map((q) => `${q.item}(${q.quest})`).join(', ')
      : ''
  ]
    .filter(Boolean)
    .join('\n')

  const userPrompt = [
    header,
    zoneBlock,
    itemFacts ? `Verified EQL epic/key items & droppers:\n${itemFacts}` : '',
    walkthroughBlock ? `Verified EQL walkthrough text:\n${walkthroughBlock}` : '',
    `Player Mission Request: ${promptText}`
  ]
    .filter(Boolean)
    .join('\n\n')

  return { userPrompt, zone, copyPrompt: `${MISSION_SYSTEM_PROMPT}\n\n---\n${userPrompt}` }
}

interface HydrateDraftOpts {
  rawJson: string
  promptUsed: string
  zoneFallback: string | null
  wornBySlot: ReadonlyMap<string, string>
  heldSet: ReadonlySet<string>
}

function hydrateDraftToMission(
  opts: HydrateDraftOpts
): { ok: true; mission: Mission } | { ok: false; error: string } {
  const { rawJson, promptUsed, zoneFallback, wornBySlot, heldSet } = opts
  const parsed = parseMissionDraftJson(rawJson)
  if (!parsed.ok) return parsed
  const d = parsed.draft
  const zone = d.zone ?? zoneFallback ?? undefined
  let mobCards = hydrateAiMobTargets(d.mobTargets, wornBySlot, heldSet)
  if (mobCards.length === 0 && zone && (d.kind === 'crawl' || d.kind === 'hunt')) {
    mobCards = buildZoneMobCards(zone, wornBySlot, heldSet, 8)
  }
  const fallbackMoteTracker: MissionTracker[] = [
    { id: 'trk-mote', label: 'Motes Earned', kind: 'mote', count: 0, showRatePerHour: true }
  ]
  const trackers: MissionTracker[] =
    d.trackers.length > 0
      ? d.trackers
      : d.kind === 'crawl'
        ? defaultCrawlTrackers()
        : fallbackMoteTracker

  const now = Date.now()
  return {
    ok: true,
    mission: {
      id: `m-${now.toString(36)}`,
      title: d.title,
      summary: d.summary,
      kind: d.kind,
      status: 'active',
      ...(zone ? { zone } : {}),
      startedAt: now,
      elapsedMs: 0,
      trackers,
      steps: autoCheckHeldSteps(d.steps, heldSet),
      mobCards,
      lootedItems: [],
      promptUsed
    }
  }
}

/** Build a live Mission from a natural-English prompt via AI (always returning copyPrompt too). */
export async function buildAiMission(req: MissionBuildRequest): Promise<MissionBuildResult> {
  const promptText = req.prompt.trim()
  if (!promptText) return { ok: false, error: 'Enter a mission goal first.' }

  const { wornBySlot, heldSet } = buildWornAndHeld()
  const { userPrompt, zone, copyPrompt } = assembleMissionPrompt(promptText, wornBySlot, heldSet)
  const reply = await invokeCoachLlm(MISSION_SYSTEM_PROMPT, userPrompt)
  if (!reply.ok) {
    return { ok: false, error: reply.error, copyPrompt }
  }

  const hydrated = hydrateDraftToMission({
    rawJson: reply.text,
    promptUsed: promptText,
    zoneFallback: zone,
    wornBySlot,
    heldSet
  })
  if (!hydrated.ok) {
    return { ok: false, error: hydrated.error, copyPrompt }
  }
  return {
    ok: true,
    mission: hydrated.mission,
    source: 'ai',
    provider: reply.provider,
    model: reply.model,
    copyPrompt
  }
}

/** Import & hydrate a Mission JSON pasted from ChatGPT / Claude / Gemini web. */
export function importMissionFromJson(req: MissionImportRequest): MissionBuildResult {
  const { wornBySlot, heldSet } = buildWornAndHeld()
  const hydrated = hydrateDraftToMission({
    rawJson: req.rawJson,
    promptUsed: 'Imported from web AI',
    zoneFallback: req.zoneHint ?? null,
    wornBySlot,
    heldSet
  })
  if (!hydrated.ok) return hydrated
  return { ok: true, mission: hydrated.mission, source: 'paste' }
}
