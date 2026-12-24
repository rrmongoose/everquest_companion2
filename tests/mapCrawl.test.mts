import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addExploredLoc,
  clampFogRadius,
  computeFogBounds,
  detectActiveDungeonCrawl,
  exploredFromTrail,
  isNamedMobLabel,
  isPointExplored,
  parseCrawlLogLine,
  resolveFogRadius
} from '../src/renderer/src/features/maps/mapCrawl'
import { mapFromLoc } from '../src/renderer/src/features/maps/mapGeometry'

describe('Dungeon Crawl named-spawn filter', () => {
  it('hides Brewall Hunter, Raid, Roam, and black mob labels', () => {
    assert.equal(isNamedMobLabel({ display: 'Arch Duke Latol (Hunter)', r: 127, g: 64, b: 0 }), true)
    assert.equal(isNamedMobLabel({ display: 'Trakanon (Raid)', r: 240, g: 127, b: 0 }), true)
    assert.equal(isNamedMobLabel({ display: 'Froglok Bog Mystic (Roam)', r: 0, g: 0, b: 0 }), true)
    assert.equal(isNamedMobLabel({ display: 'Tolapumj', r: 0, g: 0, b: 0 }), true)
    assert.equal(isNamedMobLabel({ display: 'Spectral Harbinger', r: 0, g: 0, b: 0 }), true)
  })

  it('keeps zone exits, doors, traps, and room landmarks visible', () => {
    assert.equal(isNamedMobLabel({ display: "to Trakanon's Teeth", r: 255, g: 0, b: 0 }), false)
    assert.equal(isNamedMobLabel({ display: "from Trakanon's Teeth", r: 240, g: 0, b: 0 }), false)
    assert.equal(isNamedMobLabel({ display: 'Disco One', r: 240, g: 240, b: 240 }), false)
    assert.equal(isNamedMobLabel({ display: 'Library', r: 240, g: 240, b: 240 }), false)
    assert.equal(isNamedMobLabel({ display: 'Fake Wall', r: 240, g: 240, b: 0 }), false)
    assert.equal(isNamedMobLabel({ display: 'Locked Door (Picklock 200+)', r: 240, g: 240, b: 0 }), false)
    assert.equal(isNamedMobLabel({ display: 'Underwater Passage', r: 240, g: 240, b: 0 }), false)
    assert.equal(isNamedMobLabel({ display: 'Click Firepot to Open Door', r: 240, g: 240, b: 0 }), false)
  })
})

describe('3D Fog of War spatial exploration & fine-grained radius', () => {
  it('clamps numeric radius to [20, 250] in steps of 5 and migrates legacy presets', () => {
    assert.equal(clampFogRadius(5), 20)
    assert.equal(clampFogRadius(500), 250)
    assert.equal(clampFogRadius(43), 45)
    assert.equal(clampFogRadius('sm'), 55)
    assert.equal(clampFogRadius('md'), 65)
    assert.equal(clampFogRadius('lg'), 140)
    assert.equal(resolveFogRadius(65).zHalfHeight, 23)
  })

  it('reveals tight nearby geometry on the same floor while keeping distant rooms and other floors fogged', () => {
    const start = { ns: 100, ew: 200, z: -50 }
    const nodes = addExploredLoc([], start)
    const spec = resolveFogRadius(65)
    const box = computeFogBounds(nodes, spec)
    const center = mapFromLoc(start)

    // Same hallway, same floor -> revealed
    assert.equal(isPointExplored({ x: center.x + 40, y: center.y - 30, z: center.z + 10 }, nodes, spec, box), true)

    // Next room over (> 65u) -> still fogged
    assert.equal(isPointExplored({ x: center.x + 95, y: center.y, z: center.z }, nodes, spec, box), false)

    // Directly below on a deeper dungeon floor (z delta > 23) -> still fogged
    assert.equal(isPointExplored({ x: center.x, y: center.y, z: center.z - 40 }, nodes, spec, box), false)
  })

  it('deduplicates closely spaced /loc pings while preserving distinct movement steps', () => {
    const trail = [
      { ns: 0, ew: 0, z: 0 },
      { ns: 5, ew: 5, z: 0 },
      { ns: 100, ew: 0, z: 0 },
      { ns: 102, ew: 1, z: 0 },
      { ns: 200, ew: 50, z: -30 }
    ]
    const nodes = exploredFromTrail(trail)
    assert.equal(nodes.length, 3)
  })
})

describe('Dungeon Crawl auto-detection from real EQ Legends log patterns', () => {
  it('activates on a real Dungeon Crawl instance and turns off when removed or leaving', () => {
    assert.equal(
      detectActiveDungeonCrawl([
        '[Tue Dec 22 00:54:04 2026] Player Surgg creating instance The Mines of Nurga 1324.',
        '[Tue Dec 22 00:54:04 2026] The Mines of Nurga is now available to you.',
        '[Tue Dec 22 00:54:21 2026] You have entered The Mines of Nurga 4 (Refined).'
      ]),
      true
    )

    assert.equal(
      detectActiveDungeonCrawl([
        '[Tue Dec 22 00:54:04 2026] Player Surgg creating instance The Mines of Nurga 1324.',
        '[Tue Dec 22 00:54:21 2026] You have entered The Mines of Nurga 4 (Refined).',
        '[Tue Dec 22 01:02:02 2026] Surgg has been removed from The Mines of Nurga.',
        '[Tue Dec 22 01:02:11 2026] You have entered The Mines of Nurga.'
      ]),
      false
    )
  })

  it('distinguishes Dungeon Crawls from Solo/Group instances and open-world Danger zones', () => {
    // Group instance -> NOT a crawl
    assert.equal(
      detectActiveDungeonCrawl([
        "[Tue Dec 22 17:29:19 2026] Player Surgg creating instance Karnor's Castle 4043.",
        "[Tue Dec 22 17:29:19 2026] Karnor's Castle - Group is now available to you.",
        "[Tue Dec 22 17:29:35 2026] You have entered Karnor's Castle - Group 1 (Awakened)."
      ]),
      false
    )

    // Open-world Danger tier via voidling (no instance created) -> NOT a crawl
    assert.equal(
      detectActiveDungeonCrawl([
        "[Tue Dec 22 16:21:30 2026] Eggnogaholic says, 'danger'",
        '[Tue Dec 22 16:21:39 2026] You have entered The Ruins of Sebilis 4 (Refined).'
      ]),
      false
    )
  })

  it('detects real EQ Legends Dungeon Crawl victory lines for auto-reset fog', () => {
    assert.deepEqual(
      parseCrawlLogLine('[Tue Dec 22 13:34:35 2026] You have completed the Dungeon Crawl and earned reward loot!'),
      { kind: 'crawl-victory' }
    )
    assert.deepEqual(
      parseCrawlLogLine('[Tue Dec 22 13:34:35 2026] You gained reward experience from the Dungeon Crawl!'),
      { kind: 'crawl-victory' }
    )
    assert.equal(parseCrawlLogLine("[Tue Dec 22 13:34:36 2026] Webilo tells General:1, 'dungeon crawl'"), null)
  })
})
