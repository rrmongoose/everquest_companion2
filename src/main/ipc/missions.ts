// main/ipc/missions.ts — IPC handlers for the live Mission / Quest Builder.

import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc'
import type {
  MissionBuildRequest,
  MissionBuildResult,
  MissionImportRequest,
  MissionPresetRequest,
  MissionTravelContext
} from '../../shared/missions/types'
import {
  buildAiMission,
  buildPresetMission,
  getMissionTravelContext,
  importMissionFromJson
} from '../missions/builder'
import { POPULAR_MISSION_ZONES } from '../missions/zoneHunt'

export function registerMissionsIpc(): void {
  ipcMain.handle(IPC.missionBuild, (_e, req: MissionBuildRequest): Promise<MissionBuildResult> => {
    if (!req || typeof req.prompt !== 'string') {
      return Promise.resolve({ ok: false, error: 'Invalid mission request.' })
    }
    return buildAiMission(req)
  })

  ipcMain.handle(IPC.missionPreset, (_e, req: MissionPresetRequest): Promise<MissionBuildResult> => {
    if (!req || typeof req !== 'object') {
      return Promise.resolve({ ok: false, error: 'Invalid preset request.' })
    }
    return buildPresetMission(req)
  })

  ipcMain.handle(IPC.missionImport, (_e, req: MissionImportRequest): Promise<MissionBuildResult> => {
    if (!req || typeof req.rawJson !== 'string') {
      return Promise.resolve({ ok: false, error: 'Invalid mission JSON.' })
    }
    return importMissionFromJson(req)
  })

  ipcMain.handle(IPC.missionZones, (): readonly string[] => POPULAR_MISSION_ZONES)
  ipcMain.handle(IPC.missionTravelContext, (): Promise<MissionTravelContext> => getMissionTravelContext())
}
