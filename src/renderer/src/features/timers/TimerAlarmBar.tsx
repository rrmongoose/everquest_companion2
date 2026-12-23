// ============================================================================
// features/timers/TimerAlarmBar.tsx — audible alarm toolbar for Timers tab.
// ============================================================================

import type { JSX } from 'react'
import {
  Box,
  Button,
  Chip,
  MenuItem,
  Select,
  Slider,
  Stack,
  Typography
} from '@mui/material'
import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive'
import NotificationsOffOutlinedIcon from '@mui/icons-material/NotificationsOffOutlined'
import VolumeUpIcon from '@mui/icons-material/VolumeUp'
import {
  TIMER_ALARM_LEADS,
  TIMER_ALARM_TONES,
  type TimerAlarmLeadSec,
  type TimerAlarmPrefs,
  type TimerAlarmTone
} from './timerAlarms'
import { previewTimerAlarm } from './timerAlarmAudio'

export interface TimerAlarmBarProps {
  prefs: TimerAlarmPrefs
  onPatch: (patch: Partial<TimerAlarmPrefs>) => void
}

export default function TimerAlarmBar({ prefs, onPatch }: TimerAlarmBarProps): JSX.Element {
  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      flexWrap="wrap"
      useFlexGap
      data-testid="timer-alarm-bar"
    >
      <Chip
        size="small"
        data-testid="timer-alarm-toggle"
        icon={
          prefs.enabled ? (
            <NotificationsActiveIcon fontSize="small" />
          ) : (
            <NotificationsOffOutlinedIcon fontSize="small" />
          )
        }
        label={prefs.enabled ? 'Alarm: ON' : 'Alarm: OFF'}
        color={prefs.enabled ? 'warning' : 'default'}
        variant={prefs.enabled ? 'filled' : 'outlined'}
        onClick={() => onPatch({ enabled: !prefs.enabled })}
      />

      {prefs.enabled && (
        <>
          <Select
            size="small"
            value={prefs.tone}
            data-testid="timer-alarm-tone"
            aria-label="Timer alarm sound"
            onChange={(e) => onPatch({ tone: e.target.value as TimerAlarmTone })}
            sx={{ height: 28, fontSize: 12, minWidth: 96 }}
          >
            {TIMER_ALARM_TONES.map((t) => (
              <MenuItem key={t.id} value={t.id} sx={{ fontSize: 12 }}>
                {t.label}
              </MenuItem>
            ))}
          </Select>

          <Select
            size="small"
            value={prefs.leadSec}
            data-testid="timer-alarm-lead"
            aria-label="Timer alarm lead time"
            onChange={(e) => onPatch({ leadSec: Number(e.target.value) as TimerAlarmLeadSec })}
            sx={{ height: 28, fontSize: 12, minWidth: 96 }}
          >
            {TIMER_ALARM_LEADS.map((l) => (
              <MenuItem key={l.sec} value={l.sec} sx={{ fontSize: 12 }}>
                {l.label}
              </MenuItem>
            ))}
          </Select>

          <Chip
            size="small"
            variant="outlined"
            data-testid="timer-alarm-scope"
            label={prefs.currentZoneOnly ? 'This zone only' : 'All zones'}
            onClick={() => onPatch({ currentZoneOnly: !prefs.currentZoneOnly })}
            sx={{ height: 26, fontSize: 11 }}
          />

          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 110 }}>
            <VolumeUpIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <Box sx={{ width: 68, display: 'flex', alignItems: 'center' }}>
              <Slider
                size="small"
                min={10}
                max={100}
                step={5}
                value={Math.round(prefs.volume * 100)}
                aria-label="Timer alarm volume"
                onChange={(_e, v) => {
                  if (typeof v === 'number') onPatch({ volume: v / 100 })
                }}
              />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums', minWidth: 28 }}>
              {Math.round(prefs.volume * 100)}%
            </Typography>
          </Stack>

          <Button
            size="small"
            variant="outlined"
            color="inherit"
            data-testid="timer-alarm-test"
            onClick={() => previewTimerAlarm(prefs)}
            sx={{ py: 0.2, px: 1, minWidth: 0, fontSize: 11, textTransform: 'none' }}
          >
            Test
          </Button>
        </>
      )}
    </Stack>
  )
}
