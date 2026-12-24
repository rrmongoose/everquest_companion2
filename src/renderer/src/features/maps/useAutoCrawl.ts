// ============================================================================
// features/maps/useAutoCrawl.ts — auto-activates Dungeon Crawl Mode from log.
// ============================================================================

import { useEffect, useRef } from 'react'
import type { LogLine } from '@shared/types'
import { parseCrawlLogLine } from './mapCrawl'

export interface AutoCrawlSource {
  onLine: (cb: (line: LogLine) => void) => () => void
  onCrawlTransition: (inCrawl: boolean, isFreshInstance: boolean) => void
  onCrawlVictory?: () => void
}

const TIER_SUFFIX_RE = /\s+\d+\s*\([^)]+\)\s*$/
const VICTORY_DEDUP_MS = 10_000

function matchEnteredCrawl(
  armedZone: string | null,
  sig: { zone: string; isSoloOrGroup: boolean; hasTier: boolean }
): boolean {
  if (sig.isSoloOrGroup || !sig.hasTier || armedZone === null) return false
  const base = sig.zone.replace(TIER_SUFFIX_RE, '').trim().toLowerCase()
  return armedZone === base
}

/**
 * Watches live EQ log lines and fires:
 * - `onCrawlTransition(true, true)` when entering a freshly created Dungeon Crawl instance
 * - `onCrawlTransition(false, false)` when leaving it
 * - `onCrawlVictory()` when completing a Dungeon Crawl (deduplicating loot + XP lines)
 */
export function useAutoCrawl(src: AutoCrawlSource): void {
  const { onLine, onCrawlTransition, onCrawlVictory } = src
  const cbRef = useRef({ onCrawlTransition, onCrawlVictory })
  cbRef.current = { onCrawlTransition, onCrawlVictory }
  const armedZoneRef = useRef<string | null>(null)
  const inCrawlRef = useRef(false)
  const lastVictoryRef = useRef<number>(0)

  useEffect(() => {
    return onLine((line) => {
      const sig = parseCrawlLogLine(line.raw)
      if (!sig) return
      if (sig.kind === 'crawl-victory') {
        const now = Date.now()
        if (now - lastVictoryRef.current > VICTORY_DEDUP_MS) {
          lastVictoryRef.current = now
          cbRef.current.onCrawlVictory?.()
        }
        return
      }
      if (sig.kind === 'crawl-armed') {
        armedZoneRef.current = sig.zone.toLowerCase()
        return
      }
      if (sig.kind === 'non-crawl-armed') {
        armedZoneRef.current = null
        return
      }
      if (sig.kind === 'removed') {
        armedZoneRef.current = null
        if (inCrawlRef.current) {
          inCrawlRef.current = false
          cbRef.current.onCrawlTransition(false, false)
        }
        return
      }
      const matchedCrawl = matchEnteredCrawl(armedZoneRef.current, sig)
      armedZoneRef.current = null
      if (matchedCrawl) {
        inCrawlRef.current = true
        cbRef.current.onCrawlTransition(true, true)
      } else if (inCrawlRef.current) {
        inCrawlRef.current = false
        cbRef.current.onCrawlTransition(false, false)
      }
    })
  }, [onLine])
}
