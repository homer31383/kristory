import { format, parse } from 'date-fns'
import type { BookCombine, BookItem } from '../types'
import type { ItemView } from './model'
import { isPhotoPage } from './photoPages'
import { MAX_B_DAYS } from './combinedLook'

/**
 * Combined days (051, book_items.combine): consecutive days printed together
 * on one page, each with its own heading and text. Made by hand in the
 * preview panel's "Days on this page" (Review's "Combine these days" opens
 * it).
 *
 * The group is stored on its first day's row (the lead): `combine.with`
 * lists the days after it. It prints as a run: the lead, then each listed
 * day that still follows it in print order and can be combined, up to four.
 * A day moved away, switched off or deleted ends the run there (the lead
 * gets the soft flag "Combined days moved apart"); a run of one prints on
 * its own pages. Text that does not fit continues on more combined pages
 * (the soft flag "Combined days run onto N pages" until Keep 2 pages).
 *
 * Photos (Stage 2, 2026-11-29; combinedLook.ts for how the page prints): a
 * day is its item plus the photo pages right after it dated the same day
 * (no title, no words: an import's pages), which join it without being
 * listed and print no heading of their own (`unitAt()`). The page's photos
 * come from the days' printed photos, before any page break: by default
 * each day's first photo, then each day's second and so on until the band
 * holds one photo a day (3 at most for two or three days, 4 for four days);
 * `combine.photos` holds a choice made by hand (an empty list: no photos).
 * Style B (`combine.layout` 'b', three days at most) gives each day a row
 * with one photo. The days' other photos print on photo pages after the
 * combined page, or stay off while the days are combined (`combine.rest`
 * 'off').
 *
 * Every change here is a list of rows to write (`CombinePatch`), with what
 * each row held before, so Undo writes the befores back. Only book_items is
 * written; the journal never.
 */

export const MAX_COMBINED_DAYS = 4

/** A photo on a combined page: the day's item it belongs to and its photo id (journal id or b:<book photo id>). */
export interface CombinedPhoto {
  item: string
  photo: string
}

/** What paginate() worked out for a group, by its lead. */
export interface CombinedGroup {
  lead: string
  /** The days that print together, in print order, the lead first; a single day prints on its own. */
  days: string[]
  /** Every item on the combined page: the days and the photo pages that join them, in print order. */
  members: string[]
  /** Listed days that do not follow the lead now (moved, switched off, deleted, or one that cannot be combined). */
  apart: string[]
  /** Pages the days print on (0 when they are not combined). */
  pages: number
  /** True when the text runs past the first page. */
  overflow: boolean
  /** When it overflows: how many of the first days fit on one page (2 or more), else null. */
  fitsFirst: number | null
  /** The look it prints with ('b' only for three days or fewer; 'p' when no day has text: each day under its own heading). */
  look: 'a' | 'b' | 'p'
  /** The photos on the combined page, in print order (look 'p': every page of the days). */
  photos: CombinedPhoto[]
  /** Each day's photos that can go on the page (its printed photos before any page break), in order. */
  pools: { day: string; photos: CombinedPhoto[] }[]
  /** How many photos the page holds at most. */
  cap: number
  /** True when the photos are picked automatically (no choice by hand, or none of those photos is left). */
  auto: boolean
  /** The days' other photos: on photo pages after the combined page, or left off. */
  rest: 'page' | 'off'
  /** How many of the days' photos are not on the combined page (printed after it, or left off). */
  restCount: number
  /** Look 'p': how many photos continue on pages after the first. */
  carried: number
}

/** A group that prints nothing together (its lead does not print, or no listed day follows it). */
export const apartGroup = (lead: string, apart: string[], days: string[] = []): CombinedGroup => ({
  lead,
  days,
  members: days,
  apart,
  pages: 0,
  overflow: false,
  fitsFirst: null,
  look: 'a',
  photos: [],
  pools: [],
  cap: 0,
  auto: true,
  rest: 'page',
  restCount: 0,
  carried: 0,
})

/** Why this day cannot be on a combined page, or null when it can. */
export function combineBlock(v: Pick<ItemView, 'custom' | 'milestone' | 'item'>): string | null {
  if (v.custom && v.item.custom_style === 'chapter') return 'A chapter divider keeps its own page.'
  if (v.milestone) return 'A milestone keeps its own page.'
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
 * Whether `v`, printed right after `prev`, joins prev's day on a combined
 * page: a photo page (a custom page with no title and no words) with photos,
 * dated the same day, that leads no group of its own.
 */
export function joinsDay(prev: Pick<ItemView, 'entry'>, v: Pick<ItemView, 'custom' | 'item' | 'photos' | 'entry'>): boolean {
  const day = prev.entry?.entry_date
  return v.custom && isPhotoPage(v.item) && v.photos.length > 0 && !v.item.combine?.with?.length && !!day && v.entry?.entry_date === day
}

/** The day that starts at list[i] on a combined page: it, then the photo pages after it that join it. */
export function unitAt(list: ItemView[], i: number): ItemView[] {
  const out = [list[i]]
  for (let j = i + 1; j < list.length && joinsDay(list[j - 1], list[j]); j++) out.push(list[j])
  return out
}

/** Where the day that list[i] belongs to starts (a photo page that joins the day before it belongs to that day). */
export function dayStart(list: ItemView[], i: number): number {
  let k = i
  while (k > 0 && joinsDay(list[k - 1], list[k])) k--
  return k
}

/**
 * The days a group leading at `list[i]` prints with (`list`: the printed
 * items in print order), each with the photo pages that join it: the lead,
 * then each listed day that follows it, while each can be combined, stays
 * in the same trip, and the day before it has no page breaks; four at most.
 * A lead that cannot be combined prints alone.
 */
export function runFrom(list: ItemView[], i: number, sameTrip: (a: ItemView, b: ItemView) => boolean): ItemView[][] {
  const lead = list[i]
  const listed = lead.item.combine?.with ?? []
  const first = unitAt(list, i)
  const run = [first]
  if (listed.length === 0 || combineBlock(lead)) return run
  let j = i + first.length
  while (j < list.length && run.length < MAX_COMBINED_DAYS) {
    if (hasPageBreaks(run[run.length - 1][0].item)) break
    const n = list[j]
    if (!listed.includes(n.item.id) || combineBlock(n) || !sameTrip(lead, n)) break
    const unit = unitAt(list, j)
    run.push(unit)
    j += unit.length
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
 * in what order: `printed` is every printed item in print order. A photo
 * page that joins a day stands for that day. Null reason: they can.
 * `ordered` is each day's first item (what `combine.with` lists).
 */
export function checkDays(printed: ItemView[], ids: string[], tripBook: boolean): { ok: boolean; reason: string | null; ordered: ItemView[] } {
  const at = new Map(printed.map((v, k) => [v.item.id, k]))
  const known = ids.filter((id) => at.has(id))
  const starts = [...new Set(known.map((id) => dayStart(printed, at.get(id)!)))].sort((a, b) => a - b)
  const units = starts.map((k) => unitAt(printed, k))
  const ordered = units.map((u) => u[0])
  const no = (reason: string) => ({ ok: false, reason, ordered })
  if (known.length < ids.length) return no('Only days that print can be combined.')
  if (units.length < 2 || units.length > MAX_COMBINED_DAYS) return no(`Pick 2 to ${MAX_COMBINED_DAYS} days.`)
  if (starts.some((st, k) => k > 0 && st !== starts[k - 1] + units[k - 1].length)) return no('Pick days that follow each other in the book.')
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
  // Days with no text print one photo page, each day under its own heading: every day needs a photo.
  if (units.every((u) => u.every((v) => v.words === 0))) {
    const bare = units.find((u) => !u.some((v) => v.photos.some((p) => !p.slot.out)))
    if (bare) return no(`${dayName(bare[0])} has no words and no photos.`)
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

/** The page's look: 'a' (the photo band, the default, stored as no key) or 'b' (a row per day, three days at most). */
export function lookPatches(items: Pick<BookItem, 'id' | 'combine'>[], lead: string, look: 'a' | 'b'): CombinePatch[] {
  const c = combineOf(items, lead)
  if (!c) return []
  const next: BookCombine = { ...c }
  if (look === 'b') next.layout = 'b'
  else delete next.layout
  return [patch(items, lead, next)]
}

/** The page's photos picked by hand (in print order), or null: automatic again. An empty list prints no photos. */
export function photosPatches(items: Pick<BookItem, 'id' | 'combine'>[], lead: string, photos: CombinedPhoto[] | null): CombinePatch[] {
  const c = combineOf(items, lead)
  if (!c) return []
  const next: BookCombine = { ...c }
  if (photos) next.photos = photos
  else delete next.photos
  return [patch(items, lead, next)]
}

/** Where the days' other photos go: 'page' (photo pages after the combined page, the default, stored as no key) or 'off'. */
export function restPatches(items: Pick<BookItem, 'id' | 'combine'>[], lead: string, rest: 'page' | 'off'): CombinePatch[] {
  const c = combineOf(items, lead)
  if (!c) return []
  const next: BookCombine = { ...c }
  if (rest === 'off') next.rest = 'off'
  else delete next.rest
  return [patch(items, lead, next)]
}

/**
 * Tapping a photo in the chooser: style A adds it (in the days' order) or
 * takes it off, up to `cap`; style B makes it its day's photo (tapped
 * again, the day has none). Starts from the page as it prints now.
 */
export function togglePhoto(group: Pick<CombinedGroup, 'photos' | 'pools' | 'cap' | 'look'>, pick: CombinedPhoto): CombinedPhoto[] {
  const same = (a: CombinedPhoto, b: CombinedPhoto) => a.item === b.item && a.photo === b.photo
  const on = group.photos.some((p) => same(p, pick))
  const order = group.pools.flatMap((d) => d.photos)
  const rank = (p: CombinedPhoto) => order.findIndex((x) => same(x, p))
  if (group.look === 'b') {
    const day = group.pools.find((d) => d.photos.some((p) => same(p, pick)))
    const others = group.photos.filter((p) => !day?.photos.some((x) => same(x, p)))
    return (on ? others : [...others, pick]).sort((a, b) => rank(a) - rank(b))
  }
  if (on) return group.photos.filter((p) => !same(p, pick))
  if (group.photos.length >= group.cap) return group.photos
  return [...group.photos, pick].sort((a, b) => rank(a) - rank(b))
}

/** Whether style B can be chosen for a group of this many days. */
export const canUseB = (days: number): boolean => days <= MAX_B_DAYS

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
 * days (ids mapped); the photos picked by hand keep their items and book
 * photos mapped too. The look and the other photos' choice copy as they are.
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
  for (const g of groups.values()) if (g.days.includes(itemId) || g.members.includes(itemId)) return g
  return null
}
