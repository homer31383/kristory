import type { BookPhotoSize } from '../types'
import type { LayoutId } from './catalog'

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
}

/**
 * How a layout's photo area divides:
 *  - rows: rows of photos, top to bottom (slot indices per row); `rows` are
 *    the dividers between rows, `cols[r]` the dividers inside row r.
 *  - grid: Photo grid, a large photo beside a column of two; `cols[0]` is
 *    the divider between the large photo and the column, `rows` the one
 *    between the two small photos.
 *  - trio: Navy three photos, three columns (the middle one set lower);
 *    `cols[0]` are the dividers between them.
 */
type Model = { kind: 'rows'; rows: number[][]; grow: boolean } | { kind: 'grid' } | { kind: 'trio' }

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
}

/** Why a layout with photos cannot be resized, in words for the panel. */
export const NOT_RESIZABLE: Partial<Record<LayoutId, string>> = {
  'full-bleed': 'Full photo already fills the page.',
  'navy-panel': 'Photo with navy panel already fills the page.',
  'split-day': 'Split photo keeps the photo and the text column as fixed halves: resizing either would move the text.',
  'navy-frame': "The framed portrait's frame is drawn to the photo's size.",
  'mid-arch': 'The arch is a fixed shape.',
  opener: 'Chapter openers are not resized.',
}

export function isResizable(layout: LayoutId): boolean {
  return !!MODELS[layout]
}

/** Whether the photo area of this layout can grow into unused space (every resizable layout but Banded text). */
export function canGrow(layout: LayoutId): boolean {
  const m = MODELS[layout]
  return !!m && (m.kind !== 'rows' || m.grow)
}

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

/** Sizes from divider positions, when every part keeps MIN_CELL_PX; null otherwise (the layout's own split is used). */
function split(pos: number[] | null | undefined, count: number, avail: number): number[] | null {
  if (!pos || pos.length !== count - 1 || count < 2) return null
  if (!pos.every((p, i) => Number.isFinite(p) && p > 0 && p < 1 && (i === 0 || p > pos[i - 1]))) return null
  const parts = diffs(pos).map((f) => f * avail)
  return parts.every((p) => p >= MIN_CELL_PX - 0.5) ? parts : null
}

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

/**
 * Where each photo of a resizable layout prints with these sizes, by slot
 * index, from the layout's own rectangles (`base`, every slot). Null for a
 * layout that does not resize.
 */
export function sizedRects(layout: LayoutId, base: RectPx[], s: PageSizes | null | undefined): RectPx[] | null {
  const m = MODELS[layout]
  if (!m || !s) return null
  const grow = canGrow(layout) ? Math.max(0, s.grow) : 0
  const out = base.map((r) => ({ ...r }))

  if (m.kind === 'rows') {
    const rows = m.rows.filter((r) => r.every((i) => base[i]))
    if (rows.length === 0) return null
    const g = rowsGeo(rows, base)
    const baseAvail = sum(g.rows.map((r) => r.h))
    const avail = baseAvail + grow
    const heights = split(s.rows, rows.length, avail) ?? g.rows.map((r) => (r.h * avail) / baseAvail)
    const ys = lay(g.rows[0].y, heights, g.gaps)
    g.rows.forEach((r, k) => {
      const width = sum(r.widths) + sum(r.gaps)
      const widths = split(s.cols?.[k], r.slots.length, width - sum(r.gaps)) ?? r.widths
      const xs = lay(r.x, widths, r.gaps)
      r.slots.forEach((i, j) => {
        out[i] = { x: xs[j].at, y: ys[k].at, w: xs[j].size, h: ys[k].size }
      })
    })
    return out
  }

  if (m.kind === 'grid') {
    const [big, a, b] = base
    if (!big || !a || !b) return null
    const gc = a.x - (big.x + big.w)
    const gs = b.y - (a.y + a.h)
    const width = a.x + a.w - big.x
    const height = big.h + grow
    const widths = split(s.cols?.[0], 2, width - gc) ?? [big.w, a.w]
    const stackAvail = height - gs
    const baseStack = big.h - gs
    const heights = split(s.rows, 2, stackAvail) ?? [(a.h * stackAvail) / baseStack, (b.h * stackAvail) / baseStack]
    const xs = lay(big.x, widths, [gc])
    const ys = lay(a.y, heights, [gs])
    out[0] = { x: xs[0].at, y: big.y, w: xs[0].size, h: Math.round(big.y + height) - big.y }
    out[1] = { x: xs[1].at, y: ys[0].at, w: xs[1].size, h: ys[0].size }
    out[2] = { x: xs[1].at, y: ys[1].at, w: xs[1].size, h: ys[1].size }
    return out
  }

  // trio
  const [p, q, r] = base
  if (!p || !q || !r) return null
  const gap = q.x - (p.x + p.w)
  const width = r.x + r.w - p.x
  const widths = split(s.cols?.[0], 3, width - 2 * gap) ?? [p.w, q.w, r.w]
  const xs = lay(p.x, widths, [gap, gap])
  const h = Math.round(p.h + grow)
  ;[p, q, r].forEach((o, i) => {
    out[i] = { x: xs[i].at, y: o.y, w: xs[i].size, h }
  })
  return out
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

const names = (slots: number[]) => (slots.length === 1 ? `photo ${slots[0] + 1}` : `photos ${slots.map((i) => i + 1).join(' and ')}`)

/** The sizes now in force on a page as full positions (the layout's own split where none is set). */
function positions(layout: LayoutId, base: RectPx[], s: PageSizes): { rows: number[]; cols: number[][] } {
  const rects = sizedRects(layout, base, s) ?? base
  const m = MODELS[layout]
  if (!m) return { rows: [], cols: [] }
  if (m.kind === 'rows') {
    const rows = m.rows.filter((r) => r.every((i) => base[i]))
    return {
      rows: positionsOf(rows.map((r) => rects[r[0]].h)),
      cols: rows.map((r) => positionsOf(r.map((i) => rects[i].w))),
    }
  }
  if (m.kind === 'grid') return { rows: positionsOf([rects[1].h, rects[2].h]), cols: [positionsOf([rects[0].w, rects[1].w])] }
  return { rows: [], cols: [positionsOf([rects[0].w, rects[1].w, rects[2].w])] }
}

/**
 * The dividers of a resizable page with these sizes (null: as designed),
 * and its photo area's height when it can grow. `room` is the px the text
 * leaves (measureRoom()); without it the height cannot grow.
 */
export function dividersOf(layout: LayoutId, base: RectPx[], sizes: PageSizes | null, room: number): Divider[] {
  const m = MODELS[layout]
  if (!m) return []
  const s: PageSizes = sizes ?? { grow: 0, rows: null, cols: null }
  const rects = sizedRects(layout, base, s) ?? base
  const pos = positions(layout, base, s)
  const out: Divider[] = []
  const grow = canGrow(layout) ? Math.max(0, Math.min(s.grow, room)) : 0
  const range = (p: number[], k: number, span: number) => ({
    min: (k === 0 ? 0 : p[k - 1]) + MIN_CELL_PX / span,
    max: (k === p.length - 1 ? 1 : p[k + 1]) - MIN_CELL_PX / span,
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
        label: rows[k].length === 1 && r.length === 1 ? `Height: ${names(rows[k])} and ${names(r)}` : `Height: row ${k + 1} and row ${k + 2}`,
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
          label: `Width: photo ${r[k] + 1} and photo ${i + 1}`,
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
    const gc = base[1].x - (base[0].x + base[0].w)
    const gs = base[2].y - (base[1].y + base[1].h)
    const width = base[1].x + base[1].w - base[0].x
    const stack = base[0].h + grow - gs
    out.push({
      id: 'cols:0:0',
      axis: 'x',
      label: 'Width: photo 1 and photos 2 and 3',
      before: [0],
      after: [1, 2],
      value: pos.cols[0][0],
      ...range(pos.cols[0], 0, width - gc),
      span: width - gc,
      line: { x: (rects[0].x + rects[0].w + rects[1].x) / 2, y: rects[0].y, length: rects[0].h },
    })
    out.push({
      id: 'rows:0',
      axis: 'y',
      label: 'Height: photo 2 and photo 3',
      before: [1],
      after: [2],
      value: pos.rows[0],
      ...range(pos.rows, 0, stack),
      span: stack,
      line: { x: rects[1].x, y: (rects[1].y + rects[1].h + rects[2].y) / 2, length: rects[1].w },
    })
  } else {
    const gap = base[1].x - (base[0].x + base[0].w)
    const span = base[2].x + base[2].w - base[0].x - 2 * gap
    ;[0, 1].forEach((k) => {
      const a = rects[k]
      const b = rects[k + 1]
      out.push({
        id: `cols:0:${k}`,
        axis: 'x',
        label: `Width: photo ${k + 1} and photo ${k + 2}`,
        before: [k],
        after: [k + 1],
        value: pos.cols[0][k],
        ...range(pos.cols[0], k, span),
        span,
        line: { x: (a.x + a.w + b.x) / 2, y: Math.min(a.y, b.y), length: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) },
      })
    })
  }

  if (canGrow(layout)) {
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
  const pos = positions(layout, base, s)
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
export function snapPoints(layout: LayoutId, base: RectPx[], sizes: PageSizes | null, room: number, id: string, photos: SnapPhoto[]): SnapPoint[] {
  const s: PageSizes = sizes ?? { grow: 0, rows: null, cols: null }
  const d = dividersOf(layout, base, s, room).find((x) => x.id === id)
  if (!d) return []
  const rects = sizedRects(layout, base, s) ?? base
  const design = dividersOf(layout, base, { grow: 0, rows: null, cols: null }, room).find((x) => x.id === id)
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
    const m = MODELS[layout]
    const g = canGrow(layout) ? Math.max(0, Math.min(s.grow, room)) : 0
    // Uncropped: the growth at which a photo's slot takes its shape, with the other dividers as they are.
    base.forEach((_, i) => {
      const a = shape(i)
      if (!a || !rects[i]) return
      const want = rects[i].w / a + band(i)
      let grow: number | null = null
      if (m?.kind === 'rows') {
        const rows = m.rows.filter((r) => r.every((k) => base[k]))
        const avail = sum(rowsGeo(rows, base).rows.map((r) => r.h))
        const f = rects[i].h / (avail + g)
        grow = want / f - avail
      } else if (m?.kind === 'trio') grow = want - base[0].h
      else if (m?.kind === 'grid') {
        const gs = base[2].y - (base[1].y + base[1].h)
        if (i === 0) grow = want - base[0].h
        else {
          const f = rects[i].h / (base[0].h + g - gs)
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
  const pos = positions(layout, base, s)
  const list = kind === 'rows' ? pos.rows : pos.cols[Number(a)]
  const lo = k === 0 ? 0 : list[k - 1]
  const hi = k === list.length - 1 ? 1 : list[k + 1]
  add((lo + hi) / 2, 'Even')
  // Uncropped for a photo before the divider (its far side fixed at lo) or after it (fixed at hi).
  for (const i of d.before) {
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

/** Stored sizes as they resolve on a page: growth within `room`, positions as stored (checked in sizedRects()). Null when they change nothing. */
export function resolveSizes(rec: BookPhotoSize | null | undefined, layout: LayoutId, room: number): PageSizes | null {
  if (!rec || !isResizable(layout)) return null
  const grow = canGrow(layout) ? Math.max(0, rec.fill ? room : Math.min(Number(rec.grow) || 0, room)) : 0
  const rows = Array.isArray(rec.rows) && rec.rows.length > 0 ? rec.rows.map(Number) : null
  const cols = Array.isArray(rec.cols) && rec.cols.some((c) => Array.isArray(c) && c.length > 0) ? rec.cols.map((c) => (Array.isArray(c) ? c.map(Number) : null)) : null
  if (grow === 0 && !rows && !cols) return null
  return { grow, rows, cols }
}

/**
 * The page with its stored sizes in force (or none). `room` measures the
 * space the page's text leaves (fit.tsx measureRoom(), on the page as
 * designed); without it the photo area cannot grow. Pages are never
 * repaginated for sizes: this runs on laid-out pages, as crops do.
 */
export function applySizes<P extends SizedPage & { sizes?: PageSizes | null }>(
  page: P,
  list: BookPhotoSize[] | null | undefined,
  room: ((page: P) => number) | null | undefined,
): P {
  const rec = findSize(list, page)
  const plain = page.sizes ? { ...page, sizes: null } : page
  if (!rec) return plain
  const s = resolveSizes(rec, page.layout, wantsRoom(rec) && room ? room(plain) : 0)
  return s ? { ...page, sizes: s } : plain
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
  next: { fill?: boolean; grow?: number; rows?: number[] | null; cols?: (number[] | null)[] | null } | null,
): BookPhotoSize[] {
  const rest = (list ?? []).filter((r) => !(r.layout === page.layout && Array.isArray(r.photos) && samePhotos(r.photos, page.photoIds)))
  if (!next) return rest
  const rec: BookPhotoSize = { photos: [...page.photoIds], layout: page.layout }
  if (next.fill) rec.fill = true
  else if ((next.grow ?? 0) > 0) rec.grow = Math.round(next.grow!)
  if (next.rows && next.rows.length > 0) rec.rows = next.rows.map(round4)
  if (next.cols && next.cols.some((c) => c && c.length > 0)) rec.cols = next.cols.map((c) => (c && c.length > 0 ? c.map(round4) : null))
  if (!rec.fill && !rec.grow && !rec.rows && !rec.cols) return rest
  return [...rest, rec]
}

/** The stored sizes no page of the item uses (its photos or layout changed). */
export function unusedSizes(list: BookPhotoSize[] | null | undefined, pages: SizedPage[]): BookPhotoSize[] {
  return (list ?? []).filter((r) => !pages.some((p) => p.layout === r.layout && Array.isArray(r.photos) && samePhotos(r.photos, p.photoIds)))
}

/** The book photo ids in each stored size remapped (Duplicate book). */
export function remapSizes(list: BookPhotoSize[] | null | undefined, remap: (id: string) => string): BookPhotoSize[] {
  return (list ?? []).map((r) => ({ ...r, photos: (r.photos ?? []).map(remap) }))
}
