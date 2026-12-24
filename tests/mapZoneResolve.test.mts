import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  filterOverlayZones,
  formatZoneOptionLabel,
  parseWhoZoneShort,
  resolveZoneShort,
  sortZoneOptions
} from '../src/renderer/src/features/maps/mapZoneResolve'

describe('parseWhoZoneShort', () => {
  it('extracts zone short name from real EQ Legends /who output', () => {
    assert.deepEqual(
      parseWhoZoneShort(
        '[Wed Dec 23 18:08:21 2026] [55 SHD/SHM/BER] Surgg (Iksar) <Firefly> ZONE: Cabilis (cabeast)  '
      ),
      { longName: 'Cabilis', short: 'cabeast' }
    )
    assert.deepEqual(
      parseWhoZoneShort(
        '[Wed Dec 23 18:08:21 2026]  AFK [55 SHD/SHM/NEC] Sevatar (Iksar)  ZONE: Cabilis (cabwest)  '
      ),
      { longName: 'Cabilis', short: 'cabwest' }
    )
    assert.equal(parseWhoZoneShort('[Wed Dec 23 18:07:37 2026] You have entered Cabilis.'), null)
  })
})

describe('resolveZoneShort', () => {
  it('prefers /who short name, then direct zones table, then Cabilis adjacency', () => {
    assert.equal(resolveZoneShort({ rawZone: 'Cabilis', whoZoneShort: 'cabeast' }), 'cabeast')
    assert.equal(resolveZoneShort({ rawZone: 'The Ruins of Sebilis 4 (Refined)' }), 'sebilis')
    assert.equal(resolveZoneShort({ rawZone: 'Cabilis', prevShort: 'fieldofbone' }), 'cabeast')
    assert.equal(resolveZoneShort({ rawZone: 'Cabilis', prevShort: 'swampofnohope' }), 'cabwest')
    assert.equal(resolveZoneShort({ rawZone: 'Cabilis', prevShort: 'lakeofillomen' }), 'cabwest')
    assert.equal(resolveZoneShort({ rawZone: 'Cabilis', prevShort: 'cabeast' }), 'cabwest')
    assert.equal(resolveZoneShort({ rawZone: 'Cabilis', prevShort: 'cabwest' }), 'cabeast')
    assert.equal(resolveZoneShort({ rawZone: 'Cabilis', prevShort: 'sebilis' }), null)
  })
})

describe('formatZoneOptionLabel, sortZoneOptions & filterOverlayZones', () => {
  it('formats friendly names, puts known EQ Legends zones before raw stems, and fuzzy-searches aliases', () => {
    assert.equal(formatZoneOptionLabel('cabeast'), 'Cabilis East (cabeast)')
    assert.equal(formatZoneOptionLabel('sebilis'), 'The Ruins of Sebilis (sebilis)')
    // Known EQ Legends zones sort alphabetically (ignoring leading "The ") ahead of unknown raw stems
    assert.deepEqual(sortZoneOptions(['abysmal', 'sebilis', 'cabeast', 'acrylia', 'cabwest']), [
      'cabeast',
      'cabwest',
      'sebilis',
      'abysmal',
      'acrylia'
    ])
    const corpus = ['abysmal', 'cabeast', 'cabwest', 'sebilis', 'gukbottom', 'charasis']
    assert.equal(filterOverlayZones(corpus, 'old seb')[0], 'sebilis')
    assert.equal(filterOverlayZones(corpus, 'east cab')[0], 'cabeast')
    assert.equal(filterOverlayZones(corpus, 'lower guk')[0], 'gukbottom')
    assert.equal(filterOverlayZones(corpus, 'howling')[0], 'charasis')
  })
})
