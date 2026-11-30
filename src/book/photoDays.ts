import { MIN_PHOTO_PX } from './catalog'
import { ARRANGE_GAIN, AUTO_CROP_LIMIT, type SlotScore } from './templateChoice'

/**
 * Combined days with no text (photo-only, 2026-11-30): one page where each
 * day prints its own heading (the script date and weekday) with its photos
 * directly under it, no day chips and no captions.
 *
 * A day's photos are set in rows across its column, each row as wide as
 * the column with the widths in proportion to the photos' shapes (a
 * justified row), so a photo keeps its shape when the row is at its natural
 * height. Every way of splitting a day's photos into rows (at most as many
 * per row as fit at 1.5 in, MIN_PHOTO_PX) is tried, and with "Arrange photos
 * to fit" (053) every order of them too, unless one has "Keep my order".
 *
 * The page height is shared between the rows of every day in proportion to
 * their natural heights (what each day's photos need), never under 1.5 in:
 * when the natural heights fit, every row prints at its natural height and
 * the room left goes between the days; when they do not, every row gives up
 * the same share of its height (rows already at 1.5 in give up nothing). A
 * row shorter than its natural height fills the column when that cuts off
 * PD_FILL_CROP or less of its photos; otherwise its photos keep their shape
 * and the row is narrower than the column (left, under the heading), a photo
 * that would then be under 1.5 in wide (a portrait in a short row) held at
 * 1.5 in and cropped at top and bottom, whichever of the two cuts off less of
 * its worst photo. A row taller than its natural height (held at 1.5 in)
 * fills the column and crops its photos at the sides.
 *
 * Structures: days stacked (one or two days), days side by side in columns
 * (two or three), or two by two (four). Of every structure, split and order,
 * the page that wins: no photo cut by more than AUTO_CROP_LIMIT, fewer faces
 * cut, the most photo printed (each photo's area less what its crop cuts
 * off, in whole percent of the page), the least cropped worst photo, the
 * least on average, fewer rows. An order that moves photos is used only
 * when it does clearly better than the best in the stored order (as
 * bestArrangement() in templateChoice.ts): every photo under the limit where
 * the stored order cannot, fewer faces cut, at least PD_ARRANGE_AREA percent
 * of the page more photo, or a worst photo ARRANGE_GAIN less cropped.
 *
 * The area is the photo templates' (catalog TEMPLATE_AREA): 0.5 in from both
 * side edges, the heading's top at 30 px and the photos ending at 602 px,
 * so Edge safety moves nothing and the folio sits as on a template.
 */

export interface PdRect {
  x: number
  y: number
  w: number
  h: number
}

/** The page area: the photo templates' columns, from the first heading's top to the photos' foot. */
export const PD_AREA = { x: 48, top: 30, w: 564, bottom: 602 }
/** Between the photos of a row, and between a day's rows. */
export const PD_GAP = 8
/** Between days stacked one above the other. */
export const PD_DAY_GAP = 18
/** Most room added between stacked days when the photos leave some. */
export const PD_DAY_GAP_EXTRA = 32
/** Between day columns. */
export const PD_COL_GAP = 16
/** Between a heading and its photos. */
export const PD_HEAD_GAP = 10
/** A row fills its column when that cuts off this share of its photos or less. */
export const PD_FILL_CROP = 0.12
/** Photos change places only for at least this much more photo on the page, in whole percent of the page. */
export const PD_ARRANGE_AREA = 5

export type PdStructure = 'stack' | 'cols' | 'grid'

/** A day's heading: the script date's size, the weekday's, its form, and the room it takes. */
export interface PdHead {
  size: number
  small: number
  weekday: 'long' | 'short'
  /** Its height: the date's line (size x 1.1), and in three narrow columns a second line for the weekday. */
  h: number
}

/** The heading in each structure: the templates' 38 px date when stacked, smaller in columns. */
export function pdHead(structure: PdStructure, days: number): PdHead {
  if (structure === 'stack') return { size: 38, small: 11, weekday: 'long', h: 42 }
  if (structure === 'grid') return { size: 30, small: 10, weekday: 'short', h: 33 }
  // Three columns of 177 px: the weekday (and "continued") may wrap under the date.
  if (days >= 3) return { size: 30, small: 10, weekday: 'short', h: 47 }
  return { size: 32, small: 10, weekday: 'short', h: 36 }
}

/** One day on the page: where its heading and photos are, and the order its photos print in. */
export interface PdDayPlan {
  /** The day's box: from its heading's top to its last row's foot, as wide as its column. */
  x: number
  y: number
  w: number
  h: number
  /** order[j]: the photo (its place in the day's list) printed in place j. */
  order: number[]
  /** Where each photo prints, in printed order (page px). */
  rects: PdRect[]
}

export interface PdPlan {
  structure: PdStructure
  head: PdHead
  days: PdDayPlan[]
}

export interface PdDay {
  /** Width over height of each photo, in the day's order. */
  aspects: number[]
  /** The photos may change places ("Arrange photos to fit", and none has "Keep my order"). */
  arrange: boolean
}

/** How photo `photo` of day `day` prints in a slot of w x h px (its crop, faces and zoom). */
export type PdScore = (day: number, photo: number, w: number, h: number) => SlotScore

/** How many photos fit side by side across `w` px at 1.5 in. */
export const perRow = (w: number): number => Math.max(1, Math.floor((w + PD_GAP) / (MIN_PHOTO_PX + PD_GAP)))

/** Every split of n photos into rows of at most `max` each, fewest rows first. */
export function rowSplits(n: number, max: number): number[][] {
  const out: number[][] = []
  const walk = (left: number, acc: number[]) => {
    if (left === 0) {
      out.push(acc)
      return
    }
    for (let k = Math.min(max, left); k >= 1; k--) walk(left - k, [...acc, k])
  }
  if (n === 0) return [[]]
  walk(n, [])
  return out.sort((a, b) => a.length - b.length)
}

function orders(n: number): number[][] {
  const out: number[][] = []
  const walk = (left: number[], acc: number[]) => {
    if (left.length === 0) {
      out.push(acc)
      return
    }
    for (let k = 0; k < left.length; k++) walk([...left.slice(0, k), ...left.slice(k + 1)], [...acc, left[k]])
  }
  walk(Array.from({ length: n }, (_, i) => i), [])
  return out
}

/** A row: the photos in it (places in the day's list) and its natural height across the column. */
interface Row {
  photos: number[]
  aspects: number[]
  sum: number
  natural: number
}

/** A way to print one day in a column: an order and its rows. */
interface DayWay {
  order: number[]
  moved: number
  rows: Row[]
}

/** Every way to print a day's photos across `w` px in at most `maxRows` rows: orders (when they may move) by row splits; none that puts a photo under 1.5 in wide. */
function waysFor(day: PdDay, w: number, maxRows: number): DayWay[] {
  const n = day.aspects.length
  if (n === 0) return [{ order: [], moved: 0, rows: [] }]
  const max = perRow(w)
  const splits = rowSplits(n, max).filter((s) => s.length <= maxRows)
  const out: DayWay[] = []
  const list = day.arrange && n > 1 ? orders(n) : [Array.from({ length: n }, (_, i) => i)]
  for (const order of list) {
    const moved = order.filter((i, j) => i !== j).length
    for (const split of splits) {
      const rows: Row[] = []
      let at = 0
      let ok = true
      for (const k of split) {
        const photos = order.slice(at, at + k)
        at += k
        const aspects = photos.map((i) => day.aspects[i])
        const sum = aspects.reduce((s, a) => s + a, 0)
        const room = w - (k - 1) * PD_GAP
        // A photo's width in the row as wide as the column.
        if (aspects.some((a) => (a / sum) * room < MIN_PHOTO_PX - 0.5)) {
          ok = false
          break
        }
        rows.push({ photos, aspects, sum, natural: room / sum })
      }
      if (ok) out.push({ order, moved, rows })
    }
  }
  return out
}

/**
 * Heights for rows sharing `total` px: each its natural height when they fit, else every row the same share of it,
 * none under 1.5 in. Whole pixels; null when 1.5 in each does not fit.
 */
export function shareHeights(natural: number[], total: number): number[] | null {
  const lo = MIN_PHOTO_PX
  if (natural.length === 0) return []
  if (natural.length * lo > total + 1e-6) return null
  const want = natural.map((t) => Math.max(t, lo))
  let heights: number[]
  if (want.reduce((s, x) => s + x, 0) <= total) heights = want
  else {
    let a = 0
    let b = 1
    for (let k = 0; k < 50; k++) {
      const m = (a + b) / 2
      const s = natural.reduce((n, t) => n + Math.max(lo, m * t), 0)
      if (s > total) b = m
      else a = m
    }
    heights = natural.map((t) => Math.max(lo, a * t))
  }
  const out = heights.map((h) => Math.max(lo, Math.floor(h)))
  // Whole pixels: hand the pixels rounding took back to the rows that lost the most, never past the total or the natural height.
  let spare = Math.floor(total) - out.reduce((s, x) => s + x, 0)
  const order = heights.map((h, i) => ({ i, f: h - Math.floor(h) })).sort((x, y) => y.f - x.f)
  for (const { i, f } of order) {
    if (spare <= 0) break
    if (f > 0) {
      out[i]++
      spare--
    }
  }
  return out
}

/** A row's slots at height h across `w` px from x: as wide as the column, or (narrow) the photos at their shape, none under 1.5 in wide. */
function placeRow(row: Row, x: number, y: number, w: number, h: number): PdRect[] {
  const k = row.photos.length
  const room = w - (k - 1) * PD_GAP
  const fillCrop = h < row.natural - 1e-6 ? 1 - h / row.natural : 0
  if (fillCrop > PD_FILL_CROP) {
    // Narrow: each photo at its shape, a photo under 1.5 in wide held at 1.5 in (cropped top and bottom).
    const widths = row.aspects.map((a) => Math.max(MIN_PHOTO_PX, Math.round(a * h)))
    const worst = row.aspects.reduce((m, a, i) => Math.max(m, 1 - (a * h) / widths[i]), 0)
    if (widths.reduce((s, x) => s + x, 0) <= room && worst <= fillCrop) {
      const rects: PdRect[] = []
      let at = x
      for (const wd of widths) {
        rects.push({ x: at, y, w: wd, h })
        at += wd + PD_GAP
      }
      return rects
    }
  }
  const rects: PdRect[] = []
  let acc = 0
  for (let i = 0; i < k; i++) {
    const from = Math.round((room * acc) / row.sum)
    acc += row.aspects[i]
    const to = Math.round((room * acc) / row.sum)
    rects.push({ x: x + from + i * PD_GAP, y, w: to - from, h })
  }
  return rects
}

interface Laid {
  days: PdDayPlan[]
}

/** Days stacked in one column of `w` px from (x, top), `height` px tall; null when they do not fit at 1.5 in. */
function stackDays(ways: DayWay[], x: number, top: number, w: number, height: number, head: PdHead, extraGap: boolean): Laid | null {
  const n = ways.length
  const rows = ways.flatMap((d) => d.rows)
  const fixed = n * head.h + ways.filter((d) => d.rows.length > 0).length * PD_HEAD_GAP + (n - 1) * PD_DAY_GAP + ways.reduce((s, d) => s + Math.max(0, d.rows.length - 1) * PD_GAP, 0)
  const room = height - fixed
  const heights = shareHeights(rows.map((r) => r.natural), room)
  if (!heights) return null
  const spare = room - heights.reduce((s, x) => s + x, 0)
  const gap = PD_DAY_GAP + (extraGap && n > 1 ? Math.min(PD_DAY_GAP_EXTRA, Math.floor(spare / (n - 1))) : 0)
  let y = top
  let r = 0
  const days: PdDayPlan[] = []
  for (const d of ways) {
    const start = y
    y += head.h
    const rects: PdRect[] = []
    if (d.rows.length) y += PD_HEAD_GAP
    d.rows.forEach((row, k) => {
      const h = heights[r++]
      rects.push(...placeRow(row, x, y, w, h))
      y += h + (k < d.rows.length - 1 ? PD_GAP : 0)
    })
    days.push({ x, y: start, w, h: y - start, order: d.order, rects })
    y += gap
  }
  return { days }
}

/** Columns' left edges and widths across the area, in whole pixels. */
function columns(n: number): { x: number; w: number }[] {
  const span = PD_AREA.w + PD_COL_GAP
  return Array.from({ length: n }, (_, k) => {
    const from = Math.round((k * span) / n)
    const to = Math.round(((k + 1) * span) / n) - PD_COL_GAP
    return { x: PD_AREA.x + from, w: to - from }
  })
}

const AREA_H = PD_AREA.bottom - PD_AREA.top

/** The most rows of 1.5 in one day can have in a column `height` px tall that also holds `others` days with photos (one row each) and `headings` headings. */
function rowsAtMost(height: number, head: PdHead, headings: number, others: number): number {
  const room = height - headings * (head.h + PD_HEAD_GAP) - (headings - 1) * PD_DAY_GAP - others * (MIN_PHOTO_PX + PD_GAP)
  return Math.max(0, Math.floor((room + PD_GAP) / (MIN_PHOTO_PX + PD_GAP)))
}
const PAGE_AREA = 672 * 672

interface Scored {
  plan: PdPlan
  over: boolean
  faces: number
  area: number
  worst: number
  mean: number
  rows: number
  moved: number
  at: number
}

const pct = (v: number) => Math.round(v * 100)
const better = (a: Scored, b: Scored) =>
  Number(a.over) - Number(b.over) || a.faces - b.faces || b.area - a.area || pct(a.worst) - pct(b.worst) || pct(a.mean) - pct(b.mean) || a.rows - b.rows || a.at - b.at

/** Every combination of the days' ways, as lists (the product is small: a page holds 6 photos at most). */
function product<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>((acc, list) => acc.flatMap((a) => list.map((x) => [...a, x])), [[]])
}

/**
 * The page for these days (see the top of this file), or null when they do not all fit at 1.5 in. `score` reads how
 * a photo prints in a slot of a size; it is asked once per photo and size.
 */
export function planPhotoDays(days: PdDay[], score: PdScore): PdPlan | null {
  const n = days.length
  if (n === 0 || n > 4) return null
  const memo = new Map<string, SlotScore>()
  const scoreOf = (d: number, p: number, w: number, h: number) => {
    const key = `${d}|${p}|${w}|${h}`
    let s = memo.get(key)
    if (!s) {
      s = score(d, p, w, h)
      memo.set(key, s)
    }
    return s
  }
  const structures: PdStructure[] = n === 1 ? ['stack'] : n === 4 ? ['grid'] : ['stack', 'cols']
  let best: Scored | null = null
  let bestStored: Scored | null = null
  let at = 0
  const consider = (plan: PdPlan, moved: number) => {
    const all = plan.days.flatMap((d, k) => d.rects.map((r, j) => ({ r, s: scoreOf(k, d.order[j], r.w, r.h) })))
    const worst = all.reduce((m, x) => Math.max(m, x.s.lost), 0)
    const s: Scored = {
      plan,
      over: worst > AUTO_CROP_LIMIT + 0.0005,
      faces: all.filter((x) => x.s.facesCut).length,
      area: Math.round((all.reduce((m, x) => m + x.r.w * x.r.h * (1 - x.s.lost), 0) / PAGE_AREA) * 100),
      worst,
      mean: all.length ? all.reduce((m, x) => m + x.s.lost, 0) / all.length : 0,
      rows: plan.days.reduce((m, d) => m + new Set(d.rects.map((r) => r.y)).size, 0),
      moved,
      at: at++,
    }
    if (!best || better(s, best) < 0) best = s
    if (moved === 0 && (!bestStored || better(s, bestStored) < 0)) bestStored = s
  }
  for (const structure of structures) {
    const head = pdHead(structure, n)
    if (structure === 'stack') {
      const withPhotos = days.filter((d) => d.aspects.length > 0).length
      const options = days.map((d) => waysFor(d, PD_AREA.w, rowsAtMost(AREA_H, head, n, withPhotos - (d.aspects.length > 0 ? 1 : 0))))
      for (const pick of product(options)) {
        const laid = stackDays(pick, PD_AREA.x, PD_AREA.top, PD_AREA.w, AREA_H, head, true)
        if (laid) consider({ structure, head, days: laid.days }, pick.reduce((m, d) => m + d.moved, 0))
      }
    } else if (structure === 'cols') {
      const cols = columns(n)
      // Columns are laid out on their own: the best way for each, then together.
      const per = days.map((d, k) => {
        const list: { way: DayWay; laid: PdDayPlan }[] = []
        for (const way of waysFor(d, cols[k].w, rowsAtMost(AREA_H, head, 1, 0))) {
          const laid = stackDays([way], cols[k].x, PD_AREA.top, cols[k].w, AREA_H, head, false)
          if (laid) list.push({ way, laid: laid.days[0] })
        }
        return list
      })
      if (per.some((l) => l.length === 0)) continue
      for (const pick of product(per)) consider({ structure, head, days: pick.map((x) => x.laid) }, pick.reduce((m, x) => m + x.way.moved, 0))
    } else {
      // Two by two: the top pair and the bottom pair share the height in proportion to the taller day of each.
      const cols = columns(2)
      const ways = days.map((d, k) => waysFor(d, cols[k % 2].w, rowsAtMost(AREA_H - PD_DAY_GAP - head.h - PD_HEAD_GAP - MIN_PHOTO_PX, head, 1, 0)))
      for (const pick of product(ways)) {
        const need = (d: DayWay) => head.h + (d.rows.length ? PD_HEAD_GAP : 0) + Math.max(0, d.rows.length - 1) * PD_GAP
        const pairs = [0, 1].map((p) => {
          const pair = [pick[2 * p], pick[2 * p + 1]]
          return {
            fixed: Math.max(...pair.map(need)),
            natural: Math.max(...pair.map((d) => need(d) + d.rows.reduce((s, r) => s + Math.max(MIN_PHOTO_PX, r.natural), 0))),
            least: Math.max(...pair.map((d) => need(d) + d.rows.length * MIN_PHOTO_PX)),
          }
        })
        const room = AREA_H - PD_DAY_GAP
        if (pairs[0].least + pairs[1].least > room) continue
        let heights: number[]
        if (pairs[0].natural + pairs[1].natural <= room) heights = pairs.map((p) => p.natural)
        else {
          // Each pair keeps what its photos need at 1.5 in; the rest of the room in proportion to the rest of their natural heights.
          const extra = room - pairs[0].least - pairs[1].least
          const want = pairs.map((p) => p.natural - p.least)
          const sum = want[0] + want[1]
          const first = Math.floor(pairs[0].least + (sum > 0 ? (extra * want[0]) / sum : extra / 2))
          heights = [first, room - first]
        }
        const laid: PdDayPlan[] = []
        let ok = true
        let top = PD_AREA.top
        for (let p = 0; p < 2 && ok; p++) {
          for (let c = 0; c < 2; c++) {
            const got = stackDays([pick[2 * p + c]], cols[c].x, top, cols[c].w, heights[p], head, false)
            if (!got) {
              ok = false
              break
            }
            laid.push(got.days[0])
          }
          top += heights[p] + PD_DAY_GAP
        }
        if (ok) consider({ structure, head, days: laid }, pick.reduce((m, d) => m + d.moved, 0))
      }
    }
  }
  const b = best as Scored | null
  const o = bestStored as Scored | null
  if (!b) return null
  if (!o || b.moved === 0) return b.plan
  const clearly = (o.over && !b.over) || b.faces < o.faces || b.area - o.area >= PD_ARRANGE_AREA || pct(o.worst) - pct(b.worst) >= pct(ARRANGE_GAIN)
  return clearly ? b.plan : o.plan
}
