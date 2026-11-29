import type { BookItem, BookPhotoSlot } from '../types'
import { sectionPlainText } from './text'
import type { BookPage } from './paginate'

/**
 * Photo pages: which of an item's pages each photo prints on, kept on the
 * slots in book_items.photo_ids (`page`, `full`), so no other column changes
 * and Duplicate book, realtime and last save wins work as for any photo edit.
 *
 * - Automatic (no slot has `page`): paginate() puts as many photos on the
 *   first page as its layout holds and the rest on photo pages of up to 4.
 * - By hand (any slot has `page`): page 0 is the item's first page (with the
 *   start of the text); 1, 2, ... are photo pages after the text, in order.
 *   A slot without `page` counts as 0. A page with one `full` photo prints
 *   as a full photo.
 *
 * The first edit (split, merge, move, make full page, split from the layout
 * picker) turns an automatic item into one placed by hand, from where its
 * photos print now (materialize()), so nothing jumps.
 *
 * A photo kept off the page (`off`, Remove from this page) is on no page:
 * every function here leaves it out of the pages and their numbers, and
 * keeps its `page` as where it was: renumbered with its page, or, when that
 * page went, a place between pages (count of pages before it + 0.5), so Put
 * back makes that page again (src/book/removePhoto.ts).
 */

export const pageOf = (s: BookPhotoSlot): number => s.page ?? 0

/** Kept with the item but not on a page (Remove from this page). */
export const isOff = (s: BookPhotoSlot): boolean => !!s.off

/** The slots that print (not kept off the page). */
export const onSlots = (slots: BookPhotoSlot[]): BookPhotoSlot[] => slots.filter((s) => !s.off)

export function isPlacedByHand(slots: BookPhotoSlot[]): boolean {
  return slots.some((s) => !s.off && s.page != null)
}

export interface PhotoGroup {
  index: number
  slots: BookPhotoSlot[]
}

/** Slots by photo page, in page order (slot order inside a page). Page 0 is always listed. */
export function slotGroups(slots: BookPhotoSlot[]): PhotoGroup[] {
  const by = new Map<number, BookPhotoSlot[]>([[0, []]])
  for (const s of onSlots(slots)) {
    const k = pageOf(s)
    by.set(k, [...(by.get(k) ?? []), s])
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([index, list]) => ({ index, slots: list }))
}

/**
 * Page numbers renumbered 0, 1, 2 ... (page 0 stays 0 even when empty).
 * A photo kept off the page follows its page, or, when no photo is left on
 * that page, keeps its place between the pages around it.
 */
export function normalize(slots: BookPhotoSlot[]): BookPhotoSlot[] {
  const later = [...new Set(onSlots(slots).map(pageOf).filter((k) => k !== 0))].sort((a, b) => a - b)
  const to = new Map(later.map((k, i) => [k, i + 1]))
  const offPage = (k: number) => (k === 0 ? 0 : to.get(k) ?? later.filter((x) => x < k).length + 0.5)
  return slots.map((s) => {
    const page = s.off ? offPage(pageOf(s)) : pageOf(s) === 0 ? 0 : to.get(pageOf(s))!
    const out: BookPhotoSlot = { ...s, page }
    if (!out.full) delete out.full
    return out
  })
}

/**
 * Slots placed by hand from where they print now: photos on the item's
 * first page get 0, each later page with photos the next number. `pages` are
 * the item's pages in order (itemPages()). Slots already placed by hand are
 * returned as they are.
 */
export function materialize(slots: BookPhotoSlot[], pages: BookPage[]): BookPhotoSlot[] {
  if (isPlacedByHand(slots)) return slots
  const at = new Map<string, number>()
  pages[0]?.photoIds.forEach((id) => at.set(id, 0))
  let k = 0
  for (const p of pages.slice(1)) {
    if (p.photoIds.length === 0) continue
    k++
    for (const id of p.photoIds) if (!at.has(id)) at.set(id, k)
  }
  // A photo kept off the page keeps its place (none: the first page).
  return slots.map((s) => (s.off ? { ...s, page: s.page ?? 0 } : { ...s, page: at.get(s.photo_id) ?? 0 }))
}

const indexOf = (slots: BookPhotoSlot[], photoId: string) => slots.findIndex((s) => s.photo_id === photoId)

/** "Keep my order" (053) on or off for the photos `ids` (one page's): the mark on every one of them, or on none. */
export function withKeepOrder(slots: BookPhotoSlot[], ids: string[], on: boolean): BookPhotoSlot[] {
  const set = new Set(ids)
  return slots.map((s) => {
    if (!set.has(s.photo_id)) return s
    const next = { ...s }
    if (on) next.keep_order = true
    else delete next.keep_order
    return next
  })
}

/**
 * A page's photo ids in the stored order of `slots`. A page that "Arrange
 * photos to fit" (053) laid out prints them in another order; every edit
 * that splits or moves photos works on the stored order.
 */
export function storedOrder(ids: string[], slots: BookPhotoSlot[]): string[] {
  const at = (id: string) => {
    const k = indexOf(slots, id)
    return k < 0 ? Infinity : k
  }
  return [...ids].sort((a, b) => at(a) - at(b))
}

/**
 * The photo pages (page numbers of `placed`, slots placed by hand) whose page
 * is left out of the book (050): a photo page marked `out`, or a first page
 * left out with its text. Moves and merges pass over them, so a photo never
 * lands on a page that does not print. `pages` are the part's pages in
 * order, printed and left out.
 */
export function leftOutGroups(placed: BookPhotoSlot[], pages: BookPage[]): Set<number> {
  const out = new Set<number>()
  for (const s of placed) if (s.out && !s.off) out.add(pageOf(s))
  for (const p of pages) {
    if (!p.leftOut) continue
    for (const id of p.photoIds) {
      const s = placed.find((x) => x.photo_id === id)
      if (s) out.add(pageOf(s))
    }
  }
  return out
}

/** A new page just after page g, before normalize(): .25, never the .5 of a place kept for a photo off the page. */
const NEW_PAGE = 0.25

/** The photo on a page of its own just after its current page, printed full. */
export function makeFullPage(slots: BookPhotoSlot[], photoId: string): BookPhotoSlot[] | null {
  const i = indexOf(slots, photoId)
  if (i < 0) return null
  const g = pageOf(slots[i])
  return normalize(slots.map((s, k) => (k === i ? { ...s, page: g + NEW_PAGE, full: true } : s)))
}

/** This photo and the ones after it on its page move to a new page just after it. */
export function splitAt(slots: BookPhotoSlot[], photoId: string): BookPhotoSlot[] | null {
  const i = indexOf(slots, photoId)
  if (i < 0) return null
  const g = pageOf(slots[i])
  const onPage = slots.map((s, k) => ({ s, k })).filter((x) => !x.s.off && pageOf(x.s) === g)
  const from = onPage.findIndex((x) => x.k === i)
  if (from <= 0) return null
  const moving = new Set(onPage.slice(from).map((x) => x.k))
  return normalize(slots.map((s, k) => (moving.has(k) ? { ...s, page: g + NEW_PAGE, full: undefined } : k === onPage[0].k ? { ...s, full: undefined } : s)))
}

/** The next photo page of the same item joins page `g` (pages in `skip`, left out of the book, are passed over). Null when there is none. */
export function mergeWithNext(slots: BookPhotoSlot[], g: number, skip: Set<number> = new Set()): BookPhotoSlot[] | null {
  const next = slotGroups(slots).find((x) => x.index > g && x.slots.length > 0 && !skip.has(x.index))
  if (!next) return null
  return normalize(slots.map((s) => (pageOf(s) === g || pageOf(s) === next.index ? { ...s, page: g, full: undefined } : s)))
}

/**
 * Moves a photo to the item's previous or next photo page (end of the
 * previous one, start of the next one). `newPageAfter` makes a new photo page
 * after the text when there is no next photo page but the item has pages
 * after this one. Pages in `skip` (left out of the book, leftOutGroups())
 * are passed over. Null when the move has to leave the item.
 */
export function movePhoto(slots: BookPhotoSlot[], photoId: string, dir: -1 | 1, newPageAfter: boolean, skip: Set<number> = new Set()): BookPhotoSlot[] | null {
  const i = indexOf(slots, photoId)
  if (i < 0) return null
  const g = pageOf(slots[i])
  const groups = slotGroups(slots).filter((x) => (x.slots.length > 0 || x.index === 0) && !skip.has(x.index))
  const targets = dir < 0 ? groups.filter((x) => x.index < g) : groups.filter((x) => x.index > g && x.slots.length > 0)
  const target = dir < 0 ? targets[targets.length - 1] : targets[0]
  const moved: BookPhotoSlot = { ...slots[i], full: undefined }
  const rest = slots.filter((_, k) => k !== i)
  if (!target) {
    if (dir < 0 || !newPageAfter) return null
    return normalize([...rest, { ...moved, page: Math.max(...onSlots(slots).map(pageOf)) + 1 }])
  }
  moved.page = target.index
  const positions = rest.map((s, k) => ({ s, k })).filter((x) => !x.s.off && pageOf(x.s) === target.index).map((x) => x.k)
  // The end of the previous page, or the start of the next one (never in front of the hero on page 0).
  const at = positions.length === 0 ? rest.length : dir < 0 ? positions[positions.length - 1] + 1 : Math.max(positions[0], target.index === 0 ? 1 : 0)
  const out = [...rest]
  out.splice(at, 0, moved)
  return normalize(out.map((s) => (!s.off && pageOf(s) === target.index ? { ...s, full: undefined } : s)))
}

/** Adds a photo to another item: at the end of its last page, or the start of its first. */
export function addToItem(slots: BookPhotoSlot[], pages: BookPage[], slot: BookPhotoSlot, where: 'start' | 'end'): BookPhotoSlot[] {
  const placed = materialize(slots, pages)
  const moved: BookPhotoSlot = { ...slot, full: undefined }
  // Never onto a page left out of the book (050): its first or last page that prints.
  const skip = leftOutGroups(placed, pages)
  if (where === 'start') {
    const target = placed.find((s) => !s.off && !skip.has(pageOf(s)))
    const page = target ? pageOf(target) : 0
    const first = placed.findIndex((s) => !s.off && pageOf(s) === page)
    const out = [...placed]
    out.splice(first < 0 ? 0 : first, 0, { ...moved, page })
    return normalize(out)
  }
  // The last page holds photos: join it. Otherwise (it is text) start a new photo page after it.
  const printedPages = pages.filter((p) => !p.leftOut)
  const last = printedPages[printedPages.length - 1]
  const lastIds = new Set(last?.photoIds ?? [])
  const lastPage = placed.find((s) => !s.off && lastIds.has(s.photo_id))
  const page = lastPage ? pageOf(lastPage) : Math.max(0, ...onSlots(placed).map(pageOf)) + 1
  return normalize([...placed, { ...moved, page }].map((s) => (!s.off && pageOf(s) === page ? { ...s, full: undefined } : s)))
}

/** Splits the first page after `keep` photos (from the layout picker): the rest go on a new page after it. */
export function splitFirstPage(slots: BookPhotoSlot[], keep: number): BookPhotoSlot[] | null {
  const onFirst = slots.map((s, k) => ({ s, k })).filter((x) => !x.s.off && pageOf(x.s) === 0)
  if (onFirst.length <= keep) return null
  return splitAt(slots, onFirst[keep].s.photo_id)
}

/** A custom page with photos and nothing else (no title, no words): it goes when its last photo moves out. */
export function isPhotoPage(item: BookItem): boolean {
  return (
    item.kind === 'custom' &&
    item.custom_style === 'page' &&
    !item.custom_title?.trim() &&
    !sectionPlainText(item.custom_body).trim()
  )
}

/**
 * How Import splits a day's photos with "Photos per page": the fewest pages
 * of at most `perPage`, as even as possible, larger pages first
 * (7 at 3 per page: 3, 2, 2).
 */
export function balancedSizes(count: number, perPage: number): number[] {
  if (count <= 0) return []
  const pages = Math.ceil(count / Math.max(1, perPage))
  const base = Math.floor(count / pages)
  const extra = count % pages
  return Array.from({ length: pages }, (_, i) => base + (i < extra ? 1 : 0))
}

export function chunkBalanced<T>(list: T[], perPage: number): T[][] {
  let at = 0
  return balancedSizes(list.length, perPage).map((n) => {
    const part = list.slice(at, at + n)
    at += n
    return part
  })
}
