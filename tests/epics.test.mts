// Kunark Epic 1.0 & Dungeon Key Quest tracker model tests (src/shared/epics.ts).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeEpicProgress,
  epicCheckKey,
  epicItemKey,
  filterEpics,
  type EpicQuest
} from '../src/shared/epics'

const BARD_EPIC: EpicQuest = {
  id: 'epic:brd',
  kind: 'epic',
  cls: 'BRD',
  className: 'Bard',
  name: 'Bard Epic Quest',
  page: 'Bard Epic Quest',
  reward: 'Singing Short Sword',
  startZone: 'Dreadlands',
  zones: ['Dreadlands', 'Old Sebilis'],
  items: [
    { name: 'Red Dragon Scales' },
    { name: 'White Dragon Scales' },
    { name: 'Kedge Backbone' }
  ]
}

const SEBILIS_KEY: EpicQuest = {
  id: 'key:sebilis',
  kind: 'key',
  name: 'Key to Old Sebilis',
  page: "Sebilis and Veeshan's Peak Key Quest",
  reward: 'Trakanon Idol',
  zones: ["Trakanon's Teeth", 'Old Sebilis'],
  items: [{ name: 'Froglok Hunter Medallion' }, { name: 'Froglok Forager Medallion' }]
}

test('epicItemKey strips +N item tier suffixes and lowercases', () => {
  assert.equal(epicItemKey('Singing Short Sword +4'), 'singing short sword')
  assert.equal(epicItemKey('Red Dragon Scales'), 'red dragon scales')
})

test('computeEpicProgress tracks held items, manual check-offs, and owned reward', () => {
  const checked = new Set([epicCheckKey(BARD_EPIC.id, 'Kedge Backbone')])
  const progress = computeEpicProgress(BARD_EPIC, { 'red dragon scales': 1 }, checked)
  assert.equal(progress.haveCount, 2)
  assert.equal(progress.totalCount, 3)
  assert.equal(progress.ownedReward, false)
  assert.equal(progress.pct, 67)
  assert.equal(progress.items[0].done, true)
  assert.equal(progress.items[1].done, false)
  assert.equal(progress.items[2].done, true)

  const owned = computeEpicProgress(BARD_EPIC, { 'singing short sword': 1 }, new Set())
  assert.equal(owned.ownedReward, true)
  assert.equal(owned.haveCount, 3)
  assert.equal(owned.pct, 100)
})

test('filterEpics orders active loadout epics first, then keys, then remaining epics', () => {
  const rows = [
    computeEpicProgress(SEBILIS_KEY, {}, new Set()),
    computeEpicProgress(BARD_EPIC, {}, new Set())
  ]
  const ordered = filterEpics(rows, {
    kind: 'all',
    query: '',
    loadoutOnly: false,
    loadoutClasses: ['BRD']
  })
  assert.deepEqual(
    ordered.map((r) => r.quest.id),
    ['epic:brd', 'key:sebilis']
  )

  const keysOnly = filterEpics(rows, {
    kind: 'key',
    query: '',
    loadoutOnly: false,
    loadoutClasses: ['BRD']
  })
  assert.deepEqual(
    keysOnly.map((r) => r.quest.id),
    ['key:sebilis']
  )

  const byQuery = filterEpics(rows, {
    kind: 'all',
    query: 'trakanon',
    loadoutOnly: false,
    loadoutClasses: []
  })
  assert.deepEqual(
    byQuery.map((r) => r.quest.id),
    ['key:sebilis']
  )
})
