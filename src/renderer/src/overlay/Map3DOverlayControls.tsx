// ============================================================================
// overlay/Map3DOverlayControls.tsx — compact MUI-free interactive 3D map footer.
// ============================================================================

import type { CSSProperties, JSX } from 'react'
import type { ZoneShort } from '@shared/maps'
import {
  TRAIL_COLOR_PRESETS,
  TRAIL_SIZE_PRESETS,
  type Map3DPrefs,
  type TrailDotSize
} from '../features/maps/map3dPrefs'
import { FOG_RADIUS_MAX, FOG_RADIUS_MIN, FOG_RADIUS_STEP } from '../features/maps/mapCrawl'
import { nextKillMarksMode, type KillMarksMode } from '../features/maps/mapKillMarks'
import { formatZoneOptionLabel } from '../features/maps/mapZoneResolve'
import { BgAlphaSlider } from './BgAlphaSlider'
import type { OverlayChrome } from './useOverlayChrome'

const ACCENT = '#22d3ee'

function pillStyle(active: boolean): CSSProperties {
  return {
    padding: '2px 6px',
    borderRadius: 4,
    border: active ? `1px solid ${ACCENT}` : '1px solid rgba(255,255,255,0.18)',
    background: active ? 'rgba(34, 211, 238, 0.22)' : 'rgba(255,255,255,0.06)',
    color: active ? '#e0f2fe' : '#cbd5e1',
    fontSize: 10,
    fontWeight: active ? 600 : 500,
    cursor: 'pointer',
    lineHeight: 1.35,
    fontFamily: 'inherit'
  }
}

export interface Map3DOverlayControlsProps {
  prefs: Map3DPrefs
  manualZone: ZoneShort | null
  availableZones: readonly ZoneShort[]
  onSelectZone: (zone: ZoneShort | null) => void
  hasLoc: boolean
  trailCount: number
  exploredPct: number
  bgAlpha: number
  patchChrome: OverlayChrome['patch']
  noDrag: CSSProperties
  onPatchPrefs: (patch: Partial<Map3DPrefs>) => void
  onToggleCrawlMode: () => void
  onToggleFollow: () => void
  onCenterOnMe: () => void
  onResetNorth: () => void
  onFit: () => void
  onClearTrail: () => void
  onResetFog: () => void
  killMarksCount: number
  hasTrashKills: boolean
  onClearTrashKills: () => void
  onClearAllKills: () => void
  routeBarOpen: boolean
  routeCount: number
  onToggleRouteBar: () => void
}

function overlayKillsLabel(mode: KillMarksMode, count: number): string {
  if (mode === 'off') return count > 0 ? `Kills: OFF (${String(count)})` : 'Kills: OFF'
  if (mode === 'rare') return `Kills: Rare (${String(count)})`
  if (mode === 'named') return `Kills: Named (${String(count)})`
  return `Kills: All (${String(count)})`
}

function OverlayFogControls({
  prefs,
  exploredPct,
  onPatchPrefs,
  onResetFog
}: {
  prefs: Map3DPrefs
  exploredPct: number
  onPatchPrefs: (patch: Partial<Map3DPrefs>) => void
  onResetFog: () => void
}): JSX.Element {
  return (
    <>
      <button
        type="button"
        style={pillStyle(prefs.fogEnabled)}
        onClick={() => onPatchPrefs({ fogEnabled: !prefs.fogEnabled })}
      >
        {prefs.fogEnabled ? `Fog: ${String(exploredPct)}%` : 'Fog: OFF'}
      </button>
      {prefs.fogEnabled && (
        <>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input
              type="range"
              aria-label="Fog reveal radius"
              min={FOG_RADIUS_MIN}
              max={FOG_RADIUS_MAX}
              step={FOG_RADIUS_STEP}
              value={prefs.fogRadius}
              onChange={(e) => onPatchPrefs({ fogRadius: Number(e.target.value) })}
              style={{ width: 68, accentColor: ACCENT, height: 4 }}
            />
            <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 26 }}>
              {String(prefs.fogRadius)}u
            </span>
          </span>
          <button
            type="button"
            title="Automatically reset fog on Dungeon Crawl victory and fresh crawl entry"
            style={pillStyle(prefs.autoResetFogOnCrawl)}
            onClick={() => onPatchPrefs({ autoResetFogOnCrawl: !prefs.autoResetFogOnCrawl })}
          >
            {prefs.autoResetFogOnCrawl ? 'Auto-reset' : 'Auto-reset: OFF'}
          </button>
          <button type="button" style={pillStyle(false)} onClick={onResetFog}>
            Reset fog
          </button>
        </>
      )}
    </>
  )
}

function CrawlRow({
  prefs,
  exploredPct,
  killMarksCount,
  hasTrashKills,
  onPatchPrefs,
  onToggleCrawlMode,
  onResetFog,
  onClearTrashKills,
  onClearAllKills,
  routeBarOpen,
  routeCount,
  onToggleRouteBar
}: {
  prefs: Map3DPrefs
  exploredPct: number
  killMarksCount: number
  hasTrashKills: boolean
  onPatchPrefs: (patch: Partial<Map3DPrefs>) => void
  onToggleCrawlMode: () => void
  onResetFog: () => void
  onClearTrashKills: () => void
  onClearAllKills: () => void
  routeBarOpen: boolean
  routeCount: number
  onToggleRouteBar: () => void
}): JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
      <button type="button" style={pillStyle(prefs.crawlMode)} onClick={onToggleCrawlMode}>
        {prefs.crawlMode ? 'Crawl: ON' : 'Crawl Mode'}
      </button>
      <button type="button" style={pillStyle(routeBarOpen)} onClick={onToggleRouteBar}>
        {routeCount > 0 ? `Route (${String(routeCount)})` : 'Route'}
      </button>
      <button
        type="button"
        style={pillStyle(prefs.hideNameds)}
        onClick={() => onPatchPrefs({ hideNameds: !prefs.hideNameds })}
      >
        {prefs.hideNameds ? 'Nameds: OFF' : 'Hide Nameds'}
      </button>
      <button
        type="button"
        title="Marks your /loc when mobs die; /con '- a rare creature -' tags confirmed rares (cycle OFF / Rare / Named / All)"
        style={pillStyle(prefs.killMarksMode !== 'off')}
        onClick={() => onPatchPrefs({ killMarksMode: nextKillMarksMode(prefs.killMarksMode) })}
      >
        {overlayKillsLabel(prefs.killMarksMode, killMarksCount)}
      </button>
      {hasTrashKills && (
        <button type="button" style={pillStyle(false)} onClick={onClearTrashKills}>
          Cleanse trash
        </button>
      )}
      {killMarksCount > 0 && (
        <button type="button" style={pillStyle(false)} onClick={onClearAllKills}>
          Clear kills
        </button>
      )}
      <OverlayFogControls prefs={prefs} exploredPct={exploredPct} onPatchPrefs={onPatchPrefs} onResetFog={onResetFog} />
    </div>
  )
}

function nextTrailSize(cur: TrailDotSize): TrailDotSize {
  const idx = TRAIL_SIZE_PRESETS.findIndex((s) => s.id === cur)
  return TRAIL_SIZE_PRESETS[(idx + 1) % TRAIL_SIZE_PRESETS.length].id
}

function nextZScale(cur: number): number {
  return cur === 1 ? 2 : cur === 2 ? 3 : 1
}

function TrailSwatches({
  activeId,
  onSelect
}: {
  activeId: string
  onSelect: (id: string) => void
}): JSX.Element {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      {TRAIL_COLOR_PRESETS.map((c) => (
        <button
          key={c.id}
          type="button"
          title={`Trail color: ${c.label}`}
          aria-label={`Trail color ${c.label}`}
          onClick={() => onSelect(c.id)}
          style={{
            width: 13,
            height: 13,
            borderRadius: '50%',
            background: c.hex,
            border: activeId === c.id ? '2px solid #ffffff' : '1px solid rgba(255,255,255,0.35)',
            padding: 0,
            cursor: 'pointer'
          }}
        />
      ))}
    </span>
  )
}

function ZoneSelectPill({
  manualZone,
  availableZones,
  onSelectZone
}: {
  manualZone: ZoneShort | null
  availableZones: readonly ZoneShort[]
  onSelectZone: (zone: ZoneShort | null) => void
}): JSX.Element | null {
  if (availableZones.length === 0) return null
  return (
    <select
      aria-label="Select map zone"
      title="Switch map manually (resets to Auto on next zone change)"
      value={manualZone ?? ''}
      onChange={(e) => onSelectZone(e.target.value ? e.target.value : null)}
      style={{
        ...pillStyle(manualZone !== null),
        maxWidth: 132,
        background: '#0f172a',
        color: '#e2e8f0'
      }}
    >
      <option value="">Auto zone</option>
      {availableZones.map((z) => (
        <option key={z} value={z}>
          {formatZoneOptionLabel(z)}
        </option>
      ))}
    </select>
  )
}

export default function Map3DOverlayControls(p: Map3DOverlayControlsProps): JSX.Element {
  const { prefs, onPatchPrefs } = p
  const sizeSpec = TRAIL_SIZE_PRESETS.find((s) => s.id === prefs.trailSize) ?? TRAIL_SIZE_PRESETS[1]

  return (
    <div
      style={{
        ...p.noDrag, display: 'flex', flexDirection: 'column', gap: 4, padding: '5px 8px',
        borderTop: '1px solid rgba(255,255,255,0.08)', background: 'rgba(8, 12, 18, 0.72)',
        fontSize: 10, color: '#cbd5e1', userSelect: 'none'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        <ZoneSelectPill manualZone={p.manualZone} availableZones={p.availableZones} onSelectZone={p.onSelectZone} />
        <button type="button" style={pillStyle(prefs.followLoc)} onClick={p.onToggleFollow}>
          {prefs.followLoc ? 'Follow: ON' : 'Follow: OFF'}
        </button>
        {p.hasLoc && (
          <button type="button" style={pillStyle(false)} onClick={p.onCenterOnMe}>
            Center
          </button>
        )}
        <button
          type="button"
          style={pillStyle(prefs.colorMode === 'elevation')}
          onClick={() =>
            onPatchPrefs({ colorMode: prefs.colorMode === 'elevation' ? 'pack' : 'elevation' })
          }
        >
          {prefs.colorMode === 'elevation' ? 'Elev' : 'Pack'}
        </button>
        <button
          type="button"
          style={pillStyle(prefs.highlightLocFloor)}
          onClick={() => onPatchPrefs({ highlightLocFloor: !prefs.highlightLocFloor })}
        >
          Z-Floor
        </button>
        <button
          type="button"
          style={pillStyle(prefs.zScale > 1)}
          onClick={() => onPatchPrefs({ zScale: nextZScale(prefs.zScale) })}
        >
          {String(prefs.zScale)}x Z
        </button>
        <button type="button" style={pillStyle(false)} onClick={p.onResetNorth}>
          N
        </button>
        <button type="button" style={pillStyle(false)} onClick={p.onFit}>
          Fit
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        <button
          type="button"
          style={pillStyle(prefs.trailEnabled)}
          onClick={() => onPatchPrefs({ trailEnabled: !prefs.trailEnabled })}
        >
          {prefs.trailEnabled ? 'Trail' : 'Trail: OFF'}
        </button>
        <TrailSwatches
          activeId={prefs.trailColorId}
          onSelect={(trailColorId) => onPatchPrefs({ trailColorId })}
        />
        <button
          type="button"
          style={pillStyle(false)}
          title="Cycle breadcrumb dot size"
          onClick={() => onPatchPrefs({ trailSize: nextTrailSize(prefs.trailSize) })}
        >
          Dot: {sizeSpec.label}
        </button>
        {p.trailCount > 1 && (
          <button type="button" style={pillStyle(false)} onClick={p.onClearTrail}>
            Clear ({String(p.trailCount)})
          </button>
        )}
        <span style={{ flex: 1 }} />
        <BgAlphaSlider bgAlpha={p.bgAlpha} patch={p.patchChrome} noDrag={p.noDrag} />
      </div>

      <CrawlRow
        prefs={prefs}
        exploredPct={p.exploredPct}
        killMarksCount={p.killMarksCount}
        hasTrashKills={p.hasTrashKills}
        routeBarOpen={p.routeBarOpen}
        routeCount={p.routeCount}
        onPatchPrefs={onPatchPrefs}
        onToggleCrawlMode={p.onToggleCrawlMode}
        onToggleRouteBar={p.onToggleRouteBar}
        onResetFog={p.onResetFog}
        onClearTrashKills={p.onClearTrashKills}
        onClearAllKills={p.onClearAllKills}
      />
    </div>
  )
}
