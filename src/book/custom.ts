import type { BookCustomAuthor, BookCustomStyle, BookItem } from '../types'
import { DAY_SORT_SPAN, dateSortKey, keyBetween } from './model'

/**
 * Where custom pages go. Order is sort_key alone: an entry sits at
 * yyyymmdd * 10000 (dateSortKey), and a custom item takes a key between its
 * neighbours. A dated custom item stays inside its day's span
 * [dateSortKey(day), dateSortKey(day) + 10000), so entries drafted later
 * still land on the right side of it. Undated items keep the place they were
 * given. When two neighbours leave no integer between them, the custom
 * items between the two surrounding entries are respaced evenly.
 */

export type Placement = { at: 'start' } | { at: 'end' } | { at: 'after'; itemId: string }

/** Smallest key a date-derived (journal-era) key can have: yyyymmdd * 10000 for year 1000. */
const DATED_MIN = 10000101 * DAY_SORT_SPAN

function dayEnd(key: number): number {
  return (Math.floor(key / DAY_SORT_SPAN) + 1) * DAY_SORT_SPAN
}

export interface KeyPlan {
  /** The new item's key. */
  key: number
  /** Other items whose keys had to move to make room (only custom items ever move). */
  moves: { id: string; sort_key: number }[]
}

/** Spreads the custom items strictly between lo and hi evenly, with room for one more after `afterId` (or first when null). */
function respace(
  sorted: BookItem[],
  lo: number,
  hi: number,
  afterId: string | null,
): KeyPlan | null {
  const run = sorted.filter((i) => i.kind === 'custom' && i.sort_key > lo && i.sort_key < hi)
  const slots = run.length + 1
  const step = Math.floor((hi - lo) / (slots + 1))
  if (step < 1) return null
  const order: (BookItem | null)[] = [...run]
  const at = afterId === null ? 0 : order.findIndex((i) => i?.id === afterId) + 1
  order.splice(Math.max(0, at), 0, null)
  const moves: { id: string; sort_key: number }[] = []
  let key = 0
  order.forEach((it, k) => {
    const next = lo + step * (k + 1)
    if (it === null) key = next
    else if (it.sort_key !== next) moves.push({ id: it.id, sort_key: next })
  })
  return { key, moves }
}

/** The entry keys (fixed points) around a key: the nearest entry at or below and above. */
function entryBounds(sorted: BookItem[], key: number): { lo: number; hi: number } {
  let lo = Number.NEGATIVE_INFINITY
  let hi = Number.POSITIVE_INFINITY
  for (const i of sorted) {
    if (i.kind !== 'entry') continue
    if (i.sort_key <= key) lo = Math.max(lo, i.sort_key)
    else hi = Math.min(hi, i.sort_key)
  }
  return { lo, hi }
}

function between(sorted: BookItem[], before: BookItem | null, after: BookItem | null, cap: number | null): KeyPlan {
  const b = before?.sort_key ?? null
  let a = after?.sort_key ?? null
  if (cap !== null && (a === null || a > cap)) a = cap
  const key = keyBetween(b, a)
  if (key !== null) return { key, moves: [] }
  // No room: respace the custom items between the surrounding entries.
  const anchor = b ?? a ?? 0
  const { lo, hi } = entryBounds(sorted, anchor)
  const finiteLo = Number.isFinite(lo) ? lo : anchor - DAY_SORT_SPAN
  const finiteHi = Number.isFinite(hi) ? hi : anchor + DAY_SORT_SPAN
  const plan = respace(sorted, finiteLo, finiteHi, before && before.kind === 'custom' ? before.id : null)
  return plan ?? { key: (b ?? 0) + 1, moves: [] }
}

/** The key for a new custom item at a placement. */
export function placeKey(items: BookItem[], place: Placement): KeyPlan {
  const sorted = [...items].sort((x, y) => x.sort_key - y.sort_key)
  if (sorted.length === 0) return { key: 0, moves: [] }
  if (place.at === 'start') return between(sorted, null, sorted[0], null)
  if (place.at === 'end') {
    const last = sorted[sorted.length - 1]
    return between(sorted, last, null, last.sort_key >= DATED_MIN ? dayEnd(last.sort_key) : null)
  }
  const at = sorted.findIndex((i) => i.id === place.itemId)
  if (at < 0) return between(sorted, sorted[sorted.length - 1], null, null)
  const before = sorted[at]
  const after = sorted[at + 1] ?? null
  return between(sorted, before, after, before.sort_key >= DATED_MIN ? dayEnd(before.sort_key) : null)
}

/**
 * The key for a custom item moved to a date: after everything already on
 * that day (its entry and earlier custom pages), inside the day's span.
 */
export function keyForDate(items: BookItem[], selfId: string, date: string): KeyPlan {
  const others = items.filter((i) => i.id !== selfId).sort((x, y) => x.sort_key - y.sort_key)
  const lo = dateSortKey(date)
  const hi = lo + DAY_SORT_SPAN
  let before: BookItem | null = null
  for (const i of others) if (i.sort_key < hi) before = i
  const after = others.find((i) => i.sort_key >= hi) ?? null
  const floor: BookItem | null = before && before.sort_key >= lo ? before : null
  if (floor) return between(others, floor, after, hi)
  // Nothing on that day yet: the start of the day's span, after any entry there.
  const key = keyBetween(lo - 1, Math.min(after?.sort_key ?? hi, hi))
  return key !== null ? { key, moves: [] } : between(others, before, after, hi)
}

/** What a new custom item starts as, by the page type picked in "Add page". */
export type NewPageType = 'text' | 'photo' | 'chapter'

export function newCustomFields(type: NewPageType): {
  custom_style: BookCustomStyle
  custom_author: BookCustomAuthor
  custom_title: string | null
  custom_body: string | null
} {
  return {
    custom_style: type === 'chapter' ? 'chapter' : 'page',
    custom_author: 'none',
    custom_title: type === 'chapter' ? 'New chapter' : null,
    custom_body: null,
  }
}
