import type { CSSProperties } from 'react'
import type { BookCoverPlace, BookCoverPlaces, CoverPieceKey, CoverTextKey } from '../types'
import type { CoverStyle } from './tokens'
import type { EdgeSafety } from './edge'

/**
 * Cover text moved and sized (2026-12-12): every word with a switch
 * (coverLook.ts) is a piece that can be moved and scaled, per cover style,
 * front and back. Stored on book_books.cover_choice.front and .back as
 * text_place {a, b}: per piece {x, y, s, sep}, x and y in percent of the
 * cover, s in percent; a piece at its default is left out, so a cover nobody
 * moved prints exactly as before. Linked pieces ("The", the gold initial and
 * the swash with the title, the author dots with the names) move with their
 * word; their own record moves them on from there ("Edit separately").
 *
 * A moved piece keeps its place in the cover's column (invisible) and prints
 * a copy centered on it, moved and scaled (layouts/placed.tsx), so no other
 * word moves. Pure: the layouts, the panel and the tests read it.
 */

export const COVER_PX = 672
/** One nudge: 1 percent of the cover; the big step 5. */
export const NUDGE = 1
export const BIG_NUDGE = 5
export const SCALE_MIN = 50
export const SCALE_MAX = 250
export const SCALE_STEP = 5
/** The 0.25 in safe line, px from the trim. */
export const SAFE_INSET = 24
/** How far a piece may be moved, percent of the cover each way. */
const MOVE_MAX = 100

export const PIECE_LABEL: Record<CoverPieceKey, string> = {
  title: 'Title',
  subtitle: 'Subtitle',
  date: 'Date line',
  byline: 'Names',
  quote: 'Back cover quote',
  lead: '"The"',
  initial: 'Initial',
  swash: 'Swash',
  dots: 'Author dots',
}

/** The word a piece belongs to: its switch, its scrim and its contrast. Dots are no word: null. */
export function pieceText(key: CoverPieceKey): CoverTextKey | null {
  if (key === 'lead' || key === 'initial' || key === 'swash') return 'title'
  if (key === 'dots') return null
  return key
}

export interface PieceGroup {
  key: CoverTextKey
  children: CoverPieceKey[]
}

/**
 * The pieces a cover draws, in the order it draws them, with their linked
 * pieces: B front the title with "The" (when the title has one), the gold
 * initial and the swash (the script title font: the swash only); A front the
 * title with its initial, and the names with the author dots, as A back.
 */
export function pieceGroups(style: CoverStyle, which: 'front' | 'back', opts: { lead?: boolean; script?: boolean } = {}): PieceGroup[] {
  if (style === 'b' && which === 'front')
    return [
      { key: 'title', children: opts.script ? ['swash'] : [...(opts.lead ? (['lead'] as const) : []), 'initial', 'swash'] },
      { key: 'subtitle', children: [] },
      { key: 'date', children: [] },
      { key: 'byline', children: [] },
    ]
  if (style === 'b') return [{ key: 'quote', children: [] }, { key: 'title', children: [] }, { key: 'byline', children: [] }]
  if (which === 'front')
    return [
      { key: 'byline', children: ['dots'] },
      { key: 'title', children: ['initial'] },
      { key: 'subtitle', children: [] },
      { key: 'date', children: [] },
    ]
  return [{ key: 'quote', children: [] }, { key: 'title', children: [] }, { key: 'byline', children: ['dots'] }]
}

const KEYS: CoverPieceKey[] = ['title', 'subtitle', 'date', 'byline', 'quote', 'lead', 'initial', 'swash', 'dots']

const round1 = (v: number) => Math.round(v * 10) / 10
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A piece's record cleaned: moves held to the cover, the size to 50 to 250 in whole percent; undefined at its default. */
export function cleanPlace(p: BookCoverPlace | null | undefined): BookCoverPlace | undefined {
  if (!p || typeof p !== 'object') return undefined
  const out: BookCoverPlace = {}
  const x = finite(p.x) ? round1(Math.max(-MOVE_MAX, Math.min(MOVE_MAX, p.x))) : 0
  const y = finite(p.y) ? round1(Math.max(-MOVE_MAX, Math.min(MOVE_MAX, p.y))) : 0
  const s = finite(p.s) ? Math.round(Math.max(SCALE_MIN, Math.min(SCALE_MAX, p.s))) : 100
  if (x) out.x = x
  if (y) out.y = y
  if (s !== 100) out.s = s
  if (p.sep === true) out.sep = true
  return Object.keys(out).length ? out : undefined
}

/** A stored map read back: bad keys and defaults dropped; undefined when nothing is moved. */
export function cleanPlaces(m: BookCoverPlaces | null | undefined): BookCoverPlaces | undefined {
  if (!m || typeof m !== 'object') return undefined
  const out: BookCoverPlaces = {}
  for (const k of KEYS) {
    const p = cleanPlace(m[k])
    if (p) out[k] = p
  }
  return Object.keys(out).length ? out : undefined
}

/** Both styles' maps cleaned; undefined when neither moves anything. */
export function cleanTextPlace(v: { a?: BookCoverPlaces; b?: BookCoverPlaces } | null | undefined): { a?: BookCoverPlaces; b?: BookCoverPlaces } | undefined {
  const a = cleanPlaces(v?.a)
  const b = cleanPlaces(v?.b)
  if (!a && !b) return undefined
  return { ...(a ? { a } : {}), ...(b ? { b } : {}) }
}

/** The map with one piece changed (the patch over its record), cleaned. */
export function withPlace(m: BookCoverPlaces | undefined, key: CoverPieceKey, patch: BookCoverPlace | null): BookCoverPlaces | undefined {
  const next: BookCoverPlaces = { ...(m ?? {}) }
  if (patch === null) delete next[key]
  else next[key] = { ...(next[key] ?? {}), ...patch }
  return cleanPlaces(next)
}

/** How a piece prints: moved by dx, dy px and scaled by k; null at its default. */
export interface PieceTransform {
  dx: number
  dy: number
  k: number
}

export function transformOf(p: BookCoverPlace | undefined): PieceTransform | null {
  const c = cleanPlace(p)
  if (!c) return null
  const t = { dx: round2(((c.x ?? 0) * COVER_PX) / 100), dy: round2(((c.y ?? 0) * COVER_PX) / 100), k: (c.s ?? 100) / 100 }
  return t.dx === 0 && t.dy === 0 && t.k === 1 ? null : t
}
const round2 = (v: number) => Math.round(v * 100) / 100

/** A piece that is not nested in its word's element (the author dots): its word's move and size, then its own. */
export function composed(parent: BookCoverPlace | undefined, own: BookCoverPlace | undefined): PieceTransform | null {
  const a = transformOf(parent)
  const b = transformOf(own)
  if (!a) return b
  if (!b) return a
  return { dx: round2(a.dx + b.dx), dy: round2(a.dy + b.dy), k: Math.round(a.k * b.k * 1000) / 1000 }
}

/** The CSS transform of a moved copy, centered on its place. */
export const placeTransform = (t: PieceTransform) => `translate(-50%, -50%) translate(${t.dx}px, ${t.dy}px)${t.k === 1 ? '' : ` scale(${t.k})`}`

/**
 * How close to the trim words may print: the 0.25 in safe line, or the trim
 * itself on a photo-only cover (a strong photo) when Edge safety is Off.
 */
export function placeInset(edge: EdgeSafety, strongPhoto: boolean): number {
  return edge === 'off' && strongPhoto ? 0 : SAFE_INSET
}

/** The widest a moved piece may wrap to, px on the cover. */
export const placeWidth = (inset: number) => COVER_PX - 2 * inset

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * A move of (dx, dy) percent for a piece now at `rect` (px), held so every
 * part of it stays inside the safe area; `held` says it was.
 */
export function clampMove(rect: Rect, dx: number, dy: number, inset: number): { dx: number; dy: number; held: boolean } {
  const px = (v: number) => (v * COVER_PX) / 100
  const pct = (v: number) => (v * 100) / COVER_PX
  const lo = inset
  const hi = COVER_PX - inset
  let mx = px(dx)
  let my = px(dy)
  // The room each way (never past where the piece already is, so a piece already over the line is not pushed further).
  const left = Math.min(0, lo - rect.x)
  const right = Math.max(0, hi - (rect.x + rect.w))
  const up = Math.min(0, lo - rect.y)
  const down = Math.max(0, hi - (rect.y + rect.h))
  const cx = Math.max(left, Math.min(right, mx))
  const cy = Math.max(up, Math.min(down, my))
  const held = Math.abs(cx - mx) > 0.01 || Math.abs(cy - my) > 0.01
  mx = cx
  my = cy
  return { dx: round1(pct(mx)), dy: round1(pct(my)), held }
}

/** What a piece at `rect` needs to sit inside the safe area: a shift (percent) and whether it is larger than the area. */
export function fitInside(rect: Rect, inset: number): { dx: number; dy: number; tooBig: boolean } {
  const lo = inset
  const hi = COVER_PX - inset
  const room = hi - lo
  const tooBig = rect.w > room + 0.5 || rect.h > room + 0.5
  const shift = (start: number, size: number) => (size > room ? lo + room / 2 - (start + size / 2) : start < lo ? lo - start : start + size > hi ? hi - (start + size) : 0)
  const pct = (v: number) => round1((v * 100) / COVER_PX)
  return { dx: pct(shift(rect.x, rect.w)), dy: pct(shift(rect.y, rect.h)), tooBig }
}

/** The union of rects, or null. */
export function unionRect(rects: Rect[]): Rect | null {
  if (!rects.length) return null
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  const r = Math.max(...rects.map((r) => r.x + r.w))
  const b = Math.max(...rects.map((r) => r.y + r.h))
  return { x, y, w: r - x, h: b - y }
}

/** The next size a step up or down, inside 50 to 250. */
export const stepScale = (s: number, dir: 1 | -1) => Math.max(SCALE_MIN, Math.min(SCALE_MAX, (Math.round(s / SCALE_STEP) + dir) * SCALE_STEP))

/** How many pieces a map moves or sizes (for "Reset all text"). */
export const placedCount = (m: BookCoverPlaces | undefined) => Object.values(cleanPlaces(m) ?? {}).filter((p) => p && (p.x || p.y || (p.s && p.s !== 100))).length

/** Layout a moved copy needs that its element does not pass down. */
export const FLEX_ROW: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center' }
export const FLEX_BASELINE: CSSProperties = { display: 'flex', alignItems: 'baseline', justifyContent: 'center' }
export const FLEX_COLUMN: CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'center' }
