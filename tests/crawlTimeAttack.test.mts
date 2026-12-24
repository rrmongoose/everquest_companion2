import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  EMPTY_ZONE_TA,
  applyCombatToActiveRun,
  computeMobSpawnPct,
  computeRouteDistance,
  createArmedRun,
  finalizeTimedRun,
  findPersonalBest,
  formatRunClock,
  formatSplitDelta,
  formatWayCommand,
  getNextTargetMob,
  importRareKillMarksIntoRoute,
  parsePlayerCombatLine,
  recordRareSplitInRun,
  reorderRoute,
  upsertRouteRare
} from '../src/renderer/src/features/maps/crawlTimeAttack'

describe('Time Attack formatting & /way command', () => {
  it('formats /way in NS, EW, Z order with commas matching EQ Legends /loc', () => {
    assert.equal(formatWayCommand({ ns: 120.4, ew: -45.7, z: 10.2 }), '/way 120, -46, 10')
    assert.equal(formatRunClock(65_400), '1:05.4')
    assert.equal(formatRunClock(3_661_200), '1:01:01.2')
    assert.equal(formatSplitDelta(-14_200), '-0:14.2')
    assert.equal(formatSplitDelta(8_500), '+0:08.5')
  })

  it('parses player melee hits, misses, and spell casts for first-attack trigger & DPS', () => {
    assert.deepEqual(
      parsePlayerCombatLine('[Wed Dec 23 17:48:21 2026] You slash a necrosis scarab for 322 points of damage.'),
      { isAttack: true, damage: 322, spell: null }
    )
    assert.deepEqual(
      parsePlayerCombatLine('[Wed Dec 23 17:48:22 2026] You hit a necrosis scarab for 854 points of magic damage by Drain Soul X.'),
      { isAttack: true, damage: 854, spell: null }
    )
    assert.deepEqual(
      parsePlayerCombatLine('[Wed Dec 23 17:48:22 2026] You try to frenzy on a necrosis scarab, but miss!'),
      { isAttack: true, damage: 0, spell: null }
    )
    assert.deepEqual(
      parsePlayerCombatLine('[Wed Dec 23 17:53:09 2026] You begin casting Drain Soul X.'),
      { isAttack: true, damage: 0, spell: 'Drain Soul X' }
    )
    assert.deepEqual(
      parsePlayerCombatLine('[Wed Dec 23 17:53:10 2026] A necrosis scarab bites YOU for 162 points of damage.'),
      { isAttack: false, damage: 0, spell: null }
    )
  })
})

describe('Route discovery, drag-and-drop reorder, and spawn statistics', () => {
  it('auto-adds discovered rares, preserves custom order on coordinate refresh, and computes distance', () => {
    let route = upsertRouteRare([], 'a necrosis scarab', { ns: 0, ew: 0, z: 0 }, 1_000)
    route = upsertRouteRare(route, 'crypt caretaker', { ns: 100, ew: 0, z: 0 }, 2_000)
    route = upsertRouteRare(route, 'Arch Duke Latol', { ns: 200, ew: 0, z: 0 }, 3_000)
    assert.deepEqual(route.map((m) => m.name), ['a necrosis scarab', 'crypt caretaker', 'Arch Duke Latol'])
    assert.equal(computeRouteDistance(route), 200)

    // Drag-and-drop: move Arch Duke Latol (#3) to #1
    route = reorderRoute(route, 2, 0)
    assert.deepEqual(route.map((m) => m.name), ['Arch Duke Latol', 'a necrosis scarab', 'crypt caretaker'])

    // Refreshing coordinates of an existing rare preserves the user's custom order
    route = upsertRouteRare(route, 'a necrosis scarab', { ns: 10, ew: 5, z: -2 }, 4_000)
    assert.deepEqual(route.map((m) => m.name), ['Arch Duke Latol', 'a necrosis scarab', 'crypt caretaker'])
    assert.equal(route[1].ns, 10)

    // Importing saved rare kill marks adds only missing confirmed rares (ignores trash & duplicates)
    const imported = importRareKillMarksIntoRoute(route, [
      { name: 'a necrosis scarab', ns: 10, ew: 5, z: -2, isRare: true, lastTs: 5_000 },
      { name: 'froglok dar knight', ns: 20, ew: 20, z: 0, isRare: false, lastTs: 6_000 },
      { name: 'Spectral turnkey', ns: 50, ew: -80, z: -10, isRare: true, lastTs: 7_000 }
    ])
    assert.deepEqual(imported.map((m) => m.name), [
      'Arch Duke Latol',
      'a necrosis scarab',
      'crypt caretaker',
      'Spectral turnkey'
    ])
  })
})

describe('Full Time Attack lifecycle, Ghost PB splits, skips, and leaderboard', () => {
  it('starts on first attack, tracks DPS/spells/splits/skips, updates spawn %, and ranks PB fastest first', () => {
    let route = upsertRouteRare([], 'a necrosis scarab', { ns: 0, ew: 0, z: 0 }, 1_000)
    route = upsertRouteRare(route, 'crypt caretaker', { ns: 100, ew: 0, z: 0 }, 2_000)
    let zoneData = { ...EMPTY_ZONE_TA, route }

    // Run 1 (sets PB: 100s total, scarab @ 40s, caretaker skipped)
    let run1 = createArmedRun('sebilis', zoneData.route, 10_000)
    assert.equal(run1.status, 'armed')
    assert.equal(run1.startedAt, null)

    run1 = applyCombatToActiveRun(run1, { isAttack: true, damage: 0, spell: 'Drain Soul X' }, 20_000)
    assert.equal(run1.status, 'running')
    assert.equal(run1.startedAt, 20_000)

    run1 = applyCombatToActiveRun(run1, { isAttack: true, damage: 50_000, spell: null }, 30_000)
    run1 = recordRareSplitInRun(run1, { id: 'a necrosis scarab', name: 'a necrosis scarab' }, null, 60_000)
    assert.equal(run1.splits[0].elapsedMs, 40_000)
    assert.equal(run1.splits[0].deltaVsPbMs, null)

    // Skip optional mob -> next target becomes null
    run1 = { ...run1, skippedIds: ['crypt caretaker'] }
    assert.equal(getNextTargetMob(zoneData.route, run1), null)

    const fin1 = finalizeTimedRun({
      zoneData,
      active: run1,
      completedAt: 120_000,
      character: 'Surgg',
      classCombo: 'SHD/SHM/BER'
    })
    zoneData = fin1.nextData
    assert.equal(fin1.run.durationMs, 100_000)
    assert.equal(fin1.run.dps, 500)
    assert.deepEqual(fin1.run.spellsUsed, [{ name: 'Drain Soul X', count: 1 }])
    assert.deepEqual(fin1.run.skippedMobs, ['crypt caretaker'])
    assert.equal(computeMobSpawnPct(zoneData.route[0], zoneData.runs.length), 100)
    assert.equal(computeMobSpawnPct(zoneData.route[1], zoneData.runs.length), 0)

    // Run 2 (beats PB in 80s! Ghost split on scarab @ 30s -> -10s ahead of PB)
    const pb = findPersonalBest(zoneData.runs)
    assert.ok(pb)
    let run2 = createArmedRun('sebilis', zoneData.route, 200_000)
    run2 = applyCombatToActiveRun(run2, { isAttack: true, damage: 64_000, spell: null }, 210_000)
    run2 = recordRareSplitInRun(run2, { id: 'a necrosis scarab', name: 'a necrosis scarab' }, pb, 240_000)
    assert.equal(run2.splits[0].deltaVsPbMs, -10_000)
    run2 = recordRareSplitInRun(run2, { id: 'crypt caretaker', name: 'crypt caretaker' }, pb, 285_000)

    const fin2 = finalizeTimedRun({
      zoneData,
      active: run2,
      completedAt: 290_000,
      character: 'Surgg',
      classCombo: 'SHD/SHM/BER'
    })
    zoneData = fin2.nextData
    assert.equal(zoneData.runs.length, 2)
    // Leaderboard sorted fastest first (#1 = 80s, #2 = 100s)
    assert.equal(zoneData.runs[0].durationMs, 80_000)
    assert.equal(zoneData.runs[1].durationMs, 100_000)
    // Spawn rate stats across 2 timed runs: scarab 100% (2/2), caretaker 50% (1/2)
    assert.equal(computeMobSpawnPct(zoneData.route[0], zoneData.runs.length), 100)
    assert.equal(computeMobSpawnPct(zoneData.route[1], zoneData.runs.length), 50)
  })
})
