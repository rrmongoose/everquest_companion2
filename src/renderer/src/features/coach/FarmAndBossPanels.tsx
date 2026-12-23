// features/coach/FarmAndBossPanels.tsx — Pillars 3 (What to Farm Next) & 5 (Boss Prep Briefs).

import { type JSX, useMemo, useState } from 'react'
import { Chip, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'
import type { CoachPrefs, CoachSnapshot } from '@shared/coach/types'
import bossesJson from '../../data/eqlegends/bosses.json'
import AiResponseBox from './AiResponseBox'

interface BossRow {
  name: string
  category: string
  zone?: string
}

const BOSS_TARGETS: readonly BossRow[] = (bossesJson as { targets?: BossRow[] }).targets ?? []

const FARM_GOALS = [
  'I have 45 minutes solo - what are my 3 highest-impact Kunark gear or Epic steps right now?',
  'Which Kunark clicky items would cut the most clicks or add the most power for my class combo?',
  'Which worn gear slots are my weakest links right now, and which Kunark bosses/zones upgrade them?'
]

export function FarmAdvisorPanel({
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  const [question, setQuestion] = useState('')
  const { upgradedCount, avgTier } = snapshot.wornStats

  return (
    <Stack spacing={1.5}>
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack spacing={0.75}>
          <Typography variant="subtitle2">Your Current Gear &amp; Clicky Snapshot</Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Chip size="small" label={`Worn slots: ${snapshot.worn.length}`} />
            <Chip size="small" label={`Upgraded (+N): ${upgradedCount} (avg +${avgTier})`} />
            <Chip size="small" label={`Clickies on person: ${snapshot.clickies.length}`} color="info" variant="outlined" />
          </Stack>
          {snapshot.worn.length === 0 && (
            <Typography variant="caption" color="text.secondary">
              Run /outputfile inventory in game so the advisor can compare your worn slots against Kunark drops.
            </Typography>
          )}
        </Stack>
      </Paper>

      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
        {FARM_GOALS.map((g) => (
          <Chip
            key={g}
            size="small"
            variant="outlined"
            label={g.slice(0, 52) + (g.length > 52 ? '...' : '')}
            onClick={() => setQuestion(g)}
          />
        ))}
      </Stack>

      <TextField
        size="small"
        fullWidth
        label="What are you farming for? (optional)"
        placeholder="e.g. Best solo Old Sebilis or Chardok upgrades for my current loadout"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
      />

      <AiResponseBox
        snapshot={snapshot}
        prefs={prefs}
        request={{
          task: 'farm',
          ...(question.trim() ? { question: question.trim() } : {})
        }}
        askLabel="Ask AI What to Farm Next"
        onOpenAiPrefs={onOpenAiPrefs}
      />
    </Stack>
  )
}

export function BossPrepPanel({
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  const defaultBoss =
    BOSS_TARGETS.find((b) => b.name === 'Trakanon')?.name ?? BOSS_TARGETS[0]?.name ?? ''
  const [selectedName, setSelectedName] = useState(defaultBoss)
  const [question, setQuestion] = useState('')

  const boss = useMemo(
    () => BOSS_TARGETS.find((b) => b.name === selectedName) ?? BOSS_TARGETS[0],
    [selectedName]
  )

  return (
    <Stack spacing={1.5}>
      <TextField
        select
        size="small"
        label="Select Raid Target (Classic & Rulers of Kunark)"
        value={boss?.name ?? ''}
        onChange={(e) => setSelectedName(e.target.value)}
        fullWidth
      >
        {BOSS_TARGETS.map((b) => (
          <MenuItem key={b.name} value={b.name}>
            {b.name} - {b.zone ?? b.category} ({b.category})
          </MenuItem>
        ))}
      </TextField>

      {boss && (
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="subtitle2">{boss.name}</Typography>
            {boss.zone && <Chip size="small" label={boss.zone} variant="outlined" />}
            <Chip size="small" label={boss.category} color="secondary" variant="outlined" />
          </Stack>
        </Paper>
      )}

      <TextField
        size="small"
        fullWidth
        label="Extra prep question (optional)"
        placeholder="e.g. What resists, stances, and alerts should I bring for a 3-man kill?"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
      />

      <AiResponseBox
        snapshot={snapshot}
        prefs={prefs}
        request={{
          task: 'boss',
          ...(boss ? { bossName: boss.name, bossZone: boss.zone, bossCategory: boss.category } : {}),
          ...(question.trim() ? { question: question.trim() } : {})
        }}
        askLabel="Generate Boss Prep Brief"
        onOpenAiPrefs={onOpenAiPrefs}
      />
    </Stack>
  )
}
