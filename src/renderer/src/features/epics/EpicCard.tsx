// EpicCard.tsx — one expandable Epic 1.0 or Kunark Key quest card.

import type { JSX } from 'react'
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Checkbox,
  Chip,
  IconButton,
  LinearProgress,
  Link,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Typography
} from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import KeyIcon from '@mui/icons-material/Key'
import type { EpicItemProgress, EpicQuestProgress } from '@shared/epics'
import { wikiPageUrl } from '@shared/wiki'
import { itemIconUrl } from '../../lib/ItemWindow'
import { Tooltip } from '../../lib/Tooltip'
import type { MobTarget } from '../mobs/mobTarget'

interface EpicCardProps {
  row: EpicQuestProgress
  isLoadout: boolean
  onToggleItem: (questId: string, itemName: string) => void
  onOpenLoot: (item?: string) => void
  onOpenMob: (t: MobTarget) => void
}

function ItemIcon({ iconId }: { iconId?: number }): JSX.Element | null {
  if (iconId === undefined) return null
  return (
    <Box
      component="img"
      src={itemIconUrl(iconId)}
      alt=""
      onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
        e.currentTarget.style.display = 'none'
      }}
      sx={{ width: 20, height: 20, imageRendering: 'pixelated', flexShrink: 0 }}
    />
  )
}

function DropperLinks({
  item,
  onOpenMob
}: {
  item: EpicItemProgress['item']
  onOpenMob: (t: MobTarget) => void
}): JSX.Element {
  const droppers = item.droppers ?? []
  if (droppers.length === 0) {
    return (
      <Typography variant="caption" color="text.disabled">
        Quest / world drop
      </Typography>
    )
  }
  return (
    <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
      {droppers.map((d) => (
        <Link
          key={`${d.mob}|${d.zone ?? ''}`}
          component="button"
          variant="caption"
          underline="hover"
          onClick={() => onOpenMob({ mob: d.mob })}
        >
          {d.mob}
          {d.zone ? ` (${d.zone})` : ''}
        </Link>
      ))}
    </Stack>
  )
}

function EpicItemRow({
  questId,
  entry,
  onToggle,
  onOpenLoot,
  onOpenMob
}: {
  questId: string
  entry: EpicItemProgress
  onToggle: (questId: string, itemName: string) => void
  onOpenLoot: (item?: string) => void
  onOpenMob: (t: MobTarget) => void
}): JSX.Element {
  const statusLabel = entry.held > 0 ? `Held (${String(entry.held)})` : entry.checked ? 'Done' : 'Needed'
  const statusColor = entry.done ? 'success' : 'default'
  return (
    <TableRow hover>
      <TableCell padding="checkbox" sx={{ width: 36 }}>
        <Checkbox
          size="small"
          checked={entry.done}
          onChange={() => onToggle(questId, entry.item.name)}
          slotProps={{ input: { 'aria-label': `Mark ${entry.item.name} completed` } }}
        />
      </TableCell>
      <TableCell>
        <Stack direction="row" spacing={1} alignItems="center">
          <ItemIcon iconId={entry.item.iconId} />
          <Link
            component="button"
            variant="body2"
            underline="hover"
            onClick={() => onOpenLoot(entry.item.name)}
            sx={{ textAlign: 'left', color: entry.done ? 'text.secondary' : 'text.primary' }}
          >
            {entry.item.name}
          </Link>
        </Stack>
      </TableCell>
      <TableCell sx={{ width: 96 }}>
        <Chip size="small" label={statusLabel} color={statusColor} variant={entry.done ? 'filled' : 'outlined'} />
      </TableCell>
      <TableCell>
        <DropperLinks item={entry.item} onOpenMob={onOpenMob} />
      </TableCell>
    </TableRow>
  )
}

function CardHeader({
  row,
  isLoadout,
  onOpenLoot
}: {
  row: EpicQuestProgress
  isLoadout: boolean
  onOpenLoot: (item?: string) => void
}): JSX.Element {
  const { quest } = row
  return (
    <Stack direction="row" spacing={1.25} alignItems="center" sx={{ width: '100%', pr: 1, minWidth: 0 }}>
      {quest.kind === 'key' ? (
        <Chip size="small" icon={<KeyIcon sx={{ fontSize: 14 }} />} label="KEY" color="warning" variant="outlined" />
      ) : (
        <Chip
          size="small"
          label={quest.cls ?? 'EPIC'}
          color={isLoadout ? 'primary' : 'default'}
          variant={isLoadout ? 'filled' : 'outlined'}
        />
      )}
      <ItemIcon iconId={quest.rewardIconId} />
      <Box sx={{ minWidth: 0, flexGrow: 1 }}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Typography variant="subtitle2" noWrap>
            {quest.name}
          </Typography>
          <Link
            component="button"
            variant="caption"
            underline="hover"
            color="secondary"
            onClick={(e) => {
              e.stopPropagation()
              onOpenLoot(quest.reward)
            }}
          >
            {quest.reward}
          </Link>
          {isLoadout && <Chip size="small" label="Your class" color="primary" variant="outlined" sx={{ height: 18, fontSize: 10 }} />}
          {row.ownedReward && (
            <Chip
              size="small"
              icon={<CheckCircleIcon sx={{ fontSize: 14 }} />}
              label="Owned"
              color="success"
              sx={{ height: 18, fontSize: 10 }}
            />
          )}
        </Stack>
        <LinearProgress
          variant="determinate"
          value={row.pct}
          color={row.ownedReward || row.pct === 100 ? 'success' : 'primary'}
          sx={{ mt: 0.5, height: 4, borderRadius: 1 }}
        />
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
        {row.haveCount} / {row.totalCount}
      </Typography>
      <Tooltip title="Open quest guide on eqlwiki.com">
        <IconButton
          size="small"
          component="a"
          href={wikiPageUrl(quest.page)}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => {
            e.stopPropagation()
          }}
        >
          <OpenInNewIcon fontSize="inherit" />
        </IconButton>
      </Tooltip>
    </Stack>
  )
}

export default function EpicCard({
  row,
  isLoadout,
  onToggleItem,
  onOpenLoot,
  onOpenMob
}: EpicCardProps): JSX.Element {
  const { quest } = row
  return (
    <Accordion
      disableGutters
      data-testid={`epic-card-${quest.id}`}
      sx={{ bgcolor: 'background.paper', border: '1px solid', borderColor: isLoadout ? 'primary.dark' : 'divider', mb: 1 }}
    >
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <CardHeader row={row} isLoadout={isLoadout} onOpenLoot={onOpenLoot} />
      </AccordionSummary>
      <AccordionDetails sx={{ pt: 0 }}>
        {(quest.startZone !== undefined || quest.giver !== undefined || quest.zones.length > 0) && (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
            {quest.startZone && <Chip size="small" label={`Start: ${quest.startZone}`} variant="outlined" />}
            {quest.giver && <Chip size="small" label={`Giver: ${quest.giver}`} variant="outlined" />}
            {quest.zones.slice(0, 6).map((z) => (
              <Chip key={z} size="small" label={z} variant="outlined" sx={{ color: 'text.secondary' }} />
            ))}
          </Stack>
        )}
        {row.items.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No item list parsed - click the wiki link above for the full walkthrough.
          </Typography>
        ) : (
          <Table size="small">
            <TableBody>
              {row.items.map((entry) => (
                <EpicItemRow
                  key={entry.item.name}
                  questId={quest.id}
                  entry={entry}
                  onToggle={onToggleItem}
                  onOpenLoot={onOpenLoot}
                  onOpenMob={onOpenMob}
                />
              ))}
            </TableBody>
          </Table>
        )}
      </AccordionDetails>
    </Accordion>
  )
}
