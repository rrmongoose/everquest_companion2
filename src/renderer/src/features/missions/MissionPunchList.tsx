// features/missions/MissionPunchList.tsx — turn-by-turn combined quest & epic punch-list.

import { type JSX, useMemo, useState } from 'react'
import {
  Button,
  Checkbox,
  Chip,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography
} from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DirectionsIcon from '@mui/icons-material/Directions'
import PlaceIcon from '@mui/icons-material/Place'
import RecordVoiceOverIcon from '@mui/icons-material/RecordVoiceOver'
import { countDoneSteps } from '@shared/missions/matcher'
import type { MissionStep } from '@shared/missions/types'
import { useCopyFeedback } from '../coach/AiResponseBox'

function StepHeaderRow({ step, index }: { step: MissionStep; index: number }): JSX.Element {
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
      <Typography variant="caption" color="text.disabled" sx={{ fontFamily: 'monospace' }}>
        #{index + 1}
      </Typography>
      {step.questTag && <Chip size="small" label={step.questTag} color="primary" variant="outlined" />}
      <Typography variant="subtitle2" sx={{ textDecoration: step.done ? 'line-through' : 'none' }}>
        {step.title}
      </Typography>
      <Chip size="small" icon={<PlaceIcon fontSize="small" />} label={step.zone} />
      {step.npc && <Chip size="small" label={`NPC: ${step.npc}`} color="secondary" variant="outlined" />}
      {step.loc && <Chip size="small" label={`/loc ${step.loc}`} variant="outlined" />}
      {step.autoCompleted && <Chip size="small" label="Auto-checked" color="success" />}
    </Stack>
  )
}

function StepDialogRow({
  step,
  copiedId,
  onCopy
}: {
  step: MissionStep
  copiedId: string | null
  onCopy: (id: string, text: string) => void
}): JSX.Element | null {
  if (!step.dialog) return null
  const sayCmd = step.dialog.startsWith('/') ? step.dialog : `/say ${step.dialog}`
  const copyKey = `dlg-${step.id}`
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
      <RecordVoiceOverIcon sx={{ fontSize: 15, color: 'info.main' }} />
      <Typography variant="caption" color="info.main" sx={{ fontFamily: 'monospace' }}>
        {step.dialog}
      </Typography>
      <Button
        size="small"
        variant="text"
        sx={{ minWidth: 0, py: 0, px: 0.5 }}
        startIcon={copiedId === copyKey ? <CheckIcon sx={{ fontSize: 14 }} /> : <ContentCopyIcon sx={{ fontSize: 14 }} />}
        onClick={() => onCopy(copyKey, sayCmd)}
      >
        {copiedId === copyKey ? 'Copied' : 'Copy /say'}
      </Button>
    </Stack>
  )
}

function StepCard({
  step,
  index,
  copiedId,
  onCopy,
  onToggle
}: {
  step: MissionStep
  index: number
  copiedId: string | null
  onCopy: (id: string, text: string) => void
  onToggle: () => void
}): JSX.Element {
  return (
    <Paper
      variant="outlined"
      sx={{ p: 1.25, opacity: step.done ? 0.72 : 1, borderColor: step.done ? 'success.dark' : 'divider' }}
      data-testid={`mission-step-${step.id}`}
    >
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <Checkbox size="small" checked={step.done} onChange={onToggle} sx={{ mt: -0.25 }} />
        <Stack spacing={0.5} sx={{ flexGrow: 1, minWidth: 0 }}>
          <StepHeaderRow step={step} index={index} />

          {step.travel && (
            <Stack direction="row" spacing={0.5} alignItems="center">
              <DirectionsIcon sx={{ fontSize: 15, color: 'text.secondary' }} />
              <Typography variant="caption" color="text.secondary">
                <b>Travel:</b> {step.travel}
              </Typography>
            </Stack>
          )}

          <StepDialogRow step={step} copiedId={copiedId} onCopy={onCopy} />

          {step.requiredItems && step.requiredItems.length > 0 && (
            <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
              {step.requiredItems.map((item) => (
                <Chip
                  key={item}
                  size="small"
                  label={item}
                  color={step.done ? 'success' : 'default'}
                  variant="outlined"
                  sx={{ height: 20, fontSize: 11 }}
                />
              ))}
            </Stack>
          )}

          {step.notes && (
            <Typography variant="caption" color="text.secondary">
              {step.notes}
            </Typography>
          )}
        </Stack>
      </Stack>
    </Paper>
  )
}

export default function MissionPunchList({
  steps,
  onToggleStep
}: {
  steps: readonly MissionStep[]
  onToggleStep: (stepId: string) => void
}): JSX.Element | null {
  const [groupMode, setGroupMode] = useState<'route' | 'zone'>('route')
  const { copiedId, copy } = useCopyFeedback()

  const byZone = useMemo(() => {
    const map = new Map<string, { step: MissionStep; index: number }[]>()
    steps.forEach((step, index) => {
      const z = step.zone || 'Various'
      const list = map.get(z) ?? []
      list.push({ step, index })
      map.set(z, list)
    })
    return [...map.entries()]
  }, [steps])

  if (steps.length === 0) return null
  const doneCount = countDoneSteps(steps)

  return (
    <Stack spacing={1} data-testid="mission-punch-list">
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
        <Typography variant="subtitle2">
          Turn-by-Turn Quest Punch-List ({doneCount} / {steps.length} complete)
        </Typography>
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
      </Stack>

      {groupMode === 'route'
        ? steps.map((step, i) => (
            <StepCard
              key={step.id}
              step={step}
              index={i}
              copiedId={copiedId}
              onCopy={copy}
              onToggle={() => onToggleStep(step.id)}
            />
          ))
        : byZone.map(([zone, items]) => (
            <Stack key={zone} spacing={0.75}>
              <Typography variant="overline" color="primary.main" sx={{ fontWeight: 700, lineHeight: 1.4 }}>
                Zone: {zone} ({items.length})
              </Typography>
              {items.map(({ step, index }) => (
                <StepCard
                  key={step.id}
                  step={step}
                  index={index}
                  copiedId={copiedId}
                  onCopy={copy}
                  onToggle={() => onToggleStep(step.id)}
                />
              ))}
            </Stack>
          ))}
    </Stack>
  )
}
