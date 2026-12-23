import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyLogLineToMission,
  formatMissionElapsed,
  trackerRatePerHour
} from '../src/shared/missions/matcher.ts'
import { parseMissionDraftJson } from '../src/shared/missions/validate.ts'
import type { Mission } from '../src/shared/missions/types.ts'
import { buildZoneMobCards, detectMentionedZone } from '../src/main/missions/zoneHunt.ts'
import { findMatchingWalkthroughs } from '../src/main/missions/walkthroughs.ts'
import { buildOfflineTravelPlan, extractCurrentZoneFromLines } from '../src/main/missions/travelPure.ts'
import {
  filterSpellsForLoadout,
  inferExclusiveClassesFromRecentCasts
} from '../src/main/coach/loadoutPure.ts'
import { spellClassIndex } from '../src/main/data/spellClasses.ts'

describe('Mission Builder live matcher, zone hunt, and walkthroughs', () => {
  it('tracks real EQL Dungeon Crawls, Motes, Refunds, and auto-checks looted epic items', () => {
    let m: Mission = {
      id: 'm-test',
      title: 'Mines of Nurga Dungeon Crawls',
      summary: 'Farm crawls & motes',
      kind: 'crawl',
      status: 'active',
      zone: 'Mines of Nurga',
      startedAt: 1000,
      elapsedMs: 1_800_000,
      trackers: [
        { id: 'c', label: 'Crawls Completed', kind: 'crawl', count: 0, showRatePerHour: true },
        { id: 'm', label: 'Motes Earned', kind: 'mote', count: 0, showRatePerHour: true },
        { id: 'r', label: 'Instance Refunds', kind: 'refund', count: 0 }
      ],
      steps: [
        {
          id: 's1',
          title: 'Loot The Idol',
          zone: 'Lower Guk',
          requiredItems: ['The Idol'],
          done: false
        }
      ],
      mobCards: [
        {
          id: 'mc1',
          mobName: 'Raster of Guk',
          zone: 'Lower Guk',
          why: 'Monk epic piece',
          drops: [{ name: 'The Idol' }]
        }
      ],
      lootedItems: [],
      promptUsed: 'Nurga crawls'
    }

    m = applyLogLineToMission(
      m,
      '[Wed Dec 23 03:10:00 2026] You have completed the Dungeon Crawl and earned reward loot!'
    )
    m = applyLogLineToMission(
      m,
      "[Wed Dec 23 03:10:02 2026] --You have looted a Mote of Major Potential from a goblin stonechanter's corpse.--"
    )
    m = applyLogLineToMission(
      m,
      '[Wed Dec 23 03:10:05 2026] You earned a refund of your instance charge.'
    )
    m = applyLogLineToMission(
      m,
      "[Wed Dec 23 03:12:00 2026] --You have looted a The Idol from Raster of Guk's corpse.--"
    )

    assert.equal(m.trackers[0].count, 1)
    assert.equal(m.trackers[1].count, 1)
    assert.equal(m.trackers[1].breakdown?.['Mote of Major Potential'], 1)
    assert.equal(m.trackers[2].count, 1)
    assert.equal(m.steps[0].done, true)
    assert.equal(m.steps[0].autoCompleted, true)
    assert.equal(m.mobCards[0].drops[0].lootedInSession, true)

    // Completed mission ignores further lines.
    const ended: Mission = { ...m, status: 'completed' }
    const after = applyLogLineToMission(
      ended,
      '[Wed Dec 23 03:20:00 2026] You have completed the Dungeon Crawl and earned reward loot!'
    )
    assert.equal(after, ended)

    assert.equal(trackerRatePerHour(10, 1_800_000), 20)
    assert.equal(formatMissionElapsed(3_725_000), '1h 02m')
  })

  it('validates AI-authored Mission JSON with trackers, steps, and mobTargets', () => {
    const res = parseMissionDraftJson(
      '```json\n{"title":"WAR + MNK Epics","summary":"Combined route","kind":"quest","trackers":[{"label":"Motes","kind":"mote"}],"steps":[{"title":"Hail Tomekeeper Danl","questTag":"MNK Epic","zone":"Erudin","npc":"Tomekeeper Danl","dialog":"What robe?"}],"mobTargets":[{"mobName":"Raster of Guk","zone":"Lower Guk","why":"Drops The Idol","dropNames":["The Idol"]}]}\n```'
    )
    assert.equal(res.ok, true)
    if (res.ok) {
      assert.equal(res.draft.steps.length, 1)
      assert.equal(res.draft.steps[0].dialog, 'What robe?')
      assert.equal(res.draft.mobTargets.length, 1)
    }
  })

  it('detects zones, builds verified Old Sebilis mob cards, and loads bundled walkthroughs', () => {
    assert.equal(detectMentionedZone('I am planning on going to Nurga to farm dungeon crawls'), 'Mines of Nurga')
    assert.equal(detectMentionedZone('going to sebilis for upgrades'), 'Old Sebilis')

    const sebCards = buildZoneMobCards('Old Sebilis', new Map(), new Set(), 8)
    assert.ok(sebCards.length >= 3, 'Expected verified Old Sebilis mob cards from mobs.json')

    const wt = findMatchingWalkthroughs('I want to complete the warrior and monk epic weapons')
    assert.equal(wt.length, 2)
    assert.ok(wt.some((w) => w.cls === 'WAR' && w.excerpt.length > 500))
    assert.ok(wt.some((w) => w.cls === 'MNK' && w.excerpt.length > 500))
  })

  it('extracts current zone ignoring bind notices and builds Wizard/Druid port-aware routes', () => {
    const z = extractCurrentZoneFromLines([
      '[Wed Dec 23 04:10:00 2026] You have entered The Ruins of Sebilis 4 (Refined).',
      '[Wed Dec 23 04:11:00 2026] You have entered an area where Bind Affinity is allowed.'
    ])
    assert.equal(z.currentZone, 'The Ruins of Sebilis')
    assert.equal(z.inInstance, true)

    const druidPlan = buildOfflineTravelPlan(
      {
        currentZone: 'The Ruins of Sebilis',
        inInstance: true,
        activeLoadoutClasses: ['DRU', 'MNK', 'BRD'],
        loadoutProvenance: 'who',
        hasDruidPorts: true,
        hasWizardPorts: false,
        altLoadoutPortClasses: [],
        detectedPortSpells: ['Ring of the Combines'],
        travelClickies: [],
        unlockedPortClasses: ['Druid']
      },
      'Mines of Nurga'
    )
    assert.ok(druidPlan)
    assert.equal(druidPlan.fromZone, 'The Ruins of Sebilis')
    assert.equal(druidPlan.toZone, 'Mines of Nurga')
    assert.ok(druidPlan.portsUsed[0].includes('Ring of the Combines'))
    assert.ok(druidPlan.notes?.includes('instance'))

    const wizPlan = buildOfflineTravelPlan(
      {
        currentZone: 'West Freeport',
        inInstance: false,
        activeLoadoutClasses: ['WIZ', 'ENC', 'CLR'],
        loadoutProvenance: 'user',
        hasDruidPorts: false,
        hasWizardPorts: true,
        altLoadoutPortClasses: [],
        detectedPortSpells: ['Emerald Portal'],
        travelClickies: [],
        unlockedPortClasses: ['Wizard']
      },
      'Old Sebilis'
    )
    assert.ok(wizPlan)
    assert.ok(wizPlan.portsUsed[0].includes('Emerald Portal'))

    const nonPortPlan = buildOfflineTravelPlan(
      {
        currentZone: 'The Ruins of Sebilis',
        inInstance: true,
        activeLoadoutClasses: ['SHM', 'SHD', 'WAR'],
        loadoutProvenance: 'inferred',
        hasDruidPorts: false,
        hasWizardPorts: false,
        altLoadoutPortClasses: ['DRU'],
        detectedPortSpells: [],
        travelClickies: [],
        unlockedPortClasses: []
      },
      'Skyfire Mountains'
    )
    assert.ok(nonPortPlan)
    assert.equal(nonPortPlan.portsUsed.length, 0)
    assert.ok(nonPortPlan.notes?.includes('alt DRU loadout'))

    const idx = spellClassIndex()
    const inferred = inferExclusiveClassesFromRecentCasts(
      ['Avatar X', 'Shroud of Pain', 'Vampiric Embrace VII', 'Bane of Nife VII'],
      idx
    )
    assert.ok(inferred.includes('SHM'))
    assert.ok(inferred.includes('SHD'))

    const filtered = filterSpellsForLoadout(
      ['Avatar X', 'Vampiric Embrace VII', 'Shroud of Pain', 'Ring of the Combines', 'Circle of Toxxulia'],
      ['SHM', 'SHD', 'WAR'],
      idx
    )
    assert.ok(filtered.validSpells.includes('Avatar X'))
    assert.ok(filtered.validSpells.includes('Vampiric Embrace VII'))
    assert.ok(filtered.validSpells.includes('Shroud of Pain'))
    assert.ok(!filtered.validSpells.includes('Ring of the Combines'))
    assert.ok(!filtered.validSpells.includes('Circle of Toxxulia'))
    assert.equal(filtered.filteredOutCount, 2)

    const parsed = parseMissionDraftJson(
      '```json\n{"title":"Nurga","summary":"Farm","kind":"crawl","zone":"Mines of Nurga","travelPlan":{"fromZone":"The Ruins of Sebilis","toZone":"Mines of Nurga","portsUsed":["Ring of the Combines"],"legs":["Port to Dreadlands","Run west to Frontier Mountains"]},"trackers":[{"label":"Crawls","kind":"crawl"}]}\n```'
    )
    assert.equal(parsed.ok, true)
    if (parsed.ok) {
      assert.equal(parsed.draft.travelPlan?.legs.length, 2)
      assert.equal(parsed.draft.travelPlan?.portsUsed[0], 'Ring of the Combines')
    }
  })
})
