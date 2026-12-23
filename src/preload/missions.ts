// preload/missions.ts — renderer bridge for the Mission / Quest Builder.

import { ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type {
  MissionBuildRequest,
  MissionBuildResult,
  MissionImportRequest,
  MissionPresetRequest,
  MissionTravelContext
} from '../shared/missions/types'

export const missionsApi = {
  missionBuild: (req: MissionBuildRequest): Promise<MissionBuildResult> =>
    ipcRenderer.invoke(IPC.missionBuild, req),
  missionPreset: (req: MissionPresetRequest): Promise<MissionBuildResult> =>
    ipcRenderer.invoke(IPC.missionPreset, req),
  missionImport: (req: MissionImportRequest): Promise<MissionBuildResult> =>
    ipcRenderer.invoke(IPC.missionImport, req),
  missionZones: (): Promise<string[]> => ipcRenderer.invoke(IPC.missionZones),
  missionTravelContext: (): Promise<MissionTravelContext> =>
    ipcRenderer.invoke(IPC.missionTravelContext),
  mapsLatestLoc: (): Promise<{
    ns: number
    ew: number
    z: number
    rawZone: string | null
    inDungeonCrawl: boolean
  } | null> => ipcRenderer.invoke(IPC.mapsLatestLoc)
}
