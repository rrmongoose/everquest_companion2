// preload/coach.ts — renderer bridge for the AI Coach & Macro Playbook.

import { ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type {
  CoachAskRequest,
  CoachAskResult,
  CoachPrefs,
  CoachPrefsUpdate,
  CoachSnapshot,
  CoachTestResult
} from '../shared/coach/types'

export const coachApi = {
  coachAnalyze: (): Promise<CoachSnapshot> => ipcRenderer.invoke(IPC.coachAnalyze),
  coachGetPrefs: (): Promise<CoachPrefs> => ipcRenderer.invoke(IPC.coachGetPrefs),
  coachSetPrefs: (patch: CoachPrefsUpdate): Promise<CoachPrefs> =>
    ipcRenderer.invoke(IPC.coachSetPrefs, patch),
  coachAsk: (req: CoachAskRequest): Promise<CoachAskResult> =>
    ipcRenderer.invoke(IPC.coachAsk, req),
  coachTest: (): Promise<CoachTestResult> => ipcRenderer.invoke(IPC.coachTest)
}
