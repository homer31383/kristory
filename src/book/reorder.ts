import type { BookItem } from '../types'
import { DAY_SORT_SPAN, dateSortKey, keyBetween } from './model'

/**
 * Reordering rows by hand (Batch B, no migration). Order is sort_key alone.
 *
 * Date order: an entry sits exactly on its day's key (yyyymmdd * 10000,
 * dateSortKey) and a dated custom page anywhere in its day's span
 * [dayKey, dayKey + 10000). An item outside that is "moved"; this is derived
 * from the key and the date, so nothing else is stored. An undated custom
 * page has no date order and is never "moved".
 *
 * A move takes a key between the item's new neighbours, its own date's key
 * when that fits (so dragging an item back to its day clears the marker).
 * Only when no integer is left between the neighbours are keys renumbered,
 * and then only the items between the two entries in date order around the
 * spot (those entries never move); items in date order stay inside their
 * day's span. Reset to date order puts an entry back on its day's key and a
 * custom page after the other items of its day.
 *
 * Every function here is pure and returns new sort_key values: a move
 * writes sort_key and nothing else on book_items. Review (drag, Move up and
 * down) and the preview panel's "Position in the book" (Move earlier, Move
 * later, Move to...) use the same functions.
 */

export interface OrderItem {
  id: string
  /** A journal entry (else a custom page). */
  entry: boolean
  key: number
  /** The entry's date, or a custom page's custom_date (null: undated). */
  date: string | null
}

export interface KeyMove {
  id: string
  sort_key: number
}

export type MoveTarget = { before: string } | { after: string }

export function orderItemOf(item: Pick<BookItem, 'id' | 'kind' | 'sort_key' | 'custom_date'>, entryDate: string | null): OrderItem {
  const entry = item.kind !== 'custom'
  return { id: item.id, entry, key: item.sort_key, date: (entry ? entryDate : item.custom_date) || null }
}

/** Where date order puts an item: an entry on its day's key, a dated custom page in its day's span. */
export function homeRange(o: OrderItem): [number, number] | null {
  if (!o.date) return null
  const h = dateSortKey(o.date)
  return o.entry ? [h, h] : [h, h + DAY_SORT_SPAN - 1]
}

export function isMoved(o: OrderItem): boolean {
  const r = homeRange(o)
  return !!r && (o.key < r[0] || o.key > r[1])
}

/** Book order: key, then date, then id (as useBookPagination shows it). */
export function inOrder(items: OrderItem[]): OrderItem[] {
  return [...items].sort((a, b) => a.key - b.key || (a.date ?? '').localeCompare(b.date ?? '') || a.id.localeCompare(b.id))
}

const isDayKey = (k: number) => k % DAY_SORT_SPAN === 0

/** A key strictly between lo and hi (null: open), preferring the item's date order. Null when there is no room. */
function keyIn(self: OrderItem, lo: number | null, hi: number | null): number | null {
  const r = homeRange(self)
  if (r) {
    const a = Math.max(r[0], lo === null ? r[0] : lo + 1)
    const b = Math.min(r[1], hi === null ? r[1] : hi - 1)
    if (a <= b) {
      if (self.entry) return a
      if (self.key >= a && self.key <= b) return self.key
      return a + Math.floor((b - a) / 2)
    }
  }
  // Already between them (a move onto its own place): the key stays.
  if ((lo === null || self.key > lo) && (hi === null || self.key < hi) && !isDayKey(self.key)) return self.key
  let k = keyBetween(lo, hi)
  if (k === null) return null
  // Out of date order, never on a day's own key (where that day's entry goes).
  if (isDayKey(k)) {
    if (hi === null || k + 1 < hi) k += 1
    else if (lo === null || k - 1 > lo) k -= 1
    else return null
  }
  return k
}

/**
 * No room between the neighbours: renumber the items between the entries in
 * date order on either side of the spot (they stay), with `self` at index
 * `p` of `seq`. Items in date order keep inside their day's span.
 */
function respace(seq: OrderItem[], p: number): KeyMove[] | null {
  const self = seq[p]
  const anchor = (o: OrderItem) => o !== self && o.entry && !isMoved(o)
  let L = p - 1
  while (L >= 0 && !anchor(seq[L])) L--
  let R = p + 1
  while (R < seq.length && !anchor(seq[R])) R++
  const win = seq.slice(L + 1, R)
  const keys = win.filter((o) => o !== self).map((o) => o.key)
  const lo = L >= 0 ? seq[L].key : Math.min(...keys, R < seq.length ? seq[R].key : 0) - 2 * DAY_SORT_SPAN
  const hi = R < seq.length ? seq[R].key : Math.max(...keys, L >= 0 ? seq[L].key : 0) + 2 * DAY_SORT_SPAN
  const n = win.length
  const lower: number[] = []
  const upper: number[] = []
  win.forEach((o, i) => {
    let a = lo + 1
    if (o !== self && !isMoved(o)) a = Math.max(a, homeRange(o)?.[0] ?? a)
    lower[i] = Math.max(a, i ? lower[i - 1] + 1 : a)
  })
  for (let i = n - 1; i >= 0; i--) {
    const o = win[i]
    let b = hi - 1
    if (o !== self && !isMoved(o)) b = Math.min(b, homeRange(o)?.[1] ?? b)
    upper[i] = Math.min(b, i < n - 1 ? upper[i + 1] - 1 : b)
    if (lower[i] > upper[i]) return null
  }
  const moves: KeyMove[] = []
  let prev = Number.NEGATIVE_INFINITY
  win.forEach((o, i) => {
    let k = Math.max(lower[i] + Math.floor((upper[i] - lower[i]) * ((i + 1) / (n + 1))), prev + 1)
    if (isDayKey(k) && !(o.entry && homeRange(o)?.[0] === k) && k + 1 <= upper[i]) k += 1
    prev = k
    if (o === self || k !== o.key) moves.push({ id: o.id, sort_key: k })
  })
  return moves
}

/** Places `self` at index `p` among `others` (book order, without self). */
function placeAt(others: OrderItem[], self: OrderItem, p: number): KeyMove[] | null {
  const key = keyIn(self, others[p - 1]?.key ?? null, others[p]?.key ?? null)
  if (key !== null) return key === self.key ? [] : [{ id: self.id, sort_key: key }]
  const seq = [...others]
  seq.splice(p, 0, self)
  return respace(seq, p)
}

/** The keys that move `id` just before or after another item. Null when the move is not possible. */
export function moveItem(items: OrderItem[], id: string, target: MoveTarget): KeyMove[] | null {
  const self = items.find((o) => o.id === id)
  const targetId = 'before' in target ? target.before : target.after
  if (!self || targetId === id) return null
  const others = inOrder(items.filter((o) => o.id !== id))
  const t = others.findIndex((o) => o.id === targetId)
  if (t < 0) return null
  return placeAt(others, self, 'before' in target ? t : t + 1)
}

/** Move up or down one row in a list of ids as shown (the Review filter may hide rows between). */
export function moveTargetBy(shown: string[], id: string, dir: -1 | 1): MoveTarget | null {
  const k = shown.indexOf(id)
  const other = shown[k + dir]
  if (k < 0 || !other) return null
  return dir < 0 ? { before: other } : { after: other }
}

/**
 * Reset to date order for the given items (every moved one when `ids` is
 * omitted): entries back on their day's key, then custom pages after the
 * other items of their day. Something sitting on an entry's own key moves
 * just after it.
 */
export function resetToDateOrder(items: OrderItem[], ids?: string[]): KeyMove[] {
  const work = new Map(items.map((o) => [o.id, { ...o }]))
  const chosen = (ids ? ids.map((id) => work.get(id)).filter((o): o is OrderItem => !!o) : [...work.values()]).filter(isMoved)
  const byDate = (a: OrderItem, b: OrderItem) => (a.date ?? '').localeCompare(b.date ?? '') || a.key - b.key
  const queue = [...chosen.filter((o) => o.entry).sort(byDate), ...chosen.filter((o) => !o.entry).sort(byDate)]
  const apply = (moves: KeyMove[] | null) => {
    for (const m of moves ?? []) work.get(m.id)!.key = m.sort_key
  }
  for (const self of queue) {
    const [h, end] = homeRange(self)!
    if (self.entry) {
      self.key = h
      for (const occ of [...work.values()].filter((o) => o !== self && o.key === h)) {
        const others = inOrder([...work.values()].filter((o) => o !== occ))
        apply(placeAt(others, occ, others.findIndex((o) => o === self) + 1))
      }
      continue
    }
    const others = inOrder([...work.values()].filter((o) => o !== self))
    let p = others.findIndex((o) => o.key > end)
    if (p < 0) p = others.length
    apply(placeAt(others, self, p))
  }
  const start = new Map(items.map((o) => [o.id, o.key]))
  return [...work.values()].filter((o) => o.key !== start.get(o.id)).map((o) => ({ id: o.id, sort_key: o.key }))
}

/**
 * Move to a day (the preview panel's Move to...): just after that day's items
 * in date order (the last of them in book order; when none is in date order,
 * the last item with that date). The item's own day puts it back in date
 * order. Null when the day has no other item or there is no room.
 */
export function moveToDay(items: OrderItem[], id: string, day: string): KeyMove[] | null {
  const self = items.find((o) => o.id === id)
  if (!self) return null
  if (self.date === day) return resetToDateOrder(items, [id])
  const sameDay = inOrder(items.filter((o) => o.id !== id && o.date === day))
  if (sameDay.length === 0) return null
  const home = sameDay.filter((o) => !isMoved(o))
  const pick = home.length ? home : sameDay
  return moveItem(items, id, { after: pick[pick.length - 1].id })
}

/** The keys before a set of moves, for Undo. */
export function undoMoves(items: OrderItem[], moves: KeyMove[]): KeyMove[] {
  const start = new Map(items.map((o) => [o.id, o.key]))
  return moves.filter((m) => start.has(m.id)).map((m) => ({ id: m.id, sort_key: start.get(m.id)! }))
}
