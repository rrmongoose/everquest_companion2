// features/coach/FightAutopsyPanel.tsx — Pillar 2: Post-Fight / Wipe Autopsy.

import { type JSX, useState } from 'react'
import { Alert, Chip, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'
import type { CoachPrefs, CoachSnapshot, FightDigest } from '@shared/coach/types'
import AiResponseBox from './AiResponseBox'

const QUICK_QUESTIONS = [
  'Why did this fight go poorly or take too long? Give me 4 concrete fixes.',
  'How can I squeeze higher DPS out of my rotation and melee specials on pulls like this?',
  'Which buffs or debuffs dropped during this pull and how should I alert or macro them?'
]

function FightSummaryCard({ fight }: { fight: FightDigest }): JSX.Element {
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }}>
      <Stack spacing={0.75}>
        <Typography variant="subtitle2">{fight.label}</Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Chip size="small" label={`Duration: ${fight.durationSec}s`} />
          <Chip size="small" label={`Damage: ${fight.totalDamage.toLocaleString()}`} />
          <Chip size="small" label={`DPS: ${fight.dps.toFixed(1)}`} color="primary" variant="outlined" />
          {fight.resists > 0 && (
            <Chip size="small" label={`Resists: ${fight.resists}`} color="warning" variant="outlined" />
          )}
          {fight.deaths > 0 && <Chip size="small" label={`Deaths: ${fight.deaths}`} color="error" />}
        </Stack>
        {fight.topCasts.length > 0 && (
          <Typography variant="caption" color="text.secondary">
            <b>Casts:</b> {fight.topCasts.map((c) => `${c.name} (${c.count}x)`).join(', ')}
          </Typography>
        )}
        {fight.meleeCounts.length > 0 && (
          <Typography variant="caption" color="text.secondary">
            <b>Melee specials:</b> {fight.meleeCounts.map((m) => `${m.verb} (${m.count}x)`).join(', ')}
          </Typography>
        )}
        {fight.buffDrops.length > 0 && (
          <Typography variant="caption" color="warning.main">
            <b>Buffs dropped mid-fight:</b> {fight.buffDrops.join(', ')}
          </Typography>
        )}
      </Stack>
    </Paper>
  )
}

export default function FightAutopsyPanel({
  snapshot,
  prefs,
  onOpenAiPrefs
}: {
  snapshot: CoachSnapshot
  prefs: CoachPrefs
  onOpenAiPrefs: () => void
}): JSX.Element {
  const [fightId, setFightId] = useState<string>(snapshot.recentFights[0]?.id ?? '')
  const [question, setQuestion] = useState('')
  const activeFight = snapshot.recentFights.find((f) => f.id === fightId) ?? snapshot.recentFights[0]

  return (
    <Stack spacing={1.5}>
      {snapshot.recentFights.length === 0 ? (
        <Alert severity="info" variant="outlined">
          No recent combat encounters were found in the log tail yet. Fight a mob with <b>/log on</b>{' '}
          and click Refresh to inspect a pull.
        </Alert>
      ) : (
        <>
          <TextField
            select
            size="small"
            label="Recent combat encounter"
            value={activeFight?.id ?? ''}
            onChange={(e) => setFightId(e.target.value)}
            fullWidth
          >
            {snapshot.recentFights.map((f) => (
              <MenuItem key={f.id} value={f.id}>
                {f.label} - {f.durationSec}s, {f.totalDamage.toLocaleString()} dmg ({f.dps.toFixed(1)} DPS)
                {f.deaths > 0 ? ` [${f.deaths} death]` : ''} ({f.startedAt})
              </MenuItem>
            ))}
          </TextField>
          {activeFight && <FightSummaryCard fight={activeFight} />}
        </>
      )}

      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
        {QUICK_QUESTIONS.map((q) => (
          <Chip
            key={q}
            size="small"
            variant="outlined"
            label={q.slice(0, 48) + (q.length > 48 ? '...' : '')}
            onClick={() => setQuestion(q)}
          />
        ))}
      </Stack>

      <TextField
        size="small"
        fullWidth
        label="What do you want to diagnose? (optional)"
        placeholder="e.g. Why did my pet die or why did I run out of mana?"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
      />

      <AiResponseBox
        snapshot={snapshot}
        prefs={prefs}
        request={{
          task: 'fight',
          ...(activeFight ? { fightId: activeFight.id } : {}),
          ...(question.trim() ? { question: question.trim() } : {})
        }}
        askLabel="Run AI Fight Autopsy"
        onOpenAiPrefs={onOpenAiPrefs}
      />
    </Stack>
  )
}
