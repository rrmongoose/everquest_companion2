// EpicsView.tsx — Kunark Epic 1.0 & Dungeon Key Quest tracker tab.

import { type JSX, useMemo, useState } from 'react'
import {
  Box,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography
} from '@mui/material'
import { filterEpics, tallyEpics, type EpicFilterKind } from '@shared/epics'
import type { MobTarget } from '../mobs/mobTarget'
import EpicCard from './EpicCard'
import { useEpicsProgress } from './useEpicsProgress'

interface EpicsViewProps {
  onOpenLoot: (item?: string) => void
  onOpenMob: (t: MobTarget) => void
}

export default function EpicsView({ onOpenLoot, onOpenMob }: EpicsViewProps): JSX.Element {
  const { rows, loadoutClasses, toggleItem } = useEpicsProgress()
  const [kind, setKind] = useState<EpicFilterKind>('all')
  const [query, setQuery] = useState('')
  const [loadoutOnly, setLoadoutOnly] = useState(false)

  const loadoutSet = useMemo(() => new Set(loadoutClasses), [loadoutClasses])
  const filtered = useMemo(
    () => filterEpics(rows, { kind, query, loadoutOnly, loadoutClasses }),
    [rows, kind, query, loadoutOnly, loadoutClasses]
  )

  const { epicsOwned, totalEpics, keysOwned, totalKeys } = useMemo(() => tallyEpics(rows), [rows])

  return (
    <Stack spacing={1.5} sx={{ height: '100%' }} data-testid="epics-view">
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={kind}
          onChange={(_e, v: EpicFilterKind | null) => {
            if (v) setKind(v)
          }}
          data-testid="epics-kind-filter"
        >
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="epic">Epics 1.0</ToggleButton>
          <ToggleButton value="key">Kunark Keys</ToggleButton>
        </ToggleButtonGroup>

        <TextField
          size="small"
          label="Search class, item, zone"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          sx={{ minWidth: 220 }}
        />

        {loadoutClasses.length > 0 && (
          <FormControlLabel
            control={
              <Switch
                checked={loadoutOnly}
                onChange={(e) => setLoadoutOnly(e.target.checked)}
                data-testid="epics-loadout-only"
              />
            }
            label={`My classes (${loadoutClasses.join(' / ')})`}
          />
        )}

        <Box sx={{ flexGrow: 1 }} />
        <Typography variant="body2" color="text.secondary" data-testid="epics-tally">
          {epicsOwned} / {totalEpics} epics · {keysOwned} / {totalKeys} keys owned
        </Typography>
      </Stack>

      <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
        {filtered.length === 0 ? (
          <Typography color="text.secondary" sx={{ mt: 2 }}>
            No matching Epic 1.0 or Kunark Key quests.
          </Typography>
        ) : (
          filtered.map((row) => (
            <EpicCard
              key={row.quest.id}
              row={row}
              isLoadout={Boolean(row.quest.cls && loadoutSet.has(row.quest.cls))}
              onToggleItem={toggleItem}
              onOpenLoot={onOpenLoot}
              onOpenMob={onOpenMob}
            />
          ))
        )}
      </Box>
    </Stack>
  )
}
