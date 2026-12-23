// ============================================================================
// features/maps/MapCanvas3D.tsx — interactive 3D WebGL map viewport with /loc ping.
// ============================================================================

import {
  type JSX,
  type PointerEvent,
  type WheelEvent,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'
import { Box, Button, Chip, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import ExploreIcon from '@mui/icons-material/Explore'
import MyLocationIcon from '@mui/icons-material/MyLocation'
import type { MapData } from '@shared/maps'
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
import { renderOverlay3D } from './map3dOverlay'
import {
  drawWebGl3D,
  initWebGl3D,
  uploadMapGeometry3D,
  type Map3DColorMode,
  type WebGl3DContext
} from './map3dWebgl'
import type { PlacedPin } from './mobPins'

interface HudControlsProps {
  colorMode: Map3DColorMode
  zScale: number
  highlightLocFloor: boolean
  hasLoc: boolean
  trailCount: number
  onColorMode: (m: Map3DColorMode) => void
  onZScale: (s: number) => void
  onToggleLocFloor: () => void
  onResetNorth: () => void
  onFit: () => void
  onFlyToLoc: () => void
  onClearTrail: () => void
}

function Map3DHud(p: HudControlsProps): JSX.Element {
  return (
    <Paper
      variant="outlined"
      sx={{
        position: 'absolute',
        left: 10,
        bottom: 10,
        px: 1,
        py: 0.75,
        bgcolor: 'rgba(10, 15, 25, 0.86)',
        backdropFilter: 'blur(4px)',
        zIndex: 3
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Stack spacing={0.5}>
        <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={p.colorMode}
            onChange={(_e, v: Map3DColorMode | null) => {
              if (v) p.onColorMode(v)
            }}
          >
            <ToggleButton value="elevation" sx={{ py: 0.25, px: 0.85, fontSize: 11 }}>
              Elevation
            </ToggleButton>
            <ToggleButton value="pack" sx={{ py: 0.25, px: 0.85, fontSize: 11 }}>
              Pack
            </ToggleButton>
          </ToggleButtonGroup>

          <ToggleButtonGroup
            size="small"
            exclusive
            value={p.zScale}
            onChange={(_e, v: number | null) => {
              if (v) p.onZScale(v)
            }}
          >
            {[1, 2, 3].map((s) => (
              <ToggleButton key={s} value={s} sx={{ py: 0.25, px: 0.75, fontSize: 11 }}>
                {s}x Z
              </ToggleButton>
            ))}
          </ToggleButtonGroup>

          <Button size="small" variant="text" startIcon={<ExploreIcon fontSize="small" />} onClick={p.onResetNorth} sx={{ py: 0.25, fontSize: 11 }}>
            North
          </Button>
          <Button size="small" variant="text" onClick={p.onFit} sx={{ py: 0.25, fontSize: 11 }}>
            Fit 3D
          </Button>
          {p.hasLoc && (
            <>
              <Button size="small" variant="outlined" color="info" startIcon={<MyLocationIcon fontSize="small" />} onClick={p.onFlyToLoc} sx={{ py: 0.25, fontSize: 11 }}>
                Fly to /loc
              </Button>
              <Chip
                size="small"
                label={p.highlightLocFloor ? 'My Z floor: ON' : 'My Z floor: OFF'}
                color={p.highlightLocFloor ? 'info' : 'default'}
                variant={p.highlightLocFloor ? 'filled' : 'outlined'}
                onClick={p.onToggleLocFloor}
                sx={{ height: 22, fontSize: 11 }}
              />
            </>
          )}
          {p.trailCount > 1 && (
            <Button size="small" variant="text" color="warning" onClick={p.onClearTrail} sx={{ py: 0.25, fontSize: 11 }}>
              Clear trail ({p.trailCount})
            </Button>
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
          Drag: Rotate | Right-drag or Shift+drag: Pan | Scroll: Zoom | Paste or run /loc to ping 3D beacon
        </Typography>
      </Stack>
    </Paper>
  )
}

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
  zScale: number
  highlightLocFloor: boolean
  props: MapCanvas3DProps
}

function use3DRenderLoop(a: RenderLoopArgs): void {
  const { glCanvasRef, overlayCanvasRef, glCtxRef, camRef, pingStartRef, size, zScale, highlightLocFloor, props } = a
  const { data, layers, zBand, pins, selectedPinId, locMarker, locTrail } = props
  useEffect(() => {
    let raf = 0
    const drawFrame = (): void => {
      const glCanvas = glCanvasRef.current
      const ovCanvas = overlayCanvasRef.current
      const glCtx = glCtxRef.current
      if (glCanvas && ovCanvas && glCtx) {
        const dpr = window.devicePixelRatio || 1
        const pw = Math.max(1, Math.round(size.w * dpr))
        const ph = Math.max(1, Math.round(size.h * dpr))
        if (glCanvas.width !== pw || glCanvas.height !== ph) {
          glCanvas.width = pw
          glCanvas.height = ph
        }
        if (ovCanvas.width !== pw || ovCanvas.height !== ph) {
          ovCanvas.width = pw
          ovCanvas.height = ph
        }
        const activeBand: readonly [number, number] | null =
          highlightLocFloor && locMarker ? [locMarker.z - 35, locMarker.z + 35] : zBand
        const mvp = buildMvp3D({ cam: camRef.current, zScale, width: size.w, height: size.h, bounds: data.bounds })
        drawWebGl3D(glCtx, mvp, zScale, activeBand)

        const ovCtx = ovCanvas.getContext('2d')
        if (ovCtx) {
          ovCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
          renderOverlay3D({
            ctx: ovCtx,
            width: size.w,
            height: size.h,
            mvp,
            zScale,
            bounds: data.bounds,
            points: data.points,
            layers,
            pins,
            selectedPinId,
            locMarker,
            locTrail,
            pingAgeMs: Date.now() - pingStartRef.current,
            zBand: activeBand
          })
        }
      }
      raf = requestAnimationFrame(drawFrame)
    }
    raf = requestAnimationFrame(drawFrame)
    return () => cancelAnimationFrame(raf)
  }, [glCanvasRef, overlayCanvasRef, glCtxRef, camRef, pingStartRef, size, data, layers, pins, selectedPinId, locMarker, locTrail, zScale, zBand, highlightLocFloor])
}

function use3DInteractions(
  camRef: React.MutableRefObject<Camera3D>,
  bounds: MapData['bounds'],
  viewportH: number
): {
  onPointerDown: (e: PointerEvent<HTMLDivElement>) => void
  onPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  onPointerUp: () => void
  onWheel: (e: WheelEvent<HTMLDivElement>) => void
} {
  const dragRef = useRef<{ mode: 'orbit' | 'pan'; x: number; y: number } | null>(null)
  const onPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { mode: e.button === 2 || e.shiftKey ? 'pan' : 'orbit', x: e.clientX, y: e.clientY }
  }, [])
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

export default function MapCanvas3D(props: MapCanvas3DProps): JSX.Element {
  const { data, layers, selectedAt, locMarker, locTrail, pingNonce, onClearTrail } = props
  const hostRef = useRef<HTMLDivElement>(null)
  const glCanvasRef = useRef<HTMLCanvasElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const glCtxRef = useRef<WebGl3DContext | null>(null)
  const camRef = useRef<Camera3D>(fitCamera3D(data.bounds))
  const pingStartRef = useRef<number>(Date.now())

  const size = useElementSize(hostRef)
  const [colorMode, setColorMode] = useState<Map3DColorMode>('elevation')
  const [zScale, setZScale] = useState<number>(1)
  const [highlightLocFloor, setHighlightLocFloor] = useState(false)
  const [glFailed, setGlFailed] = useState(false)

  useEffect(() => {
    camRef.current = fitCamera3D(data.bounds)
  }, [data.zone, data.bounds])

  useEffect(() => {
    if (!locMarker) return
    pingStartRef.current = Date.now()
    camRef.current = focusCamera3D(camRef.current, mapFromLoc(locMarker), data.bounds)
  }, [pingNonce, locMarker, data.bounds])

  useEffect(() => {
    if (!selectedAt) return
    camRef.current = focusCamera3D(
      camRef.current,
      { x: selectedAt.x, y: selectedAt.y, z: selectedAt.z ?? (data.bounds.minZ + data.bounds.maxZ) / 2 },
      data.bounds
    )
  }, [selectedAt, data.bounds])

  useEffect(() => {
    const canvas = glCanvasRef.current
    if (!canvas) return
    const ctx = initWebGl3D(canvas)
    if (!ctx) setGlFailed(true)
    else glCtxRef.current = ctx
  }, [])

  useEffect(() => {
    const ctx = glCtxRef.current
    if (ctx) uploadMapGeometry3D(ctx, { lines: data.lines, bounds: data.bounds, layers, colorMode })
  }, [data.lines, data.bounds, layers, colorMode])

  use3DRenderLoop({ glCanvasRef, overlayCanvasRef, glCtxRef, camRef, pingStartRef, size, zScale, highlightLocFloor, props })
  const handlers = use3DInteractions(camRef, data.bounds, size.h)

  return (
    <Box
      ref={hostRef}
      data-testid="maps-surface-3d"
      {...handlers}
      onContextMenu={(e) => e.preventDefault()}
      sx={{
        position: 'relative',
        flexGrow: 1,
        minHeight: 0,
        overflow: 'hidden',
        borderRadius: 1,
        bgcolor: '#0e131d',
        touchAction: 'none',
        cursor: 'grab'
      }}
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
            colorMode={colorMode}
            zScale={zScale}
            highlightLocFloor={highlightLocFloor}
            hasLoc={locMarker !== null}
            trailCount={locTrail.length}
            onColorMode={setColorMode}
            onZScale={setZScale}
            onToggleLocFloor={() => setHighlightLocFloor((v) => !v)}
            onResetNorth={() => { camRef.current = { ...camRef.current, yaw: 0 } }}
            onFit={() => { camRef.current = fitCamera3D(data.bounds) }}
            onFlyToLoc={() => {
              if (!locMarker) return
              pingStartRef.current = Date.now()
              camRef.current = focusCamera3D(camRef.current, mapFromLoc(locMarker), data.bounds)
            }}
            onClearTrail={onClearTrail}
          />
        </>
      )}
    </Box>
  )
}
