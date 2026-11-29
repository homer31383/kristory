import type { BookPhotoSize } from '../types'
import { LAYOUTS, MIN_PHOTO_PX, type LayoutId } from './catalog'

/**
 * Photo sizes per page (049, book_items.photo_sizes). A page's photo area
 * can grow into the space its text leaves empty ("Fill the page", or a
 * height in px up to that room), and dividers between its rows and columns
 * can move. Neither ever changes which words print on the page: growth only
 * takes room the text does not use (measured on the real page, fit.tsx
 * measureRoom()), and dividers move inside the photo area, whose outside
 * size stays the same. So pages are never repaginated for a size, and the
 * sizes are applied after pagination, as crops are.
 *
 * A size belongs to the page's photos (in slot order) and layout: a page
 * with other photos or another layout does not use it (the item gets the
 * soft flag "Photo sizes not used") and uses it again when it comes back.
 *
 * Geometry: every rectangle is in px on the 672 px page, built from the
 * layout's own photo rectangles under the page's Edge safety and side
 * (baseRectPx() in edge.ts). With no sizes the rectangles are exactly those,
 * so a page with no sizes prints as before.
 *
 * A layout with more slots than the page has photos (a layout picked by
 * hand, or a photo taken off the page) fills its first slots. Its empty
 * slots either share their space with the photos (the default, `share`:
 * geoOf() merges them, see there) or print empty in the page color
 * (`blank`, stored as `empty: 'blank'` on the page's sizes). Either way the
 * photo area's outside stays where the layout puts it, so the words on the
 * page never change.
 */

/** A rectangle in px on the 672 px page (the same shape as RectPx in edge.ts). */
export interface RectPx {
  x: number
  y: number
  w: number
  h: number
}

/** No photo gets smaller than 0.75 in on a side. */
export const MIN_CELL_PX = 72
/** A drag lands on a snap point within this many page px of it. */
export const SNAP_PX = 8

/** What a page's sizes resolve to: growth in px (already within the room) and divider positions. */
export interface PageSizes {
  grow: number
  rows: number[] | null
  cols: (number[] | null)[] | null
  /**
   * The page has this many photos, fewer than its layout's slots, and they
   * share the empty slots' space (geoOf()). Missing or null: every slot as
   * designed; `rows` and `cols` then divide the layout's own slots.
   */
  share?: number | null
}

/** What a page does with slots it has no photo for: the photos share their space, or they print empty. */
export type EmptySlots = 'share' | 'blank'

/**
 * How a layout's photo area divides:
 *  - rows: rows of photos, top to bottom (slot indices per row); `rows` are
 *    the dividers between rows, `cols[r]` the dividers inside row r.
 *  - grid: a large photo beside a column of `column` photos (Photo grid: 2,
 *    Hero with a side strip: 3); `cols[0]` is the divider between the large
 *    photo and the column, `rows` the ones between the column's photos.
 *  - trio: Navy three photos, three columns (the middle one set lower);
 *    `cols[0]` are the dividers between them.
 *  - mosaic: Mixed mosaic, a large photo beside a column of two above a row
 *    of `bottom` photos; `rows[0]` is the divider between the top and the
 *    row, `rows[1]` the one between the column's two photos, `cols[0]` the
 *    one between the large photo and the column, `cols[1]` the row's.
 * `min`: no photo smaller than this on a side (px; MIN_CELL_PX when left
 * out; the photo templates keep MIN_PHOTO_PX, 1.5 in). `grow` false: the
 * photo area keeps its height (the photo templates).
 */
type Model =
  | { kind: 'rows'; rows: number[][]; grow: boolean; min?: number }
  | { kind: 'grid'; column?: number; grow?: boolean; min?: number }
  | { kind: 'trio'; min?: number }
  | { kind: 'mosaic'; bottom: number; min?: number }

/** The photo templates' models: as drawn, dividers only, every photo at 1.5 in or more. */
const tmpl = (rows: number[][]): Model => ({ kind: 'rows', rows, grow: false, min: MIN_PHOTO_PX })

const MODELS: Partial<Record<LayoutId, Model>> = {
  'photo-day': { kind: 'rows', rows: [[0], [1, 2]], grow: true },
  'grid-day': { kind: 'grid' },
  'white-mosaic': { kind: 'rows', rows: [[0, 1], [2, 3]], grow: true },
  'white-five': { kind: 'rows', rows: [[0], [1, 2], [3, 4]], grow: true },
  'white-six': { kind: 'rows', rows: [[0, 1], [2, 3], [4, 5]], grow: true },
  'navy-trio': { kind: 'trio' },
  'two-authors': { kind: 'rows', rows: [[0, 1]], grow: true },
  'text-day': { kind: 'rows', rows: [[0]], grow: true },
  milestone: { kind: 'rows', rows: [[0]], grow: true },
  'navy-top': { kind: 'rows', rows: [[0]], grow: true },
  // The band runs the page's height: only the divider between its two photos moves.
  'band-text': { kind: 'rows', rows: [[0], [1]], grow: false },
  'tall-pair': tmpl([[0, 1]]),
  'wide-stack': tmpl([[0], [1]]),
  'hero-two': tmpl([[0], [1, 2]]),
  'three-cols': tmpl([[0, 1, 2]]),
  'hero-three': tmpl([[0], [1, 2, 3]]),
  'side-strip': { kind: 'grid', column: 3, grow: false, min: MIN_PHOTO_PX },
  'two-three': tmpl([[0, 1], [2, 3, 4]]),
  'pano-four': tmpl([[0], [1, 2], [3, 4]]),
  'grid-six': tmpl([[0, 1, 2], [3, 4, 5]]),
  'grid-wide': tmpl([[0, 1], [2, 3], [4, 5]]),
  'mosaic-six': { kind: 'mosaic', bottom: 3, min: MIN_PHOTO_PX },
}

/** Why a layout with photos cannot be resized, in words for the panel. */
export const NOT_RESIZABLE: Partial<Record<LayoutId, string>> = {
  'full-bleed': 'Full photo already fills the page.',
  'navy-panel': 'Photo with navy panel already fills the page.',
  'split-day': 'Split photo keeps the photo and the text column as fixed halves: resizing either would move the text.',
  'navy-frame': "The framed portrait's frame is drawn to the photo's size.",
  'mid-arch': 'The arch is a fixed shape.',
  opener: 'Chapter openers are not resized.',
  inset: 'The inset sits over the large photo.',
}

export function isResizable(layout: LayoutId): boolean {
  return !!MODELS[layout]
}

/** Whether the photo area of this layout can grow into unused space (every resizable layout but Banded text). */
export function canGrow(layout: LayoutId): boolean {
  const m = MODELS[layout]
  return !!m && canGrowModel(m)
}

const canGrowModel = (m: Model) => (m.kind === 'rows' ? m.grow : m.kind === 'mosaic' ? false : m.kind === 'grid' ? m.grow !== false : true)
/** The smallest side a photo of this model may have, in px. */
const minOf = (m: Model) => m.min ?? MIN_CELL_PX

const sum = (a: number[]) => a.reduce((n, x) => n + x, 0)
const diffs = (pos: number[]) => [...pos, 1].map((p, i) => p - (i === 0 ? 0 : pos[i - 1]))
/** Cumulative fractions of `sizes` (the dividers between them). */
const positionsOf = (sizes: number[]) => {
  const total = sum(sizes)
  const out: number[] = []
  let acc = 0
  for (let i = 0; i < sizes.length - 1; i++) {
    acc += sizes[i]
    out.push(total > 0 ? acc / total : (i + 1) / sizes.length)
  }
  return out
}

/** Sizes from divider positions, when every part keeps `min` px (MIN_CELL_PX); null otherwise (the layout's own split is used). */
function split(pos: number[] | null | undefined, count: number, avail: number, min = MIN_CELL_PX): number[] | null {
  if (!pos || pos.length !== count - 1 || count < 2) return null
  if (!pos.every((p, i) => Number.isFinite(p) && p > 0 && p < 1 && (i === 0 || p > pos[i - 1]))) return null
  const parts = diffs(pos).map((f) => f * avail)
  return parts.every((p) => p >= min - 0.5) ? parts : null
}

/** Parts of `avail` in the proportion of `sizes`. */
const inProportion = (sizes: number[], avail: number) => sizes.map((x) => (x * avail) / sum(sizes))

/** Whole-pixel edges from part sizes, so the parts and gaps add up exactly. */
function lay(start: number, parts: number[], gaps: number[]): { at: number; size: number }[] {
  const out: { at: number; size: number }[] = []
  let exact = start
  let prev = Math.round(start)
  parts.forEach((p, i) => {
    exact += p
    const end = Math.round(exact)
    out.push({ at: prev, size: end - prev })
    exact += gaps[i] ?? 0
    prev = Math.round(exact)
  })
  return out
}

interface RowGeo {
  slots: number[]
  y: number
  h: number
  x: number
  /** Gaps between the photos in the row. */
  gaps: number[]
  widths: number[]
}

function rowsGeo(rows: number[][], base: RectPx[]): { rows: RowGeo[]; gaps: number[] } {
  const geo = rows.map((slots) => {
    const first = base[slots[0]]
    return {
      slots,
      y: first.y,
      h: first.h,
      x: first.x,
      gaps: slots.slice(1).map((i, k) => base[i].x - (base[slots[k]].x + base[slots[k]].w)),
      widths: slots.map((i) => base[i].w),
    }
  })
  const gaps = geo.slice(1).map((r, k) => r.y - (geo[k].y + geo[k].h))
  return { rows: geo, gaps }
}

/** A layout's model and the slot rectangles it divides, one per photo. */
interface Geo {
  model: Model
  base: RectPx[]
}

/**
 * The model and rectangles a page divides with: the layout's own, or, on a
 * page whose `share` photos (fewer than its slots) share the empty slots'
 * space, the photos' merged ones. The photos fill the first slots, so the
 * empty ones are the last:
 *  - rows: each row's photos share the whole row (in their designed
 *    proportion); a row with no photo gives its height and gap to the rows
 *    above, in their designed proportion;
 *  - Photo grid: two photos make one row (the small photo takes the whole
 *    column), one photo takes the page's width;
 *  - Navy three photos: fewer, wider columns over the same width, each
 *    keeping its own top (the middle one its drop).
 * The photo area's outside never changes, so neither do the words.
 */
function geoOf(layout: LayoutId, base: RectPx[], share?: number | null): Geo | null {
  const m = MODELS[layout]
  if (!m) return null
  const n = share ?? base.length
  if (n >= base.length || n < 1) return { model: m, base }
  if (m.kind === 'rows') return shareRows(m, base, n)
  if (m.kind === 'grid') return shareGrid(m, base, n)
  if (m.kind === 'mosaic') return shareMosaic(m, base, n)
  const first = base[0]
  const last = base[base.length - 1]
  const gap = base.length > 1 ? base[1].x - (first.x + first.w) : 0
  const kept = base.slice(0, n)
  const widths = kept.map((r) => r.w)
  const width = last.x + last.w - first.x - gap * (n - 1)
  const xs = lay(first.x, widths.map((w) => (w * width) / sum(widths)), kept.slice(1).map(() => gap))
  return { model: { kind: 'trio' }, base: kept.map((r, i) => ({ x: xs[i].at, y: r.y, w: xs[i].size, h: r.h })) }
}

/**
 * A large photo beside a column, with fewer photos than slots: the column's
 * photos share its height (in their designed proportion, gaps kept); one
 * left in the column takes its whole height; with no column the large photo
 * takes the width.
 */
function shareGrid(m: Extract<Model, { kind: 'grid' }>, base: RectPx[], n: number): Geo | null {
  const [big, ...col] = base
  if (!big || col.length === 0) return null
  const grow = m.grow !== false
  if (n === 1) return { model: { kind: 'rows', rows: [[0]], grow, min: m.min }, base: [{ ...big, w: col[0].x + col[0].w - big.x }] }
  if (n === 2) return { model: { kind: 'rows', rows: [[0, 1]], grow, min: m.min }, base: [big, { x: col[0].x, y: big.y, w: col[0].w, h: big.h }] }
  const gaps = col.slice(1).map((c, k) => c.y - (col[k].y + col[k].h))
  const kept = col.slice(0, n - 1)
  const keptGaps = gaps.slice(0, kept.length - 1)
  const avail = big.h - sum(keptGaps)
  const ys = lay(big.y, inProportion(kept.map((c) => c.h), avail), keptGaps)
  return {
    model: { kind: 'grid', column: kept.length, grow: m.grow, min: m.min },
    base: [big, ...kept.map((c, k) => ({ x: c.x, y: ys[k].at, w: c.w, h: ys[k].size }))],
  }
}

/**
 * Mixed mosaic with fewer photos than slots: the row's photos share its
 * width; with no row left, the top (a large photo beside a column) takes
 * the row's height too, and shares as a grid.
 */
function shareMosaic(m: Extract<Model, { kind: 'mosaic' }>, base: RectPx[], n: number): Geo | null {
  const [big, a, b, ...row] = base
  if (!big || !a || !b || row.length === 0) return null
  if (n >= 4) {
    const keep = n - 3
    const gaps = row.slice(1).map((r, k) => r.x - (row[k].x + row[k].w))
    const width = row[row.length - 1].x + row[row.length - 1].w - row[0].x
    const keptGaps = gaps.slice(0, keep - 1)
    const xs = lay(row[0].x, inProportion(row.slice(0, keep).map((r) => r.w), width - sum(keptGaps)), keptGaps)
    return { model: { kind: 'mosaic', bottom: keep, min: m.min }, base: [big, a, b, ...xs.map((x) => ({ x: x.at, y: row[0].y, w: x.size, h: row[0].h }))] }
  }
  // No row: the top runs to the row's bottom, its column's two photos keep their proportion.
  const bottom = row[0].y + row[0].h
  const gs = b.y - (a.y + a.h)
  const h = bottom - big.y
  const ys = lay(a.y, inProportion([a.h, b.h], h - gs), [gs])
  const top: RectPx[] = [{ ...big, h }, { ...a, y: ys[0].at, h: ys[0].size }, { ...b, y: ys[1].at, h: ys[1].size }]
  return shareGrid({ kind: 'grid', column: 2, grow: false, min: m.min }, top, n) ?? { model: { kind: 'grid', column: 2, grow: false, min: m.min }, base: top }
}

function shareRows(m: Extract<Model, { kind: 'rows' }>, base: RectPx[], n: number): Geo {
  const rows = m.rows.filter((r) => r.every((i) => base[i]))
  const g = rowsGeo(rows, base)
  // Rows run in slot order, so the rows with photos are the first ones (the last of them may have lost photos).
  const kept = rows.map((r) => r.filter((i) => i < n)).filter((r) => r.length > 0)
  const end = g.rows[g.rows.length - 1]
  const gaps = g.gaps.slice(0, kept.length - 1)
  const avail = end.y + end.h - g.rows[0].y - sum(gaps)
  const designed = kept.map((_, k) => g.rows[k].h)
  const ys = lay(g.rows[0].y, designed.map((h) => (h * avail) / sum(designed)), gaps)
  const out: RectPx[] = []
  kept.forEach((r, k) => {
    const row = g.rows[k]
    const width = sum(row.widths) + sum(row.gaps)
    const inRow = row.gaps.slice(0, r.length - 1)
    const widths = r.map((_, j) => row.widths[j])
    const xs = lay(row.x, widths.map((w) => (w * (width - sum(inRow))) / sum(widths)), inRow)
    r.forEach((i, j) => {
      out[i] = { x: xs[j].at, y: ys[k].at, w: xs[j].size, h: ys[k].size }
    })
  })
  return { model: { kind: 'rows', rows: kept, grow: m.grow, min: m.min }, base: out }
}

/**
 * Where each photo of a resizable layout prints with these sizes, by slot
 * index, from the layout's own rectangles (`base`, every slot). Null for a
 * layout that does not resize.
 */
export function sizedRects(layout: LayoutId, base: RectPx[], s: PageSizes | null | undefined): RectPx[] | null {
  if (!s) return null
  const g = geoOf(layout, base, s.share)
  if (!g) return null
  const inner = sizedIn(g.model, g.base, s)
  // A slot whose space the photos share prints nothing.
  return inner ? base.map((_, i) => inner[i] ?? { x: 0, y: 0, w: 0, h: 0 }) : null
}

/** sizedRects() on a model and its own rectangles (geoOf()). */
function sizedIn(m: Model, base: RectPx[], s: PageSizes): RectPx[] | null {
  const grow = canGrowModel(m) ? Math.max(0, s.grow) : 0
  const out = base.map((r) => ({ ...r }))
  const min = minOf(m)

  if (m.kind === 'rows') {
    const rows = m.rows.filter((r) => r.every((i) => base[i]))
    if (rows.length === 0) return null
    const g = rowsGeo(rows, base)
    const baseAvail = sum(g.rows.map((r) => r.h))
    const avail = baseAvail + grow
    const heights = split(s.rows, rows.length, avail, min) ?? g.rows.map((r) => (r.h * avail) / baseAvail)
    const ys = lay(g.rows[0].y, heights, g.gaps)
    g.rows.forEach((r, k) => {
      const width = sum(r.widths) + sum(r.gaps)
      const widths = split(s.cols?.[k], r.slots.length, width - sum(r.gaps), min) ?? r.widths
      const xs = lay(r.x, widths, r.gaps)
      r.slots.forEach((i, j) => {
        out[i] = { x: xs[j].at, y: ys[k].at, w: xs[j].size, h: ys[k].size }
      })
    })
    return out
  }

  if (m.kind === 'grid') {
    const [big, ...col] = base
    const k = m.column ?? 2
    if (!big || col.length < k || k < 2) return null
    const a = col[0]
    const gc = a.x - (big.x + big.w)
    const gs = col.slice(1, k).map((c, j) => c.y - (col[j].y + col[j].h))
    const width = a.x + a.w - big.x
    const height = big.h + grow
    const widths = split(s.cols?.[0], 2, width - gc, min) ?? [big.w, a.w]
    const stackAvail = height - sum(gs)
    const baseStack = big.h - sum(gs)
    const heights = split(s.rows, k, stackAvail, min) ?? col.slice(0, k).map((c) => (c.h * stackAvail) / baseStack)
    const xs = lay(big.x, widths, [gc])
    const ys = lay(a.y, heights, gs)
    out[0] = { x: xs[0].at, y: big.y, w: xs[0].size, h: Math.round(big.y + height) - big.y }
    for (let j = 0; j < k; j++) out[1 + j] = { x: xs[1].at, y: ys[j].at, w: xs[1].size, h: ys[j].size }
    return out
  }

  if (m.kind === 'mosaic') {
    const g = mosaicGeo(m, base)
    if (!g) return null
    const tb = split(s.rows ? [s.rows[0]] : null, 2, g.total, 0)
    // The top must keep room for its column's two photos, the row for its own.
    const [top, low] = tb && tb[0] >= 2 * min + g.gs - 0.5 && tb[1] >= min - 0.5 ? tb : [g.big.h, g.row[0].h]
    const widths = split(s.cols?.[0], 2, g.topWidth - g.gc, min) ?? [g.big.w, g.a.w]
    const stack = split(s.rows && s.rows.length > 1 ? [s.rows[1]] : null, 2, top - g.gs, min) ?? inProportion([g.a.h, g.b.h], top - g.gs)
    const rowWidths = split(s.cols?.[1], g.row.length, g.rowWidth - sum(g.rowGaps), min) ?? g.row.map((r) => r.w)
    const xs = lay(g.big.x, widths, [g.gc])
    const ys = lay(g.big.y, [top, low], [g.gt])
    const sy = lay(g.big.y, stack, [g.gs])
    const rx = lay(g.row[0].x, rowWidths, g.rowGaps)
    out[0] = { x: xs[0].at, y: ys[0].at, w: xs[0].size, h: ys[0].size }
    out[1] = { x: xs[1].at, y: sy[0].at, w: xs[1].size, h: sy[0].size }
    out[2] = { x: xs[1].at, y: sy[1].at, w: xs[1].size, h: sy[1].size }
    g.row.forEach((_, j) => {
      out[3 + j] = { x: rx[j].at, y: ys[1].at, w: rx[j].size, h: ys[1].size }
    })
    return out
  }

  // trio: columns side by side, each at its own top (three, or fewer sharing the space)
  const p = base[0]
  const last = base[base.length - 1]
  if (!p) return null
  const gaps = base.slice(1).map((o, i) => o.x - (base[i].x + base[i].w))
  const width = last.x + last.w - p.x
  const widths = split(s.cols?.[0], base.length, width - sum(gaps), min) ?? base.map((o) => o.w)
  const xs = lay(p.x, widths, gaps)
  const h = Math.round(p.h + grow)
  base.forEach((o, i) => {
    out[i] = { x: xs[i].at, y: o.y, w: xs[i].size, h }
  })
  return out
}

/** Mixed mosaic's parts as drawn: the top (a large photo beside a column of two) and the row below. */
function mosaicGeo(m: Extract<Model, { kind: 'mosaic' }>, base: RectPx[]) {
  const [big, a, b, ...rest] = base
  const row = rest.slice(0, m.bottom)
  if (!big || !a || !b || row.length === 0) return null
  const gt = row[0].y - (big.y + big.h)
  return {
    big,
    a,
    b,
    row,
    gt,
    gc: a.x - (big.x + big.w),
    gs: b.y - (a.y + a.h),
    total: row[0].y + row[0].h - big.y - gt,
    topWidth: a.x + a.w - big.x,
    rowGaps: row.slice(1).map((r, k) => r.x - (row[k].x + row[k].w)),
    rowWidth: row[row.length - 1].x + row[row.length - 1].w - row[0].x,
  }
}

// ── Dividers (the panel's sliders and the preview's handles) ────────────────

/** One thing that moves: a divider between photos, or the photo area's height ('grow'). */
export interface Divider {
  /** 'grow', 'rows:<k>' (between row k and k + 1, or Photo grid's two small photos) or 'cols:<row>:<k>'. */
  id: string
  /** The axis it moves along: 'y' moves up and down (a horizontal line), 'x' left and right. */
  axis: 'x' | 'y'
  label: string
  /** Slots on each side (above or left, below or right). */
  before: number[]
  after: number[]
  /** Its position: a fraction 0 to 1 of `span` (dividers), or px of growth (grow). */
  value: number
  min: number
  max: number
  /** px the fraction is of; 1 for grow. */
  span: number
  /** Where the divider sits on the page (its line), for the preview's handle. */
  line: { x: number; y: number; length: number }
}

/** Slots in words: "photo 2", "photos 2 and 3"; with `filled`, a slot past the page's photos is "the empty space". */
const names = (slots: number[], filled?: number | null) => {
  const photos = slots.filter((i) => filled == null || i < filled)
  const list = photos.length === 0 ? [] : [photos.length === 1 ? `photo ${photos[0] + 1}` : `photos ${photos.map((i) => i + 1).join(' and ')}`]
  if (photos.length < slots.length) list.push('the empty space')
  return list.join(' and ')
}

/** The sizes now in force on a page as full positions (the layout's own split where none is set). */
function positions(g: Geo, s: PageSizes): { rows: number[]; cols: number[][] } {
  const { model: m, base } = g
  const rects = sizedIn(m, base, s) ?? base
  if (m.kind === 'rows') {
    const rows = m.rows.filter((r) => r.every((i) => base[i]))
    return {
      rows: positionsOf(rows.map((r) => rects[r[0]].h)),
      cols: rows.map((r) => positionsOf(r.map((i) => rects[i].w))),
    }
  }
  if (m.kind === 'grid') {
    const k = m.column ?? 2
    return { rows: positionsOf(rects.slice(1, 1 + k).map((r) => r.h)), cols: [positionsOf([rects[0].w, rects[1].w])] }
  }
  if (m.kind === 'mosaic') {
    return {
      rows: [...positionsOf([rects[0].h, rects[3].h]), ...positionsOf([rects[1].h, rects[2].h])],
      cols: [positionsOf([rects[0].w, rects[1].w]), positionsOf(rects.slice(3, 3 + m.bottom).map((r) => r.w))],
    }
  }
  return { rows: [], cols: [positionsOf(rects.map((r) => r.w))] }
}

/**
 * The dividers of a resizable page with these sizes (null: as designed),
 * and its photo area's height when it can grow. `room` is the px the text
 * leaves (measureRoom()); without it the height cannot grow. With
 * `sizes.share` the dividers are those between the photos as they share the
 * empty slots' space. `filled` (the page's photo count) names a slot past
 * the photos "the empty space" (a page that leaves its empty slots empty).
 */
export function dividersOf(layout: LayoutId, designBase: RectPx[], sizes: PageSizes | null, room: number, filled?: number | null): Divider[] {
  const s: PageSizes = sizes ?? { grow: 0, rows: null, cols: null }
  const g0 = geoOf(layout, designBase, s.share)
  if (!g0) return []
  const { model: m, base } = g0
  const rects = sizedIn(m, base, s) ?? base
  const pos = positions(g0, s)
  const out: Divider[] = []
  const grow = canGrowModel(m) ? Math.max(0, Math.min(s.grow, room)) : 0
  const minPx = minOf(m)
  const range = (p: number[], k: number, span: number) => ({
    min: (k === 0 ? 0 : p[k - 1]) + minPx / span,
    max: (k === p.length - 1 ? 1 : p[k + 1]) - minPx / span,
  })

  if (m.kind === 'rows') {
    const rows = m.rows.filter((r) => r.every((i) => base[i]))
    const g = rowsGeo(rows, base)
    const avail = sum(g.rows.map((r) => r.h)) + grow
    rows.slice(1).forEach((r, k) => {
      const above = rects[rows[k][0]]
      const below = rects[r[0]]
      const left = Math.min(...[...rows[k], ...r].map((i) => rects[i].x))
      const right = Math.max(...[...rows[k], ...r].map((i) => rects[i].x + rects[i].w))
      out.push({
        id: `rows:${k}`,
        axis: 'y',
        // Rows of one photo each are named by their photos; rows of several by their place.
        label: rows[k].length === 1 && r.length === 1 ? `Height: ${names(rows[k], filled)} and ${names(r, filled)}` : `Height: row ${k + 1} and row ${k + 2}`,
        before: rows[k],
        after: r,
        value: pos.rows[k],
        ...range(pos.rows, k, avail),
        span: avail,
        line: { x: left, y: (above.y + above.h + below.y) / 2, length: right - left },
      })
    })
    rows.forEach((r, row) => {
      const width = sum(g.rows[row].widths) + sum(g.rows[row].gaps)
      const span = width - sum(g.rows[row].gaps)
      r.slice(1).forEach((i, k) => {
        const a = rects[r[k]]
        const b = rects[i]
        out.push({
          id: `cols:${row}:${k}`,
          axis: 'x',
          label: `Width: ${names([r[k]], filled)} and ${names([i], filled)}`,
          before: [r[k]],
          after: [i],
          value: pos.cols[row][k],
          ...range(pos.cols[row], k, span),
          span,
          line: { x: (a.x + a.w + b.x) / 2, y: a.y, length: a.h },
        })
      })
    })
  } else if (m.kind === 'grid') {
    const k = m.column ?? 2
    const column = Array.from({ length: k }, (_, j) => 1 + j)
    const gc = base[1].x - (base[0].x + base[0].w)
    const gs = column.slice(1).map((i) => base[i].y - (base[i - 1].y + base[i - 1].h))
    const width = base[1].x + base[1].w - base[0].x
    const stack = base[0].h + grow - sum(gs)
    out.push({
      id: 'cols:0:0',
      axis: 'x',
      label: `Width: ${names([0], filled)} and ${names(column, filled)}`,
      before: [0],
      after: column,
      value: pos.cols[0][0],
      ...range(pos.cols[0], 0, width - gc),
      span: width - gc,
      line: { x: (rects[0].x + rects[0].w + rects[1].x) / 2, y: rects[0].y, length: rects[0].h },
    })
    column.slice(1).forEach((i, j) => {
      out.push({
        id: `rows:${j}`,
        axis: 'y',
        label: `Height: ${names([i - 1], filled)} and ${names([i], filled)}`,
        before: [i - 1],
        after: [i],
        value: pos.rows[j],
        ...range(pos.rows, j, stack),
        span: stack,
        line: { x: rects[i].x, y: (rects[i - 1].y + rects[i - 1].h + rects[i].y) / 2, length: rects[i].w },
      })
    })
  } else if (m.kind === 'mosaic') {
    const g = mosaicGeo(m, base)
    if (!g) return []
    const row = g.row.map((_, j) => 3 + j)
    const top = rects[0].h
    // The top keeps room for its column's two photos; the row keeps its own.
    out.push({
      id: 'rows:0',
      axis: 'y',
      label: 'Height: the top and the row below',
      before: [0, 1, 2],
      after: row,
      value: pos.rows[0],
      min: (2 * minPx + g.gs) / g.total,
      max: 1 - minPx / g.total,
      span: g.total,
      line: { x: g.big.x, y: (rects[0].y + rects[0].h + rects[3].y) / 2, length: g.rowWidth },
    })
    out.push({
      id: 'cols:0:0',
      axis: 'x',
      label: `Width: ${names([0], filled)} and ${names([1, 2], filled)}`,
      before: [0],
      after: [1, 2],
      value: pos.cols[0][0],
      ...range(pos.cols[0], 0, g.topWidth - g.gc),
      span: g.topWidth - g.gc,
      line: { x: (rects[0].x + rects[0].w + rects[1].x) / 2, y: rects[0].y, length: rects[0].h },
    })
    out.push({
      id: 'rows:1',
      axis: 'y',
      label: `Height: ${names([1], filled)} and ${names([2], filled)}`,
      before: [1],
      after: [2],
      value: pos.rows[1],
      min: minPx / (top - g.gs),
      max: 1 - minPx / (top - g.gs),
      span: top - g.gs,
      line: { x: rects[1].x, y: (rects[1].y + rects[1].h + rects[2].y) / 2, length: rects[1].w },
    })
    const rowSpan = g.rowWidth - sum(g.rowGaps)
    row.slice(1).forEach((i, k) => {
      const a = rects[i - 1]
      const b = rects[i]
      out.push({
        id: `cols:1:${k}`,
        axis: 'x',
        label: `Width: ${names([i - 1], filled)} and ${names([i], filled)}`,
        before: [i - 1],
        after: [i],
        value: pos.cols[1][k],
        ...range(pos.cols[1], k, rowSpan),
        span: rowSpan,
        line: { x: (a.x + a.w + b.x) / 2, y: a.y, length: a.h },
      })
    })
  } else {
    const gaps = base.slice(1).map((o, i) => o.x - (base[i].x + base[i].w))
    const span = base[base.length - 1].x + base[base.length - 1].w - base[0].x - sum(gaps)
    base.slice(1).forEach((_, k) => {
      const a = rects[k]
      const b = rects[k + 1]
      out.push({
        id: `cols:0:${k}`,
        axis: 'x',
        label: `Width: ${names([k], filled)} and ${names([k + 1], filled)}`,
        before: [k],
        after: [k + 1],
        value: pos.cols[0][k],
        ...range(pos.cols[0], k, span),
        span,
        line: { x: (a.x + a.w + b.x) / 2, y: Math.min(a.y, b.y), length: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) },
      })
    })
  }

  if (canGrowModel(m)) {
    const all = rects.filter((_, i) => base[i])
    const left = Math.min(...all.map((r) => r.x))
    const right = Math.max(...all.map((r) => r.x + r.w))
    const bottom = Math.max(...all.map((r) => r.y + r.h))
    out.push({
      id: 'grow',
      axis: 'y',
      label: 'Photo area height',
      before: base.map((_, i) => i),
      after: [],
      value: grow,
      min: 0,
      max: Math.max(0, room),
      span: 1,
      line: { x: left, y: bottom, length: right - left },
    })
  }
  return out.filter((d) => d.id === 'grow' || d.max - d.min > 1e-6)
}

/** The sizes with one divider set (clamped to its range); positions not yet set are filled in from the page as it is. */
export function setDivider(layout: LayoutId, base: RectPx[], sizes: PageSizes | null, room: number, id: string, value: number): PageSizes {
  const s: PageSizes = sizes ?? { grow: 0, rows: null, cols: null }
  const d = dividersOf(layout, base, s, room).find((x) => x.id === id)
  if (!d) return s
  const v = Math.max(d.min, Math.min(d.max, value))
  if (id === 'grow') return { ...s, grow: Math.round(v) }
  const g = geoOf(layout, base, s.share)
  if (!g) return s
  const pos = positions(g, s)
  const [kind, a, b] = id.split(':')
  if (kind === 'rows') {
    const rows = [...pos.rows]
    rows[Number(a)] = v
    return { ...s, rows }
  }
  const cols: (number[] | null)[] = pos.cols.map((c, row) => (s.cols?.[row] ? [...c] : row === Number(a) ? [...c] : null))
  const row = cols[Number(a)] ?? [...pos.cols[Number(a)]]
  row[Number(b)] = v
  cols[Number(a)] = row
  return { ...s, cols }
}

/** What a photo needs for "uncropped" snap points: its shape and the caption line under it, if any. */
export interface SnapPhoto {
  /** Width over height of the photo, null when unknown. */
  aspect: number | null
  /** px of the slot a caption line under the photo takes (0 for none). */
  band: number
}

export interface SnapPoint {
  value: number
  label: string
}

/**
 * Where a divider snaps: the layout's own position, an even split of the
 * two sides, and the position where a photo beside it shows uncropped (its
 * slot the photo's own shape). For the height: as designed, uncropped, and
 * Fill (all the room). Only points within the divider's range.
 */
export function snapPoints(layout: LayoutId, designBase: RectPx[], sizes: PageSizes | null, room: number, id: string, photos: SnapPhoto[]): SnapPoint[] {
  const s: PageSizes = sizes ?? { grow: 0, rows: null, cols: null }
  const d = dividersOf(layout, designBase, s, room).find((x) => x.id === id)
  const g = geoOf(layout, designBase, s.share)
  if (!d || !g) return []
  const base = g.base
  const rects = sizedIn(g.model, base, s) ?? base
  const design = dividersOf(layout, designBase, { grow: 0, rows: null, cols: null, share: s.share }, room).find((x) => x.id === id)
  const out: SnapPoint[] = []
  const add = (value: number, label: string) => {
    if (!Number.isFinite(value) || value < d.min - 1e-9 || value > d.max + 1e-9) return
    if (out.some((p) => Math.abs(p.value - value) * d.span < 1)) return
    out.push({ value, label })
  }
  const shape = (i: number) => photos[i]?.aspect ?? null
  const band = (i: number) => photos[i]?.band ?? 0

  if (id === 'grow') {
    add(0, 'As designed')
    const m = g.model
    const grown = canGrowModel(m) ? Math.max(0, Math.min(s.grow, room)) : 0
    // Uncropped: the growth at which a photo's slot takes its shape, with the other dividers as they are.
    base.forEach((_, i) => {
      const a = shape(i)
      if (!a || !rects[i]) return
      const want = rects[i].w / a + band(i)
      let grow: number | null = null
      if (m?.kind === 'rows') {
        const rows = m.rows.filter((r) => r.every((k) => base[k]))
        const avail = sum(rowsGeo(rows, base).rows.map((r) => r.h))
        const f = rects[i].h / (avail + grown)
        grow = want / f - avail
      } else if (m?.kind === 'trio') grow = want - base[0].h
      else if (m?.kind === 'grid') {
        const gs = base[2].y - (base[1].y + base[1].h)
        if (i === 0) grow = want - base[0].h
        else {
          const f = rects[i].h / (base[0].h + grown - gs)
          grow = want / f + gs - base[0].h
        }
      }
      if (grow !== null) add(Math.round(grow), `Photo ${i + 1} uncropped`)
    })
    if (room > 0) add(room, 'Fill the page')
    return out.sort((x, y) => x.value - y.value)
  }

  if (design) add(design.value, 'As designed')
  const [kind, a] = id.split(':')
  const k = Number(id.split(':').pop())
  const pos = positions(g, s)
  // Mixed mosaic's two row dividers divide different spans (the top from the row, the column's two photos).
  const own = g.model.kind === 'mosaic' && kind === 'rows'
  const list = kind === 'rows' ? pos.rows : pos.cols[Number(a)]
  const lo = own || k === 0 ? 0 : list[k - 1]
  const hi = own || k === list.length - 1 ? 1 : list[k + 1]
  add((lo + hi) / 2, 'Even')
  // Uncropped for a photo before the divider (its far side fixed at lo) or after it (fixed at hi).
  // Between Mixed mosaic's top and its row, only the large photo spans the top's height.
  for (const i of own && id === 'rows:0' ? [0] : d.before) {
    const ar = shape(i)
    if (!ar) continue
    const want = d.axis === 'y' ? rects[i].w / ar + band(i) : (rects[i].h - band(i)) * ar
    add(lo + want / d.span, `Photo ${i + 1} uncropped`)
  }
  for (const i of d.after) {
    const ar = shape(i)
    if (!ar) continue
    const want = d.axis === 'y' ? rects[i].w / ar + band(i) : (rects[i].h - band(i)) * ar
    add(hi - want / d.span, `Photo ${i + 1} uncropped`)
  }
  return out.sort((x, y) => x.value - y.value)
}

/** The nearest snap point within SNAP_PX of `value`, else `value`. */
export function snapTo(value: number, points: SnapPoint[], span: number): number {
  let best: SnapPoint | null = null
  for (const p of points) {
    const dist = Math.abs(p.value - value) * span
    if (dist <= SNAP_PX && (!best || dist < Math.abs(best.value - value) * span)) best = p
  }
  return best ? best.value : value
}

// ── Stored sizes ─────────────────────────────────────────────────────────────

/** What a page tells its sizes: its photos in slot order and its layout. */
export interface SizedPage {
  layout: LayoutId
  photoIds: string[]
}

const samePhotos = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** The stored sizes for this page (its photos and layout), if any. */
export function findSize(list: BookPhotoSize[] | null | undefined, page: SizedPage): BookPhotoSize | null {
  return (list ?? []).find((r) => r.layout === page.layout && Array.isArray(r.photos) && samePhotos(r.photos, page.photoIds)) ?? null
}

/**
 * Stored sizes as they resolve on a page: growth within `room`, positions as
 * stored (checked in sizedRects()), and `share` (the page's photo count when
 * they share the empty slots' space). Null when they change nothing.
 */
export function resolveSizes(rec: BookPhotoSize | null | undefined, layout: LayoutId, room: number, share?: number | null): PageSizes | null {
  if (!isResizable(layout)) return null
  const shared = share != null ? { share } : {}
  if (!rec) return share != null ? { grow: 0, rows: null, cols: null, ...shared } : null
  const grow = canGrow(layout) ? Math.max(0, rec.fill ? room : Math.min(Number(rec.grow) || 0, room)) : 0
  const rows = Array.isArray(rec.rows) && rec.rows.length > 0 ? rec.rows.map(Number) : null
  const cols = Array.isArray(rec.cols) && rec.cols.some((c) => Array.isArray(c) && c.length > 0) ? rec.cols.map((c) => (Array.isArray(c) ? c.map(Number) : null)) : null
  if (grow === 0 && !rows && !cols && share == null) return null
  return { grow, rows, cols, ...shared }
}

/**
 * What a page does with slots it has no photo for: null when it has a photo
 * for every slot (or no photo at all, or its layout keeps its own sizes);
 * else what its stored sizes say, sharing the space by default.
 */
export function emptyMode(page: SizedPage, rec: BookPhotoSize | null | undefined): EmptySlots | null {
  const n = page.photoIds.length
  const slots = LAYOUTS[page.layout]?.slots.length ?? 0
  if (n === 0 || n >= slots || !isResizable(page.layout)) return null
  return rec?.empty === 'blank' ? 'blank' : 'share'
}

/**
 * The page with its stored sizes in force (or none). `room` measures the
 * space the page's text leaves (fit.tsx measureRoom(), on the page as
 * designed); without it the photo area cannot grow. Pages are never
 * repaginated for sizes: this runs on laid-out pages, as crops do.
 */
export function applySizes<P extends SizedPage & { sizes?: PageSizes | null; emptySlots?: EmptySlots | null }>(
  page: P,
  list: BookPhotoSize[] | null | undefined,
  room: ((page: P) => number) | null | undefined,
): P {
  const rec = findSize(list, page)
  // The page as designed: every slot, no sizes (what the room is measured on).
  const plain = page.sizes || page.emptySlots ? { ...page, sizes: null, emptySlots: null } : page
  const mode = emptyMode(page, rec)
  const share = mode === 'share' ? page.photoIds.length : null
  if (!rec && share == null) return mode ? { ...plain, emptySlots: mode } : plain
  const s = resolveSizes(rec, page.layout, rec && wantsRoom(rec) && room ? room(plain) : 0, share)
  if (!s && !mode) return plain
  return { ...plain, sizes: s, emptySlots: mode }
}

/** True when the stored sizes ask for growth (so the page's room has to be measured). */
export function wantsRoom(rec: BookPhotoSize | null | undefined): boolean {
  return !!rec && (!!rec.fill || (Number(rec.grow) || 0) > 0)
}

const round4 = (v: number) => Math.round(v * 10000) / 10000

/**
 * The list with this page's sizes set (`next`: what to keep; null or all
 * defaults removes them). Positions are rounded to 4 places; defaults are
 * left out of the row.
 */
export function withPageSize(
  list: BookPhotoSize[] | null | undefined,
  page: SizedPage,
  next: { fill?: boolean; grow?: number; rows?: number[] | null; cols?: (number[] | null)[] | null; empty?: EmptySlots | null } | null,
): BookPhotoSize[] {
  const rest = (list ?? []).filter((r) => !(r.layout === page.layout && Array.isArray(r.photos) && samePhotos(r.photos, page.photoIds)))
  if (!next) return rest
  const rec: BookPhotoSize = { photos: [...page.photoIds], layout: page.layout }
  if (next.fill) rec.fill = true
  else if ((next.grow ?? 0) > 0) rec.grow = Math.round(next.grow!)
  if (next.rows && next.rows.length > 0) rec.rows = next.rows.map(round4)
  if (next.cols && next.cols.some((c) => c && c.length > 0)) rec.cols = next.cols.map((c) => (c && c.length > 0 ? c.map(round4) : null))
  // Sharing the empty slots' space is the default, so only "leave them empty" is stored.
  if (next.empty === 'blank') rec.empty = 'blank'
  if (!rec.fill && !rec.grow && !rec.rows && !rec.cols && !rec.empty) return rest
  return [...rest, rec]
}

/**
 * The list with this page's empty slots set to share their space or print
 * empty. Growth and Fill stay; the dividers go back to the layout's when the
 * choice changes, since they divide different photos.
 */
export function withEmpty(list: BookPhotoSize[] | null | undefined, page: SizedPage, mode: EmptySlots): BookPhotoSize[] {
  const rec = findSize(list, page)
  const same = (rec?.empty === 'blank' ? 'blank' : 'share') === mode
  return withPageSize(list, page, {
    fill: rec?.fill,
    grow: rec?.grow,
    rows: same ? rec?.rows ?? null : null,
    cols: same ? rec?.cols ?? null : null,
    empty: mode,
  })
}

/** True when a stored size holds more than the empty slots' choice (growth or dividers). */
export function hasSizes(rec: BookPhotoSize | null | undefined): boolean {
  return !!rec && (!!rec.fill || (Number(rec.grow) || 0) > 0 || (rec.rows?.length ?? 0) > 0 || (rec.cols ?? []).some((c) => (c?.length ?? 0) > 0))
}

/** The stored sizes no page of the item uses (its photos or layout changed). */
export function unusedSizes(list: BookPhotoSize[] | null | undefined, pages: SizedPage[]): BookPhotoSize[] {
  return (list ?? []).filter((r) => !pages.some((p) => p.layout === r.layout && Array.isArray(r.photos) && samePhotos(r.photos, p.photoIds)))
}

/** The book photo ids in each stored size remapped (Duplicate book). */
export function remapSizes(list: BookPhotoSize[] | null | undefined, remap: (id: string) => string): BookPhotoSize[] {
  return (list ?? []).map((r) => ({ ...r, photos: (r.photos ?? []).map(remap) }))
}
