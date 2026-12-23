// features/coach/AiResponseBox.tsx — shared AI action bar, Copy Prompt button,
// validated macro cards, and 1-click Save-to-Alerts card.

import { type JSX, useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  Typography
} from '@mui/material'
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome'
import CheckIcon from '@mui/icons-material/Check'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive'
import SettingsIcon from '@mui/icons-material/Settings'
import type { AlertDef } from '@shared/types'
import { buildCoachPrompt } from '@shared/coach/prompts'
import type {
  CoachAskRequest,
  CoachAskResult,
  CoachPrefs,
  CoachSnapshot,
  ExtractedMacro,
  ValidatedAlertDraft
} from '@shared/coach/types'
import { formatSocialIniBlock } from '@shared/outputs/syncMacro'
import { copyText } from '../../lib/clipboard'
import { refreshAlertStore } from '../alerts/player'

const COPIED_MS = 2_000

export function useCopyFeedback(): { copiedId: string | null; copy: (id: string, text: string) => void } {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    []
  )
  const copy = useCallback((id: string, text: string) => {
    void copyText(text).then((ok) => {
      if (!ok) return
      setCopiedId(id)
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopiedId(null), COPIED_MS)
    })
  }, [])
  return { copiedId, copy }
}

function ExtractedMacroCard({
  macro,
  idx,
  copiedId,
  onCopy
}: {
  macro: ExtractedMacro
  idx: number
  copiedId: string | null
  onCopy: (id: string, text: string) => void
}): JSX.Element {
  const textKey = `ai-macro-${idx}`
  const iniKey = `ai-macro-ini-${idx}`
  const iniBlock = formatSocialIniBlock(
    { name: macro.name, lines: macro.lines.map((command) => ({ command, purpose: '' })) },
    10,
    Math.max(1, 11 - idx)
  )

  return (
    <Paper variant="outlined" sx={{ p: 1.25 }}>
      <Stack spacing={0.75}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
          <Typography variant="subtitle2" sx={{ fontFamily: 'monospace' }}>
            {macro.name}
          </Typography>
          <Stack direction="row" spacing={0.75}>
            <Button
              size="small"
              variant="contained"
              startIcon={copiedId === textKey ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
              onClick={() => onCopy(textKey, macro.lines.join('\n'))}
            >
              {copiedId === textKey ? 'Copied!' : 'Copy lines'}
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={copiedId === iniKey ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
              onClick={() => onCopy(iniKey, iniBlock)}
            >
              {copiedId === iniKey ? 'Copied INI!' : 'Copy INI'}
            </Button>
          </Stack>
        </Stack>
        <Box
          component="pre"
          sx={{
            m: 0,
            p: 1,
            borderRadius: 1,
            bgcolor: 'action.hover',
            fontFamily: 'monospace',
            fontSize: '0.8rem',
            overflowX: 'auto'
          }}
        >
          {macro.lines.join('\n')}
        </Box>
        {macro.warnings.length > 0 && (
          <Alert severity="warning" variant="outlined" sx={{ py: 0.25 }}>
            {macro.warnings.join(' ')}
          </Alert>
        )}
      </Stack>
    </Paper>
  )
}

export function AlertDraftCard({
  draft,
  onSaved
}: {
  draft: ValidatedAlertDraft
  onSaved?: (def: AlertDef) => void
}): JSX.Element {
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  if (!draft.ok) {
    return (
      <Alert severity="warning" variant="outlined">
        {draft.error}
      </Alert>
    )
  }

  const handleSave = (): void => {
    setSaving(true)
    void window.eq
      .saveAlert(draft.def)
      .then(() => refreshAlertStore())
      .then(() => {
        setSaved(true)
        onSaved?.(draft.def)
      })
      .finally(() => setSaving(false))
  }

  return (
    <Paper variant="outlined" sx={{ p: 1.5, borderColor: 'success.main' }} data-testid="coach-alert-draft">
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
          <Stack direction="row" spacing={1} alignItems="center">
            <NotificationsActiveIcon fontSize="small" color="success" />
            <Typography variant="subtitle2">Validated Alert Ready to Save</Typography>
          </Stack>
          <Button
            size="small"
            variant="contained"
            color="success"
            disabled={saving || saved}
            startIcon={saved ? <CheckIcon fontSize="small" /> : <NotificationsActiveIcon fontSize="small" />}
            onClick={handleSave}
            data-testid="coach-save-alert-btn"
          >
            {saved ? 'Saved to Alerts!' : saving ? 'Saving...' : 'Save to Alerts'}
          </Button>
        </Stack>
        <Typography variant="body2">{draft.summary}</Typography>
        <Box
          component="pre"
          sx={{
            m: 0,
            p: 1,
            borderRadius: 1,
            bgcolor: 'action.hover',
            fontFamily: 'monospace',
            fontSize: '0.75rem',
            overflowX: 'auto'
          }}
        >
          {JSON.stringify(draft.def.trigger, null, 2)}
        </Box>
      </Stack>
    </Paper>
  )
}

function AiReplyPanel({
  result,
  task,
  copiedId,
  onCopy
}: {
  result: Extract<CoachAskResult, { ok: true }>
  task: CoachAskRequest['task']
  copiedId: string | null
  onCopy: (id: string, text: string) => void
}): JSX.Element {
  return (
    <Stack spacing={1.25} data-testid={`coach-reply-${task}`}>
      {result.alertDraft && <AlertDraftCard draft={result.alertDraft} />}

      {result.macros.length > 0 && (
        <Stack spacing={1}>
          {result.macros.map((m, i) => (
            <ExtractedMacroCard key={`${m.name}-${i}`} macro={m} idx={i} copiedId={copiedId} onCopy={onCopy} />
          ))}
        </Stack>
      )}

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack spacing={0.75}>
          <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
            <Chip size="small" label={`${result.provider} / ${result.model}`} variant="outlined" />
            <Button
              size="small"
              variant="text"
              startIcon={copiedId === 'reply-text' ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
              onClick={() => onCopy('reply-text', result.text)}
            >
              {copiedId === 'reply-text' ? 'Copied' : 'Copy answer'}
            </Button>
          </Stack>
          <Typography variant="body2" component="div" sx={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>
            {result.text}
          </Typography>
        </Stack>
      </Paper>
    </Stack>
  )
}

export default function AiResponseBox({
  snapshot,
  prefs,
  request,
  askLabel,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  request: CoachAskRequest
  askLabel: string
  onOpenAiPrefs: () => void
}): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CoachAskResult | null>(null)
  const { copiedId, copy } = useCopyFeedback()

  const handleCopyPrompt = (): void => {
    copy('copy-prompt', buildCoachPrompt(snapshot, request).fullCopyText)
  }

  const handleAsk = (): void => {
    setBusy(true)
    setResult(null)
    void window.eq.coachAsk(request).then(setResult).finally(() => setBusy(false))
  }

  const aiEnabled = prefs.provider !== 'none'
  return (
    <Stack spacing={1.25}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Button
          size="small"
          variant="contained"
          disabled={busy || !aiEnabled}
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <AutoAwesomeIcon fontSize="small" />}
          onClick={handleAsk}
          data-testid={`coach-ask-${request.task}`}
        >
          {busy ? 'Thinking...' : askLabel}
        </Button>

        <Button
          size="small"
          variant="outlined"
          startIcon={copiedId === 'copy-prompt' ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
          onClick={handleCopyPrompt}
          data-testid={`coach-copy-prompt-${request.task}`}
        >
          {copiedId === 'copy-prompt' ? 'Prompt copied!' : 'Copy prompt for ChatGPT / Claude / Gemini'}
        </Button>

        {!aiEnabled && (
          <Button size="small" variant="text" startIcon={<SettingsIcon fontSize="small" />} onClick={onOpenAiPrefs}>
            Enable in-app AI
          </Button>
        )}
      </Stack>

      {result && !result.ok && (
        <Alert severity="error" variant="outlined">
          {result.error}
        </Alert>
      )}
      {result?.ok && (
        <AiReplyPanel result={result} task={request.task} copiedId={copiedId} onCopy={copy} />
      )}
    </Stack>
  )
}
