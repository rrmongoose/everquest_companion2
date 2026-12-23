// ============================================================================
// overlay/Map3DOverlayViewport.tsx — interactive WebGL + 2D overlay canvas box.
// ============================================================================

import { type JSX, type PointerEvent, type WheelEvent, useRef } from 'react'
import { orbitCamera3D, panCamera3D, zoomCamera3D, type Camera3D } from '../features/maps/map3dMath'
import type { Map3DOverlayData } from './useMap3DOverlayData'

interface DragState {
  mode: 'orbit' | 'pan'
  lastX: number
  lastY: number
}

export interface Map3DOverlayViewportProps {
  locked: boolean
  data: Map3DOverlayData
  onSetFollow: (v: boolean) => void
  camRef: React.MutableRefObject<Camera3D | null>
  paintFrame: () => void
  hostRef: React.RefObject<HTMLDivElement>
  glCanvasRef: React.RefObject<HTMLCanvasElement>
  overlayCanvasRef: React.RefObject<HTMLCanvasElement>
  viewportH: number
}

export default function Map3DOverlayViewport(p: Map3DOverlayViewportProps): JSX.Element {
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
