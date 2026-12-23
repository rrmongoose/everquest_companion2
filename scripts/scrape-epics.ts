/**
 * Kunark Epic 1.0 & Dungeon Key Quest scraper → src/renderer/src/data/eqlegends/epics.json.
 *
 *   npm run scrape:epics
 *
 * Fetches all 16 EQ Legends Class Epic 1.0 quest pages plus the Kunark dungeon key quests
 * (Old Sebilis, Veeshan's Peak, Howling Stones / Charasis) in ONE batched MediaWiki request,
 * parses their required items via `sources/questPage.ts`, and enriches every item and reward
 * locally from `src/main/data/items.json` and `src/renderer/src/data/eqlegends/mobs.json`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { itemKey, type ItemDbFile } from '../src/main/itemsDb'
import type { ClassAbbr } from '../src/shared/classCombo'
import type { EpicDropper, EpicItem, EpicQuest, EpicsData } from '../src/shared/epics'
import { itemBaseName } from '../src/shared/itemStats'
import type { MobData } from '../src/shared/types'
import { parseQuestPage } from './sources/questPage'

const API = 'https://eqlwiki.com/api.php'
const UA = 'everquest-companion/0.2 (+https://github.com/jmoyers/everquest-companion) epics scraper'
const HERE = dirname(fileURLToPath(import.meta.url))
const ITEMS_PATH = resolve(HERE, '../src/main/data/items.json')
const MOBS_PATH = resolve(HERE, '../src/renderer/src/data/eqlegends/mobs.json')
const OUT_PATH = resolve(HERE, '../src/renderer/src/data/eqlegends/epics.json')

interface Spec {
  id: string
  kind: 'epic' | 'key'
  name: string
  page: string
  cls?: ClassAbbr
  className?: string
  reward: string
  rewardPage?: string
  /** Fallback key items if the wiki page is short or splits across sub-sections. */
  extraItems?: string[]
}

const SPECS: readonly Spec[] = [
  { id: 'epic:brd', kind: 'epic', cls: 'BRD', className: 'Bard', name: 'Bard Epic Quest', page: 'Bard Epic Quest', reward: 'Singing Short Sword' },
  { id: 'epic:bst', kind: 'epic', cls: 'BST', className: 'Beastlord', name: 'Beastlord Epic Quest', page: 'Beastlord Epic Quest', reward: 'Claw of the Savage Spirit', rewardPage: 'Claw of the Savage Spirit (Claw 1)' },
  { id: 'epic:ber', kind: 'epic', cls: 'BER', className: 'Berserker', name: 'Berserker Epic Quest', page: 'Berserker Epic Quest', reward: 'Kerasian Axe of Ire' },
  { id: 'epic:clr', kind: 'epic', cls: 'CLR', className: 'Cleric', name: 'Cleric Epic Quest', page: 'Cleric Epic Quest', reward: 'Water Sprinkler of Nem Ankh' },
  { id: 'epic:dru', kind: 'epic', cls: 'DRU', className: 'Druid', name: 'Druid Epic Quest', page: 'Druid Epic Quest', reward: 'Nature Walkers Scimitar' },
  { id: 'epic:enc', kind: 'epic', cls: 'ENC', className: 'Enchanter', name: 'Enchanter Epic Quest', page: 'Enchanter Epic Quest', reward: 'Staff of the Serpent' },
  { id: 'epic:mag', kind: 'epic', cls: 'MAG', className: 'Magician', name: 'Magician Epic Quest', page: 'Magician Epic Quest', reward: 'Orb of Mastery' },
  { id: 'epic:mnk', kind: 'epic', cls: 'MNK', className: 'Monk', name: 'Monk Epic Quest', page: 'Monk Epic Quest', reward: 'Celestial Fists' },
  { id: 'epic:nec', kind: 'epic', cls: 'NEC', className: 'Necromancer', name: 'Necromancer Epic Quest', page: 'Necromancer Epic Quest', reward: 'Scythe of the Shadowed Soul' },
  { id: 'epic:pal', kind: 'epic', cls: 'PAL', className: 'Paladin', name: 'Paladin Epic Quest', page: 'Paladin Epic Quest', reward: 'Fiery Defender' },
  { id: 'epic:rng', kind: 'epic', cls: 'RNG', className: 'Ranger', name: 'Ranger Epic Quest', page: 'Ranger Epic Quest', reward: 'Swiftwind' },
  { id: 'epic:rog', kind: 'epic', cls: 'ROG', className: 'Rogue', name: 'Rogue Epic Quest', page: 'Rogue Epic Quest', reward: 'Ragebringer' },
  { id: 'epic:shd', kind: 'epic', cls: 'SHD', className: 'Shadow Knight', name: 'Shadow Knight Epic Quest', page: 'Shadow Knight Epic Quest', reward: "Innoruuk's Curse" },
  { id: 'epic:shm', kind: 'epic', cls: 'SHM', className: 'Shaman', name: 'Shaman Epic Quest', page: 'Shaman Epic Quest', reward: 'Spear of Fate' },
  { id: 'epic:war', kind: 'epic', cls: 'WAR', className: 'Warrior', name: 'Warrior Epic Quest', page: 'Warrior Epic Quest', reward: 'Jagged Blade of War' },
  { id: 'epic:wiz', kind: 'epic', cls: 'WIZ', className: 'Wizard', name: 'Wizard Epic Quest', page: 'Wizard Epic Quest', reward: 'Staff of the Four' },
  {
    id: 'key:sebilis',
    kind: 'key',
    name: 'Key to Old Sebilis',
    page: "Sebilis and Veeshan's Peak Key Quest",
    reward: 'Trakanon Idol',
    extraItems: ['Froglok Hunter Medallion', 'Froglok Forager Medallion']
  },
  {
    id: 'key:vp',
    kind: 'key',
    name: "Key to Veeshan's Peak",
    page: "Sebilis and Veeshan's Peak Key Quest",
    reward: 'Defiled Key to the Peak',
    extraItems: [
      'Medallion of the Jarsath',
      'Medallion of the Kylong',
      'Medallion of the Obulus',
      'Medallion of the Kunzar',
      'Key of Veeshan'
    ]
  },
  {
    id: 'key:charasis',
    kind: 'key',
    name: 'Key to Charasis (Howling Stones)',
    page: 'Key to Charasis Quest',
    reward: 'Key to Charasis',
    extraItems: ['Xalgozian Fang', 'Rotting Skeleton Femur']
  }
]

interface RevPage {
  title: string
  revisions?: { slots?: { main?: { content?: string } } }[]
}

function pageContent(p: RevPage): string | undefined {
  const rev = p.revisions?.[0]
  return rev?.slots?.main?.content
}

function mapPageRevisions(json: {
  query?: { pages?: RevPage[]; redirects?: { from: string; to: string }[] }
}): Map<string, string> {
  const byTitle = new Map<string, string>()
  const q = json.query
  if (!q) return byTitle
  for (const p of q.pages ?? []) {
    const wt = pageContent(p)
    if (wt !== undefined) byTitle.set(p.title, wt)
  }
  for (const r of q.redirects ?? []) {
    const target = byTitle.get(r.to)
    if (target !== undefined) byTitle.set(r.from, target)
  }
  return byTitle
}

async function fetchPages(titles: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(titles)]
  const params = new URLSearchParams({
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    redirects: '1',
    format: 'json',
    formatversion: '2',
    titles: unique.join('|')
  })
  const res = await fetch(`${API}?${params.toString()}`, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`eqlwiki ${String(res.status)} ${res.statusText}`)
  const json = (await res.json()) as {
    query?: { pages?: RevPage[]; redirects?: { from: string; to: string }[] }
  }
  return mapPageRevisions(json)
}

function buildDropperIndex(mobs: MobData, items: ItemDbFile): Map<string, EpicDropper[]> {
  const out = new Map<string, EpicDropper[]>()
  const add = (key: string, mob: string, zone?: string): void => {
    const list = out.get(key) ?? []
    if (list.some((d) => d.mob.toLowerCase() === mob.toLowerCase())) return
    if (list.length < 4) list.push({ mob, ...(zone === undefined ? {} : { zone }) })
    out.set(key, list)
  }
  for (const entry of Object.values(items.items)) {
    const k = itemKey(entry.page)
    for (const s of entry.dropsFrom ?? []) add(k, s.mob, s.zone)
  }
  for (const mob of mobs.mobs) {
    const zone = mob.zones?.[0]
    for (const drop of mob.drops ?? []) add(itemBaseName(drop).toLowerCase(), mob.name, zone)
  }
  return out
}

function toEpicItem(
  raw: string,
  itemsDb: ItemDbFile,
  droppers: ReadonlyMap<string, EpicDropper[]>
): EpicItem {
  const k = itemKey(raw)
  const db = itemsDb.items[k]
  const drops = droppers.get(k)
  return {
    name: db?.name ?? raw,
    ...(db?.page === undefined ? {} : { page: db.page }),
    ...(db?.iconId === undefined ? {} : { iconId: db.iconId }),
    ...(drops && drops.length > 0 ? { droppers: drops } : {})
  }
}

function buildItems(
  names: readonly string[],
  itemsDb: ItemDbFile,
  droppers: ReadonlyMap<string, EpicDropper[]>,
  rewardName: string
): EpicItem[] {
  const seen = new Set<string>()
  const rewardKey = itemKey(rewardName)
  const out: EpicItem[] = []
  for (const raw of names) {
    const k = itemKey(raw)
    if (k === '' || k === rewardKey || seen.has(k)) continue
    seen.add(k)
    out.push(toEpicItem(raw, itemsDb, droppers))
  }
  return out
}

function collectQuestZones(startZone: string | undefined, related: readonly string[] | undefined): string[] {
  const raw = [startZone, ...(related ?? [])].filter((z): z is string => Boolean(z))
  return [...new Set(raw)]
}

interface BuildContext {
  itemsDb: ItemDbFile
  itemTitleSet: ReadonlySet<string>
  droppers: ReadonlyMap<string, EpicDropper[]>
}

function resolveRawItems(spec: Spec, parsedItems: readonly string[] | undefined): string[] {
  if (spec.kind === 'key' && spec.extraItems) return [...spec.extraItems]
  return [...(parsedItems ?? []), ...(spec.extraItems ?? [])]
}

function questMeta(
  spec: Spec,
  rewardIconId: number | undefined,
  parsed: ReturnType<typeof parseQuestPage> | null
): Partial<EpicQuest> {
  const out: Partial<EpicQuest> = {}
  if (spec.cls !== undefined) out.cls = spec.cls
  if (spec.className !== undefined) out.className = spec.className
  if (spec.rewardPage !== undefined) out.rewardPage = spec.rewardPage
  if (rewardIconId !== undefined) out.rewardIconId = rewardIconId
  if (parsed?.startZone !== undefined) out.startZone = parsed.startZone
  if (parsed?.giver !== undefined) out.giver = parsed.giver
  return out
}

function buildQuest(spec: Spec, wt: string, ctx: BuildContext): EpicQuest {
  const parsed = wt ? parseQuestPage(spec.page, wt, (t) => ctx.itemTitleSet.has(itemKey(t))) : null
  const rawItems = resolveRawItems(spec, parsed?.requiredItems)
  const rewardKey = itemKey(spec.rewardPage ?? spec.reward)
  const rewardEntry = ctx.itemsDb.items[rewardKey] ?? ctx.itemsDb.items[itemKey(spec.reward)]
  return {
    id: spec.id,
    kind: spec.kind,
    name: spec.name,
    page: spec.page,
    reward: spec.reward,
    ...questMeta(spec, rewardEntry?.iconId, parsed),
    zones: collectQuestZones(parsed?.startZone, parsed?.relatedZones),
    items: buildItems(rawItems, ctx.itemsDb, ctx.droppers, spec.reward)
  }
}

async function main(): Promise<void> {
  const itemsDb = JSON.parse(readFileSync(ITEMS_PATH, 'utf8')) as ItemDbFile
  const mobsDb = JSON.parse(readFileSync(MOBS_PATH, 'utf8')) as MobData
  const ctx: BuildContext = {
    itemsDb,
    itemTitleSet: new Set(Object.keys(itemsDb.items)),
    droppers: buildDropperIndex(mobsDb, itemsDb)
  }
  const pages = await fetchPages(SPECS.map((s) => s.page))

  const quests: EpicQuest[] = SPECS.map((spec) =>
    buildQuest(spec, pages.get(spec.page) ?? '', ctx)
  )

  const out: EpicsData = { scrapedAt: new Date().toISOString(), quests }
  mkdirSync(dirname(OUT_PATH), { recursive: true })
  writeFileSync(OUT_PATH, `${JSON.stringify(out, null, 2)}\n`, 'utf8')
  console.log(`Wrote ${String(quests.length)} epic & key quests → ${OUT_PATH}`)
  for (const q of quests) {
    console.log(`  ${q.kind === 'epic' ? q.cls : 'KEY'}  ${q.name}: ${String(q.items.length)} items (reward: ${q.reward})`)
  }
}

void main()
