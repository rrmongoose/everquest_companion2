import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanseKillMarksOlderThan,
  cleanseNonRareKillMarks,
  cleanseTrashKillMarks,
  isLikelyNamedKill,
  nextKillMarksMode,
  parseConLogLine,
  parseKillLogLine,
  promoteRareKillMarks,
  recordKillMark,
  removeKillMark,
  visibleKillMarks,
  type KillMark
} from '../src/renderer/src/features/maps/mapKillMarks'
import { applyCrawlModePreset, DEFAULT_MAP3D_PREFS } from '../src/renderer/src/features/maps/map3dPrefs'

describe('parseConLogLine (Rare Creature detection)', () => {
  it('detects real EQ Legends Rare Creature con lines including article-prefixed mobs', () => {
    const c1 = parseConLogLine(
      '[Wed Dec 23 17:39:47 2026] A necrosis scarab - a rare creature - scowls at you, ready to attack -- it appears to be quite formidable. (Lvl: 53)'
    )
    assert.deepEqual(c1, { name: 'A necrosis scarab', isRare: true, level: 53 })

    const c2 = parseConLogLine(
      '[Tue Dec 22 17:52:38 2026] Spectral turnkey - a rare creature - scowls at you, ready to attack -- looks kind of dangerous. (Lvl: 47)'
    )
    assert.deepEqual(c2, { name: 'Spectral turnkey', isRare: true, level: 47 })

    const c3 = parseConLogLine(
      '[Tue Dec 22 21:01:38 2026] Skeletal berserker - a rare creature - scowls at you, ready to attack -- what would you like your tombstone to say? (Lvl: 48)'
    )
    assert.deepEqual(c3, { name: 'Skeletal berserker', isRare: true, level: 48 })

    const c4 = parseConLogLine(
      '[Wed Dec 23 05:19:26 2026] Arch Duke Latol - a rare creature - scowls at you, ready to attack -- looks like quite a gamble. (Lvl: 55)'
    )
    assert.deepEqual(c4, { name: 'Arch Duke Latol', isRare: true, level: 55 })
  })

  it('parses regular non-rare cons and ignores non-con lines', () => {
    const normal = parseConLogLine(
      '[Wed Dec 23 14:00:00 2026] A froglok gaz knight regards you indifferently -- looks quite risky, but might be worth a try. (Lvl: 18)'
    )
    assert.deepEqual(normal, { name: 'A froglok gaz knight', isRare: false, level: 18 })
    assert.equal(parseConLogLine('[Wed Dec 23 14:00:01 2026] You have slain a necrosis scarab!'), null)
  })
})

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

describe('recordKillMark clustering, Rare promotion & deduplication', () => {
  it('promotes article-prefixed mobs to Rare + Named when confirmed via Rare Creature con', () => {
    const kill = parseKillLogLine('[Wed Dec 23 14:01:44 2026] You have slain a necrosis scarab!')
    assert.ok(kill)
    assert.equal(kill.isNamed, false)

    const marked = recordKillMark({
      prev: [],
      kill,
      loc: { ns: 100, ew: -50, z: -20 },
      nowMs: 1_000,
      logTs: 1_000,
      inCrawl: true,
      confirmedRare: true
    })
    assert.equal(marked[0].isRare, true)
    assert.equal(marked[0].isNamed, true)
    assert.equal(visibleKillMarks(marked, 'rare').length, 1)
    assert.equal(cleanseTrashKillMarks(marked).length, 1)
  })

  it('retroactively promotes an existing zone kill mark when the mob is later conned as rare', () => {
    const unconfirmed = recordKillMark({
      prev: [],
      kill: { name: 'a necrosis scarab', isNamed: false },
      loc: { ns: 100, ew: -50, z: -20 },
      nowMs: 1_000,
      logTs: 1_000,
      inCrawl: true
    })
    assert.equal(unconfirmed[0].isRare, false)
    assert.equal(unconfirmed[0].isNamed, false)

    const promoted = promoteRareKillMarks(unconfirmed, 'A necrosis scarab')
    assert.equal(promoted[0].isRare, true)
    assert.equal(promoted[0].isNamed, true)
    // Promoting again is a no-op returning the same array reference.
    assert.equal(promoteRareKillMarks(promoted, 'A necrosis scarab'), promoted)
  })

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
  it('filters by mode and cleanses by rare, named, age, or single id', () => {
    const loc = { ns: 0, ew: 0, z: 0 }
    let marks = recordKillMark({
      prev: [],
      kill: { name: 'a necrosis scarab', isNamed: false },
      loc,
      nowMs: 1_000,
      logTs: 1_000,
      inCrawl: true,
      confirmedRare: true
    })
    marks = recordKillMark({
      prev: marks,
      kill: { name: 'Arch Duke Latol', isNamed: true },
      loc: { ns: 40, ew: 0, z: 0 },
      nowMs: 2_000,
      logTs: 2_000,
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
    assert.equal(visibleKillMarks(marks, 'rare').length, 1)
    assert.equal(visibleKillMarks(marks, 'named').length, 2)
    assert.equal(visibleKillMarks(marks, 'all').length, 3)

    assert.equal(cleanseNonRareKillMarks(marks).length, 1)
    assert.equal(cleanseNonRareKillMarks(marks)[0].name, 'a necrosis scarab')

    assert.equal(cleanseTrashKillMarks(marks).length, 2)

    const recent = cleanseKillMarksOlderThan(marks, 3_600_000, 5_100_000)
    assert.equal(recent.length, 1)
    assert.equal(recent[0].name, 'froglok dar knight')

    const removed = removeKillMark(marks, marks[0].id)
    assert.equal(removed.length, 2)

    assert.equal(nextKillMarksMode('off'), 'rare')
    assert.equal(nextKillMarksMode('rare'), 'named')
    assert.equal(nextKillMarksMode('named'), 'all')
    assert.equal(nextKillMarksMode('all'), 'off')
  })

  it('enables kill marks when Crawl Mode turns on from off, and preserves rare/named mode', () => {
    const activated = applyCrawlModePreset(DEFAULT_MAP3D_PREFS, true)
    assert.equal(activated.killMarksMode, 'all')

    const keepRare = applyCrawlModePreset({ ...DEFAULT_MAP3D_PREFS, killMarksMode: 'rare' }, true)
    assert.equal(keepRare.killMarksMode, 'rare')
  })
})
