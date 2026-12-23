// ============================================================================
// features/timers/timerAlarmAudio.ts — Web Audio tones + Voice alarm player.
// ============================================================================

import { currentVoicePrefs, speak } from '../../lib/speech'
import {
  formatTimerAlarmMessage,
  type AlarmTriggerKind,
  type TimerAlarmLeadSec,
  type TimerAlarmPrefs,
  type TimerAlarmTone
} from './timerAlarms'

interface ToneNote {
  freq: number
  startSec: number
  durSec: number
  type: OscillatorType
  peakGain: number
}

const TONE_PATTERNS: Record<Exclude<TimerAlarmTone, 'voice'>, readonly ToneNote[]> = {
  chime: [
    { freq: 880, startSec: 0, durSec: 0.24, type: 'sine', peakGain: 0.32 },
    { freq: 1318.5, startSec: 0.14, durSec: 0.42, type: 'triangle', peakGain: 0.34 }
  ],
  bell: [
    { freq: 1046.5, startSec: 0, durSec: 0.22, type: 'sine', peakGain: 0.34 },
    { freq: 1318.5, startSec: 0.2, durSec: 0.22, type: 'sine', peakGain: 0.34 },
    { freq: 1568, startSec: 0.4, durSec: 0.45, type: 'sine', peakGain: 0.38 }
  ],
  klaxon: [
    { freq: 880, startSec: 0, durSec: 0.15, type: 'sawtooth', peakGain: 0.22 },
    { freq: 660, startSec: 0.18, durSec: 0.15, type: 'sawtooth', peakGain: 0.22 },
    { freq: 880, startSec: 0.38, durSec: 0.15, type: 'sawtooth', peakGain: 0.24 },
    { freq: 660, startSec: 0.56, durSec: 0.2, type: 'sawtooth', peakGain: 0.24 }
  ]
}

let sharedCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  sharedCtx ??= new Ctor()
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => undefined)
  }
  return sharedCtx
}

function playSynthPattern(tone: Exclude<TimerAlarmTone, 'voice'>, volume: number): void {
  const ctx = getAudioContext()
  if (!ctx) return
  const master = Math.min(1, Math.max(0.05, volume))
  const now = ctx.currentTime + 0.01

  for (const note of TONE_PATTERNS[tone]) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = note.type
    osc.frequency.setValueAtTime(note.freq, now + note.startSec)

    const peak = Math.max(0.001, note.peakGain * master)
    gain.gain.setValueAtTime(0.0001, now + note.startSec)
    gain.gain.exponentialRampToValueAtTime(peak, now + note.startSec + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + note.startSec + note.durSec)

    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now + note.startSec)
    osc.stop(now + note.startSec + note.durSec + 0.03)
  }
}

function isE2E(): boolean {
  return typeof window !== 'undefined' && window.eq.isE2E
}

export function playTimerAlarm(params: {
  tone: TimerAlarmTone
  volume: number
  mobDisplay: string
  leadSec: TimerAlarmLeadSec
  kind?: AlarmTriggerKind
}): void {
  if (isE2E()) return
  try {
    if (params.tone === 'voice') {
      const msg = formatTimerAlarmMessage(params.mobDisplay, params.leadSec, params.kind ?? 'due')
      void speak(msg, currentVoicePrefs(), { gain: params.volume })
      return
    }
    playSynthPattern(params.tone, params.volume)
  } catch {
    // Never crash renderer on restricted/headless audio stacks.
  }
}

export function previewTimerAlarm(prefs: TimerAlarmPrefs): void {
  playTimerAlarm({
    tone: prefs.tone,
    volume: prefs.volume,
    mobDisplay: 'Sample Boss',
    leadSec: prefs.leadSec
  })
}
