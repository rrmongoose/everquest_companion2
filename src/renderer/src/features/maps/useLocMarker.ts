// THE REACT HALF of the typed-/loc marker (JOS-98) — the state, the persistence effect, and the
// live `/loc` log listener + 3D breadcrumb trail.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ZoneShort } from '@shared/maps'
import { zoneShortName } from '@shared/zones'
import { JUMP_ZOOM } from './MapBody'
import { mapFromLoc, type EqLoc } from './mapGeometry'
import { parseLiveLocLogLine } from './map3dMath'
import {
  clearLocMarker,
  loadLocMarkers,
  locMarkerFor,
  saveLocMarkers,
  setLocMarker,
  type LocMarkers
} from './locMarker'
import type { MapViewport } from './useMapViewport'

/** What the toolbar needs to state the marker, and what the surface needs to draw it. */
export interface LocMarkerState {
  /** This zone's marker in the game's own axes, or null. */
  marker: EqLoc | null
  /** Recent `/loc` pings in this zone (oldest -> newest) for the 3D breadcrumb trail. */
  trail: readonly EqLoc[]
  /** Increments on every new `/loc` placement (manual paste or live log line). */
  pingNonce: number
  /** A well-formed reading was entered: remember it for this zone, and go look at it. */
  place: (loc: EqLoc) => void
  /** Centre on the marker already placed. The chip's click. */
  show: () => void
  /** Forget this zone's marker. */
  clear: () => void
  /** Forget only the breadcrumb trail for this zone. */
  clearTrail: () => void
}

const MAX_TRAIL = 25

export function useLocMarker(zone: ZoneShort | null, vp: MapViewport): LocMarkerState {
  const [marks, setMarks] = useState<LocMarkers>(loadLocMarkers)
  const [trails, setTrails] = useState<Record<string, EqLoc[]>>({})
  const [pingNonce, setPingNonce] = useState(0)

  useEffect(() => {
    saveLocMarkers(marks)
  }, [marks])

  const marker = locMarkerFor(marks, zone)
  const trail = zone ? (trails[zone] ?? []) : []
  const { centerOn, zoomedIn, view } = vp

  const goTo = useCallback(
    (loc: EqLoc) => {
      const p = mapFromLoc(loc)
      centerOn(p.x, p.y, zoomedIn ? undefined : view.scale * JUMP_ZOOM)
    },
    [centerOn, zoomedIn, view.scale]
  )

  const place = useCallback(
    (loc: EqLoc) => {
      if (zone == null) return
      setMarks((prev) => setLocMarker(prev, zone, loc))
      setTrails((prev) => {
        const cur = prev[zone] ?? []
        return { ...prev, [zone]: [...cur, loc].slice(-MAX_TRAIL) }
      })
      setPingNonce((n) => n + 1)
      goTo(loc)
    },
    [zone, goTo]
  )

  const placeRef = useRef(place)
  placeRef.current = place

  // Live `/loc` watcher: if EQ writes `Your Location is <ns>, <ew>, <z>` to the log, auto-ping!
  useEffect(() => {
    if (zone == null) return
    return window.eq.onLine((line) => {
      const parsed = parseLiveLocLogLine(line.raw)
      if (parsed) placeRef.current(parsed)
    })
  }, [zone])

  // Seed from the most recent `/loc` already written in the active zone's log before Maps opened.
  useEffect(() => {
    if (zone == null) return
    void window.eq.mapsLatestLoc().then((latest) => {
      if (!latest?.hasLoc) return
      const resolved = latest.whoZoneShort ?? (latest.rawZone ? zoneShortName(latest.rawZone) : null)
      if (resolved && resolved !== zone) return
      placeRef.current({ ns: latest.ns, ew: latest.ew, z: latest.z })
    })
  }, [zone])

  const show = useCallback(() => {
    if (marker != null) {
      setPingNonce((n) => n + 1)
      goTo(marker)
    }
  }, [marker, goTo])

  const clear = useCallback(() => {
    if (zone == null) return
    setMarks((prev) => clearLocMarker(prev, zone))
    setTrails((prev) => ({ ...prev, [zone]: [] }))
  }, [zone])

  const clearTrail = useCallback(() => {
    if (zone == null) return
    setTrails((prev) => ({ ...prev, [zone]: marker ? [marker] : [] }))
  }, [zone, marker])

  return { marker, trail, pingNonce, place, show, clear, clearTrail }
}
