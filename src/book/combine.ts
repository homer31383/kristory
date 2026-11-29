import { format, parse } from 'date-fns'
import type { BookCombine, BookItem } from '../types'
import type { ItemView } from './model'

/**
 * Combined days (051, book_items.combine): consecutive days printed together
 * on one page, each with its own heading and text, stacked as on Two quiet
 * days. Made by hand in the preview panel's "Days on this page" (Review's
 * "Combine these days" opens it). Text only for now: a day with photos waits
 * for the photo layout.
 *
 * The group is stored on its first day's row (the lead): `combine.with`
 * lists the days after it. It prints as a run: the lead, then each listed
 * day that still follows it in print order and can be combined, up to four.
 * A day moved away, switched off or deleted ends the run there (the lead
 * gets the soft flag "Combined days moved apart"); a run of one prints on
 * its own pages. Text that does not fit continues on more combined pages
 * (the soft flag "Combined days run onto N pages" until Keep 2 pages).
 *
 * Every change here is a list of rows to write (`CombinePatch`), with what
 * each row held before, so Undo writes the befores back. Only book_items is
 * written; the journal never.
 */

export const MAX_COMBINED_DAYS = 4

/** What paginate() worked out for a group, by its lead. */
export interface CombinedGroup {
  lead: string
  /** The days that print together, in print order, the lead first; a single day prints on its own. */
  days: string[]
  /** Listed days that do not follow the lead now (moved, switched off, deleted, or one that cannot be combined). */
  apart: string[]
  /** Pages the days print on (0 when they are not combined). */
  pages: number
  /** True when the text runs past the first page. */
  overflow: boolean
  /** When it overflows: how many of the first days fit on one page (2 or more), else null. */
  fitsFirst: number | null
}

/** Why this day cannot be on a combined page, or null when it can. */
export function combineBlock(v: Pick<ItemView, 'custom' | 'milestone' | 'photos' | 'item'>): string | null {
  if (v.custom && v.item.custom_style === 'chapter') return 'A chapter divider keeps its own page.'
  if (v.milestone) return 'A milestone keeps its own page.'
  if (v.photos.length > 0) return 'This day has photos. Days with photos can be combined once the photo layout is added.'
  return null
}

/** A day with page breaks (044) can only be the last day of a combined page: its text after the first break follows on its own pages. */
export const hasPageBreaks = (item: Pick<BookItem, 'page_breaks'>): boolean => (item.page_breaks?.length ?? 0) > 0

/**
 * The trip each item prints in, in print order: an entry's own trip, a
 * custom page whatever is around it (the trip in force before it). A trip
 * opener prints where this changes (range books), and never inside a combined page.
 */
export function tripsInForce(list: ItemView[]): Map<string, string | null> {
  const out = new Map<string, string | null>()
  let current: string | null = null
  for (const v of list) {
    if (!v.custom) current = v.trip?.id ?? null
    out.set(v.item.id, current)
  }
  return out
}

/**
 * The days a group leading at `list[i]` prints with (`list`: the printed
 * items in print order): the lead, then each listed day that follows it,
 * while each can be combined, stays in the same trip, and the day before it
 * has no page breaks; four at most. A lead that cannot be combined prints alone.
 */
export function runFrom(list: ItemView[], i: number, sameTrip: (a: ItemView, b: ItemView) => boolean): ItemView[] {
  const lead = list[i]
  const listed = lead.item.combine?.with ?? []
  const run = [lead]
  if (listed.length === 0 || combineBlock(lead)) return run
  for (let j = i + 1; j < list.length && run.length < MAX_COMBINED_DAYS; j++) {
    if (hasPageBreaks(run[run.length - 1].item)) break
    const n = list[j]
    if (!listed.includes(n.item.id) || combineBlock(n) || !sameTrip(lead, n)) break
    run.push(n)
  }
  return run
}

/** A day's short name: its title (custom pages, book-only titles) or its date, "Jul 1". */
export function dayName(v: Pick<ItemView, 'custom' | 'item' | 'entry' | 'heading'>): string {
  const title = v.custom ? v.item.custom_title?.trim() : v.heading?.title?.trim()
  if (title) return title
  const d = v.entry?.entry_date
  return d ? format(parse(d, 'yyyy-MM-dd', new Date()), 'MMM d') : 'Untitled page'
}

/** Names in a sentence: "Jul 1", "Jul 1 and Jul 2", "Jul 1, Jul 2 and Jul 3". */
export function namesText(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * Whether these days (item ids, in any order) can go on one page now, and
 * in what order: `printed` is every printed item in print order. Null
 * reason: they can.
 */
export function checkDays(printed: ItemView[], ids: string[], tripBook: boolean): { ok: boolean; reason: string | null; ordered: ItemView[] } {
  const at = new Map(printed.map((v, k) => [v.item.id, k]))
  const ordered = ids
    .map((id) => printed[at.get(id) ?? -1])
    .filter((v): v is ItemView => !!v)
    .sort((a, b) => (at.get(a.item.id) ?? 0) - (at.get(b.item.id) ?? 0))
  const no = (reason: string) => ({ ok: false, reason, ordered })
  if (ordered.length < ids.length) return no('Only days that print can be combined.')
  if (ordered.length < 2 || ordered.length > MAX_COMBINED_DAYS) return no(`Pick 2 to ${MAX_COMBINED_DAYS} days.`)
  const first = at.get(ordered[0].item.id) ?? 0
  if (ordered.some((v, k) => at.get(v.item.id) !== first + k)) return no('Pick days that follow each other in the book.')
  for (const v of ordered) {
    const why = combineBlock(v)
    if (why) return no(`${dayName(v)}: ${why}`)
  }
  const broken = ordered.slice(0, -1).find((v) => hasPageBreaks(v.item))
  if (broken) return no(`${dayName(broken)} has page breaks. Only the last day on a combined page can have them.`)
  if (!tripBook) {
    const trips = tripsInForce(printed)
    const t = trips.get(ordered[0].item.id)
    const other = ordered.find((v) => trips.get(v.item.id) !== t)
    if (other) return no(`${dayName(other)} is in another trip.`)
  }
  return { ok: true, reason: null, ordered }
}

/** One row to write: its `combine` before and after. */
export interface CombinePatch {
  id: string
  before: BookCombine | null
  after: BookCombine | null
}

const combineOf = (items: Pick<BookItem, 'id' | 'combine'>[], id: string): BookCombine | null => items.find((i) => i.id === id)?.combine ?? null
const patch = (items: Pick<BookItem, 'id' | 'combine'>[], id: string, after: BookCombine | null): CombinePatch => ({ id, before: combineOf(items, id), after })
/** A group of these days (the first leads), keeping the lead's other choices; a new set of days asks again about running on. */
function group(days: string[], keep?: BookCombine | null): BookCombine | null {
  if (days.length < 2) return null
  const next: BookCombine = { ...(keep ?? {}), with: days.slice(1) }
  delete next.overflow
  return next
}

/**
 * Combines these days (ids in print order, 2 to 4): the first leads them.
 * Another group that lists one of them gives it up (and is cleared when
 * none is left); a day among them that led a group leads nothing now.
 * Written in this order, the new lead last.
 */
export function combinePatches(items: Pick<BookItem, 'id' | 'combine'>[], ids: string[]): CombinePatch[] {
  const set = new Set(ids)
  const out: CombinePatch[] = []
  for (const it of items) {
    if (set.has(it.id) || !it.combine) continue
    const left = (it.combine.with ?? []).filter((x) => !set.has(x))
    if (left.length !== (it.combine.with ?? []).length) out.push(patch(items, it.id, group([it.id, ...left], it.combine)))
  }
  for (const id of ids.slice(1)) if (combineOf(items, id)) out.push(patch(items, id, null))
  out.push(patch(items, ids[0], group(ids, combineOf(items, ids[0]))))
  return out
}

/** Separate days: the lead leads nothing; every day prints on its own pages again. */
export function separatePatches(items: Pick<BookItem, 'id' | 'combine'>[], lead: string): CombinePatch[] {
  return [patch(items, lead, null)]
}

/** Keep the rest combined: the group lists only the days that print with it now. */
export function keepRestPatches(items: Pick<BookItem, 'id' | 'combine'>[], days: string[]): CombinePatch[] {
  return [patch(items, days[0], group(days, combineOf(items, days[0])))]
}

/** Keep 2 pages: the text runs on by choice; the flag goes. */
export function keepPagesPatches(items: Pick<BookItem, 'id' | 'combine'>[], lead: string): CombinePatch[] {
  const c = combineOf(items, lead)
  return c ? [patch(items, lead, { ...c, overflow: 'continue' })] : []
}

/**
 * Splits a group after its first `k` days: those stay with the lead, the
 * rest get the next day as their lead (a single day on either side prints
 * on its own). The new lead is written first.
 */
export function splitPatches(items: Pick<BookItem, 'id' | 'combine'>[], days: string[], k: number): CombinePatch[] {
  const first = days.slice(0, k)
  const rest = days.slice(k)
  return [patch(items, rest[0], group(rest)), patch(items, first[0], group(first, combineOf(items, first[0])))]
}

/** Takes the first or the last day off the page (two days: the same as Separate days). */
export function takeOffPatches(items: Pick<BookItem, 'id' | 'combine'>[], days: string[], id: string): CombinePatch[] {
  if (days.length <= 2) return separatePatches(items, days[0])
  if (id === days[0]) return [patch(items, days[1], group(days.slice(1))), patch(items, days[0], null)]
  return [patch(items, days[0], group(days.filter((d) => d !== id), combineOf(items, days[0])))]
}

/** The writes that undo patches: each row's before, in reverse order. */
export const undoPatches = (list: CombinePatch[]): CombinePatch[] =>
  [...list].reverse().map((p) => ({ id: p.id, before: p.after, after: p.before }))

/** Items with the patches applied (for a preview of the whole book). */
export function withPatches<T extends Pick<BookItem, 'id' | 'combine'>>(items: T[], list: CombinePatch[]): T[] {
  const by = new Map(list.map((p) => [p.id, p.after]))
  return items.map((i) => (by.has(i.id) ? { ...i, combine: by.get(i.id) ?? null } : i))
}

/**
 * Duplicate book (src/book/itemWrites.ts): a copied group lists the copied
 * days (ids mapped); chosen photos for the photo layout to come keep their
 * items and book photos mapped too.
 */
export function remapCombine(c: BookCombine | null | undefined, itemId: (id: string) => string, photoId: (id: string) => string): BookCombine | null {
  if (!c) return null
  return {
    ...c,
    with: (c.with ?? []).map(itemId),
    ...(c.photos ? { photos: c.photos.map((p) => ({ item: itemId(p.item), photo: photoId(p.photo) })) } : {}),
  }
}

/** The group a day prints in, if any: its lead's record (the day may be the lead). */
export function groupOf(groups: Map<string, CombinedGroup> | undefined, itemId: string): CombinedGroup | null {
  if (!groups) return null
  const own = groups.get(itemId)
  if (own) return own
  for (const g of groups.values()) if (g.days.includes(itemId)) return g
  return null
}
