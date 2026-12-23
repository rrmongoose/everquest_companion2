// features/missions/LiveTrackerStrip.tsx — live session timer, crawls/motes counters, and End button.

import type { JSX } from 'react'
import { Box, Button, Chip, IconButton, Paper, Stack, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import PauseIcon from '@mui/icons-material/Pause'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import RemoveIcon from '@mui/icons-material/Remove'
import StopCircleIcon from '@mui/icons-material/StopCircle'
import { formatMissionElapsed, trackerRatePerHour } from '@shared/missions/matcher'
import type { Mission, MissionTracker } from '@shared/missions/types'

function TrackerCard({
  tracker,
  elapsedMs,
  canEdit,
  extraCaption,
  onAdjust
}: {
  tracker: MissionTracker
  elapsedMs: number
  canEdit: boolean
  extraCaption?: string
  onAdjust: (delta: number) => void
}): JSX.Element {
  const rate = tracker.showRatePerHour ? trackerRatePerHour(tracker.count, elapsedMs) : null
  const breakdownEntries = tracker.breakdown ? Object.entries(tracker.breakdown) : []

  return (
    <Paper variant="outlined" sx={{ p: 1.25, minWidth: 165, flex: '1 1 165px' }}>
      <Stack spacing={0.5}>
        <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="space-between">
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
            {tracker.label}
          </Typography>
          {canEdit && (
            <Stack direction="row" spacing={0}>
              <IconButton size="small" aria-label={`Decrement ${tracker.label}`} onClick={() => onAdjust(-1)}>
                <RemoveIcon sx={{ fontSize: 14 }} />
              </IconButton>
              <IconButton size="small" aria-label={`Increment ${tracker.label}`} onClick={() => onAdjust(1)}>
                <AddIcon sx={{ fontSize: 14 }} />
              </IconButton>
            </Stack>
          )}
        </Stack>
        <Stack direction="row" spacing={1} alignItems="baseline">
          <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.1 }} data-testid={`mission-tracker-${tracker.id}`}>
            {tracker.count}
          </Typography>
          {rate !== null && (
            <Typography variant="caption" color="primary.main" sx={{ fontWeight: 600 }}>
              {rate.toFixed(1)} / hr
            </Typography>
          )}
        </Stack>
        {extraCaption && (
          <Typography variant="caption" color="text.secondary">
            {extraCaption}
          </Typography>
        )}
        {breakdownEntries.length > 0 && (
          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
            {breakdownEntries.slice(0, 4).map(([k, v]) => (
              <Chip key={k} size="small" label={`${k}: ${v}`} sx={{ height: 20, fontSize: 11 }} />
            ))}
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}

export default function LiveTrackerStrip({
  mission,
  onTogglePause,
  onEndMission,
  onAdjustTracker
}: {
  mission: Mission
  onTogglePause: () => void
  onEndMission: () => void
  onAdjustTracker: (trackerId: string, delta: number) => void
}): JSX.Element {
  const crawlTracker = mission.trackers.find((t) => t.kind === 'crawl')
  const isCompleted = mission.status === 'completed'
  const statusColor =
    mission.status === 'active' ? 'success' : mission.status === 'paused' ? 'warning' : 'default'

  return (
    <Paper variant="outlined" sx={{ p: 1.5 }} data-testid="mission-live-strip">
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {mission.title}
            </Typography>
            <Chip size="small" label={mission.status.toUpperCase()} color={statusColor} variant="outlined" />
            {mission.zone && <Chip size="small" label={mission.zone} variant="outlined" />}
            <Chip size="small" label={`Time: ${formatMissionElapsed(mission.elapsedMs)}`} />
          </Stack>
          {!isCompleted && (
            <Stack direction="row" spacing={0.75}>
              <Button
                size="small"
                variant="outlined"
                startIcon={mission.status === 'active' ? <PauseIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
                onClick={onTogglePause}
              >
                {mission.status === 'active' ? 'Pause' : 'Resume'}
              </Button>
              <Button
                size="small"
                variant="contained"
                color="warning"
                startIcon={<StopCircleIcon fontSize="small" />}
                onClick={onEndMission}
                data-testid="mission-end-btn"
              >
                End Mission
              </Button>
            </Stack>
          )}
        </Stack>

        {mission.summary && (
          <Typography variant="body2" color="text.secondary">
            {mission.summary}
          </Typography>
        )}

        {mission.trackers.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {mission.trackers.map((t) => {
              const perCrawl =
                t.kind === 'mote' && crawlTracker && crawlTracker.count > 0
                  ? `${(t.count / crawlTracker.count).toFixed(1)} motes / crawl`
                  : undefined
              return (
                <TrackerCard
                  key={t.id}
                  tracker={t}
                  elapsedMs={mission.elapsedMs}
                  canEdit={!isCompleted}
                  extraCaption={perCrawl}
                  onAdjust={(delta) => onAdjustTracker(t.id, delta)}
                />
              )
            })}
          </Box>
        )}

        {mission.lootedItems.length > 0 && (
          <Typography variant="caption" color="success.main">
            <b>Recent tracked drops:</b> {mission.lootedItems.slice(0, 8).join(', ')}
          </Typography>
        )}
      </Stack>
    </Paper>
  )
}
