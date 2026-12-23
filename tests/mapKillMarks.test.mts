import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanseKillMarksOlderThan,
  cleanseTrashKillMarks,
  isLikelyNamedKill,
  nextKillMarksMode,
  parseKillLogLine,
  recordKillMark,
  removeKillMark,
  visibleKillMarks,
  type KillMark
} from '../src/renderer/src/features/maps/mapKillMarks'
import { applyCrawlModePreset, DEFAULT_MAP3D_PREFS } from '../src/renderer/src/features/maps/map3dPrefs'

describe('parseKillLogLine & isLikelyNamedKill', () => {
  it('parses player and group kill lines from real EQ Legends format', () => {
    const k1 = parseKillLogLine('[Wed Dec 23 14:10:02 2026] You have slain crypt caretaker!')
    assert.deepEqual(k1, { name: 'crypt caretaker', isNamed: true })

    const k2 = parseKillLogLine('[Wed Dec 23 14:11:15 2026] You have slain froglok dar knight!')
    assert.deepEqual(k2, { name: 'froglok dar knight', isNamed: false })

    const k3 = parseKillLogLine('[Wed Dec 23 14:12:40 2026] Arch Duke Latol has been slain by Surgg!')
    assert.deepEqual(k3, { name: 'Arch Duke Latol', isNamed: true })
  })

  it('ignores player deaths, mob pets, and non-kill lines', () => {
    assert.equal(parseKillLogLine('[Wed Dec 23 14:13:01 2026] You have been slain by froglok bok knight!'), null)
    assert.equal(parseKillLogLine('[Wed Dec 23 14:13:05 2026] You have slain froglok bok knight pet!'), null)
    assert.equal(parseKillLogLine('[Wed Dec 23 14:13:09 2026] Your Location is 120.50, -45.25, 10.00'), null)
  })

  it('distinguishes named spawns from generic trash', () => {
    assert.equal(isLikelyNamedKill('Arch Duke Latol'), true)
    assert.equal(isLikelyNamedKill('crypt caretaker'), true)
    assert.equal(isLikelyNamedKill('a goblin slavedriver'), false)
    assert.equal(isLikelyNamedKill('an ancient wyvern'), false)
    assert.equal(isLikelyNamedKill('dar ghoul knight'), false)
    assert.equal(isLikelyNamedKill('sarnak legionnaire'), false)
  })
})

describe('recordKillMark clustering & deduplication', () => {
  it('clusters repeat kills of the same mob within 34 units and separates distant kills', () => {
    const locA = { ns: 100, ew: 200, z: 10 }
    const locNear = { ns: 112, ew: 210, z: 14 }
    const locFar = { ns: 300, ew: 500, z: 10 }

    let marks: KillMark[] = []
    marks = recordKillMark({
      prev: marks,
      kill: { name: 'crypt caretaker', isNamed: true },
      loc: locA,
      nowMs: 1_000,
      logTs: 1_000,
      inCrawl: true
    })
    assert.equal(marks.length, 1)
    assert.equal(marks[0].count, 1)
    assert.equal(marks[0].inCrawl, true)

    // Repeat kill nearby at a later timestamp clusters into count=2.
    marks = recordKillMark({
      prev: marks,
      kill: { name: 'crypt caretaker', isNamed: true },
      loc: locNear,
      nowMs: 60_000,
      logTs: 60_000,
      inCrawl: true
    })
    assert.equal(marks.length, 1)
    assert.equal(marks[0].count, 2)
    assert.equal(marks[0].lastTs, 60_000)

    // Distant kill of the same mob name stays a distinct spawn mark.
    marks = recordKillMark({
      prev: marks,
      kill: { name: 'crypt caretaker', isNamed: true },
      loc: locFar,
      nowMs: 120_000,
      logTs: 120_000,
      inCrawl: false
    })
    assert.equal(marks.length, 2)
    assert.equal(marks[1].count, 1)
  })

  it('deduplicates identical log timestamps broadcast to both Maps tab and 3D Overlay', () => {
    const loc = { ns: 50, ew: -80, z: 0 }
    const first = recordKillMark({
      prev: [],
      kill: { name: 'Arch Duke Latol', isNamed: true },
      loc,
      nowMs: 10_000,
      logTs: 9_900,
      inCrawl: true
    })
    const dup = recordKillMark({
      prev: first,
      kill: { name: 'Arch Duke Latol', isNamed: true },
      loc,
      nowMs: 10_250,
      logTs: 9_900,
      inCrawl: true
    })
    assert.equal(dup, first)
    assert.equal(dup[0].count, 1)
  })
})

describe('visibility, cleansing, and crawl preset', () => {
  it('filters by mode and cleanses by type, age, or single id', () => {
    const loc = { ns: 0, ew: 0, z: 0 }
    let marks = recordKillMark({
      prev: [],
      kill: { name: 'Arch Duke Latol', isNamed: true },
      loc,
      nowMs: 1_000,
      logTs: 1_000,
      inCrawl: true
    })
    marks = recordKillMark({
      prev: marks,
      kill: { name: 'froglok dar knight', isNamed: false },
      loc: { ns: 80, ew: 0, z: 0 },
      nowMs: 5_000_000,
      logTs: 5_000_000,
      inCrawl: true
    })

    assert.equal(visibleKillMarks(marks, 'off').length, 0)
    assert.equal(visibleKillMarks(marks, 'named').length, 1)
    assert.equal(visibleKillMarks(marks, 'all').length, 2)

    assert.equal(cleanseTrashKillMarks(marks).length, 1)
    assert.equal(cleanseTrashKillMarks(marks)[0].name, 'Arch Duke Latol')

    const recent = cleanseKillMarksOlderThan(marks, 3_600_000, 5_100_000)
    assert.equal(recent.length, 1)
    assert.equal(recent[0].name, 'froglok dar knight')

    const removed = removeKillMark(marks, marks[0].id)
    assert.equal(removed.length, 1)
    assert.equal(removed[0].name, 'froglok dar knight')

    assert.equal(nextKillMarksMode('off'), 'named')
    assert.equal(nextKillMarksMode('named'), 'all')
    assert.equal(nextKillMarksMode('all'), 'off')
  })

  it('enables kill marks when Crawl Mode turns on from off, and preserves named mode', () => {
    const activated = applyCrawlModePreset(DEFAULT_MAP3D_PREFS, true)
    assert.equal(activated.killMarksMode, 'all')

    const keepNamed = applyCrawlModePreset({ ...DEFAULT_MAP3D_PREFS, killMarksMode: 'named' }, true)
    assert.equal(keepNamed.killMarksMode, 'named')
  })
})
