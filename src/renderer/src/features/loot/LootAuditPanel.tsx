// features/loot/LootAuditPanel.tsx — Bag & Loot Audit (Out-of-Era, Dead Quests, Duplicates) + live toggles.

import { type JSX, useCallback, useEffect, useState } from 'react'
import {
  Button,
  Chip,
  Collapse,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Typography
} from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import type { BagAuditSummary, LootAuditItemReport } from '@shared/lootAudit'
import { useLootAuditPrefs } from './lootAuditPrefs'

type AuditTab = 'duplicates' | 'outOfEra' | 'deadQuest'

function AuditItemRow({
  item,
  onSelect
}: {
  item: LootAuditItemReport
  onSelect: (name: string) => void
}): JSX.Element {
  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      justifyContent="space-between"
      flexWrap="wrap"
      useFlexGap
      sx={{ px: 1, py: 0.5, borderRadius: 1, bgcolor: 'action.hover' }}
    >
      <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
        <Button size="small" variant="text" sx={{ p: 0, minWidth: 0, textTransform: 'none', fontWeight: 600 }} onClick={() => onSelect(item.itemName)}>
          {item.itemName}
        </Button>
        {item.duplicateCount >= 2 && (
          <Chip size="small" label={`x${item.duplicateCount}`} color="info" variant="outlined" sx={{ height: 20, fontSize: 11 }} />
        )}
        {item.outOfEraReason && (
          <Chip size="small" label={item.outOfEraReason} color="warning" variant="outlined" sx={{ height: 20, fontSize: 11 }} />
        )}
      </Stack>
      {item.existingLocations.length > 0 && (
        <Typography variant="caption" color="text.secondary">
          {item.existingLocations.join(', ')}
        </Typography>
      )}
    </Stack>
  )
}

function AuditTabPicker({
  tab,
  audit,
  onPick
}: {
  tab: AuditTab
  audit: BagAuditSummary
  onPick: (t: AuditTab) => void
}): JSX.Element {
  return (
    <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
      <Chip
        size="small"
        icon={<ContentCopyIcon sx={{ fontSize: 14 }} />}
        label={`Duplicates (${audit.duplicateItems.length})`}
        color={tab === 'duplicates' ? 'info' : 'default'}
        variant={tab === 'duplicates' ? 'filled' : 'outlined'}
        onClick={() => onPick('duplicates')}
      />
      <Chip
        size="small"
        icon={<WarningAmberIcon sx={{ fontSize: 14 }} />}
        label={`Out of Era (${audit.outOfEraItems.length})`}
        color={tab === 'outOfEra' ? 'warning' : 'default'}
        variant={tab === 'outOfEra' ? 'filled' : 'outlined'}
        onClick={() => onPick('outOfEra')}
      />
      <Chip
        size="small"
        label={`Dead Quests (${audit.deadQuestItems.length})`}
        color={tab === 'deadQuest' ? 'warning' : 'default'}
        variant={tab === 'deadQuest' ? 'filled' : 'outlined'}
        onClick={() => onPick('deadQuest')}
      />
    </Stack>
  )
}

export default function LootAuditPanel({
  onSelect
}: {
  onSelect: (item: string) => void
}): JSX.Element {
  const [prefs, setPrefs] = useLootAuditPrefs()
  const [audit, setAudit] = useState<BagAuditSummary | null>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<AuditTab>('duplicates')

  const refresh = useCallback(() => {
    void window.eq.lootAuditRun().then(setAudit)
  }, [])

  useEffect(() => {
    refresh()
    return window.eq.onInventoryReload(refresh)
  }, [refresh])

  const items =
    !audit
      ? []
      : tab === 'duplicates'
        ? audit.duplicateItems
        : tab === 'outOfEra'
          ? audit.outOfEraItems
          : audit.deadQuestItems

  return (
    <Paper variant="outlined" sx={{ px: 1.25, py: 0.75 }} data-testid="loot-audit-panel">
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Button
              size="small"
              variant="outlined"
              endIcon={open ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
              onClick={() => setOpen((v) => !v)}
              data-testid="loot-audit-toggle"
            >
              Bag &amp; Era Audit{audit ? ` (${audit.totalFlagged})` : ''}
            </Button>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={prefs.duplicateAlert}
                  onChange={(_, c) => setPrefs({ duplicateAlert: c })}
                />
              }
              label={<Typography variant="caption">Duplicate Loot Alert</Typography>}
              sx={{ mr: 0.5 }}
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={prefs.outOfEraAlert}
                  onChange={(_, c) => setPrefs({ outOfEraAlert: c })}
                />
              }
              label={<Typography variant="caption">Out-of-Era Alert</Typography>}
              sx={{ mr: 0.5 }}
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={prefs.speakAlert}
                  onChange={(_, c) => setPrefs({ speakAlert: c })}
                />
              }
              label={<Typography variant="caption">Voice Callout</Typography>}
            />
          </Stack>
        </Stack>

        <Collapse in={open} unmountOnExit>
          {!audit?.inventoryLoadedAt ? (
            <Typography variant="caption" color="text.secondary">
              Run <b>/outputfile inventory</b> in EverQuest (or press your Sync Macro) to scan your bags, bank, and hoard for duplicates and out-of-era items.
            </Typography>
          ) : (
            <Stack spacing={1}>
              <AuditTabPicker tab={tab} audit={audit} onPick={setTab} />
              {items.length === 0 ? (
                <Typography variant="caption" color="text.secondary">
                  None found in your latest inventory export.
                </Typography>
              ) : (
                <Stack spacing={0.5} sx={{ maxHeight: 220, overflow: 'auto' }}>
                  {items.map((item) => (
                    <AuditItemRow key={item.baseKey} item={item} onSelect={onSelect} />
                  ))}
                </Stack>
              )}
            </Stack>
          )}
        </Collapse>
      </Stack>
    </Paper>
  )
}
