// ============================================================================
// features/maps/useZoneFog.ts — shared per-zone 3D Fog of War state hook.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import type { EqLoc } from './mapGeometry'
import {
  addExploredLoc,
  clearZoneFog,
  loadZoneFog,
  saveZoneFog,
  subscribeZoneFog,
  type ExploredNode
} from './mapCrawl'

export interface ZoneFogHandle {
  nodes: readonly ExploredNode[]
  resetFog: () => void
}

function sameLoc(a: EqLoc | null, b: EqLoc | null): boolean {
  return a !== null && b !== null && a.ns === b.ns && a.ew === b.ew && a.z === b.z
}

/** Tracks explored 3D nodes for `zoneKey`, persisted & synced across main/overlay windows. */
export function useZoneFog(
  zoneKey: string | null,
  locMarker: EqLoc | null,
  _locTrail: readonly EqLoc[]
): ZoneFogHandle {
  const [nodes, setNodes] = useState<ExploredNode[]>(() => (zoneKey ? loadZoneFog(zoneKey) : []))
  const lastRecordedLocRef = useRef<EqLoc | null>(null)

  // Reload whenever active zone changes.
  useEffect(() => {
    lastRecordedLocRef.current = null
    setNodes(zoneKey ? loadZoneFog(zoneKey) : [])
  }, [zoneKey])

  // Stay in sync when the other window (Maps tab vs 3D Overlay) updates or resets fog.
  useEffect(() => {
    if (!zoneKey) return () => undefined
    return subscribeZoneFog(() => setNodes(loadZoneFog(zoneKey)))
  }, [zoneKey])

  // Record each new live /loc ping without replaying stale trail history after a reset.
  useEffect(() => {
    if (!zoneKey || !locMarker || sameLoc(lastRecordedLocRef.current, locMarker)) return
    lastRecordedLocRef.current = locMarker
    setNodes((prev) => {
      const next = addExploredLoc(prev, locMarker)
      if (next !== prev) saveZoneFog(zoneKey, next)
      return next
    })
  }, [zoneKey, locMarker])

  const resetFog = useCallback(() => {
    if (!zoneKey) return
    // Remember current /loc so resetting stays at 0% until the player moves to a new /loc.
    lastRecordedLocRef.current = locMarker
    clearZoneFog(zoneKey)
    setNodes([])
  }, [zoneKey, locMarker])

  return { nodes, resetFog }
}
