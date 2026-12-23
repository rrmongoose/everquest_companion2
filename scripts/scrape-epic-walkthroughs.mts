// scripts/scrape-epic-walkthroughs.mts — scrape step-by-step walkthroughs (NPCs,
// /loc coordinates, /say dialog, travel steps) for all 16 Class Epics + 3 Kunark Keys
// from eqlwiki.com (authoritative for EQL-custom quests like Berserker), with
// wiki.project1999.com fallback when an eqlwiki page has a sparse walkthrough.
//
// Usage: npx tsx scripts/scrape-epic-walkthroughs.mts

import { readFileSync, writeFileSync } from 'fs'
import { resolve } from 'path'

interface EpicEntry {
  id: string
  kind: 'epic' | 'key'
  name: string
  page: string
  cls?: string
  className?: string
  reward?: string
  startZone?: string
  giver?: string
}

interface WalkthroughStep {
  zone: string
  npc?: string
  loc?: string
  dialog?: string
  summary: string
}

export interface BundledWalkthrough {
  id: string
  name: string
  cls?: string
  kind: 'epic' | 'key'
  source: 'eqlwiki' | 'p99-fallback' | 'eqlwiki+p99'
  sourceUrl: string
  reward?: string
  startZone?: string
  giver?: string
  steps: WalkthroughStep[]
  excerpt: string
}

const ROOT = resolve(process.cwd())
const EPICS_PATH = resolve(ROOT, 'src/renderer/src/data/eqlegends/epics.json')
const OUT_PATH = resolve(ROOT, 'src/main/data/epicWalkthroughs.json')

const P99_TITLE_MAP: Record<string, string> = {
  'epic:brd': 'Bard Epic Quest',
  'epic:clr': 'Cleric Epic Quest',
  'epic:dru': 'Druid Epic Quest',
  'epic:enc': 'Enchanter Epic Quest',
  'epic:mag': 'Magician Epic Quest',
  'epic:mnk': 'Monk Epic Quest',
  'epic:nec': 'Necromancer Epic Quest',
  'epic:pal': 'Paladin Epic Quest',
  'epic:rng': 'Ranger Epic Quest',
  'epic:rog': 'Rogue Epic Quest',
  'epic:shd': 'Shadow Knight Epic Quest',
  'epic:shm': 'Shaman Epic Quest',
  'epic:war': 'Warrior Epic Quest',
  'epic:wiz': 'Wizard Epic Quest',
  'key:sebilis': 'Old Sebilis Key Quest',
  'key:vp': "Veeshan's Peak Key Quest",
  'key:hs': 'Howling Stones Key Quest'
}

const UA = 'everquest-companion/2.5 (walkthrough builder; respectful single-pass)'

interface MediaWikiPage {
  missing?: string
  revisions?: { slots?: { main?: { '*'?: string } }; '*'?: string }[]
}

function extractRevisionContent(data: { query?: { pages?: Record<string, MediaWikiPage> } }): string | null {
  const pages = data.query?.pages ? Object.values(data.query.pages) : []
  const page = pages[0]
  if (!page || 'missing' in page) return null
  const rev = page.revisions?.[0]
  return rev?.slots?.main?.['*'] ?? rev?.['*'] ?? null
}

async function fetchMediaWikiWikitext(baseUrl: string, title: string): Promise<string | null> {
  const url = `${baseUrl}/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&redirects=1&titles=${encodeURIComponent(title)}`
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) return null
    const data = (await res.json()) as { query?: { pages?: Record<string, MediaWikiPage> } }
    return extractRevisionContent(data)
  } catch {
    return null
  }
}

function cleanWikiMarkup(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractWalkthroughSection(wikitext: string): string {
  const m = /==\s*(?:Walkthrough|Checklist|Description|Quest|Guide|Steps)[^=]*==([\s\S]*)/i.exec(wikitext)
  const body = m ? m[1] : wikitext
  const trimmed = body.replace(/==\s*(?:Related\s+Quests|See also|External\s+links|Categories)[\s\S]*/i, '')
  return trimmed
}

function extractDialog(text: string): string | undefined {
  const m =
    /(?:say|tell|ask)[^"']*["']([^"']{4,120})["']/i.exec(text) ??
    /"([A-Z][^"]{6,110}\??)"/.exec(text)
  return m?.[1]?.trim()
}

function extractLoc(text: string): string | undefined {
  const m = /\((-?\d{1,5}\s*,\s*-?\d{1,5}(?:\s*,\s*-?\d{1,5})?)\)/.exec(text)
  return m?.[1]?.replace(/\s+/g, ' ')
}

function extractZoneHint(text: string, fallbackZone: string): string {
  const m =
    /(?:in|to|travel to|head to|go to|zone into)\s+([A-Z][A-Za-z'`-]+(?:\s+(?:of|the|in)?\s*[A-Z][A-Za-z'`-]+){0,3})/.exec(
      text
    )
  return m?.[1]?.trim() ?? fallbackZone
}

const ACTION_VERB_RE = /\b(hail|say|give|hand|loot|kill|travel|head to|go to|locate|find|combine|turn in|speak)\b/i

function parseHeadingZone(trimmed: string): string | null {
  const heading = /^={2,4}\s*([^=]+?)\s*={2,4}$/.exec(trimmed)
  if (!heading) return null
  const h = cleanWikiMarkup(heading[1])
  if (h.length <= 2 || h.length >= 50 || /walkthrough|checklist|reward|prereq/i.test(h)) return ''
  return h
}

function buildStepIfAction(trimmed: string, cleaned: string, currentZone: string): WalkthroughStep | null {
  const isAction = trimmed.startsWith('#') || trimmed.startsWith('*') || ACTION_VERB_RE.test(cleaned)
  if (!isAction) return null
  const loc = extractLoc(cleaned)
  const dialog = extractDialog(cleaned)
  return {
    zone: extractZoneHint(cleaned, currentZone),
    ...(loc ? { loc } : {}),
    ...(dialog ? { dialog } : {}),
    summary: cleaned.slice(0, 260)
  }
}

function parseStepsFromWikitext(wikitext: string, fallbackZone: string): { steps: WalkthroughStep[]; excerpt: string } {
  const section = extractWalkthroughSection(wikitext)
  const steps: WalkthroughStep[] = []
  let currentZone = fallbackZone
  const cleanParagraphs: string[] = []

  for (const line of section.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('|') || trimmed.startsWith('{|')) continue
    const headingZone = parseHeadingZone(trimmed)
    if (headingZone !== null) {
      if (headingZone) currentZone = headingZone
      continue
    }
    const cleaned = cleanWikiMarkup(trimmed.replace(/^[#*:]+\s*/, ''))
    if (cleaned.length < 22) continue
    cleanParagraphs.push(cleaned)
    if (steps.length < 20) {
      const step = buildStepIfAction(trimmed, cleaned, currentZone)
      if (step) steps.push(step)
    }
  }

  return { steps, excerpt: cleanParagraphs.join('\n').slice(0, 3200) }
}

interface ScrapedContent {
  source: BundledWalkthrough['source']
  sourceUrl: string
  steps: WalkthroughStep[]
  excerpt: string
}

async function resolveQuestContent(q: EpicEntry): Promise<ScrapedContent> {
  const fallbackZone = q.startZone ?? 'Various'
  const eqlWiki = await fetchMediaWikiWikitext('https://eqlwiki.com', q.page)
  const eqlParsed = eqlWiki ? parseStepsFromWikitext(eqlWiki, fallbackZone) : { steps: [], excerpt: '' }
  const base: ScrapedContent = {
    source: 'eqlwiki',
    sourceUrl: `https://eqlwiki.com/wiki/${encodeURIComponent(q.page.replace(/ /g, '_'))}`,
    steps: eqlParsed.steps,
    excerpt: eqlParsed.excerpt
  }
  const p99Title = P99_TITLE_MAP[q.id]
  if (!p99Title || (base.steps.length >= 4 && base.excerpt.length >= 600)) return base

  const p99Wiki = await fetchMediaWikiWikitext('https://wiki.project1999.com', p99Title)
  if (!p99Wiki) return base
  const p99Parsed = parseStepsFromWikitext(p99Wiki, fallbackZone)
  if (p99Parsed.excerpt.length <= base.excerpt.length) return base

  const hasEqlNotes = eqlParsed.excerpt.length > 150
  return {
    source: hasEqlNotes ? 'eqlwiki+p99' : 'p99-fallback',
    sourceUrl: hasEqlNotes ? base.sourceUrl : `https://wiki.project1999.com/${encodeURIComponent(p99Title.replace(/ /g, '_'))}`,
    steps: p99Parsed.steps.length >= base.steps.length ? p99Parsed.steps : base.steps,
    excerpt: hasEqlNotes
      ? `[EQL Wiki notes]\n${eqlParsed.excerpt.slice(0, 900)}\n\n[Detailed Walkthrough]\n${p99Parsed.excerpt.slice(0, 2200)}`
      : p99Parsed.excerpt
  }
}

async function main(): Promise<void> {
  const epicsRaw = JSON.parse(readFileSync(EPICS_PATH, 'utf8')) as { quests: EpicEntry[] }
  const out: BundledWalkthrough[] = []

  for (const q of epicsRaw.quests) {
    const content = await resolveQuestContent(q)
    out.push({
      id: q.id,
      name: q.name,
      ...(q.cls ? { cls: q.cls } : {}),
      kind: q.kind,
      ...content,
      ...(q.reward ? { reward: q.reward } : {}),
      ...(q.startZone ? { startZone: q.startZone } : {}),
      ...(q.giver ? { giver: q.giver } : {})
    })
    console.log(`${q.id.padEnd(12)} | ${content.source.padEnd(12)} | ${String(content.steps.length).padStart(2)} steps | ${content.excerpt.length} chars | ${q.name}`)
  }

  writeFileSync(
    OUT_PATH,
    JSON.stringify({ scrapedAt: new Date().toISOString(), walkthroughs: out }, null, 2) + '\n',
    'utf8'
  )
  console.log(`\nWrote ${out.length} walkthroughs to ${OUT_PATH}`)
}

void main()
