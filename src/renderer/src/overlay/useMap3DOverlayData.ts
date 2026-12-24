// ============================================================================
// overlay/useMap3DOverlayData.ts — zone tracking, map loading, and live /loc
// trail hook for the floating 3D Map Overlay.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import type { MapData, ZoneShort } from '@shared/maps'
import type { ComboSnap } from '@shared/classCombo'
import type { CharacterSnap } from '@shared/types'
import { zoneShortName } from '@shared/zones'
import type { EqLoc } from '../features/maps/mapGeometry'
import { parseLiveLocLogLine } from '../features/maps/map3dMath'
import { applyCrawlModePreset, loadMap3DPrefs, saveMap3DPrefs, type Map3DPrefs } from '../features/maps/map3dPrefs'
import type { ExploredNode } from '../features/maps/mapCrawl'
import type { KillMark } from '../features/maps/mapKillMarks'
import {
  formatZoneOptionLabel,
  parseWhoZoneShort,
  resolveZoneShort,
  sortZoneOptions
} from '../features/maps/mapZoneResolve'
import { useAutoCrawl } from '../features/maps/useAutoCrawl'
import { useCrawlTimeAttack, type CrawlTimeAttackHandle } from '../features/maps/useCrawlTimeAttack'
import { useZoneFog } from '../features/maps/useZoneFog'
import { useZoneKillMarks } from '../features/maps/useZoneKillMarks'
import { loadPackPrefs } from '../features/maps/useMapData'
import { useOverlayModule } from './useOverlayModule'

const EMPTY_CHAR: CharacterSnap = { character: null }
const EMPTY_COMBO: ComboSnap = { intervals: [], current: null, ready: false }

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
  manualZone: ZoneShort | null
  availableZones: readonly ZoneShort[]
  setManualZone: (zone: ZoneShort | null) => void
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
  timeAttack: CrawlTimeAttackHandle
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

function useAvailableOverlayZones(): readonly ZoneShort[] {
  const [zones, setZones] = useState<ZoneShort[]>([])
  useEffect(() => {
    let alive = true
    void window.eqOverlay
      .mapsListZones()
      .then((list) => {
        if (alive) setZones(sortZoneOptions(list))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  return zones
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
      setLoadError(rawZone ? `No map file for ${rawZone} (pick a map below or run /who)` : null)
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

interface ZoneTrackingState {
  liveZoneRaw: string | null
  prevShort: ZoneShort | null
  whoZoneShort: ZoneShort | null
  manualZone: ZoneShort | null
  setManualZone: (z: ZoneShort | null) => void
  locMarker: EqLoc | null
  locTrail: readonly EqLoc[]
  pingTs: number
  clearTrail: () => void
}

function useOverlayZoneAndLoc(
  charZone: string | undefined,
  setCrawlMode: (active: boolean) => void
): ZoneTrackingState {
  const [liveZoneRaw, setLiveZoneRaw] = useState<string | null>(null)
  const [prevShort, setPrevShort] = useState<ZoneShort | null>(null)
  const [whoZoneShort, setWhoZoneShort] = useState<ZoneShort | null>(null)
  const [manualZone, setManualZone] = useState<ZoneShort | null>(null)
  const [locMarker, setLocMarker] = useState<EqLoc | null>(null)
  const [locTrail, setLocTrail] = useState<EqLoc[]>([])
  const [pingTs, setPingTs] = useState<number>(() => Date.now())

  const prevCharZoneRef = useRef<string | undefined>(undefined)
  const resolvedRef = useRef<ZoneShort | null>(null)
  const rawZone = liveZoneRaw ?? charZone
  resolvedRef.current = resolveZoneShort({ rawZone, whoZoneShort, prevShort })

  // Only adopt `charSnap.zone` when the engine itself transitions to a genuinely new zone.
  useEffect(() => {
    if (!charZone || charZone === prevCharZoneRef.current) return
    prevCharZoneRef.current = charZone
    setLiveZoneRaw((prev) => {
      if (prev === charZone) return prev
      if (resolvedRef.current) setPrevShort(resolvedRef.current)
      setWhoZoneShort(null)
      setManualZone(null)
      setLocMarker(null)
      setLocTrail([])
      return charZone
    })
  }, [charZone])

  // Seed zone, /who short name, previous zone, crawl state, and latest /loc from log tail on mount & character switch.
  const seedFromLog = useCallback(() => {
    void window.eqOverlay.mapsLatestLoc().then((latest) => {
      if (!latest) return
      if (latest.prevRawZone) {
        const ps = zoneShortName(latest.prevRawZone)
        if (ps) setPrevShort(ps)
      }
      if (latest.rawZone) setLiveZoneRaw((prev) => prev ?? latest.rawZone)
      if (latest.whoZoneShort) setWhoZoneShort(latest.whoZoneShort)
      if (latest.inDungeonCrawl) setCrawlMode(true)
      if (latest.hasLoc) {
        const seeded: EqLoc = { ns: latest.ns, ew: latest.ew, z: latest.z }
        setLocMarker(seeded)
        setLocTrail([seeded])
        setPingTs(Date.now())
      }
    })
  }, [setCrawlMode])

  useEffect(() => {
    seedFromLog()
    return window.eqOverlay.onCharacter(() => {
      setLiveZoneRaw(null)
      setWhoZoneShort(null)
      setManualZone(null)
      setLocMarker(null)
      setLocTrail([])
      seedFromLog()
    })
  }, [seedFromLog])

  // Live EOF log tail listener for instant zone transitions, /who short names, and /loc beacon.
  useEffect(() => {
    return window.eqOverlay.onLine((line) => {
      const entered = parseZoneEntered(line.raw)
      if (entered) {
        if (resolvedRef.current) setPrevShort(resolvedRef.current)
        setLiveZoneRaw(entered)
        setWhoZoneShort(null)
        setManualZone(null)
        setLocMarker(null)
        setLocTrail([])
        return
      }
      const who = parseWhoZoneShort(line.raw)
      if (who) {
        setWhoZoneShort(who.short)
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
    liveZoneRaw,
    prevShort,
    whoZoneShort,
    manualZone,
    setManualZone,
    locMarker,
    locTrail,
    pingTs,
    clearTrail
  }
}

export function useMap3DOverlayData(): Map3DOverlayData {
  const charSnap = useOverlayModule<CharacterSnap>('character', EMPTY_CHAR)
  const comboSnap = useOverlayModule<ComboSnap>('combo', EMPTY_COMBO)
  const { prefs, patchPrefs, setCrawlMode } = useOverlayMap3DPrefs()
  const availableZones = useAvailableOverlayZones()
  const tracked = useOverlayZoneAndLoc(charSnap.zone, setCrawlMode)

  const rawZone = tracked.liveZoneRaw ?? charSnap.zone
  const autoZoneShort = resolveZoneShort({
    rawZone,
    whoZoneShort: tracked.whoZoneShort,
    prevShort: tracked.prevShort
  })
  const zoneShort = tracked.manualZone ?? autoZoneShort
  const zoneTitle = tracked.manualZone ? formatZoneOptionLabel(tracked.manualZone) : (rawZone ?? '3D Map')
  const { mapData, loadError } = useZoneMapGeometry(zoneShort, rawZone)
  const zoneFog = useZoneFog(zoneShort, tracked.locMarker, tracked.locTrail)
  const zoneKills = useZoneKillMarks({
    zoneKey: zoneShort,
    locMarker: tracked.locMarker,
    mode: prefs.killMarksMode,
    inCrawl: prefs.crawlMode,
    onLine: window.eqOverlay.onLine
  })
  const slots = comboSnap.current?.slots ?? []
  const classCombo =
    slots.length > 0 ? slots.map((s) => (s.candidates.length === 1 ? s.candidates[0] : '?')).join('/') : 'Unknown'
  const timeAttack = useCrawlTimeAttack({
    zoneKey: zoneShort,
    locMarker: tracked.locMarker,
    characterName: charSnap.character?.name ?? 'Unknown',
    classCombo,
    onLine: window.eqOverlay.onLine,
    writeClipboard: window.eqOverlay.writeClipboard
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

  return {
    zoneShort,
    zoneTitle,
    manualZone: tracked.manualZone,
    availableZones,
    setManualZone: tracked.setManualZone,
    mapData,
    loadError,
    locMarker: tracked.locMarker,
    locTrail: tracked.locTrail,
    pingTs: tracked.pingTs,
    prefs,
    patchPrefs,
    setCrawlMode,
    clearTrail: tracked.clearTrail,
    exploredNodes: zoneFog.nodes,
    resetFog: zoneFog.resetFog,
    killMarks: zoneKills.marks,
    clearTrashKills: zoneKills.clearTrash,
    clearAllKills: zoneKills.clearAll,
    timeAttack
  }
}
