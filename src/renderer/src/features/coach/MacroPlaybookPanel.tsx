// features/coach/MacroPlaybookPanel.tsx — Pillar 1: Local Macro Playbook + AI Macro Coach.

import { type JSX, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  Collapse,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography
} from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import HelpOutlineIcon from '@mui/icons-material/HelpOutline'
import TerminalIcon from '@mui/icons-material/Terminal'
import type { CoachPrefs, CoachRecommendation, CoachSnapshot } from '@shared/coach/types'
import { formatSocialIniBlock } from '@shared/outputs/syncMacro'
import { useOpenSyncMacro } from '../../lib/syncMacroContext'
import AiResponseBox, { useCopyFeedback } from './AiResponseBox'

const CATEGORY_COLOR: Record<CoachRecommendation['category'], 'error' | 'primary' | 'secondary' | 'info' | 'success' | 'warning'> = {
  fix: 'error',
  multibind: 'primary',
  buffs: 'success',
  combat: 'warning',
  clicky: 'info',
  pet: 'secondary',
  cleanup: 'info'
}

function RecommendationCard({
  rec,
  idx,
  copiedId,
  onCopy
}: {
  rec: CoachRecommendation
  idx: number
  copiedId: string | null
  onCopy: (id: string, text: string) => void
}): JSX.Element {
  const copyKey = `rec-${rec.id}`
  const iniKey = `rec-ini-${rec.id}`
  const isSocial = rec.kind === 'social' && rec.lines.length > 0
  const iniText = isSocial
    ? formatSocialIniBlock(
        {
          name: rec.macroName ?? 'EQL Macro',
          lines: rec.lines.map((command) => ({ command, purpose: '' }))
        },
        10,
        Math.max(1, 11 - idx)
      )
    : ''

  return (
    <Paper variant="outlined" sx={{ p: 1.5 }} data-testid={`coach-rec-${rec.id}`}>
      <Stack spacing={0.75}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Chip size="small" label={rec.category.toUpperCase()} color={CATEGORY_COLOR[rec.category]} variant="outlined" />
            <Typography variant="subtitle2">{rec.title}</Typography>
            {rec.impact && <Chip size="small" label={rec.impact} variant="filled" />}
          </Stack>
          {isSocial && (
            <Stack direction="row" spacing={0.75}>
              <Button
                size="small"
                variant="contained"
                startIcon={copiedId === copyKey ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                onClick={() => onCopy(copyKey, rec.lines.join('\n'))}
              >
                {copiedId === copyKey ? 'Copied!' : 'Copy lines'}
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={copiedId === iniKey ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                onClick={() => onCopy(iniKey, iniText)}
              >
                {copiedId === iniKey ? 'Copied INI!' : 'Copy INI'}
              </Button>
            </Stack>
          )}
        </Stack>

        <Typography variant="body2" color="text.secondary">
          {rec.why}
        </Typography>

        {rec.lines.length > 0 && (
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
            {rec.lines.join('\n')}
          </Box>
        )}

        {rec.notes && (
          <Typography variant="caption" color="text.secondary">
            {rec.notes}
          </Typography>
        )}
      </Stack>
    </Paper>
  )
}

function MacroGuideBanner({ show }: { show: boolean }): JSX.Element {
  return (
    <Collapse in={show} unmountOnExit>
      <Alert severity="info" variant="outlined">
        <Typography variant="subtitle2" gutterBottom>
          Two ways to cut clicks in EverQuest Legends:
        </Typography>
        <Typography variant="body2" component="p" sx={{ mt: 0, mb: 0.75 }}>
          <b>1. Multi-Binding (best for combat spam):</b> Open <b>Options -&gt; Keys -&gt; Hotbar</b> and bind
          3-5 hotbar slots (Kick, Bash, Frenzy, Taunt, instant clickies) to the <b>exact same key</b>.
          Every press automatically fires whichever skill is off cooldown first with zero /pause lockups.
        </Typography>
        <Typography variant="body2">
          <b>2. 5-Line Social Macros (best for chains &amp; openers):</b> Open <b>Actions -&gt; Socials</b> and
          right-click an empty slot. <code>/pause N, &lt;command&gt;</code> executes the command <b>first</b>,
          then waits <code>N/10</code> seconds before the next line (so <code>/pause 50</code> = 5 seconds).
        </Typography>
      </Alert>
    </Collapse>
  )
}

function AiMacroAskCard({
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  const [loadoutId, setLoadoutId] = useState<number>(0)
  const [question, setQuestion] = useState('')
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }}>
      <Stack spacing={1.25}>
        <Typography variant="subtitle2">Ask AI to Customize Your Macros &amp; Hotbars</Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          {snapshot.loadouts.length > 0 && (
            <TextField
              select
              size="small"
              label="Focus Spell Loadout"
              value={loadoutId}
              onChange={(e) => setLoadoutId(Number(e.target.value))}
              sx={{ minWidth: 200 }}
            >
              <MenuItem value={0}>Latest loadouts</MenuItem>
              {snapshot.loadouts.map((lo) => (
                <MenuItem key={lo.id} value={lo.id}>
                  {lo.name} ({lo.gems.length} gems)
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            size="small"
            fullWidth
            label="Goal or question (optional)"
            placeholder="e.g. Condense my Sebilis pull & burn into 3 easy buttons"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </Stack>
        <AiResponseBox
          snapshot={snapshot}
          prefs={prefs}
          request={{
            task: 'macros',
            ...(loadoutId > 0 ? { loadoutId } : {}),
            ...(question.trim() ? { question: question.trim() } : {})
          }}
          askLabel="Ask AI Macro Coach"
          onOpenAiPrefs={onOpenAiPrefs}
        />
      </Stack>
    </Paper>
  )
}

export default function MacroPlaybookPanel({
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  const [showGuide, setShowGuide] = useState(false)
  const openSyncMacro = useOpenSyncMacro()
  const { copiedId, copy } = useCopyFeedback()

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
        <Button
          size="small"
          variant="text"
          startIcon={<HelpOutlineIcon fontSize="small" />}
          onClick={() => setShowGuide((v) => !v)}
        >
          {showGuide ? 'Hide 60-second EQ Macro & Multi-Bind Guide' : 'New to EQ macros? 60-second guide (Socials vs Multi-Bind)'}
        </Button>
        {openSyncMacro && (
          <Button size="small" variant="outlined" startIcon={<TerminalIcon fontSize="small" />} onClick={openSyncMacro}>
            Open EQL Sync Macro
          </Button>
        )}
      </Stack>

      <MacroGuideBanner show={showGuide} />

      {snapshot.recommendations.length === 0 ? (
        <Alert severity="info" variant="outlined">
          Run <b>/outputfile inventory</b> in game and play a few fights with <b>/log on</b> so the
          Playbook can detect your clickies, spell loadouts, and repeated clicks automatically.
        </Alert>
      ) : (
        <Stack spacing={1}>
          {snapshot.recommendations.map((rec, i) => (
            <RecommendationCard key={rec.id} rec={rec} idx={i} copiedId={copiedId} onCopy={copy} />
          ))}
        </Stack>
      )}

      <AiMacroAskCard snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
    </Stack>
  )
}
