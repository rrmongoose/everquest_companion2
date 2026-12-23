// ============================================================================
// shared/missions/types.ts — contracts for the live Mission / Quest Builder.
// ============================================================================

export type MissionStatus = 'active' | 'paused' | 'completed'

export type MissionKind = 'crawl' | 'quest' | 'hunt' | 'custom'

export type MissionTrackerKind = 'crawl' | 'mote' | 'refund' | 'loot' | 'kill' | 'regex'

export interface MissionTracker {
  id: string
  label: string
  kind: MissionTrackerKind
  /** Optional custom regex for kind === 'regex'. */
  pattern?: string
  /** Optional lowercased item names for kind === 'loot'. */
  targetItems?: string[]
  /** Optional lowercased mob names for kind === 'kill'. */
  targetMobs?: string[]
  count: number
  /** Per-item / per-mote-tier breakdown (e.g. "Mote of Major Potential": 14). */
  breakdown?: Record<string, number>
  showRatePerHour?: boolean
}

export interface MissionStep {
  id: string
  title: string
  questTag?: string
  zone: string
  travel?: string
  npc?: string
  loc?: string
  dialog?: string
  requiredItems?: string[]
  notes?: string
  done: boolean
  /** True when checked off automatically from inventory or live loot. */
  autoCompleted?: boolean
}

export interface MissionDropItem {
  name: string
  slot?: string
  clickyEffect?: string
  clickyDetail?: string
  wornItemName?: string
  statSummary?: string
  owned?: boolean
  lootedInSession?: boolean
}

export interface MissionMobCard {
  id: string
  mobName: string
  zone: string
  camp?: string
  why: string
  mapCoords?: string
  drops: MissionDropItem[]
}

export interface MissionTravelPlan {
  fromZone: string
  toZone: string
  portsUsed: string[]
  legs: string[]
  notes?: string
}

export interface MissionTravelContext {
  currentZone: string | null
  inInstance: boolean
  activeLoadoutClasses: string[]
  loadoutProvenance: 'user' | 'who' | 'inferred' | 'unknown'
  hasWizardPorts: boolean
  hasDruidPorts: boolean
  altLoadoutPortClasses: string[]
  detectedPortSpells: string[]
  travelClickies: string[]
  unlockedPortClasses: string[]
}

export interface Mission {
  id: string
  title: string
  summary: string
  kind: MissionKind
  status: MissionStatus
  zone?: string
  travelPlan?: MissionTravelPlan
  startedAt: number
  endedAt?: number
  elapsedMs: number
  trackers: MissionTracker[]
  steps: MissionStep[]
  mobCards: MissionMobCard[]
  lootedItems: string[]
  promptUsed: string
}

export interface MissionBuildRequest {
  prompt: string
}

export interface MissionPresetRequest {
  preset: 'crawl' | 'hunt' | 'epics'
  zone?: string
  classes?: string[]
}

export interface MissionImportRequest {
  rawJson: string
  zoneHint?: string
}

export type MissionBuildResult =
  | {
      ok: true
      mission: Mission
      source: 'ai' | 'local' | 'paste'
      provider?: string
      model?: string
      copyPrompt?: string
    }
  | {
      ok: false
      error: string
      copyPrompt?: string
    }
