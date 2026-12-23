import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import itemsJson from '../src/main/data/items.json' with { type: 'json' }
import { buildItemDbIndex, type ItemDbFile } from '../src/main/itemsDb.ts'
import { buildEraDerivations } from '../src/main/planner/eraDerive.ts'
import {
  auditInventoryItems,
  classifyItemEra,
  evaluateLootedItem
} from '../src/main/lootAuditPure.ts'
import {
  formatLiveLootAlertText,
  parseLootedItemFromRawLine
} from '../src/shared/lootAudit.ts'
import type { InventoryDump } from '../src/shared/outputs/inventory.ts'

const file = itemsJson as unknown as ItemDbFile
const catalog = {
  items: buildItemDbIndex(file),
  derivations: buildEraDerivations(file)
}

describe('Out-of-Era & Duplicate Loot Audit', () => {
  it('flags Velious out-of-era quest items and dead quest drops from items.json', () => {
    const velious = classifyItemEra("100' of Waterproofed Rope", catalog)
    assert.equal(velious.outOfEra, true)
    assert.ok(velious.reason?.toLowerCase().includes('velious'))

    const dead = classifyItemEra('Aqua Goblin Foot', catalog)
    assert.equal(dead.deadQuest, true)
    assert.equal(dead.outOfEra, false)
  })

  it('audits bags/hoard for duplicates while ignoring paired dual-wield slots and stackable motes', () => {
    const dump: InventoryDump = {
      items: [
        { location: 'Hoard 10', name: 'Power of Wind', id: 1, count: 1, slots: 0 },
        { location: 'Hoard 24', name: 'Power of Wind', id: 1, count: 1, slots: 0 },
        { location: 'Primary', name: 'Claw of the Savage Spirit +5', id: 2, count: 1, slots: 0 },
        { location: 'Secondary', name: 'Claw of the Savage Spirit +5', id: 2, count: 1, slots: 0 },
        { location: 'General1-Slot1', name: 'Mote of Major Potential', id: 3, count: 20, slots: 0 },
        { location: 'General1-Slot2', name: 'Mote of Major Potential', id: 3, count: 15, slots: 0 },
        { location: 'General2-Slot1', name: "100' of Waterproofed Rope", id: 4, count: 1, slots: 0 }
      ]
    }
    const summary = auditInventoryItems(dump, '2026-12-23T00:00:00Z', catalog)
    assert.equal(summary.duplicateItems.length, 1)
    assert.equal(summary.duplicateItems[0].itemName, 'Power of Wind')
    assert.equal(summary.duplicateItems[0].duplicateCount, 2)
    assert.equal(summary.outOfEraItems.length, 1)
    assert.equal(summary.outOfEraItems[0].itemName, "100' of Waterproofed Rope")
  })

  it('evaluates live loot lines for duplicates (inventory + in-session) and out-of-era items', () => {
    const parsed = parseLootedItemFromRawLine(
      "[Wed Dec 23 05:10:00 2026] --You have looted a Power of Wind from a spirit's corpse.--"
    )
    assert.deepEqual(parsed, { item: 'Power of Wind', qty: 1 })

    const dump: InventoryDump = {
      items: [{ location: 'Hoard 16', name: 'Power of Wind', id: 1, count: 1, slots: 0 }]
    }
    const dup = evaluateLootedItem('Power of Wind', dump, new Map(), catalog)
    assert.ok(dup)
    assert.ok(dup.flags.includes('duplicate'))
    assert.equal(dup.duplicateCount, 2)
    assert.ok(formatLiveLootAlertText(dup).includes('DUPLICATE x2'))

    const secondInSession = evaluateLootedItem(
      'Cobalt Gauntlets',
      null,
      new Map([['cobalt gauntlets', 1]]),
      catalog
    )
    assert.ok(secondInSession)
    assert.ok(secondInSession.flags.includes('duplicate'))

    const vel = evaluateLootedItem("100' of Waterproofed Rope", null, new Map(), catalog)
    assert.ok(vel)
    assert.ok(vel.flags.includes('out-of-era'))
    assert.ok(formatLiveLootAlertText(vel).includes('OUT OF ERA'))
  })
})
