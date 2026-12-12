import type { Book, BookItem, BookPageSize } from '../types'
import type { ItemView } from './model'
import type { BookPage } from './paginate'
import { canColor, colorKey, ownPages, placeTarget } from './pageColor'

/**
 * Text sizes (060): the journal text and the captions on a page, per page
 * (book_items.page_sizes), over a book-wide base (book_books.text_size and
 * caption_size, "Book text size"). Percent of the design: journal text 80 to
 * 130, captions 80 to 140, in steps of 5; 100 everywhere is the book as
 * designed, byte for byte.
 *
 * Keys mirror page colors (056) exactly (colorKey(), placeTarget()): a
 * part's first page by its place, a later page with photos by its photos, a
 * later page with no photos by its place; a page shared by days keeps its
 * record on the item it starts with, and a combined page's whole group reads
 * its lead's first-page record. A page's own record is relative to the base
 * (`text` 110 is 10 percent over the base), so a page with its own size keeps
 * it when the base changes, and the percent shown is the effective size.
 *
 * Journal text changes how many words fit, so paginate() reads it while it
 * lays the pages out (textFactorAt(), on text pages, which are found by place
 * alone); captions sit inside their photo slots and never move a word, so
 * they are put on the pages afterwards (sizePages()), as colors are.
 *
 * Never under 9 pt at print size (scaledPx()): on a 7 in page of 672 px, 9 pt
 * is 12 px. Text already printed smaller than that by design (photo captions
 * are 11 px) keeps its design size and does not get smaller. Date headings,
 * author initials, page numbers and drop caps never change.
 */

export type SizeKind = 'text' | 'caption'

export const SIZE_STEP = 5
export const SIZE_RANGE: Record<SizeKind, { min: number; max: number }> = {
  text: { min: 80, max: 130 },
  caption: { min: 80, max: 140 },
}
/** 9 pt at print size: 672 px is 7 in, 96 px an inch, 0.75 pt a px. */
export const FLOOR_PX = 12
export const SIZE_LABEL: Record<SizeKind, string> = { text: 'Journal text', caption: 'Captions' }

const clamp = (k: SizeKind, v: number) => Math.max(SIZE_RANGE[k].min, Math.min(SIZE_RANGE[k].max, v))
const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** The book's base percent (100 when not set or before 060). */
export function baseSize(book: Pick<Book, 'text_size' | 'caption_size'> | null | undefined, kind: SizeKind): number {
  const v = kind === 'text' ? book?.text_size : book?.caption_size
  return valid(v) ? clamp(kind, Math.round(v)) : 100
}

/** The effective percent for a page: the base, or its own record over the base, kept inside the range. */
export function effectiveSize(base: number, rel: number | undefined, kind: SizeKind): number {
  if (!valid(rel)) return clamp(kind, base)
  return clamp(kind, Math.round((base * rel) / 100))
}

/** Whether the base and record would go past a limit, before it is clamped. */
export function pastLimit(base: number, rel: number | undefined, kind: SizeKind): 'min' | 'max' | null {
  const raw = valid(rel) ? (base * rel) / 100 : base
  if (raw > SIZE_RANGE[kind].max + 0.01) return 'max'
  if (raw < SIZE_RANGE[kind].min - 0.01) return 'min'
  return null
}

/** A designed size in px at a factor, never under 9 pt (or the design, if that is smaller). 1 gives the size itself. */
export function scaledPx(px: number, factor: number): number {
  if (factor === 1) return px
  const v = Math.max(px * factor, Math.min(px, FLOOR_PX))
  return Math.round(v * 100) / 100
}

/** The smallest percent a size of `px` may take (the 9 pt floor), within the range. */
export function floorPercent(px: number, kind: SizeKind): number {
  if (px <= FLOOR_PX) return 100
  const p = Math.ceil(((FLOOR_PX / px) * 100) / SIZE_STEP) * SIZE_STEP
  return Math.max(SIZE_RANGE[kind].min, Math.min(100, p))
}

const factor = (pct: number) => (pct === 100 ? 1 : pct / 100)

// ── Records ──────────────────────────────────────────────────────────────────

/** A record of the item's for its part `seg` and place `at` among the part's pages, for a page with no photos (or page 0). */
function byPlace(list: BookPageSize[] | null | undefined, seg: number, at: number): BookPageSize | null {
  let hit: BookPageSize | null = null
  for (const r of list ?? []) {
    if ((Number(r.seg) || 0) !== seg) continue
    const p = Number(r.page) || 0
    if (at <= 0 ? p <= 0 : p === at && !(r.photos && r.photos.length)) hit = r
  }
  return hit
}

/**
 * The journal text factor of a text page while paginate() lays it out: its
 * item, its part and its place among the part's pages so far (printed and
 * left out). Text pages are a part's first page or a page with no photos, so
 * they are found by place alone, as placeTarget() finds them afterwards.
 */
export function textFactorAt(book: Book, item: Pick<BookItem, 'page_sizes'>, seg: number, at: number): { factor: number; rec: BookPageSize | null } {
  const rec = byPlace(item.page_sizes, seg, at)
  return { factor: factor(effectiveSize(baseSize(book, 'text'), rec?.text, 'text')), rec }
}

/** The record a page uses, and the item and key it is stored under. Combined days: the lead's first page. */
export function sizeSpot(page: BookPage, all: Map<string, BookPage[]> | null, leadOf?: (itemId: string) => string | null): { owner: string; key: { seg: number; page: number; photos?: string[] }; own: BookPage[] } | null {
  if (!canColor(page)) return null
  if (page.layout === 'combined-days') {
    const lead = leadOf?.(page.itemIds[0]) ?? page.itemIds[0]
    return { owner: lead, key: { seg: 0, page: 0 }, own: [] }
  }
  const owner = page.itemIds[0]
  const own = ownPages(all?.get(owner) ?? [], owner)
  if (!own.includes(page)) {
    const same = own.find((q) => q.number === page.number && !!q.leftOut === !!page.leftOut)
    if (!same) return { owner, key: { seg: page.seg ?? 0, page: 0 }, own }
    return { owner, key: colorKey(same, own), own }
  }
  return { owner, key: colorKey(page, own), own }
}

/** The record `list` has for the page at `key` (the last one landing there). */
export function recordAt(list: BookPageSize[] | null | undefined, page: BookPage, spot: { key: { seg: number; page: number }; own: BookPage[] }): BookPageSize | null {
  if (spot.own.length === 0) return byPlace(list, spot.key.seg, spot.key.page)
  let hit: BookPageSize | null = null
  const target = spot.own.find((q) => q.number === page.number && !!q.leftOut === !!page.leftOut) ?? page
  for (const r of list ?? []) if (placeTarget(r, spot.own) === target) hit = r
  return hit
}

/**
 * The item's records with this page's size of `kind` set: `pct` is the
 * effective percent wanted (null: back to the base). Every other record
 * landing on the page is merged in, so the page has one record. A record
 * with nothing left in it is dropped. `cont` is kept only for the text.
 */
export function withPageSize(
  list: BookPageSize[] | null | undefined,
  page: BookPage,
  spot: { key: { seg: number; page: number; photos?: string[] }; own: BookPage[] },
  book: Book,
  kind: SizeKind,
  pct: number | null,
): BookPageSize[] {
  const lands = (r: BookPageSize) => (spot.own.length === 0 ? byPlace([r], spot.key.seg, spot.key.page) === r : placeTarget(r, spot.own) === (spot.own.find((q) => q.number === page.number && !!q.leftOut === !!page.leftOut) ?? page))
  const old = (list ?? []).filter(lands)
  const rest = (list ?? []).filter((r) => !lands(r))
  const merged: BookPageSize = { ...spot.key }
  for (const r of old) {
    if (valid(r.text)) merged.text = r.text
    if (valid(r.caption)) merged.caption = r.caption
    if (r.cont) merged.cont = true
  }
  const base = baseSize(book, kind)
  if (pct == null || clamp(kind, pct) === base) delete merged[kind]
  else merged[kind] = Math.round(((clamp(kind, pct) * 100) / base) * 10) / 10
  // A new journal text size asks again whether the text may continue.
  if (kind === 'text') delete merged.cont
  return valid(merged.text) || valid(merged.caption) || merged.cont ? [...rest, merged] : rest
}

/** "Continue on the next page": the page's record marked, so the too-long warning goes. */
export function withContinue(list: BookPageSize[] | null | undefined, page: BookPage, spot: { key: { seg: number; page: number; photos?: string[] }; own: BookPage[] }, on: boolean): BookPageSize[] {
  const target = spot.own.find((q) => q.number === page.number && !!q.leftOut === !!page.leftOut) ?? page
  const lands = (r: BookPageSize) => (spot.own.length === 0 ? byPlace([r], spot.key.seg, spot.key.page) === r : placeTarget(r, spot.own) === target)
  const old = (list ?? []).filter(lands)
  const rest = (list ?? []).filter((r) => !lands(r))
  const merged: BookPageSize = { ...spot.key }
  for (const r of old) {
    if (valid(r.text)) merged.text = r.text
    if (valid(r.caption)) merged.caption = r.caption
  }
  if (on) merged.cont = true
  return valid(merged.text) || valid(merged.caption) || merged.cont ? [...rest, merged] : rest
}

/** The item's records with every own size of `kind` taken away ("Clear page overrides"). */
export function withoutKind(list: BookPageSize[] | null | undefined, kind: SizeKind): BookPageSize[] {
  return (list ?? [])
    .map((r) => {
      const { [kind]: _k, ...rest } = r
      void _k
      return rest as BookPageSize
    })
    .filter((r) => valid(r.text) || valid(r.caption) || r.cont)
}

/** How many records of `kind` the item has. */
export const countKind = (list: BookPageSize[] | null | undefined, kind: SizeKind): number => (list ?? []).filter((r) => valid(r[kind])).length

/**
 * Puts each item's caption sizes on its pages after pagination (as
 * colorPages() puts colors): `captionSize` on the page when it is not 1.
 * Combined pages print no captions, so the lead rule is not needed here.
 * `seq` is every page with items, printed and left out, in book order.
 */
export function sizePages(seq: BookPage[], itemById: Map<string, Pick<BookItem, 'page_sizes'>>, book: Book): void {
  const base = baseSize(book, 'caption')
  const own = new Map<string, BookPage[]>()
  for (const p of seq) {
    if (!canColor(p) || p.layout === 'combined-days') continue
    own.set(p.itemIds[0], [...(own.get(p.itemIds[0]) ?? []), p])
  }
  for (const [id, pages] of own) {
    const list = itemById.get(id)?.page_sizes ?? []
    const hit = new Map<BookPage, BookPageSize>()
    for (const r of list) {
      if (!valid(r.caption)) continue
      const t = placeTarget(r, pages)
      if (t) hit.set(t, r)
    }
    for (const p of pages) {
      const f = factor(effectiveSize(base, hit.get(p)?.caption, 'caption'))
      if (f !== 1) p.captionSize = f
    }
  }
}

/** Duplicate book: the records with book photo ids remapped. */
export function remapSizes(list: BookPageSize[] | null | undefined, remapId: (id: string) => string): BookPageSize[] {
  return (list ?? []).map((r) => (r.photos ? { ...r, photos: r.photos.map(remapId) } : { ...r }))
}

/** Revert page edits: "2 page text sizes changed". */
export function sizeChanges(before: BookPageSize[] | null | undefined, after: BookPageSize[] | null | undefined): string | null {
  const key = (r: BookPageSize) => `${r.seg}:${r.page}:${(r.photos ?? []).join(',')}`
  const val = (r: BookPageSize) => `${r.text ?? ''}|${r.caption ?? ''}|${r.cont ? 1 : ''}`
  const a = new Map((before ?? []).map((r) => [key(r), val(r)]))
  const b = new Map((after ?? []).map((r) => [key(r), val(r)]))
  let n = 0
  for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) n++
  if (n === 0) return null
  return `${n} page text size${n === 1 ? '' : 's'} changed`
}

/** The percent of a page's journal text and captions as it prints (1 when the page has none set). */
export const pagePercent = (page: Pick<BookPage, 'textSize' | 'captionSize'>, kind: SizeKind): number =>
  Math.round(((kind === 'text' ? page.textSize : page.captionSize) ?? 1) * 100)

/** The 180-word flag (paginate's LONG_TEXT_WORDS) at a journal text factor: larger text holds fewer words. */
export function longTextLimit(words: number, f: number): number {
  return f === 1 ? words : Math.round(words / (f * f))
}

/**
 * The printed pages whose own size would go past a limit at the book's base
 * (held at the limit when they print), for the base's warning and Book check.
 */
export function sizeLimitPages(book: Book, views: Pick<ItemView, 'item'>[], pages: BookPage[]): number[] {
  const bases = { text: baseSize(book, 'text'), caption: baseSize(book, 'caption') }
  const out = new Set<number>()
  for (const v of views) {
    const list = v.item.page_sizes ?? []
    if (!list.length) continue
    const own = ownPages(pages, v.item.id)
    for (const r of list) {
      const hit = (['text', 'caption'] as SizeKind[]).some((k) => valid(r[k]) && pastLimit(bases[k], r[k], k))
      if (!hit) continue
      const p = (Number(r.page) || 0) <= 0 && !(r.photos && r.photos.length) ? own.find((q) => (q.seg ?? 0) === (Number(r.seg) || 0)) : placeTarget(r, own)
      if (p && !p.leftOut) out.add(p.number)
    }
  }
  return [...out].sort((a, b) => a - b)
}
