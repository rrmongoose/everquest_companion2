// ============================================================================
// main/ipc/coach.ts — IPC handlers for the AI Coach & Macro Playbook.
// ============================================================================

import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc'
import { buildCoachPrompt } from '../../shared/coach/prompts'
import { extractRelevantQuestFacts } from '../../shared/coach/questFacts'
import {
  extractMacrosFromText,
  parseAndValidateAlertJson,
  parseAndValidateQuestLogJson
} from '../../shared/coach/validate'
import type {
  CoachAskRequest,
  CoachAskResult,
  CoachPrefs,
  CoachPrefsUpdate,
  CoachSnapshot,
  CoachTestResult
} from '../../shared/coach/types'
import { DEFAULT_ALERT_PACK_ID } from '../data/defaultPacks'
import { getDefaultSoundPackId } from '../storeSoundPacks'
import { buildCoachSnapshotWithLoadout } from '../coach/loadout'
import { invokeCoachLlm } from '../coach/llm'
import { getCoachPrefs, updateCoachPrefs } from '../coach/store'

export function registerCoachIpc(): void {
  ipcMain.handle(IPC.coachAnalyze, (): Promise<CoachSnapshot> => buildCoachSnapshotWithLoadout())

  ipcMain.handle(IPC.coachGetPrefs, (): CoachPrefs => getCoachPrefs())

  ipcMain.handle(IPC.coachSetPrefs, (_e, patch: CoachPrefsUpdate): CoachPrefs => {
    if (!patch || typeof patch !== 'object') return getCoachPrefs()
    return updateCoachPrefs(patch)
  })

  ipcMain.handle(IPC.coachAsk, async (_e, req: CoachAskRequest): Promise<CoachAskResult> => {
    if (!req || typeof req !== 'object') {
      return { ok: false, error: 'Invalid coach request.' }
    }
    const snapshot = await buildCoachSnapshotWithLoadout()
    const querySeed = [req.questFocus, req.question].filter(Boolean).join(' ')
    const relevantQuestFacts =
      req.relevantQuestFacts ?? extractRelevantQuestFacts(querySeed, snapshot.questItemsHeld)
    const prompt = buildCoachPrompt(snapshot, {
      ...req,
      ...(relevantQuestFacts ? { relevantQuestFacts } : {})
    })
    const reply = await invokeCoachLlm(prompt.system, prompt.user, req.history ?? [])
    if (!reply.ok) return reply

    const macros = extractMacrosFromText(reply.text)
    const packId = getDefaultSoundPackId() ?? DEFAULT_ALERT_PACK_ID
    const alertDraft =
      req.task === 'alert' ? parseAndValidateAlertJson(reply.text, packId, 'alert') : undefined
    const questLog = req.task === 'quests' ? parseAndValidateQuestLogJson(reply.text) : undefined

    return {
      ok: true,
      provider: reply.provider,
      model: reply.model,
      text: reply.text,
      macros,
      ...(alertDraft ? { alertDraft } : {}),
      ...(questLog ? { questLog } : {})
    }
  })

  ipcMain.handle(IPC.coachTest, async (): Promise<CoachTestResult> => {
    const reply = await invokeCoachLlm(
      'Reply with one short sentence confirming you are ready to coach EverQuest Legends.',
      'Ping'
    )
    if (!reply.ok) return { ok: false, error: reply.error }
    return {
      ok: true,
      message: `Connected to ${reply.provider} (${reply.model}): ${reply.text.slice(0, 120)}`
    }
  })
}
