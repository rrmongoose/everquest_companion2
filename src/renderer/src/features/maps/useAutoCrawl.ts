// ============================================================================
// features/maps/useAutoCrawl.ts — auto-activates Dungeon Crawl Mode from log.
// ============================================================================

import { useEffect, useRef } from 'react'
import type { LogLine } from '@shared/types'
import { parseCrawlLogLine } from './mapCrawl'

export interface AutoCrawlSource {
  onLine: (cb: (line: LogLine) => void) => () => void
  onCrawlTransition: (inCrawl: boolean, isFreshInstance: boolean) => void
}

const TIER_SUFFIX_RE = /\s+\d+\s*\([^)]+\)\s*$/

/**
 * Watches live EQ log lines and fires `onCrawlTransition(true, true)` when entering
 * a freshly created Dungeon Crawl instance, or `(false, false)` when leaving it.
 */
export function useAutoCrawl(src: AutoCrawlSource): void {
  const { onLine, onCrawlTransition } = src
  const cbRef = useRef(onCrawlTransition)
  cbRef.current = onCrawlTransition
  const armedZoneRef = useRef<string | null>(null)
  const inCrawlRef = useRef(false)

  useEffect(() => {
    return onLine((line) => {
      const sig = parseCrawlLogLine(line.raw)
      if (!sig) return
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
          cbRef.current(false, false)
        }
        return
      }
      const base = sig.zone.replace(TIER_SUFFIX_RE, '').trim().toLowerCase()
      const matchedCrawl =
        !sig.isSoloOrGroup && sig.hasTier && armedZoneRef.current !== null && armedZoneRef.current === base
      armedZoneRef.current = null
      if (matchedCrawl) {
        inCrawlRef.current = true
        cbRef.current(true, true)
      } else if (inCrawlRef.current) {
        inCrawlRef.current = false
        cbRef.current(false, false)
      }
    })
  }, [onLine])
}
