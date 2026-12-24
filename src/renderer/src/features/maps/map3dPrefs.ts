// ============================================================================
// features/maps/map3dPrefs.ts — persisted 3D map & breadcrumb trail preferences.
// ============================================================================

import type { Map3DColorMode } from './map3dWebgl'
import { clampFogRadius, FOG_RADIUS_DEFAULT } from './mapCrawl'
import type { KillMarksMode } from './mapKillMarks'

export type TrailDotSize = 'sm' | 'md' | 'lg' | 'xl'

export interface TrailColorPreset {
  id: string
  label: string
  hex: string
  rgb: readonly [number, number, number]
}

export const TRAIL_COLOR_PRESETS: readonly TrailColorPreset[] = [
  { id: 'cyan', label: 'Cyan', hex: '#22d3ee', rgb: [34, 211, 238] },
  { id: 'magenta', label: 'Magenta', hex: '#f472b6', rgb: [244, 114, 182] },
  { id: 'lime', label: 'Lime', hex: '#a3e635', rgb: [163, 230, 53] },
  { id: 'gold', label: 'Gold', hex: '#fbbf24', rgb: [251, 191, 36] },
  { id: 'coral', label: 'Coral Red', hex: '#fb7185', rgb: [251, 113, 133] }
]

export interface TrailSizeSpec {
  id: TrailDotSize
  label: string
  dotRadius: number
  lineWidth: number
  beaconRadius: number
}

export const TRAIL_SIZE_PRESETS: readonly TrailSizeSpec[] = [
  { id: 'sm', label: 'S', dotRadius: 3.5, lineWidth: 1.8, beaconRadius: 5.5 },
  { id: 'md', label: 'M', dotRadius: 5.5, lineWidth: 2.6, beaconRadius: 7.5 },
  { id: 'lg', label: 'L', dotRadius: 8.5, lineWidth: 3.6, beaconRadius: 9.5 },
  { id: 'xl', label: 'XL', dotRadius: 11.5, lineWidth: 4.5, beaconRadius: 12 }
]

export interface Map3DPrefs {
  colorMode: Map3DColorMode
  zScale: number
  highlightLocFloor: boolean
  trailEnabled: boolean
  trailColorId: string
  trailSize: TrailDotSize
  crawlMode: boolean
  hideNameds: boolean
  fogEnabled: boolean
  fogRadius: number
  autoResetFogOnCrawl: boolean
  followLoc: boolean
  killMarksMode: KillMarksMode
}

const STORAGE_KEY = 'eq.maps.3dPrefs.v1'

export const DEFAULT_MAP3D_PREFS: Map3DPrefs = {
  colorMode: 'elevation',
  zScale: 1,
  highlightLocFloor: false,
  trailEnabled: true,
  trailColorId: 'cyan',
  trailSize: 'md',
  crawlMode: false,
  hideNameds: false,
  fogEnabled: false,
  fogRadius: FOG_RADIUS_DEFAULT,
  autoResetFogOnCrawl: true,
  followLoc: true,
  killMarksMode: 'off'
}

export function resolveTrailColor(id: string): TrailColorPreset {
  return TRAIL_COLOR_PRESETS.find((c) => c.id === id) ?? TRAIL_COLOR_PRESETS[0]
}

export function resolveTrailSize(id: TrailDotSize): TrailSizeSpec {
  return TRAIL_SIZE_PRESETS.find((s) => s.id === id) ?? TRAIL_SIZE_PRESETS[1]
}

function isValidSize(v: unknown): v is TrailDotSize {
  return v === 'sm' || v === 'md' || v === 'lg' || v === 'xl'
}

function isValidKillMode(v: unknown): v is KillMarksMode {
  return v === 'off' || v === 'rare' || v === 'named' || v === 'all'
}

/** Toggle Dungeon Crawl preset cleanly: ON enables Fog + hides base nameds + marks kills; OFF disables Fog/Hide. */
export function applyCrawlModePreset(prefs: Map3DPrefs, active: boolean): Map3DPrefs {
  return {
    ...prefs,
    crawlMode: active,
    fogEnabled: active,
    hideNameds: active,
    killMarksMode: active && prefs.killMarksMode === 'off' ? 'all' : prefs.killMarksMode
  }
}

export function loadMap3DPrefs(): Map3DPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_MAP3D_PREFS
    const p = JSON.parse(raw) as Partial<Map3DPrefs>
    return {
      colorMode: p.colorMode === 'pack' ? 'pack' : 'elevation',
      zScale: p.zScale === 2 || p.zScale === 3 ? p.zScale : 1,
      highlightLocFloor: p.highlightLocFloor === true,
      trailEnabled: p.trailEnabled !== false,
      trailColorId: typeof p.trailColorId === 'string' ? p.trailColorId : 'cyan',
      trailSize: isValidSize(p.trailSize) ? p.trailSize : 'md',
      crawlMode: p.crawlMode === true,
      hideNameds: p.hideNameds === true,
      fogEnabled: p.fogEnabled === true,
      fogRadius: clampFogRadius(p.fogRadius),
      autoResetFogOnCrawl: p.autoResetFogOnCrawl !== false,
      followLoc: p.followLoc !== false,
      killMarksMode: isValidKillMode(p.killMarksMode) ? p.killMarksMode : 'off'
    }
  } catch {
    return DEFAULT_MAP3D_PREFS
  }
}

export function saveMap3DPrefs(prefs: Map3DPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore quota issues.
  }
}
