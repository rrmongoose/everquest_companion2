// features/coach/QuestLogPanel.tsx — Personalized EverQuest Legends Quest Log Generator.
//
// Shows live local achievement & held quest-item intel from /outputfile achievements
// and /outputfile inventory, then generates an interactive, persisted Quest Log
// checklist (via Gemini / configured AI or pasted JSON from web AI).

import { type JSX, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Collapse,
  FormControlLabel,
  MenuItem,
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
import { parseAndValidateQuestLogJson } from '@shared/coach/validate'
import type {
  CoachPrefs,
  CoachSnapshot,
  GeneratedQuestEntry
} from '@shared/coach/types'
import { useCopyFeedback } from './AiResponseBox'

interface SavedQuestLog {
  headline: string
  entries: GeneratedQuestEntry[]
  checked: Record<string, boolean>
}

const FOCUS_OPTIONS = [
  'Balanced progression (turn-ins ready now, Kunark keys/epics, and big gear jumps)',
  'Kunark Keys (Old Sebilis, Veeshan\'s Peak, Howling Stones) & Class Epics 1.0',
  'Plane of Sky Primary Class Unlocks closest to completion',
  'Solo 1-hour session route with quick wins',
  'Achievements & Slayer milestones in progress'
]

function storageKeyFor(snapshot: CoachSnapshot): string {
  const who = snapshot.characterName ? `${snapshot.characterName}_${snapshot.server ?? 'default'}` : 'default'
  return `eq.coach.questlog.${who.toLowerCase()}`
}

function loadSavedLog(key: string): SavedQuestLog | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedQuestLog>
    if (!Array.isArray(parsed.entries) || parsed.entries.length === 0) return null
    return {
      headline: typeof parsed.headline === 'string' ? parsed.headline : 'My Quest Log',
      entries: parsed.entries,
      checked: parsed.checked && typeof parsed.checked === 'object' ? parsed.checked : {}
    }
  } catch {
    return null
  }
}

function LocalQuestIntelCard({ snapshot }: { snapshot: CoachSnapshot }): JSX.Element {
  const ach = snapshot.achievements
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }}>
      <Stack spacing={0.75}>
        <Typography variant="subtitle2">Detected Progress &amp; Held Quest Items</Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Chip
            size="small"
            label={ach ? `Achievements: ${ach.completedCount} / ${ach.totalCount}` : 'Run /outputfile achievements'}
            variant="outlined"
          />
          {ach && ach.unlockedClasses.length > 0 && (
            <Chip
              size="small"
              color="success"
              variant="outlined"
              label={`Unlocked classes (${ach.unlockedClasses.length}): ${ach.unlockedClasses.slice(0, 4).join(', ')}${ach.unlockedClasses.length > 4 ? '...' : ''}`}
            />
          )}
          <Chip
            size="small"
            color="info"
            variant="outlined"
            label={`Held Epic / Key / Sky items: ${snapshot.questItemsHeld.length}`}
          />
        </Stack>
        {snapshot.questItemsHeld.length > 0 && (
          <Typography variant="caption" color="text.secondary">
            <b>In your bags/bank:</b>{' '}
            {snapshot.questItemsHeld
              .slice(0, 8)
              .map((q) => `${q.item} (${q.quest})`)
              .join(', ')}
            {snapshot.questItemsHeld.length > 8 ? '...' : ''}
          </Typography>
        )}
      </Stack>
    </Paper>
  )
}

function QuestChecklist({
  log,
  onToggle,
  onClear
}: {
  log: SavedQuestLog
  onToggle: (stepKey: string) => void
  onClear: () => void
}): JSX.Element {
  return (
    <Stack spacing={1} data-testid="coach-quest-checklist">
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          {log.headline}
        </Typography>
        <Button size="small" variant="text" startIcon={<DeleteOutlineIcon fontSize="small" />} onClick={onClear}>
          Clear log
        </Button>
      </Stack>

      {log.entries.map((q) => (
        <Paper key={q.id} variant="outlined" sx={{ p: 1.5 }}>
          <Stack spacing={0.5}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Chip size="small" label={q.category} color="primary" variant="outlined" />
              <Typography variant="subtitle2">{q.title}</Typography>
              <Chip size="small" label={q.zone} variant="filled" />
            </Stack>
            {q.why && (
              <Typography variant="caption" color="text.secondary">
                {q.why}
              </Typography>
            )}
            <Stack spacing={0}>
              {q.steps.map((step, i) => {
                const key = `${q.id}:${i}`
                const done = log.checked[key] ?? false
                return (
                  <FormControlLabel
                    key={key}
                    control={<Checkbox size="small" checked={done} onChange={() => onToggle(key)} />}
                    label={
                      <Typography
                        variant="body2"
                        sx={{ textDecoration: done ? 'line-through' : 'none', color: done ? 'text.disabled' : 'text.primary' }}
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
      ))}
    </Stack>
  )
}

function QuestLogActionBar({
  busy,
  aiEnabled,
  copiedPrompt,
  showPaste,
  onGenerate,
  onCopyPrompt,
  onTogglePaste,
  onOpenAiPrefs
}: {
  busy: boolean
  aiEnabled: boolean
  copiedPrompt: boolean
  showPaste: boolean
  onGenerate: () => void
  onCopyPrompt: () => void
  onTogglePaste: () => void
  onOpenAiPrefs: () => void
}): JSX.Element {
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
      <Button
        size="small"
        variant="contained"
        disabled={busy || !aiEnabled}
        startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <AutoAwesomeIcon fontSize="small" />}
        onClick={onGenerate}
        data-testid="coach-generate-questlog"
      >
        {busy ? 'Building Quest Log...' : 'Generate My Quest Log'}
      </Button>
      <Button
        size="small"
        variant="outlined"
        startIcon={copiedPrompt ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
        onClick={onCopyPrompt}
      >
        {copiedPrompt ? 'Prompt copied!' : 'Copy Quest Log prompt for web AI'}
      </Button>
      <Button size="small" variant="text" onClick={onTogglePaste}>
        {showPaste ? 'Hide JSON paste' : 'Paste web AI JSON'}
      </Button>
      {!aiEnabled && (
        <Button size="small" variant="text" startIcon={<SettingsIcon fontSize="small" />} onClick={onOpenAiPrefs}>
          Enable in-app AI
        </Button>
      )}
    </Stack>
  )
}

function PasteQuestJsonBox({
  open,
  value,
  onChange,
  onImport
}: {
  open: boolean
  value: string
  onChange: (v: string) => void
  onImport: () => void
}): JSX.Element {
  return (
    <Collapse in={open} unmountOnExit>
      <Paper variant="outlined" sx={{ p: 1.25 }}>
        <Stack spacing={1}>
          <TextField size="small" fullWidth multiline minRows={3} label="Paste JSON Quest Log from ChatGPT / Claude / Gemini" value={value} onChange={(e) => onChange(e.target.value)} />
          <Button size="small" variant="contained" sx={{ alignSelf: 'flex-start' }} onClick={onImport}>
            Load into Checklist
          </Button>
        </Stack>
      </Paper>
    </Collapse>
  )
}

export default function QuestLogPanel({
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  const storageKey = storageKeyFor(snapshot)
  const [focus, setFocus] = useState(FOCUS_OPTIONS[0])
  const [note, setNote] = useState('')
  const [savedLog, setSavedLog] = useState<SavedQuestLog | null>(() => loadSavedLog(storageKey))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showPaste, setShowPaste] = useState(false)
  const [pastedJson, setPastedJson] = useState('')
  const { copiedId, copy } = useCopyFeedback()

  useEffect(() => {
    setSavedLog(loadSavedLog(storageKey))
  }, [storageKey])

  const persistLog = (next: SavedQuestLog | null): void => {
    setSavedLog(next)
    if (next) localStorage.setItem(storageKey, JSON.stringify(next))
    else localStorage.removeItem(storageKey)
  }

  const handleGenerate = (): void => {
    setBusy(true)
    setError(null)
    void window.eq
      .coachAsk({ task: 'quests', questFocus: focus, ...(note.trim() ? { question: note.trim() } : {}) })
      .then((res) => {
        if (!res.ok) {
          setError(res.error)
          return
        }
        if (res.questLog?.ok) {
          persistLog({ headline: res.questLog.headline, entries: res.questLog.entries, checked: {} })
        } else {
          setError(res.questLog?.error ?? 'Could not parse a structured Quest Log from the AI reply.')
        }
      })
      .finally(() => setBusy(false))
  }

  const handleImportPaste = (): void => {
    const parsed = parseAndValidateQuestLogJson(pastedJson)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    setError(null)
    setPastedJson('')
    setShowPaste(false)
    persistLog({ headline: parsed.headline, entries: parsed.entries, checked: {} })
  }

  return (
    <Stack spacing={1.5} data-testid="coach-quest-log">
      <LocalQuestIntelCard snapshot={snapshot} />

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField select size="small" label="Quest Log Focus" value={focus} onChange={(e) => setFocus(e.target.value)} fullWidth>
          {FOCUS_OPTIONS.map((opt) => (
            <MenuItem key={opt} value={opt}>
              {opt}
            </MenuItem>
          ))}
        </TextField>
        <TextField size="small" label="Extra goal (optional)" placeholder="e.g. Duo with a Bard friend tonight" value={note} onChange={(e) => setNote(e.target.value)} fullWidth />
      </Stack>

      <QuestLogActionBar
        busy={busy}
        aiEnabled={prefs.provider !== 'none'}
        copiedPrompt={copiedId === 'ql-copy'}
        showPaste={showPaste}
        onGenerate={handleGenerate}
        onCopyPrompt={() =>
          copy('ql-copy', buildCoachPrompt(snapshot, { task: 'quests', questFocus: focus, question: note.trim() || undefined }).fullCopyText)
        }
        onTogglePaste={() => setShowPaste((v) => !v)}
        onOpenAiPrefs={onOpenAiPrefs}
      />

      <PasteQuestJsonBox open={showPaste} value={pastedJson} onChange={setPastedJson} onImport={handleImportPaste} />

      {error && (
        <Alert severity="error" variant="outlined">
          {error}
        </Alert>
      )}

      {savedLog && (
        <QuestChecklist
          log={savedLog}
          onToggle={(key) => persistLog({ ...savedLog, checked: { ...savedLog.checked, [key]: !savedLog.checked[key] } })}
          onClear={() => persistLog(null)}
        />
      )}
    </Stack>
  )
}
