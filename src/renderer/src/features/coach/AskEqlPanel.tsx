// features/coach/AskEqlPanel.tsx — generic multi-turn EQ Legends LLM chat
// grounded in your active character's gear, spells, loadouts, achievements, and log.

import { type JSX, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  TextField,
  Typography
} from '@mui/material'
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome'
import CheckIcon from '@mui/icons-material/Check'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import SettingsIcon from '@mui/icons-material/Settings'
import { buildCoachPrompt } from '@shared/coach/prompts'
import { extractRelevantQuestFacts } from '@shared/coach/questFacts'
import type {
  CoachChatTurn,
  CoachPrefs,
  CoachSnapshot,
  ExtractedMacro
} from '@shared/coach/types'
import { useCopyFeedback } from './AiResponseBox'

interface ChatEntry extends CoachChatTurn {
  id: string
  macros?: ExtractedMacro[]
}

const STARTER_PROMPTS = [
  'How do my 3 classes synergize best in Rulers of Kunark, and what stance/invocation should I run?',
  'Looking at my saved spell loadouts, which spells should I keep memorized for Kunark dungeons?',
  'Which achievements or Plane of Sky unlocks am I closest to finishing right now?',
  'Explain how +11 Exaltation gear upgrades and Amplification slots work in EQ Legends.'
]

function ChatBubble({
  entry,
  copiedId,
  onCopy
}: {
  entry: ChatEntry
  copiedId: string | null
  onCopy: (id: string, text: string) => void
}): JSX.Element {
  const isUser = entry.role === 'user'
  return (
    <Paper
      variant="outlined"
      sx={{
        p: 1.25,
        borderColor: isUser ? 'primary.main' : 'divider',
        bgcolor: isUser ? 'action.selected' : 'background.paper'
      }}
    >
      <Stack spacing={0.75}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
          <Typography variant="caption" sx={{ fontWeight: 700 }} color={isUser ? 'primary.main' : 'text.secondary'}>
            {isUser ? 'You' : 'EQ Legends Coach'}
          </Typography>
          {!isUser && (
            <Button
              size="small"
              variant="text"
              startIcon={copiedId === entry.id ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
              onClick={() => onCopy(entry.id, entry.text)}
            >
              {copiedId === entry.id ? 'Copied' : 'Copy'}
            </Button>
          )}
        </Stack>
        <Typography variant="body2" component="div" sx={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>
          {entry.text}
        </Typography>
        {entry.macros && entry.macros.length > 0 && (
          <Stack spacing={0.75}>
            {entry.macros.map((m, i) => {
              const key = `${entry.id}-m-${i}`
              return (
                <Paper key={key} variant="outlined" sx={{ p: 1, bgcolor: 'action.hover' }}>
                  <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" sx={{ mb: 0.5 }}>
                    <Typography variant="caption" sx={{ fontFamily: 'monospace', fontWeight: 700 }}>
                      {m.name}
                    </Typography>
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => onCopy(key, m.lines.join('\n'))}
                    >
                      {copiedId === key ? 'Copied!' : 'Copy macro'}
                    </Button>
                  </Stack>
                  <Box component="pre" sx={{ m: 0, fontFamily: 'monospace', fontSize: '0.78rem', overflowX: 'auto' }}>
                    {m.lines.join('\n')}
                  </Box>
                </Paper>
              )
            })}
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}

function ChatComposer({
  input,
  busy,
  aiEnabled,
  hasEntries,
  copiedPrompt,
  onInput,
  onSend,
  onCopyPrompt,
  onClear,
  onOpenAiPrefs
}: {
  input: string
  busy: boolean
  aiEnabled: boolean
  hasEntries: boolean
  copiedPrompt: boolean
  onInput: (v: string) => void
  onSend: () => void
  onCopyPrompt: () => void
  onClear: () => void
  onOpenAiPrefs: () => void
}): JSX.Element {
  return (
    <Stack spacing={1}>
      <TextField
        size="small"
        fullWidth
        multiline
        minRows={2}
        label="Ask about your character, spells, gear, quests, or Kunark mechanics"
        placeholder="e.g. What should my buddy and I duo tonight for the biggest upgrades?"
        value={input}
        onChange={(e) => onInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && aiEnabled) {
            e.preventDefault()
            onSend()
          }
        }}
      />
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Button
          size="small"
          variant="contained"
          disabled={busy || !aiEnabled || !input.trim()}
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <AutoAwesomeIcon fontSize="small" />}
          onClick={onSend}
          data-testid="coach-chat-send"
        >
          {busy ? 'Thinking...' : 'Ask EQL Coach'}
        </Button>
        <Button
          size="small"
          variant="outlined"
          startIcon={copiedPrompt ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
          onClick={onCopyPrompt}
        >
          {copiedPrompt ? 'Prompt copied!' : 'Copy full prompt for web AI'}
        </Button>
        {hasEntries && (
          <Button size="small" variant="text" startIcon={<DeleteOutlineIcon fontSize="small" />} onClick={onClear}>
            Clear chat
          </Button>
        )}
        {!aiEnabled && (
          <Button size="small" variant="text" startIcon={<SettingsIcon fontSize="small" />} onClick={onOpenAiPrefs}>
            Enable in-app AI
          </Button>
        )}
      </Stack>
    </Stack>
  )
}

export default function AskEqlPanel({
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  const [input, setInput] = useState('')
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { copiedId, copy } = useCopyFeedback()
  const aiEnabled = prefs.provider !== 'none'

  const sendMessage = (textOverride?: string): void => {
    const q = (textOverride ?? input).trim()
    if (!q || busy) return
    const history: CoachChatTurn[] = entries.map((e) => ({ role: e.role, text: e.text }))
    setEntries((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }])
    setInput('')
    setError(null)
    setBusy(true)
    void window.eq
      .coachAsk({ task: 'chat', question: q, history })
      .then((res) => {
        if (!res.ok) {
          setError(res.error)
          return
        }
        setEntries((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: 'assistant', text: res.text, macros: res.macros }
        ])
      })
      .finally(() => setBusy(false))
  }

  return (
    <Stack spacing={1.5} data-testid="coach-ask-eql">
      <Typography variant="body2" color="text.secondary">
        Ask anything about EverQuest Legends - your gear, spells, loadouts, achievements, Kunark
        zones, and held quest items are automatically attached as context.
      </Typography>

      {entries.length === 0 && (
        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
          {STARTER_PROMPTS.map((p) => (
            <Chip
              key={p}
              size="small"
              variant="outlined"
              label={p}
              onClick={() => (aiEnabled ? sendMessage(p) : setInput(p))}
            />
          ))}
        </Stack>
      )}

      {entries.length > 0 && (
        <Stack spacing={1}>
          {entries.map((entry) => (
            <ChatBubble key={entry.id} entry={entry} copiedId={copiedId} onCopy={copy} />
          ))}
        </Stack>
      )}

      {error && (
        <Alert severity="error" variant="outlined">
          {error}
        </Alert>
      )}

      <ChatComposer
        input={input}
        busy={busy}
        aiEnabled={aiEnabled}
        hasEntries={entries.length > 0}
        copiedPrompt={copiedId === 'chat-copy'}
        onInput={setInput}
        onSend={() => sendMessage()}
        onCopyPrompt={() => {
          const q = input.trim() || STARTER_PROMPTS[0]
          const relevantQuestFacts = extractRelevantQuestFacts(q, snapshot.questItemsHeld)
          copy('chat-copy', buildCoachPrompt(snapshot, { task: 'chat', question: q, relevantQuestFacts }).fullCopyText)
        }}
        onClear={() => {
          setEntries([])
          setError(null)
        }}
        onOpenAiPrefs={onOpenAiPrefs}
      />
    </Stack>
  )
}
