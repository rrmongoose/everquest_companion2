// features/missions/MissionTravelCard.tsx — turn-by-turn route from current zone using Wizard/Druid ports.

import type { JSX } from 'react'
import { Chip, Paper, Stack, Typography } from '@mui/material'
import DirectionsIcon from '@mui/icons-material/Directions'
import FlightTakeoffIcon from '@mui/icons-material/FlightTakeoff'
import type { MissionTravelPlan } from '@shared/missions/types'

export default function MissionTravelCard({ plan }: { plan?: MissionTravelPlan }): JSX.Element | null {
  if (!plan || plan.legs.length === 0) return null

  return (
    <Paper variant="outlined" sx={{ p: 1.5, borderColor: 'info.dark' }} data-testid="mission-travel-card">
      <Stack spacing={0.85}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <DirectionsIcon fontSize="small" color="info" />
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            Route from {plan.fromZone} to {plan.toZone}
          </Typography>
          {plan.portsUsed.map((port) => (
            <Chip
              key={port}
              size="small"
              icon={<FlightTakeoffIcon sx={{ fontSize: 14 }} />}
              label={port}
              color="info"
              variant="outlined"
            />
          ))}
        </Stack>

        <Stack spacing={0.4} sx={{ pl: 0.5 }}>
          {plan.legs.map((leg, i) => (
            <Typography key={`${i}-${leg.slice(0, 20)}`} variant="body2">
              <b>{i + 1}.</b> {leg}
            </Typography>
          ))}
        </Stack>

        {plan.notes && (
          <Typography variant="caption" color="text.secondary">
            {plan.notes}
          </Typography>
        )}
      </Stack>
    </Paper>
  )
}
