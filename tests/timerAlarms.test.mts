import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { RespawnRow } from '../src/shared/respawn'
import {
  ALARM_FIRE_WINDOW_MS,
  DEFAULT_TIMER_ALARM_PREFS,
  alarmCycleKey,
  detectDueAlarms,
  normalizeTimerAlarmPrefs,
  toggleMutedMobKey,
  type TimerAlarmPrefs
} from '../src/renderer/src/features/timers/timerAlarms'

function makeRow(over: Partial<RespawnRow> = {}): RespawnRow {
  return {
    id: 'sebilis::a froglok bok knight',
    key: 'a froglok bok knight',
    display: 'a froglok bok knight',
    zone: 'Old Sebilis',
    baseTs: 1_000_000,
    basis: 'death',
    estimateMs: 180_000,
    source: 'wiki',
    samples: 0,
    kills: 1,
    ...over
  }
}

function enabledPrefs(over: Partial<TimerAlarmPrefs> = {}): TimerAlarmPrefs {
  return { ...DEFAULT_TIMER_ALARM_PREFS, enabled: true, ...over }
}

describe('respawn timer alarm detector', () => {
  it('fires once when a running timer crosses due and suppresses duplicate rings', () => {
    const row = makeRow()
    const fired = new Set<string>()
    const prefs = enabledPrefs({ leadSec: 0 })

    // 1 second before due -> silent
    assert.equal(
      detectDueAlarms({
        rows: [row],
        currentZone: 'Old Sebilis',
        nowMs: row.baseTs + 179_000,
        prefs,
        alreadyFired: fired
      }).length,
      0
    )

    // 1 second past due -> fires once
    const hits = detectDueAlarms({
      rows: [row],
      currentZone: 'Old Sebilis',
      nowMs: row.baseTs + 181_000,
      prefs,
      alreadyFired: fired
    })
    assert.equal(hits.length, 1)
    assert.equal(hits[0].message, 'a froglok bok knight respawn due')
    fired.add(hits[0].cycleKey)

    // Next tick on same cycle -> silent
    assert.equal(
      detectDueAlarms({
        rows: [row],
        currentZone: 'Old Sebilis',
        nowMs: row.baseTs + 182_000,
        prefs,
        alreadyFired: fired
      }).length,
      0
    )

    // Next death (new baseTs) -> re-arms automatically
    const nextCycle = makeRow({ baseTs: row.baseTs + 200_000 })
    const secondHits = detectDueAlarms({
      rows: [nextCycle],
      currentZone: 'Old Sebilis',
      nowMs: nextCycle.baseTs + 180_500,
      prefs,
      alreadyFired: fired
    })
    assert.equal(secondHits.length, 1)
    assert.notEqual(secondHits[0].cycleKey, alarmCycleKey(row, 0))
  })

  it('supports early-warning lead times and avoids blasting cold-start overdue rows', () => {
    const row = makeRow()
    const prefs = enabledPrefs({ leadSec: 30 })

    // 30s before due -> rings early warning
    const early = detectDueAlarms({
      rows: [row],
      currentZone: 'Old Sebilis',
      nowMs: row.baseTs + 150_500,
      prefs,
      alreadyFired: new Set()
    })
    assert.equal(early.length, 1)
    assert.equal(early[0].message, 'a froglok bok knight respawn due in 30 seconds')

    // More than ALARM_FIRE_WINDOW_MS past threshold -> silent (cold start guard)
    const oldOverdue = detectDueAlarms({
      rows: [row],
      currentZone: 'Old Sebilis',
      nowMs: row.baseTs + 150_000 + ALARM_FIRE_WINDOW_MS + 1_000,
      prefs,
      alreadyFired: new Set()
    })
    assert.equal(oldOverdue.length, 0)
  })

  it('respects zone scope, per-mob mute, seen state, and disabled master switch', () => {
    const row = makeRow()
    const dueNow = row.baseTs + 181_000

    assert.equal(
      detectDueAlarms({
        rows: [row],
        currentZone: 'Old Sebilis',
        nowMs: dueNow,
        prefs: enabledPrefs({ enabled: false }),
        alreadyFired: new Set()
      }).length,
      0
    )

    // Different zone blocked when currentZoneOnly is true, allowed when false
    assert.equal(
      detectDueAlarms({
        rows: [row],
        currentZone: 'Karnor\'s Castle',
        nowMs: dueNow,
        prefs: enabledPrefs({ currentZoneOnly: true }),
        alreadyFired: new Set()
      }).length,
      0
    )
    assert.equal(
      detectDueAlarms({
        rows: [row],
        currentZone: 'Karnor\'s Castle',
        nowMs: dueNow,
        prefs: enabledPrefs({ currentZoneOnly: false }),
        alreadyFired: new Set()
      }).length,
      1
    )

    // Muted mob is silent
    const muted = toggleMutedMobKey(enabledPrefs(), row.key)
    assert.equal(
      detectDueAlarms({
        rows: [row],
        currentZone: 'Old Sebilis',
        nowMs: dueNow,
        prefs: muted,
        alreadyFired: new Set()
      }).length,
      0
    )

    // Confirmed UP (live sighting) BEFORE countdown due fires immediately, once per spawn
    const earlyPop = makeRow({ seenTs: row.baseTs + 60_000, seenVia: 'combat' })
    const fired = new Set<string>()
    const seenHits = detectDueAlarms({
      rows: [earlyPop],
      currentZone: 'Old Sebilis',
      nowMs: row.baseTs + 61_000,
      prefs: enabledPrefs(),
      alreadyFired: fired
    })
    assert.equal(seenHits.length, 1)
    assert.equal(seenHits[0].kind, 'seen')
    assert.equal(seenHits[0].message, 'a froglok bok knight is up')
    fired.add(seenHits[0].cycleKey)

    // Repeated combat lines on the same spawn do not spam
    const repeatedHit = makeRow({ seenTs: row.baseTs + 63_000, seenVia: 'combat' })
    assert.equal(
      detectDueAlarms({
        rows: [repeatedHit],
        currentZone: 'Old Sebilis',
        nowMs: row.baseTs + 64_000,
        prefs: enabledPrefs(),
        alreadyFired: fired
      }).length,
      0
    )

    // Old sighting on cold start (> ALARM_FIRE_WINDOW_MS ago) stays silent
    assert.equal(
      detectDueAlarms({
        rows: [earlyPop],
        currentZone: 'Old Sebilis',
        nowMs: row.baseTs + 60_000 + ALARM_FIRE_WINDOW_MS + 1_000,
        prefs: enabledPrefs(),
        alreadyFired: new Set()
      }).length,
      0
    )

    // Confirmed UP also fires for a watched mob with NO duration estimate yet
    const noEstimateRow = makeRow({
      estimateMs: undefined,
      source: 'none',
      seenTs: row.baseTs + 50_000,
      seenVia: 'consider'
    })
    const noEstHits = detectDueAlarms({
      rows: [noEstimateRow],
      currentZone: 'Old Sebilis',
      nowMs: row.baseTs + 51_000,
      prefs: enabledPrefs(),
      alreadyFired: new Set()
    })
    assert.equal(noEstHits.length, 1)
    assert.equal(noEstHits[0].kind, 'seen')
  })

  it('normalizes malformed prefs safely', () => {
    const clean = normalizeTimerAlarmPrefs({
      enabled: true,
      tone: 'invalid',
      leadSec: 999,
      volume: 5,
      currentZoneOnly: false,
      mutedKeys: [' A Mob ', 'a mob', 123]
    })
    assert.equal(clean.enabled, true)
    assert.equal(clean.tone, 'chime')
    assert.equal(clean.leadSec, 0)
    assert.equal(clean.volume, 1)
    assert.equal(clean.currentZoneOnly, false)
    assert.deepEqual(clean.mutedKeys, ['a mob'])
  })
})
