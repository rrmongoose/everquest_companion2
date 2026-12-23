// useEpicsProgress.ts — live inventory, loot, class-combo, and manual checklist state for Epics & Keys.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { resolvedClasses, type ClassAbbr } from '@shared/classCombo'
import {
  computeEpicProgress,
  epicCheckKey,
  type EpicQuestProgress
} from '@shared/epics'
import { ownedCount, type OwnershipPayload } from '@shared/planner/ownership'
import type { LootEvent, LootSnap } from '@shared/types'
import { getEpicsData } from '../../data'
import { itemCountKey } from '../../lib/itemName'
import { useModule } from '../../lib/useModule'
import { computeHeldCounts } from '../posky/heldCounts'
import { useComboSnap } from '../profiles/ClassComboData'

const CHECKED_KEY = 'eq.epics.checked'
const EMPTY_LOOT: LootEvent[] = []
const epicsData = getEpicsData()

function loadChecked(): Set<string> {
  try {
    const raw = localStorage.getItem(CHECKED_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((v): v is string => typeof v === 'string'))
  } catch {
    return new Set()
  }
}

function saveChecked(next: ReadonlySet<string>): void {
  try {
    localStorage.setItem(CHECKED_KEY, JSON.stringify([...next]))
  } catch {
    // Ignore storage quota errors in restricted contexts.
  }
}

/** Merge loot-derived counts and `/outputfile inventory` counts, taking the higher count per item. */
function mergeHeldCounts(
  lootCounts: Readonly<Record<string, number>>,
  invCounts: Readonly<Record<string, number>>
): Record<string, number> {
  const out: Record<string, number> = { ...lootCounts }
  for (const [k, v] of Object.entries(invCounts)) {
    const key = itemCountKey(k)
    if (v > (out[key] ?? 0)) out[key] = v
  }
  return out
}

export interface EpicsProgressState {
  rows: EpicQuestProgress[]
  loadoutClasses: ClassAbbr[]
  toggleItem: (questId: string, itemName: string) => void
  scrapedAt: string
}

/** Flatten `gearOwnership().entries` into a `key -> total count` map. */
function countsFromOwnership(payload: OwnershipPayload | null): Record<string, number> {
  if (!payload) return {}
  const out: Record<string, number> = {}
  for (const [key, rows] of payload.entries) {
    out[key] = ownedCount(rows)
  }
  return out
}

export function useEpicsProgress(): EpicsProgressState {
  const loot = useModule<LootSnap>('loot')
  const combo = useComboSnap()
  const [invCounts, setInvCounts] = useState<Record<string, number>>({})
  const [checked, setChecked] = useState<Set<string>>(loadChecked)

  useEffect(() => {
    let active = true
    const load = (): void => {
      void window.eq.gearOwnership().then((payload) => {
        if (active) setInvCounts(countsFromOwnership(payload))
      })
    }
    load()
    const unsub = window.eq.onInventoryReload(() => {
      load()
    })
    return () => {
      active = false
      unsub()
    }
  }, [])

  const heldCounts = useMemo(() => {
    const lootCounts = computeHeldCounts(loot ?? EMPTY_LOOT)
    return mergeHeldCounts(lootCounts, invCounts)
  }, [loot, invCounts])

  const currentCombo = combo.current
  const loadoutClasses = useMemo(
    () => (currentCombo ? resolvedClasses(currentCombo) : []),
    [currentCombo]
  )

  const toggleItem = useCallback((questId: string, itemName: string) => {
    const key = epicCheckKey(questId, itemName)
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      saveChecked(next)
      return next
    })
  }, [])

  const rows = useMemo(
    () => epicsData.quests.map((q) => computeEpicProgress(q, heldCounts, checked)),
    [heldCounts, checked]
  )

  return { rows, loadoutClasses, toggleItem, scrapedAt: epicsData.scrapedAt }
}
