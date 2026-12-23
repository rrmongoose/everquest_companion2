// features/coach/AlertBuilderPanel.tsx — Pillar 4: Plain-English Alert Builder.
//
// Works both with an in-app AI provider AND completely free via Copy Prompt +
// paste JSON from ChatGPT / Claude / Gemini, validated strictly by
// `parseAndValidateAlertJson` before offering 1-click "Save to Alerts".

import { type JSX, useMemo, useState } from 'react'
import { Button, Chip, Collapse, Paper, Stack, TextField, Typography } from '@mui/material'
import { parseAndValidateAlertJson } from '@shared/coach/validate'
import type { CoachPrefs, CoachSnapshot } from '@shared/coach/types'
import AiResponseBox, { AlertDraftCard } from './AiResponseBox'

const ALERT_EXAMPLES = [
  'Speak "Charm broke!" immediately whenever my charm breaks',
  'Voice alert when Frenzied Burnout wears off my pet',
  'Warn me with voice whenever a mob starts casting Complete Heal',
  'Play a sound whenever my Feign Death or Slow is resisted'
]

export default function AlertBuilderPanel({
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  const [requestText, setRequestText] = useState(ALERT_EXAMPLES[0])
  const [showPaste, setShowPaste] = useState(false)
  const [pastedJson, setPastedJson] = useState('')

  const manualDraft = useMemo(
    () => (pastedJson.trim() ? parseAndValidateAlertJson(pastedJson) : null),
    [pastedJson]
  )

  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">
        Describe the alert you want in plain English. The AI outputs a validated trigger for this
        app, and one click saves it directly into your Alerts tab.
      </Typography>

      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
        {ALERT_EXAMPLES.map((ex) => (
          <Chip key={ex} size="small" variant="outlined" label={ex} onClick={() => setRequestText(ex)} />
        ))}
      </Stack>

      <TextField
        size="small"
        fullWidth
        multiline
        minRows={2}
        label="Describe your alert in plain English"
        value={requestText}
        onChange={(e) => setRequestText(e.target.value)}
        data-testid="coach-alert-input"
      />

      <AiResponseBox
        snapshot={snapshot}
        prefs={prefs}
        request={{ task: 'alert', question: requestText.trim() }}
        askLabel="Build Alert with AI"
        onOpenAiPrefs={onOpenAiPrefs}
      />

      <Paper variant="outlined" sx={{ p: 1.25 }}>
        <Stack spacing={1}>
          <Button
            size="small"
            variant="text"
            sx={{ alignSelf: 'flex-start' }}
            onClick={() => setShowPaste((v) => !v)}
          >
            {showPaste
              ? 'Hide manual JSON import'
              : 'Using ChatGPT / Claude / Gemini web? Paste its JSON reply here to save in 1 click'}
          </Button>
          <Collapse in={showPaste} unmountOnExit>
            <Stack spacing={1}>
              <TextField
                size="small"
                fullWidth
                multiline
                minRows={4}
                label="Paste AI response or JSON alert block"
                placeholder='{"name": "Charm Break", "trigger": {"type": "event", "kind": "uncharm"}, "audio": "speech"}'
                value={pastedJson}
                onChange={(e) => setPastedJson(e.target.value)}
              />
              {manualDraft && <AlertDraftCard draft={manualDraft} />}
            </Stack>
          </Collapse>
        </Stack>
      </Paper>
    </Stack>
  )
}
