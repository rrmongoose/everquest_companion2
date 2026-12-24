// ============================================================================
// features/maps/CrawlLeaderboardTab.tsx — per-crawl Time Attack leaderboard.
// ============================================================================

import { type JSX, useState } from 'react'
import {
  Box,
  Chip,
  Collapse,
  IconButton,
  Paper,
  Stack,
  Typography
} from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents'
import {
  formatRunClock,
  formatSplitDelta,
  type CrawlTimedRun
} from './crawlTimeAttack'

export interface CrawlLeaderboardTabProps {
  runs: readonly CrawlTimedRun[]
  pb: CrawlTimedRun | null
  onDeleteRun: (runId: string) => void
}

function formatRunDate(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  } catch {
    return ''
  }
}

function RunGhostDetails({ run }: { run: CrawlTimedRun }): JSX.Element {
  return (
    <Box sx={{ mt: 1, pt: 1, borderTop: '1px solid', borderColor: 'divider' }}>
      <Typography variant="caption" fontWeight={700} color="text.secondary" display="block" sx={{ mb: 0.5 }}>
        Route Splits ({String(run.splits.length)} kills)
      </Typography>
      {run.splits.length === 0 ? (
        <Typography variant="caption" color="text.disabled">
          No rare splits recorded during this run.
        </Typography>
      ) : (
        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
          {run.splits.map((s, idx) => {
            const delta = s.deltaVsPbMs !== null ? ` (${formatSplitDelta(s.deltaVsPbMs)})` : ''
            return (
              <Chip
                key={`${s.mobId}#${String(idx)}`}
                size="small"
                variant="outlined"
                color={s.deltaVsPbMs !== null && s.deltaVsPbMs <= 0 ? 'success' : 'default'}
                label={`${String(idx + 1)}. ${s.mobName} @ ${formatRunClock(s.elapsedMs)}${delta}`}
                sx={{ height: 22, fontSize: 11 }}
              />
            )
          })}
        </Stack>
      )}
      {run.skippedMobs.length > 0 && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.75 }}>
          Skipped optional mobs: {run.skippedMobs.join(', ')}
        </Typography>
      )}
      {run.spellsUsed.length > 0 && (
        <>
          <Typography variant="caption" fontWeight={700} color="text.secondary" display="block" sx={{ mb: 0.5 }}>
            Spells Cast
          </Typography>
          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
            {run.spellsUsed.map((sp) => (
              <Chip
                key={sp.name}
                size="small"
                label={`${sp.name} x${String(sp.count)}`}
                sx={{ height: 20, fontSize: 10 }}
              />
            ))}
          </Stack>
        </>
      )}
    </Box>
  )
}

function LeaderboardRow({
  run,
  rank,
  pbMs,
  expanded,
  onToggle,
  onDelete
}: {
  run: CrawlTimedRun
  rank: number
  pbMs: number
  expanded: boolean
  onToggle: () => void
  onDelete: () => void
}): JSX.Element {
  const isPb = rank === 1
  const behindMs = run.durationMs - pbMs
  return (
    <Paper variant="outlined" sx={{ p: 1.1, borderColor: isPb ? 'warning.main' : 'divider' }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Chip
          size="small"
          icon={isPb ? <EmojiEventsIcon fontSize="small" /> : undefined}
          color={isPb ? 'warning' : 'default'}
          label={isPb ? '#1 PB' : `#${String(rank)}`}
          sx={{ height: 22, fontWeight: 700, fontSize: 11 }}
        />
        <Typography variant="subtitle2" fontWeight={700} sx={{ fontVariantNumeric: 'tabular-nums' }}>
          {formatRunClock(run.durationMs)}
        </Typography>
        {!isPb && (
          <Typography variant="caption" color="error.light" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            +{formatRunClock(behindMs)}
          </Typography>
        )}
        <Chip size="small" variant="outlined" label={`${run.character} (${run.classCombo})`} sx={{ height: 20, fontSize: 10 }} />
        <Chip size="small" color="info" variant="outlined" label={`${String(run.dps)} DPS`} sx={{ height: 20, fontSize: 10 }} />
        <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
          {formatRunDate(run.completedAt)}
        </Typography>
        <IconButton size="small" aria-label="Toggle run ghost details" onClick={onToggle}>
          {expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
        </IconButton>
        <IconButton size="small" aria-label="Delete timed run" onClick={onDelete}>
          <DeleteOutlineIcon fontSize="small" />
        </IconButton>
      </Stack>
      <Collapse in={expanded}>
        <RunGhostDetails run={run} />
      </Collapse>
    </Paper>
  )
}

export default function CrawlLeaderboardTab(p: CrawlLeaderboardTabProps): JSX.Element {
  const { runs, pb, onDeleteRun } = p
  const [expandedId, setExpandedId] = useState<string | null>(null)

  if (runs.length === 0) {
    return (
      <Box sx={{ py: 4, textAlign: 'center' }}>
        <Typography variant="body2" color="text.secondary">
          No timed runs completed for this dungeon yet. Click Start Time Attack, engage your first mob, and finish the crawl to record a Personal Best ghost!
        </Typography>
      </Box>
    )
  }

  const pbMs = pb?.durationMs ?? runs[0].durationMs
  return (
    <Stack spacing={1} sx={{ maxHeight: 380, overflowY: 'auto', pr: 0.5 }}>
      {runs.map((run, idx) => (
        <LeaderboardRow
          key={run.id}
          run={run}
          rank={idx + 1}
          pbMs={pbMs}
          expanded={expandedId === run.id}
          onToggle={() => setExpandedId((cur) => (cur === run.id ? null : run.id))}
          onDelete={() => onDeleteRun(run.id)}
        />
      ))}
    </Stack>
  )
}
