import type { BookPageLayout } from '../types'
import { LAYOUTS, MANUAL_ONLY_LAYOUTS, PHOTO_TEMPLATES, isEntryLayout, rankLayouts, type LayoutId } from './catalog'
import { isResizable } from './sizes'
import { isPortrait, type ItemView } from './model'
import { isPlacedByHand, pageOf } from './photoPages'
import type { BookPage } from './paginate'

/**
 * Per-page layouts (043, `book_items.page_layouts`). The item's first page
 * keeps using `layout_override`; every later page can have a layout picked
 * by hand, saved against its position within the segment (`page`) and the
 * segment's page count at the time (`of`).
 *
 * Only a photo page (photos and no words) takes a layout of its own: text
 * that continues an entry is always set as Text day, and a pick holds every
 * photo on the page (a layout with more slots shares or leaves empty the
 * ones it has no photo for), so a pick never changes the page count.
 * When the count differs from `of`, or the page at that position no longer
 * takes the layout, the pick is paused: the page keeps its automatic
 * layout and the item is flagged until "Use them on the same page numbers"
 * or "Clear them".
 */

export interface PageLayoutState {
  /** Pages segment 0 has now. */
  count: number
  /** Pages each segment in force has now (044), by segment. */
  counts: Record<number, number>
  applied: BookPageLayout[]
  paused: BookPageLayout[]
}

/** True for a page whose layout can be picked by hand (after the first page). */
export function isPhotoOnlyPage(page: BookPage): boolean {
  return page.kind === 'continued' && page.blocks.length === 0 && page.photos.length > 0 && !page.quiet
}

/** Layouts that suit a photo page and hold every photo on it, best first. */
export function photoPageOptions(page: BookPage): LayoutId[] {
  if (!isPhotoOnlyPage(page)) return []
  const n = page.photos.length
  const ranked = rankLayouts({
    photoCount: n,
    portraitCount: page.photos.filter((p) => isPortrait(p.photo)).length,
    words: 0,
    milestone: false,
    grids: true,
  })
  const out = ranked.filter((id) => LAYOUTS[id].slots.length >= n)
  if (n === 1 && !out.includes('full-bleed')) out.unshift('full-bleed')
  // The photo templates (2026-11-29) with a slot for every photo, whether or not automatic layout uses them.
  for (const id of PHOTO_TEMPLATES) if (LAYOUTS[id].slots.length === n && !out.includes(id)) out.push(id)
  return out
}

/**
 * True when `layout` may be used on `page` as a pick by hand: it holds every
 * photo on the page, with a slot for each or with more slots than photos
 * (their space shared or left empty, src/book/sizes.ts).
 */
export function pageTakes(page: BookPage | undefined, layout: string): boolean {
  if (!page || !isEntryLayout(layout)) return false
  if (photoPageOptions(page).includes(layout)) return true
  return isPhotoOnlyPage(page) && layout !== 'milestone' && !MANUAL_ONLY_LAYOUTS.includes(layout) && LAYOUTS[layout].slots.length > page.photos.length && isResizable(layout)
}

/**
 * Applies an item's picks to its pages (one segment, in order; the pages are
 * changed in place) and reports which ones were paused. Page 0 is never
 * touched here (layout_override covers it). `byHand` is called on a page
 * before it takes a pick: a layout picked by hand prints the photos in the
 * stored order, never arranged to fit (053).
 */
export function applyPageLayouts(list: BookPageLayout[] | null | undefined, pages: BookPage[], seg = 0, byHand?: (page: BookPage) => void): PageLayoutState {
  const state: PageLayoutState = { count: pages.length, counts: { [seg]: pages.length }, applied: [], paused: [] }
  for (const pl of list ?? []) {
    if (pl.seg !== seg) continue
    // A later segment's first page takes its pick as layout_override does (paginate placed it).
    if (pl.page === 0 && seg > 0) {
      state.applied.push(pl)
      continue
    }
    const page = pages[pl.page]
    if (pl.page >= 1 && pl.of === pages.length && pageTakes(page, pl.layout)) {
      byHand?.(page)
      page.layout = pl.layout as LayoutId
      state.applied.push(pl)
    } else {
      state.paused.push(pl)
    }
  }
  return state
}

/** Picks compare by value (the draft is a JSON copy of the item). */
const plKey = (pl: BookPageLayout) => `${pl.seg}:${pl.page}:${pl.layout}:${pl.of}`

/** The list with page `page` set to `layout` (null: back to automatic), counted against `of` pages. */
export function setPageLayout(list: BookPageLayout[], seg: number, page: number, layout: string | null, of: number): BookPageLayout[] {
  const rest = list.filter((pl) => !(pl.seg === seg && pl.page === page))
  return layout ? [...rest, { seg, page, layout, of }].sort((a, b) => a.seg - b.seg || a.page - b.page) : rest
}

/** The pick for one page, if it is in force. */
export function pageLayoutAt(state: PageLayoutState | undefined, seg: number, page: number): BookPageLayout | null {
  return state?.applied.find((pl) => pl.seg === seg && pl.page === page) ?? null
}

/**
 * "Use them on the same page numbers": each paused pick goes on whatever is
 * now at its page number, counted against today's page count. A pick whose
 * page number is past the end, or whose page no longer takes that layout
 * (a text page, or a different number of photos), is dropped. `kept` and
 * `dropped` say which, for the preview.
 */
export function reusePaused(
  list: BookPageLayout[],
  state: PageLayoutState,
  pages: BookPage[],
): { list: BookPageLayout[]; kept: BookPageLayout[]; dropped: BookPageLayout[] } {
  const kept: BookPageLayout[] = []
  const dropped: BookPageLayout[] = []
  for (const pl of state.paused) {
    const inForce = state.counts[pl.seg] !== undefined
    ;(inForce && pl.page >= 1 && pageTakes(pageInSeg(pages, pl.seg, pl.page), pl.layout) ? kept : dropped).push(pl)
  }
  const pausedSet = new Set(state.paused.map(plKey))
  const next = [...list.filter((pl) => !pausedSet.has(plKey(pl))), ...kept.map((pl) => ({ ...pl, of: state.counts[pl.seg] }))]
  return { list: next.sort((a, b) => a.seg - b.seg || a.page - b.page), kept, dropped }
}

/** Page `page` of segment `seg` among an item's pages (pages carry seg and segPage from paginate). */
export function pageInSeg(pages: BookPage[], seg: number, page: number): BookPage | undefined {
  return pages.filter((p) => (p.seg ?? 0) === seg)[page]
}

/** "Clear them": removes the paused picks, keeps the ones in force. */
export function clearPaused(list: BookPageLayout[], state: PageLayoutState): BookPageLayout[] {
  const pausedSet = new Set(state.paused.map(plKey))
  return list.filter((pl) => !pausedSet.has(plKey(pl)))
}

/**
 * Layouts for an item's first page, best first (the panel's layout picker
 * and Review's layout for several pages): every layout that suits the
 * photos meant for the first page (page 0 when placed by hand) and the
 * item's words; one photo also gets mid-arch.
 */
export function firstPageOptions(view: ItemView, seg = 0): LayoutId[] {
  const mine = view.photos.filter((p) => (p.slot.seg ?? 0) === seg)
  const byHand = isPlacedByHand(mine.map((p) => p.slot))
  const first = byHand ? mine.filter((p) => pageOf(p.slot) === 0) : mine
  const words = seg === 0 && view.segments.length <= 1 ? view.words : view.segments.find((S) => S.seg === seg)?.words ?? 0
  const ids = [
    ...rankLayouts({
      photoCount: first.length,
      portraitCount: first.filter((p) => isPortrait(p.photo)).length,
      words,
      milestone: seg === 0 && !!view.milestone,
      grids: byHand,
    }),
  ]
  if (first.length === 1 && !ids.includes('mid-arch')) ids.push('mid-arch')
  return ids
}

/** Layouts that fit the first page of every one of `views` (Review, several pages at once). */
export function sharedFirstPageOptions(views: ItemView[]): LayoutId[] {
  if (views.length === 0) return []
  const [head, ...rest] = views.map((v) => firstPageOptions(v))
  return head.filter((id) => rest.every((list) => list.includes(id)))
}
