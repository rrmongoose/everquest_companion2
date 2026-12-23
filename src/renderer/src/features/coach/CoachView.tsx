// features/coach/CoachView.tsx — AI Coach & Macro Playbook hub (all 5 pillars).

import { type JSX, useCallback, useEffect, useState } from 'react'
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  Tab,
  Tabs,
  Typography
} from '@mui/material'
import RefreshIcon from '@mui/icons-material/Refresh'
import SettingsIcon from '@mui/icons-material/Settings'
import { coachProviderMeta, type CoachPrefs, type CoachSnapshot, type CoachTaskId } from '@shared/coach/types'
import AlertBuilderPanel from './AlertBuilderPanel'
import AskEqlPanel from './AskEqlPanel'
import FightAutopsyPanel from './FightAutopsyPanel'
import { BossPrepPanel, FarmAdvisorPanel } from './FarmAndBossPanels'
import MacroPlaybookPanel from './MacroPlaybookPanel'
import QuestLogPanel from './QuestLogPanel'

function CoachTabBody({
  tab,
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  tab: CoachTaskId
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  if (tab === 'chat') return <AskEqlPanel snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
  if (tab === 'quests') return <QuestLogPanel snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
  if (tab === 'fight') return <FightAutopsyPanel snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
  if (tab === 'farm') return <FarmAdvisorPanel snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
  if (tab === 'alert') return <AlertBuilderPanel snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
  if (tab === 'boss') return <BossPrepPanel snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
  return <MacroPlaybookPanel snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
}

export default function CoachView({ onOpenAiPrefs }: { onOpenAiPrefs: () => void }): JSX.Element {
  const [tab, setTab] = useState<CoachTaskId>('macros')
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null)
  const [prefs, setPrefs] = useState<CoachPrefs | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(() => {
    setLoading(true)
    void Promise.all([window.eq.coachAnalyze(), window.eq.coachGetPrefs()])
      .then(([snap, p]) => {
        setSnapshot(snap)
        setPrefs(p)
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  if (loading || !snapshot || !prefs) {
    return (
      <Stack alignItems="center" justifyContent="center" sx={{ height: '100%', py: 6 }} spacing={1}>
        <CircularProgress size={24} />
        <Typography variant="body2" color="text.secondary">
          Analyzing your log, inventory clickies, and saved spell loadouts...
        </Typography>
      </Stack>
    )
  }

  const providerMeta = coachProviderMeta(prefs.provider)
  const aiLabel = prefs.usingBuddyDefault
    ? `Built-in AI (${prefs.model})`
    : prefs.provider === 'none'
      ? 'Copy Prompt mode (Free)'
      : `AI: ${providerMeta.label}`

  return (
    <Stack spacing={1.5} sx={{ height: '100%' }} data-testid="coach-view">
      <Paper variant="outlined" sx={{ px: 1.5, py: 1 }}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              AI Coach &amp; Macro Playbook
            </Typography>
            {snapshot.characterName && (
              <Chip size="small" label={`${snapshot.characterName}@${snapshot.server ?? ''}`} variant="outlined" />
            )}
            <Chip size="small" label={`${snapshot.clickies.length} clickies`} variant="outlined" />
            <Chip size="small" label={`${snapshot.loadouts.length} spell loadouts`} variant="outlined" />
            <Chip size="small" label={aiLabel} color={prefs.provider === 'none' ? 'default' : 'success'} variant="outlined" />
          </Stack>
          <Stack direction="row" spacing={0.75}>
            <Button size="small" variant="text" startIcon={<RefreshIcon fontSize="small" />} onClick={reload}>
              Refresh
            </Button>
            <Button size="small" variant="outlined" startIcon={<SettingsIcon fontSize="small" />} onClick={onOpenAiPrefs}>
              AI Settings
            </Button>
          </Stack>
        </Stack>
      </Paper>

      <Tabs
        value={tab}
        onChange={(_e, v: CoachTaskId) => setTab(v)}
        variant="scrollable"
        scrollButtons="auto"
        data-testid="coach-tabs"
      >
        <Tab value="macros" label={`Macros (${snapshot.recommendations.length})`} />
        <Tab value="chat" label="Ask EQL" />
        <Tab value="quests" label="Quest Log" />
        <Tab value="fight" label={`Fight Autopsy (${snapshot.recentFights.length})`} />
        <Tab value="farm" label="What to Farm" />
        <Tab value="alert" label="Alert Builder" />
        <Tab value="boss" label="Boss Prep" />
      </Tabs>

      <Box sx={{ flexGrow: 1, overflow: 'auto', pr: 0.5 }}>
        <CoachTabBody tab={tab} snapshot={snapshot} prefs={prefs} onOpenAiPrefs={onOpenAiPrefs} />
      </Box>
    </Stack>
  )
}
