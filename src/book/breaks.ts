import type { BookItem, BookPageBreak, BookPageLayout, BookPhotoSlot, BookSegCaption } from '../types'
import { hashText, type Token } from './text'

/**
 * Page breaks in the book's text (044, `book_items.page_breaks`). Break i
 * starts segment i + 1; segment 0 is the text before the first break. Each
 * segment gets its own pages, photos (slots with `seg`), layouts
 * (`page_layouts` entries with `seg`) and caption (`seg_captions`; segment 0
 * uses `caption_override`).
 *
 * A break points into its section's active text (the book-only copy when
 * there is one, else the journal text) at the start of a word. When the
 * text changed (its hash differs) it is found again by its snippet, nearest
 * to where it was; a break that cannot be found is lost: not used, and the
 * item is flagged. Everything here is pure and returns new values for
 * book_items columns only.
 */

export const SNIPPET_CHARS = 40

export const segOf = (s: BookPhotoSlot): number => s.seg ?? 0

const atWordStart = (text: string, i: number) => i === 0 || /\s/.test(text[i - 1])

/**
 * Where a new page may start in `text`: the start of a paragraph or of a
 * sentence (after . ! or ?, with any closing quote or bracket), never inside
 * a word. `allowStart` adds 0 (the start of a later author's text).
 */
export function breakPoints(text: string, allowStart: boolean): number[] {
  const out: number[] = []
  if (allowStart && text.trim()) out.push(0)
  for (let i = 1; i < text.length; i++) {
    if (/\s/.test(text[i]) || !/\s/.test(text[i - 1])) continue
    let j = i - 1
    let newline = false
    while (j >= 0 && /\s/.test(text[j])) {
      if (text[j] === '\n') newline = true
      j--
    }
    if (j < 0) continue
    const end = /[.!?]/.test(text[j]) || (/["')\]’”]/.test(text[j]) && j > 0 && /[.!?]/.test(text[j - 1]))
    if (newline || end) out.push(i)
  }
  return out
}

export function snippetAt(text: string, offset: number): string {
  return text.slice(offset, offset + SNIPPET_CHARS)
}

export function makeBreak(sectionId: string, text: string, offset: number): BookPageBreak {
  return { section_id: sectionId, offset, snippet: snippetAt(text, offset), source_hash: hashText(text) }
}

/** Where a break is now in `text`, or null when it is lost. */
export function resolveBreak(b: BookPageBreak, text: string): number | null {
  if (b.source_hash === hashText(text) && b.offset < text.length && atWordStart(text, b.offset)) return b.offset
  if (!b.snippet) return null
  let best: number | null = null
  for (let at = text.indexOf(b.snippet); at >= 0; at = text.indexOf(b.snippet, at + 1)) {
    if (atWordStart(text, at) && (best === null || Math.abs(at - b.offset) < Math.abs(best - b.offset))) best = at
  }
  return best
}

export interface AppliedBreak {
  /** The segment this break starts (its index in page_breaks + 1). */
  seg: number
  sectionId: string
  offset: number
}

export interface BreakState {
  /** Breaks in force, in reading order. */
  applied: AppliedBreak[]
  /** Segments whose break was lost (their text joins the segment before). */
  lost: number[]
}

/**
 * The item's breaks against its sections' active texts, in reading order
 * (`sections` as the book prints them). A break whose section is gone, that
 * cannot be found, sits at the very start of the first section, at the very
 * end, or at the same place as an earlier one, is lost.
 */
export function resolveBreaks(breaks: BookPageBreak[] | null | undefined, sections: { id: string; text: string }[]): BreakState {
  const state: BreakState = { applied: [], lost: [] }
  const order = new Map(sections.map((s, i) => [s.id, i]))
  const seen = new Set<string>()
  ;(breaks ?? []).forEach((b, i) => {
    const seg = i + 1
    const k = order.get(b.section_id)
    const text = k === undefined ? null : sections[k].text
    const at = text === null ? null : resolveBreak(b, text)
    const key = `${b.section_id}:${at}`
    if (at === null || text === null || at >= text.length || (k === 0 && at === 0) || seen.has(key)) {
      state.lost.push(seg)
      return
    }
    seen.add(key)
    state.applied.push({ seg, sectionId: b.section_id, offset: at })
  })
  state.applied.sort((a, b) => order.get(a.sectionId)! - order.get(b.sectionId)! || a.offset - b.offset)
  return state
}

/**
 * The text of each segment in force: every section's tokens cut where the
 * breaks fall (a token belongs to the segment its first character is in).
 * Segment 0 is always listed, even when empty.
 */
export function splitSegments<S extends { section: { id: string }; tokens: Token[] }>(
  sections: S[],
  applied: AppliedBreak[],
): { seg: number; parts: { view: S; tokens: Token[] }[] }[] {
  const segments: { seg: number; parts: { view: S; tokens: Token[] }[] }[] = [{ seg: 0, parts: [] }]
  for (const view of sections) {
    const cuts = applied.filter((b) => b.sectionId === view.section.id)
    let c = 0
    let part: { view: S; tokens: Token[] } | null = null
    for (const tok of view.tokens) {
      while (c < cuts.length && (tok.at ?? 0) >= cuts[c].offset) {
        segments.push({ seg: cuts[c].seg, parts: [] })
        part = null
        c++
      }
      if (!part) {
        part = { view, tokens: [] }
        segments[segments.length - 1].parts.push(part)
      }
      part.tokens.push(tok)
    }
    // Breaks past the last visible word (in hidden text at the end) still start their segment.
    for (; c < cuts.length; c++) segments.push({ seg: cuts[c].seg, parts: [] })
  }
  return segments
}

/** The segment a lost segment's content goes to: the nearest one before it in force. */
export function printedSeg(seg: number, state: BreakState): number {
  const inForce = new Set([0, ...state.applied.map((b) => b.seg)])
  let s = seg
  while (s > 0 && !inForce.has(s)) s--
  return s
}

// ── Edits ────────────────────────────────────────────────────────────────────

export type BreakFields = Pick<BookItem, 'page_breaks' | 'photo_ids' | 'page_layouts' | 'seg_captions'>

const shiftSegs = (f: BreakFields, from: number, by: 1 | -1): BreakFields => ({
  page_breaks: f.page_breaks,
  photo_ids: f.photo_ids.map((s) => (segOf(s) >= from ? { ...s, seg: segOf(s) + by } : s)),
  page_layouts: f.page_layouts.map((pl) => (pl.seg >= from ? { ...pl, seg: pl.seg + by } : pl)),
  seg_captions: f.seg_captions.map((c) => (c.seg >= from ? { ...c, seg: c.seg + by } : c)),
})

/**
 * Adds a break at `offset` of a section (`sections` in reading order, with
 * their active texts). The offset must be a break point. Later segments are
 * renumbered; the new segment starts with no photos, layouts or caption.
 * Null when the break is not allowed or already there.
 */
export function addBreak(f: BreakFields, sections: { id: string; text: string }[], sectionId: string, offset: number): BreakFields | null {
  const k = sections.findIndex((s) => s.id === sectionId)
  if (k < 0) return null
  const text = sections[k].text
  if (!breakPoints(text, k > 0).includes(offset)) return null
  const state = resolveBreaks(f.page_breaks, sections)
  if (state.applied.some((b) => b.sectionId === sectionId && b.offset === offset)) return null
  // Reading-order position among the breaks (lost ones keep their place by index).
  const pos = (sid: string, at: number) => sections.findIndex((s) => s.id === sid) * 1e9 + at
  const mine = pos(sectionId, offset)
  const applied = new Map(state.applied.map((b) => [b.seg, pos(b.sectionId, b.offset)]))
  let index = f.page_breaks.length
  for (let i = 0; i < f.page_breaks.length; i++) {
    const p = applied.get(i + 1)
    if (p !== undefined && p > mine) {
      index = i
      break
    }
  }
  const shifted = shiftSegs(f, index + 1, 1)
  const page_breaks = [...f.page_breaks]
  page_breaks.splice(index, 0, makeBreak(sectionId, text, offset))
  return { ...shifted, page_breaks }
}

/**
 * Removes break `index` (segment index + 1): its segment merges into the one
 * before. Its photos follow that segment's photos (as photo pages after its
 * own when either is placed by hand); its layouts and caption are dropped;
 * later segments are renumbered.
 */
export function removeBreak(f: BreakFields, index: number): BreakFields {
  const s = index + 1
  const into = s - 1
  const prev = f.photo_ids.filter((x) => segOf(x) === into)
  const moving = f.photo_ids.filter((x) => segOf(x) === s)
  const byHand = [...prev, ...moving].some((x) => !x.off && x.page != null)
  // Photos kept off the page (Remove from this page) do not count as pages.
  const printed = prev.filter((x) => !x.off)
  const top = printed.length ? Math.max(...printed.map((x) => x.page ?? 0)) : -1
  const photo_ids = f.photo_ids.map((x) => {
    if (segOf(x) !== s) return x
    const out: BookPhotoSlot = { ...x, seg: into }
    if (byHand) out.page = top + 1 + (x.page ?? 0)
    if (!out.seg) delete out.seg
    return out
  })
  const merged: BreakFields = {
    page_breaks: f.page_breaks.filter((_, i) => i !== index),
    photo_ids: byHand ? photo_ids.map((x) => (segOf(x) === into && x.page == null ? { ...x, page: 0 } : x)) : photo_ids,
    page_layouts: f.page_layouts.filter((pl) => pl.seg !== s),
    seg_captions: f.seg_captions.filter((c) => c.seg !== s),
  }
  const out = shiftSegs(merged, s + 1, -1)
  return { ...out, photo_ids: sortBySeg(out.photo_ids.map((x) => (x.seg === 0 ? withoutSeg(x) : x))) }
}

const withoutSeg = (x: BookPhotoSlot): BookPhotoSlot => {
  const { seg: _s, ...rest } = x
  return rest
}

/** Slots in segment order (stable inside a segment), so the hero (slot 0) stays in segment 0. */
export function sortBySeg(slots: BookPhotoSlot[]): BookPhotoSlot[] {
  return slots
    .map((s, i) => ({ s, i }))
    .sort((a, b) => segOf(a.s) - segOf(b.s) || a.i - b.i)
    .map((x) => x.s)
}

/**
 * Runs a photo page operation (src/book/photoPages.ts) on one segment's
 * slots and puts them back. Null when the operation returns null.
 */
export function inSeg(slots: BookPhotoSlot[], seg: number, fn: (mine: BookPhotoSlot[]) => BookPhotoSlot[] | null): BookPhotoSlot[] | null {
  const mine = slots.filter((s) => segOf(s) === seg)
  const out = fn(mine)
  if (!out) return null
  const tagged = out.map((s) => (seg === 0 ? withoutSeg(s) : { ...s, seg }))
  return sortBySeg([...slots.filter((s) => segOf(s) !== seg), ...tagged])
}

/**
 * After the active text of a section changed (Edit text saved, reverted or
 * the journal's taken): each break in that section that can be found in
 * `newText` is saved at its new place; one that cannot is kept as it was
 * (and shows as lost).
 */
export function reanchorBreaks(breaks: BookPageBreak[], sectionId: string, newText: string): BookPageBreak[] {
  return breaks.map((b) => {
    if (b.section_id !== sectionId) return b
    const at = resolveBreak(b, newText)
    return at === null ? b : makeBreak(sectionId, newText, at)
  })
}

// ── Captions ─────────────────────────────────────────────────────────────────

export function segCaption(item: Pick<BookItem, 'caption_override' | 'seg_captions'>, seg: number): string | null {
  if (seg === 0) return item.caption_override
  return (item.seg_captions ?? []).find((c) => c.seg === seg)?.caption || null
}

export function setSegCaption(list: BookSegCaption[], seg: number, caption: string | null): BookSegCaption[] {
  const rest = list.filter((c) => c.seg !== seg)
  return caption ? [...rest, { seg, caption }].sort((a, b) => a.seg - b.seg) : rest
}

/** The segment's own picks among an item's page layouts. */
export function segLayouts(list: BookPageLayout[], seg: number): BookPageLayout[] {
  return list.filter((pl) => pl.seg === seg)
}
