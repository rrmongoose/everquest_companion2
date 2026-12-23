import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addExploredLoc,
  computeFogBounds,
  exploredFromTrail,
  isNamedMobLabel,
  isPointExplored,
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

describe('3D Fog of War spatial exploration', () => {
  it('reveals nearby geometry on the same floor while keeping distant rooms and other floors fogged', () => {
    const start = { ns: 100, ew: 200, z: -50 }
    const nodes = addExploredLoc([], start)
    const spec = resolveFogRadius('md')
    const box = computeFogBounds(nodes, spec)
    const center = mapFromLoc(start)

    // Same room, same floor -> revealed
    assert.equal(isPointExplored({ x: center.x + 80, y: center.y - 40, z: center.z + 10 }, nodes, spec, box), true)

    // Distant room -> still fogged
    assert.equal(isPointExplored({ x: center.x + 400, y: center.y, z: center.z }, nodes, spec, box), false)

    // Directly below on a deeper dungeon floor (z delta > zHalfHeight) -> still fogged
    assert.equal(isPointExplored({ x: center.x, y: center.y, z: center.z - 90 }, nodes, spec, box), false)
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
