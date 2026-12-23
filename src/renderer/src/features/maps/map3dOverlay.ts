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
import {
  resolveTrailColor,
  resolveTrailSize,
  type TrailDotSize
} from './map3dPrefs'
import {
  computeFogBounds,
  isNamedMobLabel,
  isPointExplored,
  resolveFogRadius
} from './mapCrawl'
import type { FogRenderState } from './map3dWebgl'
import type { KillMark } from './mapKillMarks'
import type { PlacedPin } from './mobPins'

export interface TrailRenderStyle {
  enabled: boolean
  colorId: string
  size: TrailDotSize
}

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
  trailStyle: TrailRenderStyle
  pingAgeMs: number
  zBand: readonly [number, number] | null
  hideNameds?: boolean
  fog?: FogRenderState
  killMarks?: readonly KillMark[]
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

function labelHighlighted(
  pt: MapPoint,
  zBand: readonly [number, number] | null,
  fog: FogRenderState | undefined,
  fogCtx: { spec: ReturnType<typeof resolveFogRadius>; box: ReturnType<typeof computeFogBounds> } | null
): boolean {
  const inBand = !zBand || (pt.z >= zBand[0] && pt.z <= zBand[1])
  if (!inBand) return false
  if (!fog?.enabled || !fogCtx) return true
  return isPointExplored(pt, fog.nodes, fogCtx.spec, fogCtx.box)
}

function drawLabels(p: Overlay3DParams): void {
  const { ctx, points, layers, zBand, hideNameds, fog } = p
  if (!layers[1]) return
  const cellW = 105
  const cellH = 22
  const taken = new Set<string>()
  const fogCtx = fog?.enabled
    ? (() => {
        const spec = resolveFogRadius(fog.radius)
        return { spec, box: computeFogBounds(fog.nodes, spec) }
      })()
    : null

  ctx.font = '500 11px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  const view = viewOf(p)
  for (const pt of points) {
    if (!layers[pt.layer] || (hideNameds && isNamedMobLabel(pt))) continue
    const s = projectPoint3D(pt, view)
    if (!s.visible) continue
    const cellKey = `${Math.floor(s.px / cellW)}:${Math.floor(s.py / cellH)}`
    if (taken.has(cellKey)) continue
    taken.add(cellKey)

    const bright = labelHighlighted(pt, zBand, fog, fogCtx)
    ctx.fillStyle = bright ? 'rgba(226, 232, 240, 0.9)' : 'rgba(148, 163, 184, 0.25)'
    ctx.beginPath()
    ctx.arc(s.px, s.py, 2.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillText(pt.display.slice(0, 26), s.px + 5, s.py)
  }
}

function drawMobPins(p: Overlay3DParams): void {
  const { ctx, pins, selectedPinId, bounds, hideNameds } = p
  const midZ = (bounds.minZ + bounds.maxZ) / 2
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  const view = viewOf(p)
  for (const placed of pins) {
    const isSel = placed.row.id === selectedPinId
    if (hideNameds && !isSel) continue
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

function drawTrailDots(
  ctx: CanvasRenderingContext2D,
  projected: readonly { px: number; py: number; visible: boolean }[],
  rgb: readonly [number, number, number],
  dotRadius: number
): void {
  const [r, g, b] = rgb
  const total = projected.length
  for (let i = 0; i < total; i++) {
    const s = projected[i]
    if (!s.visible) continue
    const recency = total > 1 ? 0.45 + 0.55 * (i / (total - 1)) : 1
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${recency.toFixed(2)})`
    ctx.beginPath()
    ctx.arc(s.px, s.py, dotRadius, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = `rgba(255, 255, 255, ${(recency * 0.85).toFixed(2)})`
    ctx.lineWidth = 1.4
    ctx.stroke()
  }
}

function drawLocTrail(p: Overlay3DParams): void {
  const { ctx, locTrail, trailStyle } = p
  if (!trailStyle.enabled || locTrail.length === 0) return
  const color = resolveTrailColor(trailStyle.colorId)
  const spec = resolveTrailSize(trailStyle.size)
  const [r, g, b] = color.rgb
  const view = viewOf(p)
  const projected = locTrail.map((loc) => projectPoint3D(mapFromLoc(loc), view))

  if (projected.length >= 2) {
    ctx.save()
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.72)`
    ctx.lineWidth = spec.lineWidth
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    let started = false
    for (const s of projected) {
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
  drawTrailDots(ctx, projected, color.rgb, spec.dotRadius)
}

function drawLocBeacon(p: Overlay3DParams): void {
  const { ctx, locMarker, bounds, pingAgeMs, trailStyle } = p
  if (!locMarker) return
  const color = resolveTrailColor(trailStyle.colorId)
  const spec = resolveTrailSize(trailStyle.size)
  const [r, g, b] = color.rgb
  const view = viewOf(p)
  const mapPos = mapFromLoc(locMarker)
  const head = projectPoint3D(mapPos, view)
  if (!head.visible) return

  const base = projectPoint3D({ x: mapPos.x, y: mapPos.y, z: bounds.minZ }, view)
  if (base.visible) {
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.65)`
    ctx.lineWidth = 1.6
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.moveTo(base.px, base.py)
    ctx.lineTo(head.px, head.py)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.5)`
    ctx.beginPath()
    ctx.arc(base.px, base.py, 4, 0, Math.PI * 2)
    ctx.fill()
  }

  const cycle = (pingAgeMs % 1400) / 1400
  const ringR = spec.beaconRadius + 3 + cycle * 28
  const ringAlpha = Math.max(0, 1 - cycle)
  ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${ringAlpha.toFixed(2)})`
  ctx.lineWidth = 2.6
  ctx.beginPath()
  ctx.arc(head.px, head.py, ringR, 0, Math.PI * 2)
  ctx.stroke()

  ctx.fillStyle = color.hex
  ctx.beginPath()
  ctx.arc(head.px, head.py, spec.beaconRadius, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 2.2
  ctx.stroke()

  const label = `YOU: ${formatLoc(locMarker)}`
  ctx.font = '700 11px system-ui, sans-serif'
  const textW = ctx.measureText(label).width
  const bx = head.px + spec.beaconRadius + 7
  const by = head.py - 11
  ctx.fillStyle = 'rgba(8, 18, 32, 0.92)'
  ctx.strokeStyle = color.hex
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.roundRect(bx, by - 10, textW + 12, 20, 4)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#f8fafc'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, bx + 6, by)
}

function drawDiamond(ctx: CanvasRenderingContext2D, px: number, py: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(px, py - r)
  ctx.lineTo(px + r, py)
  ctx.lineTo(px, py + r)
  ctx.lineTo(px - r, py)
  ctx.closePath()
}

const RARE_KILL_STYLE = {
  r: 6,
  fill: '#fbbf24',
  stroke: '#ffffff',
  lineWidth: 2,
  font: '700 11px system-ui, sans-serif',
  textColor: '#fef08a',
  halo: true
} as const

const NAMED_KILL_STYLE = {
  r: 5.2,
  fill: '#f59e0b',
  stroke: '#fef3c7',
  lineWidth: 1.5,
  font: '600 11px system-ui, sans-serif',
  textColor: '#fde68a',
  halo: false
} as const

const TRASH_KILL_STYLE = {
  r: 3.8,
  fill: '#fb7185',
  stroke: '#ffe4e6',
  lineWidth: 1.1,
  font: '500 10px system-ui, sans-serif',
  textColor: 'rgba(254, 205, 211, 0.88)',
  halo: false
} as const

function styleForKillMark(mark: KillMark): typeof RARE_KILL_STYLE | typeof NAMED_KILL_STYLE | typeof TRASH_KILL_STYLE {
  if (mark.isRare) return RARE_KILL_STYLE
  return mark.isNamed ? NAMED_KILL_STYLE : TRASH_KILL_STYLE
}

function drawKillMarkItem(
  p: Overlay3DParams,
  mark: KillMark,
  view: ProjectView3D,
  taken: Set<string>
): void {
  const { ctx, zBand } = p
  const s = projectPoint3D(mark, view)
  if (!s.visible) return
  const inBand = !zBand || (mark.z >= zBand[0] && mark.z <= zBand[1])
  const st = styleForKillMark(mark)

  ctx.save()
  ctx.globalAlpha = inBand ? 1 : 0.28
  if (st.halo) {
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.arc(s.px, s.py, st.r + 4, 0, Math.PI * 2)
    ctx.stroke()
  }
  drawDiamond(ctx, s.px, s.py, st.r)
  ctx.fillStyle = st.fill
  ctx.fill()
  ctx.strokeStyle = st.stroke
  ctx.lineWidth = st.lineWidth
  ctx.stroke()

  const cellKey = `${Math.floor(s.px / 110)}:${Math.floor(s.py / 18)}`
  if (!taken.has(cellKey)) {
    taken.add(cellKey)
    const prefix = mark.isRare ? '★ ' : ''
    const base = `${prefix}${mark.name.slice(0, 26)}`
    const label = mark.count > 1 ? `${base} x${String(mark.count)}` : base
    ctx.font = st.font
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const tx = s.px + st.r + (st.halo ? 7 : 4)
    ctx.fillStyle = 'rgba(8, 12, 22, 0.85)'
    ctx.fillText(label, tx + 1, s.py + 1)
    ctx.fillStyle = st.textColor
    ctx.fillText(label, tx, s.py)
  }
  ctx.restore()
}

function drawKillMarks(p: Overlay3DParams): void {
  const { killMarks } = p
  if (!killMarks || killMarks.length === 0) return
  const view = viewOf(p)
  const taken = new Set<string>()
  // Priority order: confirmed Rare Creatures first, then heuristic Named, then trash.
  for (const m of killMarks) {
    if (m.isRare) drawKillMarkItem(p, m, view, taken)
  }
  for (const m of killMarks) {
    if (!m.isRare && m.isNamed) drawKillMarkItem(p, m, view, taken)
  }
  for (const m of killMarks) {
    if (!m.isRare && !m.isNamed) drawKillMarkItem(p, m, view, taken)
  }
}

/** Paint the entire 2D overlay layer over the 3D WebGL frame. */
export function renderOverlay3D(p: Overlay3DParams): void {
  p.ctx.clearRect(0, 0, p.width, p.height)
  drawCompass(p)
  drawLabels(p)
  drawMobPins(p)
  drawKillMarks(p)
  drawLocTrail(p)
  drawLocBeacon(p)
}
