// ============================================================================
// main/liveLogTail.ts — lightweight 350ms live EOF tailer emitting `IPC.onLine`.
// ============================================================================
//
// The Rust engine owns full-log replay & module snapshots, so main stopped
// broadcasting raw lines over `IPC.onLine` (JOS-499). This tiny EOF-only tailer
// restores real-time line streaming for live renderer listeners:
//   - 3D Map live `/loc` ping beacon & breadcrumb trail
//   - Missions live Dungeon Crawl / Mote / Refund / Loot trackers
//   - Live Duplicate & Out-of-Era Loot Alerts

import { closeSync, existsSync, openSync, readSync, statSync } from 'fs'
import { IPC } from '../shared/ipc'
import type { LogLine } from '../shared/types'
import { getOverlayWindow, sendToMain } from './windows'

const POLL_MS = 350
const MAX_READ_BYTES = 256_000
const LATEST_LOC_SCAN_BYTES = 2_000_000
const TS_RE = /^\[([A-Z][a-z]{2}\s+[A-Z][a-z]{2}\s+\d{2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\]\s*(.*)$/
const ENTERED_RE = /You have entered (.+?)\./
const NON_ZONE_RE = /^(?:an area where|a pvp|a non-pvp|the arena|an? safe)/i
const LOC_RE = /Your Location is\s+([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)/i

let activePath: string | null = null
let byteOffset = 0
let remainder = ''
let timer: ReturnType<typeof setInterval> | null = null

function parseLine(raw: string): LogLine {
  const m = TS_RE.exec(raw)
  if (!m) return { ts: Date.now(), text: raw, raw }
  const parsed = Date.parse(m[1])
  return { ts: Number.isFinite(parsed) ? parsed : Date.now(), text: m[2], raw }
}

function pollOnce(): void {
  if (!activePath || !existsSync(activePath)) return
  try {
    const size = statSync(activePath).size
    if (size < byteOffset) {
      byteOffset = size
      remainder = ''
      return
    }
    if (size === byteOffset) return
    const toRead = Math.min(size - byteOffset, MAX_READ_BYTES)
    const buf = Buffer.alloc(toRead)
    const fd = openSync(activePath, 'r')
    let read = 0
    try {
      read = readSync(fd, buf, 0, toRead, byteOffset)
    } finally {
      closeSync(fd)
    }
    byteOffset += read
    const chunk = remainder + buf.toString('utf8', 0, read)
    const parts = chunk.split(/\r?\n/)
    remainder = parts.pop() ?? ''
    for (const raw of parts) {
      if (!raw.trim()) continue
      const parsed = parseLine(raw)
      sendToMain(IPC.onLine, parsed)
      const mapWin = getOverlayWindow('map3d')
      if (mapWin && !mapWin.isDestroyed()) mapWin.webContents.send(IPC.onLine, parsed)
    }
  } catch {
    // Ignore transient file-sharing errors while EQ writes to the log.
  }
}

/** Begin live EOF tailing for `logPath` (never replays historical lines). */
export function startLiveLogTail(logPath: string): void {
  stopLiveLogTail()
  activePath = logPath
  remainder = ''
  try {
    byteOffset = existsSync(logPath) ? statSync(logPath).size : 0
  } catch {
    byteOffset = 0
  }
  timer = setInterval(pollOnce, POLL_MS)
}

/** Stop the live EOF tailer. */
export function stopLiveLogTail(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  activePath = null
  byteOffset = 0
  remainder = ''
}

export interface LatestZoneLoc {
  hasLoc: boolean
  ns: number
  ew: number
  z: number
  rawZone: string | null
  prevRawZone: string | null
  whoZoneShort: string | null
  inDungeonCrawl: boolean
}

const INSTANCE_CREATE_RE = /Player\s+\S+\s+creating instance\s+(.+?)\s+\d+\./i
const INSTANCE_AVAIL_RE = /^.+?\s+is now available to you\./i
const SOLO_GROUP_RE = /\s-\s*(?:Solo|Group)\b/i
const REMOVED_FROM_RE = /\bhas been removed from\s+.+?\./i
const TIER_SUFFIX_RE = /\s+\d+\s*\([^)]+\)\s*$/
const WHO_ZONE_SHORT_RE = /\bZONE:\s+.+?\(([a-z0-9_]+)\)\s*$/i

function parseWhoShort(line: string): string | null {
  const m = WHO_ZONE_SHORT_RE.exec(line)
  return m ? m[1].trim().toLowerCase() : null
}

function findPreviousZone(lines: readonly string[], beforeIdx: number): string | null {
  for (let i = beforeIdx - 1; i >= 0; i--) {
    const z = parseEnteredZone(lines[i])
    if (z) return z
  }
  return null
}

function detectCrawlForEntry(lines: readonly string[], enteredIdx: number, rawZone: string): boolean {
  if (SOLO_GROUP_RE.test(rawZone) || !TIER_SUFFIX_RE.test(rawZone)) return false
  const base = rawZone.replace(TIER_SUFFIX_RE, '').trim().toLowerCase()
  const floor = Math.max(0, enteredIdx - 35)
  for (let i = enteredIdx - 1; i >= floor; i--) {
    const stripped = lines[i].replace(/^\[[^\]]+\]\s*/, '').trim()
    if (!stripped) continue
    if (REMOVED_FROM_RE.test(stripped) || parseEnteredZone(stripped)) return false
    if (INSTANCE_AVAIL_RE.test(stripped)) {
      if (SOLO_GROUP_RE.test(stripped)) return false
      const z = stripped.replace(/\s+is now available to you\.$/i, '').trim().toLowerCase()
      if (z === base) return true
    }
    const cm = INSTANCE_CREATE_RE.exec(stripped)
    if (cm?.[1].trim().toLowerCase() === base) return true
  }
  return false
}

function parseLocMatch(line: string): { ns: number; ew: number; z: number } | null {
  const lm = LOC_RE.exec(line)
  if (!lm) return null
  const ns = Number(lm[1])
  const ew = Number(lm[2])
  const z = Number(lm[3])
  return Number.isFinite(ns) && Number.isFinite(ew) && Number.isFinite(z) ? { ns, ew, z } : null
}

function parseEnteredZone(line: string): string | null {
  const zm = ENTERED_RE.exec(line)
  const raw = zm?.[1]?.trim() ?? ''
  return raw && !NON_ZONE_RE.test(raw) ? raw : null
}

function readTailChunk(logPath: string): string | null {
  const size = statSync(logPath).size
  const start = Math.max(0, size - LATEST_LOC_SCAN_BYTES)
  const len = size - start
  if (len <= 0) return null
  const buf = Buffer.alloc(len)
  const fd = openSync(logPath, 'r')
  try {
    const read = readSync(fd, buf, 0, len, start)
    return buf.toString('utf8', 0, read)
  } finally {
    closeSync(fd)
  }
}

function makeLatestZoneLoc(opts: {
  loc: { ns: number; ew: number; z: number } | null
  rawZone: string | null
  prevRawZone: string | null
  whoZoneShort: string | null
  inDungeonCrawl: boolean
}): LatestZoneLoc {
  return {
    hasLoc: opts.loc !== null,
    ns: opts.loc?.ns ?? 0,
    ew: opts.loc?.ew ?? 0,
    z: opts.loc?.z ?? 0,
    rawZone: opts.rawZone,
    prevRawZone: opts.prevRawZone,
    whoZoneShort: opts.whoZoneShort,
    inDungeonCrawl: opts.inDungeonCrawl
  }
}

/**
 * Scan backwards from EOF for the latest `Your Location is ...` line in the
 * character's CURRENT zone (stops at the most recent `You have entered ...` line).
 */
export function readLatestLocInCurrentZone(logPath: string | undefined): LatestZoneLoc | null {
  if (!logPath || !existsSync(logPath)) return null
  try {
    const text = readTailChunk(logPath)
    if (!text) return null
    const lines = text.split(/\r?\n/)
    let loc: { ns: number; ew: number; z: number } | null = null
    let whoZoneShort: string | null = null
    for (let i = lines.length - 1; i >= 0; i--) {
      loc ??= parseLocMatch(lines[i])
      whoZoneShort ??= parseWhoShort(lines[i])
      const entered = parseEnteredZone(lines[i])
      if (entered) {
        return makeLatestZoneLoc({
          loc,
          rawZone: entered,
          prevRawZone: findPreviousZone(lines, i),
          whoZoneShort,
          inDungeonCrawl: detectCrawlForEntry(lines, i, entered)
        })
      }
    }
    if (!loc && !whoZoneShort) return null
    return makeLatestZoneLoc({ loc, rawZone: null, prevRawZone: null, whoZoneShort, inDungeonCrawl: false })
  } catch {
    return null
  }
}
