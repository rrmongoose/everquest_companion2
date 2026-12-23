import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildMvp3D,
  elevationRgb,
  fitCamera3D,
  focusCamera3D,
  mapToWorld3D,
  parseLiveLocLogLine,
  projectPoint3D
} from '../src/renderer/src/features/maps/map3dMath.ts'
import { mapFromLoc } from '../src/renderer/src/features/maps/mapGeometry.ts'
import type { MapBounds } from '../src/shared/maps.ts'

const BOUNDS: MapBounds = {
  minX: -1000,
  maxX: 1000,
  minY: -1000,
  maxY: 1000,
  minZ: -250,
  maxZ: 50
}

describe('3D Map projection math & live /loc parser', () => {
  it('parses live EQ log Your Location lines cleanly', () => {
    const loc = parseLiveLocLogLine(
      '[Wed Dec 23 14:50:00 2026] Your Location is -192.19, -129.81, -155.26'
    )
    assert.deepEqual(loc, { ns: -192.19, ew: -129.81, z: -155.26 })
    assert.equal(parseLiveLocLogLine('[Wed Dec 23 14:50:00 2026] You have entered Old Sebilis.'), null)
  })

  it('projects the camera orbit target onto the exact center of the viewport', () => {
    const cam = fitCamera3D(BOUNDS)
    const mvp = buildMvp3D({ cam, zScale: 1, width: 800, height: 600, bounds: BOUNDS })
    const center = projectPoint3D({ x: cam.tx, y: cam.ty, z: cam.tz }, { zScale: 1, mvp, width: 800, height: 600 })
    assert.equal(center.visible, true)
    assert.ok(Math.abs(center.px - 400) < 0.5)
    assert.ok(Math.abs(center.py - 300) < 0.5)

    // Facing North (yaw = 0): East (+x) must project right of center, North (-y) must project above center.
    const northCam = { ...cam, yaw: 0, pitch: 0.7 }
    const nMvp = buildMvp3D({ cam: northCam, zScale: 1, width: 800, height: 600, bounds: BOUNDS })
    const nView = { zScale: 1, mvp: nMvp, width: 800, height: 600 }
    const east = projectPoint3D({ x: 300, y: 0, z: cam.tz }, nView)
    const north = projectPoint3D({ x: 0, y: -300, z: cam.tz }, nView)
    const up = projectPoint3D({ x: 0, y: 0, z: cam.tz + 200 }, nView)
    assert.ok(east.px > 400, 'East (+X) should project to the right')
    assert.ok(north.py < 300, 'North (-Y) should project upward')
    assert.ok(up.py < 300, 'Higher Z elevation should project upward')
  })

  it('focuses camera onto a /loc target and computes elevation colors', () => {
    const mapPt = mapFromLoc({ ns: 155, ew: -411, z: -120 })
    assert.deepEqual(mapToWorld3D(mapPt, 2), [411, -240, -155])

    const focused = focusCamera3D(fitCamera3D(BOUNDS), mapPt, BOUNDS)
    assert.equal(focused.tx, 411)
    assert.equal(focused.ty, -155)
    assert.equal(focused.tz, -120)

    const lo = elevationRgb(-250, -250, 50)
    const hi = elevationRgb(50, -250, 50)
    assert.ok(lo[2] > lo[0], 'Low elevation should be cool blue')
    assert.ok(hi[0] > hi[2], 'High elevation should be warm gold/amber')
  })
})
