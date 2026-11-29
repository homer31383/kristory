import type { Book } from '../types'
import type { PlanGroup, PlanPhoto } from './importPlan'
import { chunkBalanced } from './photoPages'

/**
 * Where imported photos go, the pure part, for a new book made with photos
 * (the combined start on /book), an import into an existing book and
 * Place tray photos on their days. The book's dates only pick journal
 * entries: every dated photo goes on a page by its own capture day, inside
 * the dates or not. A photo taken on a day with a journal entry in the book
 * joins that entry's page (as "Add journal entries" moves photos in) when
 * the day is set to (by default when the entry prints); otherwise it gets
 * photo pages of its own. Days outside the dates can also go to the Undated
 * pile (the photo tray) or be skipped. No browser or network calls here, so
 * it can be checked in Node.
 */

/** Where a group of photos (one day, or one part of a day split at a time gap) goes. */
export type GroupFate = { kind: 'pages' } | { kind: 'attach'; entryId: string } | { kind: 'tray' } | { kind: 'skip' }

/** What to do with photos taken outside the book's dates. */
export type OutsideChoice = 'include' | 'tray' | 'skip'

/** The dates only pick journal entries: a photo taken outside them is included on its day unless told otherwise. */
export const OUTSIDE_DEFAULT: OutsideChoice = 'include'

/** What the plan screen says whenever the book has dates. */
export const RANGE_NOTE = 'The date range applies to journal entries only. All photos are included.'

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

/** A journal entry on a day: its journal entry id, and whether it prints in the book (a new book's drafts always do). */
export interface DayEntry {
  id: string
  included: boolean
}

export interface ImportChoices {
  range: DateRange
  /** The journal entries in the book (or that a new book drafts), by day; null when there are none to join. */
  entryByDay: Map<string, DayEntry> | null
  /** "Journal entry on this day: add these photos to it", set by hand per day (missing: on when the entry prints). */
  join: Record<string, boolean>
  /** Outside the dates: the choice per day, for every part of that day (missing: OUTSIDE_DEFAULT). */
  outside: Record<string, OutsideChoice>
  /** Groups unticked in the plan (inside the dates). */
  off: Set<string>
}

/** Whether a day's photos join its journal entry: as set, else on when the entry prints (turning it on includes a skipped entry again). */
export function joinsEntry(day: string, c: Pick<ImportChoices, 'entryByDay' | 'join'>): boolean {
  const e = c.entryByDay?.get(day)
  return !!e && (c.join[day] ?? e.included)
}

/** Where a group of imported photos goes. */
export function importFate(g: { key: string; day: string }, c: ImportChoices): GroupFate {
  if (!inRange(g.day, c.range)) {
    const choice = c.outside[g.day] ?? OUTSIDE_DEFAULT
    if (choice === 'tray') return { kind: 'tray' }
    if (choice === 'skip') return { kind: 'skip' }
  } else if (c.off.has(g.key)) return { kind: 'skip' }
  const e = c.entryByDay?.get(g.day)
  return e && joinsEntry(g.day, c) ? { kind: 'attach', entryId: e.id } : { kind: 'pages' }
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
export function whereLine(c: { attached: number; entries: number; pagePhotos: number; pages: number; tray: number }, done: boolean): string {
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
