import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  auditSocialLines,
  extractMacrosFromText,
  parseAndValidateAlertJson,
  parseAndValidateQuestLogJson
} from '../src/shared/coach/validate.ts'
import { buildCoachPrompt } from '../src/shared/coach/prompts.ts'
import { extractRelevantQuestFacts } from '../src/shared/coach/questFacts.ts'
import { parseCharacterIniText } from '../src/main/coach/iniRead.ts'
import { buildLocalRecommendations } from '../src/main/coach/recommendations.ts'
import type { CoachSnapshot } from '../src/shared/coach/types.ts'

describe('coach validators & parsers', () => {
  it('audits real EQ social macro bugs like unpaused Feign Death + /stand', () => {
    const issues = auditSocialLines(['/doability feign death', '/stand', '/doability Sneak'])
    assert.ok(issues.some((i) => i.includes('/attack off')))
    assert.ok(issues.some((i) => i.includes('/stand')))

    const clean = auditSocialLines(['/attack off', '/pause 15, /doability Feign Death'])
    assert.deepEqual(clean, [])

    const missingPause = auditSocialLines(['/cast 1', '/cast 2'])
    assert.ok(missingPause.some((i) => i.includes('no /pause')))
  })

  it('extracts eqmacro code blocks from LLM text and clips to 5 lines', () => {
    const reply = [
      'Try this opener:',
      '```eqmacro SK Engage',
      '/pet attack',
      '/pause 55, /cast 5',
      '/pause 35, /cast 6',
      '/pause 35, /cast 7',
      '/attack on',
      '/extra line 6',
      '```'
    ].join('\n')
    const macros = extractMacrosFromText(reply)
    assert.equal(macros.length, 1)
    assert.equal(macros[0].name, 'SK Engage')
    assert.equal(macros[0].lines.length, 5)
    assert.ok(macros[0].warnings.some((w) => w.includes('only run the first 5 lines')))
  })

  it('parses and validates AI-authored AlertDef JSON strictly', () => {
    const good = parseAndValidateAlertJson(
      'Here is your alert:\n```json\n{"name":"Charm Broke","trigger":{"type":"event","kind":"uncharm"},"audio":"speech","speechPhrase":"Charm broke!","cooldownMs":2000,"alwaysPlay":true}\n```'
    )
    assert.equal(good.ok, true)
    if (good.ok) {
      assert.equal(good.def.name, 'Charm Broke')
      assert.equal(good.def.audio, 'speech')
      assert.equal(good.def.speech?.phrase, 'Charm broke!')
      assert.equal(good.def.alwaysPlay, true)
    }

    const badKind = parseAndValidateAlertJson(
      '{"name":"Bad","trigger":{"type":"event","kind":"notARealKind"}}'
    )
    assert.equal(badKind.ok, false)

    const badRegex = parseAndValidateAlertJson(
      '{"name":"Bad","trigger":{"type":"raw","regex":"[unclosed"}}'
    )
    assert.equal(badRegex.ok, false)
  })

  it('parses and validates AI-authored custom Quest Log JSON blocks', () => {
    const good = parseAndValidateQuestLogJson(
      '```json\n{"headline":"Berserker + Monk Epic Route","quests":[{"title":"Berserker Epic Start","category":"Epic / Key","zone":"Lake of Ill Omen","npc":"Keras McArik","dialog":"Hail Keras McArik","why":"Starts Kerasian Axe of Ire","steps":["Travel to Lake of Ill Omen","Hail Keras McArik","Collect Burning Essence of Rage in Plane of Fear"]}]}\n```'
    )
    assert.equal(good.ok, true)
    if (good.ok) {
      assert.equal(good.headline, 'Berserker + Monk Epic Route')
      assert.equal(good.entries.length, 1)
      assert.equal(good.entries[0].npc, 'Keras McArik')
      assert.equal(good.entries[0].dialog, 'Hail Keras McArik')
      assert.equal(good.entries[0].steps.length, 3)
    }
    assert.equal(parseAndValidateQuestLogJson('{"quests":[]}').ok, false)

    const facts = extractRelevantQuestFacts('route that solves both the berserker and monk epics', [
      { item: 'Burning Essence of Rage', quest: 'Berserker Epic Quest', kind: 'epic', location: 'General1-Slot1' }
    ])
    assert.ok(facts?.includes('Berserker Epic Quest'))
    assert.ok(facts?.includes('Keras McArik'))
    assert.ok(facts?.includes('[ALREADY HELD]'))
    assert.ok(facts?.includes('Monk Epic Quest'))
    assert.ok(facts?.includes('Tomekeeper Danl'))
  })

  it('parses [Socials] and [SpellLoadouts] read-only from character INI text', () => {
    const ini = [
      '[Socials]',
      'Page2Button2Name=feign sneak',
      'Page2Button2Line1=/doability feign death',
      'Page2Button2Line2=/stand',
      '[SpellLoadouts]',
      'SpellLoadout14.name=sk-buffs',
      'SpellLoadout14.slot1=2525',
      'SpellLoadout14.slot9=145',
      'SpellLoadout14.slot13=1568'
    ].join('\n')

    const spellsUs = new Map<number, string>([
      [2525, 'Harnessing of Spirit'],
      [145, 'Chloroplast'],
      [1568, 'Regrowth']
    ])
    const meta = new Map([
      ['harnessing of spirit', { castTimeMs: 10000, durationText: '1h 12m', spellType: 'Beneficial' }],
      ['chloroplast', { castTimeMs: 6000, durationText: '16m', spellType: 'Beneficial' }],
      ['regrowth', { castTimeMs: 6000, durationText: '19m', spellType: 'Beneficial' }]
    ])

    const parsed = parseCharacterIniText(ini, spellsUs, meta)
    assert.equal(parsed.socials.length, 1)
    assert.ok(parsed.socials[0].issues.length >= 2)
    assert.equal(parsed.loadouts.length, 1)
    assert.equal(parsed.loadouts[0].gems.length, 3)

    const recs = buildLocalRecommendations({
      socials: parsed.socials,
      loadouts: parsed.loadouts,
      clickies: [
        {
          location: 'Hands',
          name: 'Cobalt Gauntlets +4',
          baseName: 'Cobalt Gauntlets',
          effect: 'Reckless Strength',
          detail: 'Must Equip, Casting Time: 10.0',
          castTimeMs: 10000,
          worn: true,
          mustEquip: true
        },
        {
          location: 'Feet',
          name: 'Cobalt Boots +4',
          baseName: 'Cobalt Boots',
          effect: 'Strength of the Kunzar',
          detail: 'Must Equip, Casting Time: 10.0',
          castTimeMs: 10000,
          worn: true,
          mustEquip: true
        },
        {
          location: 'Legs',
          name: 'Cobalt Greaves +4',
          baseName: 'Cobalt Greaves',
          effect: 'Invisibility',
          detail: 'Must Equip, Casting Time: 8.0',
          castTimeMs: 8000,
          worn: true,
          mustEquip: true
        }
      ],
      habits: {
        scannedLines: 5000,
        petLines: 100,
        songLines: 0,
        meleeCounts: [
          { verb: 'frenzy', count: 500 },
          { verb: 'kick', count: 400 },
          { verb: 'bash', count: 300 }
        ],
        topCasts: [],
        topPairs: [{ first: 'Color Shift', second: 'Mesmerization', count: 6 }],
        topWearOffs: [{ name: "pet's Frenzied Burnout I", count: 12 }],
        stancesUsed: ['berserker'],
        invocationsUsed: ['spellblade']
      }
    })

    assert.ok(recs.some((r) => r.category === 'fix'))
    assert.ok(recs.some((r) => r.category === 'multibind'))
    assert.ok(recs.some((r) => r.category === 'buffs'))
    assert.ok(recs.some((r) => r.category === 'cleanup'))
    assert.ok(recs.some((r) => r.id === 'clicky-chain'))
    assert.ok(recs.some((r) => r.id === 'clicky-invis'))
    assert.ok(recs.some((r) => r.id === 'habit-top-pair'))
  })

  it('builds structured prompts for all 5 coach tasks', () => {
    const snap: CoachSnapshot = {
      characterName: 'Surgg',
      server: 'qeynos',
      iniFile: 'Surgg_qeynos_LO1.ini',
      inventoryAgeIso: '2026-12-23T00:00:00Z',
      worn: [{ slot: 'Hands', name: 'Cobalt Gauntlets +4', tier: 4 }],
      wornStats: { upgradedCount: 1, avgTier: '4.0' },
      clickies: [],
      socials: [],
      loadouts: [],
      habits: {
        scannedLines: 100,
        petLines: 10,
        songLines: 0,
        meleeCounts: [{ verb: 'kick', count: 50 }],
        topCasts: [{ name: 'Mesmerization', count: 10, castTimeMs: 3000 }],
        topPairs: [],
        topWearOffs: [],
        stancesUsed: ['balanced'],
        invocationsUsed: []
      },
      recommendations: [],
      achievements: {
        completedCount: 120,
        totalCount: 500,
        unlockedClasses: ['Shadowknight', 'Shaman'],
        inProgressClasses: [{ cls: 'Enchanter', done: 4, total: 6, missing: ['Amulet of Void'] }],
        activeProgress: [{ category: 'Slayer: Classic', achievement: 'Gnolls', progress: '50/5000' }]
      },
      questItemsHeld: [
        { item: 'Trakanon Idol', quest: 'Old Sebilis Key', kind: 'key', location: 'General1-Slot1' }
      ],
      recentFights: [
        {
          id: 'f1',
          label: 'a froglok tuk',
          startedAt: 'Wed Dec 23 03:30:00 2026',
          durationSec: 40,
          totalDamage: 12000,
          dps: 300,
          deaths: 0,
          resists: 2,
          topCasts: [{ name: 'Tigir\'s Insects', count: 1 }],
          meleeCounts: [{ verb: 'kick', count: 4 }],
          buffDrops: ['Alacrity']
        }
      ]
    }

    for (const task of ['chat', 'quests', 'macros', 'fight', 'farm', 'alert', 'boss'] as const) {
      const built = buildCoachPrompt(snap, {
        task,
        bossName: 'Trakanon',
        bossZone: 'Old Sebilis',
        questFocus: 'Kunark Keys & Epics'
      })
      assert.ok(built.system.length > 40)
      assert.ok(built.user.includes('Surgg@qeynos'))
      assert.ok(built.fullCopyText.includes(built.user))
    }
  })
})
