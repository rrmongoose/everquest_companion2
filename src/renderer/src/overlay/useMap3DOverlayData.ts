// ============================================================================
// overlay/useMap3DOverlayData.ts — zone tracking, map loading, and live /loc
// trail hook for the floating 3D Map Overlay.
// ============================================================================

import { useCallback, useEffect, useState } from 'react'
import type { MapData, ZoneShort } from '@shared/maps'
import type { CharacterSnap } from '@shared/types'
import { zoneShortName } from '@shared/zones'
import type { EqLoc } from '../features/maps/mapGeometry'
import { parseLiveLocLogLine } from '../features/maps/map3dMath'
import { applyCrawlModePreset, loadMap3DPrefs, saveMap3DPrefs, type Map3DPrefs } from '../features/maps/map3dPrefs'
import type { ExploredNode } from '../features/maps/mapCrawl'
import type { KillMark } from '../features/maps/mapKillMarks'
import { useAutoCrawl } from '../features/maps/useAutoCrawl'
import { useZoneFog } from '../features/maps/useZoneFog'
import { useZoneKillMarks } from '../features/maps/useZoneKillMarks'
import { loadPackPrefs } from '../features/maps/useMapData'
import { useOverlayModule } from './useOverlayModule'

const EMPTY_CHAR: CharacterSnap = { character: null }

const ENTERED_RE = /You have entered (.+?)\./
const NON_ZONE_RE = /^(?:an area where|a pvp|a non-pvp|the arena|an? safe)/i
const MAX_TRAIL_POINTS = 150

function appendTrail(prev: readonly EqLoc[], next: EqLoc): EqLoc[] {
  const last = prev[prev.length - 1]
  if (last) {
    const dx = last.ns - next.ns
    const dy = last.ew - next.ew
    const dz = last.z - next.z
    if (dx * dx + dy * dy + dz * dz < 4) return [...prev.slice(0, -1), next]
  }
  const merged = [...prev, next]
  return merged.length > MAX_TRAIL_POINTS ? merged.slice(merged.length - MAX_TRAIL_POINTS) : merged
}

function parseZoneEntered(raw: string): string | null {
  const m = ENTERED_RE.exec(raw)
  const zone = m?.[1]?.trim() ?? ''
  return zone && !NON_ZONE_RE.test(zone) ? zone : null
}

export interface Map3DOverlayData {
  zoneShort: ZoneShort | null
  zoneTitle: string
  mapData: MapData | null
  loadError: string | null
  locMarker: EqLoc | null
  locTrail: readonly EqLoc[]
  pingTs: number
  prefs: Map3DPrefs
  patchPrefs: (patch: Partial<Map3DPrefs>) => void
  setCrawlMode: (active: boolean) => void
  clearTrail: () => void
  exploredNodes: readonly ExploredNode[]
  resetFog: () => void
  killMarks: readonly KillMark[]
  clearTrashKills: () => void
  clearAllKills: () => void
}

function useOverlayMap3DPrefs(): {
  prefs: Map3DPrefs
  patchPrefs: (patch: Partial<Map3DPrefs>) => void
  setCrawlMode: (active: boolean) => void
} {
  const [prefs, setPrefs] = useState<Map3DPrefs>(() => loadMap3DPrefs())
  useEffect(() => {
    const onStorage = (): void => setPrefs(loadMap3DPrefs())
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const patchPrefs = useCallback((patch: Partial<Map3DPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      saveMap3DPrefs(next)
      return next
    })
  }, [])
  const setCrawlMode = useCallback((active: boolean) => {
    setPrefs((prev) => {
      const next = applyCrawlModePreset(prev, active)
      saveMap3DPrefs(next)
      return next
    })
  }, [])
  return { prefs, patchPrefs, setCrawlMode }
}

function useZoneMapGeometry(
  zoneShort: ZoneShort | null,
  rawZone: string | undefined
): { mapData: MapData | null; loadError: string | null } {
  const [mapData, setMapData] = useState<MapData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    if (!zoneShort) {
      setMapData(null)
      setLoadError(rawZone ? `No map file for ${rawZone}` : null)
      return () => {
        alive = false
      }
    }
    setLoadError(null)
    void window.eqOverlay.mapsGet(zoneShort, loadPackPrefs()).then((res) => {
      if (!alive) return
      if (res.ok) {
        setMapData(res.data)
        setLoadError(null)
      } else {
        setMapData(null)
        setLoadError(res.error)
      }
    })
    return () => {
      alive = false
    }
  }, [zoneShort, rawZone])
  return { mapData, loadError }
}

export function useMap3DOverlayData(): Map3DOverlayData {
  const charSnap = useOverlayModule<CharacterSnap>('character', EMPTY_CHAR)
  const [liveZoneRaw, setLiveZoneRaw] = useState<string | null>(null)
  const [locMarker, setLocMarker] = useState<EqLoc | null>(null)
  const [locTrail, setLocTrail] = useState<EqLoc[]>([])
  const [pingTs, setPingTs] = useState<number>(() => Date.now())
  const { prefs, patchPrefs, setCrawlMode } = useOverlayMap3DPrefs()

  const rawZone = liveZoneRaw ?? charSnap.zone
  const zoneShort = rawZone ? zoneShortName(rawZone) : null
  const zoneTitle = rawZone ?? '3D Map'
  const { mapData, loadError } = useZoneMapGeometry(zoneShort, rawZone)
  const zoneFog = useZoneFog(zoneShort, locMarker, locTrail)
  const zoneKills = useZoneKillMarks({
    zoneKey: zoneShort,
    locMarker,
    mode: prefs.killMarksMode,
    inCrawl: prefs.crawlMode,
    onLine: window.eqOverlay.onLine
  })

  useAutoCrawl({
    onLine: window.eqOverlay.onLine,
    onCrawlTransition: (inCrawl, isFresh) => {
      setCrawlMode(inCrawl)
      if (inCrawl && isFresh && prefs.autoResetFogOnCrawl) zoneFog.resetFog()
    },
    onCrawlVictory: () => {
      if (prefs.autoResetFogOnCrawl) zoneFog.resetFog()
    }
  })

  useEffect(() => {
    if (charSnap.zone) setLiveZoneRaw(charSnap.zone)
  }, [charSnap.zone])

  // Seed latest /loc (and zone fallback) on mount & zone change.
  useEffect(() => {
    let alive = true
    setLocTrail([])
    setLocMarker(null)
    void window.eqOverlay.mapsLatestLoc().then((latest) => {
      if (!alive || !latest) return
      if (latest.rawZone && !rawZone) setLiveZoneRaw(latest.rawZone)
      if (latest.inDungeonCrawl) setCrawlMode(true)
      const latestShort = latest.rawZone ? zoneShortName(latest.rawZone) : null
      if (zoneShort && latestShort && latestShort !== zoneShort) return
      const seeded: EqLoc = { ns: latest.ns, ew: latest.ew, z: latest.z }
      setLocMarker(seeded)
      setLocTrail([seeded])
      setPingTs(Date.now())
    })
    return () => {
      alive = false
    }
  }, [zoneShort, rawZone, setCrawlMode])

  // Live EOF log tail listener for instant /loc beacon & zone transitions.
  useEffect(() => {
    return window.eqOverlay.onLine((line) => {
      const entered = parseZoneEntered(line.raw)
      if (entered) {
        setLiveZoneRaw(entered)
        return
      }
      const loc = parseLiveLocLogLine(line.raw)
      if (!loc) return
      setLocMarker(loc)
      setLocTrail((prev) => appendTrail(prev, loc))
      setPingTs(Date.now())
    })
  }, [])

  const clearTrail = useCallback(() => {
    setLocTrail((prev) => (prev.length > 0 ? [prev[prev.length - 1]] : []))
  }, [])

  return {
    zoneShort,
    zoneTitle,
    mapData,
    loadError,
    locMarker,
    locTrail,
    pingTs,
    prefs,
    patchPrefs,
    setCrawlMode,
    clearTrail,
    exploredNodes: zoneFog.nodes,
    resetFog: zoneFog.resetFog,
    killMarks: zoneKills.marks,
    clearTrashKills: zoneKills.clearTrash,
    clearAllKills: zoneKills.clearAll
  }
}
