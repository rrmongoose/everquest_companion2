// ============================================================================
// features/maps/map3dOverlay.ts — crisp 2D canvas overlay projected onto 3D WebGL view.
// ============================================================================
//
// Renders compass cardinals, decluttered map labels, mob pins, 3D breadcrumb trail,
// and an animated pulsing `/loc` ping beacon with vertical elevation pillar.

import type { MapBounds, MapPoint } from '@shared/maps'
import { formatLoc } from './locMarker'
import { mapFromLoc, type EqLoc, type LayerMask, type MapCoord } from './mapGeometry'
import { projectPoint3D, type ProjectView3D } from './map3dMath'
import type { PlacedPin } from './mobPins'

function viewOf(p: Overlay3DParams): ProjectView3D {
  return { zScale: p.zScale, mvp: p.mvp, width: p.width, height: p.height }
}

export interface Overlay3DParams {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  mvp: Float32Array
  zScale: number
  bounds: MapBounds
  points: readonly MapPoint[]
  layers: LayerMask
  pins: readonly PlacedPin[]
  selectedPinId: string | null
  locMarker: EqLoc | null
  locTrail: readonly EqLoc[]
  pingAgeMs: number
  zBand: readonly [number, number] | null
}

function drawCompass(p: Overlay3DParams): void {
  const { ctx, bounds } = p
  const cx = (bounds.minX + bounds.maxX) / 2
  const cy = (bounds.minY + bounds.maxY) / 2
  const padX = Math.max(80, (bounds.maxX - bounds.minX) * 0.56)
  const padY = Math.max(80, (bounds.maxY - bounds.minY) * 0.56)
  const z = bounds.minZ
  const dirs: [string, MapCoord, string][] = [
    ['N', { x: cx, y: cy - padY, z }, '#38bdf8'],
    ['S', { x: cx, y: cy + padY, z }, '#94a3b8'],
    ['E', { x: cx + padX, y: cy, z }, '#94a3b8'],
    ['W', { x: cx - padX, y: cy, z }, '#94a3b8']
  ]

  ctx.font = '700 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const view = viewOf(p)
  for (const [label, pos, color] of dirs) {
    const s = projectPoint3D(pos, view)
    if (!s.visible) continue
    ctx.fillStyle = 'rgba(10, 15, 25, 0.78)'
    ctx.beginPath()
    ctx.arc(s.px, s.py, 12, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = color
    ctx.fillText(label, s.px, s.py)
  }
}

function drawLabels(p: Overlay3DParams): void {
  const { ctx, points, layers, zBand } = p
  if (!layers[1]) return
  const cellW = 105
  const cellH = 22
  const taken = new Set<string>()

  ctx.font = '500 11px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  const view = viewOf(p)
  for (const pt of points) {
    if (!layers[pt.layer]) continue
    const s = projectPoint3D(pt, view)
    if (!s.visible) continue
    const inBand = !zBand || (pt.z >= zBand[0] && pt.z <= zBand[1])
    const gx = Math.floor(s.px / cellW)
    const gy = Math.floor(s.py / cellH)
    const cellKey = `${gx}:${gy}`
    if (taken.has(cellKey)) continue
    taken.add(cellKey)

    ctx.fillStyle = inBand ? 'rgba(226, 232, 240, 0.88)' : 'rgba(148, 163, 184, 0.25)'
    ctx.beginPath()
    ctx.arc(s.px, s.py, 2.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillText(pt.display.slice(0, 26), s.px + 5, s.py)
  }
}

function drawMobPins(p: Overlay3DParams): void {
  const { ctx, pins, selectedPinId, bounds } = p
  const midZ = (bounds.minZ + bounds.maxZ) / 2
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  const view = viewOf(p)
  for (const placed of pins) {
    const isSel = placed.row.id === selectedPinId
    const s = projectPoint3D({ x: placed.pin.x, y: placed.pin.y, z: midZ }, view)
    if (!s.visible) continue
    ctx.fillStyle = isSel ? '#f59e0b' : '#f97316'
    ctx.beginPath()
    ctx.arc(s.px, s.py, isSel ? 5.5 : 3.5, 0, Math.PI * 2)
    ctx.fill()
    if (isSel) {
      ctx.strokeStyle = '#fde68a'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(s.px, s.py, 11, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#fef3c7'
      ctx.fillText(placed.row.name, s.px + 14, s.py)
    }
  }
}

function drawLocTrail(p: Overlay3DParams): void {
  const { ctx, locTrail } = p
  if (locTrail.length < 2) return
  ctx.save()
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)'
  ctx.lineWidth = 2
  ctx.setLineDash([5, 4])
  ctx.beginPath()
  let started = false
  const view = viewOf(p)
  for (const loc of locTrail) {
    const s = projectPoint3D(mapFromLoc(loc), view)
    if (!s.visible) {
      started = false
      continue
    }
    if (!started) {
      ctx.moveTo(s.px, s.py)
      started = true
    } else {
      ctx.lineTo(s.px, s.py)
    }
  }
  ctx.stroke()
  ctx.restore()
}

function drawLocBeacon(p: Overlay3DParams): void {
  const { ctx, locMarker, bounds, pingAgeMs } = p
  if (!locMarker) return
  const view = viewOf(p)
  const mapPos = mapFromLoc(locMarker)
  const head = projectPoint3D(mapPos, view)
  if (!head.visible) return

  // Vertical elevation drop pillar down to minZ so floor height is immediately legible
  const base = projectPoint3D({ x: mapPos.x, y: mapPos.y, z: bounds.minZ }, view)
  if (base.visible) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)'
    ctx.lineWidth = 1.5
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.moveTo(base.px, base.py)
    ctx.lineTo(head.px, head.py)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = 'rgba(56, 189, 248, 0.45)'
    ctx.beginPath()
    ctx.arc(base.px, base.py, 3.5, 0, Math.PI * 2)
    ctx.fill()
  }

  // Animated expanding radar ping rings
  const cycle = ((pingAgeMs % 1400) / 1400)
  const ringR = 8 + cycle * 26
  const ringAlpha = Math.max(0, 1 - cycle)
  ctx.strokeStyle = `rgba(34, 211, 238, ${ringAlpha.toFixed(2)})`
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.arc(head.px, head.py, ringR, 0, Math.PI * 2)
  ctx.stroke()

  // Core glowing beacon dot
  ctx.fillStyle = '#22d3ee'
  ctx.beginPath()
  ctx.arc(head.px, head.py, 6, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 2
  ctx.stroke()

  // Crisp floating label pill
  const label = `YOU: ${formatLoc(locMarker)}`
  ctx.font = '700 11px system-ui, sans-serif'
  const textW = ctx.measureText(label).width
  const bx = head.px + 11
  const by = head.py - 11
  ctx.fillStyle = 'rgba(8, 18, 32, 0.9)'
  ctx.strokeStyle = '#22d3ee'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.roundRect(bx, by - 10, textW + 12, 20, 4)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#e0f2fe'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, bx + 6, by)
}

/** Paint the entire 2D overlay layer over the 3D WebGL frame. */
export function renderOverlay3D(p: Overlay3DParams): void {
  p.ctx.clearRect(0, 0, p.width, p.height)
  drawCompass(p)
  drawLabels(p)
  drawMobPins(p)
  drawLocTrail(p)
  drawLocBeacon(p)
}
