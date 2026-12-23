// features/missions/MissionComposer.tsx — natural-English AI Mission builder + offline presets.

import { type JSX, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography
} from '@mui/material'
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome'
import CheckIcon from '@mui/icons-material/Check'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import FlagIcon from '@mui/icons-material/Flag'
import FlightTakeoffIcon from '@mui/icons-material/FlightTakeoff'
import PlaceIcon from '@mui/icons-material/Place'
import SettingsIcon from '@mui/icons-material/Settings'
import type { CoachPrefs } from '@shared/coach/types'
import type { Mission, MissionTravelContext } from '@shared/missions/types'
import { useCopyFeedback } from '../coach/AiResponseBox'

const PROMPT_EXAMPLES = [
  'I am going to Nurga to farm dungeon crawls and track motes',
  'I want to complete the Warrior and Monk epic weapons with turn-by-turn directions',
  'I am going to Old Sebilis - show me upgrades and clickies for my current loadout',
  'Combine the Berserker and Monk epics into one zone-by-zone route'
]

function PasteMissionBox({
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
          <TextField
            size="small"
            fullWidth
            multiline
            minRows={3}
            label="Paste Mission JSON from ChatGPT / Claude / Gemini"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <Button size="small" variant="contained" sx={{ alignSelf: 'flex-start' }} onClick={onImport}>
            Load Mission
          </Button>
        </Stack>
      </Paper>
    </Collapse>
  )
}

function PresetBar({
  zones,
  presetZone,
  showPaste,
  onZoneChange,
  onPreset,
  onTogglePaste
}: {
  zones: readonly string[]
  presetZone: string
  showPaste: boolean
  onZoneChange: (z: string) => void
  onPreset: (preset: 'crawl' | 'hunt' | 'epics') => void
  onTogglePaste: () => void
}): JSX.Element {
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
        Instant offline presets:
      </Typography>
      <TextField select size="small" value={presetZone} onChange={(e) => onZoneChange(e.target.value)} sx={{ minWidth: 170 }}>
        {zones.map((z) => (
          <MenuItem key={z} value={z}>
            {z}
          </MenuItem>
        ))}
      </TextField>
      <Button size="small" variant="outlined" onClick={() => onPreset('crawl')} data-testid="mission-preset-crawl">
        Start Crawl &amp; Mote Farm
      </Button>
      <Button size="small" variant="outlined" onClick={() => onPreset('hunt')} data-testid="mission-preset-hunt">
        Scan Zone Upgrades
      </Button>
      <Button size="small" variant="text" onClick={onTogglePaste}>
        {showPaste ? 'Hide JSON import' : 'Paste web AI JSON'}
      </Button>
    </Stack>
  )
}

function PromptRow({
  prompt,
  busy,
  onChange,
  onSubmit
}: {
  prompt: string
  busy: boolean
  onChange: (v: string) => void
  onSubmit: () => void
}): JSX.Element {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
      <TextField
        size="small"
        fullWidth
        label="What are you planning to do in EverQuest Legends?"
        placeholder="e.g. Going to Nurga for dungeon crawls, or complete Warrior + Monk epics"
        value={prompt}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit()
        }}
        data-testid="mission-prompt-input"
      />
      <Button
        size="small"
        variant="contained"
        disabled={busy || !prompt.trim()}
        startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <AutoAwesomeIcon fontSize="small" />}
        onClick={onSubmit}
        sx={{ flexShrink: 0 }}
        data-testid="mission-build-btn"
      >
        {busy ? 'Building...' : 'Build Mission'}
      </Button>
    </Stack>
  )
}

function formatPortBadge(ctx: MissionTravelContext): { label: string; hasPorts: boolean } {
  const parts = [ctx.hasDruidPorts ? 'Druid Ports' : '', ctx.hasWizardPorts ? 'Wizard Ports' : ''].filter(Boolean)
  if (parts.length > 0) return { label: parts.join(' + '), hasPorts: true }
  const swap = ctx.altLoadoutPortClasses.length > 0 ? ` (Alt swap: ${ctx.altLoadoutPortClasses.join('/')})` : ''
  return { label: `No self-ports on loadout${swap}`, hasPorts: false }
}

function TravelContextStrip({ ctx }: { ctx: MissionTravelContext | null }): JSX.Element | null {
  if (!ctx) return null
  const { label: portLabel, hasPorts } = formatPortBadge(ctx)
  const loadoutLabel =
    ctx.activeLoadoutClasses.length > 0
      ? `Loadout: ${ctx.activeLoadoutClasses.join(' / ')}`
      : null
  const zoneLabel = ctx.currentZone
    ? `Zone: ${ctx.currentZone}${ctx.inInstance ? ' (instance)' : ''}`
    : null
  if (!loadoutLabel && !zoneLabel && !hasPorts) return null

  return (
    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
      {loadoutLabel && <Chip size="small" label={loadoutLabel} color="primary" variant="outlined" />}
      {zoneLabel && <Chip size="small" icon={<PlaceIcon sx={{ fontSize: 14 }} />} label={zoneLabel} variant="outlined" />}
      <Chip
        size="small"
        icon={<FlightTakeoffIcon sx={{ fontSize: 14 }} />}
        label={portLabel}
        color={hasPorts ? 'info' : 'default'}
        variant="outlined"
      />
    </Stack>
  )
}

function ComposerHeader({ prefs, onOpenAiPrefs }: { prefs: CoachPrefs; onOpenAiPrefs: () => void }): JSX.Element {
  const aiLabel = prefs.usingBuddyDefault
    ? `Built-in AI (${prefs.model})`
    : prefs.provider !== 'none'
      ? `AI: ${prefs.provider}`
      : 'Enable AI'
  return (
    <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
      <Stack direction="row" spacing={1} alignItems="center">
        <FlagIcon fontSize="small" color="primary" />
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          Mission &amp; Quest Builder
        </Typography>
      </Stack>
      <Button size="small" variant="text" startIcon={<SettingsIcon fontSize="small" />} onClick={onOpenAiPrefs}>
        {aiLabel}
      </Button>
    </Stack>
  )
}

function ComposerErrorAlert({
  error,
  fallbackPrompt,
  copiedId,
  onCopy
}: {
  error: string | null
  fallbackPrompt: string | null
  copiedId: string | null
  onCopy: (id: string, text: string) => void
}): JSX.Element | null {
  if (!error) return null
  return (
    <Alert
      severity="warning"
      variant="outlined"
      action={
        fallbackPrompt ? (
          <Button
            size="small"
            color="inherit"
            startIcon={copiedId === 'fb' ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
            onClick={() => onCopy('fb', fallbackPrompt)}
          >
            {copiedId === 'fb' ? 'Copied!' : 'Copy AI Prompt'}
          </Button>
        ) : undefined
      }
    >
      {error}
    </Alert>
  )
}

export default function MissionComposer({
  prefs,
  onMissionCreated,
  onOpenAiPrefs
}: {
  prefs: CoachPrefs
  onMissionCreated: (m: Mission) => void
  onOpenAiPrefs: () => void
}): JSX.Element {
  const [prompt, setPrompt] = useState('')
  const [zones, setZones] = useState<string[]>(['Mines of Nurga', 'Old Sebilis', "Karnor's Castle", 'Chardok'])
  const [travelCtx, setTravelCtx] = useState<MissionTravelContext | null>(null)
  const [presetZone, setPresetZone] = useState('Mines of Nurga')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fallbackPrompt, setFallbackPrompt] = useState<string | null>(null)
  const [showPaste, setShowPaste] = useState(false)
  const [pastedJson, setPastedJson] = useState('')
  const { copiedId, copy } = useCopyFeedback()

  useEffect(() => {
    void window.eq.missionZones().then((list) => {
      if (list.length > 0) setZones(list)
    })
    void window.eq.missionTravelContext().then(setTravelCtx)
  }, [])

  const runAiBuild = (): void => {
    const q = prompt.trim()
    if (!q || busy) return
    setBusy(true)
    setError(null)
    setFallbackPrompt(null)
    void window.eq
      .missionBuild({ prompt: q })
      .then((res) => {
        if (res.copyPrompt) setFallbackPrompt(res.copyPrompt)
        if (!res.ok) setError(res.error)
        else {
          setPrompt('')
          onMissionCreated(res.mission)
        }
      })
      .finally(() => setBusy(false))
  }

  const runPreset = (preset: 'crawl' | 'hunt' | 'epics'): void => {
    setError(null)
    void window.eq.missionPreset({ preset, zone: presetZone, classes: ['WAR', 'MNK'] }).then((res) => {
      if (res.ok) onMissionCreated(res.mission)
      else setError(res.error)
    })
  }

  const runImport = (): void => {
    setError(null)
    void window.eq.missionImport({ rawJson: pastedJson, zoneHint: presetZone }).then((res) => {
      if (!res.ok) setError(res.error)
      else {
        setPastedJson('')
        setShowPaste(false)
        onMissionCreated(res.mission)
      }
    })
  }

  return (
    <Paper variant="outlined" sx={{ p: 1.5 }} data-testid="mission-composer">
      <Stack spacing={1.25}>
        <ComposerHeader prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
        <TravelContextStrip ctx={travelCtx} />
        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
          {PROMPT_EXAMPLES.map((ex) => (
            <Chip key={ex} size="small" variant="outlined" label={ex} onClick={() => setPrompt(ex)} />
          ))}
        </Stack>
        <PromptRow prompt={prompt} busy={busy} onChange={setPrompt} onSubmit={runAiBuild} />
        <PresetBar
          zones={zones}
          presetZone={presetZone}
          showPaste={showPaste}
          onZoneChange={setPresetZone}
          onPreset={runPreset}
          onTogglePaste={() => setShowPaste((v) => !v)}
        />
        <PasteMissionBox open={showPaste} value={pastedJson} onChange={setPastedJson} onImport={runImport} />
        <ComposerErrorAlert error={error} fallbackPrompt={fallbackPrompt} copiedId={copiedId} onCopy={copy} />
      </Stack>
    </Paper>
  )
}
