// ============================================================================
// features/timers/RespawnAlarmWatcher.tsx — always-mounted timer alarm monitor.
// ============================================================================
//
// Mounted inside AppCelebrations so audible respawn alarms fire regardless of
// which tab is open (or when minimized while playing EverQuest), without
// triggering whole-app re-renders.

import { type JSX, useEffect, useRef, useState } from 'react'
import { Alert, Snackbar } from '@mui/material'
import {
  detectDueAlarms,
  loadTimerAlarmPrefs,
  subscribeTimerAlarmPrefs,
  type AlarmTrigger,
  type TimerAlarmPrefs
} from './timerAlarms'
import { playTimerAlarm } from './timerAlarmAudio'
import { useRespawnSnap } from './useRespawn'

export default function RespawnAlarmWatcher(): JSX.Element {
  const snap = useRespawnSnap()
  const [prefs, setPrefs] = useState<TimerAlarmPrefs>(() => loadTimerAlarmPrefs())
  const [banner, setBanner] = useState<AlarmTrigger | null>(null)

  const snapRef = useRef(snap)
  snapRef.current = snap
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const firedRef = useRef<Set<string>>(new Set())

  useEffect(() => subscribeTimerAlarmPrefs(setPrefs), [])

  const runCheck = useRef<() => void>(() => undefined)
  runCheck.current = () => {
    const curSnap = snapRef.current
    const curPrefs = prefsRef.current
    if (!curPrefs.enabled) return
    const triggers = detectDueAlarms({
      rows: curSnap.rows,
      currentZone: curSnap.zone,
      nowMs: Date.now(),
      prefs: curPrefs,
      alreadyFired: firedRef.current
    })
    if (triggers.length === 0) return

    for (const t of triggers) {
      firedRef.current.add(t.cycleKey)
      playTimerAlarm({
        tone: curPrefs.tone,
        volume: curPrefs.volume,
        mobDisplay: t.row.display,
        leadSec: t.leadSec,
        kind: t.kind
      })
    }
    setBanner(triggers[triggers.length - 1])

    if (firedRef.current.size > 400) {
      firedRef.current = new Set(triggers.map((t) => t.cycleKey))
    }
  }

  useEffect(() => {
    if (prefs.enabled) runCheck.current()
  }, [snap, prefs.enabled])

  useEffect(() => {
    if (!prefs.enabled) return
    const id = setInterval(() => {
      runCheck.current()
    }, 1000)
    return () => {
      clearInterval(id)
    }
  }, [prefs.enabled])

  return (
    <Snackbar
      open={banner !== null}
      autoHideDuration={6000}
      onClose={() => setBanner(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
    >
      {banner ? (
        <Alert
          severity="warning"
          variant="filled"
          onClose={() => setBanner(null)}
          data-testid="respawn-alarm-banner"
        >
          {banner.message}
        </Alert>
      ) : undefined}
    </Snackbar>
  )
}
