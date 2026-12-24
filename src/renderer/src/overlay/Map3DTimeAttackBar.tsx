// ============================================================================
// overlay/Map3DTimeAttackBar.tsx — compact MUI-free Time Attack route strip.
// ============================================================================

import { type CSSProperties, type JSX, useState } from 'react'
import {
  computeMobSpawnPct,
  formatRunClock,
  formatSplitDelta,
  formatWayCommand,
  type CrawlRouteMob,
  type CrawlSplit
} from '../features/maps/crawlTimeAttack'
import type { CrawlTimeAttackHandle } from '../features/maps/useCrawlTimeAttack'
import type { OverlayHeaderSelect } from './OverlayHeader'

export interface Map3DTimeAttackBarProps {
  ta: CrawlTimeAttackHandle
  locked: boolean
  noDrag: CSSProperties
}

/** Build the locked-compatible OverlayHeader target dropdown for instant `/way` clipboard copy. */
export function buildTargetCopySelect(
  ta: CrawlTimeAttackHandle,
  onCopied: (mobName: string) => void
): OverlayHeaderSelect | undefined {
  if (ta.data.route.length === 0) return undefined
  const active = ta.isActiveHere ? ta.active : null
  const killed = new Set(active?.killedIds ?? [])
  const skipped = new Set(active?.skippedIds ?? [])
  return {
    accent: '#22d3ee',
    value: ta.nextTarget?.id ?? ta.data.route[0].id,
    rows: ta.data.route.map((mob, idx) => {
      const tag = killed.has(mob.id) ? ' [OK]' : skipped.has(mob.id) ? ' [SKIP]' : ''
      const pct = computeMobSpawnPct(mob, ta.data.runs.length)
      const pctText = pct !== null ? `${String(pct)}% (${String(mob.timedKills)}/${String(ta.data.runs.length)})` : 'Click to copy /way'
      return {
        value: mob.id,
        label: `#${String(idx + 1)} ${mob.name}${tag}`,
        rate: formatWayCommand(mob),
        timing: pctText,
        live: ta.nextTarget?.id === mob.id
      }
    }),
    onChange: (mobId) => {
      const mob = ta.data.route.find((m) => m.id === mobId)
      if (!mob) return
      ta.copyWay(mob)
      onCopied(mob.name)
    }
  }
}

function miniBtn(accent?: string): CSSProperties {
  return {
    padding: '1px 5px',
    borderRadius: 3,
    border: accent ? `1px solid ${accent}` : '1px solid rgba(255,255,255,0.2)',
    background: accent ? `${accent}26` : 'rgba(255,255,255,0.06)',
    color: accent ?? '#e2e8f0',
    fontSize: 9.5,
    fontWeight: 600,
    cursor: 'pointer',
    lineHeight: 1.35,
    fontFamily: 'inherit',
    flexShrink: 0
  }
}

function OverlaySplitText({ split }: { split: CrawlSplit }): JSX.Element {
  const ahead = split.deltaVsPbMs !== null && split.deltaVsPbMs <= 0
  const delta = split.deltaVsPbMs !== null ? ` ${formatSplitDelta(split.deltaVsPbMs)}` : ''
  return (
    <span style={{ fontSize: 9.5, fontVariantNumeric: 'tabular-nums', color: ahead ? '#4ade80' : '#fbbf24' }}>
      {formatRunClock(split.elapsedMs)}
      {delta}
    </span>
  )
}

function OverlayRowActions({
  mob,
  ta,
  skipped,
  copied,
  onCopy
}: {
  mob: CrawlRouteMob
  ta: CrawlTimeAttackHandle
  skipped: boolean
  copied: boolean
  onCopy: (mob: CrawlRouteMob) => void
}): JSX.Element {
  return (
    <>
      <button
        type="button"
        aria-label={`Copy /way for ${mob.name}`}
        style={miniBtn(copied ? '#4ade80' : '#22d3ee')}
        onClick={() => onCopy(mob)}
      >
        {copied ? 'Copied' : '/way'}
      </button>
      {ta.isActiveHere && (
        <button
          type="button"
          style={miniBtn()}
          onClick={() => (skipped ? ta.unskipMob(mob.id) : ta.skipMob(mob.id))}
        >
          {skipped ? 'Undo' : 'Skip'}
        </button>
      )}
    </>
  )
}

function badgeColor(hasSplit: boolean, isNext: boolean): string {
  if (hasSplit) return '#22c55e'
  return isNext ? '#22d3ee' : '#eab308'
}

const NEXT_ROW_STYLE = { rowBg: 'rgba(34, 211, 238, 0.14)', nameColor: '#f8fafc', nameWeight: 700 } as const
const BASE_ROW_STYLE = { rowBg: 'transparent', nameColor: '#cbd5e1', nameWeight: 500 } as const

function deriveOverlayRow(ta: CrawlTimeAttackHandle, mobId: string): {
  split: CrawlSplit | undefined
  skipped: boolean
  isNext: boolean
  rowBg: string
  rowOpacity: number
  nameColor: string
  nameWeight: number
  nameDecor: string
} {
  const active = ta.isActiveHere ? ta.active : null
  const split = active?.splits.find((s) => s.mobId === mobId)
  const skipped = active?.skippedIds.includes(mobId) === true
  const done = Boolean(split) || skipped
  const isNext = ta.nextTarget?.id === mobId && !done
  const look = isNext ? NEXT_ROW_STYLE : BASE_ROW_STYLE
  return {
    split,
    skipped,
    isNext,
    ...look,
    rowOpacity: done ? 0.55 : 1,
    nameDecor: skipped ? 'line-through' : 'none'
  }
}

function OverlayRouteRow({
  mob,
  idx,
  totalRuns,
  ta,
  copiedId,
  onCopy
}: {
  mob: CrawlRouteMob
  idx: number
  totalRuns: number
  ta: CrawlTimeAttackHandle
  copiedId: string | null
  onCopy: (mob: CrawlRouteMob) => void
}): JSX.Element {
  const st = deriveOverlayRow(ta, mob.id)
  const pct = computeMobSpawnPct(mob, totalRuns)

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        padding: '2px 4px',
        borderRadius: 4,
        background: st.rowBg,
        opacity: st.rowOpacity
      }}
    >
      <span
        style={{
          minWidth: 16,
          textAlign: 'center',
          fontSize: 9.5,
          fontWeight: 700,
          color: '#0f172a',
          background: badgeColor(Boolean(st.split), st.isNext),
          borderRadius: 8,
          padding: '0 4px'
        }}
      >
        {st.split ? 'OK' : String(idx + 1)}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontSize: 10.5,
          fontWeight: st.nameWeight,
          textDecoration: st.nameDecor,
          color: st.nameColor
        }}
      >
        {mob.name}
      </span>
      {pct !== null && (
        <span style={{ fontSize: 9.5, color: '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>
          {String(pct)}%
        </span>
      )}
      {st.split && <OverlaySplitText split={st.split} />}
      {!st.split && (
        <OverlayRowActions mob={mob} ta={ta} skipped={st.skipped} copied={copiedId === mob.id} onCopy={onCopy} />
      )}
    </div>
  )
}

function formatOverlayClock(ta: CrawlTimeAttackHandle): string {
  if (ta.isActiveHere && ta.active?.status === 'running') return `LIVE ${formatRunClock(ta.elapsedMs)}`
  if (ta.isActiveHere && ta.active?.status === 'armed') return 'ARMED (first hit)'
  return `Targets (${String(ta.data.route.length)})`
}

export default function Map3DTimeAttackBar(p: Map3DTimeAttackBarProps): JSX.Element {
  const { ta, locked, noDrag } = p
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const handleCopy = (mob: CrawlRouteMob): void => {
    ta.copyWay(mob)
    setCopiedId(mob.id)
    setTimeout(() => setCopiedId((cur) => (cur === mob.id ? null : cur)), 1200)
  }

  return (
    <div
      style={{
        ...noDrag,
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        padding: '4px 7px',
        borderTop: '1px solid rgba(255,255,255,0.1)',
        background: 'rgba(8, 12, 20, 0.8)',
        fontSize: 10,
        color: '#e2e8f0',
        userSelect: 'none'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ fontWeight: 700, color: ta.isActiveHere ? '#fbbf24' : '#38bdf8', fontVariantNumeric: 'tabular-nums' }}>
          {formatOverlayClock(ta)}
        </span>
        {ta.pb && (
          <span style={{ fontSize: 9.5, color: '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>
            PB {formatRunClock(ta.pb.durationMs)}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {ta.nextTarget && (
          <button
            type="button"
            aria-label={`Copy next /way for ${ta.nextTarget.name}`}
            style={miniBtn(copiedId === ta.nextTarget.id ? '#4ade80' : '#22d3ee')}
            onClick={() => {
              if (ta.nextTarget) handleCopy(ta.nextTarget)
            }}
          >
            {copiedId === ta.nextTarget.id ? 'Copied!' : 'Copy Next /way'}
          </button>
        )}
        {!locked && (
          <button
            type="button"
            style={miniBtn(ta.isActiveHere ? '#f87171' : '#4ade80')}
            onClick={ta.isActiveHere ? ta.cancelRun : ta.armRun}
          >
            {ta.isActiveHere ? 'Stop' : 'Start TA'}
          </button>
        )}
      </div>

      {ta.data.route.length === 0 ? (
        <div style={{ fontSize: 9.5, color: '#94a3b8', padding: '1px 2px' }}>
          No rares recorded yet. Con and kill Rare Creatures to build this route.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 112, overflowY: 'auto' }}>
          {ta.data.route.map((mob, idx) => (
            <OverlayRouteRow
              key={mob.id}
              mob={mob}
              idx={idx}
              totalRuns={ta.data.runs.length}
              ta={ta}
              copiedId={copiedId}
              onCopy={handleCopy}
            />
          ))}
        </div>
      )}
    </div>
  )
}
