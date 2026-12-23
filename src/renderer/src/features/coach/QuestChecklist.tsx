// features/coach/QuestChecklist.tsx — interactive Route Order / Group by Zone quest checklist.

import { type JSX, useMemo, useState } from 'react'
import {
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography
} from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import PlaceIcon from '@mui/icons-material/Place'
import RecordVoiceOverIcon from '@mui/icons-material/RecordVoiceOver'
import type { GeneratedQuestEntry } from '@shared/coach/types'

export interface SavedQuestLog {
  headline: string
  entries: GeneratedQuestEntry[]
  checked: Record<string, boolean>
}

function QuestEntryCard({
  entry,
  checked,
  onToggle
}: {
  entry: GeneratedQuestEntry
  checked: Record<string, boolean>
  onToggle: (stepKey: string) => void
}): JSX.Element {
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }}>
      <Stack spacing={0.5}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Chip size="small" label={entry.category} color="primary" variant="outlined" />
          <Typography variant="subtitle2">{entry.title}</Typography>
          <Chip size="small" icon={<PlaceIcon fontSize="small" />} label={entry.zone} variant="filled" />
          {entry.npc && <Chip size="small" label={`NPC: ${entry.npc}`} variant="outlined" color="secondary" />}
        </Stack>
        {entry.dialog && (
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ pt: 0.25 }}>
            <RecordVoiceOverIcon fontSize="small" color="info" />
            <Typography variant="caption" color="info.main" sx={{ fontFamily: 'monospace' }}>
              {entry.dialog}
            </Typography>
          </Stack>
        )}
        {entry.why && (
          <Typography variant="caption" color="text.secondary">
            {entry.why}
          </Typography>
        )}
        <Stack spacing={0}>
          {entry.steps.map((step, i) => {
            const key = `${entry.id}:${i}`
            const done = checked[key] ?? false
            return (
              <FormControlLabel
                key={key}
                control={<Checkbox size="small" checked={done} onChange={() => onToggle(key)} />}
                label={
                  <Typography
                    variant="body2"
                    sx={{
                      textDecoration: done ? 'line-through' : 'none',
                      color: done ? 'text.disabled' : 'text.primary'
                    }}
                  >
                    {step}
                  </Typography>
                }
              />
            )
          })}
        </Stack>
      </Stack>
    </Paper>
  )
}

export default function QuestChecklist({
  log,
  onToggle,
  onClear
}: {
  log: SavedQuestLog
  onToggle: (stepKey: string) => void
  onClear: () => void
}): JSX.Element {
  const [groupMode, setGroupMode] = useState<'route' | 'zone'>('route')

  const byZone = useMemo(() => {
    const map = new Map<string, GeneratedQuestEntry[]>()
    for (const entry of log.entries) {
      const z = entry.zone || 'Various'
      const list = map.get(z) ?? []
      list.push(entry)
      map.set(z, list)
    }
    return [...map.entries()]
  }, [log.entries])

  return (
    <Stack spacing={1} data-testid="coach-quest-checklist">
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          {log.headline}
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center">
          <ToggleButtonGroup
            size="small"
            exclusive
            value={groupMode}
            onChange={(_e, v: 'route' | 'zone' | null) => {
              if (v) setGroupMode(v)
            }}
          >
            <ToggleButton value="route">Route Order</ToggleButton>
            <ToggleButton value="zone">Group by Zone</ToggleButton>
          </ToggleButtonGroup>
          <Button size="small" variant="text" startIcon={<DeleteOutlineIcon fontSize="small" />} onClick={onClear}>
            Clear log
          </Button>
        </Stack>
      </Stack>

      {groupMode === 'route'
        ? log.entries.map((entry) => (
            <QuestEntryCard key={entry.id} entry={entry} checked={log.checked} onToggle={onToggle} />
          ))
        : byZone.map(([zone, entries]) => (
            <Stack key={zone} spacing={0.75}>
              <Typography variant="overline" color="primary.main" sx={{ fontWeight: 700, lineHeight: 1.4 }}>
                Zone: {zone} ({entries.length})
              </Typography>
              {entries.map((entry) => (
                <QuestEntryCard key={entry.id} entry={entry} checked={log.checked} onToggle={onToggle} />
              ))}
            </Stack>
          ))}
    </Stack>
  )
}
