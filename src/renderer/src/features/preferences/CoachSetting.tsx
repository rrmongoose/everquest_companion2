// features/preferences/CoachSetting.tsx — opt-in AI Coach provider configuration.

import { type JSX, useEffect, useState } from 'react'
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import PsychologyIcon from '@mui/icons-material/Psychology'
import {
  COACH_PROVIDERS,
  coachProviderMeta,
  type CoachPrefs,
  type CoachProvider
} from '@shared/coach/types'
import type { PrefSection } from './PreferencesView'

function CoachProviderFields({
  prefs,
  needsApiKey,
  model,
  baseUrl,
  apiKeyDraft,
  busy,
  onModel,
  onBaseUrl,
  onApiKey,
  onSave,
  onClearKey,
  onTest
}: {
  prefs: CoachPrefs
  needsApiKey: boolean
  model: string
  baseUrl: string
  apiKeyDraft: string
  busy: boolean
  onModel: (v: string) => void
  onBaseUrl: (v: string) => void
  onApiKey: (v: string) => void
  onSave: () => void
  onClearKey: () => void
  onTest: () => void
}): JSX.Element {
  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField size="small" label="Model" value={model} onChange={(e) => onModel(e.target.value)} fullWidth />
        <TextField size="small" label="Base URL" value={baseUrl} onChange={(e) => onBaseUrl(e.target.value)} fullWidth />
      </Stack>

      {needsApiKey && (
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField
            size="small"
            type="password"
            label={prefs.hasApiKey ? 'Replace API Key (stored encrypted)' : 'API Key'}
            placeholder={prefs.hasApiKey ? '••••••••••••••••' : 'Paste your API key'}
            value={apiKeyDraft}
            onChange={(e) => onApiKey(e.target.value)}
            fullWidth
          />
          {prefs.hasApiKey && (
            <Button size="small" variant="outlined" color="warning" onClick={onClearKey}>
              Clear key
            </Button>
          )}
        </Stack>
      )}

      <Stack direction="row" spacing={1}>
        <Button size="small" variant="contained" onClick={onSave}>
          Save settings
        </Button>
        <Button size="small" variant="outlined" disabled={busy} onClick={onTest}>
          {busy ? 'Testing...' : 'Test connection'}
        </Button>
      </Stack>
    </>
  )
}

function CoachHeader({ prefs }: { prefs: CoachPrefs }): JSX.Element {
  return (
    <>
      <Typography variant="body2" color="text.secondary">
        The Coach tab always works offline for local macro analysis and 1-click prompt copying.
        Optionally connect a local Ollama server (free) or your own API key to run coaching
        directly inside the app. Only compact, scrubbed character digests are sent - never raw logs
        or chat.
      </Typography>
      {prefs.usingBuddyDefault && (
        <Alert severity="success" variant="outlined" sx={{ py: 0.25 }}>
          Built-in Buddy AI is active ({prefs.provider} / {prefs.model}) - ready to use with zero
          setup! Choose a different provider below if you ever want to override it with your own key.
        </Alert>
      )}
    </>
  )
}

export function CoachSetting(): JSX.Element {
  const [prefs, setPrefs] = useState<CoachPrefs | null>(null)
  const [model, setModel] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKeyDraft, setApiKeyDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    void window.eq.coachGetPrefs().then((p) => {
      setPrefs(p)
      setModel(p.model)
      setBaseUrl(p.baseUrl)
    })
  }, [])

  if (!prefs) {
    return <Typography variant="caption" color="text.secondary">Loading AI Coach settings...</Typography>
  }

  const meta = coachProviderMeta(prefs.provider)
  const applySaved = (saved: CoachPrefs, msg?: string): void => {
    setPrefs(saved)
    setModel(saved.model)
    setBaseUrl(saved.baseUrl)
    if (msg) setStatus({ kind: 'success', text: msg })
  }

  return (
    <Stack spacing={1.5} data-testid="prefs-coach">
      <CoachHeader prefs={prefs} />

      <TextField
        select
        size="small"
        label="AI Provider"
        value={prefs.provider}
        onChange={(e) => {
          setStatus(null)
          void window.eq.coachSetPrefs({ provider: e.target.value as CoachProvider }).then((s) => applySaved(s))
        }}
        helperText={meta.hint}
        data-testid="prefs-coach-provider"
      >
        {COACH_PROVIDERS.map((p) => (
          <MenuItem key={p.id} value={p.id}>
            {p.label}
          </MenuItem>
        ))}
      </TextField>

      {prefs.provider !== 'none' && (
        <CoachProviderFields
          prefs={prefs}
          needsApiKey={meta.needsApiKey}
          model={model}
          baseUrl={baseUrl}
          apiKeyDraft={apiKeyDraft}
          busy={busy}
          onModel={setModel}
          onBaseUrl={setBaseUrl}
          onApiKey={setApiKeyDraft}
          onSave={() => {
            setStatus(null)
            void window.eq
              .coachSetPrefs({ model, baseUrl, ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}) })
              .then((s) => {
                setApiKeyDraft('')
                applySaved(s, 'Saved AI Coach settings.')
              })
          }}
          onClearKey={() => {
            setStatus(null)
            void window.eq.coachSetPrefs({ apiKey: null }).then((s) => {
              setApiKeyDraft('')
              applySaved(s, 'Cleared stored API key.')
            })
          }}
          onTest={() => {
            setBusy(true)
            setStatus(null)
            void window.eq
              .coachTest()
              .then((res) => setStatus(res.ok ? { kind: 'success', text: res.message } : { kind: 'error', text: res.error }))
              .finally(() => setBusy(false))
          }}
        />
      )}

      {status && (
        <Alert severity={status.kind} variant="outlined" sx={{ py: 0.25 }}>
          {status.text}
        </Alert>
      )}
    </Stack>
  )
}

export function coachSection(): PrefSection {
  return {
    id: 'coach',
    label: 'AI Coach',
    icon: <PsychologyIcon fontSize="small" />,
    items: [
      {
        id: 'ai-coach',
        label: 'AI Coach & Macro Playbook',
        keywords:
          'ai llm coach macro macros ollama openai anthropic claude gemini api key fight autopsy alert builder',
        content: <CoachSetting />
      }
    ]
  }
}
