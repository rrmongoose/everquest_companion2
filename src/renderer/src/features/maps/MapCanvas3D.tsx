// ============================================================================
// features/maps/MapCanvas3D.tsx — interactive 3D WebGL map viewport with /loc ping.
// ============================================================================

import {
  type JSX,
  type PointerEvent,
  type WheelEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { Box, Typography } from '@mui/material'
import type { MapData } from '@shared/maps'
import type { CharacterSnap } from '@shared/types'
import { useModule } from '../../lib/useModule'
import { useComboSnap } from '../profiles/ClassComboData'
import { mapFromLoc, type EqLoc, type LayerMask } from './mapGeometry'
import {
  buildMvp3D,
  fitCamera3D,
  focusCamera3D,
  orbitCamera3D,
  panCamera3D,
  zoomCamera3D,
  type Camera3D
} from './map3dMath'
import CrawlTimeAttackDialog from './CrawlTimeAttackDialog'
import { formatRunClock, type CrawlRouteMob } from './crawlTimeAttack'
import KillMarksCleanseDialog from './KillMarksCleanseDialog'
import Map3DHud from './Map3DHud'
import { renderOverlay3D } from './map3dOverlay'
import { applyCrawlModePreset, loadMap3DPrefs, saveMap3DPrefs, type Map3DPrefs } from './map3dPrefs'
import { visibleKillMarks, type KillMark } from './mapKillMarks'
import {
  drawWebGl3D,
  initWebGl3D,
  uploadMapGeometry3D,
  type FogRenderState,
  type WebGl3DContext
} from './map3dWebgl'
import { useAutoCrawl } from './useAutoCrawl'
import { useCrawlTimeAttack } from './useCrawlTimeAttack'
import { useZoneFog } from './useZoneFog'
import { useZoneKillMarks } from './useZoneKillMarks'
import type { PlacedPin } from './mobPins'

export interface MapCanvas3DProps {
  data: MapData
  layers: LayerMask
  zBand: readonly [number, number] | null
  pins: readonly PlacedPin[]
  selectedPinId: string | null
  selectedAt: { x: number; y: number; z?: number } | null
  locMarker: EqLoc | null
  locTrail: readonly EqLoc[]
  pingNonce: number
  onClearTrail: () => void
}

interface RenderLoopArgs {
  glCanvasRef: React.RefObject<HTMLCanvasElement | null>
  overlayCanvasRef: React.RefObject<HTMLCanvasElement | null>
  glCtxRef: React.MutableRefObject<WebGl3DContext | null>
  camRef: React.MutableRefObject<Camera3D>
  pingStartRef: React.MutableRefObject<number>
  size: { w: number; h: number }
  prefs: Map3DPrefs
  fog: FogRenderState
  killMarks: readonly KillMark[]
  routeMobs: readonly CrawlRouteMob[]
  activeTargetId: string | null
  completedTargetIds: readonly string[]
  props: MapCanvas3DProps
}

function glideTowardLoc(cam: Camera3D, loc: EqLoc): void {
  const m = mapFromLoc(loc)
  const dx = m.x - cam.tx
  const dy = m.y - cam.ty
  const dz = m.z - cam.tz
  if (dx * dx + dy * dy + dz * dz < 0.25) {
    cam.tx = m.x; cam.ty = m.y; cam.tz = m.z
    return
  }
  cam.tx += dx * 0.22; cam.ty += dy * 0.22; cam.tz += dz * 0.22
}

function syncBackingSize(canvas: HTMLCanvasElement, pw: number, ph: number): void {
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph }
}

function use3DRenderLoop(a: RenderLoopArgs): void {
  const { glCanvasRef, overlayCanvasRef, glCtxRef, camRef, pingStartRef, size, prefs, fog, killMarks, routeMobs, activeTargetId, completedTargetIds, props } = a
  const { data, layers, zBand, pins, selectedPinId, locMarker, locTrail } = props
  useEffect(() => {
    let raf = 0
    const drawFrame = (): void => {
      const glCanvas = glCanvasRef.current
      const ovCanvas = overlayCanvasRef.current
      const glCtx = glCtxRef.current
      if (glCanvas && ovCanvas && glCtx) {
        if (prefs.followLoc && locMarker) glideTowardLoc(camRef.current, locMarker)
        const dpr = window.devicePixelRatio || 1
        const pw = Math.max(1, Math.round(size.w * dpr))
        const ph = Math.max(1, Math.round(size.h * dpr))
        syncBackingSize(glCanvas, pw, ph); syncBackingSize(ovCanvas, pw, ph)
        const activeBand: readonly [number, number] | null =
          prefs.highlightLocFloor && locMarker ? [locMarker.z - 35, locMarker.z + 35] : zBand
        const mvp = buildMvp3D({ cam: camRef.current, zScale: prefs.zScale, width: size.w, height: size.h, bounds: data.bounds })
        drawWebGl3D(glCtx, mvp, prefs.zScale, activeBand)
        const ovCtx = ovCanvas.getContext('2d')
        if (ovCtx) {
          ovCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
          renderOverlay3D({
            ctx: ovCtx, width: size.w, height: size.h, mvp, zScale: prefs.zScale, bounds: data.bounds,
            points: data.points, layers, pins, selectedPinId, locMarker, locTrail,
            trailStyle: { enabled: prefs.trailEnabled, colorId: prefs.trailColorId, size: prefs.trailSize },
            pingAgeMs: Date.now() - pingStartRef.current, zBand: activeBand, hideNameds: prefs.hideNameds,
            fog, killMarks, routeMobs, activeTargetId, completedTargetIds
          })
        }
      }
      raf = requestAnimationFrame(drawFrame)
    }
    raf = requestAnimationFrame(drawFrame)
    return () => cancelAnimationFrame(raf)
  }, [glCanvasRef, overlayCanvasRef, glCtxRef, camRef, pingStartRef, size, data, layers, pins, selectedPinId, locMarker, locTrail, prefs, fog, killMarks, routeMobs, activeTargetId, completedTargetIds, zBand])
}

function use3DInteractions(
  camRef: React.MutableRefObject<Camera3D>,
  bounds: MapData['bounds'],
  viewportH: number,
  onPanStart: () => void
): {
  onPointerDown: (e: PointerEvent<HTMLDivElement>) => void
  onPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  onPointerUp: () => void
  onWheel: (e: WheelEvent<HTMLDivElement>) => void
} {
  const dragRef = useRef<{ mode: 'orbit' | 'pan'; x: number; y: number } | null>(null)
  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.target !== e.currentTarget && tag !== 'CANVAS') return
      e.currentTarget.setPointerCapture(e.pointerId)
      const isPan = e.button === 2 || e.shiftKey
      if (isPan) onPanStart()
      dragRef.current = { mode: isPan ? 'pan' : 'orbit', x: e.clientX, y: e.clientY }
    },
    [onPanStart]
  )
  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      if (!drag) return
      const dx = e.clientX - drag.x
      const dy = e.clientY - drag.y
      drag.x = e.clientX
      drag.y = e.clientY
      camRef.current =
        drag.mode === 'orbit'
          ? orbitCamera3D(camRef.current, dx, dy)
          : panCamera3D(camRef.current, dx, dy, viewportH)
    },
    [camRef, viewportH]
  )
  const onPointerUp = useCallback(() => {
    dragRef.current = null
  }, [])
  const onWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      e.preventDefault()
      camRef.current = zoomCamera3D(camRef.current, e.deltaY > 0 ? 1.15 : 1 / 1.15, bounds)
    },
    [camRef, bounds]
  )
  return { onPointerDown, onPointerMove, onPointerUp, onWheel }
}

function useElementSize(ref: React.RefObject<HTMLDivElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 800, h: 600 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect
      if (r && r.width > 0 && r.height > 0) setSize({ w: Math.round(r.width), h: Math.round(r.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

function useSyncedMap3DPrefs(): {
  prefs: Map3DPrefs
  patchPrefs: (patch: Partial<Map3DPrefs>) => void
  setCrawlMode: (active: boolean) => void
} {
  const [prefs, setPrefs] = useState<Map3DPrefs>(loadMap3DPrefs)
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

function useInitialCrawlSync(
  zone: string,
  autoResetFog: boolean,
  setCrawlMode: (active: boolean) => void,
  resetFog: () => void
): void {
  const autoResetRef = useRef(autoResetFog)
  autoResetRef.current = autoResetFog
  useAutoCrawl({
    onLine: window.eq.onLine,
    onCrawlTransition: (inCrawl, isFresh) => {
      setCrawlMode(inCrawl)
      if (inCrawl && isFresh && autoResetRef.current) resetFog()
    },
    onCrawlVictory: () => {
      if (autoResetRef.current) resetFog()
    }
  })
  useEffect(() => {
    let alive = true
    void window.eq.mapsLatestLoc().then((latest) => {
      if (alive && latest?.inDungeonCrawl) setCrawlMode(true)
    })
    return () => { alive = false }
  }, [zone, setCrawlMode])
}

function useMap3DCameraSync(args: {
  camRef: React.MutableRefObject<Camera3D>
  pingStartRef: React.MutableRefObject<number>
  data: MapData
  locMarker: EqLoc | null
  pingNonce: number
  followLoc: boolean
  selectedAt: { x: number; y: number; z?: number } | null
}): void {
  const { camRef, pingStartRef, data, locMarker, pingNonce, followLoc, selectedAt } = args
  useEffect(() => { camRef.current = fitCamera3D(data.bounds) }, [camRef, data.zone, data.bounds])
  useEffect(() => {
    if (!locMarker) return
    pingStartRef.current = Date.now()
    if (followLoc) camRef.current = focusCamera3D(camRef.current, mapFromLoc(locMarker), data.bounds)
  }, [camRef, pingStartRef, pingNonce, locMarker, data.bounds, followLoc])
  useEffect(() => {
    if (!selectedAt) return
    const z = selectedAt.z ?? (data.bounds.minZ + data.bounds.maxZ) / 2
    camRef.current = focusCamera3D(camRef.current, { x: selectedAt.x, y: selectedAt.y, z }, data.bounds)
  }, [camRef, selectedAt, data.bounds])
}

function useMap3DWebGl(args: {
  glCanvasRef: React.RefObject<HTMLCanvasElement | null>
  data: MapData
  layers: LayerMask
  colorMode: Map3DPrefs['colorMode']
  fog: FogRenderState
}): { glCtxRef: React.MutableRefObject<WebGl3DContext | null>; glFailed: boolean; exploredPct: number } {
  const { glCanvasRef, data, layers, colorMode, fog } = args
  const glCtxRef = useRef<WebGl3DContext | null>(null)
  const [glFailed, setGlFailed] = useState(false)
  const [exploredPct, setExploredPct] = useState(0)
  useEffect(() => {
    const canvas = glCanvasRef.current
    if (!canvas) return
    const ctx = initWebGl3D(canvas)
    if (!ctx) setGlFailed(true)
    else glCtxRef.current = ctx
  }, [glCanvasRef])
  useEffect(() => {
    const ctx = glCtxRef.current
    if (!ctx) return
    const res = uploadMapGeometry3D(ctx, { lines: data.lines, bounds: data.bounds, layers, colorMode, fog })
    setExploredPct(res.exploredPct)
  }, [data.lines, data.bounds, layers, colorMode, fog])
  return { glCtxRef, glFailed, exploredPct }
}

function useMapCharacterIdentity(): { characterName: string; classCombo: string } {
  const charSnap = useModule<CharacterSnap>('character')
  const combo = useComboSnap()
  const characterName = charSnap?.character?.name ?? 'Unknown'
  const slots = combo.current?.slots ?? []
  const classCombo = slots.length > 0 ? slots.map((s) => (s.candidates.length === 1 ? s.candidates[0] : '?')).join('/') : 'Unknown'
  return { characterName, classCombo }
}

function timeAttackChipLabel(ta: ReturnType<typeof useCrawlTimeAttack>): string {
  if (ta.isActiveHere && ta.active?.status === 'running') return `TA ${formatRunClock(ta.elapsedMs)}`
  if (ta.isActiveHere && ta.active?.status === 'armed') return 'TA: ARMED'
  return ta.data.route.length > 0 ? `Time Attack (${String(ta.data.route.length)})` : 'Time Attack'
}

export default function MapCanvas3D(props: MapCanvas3DProps): JSX.Element {
  const { data, layers, selectedAt, locMarker, locTrail, pingNonce, onClearTrail } = props
  const hostRef = useRef<HTMLDivElement>(null)
  const glCanvasRef = useRef<HTMLCanvasElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const camRef = useRef<Camera3D>(fitCamera3D(data.bounds))
  const pingStartRef = useRef<number>(Date.now())

  const size = useElementSize(hostRef)
  const { prefs, patchPrefs, setCrawlMode } = useSyncedMap3DPrefs()
  const [cleanseOpen, setCleanseOpen] = useState(false)
  const [taOpen, setTaOpen] = useState(false)
  const { characterName, classCombo } = useMapCharacterIdentity()
  const zoneFog = useZoneFog(data.zone, locMarker, locTrail)
  const zoneKills = useZoneKillMarks({ zoneKey: data.zone, locMarker, mode: prefs.killMarksMode, inCrawl: prefs.crawlMode, onLine: window.eq.onLine })
  const ta = useCrawlTimeAttack({
    zoneKey: data.zone,
    locMarker,
    characterName,
    classCombo,
    onLine: window.eq.onLine,
    writeClipboard: window.eq.writeClipboard
  })
  const fog = useMemo<FogRenderState>(
    () => ({ enabled: prefs.fogEnabled, nodes: zoneFog.nodes, radius: prefs.fogRadius }),
    [prefs.fogEnabled, zoneFog.nodes, prefs.fogRadius]
  )
  const killMarks = useMemo(() => visibleKillMarks(zoneKills.marks, prefs.killMarksMode), [zoneKills.marks, prefs.killMarksMode])
  const { glCtxRef, glFailed, exploredPct } = useMap3DWebGl({ glCanvasRef, data, layers, colorMode: prefs.colorMode, fog })

  useInitialCrawlSync(data.zone, prefs.autoResetFogOnCrawl, setCrawlMode, zoneFog.resetFog)
  useMap3DCameraSync({ camRef, pingStartRef, data, locMarker, pingNonce, followLoc: prefs.followLoc, selectedAt })
  use3DRenderLoop({
    glCanvasRef, overlayCanvasRef, glCtxRef, camRef, pingStartRef, size, prefs, fog, killMarks,
    routeMobs: ta.data.route, activeTargetId: ta.nextTarget?.id ?? null,
    completedTargetIds: ta.isActiveHere ? (ta.active?.killedIds ?? []) : [], props
  })
  const onPanStart = useCallback(() => patchPrefs({ followLoc: false }), [patchPrefs])
  const handlers = use3DInteractions(camRef, data.bounds, size.h, onPanStart)

  return (
    <>
      <Box
        ref={hostRef}
        data-testid="maps-surface-3d"
        {...handlers}
        onContextMenu={(e) => e.preventDefault()}
        sx={{ position: 'relative', flexGrow: 1, minHeight: 0, overflow: 'hidden', borderRadius: 1, bgcolor: '#0e131d', touchAction: 'none', cursor: 'grab' }}
      >
        {glFailed ? (
          <Box sx={{ p: 3 }}>
            <Typography variant="body2" color="warning.main">
              WebGL is unavailable on this display driver - switch back to 2D mode in the toolbar.
            </Typography>
          </Box>
        ) : (
          <>
            <canvas ref={glCanvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
            <canvas ref={overlayCanvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
            <Map3DHud
              prefs={prefs}
              hasLoc={locMarker !== null}
              trailCount={locTrail.length}
              exploredPct={exploredPct}
              killMarksCount={zoneKills.marks.length}
              timeAttackLabel={timeAttackChipLabel(ta)}
              timeAttackActive={ta.isActiveHere}
              onPatchPrefs={patchPrefs}
              onToggleCrawlMode={() => setCrawlMode(!prefs.crawlMode)}
              onResetNorth={() => { camRef.current = { ...camRef.current, yaw: 0 } }}
              onFit={() => { patchPrefs({ followLoc: false }); camRef.current = fitCamera3D(data.bounds) }}
              onCenterOnMe={() => {
                if (!locMarker) return
                patchPrefs({ followLoc: true })
                pingStartRef.current = Date.now()
                camRef.current = focusCamera3D(camRef.current, mapFromLoc(locMarker), data.bounds)
              }}
              onClearTrail={onClearTrail}
              onResetFog={zoneFog.resetFog}
              onOpenCleanseKills={() => setCleanseOpen(true)}
              onOpenTimeAttack={() => setTaOpen(true)}
            />
          </>
        )}
      </Box>
      <KillMarksCleanseDialog
        open={cleanseOpen} zoneName={data.zone} marks={zoneKills.marks} onClose={() => setCleanseOpen(false)}
        onRemoveOne={zoneKills.removeOne} onClearTrash={zoneKills.clearTrash}
        onClearNonRare={zoneKills.clearNonRare} onClearOlderThan={zoneKills.clearOlderThan} onClearAll={zoneKills.clearAll}
      />
      <CrawlTimeAttackDialog open={taOpen} zoneName={data.zone} ta={ta} onClose={() => setTaOpen(false)} />
    </>
  )
}
