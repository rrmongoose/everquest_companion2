// features/missions/MissionsView.tsx — top-level live Mission & Quest Builder tab.

import { type JSX, useEffect, useState } from 'react'
import { Box, Button, Chip, Collapse, Paper, Stack, Typography } from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import HistoryIcon from '@mui/icons-material/History'
import type { CoachPrefs } from '@shared/coach/types'
import { formatMissionElapsed, partitionMissions } from '@shared/missions/matcher'
import type { Mission } from '@shared/missions/types'
import type { MobTarget } from '../mobs/mobTarget'
import LiveTrackerStrip from './LiveTrackerStrip'
import MissionComposer from './MissionComposer'
import MissionMobDeck from './MissionMobDeck'
import MissionPunchList from './MissionPunchList'
import MissionTravelCard from './MissionTravelCard'
import { useMissionsStore } from './missionStore'

const DEFAULT_PREFS: CoachPrefs = { provider: 'none', model: '', baseUrl: '', hasApiKey: false }

function MissionHistoryDrawer({
  completed,
  onSelect,
  onDelete
}: {
  completed: readonly Mission[]
  onSelect: (id: string) => void
  onDelete: (id: string) => void
}): JSX.Element | null {
  const [open, setOpen] = useState(false)
  if (completed.length === 0) return null

  return (
    <Paper variant="outlined" sx={{ p: 1.25 }}>
      <Stack spacing={1}>
        <Button
          size="small"
          variant="text"
          startIcon={<HistoryIcon fontSize="small" />}
          sx={{ alignSelf: 'flex-start' }}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Hide' : 'Show'} Completed Mission History ({completed.length})
        </Button>
        <Collapse in={open} unmountOnExit>
          <Stack spacing={0.75}>
            {completed.map((m) => (
              <Stack
                key={m.id}
                direction="row"
                spacing={1}
                alignItems="center"
                justifyContent="space-between"
                flexWrap="wrap"
                useFlexGap
                sx={{ px: 1, py: 0.5, borderRadius: 1, bgcolor: 'action.hover' }}
              >
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {m.title}
                  </Typography>
                  <Chip size="small" label={formatMissionElapsed(m.elapsedMs)} />
                  {m.trackers.map((t) => (
                    <Chip key={t.id} size="small" label={`${t.label}: ${t.count}`} variant="outlined" />
                  ))}
                </Stack>
                <Stack direction="row" spacing={0.5}>
                  <Button size="small" variant="text" onClick={() => onSelect(m.id)}>
                    Inspect
                  </Button>
                  <Button size="small" variant="text" color="error" onClick={() => onDelete(m.id)}>
                    Delete
                  </Button>
                </Stack>
              </Stack>
            ))}
          </Stack>
        </Collapse>
      </Stack>
    </Paper>
  )
}

export default function MissionsView({
  characterKey,
  onOpenMob,
  onOpenLoot,
  onOpenAiPrefs
}: {
  characterKey: string
  onOpenMob: (target: MobTarget) => void
  onOpenLoot: (item?: string) => void
  onOpenAiPrefs: () => void
}): JSX.Element {
  const store = useMissionsStore(characterKey)
  const [prefs, setPrefs] = useState<CoachPrefs>(DEFAULT_PREFS)

  useEffect(() => {
    void window.eq.coachGetPrefs().then(setPrefs)
  }, [])

  const { active: activeMissions, completed: completedMissions } = partitionMissions(store.missions)
  const selected =
    store.missions.find((m) => m.id === store.selectedId) ?? activeMissions[0] ?? completedMissions[0] ?? null

  return (
    <Stack spacing={1.5} sx={{ height: '100%' }} data-testid="missions-view">
      <MissionComposer
        prefs={prefs}
        onMissionCreated={store.addMission}
        onOpenAiPrefs={onOpenAiPrefs}
      />

      {activeMissions.length > 0 && (
        <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
            Active Missions:
          </Typography>
          {activeMissions.map((m) => (
            <Chip
              key={m.id}
              size="small"
              label={m.title}
              color={selected?.id === m.id ? 'primary' : 'default'}
              variant={selected?.id === m.id ? 'filled' : 'outlined'}
              onClick={() => store.selectMission(m.id)}
              onDelete={() => store.deleteMission(m.id)}
              deleteIcon={<DeleteOutlineIcon fontSize="small" />}
            />
          ))}
        </Stack>
      )}

      <Box sx={{ flexGrow: 1, overflow: 'auto', pr: 0.5 }}>
        <Stack spacing={1.5}>
          {selected ? (
            <>
              <LiveTrackerStrip
                mission={selected}
                onTogglePause={() => store.togglePause(selected.id)}
                onEndMission={() => store.endMission(selected.id)}
                onAdjustTracker={(tId, d) => store.adjustTracker(selected.id, tId, d)}
              />
              <MissionTravelCard plan={selected.travelPlan} />
              <MissionPunchList
                steps={selected.steps}
                onToggleStep={(stepId) => store.toggleStep(selected.id, stepId)}
              />
              <MissionMobDeck
                cards={selected.mobCards}
                onOpenMob={onOpenMob}
                onOpenLoot={onOpenLoot}
              />
            </>
          ) : (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="body2" color="text.secondary">
                Start a live Mission above - try clicking <b>Start Crawl &amp; Mote Farm</b> for{' '}
                <b>Mines of Nurga</b>, <b>Scan Zone Upgrades</b> for <b>Old Sebilis</b>, or typing a
                combined epic goal like <i>&quot;Warrior and Monk epic weapons&quot;</i>.
              </Typography>
            </Paper>
          )}

          <MissionHistoryDrawer
            completed={completedMissions}
            onSelect={store.selectMission}
            onDelete={store.deleteMission}
          />
        </Stack>
      </Box>
    </Stack>
  )
}
