// ============================================================================
// overlay/Map3DOverlay.tsx — floating always-on-top transparent 3D minimap.
// ============================================================================

import { type JSX, useCallback, useEffect, useRef, useState } from 'react'
import { formatLoc } from '../features/maps/locMarker'
import { DEFAULT_LAYERS, mapFromLoc, type EqLoc } from '../features/maps/mapGeometry'
import {
  buildMvp3D,
  fitCamera3D,
  focusCamera3D,
  type Camera3D
} from '../features/maps/map3dMath'
import { renderOverlay3D } from '../features/maps/map3dOverlay'
import { visibleKillMarks } from '../features/maps/mapKillMarks'
import {
  drawWebGl3D,
  initWebGl3D,
  uploadMapGeometry3D,
  type WebGl3DContext
} from '../features/maps/map3dWebgl'
import Map3DOverlayControls from './Map3DOverlayControls'
import Map3DOverlayViewport from './Map3DOverlayViewport'
import Map3DTimeAttackBar, { buildTargetCopySelect } from './Map3DTimeAttackBar'
import { OverlayHeader } from './OverlayHeader'
import { useMap3DOverlayData, type Map3DOverlayData } from './useMap3DOverlayData'
import { useOverlayChrome } from './useOverlayChrome'

const ACCENT = '#22d3ee'
const ACCENT_BG = 'rgba(34, 211, 238, 0.22)'
const LOC_FLOOR_HALF_BAND = 22

function glideCameraTowardLoc(cam: Camera3D, loc: EqLoc): void {
  const m = mapFromLoc(loc)
  const dx = m.x - cam.tx
  const dy = m.y - cam.ty
  const dz = m.z - cam.tz
  if (dx * dx + dy * dy + dz * dz < 0.25) {
    cam.tx = m.x
    cam.ty = m.y
    cam.tz = m.z
    return
  }
  cam.tx += dx * 0.22
  cam.ty += dy * 0.22
  cam.tz += dz * 0.22
}

function syncCanvasSize(canvas: HTMLCanvasElement, pw: number, ph: number): void {
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw
    canvas.height = ph
  }
}

interface PaintArgs {
  ctx: WebGl3DContext | null
  glCanvas: HTMLCanvasElement | null
  ovCanvas: HTMLCanvasElement | null
  cam: Camera3D | null
  data: Map3DOverlayData
  followLoc: boolean
  size: { w: number; h: number }
}

function clearOverlayCanvases(
  ctx: WebGl3DContext | null,
  ovCanvas: HTMLCanvasElement | null,
  sz: { w: number; h: number }
): void {
  if (ctx) {
    ctx.gl.clearColor(0, 0, 0, 0)
    ctx.gl.clear(ctx.gl.COLOR_BUFFER_BIT | ctx.gl.DEPTH_BUFFER_BIT)
  }
  const octx = ovCanvas?.getContext('2d')
  if (octx) octx.clearRect(0, 0, sz.w, sz.h)
}

function resolveRouteOverlayProps(d: Map3DOverlayData): {
  routeMobs: Map3DOverlayData['timeAttack']['data']['route']
  activeTargetId: string | null
  completedTargetIds: readonly string[]
} {
  const ta = d.timeAttack
  return {
    routeMobs: ta.data.route,
    activeTargetId: ta.nextTarget?.id ?? null,
    completedTargetIds: ta.isActiveHere && ta.active ? ta.active.killedIds : []
  }
}

function paintOverlayFrame(a: PaintArgs): void {
  const { ctx, glCanvas, ovCanvas, cam, data: d, followLoc, size: sz } = a
  if (!ctx || !glCanvas || !ovCanvas || !d.mapData || !cam) {
    clearOverlayCanvases(ctx, ovCanvas, sz)
    return
  }

  if (followLoc && d.locMarker) glideCameraTowardLoc(cam, d.locMarker)

  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const pw = Math.round(sz.w * dpr)
  const ph = Math.round(sz.h * dpr)
  syncCanvasSize(glCanvas, pw, ph)
  syncCanvasSize(ovCanvas, pw, ph)

  const zBand: readonly [number, number] | null =
    d.prefs.highlightLocFloor && d.locMarker
      ? [d.locMarker.z - LOC_FLOOR_HALF_BAND, d.locMarker.z + LOC_FLOOR_HALF_BAND]
      : null

  const mvp = buildMvp3D({ cam, zScale: d.prefs.zScale, width: sz.w, height: sz.h, bounds: d.mapData.bounds })
  drawWebGl3D(ctx, mvp, d.prefs.zScale, zBand)

  const octx = ovCanvas.getContext('2d')
  if (!octx) return
  octx.setTransform(dpr, 0, 0, dpr, 0, 0)
  renderOverlay3D({
    ctx: octx,
    width: sz.w,
    height: sz.h,
    mvp,
    zScale: d.prefs.zScale,
    bounds: d.mapData.bounds,
    points: d.mapData.points,
    layers: DEFAULT_LAYERS,
    pins: [],
    selectedPinId: null,
    locMarker: d.locMarker,
    locTrail: d.locTrail,
    trailStyle: { enabled: d.prefs.trailEnabled, colorId: d.prefs.trailColorId, size: d.prefs.trailSize },
    pingAgeMs: Date.now() - d.pingTs,
    zBand,
    hideNameds: d.prefs.hideNameds,
    fog: { enabled: d.prefs.fogEnabled, nodes: d.exploredNodes, radius: d.prefs.fogRadius },
    killMarks: visibleKillMarks(d.killMarks, d.prefs.killMarksMode),
    ...resolveRouteOverlayProps(d)
  })
}

function useContainerSize(ref: React.RefObject<HTMLDivElement>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 320, h: 240 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const sync = (): void => {
      const r = el.getBoundingClientRect()
      setSize({ w: Math.max(120, Math.round(r.width)), h: Math.max(80, Math.round(r.height)) })
    }
    sync()
    const obs = new ResizeObserver(sync)
    obs.observe(el)
    return () => obs.disconnect()
  }, [ref])
  return size
}

function useOverlayRenderer(
  data: Map3DOverlayData,
  followLoc: boolean,
  size: { w: number; h: number }
): {
  glCanvasRef: React.RefObject<HTMLCanvasElement>
  overlayCanvasRef: React.RefObject<HTMLCanvasElement>
  camRef: React.MutableRefObject<Camera3D | null>
  exploredPct: number
  paintFrame: () => void
} {
  const glCanvasRef = useRef<HTMLCanvasElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const glCtxRef = useRef<WebGl3DContext | null>(null)
  const camRef = useRef<Camera3D | null>(null)
  const initialFocusDoneRef = useRef(false)
  const [exploredPct, setExploredPct] = useState(0)
  const stateRef = useRef({ data, followLoc, size })
  stateRef.current = { data, followLoc, size }

  useEffect(() => {
    initialFocusDoneRef.current = false
    camRef.current = data.mapData ? fitCamera3D(data.mapData.bounds) : null
  }, [data.mapData])

  useEffect(() => {
    if (!data.mapData || !data.locMarker || !camRef.current || !followLoc) return
    if (!initialFocusDoneRef.current) {
      camRef.current = focusCamera3D(camRef.current, mapFromLoc(data.locMarker), data.mapData.bounds)
      initialFocusDoneRef.current = true
    }
  }, [data.mapData, data.locMarker, followLoc])

  useEffect(() => {
    if (glCanvasRef.current) glCtxRef.current = initWebGl3D(glCanvasRef.current, true)
  }, [])

  useEffect(() => {
    if (!glCtxRef.current || !data.mapData) return
    const res = uploadMapGeometry3D(glCtxRef.current, {
      lines: data.mapData.lines,
      bounds: data.mapData.bounds,
      layers: DEFAULT_LAYERS,
      colorMode: data.prefs.colorMode,
      fog: {
        enabled: data.prefs.fogEnabled,
        nodes: data.exploredNodes,
        radius: data.prefs.fogRadius
      }
    })
    setExploredPct(res.exploredPct)
  }, [
    data.mapData,
    data.prefs.colorMode,
    data.prefs.fogEnabled,
    data.prefs.fogRadius,
    data.exploredNodes
  ])

  const paintFrame = useCallback(() => {
    const s = stateRef.current
    paintOverlayFrame({
      ctx: glCtxRef.current,
      glCanvas: glCanvasRef.current,
      ovCanvas: overlayCanvasRef.current,
      cam: camRef.current,
      data: s.data,
      followLoc: s.followLoc,
      size: s.size
    })
  }, [])

  useEffect(() => {
    let raf = 0
    if (!data.locMarker) {
      raf = requestAnimationFrame(() => paintFrame())
      return () => cancelAnimationFrame(raf)
    }
    const tick = (): void => {
      paintFrame()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [
    data.mapData,
    data.locMarker,
    data.locTrail,
    data.exploredNodes,
    data.killMarks,
    data.timeAttack.data.route,
    data.timeAttack.active,
    data.prefs,
    data.pingTs,
    followLoc,
    size,
    paintFrame
  ])

  return { glCanvasRef, overlayCanvasRef, camRef, exploredPct, paintFrame }
}

function buildOverlayTail(
  data: Map3DOverlayData,
  exploredPct: number,
  copiedLabel: string | null
): string | undefined {
  if (copiedLabel) return `Copied /way: ${copiedLabel}`
  const parts: string[] = []
  if (data.prefs.crawlMode) parts.push('CRAWL')
  if (data.prefs.fogEnabled) parts.push(`${String(exploredPct)}%`)
  if (data.locMarker) parts.push(formatLoc(data.locMarker))
  return parts.length > 0 ? parts.join(' · ') : undefined
}

function buildNextTargetAction(
  ta: Map3DOverlayData['timeAttack'],
  flashCopied: (name: string) => void
): { label: string; glyph: string; onClick: () => void } | undefined {
  const mob = ta.nextTarget
  if (!mob) return undefined
  return {
    label: `Copy /way for ${mob.name}`,
    glyph: '⌖',
    onClick: () => {
      ta.copyWay(mob)
      flashCopied(mob.name)
    }
  }
}

function useOverlayCamActions(
  data: Map3DOverlayData,
  camRef: React.MutableRefObject<Camera3D | null>,
  paintFrame: () => void
): { onCenterOnMe: () => void; onToggleFollow: () => void; onResetNorth: () => void; onFit: () => void } {
  const focusLoc = (): void => {
    if (!camRef.current || !data.locMarker || !data.mapData) return
    camRef.current = focusCamera3D(camRef.current, mapFromLoc(data.locMarker), data.mapData.bounds)
    paintFrame()
  }
  return {
    onCenterOnMe: () => { data.patchPrefs({ followLoc: true }); focusLoc() },
    onToggleFollow: () => {
      const next = !data.prefs.followLoc
      data.patchPrefs({ followLoc: next })
      if (next) focusLoc()
    },
    onResetNorth: () => {
      if (!camRef.current) return
      camRef.current = { ...camRef.current, yaw: 0, pitch: 0.78 }; paintFrame()
    },
    onFit: () => {
      if (!data.mapData) return
      data.patchPrefs({ followLoc: false }); camRef.current = fitCamera3D(data.mapData.bounds); paintFrame()
    }
  }
}

export default function Map3DOverlay(): JSX.Element {
  const data = useMap3DOverlayData()
  const { locked, bgAlpha, hovering, patch, toggleLock, capture, dragRegion, noDrag } =
    useOverlayChrome()
  const [routeHidden, setRouteHidden] = useState(false)
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const size = useContainerSize(hostRef)
  const { glCanvasRef, overlayCanvasRef, camRef, exploredPct, paintFrame } = useOverlayRenderer(
    data,
    data.prefs.followLoc,
    size
  )
  const camActions = useOverlayCamActions(data, camRef, paintFrame)
  const flashCopied = (mobName: string): void => {
    setCopiedLabel(mobName)
    setTimeout(() => setCopiedLabel((cur) => (cur === mobName ? null : cur)), 1500)
  }
  const routeVisible = !routeHidden && (data.timeAttack.data.route.length > 0 || data.timeAttack.isActiveHere)

  return (
    <div
      data-testid="map3d-overlay"
      style={{
        width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
        fontFamily: 'Inter, "Segoe UI", Roboto, system-ui, sans-serif', color: '#f2f2f2',
        background: `rgba(10, 14, 22, ${bgAlpha})`,
        border: locked ? '1px solid rgba(255,255,255,0.05)' : `1px solid ${ACCENT}66`,
        borderRadius: 8, boxSizing: 'border-box', overflow: 'hidden'
      }}
    >
      <OverlayHeader
        tag="3D"
        title={data.zoneTitle}
        titleColor={ACCENT}
        tail={buildOverlayTail(data, exploredPct, copiedLabel)}
        tailColor={copiedLabel ? '#4ade80' : undefined}
        iconAccentBg={ACCENT_BG}
        select={buildTargetCopySelect(data.timeAttack, flashCopied)}
        action={buildNextTargetAction(data.timeAttack, flashCopied)}
        chrome={{ locked, hovering, dragRegion, noDrag, toggleLock, capture }}
      />
      <Map3DOverlayViewport
        locked={locked}
        data={data}
        onSetFollow={(v) => data.patchPrefs({ followLoc: v })}
        camRef={camRef}
        paintFrame={paintFrame}
        hostRef={hostRef}
        glCanvasRef={glCanvasRef}
        overlayCanvasRef={overlayCanvasRef}
        viewportH={size.h}
      />
      {routeVisible && <Map3DTimeAttackBar ta={data.timeAttack} locked={locked} noDrag={noDrag} />}
      {!locked && (
        <Map3DOverlayControls
          prefs={data.prefs}
          manualZone={data.manualZone}
          availableZones={data.availableZones}
          onSelectZone={data.setManualZone}
          hasLoc={data.locMarker !== null}
          trailCount={data.locTrail.length}
          exploredPct={exploredPct}
          bgAlpha={bgAlpha}
          patchChrome={patch}
          noDrag={noDrag}
          onPatchPrefs={data.patchPrefs}
          onToggleCrawlMode={() => data.setCrawlMode(!data.prefs.crawlMode)}
          onToggleFollow={camActions.onToggleFollow}
          onCenterOnMe={camActions.onCenterOnMe}
          onResetNorth={camActions.onResetNorth}
          onFit={camActions.onFit}
          onClearTrail={data.clearTrail}
          onResetFog={data.resetFog}
          killMarksCount={data.killMarks.length}
          hasTrashKills={data.killMarks.some((m) => !m.isNamed)}
          onClearTrashKills={data.clearTrashKills}
          onClearAllKills={data.clearAllKills}
          routeBarOpen={routeVisible}
          routeCount={data.timeAttack.data.route.length}
          onToggleRouteBar={() => setRouteHidden((v) => !v)}
        />
      )}
    </div>
  )
}
