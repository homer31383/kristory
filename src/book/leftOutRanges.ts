import type { BookLeftOut, BookPageBreak } from '../types'
import { resolveBreak } from './breaks'

/**
 * Text pages left out of the printed book (050, `book_items.left_out`):
 * each range `{from, to}` covers the text from `from` (where a left-out
 * page's words start) up to `to` (where the next text page's words start).
 * Each end is an anchor like a page break (044: section, offset, snippet,
 * hash) against the section's active text, or null for the very start or
 * the very end of the item's text. This file only resolves them; the
 * changes are in src/book/leaveOut.ts and paginate() uses the result.
 *
 * An end that cannot be found (its section gone, its words edited away) or
 * a range whose ends no longer come in order is lost: it is not used, its
 * text prints, and the item gets the hard flag "Left-out page lost its
 * place" until it is left in or left out again.
 */

/** A place in an item's text: its section in reading order and an offset in that section's active plain text. */
export interface TextPos {
  sec: number
  offset: number
}

export const cmpPos = (a: TextPos, b: TextPos): number => a.sec - b.sec || a.offset - b.offset

export interface AppliedLeftOut {
  /** Its index in left_out. */
  index: number
  /** Null: the start of the item's text. */
  from: TextPos | null
  /** Null: the end of the item's text. */
  to: TextPos | null
}

export interface LeftOutState {
  /** Ranges in force, in reading order. */
  applied: AppliedLeftOut[]
  /** Indexes in left_out of the ranges that lost their place. */
  lost: number[]
}

export const NO_LEFT_OUT: LeftOutState = { applied: [], lost: [] }

/** Where an anchor is now among the sections (`sections` in reading order, with their active texts), or null when it is lost. */
export function resolveAnchor(a: BookPageBreak, sections: { id: string; text: string }[]): TextPos | null {
  const sec = sections.findIndex((s) => s.id === a.section_id)
  if (sec < 0) return null
  const at = resolveBreak(a, sections[sec].text)
  return at === null || at >= sections[sec].text.length ? null : { sec, offset: at }
}

/** The item's left-out text ranges against its sections' active texts (reading order). */
export function resolveLeftOut(list: BookLeftOut[] | null | undefined, sections: { id: string; text: string }[]): LeftOutState {
  if (!list || list.length === 0) return NO_LEFT_OUT
  const applied: AppliedLeftOut[] = []
  const lost: number[] = []
  list.forEach((r, index) => {
    const from = r?.from ? resolveAnchor(r.from, sections) : null
    const to = r?.to ? resolveAnchor(r.to, sections) : null
    if ((r?.from && !from) || (r?.to && !to) || (from && to && cmpPos(from, to) >= 0)) {
      lost.push(index)
      return
    }
    applied.push({ index, from, to })
  })
  applied.sort((a, b) => (!a.from ? -1 : !b.from ? 1 : cmpPos(a.from, b.from)))
  return { applied, lost }
}

/** True when the text at `pos` is in a range in force. */
export function inLeftOut(state: LeftOutState, pos: TextPos | null): boolean {
  if (!pos) return false
  return state.applied.some((r) => (!r.from || cmpPos(r.from, pos) <= 0) && (!r.to || cmpPos(pos, r.to) < 0))
}

/** True when `pos` is inside a range in force, past its start (a page break there would cut left-out text). */
export function insideLeftOut(state: LeftOutState, pos: TextPos): boolean {
  return state.applied.some((r) => (!r.from || cmpPos(r.from, pos) < 0) && (!r.to || cmpPos(pos, r.to) < 0))
}

/** The range in force that holds `pos`, if any. */
export function rangeAt(state: LeftOutState, pos: TextPos | null): AppliedLeftOut | null {
  if (!pos) return null
  return state.applied.find((r) => (!r.from || cmpPos(r.from, pos) <= 0) && (!r.to || cmpPos(pos, r.to) < 0)) ?? null
}

/** Every end of a range in force, sorted: a text page always starts there (paginate()). */
export function stopsOf(state: LeftOutState): TextPos[] {
  const out: TextPos[] = []
  for (const r of state.applied) for (const p of [r.from, r.to]) if (p && !out.some((q) => cmpPos(p, q) === 0)) out.push(p)
  return out.sort(cmpPos)
}
