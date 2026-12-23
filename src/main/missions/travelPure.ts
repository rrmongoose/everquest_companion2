// ============================================================================
// shared/missions/travel.ts — pure current-zone extractor & Classic/Kunark port router.
// ============================================================================

import type { MissionTravelContext, MissionTravelPlan } from '../../shared/missions/types'
import { ZONE_ROUTE_GUIDES, type ZoneRouteGuide } from './travelGuides'

const ENTERED_RE = /You have entered (.+?)\./
const NON_ZONE_RE = /^(?:an area where|a pvp|a non-pvp|the arena|an? safe)/i
const INSTANCE_SUFFIX_RE = /\s+\d+(?:\s*\([^)]+\))?$/

const DRUID_PORT_RE =
  /^(?:Circle|Ring|Wind)\s+of\s+|^(?:Lesser\s+)?Succor(?:\s*:|$)|^Zephyr(?:\s*:|$)/i
const WIZARD_PORT_RE =
  /\bPortal$|^Translocate\b|^Evacuate(?:\s*:|$)|^Alter Plane\b|^(?:North|West|Common|Fay|Tox|Nek|Ro|Cazic|Combine|Dreadlands|Emerald|Skyfire)\s+Gate$/i

/** Scan log lines backwards to extract the active character's latest real zone. */
export function extractCurrentZoneFromLines(
  lines: readonly string[]
): { currentZone: string | null; inInstance: boolean } {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = ENTERED_RE.exec(lines[i])
    if (!m?.[1]) continue
    const raw = m[1].trim()
    if (!raw || NON_ZONE_RE.test(raw)) continue
    const inInstance = INSTANCE_SUFFIX_RE.test(raw)
    const currentZone = raw.replace(INSTANCE_SUFFIX_RE, '').trim()
    return { currentZone, inInstance }
  }
  return { currentZone: null, inInstance: false }
}

export function classifyPortSpells(
  spellNames: readonly string[]
): { druidSpells: string[]; wizardSpells: string[] } {
  const druidSet = new Set<string>()
  const wizardSet = new Set<string>()
  for (const raw of spellNames) {
    const clean = raw.replace(/\s+(?:XI|IX|X|IV|V?I{1,3})$/, '').trim()
    if (DRUID_PORT_RE.test(clean)) druidSet.add(clean)
    else if (WIZARD_PORT_RE.test(clean)) wizardSet.add(clean)
  }
  return { druidSpells: [...druidSet].slice(0, 8), wizardSpells: [...wizardSet].slice(0, 8) }
}

function normalizeZoneKey(z: string): string {
  return z.toLowerCase().replace(/^the\s+/, '').trim()
}

function findZoneGuide(toZone: string): ZoneRouteGuide | null {
  const low = toZone.toLowerCase().trim()
  const stripped = normalizeZoneKey(toZone)
  return (
    ZONE_ROUTE_GUIDES.find((g) =>
      g.aliases.some((a) => a === low || normalizeZoneKey(a) === stripped || low.includes(a))
    ) ?? null
  )
}

function pickPortsForGuide(
  ctx: MissionTravelContext,
  guide: ZoneRouteGuide
): { portsUsed: string[]; legs: string[] } {
  const prefersWizard =
    guide.canonical === 'Old Sebilis' ||
    guide.canonical === 'City of Mist' ||
    guide.canonical === 'Skyfire Mountains' ||
    guide.canonical === "Veeshan's Peak" ||
    guide.canonical === 'Howling Stones'

  if (prefersWizard && ctx.hasWizardPorts && guide.wizardPort) {
    return { portsUsed: [`Wizard: ${guide.wizardPort.spell}`], legs: [...guide.wizardPort.legs] }
  }
  if (ctx.hasDruidPorts && guide.druidPort) {
    return { portsUsed: [`Druid: ${guide.druidPort.spell}`], legs: [...guide.druidPort.legs] }
  }
  if (ctx.hasWizardPorts && guide.wizardPort) {
    return { portsUsed: [`Wizard: ${guide.wizardPort.spell}`], legs: [...guide.wizardPort.legs] }
  }
  return { portsUsed: [], legs: [...guide.overlandLegs] }
}

function buildTravelNotes(ctx: MissionTravelContext): string | undefined {
  const parts: string[] = []
  if (ctx.inInstance && ctx.currentZone) {
    parts.push(`You are currently inside a ${ctx.currentZone} instance - port or zone out first.`)
  }
  if (!ctx.hasDruidPorts && !ctx.hasWizardPorts && ctx.altLoadoutPortClasses.length > 0) {
    const cur = ctx.activeLoadoutClasses.length > 0 ? ctx.activeLoadoutClasses.join('/') : 'current loadout'
    parts.push(
      `No self-ports on ${cur}. You can swap to an alt ${ctx.altLoadoutPortClasses.join('/')} loadout if you want to self-port.`
    )
  }
  if (ctx.travelClickies.length > 0) {
    parts.push(`Travel clickies detected: ${ctx.travelClickies.slice(0, 3).join(', ')}.`)
  }
  return parts.length > 0 ? parts.join(' ') : undefined
}

function buildGenericFallbackPlan(
  ctx: MissionTravelContext,
  fromZone: string,
  toZone: string,
  notes: string | undefined
): MissionTravelPlan {
  const hubs = [
    ctx.hasDruidPorts ? 'Druid Rings (Combines, Commons, Karana, Butcher, Feerrott, Lavastorm, Ro, Misty, Steamfont, Tox, Surefall)' : '',
    ctx.hasWizardPorts ? 'Wizard Spires (Dreadlands/Combines, Emerald Jungle, Skyfire, Commons, North/West Karana, Faydark, Tox, Nek, Ro, Cazic)' : ''
  ].filter(Boolean)
  const portsUsed = [
    ctx.hasDruidPorts ? 'Druid Ports' : '',
    ctx.hasWizardPorts ? 'Wizard Ports' : ''
  ].filter(Boolean)
  const leg =
    hubs.length > 0
      ? `From ${fromZone}, use your closest available port (${hubs.join(' / ')}) near ${toZone}.`
      : `Travel overland/boat from ${fromZone} toward ${toZone} (or ask a Druid/Wizard for the closest spire/ring port).`
  return { fromZone, toZone, portsUsed, legs: [leg], ...(notes ? { notes } : {}) }
}

/** Build a deterministic port-aware route from the character's current zone to a target zone. */
export function buildOfflineTravelPlan(
  ctx: MissionTravelContext,
  toZone: string | undefined
): MissionTravelPlan | undefined {
  if (!toZone) return undefined
  const fromZone = ctx.currentZone ?? 'Your current zone'
  const guide = findZoneGuide(toZone)
  const canonicalTo = guide?.canonical ?? toZone

  if (ctx.currentZone && normalizeZoneKey(ctx.currentZone) === normalizeZoneKey(canonicalTo)) {
    const instNote = ctx.inInstance
      ? 'Currently inside an active instance - exit or port out if switching targets.'
      : undefined
    return {
      fromZone,
      toZone: canonicalTo,
      portsUsed: [],
      legs: [`You are already in ${canonicalTo}.`],
      ...(instNote ? { notes: instNote } : {})
    }
  }

  const notes = buildTravelNotes(ctx)
  if (!guide) return buildGenericFallbackPlan(ctx, fromZone, canonicalTo, notes)
  const { portsUsed, legs } = pickPortsForGuide(ctx, guide)
  return { fromZone, toZone: canonicalTo, portsUsed, legs, ...(notes ? { notes } : {}) }
}

/** Compact verified Classic + Kunark travel & port reference for Gemini prompt injection. */
export function formatTravelContextForPrompt(ctx: MissionTravelContext): string {
  const portSummary: string[] = []
  if (ctx.hasDruidPorts) portSummary.push('DRUID PORTS AVAILABLE ON CURRENT LOADOUT')
  if (ctx.hasWizardPorts) portSummary.push('WIZARD PORTS AVAILABLE ON CURRENT LOADOUT')
  if (portSummary.length === 0) {
    const swapHint =
      ctx.altLoadoutPortClasses.length > 0
        ? ` (alt ${ctx.altLoadoutPortClasses.join('/')} ports exist ONLY if player swaps loadouts first)`
        : ''
    portSummary.push(`No Druid/Wizard self-ports on CURRENT loadout${swapHint}`)
  }

  return [
    `Current character zone: ${ctx.currentZone ?? 'Unknown'}${ctx.inInstance ? ' (inside an instance - must port or zone out first)' : ''}`,
    `Player port capabilities: ${portSummary.join(' + ')}`,
    ctx.detectedPortSpells.length > 0 ? `Active-loadout port spells: ${ctx.detectedPortSpells.join(', ')}` : '',
    ctx.travelClickies.length > 0 ? `Travel clickies owned: ${ctx.travelClickies.join(', ')}` : '',
    'Verified EverQuest Legends (Classic + Kunark era ONLY - NO Plane of Knowledge books!) port hubs:',
    '- Druid Rings: Ring/Circle of the Combines (Dreadlands -> west to Frontier Mountains/Nurga/Droga; nw to Karnors Castle; east to Burning Woods -> east to Skyfire Mountains or north to Chardok or south to Emerald Jungle -> Trakanons Teeth/Old Sebilis), Commons, Karana (North Karana), Butcher, Feerrott (near Guk), Lavastorm (near Sol B), Ro (North Ro), Misty, Steamfont, Toxxulia, Surefall Glade.',
    '- Wizard Spires: Combine/Dreadlands Portal, Emerald Portal (Emerald Jungle -> south to Trakanons Teeth/Old Sebilis, west to City of Mist), Skyfire Portal (Skyfire -> Veeshans Peak, west to Burning Woods/Chardok, north to Overthere/Howling Stones), Common Portal, North/West Karana, Faydark (GFay), Tox, Nektulos, North Ro, Cazic-Thule (Feerrott).'
  ]
    .filter(Boolean)
    .join('\n')
}
