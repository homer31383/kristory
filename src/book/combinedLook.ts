/**
 * How a combined page prints (051, layout 'combined-days'; the photo layout
 * of Stage 2, 2026-11-29). The design files are
 * docs/book-layouts/kristory-new-layouts/Combined*.dc.html (the source of
 * truth; do not restyle), with the household's changes: A3's band is three
 * equal photos, A4's band is two rows of 144 px (1.5 in), and a page with no
 * photos is the A look with no band.
 *
 *  - 'a' (CombinedA2, A3, A4; the default): a white page, a band of photos
 *    on top in the days' order, each with a day chip, then the days stacked
 *    with a thin rule between them (four days: two columns, no rules).
 *  - 'b' (CombinedB, up to three days): a row per day, its photo on the
 *    outer side of the page, the day's heading and text beside it.
 *  - 'cont' (CombinedCont): a page the days' text runs onto: no photos,
 *    "continued" after the weekday of a day that runs on.
 *  - 'p' (photo-only, 2026-11-30): days with no text. Each day prints its
 *    own heading with its photos in rows under it (photoDays.ts, `plan`),
 *    and a day with more photos than fit continues on a page of the same
 *    look, "continued" after its weekday. No chips, no captions.
 *
 * Every size here is px on the 672 px page. The photos sit inside the text
 * column (0.5 in or more from both side edges, 40 px from the top), so Edge
 * safety moves none of them.
 */

import type { PdPlan } from './photoDays'

export type CombinedStyle = 'a' | 'b' | 'cont' | 'p'

export interface CombinedLook {
  style: CombinedStyle
  /** The days in the group (2 to 4): the A sizes follow it (A2, A3, A4). */
  days: number
  /** Style B: the row (the day's place on the page) each photo sits in, in photo order. */
  rows?: number[]
  /** Style 'p': where each day's heading and photos print (photoDays.ts), the days in the page's order. */
  plan?: PdPlan
}

/** The look a group asks for: 'b' when chosen and the group has 3 days or fewer, else 'a'. */
export const lookOf = (chosen: string | null | undefined, days: number): 'a' | 'b' => (chosen === 'b' && days <= MAX_B_DAYS ? 'b' : 'a')

/** Style B holds up to three days; four days print the A look. */
export const MAX_B_DAYS = 3

const TOP = 40
const CONTENT_W = 564
/** Between photos in the band, across and down. */
export const BAND_GAP = 10
/** The band's height for two or three days. */
export const BAND_H = 190
/** Four days: each band row is 144 px (1.5 in), two rows for four photos. */
export const BAND_ROW_H = 144
/** Style B's photo. */
export const B_PHOTO = { w: 188, h: 150 }
/** Style B: between the photo and the day's text. */
export const B_GAP = 16
/** Style B, for the geometry only: a row as tall as its photo, then the rule's spacing (14 + 14 + 1). Rows grow with long text, so a later row may sit lower. */
const B_ROW_STEP = B_PHOTO.h + 29

/** The band's photos at most: 3 for two or three days, 4 for four days; style B, one a day. */
export function bandCap(days: number, style: 'a' | 'b'): number {
  if (style === 'b') return days
  return days >= 4 ? 4 : 3
}

/** The text column's left edge: 48 px on a left page, 60 on a right page (the binding side gets the wider margin). */
export const contentLeft = (side: 'left' | 'right'): number => (side === 'left' ? 48 : 60)

/** n photos sharing the column's width with BAND_GAP between them, in whole px; the last takes what is left (3: 181, 181, 182). */
export function bandWidths(n: number): number[] {
  if (n <= 0) return []
  const each = Math.floor((CONTENT_W - BAND_GAP * (n - 1)) / n)
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? CONTENT_W - BAND_GAP * (n - 1) - each * (n - 1) : each))
}

/** The band's rows (photo indices): four photos of a four-day page in two rows of two, else one row. */
export function bandRows(look: CombinedLook, n: number): number[][] {
  if (look.days >= 4 && n === 4) return [[0, 1], [2, 3]]
  return n > 0 ? [Array.from({ length: n }, (_, i) => i)] : []
}

/** The band's photo height: 190 px, or 144 on a four-day page. */
export const bandHeight = (look: CombinedLook): number => (look.days >= 4 ? BAND_ROW_H : BAND_H)

/** Where each of the page's n photos prints, in px. Style B's rows are placed as if every row were as tall as its photo. */
export function combinedRectsPx(look: CombinedLook, n: number, side: 'left' | 'right'): { x: number; y: number; w: number; h: number }[] {
  if (look.style === 'p') return (look.plan?.days ?? []).flatMap((d) => d.rects).slice(0, Math.max(0, n))
  if (look.style === 'cont' || n <= 0) return []
  const x0 = contentLeft(side)
  if (look.style === 'b') {
    // The outer side: the left edge of a left page, the right edge of a right page.
    const x = side === 'left' ? x0 : x0 + CONTENT_W - B_PHOTO.w
    return Array.from({ length: n }, (_, i) => ({ x, y: TOP + (look.rows?.[i] ?? i) * B_ROW_STEP, w: B_PHOTO.w, h: B_PHOTO.h }))
  }
  const h = bandHeight(look)
  const out: { x: number; y: number; w: number; h: number }[] = []
  bandRows(look, n).forEach((row, r) => {
    const ws = bandWidths(row.length)
    let x = x0
    row.forEach((i, k) => {
      out[i] = { x, y: TOP + r * (h + BAND_GAP), w: ws[k], h }
      x += ws[k] + BAND_GAP
    })
  })
  return out
}

/** How a day's heading and text are set on each look, as drawn. */
export interface DayTextStyle {
  /** The script date. */
  size: number
  /** The weekday. */
  smallSize: number
  /** Between the date and the weekday. */
  gap: number
  /** Below the heading. */
  marginBottom: number
  /** The author badges (under badge_colors). */
  badge: number
  /** "Thu" on four-day pages, else "Thursday". */
  weekday: 'long' | 'short'
  spacing: string
  /** Body type and line height. */
  body: number
  line: number
  /** Between the author rule and the text. */
  padL: number
  /** Between two days stacked (the rule above the second); null: two columns, no rules (A4). */
  between: { marginTop: number; paddingTop: number } | null
  /** Above the first day, after the band (A only). */
  afterBand: number
  /** Between two authors' paragraphs of one day (not drawn; set for the page's rhythm). */
  blockGap: number
}

export function dayTextStyle(look: CombinedLook): DayTextStyle {
  const base = { smallSize: 11, badge: 20, weekday: 'long' as const, spacing: '0.22em', line: 1.55, padL: 12 }
  if (look.style === 'cont') return { ...base, size: 42, gap: 12, marginBottom: 8, body: 15, between: { marginTop: 18, paddingTop: 16 }, afterBand: 0, blockGap: 8 }
  if (look.style === 'b') return { ...base, size: 36, gap: 10, marginBottom: 4, body: 14, between: { marginTop: 14, paddingTop: 14 }, afterBand: 0, blockGap: 6 }
  if (look.days >= 4) {
    return { size: 30, smallSize: 10, gap: 8, marginBottom: 3, badge: 18, weekday: 'short', spacing: '0.2em', body: 13.5, line: 1.5, padL: 10, between: null, afterBand: 14, blockGap: 6 }
  }
  if (look.days === 3) return { ...base, size: 34, gap: 10, marginBottom: 4, body: 14, between: { marginTop: 10, paddingTop: 10 }, afterBand: 16, blockGap: 6 }
  return { ...base, size: 42, gap: 12, marginBottom: 6, body: 15, between: { marginTop: 14, paddingTop: 12 }, afterBand: 18, blockGap: 8 }
}
