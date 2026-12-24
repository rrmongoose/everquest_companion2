// ============================================================================
// features/maps/KillMarksCleanseDialog.tsx — review & cleanse recorded kills.
// ============================================================================

import { type JSX, useMemo } from 'react'
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Stack,
  Typography
} from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import type { KillMark } from './mapKillMarks'

const ONE_HOUR_MS = 60 * 60 * 1000
const ONE_DAY_MS = 24 * ONE_HOUR_MS

export interface KillMarksCleanseDialogProps {
  open: boolean
  zoneName: string
  marks: readonly KillMark[]
  onClose: () => void
  onRemoveOne: (id: string) => void
  onClearTrash: () => void
  onClearNonRare: () => void
  onClearOlderThan: (maxAgeMs: number) => void
  onClearAll: () => void
}

function formatAge(ts: number, nowMs: number): string {
  const sec = Math.max(0, Math.floor((nowMs - ts) / 1000))
  if (sec < 60) return 'just now'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${String(min)}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 48) return `${String(hr)}h ago`
  return `${String(Math.floor(hr / 24))}d ago`
}

function KillMarkRow({
  mark,
  nowMs,
  onRemove
}: {
  mark: KillMark
  nowMs: number
  onRemove: (id: string) => void
}): JSX.Element {
  const locText = `${String(Math.round(mark.ns))}, ${String(Math.round(mark.ew))}, ${String(Math.round(mark.z))}`
  return (
    <ListItem
      dense
      divider
      secondaryAction={
        <IconButton
          edge="end"
          size="small"
          aria-label={`Remove ${mark.name}`}
          onClick={() => onRemove(mark.id)}
        >
          <DeleteOutlineIcon fontSize="small" />
        </IconButton>
      }
    >
      <ListItemText
        primary={
          <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="body2" fontWeight={mark.isNamed ? 700 : 500}>
              {mark.name}
            </Typography>
            {mark.count > 1 && (
              <Chip size="small" label={`x${String(mark.count)}`} sx={{ height: 18, fontSize: 10 }} />
            )}
            {mark.isRare ? (
              <Chip size="small" color="warning" label="Rare Creature" sx={{ height: 18, fontSize: 10 }} />
            ) : (
              mark.isNamed && (
                <Chip size="small" color="info" variant="outlined" label="Named" sx={{ height: 18, fontSize: 10 }} />
              )
            )}
            {mark.inCrawl && (
              <Chip size="small" color="success" variant="outlined" label="Crawl" sx={{ height: 18, fontSize: 10 }} />
            )}
          </Stack>
        }
        secondary={`Loc ${locText} | Last kill ${formatAge(mark.lastTs, nowMs)}`}
      />
    </ListItem>
  )
}

function rankMark(m: KillMark): number {
  if (m.isRare) return 2
  return m.isNamed ? 1 : 0
}

export default function KillMarksCleanseDialog(p: KillMarksCleanseDialogProps): JSX.Element {
  const { open, zoneName, marks, onClose, onRemoveOne, onClearTrash, onClearNonRare, onClearOlderThan, onClearAll } = p
  const nowMs = Date.now()
  const sorted = useMemo(
    () => [...marks].sort((a, b) => rankMark(b) - rankMark(a) || b.lastTs - a.lastTs),
    [marks]
  )
  const rareCount = useMemo(() => marks.filter((m) => Boolean(m.isRare)).length, [marks])
  const namedCount = useMemo(() => marks.filter((m) => m.isNamed || Boolean(m.isRare)).length, [marks])
  const trashCount = marks.length - namedCount
  const nonRareCount = marks.length - rareCount

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth onPointerDown={(e) => e.stopPropagation()}>
      <DialogTitle sx={{ pb: 1 }}>
        Cleanse Kill Marks ({zoneName})
      </DialogTitle>
      <DialogContent dividers sx={{ pt: 1.25 }}>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
          Recorded {String(marks.length)} spot(s): {String(rareCount)} confirmed rare, {String(namedCount - rareCount)} named, {String(trashCount)} non-named.
          Conning a mob with "- a rare creature -" tags it as a confirmed Dungeon Crawl rare kill.
        </Typography>
        {sorted.length === 0 ? (
          <Box sx={{ py: 3, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No kill marks saved for this zone yet.
            </Typography>
          </Box>
        ) : (
          <List dense disablePadding sx={{ maxHeight: 320, overflowY: 'auto' }}>
            {sorted.map((mark) => (
              <KillMarkRow key={mark.id} mark={mark} nowMs={nowMs} onRemove={onRemoveOne} />
            ))}
          </List>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 0.75, px: 2, py: 1.25 }}>
        <Button size="small" variant="outlined" disabled={trashCount === 0} onClick={onClearTrash}>
          Clear non-named ({String(trashCount)})
        </Button>
        <Button size="small" variant="outlined" color="warning" disabled={nonRareCount === 0} onClick={onClearNonRare}>
          Keep Rare only
        </Button>
        <Button size="small" variant="outlined" disabled={marks.length === 0} onClick={() => onClearOlderThan(ONE_HOUR_MS)}>
          Clear &gt; 1h
        </Button>
        <Button size="small" variant="outlined" disabled={marks.length === 0} onClick={() => onClearOlderThan(ONE_DAY_MS)}>
          Clear &gt; 24h
        </Button>
        <Button size="small" variant="outlined" color="error" disabled={marks.length === 0} onClick={onClearAll}>
          Clear all
        </Button>
        <Box sx={{ flexGrow: 1 }} />
        <Button size="small" variant="contained" onClick={onClose}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  )
}
