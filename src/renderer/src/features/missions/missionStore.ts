// features/missions/missionStore.ts — live persistent Mission store wired to `window.eq.onLine`.

import { useCallback, useEffect, useState } from 'react'
import {
  adjustMissionTracker,
  applyLogLineToAllMissions,
  endMissionById,
  removeMissionById,
  tickActiveMissions,
  toggleMissionPause,
  toggleMissionStep
} from '@shared/missions/matcher'
import type { Mission } from '@shared/missions/types'

const STORAGE_PREFIX = 'eq.missions.v1.'
const MAX_MISSIONS = 25

function loadMissions(storageKey: string): Mission[] {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as Mission[]) : []
  } catch {
    return []
  }
}

function saveMissions(storageKey: string, list: readonly Mission[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(list.slice(0, MAX_MISSIONS)))
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

function pickInitialSelection(list: readonly Mission[]): string | null {
  return list.find((m) => m.status !== 'completed')?.id ?? list[0]?.id ?? null
}

export interface MissionsStoreApi {
  missions: Mission[]
  selectedId: string | null
  selectMission: (id: string | null) => void
  addMission: (m: Mission) => void
  togglePause: (id: string) => void
  endMission: (id: string) => void
  toggleStep: (missionId: string, stepId: string) => void
  adjustTracker: (missionId: string, trackerId: string, delta: number) => void
  deleteMission: (id: string) => void
}

export function useMissionsStore(characterKey: string): MissionsStoreApi {
  const storageKey = `${STORAGE_PREFIX}${characterKey.toLowerCase()}`
  const [missions, setMissions] = useState<Mission[]>(() => loadMissions(storageKey))
  const [selectedId, setSelectedId] = useState<string | null>(() => pickInitialSelection(loadMissions(storageKey)))

  useEffect(() => {
    const list = loadMissions(storageKey)
    setMissions(list)
    setSelectedId(pickInitialSelection(list))
  }, [storageKey])

  const mutate = useCallback(
    (updater: (prev: Mission[]) => Mission[]) => {
      setMissions((prev) => {
        const next = updater(prev)
        if (next !== prev) saveMissions(storageKey, next)
        return next
      })
    },
    [storageKey]
  )

  useEffect(() => {
    return window.eq.onLine((line) => mutate((prev) => applyLogLineToAllMissions(prev, line.raw)))
  }, [mutate])

  useEffect(() => {
    const timer = setInterval(() => mutate((prev) => tickActiveMissions(prev, 1000)), 1000)
    return () => clearInterval(timer)
  }, [mutate])

  const addMission = useCallback(
    (m: Mission) => {
      mutate((prev) => [m, ...prev].slice(0, MAX_MISSIONS))
      setSelectedId(m.id)
    },
    [mutate]
  )
  const togglePause = useCallback((id: string) => mutate((prev) => toggleMissionPause(prev, id)), [mutate])
  const endMission = useCallback((id: string) => mutate((prev) => endMissionById(prev, id, Date.now())), [mutate])
  const toggleStep = useCallback(
    (missionId: string, stepId: string) => mutate((prev) => toggleMissionStep(prev, missionId, stepId)),
    [mutate]
  )
  const adjustTracker = useCallback(
    (missionId: string, trackerId: string, delta: number) =>
      mutate((prev) => adjustMissionTracker(prev, missionId, trackerId, delta)),
    [mutate]
  )
  const deleteMission = useCallback(
    (id: string) => {
      mutate((prev) => removeMissionById(prev, id))
      setSelectedId((cur) => (cur === id ? null : cur))
    },
    [mutate]
  )

  return {
    missions,
    selectedId,
    selectMission: setSelectedId,
    addMission,
    togglePause,
    endMission,
    toggleStep,
    adjustTracker,
    deleteMission
  }
}
