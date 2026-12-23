// ============================================================================
// shared/coach/prompts.ts — structured, scrubbed prompt builders for all 5 pillars.
// ============================================================================

import type { CoachAskRequest, CoachSnapshot, FightDigest } from './types'

export interface BuiltCoachPrompt {
  system: string
  user: string
  /** Single paste-ready block for ChatGPT / Claude / Gemini web. */
  fullCopyText: string
}

const EQL_BASE_RULES = [
  'You are an expert EverQuest Legends (Rulers of Kunark era, 3-class multiclass server) coach.',
  'Always follow real EverQuest client rules:',
  '- Social macros have at most 5 lines per button.',
  '- /pause N, <command> runs <command> FIRST and then pauses N/10 seconds (10 = 1.0s). Never need /pause on the last line.',
  '- Between /cast lines, include cast time + ~1.5-2.0s gem recovery buffer.',
  '- For rapid instant cooldown weaving (Kick, Bash, Frenzy, Taunt, Backstab, instant clickies), recommend EQ Multi-Binding (Options -> Keys -> Hotbar) instead of a /pause social.',
  '- Wrap every ready-to-paste EQ Social macro in a fenced ```eqmacro <ShortName> code block with at most 5 lines.',
  '- Keep answers concise, practical, and tailored to the exact character data provided.'
].join('\n')

const ALERT_SYSTEM_PROMPT = [
  'You are an EverQuest Legends Companion alert author.',
  'Convert the user request into ONE valid JSON object inside a ```json fenced block.',
  'Required JSON shape:',
  '{',
  '  "name": "Short display name (max 40 chars)",',
  '  "trigger": { "type": "event", "kind": "<LogEventKind>", "where": { "<field>": "exact or /regex/" } }',
  '          OR { "type": "raw", "regex": "case-insensitive regex" }',
  '          OR { "type": "app", "signal": "bossDefeat" | "questComplete" }',
  '          OR { "type": "any" | "all", "conditions": [ ... ] },',
  '  "audio": "speech" | "sound",',
  '  "speechPhrase": "Optional short spoken warning when audio is speech",',
  '  "cooldownMs": 3000,',
  '  "cooldownScope": "alert" | "target",',
  '  "alwaysPlay": false,',
  '  "note": "One-sentence explanation"',
  '}',
  'Valid LogEventKind values: zone, loot, level, death, damage, heal, resist, charm, uncharm, cc, castBegin, castFizzle, castInterrupted, buffFade, playerDeath, spellEmote, buffApply, buffWearOff, aaActivate, illusionFade, buffExpired, stanceChange, invocationChange, poisonProc, poisonDry.',
  'Include a 1-2 sentence explanation outside the JSON block.'
].join('\n')

function formatLoadoutHeaderLines(lo: CoachSnapshot['activeLoadout']): string[] {
  if (!lo || (lo.classes.length === 0 && lo.ambiguousSlots.length === 0)) {
    return ['Active 3-Class Loadout: Unknown (run /who <Char> or confirm loadout in Overview).']
  }
  const slots = [...lo.classes, ...lo.ambiguousSlots.map((c) => `(${c.join('/')})`)]
  const meta = [lo.level ? `Lv ${lo.level}` : '', lo.provenance].filter(Boolean).join(', ')
  const out = [
    `Active 3-Class Loadout: ${slots.join(' / ')} (${meta})`,
    'STRICT LOADOUT RULE: Recommend ONLY spells, songs, and ports castable by this Active 3-Class Loadout. Ignore spells from other loadouts unless noting a swap.'
  ]
  if (lo.validSpells.length > 0) {
    const src = lo.hasSpellbookDump ? 'spellbook + loadouts + casts' : 'loadouts + casts'
    const drop = lo.filteredOutCount > 0 ? `, ${lo.filteredOutCount} alt-loadout spells filtered out` : ''
    out.push(`Valid spells for current loadout [${src}${drop}]: ${lo.validSpells.slice(0, 36).join(', ')}`)
  }
  return out
}

function summarizeCharacterHeader(s: CoachSnapshot): string {
  const lines: string[] = [
    `Character: ${s.characterName ?? 'Unknown'}@${s.server ?? 'unknown'}`,
    ...formatLoadoutHeaderLines(s.activeLoadout)
  ]
  if (s.habits.stancesUsed.length > 0) {
    lines.push(`Stances seen: ${s.habits.stancesUsed.slice(0, 6).join(', ')}`)
  }
  if (s.habits.invocationsUsed.length > 0) {
    lines.push(`Invocations seen: ${s.habits.invocationsUsed.slice(0, 6).join(', ')}`)
  }
  if (s.habits.petLines > 0) {
    lines.push(`Pet activity: active (${s.habits.petLines} pet lines in scanned log)`)
  }
  if (s.habits.songLines > 0) {
    lines.push(`Bard songs seen: ${s.habits.songLines}`)
  }
  if (s.clickies.length > 0) {
    lines.push(
      'Clickies on person: ' +
        s.clickies
          .slice(0, 12)
          .map((c) => `${c.name} [${c.location}] -> ${c.effect} (${c.detail})`)
          .join('; ')
    )
  }
  if (s.worn.length > 0) {
    lines.push(
      'Worn gear sample: ' +
        s.worn.slice(0, 18).map((w) => `${w.slot}: ${w.name}`).join(', ')
    )
  }
  if (s.achievements) {
    lines.push(
      `Achievements: ${s.achievements.completedCount}/${s.achievements.totalCount} complete` +
        (s.achievements.unlockedClasses.length > 0
          ? ` | Unlocked classes: ${s.achievements.unlockedClasses.join(', ')}`
          : '')
    )
  }
  if (s.questItemsHeld.length > 0) {
    lines.push(
      'Quest items currently held: ' +
        s.questItemsHeld
          .slice(0, 14)
          .map((q) => `${q.item} (${q.quest} [${q.location}])`)
          .join('; ')
    )
  }
  return lines.join('\n')
}

function summarizeMacrosContext(s: CoachSnapshot, loadoutId?: number): string {
  const parts: string[] = [summarizeCharacterHeader(s)]
  parts.push(
    s.socials.length > 0
      ? 'Existing [Socials]:\n' +
          s.socials
            .slice(0, 10)
            .map(
              (b) =>
                `- P${b.page}B${b.button} "${b.name}": ${b.lines.join(' | ')}${b.issues.length ? ` [ISSUES: ${b.issues.join(' ')}]` : ''}`
            )
            .join('\n')
      : 'Existing [Socials]: none found.'
  )

  const pickLoadouts = loadoutId ? s.loadouts.filter((l) => l.id === loadoutId) : s.loadouts.slice(-3)
  if (pickLoadouts.length > 0) {
    parts.push(
      'Saved [SpellLoadouts]:\n' +
        pickLoadouts
          .map(
            (lo) =>
              `- ${lo.name}: ` +
              lo.gems
                .map((g) => `Gem${g.slot}=${g.name}${g.castTimeMs ? `(${(g.castTimeMs / 1000).toFixed(1)}s)` : ''}`)
                .join(', ')
          )
          .join('\n')
    )
  }
  if (s.habits.meleeCounts.length > 0) {
    parts.push('Top melee specials: ' + s.habits.meleeCounts.slice(0, 6).map((m) => `${m.verb} (${m.count}x)`).join(', '))
  }
  if (s.habits.topCasts.length > 0) {
    parts.push('Top recent casts: ' + s.habits.topCasts.slice(0, 12).map((c) => `${c.name} (${c.count}x)`).join(', '))
  }
  if (s.habits.topPairs.length > 0) {
    parts.push('Repeated cast pairs: ' + s.habits.topPairs.slice(0, 8).map((p) => `${p.first} -> ${p.second} (${p.count}x)`).join('; '))
  }
  if (s.habits.topWearOffs.length > 0) {
    parts.push('Frequent buff wear-offs: ' + s.habits.topWearOffs.slice(0, 8).map((w) => `${w.name} (${w.count}x)`).join(', '))
  }
  return parts.join('\n\n')
}

function summarizeFight(f: FightDigest): string {
  return [
    `Fight: ${f.label} (${f.startedAt})`,
    `Duration: ${f.durationSec}s | Total Damage: ${f.totalDamage.toLocaleString()} | DPS: ${f.dps.toFixed(1)} | Deaths: ${f.deaths} | Resists: ${f.resists}`,
    f.topCasts.length > 0
      ? `Casts: ${f.topCasts.map((c) => `${c.name} (${c.count}x)`).join(', ')}`
      : 'Casts: none',
    f.meleeCounts.length > 0
      ? `Melee specials: ${f.meleeCounts.map((m) => `${m.verb} (${m.count}x)`).join(', ')}`
      : 'Melee specials: none',
    f.buffDrops.length > 0 ? `Buffs that wore off: ${f.buffDrops.join(', ')}` : 'Buff drops: none'
  ].join('\n')
}

function cleanAsk(raw: string | undefined): string | undefined {
  const t = raw?.trim()
  return t && t.length > 0 ? t : undefined
}

function buildFightUserPrompt(snapshot: CoachSnapshot, req: CoachAskRequest, ask?: string): string {
  const fight = snapshot.recentFights.find((f) => f.id === req.fightId) ?? snapshot.recentFights[0]
  return [
    summarizeCharacterHeader(snapshot),
    '',
    fight ? summarizeFight(fight) : 'No recent combat fight was found in the log tail.',
    '',
    ask ??
      'Give me a sharp 4-bullet post-fight autopsy: what went wrong, where I lost DPS or survivability, and 1-2 concrete macro/rotation tweaks for the next pull.'
  ].join('\n')
}

function buildFarmUserPrompt(snapshot: CoachSnapshot, ask?: string): string {
  return [
    summarizeCharacterHeader(snapshot),
    '',
    'Recent top casts: ' +
      snapshot.habits.topCasts.slice(0, 10).map((c) => `${c.name}(${c.count}x)`).join(', '),
    '',
    ask ??
      'Based on my current Kunark gear, clickies, and class combo, recommend 3 high-impact upgrades, clickies, or Epic/Key steps I should farm next (zone, mob, why it beats what I wear).'
  ].join('\n')
}

function buildBossUserPrompt(snapshot: CoachSnapshot, req: CoachAskRequest, ask?: string): string {
  return [
    summarizeCharacterHeader(snapshot),
    '',
    `Target Boss: ${req.bossName ?? 'Kunark Raid Boss'}`,
    req.bossZone ? `Zone: ${req.bossZone}` : '',
    req.bossCategory ? `Category: ${req.bossCategory}` : '',
    req.bossNotes ? `Notes: ${req.bossNotes}` : '',
    '',
    ask ??
      'Give me a 30-second prep brief for this boss tailored to my character: recommended stance/invocation, key buffs/resists to load, positioning/mechanics watch-outs, and 1 useful macro or alert.'
  ]
    .filter(Boolean)
    .join('\n')
}

const QUEST_LOG_SYSTEM_PROMPT = [
  'You are an EverQuest Legends (Rulers of Kunark era, 3-class multiclass server) Quest Log & Route Planner.',
  'Given the player character state AND any verified EQ Legends wiki quest facts provided below, build an optimal zone-by-zone Quest Log & travel route (combining multiple quests cleanly when they ask for a multi-epic or combined route).',
  'Always prefer the verified EQ Legends quest facts over generic Live EQ memory (EQ Legends has custom Kunark epics such as Berserker).',
  'Return ONE valid JSON object inside a ```json fenced block with this exact shape:',
  '{',
  '  "headline": "Short title summarizing the route or quest log",',
  '  "quests": [',
  '    {',
  '      "title": "Stop or quest name (e.g. Berserker Epic - Start or Shared Stop: Plane of Fear)",',
  '      "category": "Turn In Soon" | "Epic / Key" | "Plane of Sky" | "Kunark Progression" | "Achievement" | "Gear Upgrade",',
  '      "zone": "Exact zone name for this stop",',
  '      "npc": "Optional NPC or mob name to hail, hand in to, or kill",',
  '      "dialog": "Optional exact hail / dialog / turn-in note",',
  '      "why": "One short sentence explaining what this stop unlocks",',
  '      "steps": ["Concrete step 1", "Concrete step 2", "Concrete step 3"]',
  '    }',
  '  ]',
  '}',
  'Order stops geographically into an efficient zone-by-zone route so the player avoids unnecessary backtracking. Include 4 to 9 concrete stops.',
  'You may add 1-2 short sentences outside the JSON block.'
].join('\n')

function buildQuestLogContext(s: CoachSnapshot): string {
  const parts: string[] = [summarizeCharacterHeader(s)]
  if (s.achievements?.inProgressClasses.length) {
    parts.push(
      'In-progress Plane of Sky class unlocks:\n' +
        s.achievements.inProgressClasses
          .slice(0, 8)
          .map((c) => `- ${c.cls} (${c.done}/${c.total} done; missing: ${c.missing.slice(0, 4).join(', ')})`)
          .join('\n')
    )
  }
  if (s.achievements?.activeProgress.length) {
    parts.push(
      'Active achievements in progress:\n' +
        s.achievements.activeProgress
          .slice(0, 10)
          .map((a) => `- [${a.category}] ${a.achievement}${a.progress ? ` (${a.progress})` : ''}`)
          .join('\n')
    )
  }
  if (s.loadouts.length > 0) {
    parts.push('Saved spell loadouts: ' + s.loadouts.map((l) => l.name).join(', '))
  }
  return parts.join('\n\n')
}

function buildQuestUserPrompt(snapshot: CoachSnapshot, req: CoachAskRequest, ask?: string): string {
  const focusLine = req.questFocus ? `Focus: ${req.questFocus}` : 'Focus: Balanced progression'
  return [
    buildQuestLogContext(snapshot),
    req.relevantQuestFacts ? `\nVerified EQ Legends quest data for your request:\n${req.relevantQuestFacts}` : '',
    '',
    focusLine,
    ask ?? 'Build my personalized EQ Legends Quest Log prioritized by what I already hold and what gives the biggest power jump.'
  ]
    .filter(Boolean)
    .join('\n')
}

function buildChatUserPrompt(snapshot: CoachSnapshot, req: CoachAskRequest, ask?: string): string {
  return [
    summarizeMacrosContext(snapshot, req.loadoutId),
    req.relevantQuestFacts ? `\nVerified EQ Legends quest data:\n${req.relevantQuestFacts}` : '',
    '',
    ask ?? 'Give me a quick overview of my character strengths, gaps, and what I should focus on next in Rulers of Kunark.'
  ]
    .filter(Boolean)
    .join('\n')
}

export function buildCoachPrompt(snapshot: CoachSnapshot, req: CoachAskRequest): BuiltCoachPrompt {
  const ask = cleanAsk(req.question)
  if (req.task === 'alert') {
    const user = [
      summarizeCharacterHeader(snapshot),
      '',
      `User alert request: ${ask ?? 'Warn me with voice when my charm breaks or my pet buff fades.'}`
    ].join('\n')
    return { system: ALERT_SYSTEM_PROMPT, user, fullCopyText: `${ALERT_SYSTEM_PROMPT}\n\n---\n${user}` }
  }
  if (req.task === 'quests') {
    const user = buildQuestUserPrompt(snapshot, req, ask)
    return { system: QUEST_LOG_SYSTEM_PROMPT, user, fullCopyText: `${QUEST_LOG_SYSTEM_PROMPT}\n\n---\n${user}` }
  }

  let user: string
  if (req.task === 'chat') user = buildChatUserPrompt(snapshot, req, ask)
  else if (req.task === 'fight') user = buildFightUserPrompt(snapshot, req, ask)
  else if (req.task === 'farm') user = buildFarmUserPrompt(snapshot, ask)
  else if (req.task === 'boss') user = buildBossUserPrompt(snapshot, req, ask)
  else {
    user = [
      summarizeMacrosContext(snapshot, req.loadoutId),
      '',
      ask ??
        'Recommend the highest-impact EQ Social macros (<=5 lines each in ```eqmacro Name blocks) and Multi-Bind hotbar tweaks to minimize my clicks and fix any issues in my existing socials.'
    ].join('\n')
  }

  return { system: EQL_BASE_RULES, user, fullCopyText: `${EQL_BASE_RULES}\n\n---\n${user}` }
}
