// ============================================================================
// features/maps/map3dOverlayMarks.ts — 3D kill marks & Time Attack route path.
// ============================================================================

import { projectPoint3D, type ProjectView3D } from './map3dMath'
import type { CrawlRouteMob } from './crawlTimeAttack'
import type { KillMark } from './mapKillMarks'

export interface MarksDrawContext {
  ctx: CanvasRenderingContext2D
  view: ProjectView3D
  zBand: readonly [number, number] | null
  killMarks?: readonly KillMark[]
  routeMobs?: readonly CrawlRouteMob[]
  activeTargetId?: string | null
  completedTargetIds?: readonly string[]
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

function drawDiamond(ctx: CanvasRenderingContext2D, px: number, py: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(px, py - r)
  ctx.lineTo(px + r, py)
  ctx.lineTo(px, py + r)
  ctx.lineTo(px - r, py)
  ctx.closePath()
}

function drawKillMarkItem(p: MarksDrawContext, mark: KillMark, taken: Set<string>): void {
  const { ctx, view, zBand } = p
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

export function drawKillMarks(p: MarksDrawContext): void {
  const { killMarks } = p
  if (!killMarks || killMarks.length === 0) return
  const taken = new Set<string>()
  for (const m of killMarks) {
    if (m.isRare) drawKillMarkItem(p, m, taken)
  }
  for (const m of killMarks) {
    if (!m.isRare && m.isNamed) drawKillMarkItem(p, m, taken)
  }
  for (const m of killMarks) {
    if (!m.isRare && !m.isNamed) drawKillMarkItem(p, m, taken)
  }
}

function drawRoutePolyline(
  ctx: CanvasRenderingContext2D,
  projected: readonly { s: { px: number; py: number; visible: boolean } }[]
): void {
  if (projected.length < 2) return
  ctx.save()
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)'
  ctx.lineWidth = 2.2
  ctx.setLineDash([7, 5])
  ctx.beginPath()
  let started = false
  for (const { s } of projected) {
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

function badgeColorFor(isActive: boolean, isDone: boolean): string {
  if (isActive) return '#22d3ee'
  return isDone ? '#22c55e' : '#eab308'
}

export function drawRoutePath(p: MarksDrawContext): void {
  const { ctx, view, routeMobs, activeTargetId, completedTargetIds } = p
  if (!routeMobs || routeMobs.length === 0) return
  const done = new Set(completedTargetIds ?? [])
  const projected = routeMobs.map((m) => ({ m, s: projectPoint3D(m, view) }))
  drawRoutePolyline(ctx, projected)

  ctx.font = '700 10px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let i = 0; i < projected.length; i++) {
    const { m, s } = projected[i]
    if (!s.visible) continue
    const isActive = m.id === activeTargetId
    const isDone = done.has(m.id)
    ctx.save()
    ctx.globalAlpha = isDone ? 0.45 : 1
    ctx.fillStyle = badgeColorFor(isActive, isDone)
    ctx.beginPath()
    ctx.arc(s.px, s.py, isActive ? 10 : 8, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#0f172a'
    ctx.lineWidth = 1.6
    ctx.stroke()
    ctx.fillStyle = '#0f172a'
    ctx.fillText(String(i + 1), s.px, s.py)
    ctx.restore()
  }
}
