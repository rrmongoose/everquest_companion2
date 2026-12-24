// ============================================================================
// features/maps/CrawlTimeAttackDialog.tsx — Mission Pre-Planning & Leaderboard.
// ============================================================================

import { type DragEvent, type JSX, useState } from 'react'
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  Tab,
  Tabs,
  Typography
} from '@mui/material'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import {
  computeMobSpawnPct,
  computeRouteDistance,
  formatRunClock,
  formatSplitDelta,
  formatWayCommand,
  type CrawlRouteMob
} from './crawlTimeAttack'
import type { CrawlTimeAttackHandle } from './useCrawlTimeAttack'
import CrawlLeaderboardTab from './CrawlLeaderboardTab'

export interface CrawlTimeAttackDialogProps {
  open: boolean
  zoneName: string
  ta: CrawlTimeAttackHandle
  onClose: () => void
}

function SplitChip({ split }: { split: { elapsedMs: number; deltaVsPbMs: number | null } }): JSX.Element {
  const ahead = split.deltaVsPbMs !== null && split.deltaVsPbMs <= 0
  const suffix = split.deltaVsPbMs !== null ? ` (${formatSplitDelta(split.deltaVsPbMs)})` : ''
  return (
    <Chip
      size="small"
      color={ahead ? 'success' : 'warning'}
      label={`Killed ${formatRunClock(split.elapsedMs)}${suffix}`}
      sx={{ height: 20, fontSize: 10 }}
    />
  )
}

function RouteMobActions({
  mob,
  idx,
  total,
  showSkip,
  skipped,
  copied,
  ta,
  onCopy
}: {
  mob: CrawlRouteMob
  idx: number
  total: number
  showSkip: boolean
  skipped: boolean
  copied: boolean
  ta: CrawlTimeAttackHandle
  onCopy: (mob: CrawlRouteMob) => void
}): JSX.Element {
  return (
    <>
      <Button
        size="small"
        variant="outlined"
        color={copied ? 'success' : 'info'}
        startIcon={<ContentCopyIcon sx={{ fontSize: 13 }} />}
        onClick={() => onCopy(mob)}
        sx={{ py: 0.15, px: 0.8, fontSize: 11, textTransform: 'none' }}
      >
        {copied ? 'Copied!' : formatWayCommand(mob)}
      </Button>
      {showSkip && (
        <Button
          size="small"
          variant="text"
          onClick={() => (skipped ? ta.unskipMob(mob.id) : ta.skipMob(mob.id))}
          sx={{ py: 0.15, fontSize: 11, minWidth: 44 }}
        >
          {skipped ? 'Undo' : 'Skip'}
        </Button>
      )}
      <IconButton size="small" disabled={idx === 0} aria-label="Move up" onClick={() => ta.reorder(idx, idx - 1)}>
        <ArrowUpwardIcon fontSize="small" />
      </IconButton>
      <IconButton size="small" disabled={idx === total - 1} aria-label="Move down" onClick={() => ta.reorder(idx, idx + 1)}>
        <ArrowDownwardIcon fontSize="small" />
      </IconButton>
      <IconButton size="small" aria-label={`Remove ${mob.name}`} onClick={() => ta.removeRouteMob(mob.id)}>
        <DeleteOutlineIcon fontSize="small" />
      </IconButton>
    </>
  )
}

function cardBorderColor(isNext: boolean, hasSplit: boolean): string {
  if (isNext) return 'info.main'
  return hasSplit ? 'success.main' : 'divider'
}

function deriveMobRowState(ta: CrawlTimeAttackHandle, mobId: string): {
  split: { elapsedMs: number; deltaVsPbMs: number | null } | undefined
  skipped: boolean
  isNext: boolean
  dimmed: boolean
} {
  const split = ta.isActiveHere ? ta.active?.splits.find((s) => s.mobId === mobId) : undefined
  const skipped = ta.isActiveHere && Boolean(ta.active?.skippedIds.includes(mobId))
  const isNext = ta.isActiveHere && ta.nextTarget?.id === mobId
  return { split, skipped, isNext, dimmed: Boolean(split) || skipped }
}

function RouteMobCard({
  mob,
  idx,
  total,
  totalRuns,
  ta,
  copiedId,
  onCopy,
  onDragStart,
  onDropOn
}: {
  mob: CrawlRouteMob
  idx: number
  total: number
  totalRuns: number
  ta: CrawlTimeAttackHandle
  copiedId: string | null
  onCopy: (mob: CrawlRouteMob) => void
  onDragStart: (idx: number) => void
  onDropOn: (idx: number) => void
}): JSX.Element {
  const spawnPct = computeMobSpawnPct(mob, totalRuns)
  const { split, skipped, isNext, dimmed } = deriveMobRowState(ta, mob.id)

  return (
    <Paper
      variant="outlined"
      draggable
      onDragStart={() => onDragStart(idx)}
      onDragOver={(e: DragEvent) => e.preventDefault()}
      onDrop={(e: DragEvent) => {
        e.preventDefault()
        onDropOn(idx)
      }}
      sx={{
        p: 0.9,
        cursor: 'grab',
        opacity: dimmed ? 0.65 : 1,
        borderColor: cardBorderColor(isNext, Boolean(split))
      }}
    >
      <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
        <DragIndicatorIcon fontSize="small" sx={{ color: 'text.disabled' }} />
        <Chip size="small" color={isNext ? 'info' : 'warning'} label={`#${String(idx + 1)}`} sx={{ height: 20, fontSize: 10, fontWeight: 700 }} />
        <Typography variant="body2" fontWeight={600} sx={{ textDecoration: skipped ? 'line-through' : 'none' }}>
          {mob.name}
        </Typography>
        {spawnPct !== null && (
          <Chip
            size="small"
            variant="outlined"
            title={`Killed in ${String(mob.timedKills)} of ${String(totalRuns)} completed timed crawls`}
            label={`${String(spawnPct)}% (${String(mob.timedKills)}/${String(totalRuns)})`}
            sx={{ height: 20, fontSize: 10 }}
          />
        )}
        {split && <SplitChip split={split} />}
        {skipped && <Chip size="small" label="Skipped" sx={{ height: 20, fontSize: 10 }} />}
        <Box sx={{ flexGrow: 1 }} />
        <RouteMobActions
          mob={mob}
          idx={idx}
          total={total}
          showSkip={ta.isActiveHere && !split}
          skipped={skipped}
          copied={copiedId === mob.id}
          ta={ta}
          onCopy={onCopy}
        />
      </Stack>
    </Paper>
  )
}

function LiveStatusChips({ ta }: { ta: CrawlTimeAttackHandle }): JSX.Element | null {
  const { active, isActiveHere, elapsedMs } = ta
  if (!isActiveHere || !active) return null
  if (active.status === 'armed') {
    return <Chip size="small" color="warning" label="ARMED - starts on your first attack or cast" />
  }
  const liveDps = elapsedMs > 500 ? Math.round(active.totalDamage / (elapsedMs / 1000)) : 0
  return (
    <>
      <Chip
        size="small"
        color="info"
        label={`LIVE ${formatRunClock(elapsedMs)}`}
        sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
      />
      <Chip size="small" variant="outlined" label={`${String(liveDps)} DPS`} />
    </>
  )
}

function StatusHeader({ ta }: { ta: CrawlTimeAttackHandle }): JSX.Element {
  const { isActiveHere, pb, data } = ta
  const routeDist = computeRouteDistance(data.route)

  return (
    <Paper variant="outlined" sx={{ p: 1.25, mb: 1.5, bgcolor: 'rgba(15, 23, 42, 0.6)' }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        {isActiveHere ? (
          <Button size="small" variant="contained" color="error" startIcon={<StopIcon />} onClick={ta.cancelRun}>
            Cancel Run
          </Button>
        ) : (
          <Button size="small" variant="contained" color="success" startIcon={<PlayArrowIcon />} onClick={ta.armRun}>
            Start Time Attack
          </Button>
        )}
        <LiveStatusChips ta={ta} />
        {pb && (
          <Chip
            size="small"
            color="warning"
            variant="outlined"
            label={`Ghost PB: ${formatRunClock(pb.durationMs)} (${String(pb.dps)} DPS)`}
          />
        )}
        {routeDist > 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
            Planned path: {String(routeDist)}u
          </Typography>
        )}
      </Stack>
    </Paper>
  )
}

export default function CrawlTimeAttackDialog(p: CrawlTimeAttackDialogProps): JSX.Element {
  const { open, zoneName, ta, onClose } = p
  const [tab, setTab] = useState(0)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const handleCopy = (mob: CrawlRouteMob): void => {
    ta.copyWay(mob)
    setCopiedId(mob.id)
    setTimeout(() => setCopiedId((cur) => (cur === mob.id ? null : cur)), 1300)
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth onPointerDown={(e) => e.stopPropagation()}>
      <DialogTitle sx={{ pb: 0.5 }}>
        Dungeon Crawl Time Attack ({zoneName})
      </DialogTitle>
      <DialogContent dividers sx={{ pt: 1.25 }}>
        <StatusHeader ta={ta} />
        <Tabs value={tab} onChange={(_e, v: number) => setTab(v)} sx={{ mb: 1.25, minHeight: 34 }}>
          <Tab label={`Mission Pre-Planning (${String(ta.data.route.length)})`} sx={{ py: 0.5, minHeight: 34 }} />
          <Tab label={`Leaderboard & Ghosts (${String(ta.data.runs.length)})`} sx={{ py: 0.5, minHeight: 34 }} />
        </Tabs>

        {tab === 0 ? (
          ta.data.route.length === 0 ? (
            <Box sx={{ py: 4, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                No rares discovered in this dungeon yet. Run your first crawl, /con and kill Rare Creatures, and they will auto-populate here with exact /way coordinates so you can drag-and-drop your fastest route!
              </Typography>
            </Box>
          ) : (
            <Stack spacing={0.75} sx={{ maxHeight: 360, overflowY: 'auto', pr: 0.5 }}>
              <Typography variant="caption" color="text.secondary">
                Drag rows to reorder your route (3D map path updates live). Click /way to copy the EQ Legends Find trail command.
              </Typography>
              {ta.data.route.map((mob, idx) => (
                <RouteMobCard
                  key={mob.id}
                  mob={mob}
                  idx={idx}
                  total={ta.data.route.length}
                  totalRuns={ta.data.runs.length}
                  ta={ta}
                  copiedId={copiedId}
                  onCopy={handleCopy}
                  onDragStart={setDragIdx}
                  onDropOn={(targetIdx) => {
                    if (dragIdx !== null) ta.reorder(dragIdx, targetIdx)
                    setDragIdx(null)
                  }}
                />
              ))}
            </Stack>
          )
        ) : (
          <CrawlLeaderboardTab runs={ta.data.runs} pb={ta.pb} onDeleteRun={ta.deleteRun} />
        )}
      </DialogContent>
      <DialogActions sx={{ px: 2, py: 1 }}>
        {ta.importableRareCount > 0 && (
          <Button size="small" variant="outlined" color="warning" onClick={ta.importSavedRares}>
            Import saved rares ({String(ta.importableRareCount)})
          </Button>
        )}
        <Button
          size="small"
          variant="text"
          color="error"
          disabled={ta.data.route.length === 0}
          onClick={ta.clearRoute}
        >
          Clear route
        </Button>
        <Box sx={{ flexGrow: 1 }} />
        <Button size="small" variant="contained" onClick={onClose}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  )
}
