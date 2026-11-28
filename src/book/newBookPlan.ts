import type { Book } from '../types'
import type { PlanGroup, PlanPhoto } from './importPlan'
import { chunkBalanced } from './photoPages'

/**
 * Where imported photos go, the pure part. Import into an existing book
 * puts every day on its own photo pages. A new book made with photos (the
 * combined start on /book) also knows its dates and the journal entries it
 * drafts: photos taken on a day that has a drafted entry join that entry's
 * page (as "Add journal entries" moves photos in), unless that day is set
 * to its own pages; photos taken outside the dates go to the Undated pile,
 * onto their own day, or nowhere, as chosen. No browser or network calls
 * here, so it can be checked in Node.
 */

/** Where a group of photos (one day, or one part of a day split at a time gap) goes. */
export type GroupFate = { kind: 'pages' } | { kind: 'attach'; entryId: string } | { kind: 'tray' } | { kind: 'skip' }

/** What to do with photos taken outside a new book's dates. */
export type OutsideChoice = 'include' | 'tray' | 'skip'

/** Outside the dates, a photo goes to the Undated pile unless told otherwise: nothing is lost, nothing prints. */
export const OUTSIDE_DEFAULT: OutsideChoice = 'tray'

export const OUTSIDE_LABEL: Record<OutsideChoice, string> = {
  include: 'Include on its day',
  tray: 'Undated pile',
  skip: 'Skip',
}

export interface DateRange {
  from: string | null
  to: string | null
}

/** Whether a "yyyy-MM-dd" day is inside the range; a missing end is open. */
export function inRange(day: string, r: DateRange): boolean {
  return (!r.from || day >= r.from) && (!r.to || day <= r.to)
}

export interface NewBookChoices {
  range: DateRange
  /** The journal entries the new book drafts, entry id by day; null when it starts with none. */
  entryByDay: Map<string, string> | null
  /** Days set to their own pages instead of joining that day's journal entry. */
  ownPages: Set<string>
  /** Outside the dates: the choice per day, for every part of that day (missing: OUTSIDE_DEFAULT). */
  outside: Record<string, OutsideChoice>
  /** Groups unticked in the plan (inside the dates). */
  off: Set<string>
}

/** Where a group of a new book's photos goes. */
export function newBookFate(g: { key: string; day: string }, c: NewBookChoices): GroupFate {
  if (!inRange(g.day, c.range)) {
    const choice = c.outside[g.day] ?? OUTSIDE_DEFAULT
    return choice === 'include' ? { kind: 'pages' } : choice === 'tray' ? { kind: 'tray' } : { kind: 'skip' }
  }
  if (c.off.has(g.key)) return { kind: 'skip' }
  const entryId = c.entryByDay?.get(g.day)
  return entryId && !c.ownPages.has(g.day) ? { kind: 'attach', entryId } : { kind: 'pages' }
}

/** Import into an existing book: every ticked day on its own pages. */
export function bookFate(off: Set<string>): (g: { key: string }) => GroupFate {
  return (g) => (off.has(g.key) ? { kind: 'skip' } : { kind: 'pages' })
}

export const TRAY = 'tray'

export interface PlannedPage<P> {
  key: string
  day: string
  photos: P[]
}

export interface PlannedAttach<P> {
  entryId: string
  day: string
  photos: P[]
}

export interface ImportPlan<P> {
  /** Photo pages in date order (Photos per page splits each group). */
  pages: PlannedPage<P>[]
  /** Photos joining a journal entry's page, one per entry (the parts of a split day together). */
  attach: PlannedAttach<P>[]
  /** The Undated pile: the book's photo tray. */
  tray: P[]
  /** Every photo to upload. */
  photos: P[]
}

/**
 * What will be imported. Each group takes the undated photos given to it
 * and follows its fate: pages (split by Photos per page), a journal entry's
 * page (Photos per page does not apply: the entry lays out its photos as it
 * always does), the tray, or nothing. Undated photos left in the tray go to
 * the tray. `take` is whether a photo uploads at all (new, not skipped).
 */
export function planImport<P extends PlanPhoto>(o: {
  groups: PlanGroup<P>[]
  undated: P[]
  take: (p: P) => boolean
  /** The group key an undated photo is given, or TRAY. */
  assignOf: (key: string) => string
  perPage: number | null
  fate: (g: PlanGroup<P>) => GroupFate
}): ImportPlan<P> {
  const pages: PlannedPage<P>[] = []
  const attach = new Map<string, PlannedAttach<P>>()
  const trayFromGroups: P[] = []
  for (const g of o.groups) {
    const fate = o.fate(g)
    if (fate.kind === 'skip') continue
    const photos = [...g.photos, ...o.undated.filter((u) => o.assignOf(u.key) === g.key)].filter(o.take)
    if (photos.length === 0) continue
    if (fate.kind === 'tray') trayFromGroups.push(...photos)
    else if (fate.kind === 'attach') {
      const a = attach.get(fate.entryId) ?? { entryId: fate.entryId, day: g.day, photos: [] }
      a.photos.push(...photos)
      attach.set(fate.entryId, a)
    } else if (o.perPage) {
      // Photos per page: each group split in capture order into even pages (7 at 3: 3, 2, 2).
      chunkBalanced(photos, o.perPage).forEach((part, i) => pages.push({ key: `${g.key}~${i + 1}`, day: g.day, photos: part }))
    } else pages.push({ key: g.key, day: g.day, photos })
  }
  const tray = [...o.undated.filter((u) => o.take(u) && o.assignOf(u.key) === TRAY), ...trayFromGroups]
  const attached = [...attach.values()]
  return { pages, attach: attached, tray, photos: [...attached.flatMap((a) => a.photos), ...pages.flatMap((p) => p.photos), ...tray] }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Where the photos go, in words: "12 to 3 journal entries' pages, 20 on 8 photo pages, 8 to the photo tray". */
function whereLine(c: { attached: number; entries: number; pagePhotos: number; pages: number; tray: number }, done: boolean): string {
  return [
    c.attached ? `${c.attached} ${done ? 'into' : 'to'} ${c.entries === 1 ? "a journal entry's page" : `${c.entries} journal entries' pages`}` : '',
    c.pagePhotos ? `${c.pagePhotos} on ${plural(c.pages, 'photo page', 'photo pages')}` : '',
    c.tray ? `${c.tray} ${done ? 'in' : 'to'} the photo tray` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** The new book's plan line: "Adds 40 photos: 12 to 3 journal entries' pages, 20 on 8 photo pages, 8 to the photo tray." */
export function newBookPlanLine(c: { attached: number; entries: number; pagePhotos: number; pages: number; tray: number; twice: number }): string {
  const total = c.attached + c.pagePhotos + c.tray
  let s = total === 0 ? 'Makes the book with no photos.' : `Adds ${plural(total, 'photo', 'photos')}: ${whereLine(c, false)}.`
  if (c.twice) s += ` ${c.twice} picked twice, added once.`
  return s
}

/** The new book's summary line, after the import. */
export function newBookDoneLine(c: { attached: number; entries: number; pagePhotos: number; pages: number; tray: number; twice: number; cancelled: boolean }): string {
  const total = c.attached + c.pagePhotos + c.tray
  const where = total ? `: ${whereLine(c, true)}` : ''
  let s = c.cancelled
    ? `Cancelled. ${plural(total, 'photo was', 'photos were')} imported before you stopped${where}.`
    : total === 0
    ? 'The book is made. No photos were imported.'
    : `The book is made. Imported ${plural(total, 'photo', 'photos')}${where}.`
  if (c.twice) s += ` ${c.twice} picked twice, added once.`
  return s
}

/**
 * Book settings: a book that started with no journal entries and no dates
 * switches to including them when it first gets a date range, unless the
 * Include or None choice was touched. Nothing else ever switches it.
 */
export function switchesToInclude(book: Pick<Book, 'entry_source' | 'date_from' | 'date_to' | 'trip_id'>, touched: boolean, rangeSet: boolean): boolean {
  return book.entry_source === 'none' && !book.date_from && !book.date_to && !book.trip_id && !touched && rangeSet
}
