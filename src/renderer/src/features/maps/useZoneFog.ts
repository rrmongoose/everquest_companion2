// ============================================================================
// features/maps/useZoneFog.ts — shared per-zone 3D Fog of War state hook.
// ============================================================================

import { useCallback, useEffect, useState } from 'react'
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

/** Tracks explored 3D nodes for `zoneKey`, persisted & synced across main/overlay windows. */
export function useZoneFog(
  zoneKey: string | null,
  locMarker: EqLoc | null,
  locTrail: readonly EqLoc[]
): ZoneFogHandle {
  const [nodes, setNodes] = useState<ExploredNode[]>(() => (zoneKey ? loadZoneFog(zoneKey) : []))

  // Reload whenever active zone changes.
  useEffect(() => {
    setNodes(zoneKey ? loadZoneFog(zoneKey) : [])
  }, [zoneKey])

  // Stay in sync when the other window (Maps tab vs 3D Overlay) updates or resets fog.
  useEffect(() => {
    if (!zoneKey) return () => undefined
    return subscribeZoneFog(() => setNodes(loadZoneFog(zoneKey)))
  }, [zoneKey])

  // Record every incoming /loc or breadcrumb point into explored nodes.
  useEffect(() => {
    if (!zoneKey) return
    const pts = locTrail.length > 0 ? locTrail : locMarker ? [locMarker] : []
    if (pts.length === 0) return
    setNodes((prev) => {
      let next = prev
      for (const p of pts) next = addExploredLoc(next, p)
      if (next !== prev) saveZoneFog(zoneKey, next)
      return next
    })
  }, [zoneKey, locMarker, locTrail])

  const resetFog = useCallback(() => {
    if (!zoneKey) return
    clearZoneFog(zoneKey)
    if (locMarker) {
      const fresh = addExploredLoc([], locMarker)
      saveZoneFog(zoneKey, fresh)
      setNodes(fresh)
    } else {
      setNodes([])
    }
  }, [zoneKey, locMarker])

  return { nodes, resetFog }
}
