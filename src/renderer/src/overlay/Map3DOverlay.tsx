// ============================================================================
// overlay/Map3DOverlay.tsx — floating always-on-top transparent 3D minimap.
// ============================================================================

import { type JSX, type PointerEvent, type WheelEvent, useCallback, useEffect, useRef, useState } from 'react'
import { formatLoc } from '../features/maps/locMarker'
import { DEFAULT_LAYERS, mapFromLoc, type EqLoc } from '../features/maps/mapGeometry'
import {
  buildMvp3D,
  fitCamera3D,
  focusCamera3D,
  orbitCamera3D,
  panCamera3D,
  zoomCamera3D,
  type Camera3D
} from '../features/maps/map3dMath'
import { renderOverlay3D } from '../features/maps/map3dOverlay'
import {
  drawWebGl3D,
  initWebGl3D,
  uploadMapGeometry3D,
  type WebGl3DContext
} from '../features/maps/map3dWebgl'
import Map3DOverlayControls from './Map3DOverlayControls'
import { OverlayHeader } from './OverlayHeader'
import { useMap3DOverlayData, type Map3DOverlayData } from './useMap3DOverlayData'
import { useOverlayChrome } from './useOverlayChrome'

const ACCENT = '#22d3ee'
const ACCENT_BG = 'rgba(34, 211, 238, 0.22)'
const LOC_FLOOR_HALF_BAND = 22

interface DragState {
  mode: 'orbit' | 'pan'
  lastX: number
  lastY: number
}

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

function paintOverlayFrame(a: PaintArgs): void {
  const { ctx, glCanvas, ovCanvas, cam, data: d, followLoc, size: sz } = a
  if (!ctx || !glCanvas || !ovCanvas || !d.mapData || !cam) return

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

  const mvp = buildMvp3D({
    cam,
    zScale: d.prefs.zScale,
    width: sz.w,
    height: sz.h,
    bounds: d.mapData.bounds
  })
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
    trailStyle: {
      enabled: d.prefs.trailEnabled,
      colorId: d.prefs.trailColorId,
      size: d.prefs.trailSize
    },
    pingAgeMs: Date.now() - d.pingTs,
    zBand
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

interface ViewportProps {
  locked: boolean
  data: Map3DOverlayData
  followLoc: boolean
  onSetFollow: (v: boolean) => void
  camRef: React.MutableRefObject<Camera3D | null>
  paintFrame: () => void
  hostRef: React.RefObject<HTMLDivElement>
  glCanvasRef: React.RefObject<HTMLCanvasElement>
  overlayCanvasRef: React.RefObject<HTMLCanvasElement>
  viewportH: number
}

function Map3DOverlayViewport(p: ViewportProps): JSX.Element {
  const dragRef = useRef<DragState | null>(null)

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (p.locked || !p.camRef.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const isPan = e.button === 2 || e.shiftKey || e.button === 1
    if (isPan) p.onSetFollow(false)
    dragRef.current = { mode: isPan ? 'pan' : 'orbit', lastX: e.clientX, lastY: e.clientY }
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const d = dragRef.current
    if (!d || !p.camRef.current) return
    const dx = e.clientX - d.lastX
    const dy = e.clientY - d.lastY
    d.lastX = e.clientX
    d.lastY = e.clientY
    p.camRef.current =
      d.mode === 'orbit'
        ? orbitCamera3D(p.camRef.current, dx, dy)
        : panCamera3D(p.camRef.current, dx, dy, p.viewportH)
    p.paintFrame()
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (!dragRef.current) return
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // Ignore if pointer capture already ended.
    }
    dragRef.current = null
  }

  const onWheel = (e: WheelEvent<HTMLDivElement>): void => {
    if (p.locked || !p.camRef.current || !p.data.mapData) return
    const factor = e.deltaY > 0 ? 1.12 : 0.89
    p.camRef.current = zoomCamera3D(p.camRef.current, factor, p.data.mapData.bounds)
    p.paintFrame()
  }

  return (
    <div
      ref={p.hostRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      onWheel={onWheel}
      style={{
        position: 'relative',
        flex: 1,
        minHeight: 0,
        overflow: 'hidden',
        cursor: p.locked ? 'default' : 'grab',
        userSelect: 'none'
      }}
    >
      <canvas
        ref={p.glCanvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
      />
      <canvas
        ref={p.overlayCanvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none'
        }}
      />
      {!p.data.mapData && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 12,
            textAlign: 'center',
            fontSize: 11,
            color: 'rgba(226, 232, 240, 0.72)'
          }}
        >
          {p.data.loadError ?? 'Enter a zone in EverQuest to load its 3D map.'}
        </div>
      )}
    </div>
  )
}

function useOverlayRenderer(
  data: Map3DOverlayData,
  followLoc: boolean,
  size: { w: number; h: number }
): {
  glCanvasRef: React.RefObject<HTMLCanvasElement>
  overlayCanvasRef: React.RefObject<HTMLCanvasElement>
  camRef: React.MutableRefObject<Camera3D | null>
  paintFrame: () => void
} {
  const glCanvasRef = useRef<HTMLCanvasElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const glCtxRef = useRef<WebGl3DContext | null>(null)
  const camRef = useRef<Camera3D | null>(null)
  const initialFocusDoneRef = useRef(false)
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
    uploadMapGeometry3D(glCtxRef.current, {
      lines: data.mapData.lines,
      bounds: data.mapData.bounds,
      layers: DEFAULT_LAYERS,
      colorMode: data.prefs.colorMode
    })
  }, [data.mapData, data.prefs.colorMode])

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
    paintFrame()
    if (!data.locMarker) return
    let raf = 0
    const tick = (): void => {
      paintFrame()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [data.mapData, data.locMarker, data.locTrail, data.prefs, data.pingTs, followLoc, size, paintFrame])

  return { glCanvasRef, overlayCanvasRef, camRef, paintFrame }
}

export default function Map3DOverlay(): JSX.Element {
  const data = useMap3DOverlayData()
  const { locked, bgAlpha, hovering, patch, toggleLock, capture, dragRegion, noDrag } =
    useOverlayChrome()
  const [followLoc, setFollowLoc] = useState(true)
  const hostRef = useRef<HTMLDivElement>(null)
  const size = useContainerSize(hostRef)
  const { glCanvasRef, overlayCanvasRef, camRef, paintFrame } = useOverlayRenderer(
    data,
    followLoc,
    size
  )

  const onToggleFollow = (): void => {
    setFollowLoc((prev) => {
      const next = !prev
      if (next && camRef.current && data.locMarker && data.mapData) {
        camRef.current = focusCamera3D(camRef.current, mapFromLoc(data.locMarker), data.mapData.bounds)
      }
      return next
    })
  }

  return (
    <div
      data-testid="map3d-overlay"
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'Inter, "Segoe UI", Roboto, system-ui, sans-serif',
        color: '#f2f2f2',
        background: `rgba(10, 14, 22, ${bgAlpha})`,
        border: locked ? '1px solid rgba(255,255,255,0.05)' : `1px solid ${ACCENT}66`,
        borderRadius: 8,
        boxSizing: 'border-box',
        overflow: 'hidden'
      }}
    >
      <OverlayHeader
        tag="3D"
        title={data.zoneTitle}
        titleColor={ACCENT}
        tail={data.locMarker ? formatLoc(data.locMarker) : undefined}
        iconAccentBg={ACCENT_BG}
        chrome={{ locked, hovering, dragRegion, noDrag, toggleLock, capture }}
      />
      <Map3DOverlayViewport
        locked={locked}
        data={data}
        followLoc={followLoc}
        onSetFollow={setFollowLoc}
        camRef={camRef}
        paintFrame={paintFrame}
        hostRef={hostRef}
        glCanvasRef={glCanvasRef}
        overlayCanvasRef={overlayCanvasRef}
        viewportH={size.h}
      />
      {!locked && (
        <Map3DOverlayControls
          prefs={data.prefs}
          followLoc={followLoc}
          trailCount={data.locTrail.length}
          bgAlpha={bgAlpha}
          patchChrome={patch}
          noDrag={noDrag}
          onPatchPrefs={data.patchPrefs}
          onToggleFollow={onToggleFollow}
          onResetNorth={() => {
            if (!camRef.current) return
            camRef.current = { ...camRef.current, yaw: 0, pitch: 0.78 }
            paintFrame()
          }}
          onFit={() => {
            if (!data.mapData) return
            setFollowLoc(false)
            camRef.current = fitCamera3D(data.mapData.bounds)
            paintFrame()
          }}
          onClearTrail={data.clearTrail}
        />
      )}
    </div>
  )
}
