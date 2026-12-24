// features/maps/Map3DHud.tsx — floating 3D map & configurable breadcrumb trail HUD.

import type { JSX } from 'react'
import { Box, Button, Chip, Paper, Slider, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import ExploreIcon from '@mui/icons-material/Explore'
import MyLocationIcon from '@mui/icons-material/MyLocation'
import PictureInPictureAltIcon from '@mui/icons-material/PictureInPictureAlt'
import {
  TRAIL_COLOR_PRESETS,
  TRAIL_SIZE_PRESETS,
  applyCrawlModePreset,
  type Map3DPrefs,
  type TrailDotSize
} from './map3dPrefs'
import { FOG_RADIUS_MAX, FOG_RADIUS_MIN, FOG_RADIUS_STEP } from './mapCrawl'
import { nextKillMarksMode, type KillMarksMode } from './mapKillMarks'
import type { Map3DColorMode } from './map3dWebgl'

function killMarksLabel(mode: KillMarksMode, count: number): string {
  if (mode === 'off') return count > 0 ? `Kills: OFF (${String(count)})` : 'Kills: OFF'
  if (mode === 'rare') return `Kills: Rare (${String(count)})`
  if (mode === 'named') return `Kills: Named (${String(count)})`
  return `Kills: All (${String(count)})`
}

export interface Map3DHudProps {
  prefs: Map3DPrefs
  hasLoc: boolean
  trailCount: number
  exploredPct: number
  killMarksCount: number
  timeAttackLabel: string
  timeAttackActive: boolean
  onPatchPrefs: (patch: Partial<Map3DPrefs>) => void
  onToggleCrawlMode: () => void
  onResetNorth: () => void
  onFit: () => void
  onCenterOnMe: () => void
  onClearTrail: () => void
  onResetFog: () => void
  onOpenCleanseKills: () => void
  onOpenTimeAttack: () => void
}

function TrailControlsRow({
  prefs,
  trailCount,
  onPatchPrefs,
  onClearTrail
}: {
  prefs: Map3DPrefs
  trailCount: number
  onPatchPrefs: (patch: Partial<Map3DPrefs>) => void
  onClearTrail: () => void
}): JSX.Element {
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
      <Chip
        size="small"
        label={prefs.trailEnabled ? 'Trail: ON' : 'Trail: OFF'}
        color={prefs.trailEnabled ? 'info' : 'default'}
        variant={prefs.trailEnabled ? 'filled' : 'outlined'}
        onClick={() => onPatchPrefs({ trailEnabled: !prefs.trailEnabled })}
        sx={{ height: 22, fontSize: 11 }}
      />
      <Stack direction="row" spacing={0.5} alignItems="center" aria-label="Breadcrumb color">
        {TRAIL_COLOR_PRESETS.map((c) => {
          const active = prefs.trailColorId === c.id
          return (
            <Box
              key={c.id}
              component="button"
              type="button"
              title={`Trail color: ${c.label}`}
              aria-label={`Trail color ${c.label}`}
              onClick={() => onPatchPrefs({ trailColorId: c.id })}
              sx={{
                width: 18,
                height: 18,
                borderRadius: '50%',
                bgcolor: c.hex,
                border: active ? '2.5px solid #ffffff' : '1.5px solid rgba(255,255,255,0.35)',
                cursor: 'pointer',
                p: 0,
                boxShadow: active ? `0 0 8px ${c.hex}` : 'none'
              }}
            />
          )
        })}
      </Stack>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={prefs.trailSize}
        onChange={(_e, v: TrailDotSize | null) => {
          if (v) onPatchPrefs({ trailSize: v })
        }}
      >
        {TRAIL_SIZE_PRESETS.map((s) => (
          <ToggleButton key={s.id} value={s.id} sx={{ py: 0.15, px: 0.7, fontSize: 11 }}>
            {s.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      {trailCount > 1 && (
        <Button size="small" variant="text" color="warning" onClick={onClearTrail} sx={{ py: 0.15, fontSize: 11 }}>
          Clear trail ({trailCount})
        </Button>
      )}
    </Stack>
  )
}

function KillMarksControls({
  mode,
  count,
  onCycle,
  onOpenCleanse
}: {
  mode: KillMarksMode
  count: number
  onCycle: () => void
  onOpenCleanse: () => void
}): JSX.Element {
  const active = mode !== 'off'
  return (
    <>
      <Chip
        size="small"
        data-testid="map3d-kill-marks"
        title="Marks your /loc when mobs die; /con '- a rare creature -' tags confirmed rares (cycle OFF / Rare / Named / All)"
        label={killMarksLabel(mode, count)}
        color={mode === 'rare' ? 'warning' : active ? 'error' : 'default'}
        variant={active ? 'filled' : 'outlined'}
        onClick={onCycle}
        sx={{ height: 22, fontSize: 11 }}
      />
      {count > 0 && (
        <Button
          size="small"
          variant="text"
          color="warning"
          data-testid="map3d-cleanse-kills"
          onClick={onOpenCleanse}
          sx={{ py: 0.15, fontSize: 11 }}
        >
          Cleanse
        </Button>
      )}
    </>
  )
}

function FogControls({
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
      <Chip
        size="small"
        data-testid="map3d-fog-toggle"
        label={prefs.fogEnabled ? `Fog: ON (${String(exploredPct)}%)` : 'Fog: OFF'}
        color={prefs.fogEnabled ? 'secondary' : 'default'}
        variant={prefs.fogEnabled ? 'filled' : 'outlined'}
        onClick={() => onPatchPrefs({ fogEnabled: !prefs.fogEnabled })}
        sx={{ height: 22, fontSize: 11 }}
      />
      {prefs.fogEnabled && (
        <>
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 145 }}>
            <Box sx={{ width: 92, display: 'flex', alignItems: 'center' }}>
              <Slider
                size="small"
                min={FOG_RADIUS_MIN}
                max={FOG_RADIUS_MAX}
                step={FOG_RADIUS_STEP}
                value={prefs.fogRadius}
                aria-label="Fog reveal radius"
                onChange={(_e, v) => {
                  if (typeof v === 'number') onPatchPrefs({ fogRadius: v })
                }}
              />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11, fontVariantNumeric: 'tabular-nums', minWidth: 34 }}>
              {String(prefs.fogRadius)}u
            </Typography>
          </Stack>
          <Chip
            size="small"
            data-testid="map3d-fog-auto-reset"
            title="Automatically reset fog on Dungeon Crawl victory and fresh crawl entry"
            label={prefs.autoResetFogOnCrawl ? 'Auto-reset: ON' : 'Auto-reset: OFF'}
            color={prefs.autoResetFogOnCrawl ? 'info' : 'default'}
            variant={prefs.autoResetFogOnCrawl ? 'filled' : 'outlined'}
            onClick={() => onPatchPrefs({ autoResetFogOnCrawl: !prefs.autoResetFogOnCrawl })}
            sx={{ height: 22, fontSize: 11 }}
          />
          <Button size="small" variant="text" color="warning" onClick={onResetFog} sx={{ py: 0.15, fontSize: 11 }}>
            Reset fog
          </Button>
        </>
      )}
    </>
  )
}

function CrawlControlsRow({
  prefs,
  exploredPct,
  killMarksCount,
  timeAttackLabel,
  timeAttackActive,
  onPatchPrefs,
  onToggleCrawlMode,
  onResetFog,
  onOpenCleanseKills,
  onOpenTimeAttack
}: {
  prefs: Map3DPrefs
  exploredPct: number
  killMarksCount: number
  timeAttackLabel: string
  timeAttackActive: boolean
  onPatchPrefs: (patch: Partial<Map3DPrefs>) => void
  onToggleCrawlMode: () => void
  onResetFog: () => void
  onOpenCleanseKills: () => void
  onOpenTimeAttack: () => void
}): JSX.Element {
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
      <Chip
        size="small"
        data-testid="map3d-crawl-mode"
        label={prefs.crawlMode ? 'Crawl Mode: ON' : 'Crawl Mode'}
        color={prefs.crawlMode ? 'success' : 'default'}
        variant={prefs.crawlMode ? 'filled' : 'outlined'}
        onClick={onToggleCrawlMode}
        sx={{ height: 22, fontSize: 11 }}
      />
      <Chip
        size="small"
        data-testid="map3d-time-attack"
        label={timeAttackLabel}
        color={timeAttackActive ? 'warning' : 'info'}
        variant={timeAttackActive ? 'filled' : 'outlined'}
        onClick={onOpenTimeAttack}
        sx={{ height: 22, fontSize: 11, fontWeight: timeAttackActive ? 700 : 500 }}
      />
      <Chip
        size="small"
        data-testid="map3d-hide-nameds"
        label={prefs.hideNameds ? 'Base Nameds: OFF' : 'Hide Base Nameds'}
        color={prefs.hideNameds ? 'warning' : 'default'}
        variant={prefs.hideNameds ? 'filled' : 'outlined'}
        onClick={() => onPatchPrefs({ hideNameds: !prefs.hideNameds })}
        sx={{ height: 22, fontSize: 11 }}
      />
      <KillMarksControls
        mode={prefs.killMarksMode}
        count={killMarksCount}
        onCycle={() => onPatchPrefs({ killMarksMode: nextKillMarksMode(prefs.killMarksMode) })}
        onOpenCleanse={onOpenCleanseKills}
      />
      <FogControls prefs={prefs} exploredPct={exploredPct} onPatchPrefs={onPatchPrefs} onResetFog={onResetFog} />
    </Stack>
  )
}

export { applyCrawlModePreset }

function CameraControlsRow(p: Map3DHudProps): JSX.Element {
  const { prefs, onPatchPrefs } = p
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={prefs.colorMode}
        onChange={(_e, v: Map3DColorMode | null) => { if (v) onPatchPrefs({ colorMode: v }) }}
      >
        <ToggleButton value="elevation" sx={{ py: 0.25, px: 0.85, fontSize: 11 }}>Elevation</ToggleButton>
        <ToggleButton value="pack" sx={{ py: 0.25, px: 0.85, fontSize: 11 }}>Pack</ToggleButton>
      </ToggleButtonGroup>

      <ToggleButtonGroup
        size="small"
        exclusive
        value={prefs.zScale}
        onChange={(_e, v: number | null) => { if (v) onPatchPrefs({ zScale: v }) }}
      >
        {[1, 2, 3].map((s) => (
          <ToggleButton key={s} value={s} sx={{ py: 0.25, px: 0.75, fontSize: 11 }}>{s}x Z</ToggleButton>
        ))}
      </ToggleButtonGroup>

      <Button size="small" variant="text" startIcon={<ExploreIcon fontSize="small" />} onClick={p.onResetNorth} sx={{ py: 0.25, fontSize: 11 }}>
        North
      </Button>
      <Button size="small" variant="text" onClick={p.onFit} sx={{ py: 0.25, fontSize: 11 }}>
        Fit 3D
      </Button>
      <Button
        size="small"
        variant="outlined"
        color="secondary"
        startIcon={<PictureInPictureAltIcon sx={{ fontSize: 14 }} />}
        onClick={() => void window.eq.toggleOverlay('map3d')}
        sx={{ py: 0.2, fontSize: 11 }}
      >
        Overlay
      </Button>
      <Chip
        size="small"
        data-testid="map3d-follow-toggle"
        label={prefs.followLoc ? 'Follow: ON' : 'Follow: OFF'}
        color={prefs.followLoc ? 'info' : 'default'}
        variant={prefs.followLoc ? 'filled' : 'outlined'}
        onClick={() => onPatchPrefs({ followLoc: !prefs.followLoc })}
        sx={{ height: 22, fontSize: 11 }}
      />
      {p.hasLoc && (
        <>
          <Button size="small" variant="outlined" color="info" startIcon={<MyLocationIcon fontSize="small" />} onClick={p.onCenterOnMe} sx={{ py: 0.25, fontSize: 11 }}>
            Center on me
          </Button>
          <Chip
            size="small"
            label={prefs.highlightLocFloor ? 'My Z floor: ON' : 'My Z floor: OFF'}
            color={prefs.highlightLocFloor ? 'info' : 'default'}
            variant={prefs.highlightLocFloor ? 'filled' : 'outlined'}
            onClick={() => onPatchPrefs({ highlightLocFloor: !prefs.highlightLocFloor })}
            sx={{ height: 22, fontSize: 11 }}
          />
        </>
      )}
    </Stack>
  )
}

export default function Map3DHud(p: Map3DHudProps): JSX.Element {
  const { prefs, onPatchPrefs } = p
  return (
    <Paper
      variant="outlined"
      sx={{
        position: 'absolute',
        left: 10,
        bottom: 10,
        px: 1,
        py: 0.75,
        bgcolor: 'rgba(10, 15, 25, 0.88)',
        backdropFilter: 'blur(4px)',
        zIndex: 3
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Stack spacing={0.6}>
        <CameraControlsRow {...p} />

        <TrailControlsRow
          prefs={prefs}
          trailCount={p.trailCount}
          onPatchPrefs={onPatchPrefs}
          onClearTrail={p.onClearTrail}
        />

        <CrawlControlsRow
          prefs={prefs}
          exploredPct={p.exploredPct}
          killMarksCount={p.killMarksCount}
          timeAttackLabel={p.timeAttackLabel}
          timeAttackActive={p.timeAttackActive}
          onPatchPrefs={onPatchPrefs}
          onToggleCrawlMode={p.onToggleCrawlMode}
          onResetFog={p.onResetFog}
          onOpenCleanseKills={p.onOpenCleanseKills}
          onOpenTimeAttack={p.onOpenTimeAttack}
        />

        <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
          Drag: Rotate | Right-drag or Shift+drag: Pan | Scroll: Zoom | Run /loc in EQ to ping 3D beacon
        </Typography>
      </Stack>
    </Paper>
  )
}
