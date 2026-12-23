// ============================================================================
// main/coach/recommendations.ts — deterministic local Macro Playbook builder.
// ============================================================================
//
// Produces immediately usable, click-saving EverQuest macro recommendations from
// local facts alone (zero LLM calls, zero hallucinated syntax):
//   1. Fixes for bugs detected in existing [Socials] (e.g. FD + /stand with no /pause)
//   2. One-Key Multi-Bind blueprints from high-volume melee specials in the log
//   3. Exact gem-numbered Buff Chains from saved [SpellLoadouts] + spells.json cast times
//   4. Combat / Engage & Emergency FD macros from damage loadouts
//   5. Worn / bag Clicky Buff & Utility chains from /outputfile inventory
//   6. Log-mined Pet & Crowd-Control combos (repeated back-to-back pairs / wear-offs)

import { EQ_SOCIAL_MAX_LINES } from '../../shared/outputs/syncMacro'
import type {
  CoachLogHabits,
  CoachRecommendation,
  DetectedClicky,
  LoadoutGem,
  ParsedSocialButton,
  ParsedSpellLoadout
} from '../../shared/coach/types'

/** Compute EQ `/pause N` (tenths of a second) = cast time + 2.0s gem recovery buffer. */
function pauseTenthsForCast(castTimeMs: number | null, fallbackMs = 3500): number {
  const base = castTimeMs && castTimeMs > 0 ? castTimeMs : fallbackMs
  return Math.max(20, Math.ceil((base + 2000) / 100))
}

/** Compute EQ `/pause N` for a clicky item (cast time + 1.5s safety buffer). */
function pauseTenthsForClicky(castTimeMs: number | null): number {
  if (!castTimeMs || castTimeMs <= 0) return 5
  return Math.max(15, Math.ceil((castTimeMs + 1500) / 100))
}

function buildSocialFixRecs(socials: readonly ParsedSocialButton[]): CoachRecommendation[] {
  const recs: CoachRecommendation[] = []
  for (const btn of socials) {
    if (btn.issues.length === 0) continue
    const hasFd = btn.lines.some((l) => /\bfeign\s+death\b/i.test(l))
    const fixedLines = hasFd
      ? ['/attack off', '/pause 15, /doability Feign Death']
      : btn.lines.slice(0, EQ_SOCIAL_MAX_LINES)
    recs.push({
      id: `fix-p${btn.page}b${btn.button}`,
      category: 'fix',
      title: `Fix existing macro "${btn.name}" (Page ${btn.page} Button ${btn.button})`,
      why: btn.issues.join(' '),
      impact: 'Prevents failed Feign Death or dropped lines',
      kind: 'social',
      macroName: hasFd ? 'Safe FD' : btn.name.slice(0, 12),
      lines: fixedLines,
      notes: hasFd
        ? 'Keep /stand + Sneak on a second button so you only stand once mobs clear.'
        : 'Add /pause N, before sequential /cast or /useitem lines.'
    })
  }
  return recs
}

function buildMultiBindRec(habits: CoachLogHabits): CoachRecommendation | null {
  const instantVerbs = habits.meleeCounts.filter((m) => m.count >= 10).slice(0, 5)
  if (instantVerbs.length < 2) return null
  const totalClicks = instantVerbs.reduce((sum, m) => sum + m.count, 0)
  const savedEst = Math.round(totalClicks * 0.65)
  const lines = instantVerbs.map(
    (m, i) => `Hotbar Slot ${i + 1}: ${m.verb.replace(/\b\w/g, (c) => c.toUpperCase())} (${m.count.toLocaleString()}x in log)`
  )
  return {
    id: 'multibind-melee',
    category: 'multibind',
    title: `One-Key Combat Spam (${instantVerbs.map((m) => m.verb).join(' + ')})`,
    why:
      'Instead of clicking each instant melee skill separately, EverQuest Multi-Binding fires whichever ability is off cooldown first on every single keypress - with zero /pause lockups.',
    impact: `~${savedEst.toLocaleString()} clicks saved across ${totalClicks.toLocaleString()} logged uses`,
    kind: 'multibind',
    lines,
    notes:
      'In game: place these skills on consecutive Hotbar slots, open Options -> Keys -> Hotbar, and bind all of those slots to the SAME single key (e.g. 1 or E).'
  }
}

function isBuffLoadout(lo: ParsedSpellLoadout): boolean {
  return /buff|perm/i.test(lo.name)
}

function isCombatLoadout(lo: ParsedSpellLoadout): boolean {
  return /dmg|dps|combat|raid|burn/i.test(lo.name)
}

function buildCastChainLines(gems: readonly LoadoutGem[]): string[] {
  const slice = gems.slice(0, EQ_SOCIAL_MAX_LINES)
  return slice.map((g, i) => {
    const isLast = i === slice.length - 1
    if (isLast) return `/cast ${g.slot}`
    return `/pause ${pauseTenthsForCast(g.castTimeMs)}, /cast ${g.slot}`
  })
}

function buildLoadoutRecs(loadouts: readonly ParsedSpellLoadout[]): CoachRecommendation[] {
  const recs: CoachRecommendation[] = []
  const recentBuffs = [...loadouts].reverse().find(isBuffLoadout)
  if (recentBuffs && recentBuffs.gems.length >= 3) {
    const chunk1 = recentBuffs.gems.slice(0, 5)
    recs.push({
      id: `buff-chain-${recentBuffs.id}-1`,
      category: 'buffs',
      title: `1-Click Buff Chain (${recentBuffs.name} - Part 1)`,
      why: `Casts Gems ${chunk1.map((g) => g.slot).join(', ')} (${chunk1.map((g) => g.name).join(' -> ')}) automatically with exact /pause timings from spells.json.`,
      impact: `Replaces ${chunk1.length} manual clicks with 1`,
      kind: 'social',
      macroName: 'Buffs 1',
      lines: buildCastChainLines(chunk1)
    })
    if (recentBuffs.gems.length > 5) {
      const chunk2 = recentBuffs.gems.slice(5, 10)
      recs.push({
        id: `buff-chain-${recentBuffs.id}-2`,
        category: 'buffs',
        title: `1-Click Buff Chain (${recentBuffs.name} - Part 2)`,
        why: `Follow-up button for Gems ${chunk2.map((g) => g.slot).join(', ')} (${chunk2.map((g) => g.name).join(' -> ')}).`,
        impact: `Replaces ${chunk2.length} manual clicks with 1`,
        kind: 'social',
        macroName: 'Buffs 2',
        lines: buildCastChainLines(chunk2)
      })
    }
    const hasChloro = recentBuffs.gems.find((g) => g.name.toLowerCase() === 'chloroplast')
    const hasRegrowth = recentBuffs.gems.find((g) => g.name.toLowerCase() === 'regrowth')
    if (hasChloro && hasRegrowth) {
      recs.push({
        id: `cleanup-regen-${recentBuffs.id}`,
        category: 'cleanup',
        title: `Free spell gem in "${recentBuffs.name}"`,
        why: `You have both Chloroplast (Gem ${hasChloro.slot}) and Regrowth (Gem ${hasRegrowth.slot}) saved in the same loadout. Regrowth overwrites Chloroplast, so Gem ${hasChloro.slot} is free for another utility spell.`,
        kind: 'note',
        lines: []
      })
    }
  }

  const recentDmg = [...loadouts].reverse().find(isCombatLoadout)
  if (recentDmg && recentDmg.gems.length >= 2) {
    const fdGem = recentDmg.gems.find((g) => /feign death/i.test(g.name))
    if (fdGem) {
      recs.push({
        id: `panic-fd-${recentDmg.id}`,
        category: 'combat',
        title: `Emergency Panic Feign Death (${recentDmg.name})`,
        why: `Turns off auto-attack, backs your pet off, and immediately casts Feign Death from Gem ${fdGem.slot}.`,
        impact: '1-button survival when a pull goes bad',
        kind: 'social',
        macroName: 'Panic FD',
        lines: ['/attack off', '/pet back off', `/cast ${fdGem.slot}`]
      })
    }
    const openerGems = recentDmg.gems
      .filter((g) => !/feign death|healing|salve|cannibal/i.test(g.name))
      .slice(0, 3)
    if (openerGems.length >= 2) {
      const openerLines = [
        '/pet attack',
        ...openerGems.map((g) => `/pause ${pauseTenthsForCast(g.castTimeMs)}, /cast ${g.slot}`),
        '/attack on'
      ].slice(0, EQ_SOCIAL_MAX_LINES)
      recs.push({
        id: `combat-opener-${recentDmg.id}`,
        category: 'combat',
        title: `1-Click Fight Opener (${recentDmg.name})`,
        why: `Sends pet, fires ${openerGems.map((g) => `${g.name} (Gem ${g.slot})`).join(' -> ')}, and turns auto-attack on.`,
        impact: 'Saves 3-4 clicks on every pull',
        kind: 'social',
        macroName: 'Engage',
        lines: openerLines
      })
    }
  }
  return recs
}

function buildClickyRecs(clickies: readonly DetectedClicky[]): CoachRecommendation[] {
  const recs: CoachRecommendation[] = []
  const invis = clickies.find((c) => /invis/i.test(c.effect))
  const buffClickies = clickies
    .filter((c) => !/invis/i.test(c.effect) && (c.worn || !c.mustEquip))
    .slice(0, EQ_SOCIAL_MAX_LINES)

  if (buffClickies.length >= 2) {
    const lines = buffClickies.map((c, idx) => {
      const isLast = idx === buffClickies.length - 1
      return isLast
        ? `/useitem ${c.name}`
        : `/pause ${pauseTenthsForClicky(c.castTimeMs)}, /useitem ${c.name}`
    })
    recs.push({
      id: 'clicky-chain',
      category: 'clicky',
      title: `1-Click Worn & Bag Clicky Chain (${buffClickies.length} items)`,
      why: `Fires ${buffClickies.map((c) => `${c.name} (${c.effect})`).join(', ')} with zero mana cost.`,
      impact: `Replaces ${buffClickies.length} inventory clicks with 1`,
      kind: 'social',
      macroName: 'Clickies',
      lines
    })
  }
  if (invis) {
    recs.push({
      id: 'clicky-invis',
      category: 'clicky',
      title: `Unlimited Invisibility Hotkey (${invis.name})`,
      why: `One-click travel invisibility straight from your ${invis.location} slot without opening inventory.`,
      kind: 'social',
      macroName: 'Invis',
      lines: [`/useitem ${invis.name}`]
    })
  }
  return recs
}

function buildHabitRecs(habits: CoachLogHabits): CoachRecommendation[] {
  const recs: CoachRecommendation[] = []
  if (habits.songLines >= 5) {
    recs.push({
      id: 'bard-melody',
      category: 'combat',
      title: 'Bard Twist Melody (Zero-Click Song Weaving)',
      why: `Detected ${habits.songLines} Bard songs in your log. /melody automatically twists Gems 1-4 nonstop until you stop or cast.`,
      impact: 'Eliminates constant manual song twisting',
      kind: 'social',
      macroName: 'Melody',
      lines: ['/stopsong', '/melody 1 2 3 4']
    })
  }

  const topPair = habits.topPairs[0]
  if (topPair && topPair.count >= 4) {
    recs.push({
      id: 'habit-top-pair',
      category: 'pet',
      title: `Repeated Cast Pair: ${topPair.first} -> ${topPair.second}`,
      why: `You manually cast "${topPair.first}" right before "${topPair.second}" ${topPair.count} times in your recent log. Putting both on one social button saves clicks and tightens timing.`,
      impact: `${topPair.count}x repeated sequence in recent log`,
      kind: 'social',
      macroName: 'Combo',
      lines: [
        `/pause 40, /cast <${topPair.first} gem#>`,
        `/cast <${topPair.second} gem#>`
      ],
      notes: 'Replace the gem numbers with whichever gems hold these two spells, or ask the AI Coach to tune the /pause for your spell haste.'
    })
  }

  const petWear = habits.topWearOffs.find((w) => /^pet's\s+/i.test(w.name) && w.count >= 5)
  if (petWear) {
    recs.push({
      id: 'pet-rebuff-reminder',
      category: 'pet',
      title: `Frequent Pet Buff Drop: ${petWear.name} (${petWear.count}x)`,
      why: `${petWear.name} wore off ${petWear.count} times in your scanned log. Pair your pet haste/burnout spells on one social button AND consider adding a voice alert in the Alert Builder tab.`,
      impact: `${petWear.count} drops logged`,
      kind: 'note',
      lines: []
    })
  }
  return recs
}

export function buildLocalRecommendations(input: {
  socials: readonly ParsedSocialButton[]
  loadouts: readonly ParsedSpellLoadout[]
  clickies: readonly DetectedClicky[]
  habits: CoachLogHabits
}): CoachRecommendation[] {
  const recs: CoachRecommendation[] = [
    ...buildSocialFixRecs(input.socials),
    ...buildLoadoutRecs(input.loadouts),
    ...buildClickyRecs(input.clickies),
    ...buildHabitRecs(input.habits)
  ]
  const mb = buildMultiBindRec(input.habits)
  if (mb) recs.splice(buildSocialFixRecs(input.socials).length, 0, mb)
  return recs
}
