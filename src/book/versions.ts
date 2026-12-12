import { emptyChapters, isChapterPage } from './chapterPage'
import { buildItemView, customEntry, type BookEntry, type BookMilestone, type BookPhoto, type BookTrip, type ItemView } from './model'
import { paginate, type BookPage, type FitFn, type Pagination, type VersionHints, type VersionPick } from './paginate'
import { buildCoverData } from './cover'
import { audiencesByItem, sortAudiences, tagsByPhoto } from './audiences'
import { cleanText } from './str'
import { unitAt } from './combine'
import type { Book, BookAudience, BookItem, BookItemAudience, BookItemAudienceText, BookPhotoAudience } from '../types'
import type { CoverData, CoverStyle } from './layouts'

/**
 * Versions of a book (Stage 4): the master (everything), "Everyone only"
 * (only what is for everyone) and one per audience. A version is worked out
 * from the master's data every time and never written:
 *
 * - a photo with no tag prints in every version; a tagged photo prints in the
 *   master and in the audiences it is tagged for, never in Everyone only or
 *   another audience. A photo a version leaves out is treated as kept off the
 *   page (slot `off`), in a copy of the item;
 * - an item with no restriction prints in every version; a restricted one in
 *   the master and the audiences it names;
 * - an item left with no words, no photos and no title drops out;
 * - combined days lose the days the version drops (the group breaks apart
 *   when one day is left), never flagged "moved apart";
 * - an audience's own cover wording, dedication and custom page text replace
 *   the master's where set.
 *
 * Then the same paginate() lays it out with hints from the master's pages
 * (VersionHints): pages whose photos and words did not change keep the
 * master's layout; a page whose photos changed gets the best layout for the
 * photos it has now, unless its layout was picked by hand (locked: the photos
 * that remain share the space). Page numbers, sides, chapter openers, the
 * dedication and the printer's page rule are worked out for the version.
 */

export const MASTER = 'master'
export const EVERYONE = 'everyone'
/** 'master', 'everyone' or an audience id. */
export type VersionId = string

export interface AudienceData {
  audiences: BookAudience[]
  photoTags: BookPhotoAudience[]
  itemAudiences: BookItemAudience[]
  itemTexts: BookItemAudienceText[]
}

/** Whether a photo (journal id or b:<book photo id>) prints in a version. */
export function photoInVersion(key: string, as: VersionId, tags: Map<string, Set<string>>): boolean {
  if (as === MASTER) return true
  const set = tags.get(key)
  if (!set || set.size === 0) return true
  return as !== EVERYONE && set.has(as)
}

/** Whether an item prints in a version (before it is checked for being empty). */
export function itemInVersion(itemId: string, as: VersionId, restrictions: Map<string, Set<string>>): boolean {
  if (as === MASTER) return true
  const set = restrictions.get(itemId)
  if (!set || set.size === 0) return true
  return as !== EVERYONE && set.has(as)
}

/** A version that still exists: an audience deleted meanwhile (or a bad ?as=) is the master. */
export function knownVersion(as: string | null | undefined, audiences: BookAudience[]): VersionId {
  if (!as || as === MASTER) return MASTER
  if (as === EVERYONE) return audiences.length > 0 ? EVERYONE : MASTER
  return audiences.some((a) => a.id === as) ? as : MASTER
}

/** The name a version goes by. */
export function versionName(as: VersionId, audiences: BookAudience[]): string {
  if (as === MASTER) return 'Master'
  if (as === EVERYONE) return 'Everyone only'
  return audiences.find((a) => a.id === as)?.name ?? 'Master'
}

/** The versions to choose from: Master, Everyone only, then each audience in order (only Master without audiences). */
export function versionChoices(audiences: BookAudience[]): { id: VersionId; name: string; color: string | null }[] {
  if (audiences.length === 0) return [{ id: MASTER, name: 'Master', color: null }]
  return [
    { id: MASTER, name: 'Master', color: null },
    { id: EVERYONE, name: 'Everyone only', color: null },
    ...sortAudiences(audiences).map((a) => ({ id: a.id, name: a.name, color: a.color })),
  ]
}

/** The wording fields an audience can set (054); null or missing: the master's. */
export const WORDING_OVERRIDES = ['cover_title', 'subtitle', 'byline', 'cover_date_line', 'dedication'] as const
export type WordingOverride = (typeof WORDING_OVERRIDES)[number]

/** Whether an audience has any wording of its own (054). */
export const hasOwnWording = (a: BookAudience) => WORDING_OVERRIDES.some((k) => a[k] != null)

/** The book as a version prints it: the audience's wording where set, and cover photos it does not show left automatic. */
export function versionBook(book: Book, as: VersionId, audiences: BookAudience[], tags: Map<string, Set<string>>): Book {
  if (as === MASTER) return book
  const audience = audiences.find((a) => a.id === as)
  const out: Book = { ...book }
  if (audience) for (const k of WORDING_OVERRIDES) if (audience[k] != null) out[k] = audience[k] as never
  const choice = book.cover_choice
  if (choice) {
    const next = { ...choice }
    if (next.photo_id && !photoInVersion(next.photo_id, as, tags)) delete next.photo_id
    if (next.back_photo_id && !photoInVersion(next.back_photo_id, as, tags)) delete next.back_photo_id
    out.cover_choice = next
  }
  return out
}

/** An item as a version has it: hidden photos kept off the page, a restricted item switched off, an audience's own custom page text. */
export function versionItem(
  item: BookItem,
  as: VersionId,
  tags: Map<string, Set<string>>,
  restrictions: Map<string, Set<string>>,
  text?: BookItemAudienceText | null,
): BookItem {
  if (as === MASTER) return item
  const hide = item.photo_ids.some((s) => !s.off && !photoInVersion(s.photo_id, as, tags))
  const own = item.kind === 'custom' && text ? text : null
  const included = item.included && itemInVersion(item.id, as, restrictions)
  if (!hide && !own && included === item.included) return item
  return {
    ...item,
    included,
    photo_ids: hide ? item.photo_ids.map((s) => (s.off || photoInVersion(s.photo_id, as, tags) ? s : { ...s, off: true })) : item.photo_ids,
    ...(own && own.custom_title != null ? { custom_title: own.custom_title } : {}),
    ...(own && own.custom_body != null ? { custom_body: own.custom_body } : {}),
    // A chapter page's own subtitle line (059).
    ...(own && own.custom_subtitle != null && item.chapter_page ? { chapter_page: { ...item.chapter_page, subtitle: own.custom_subtitle } } : {}),
  }
}

/** Nothing to print: no words, no photos, no title (a chapter divider and a milestone always have one). */
export function isEmptyView(v: ItemView): boolean {
  if (v.words > 0 || v.photos.length > 0 || v.milestone) return false
  if (v.custom) return v.item.custom_style !== 'chapter' && !cleanText(v.item.custom_title)
  return !v.heading.title
}

/** The master's later-page picks in force (043), each with the photos of the page it is on. */
export function versionHints(master: Pagination): VersionHints {
  const picks = new Map<string, VersionPick[]>()
  for (const [itemId, state] of master.layoutsByItem) {
    const pages = master.allByItem.get(itemId) ?? []
    for (const pl of state.applied) {
      if (pl.page < 1) continue
      const page = pages.find((p) => (p.seg ?? 0) === pl.seg && p.segPage === pl.page)
      if (!page || page.photoIds.length === 0) continue
      picks.set(itemId, [...(picks.get(itemId) ?? []), { seg: pl.seg, layout: pl.layout, photos: [...page.photoIds] }])
    }
  }
  return { keep: master.autoLayouts, picks }
}

/** Combined days in a version: the days it drops leave the group; a group with one day left prints as usual. */
export function versionCombine(views: ItemView[], dropped: Set<string>): ItemView[] {
  const byId = new Map(views.map((v) => [v.item.id, v]))
  const patch = new Map<string, BookItem['combine']>()
  for (const v of views) {
    const c = v.item.combine
    if (!c || !(c.with?.length ?? 0)) continue
    const rest = c.with.filter((id) => !dropped.has(id))
    if (!dropped.has(v.item.id)) {
      if (rest.length !== c.with.length) patch.set(v.item.id, rest.length ? { ...c, with: rest } : null)
      continue
    }
    // The first day leaves: the next day leads the rest (unless it leads a group of its own).
    patch.set(v.item.id, null)
    const [lead, ...others] = rest
    if (lead && others.length > 0 && !byId.get(lead)?.item.combine) patch.set(lead, { ...c, with: others })
  }
  if (patch.size === 0) return views
  return views.map((v) => (patch.has(v.item.id) ? { ...v, item: { ...v.item, combine: patch.get(v.item.id) ?? null } } : v))
}

export interface MasterParts {
  book: Book
  items: BookItem[]
  views: ItemView[]
  pagination: Pagination
  entryById: Map<string, BookEntry>
  photoById: Map<string, BookPhoto>
  milestoneByEntry: Map<string, BookMilestone>
  bookTrip: BookTrip | null
  fit: FitFn | null
}

/** A page of a version that keeps its layout picked by hand with fewer photos than the master's page (screen only). */
export interface VersionGap {
  /** Photos the master's page has that this version leaves out (the others share the space). */
  missing: number
}

export interface VersionStats {
  /** Printed pages, with the page rule's blanks. */
  pages: number
  /** Photos that print (each once). */
  photos: number
  /** Items that print. */
  items: number
  /** Items the master prints and this version does not (restricted, or nothing left). */
  dropped: number
  /** Pages whose photos changed and whose layout changed with them. */
  reflowed: number
  /** Locked pages printing fewer photos than in the master (the photos share the space). */
  shared: number
}

export interface Version {
  as: VersionId
  name: string
  book: Book
  views: ItemView[]
  pagination: Pagination
  cover: { cover: CoverData; style: CoverStyle }
  stats: VersionStats
  /** Locked pages with photos missing, by page number (the Preview's indicator). */
  gaps: Map<number, VersionGap>
}

/** One version of the book, laid out (see the top of this file). */
export function buildVersion(master: MasterParts, as: VersionId, data: AudienceData): Version {
  const tags = tagsByPhoto(data.photoTags)
  const restrictions = audiencesByItem(data.itemAudiences)
  const texts = new Map(data.itemTexts.filter((t) => t.audience_id === as).map((t) => [t.item_id, t]))
  const book = versionBook(master.book, as, data.audiences, tags)
  const masterById = new Map(master.views.map((v) => [v.item.id, v]))

  let views: ItemView[] = []
  for (const item of master.items) {
    const own = versionItem(item, as, tags, restrictions, texts.get(item.id))
    const entry = own.kind === 'custom' ? customEntry(own) : own.entry_id ? master.entryById.get(own.entry_id) : undefined
    if (entry) views.push(buildItemView(own, entry, book, master.photoById, master.milestoneByEntry))
  }
  views.sort((a, b) => a.item.sort_key - b.item.sort_key || a.entry.entry_date.localeCompare(b.entry.entry_date))

  // Items the version leaves with nothing to print drop out, unless the master prints them empty too.
  views = views.map((v) => {
    const m = masterById.get(v.item.id)
    return v.item.included && isEmptyView(v) && m && !isEmptyView(m) ? { ...v, item: { ...v.item, included: false } } : v
  })
  // Combined days with no text (look 'p'): a day left with no photos leaves its group. It drops out when it has
  // nothing else to print (a day whose photos were all on photo pages that join it), else it prints on its own.
  const leave = new Set<string>()
  const photoGroups = [...master.pagination.combined.values()].filter((g) => g.look === 'p' && g.days.length >= 2)
  if (photoGroups.length > 0) {
    const printed = views.filter((v) => v.item.included)
    const at = new Map(printed.map((v, k) => [v.item.id, k]))
    for (const g of photoGroups) {
      for (const id of g.days) {
        const k = at.get(id)
        if (k == null || unitAt(printed, k).some((u) => u.photos.some((p) => !p.slot.out))) continue
        leave.add(id)
      }
    }
    views = views.map((v) => (leave.has(v.item.id) && isEmptyView(v) ? { ...v, item: { ...v.item, included: false } } : v))
  }
  // A chapter page (059) whose chapter prints nothing in this version drops out.
  if (as !== MASTER && views.some((v) => isChapterPage(v.item))) {
    const on = new Set(views.filter((v) => v.item.included).map((v) => v.item.id))
    const empty = emptyChapters(views.map((v) => v.item), (id) => on.has(id), (id) => !!masterById.get(id)?.item.included)
    if (empty.size) views = views.map((v) => (empty.has(v.item.id) ? { ...v, item: { ...v.item, included: false } } : v))
  }
  const dropped = new Set(views.filter((v) => !v.item.included && masterById.get(v.item.id)?.item.included).map((v) => v.item.id))
  views = versionCombine(views, new Set([...dropped, ...leave]))

  const pagination = paginate(book, views, master.bookTrip, master.fit, as === MASTER ? null : versionHints(master.pagination))
  const cover = buildCoverData(book, views, master.photoById, pagination)
  const { stats, gaps } = compareVersion(master.pagination, pagination, views)
  return { as, name: versionName(as, data.audiences), book, views, pagination, cover, stats: { ...stats, dropped: dropped.size }, gaps }
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

/** What a version changed against the master: photos and pages, pages re-flowed, locked pages sharing their space. */
export function compareVersion(master: Pagination, version: Pagination, views: ItemView[]): { stats: VersionStats; gaps: Map<number, VersionGap> } {
  const masterPageOf = new Map<string, BookPage>()
  for (const p of master.pages) for (const id of p.photoIds) for (const item of p.itemIds) masterPageOf.set(`${item}|${id}`, p)
  let reflowed = 0
  let shared = 0
  const gaps = new Map<number, VersionGap>()
  for (const p of version.pages) {
    if (p.photoIds.length === 0 || p.itemIds.length !== 1 || p.quiet) continue
    const item = p.itemIds[0]
    const m = p.photoIds.map((id) => masterPageOf.get(`${item}|${id}`)).find(Boolean)
    if (!m || sameSet(p.photoIds, m.photoIds)) continue
    if (p.layout !== m.layout) reflowed++
    if (p.locked && p.photoIds.length < m.photoIds.length) {
      shared++
      gaps.set(p.number, { missing: m.photoIds.length - p.photoIds.length })
    }
  }
  return {
    stats: {
      pages: version.pages.length,
      photos: new Set(version.pages.flatMap((p) => p.photoIds)).size,
      items: views.filter((v) => v.item.included).length,
      dropped: 0,
      reflowed,
      shared,
    },
    gaps,
  }
}
