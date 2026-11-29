import type { BookItem, BookPageLayout, BookPhotoSlot } from '../types'
import { ENTRY_LAYOUTS, LAYOUTS, MANUAL_ONLY_LAYOUTS, MAX_PAGE_PHOTOS, MIN_PHOTO_PX, type LayoutId } from './catalog'
import { segOf, sortBySeg } from './breaks'
import { heroIdFor, type ItemView } from './model'
import { dpiFlag, photoReadings, type BookPage } from './paginate'
import { firstPageOptions, pageInSeg, photoPageOptions, setPageLayout } from './pageLayouts'
import { isPlacedByHand, materialize, normalize, onSlots, slotGroups, splitAt, storedOrder } from './photoPages'
import { designRectsPx, pagePhotoPx, type EdgeSafety, type PageSide } from './edge'
import { isResizable, NOT_RESIZABLE, sizedRects, withEmpty, type EmptySlots } from './sizes'

/**
 * Layouts that do not match a page's photo count (the panel's layout
 * pickers and Review's layout for several pages). A layout picked for a
 * page either fits its photos, has fewer slots, or has more:
 *
 *  - Fewer slots: the photos past the layout's slots go to a new page right
 *    after this one (`next`, the page's photos placed by hand and split, as
 *    Split page here does), or stay with the entry off the page (`off`, as
 *    Remove from this page's Keep with this entry: Put back returns them).
 *  - More slots: the photos fill the first slots; the empty slots share
 *    their space with them (`share`, the default) or print empty in the
 *    page color (`blank`, the soft flag "Empty photo space"). That choice is
 *    stored with the page's photo sizes (049, `empty`), keyed by the page's
 *    photos and layout like every size.
 *
 * Every change is to book_items alone (photo_ids, hero_photo_id,
 * layout_override, page_layouts, photo_sizes); the journal is never written.
 * Picks for an entry's later pages (043) follow their photos when the page
 * count changes (carryPicks()); one that cannot is paused, and the notice
 * says so.
 */

export type SlotFit = 'fits' | 'fewer' | 'more'
/** Fewer slots: where the photos past them go. */
export type ExtraPhotos = 'next' | 'off'

export interface PickChoice {
  extra: ExtraPhotos
  empty: EmptySlots
}

export const DEFAULT_CHOICE: PickChoice = { extra: 'next', empty: 'share' }

/** The fields a layout pick changes. */
export type PickFields = Pick<BookItem, 'photo_ids' | 'hero_photo_id' | 'layout_override' | 'page_layouts' | 'photo_sizes'>

export function pickFieldsOf(item: PickFields): PickFields {
  return {
    photo_ids: item.photo_ids,
    hero_photo_id: item.hero_photo_id,
    layout_override: item.layout_override,
    page_layouts: item.page_layouts ?? [],
    photo_sizes: item.photo_sizes ?? [],
  }
}

/** The page a layout is picked for: the first page of a part (`page` 0) or a later photo page of it. */
export interface PickTarget {
  seg: number
  /** Its position in its part (044); 0 is the part's first page. */
  page: number
}

export const slotCount = (id: LayoutId) => LAYOUTS[id].slots.length

/** How a layout matches a page with `n` photos; null when it is not offered. More slots: never past MAX_PAGE_PHOTOS. */
export function slotFit(layout: LayoutId, n: number): SlotFit | null {
  const k = slotCount(layout)
  if (k === n || (n === 0 && layout === 'text-day')) return 'fits'
  if (k > 0 && k < n) return 'fewer'
  if (n > 0 && k > n && k <= MAX_PAGE_PHOTOS && isResizable(layout)) return 'more'
  return null
}

/**
 * The smallest side, in px, of the photos a page with `n` photos prints in
 * `layout`: each slot where it prints under Edge safety on this side, and
 * with fewer photos than slots, as the photos share the space (the default
 * choice). Infinity with no photo. A caption line is not counted (older
 * layouts; the photo templates put a caption that would cut a photo under
 * 1.5 in on the photo as a chip).
 */
export function smallestPhotoPx(layout: LayoutId, n: number, side: PageSide, edge: EdgeSafety | undefined): number {
  const k = slotCount(layout)
  if (k === 0 || n === 0) return Infinity
  const base = designRectsPx({ layout, side, edge, photos: [] })
  const rects = n < k && isResizable(layout) ? sizedRects(layout, base, { grow: 0, rows: null, cols: null, share: n }) ?? base : base
  return Math.min(...rects.slice(0, Math.min(n, k)).map((r) => Math.min(r.w, r.h)))
}

/**
 * Whether every photo of a page with `n` photos keeps 1.5 in (MIN_PHOTO_PX)
 * on its short side in `layout`: what every picker, the gallery and Review
 * offer (2026-11-29). Without a side, on either side. Automatic layout is
 * not held to it, so pages laid out before keep their layouts.
 */
export function meetsMinimum(layout: LayoutId, n: number, side?: PageSide, edge?: EdgeSafety): boolean {
  const sides: PageSide[] = side ? [side] : ['left', 'right']
  return sides.every((s) => smallestPhotoPx(layout, n, s, edge) >= MIN_PHOTO_PX - 0.5)
}

/** Why a layout is not offered for this page's photos when it is too small for them; null otherwise. */
export const TOO_SMALL = 'A photo would print under 1.5 in.'

/** Layouts a later photo page can take (043): every entry layout but Milestone and the ones picked only by hand. */
const LATER_PAGE_LAYOUTS = ENTRY_LAYOUTS.filter((id) => id !== 'milestone' && !MANUAL_ONLY_LAYOUTS.includes(id))

/**
 * The photos meant for the target page, in slot order: on a part's first
 * page, every photo of the part when it is laid out automatically (they all
 * start there), else the photos placed on its first page; on a later page,
 * the photos it prints. `pages` are the item's pages in order.
 */
export function targetPhotos(slots: BookPhotoSlot[], pages: BookPage[], t: PickTarget, partWords: number): string[] {
  // In the stored order: a page arranged to fit (053) prints them in another.
  if (t.page > 0) return storedOrder(pageInSeg(pages, t.seg, t.page)?.photoIds ?? [], slots)
  const mine = onSlots(slots).filter((s) => segOf(s) === t.seg)
  if (!isPlacedByHand(mine)) return mine.map((s) => s.photo_id)
  const groups = slotGroups(mine)
  // A first page with no photo and no words is not printed (paginate()): the next page with photos is first.
  const first = groups[0].slots.length === 0 && partWords === 0 && groups.length > 1 ? groups[1] : groups[0]
  return first.slots.map((s) => s.photo_id)
}

export interface LayoutGroups {
  fits: LayoutId[]
  fewer: LayoutId[]
  more: LayoutId[]
}

/**
 * The layouts for the target page in three groups, each best first: those
 * with a slot for every photo, those with fewer slots (most slots first) and
 * those with more (fewest first). `page` is the target page as it prints now.
 */
export function layoutGroups(view: ItemView, t: PickTarget, page: BookPage | undefined, n: number): LayoutGroups {
  const ranked = t.page === 0 ? firstPageOptions(view, t.seg) : page ? photoPageOptions(page) : []
  const pool = t.page === 0 ? ENTRY_LAYOUTS.filter((id) => id !== 'milestone' || (t.seg === 0 && !!view.milestone)) : LATER_PAGE_LAYOUTS
  const order = [...ranked.filter((id) => pool.includes(id)), ...pool.filter((id) => !ranked.includes(id))]
  // Every photo keeps 1.5 in on its short side (as it prints on this page's side and under its Edge safety).
  const of = (kind: SlotFit) => order.filter((id) => slotFit(id, n) === kind && meetsMinimum(id, n, page?.side, page?.edge))
  return {
    fits: of('fits'),
    fewer: of('fewer').sort((a, b) => slotCount(b) - slotCount(a)),
    more: of('more').sort((a, b) => slotCount(a) - slotCount(b)),
  }
}

/**
 * Step 1 of a pick: the item's photo_ids, layout and empty slots with
 * `layout` on the target page (`ids` its photos, targetPhotos()). Picks for
 * the part's later pages are not moved yet: that needs the new pages
 * (carryPicks()). `pages` are the item's pages now, in order.
 */
export function stagePick(f: PickFields, pages: BookPage[], t: PickTarget, ids: string[], layout: LayoutId, choice: PickChoice): PickFields {
  const k = slotCount(layout)
  const fit = slotFit(layout, ids.length)
  let photo_ids = f.photo_ids
  if (fit === 'fewer') {
    const extra = ids.slice(k)
    const mine = f.photo_ids.filter((s) => segOf(s) === t.seg)
    const others = f.photo_ids.filter((s) => segOf(s) !== t.seg)
    const auto = !isPlacedByHand(mine)
    let next: BookPhotoSlot[]
    if (choice.extra === 'off') {
      const out = new Set(extra)
      const marked = (list: BookPhotoSlot[]) => list.map((s) => (out.has(s.photo_id) ? { ...s, off: true } : s))
      // A part laid out automatically stays automatic (a photo off the page has no page); one placed by hand keeps their places.
      next = auto && t.page === 0 ? marked(mine) : normalize(marked(auto ? materialize(mine, partPages(pages, t.seg)) : mine))
    } else {
      // Placed by hand from where they print (an automatic part: every photo starts on its first page), then split after the layout's slots.
      const placed = auto
        ? t.page === 0
          ? mine.map((s) => (s.off ? s : { ...s, page: 0 }))
          : materialize(mine, partPages(pages, t.seg))
        : mine
      next = splitAt(placed, extra[0]) ?? placed
    }
    photo_ids = sortBySeg([...others, ...next])
  }
  const pick = t.page === 0 && t.seg === 0
  const photo_sizes = fit === 'more' ? withEmpty(f.photo_sizes, { layout, photoIds: ids }, choice.empty) : f.photo_sizes ?? []
  return {
    photo_ids,
    hero_photo_id: heroIdFor(photo_ids),
    layout_override: pick ? layout : f.layout_override,
    // Counted against the new pages in finishPick().
    page_layouts: pick ? f.page_layouts ?? [] : setPageLayout(f.page_layouts ?? [], t.seg, t.page, layout, -1),
    photo_sizes,
  }
}

const partPages = (pages: BookPage[], seg: number) => pages.filter((p) => (p.seg ?? 0) === seg)
// The same photos, in any order (a page arranged to fit, 053, prints them in another order).
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

/**
 * Picks for the part's later pages (043) moved with their photos: a pick in
 * force goes to the page that now holds exactly the photos its page held,
 * counted against the part's new page count. One whose photos are on no
 * single page any more is left as it was (paused; the notice offers to use
 * or clear it). The target's own pick is counted against the new count.
 */
export function carryPicks(
  list: BookPageLayout[],
  t: PickTarget,
  before: BookPage[],
  after: BookPage[],
): { list: BookPageLayout[]; paused: BookPageLayout[] } {
  const was = partPages(before, t.seg)
  const now = partPages(after, t.seg)
  const paused: BookPageLayout[] = []
  const out = list.map((pl) => {
    if (pl.seg !== t.seg) return pl
    if (pl.page === t.page && pl.of === -1) return { ...pl, of: now.length }
    // A later part's first page takes its pick whatever the count; a pick already paused stays paused.
    if (pl.page === 0 || pl.of !== was.length) return pl
    const ids = was[pl.page]?.photoIds ?? []
    const j = ids.length > 0 ? now.findIndex((p, i) => i > 0 && sameIds(p.photoIds, ids)) : -1
    if (j < 0) {
      paused.push(pl)
      return pl
    }
    return { ...pl, page: j, of: now.length }
  })
  return { list: out.sort((a, b) => a.seg - b.seg || a.page - b.page), paused }
}

/** Step 2 of a pick: the staged fields with the part's picks counted against the new pages (`before` and `after`, the item's pages). */
export function finishPick(staged: PickFields, t: PickTarget, before: BookPage[], after: BookPage[]): { fields: PickFields; paused: BookPageLayout[] } {
  const { list, paused } = carryPicks(staged.page_layouts, t, before, after)
  return { fields: { ...staged, page_layouts: list }, paused }
}

// ── What happens to each photo, in words ─────────────────────────────────────

const photoList = (nums: number[]) =>
  nums.length === 1 ? `photo ${nums[0]}` : `photos ${nums.slice(0, -1).join(', ')} and ${nums[nums.length - 1]}`
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export interface PickPreview {
  /** The target page after the pick (null when it no longer prints). */
  page: BookPage | null
  /** Pages after it that hold photos moved off it (fewer slots, a new page after). */
  moved: BookPage[]
  /** One plain line per photo and slot, then any notes (DPI, text, paused picks). */
  lines: string[]
  /** One line for Review's summary. */
  summary: string
}

/**
 * What the pick does, in words: `ids` the target page's photos before,
 * `after` the item's pages after (in order), `index` where the target page
 * is among them (the page holding the first photo, or its position). DPI
 * readings use `book` (photoReadings()).
 */
export function describePick(args: {
  book: Parameters<typeof photoReadings>[0]
  layout: LayoutId
  choice: PickChoice
  ids: string[]
  t: PickTarget
  before: BookPage[]
  after: BookPage[]
  paused: BookPageLayout[]
}): PickPreview {
  const { book, layout, choice, ids, t, before, after, paused } = args
  const n = ids.length
  const k = slotCount(layout)
  const fit = slotFit(layout, n)
  const label = LAYOUTS[layout].label
  const nowPart = partPages(after, t.seg)
  const page = ids.length > 0 ? after.find((p) => p.photoIds.includes(ids[0])) ?? null : nowPart[t.page] ?? null
  const at = page ? after.indexOf(page) : -1
  const lines: string[] = []
  const nums = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i + 1)
  let summary = `${label}: every photo has a slot.`

  if (fit === 'fewer') {
    for (let i = 0; i < k; i++) lines.push(`Photo ${i + 1} stays on this page, in slot ${i + 1}.`)
    const extra = ids.slice(k)
    if (choice.extra === 'off') {
      extra.forEach((_, j) => lines.push(`Photo ${k + j + 1} stays with this entry, off the page: Photos lists it under Not on a page, with Put back.`))
      summary = `${label}: ${photoList(nums(k, n))} stay${extra.length === 1 ? 's' : ''} with the entry, off the page.`
    } else {
      extra.forEach((id, j) => {
        const where = after.findIndex((p) => p.photoIds.includes(id))
        lines.push(
          where === at + 1
            ? `Photo ${k + j + 1} moves to a new page right after this one.`
            : `Photo ${k + j + 1} moves to a new photo page after the text that continues from this page.`,
        )
      })
      summary = `${label}: ${photoList(nums(k, n))} move${extra.length === 1 ? 's' : ''} to a new page after.`
    }
  } else if (fit === 'more') {
    const design = page ? designRectsPx(page) : []
    const grown = (i: number) => {
      if (!page) return ''
      const r = pagePhotoPx(page, i)
      const d = design[i]
      if (!d) return ''
      const wider = r.w > d.w + 1
      const taller = r.h > d.h + 1
      return wider && taller ? ', larger' : wider ? ', wider' : taller ? ', taller' : ''
    }
    for (let i = 0; i < n; i++) lines.push(`Photo ${i + 1} goes in slot ${i + 1}${choice.empty === 'share' ? grown(i) : ''}.`)
    for (let j = n; j < k; j++) {
      if (choice.empty === 'blank') {
        lines.push(`Slot ${j + 1} has no photo and prints empty, in the page color (soft flag: Empty photo space).`)
        continue
      }
      // Who takes its space: the photos now over the slot's designed spot.
      const d = design[j]
      const takers = page && d ? page.photos.map((_, i) => i).filter((i) => overlaps(pagePhotoPx(page, i), d)) : []
      lines.push(
        takers.length === 0
          ? `Slot ${j + 1} has no photo; the photos share its space.`
          : `Slot ${j + 1} has no photo; ${photoList(takers.map((i) => i + 1))} take${takers.length === 1 ? 's' : ''} its space.`,
      )
    }
    const empties = nums(n, k).map((x) => `slot ${x}`)
    const slots = empties.length === 1 ? empties[0] : `${empties.slice(0, -1).join(', ')} and ${empties[empties.length - 1]}`
    summary =
      choice.empty === 'share'
        ? `${label}: ${slots} ${empties.length === 1 ? 'has' : 'have'} no photo; the photos share the space.`
        : `${label}: ${slots} ${empties.length === 1 ? 'prints' : 'print'} empty (Empty photo space).`
  } else {
    for (let i = 0; i < n; i++) lines.push(`Photo ${i + 1} goes in slot ${i + 1}.`)
  }

  // Readings where the photos land.
  if (page) {
    for (const r of photoReadings(book, page)) {
      const f = r.dpi !== null ? dpiFlag(r.dpi) : null
      if (f) lines.push(`Photo ${r.index + 1} would print at ${Math.round(r.dpi!)} DPI (${f.severity === 'hard' ? 'too low for print' : 'a little soft'}).`)
    }
  }
  // The words on the part's first page.
  if (t.page === 0) {
    const words = (p: BookPage | undefined) => (p ? p.blocks.reduce((s, b) => s + b.tokens.length, 0) : 0)
    const was = words(partPages(before, t.seg)[0])
    const now = words(nowPart[0])
    if (was !== now) lines.push(`This page holds ${now} words of text instead of ${was}; text that does not fit continues on the next page.`)
  }
  for (const pl of paused) {
    lines.push(`The layout picked for page ${pl.page + 1} of this ${t.seg > 0 ? 'part' : 'entry'} pauses: its photos are no longer on one page. The notice at the top lets you use it again or clear it.`)
  }
  const moved = choice.extra === 'next' && fit === 'fewer' ? [...new Set(ids.slice(k).map((id) => after.find((p) => p.photoIds.includes(id))).filter((p): p is BookPage => !!p))] : []
  return { page, moved, lines: lines.map(cap), summary }
}

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => {
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  return cx > a.x && cx < a.x + a.w && cy > a.y && cy < a.y + a.h
}

/** Words for an Undo: what was applied. */
export function pickMessage(layout: LayoutId, ids: string[], choice: PickChoice): string {
  const fit = slotFit(layout, ids.length)
  const label = LAYOUTS[layout].label
  if (fit === 'fewer') return choice.extra === 'off' ? `${label}; the other photos are off the page.` : `${label}; the other photos are on a new page.`
  if (fit === 'more') return choice.empty === 'share' ? `${label}; the photos share the empty space.` : `${label}; its empty space prints empty.`
  return `${label} on this page.`
}

// ── All templates: every photo layout for the target page ────────────────────

/** One thumbnail of the panel's All templates gallery. */
export interface TemplateTile {
  layout: LayoutId
  slots: number
  /** How it matches the page's photos; null when this page cannot use it. */
  fit: SlotFit | null
  /** Why this page cannot use it (dimmed, not tappable); null when it can. */
  unavailable: string | null
  /** Why its photos cannot be resized (NOT_RESIZABLE); null when they can. */
  notResizable: string | null
  /** The layout the page prints now. */
  current: boolean
}

/** Why the target page cannot take a layout the gallery shows. */
export function unavailableReason(view: ItemView, t: PickTarget, layout: LayoutId, n: number, page?: BookPage): string {
  if (layout === 'milestone') return view.milestone ? "Only on the entry's first page." : 'Only for milestone entries.'
  if (t.page > 0 && MANUAL_ONLY_LAYOUTS.includes(layout)) return "Only on an entry's first page."
  if (n === 0) return 'Needs a photo on this page.'
  if (slotFit(layout, n) && !meetsMinimum(layout, n, page?.side, page?.edge)) return TOO_SMALL
  // More slots than photos, and its photos cannot share the space (Large with inset).
  if (slotCount(layout) > n && !isResizable(layout)) return `Needs ${slotCount(layout)} photos.`
  return 'Not offered for this page.'
}

/**
 * Every photo layout (ENTRY_LAYOUTS) for the target page, grouped by photo
 * count (slots): the page's own count first, then the others from fewest to
 * most. Inside a group, the picker's order (those with a slot for every
 * photo, fewer slots, more slots, layoutGroups()), then the ones this page
 * cannot use, each with its reason. `n` is the number of photos meant for
 * the page (targetPhotos()); `page` the page as it prints now.
 */
export function templateTiles(view: ItemView, t: PickTarget, page: BookPage | undefined, n: number): TemplateTile[] {
  const listed = pickerOrder(view, t, page, n)
  const group = (x: TemplateTile) => (x.slots === n ? -1 : x.slots)
  // A stable sort: the group, then whether this page can use it, then the picker's order.
  return listed
    .map((x, i) => ({ x, i }))
    .sort((a, b) => group(a.x) - group(b.x) || Number(!a.x.fit) - Number(!b.x.fit) || a.i - b.i)
    .map(({ x }) => x)
}

/** The gallery's heading over a group of templateTiles(): "3 photos". */
export const groupLabel = (slots: number) => `${slots} photo${slots === 1 ? '' : 's'}`

/** The badge on a gallery thumbnail whose layout has fewer or more slots than the page's photos: "1 more slot". Null when they match. */
export function slotBadge(slots: number, n: number): string | null {
  if (slots === n || n === 0) return null
  const d = Math.abs(slots - n)
  return `${d} ${slots > n ? 'more' : 'fewer'} slot${d === 1 ? '' : 's'}`
}

/** templateTiles() in the picker's order: Fits, Fewer slots (most first), More slots (fewest first), then the rest. */
function pickerOrder(view: ItemView, t: PickTarget, page: BookPage | undefined, n: number): TemplateTile[] {
  const g = layoutGroups(view, t, page, n)
  const tile = (layout: LayoutId, fit: SlotFit | null): TemplateTile => ({
    layout,
    slots: slotCount(layout),
    fit,
    unavailable: fit ? null : unavailableReason(view, t, layout, n, page),
    notResizable: isResizable(layout) ? null : NOT_RESIZABLE[layout] ?? 'This layout cannot be resized.',
    current: page?.layout === layout,
  })
  const listed = [...g.fits, ...g.fewer, ...g.more]
  return [
    ...g.fits.map((id) => tile(id, 'fits')),
    ...g.fewer.map((id) => tile(id, 'fewer')),
    ...g.more.map((id) => tile(id, 'more')),
    ...ENTRY_LAYOUTS.filter((id) => !listed.includes(id)).map((id) => tile(id, null)),
  ]
}

/** The tag a gallery thumbnail shows for how a layout matches the page. */
export const FIT_TAG: Record<SlotFit, string> = { fits: 'Fits', fewer: 'Fewer slots', more: 'More slots' }

/** What the default choice does, in a few words, under a gallery thumbnail ('' when every photo has a slot). */
export function templateNote(fit: SlotFit | null, slots: number, n: number): string {
  if (fit === 'fewer') return `${n - slots} photo${n - slots === 1 ? '' : 's'} move${n - slots === 1 ? 's' : ''} to a new page`
  if (fit === 'more') return `${slots - n} empty slot${slots - n === 1 ? '' : 's'}, shared by the photos`
  return ''
}

// ── Review: one layout for the first page of several entries ─────────────────

/** A selected item and its pages now, in order. */
export interface BatchItem {
  view: ItemView
  pages: BookPage[]
}

const firstPartWords = (v: ItemView) => v.segments.find((s) => s.seg === 0)?.words ?? v.words
const FIRST: PickTarget = { seg: 0, page: 0 }

/** The photos meant for an item's first page (Review works on first pages only). */
export function firstPageIds(b: BatchItem): string[] {
  return targetPhotos(b.view.item.photo_ids, b.pages, FIRST, firstPartWords(b.view))
}

/**
 * The layouts Review offers for the first page of every selected item: those
 * with a slot for every photo on each (applied at once, as before), and
 * those every item can take but some only with fewer or more slots (applied
 * after a summary, with one choice for all).
 */
export function batchOptions(items: BatchItem[]): { fitsAll: LayoutId[]; mixed: LayoutId[] } {
  if (items.length === 0) return { fitsAll: [], mixed: [] }
  const per = items.map((b) => {
    const g = layoutGroups(b.view, FIRST, partPages(b.pages, 0)[0], firstPageIds(b).length)
    return { fits: g.fits, all: [...g.fits, ...g.fewer, ...g.more] }
  })
  const fitsAll = per[0].fits.filter((id) => per.every((p) => p.fits.includes(id)))
  const mixed = per[0].all.filter((id) => !fitsAll.includes(id) && per.every((p) => p.all.includes(id)))
  return { fitsAll, mixed }
}

export interface BatchPlan {
  itemId: string
  fit: SlotFit | null
  before: PickFields
  after: PickFields
  /** One line for the item. */
  summary: string
}

/**
 * Review: `layout` on the first page of each item, with one choice for the
 * photos past its slots and one for its empty slots. `paginateAll` lays out
 * the whole book with the given items changed (once with every change, once
 * more with the later pages' picks carried). A skipped item only gets the
 * layout and the empty slots' choice: its photos stay where they are.
 */
export function planBatch(
  book: Parameters<typeof photoReadings>[0],
  items: BatchItem[],
  layout: LayoutId,
  choice: PickChoice,
  paginateAll: (changed: BookItem[]) => { allByItem: Map<string, BookPage[]> } | null,
): BatchPlan[] | null {
  const staged = items.map((b) => {
    const ids = firstPageIds(b)
    const before = pickFieldsOf(b.view.item)
    const fit = slotFit(layout, ids.length)
    const f: PickFields = b.view.item.included
      ? stagePick(before, b.pages, FIRST, ids, layout, choice)
      : { ...before, layout_override: layout, photo_sizes: fit === 'more' ? withEmpty(before.photo_sizes, { layout, photoIds: ids }, choice.empty) : before.photo_sizes }
    return { b, ids, before, fit, f }
  })
  // Every page of the item, printed and left out (050): picks count them all.
  const pagesIn = (p: { allByItem: Map<string, BookPage[]> }, id: string) => p.allByItem.get(id) ?? []
  const first = paginateAll(staged.map((x) => ({ ...x.b.view.item, ...x.f })))
  if (!first) return null
  const finals = staged.map((x) => (x.b.view.item.included ? finishPick(x.f, FIRST, x.b.pages, pagesIn(first, x.b.view.item.id)) : { fields: x.f, paused: [] }))
  const after = paginateAll(staged.map((x, i) => ({ ...x.b.view.item, ...finals[i].fields }))) ?? first
  return staged.map((x, i) => {
    const id = x.b.view.item.id
    const d = x.b.view.item.included
      ? describePick({ book, layout, choice, ids: x.ids, t: FIRST, before: x.b.pages, after: pagesIn(after, id), paused: finals[i].paused })
      : null
    const paused = finals[i].paused.length > 0 ? ' A later page\'s layout pauses.' : ''
    return {
      itemId: id,
      fit: x.fit,
      before: x.before,
      after: finals[i].fields,
      summary: d ? d.summary + paused : `${LAYOUTS[layout].label}: skipped in the book; the layout applies when it is included.`,
    }
  })
}
