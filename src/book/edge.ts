import type { BookPhotoSlot } from '../types'
import { LAYOUTS, PAGE_WIDTH_PX, type LayoutId, type SlotRect } from './catalog'
import { LABEL_INSET_PX } from './captions'
import { sizedRects, type PageSizes } from './sizes'
import { combinedRectsPx, type CombinedLook } from './combinedLook'

/**
 * Edge safety (book_books.edge_safety, 048): how close photos, text and
 * decoration may come to the trim.
 *
 *  - 'off': as designed. Full pages of text can put the page number 0 to
 *    24 px from the trim, and five layouts run photos off the edge.
 *  - 'safe' (Safe margins): page numbers, text and captions keep 0.25 in
 *    (SAFE_PX) from the trim. Photos that are not meant to bleed keep
 *    0.25 in too, and 0.5 in (BINDING_PX) from the binding. Full photo and
 *    Photo with navy panel still run to the edge, and so does any photo
 *    marked "Bleed on purpose" (BookPhotoSlot.bleed) on a layout that
 *    bleeds it by design (MARKABLE_SLOTS). Covers stay as designed.
 *    Page colors, bands and fades always run to the edge.
 *  - 'strict': everything keeps 0.25 in clear (photos 0.5 in from the
 *    binding): full-page photos and the cover photo sit inside with the
 *    page color around them, "Bleed on purpose" does not apply, and sprigs
 *    and leaves that cross the line move just inside it.
 *
 * Each layout has its own safe geometry (photoRectPx()), never a global
 * scale. Text boxes keep their size: a page-height text box ends 0.25 in
 * above the trim (fitFrame()), and where a photo sits in the text's column
 * it gives up exactly that much height, so the same words fit. Text-only
 * columns (Text day without a photo, Two quiet days, Split photo, Banded
 * text, the framed portrait's side column) have 24 px less room on a full
 * page; the text fitter measures that, and a short overflow steps the type
 * down a size as before.
 *
 * Every rectangle here is in px on the 672 px page, in page coordinates
 * (x from the page's left edge). The page side matters: the binding is the
 * right edge of a left page and the left edge of a right page.
 */

export type EdgeSafety = 'off' | 'safe' | 'strict'

/** Missing, null or unknown (a row from before 048): Off, as books printed before. */
export function edgeSafety(v: unknown): EdgeSafety {
  return v === 'safe' || v === 'strict' ? v : 'off'
}

/** New books start with Safe margins; books made before 048 keep the column default, Off. */
export const NEW_BOOK_EDGE: EdgeSafety = 'safe'

export const EDGE_OPTIONS: { value: EdgeSafety; label: string; note: string }[] = [
  { value: 'off', label: 'Off', note: 'As designed. Page numbers on full pages can sit close to the trim, and some photos run off the edge.' },
  {
    value: 'safe',
    label: 'Safe margins (recommended)',
    note:
      'Page numbers, text, captions and photos keep 0.25 in from the trim (photos 0.5 in from the binding). Full-page photos, and photos you mark "Bleed on purpose" in the editor, still run to the edge. Covers stay as designed.',
  },
  {
    value: 'strict',
    label: 'Strict',
    note: 'Everything keeps 0.25 in clear, full-page and cover photos too: they sit inside with the page color around them.',
  },
]

/** 0.25 in on the 672 px page (96 px per inch). */
export const SAFE_PX = 24
/** 0.5 in: photos keep this from the binding. */
export const BINDING_PX = 48

const P = PAGE_WIDTH_PX

export type PageSide = 'left' | 'right'
export type Edge = 'left' | 'right' | 'top' | 'bottom'

export interface RectPx {
  x: number
  y: number
  w: number
  h: number
}

/** The binding (gutter): the right edge of a left page, the left edge of a right page. */
export function bindingEdge(side: PageSide): 'left' | 'right' {
  return side === 'left' ? 'right' : 'left'
}

/** How far something must keep from an edge: 0 when Off; 0.25 in, or 0.5 in at the binding for photos. */
export function edgeNeed(edge: EdgeSafety, side: PageSide, e: Edge, photo: boolean): number {
  if (edge === 'off') return 0
  return photo && e === bindingEdge(side) ? BINDING_PX : SAFE_PX
}

/**
 * Photos a layout runs off the edge by design that Safe margins brings
 * inside unless marked "Bleed on purpose": Split photo's tall photo, Navy
 * photo top's photo, Banded text's two photos.
 */
export const MARKABLE_SLOTS: Partial<Record<LayoutId, number[]>> = {
  'split-day': [0],
  'navy-top': [0],
  'band-text': [0, 1],
}

/** The slot with "Bleed on purpose" on or off; off stores nothing. */
export function withBleed(slot: BookPhotoSlot, on: boolean): BookPhotoSlot {
  const { bleed: _old, ...rest } = slot
  return on ? { ...rest, bleed: true } : rest
}

/** Full-page photo layouts: they bleed under Safe margins; Strict brings them inside. */
export const FULL_PAGE_LAYOUTS: LayoutId[] = ['full-bleed', 'navy-panel']

export function canMarkBleed(layout: LayoutId, index: number): boolean {
  return !!MARKABLE_SLOTS[layout]?.includes(index)
}

function catalogPx(layout: LayoutId, index: number): RectPx | null {
  const s = LAYOUTS[layout]?.slots[index]
  return s ? { x: s.x * P, y: s.y * P, w: s.w * P, h: s.h * P } : null
}

/** Layouts whose photos sit in the text's column: under Edge safety these give up SAFE_PX of height so the text keeps its room. */
const IN_FLOW: Partial<Record<LayoutId, (i: number, r: RectPx) => RectPx>> = {
  'text-day': (_i, r) => ({ ...r, h: r.h - SAFE_PX }),
  // The wide photo gives 14 px, the row of two 10 px.
  'photo-day': (i, r) => (i === 0 ? { ...r, h: r.h - 14 } : { ...r, y: r.y - 14, h: r.h - 10 }),
  'two-authors': (_i, r) => ({ ...r, h: r.h - SAFE_PX }),
  milestone: (_i, r) => ({ ...r, h: r.h - SAFE_PX }),
  'navy-trio': (_i, r) => ({ ...r, h: r.h - SAFE_PX }),
  // The large photo gives 24 px; the two small ones 12 px each.
  'grid-day': (i, r) => (i === 0 ? { ...r, h: r.h - SAFE_PX } : { ...r, y: i === 1 ? r.y : r.y - 12, h: r.h - 12 }),
  // Two rows of photos, 12 px each.
  'white-mosaic': (i, r) => ({ ...r, y: i < 2 ? r.y : r.y - 12, h: r.h - 12 }),
  // Three rows, 8 px each.
  'white-five': (i, r) => ({ ...r, y: r.y - 8 * (i === 0 ? 0 : i < 3 ? 1 : 2), h: r.h - 8 }),
  'white-six': (i, r) => ({ ...r, y: r.y - 8 * Math.floor(i / 2), h: r.h - 8 }),
}

/**
 * Where the photo in slot `index` prints, in px on the page, for the page's
 * side and Edge safety. `marked`: the slot's "Bleed on purpose".
 */
export function photoRectPx(layout: LayoutId, index: number, side: PageSide, edge: EdgeSafety, marked = false): RectPx | null {
  const o = catalogPx(layout, index)
  if (!o || edge === 'off') return o
  const strict = edge === 'strict'
  const bleeds = !strict && marked && canMarkBleed(layout, index)
  // Insets for a photo that touches the page's left or right edge.
  const leftIn = side === 'left' ? SAFE_PX : BINDING_PX
  const rightIn = side === 'left' ? BINDING_PX : SAFE_PX
  const flow = IN_FLOW[layout]
  if (flow) return flow(index, o)
  switch (layout) {
    case 'split-day':
      // The photo's inner edge stays at 300 px, beside the band; the text column is unchanged.
      return bleeds ? o : { x: leftIn, y: SAFE_PX, w: o.x + o.w - leftIn, h: P - 2 * SAFE_PX }
    case 'navy-top':
      // Bleeding or not, the photo gives up 24 px of height so the text keeps its room.
      return bleeds ? { ...o, h: o.h - SAFE_PX } : { x: leftIn, y: SAFE_PX, w: P - leftIn - rightIn, h: o.h - 2 * SAFE_PX }
    case 'band-text':
      return bleeds ? o : { ...o, w: P - rightIn - o.x }
    case 'full-bleed':
    case 'navy-panel':
      return strict ? { x: leftIn, y: SAFE_PX, w: P - leftIn - rightIn, h: P - 2 * SAFE_PX } : o
    case 'cover-b':
    case 'back-b':
      // A cover has no binding of its own: 0.25 in all round.
      return strict ? { x: SAFE_PX, y: SAFE_PX, w: P - 2 * SAFE_PX, h: P - 2 * SAFE_PX } : o
    default:
      return o
  }
}

/** The same as a fraction of the page (a catalog SlotRect), for DPI, crop readings and thumbnails. */
export function photoSlot(layout: LayoutId, index: number, side: PageSide, edge: EdgeSafety, marked = false): SlotRect | null {
  const r = photoRectPx(layout, index, side, edge, marked)
  return r ? { x: r.x / P, y: r.y / P, w: r.w / P, h: r.h / P } : null
}

/** What a page tells the geometry: its layout, side, Edge safety, each photo's "Bleed on purpose" and its photo sizes (049). */
export interface EdgePage {
  layout: LayoutId
  side: PageSide
  edge?: EdgeSafety
  photos: { bleed?: boolean }[]
  /** Photo sizes picked by hand, resolved (sizes.ts); missing or null: as designed. */
  sizes?: PageSizes | null
  /** A combined page's look (051, combinedLook.ts): its photos are placed by it, not by the catalog. */
  combo?: CombinedLook | null
}

/** A combined page's photos (combinedLook.ts), or null for any other page. */
const comboRects = (page: EdgePage): RectPx[] | null =>
  page.layout === 'combined-days' && page.combo ? combinedRectsPx(page.combo, page.photos.length, page.side) : null

/** Every slot of the page's layout where it prints as designed (Edge safety, side, bleed marks), before photo sizes. */
export function designRectsPx(page: EdgePage): RectPx[] {
  const combo = comboRects(page)
  if (combo) return combo
  const n = LAYOUTS[page.layout]?.slots.length ?? 0
  const edge = edgeSafety(page.edge)
  return Array.from({ length: n }, (_, i) => photoRectPx(page.layout, i, page.side, edge, !!page.photos[i]?.bleed) ?? { x: 0, y: 0, w: 0, h: 0 })
}

/** Where the photo in slot `index` of this page prints, in px: as designed, or with the page's photo sizes. */
export function pagePhotoPx(page: EdgePage, index: number): RectPx {
  const combo = comboRects(page)
  if (combo) return combo[index] ?? { x: 0, y: 0, w: 0, h: 0 }
  if (page.sizes) {
    const sized = sizedRects(page.layout, designRectsPx(page), page.sizes)
    if (sized?.[index]) return sized[index]
  }
  return (
    photoRectPx(page.layout, index, page.side, edgeSafety(page.edge), !!page.photos[index]?.bleed) ??
    { x: 0, y: 0, w: 0, h: 0 }
  )
}

/** The same as a fraction of the page, or null for a slot the layout does not have. */
export function pageSlot(page: EdgePage, index: number): SlotRect | null {
  const combo = comboRects(page)
  if (combo) {
    const r = combo[index]
    return r ? { x: r.x / P, y: r.y / P, w: r.w / P, h: r.h / P } : null
  }
  if (page.sizes && LAYOUTS[page.layout]?.slots[index]) {
    const r = pagePhotoPx(page, index)
    return { x: r.x / P, y: r.y / P, w: r.w / P, h: r.h / P }
  }
  return photoSlot(page.layout, index, page.side, edgeSafety(page.edge), !!page.photos[index]?.bleed)
}

/** Whether the photo in slot `index` of this page runs off an edge of the trim. */
export function photoTouchesTrim(page: EdgePage, index: number): boolean {
  const r = pagePhotoPx(page, index)
  return r.w > 0 && (r.x <= 0.5 || r.y <= 0.5 || r.x + r.w >= P - 0.5 || r.y + r.h >= P - 0.5)
}

/**
 * A page-height text box ([data-fit-box]) under Edge safety. Its padding
 * box is the fitter's limit, so it ends SAFE_PX above the trim (the page
 * number never sits lower), and its bottom padding shrinks by as much, so a
 * page with room keeps its page number where it was designed.
 */
export function fitFrame(edge: EdgeSafety | undefined, bottom: number): { height: number | '100%'; bottom: number } {
  return edgeSafety(edge) === 'off' ? { height: '100%', bottom } : { height: P - SAFE_PX, bottom: Math.max(0, bottom - SAFE_PX) }
}

/** The corner label of a caption on a dark or full-page photo: which corner, and its distance in px from that corner's two photo edges. */
export interface LabelSpot {
  h: 'left' | 'right'
  x: number
  v: 'top' | 'bottom'
  y: number
}

/**
 * Where a caption's corner label goes on a photo at `rect`: the bottom
 * right corner, LABEL_INSET_PX inside the photo; on Photo with navy panel
 * the top corner on the outer side (the bottom is the text panel and the
 * page number, which it used to cover on right pages). Under Edge safety a
 * corner on a photo that bleeds moves in so the label keeps 0.25 in from
 * the trim and 0.5 in from the binding.
 */
export function labelSpot(layout: LayoutId, rect: RectPx, side: PageSide, edge: EdgeSafety | undefined): LabelSpot {
  const top = layout === 'navy-panel'
  const h: 'left' | 'right' = top && side === 'left' ? 'left' : 'right'
  const v: 'top' | 'bottom' = top ? 'top' : 'bottom'
  const e = edgeSafety(edge)
  const dist: Record<Edge, number> = { left: rect.x, right: P - rect.x - rect.w, top: rect.y, bottom: P - rect.y - rect.h }
  return {
    h,
    x: Math.max(LABEL_INSET_PX, edgeNeed(e, side, h, true) - dist[h]),
    v,
    y: Math.max(LABEL_INSET_PX, edgeNeed(e, side, v, false) - dist[v]),
  }
}

// ── Decorations under Strict ────────────────────────────────────────────────

export type DecorKind = 'sprig' | 'leaf' | 'dot'

/**
 * The drawn symbols' bounds in their own coordinates (bk-sprig and bk-leaf
 * in layouts/BookDefs.tsx, a 2.5 px dot), with room for the watercolor
 * offset and stroke.
 */
const SYMBOL_BOX: Record<DecorKind, { x0: number; y0: number; x1: number; y1: number }> = {
  sprig: { x0: -17, y0: -67, x1: 19, y1: 5 },
  leaf: { x0: -12, y0: -50, x1: 14, y1: 5 },
  dot: { x0: -3, y0: -3, x1: 3, y1: 3 },
}

/** A decoration's box on the page for `translate(x y) rotate(r) scale(s)`. */
export function decorBox(kind: DecorKind, x: number, y: number, r = 0, s = 1): { x0: number; y0: number; x1: number; y1: number } {
  const b = SYMBOL_BOX[kind]
  const a = (r * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const pts = [
    [b.x0, b.y0],
    [b.x1, b.y0],
    [b.x0, b.y1],
    [b.x1, b.y1],
  ].map(([px, py]) => [x + s * (px * cos - py * sin), y + s * (px * sin + py * cos)])
  return {
    x0: Math.min(...pts.map((p) => p[0])),
    y0: Math.min(...pts.map((p) => p[1])),
    x1: Math.max(...pts.map((p) => p[0])),
    y1: Math.max(...pts.map((p) => p[1])),
  }
}

/** Under Strict, the position that keeps a decoration just inside the 0.25 in line; elsewhere, as designed. */
export function decorAt(edge: EdgeSafety | undefined, kind: DecorKind, x: number, y: number, r = 0, s = 1): { x: number; y: number } {
  if (edgeSafety(edge) !== 'strict') return { x, y }
  const b = decorBox(kind, x, y, r, s)
  const lo = SAFE_PX
  const hi = P - SAFE_PX
  const dx = b.x0 < lo ? lo - b.x0 : b.x1 > hi ? hi - b.x1 : 0
  const dy = b.y0 < lo ? lo - b.y0 : b.y1 > hi ? hi - b.y1 : 0
  return { x: x + dx, y: y + dy }
}
